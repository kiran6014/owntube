import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { login, ADMIN } from './helpers.js';
import { hashPassword, verifyPassword } from '../lib/accounts.js';

let server;
let base;
let dataDir;
let ctx;
let adminCookie;
const kids = {
  maya: { name: 'Maya', email: 'maya@example.com', password: 'maya-pass-1' },
  leo: { name: 'Leo', email: 'leo@example.com', password: 'leo-pass-12' },
};

const call = async (cookie, method, url, body, headers = {}) => {
  const r = await fetch(base + url, {
    method,
    headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await r.json();
  } catch {
    /* not JSON */
  }
  return { status: r.status, body: data, headers: r.headers };
};

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-acc-'));
  ctx = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  await new Promise((resolve) => {
    server = ctx.app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('passwords are stored as scrypt hashes', async () => {
  const h = await hashPassword('correct horse');
  assert.match(h, /^scrypt\$16384\$8\$1\$/);
  assert.equal(await verifyPassword('correct horse', h), true);
  assert.equal(await verifyPassword('wrong horse', h), false);
});

test('first run asks for the Admin, then only allows logging in', async () => {
  const home = await fetch(`${base}/`, { redirect: 'manual' });
  assert.equal(home.headers.get('location'), '/setup');
  assert.equal((await fetch(`${base}/api/library`)).status, 401);

  const mismatch = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ ...ADMIN, password2: 'other-pass' }), redirect: 'manual' });
  assert.equal(mismatch.status, 400);
  const short = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ ...ADMIN, password: 'short', password2: 'short' }), redirect: 'manual' });
  assert.equal(short.status, 400);

  adminCookie = await login(base);
  assert.match(adminCookie, /^owntube_session=/);
  const raw = await fs.readFile(path.join(dataDir, 'accounts.json'), 'utf8');
  assert.ok(!raw.includes(ADMIN.password), 'the password is never stored');
  assert.ok(!raw.includes(adminCookie.split('=')[1]), 'the session token is stored only as a hash');

  // A second Admin can't be created.
  const again = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ ...ADMIN, email: 'x@example.com', password2: ADMIN.password }), redirect: 'manual' });
  assert.equal(again.headers.get('location'), '/login');
  assert.equal((await fetch(`${base}/`, { redirect: 'manual' })).headers.get('location'), '/login');

  const wrong = await fetch(`${base}/login`, { method: 'POST', body: new URLSearchParams({ email: ADMIN.email, password: 'nope-nope' }), redirect: 'manual' });
  assert.equal(wrong.status, 401);
  const lib = await call(adminCookie, 'GET', '/api/library');
  assert.equal(lib.status, 200);
  assert.equal(lib.body.me.role, 'admin');
  assert.equal(lib.body.me.passwordHash, undefined);
});

test('the Admin adds children; each child has their own library', async () => {
  for (const k of Object.values(kids)) {
    const r = await call(adminCookie, 'POST', '/api/admin/users', k);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    k.id = r.body.user.id;
    assert.deepEqual(r.body.user.pages, ['library', 'playlists', 'reading', 'practice', 'settings']);
  }
  const dup = await call(adminCookie, 'POST', '/api/admin/users', { ...kids.maya, name: 'Other' });
  assert.equal(dup.status, 409);

  kids.maya.cookie = await login(base, kids.maya);
  kids.leo.cookie = await login(base, kids.leo);

  await call(adminCookie, 'POST', '/api/videos/youtube', { url: 'https://youtu.be/aaaaaaaaaaa', title: 'Parent video' });
  const added = await call(kids.maya.cookie, 'POST', '/api/videos/youtube', { url: 'https://youtu.be/bbbbbbbbbbb', title: 'Maya video' });
  assert.equal(added.status, 201);

  const maya = (await call(kids.maya.cookie, 'GET', '/api/library')).body;
  assert.deepEqual(maya.videos.map((v) => v.title), ['Maya video']);
  assert.equal(maya.me.role, 'child');
  const parent = (await call(adminCookie, 'GET', '/api/library')).body;
  assert.deepEqual(parent.videos.map((v) => v.title), ['Parent video']);
  assert.equal(parent.children.length, 2);
  const onDisk = JSON.parse(await fs.readFile(path.join(dataDir, 'users', kids.maya.id, 'library.json'), 'utf8'));
  assert.equal(onDisk.videos[0].title, 'Maya video');
});

