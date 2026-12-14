import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { login } from './helpers.js';
import { serverDay } from '../lib/tracking.js';
import { cleanDomain, readReport, addSiteTime, ExtensionError } from '../lib/extension.js';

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
