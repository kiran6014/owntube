import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { login } from './helpers.js';
import { cleanVocab } from '../lib/vocab.js';
import { API_PROMPT } from '../public/js/explain-prompt.js';
import { INTERVALS, NEW_PER_DAY, addDays, afterAnswer, checkEnglish, checkFrench, isLearnt, readItems, sameWord, statusOf, suggest, testOrder, todaysWords, withArticleSound } from '../public/js/vocab-core.js';

const DAY = '2027-01-10';
const word = (id, more = {}) => ({ id, fr: `le ${id}`, en: id, say: '', usage: null, categories: [], createdAt: `2027-01-01T00:00:${String(Number(id.replace(/\D/g, '')) % 60).padStart(2, '0')}.000Z`, started: '', sides: { fr: { level: 0, due: '' }, en: { level: 0, due: '' } }, ...more });

test('vocab: a word comes back after 1, 3, 7, 14, 30 and 60 days, and a miss starts again', () => {
  let side = { level: 0, due: '' };
  let day = DAY;
  for (const n of INTERVALS) {
    side = afterAnswer(side.level, true, day);
    assert.equal(side.due, addDays(day, n));
    day = side.due;
  }
  assert.deepEqual(afterAnswer(4, false, DAY), { level: 1, due: addDays(DAY, 1) });
  assert.deepEqual(afterAnswer(1, true, DAY), { level: 2, due: addDays(DAY, 3) }, 'after a miss: 1 day, then 3');
  side = afterAnswer(side.level, true, day);
  assert.ok(isLearnt(side) && !side.due);
});

test('vocab: what is asked today: due words, and at most 20 new ones', () => {
  const seen = { started: '2027-01-01' };
  const list = [
    word('w1', { ...seen, sides: { fr: { level: 1, due: DAY }, en: { level: 2, due: addDays(DAY, 1) } } }),
    word('w2', { ...seen, sides: { fr: { level: 1, due: '2027-01-05' }, en: { level: 0, due: '' } } }), // stopped before the second direction
    word('w3', { ...seen, sides: { fr: { level: 7, due: '' }, en: { level: 7, due: '' } } }),
    word('w4', { started: DAY, sides: { fr: { level: 1, due: addDays(DAY, 1) }, en: { level: 1, due: addDays(DAY, 1) } } }),
    ...Array.from({ length: 25 }, (_, i) => word(`n${i}`, { categories: i < 2 ? ['food'] : [] })),
  ];
  const { due, fresh, waiting } = todaysWords(list, DAY);
  assert.deepEqual(due.map((i) => `${i.word.id} ${i.side}`), ['w1 fr', 'w2 fr', 'w2 en']);
  assert.equal(fresh.length, 2 * (NEW_PER_DAY - 1), 'one was new today already');
  assert.equal(waiting, 25 - (NEW_PER_DAY - 1));
  assert.equal(todaysWords(list, DAY, { dir: 'en', category: 'food' }).fresh.length, 2);
  const order = testOrder([...due, ...fresh]).map((i) => i.side);
  assert.equal(order.indexOf('en'), order.lastIndexOf('fr') + 1, 'one direction, then the other');
  assert.deepEqual([statusOf(list[0]).day, statusOf(list[2]).kind, statusOf(list[4]).kind], [DAY, 'learnt', 'new']);
});