test('children add links only; admin routes are closed to them', async () => {
  const form = new FormData();
  form.append('video', new Blob([Buffer.alloc(10)], { type: 'video/mp4' }), 'clip.mp4');
  const up = await fetch(`${base}/api/videos/upload`, { method: 'POST', body: form, headers: { cookie: kids.maya.cookie } });
  assert.equal(up.status, 403);
  assert.match((await up.json()).error, /links/);
  assert.equal((await call(kids.maya.cookie, 'GET', '/api/admin/family')).status, 403);
  assert.equal((await call(kids.maya.cookie, 'GET', '/api/export')).status, 403);
  assert.equal((await call(kids.maya.cookie, 'POST', '/api/import', { videos: [], playlists: [] })).status, 403);
  // A child can't open someone else's library.
  assert.equal((await call(kids.maya.cookie, 'GET', '/api/library', null, { 'X-Owntube-As': kids.leo.id })).status, 403);
});

test('the parent sees what children add in the notification feed', async () => {
  await call(kids.leo.cookie, 'POST', '/api/playlists', { name: 'Leo list' });
  const fam = (await call(adminCookie, 'GET', '/api/admin/family')).body;
  assert.equal(fam.unread, 2);
  assert.match(fam.notifications[0].text, /Leo list/);
  assert.equal(fam.notifications[0].userName, 'Leo');
  assert.match(fam.notifications[1].text, /Maya video/);
  await call(adminCookie, 'POST', '/api/admin/notifications/read', {});
  assert.equal((await call(adminCookie, 'GET', '/api/admin/family')).body.unread, 0);
  // What the Admin does in a child's library is not notified.
  await call(adminCookie, 'POST', '/api/playlists', { name: 'Made by parent' }, { 'X-Owntube-As': kids.leo.id });
  assert.equal((await call(adminCookie, 'GET', '/api/admin/family')).body.unread, 0);
});

test('the Admin manages a child library and chooses which playlists siblings see', async () => {
  const as = { 'X-Owntube-As': kids.maya.id };
  const lib = (await call(adminCookie, 'GET', '/api/library', null, as)).body;
  assert.equal(lib.actor.id, kids.maya.id);
  const p = (await call(adminCookie, 'POST', '/api/playlists', { name: 'Maya songs' }, as)).body.playlist;
  await call(adminCookie, 'POST', `/api/playlists/${p.id}/videos`, { videoIds: [lib.videos[0].id] }, as);

  // A child can't share; only the Admin can.
  const mine = (await call(kids.maya.cookie, 'GET', '/api/library')).body;
  assert.equal((await call(kids.maya.cookie, 'PATCH', `/api/playlists/${p.id}`, { shared: true })).status, 403);
  assert.ok(mine.playlists.some((x) => x.id === p.id));

  assert.equal((await call(kids.leo.cookie, 'GET', '/api/library')).body.shared.length, 0);
  assert.equal((await call(adminCookie, 'PATCH', `/api/playlists/${p.id}`, { shared: true }, as)).status, 200);
  const leo = (await call(kids.leo.cookie, 'GET', '/api/library')).body;
  assert.equal(leo.shared.length, 1);
  assert.equal(leo.shared[0].owner.name, 'Maya');
  assert.equal(leo.shared[0].videos[0].title, 'Maya video');

  // Leo can't change Maya's playlist, but notes on a shared video go into his own copy.
  assert.equal((await call(kids.leo.cookie, 'PATCH', `/api/playlists/${p.id}`, { name: 'hacked' })).status, 404);
  const vid = leo.shared[0].videos[0].id;
  const note = await call(kids.leo.cookie, 'POST', `/api/videos/${vid}/notes`, { text: 'my note', time: 3 });
  assert.equal(note.status, 201);
  const leoAfter = (await call(kids.leo.cookie, 'GET', '/api/library')).body;
  assert.equal(leoAfter.videos.find((v) => v.id === vid).notes[0].text, 'my note');
  const mayaAfter = (await call(kids.maya.cookie, 'GET', '/api/library')).body;
  assert.equal(mayaAfter.videos.find((v) => v.id === vid).notes.length, 0);

  // Admin's own shared playlists are visible to every child.
  const parentLib = (await call(adminCookie, 'GET', '/api/library')).body;
  const pp = (await call(adminCookie, 'POST', '/api/playlists', { name: 'Family picks' })).body.playlist;
  await call(adminCookie, 'POST', `/api/playlists/${pp.id}/videos`, { videoIds: [parentLib.videos[0].id] });
  await call(adminCookie, 'PATCH', `/api/playlists/${pp.id}`, { shared: true });
  const mayaShared = (await call(kids.maya.cookie, 'GET', '/api/library')).body.shared;
  assert.ok(mayaShared.some((x) => x.playlist.name === 'Family picks' && x.owner.role === 'admin'));
});

