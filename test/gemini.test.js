import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { geminiConfig, msToNextQuotaDay } from '../lib/gemini.js';
import { login } from './helpers.js';

// A stand-in for generativelanguage.googleapis.com. `reply(fr, n)` says what the
// nth request gets: [status, body]. The error for a wrong key is the real one of
// 2026-12-26; the ones for limits follow Google's documented error details.
const KEY = 'AIzaTestKey_0123456789-abcdefghijkl';
const good = (text) => [200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Thinking…', thought: true }, { text }] } }] }];
const failed = (code, status, message, details = []) => [code, { error: { code, status, message, details } }];
const limit = (quotaId, retryDelay) => failed(429, 'RESOURCE_EXHAUSTED', 'You exceeded your current quota.', [
  { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId }] },
  ...(retryDelay ? [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay }] : []),
]);
const perMinute = () => limit('GenerateRequestsPerMinutePerProjectPerModel-FreeTier', '0.2s');
const perDay = () => limit('GenerateRequestsPerDayPerProjectPerModel-FreeTier', '30s');
let reply;
let requests = [];
const google = http.createServer(async (req, res) => {
  let raw = '';
  for await (const c of req) raw += c;
  const body = raw ? JSON.parse(raw) : null;
  const fr = body && /^French: (.*)/.exec(body.contents[0].parts[0].text)[1];
  requests.push({ url: req.url, key: req.headers['x-goog-api-key'], body, fr, raw });
  const [status, answer] = await reply(fr, requests.length);
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer));
});

const servers = [];
const logged = [];
const log = Object.fromEntries(['log', 'warn', 'error'].map((k) => [k, (...a) => logged.push(a.join(' '))]));
let baseUrl;
let dataDir;
let base;
let ctx;
let admin;
let kid;
let n = 0;

