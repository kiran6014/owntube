// Loop tests (🧪 Test): answer texts, which loops are asked, when missed ones
// come back, test eligible videos, splitting a loop, who may test, saved scores.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { login } from './helpers.js';
import { answerOf, groupLoops, historyOf, isDue, loopsFor, meaningChoices, pickUnits, splitText, unitsOf, TEST_MODES } from '../public/js/test-core.js';
import { makeGaps } from '../public/js/grade.js';
import { TEST_MODE_KEYS } from '../lib/accounts.js';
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

/** A video whose subtitles were read, with n loops of 4 s. */
const video = (n) => ({ id: 'v', textVerified: 'x', loops: Array.from({ length: n }, (_, i) => ({ id: `l${i}`, a: i * 5, b: i * 5 + 4, fr: 'un deux trois', en: `line ${i}` })) });

test('a test asks a third of the loops, missed and new ones first', () => {
  const pool = unitsOf(video(10), 'fr');
  const history = historyOf([{ mode: 'fr', date: '2026-12-01T10:00:00Z', items: pool.slice(0, 6).map((u) => ({ videoId: 'v', loopId: u.loops[0].id, score: 100 })) }]);
  const third = pickUnits(pool, { history });
  assert.equal(third.length, 4);
  assert.ok(third.every((u) => Number(u.loops[0].id.slice(1)) >= 6));
  assert.equal(pickUnits(pool, { length: 'all' }).length, 10);
  assert.equal(pickUnits(pool, { length: { count: 7 } }).length, 7);
  // Each of these loops takes 44 s: two fit in two minutes.
  assert.equal(pickUnits(pool, { length: { minutes: 2 } }).length, 2);
});

test('a missed loop comes back in the next test, then after 1, 3, 7 and 14 days', () => {
  const day = (n) => new Date(Date.UTC(2026, 11, 1 + n, 12)).toISOString();
  const results = [];
  const answer = (n, score, mode = 'fr') => results.push({ mode, date: day(n), items: [{ videoId: 'v', loopId: 'l1', score }] });
  const dueOn = (n, mode = 'fr') => isDue(historyOf(results, mode).get('v/l1'), Date.parse(day(n)));
  answer(0, 100);
  assert.equal(dueOn(30), false, 'never missed: not replayed');
  answer(1, 40);
  assert.equal(dueOn(1), true, 'missed: the next test, even the same day');
  assert.equal(dueOn(1, 'meaning'), false, 'each kind of test has its own history');
  let n = 1;
  for (const wait of [1, 3, 7, 14]) {
    answer(n, 90, 'both');
    assert.equal(dueOn(n), false);
    if (wait > 1) assert.equal(dueOn(n + wait - 1), false);
    assert.equal(dueOn(n + wait), true, `after ${wait} days`);
    n += wait;
  }
  answer(n, 90);
  assert.equal(dueOn(n + 100), false, 'right five times in a row: learnt');
  answer(n + 1, 10);
  assert.equal(dueOn(n + 1), true, 'missed again: starts over');
  const picked = pickUnits(unitsOf(video(10), 'fr'), { which: 'due', length: 'all', history: historyOf(results, 'fr'), now: Date.parse(day(n + 1)) });
  assert.deepEqual(picked.map((u) => u.loops[0].id), ['l1']);
});

test('which loops each mode can ask', () => {
  const read = video(7);
  assert.equal(loopsFor(read, 'fr').length, 7);
  assert.equal(loopsFor({ ...read, textVerified: undefined }, 'fr').length, 0, 'neither read nor eligible');
  assert.equal(loopsFor({ ...read, textVerified: undefined, testEligible: 'x' }, 'fr').length, 7);
  // An eligible video can use whole caption names as its text.
  assert.equal(loopsFor({ testEligible: 'x', loops: [{ id: 'a', a: 0, b: 2, label: 'Il est là.', auto: true }, { id: 'b', a: 2, b: 4, label: 'Sentence 2', auto: true }] }, 'gap').length, 1);
  assert.equal(loopsFor(video(3), 'meaning').length, 0, 'four choices need four lines');
  assert.deepEqual(unitsOf(read, 'order').map((u) => u.loops.length), [4, 3]);
  for (let n = 3; n <= 40; n += 1) {
    const sizes = groupLoops(video(n).loops).map((g) => g.length);
    assert.equal(sizes.reduce((x, y) => x + y), n);
    assert.ok(sizes.every((s) => s >= 3 && s <= 5), `${n}: ${sizes}`);
  }
  assert.deepEqual(unitsOf(video(2), 'order'), []);
  const choices = meaningChoices(read.loops[2], read.loops);
  assert.equal(new Set(choices).size, 4);
  assert.ok(choices.includes('line 2'));
  assert.deepEqual(Object.keys(TEST_MODES), TEST_MODE_KEYS);
});

