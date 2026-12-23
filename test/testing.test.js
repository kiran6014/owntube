// Loop dictation (🧪 Test): answer texts, which loops are asked, who may test,
// and saved scores.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { login } from './helpers.js';
import { answerOf, pickLoops } from '../public/js/test-core.js';
import { loopTexts } from '../lib/autoloops.js';

let server;
let base;
let dataDir;
let admin;

const call = async (cookie, method, url, body) => {
  const r = await fetch(base + url, { method, headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-test-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
  admin = await login(base);
});
after(async () => {
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('the answer of a loop: saved text first, then a whole caption name', () => {
  assert.deepEqual(answerOf({ fr: 'Bonjour.', label: 'x' }), { fr: 'Bonjour.', en: '' });
  assert.deepEqual(answerOf({ label: 'Une visite. — A visit.' }), { fr: 'Une visite.', en: 'A visit.' });
  assert.deepEqual(answerOf({ label: 'Il est là.', auto: true }), { fr: 'Il est là.', en: '' });
  assert.deepEqual(answerOf({ label: 'She is at the house.', auto: true }), { fr: '', en: 'She is at the house.' });
  for (const label of ['Sentence 3', 'Il est parti avec…', '', 'intro']) assert.equal(answerOf({ label }).fr, '', label);
});

test('a test asks a third of the loops, missed and new ones first', () => {
  const pool = Array.from({ length: 10 }, (_, i) => ({ videoId: 'v', loop: { id: `l${i}`, a: i * 5, b: i * 5 + 4, fr: 'un deux trois' } }));
  const last = new Map(pool.slice(0, 6).map((p) => [`v/${p.loop.id}`, 100]));
  const third = pickLoops(pool, { last });
  assert.equal(third.length, 4);
  assert.ok(third.every((p) => Number(p.loop.id.slice(1)) >= 6));
  assert.equal(pickLoops(pool, { length: 'all' }).length, 10);
  assert.equal(pickLoops(pool, { length: { count: 7 } }).length, 7);
  // Each of these loops takes 44 s: two fit in two minutes.
  assert.equal(pickLoops(pool, { length: { minutes: 2 } }).length, 2);
});

test('the whole caption text of a loop, in both languages', () => {
  const long = 'Aujourd’hui je veux vous parler de ma journée parfaite avec toute ma famille et mes amis du village';
  const cues = [{ a: 10, b: 14, text: long }, { a: 14, b: 18, text: 'Today I want to tell you about my day.' }, { a: 20, b: 22, text: 'Après.' }];
  assert.deepEqual(loopTexts(cues, { a: 10, b: 20 }), { fr: long, en: 'Today I want to tell you about my day.' });
  assert.deepEqual(loopTexts(cues, { a: 10.5, b: 20.5 }, 0.5), { fr: long, en: 'Today I want to tell you about my day.' });
});

test('answer texts are saved on the loop and kept through edits and merges', async () => {
  const video = (await call(admin, 'POST', '/api/videos/youtube', { url: 'https://youtu.be/abcdefghijk', title: 'Leçon' })).body.video;
  const url = `/api/videos/${video.id}/loops`;
  const one = (await call(admin, 'POST', url, { a: 1, b: 3 })).body.loop;
  const two = (await call(admin, 'POST', url, { a: 3, b: 6, fr: 'deux', en: 'two' })).body.loop;
  let loop = (await call(admin, 'PATCH', `${url}/${one.id}`, { fr: ' un ', en: 'one' })).body.loop;
  assert.deepEqual([loop.fr, loop.en], ['un', 'one']);
  loop = (await call(admin, 'PATCH', `${url}/${one.id}`, { label: 'first' })).body.loop;
  assert.deepEqual([loop.fr, loop.en], ['un', 'one']);
  loop = (await call(admin, 'POST', `${url}/merge`, { ids: [one.id, two.id] })).body.loop;
  assert.deepEqual([loop.fr, loop.en], ['un deux', 'one two']);
});

test('the parent chooses which test modes each child gets; scores reach the dashboard', async () => {
  const child = (await call(admin, 'POST', '/api/admin/users', { name: 'Maya', email: 'maya@example.com', password: 'maya-pass-1' })).body.user;
  assert.deepEqual(child.testModes, []);
  const maya = await login(base, { email: 'maya@example.com', password: 'maya-pass-1' });
  const result = { title: 'Leçon', mode: 'both', score: 75, total: 8, correct: 6, items: [{ videoId: 'video1', loopId: 'loop1', score: 75 }] };
  assert.equal((await call(maya, 'POST', '/api/test-results', result)).status, 403);

  const patched = await call(admin, 'PATCH', `/api/admin/users/${child.id}`, { testModes: ['both', 'nonsense'] });
  assert.deepEqual(patched.body.user.testModes, ['both']);
  // Testing works even with the Reading page off.
  await call(admin, 'PATCH', `/api/admin/users/${child.id}`, { pages: ['library'] });
  assert.equal((await call(maya, 'POST', '/api/test-results', result)).status, 201);
  const list = (await call(maya, 'GET', '/api/test-results')).body.results;
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].items, result.items);

  const day = new Date().toISOString().slice(0, 10);
  const people = (await call(admin, 'GET', `/api/admin/dashboard?day=${day}&days=7`)).body.people;
  const tests = people.find((p) => p.user.id === child.id).tests;
  assert.deepEqual(tests.map((t) => [t.title, t.mode, t.score, t.loops]), [['Leçon', 'both', 75, 1]]);
  const exported = (await call(admin, 'GET', '/api/export')).body;
  assert.deepEqual(exported.family[0].testModes, ['both']);
  assert.equal(exported.family[0].results[0].kind, 'loops');
});

test('a video stays marked as subtitles read, also through export', async () => {
  const video = (await call(admin, 'POST', '/api/videos/youtube', { url: 'https://youtu.be/cdefghijklm', title: 'Marquée' })).body.video;
  assert.ok((await call(admin, 'PATCH', `/api/videos/${video.id}`, { textVerified: true })).body.video.textVerified);
  const exported = (await call(admin, 'GET', '/api/export')).body;
  assert.ok(exported.videos.find((v) => v.id === video.id).textVerified);
  assert.equal((await call(admin, 'PATCH', `/api/videos/${video.id}`, { textVerified: false })).body.video.textVerified, undefined);
});

test('the subtitle reader is served by Owntube itself', async () => {
  for (const file of ['tesseract.esm.min.js', 'worker.min.js', 'core/tesseract-core-simd-lstm.wasm.js', 'lang/fra.traineddata.gz', 'lang/eng.traineddata.gz']) {
    const r = await fetch(`${base}/vendor/ocr/${file}`, { headers: { cookie: admin } });
    assert.equal(r.status, 200, file);
    await r.arrayBuffer();
  }
});
