import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { login } from './helpers.js';
import { cleanContent } from '../lib/grammar.js';
import { addDays } from '../public/js/vocab-core.js';
import { afterTry, checkItem, dueItems, nextTopic, progressOf, itemsOf, readMarks, readRules, wholeOf } from '../public/js/grammar-core.js';

const SAMPLE = JSON.parse(await fs.readFile(new URL('./fixtures/grammar-sample.json', import.meta.url), 'utf8'));
const DAY = '2027-01-10';
// The server takes only days near its own.
const TODAY = new Date().toISOString().slice(0, 10);
const NEXT = addDays(TODAY, 1);
const { topics } = cleanContent(SAMPLE);
const item = (id) => topics.flatMap(itemsOf).find((x) => x.item.id === id).item;

test('grammar: the rules are read into blocks', () => {
  const blocks = readRules(topics[0].rules);
  assert.deepEqual(blocks.map((b) => b.type), ['text', 'table', 'heading', 'example', 'tip']);
  assert.deepEqual([blocks[1].head, blocks[1].rows], [['Masculine', 'Feminine'], [['vert', 'vert**e**']]]);
  assert.deepEqual(blocks[3], { type: 'example', fr: 'une robe orange', en: 'an orange dress' });
  assert.deepEqual(readMarks('a **b** *c*'), [['a ', ''], ['b', 'b'], [' ', ''], ['c', 'i']]);
});

test('grammar: the gap, the words around it, or the whole sentence are right', () => {
  const ok = (id, typed) => checkItem(item(id), typed).ok;
  for (const t of ['verte', 'est verte', 'La porte est verte', 'la porte est verte.']) assert.ok(ok('c1-1', t), t);
  for (const t of ['vert', '', 'une porte est verte', 'verte porte', 'La porte est']) assert.ok(!ok('c1-1', t), t);
  for (const t of ['aime', "j'aime", 'J’aime le bleu.']) assert.ok(ok('c1-2', t), t);
  assert.ok(ok('c1-3', 'au') && ok('c1-3', 'au marché') && !ok('c1-3', 'à le'));
  assert.equal(wholeOf(item('c1-2'), 'J’aime'), 'J’aime le bleu.');
  assert.equal(wholeOf(item('c1-3')), 'Il va au marché.');
  const l = { q: 'Où est ____ école?', a: ['l’'] };
  assert.equal(wholeOf(l), 'Où est l’école?');
  for (const t of ["l'", 'l', "l'école", 'Où est l’école ?']) assert.ok(checkItem(l, t).ok && !checkItem(l, t).accents, t);
  assert.ok(!checkItem(l, 'la').ok);
  assert.equal(wholeOf({ q: 'Comment ____ (aller)-vous?', a: ['allez'] }), 'Comment allez-vous?');
});

test('grammar: accents are forgiven and marked, except where they are the point', () => {
  const loose = checkItem(item('w1-1'), 'il prefere le the');
  assert.ok(loose.ok && loose.accents && loose.marks.right.some(([t, bad]) => bad && t === 'é'));
  assert.ok(!checkItem(item('w1-1'), 'Il préfère le thé').accents);
  assert.ok(!checkItem(item('w1-1'), 'Elle préfère le thé.').ok);
  const strict = checkItem(item('w2-1'), 'répéte', { strict: true });
  assert.deepEqual([strict.ok, strict.accents], [false, true]);
  assert.ok(checkItem(item('w2-1'), 'répète', { strict: true }).ok);
  const two = { q: 'She is tired.', a: ['Elle est fatiguée.', 'Elle a sommeil.'] };
  assert.equal(checkItem(two, 'Elle a someil').right, 'Elle a sommeil.', 'the answer nearest to yours is shown');
});

test('grammar: only missed questions come back, after 1, 3, 7… days', () => {
  assert.equal(afterTry(null, true, DAY).due, '');
  let r = afterTry(null, false, DAY);
  assert.deepEqual([r.due, r.ok], ['2027-01-11', false]);
  assert.equal(afterTry(r, true, DAY).due, '2027-01-11', 'right on the same day does not count');
  r = afterTry(r, true, '2027-01-11');
  assert.equal(r.due, '2027-01-14');
  assert.equal(afterTry(r, true, '2027-01-14').due, '2027-01-21');
  assert.equal(afterTry(r, false, '2027-01-14').due, '2027-01-15', 'a miss starts again');
  assert.equal(afterTry({ level: 6, due: DAY, ok: true, day: DAY }, true, DAY).due, '', 'learnt');
  const answers = { 'c1-1': { level: 1, due: DAY, ok: false, day: DAY }, 'c1-2': { level: 1, due: '2027-01-12', ok: false, day: DAY }, 'c1-3': { level: 0, due: '', ok: true, day: DAY } };
  assert.deepEqual(dueItems(topics, answers, DAY).map((x) => x.item.id), ['c1-1']);
  assert.deepEqual(progressOf(itemsOf(topics[0]), answers), { all: 5, done: 3, open: 2, right: 1 });
  assert.equal(nextTopic(topics, answers).id, 'colours');
});

