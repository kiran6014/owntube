import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { ADMIN, login } from './helpers.js';
import { cleanPresence, presenceRules, versionAtLeast } from '../lib/presence.js';
import { startSession, reportSession, notePresence, sessionForExtension, siteStatus, cleanSite, CHECK_STALE, EXTEND_MAX_SECONDS } from '../lib/practice.js';

const day = new Date().toISOString().slice(0, 10);
const t0 = Date.parse('2026-12-25T15:00:00Z');
const d = '2026-12-25';
const site = (x = {}) => ({ id: 'k', name: 'Khan', url: 'https://www.khanacademy.org', childIds: ['c'], maxMinutes: 15, sessionsPerDay: 1, after: {}, atEnd: 'close', ...x });

test('settings: on by default, limits, 0 = no random checks', () => {
  assert.deepEqual(cleanPresence({}), { on: true, idleMinutes: 2, checkMinutes: 10 });
  assert.deepEqual(cleanPresence({ on: false, idleMinutes: 99, checkMinutes: 0 }), { on: false, idleMinutes: 30, checkMinutes: 0 });
  assert.equal(cleanPresence({ checkMinutes: 1 }).checkMinutes, 3);
  assert.deepEqual(cleanPresence({ idleMinutes: 5 }, { on: false, idleMinutes: 2, checkMinutes: 20 }), { on: false, idleMinutes: 5, checkMinutes: 20 });
  assert.deepEqual(presenceRules(undefined), { idleSeconds: 120, everySeconds: [480, 720], countdown: 30 });
  assert.equal(presenceRules({ on: false }), null);
  assert.equal(presenceRules({ checkMinutes: 0 }).everySeconds, null);
  assert.ok(versionAtLeast('1.4.0', '1.4.0') && versionAtLeast('1.10.0', '1.4.0') && versionAtLeast('2.0', '1.4.0'));
  assert.ok(!versionAtLeast('1.3.9', '1.4.0') && !versionAtLeast('', '1.4.0'));
});

test('while asking nothing counts; an answer goes on, no answer ends it and keeps the time', () => {
  const a = { practice: [] };
  const s = startSession(a, site(), d, t0);
  reportSession(a, s.id, { seconds: 0, counting: true }, t0);
  reportSession(a, s.id, { seconds: 20, counting: true }, t0 + 20_000);
  notePresence(a, s.id, 'asking', {}, t0 + 30_000);
  assert.equal(s.seconds, 30, 'credited up to the question');
  reportSession(a, s.id, { seconds: 20, counting: true }, t0 + 40_000);
  assert.equal(s.seconds, 30, 'nothing while asking');
  assert.equal(sessionForExtension(a, t0 + 50_000).remaining, 870);
  notePresence(a, s.id, 'here', {}, t0 + 50_000);
  reportSession(a, s.id, { seconds: 20, counting: true }, t0 + 60_000);
  assert.ok(s.seconds >= 40 && s.seconds <= 45, `only the time since the answer (${s.seconds})`);
  const kept = s.seconds;
  notePresence(a, s.id, 'asking', {}, t0 + 60_000);
  const r = notePresence(a, s.id, 'away', { tabs: 2 }, t0 + 90_000);
  assert.equal(r.ended, true);
  assert.equal(s.open, false);
  assert.equal(s.endedBy, 'away');
  assert.equal(s.seconds, kept);
  assert.equal(notePresence(a, s.id, 'away', {}, t0 + 91_000).ended, false, 'a retry changes nothing');
});

test('an away session leaves the rest of the day open, and the site after it locked', () => {
  const duo = site({ id: 'd', name: 'Duolingo', after: { c: 'k' } });
  const sites = [site(), duo];
  const a = { practice: [] };
  const s = startSession(a, sites[0], d, t0);
  for (let i = 1; i <= 6; i += 1) reportSession(a, s.id, { seconds: 20 }, t0 + i * 20_000);
  reportSession(a, s.id, { end: 'away' }, t0 + 121_000);
  assert.equal(s.endedBy, 'away');
  const st = siteStatus(sites[0], a, { userId: 'c', day: d, sites });
  assert.equal(st.state, 'ready');
  assert.equal(st.remaining, 780);
  assert.equal(siteStatus(duo, a, { userId: 'c', day: d, sites }).state, 'locked');
});

test('a question nobody could answer (Chrome closed) counts as no answer; Done still works while asking', () => {
  const a = { practice: [] };
  const s = startSession(a, site(), d, t0);
  notePresence(a, s.id, 'asking', {}, t0 + 1000);
  reportSession(a, s.id, { seconds: 20 }, t0 + 20_000);
  assert.equal(s.open, true);
  reportSession(a, s.id, { seconds: 20 }, t0 + 2000 + CHECK_STALE * 1000);
  assert.equal(s.endedBy, 'away');
  const s2 = startSession(a, site(), d, t0 + 200_000);
  notePresence(a, s2.id, 'asking', {}, t0 + 201_000);
  reportSession(a, s2.id, { end: 'done' }, t0 + 205_000);
  assert.equal(s2.endedBy, 'done');
});