const start = async (dir, gemini) => {
  const c = await createApp({ dataDir: dir, verifyLinks: false, log, gemini, explainPace: { pause: [0, 0], wait: 0.05, maxWait: 0.1 } });
  const server = await new Promise((res) => { const s = c.app.listen(0, '127.0.0.1', () => res(s)); });
  servers.push(server);
  return { ...c, base: `http://127.0.0.1:${server.address().port}` };
};
const call = async (cookie, method, url, body, b = base) => {
  const r = await fetch(b + url, { method, headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const addVideo = async (lines) => {
  const id = `video${String((n += 1)).padStart(6, '0')}`;
  const { video } = (await call(admin, 'POST', '/api/videos/youtube', { url: `https://www.youtube.com/watch?v=${id}`, title: `Secret title ${id}` })).body;
  const loops = [];
  for (const [i, fr] of lines.entries()) loops.push((await call(admin, 'POST', `/api/videos/${video.id}/loops`, { a: i * 5, b: i * 5 + 3, ...(fr ? { fr, en: `English ${i}` } : {}) })).body.loop);
  return { ...video, loops };
};
const texts = async (v) => (await call(admin, 'GET', `/api/admin/explain/videos/${v.id}`)).body.texts;
const askUrl = (v, i = 0) => `/api/admin/explain/videos/${v.id}/loops/${v.loops[i].id}/ask`;
const runAll = (v, via = 'gemini') => call(admin, 'POST', '/api/admin/explain/run', { videoIds: [v.id], via });
const resume = (body = {}) => call(admin, 'POST', '/api/admin/explain/run/resume', body);
const until = async (what, fn) => {
  for (let i = 0; i < 200; i += 1) {
    const { run } = (await call(admin, 'GET', '/api/admin/explain')).body;
    if (fn(run)) return run;
    await new Promise((r) => { setTimeout(r, 25); });
  }
  throw new Error(`timed out: ${what}`);
};

before(async () => {
  await new Promise((res) => { google.listen(0, '127.0.0.1', res); });
  baseUrl = `http://127.0.0.1:${google.address().port}/v1beta`;
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-gem-'));
  ctx = await start(dataDir, { apiKey: KEY, model: 'gemini-3.8-flash', baseUrl, retryMs: 10 });
  base = ctx.base;
  admin = await login(base);
  await call(admin, 'POST', '/api/admin/users', { name: 'Maya', email: 'maya@example.com', password: 'maya-pass-1' });
  kid = await login(base, { email: 'maya@example.com', password: 'maya-pass-1' });
});
after(async () => {
  for (const s of [...servers, google]) {
    s.close();
    s.closeAllConnections();
  }
  await fs.rm(dataDir, { recursive: true, force: true });
});
beforeEach(() => {
  requests = [];
  reply = (fr) => good(`**Full Translation:** Meaning of ${fr}`);
});

test('the settings: key and model, tidied, never repeated in a message', () => {
  assert.deepEqual(geminiConfig({}), { apiKey: '', model: 'gemini-3.8-flash', problem: '' });
  assert.deepEqual(geminiConfig({ GEMINI_API_KEY: ` "${KEY}" `, GEMINI_MODEL: 'models/gemini-3.5-flash-lite' }), { apiKey: KEY, model: 'gemini-3.5-flash-lite', problem: '' });
  const bad = geminiConfig({ GEMINI_API_KEY: 'my secret\nkey that is wrong' });
  assert.equal(bad.apiKey, '');
  assert.match(bad.problem, /does not look like a key/);
  assert.ok(!bad.problem.includes('secret'));
});

test('a new day of the free limit starts at midnight in California', () => {
  const hours = (iso) => Math.round(msToNextQuotaDay(new Date(iso)) / 360_000) / 10;
  assert.equal(hours('2026-12-26T18:00:00Z'), 14);
  assert.equal(hours('2026-07-01T06:00:00Z'), 1);
  assert.equal(hours('2026-12-26T08:00:00Z'), 24);
});

test('one line: asked with the prompt, saved on the loop, only for the parent', async () => {
  const v = await addVideo(['Il fait beau.', '']);
  assert.equal((await call(kid, 'POST', askUrl(v))).status, 403);
  assert.equal(requests.length, 0);
  const r = await call(admin, 'POST', askUrl(v), { engine: 'gemini' });
  assert.equal(r.status, 200);
  assert.equal(r.body.explanation.text, '**Full Translation:** Meaning of Il fait beau.');
  const saved = (await texts(v))[v.loops[0].id];
  assert.deepEqual([saved.text, saved.by], [r.body.explanation.text, 'gemini']);
  const [q] = requests;
  assert.equal(q.url, '/v1beta/models/gemini-3.8-flash:generateContent');
  assert.equal(q.key, KEY);
  assert.match(q.body.systemInstruction.parts[0].text, /^Act as my French tutor[^]*maths or physics/);
  assert.equal(q.body.contents[0].parts[0].text, 'French: Il fait beau.\nEnglish: English 0', 'the line and nothing else');
  assert.ok(!/Secret title|Maya|Parent|example\.com/.test(q.raw));
  assert.equal((await call(admin, 'POST', askUrl(v, 1), { engine: 'gemini' })).status, 400, 'no French text');
});

test('pressed twice: asked once', async () => {
  const v = await addVideo(['Deux fois.']);
  const both = await Promise.all([call(admin, 'POST', askUrl(v), { engine: 'gemini' }), call(admin, 'POST', askUrl(v), { engine: 'gemini' })]);
  assert.deepEqual(both.map((r) => r.status), [200, 200]);
  assert.equal(requests.length, 1);
});

test('every problem has its own message, and none holds the key', async () => {
  const v = await addVideo(['Problème.']);
  const cases = [
    [failed(400, 'INVALID_ARGUMENT', 'API key not valid. Please pass a valid API key.', [{ reason: 'API_KEY_INVALID' }]), 424, /does not accept the Gemini key/],
    [failed(403, 'PERMISSION_DENIED', `Your API key ${KEY} was reported as leaked.`), 424, /reported as leaked/],
    [failed(404, 'NOT_FOUND', 'models/x is not found'), 424, /no model called gemini-3\.8-flash.*GEMINI_MODEL/],
    [failed(429, 'RESOURCE_EXHAUSTED', 'Quota exceeded, limit: 0, model: x'), 424, /no free use/],
    [perMinute(), 429, /Try again in 1 seconds|Try again in/],
    [perDay(), 429, /Today’s limit/],
    [failed(503, 'UNAVAILABLE', 'overloaded'), 429, /overloaded/],
    [failed(500, 'INTERNAL', 'oops'), 424, /had a problem \(500\)/],
    [[200, { promptFeedback: { blockReason: 'SAFETY' } }], 424, /filter refused/],
    [[200, { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'half' }] } }] }], 424, /cut off/],
    [[200, {}], 424, /empty answer/],
  ];
  for (const [answer, status, message] of cases) {
    reply = () => answer;
    const r = await call(admin, 'POST', askUrl(v), { engine: 'gemini' });
    assert.equal(r.status, status, message);
    assert.match(r.body.error, message);
    assert.ok(!r.body.error.includes(KEY));
  }
  assert.deepEqual(await texts(v), {});
  reply = () => [200, {}];
  assert.equal((await call(admin, 'POST', '/api/admin/explain/gemini/check', {})).status, 200);
  assert.equal(requests.at(-1).url, '/v1beta/models/gemini-3.8-flash');
  assert.equal((await call(kid, 'POST', '/api/admin/explain/gemini/check', {})).status, 403);
});