test('vocab: accents are forgiven and marked, the article is part of the word', () => {
  const accents = checkFrench('la fenêtre', 'La fenetre');
  assert.ok(accents.ok && accents.accents);
  assert.deepEqual(accents.marks.typed, [['La fen', false], ['e', true], ['tre', false]]);
  assert.deepEqual(accents.marks.right, [['la fen', false], ['ê', true], ['tre', false]]);
  assert.deepEqual(checkFrench('un cœur', 'un coeur').marks.right, [['un c', false], ['œ', true], ['ur', false]]);
  const ok = (right, typed) => { const g = checkFrench(right, typed); return g.ok && !g.accents; };
  assert.ok(ok('la voiture', 'une voiture'), 'the same gender');
  assert.ok(ok("l'école", 'une école') && ok('une école', 'l’école'));
  assert.ok(ok('beau / belle', 'belle') && ok('grand-mère', 'grand mère'));
  assert.ok(checkFrench('à côté', 'a coté').ok);
  assert.deepEqual([checkFrench('la voiture', 'voiture').ok, checkFrench('la voiture', 'voiture').article], [false, 'missing']);
  assert.deepEqual([checkFrench('la voiture', 'le voiture').ok, checkFrench('la voiture', 'le voiture').article], [false, 'wrong']);
  for (const typed of ['', 'la voitur', 'la maison']) assert.equal(checkFrench('la voiture', typed).ok, false, typed);
  for (const [right, typed] of [['light (or fire)', 'the fire'], ['start / begin', 'to begin'], ['to see', 'See'], ['big, large', 'large'], ['traffic jam', 'a traffic jam']]) assert.ok(checkEnglish(right, typed).ok, `${right} < ${typed}`);
  for (const [right, typed] of [['traffic jam', 'jam'], ['car', ''], ['light (or fire)', 'or']]) assert.equal(checkEnglish(right, typed).ok, false, `${right} < ${typed}`);
  assert.ok(sameWord('une voiture', 'la voiture') && !sameWord('le livre', 'la livre') && !sameWord('ou', 'où'));
});

test('vocab: the form is filled in from the explanation', () => {
  const parts = API_PROMPT.split(/^French: /m).slice(1);
  const from = (n, selected, en = '') => suggest(selected, parts[n], { fr: parts[n].split('\n')[0], en });
  assert.deepEqual(from(0, 'feu'), { fr: 'le feu', en: 'light (or fire)', say: 'luh fuh', noun: true });
  assert.deepEqual(from(0, ' vois '), { fr: 'vois', en: 'see', say: 'vwah', noun: false });
  assert.deepEqual(from(0, 'le feu'), { fr: 'le feu', en: 'light (or fire)', say: 'luh fuh', noun: true });
  assert.deepEqual(from(0, 'Quand je vois le feu vert,', 'When I see the green light'), { fr: 'Quand je vois le feu vert', en: 'When I see the green light', say: 'kahn zhuh vwah luh fuh vehr', noun: false });
  assert.deepEqual(from(1, 'commence'), { fr: 'commence', en: 'start / begin', say: 'koh-mahns', noun: false });
  assert.deepEqual(from(2, 'voiture'), { fr: 'la voiture', en: 'car', say: 'lah vwah-toor', noun: true });
  assert.deepEqual(from(3, 'embouteillage'), { fr: 'un embouteillage', en: 'traffic jam', say: 'uhn ahm-boo-tay-azh', noun: true });
  assert.equal(from(3, 'grand').noun, false, 'an adjective after “un”');
  assert.deepEqual(from(2, 'voiture (vwah-toor) — "car" — A feminine noun. The oi makes'), { fr: 'la voiture', en: 'car', say: 'lah vwah-toor', noun: true }, 'the whole line');
  // Other layouts, as pasted from Google.
  assert.deepEqual(readItems('- **demain** *(duh-man)*: tomorrow\n- sac (sak): bag. A masculine noun.\nText').map(({ head, say, en }) => [head, say, en]), [['demain', 'duh-man', 'tomorrow'], ['sac', 'sak', 'bag']]);
  assert.deepEqual(suggest('mot', '', {}), { fr: 'mot', en: '', say: '', noun: null }, 'nothing known: you say what it is');
  assert.equal(withArticleSound('lah vwah-toor', 'la', 'une'), 'oon vwah-toor');
  assert.equal(withArticleSound('mah sound', 'la', ''), 'mah sound');
});

