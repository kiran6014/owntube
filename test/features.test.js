import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { loginAsAdmin } from './helpers.js';
import { parseFacebookUrl, resolveFacebookShare } from '../lib/facebook.js';
import { readExport, mergeLibrary } from '../lib/backup.js';

const res = (status, headers = {}) => ({ status, ok: status >= 200 && status < 300, headers: { get: (k) => headers[k.toLowerCase()] ?? null } });

async function fakeFetch(url) {
  if (url.includes('oembed')) return { ...res(200), json: async () => ({ title: 'Leçon', author_name: 'Prof' }) };
  if (url === 'https://fb.watch/abcDEF123/') return res(302, { location: 'https://www.facebook.com/FrenchPage/videos/1234567890123/?mibextid=x' });
  if (url === 'https://www.facebook.com/share/v/Private1/') return res(302, { location: 'https://www.facebook.com/login/?next=x' });
  throw new Error(`unexpected fetch ${url}`);
}

let server;
let base;
let dataDir;
const call = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  return { status: r.status, headers: r.headers, body: text.startsWith('{') ? JSON.parse(text) : text };
};

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-feat-'));
  const { app } = await createApp({ dataDir, fetcher: fakeFetch, maxUploadMb: 1 });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
  await loginAsAdmin(base);
});
after(async () => {
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('parses Facebook video and reel links', () => {
  const cases = [
    ['https://www.facebook.com/FrenchPage/videos/1234567890123/', 'video', '1234567890123', 'https://www.facebook.com/FrenchPage/videos/1234567890123/'],
    ['https://m.facebook.com/FrenchPage/videos/le-subjonctif/1234567890123/?mibextid=abc', 'video', '1234567890123', 'https://www.facebook.com/FrenchPage/videos/1234567890123/'],
    ['https://www.facebook.com/watch/?v=1234567890123&ref=sharing', 'video', '1234567890123', 'https://www.facebook.com/watch/?v=1234567890123'],
    ['https://web.facebook.com/video.php?v=1234567890123', 'video', '1234567890123', 'https://www.facebook.com/watch/?v=1234567890123'],
    ['facebook.com/reel/987654321012345?s=yWDuG2', 'reel', '987654321012345', 'https://www.facebook.com/reel/987654321012345'],
  ];
  for (const [url, kind, id, canonical] of cases) {
    const p = parseFacebookUrl(url);
    assert.equal(p?.kind, kind, url);
    assert.equal(p.id, id, url);
    assert.equal(p.url, canonical, url);
  }
  assert.equal(parseFacebookUrl('https://youtube.com/watch?v=x'), null);
  assert.equal(parseFacebookUrl('https://notfacebook.com/videos/123456'), null);
  assert.ok(parseFacebookUrl('https://fb.watch/abc/').share);
  assert.ok(parseFacebookUrl('https://www.facebook.com/share/v/1AbC/').share);
  assert.match(parseFacebookUrl('https://www.facebook.com/groups/x/posts/4444444/').error, /groups/);
  assert.match(parseFacebookUrl('https://www.facebook.com/Page/posts/pfbid02abc').error, /post/);
  assert.match(parseFacebookUrl('https://www.facebook.com/watch/').error, /feed/);
});

test('resolves Facebook share links through redirects only', async () => {
  const ok = await resolveFacebookShare('https://fb.watch/abcDEF123/', fakeFetch);
  assert.equal(ok.ok, true);
  assert.equal(ok.parsed.id, '1234567890123');
  const priv = await resolveFacebookShare('https://www.facebook.com/share/v/Private1/', fakeFetch);
  assert.equal(priv.ok, false);
  assert.match(priv.error, /log in/);
});

test('adds Facebook videos and refuses unplayable links', async () => {
  const r = await call('POST', '/api/videos/facebook', { url: 'https://fb.watch/abcDEF123/', title: 'Le subjonctif' });
  assert.equal(r.status, 201);
  assert.equal(r.body.video.source, 'facebook');
  assert.equal(r.body.video.facebookId, '1234567890123');
  assert.equal(r.body.video.title, 'Le subjonctif');
  const again = await call('POST', '/api/videos/facebook', { url: 'https://www.facebook.com/watch/?v=1234567890123' });
  assert.equal(again.status, 200);
  assert.match(again.body.warning, /already/);
  const group = await call('POST', '/api/videos/facebook', { url: 'https://www.facebook.com/groups/g/posts/1234567/' });
  assert.equal(group.status, 400);
  const priv = await call('POST', '/api/videos/facebook', { url: 'https://www.facebook.com/share/v/Private1/' });
  assert.equal(priv.status, 422);
});

test('saves, edits and deletes several A-B loops per video', async () => {
  const { body } = await call('POST', '/api/videos/youtube', { url: 'https://youtu.be/dQw4w9WgXcQ' });
  const id = body.video.id;
  const l2 = await call('POST', `/api/videos/${id}/loops`, { a: 20, b: 24.5, label: 'Phrase 2' });
  const l1 = await call('POST', `/api/videos/${id}/loops`, { a: 3.123, b: 7 });
  assert.equal(l1.status, 201);
  assert.equal(l1.body.loop.a, 3.12);
  assert.equal((await call('POST', `/api/videos/${id}/loops`, { a: 5, b: 4 })).status, 400);
  assert.equal((await call('POST', `/api/videos/${id}/loops`, { a: 5, b: 5.1 })).status, 400);
  const edited = await call('PATCH', `/api/videos/${id}/loops/${l2.body.loop.id}`, { label: 'Bonjour' });
  assert.equal(edited.body.loop.label, 'Bonjour');
  assert.equal(edited.body.loop.b, 24.5);
  let lib = await call('GET', '/api/library');
  let v = lib.body.videos.find((x) => x.id === id);
  assert.deepEqual(v.loops.map((l) => l.a), [3.12, 20]); // kept in time order
  await call('DELETE', `/api/videos/${id}/loops/${l1.body.loop.id}`);
  lib = await call('GET', '/api/library');
  v = lib.body.videos.find((x) => x.id === id);
  assert.equal(v.loops.length, 1);
  // stored on disk
  const disk = JSON.parse(await fs.readFile(path.join(dataDir, 'library.json'), 'utf8'));
  assert.equal(disk.videos.find((x) => x.id === id).loops[0].label, 'Bonjour');
});

test('exports and imports the library (merge and replace)', async () => {
  const exp = await call('GET', '/api/export');
  assert.equal(exp.status, 200);
  assert.match(exp.headers.get('content-disposition'), /owntube-backup-\d{4}-\d{2}-\d{2}\.json/);
  assert.equal(exp.body.app, 'owntube');
  const count = exp.body.videos.length;
  assert.ok(count >= 2);

  // Merging the same export adds nothing.
  const same = await call('POST', '/api/import', exp.body);
  assert.equal(same.body.videosAdded, 0);

  // A changed export: one new video, a new note on an existing one, a new playlist.
  const changed = structuredClone(exp.body);
  changed.videos[0].notes.push({ id: 'n1', time: 4, text: 'nouveau' });
  changed.videos.push({ id: 'abc123', source: 'youtube', youtubeId: 'aaaaaaaaaaa', title: 'Autre' });
  changed.videos.push({ id: 'bad', source: 'upload', file: { storedName: '../../etc/passwd' } });
  changed.playlists.push({ id: 'pl1', name: 'Imported', videoIds: ['abc123', 'missing'] });
  const merged = await call('POST', '/api/import', changed);
  assert.equal(merged.status, 200);
  assert.equal(merged.body.videosAdded, 1);
  assert.equal(merged.body.notesAdded, 1);
  assert.equal(merged.body.playlistsAdded, 1);
  assert.equal(merged.body.skipped, 1);
  let lib = await call('GET', '/api/library');
  assert.equal(lib.body.videos.length, count + 1);
  assert.deepEqual(lib.body.playlists.find((p) => p.id === 'pl1').videoIds, ['abc123']);

  // Replace keeps a copy of the old library.
  const replaced = await call('POST', '/api/import?mode=replace', exp.body);
  assert.equal(replaced.body.mode, 'replace');
  lib = await call('GET', '/api/library');
  assert.equal(lib.body.videos.length, count);
  const files = await fs.readdir(dataDir);
  assert.ok(files.some((f) => f.startsWith('library-before-import-')));

  const notOurs = await call('POST', '/api/import', { hello: 'world' });
  assert.equal(notOurs.status, 400);
});

test('backup helpers reject unsafe data', () => {
  const { videos, rejected } = readExport({
    videos: [
      { id: 'x1', source: 'drive', driveId: 'short' },
      { id: 'x2', source: 'facebook', facebookId: '123456', url: 'https://evil.example/' },
      { id: 'x3', source: 'youtube', youtubeId: 'dQw4w9WgXcQ', thumbnail: 'javascript:alert(1)', loops: [{ a: 5, b: 2 }, { a: 1, b: 2 }] },
    ],
    playlists: [],
  });
  assert.equal(rejected, 2);
  assert.equal(videos[0].thumbnail, null);
  assert.equal(videos[0].loops.length, 1);
  const current = { videos: [{ id: 'keep', source: 'youtube', youtubeId: 'dQw4w9WgXcQ', notes: [], loops: [] }], playlists: [] };
  const stats = mergeLibrary(current, { videos, playlists: [{ id: 'p', name: 'P', videoIds: ['x3'], skipped: [] }] });
  assert.equal(stats.videosAdded, 0); // same YouTube video is matched, not duplicated
  assert.equal(stats.loopsAdded, 1);
  assert.deepEqual(current.playlists[0].videoIds, ['keep']);
});

test('PIN protects the app for other devices only', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-pin-'));
  const { app } = await createApp({ dataDir: dir, accessPin: '4821', verifyLinks: false, setupCode: 'ABCDE12345' });
  // Pretend every request comes from another device.
  const outer = (await import('express')).default();
  outer.use((req, r, next) => {
    Object.defineProperty(req.socket, 'remoteAddress', { value: '192.168.1.50', configurable: true });
    next();
  });
  outer.use(app);
  const s = await new Promise((resolve) => {
    const srv = outer.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const url = `http://127.0.0.1:${s.address().port}`;
  try {
    assert.equal((await fetch(`${url}/api/library`)).status, 401);
    const page = await fetch(`${url}/`);
    assert.equal(page.status, 401);
    assert.match(await page.text(), /Enter the PIN/);
    const wrong = await fetch(`${url}/pin`, { method: 'POST', body: new URLSearchParams({ pin: '0000' }), redirect: 'manual' });
    assert.equal(wrong.status, 401);
    const right = await fetch(`${url}/pin`, { method: 'POST', body: new URLSearchParams({ pin: '4821' }), redirect: 'manual' });
    assert.equal(right.status, 303);
    const cookie = right.headers.get('set-cookie').split(';')[0];
    // Past the PIN, the first visitor from another device needs the setup code
    // from the terminal to create the Admin account.
    const page2 = await fetch(`${url}/`, { headers: { cookie }, redirect: 'manual' });
    assert.equal(page2.headers.get('location'), '/setup');
    assert.equal((await fetch(`${url}/api/library`, { headers: { cookie } })).status, 401);
    const admin = { name: 'Parent', email: 'p@example.com', password: 'longenough', password2: 'longenough' };
    const noCode = await fetch(`${url}/setup`, { method: 'POST', headers: { cookie }, body: new URLSearchParams(admin), redirect: 'manual' });
    assert.equal(noCode.status, 401);
    const withCode = await fetch(`${url}/setup`, { method: 'POST', headers: { cookie }, body: new URLSearchParams({ ...admin, code: 'abcde12345' }), redirect: 'manual' });
    assert.equal(withCode.status, 303);
    const session = withCode.headers.get('set-cookie').split(';')[0];
    const lib = await fetch(`${url}/api/library`, { headers: { cookie: `${cookie}; ${session}` } });
    assert.equal(lib.status, 200);
    assert.equal((await lib.json()).pinRequired, true);
  } finally {
    s.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('PIN behind an HTTPS proxy: Secure cookie, wrong tries counted per visitor', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-pinproxy-'));
  // Like Caddy in another container on the server's Docker network.
  const { app } = await createApp({ dataDir: dir, accessPin: '4821', verifyLinks: false, trustProxy: 'uniquelocal' });
  const outer = (await import('express')).default();
  outer.use((req, r, next) => {
    Object.defineProperty(req.socket, 'remoteAddress', { value: '172.18.0.2', configurable: true });
    next();
  });
  outer.use(app);
  const s = await new Promise((resolve) => {
    const srv = outer.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const url = `http://127.0.0.1:${s.address().port}`;
  const from = (ip) => ({ 'x-forwarded-for': ip, 'x-forwarded-proto': 'https' });
  try {
    for (let i = 0; i < 10; i++) {
      const r = await fetch(`${url}/pin`, { method: 'POST', headers: from('203.0.113.9'), body: new URLSearchParams({ pin: '0000' }) });
      assert.equal(r.status, 401);
    }
    const blocked = await fetch(`${url}/pin`, { method: 'POST', headers: from('203.0.113.9'), body: new URLSearchParams({ pin: '4821' }) });
    assert.equal(blocked.status, 429);
    // Someone else's wrong tries don't lock the family out.
    const right = await fetch(`${url}/pin`, { method: 'POST', headers: from('198.51.100.7'), body: new URLSearchParams({ pin: '4821' }), redirect: 'manual' });
    assert.equal(right.status, 303);
    assert.match(right.headers.get('set-cookie'), /; Secure/);
  } finally {
    s.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('/healthz answers without the PIN or a login', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-health-'));
  const { app } = await createApp({ dataDir: dir, accessPin: '4821', verifyLinks: false, trustProxy: 'uniquelocal' });
  const outer = (await import('express')).default();
  // A visitor from outside, through Caddy, so the PIN would normally apply.
  outer.use((req, r, next) => {
    Object.defineProperty(req.socket, 'remoteAddress', { value: '172.18.0.2', configurable: true });
    next();
  });
  outer.use(app);
  const s = await new Promise((resolve) => {
    const srv = outer.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const url = `http://127.0.0.1:${s.address().port}`;
  const headers = { 'x-forwarded-for': '203.0.113.9', 'x-forwarded-proto': 'https' };
  try {
    const h = await fetch(`${url}/healthz`, { headers });
    assert.equal(h.status, 200);
    assert.equal(await h.text(), 'ok');
    assert.equal((await fetch(`${url}/api/library`, { headers })).status, 401);
  } finally {
    s.close();
  }
});

test('nudging a saved loop keeps it at least 0.3 s long and saves the new times', async () => {
  const id = (await call('GET', '/api/library')).body.videos[0]?.id;
  if (!id) return; // earlier tests add videos; nothing to do on an empty library
  const l = (await call('POST', `/api/videos/${id}/loops`, { a: 40, b: 44 })).body.loop;
  const moved = await call('PATCH', `/api/videos/${id}/loops/${l.id}`, { a: 39.5, b: 44.5 });
  assert.equal(moved.status, 200);
  assert.deepEqual([moved.body.loop.a, moved.body.loop.b], [39.5, 44.5]);
  assert.equal((await call('PATCH', `/api/videos/${id}/loops/${l.id}`, { a: 44.4, b: 44.5 })).status, 400);
  const v = (await call('GET', '/api/library')).body.videos.find((x) => x.id === id);
  assert.deepEqual([v.loops.at(-1).a, v.loops.at(-1).b], [39.5, 44.5]);
  await call('DELETE', `/api/videos/${id}/loops/${l.id}`);
});

test('saved loops: shift only the chosen ones, merge two that follow one another', async () => {
  const added = await call('POST', '/api/videos/youtube', { url: 'https://youtu.be/abcdefghijk' });
  const url = `/api/videos/${added.body.video.id}/loops`;
  const ids = [];
  for (const [a, b, label] of [[1, 3, 'Bonjour'], [3, 5, 'à tous'], [5, 7, 'Sentence 3'], [7, 9, 'Sentence 4']]) {
    ids.push((await call('POST', url, { a, b, label })).body.loop.id);
  }

  const shifted = await call('POST', `${url}/shift`, { seconds: 0.5, ids: [ids[1], ids[2]] });
  assert.equal(shifted.body.moved, 2);
  assert.deepEqual(shifted.body.loops.map((l) => l.a), [1, 3.5, 5.5, 7]);
  assert.equal((await call('POST', `${url}/shift`, { seconds: 1, ids: [] })).status, 400);

  assert.equal((await call('POST', `${url}/merge`, { ids: [ids[0], ids[2]] })).status, 400, 'not neighbours');
  assert.equal((await call('POST', `${url}/merge`, { ids: [ids[0]] })).status, 400);
  assert.equal((await call('POST', `${url}/merge`, { ids: [ids[0], 'nope'] })).status, 404);

  const merged = await call('POST', `${url}/merge`, { ids: [ids[1], ids[0]] });
  assert.equal(merged.status, 200);
  assert.deepEqual([merged.body.loop.id, merged.body.loop.a, merged.body.loop.b, merged.body.loop.label], [ids[0], 1, 5.5, 'Bonjour à tous']);
  assert.equal(merged.body.loops.length, 3);

  const sentences = await call('POST', `${url}/merge`, { ids: [ids[2], ids[3]] });
  assert.equal(sentences.body.loop.label, 'Sentence 3');
});
