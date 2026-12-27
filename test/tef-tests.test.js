import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { cleanTefTests } from '../lib/tef-tests.js';
import { KINDS, PARTS, SKILLS, TESTS, docsOf, loadAll, mistakesOf, partsOverall, prepare, questionsIn, readingSeconds, scoreOf } from '../public/js/tef-test-core.js';
import { stepsFor } from '../public/js/tef-plan.js';
import { login } from './helpers.js';

const tests = await loadAll();
const byId = (id) => tests.find((t) => t.id === id);

test('tef tests: every test has the size and parts of the exam, and complete questions', async () => {
  const size = { listening: { A: 4, B: 16, C: 10, D: 10 }, reading: { A: 7, B: 10, C: 5, D: 10, E: 8 } };
  for (const t of tests) {
    const info = TESTS.find((x) => x.id === t.id);
    assert.deepEqual([t.kind, t.title], [info.kind, info.title]);
    assert.ok(KINDS[t.kind]);
    for (const [part, n] of Object.entries(size[t.kind])) assert.equal(questionsIn(docsOf(t, part)).length, n, `${t.id} ${part}`);
    assert.deepEqual(Object.keys(size[t.kind]), Object.keys(PARTS[t.kind]));
    for (const half of ['half1', 'half2']) assert.equal(questionsIn(docsOf(t, half)).length, 20, `${t.id} ${half}`);
    assert.deepEqual(questionsIn(docsOf(t, 'full')).map((q) => q.n), Array.from({ length: 40 }, (_, i) => i + 1));
    for (const d of t.docs) {
      if (t.kind === 'listening') {
        for (const [who, text] of d.lines) assert.ok(/^[FM][12]$/.test(who) && text, `${t.id} ${d.n}`);
        assert.ok((await fs.stat(new URL(`../public${d.audio}`, import.meta.url))).size > 20_000, `${d.audio} is there`);
      } else assert.ok(d.part === 'B' || d.title, `${t.id} ${d.n}`);
      for (const q of d.questions) {
        assert.equal(q.o.length, 4, q.id);
        assert.equal(new Set(q.o.map(String)).size, 4, `${q.id}: four different answers`);
        assert.deepEqual([...q.order].sort(), [0, 1, 2, 3], q.id);
        assert.ok(q.q && q.why && SKILLS[q.skill] && q.right >= 0 && q.right <= 3, q.id);
        if (q.pictures) assert.equal(q.alt.length, 4, q.id);
        if (q.charts) for (const o of q.o) assert.equal(o.length, q.charts.length, q.id);
      }
    }
  }
});

test('tef tests: the right answer is spread over A to D, always in the same place', () => {
  const places = [0, 0, 0, 0];
  for (const q of tests.flatMap((t) => questionsIn(t.docs))) places[q.order.indexOf(q.right)] += 1;
  for (const n of places) assert.ok(n >= 28 && n <= 52, `${places}`);
  const raw = { id: 'reading-1', kind: 'reading', docs: [{ part: 'A', questions: [{ q: '?', o: ['a', 'b', 'c', 'd'] }] }] };
  assert.deepEqual(prepare(raw).docs[0].questions[0].order, prepare(raw).docs[0].questions[0].order);
});

const answer = (t, section, right) => Object.fromEntries(questionsIn(docsOf(t, section)).map((q, i) => [q.id, right(q, i) ? q.right : (q.right + 1) % 4]));
const attempt = (more) => ({ id: `attempt-${Math.random().toString(36).slice(2)}`, seconds: 60, ...more });

test('tef tests: score by question type; empty and unseen questions are not right', () => {
  const t = byId('reading-1');
  assert.equal(readingSeconds(docsOf(t, 'full')), 3600);
  const a = attempt({ test: t.id, section: 'full', answers: answer(t, 'full', (q) => q.part !== 'E') });
  let s = scoreOf(a, t);
  assert.deepEqual([s.right, s.total, s.parts.E, s.parts.B], [32, 40, { right: 0, total: 8 }, { right: 10, total: 10 }]);
  assert.equal(Object.values(s.skills).reduce((n, x) => n + x.total, 0), 40);
  a.answers['reading-1/1'] = null;
  delete a.answers['reading-1/2'];
  s = scoreOf(a, t);
  assert.deepEqual([s.right, s.total], [30, 40]);
  const half = attempt({ test: t.id, section: 'half1', answers: answer(t, 'half1', () => true) });
  assert.deepEqual(scoreOf(half, t).total, 20);
  assert.equal(partsOverall([a, half], tests, 'reading').E.total, 12);
  assert.deepEqual(partsOverall([a, half], tests, 'listening'), {});
});