test('at the end of the time: force close ends the session, "let them finish" goes on up to the cap', () => {
  const run = (atEnd, rounds) => {
    const a = { practice: [] };
    const s = startSession(a, site({ atEnd }), d, t0);
    let t = t0;
    for (let i = 0; i < rounds && s.open; i += 1) reportSession(a, s.id, { seconds: 20, counting: true }, (t += 20_000));
    return { a, s, t };
  };
  const closed = run('close', 60);
  assert.equal(closed.s.endedBy, 'limit');
  assert.equal(closed.s.seconds, 900);
  assert.equal(sessionForExtension(closed.a, closed.t).closeTabs, true);

  const on = run('extend', 60);
  assert.equal(on.s.open, true);
  assert.equal(on.s.seconds, 1200);
  reportSession(on.a, on.s.id, { end: 'limit' }, on.t);
  assert.equal(on.s.open, true, 'an old page can’t end it at the limit');
  const v = sessionForExtension(on.a, on.t);
  assert.equal(v.overtime, true);
  assert.equal(v.closeTabs, false);
  reportSession(on.a, on.s.id, { end: 'done' }, on.t + 1000);
  assert.equal(siteStatus(site({ atEnd: 'extend' }), on.a, { userId: 'c', day: d }).state, 'used');

  const capped = run('extend', 2000);
  assert.equal(capped.s.endedBy, 'limit');
  assert.equal(capped.s.seconds, EXTEND_MAX_SECONDS);
  assert.equal(sessionForExtension(capped.a, capped.t), null, 'its tabs are never force closed');
});

test('atEnd: close unless chosen, kept when not sent', () => {
  assert.equal(cleanSite({ url: 'khanacademy.org' }, []).atEnd, 'close');
  assert.equal(cleanSite({ url: 'khanacademy.org', atEnd: 'nonsense' }, []).atEnd, 'close');
  assert.equal(cleanSite({ name: 'x' }, [], { url: 'https://a.com', atEnd: 'extend' }).atEnd, 'extend');
});

let server;
let base;
let dir;
let admin;
const call = async (cookie, method, url, body, headers = {}) => {
  const r = await fetch(base + url, { method, headers: { ...(cookie ? { cookie } : {}), 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-presence-'));
  const { app } = await createApp({ dataDir: dir, verifyLinks: false, log: { log() {} } });
  server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
  admin = await login(base, ADMIN);
});
after(async () => {
  server.close();
  await fs.rm(dir, { recursive: true, force: true });
});

test('API: parent settings, the extension asks and ends a session, the parent is told, export keeps it', async () => {
  const kid = (await call(admin, 'POST', '/api/admin/users', { name: 'Maya', email: 'maya@example.com', password: 'maya-pass-1' })).body.user;
  assert.deepEqual(kid.presence, { on: true, idleMinutes: 2, checkMinutes: 10 });
  const set = await call(admin, 'PATCH', `/api/admin/users/${kid.id}`, { presence: { idleMinutes: 4, checkMinutes: 15 } });
  assert.deepEqual(set.body.user.presence, { on: true, idleMinutes: 4, checkMinutes: 15 });
  const cookie = await login(base, { email: 'maya@example.com', password: 'maya-pass-1' });
  assert.equal((await call(cookie, 'GET', '/api/library')).body.me.presenceRules.idleSeconds, 240);
  assert.equal((await call(cookie, 'PATCH', `/api/admin/users/${kid.id}`, { presence: { on: false } })).status, 403, 'not by the child');

  const s1 = (await call(admin, 'POST', '/api/admin/practice', { url: 'https://www.khanacademy.org', name: 'Khan', childIds: [kid.id], atEnd: 'extend' })).body.site;
  assert.equal(s1.atEnd, 'extend');
  const { token } = (await call(admin, 'POST', `/api/admin/extension/${kid.id}/token`, {})).body;
  const auth = { Authorization: `Bearer ${token}` };
  const rep = (version) => call(null, 'POST', '/ext/report', { batch: `batch-${version}`, version, entries: [] }, auth);
  await rep('1.3.3');
  assert.equal((await call(cookie, 'GET', `/api/practice?day=${day}`)).body.extension.asks, false, 'an old extension can’t ask');
  await rep('1.4.0');
  assert.equal((await call(cookie, 'GET', `/api/practice?day=${day}`)).body.extension.asks, true);

  const { session } = (await call(cookie, 'POST', '/api/practice/sessions', { siteId: s1.id, day })).body;
  assert.equal((await call(null, 'GET', '/ext/practice', null, auth)).body.session.presence.idleSeconds, 240);
  assert.equal((await call(null, 'POST', `/ext/practice/${session.id}/presence`, { state: 'asking' })).status, 401);
  assert.equal((await call(null, 'POST', `/ext/practice/${session.id}/presence`, { state: 'x' }, auth)).status, 400);
  assert.equal((await call(null, 'POST', `/ext/practice/${session.id}/presence`, { state: 'asking' }, auth)).body.open, true);
  assert.ok((await call(cookie, 'POST', `/api/practice/sessions/${session.id}`, { seconds: 5 })).body.session.checking);
  assert.equal((await call(null, 'POST', `/ext/practice/${session.id}/presence`, { state: 'away', tabs: 1 }, auth)).body.ended, true);
  await call(cookie, 'POST', '/api/presence/away', { title: 'Leçon 1' });
  const feed = (await call(admin, 'GET', '/api/admin/feed?days=1&unread=1')).body.items.filter((n) => n.kind === 'away').map((n) => n.text);
  assert.equal(feed.length, 2);
  assert.match(feed[0], /Leçon 1/);
  assert.match(feed[1], /Khan/);

  await call(admin, 'PATCH', `/api/admin/users/${kid.id}`, { presence: { on: false } });
  assert.equal((await call(null, 'GET', '/ext/practice', null, auth)).body.session, null);
  const exp = (await call(admin, 'GET', '/api/export')).body;
  assert.equal(exp.practiceSites[0].atEnd, 'extend');
  assert.equal(exp.family[0].presence.on, false);
  await call(admin, 'DELETE', `/api/admin/practice/${s1.id}`);
  await call(admin, 'POST', '/api/import?mode=merge', exp);
  assert.equal((await call(admin, 'GET', '/api/practice')).body.sites[0].atEnd, 'extend');
});