test('a whole video: skips what is saved, waits when Google says so, notes a line that fails', async () => {
  const v = await addVideo(['Un.', 'Deux.', '', 'Deux.', 'Trois.', 'Quatre.']);
  await call(admin, 'PUT', `/api/admin/explain/videos/${v.id}/loops/${v.loops[0].id}`, { text: 'Mine.' });
  const tries = {};
  reply = (fr) => {
    tries[fr] = (tries[fr] || 0) + 1;
    if (fr === 'Deux.' && tries[fr] === 1) return perMinute();
    if (fr === 'Trois.' && tries[fr] < 3) return failed(503, 'UNAVAILABLE', 'overloaded');
    if (fr === 'Quatre.') return failed(500, 'INTERNAL', 'oops');
    return good(`Meaning of ${fr}`);
  };
  assert.equal((await runAll(v)).body.added, 3);
  let run = await until('finished', (r) => r.state === 'finished');
  assert.deepEqual([run.via, run.done, run.failed, run.failures[0].fr], ['gemini', 2, 1, 'Quatre.']);
  assert.deepEqual(tries, { 'Deux.': 2, 'Trois.': 3, 'Quatre.': 3 });
  const saved = await texts(v);
  assert.equal(saved[v.loops[0].id].text, 'Mine.');
  assert.equal(saved[v.loops[3].id].text, 'Meaning of Deux.');
  reply = (fr) => good(`Meaning of ${fr}`);
  await resume({ retry: true });
  run = await until('retried', (r) => r.state === 'finished' && r.done === 3);
  assert.equal(run.failed, 0);
});