test('pages the Admin turns off are closed for that child', async () => {
  assert.equal((await call(kids.maya.cookie, 'GET', '/api/reading')).status, 200);
  const r = await call(adminCookie, 'PATCH', `/api/admin/users/${kids.maya.id}`, { pages: ['library', 'playlists'] });
  assert.deepEqual(r.body.user.pages, ['library', 'playlists']);
  assert.equal((await call(kids.maya.cookie, 'GET', '/api/reading')).status, 403);
  assert.equal((await call(kids.maya.cookie, 'POST', '/api/texts', { body: 'Bonjour.' })).status, 403);
  // The Admin always has every page, also while viewing as Maya.
  assert.equal((await call(adminCookie, 'GET', '/api/reading', null, { 'X-Owntube-As': kids.maya.id })).status, 200);
  await call(adminCookie, 'PATCH', `/api/admin/users/${kids.maya.id}`, { pages: ['library', 'playlists', 'reading', 'settings'] });
});

test('export holds the whole family; import puts each child back', async () => {
  const exp = await call(adminCookie, 'GET', '/api/export');
  assert.equal(exp.body.format, 3);
  assert.equal(exp.body.videos[0].title, 'Parent video');
  assert.equal(exp.body.family.length, 2);
  const maya = exp.body.family.find((c) => c.email === kids.maya.email);
  assert.equal(maya.videos[0].title, 'Maya video');
  assert.ok(maya.playlists.find((p) => p.name === 'Maya songs').shared);
  assert.ok(!JSON.stringify(exp.body).includes('scrypt'), 'no password hashes in the export');

  // Into a brand-new Owntube: the children's accounts are created, turned off.
  const dir2 = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-acc2-'));
  const c2 = await createApp({ dataDir: dir2, verifyLinks: false, log: { log() {} } });
  const s2 = await new Promise((resolve) => {
    const s = c2.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const b2 = `http://127.0.0.1:${s2.address().port}`;
  try {
    const cookie = await login(b2);
    const r = await fetch(`${b2}/api/import?mode=merge`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(exp.body) });
    const sum = await r.json();
    assert.equal(r.status, 200, JSON.stringify(sum));
    assert.equal(sum.children.created, 2);
    const fam = await (await fetch(`${b2}/api/admin/family`, { headers: { cookie } })).json();
    const m = fam.users.find((u) => u.email === kids.maya.email);
    assert.equal(m.disabled, true);
    assert.equal(m.videos, 1);
    const login2 = await fetch(`${b2}/login`, { method: 'POST', body: new URLSearchParams({ email: kids.maya.email, password: kids.maya.password }), redirect: 'manual' });
    assert.notEqual(login2.status, 303, 'imported accounts need a new password first');
  } finally {
    s2.close();
    await fs.rm(dir2, { recursive: true, force: true });
  }
});

test('turning a child off or resetting the password logs them out', async () => {
  const leo = kids.leo;
  assert.equal((await call(leo.cookie, 'GET', '/api/library')).status, 200);
  await call(adminCookie, 'PATCH', `/api/admin/users/${leo.id}`, { disabled: true });
  assert.equal((await call(leo.cookie, 'GET', '/api/library')).status, 401);
  const blocked = await fetch(`${base}/login`, { method: 'POST', body: new URLSearchParams({ email: leo.email, password: leo.password }), redirect: 'manual' });
  assert.equal(blocked.status, 403);
  await call(adminCookie, 'PATCH', `/api/admin/users/${leo.id}`, { disabled: false, password: 'new-leo-pass' });
  leo.password = 'new-leo-pass';
  leo.cookie = await login(base, leo);
  assert.equal((await call(leo.cookie, 'GET', '/api/library')).status, 200);

  // Changing your own password needs the current one.
  const bad = await call(leo.cookie, 'POST', '/api/me/password', { current: 'wrong-one', password: 'another-pass' });
  assert.equal(bad.status, 400);
  const ok = await call(leo.cookie, 'POST', '/api/me/password', { current: 'new-leo-pass', password: 'another-pass' });
  assert.equal(ok.status, 200);
  const fresh = ok.headers.get('set-cookie').split(';')[0];
  assert.equal((await call(fresh, 'GET', '/api/library')).status, 200);
  assert.equal((await call(leo.cookie, 'GET', '/api/library')).status, 401, 'old sessions end');
});

test('logout ends the session', async () => {
  const cookie = await login(base, kids.maya);
  const out = await fetch(`${base}/logout`, { method: 'POST', headers: { cookie }, redirect: 'manual' });
  assert.equal(out.status, 303);
  assert.equal((await call(cookie, 'GET', '/api/library')).status, 401);
});

test('requests from other websites are refused', async () => {
  const r = await call(adminCookie, 'POST', '/api/playlists', { name: 'x' }, { Origin: 'https://evil.example' });
  assert.equal(r.status, 403);
  const same = await call(adminCookie, 'POST', '/api/playlists', { name: 'ok' }, { Origin: base });
  assert.equal(same.status, 201);
});

test('behind an HTTPS reverse proxy: not local, and the cookie is Secure', async () => {
  // Through a proxy the request comes from 127.0.0.1 but with X-Forwarded-For:
  // it must not count as "this computer".
  const page = await fetch(`${base}/setup`, { headers: { 'X-Forwarded-For': '203.0.113.9' }, redirect: 'manual' });
  assert.equal(page.status, 303); // Admin exists already
  const r = await fetch(`${base}/login`, {
    method: 'POST',
    headers: { 'X-Forwarded-For': '203.0.113.9', 'X-Forwarded-Proto': 'https' },
    body: new URLSearchParams({ email: ADMIN.email, password: ADMIN.password }),
    redirect: 'manual',
  });
  assert.equal(r.status, 303);
  assert.match(r.headers.get('set-cookie'), /; Secure/);
  assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
});

test('feed: unread by default, clear keeps history, clear all read, ranges and saved choice', async () => {
  const feed = async (q = '') => (await call(adminCookie, 'GET', `/api/admin/feed${q}`)).body;
  const nina = { name: 'Nina', email: 'nina@example.com', password: 'nina-pass-12' };
  await call(adminCookie, 'POST', '/api/admin/users', nina);
  nina.cookie = await login(base, nina);
  await call(nina.cookie, 'POST', '/api/playlists', { name: 'Feed one' });
  await call(nina.cookie, 'POST', '/api/playlists', { name: 'Feed two' });
  await call(nina.cookie, 'POST', '/api/playlists', { name: 'Feed three' });
  // Defaults: unread only, last 7 days.
  let f = await feed();
  assert.equal(f.days, 7);
  assert.equal(f.unreadOnly, true);
  assert.deepEqual(f.items.map((n) => n.text.match(/Feed \w+/)[0]), ['Feed three', 'Feed two', 'Feed one']);
  // Clear one line: gone from the feed, counted as seen, still in History.
  const two = f.items[1];
  const unreadBefore = f.unread;
  assert.equal((await call(adminCookie, 'POST', '/api/admin/notifications/clear', { ids: [two.id] })).body.cleared, 1);
  f = await feed();
  assert.equal(f.items.some((n) => n.id === two.id), false);
  assert.equal(f.unread, unreadBefore - 1);
  let hist = await feed('?days=history');
  assert.equal(hist.items.find((n) => n.id === two.id).cleared, true);
  // Mark seen: unread-only view empties, "all" view keeps the lines, Clear all read hides them.
  await call(adminCookie, 'POST', '/api/admin/notifications/read', {});
  assert.equal((await feed('?days=7&unread=1')).items.length, 0);
  assert.ok((await feed('?days=7&unread=0')).items.length >= 2);
  assert.equal((await feed()).readUncleared > 0, true);
  const all = await call(adminCookie, 'POST', '/api/admin/notifications/clear', { allRead: true });
  assert.ok(all.body.cleared >= 2);
  assert.equal((await feed('?days=30&unread=0')).items.length, 0);
  hist = await feed('?days=history');
  assert.ok(hist.items.length >= 3);
  assert.ok(hist.items.every((n) => n.cleared));
  // Bad requests; a range that is not offered falls back; the choice is saved on the server.
  assert.equal((await call(adminCookie, 'POST', '/api/admin/notifications/clear', {})).status, 400);
  assert.equal((await call(adminCookie, 'PUT', '/api/admin/feed-prefs', { days: 2, unreadOnly: false })).body.days, 2);
  f = await feed();
  assert.deepEqual([f.days, f.unreadOnly], [2, false]);
  assert.equal((await feed('?days=5')).days, 2);
  // Only the parent.
  assert.equal((await call(nina.cookie, 'GET', '/api/admin/feed')).status, 403);
  // Old lines fall out of a short range but stay in History.
  const stale = ctx.family.store.data.notifications.at(-1);
  stale.at = new Date(Date.now() - 5 * 864e5).toISOString();
  stale.cleared = false;
  assert.equal((await feed('?days=3&unread=0')).items.some((n) => n.id === stale.id), false);
  assert.equal((await feed('?days=7&unread=0')).items.some((n) => n.id === stale.id), true);
  await call(adminCookie, 'PUT', '/api/admin/feed-prefs', { days: 7, unreadOnly: true });
});