test('gaps: the pieces make up the line again, and at least one word is missing', () => {
  for (const line of ['J’aime vraiment la musique.', 'Il est là.', 'Aujourd’hui, je veux vous parler de ma grand-mère et de ses amis du village.', 'Oui !']) {
    const parts = makeGaps(line);
    assert.equal(parts.map((p) => p.text ?? p.gap).join(''), line.replace(/’/g, "'"));
    const words = parts.filter((p) => p.gap).map((p) => p.gap);
    assert.ok(words.length >= 1 && words.length <= 3, line);
    assert.ok(!words.some((w) => /^(J|Aujourd)$/.test(w)), 'never the piece before an apostrophe');
  }
});

test('the text of a split loop is divided at the end of a sentence near the cut', () => {
  assert.deepEqual(splitText('Il fait beau. Nous allons à la plage.', 0.5), ['Il fait beau.', 'Nous allons à la plage.']);
  assert.deepEqual(splitText('un deux trois quatre', 0.5), ['un deux', 'trois quatre']);
  assert.deepEqual(splitText('Bonjour', 0.5), ['Bonjour', '']);
  assert.deepEqual(splitText('', 0.5), ['', '']);
});

test('one loop is split into two', async () => {
  const v = (await call(admin, 'POST', '/api/videos/youtube', { url: 'https://youtu.be/defghijklmn', title: 'Coupée' })).body.video;
  const url = `/api/videos/${v.id}/loops`;
  const l = (await call(admin, 'POST', url, { a: 10, b: 16, label: 'mine', fr: 'Un. Deux.', en: 'One. Two.', auto: true })).body.loop;
  for (const at of [10, 10.1, 15.9, 20, 'x']) assert.equal((await call(admin, 'POST', `${url}/${l.id}/split`, { at })).status, 400, String(at));
  assert.equal((await call(admin, 'POST', `${url}/nope/split`, { at: 12 })).status, 404);
  let r = (await call(admin, 'POST', `${url}/${l.id}/split`, { at: 13, parts: [{ fr: 'Un.', en: 'One.' }, { fr: 'Deux.', en: 'Two.' }] })).body;
  assert.deepEqual(r.loops.map((x) => [x.a, x.b, x.label, x.fr, x.en, x.auto]), [[10, 13, 'mine', 'Un.', 'One.', true], [13, 16, 'mine', 'Deux.', 'Two.', true]]);
  assert.equal(r.loop.id, l.id);
  assert.notEqual(r.second.id, l.id);
  // Without texts for the halves, the whole text is not kept: it would be a wrong answer.
  r = (await call(admin, 'POST', `${url}/${l.id}/split`, { at: 11 })).body;
  assert.deepEqual(r.loops.map((x) => x.fr), ['', '', 'Deux.']);
});

test('test eligible: marked, unmarked and exported', async () => {
  const v = (await call(admin, 'POST', '/api/videos/youtube', { url: 'https://youtu.be/efghijklmno', title: 'Pratiquée' })).body.video;
  assert.ok((await call(admin, 'PATCH', `/api/videos/${v.id}`, { testEligible: true })).body.video.testEligible);
  assert.ok((await call(admin, 'GET', '/api/export')).body.videos.find((x) => x.id === v.id).testEligible);
  assert.equal((await call(admin, 'PATCH', `/api/videos/${v.id}`, { testEligible: false })).body.video.testEligible, undefined);
  const saved = await call(admin, 'POST', '/api/test-results', { title: 'x', mode: 'order', score: 50, total: 2, correct: 1, items: [{ videoId: v.id, loopId: 'l1', score: 0 }] });
  assert.equal(saved.body.result.mode, 'order');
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