let base;
let server;
let dataDir;
before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-vocab-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {}, warn() {}, error() {} } });
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('vocab: words, categories, answers, export and import; for the parent only', async () => {
  const as = (cookie) => async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const call = as(await login(base));
  const V = '/api/admin/vocab';
  const usage = { fr: 'Ma voiture cale.', en: 'My car stalls.', videoId: 'v1', loopId: 'l1', at: 12.345 };
  let r = await call('POST', `${V}/words`, { fr: ' la  voiture ', en: 'car', say: '(lah vwah-toor)', usage, categories: ['Driving', 'driving', 'A1'] });
  assert.equal(r.status, 200);
  const { word: car } = r.body;
  assert.deepEqual([car.fr, car.say, car.usage.at, car.categories.length], ['la voiture', 'lah vwah-toor', 12.35, 2]);
  assert.deepEqual(r.body.categories.map((c) => c.name), ['Driving', 'A1']);
  assert.equal((await call('POST', `${V}/words`, { fr: 'Une voiture', en: 'car' })).status, 409);
  assert.equal((await call('POST', `${V}/words`, { fr: 'le feu', en: '' })).status, 400);
  assert.equal((await call('PATCH', `${V}/words/${car.id}`, { en: 'car / automobile' })).body.word.categories.length, 2, 'the rest stays');

  const now = new Date().toISOString().slice(0, 10);
  // An answer counts once, and can be corrected.
  const answer = (id, side, ok) => call('POST', `${V}/words/${car.id}/answers?day=${now}`, { id, side, ok });
  await answer('a1', 'en', false);
  assert.deepEqual((await answer('a1', 'en', false)).body.word.sides.en, { level: 1, due: addDays(now, 1), last: { id: 'a1', from: 0 } });
  await answer('a2', 'en', true);
  assert.equal((await answer('a3', 'en', false)).body.word.sides.en.level, 1);
  r = await answer('a3', 'en', true);
  assert.deepEqual([r.body.word.sides.en.level, r.body.word.sides.en.due], [3, addDays(now, 7)], '“I was right”');
  assert.deepEqual([r.body.word.started, r.body.word.sides.fr.level], [now, 0], 'each direction for itself');
  for (const bad of [{ id: 'a4', side: 'xx', ok: true }, { id: 'a4', side: 'constructor', ok: true }, { id: 'a4', side: 'fr' }, { side: 'fr', ok: true }]) assert.equal((await call('POST', `${V}/words/${car.id}/answers?day=${DAY}`, bad)).status, 400);

  const [driving, a1] = r.body.categories;
  assert.equal((await call('PATCH', `${V}/categories/${driving.id}`, { name: 'a1' })).status, 409);
  assert.equal((await call('PATCH', `${V}/categories/${driving.id}`, { name: 'Cars' })).body.categories[0].name, 'Cars');
  r = await call('DELETE', `${V}/categories/${a1.id}`);
  assert.deepEqual(r.body.words[0].categories, [driving.id], 'the word stays');

  const file = (await call('GET', '/api/export')).body;
  assert.equal(file.vocab.words.length, 1);
  assert.deepEqual((await call('DELETE', `${V}/words/${car.id}`)).body.words, []);
  assert.equal((await call('DELETE', `${V}/words/${car.id}`)).status, 404);
  for (let i = 0; i < 2; i += 1) assert.equal((await call('POST', '/api/import?mode=merge', file)).status, 200);
  r = await call('GET', V);
  assert.deepEqual([r.body.words.length, r.body.words[0].sides.en.level, r.body.categories.length], [1, 3, 1], 'imported twice, there once, with its schedule');

  await call('POST', '/api/admin/users', { name: 'Leo', email: 'leo@example.com', password: 'leo-pass-123' });
  const leo = as(await login(base, { email: 'leo@example.com', password: 'leo-pass-123' }));
  assert.equal((await leo('GET', V)).status, 403);
  assert.equal((await leo('POST', `${V}/words`, { fr: 'le sac', en: 'bag' })).status, 403);
});

test('vocab: what is on disk is made valid', () => {
  assert.deepEqual(cleanVocab(null), { categories: [], words: [] });
  const w = { id: 'w1', fr: 'le sac', en: 'bag', categories: ['c1', 'gone'], sides: { fr: { level: 2, due: 'soon' }, en: 7 } };
  const d = cleanVocab({ categories: [{ id: 'c1', name: 'Home' }, { id: 'c2', name: 'home' }, 3], words: [w, w, { ...w, id: 'w2', en: '' }, null] });
  assert.deepEqual([d.categories.length, d.words.length, d.words[0].categories, d.words[0].sides], [1, 1, ['c1'], { fr: { level: 2, due: '' }, en: { level: 0, due: '' } }]);
});