test('the limit of the day: waits, survives a restart, and can go on with Chrome or be tried now', async () => {
  const v = await addVideo(['Lundi.', 'Mardi.', 'Mercredi.']);
  reply = (fr) => (fr === 'Lundi.' ? good('Monday.') : perDay());
  await runAll(v);
  const run = await until('waiting', (r) => r.waitUntil);
  assert.deepEqual([run.active, run.state, run.done, run.failed, run.left], [true, 'waiting', 1, 0, 2]);
  assert.match(run.reason, /Today’s limit/);
  const wait = Date.parse(run.waitUntil) - Date.now();
  assert.ok(wait > 60_000 && wait <= 24 * 3600_000 + 4 * 60_000);

  // The Chrome extension gets nothing while Gemini does it, and goes on when you say so.
  assert.equal(await ctx.explanations.next('chrome-1'), null);
  assert.equal((await resume({ via: 'other' })).status, 400);
  await resume({ via: 'chrome' });
  const item = await ctx.explanations.next('chrome-1');
  assert.match(item.url, /^https:\/\/www\.google\.com\/search/);
  await ctx.explanations.result(item.id, { text: 'Tuesday.' });
  assert.equal((await texts(v))[v.loops[1].id].by, 'google');

  // Back to Gemini, which has no requests left; Owntube is started again: it still waits.
  await resume({ via: 'gemini' });
  await until('waiting again', (r) => r.waitUntil);
  const copy = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-gem2-'));
  await fs.cp(dataDir, copy, { recursive: true });
  const asked = requests.length;
  const again = await start(copy, { apiKey: KEY, model: 'gemini-3.8-flash', baseUrl, retryMs: 10 });
  await new Promise((r) => { setTimeout(r, 150); });
  assert.equal(requests.length, asked, 'it keeps to the wait');
  assert.equal(again.explanations.run().state, 'waiting');
  await fs.rm(copy, { recursive: true, force: true });

  reply = () => good('Wednesday.');
  await resume(); // Try now
  await until('finished', (r) => r.state === 'finished' && r.done === 3);
});

test('stop: the answer on its way is saved, nothing more is asked; a refused key ends the run', async () => {
  const v = await addVideo(['Rouge.', 'Vert.', 'Bleu.']);
  let release;
  const held = new Promise((r) => { release = r; });
  reply = async (fr) => {
    await held;
    return good(`Colour ${fr}`);
  };
  await runAll(v);
  while (!requests.length) await new Promise((r) => { setTimeout(r, 10); });
  await call(admin, 'POST', '/api/admin/explain/run/stop', {});
  release();
  await until('saved', (r) => r.done === 1);
  assert.equal(requests.length, 1);
  assert.equal((await texts(v))[v.loops[0].id].text, 'Colour Rouge.');

  reply = () => failed(400, 'INVALID_ARGUMENT', 'API key not valid.', [{ reason: 'API_KEY_INVALID' }]);
  await resume();
  const run = await until('blocked', (r) => r.state === 'blocked');
  assert.match(run.reason, /does not accept the Gemini key/);
  assert.deepEqual([run.left, run.failed], [2, 0]);
});

test('without a key: a clear message, and the Chrome way still works', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-gem3-'));
  const own = await start(dir, geminiConfig({}));
  const cookie = await login(own.base);
  const c = (m, url, body) => call(cookie, m, url, body, own.base);
  const { video } = (await c('POST', '/api/videos/youtube', { url: 'https://www.youtube.com/watch?v=nokeynokey1', title: 'x' })).body;
  const { loop } = (await c('POST', `/api/videos/${video.id}/loops`, { a: 1, b: 2, fr: 'Oui.' })).body;
  assert.equal((await c('GET', '/api/admin/explain')).body.gemini.on, false);
  const r = await c('POST', `/api/admin/explain/videos/${video.id}/loops/${loop.id}/ask`, { engine: 'gemini' });
  assert.deepEqual([r.status, /No Gemini key is set/.test(r.body.error)], [424, true]);
  assert.equal((await c('POST', '/api/admin/explain/run', { videoIds: [video.id], via: 'gemini' })).status, 400);
  assert.equal((await c('POST', '/api/admin/explain/run', { videoIds: [video.id] })).body.run.via, 'chrome');
  assert.equal(requests.length, 0);
  await fs.rm(dir, { recursive: true, force: true });
});

test('the key is in no file, export, page or log', async () => {
  for (const f of await fs.readdir(dataDir, { recursive: true, withFileTypes: true })) {
    if (f.isFile()) assert.ok(!(await fs.readFile(path.join(f.parentPath, f.name), 'utf8')).includes(KEY), f.name);
  }
  for (const url of ['/api/admin/explain', '/api/library', '/api/export']) {
    const r = await fetch(base + url, { headers: { cookie: admin } });
    assert.equal(r.status, 200, url);
    assert.ok(!(await r.text()).includes(KEY), url);
  }
  assert.ok(!logged.join('\n').includes(KEY));
});