let dataDir, server, base, call;
before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-grammar-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {}, warn() {}, error() {} } });
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
  const cookie = await login(base);
  call = async (method, url, body, who = cookie) => {
    const res = await fetch(base + url, { method, headers: { cookie: who, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
});
after(async () => {
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('grammar: lessons are imported, answers are kept and corrected, time is added up', async () => {
  assert.deepEqual((await call('GET', '/api/admin/grammar')).body.topics, []);
  assert.equal((await call('PUT', '/api/admin/grammar/content', { topics: [] })).status, 400);
  assert.equal((await call('PUT', '/api/admin/grammar/content', { ...SAMPLE, version: 2 })).status, 400);
  const broken = { ...SAMPLE, topics: [...SAMPLE.topics, { id: 'x', title: 'X', exercises: [{ id: 'x1', kind: 'gap', items: [{ id: 'x1-1', q: 'no gap', a: ['a'] }] }] }] };
  let r = await call('PUT', '/api/admin/grammar/content', broken);
  assert.deepEqual([r.status, r.body.topics.length, r.body.skipped], [200, 3, 1]);

  const answer = (id, body, day = TODAY) => call('POST', `/api/admin/grammar/items/${id}/answers?day=${day}`, body);
  r = await answer('c1-1', { id: 'a1', ok: false });
  assert.deepEqual(r.body.answers['c1-1'], { level: 1, due: NEXT, ok: false, day: TODAY });
  r = await answer('c1-1', { id: 'a1', ok: true });
  assert.equal(r.body.answers['c1-1'].due, '', '“I was right” takes the miss back');
  await answer('c1-2', { id: 'a2', ok: false });
  await answer('c1-2', { id: 'a3', ok: true }, NEXT);
  r = await answer('c1-2', { id: 'a3', ok: true }, NEXT);
  assert.equal(r.body.answers['c1-2'].due, addDays(NEXT, 3), 'sent twice counts once');
  assert.equal((await answer('nope', { id: 'a4', ok: true })).status, 404);
  assert.equal((await answer('c1-1', { id: 'a4' })).status, 400);

  await call('POST', `/api/admin/grammar/time?day=${TODAY}`, { seconds: 30 });
  r = await call('POST', `/api/admin/grammar/time?day=${TODAY}`, { seconds: 99_999 });
  assert.equal(r.body.seconds[TODAY], 630, 'at most ten minutes in one report');

  // A new file keeps the answers; the export has everything.
  r = await call('PUT', '/api/admin/grammar/content', SAMPLE);
  assert.ok(r.body.answers['c1-2']);
  const file = (await call('GET', '/api/export')).body;
  assert.equal(file.grammar.content.topics.length, 2);
  const again = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-grammar2-'));
  const second = await createApp({ dataDir: again, verifyLinks: false, log: { log() {}, warn() {}, error() {} } });
  const s2 = await new Promise((res) => { const x = second.app.listen(0, '127.0.0.1', () => res(x)); });
  const base2 = `http://127.0.0.1:${s2.address().port}`;
  const cookie2 = await login(base2);
  const there = (method, url, body) => fetch(base2 + url, { method, headers: { cookie: cookie2, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  assert.equal((await there('POST', '/api/import?mode=merge', file)).status, 200);
  const copy = await (await there('GET', '/api/admin/grammar')).json();
  assert.deepEqual([copy.topics, copy.answers], [r.body.topics, r.body.answers]);
  assert.equal((await (await there('GET', '/api/admin/grammar/time')).json()).seconds[TODAY], 630);
  s2.close();
  await fs.rm(again, { recursive: true, force: true });
});

test('grammar: only the parent', async () => {
  assert.ok([401, 403].includes((await call('GET', '/api/admin/grammar', undefined, '')).status));
});
