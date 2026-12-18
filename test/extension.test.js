import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { login } from './helpers.js';
import { serverDay } from '../lib/tracking.js';
import { cleanDomain, readReport, addSiteTime, readVisits, addVisits, recentVisits, ExtensionError } from '../lib/extension.js';

let server;
let base;
let dataDir;
let ctx;
let admin;
let kid;
const day = serverDay();

const call = async (cookie, method, url, body, headers = {}) => {
  const r = await fetch(base + url, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, headers: r.headers, body: await r.json().catch(() => null) };
};
const report = (token, body) => call(null, 'POST', '/ext/report', body, { Authorization: `Bearer ${token}`, Origin: 'chrome-extension://abcdefghijklmnop' });

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-ext-'));
  // A PIN is set: extension reports use their token instead.
  ctx = await createApp({ dataDir, verifyLinks: false, accessPin: '2468', log: { log() {} } });
  await new Promise((resolve) => {
    server = ctx.app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
  admin = await login(base);
  const child = { name: 'Maya', email: 'maya@example.com', password: 'maya-pass-1' };
  kid = (await call(admin, 'POST', '/api/admin/users', child)).body.user;
  kid.cookie = await login(base, child);
});
after(async () => {
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('domains only: anything else is cut down or refused', () => {
  assert.equal(cleanDomain('https://www.KhanAcademy.org/math/algebra?x=1'), 'khanacademy.org');
  assert.equal(cleanDomain('www.duolingo.com'), 'duolingo.com');
  assert.equal(cleanDomain('192.168.1.1'), '192.168.1.1');
  assert.equal(cleanDomain('not a domain/with path'), null);
  assert.equal(cleanDomain('javascript:alert(1)'), null);
  const r = readReport({ batch: 'abcdefgh12', entries: [{ day, domain: 'https://youtube.com/watch?v=secret', seconds: 30, title: 'x' }, { day, domain: 'youtube.com', seconds: 30 }, { day: 'yesterday', domain: 'a.com', seconds: 5 }] });
  assert.deepEqual(r.entries, [{ day, domain: 'youtube.com', seconds: 60 }], 'same domain added up; bad day dropped; no path or title kept');
  assert.throws(() => readReport({ entries: [{ day, domain: 'a.com', seconds: 86400 }, { day, domain: 'b.com', seconds: 86400 }] }), ExtensionError);
  const a = { sites: {} };
  addSiteTime(a, [{ day, domain: 'a.com', seconds: 80000 }, { day, domain: 'b.com', seconds: 80000 }]);
  assert.equal(a.sites[day]['b.com'], 86400 - 80000, 'never more than 24 h in a day');
});

test('the parent makes a token; the extension reports with it; the dashboard shows the time', async () => {
  assert.equal((await call(kid.cookie, 'POST', `/api/admin/extension/${kid.id}/token`, {})).status, 403, 'children can’t make tokens');
  const { body } = await call(admin, 'POST', `/api/admin/extension/${kid.id}/token`, {});
  assert.match(body.token, /^otx_/);
  assert.equal(body.status.state, 'waiting');
  const stored = await fs.readFile(path.join(dataDir, 'extension.json'), 'utf8');
  assert.ok(!stored.includes(body.token), 'only a hash of the token is stored');

  assert.equal((await report('otx_wrong', { entries: [] })).status, 401);
  // Preflight from the extension.
  const pre = await fetch(`${base}/ext/report`, { method: 'OPTIONS', headers: { Origin: 'chrome-extension://abcdefghijklmnop', 'Access-Control-Request-Method': 'POST' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), 'chrome-extension://abcdefghijklmnop');

  // Before the child read the notice: a heartbeat only.
  let r = await report(body.token, { batch: 'batch000001', version: '1.0.0', acknowledged: false, entries: [] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.child, 'Maya');
  assert.match(r.body.bye, /^\/ext\/bye\/[a-f0-9]+$/);
  let st = (await call(admin, 'GET', '/api/admin/extension')).body.children[0].status;
  assert.equal(st.state, 'unread');

  const batch = { batch: 'batch000002', version: '1.0.0', acknowledged: true, entries: [{ day, domain: 'khanacademy.org', seconds: 600 }, { day, domain: 'youtube.com', seconds: 120 }] };
  assert.equal((await report(body.token, batch)).status, 200);
  assert.equal((await report(body.token, batch)).status, 200, 'a retry is accepted…');
  const dash = (await call(admin, 'GET', `/api/admin/dashboard?day=${day}&days=7`)).body;
  const sites = dash.people.find((p) => p.user.id === kid.id).sites;
  assert.deepEqual(sites.domains, [{ domain: 'khanacademy.org', seconds: 600 }, { domain: 'youtube.com', seconds: 120 }], '…but counted once');
  assert.equal(sites.today, 720);
  assert.equal(sites.extension.state, 'ok');
  assert.equal(sites.extension.alert, false);
  assert.equal(dash.people.find((p) => p.user.role === 'admin').sites, null);

  // Export carries it.
  const exp = (await call(admin, 'GET', '/api/export')).body;
  assert.equal(exp.family[0].activity.sites[day]['khanacademy.org'], 600);

  // Removing the extension: Chrome opens the bye page; the parent is told.
  const bye = await fetch(base + r.body.bye);
  assert.equal(bye.status, 200);
  assert.match(await bye.text(), /was removed/);
  st = (await call(admin, 'GET', '/api/admin/extension')).body.children[0].status;
  assert.equal(st.state, 'removed');
  assert.equal(st.alert, true);
  const feed = (await call(admin, 'GET', '/api/admin/family')).body.notifications;
  assert.ok(feed.some((n) => n.kind === 'extension' && /removed/.test(n.text)));

  // Quiet while the child uses Owntube: flagged.
  await report(body.token, { batch: 'batch000003', entries: [] });
  ctx.extension.store.data.children[kid.id].lastReportAt = new Date(Date.now() - 60 * 60_000).toISOString();
  await call(kid.cookie, 'GET', '/api/library');
  st = (await call(admin, 'GET', '/api/admin/extension')).body.children[0].status;
  assert.equal(st.state, 'quiet');
  assert.equal(st.alert, true);

  // A new token replaces the old one; disconnecting stops it.
  const second = (await call(admin, 'POST', `/api/admin/extension/${kid.id}/token`, {})).body.token;
  assert.equal((await report(body.token, { entries: [] })).status, 401);
  assert.equal((await report(second, { entries: [] })).status, 200);
  await call(admin, 'DELETE', `/api/admin/extension/${kid.id}`);
  assert.equal((await report(second, { entries: [] })).status, 401);
});

test('visits: start and end of each stretch, a visit going on only moves its end', () => {
  const now = Date.parse('2026-12-18T20:00:00Z');
  const t = (min) => now - min * 60_000;
  const read = readVisits(
    [
      { id: 'visit000001', domain: 'https://www.khanacademy.org/math', from: t(30), to: t(20) },
      { id: 'visit000002', domain: 'youtube.com', from: new Date(t(20)).toISOString(), to: new Date(t(19)).toISOString() },
      { id: 'bad', domain: 'x.org', from: t(5), to: t(4) }, // id too short
      { id: 'visit000003', domain: 'x.org', from: t(4), to: t(5) }, // ends before it starts
      { id: 'visit000004', domain: 'x.org', from: t(-60), to: t(-61) }, // in the future
      { id: 'visit000005', domain: 'not a domain', from: t(5), to: t(4) },
    ],
    now,
  );
  assert.deepEqual(read.map((v) => [v.id, v.domain]), [['visit000001', 'khanacademy.org'], ['visit000002', 'youtube.com']]);
  assert.equal(read[0].from, '2026-12-18T19:30:00.000Z');
  assert.equal(read[0].to, '2026-12-18T19:40:00.000Z');
  const a = {};
  addVisits(a, read, now);
  // The Khan visit went on: sent again with a later end.
  addVisits(a, [{ ...read[0], to: new Date(t(10)).toISOString() }, { id: 'visit000006', domain: 'duolingo.com', from: new Date(t(9)).toISOString(), to: new Date(t(2)).toISOString() }], now);
  assert.equal(a.visits.length, 3);
  assert.equal(a.visits[0].to, '2026-12-18T19:50:00.000Z');
  // Old visits are dropped.
  addVisits(a, [{ id: 'visit000007', domain: 'old.org', from: '2026-01-01T00:00:00.000Z', to: '2026-01-01T00:10:00.000Z' }], now);
  assert.equal(a.visits.length, 3);
  const r = recentVisits(a, new Date(t(15)).toISOString());
  assert.deepEqual(r.visits.map((v) => v.domain), ['duolingo.com', 'khanacademy.org'], 'newest first, ended after `since`');
});

test('the extension reports visits; the dashboard lists them with from and to', async () => {
  const { token } = (await call(admin, 'POST', `/api/admin/extension/${kid.id}/token`, {})).body;
  const from = new Date(Date.now() - 20 * 60_000).toISOString();
  const to = new Date(Date.now() - 5 * 60_000).toISOString();
  const later = new Date(Date.now() - 60_000).toISOString();
  const first = { batch: 'visits00001', version: '1.2.0', entries: [{ day, domain: 'duolingo.com', seconds: 900 }], visits: [{ id: 'visitAAAAAA1', domain: 'duolingo.com', from, to }] };
  assert.equal((await report(token, first)).status, 200);
  assert.equal((await report(token, first)).status, 200, 'a retry');
  assert.equal((await report(token, { batch: 'visits00002', entries: [], visits: [{ id: 'visitAAAAAA1', domain: 'duolingo.com', from, to: later }] })).status, 200);
  const sites = (await call(admin, 'GET', `/api/admin/dashboard?day=${day}&days=7`)).body.people.find((p) => p.user.id === kid.id).sites;
  const duo = sites.visits.filter((v) => v.domain === 'duolingo.com');
  assert.equal(duo.length, 1, 'one entry per visit');
  assert.equal(duo[0].from, from);
  assert.equal(duo[0].to, later);
  // Export and import keep them.
  const exp = (await call(admin, 'GET', '/api/export')).body;
  assert.equal(exp.family[0].activity.visits.length, 1);
  const r = await call(admin, 'POST', '/api/import?mode=merge', exp);
  assert.equal(r.status, 200);
  const again = (await call(admin, 'GET', `/api/admin/dashboard?day=${day}&days=7`)).body.people.find((p) => p.user.id === kid.id).sites;
  assert.equal(again.visits.length, 1, 'not doubled by a merge');
});