test('tef tests: a mistake leaves the list when it is right on a later day', () => {
  const id = 'listening-1/3';
  const other = 'reading-2/9';
  const at = (day, answers, time = '10:00') => attempt({ day, at: `${day}T${time}:00Z`, section: 'mistakes', test: '', answers });
  const { right } = questionsIn(byId('listening-1').docs)[2];
  const wrong = (right + 1) % 4;
  const list = (...a) => mistakesOf(a, tests).map((m) => [m.q.id, m.times, m.day, m.today]);
  const miss = at('2027-01-10', { [id]: wrong, [other]: null });
  assert.deepEqual(list(miss), [[other, 1, '2027-01-10', false], [id, 1, '2027-01-10', false]], 'left empty counts as missed');
  assert.deepEqual(list(at('2027-01-10', { [id]: right }, '11:00'), miss)[1], [id, 1, '2027-01-10', true], 'the same day is too early');
  assert.deepEqual(list(miss, at('2027-01-11', { [id]: right })), [[other, 1, '2027-01-10', false]]);
  assert.deepEqual(list(miss, at('2027-01-11', { [id]: right }), at('2027-01-12', { [id]: wrong }))[0], [id, 1, '2027-01-12', false], 'missed again: back on the list');
  assert.deepEqual(list(at('2027-01-10', { 'reading-77/1': 2 })), [], 'a test that is gone');
});

test('tef tests: the plan opens them for its timed reading and listening', () => {
  const ctx = { day: '2027-02-15', week: 8, videos: [] };
  assert.deepEqual(stepsFor({ type: 'reading', about: 'Reading: 20 questions in 30 minutes' }, ctx), [{ key: 'exam.test' }]);
  assert.deepEqual(stepsFor({ type: 'listening', about: 'Listening: 40 questions in 40 minutes' }, ctx), [{ key: 'exam.test' }]);
  assert.deepEqual(stepsFor({ type: 'reading', about: 'A Vikidia article, and its quiz' }, ctx), [{ key: 'reading.read' }]);
  assert.deepEqual(stepsFor({ type: 'exam', about: 'x' }, ctx), [{ key: 'exam.practice' }]);
});

let base;
let server;
let dataDir;
before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-teftests-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {}, warn() {}, error() {} } });
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('tef tests: attempts are saved once, exported, imported and deleted; for the parent only', async () => {
  const parent = await login(base);
  const as = (cookie) => async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const call = as(parent);
  const a = { id: 'attempt-0001', test: 'reading-1', section: 'half1', day: '2027-01-10', at: '2027-01-10T10:00:00.000Z', seconds: 900.4, answers: { 'reading-1/1': 0, 'reading-1/3': null, 'reading-1/4': 9, '../x': 1 } };
  assert.equal((await call('POST', '/api/admin/tef-tests/attempts', a)).status, 200);
  const saved = await call('POST', '/api/admin/tef-tests/attempts', a);
  assert.deepEqual(saved.body.attempts, [{ ...a, seconds: 900, answers: { 'reading-1/1': 0, 'reading-1/3': null } }], 'sent twice, saved once; nonsense left out');
  for (const bad of [{ ...a, id: 'attempt-0002', section: 'half3' }, { ...a, id: 'attempt-0002', test: 'reading-99' }, { ...a, id: 'x' }, { ...a, id: 'attempt-0002', answers: {} }, { ...a, id: 'attempt-0002', day: 'today' }, {}]) {
    assert.equal((await call('POST', '/api/admin/tef-tests/attempts', bad)).status, 400);
  }
  const file = (await call('GET', '/api/export')).body;
  assert.equal(file.tefTests.attempts.length, 1);
  assert.deepEqual((await call('DELETE', '/api/admin/tef-tests/attempts/attempt-0001')).body.attempts, []);
  assert.equal((await call('POST', '/api/import?mode=merge', file)).status, 200);
  assert.equal((await call('POST', '/api/import?mode=merge', file)).status, 200);
  assert.equal((await call('GET', '/api/admin/tef-tests')).body.attempts.length, 1, 'imported twice, there once');

  await call('POST', '/api/admin/users', { name: 'Leo', email: 'leo@example.com', password: 'leo-pass-123' });
  const leo = as(await login(base, { email: 'leo@example.com', password: 'leo-pass-123' }));
  assert.equal((await leo('GET', '/api/admin/tef-tests')).status, 403);
  assert.equal((await leo('POST', '/api/admin/tef-tests/attempts', { ...a, id: 'attempt-0003' })).status, 403);
});

test('tef tests: what is on disk is made valid', () => {
  assert.deepEqual(cleanTefTests(null), { attempts: [] });
  const ok = { id: 'attempt-0001', section: 'mistakes', day: '2027-01-10', at: '2027-01-10T10:00:00Z', answers: { 'listening-2/40': 3 } };
  assert.deepEqual(cleanTefTests({ attempts: [ok, ok, 7, { ...ok, id: 'attempt-0002', answers: [] }] }).attempts.map((a) => [a.id, a.test, a.seconds]), [['attempt-0001', '', 0]]);
});
