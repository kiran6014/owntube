import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { Explanations } from '../lib/explanations.js';
import { login } from './helpers.js';

// A stand-in for http://api.readyserver.ai/v1, after its documentation of
// 2026-12-26 (OpenAI format, streamed by vLLM). `reply(res, n)` answers the nth question.
let reply;
let requests = [];
const stream = (res, text, { finish = 'stop', thinking = '' } = {}) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const send = (delta, finish_reason = null) => `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
  const all = Buffer.from([send({ role: 'assistant', content: '' }), thinking && send({ reasoning: thinking }), ...text.match(/[^]{1,7}/g).map((content) => send({ content })), finish && send({}, finish), finish && 'data: [DONE]\n\n'].filter(Boolean).join(''));
  // Cut at odd places, also inside a letter with an accent.
  for (let i = 0; i < all.length; i += 11) res.write(all.subarray(i, i + 11));
  res.end();
};
const fail = (res, status, message = 'x', headers = {}) => res.writeHead(status, { 'Content-Type': 'application/json', ...headers }).end(JSON.stringify({ error: { message } }));
const service = http.createServer(async (req, res) => {
  let raw = '';
  for await (const c of req) raw += c;
  if (req.url === '/v1/models') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'qwen3.6-27b' }] }));
  requests.push({ url: req.url, body: JSON.parse(raw), raw });
  return reply(res, requests.length);
});

let dataDir;
let ctx;
let server;
let base;
let admin;
let kid;
let n = 0;
const call = async (cookie, method, url, body) => {
  const r = await fetch(base + url, { method, headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const addVideo = async (lines) => {
  n += 1;
  const { video } = (await call(admin, 'POST', '/api/videos/youtube', { url: `https://www.youtube.com/watch?v=readyvid${String(n).padStart(3, '0')}`, title: 'Secret title' })).body;
  const loops = [];
  for (const [i, fr] of lines.entries()) loops.push((await call(admin, 'POST', `/api/videos/${video.id}/loops`, { a: i * 5, b: i * 5 + 3, fr, en: `English ${i}` })).body.loop);
  return { ...video, loops };
};
const at = (v, i = 0) => `/api/admin/explain/videos/${v.id}/loops/${v.loops[i].id}`;
const ask = (v, i = 0, engine) => call(admin, 'POST', `${at(v, i)}/ask`, { engine });
const saved = async (v, i = 0) => (await call(admin, 'GET', `/api/admin/explain/videos/${v.id}`)).body.texts[v.loops[i].id];

