import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { login } from './helpers.js';
import { serverDay } from '../lib/tracking.js';
import { cleanSite, startSession, reportSession, closeStale, practiceSummary, siteStatus, orderLoop, upgradeSite, sessionForExtension, noteTabsClosed, PracticeError, STALE_AFTER } from '../lib/practice.js';

let server;
let base;
let dataDir;
let admin;
let maya;
let leo;
const day = serverDay();

const call = async (cookie, method, url, body, headers = {}) => {
  const r = await fetch(base + url, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, headers: r.headers, body: await r.json().catch(() => null) };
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

test('daily limits: minutes and sessions a day, order between sites', () => {
  const t0 = Date.parse('2026-12-18T15:00:00Z');
  const d = '2026-12-18';
  const khan = { id: 'k', name: 'Khan', url: 'https://www.khanacademy.org', childIds: ['c1', 'c2'], maxMinutes: 15, sessionsPerDay: 1, after: {} };
  const duo = { id: 'd', name: 'Duolingo', url: 'https://www.duolingo.com', childIds: ['c1', 'c2'], maxMinutes: 15, sessionsPerDay: 1, after: { c1: 'k' } };
  const sites = [khan, duo];
  const a = { practice: [] };
  // Duolingo waits for Khan, for c1 only.
  assert.equal(siteStatus(duo, a, { userId: 'c1', day: d, sites }).state, 'locked');
  assert.equal(siteStatus(duo, a, { userId: 'c1', day: d, sites }).lockedBy.name, 'Khan');
  assert.equal(siteStatus(duo, a, { userId: 'c2', day: d, sites }).state, 'ready');
  const st = siteStatus(khan, a, { userId: 'c1', day: d, sites });
  assert.equal(st.state, 'ready');
  assert.equal(st.remaining, 900);
  // A session gets what is left of today's minutes.
  const s = startSession(a, khan, d, t0, { limitSeconds: st.remaining });
  assert.equal(siteStatus(khan, a, { userId: 'c1', day: d, sites }).state, 'running');
  assert.equal(siteStatus(duo, a, { userId: 'c1', day: d, sites }).state, 'locked', 'still locked while Khan runs');
  let t = t0;
  for (let i = 0; i < 60 && s.open; i++) reportSession(a, s.id, { seconds: 20, counting: true }, (t += 20_000));
  assert.equal(s.endedBy, 'limit');
  assert.equal(s.seconds, 900);
  assert.equal(siteStatus(khan, a, { userId: 'c1', day: d, sites }).state, 'used');
  assert.equal(siteStatus(duo, a, { userId: 'c1', day: d, sites }).state, 'ready', 'Khan finished: Duolingo opens');
  // Tomorrow everything opens again (and the order applies again).
  assert.equal(siteStatus(khan, a, { userId: 'c1', day: '2026-12-19', sites }).state, 'ready');
  assert.equal(siteStatus(duo, a, { userId: 'c1', day: '2026-12-19', sites }).state, 'locked');

  // One session a day: pressing Done after a few minutes uses it up; a few seconds don't.
  const b = { practice: [] };
  const s1 = startSession(b, duo, d, t0, { limitSeconds: 900 });
  reportSession(b, s1.id, { seconds: 10, end: 'done' }, t0 + 10_000);
  assert.equal(siteStatus(duo, b, { userId: 'c2', day: d, sites }).state, 'ready', 'under a minute: not counted as the session');
  const s2 = startSession(b, duo, d, t0 + 20_000, { limitSeconds: 890 });
  for (let i = 1; i <= 6; i++) reportSession(b, s2.id, { seconds: 20 }, t0 + 20_000 + i * 20_000);
  reportSession(b, s2.id, { end: 'done' }, t0 + 160_000);
  const after = siteStatus(duo, b, { userId: 'c2', day: d, sites });
  assert.equal(after.state, 'used');
  assert.equal(after.sessionsLeft, 0);
  assert.ok(after.remaining > 0, 'minutes are left, but not sessions');

  // The page's clock reaching the limit first closes the session as "limit".
  const c = { practice: [] };
  const s3 = startSession(c, khan, d, t0, { limitSeconds: 60 });
  reportSession(c, s3.id, { seconds: 20 }, t0 + 20_000);
  reportSession(c, s3.id, { seconds: 20, end: 'limit' }, t0 + 40_000);
  assert.equal(s3.endedBy, 'limit');
});

test('order: validated, circles refused, old sites upgraded', () => {
  const khan = { id: 'k', name: 'Khan', url: 'https://k.org/', childIds: ['c1'], after: {} };
  const only2 = { id: 'x', name: 'Other', url: 'https://x.org/', childIds: ['c2'], after: {} };
  const clean = cleanSite({ url: 'duolingo.com', childIds: ['c1'], after: { c1: 'k', c9: 'k' } }, ['c1', 'c2'], {}, [khan, only2]);
  assert.deepEqual(clean.after, { c1: 'k' }, 'only children who see the site');
  assert.equal(clean.maxMinutes, 15);
  assert.equal(clean.sessionsPerDay, 1);
  assert.throws(() => cleanSite({ url: 'duolingo.com', childIds: ['c1'], after: { c1: 'x' } }, ['c1', 'c2'], {}, [khan, only2]), /isn’t shown/);
  // Khan after Duolingo while Duolingo is after Khan: a circle.
  const duo = { id: 'd', name: 'Duolingo', url: 'https://d.org/', childIds: ['c1'], after: { c1: 'k' } };
  assert.throws(() => cleanSite({ after: { c1: 'd' } }, ['c1'], khan, [khan, duo]), /circle/);
  assert.deepEqual(orderLoop([khan, duo]), null);
  assert.deepEqual(orderLoop([{ ...khan, after: { c1: 'd' } }, duo]), ['Khan', 'Duolingo', 'Khan']);
  // Sites from before daily limits.
  assert.deepEqual(upgradeSite({ id: 'a', maxMinutes: 60 }), { id: 'a', maxMinutes: 60, sessionsPerDay: 1, after: {} }, 'an hour set by the parent stays an hour');
  assert.equal(upgradeSite({ id: 'a' }).maxMinutes, 15, 'no limit at all gets the default');
  assert.equal(upgradeSite({ id: 'a', maxMinutes: 30 }).maxMinutes, 30, 'a limit the parent chose stays');
  assert.equal(upgradeSite({ id: 'a', maxMinutes: 60, sessionsPerDay: 2 }).maxMinutes, 60, 'already upgraded');
});

test('extension view: time left while running, then close the tabs once', () => {
  const t0 = Date.parse('2026-12-18T15:00:00Z');
  const a = { practice: [] };
  assert.equal(sessionForExtension(a, t0), null);
  const s = startSession(a, { id: 'k', name: 'Khan', url: 'https://www.khanacademy.org', maxMinutes: 15 }, '2026-12-18', t0, { limitSeconds: 600 });
  reportSession(a, s.id, { seconds: 20, counting: true }, t0 + 20_000);
  const v = sessionForExtension(a, t0 + 30_000);
  assert.equal(v.host, 'khanacademy.org');
  assert.equal(v.open, true);
  assert.equal(v.remaining, 600 - 20 - 10, 'the 10 s since the last report count while the page says it counts');
  assert.deepEqual(v.reminders, [5, 2, 1]);
  reportSession(a, s.id, { counting: false }, t0 + 40_000);
  assert.equal(sessionForExtension(a, t0 + 50_000).remaining, 580, 'paused: nothing added since the last report');
  assert.equal(sessionForExtension(a, t0 + 50_000).counting, false);
  // Done (not the limit): nothing to close.
  reportSession(a, s.id, { end: 'done' }, t0 + 60_000);
  assert.equal(sessionForExtension(a, t0 + 61_000), null);
  assert.throws(() => noteTabsClosed(a, s.id, 1), PracticeError);
  // The limit: close once, then nothing more.
  const s2 = startSession(a, { id: 'k', name: 'Khan', url: 'https://www.khanacademy.org', maxMinutes: 15 }, '2026-12-18', t0 + 100_000, { limitSeconds: 30 });
  reportSession(a, s2.id, { seconds: 30 }, t0 + 130_000);
  const end = sessionForExtension(a, t0 + 140_000);
  assert.equal(end.closeTabs, true);
  assert.equal(noteTabsClosed(a, s2.id, 2, t0 + 150_000).first, true);
  assert.equal(noteTabsClosed(a, s2.id, 2, t0 + 151_000).first, false);
  assert.equal(sessionForExtension(a, t0 + 152_000), null);
  assert.equal(practiceSummary(a, { day: '2026-12-18', days: ['2026-12-18'], week: ['2026-12-18'] }).recent[0].tabsClosedAt !== null, true);
});

test('server: order lock, one session a day, and the extension closing the tab', async () => {
  const khan = (await call(admin, 'POST', '/api/admin/practice', { name: 'Khan Academy', url: 'https://www.khanacademy.org', childIds: [leo.id] })).body.site;
  assert.equal(khan.maxMinutes, 15);
  assert.equal(khan.sessionsPerDay, 1);
  const duo = (await call(admin, 'POST', '/api/admin/practice', { name: 'Duo', url: 'https://www.duolingo.com', childIds: [leo.id], after: { [leo.id]: khan.id } })).body.site;
  assert.deepEqual(duo.after, { [leo.id]: khan.id });
  // A circle is refused.
  const loop = await call(admin, 'PATCH', `/api/admin/practice/${khan.id}`, { after: { [leo.id]: duo.id } });
  assert.equal(loop.status, 400);
  assert.match(loop.body.error, /circle/);

  const list = (await call(leo.cookie, 'GET', `/api/practice?day=${day}`)).body;
  const byName = Object.fromEntries(list.sites.map((s) => [s.name, s]));
  assert.equal(byName.Duo.status.state, 'locked');
  assert.equal(byName.Duo.status.lockedBy.name, 'Khan Academy');
  assert.equal(byName.Duo.after, undefined, 'children don’t get the parent’s settings');
  assert.equal(list.extension.linked, false);
  const locked = await call(leo.cookie, 'POST', '/api/practice/sessions', { siteId: duo.id, day });
  assert.equal(locked.status, 403);
  assert.match(locked.body.error, /after you finish Khan Academy/);

  // Leo's extension token; the extension sees the running session.
  const { token } = (await call(admin, 'POST', `/api/admin/extension/${leo.id}/token`)).body;
  const ext = (method, url, body) => call(null, method, url, body, { Authorization: `Bearer ${token}`, Origin: 'chrome-extension://abcdefghijklmnop' });
  assert.equal((await call(null, 'GET', '/ext/practice', null, { Authorization: 'Bearer otx_nope' })).status, 401);
  assert.equal((await ext('GET', '/ext/practice')).body.session, null);

  const started = (await call(leo.cookie, 'POST', '/api/practice/sessions', { siteId: khan.id, day })).body.session;
  assert.equal(started.limitSeconds, 900);
  // Starting again while it runs returns the same session.
  assert.equal((await call(leo.cookie, 'POST', '/api/practice/sessions', { siteId: khan.id, day })).body.session.id, started.id);
  const seen = await ext('GET', '/ext/practice');
  assert.equal(seen.headers.get('access-control-allow-origin'), 'chrome-extension://abcdefghijklmnop');
  assert.equal(seen.body.session.id, started.id);
  assert.equal(seen.body.session.host, 'khanacademy.org');
  assert.ok(seen.body.session.remaining <= 900);
  assert.equal((await ext('POST', `/ext/practice/${started.id}/closed`, { tabs: 1 })).status, 409, 'not before the time is up');

  // Time is up (the page's clock says so).
  const ended = (await call(leo.cookie, 'POST', `/api/practice/sessions/${started.id}`, { seconds: 2, end: 'limit' })).body.session;
  assert.equal(ended.endedBy, 'limit');
  const closeIt = (await ext('GET', '/ext/practice')).body.session;
  assert.equal(closeIt.closeTabs, true);
  assert.equal((await ext('POST', `/ext/practice/${started.id}/closed`, { tabs: 1 })).status, 200);
  assert.equal((await ext('GET', '/ext/practice')).body.session, null);
  const feed = (await call(admin, 'GET', `/api/admin/dashboard?day=${day}&days=7`)).body.notifications;
  assert.ok(feed.some((n) => /closed its tab/.test(n.text)), 'the parent is told');

  // Khan is finished for today (one session), so Duo opens; Khan can't start again.
  const after = Object.fromEntries((await call(leo.cookie, 'GET', `/api/practice?day=${day}`)).body.sites.map((s) => [s.name, s.status.state]));
  assert.deepEqual(after, { 'Khan Academy': 'used', Duo: 'ready' });
  const again = await call(leo.cookie, 'POST', '/api/practice/sessions', { siteId: khan.id, day });
  assert.equal(again.status, 403);
  assert.match(again.body.error, /opens again tomorrow/);
  assert.equal((await call(leo.cookie, 'POST', '/api/practice/sessions', { siteId: duo.id, day })).status, 201);

  // Export keeps the order; removing Khan frees Duo.
  const exp = (await call(admin, 'GET', '/api/export')).body;
  const duoExp = exp.practiceSites.find((x) => x.name === 'Duo');
  assert.deepEqual(duoExp.after, [{ childEmail: 'leo@example.com', url: 'https://www.khanacademy.org/' }]);
  assert.equal(duoExp.sessionsPerDay, 1);
  await call(admin, 'DELETE', `/api/admin/practice/${khan.id}`);
  const duoNow = (await call(admin, 'GET', '/api/practice')).body.sites.find((x) => x.id === duo.id);
  assert.deepEqual(duoNow.after, {});
  await call(admin, 'DELETE', `/api/admin/practice/${duo.id}`);
});

test('each site keeps its own daily minutes, also after a restart (one at 15 does not cap the others)', async () => {
  const duo = (await call(admin, 'POST', '/api/admin/practice', { name: 'Duolingo', url: 'https://www.duolingo.com', childIds: [leo.id], maxMinutes: 15 })).body.site;
  const khan = (await call(admin, 'POST', '/api/admin/practice', { name: 'Khan', url: 'https://www.khanacademy.org/math', childIds: [leo.id], maxMinutes: 60 })).body.site;
  // A second server on the same data folder reads family.json afresh.
  const ctx2 = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  const s2 = await new Promise((resolve) => {
    const s = ctx2.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const sites = ctx2.family.store.data.practice;
    assert.equal(sites.find((x) => x.id === duo.id).maxMinutes, 15);
    assert.equal(sites.find((x) => x.id === khan.id).maxMinutes, 60);
  } finally {
    s2.close();
  }
  const list = (await call(leo.cookie, 'GET', `/api/practice?day=${day}`)).body.sites;
  assert.equal(list.find((x) => x.id === khan.id).status.remaining, 3600);
  assert.equal(list.find((x) => x.id === duo.id).status.remaining, 900);
  const started = await call(leo.cookie, 'POST', '/api/practice/sessions', { siteId: khan.id, day });
  assert.equal(started.body.session.limitSeconds, 3600);
  await call(leo.cookie, 'POST', `/api/practice/sessions/${started.body.session.id}`, { seconds: 1, end: 'done' });
  await call(admin, 'DELETE', `/api/admin/practice/${duo.id}`);
  await call(admin, 'DELETE', `/api/admin/practice/${khan.id}`);
});
