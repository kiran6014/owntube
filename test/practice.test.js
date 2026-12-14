import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { login } from './helpers.js';
import { serverDay } from '../lib/tracking.js';
import { cleanSite, startSession, reportSession, closeStale, practiceSummary, PracticeError, STALE_AFTER } from '../lib/practice.js';

let server;
let base;
let dataDir;
let admin;
let maya;
let leo;
const day = serverDay();

const call = async (cookie, method, url, body) => {
  const r = await fetch(base + url, {
    method,
    headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => null) };
};

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-practice-'));
  const ctx = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  await new Promise((resolve) => {
    server = ctx.app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
  admin = await login(base);
  for (const [name, email] of [['Maya', 'maya@example.com'], ['Leo', 'leo@example.com']]) {
    const who = { name, email, password: `${name.toLowerCase()}-pass-1` };
    // Children made before this release don't have the Practice page.
    const u = (await call(admin, 'POST', '/api/admin/users', { ...who, pages: ['library', 'playlists'] })).body.user;
    u.cookie = await login(base, who);
    if (name === 'Maya') maya = u;
    else leo = u;
  }
});
after(async () => {
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('cleanSite: web addresses, names, children and limits', () => {
  const s = cleanSite({ url: 'khanacademy.org/math', childIds: ['a', 'zz'], idleMinutes: 0, maxMinutes: 999 }, ['a', 'b']);
  assert.equal(s.url, 'https://khanacademy.org/math');
  assert.equal(s.name, 'khanacademy.org');
  assert.deepEqual(s.childIds, ['a']);
  assert.equal(s.idleMinutes, 1);
  assert.equal(s.maxMinutes, 240);
  assert.throws(() => cleanSite({ url: 'javascript:alert(1)' }, []), PracticeError);
  assert.throws(() => cleanSite({ url: 'http://' }, []), PracticeError);
});

test('sessions: credit never exceeds the time that passed; limit, done and stale endings', () => {
  const t0 = Date.parse('2026-12-14T10:00:00Z');
  const a = { practice: [] };
  const site = { id: 's1', name: 'Khan', url: 'https://www.khanacademy.org', maxMinutes: 5 };
  const s = startSession(a, site, '2026-12-14', t0);
  assert.equal(s.host, 'khanacademy.org');
  reportSession(a, s.id, { seconds: 500 }, t0 + 20_000); // claims 500 s after 20 s
  assert.equal(s.seconds, 25, '20 s passed + 5 s slack');
  reportSession(a, s.id, { seconds: 10 }, t0 + 30_000);
  assert.equal(s.seconds, 35);
  // After a long silence (sleep), the gap is not credited.
  reportSession(a, s.id, { seconds: 600 }, t0 + 30_000 + (STALE_AFTER + 60) * 1000);
  assert.equal(s.seconds, 35);
  // The site's time limit ends the session.
  let t = t0 + 30_000 + (STALE_AFTER + 60) * 1000;
  for (let i = 0; i < 20 && s.open; i++) reportSession(a, s.id, { seconds: 30 }, (t += 30_000));
  assert.equal(s.open, false);
  assert.equal(s.endedBy, 'limit');
  assert.equal(s.seconds, 300);
  // Reports after the end change nothing.
  reportSession(a, s.id, { seconds: 30 }, t + 30_000);
  assert.equal(s.seconds, 300);

  const s2 = startSession(a, site, '2026-12-14', t + 60_000);
  reportSession(a, s2.id, { seconds: 15, end: 'done' }, t + 75_000);
  assert.equal(s2.endedBy, 'done');
  assert.equal(s2.seconds, 15);

  const s3 = startSession(a, site, '2026-12-15', t + 100_000);
  const s4 = startSession(a, site, '2026-12-15', t + 110_000);
  assert.equal(s3.endedBy, 'replaced', 'one session at a time');
  assert.equal(closeStale(a, t + 110_000 + (STALE_AFTER + 1) * 1000), true);
  assert.equal(s4.endedBy, 'stopped');
  assert.equal(s4.end, s4.lastBeat);

  const sum = practiceSummary(a, { day: '2026-12-14', days: ['2026-12-13', '2026-12-14'], week: ['2026-12-14'] });
  assert.equal(sum.today, 315);
  assert.deepEqual(sum.sites.map((x) => [x.name, x.seconds, x.sessions]), [['Khan', 315, 2]]);
  assert.equal(sum.recent[0].id, s2.id, 'latest first; empty sessions left out');
});

test('the parent adds a site for one child; only that child sees and times it', async () => {
  const r = await call(admin, 'POST', '/api/admin/practice', { name: 'Khan Academy', url: 'https://www.khanacademy.org', childIds: [maya.id] });
  assert.equal(r.status, 201);
  const site = r.body.site;
  // Choosing Maya switched her Practice page on; Leo's stays off.
  const fam = (await call(admin, 'GET', '/api/admin/family')).body.users;
  assert.ok(fam.find((u) => u.id === maya.id).pages.includes('practice'));
  assert.ok(!fam.find((u) => u.id === leo.id).pages.includes('practice'));
  assert.equal((await call(leo.cookie, 'GET', '/api/practice')).status, 403);
  // Children can't manage sites.
  assert.equal((await call(maya.cookie, 'POST', '/api/admin/practice', { url: 'https://example.com' })).status, 403);

  const list = (await call(maya.cookie, 'GET', '/api/practice')).body;
  assert.deepEqual(list.sites.map((s) => s.name), ['Khan Academy']);
  assert.equal(list.sites[0].childIds, undefined, 'children don’t see who else has the site');
  assert.equal(list.open, null);

  const started = await call(maya.cookie, 'POST', '/api/practice/sessions', { siteId: site.id, day });
  assert.equal(started.status, 201);
  const id = started.body.session.id;
  assert.equal((await call(maya.cookie, 'GET', '/api/practice')).body.open.id, id, 'a reload finds the running session');
  const beat = await call(maya.cookie, 'POST', `/api/practice/sessions/${id}`, { seconds: 4000 });
  assert.ok(beat.body.session.seconds <= 6, 'only the time that passed is credited');
  const done = await call(maya.cookie, 'POST', `/api/practice/sessions/${id}`, { seconds: 1, end: 'done' });
  assert.equal(done.body.session.open, false);
  assert.equal(done.body.session.endedBy, 'done');

  // Leo can't start Maya's site.
  await call(admin, 'PATCH', `/api/admin/users/${leo.id}`, { pages: ['library', 'practice'] });
  assert.equal((await call(leo.cookie, 'POST', '/api/practice/sessions', { siteId: site.id, day })).status, 404);

  // The dashboard has the session under Maya.
  const dash = (await call(admin, 'GET', `/api/admin/dashboard?day=${day}&days=7`)).body;
  const p = dash.people.find((x) => x.user.id === maya.id).practice;
  assert.equal(p.recent.length, 1);
  assert.equal(p.recent[0].name, 'Khan Academy');
  assert.equal(p.sites[0].sessions, 1);
  assert.ok(p.today >= 0);

  // Edit and remove.
  const edited = await call(admin, 'PATCH', `/api/admin/practice/${site.id}`, { name: 'Khan', childIds: [maya.id, leo.id], maxMinutes: 30 });
  assert.equal(edited.body.site.name, 'Khan');
  assert.equal(edited.body.site.url, 'https://www.khanacademy.org/');
  assert.equal((await call(leo.cookie, 'GET', '/api/practice')).body.sites.length, 1);
  assert.equal((await call(admin, 'DELETE', `/api/admin/practice/${site.id}`)).status, 200);
  assert.equal((await call(maya.cookie, 'GET', '/api/practice')).body.sites.length, 0);
});

test('export and import keep practice sites and sessions', async () => {
  await call(admin, 'POST', '/api/admin/practice', { name: 'Duolingo', url: 'https://www.duolingo.com', childIds: [maya.id] });
  const exp = (await call(admin, 'GET', '/api/export')).body;
  assert.deepEqual(exp.practiceSites.map((s) => [s.name, s.childEmails]), [['Duolingo', ['maya@example.com']]]);
  const mayaExport = exp.family.find((c) => c.email === 'maya@example.com');
  assert.equal(mayaExport.activity.practice.length, 1);
  await call(admin, 'DELETE', `/api/admin/practice/${(await call(admin, 'GET', '/api/practice')).body.sites[0].id}`);
  const r = await call(admin, 'POST', '/api/import?mode=merge', exp);
  assert.equal(r.status, 200);
  const sites = (await call(admin, 'GET', '/api/practice')).body.sites;
  assert.deepEqual(sites.map((s) => [s.name, s.childIds]), [['Duolingo', [maya.id]]]);
  await call(admin, 'POST', '/api/import?mode=merge', exp);
  assert.equal((await call(admin, 'GET', '/api/practice')).body.sites.length, 1, 'the same address is not added twice');
});