before(async () => {
  await new Promise((res) => { service.listen(0, '127.0.0.1', res); });
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-ready-'));
  ctx = await createApp({ dataDir, verifyLinks: false, log: { log() {}, warn() {}, error() {} }, gemini: {}, readyServer: { baseUrl: `http://127.0.0.1:${service.address().port}/v1`, timeoutMs: 1500, retryMs: 10 }, explainPace: { pause: [0, 0], wait: 0.05, maxWait: 0.1 } });
  server = await new Promise((res) => { const s = ctx.app.listen(0, '127.0.0.1', () => res(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
  admin = await login(base);
  await call(admin, 'POST', '/api/admin/users', { name: 'Maya', email: 'maya@example.com', password: 'maya-pass-1' });
  kid = await login(base, { email: 'maya@example.com', password: 'maya-pass-1' });
});
after(async () => {
  for (const s of [server, service]) {
    s.close();
    s.closeAllConnections();
  }
  await fs.rm(dataDir, { recursive: true, force: true });
});
beforeEach(() => {
  requests = [];
  reply = (res) => stream(res, '**Full Translation:** Été à la plage');
});

test('ReadyServer is the default; only the parent chooses, and only what exists', async () => {
  const state = (await call(admin, 'GET', '/api/admin/explain')).body;
  assert.equal(state.engine, 'readyserver');
  assert.deepEqual(state.readyserver, { model: 'qwen3.6-27b', models: ['qwen3.6-27b', 'qwen3.8-27b'] });
  const v = await addVideo(['Bonjour.']);
  assert.equal((await call(admin, 'PUT', '/api/admin/explain/engine', { engine: 'google' })).body.engine, 'google');
  assert.equal((await ask(v)).status, 400, 'the server does not open windows');
  assert.equal((await call(kid, 'PUT', '/api/admin/explain/engine', { engine: 'gemini' })).status, 403);
  for (const bad of [{ engine: 'other' }, { engine: 'constructor' }, { readyModel: 'gpt' }]) assert.equal((await call(admin, 'PUT', '/api/admin/explain/engine', bad)).status, 400);
  assert.equal((await call(admin, 'PUT', '/api/admin/explain/engine', { engine: 'readyserver' })).body.engine, 'readyserver');
  assert.equal(JSON.parse(await fs.readFile(path.join(dataDir, 'explain-run.json'), 'utf8')).engine, 'readyserver');
});

test('an engine saved before ReadyServer became the default is replaced once, a later choice stays', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-default-'));
  const link = { tokenHash: 'a'.repeat(64), tokenHint: 'aaaa', createdAt: '2026-12-26T00:00:00.000Z' };
  await fs.writeFile(path.join(dir, 'explain-run.json'), JSON.stringify({ engine: 'google', readyModel: 'qwen3.8-27b', link, run: null }));
  const old = await new Explanations(dir).load();
  assert.equal(old.engine, 'readyserver');
  assert.equal(old.readyModel, 'qwen3.8-27b');
  assert.equal(old.extension().linked, true, 'the extension stays connected');
  await old.choose({ engine: 'google' });
  assert.equal((await new Explanations(dir).load()).engine, 'google');
  await fs.rm(dir, { recursive: true, force: true });
});

test('one line: streamed, with max_tokens, without the thinking, and nothing but the line', async () => {
  const v = await addVideo(['L’été.']);
  assert.equal((await ask(v)).status, 200);
  const x = await saved(v);
  assert.deepEqual([x.text, x.by, x.secs], ['**Full Translation:** Été à la plage', 'readyserver', 1]);
  const [{ url, body, raw }] = requests;
  assert.equal(url, '/v1/chat/completions');
  assert.deepEqual([body.model, body.stream, body.max_tokens, body.reasoning_effort], ['qwen3.6-27b', true, 3000, undefined]);
  assert.match(body.messages[0].content, /^Act as my French tutor/);
  assert.match(body.messages[0].content, /Never use phonetic symbols/);
  assert.match(body.messages[0].content, /\*\*peinture\*\* \*\(pan-TOOR\)\* — "paint" — /, 'with a sample answer to copy');
  assert.equal(body.messages[1].content, 'French: L’été.\nEnglish: English 0');
  assert.ok(!/Secret|Maya|example\.com/.test(raw));

  await call(admin, 'PUT', '/api/admin/explain/engine', { readyModel: 'qwen3.8-27b' });
  reply = (res) => stream(res, '\n\nThe answer.', { thinking: 'Let me think.' });
  await ask(v);
  assert.equal((await saved(v)).text, 'The answer.');
  assert.deepEqual([requests[1].body.model, requests[1].body.reasoning_effort], ['qwen3.8-27b', 'low']);
  assert.match((await call(admin, 'POST', '/api/admin/explain/readyserver/check', {})).body.error, /no model called qwen3\.8-27b/);
  await call(admin, 'PUT', '/api/admin/explain/engine', { readyModel: 'qwen3.6-27b' });
  assert.equal((await call(admin, 'POST', '/api/admin/explain/readyserver/check', {})).status, 200);
});

test('busy: tries again by itself; slow: does not add to the queue; the rest is said at once', async () => {
  const v = await addVideo(['Occupé.']);
  reply = (res, i) => (i < 3 ? fail(res, 503, 'busy', { 'Retry-After': '0.05' }) : stream(res, 'Busy.'));
  assert.equal((await ask(v)).status, 200);
  assert.equal(requests.length, 3);

  const cases = [
    [(res) => fail(res, 503), 3, /busy right now.*Tried 3 times/],
    [(res) => fail(res, 500), 3, /had a problem \(500\)/],
    [(res) => stream(res, 'half', { finish: '' }), 3, /broke off/],
    [() => {}, 1, /took too long/],
    [(res) => fail(res, 404, 'The model does not exist.'), 1, /does not know the model qwen3\.6-27b/],
    [(res) => fail(res, 400, 'too long'), 1, /could not use the request \(400\).*too long/],
    [(res) => stream(res, 'half', { finish: 'length' }), 1, /cut off/],
    [(res) => stream(res, ' '), 1, /empty answer/],
    [(res) => res.writeHead(200).end('data: {oops\n\n'), 1, /can’t read/],
  ];
  for (const [answer, times, message] of cases) {
    requests = [];
    reply = answer;
    const r = await ask(v);
    assert.match(r.body.error, message);
    assert.ok([424, 429].includes(r.status));
    assert.equal(requests.length, times, String(message));
  }
  assert.equal((await saved(v)).text, 'Busy.', 'a failure leaves what was saved');
});

test('not on ReadyServer’s network: says so', async () => {
  const { ReadyServer } = await import('../lib/readyserver.js');
  for (const baseUrl of ['http://127.0.0.1:1/v1', 'http://nothing.invalid/v1']) {
    await assert.rejects(new ReadyServer({ baseUrl }).check('qwen3.6-27b'), (err) => err.kind === 'setup' && /can’t reach.*only to a server rented at ReadyServer/.test(err.message));
  }
});

test('the answers of each are kept side by side until you keep the best', async () => {
  const v = await addVideo(['Je compare.', 'Je compare.']);
  await call(admin, 'PUT', at(v), { text: 'From Google.', by: 'google' });
  await ask(v);
  let x = await saved(v);
  assert.deepEqual([x.by, x.others.map((o) => o.by)], ['readyserver', ['google']]);
  assert.deepEqual((await saved(v, 1)).others.map((o) => o.text), ['From Google.'], 'also on the same line elsewhere');
  // Asked again: the newest of each. A correction takes the place of the one it corrects.
  await ask(v);
  assert.equal((await saved(v)).others.length, 1);
  await call(admin, 'POST', `${at(v)}/pick`, { by: 'google' });
  x = await saved(v);
  assert.deepEqual([x.text, x.secs, x.others.map((o) => [o.by, o.secs])], ['From Google.', undefined, [['readyserver', 1]]]);
  await call(admin, 'PUT', at(v), { text: 'From Google, corrected.' });
  x = await saved(v);
  assert.deepEqual([x.by, x.others.map((o) => o.by)], ['you', ['readyserver']]);
  assert.equal((await call(admin, 'POST', `${at(v)}/pick`, { by: 'gemini' })).status, 404);
  await call(admin, 'POST', `${at(v)}/pick`, { by: 'readyserver', only: true });
  x = await saved(v);
  assert.deepEqual([x.by, x.others], ['readyserver', []]);
  // Other French: the old answers are about another line.
  await call(admin, 'PATCH', `/api/videos/${v.id}/loops/${v.loops[0].id}`, { fr: 'Tu compares.' });
  await call(admin, 'PUT', at(v), { text: 'New.', by: 'google' });
  assert.deepEqual((await saved(v)).others, []);
});

test('a whole video with ReadyServer: waits when it is busy, then goes on', async () => {
  const v = await addVideo(['Un.', 'Deux.', 'Trois.']);
  reply = (res, i) => (i === 2 ? fail(res, 503) : stream(res, `Answer ${i}`));
  assert.equal((await call(admin, 'POST', '/api/admin/explain/run', { videoIds: [v.id], via: 'readyserver' })).body.added, 3);
  for (let i = 0; i < 200 && ctx.explanations.run().state !== 'finished'; i += 1) await new Promise((r) => { setTimeout(r, 25); });
  const run = ctx.explanations.run();
  assert.deepEqual([run.via, run.state, run.done, run.failed, requests.length], ['readyserver', 'finished', 3, 0, 4]);
  assert.deepEqual([(await saved(v, 2)).by, (await saved(v, 2)).secs], ['readyserver', 1]);
});
