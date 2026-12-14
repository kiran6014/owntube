import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { loginAsAdmin } from './helpers.js';
import { htmlToText, readUrl, wikiFromUrl } from '../lib/reading.js';
import { gradeDictation, gradeSentence, splitSentences, makeQuiz, guessLevel } from '../public/js/grade.js';
import { readExport, mergeLibrary } from '../lib/backup.js';

// ---------- local fixtures (the test machine has no internet) ----------
const ARTICLE = `<!doctype html><html><head><meta charset="utf-8"><title>Le marché du samedi – Mon blog</title>
<meta property="og:title" content="Le marché du samedi"></head><body>
<header><nav><a href="/">Accueil</a> <a href="/a">À propos</a></nav></header>
<div class="cookie-banner">Nous utilisons des cookies pour améliorer votre expérience.</div>
<article><h1>Le marché du samedi</h1>
<p>Tous les samedis, Marie va au marché avec son père. Ils achètent des légumes frais&nbsp;: des carottes, des tomates et des poireaux.</p>
<div class="share">Partager sur Facebook</div>
<p>Le marchand de fromages est très sympathique. Il leur fait goûter un camembert<sup>[1]</sup> délicieux.</p>
<script>var tracking = "ne pas lire";</script>
<p>À midi, ils rentrent à la maison et préparent une bonne soupe.</p></article>
<footer><p>© 2026 Mon blog. Tous droits réservés.</p></footer></body></html>`;

const WIKI_PARSE = {
  parse: {
    title: 'Chat',
    displaytitle: '<span>Chat</span>',
    text: `<div class="mw-parser-output"><div class="bandeau-portail">Portail des animaux</div><table class="infobox"><tr><td>Felis catus</td></tr></table>
<p>Le <b>chat</b> est un petit mammifère carnivore. Il vit souvent avec les humains depuis des milliers d'années.<sup class="reference">[1]</sup></p>
<h2>Description<span class="mw-editsection">[modifier]</span></h2>
<p>Le chat a des moustaches très sensibles. Il voit bien la nuit et il dort beaucoup pendant la journée.</p>
<div class="references"><ol><li>Une source</li></ol></div></div>`,
  },
};

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const calls = [];
async function fakeFetch(url) {
  calls.push(url);
  if (url === 'https://blog.example.fr/marche') return new Response(ARTICLE, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
  if (url === 'https://blog.example.fr/old') return new Response(null, { status: 301, headers: { location: '/marche' } });
  if (url === 'https://blog.example.fr/to-private') return new Response(null, { status: 302, headers: { location: 'http://192.168.1.10/admin' } });
  if (url === 'https://blog.example.fr/video.mp4') return new Response('x', { status: 200, headers: { 'content-type': 'video/mp4' } });
  if (url.startsWith('https://fr.vikidia.org/api.php') && url.includes('action=parse')) return json(WIKI_PARSE);
  if (url.startsWith('https://fr.wikipedia.org/w/api.php') && url.includes('list=search')) return json({ query: { search: [{ title: 'Chat', snippet: 'Le <span class="searchmatch">chat</span> domestique' }] } });
  if (url.startsWith('https://fr.wikipedia.org/w/api.php') && url.includes('list=random')) return json({ query: { random: [{ title: 'Chat' }] } });
  if (url.startsWith('https://fr.wikipedia.org/w/api.php') && url.includes('action=parse')) {
    if (url.includes('page=Nulle+part')) return json({ error: { code: 'missingtitle', info: 'missing' } });
    return json(WIKI_PARSE);
  }
  if (url === 'https://en.wiktionary.org/api/rest_v1/page/definition/chat') {
    return json({ fr: [{ partOfSpeech: 'Noun', definitions: [{ definition: '<a href="/wiki/cat">cat</a>' }, { definition: 'chat (online)' }] }], en: [{ partOfSpeech: 'Noun', definitions: [{ definition: 'informal talk' }] }] });
  }
  if (url.startsWith('https://en.wiktionary.org/api/rest_v1/page/definition/')) return new Response('{}', { status: 404 });
  throw new Error(`unexpected fetch ${url}`);
}
const lookup = async (host) => (host === 'intranet.local' ? [{ address: '10.0.0.5' }] : [{ address: '93.184.216.34' }]);

let server;
let base;
let dataDir;
const call = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  return { status: r.status, body: text.startsWith('{') ? JSON.parse(text) : text };
};

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-reading-'));
  const { app } = await createApp({ dataDir, fetcher: fakeFetch, lookup, verifyLinks: false });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
  await loginAsAdmin(base);
});
after(async () => {
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('readable text keeps the article and drops menus, cookies, scripts and references', () => {
  const text = htmlToText(ARTICLE);
  assert.match(text, /^Tous les samedis, Marie va au marché/);
  assert.match(text, /légumes frais : des carottes/);
  assert.match(text, /camembert délicieux/);
  assert.doesNotMatch(text, /Accueil|cookies|Partager|tracking|droits réservés|\[1\]/);
  assert.equal(text.split('\n\n').length, 3);
});

test('wiki links are recognised', () => {
  assert.deepEqual(wikiFromUrl(new URL('https://fr.wikipedia.org/wiki/Chat_domestique')), { site: 'wikipedia', title: 'Chat domestique' });
  assert.deepEqual(wikiFromUrl(new URL('https://fr.m.wikipedia.org/wiki/Paris')), { site: 'wikipedia', title: 'Paris' });
  assert.equal(wikiFromUrl(new URL('https://fr.vikidia.org/wiki/Chat')).site, 'vikidia');
  assert.equal(wikiFromUrl(new URL('https://example.com/wiki/Chat')), null);
});

test('fetch a web page: title, text, redirects and level guess', async () => {
  const r = await call('POST', '/api/reading/fetch', { url: 'blog.example.fr/old' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.title, 'Le marché du samedi');
  assert.equal(r.body.sourceUrl, 'https://blog.example.fr/marche');
  assert.equal(r.body.sourceName, 'blog.example.fr');
  assert.match(r.body.body, /soupe\.$/);
  assert.ok(['A1', 'A2', 'B1', 'B2'].includes(r.body.levelGuess));
});

test('Lingua and TV5Monde are not fetched; private addresses and non-pages are refused', async () => {
  const before = calls.length;
  for (const url of ['https://www.lingua.com/fr/francais/lecture/', 'https://apprendre.tv5monde.com/fr/exercices/a1']) {
    const r = await call('POST', '/api/reading/fetch', { url });
    assert.equal(r.status, 422);
    assert.match(r.body.error, /paste it here/);
  }
  assert.equal(calls.length, before, 'nothing was requested from those sites');
  assert.equal((await call('POST', '/api/reading/fetch', { url: 'http://127.0.0.1/' })).status, 400);
  assert.equal((await call('POST', '/api/reading/fetch', { url: 'https://intranet.local/x' })).status, 400);
  assert.equal((await call('POST', '/api/reading/fetch', { url: 'https://blog.example.fr/to-private' })).status, 400);
  assert.equal((await call('POST', '/api/reading/fetch', { url: 'https://blog.example.fr:8080/x' })).status, 400);
  assert.equal((await call('POST', '/api/reading/fetch', { url: 'file:///etc/passwd' })).status, 400);
  const vid = await call('POST', '/api/reading/fetch', { url: 'https://blog.example.fr/video.mp4' });
  assert.equal(vid.status, 422);
  assert.match(vid.body.error, /not a web page/);
});

test('Wikipedia search, random page, page import, and Vikidia links through the API', async () => {
  const s = await call('GET', '/api/reading/wiki/wikipedia/search?q=chat');
  assert.deepEqual(s.body.results, [{ title: 'Chat', snippet: 'Le chat domestique' }]);
  const p = await call('GET', '/api/reading/wiki/wikipedia/page?random=1');
  assert.equal(p.status, 200);
  assert.equal(p.body.title, 'Chat');
  assert.equal(p.body.sourceName, 'Wikipédia');
  assert.match(p.body.body, /^Le chat est un petit mammifère carnivore\./);
  assert.doesNotMatch(p.body.body, /Portail|Felis|modifier|Une source|\[1\]/);
  const v = await call('POST', '/api/reading/fetch', { url: 'https://fr.vikidia.org/wiki/Chat' });
  assert.equal(v.body.sourceName, 'Vikidia');
  assert.equal(v.body.sourceUrl, 'https://fr.vikidia.org/wiki/Chat');
  const missing = await call('GET', '/api/reading/wiki/wikipedia/page?title=Nulle%20part');
  assert.equal(missing.status, 404);
  assert.equal((await call('GET', '/api/reading/wiki/elsewhere/search?q=x')).status, 400);
});

test('word meanings come from the French part of Wiktionary, with a lower-case retry', async () => {
  const r = await call('GET', '/api/dictionary/Chat');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.entries, [{ partOfSpeech: 'Noun', definitions: ['cat', 'chat (online)'] }]);
  const none = await call('GET', '/api/dictionary/zzzz');
  assert.deepEqual(none.body.entries, []);
  assert.equal((await call('GET', '/api/dictionary/two%20words')).status, 400);
});

test('texts: add, edit, keep words, save scores, delete; library stays light', async () => {
  const add = await call('POST', '/api/texts', { title: 'Le marché', level: 'A2', body: 'Marie va au marché. Elle achète des pommes.', sourceUrl: 'https://blog.example.fr/marche', sourceName: 'blog.example.fr' });
  assert.equal(add.status, 201);
  const t = add.body.text;
  assert.equal(t.level, 'A2');
  assert.equal((await call('POST', '/api/texts', { title: 'x', body: '   ' })).status, 400);
  const bad = await call('POST', '/api/texts', { title: 'y', body: 'Un texte.', level: 'C9', sourceUrl: 'javascript:alert(1)' });
  assert.equal(bad.body.text.level, '');
  assert.equal(bad.body.text.sourceUrl, '');

  const edit = await call('PATCH', `/api/texts/${t.id}`, { title: 'Au marché', words: [{ word: 'pommes', meaning: 'apples' }, { word: 'Pommes' }] });
  assert.equal(edit.body.text.title, 'Au marché');
  assert.deepEqual(edit.body.text.words, [{ word: 'pommes', meaning: 'apples' }]);
  assert.equal(edit.body.text.body, t.body);

  const res = await call('POST', '/api/results', { kind: 'dictation', textId: t.id, score: 87.4, total: 9, correct: 7, accents: 1, spelling: 1 });
  assert.equal(res.status, 201);
  assert.equal(res.body.result.score, 87);
  assert.equal(res.body.result.level, 'A2', 'takes the level from the text');
  assert.equal((await call('POST', '/api/results', { kind: 'other', score: 5 })).status, 400);
  await call('POST', '/api/results', { kind: 'quiz', textId: t.id, level: 'A2', score: 80, total: 5, correct: 4 });

  const reading = await call('GET', '/api/reading');
  assert.equal(reading.body.texts.length, 2);
  assert.equal(reading.body.results.length, 2);
  const lib = await call('GET', '/api/library');
  assert.equal(lib.body.texts, undefined);

  // export includes the reading data; import into an empty library brings it back
  const exp = await call('GET', '/api/export');
  assert.equal(exp.body.format, 3);
  assert.equal(exp.body.texts.length, 2);
  const incoming = readExport(exp.body);
  const empty = { videos: [], playlists: [], texts: [], results: [] };
  const stats = mergeLibrary(empty, incoming);
  assert.equal(stats.textsAdded, 2);
  assert.equal(stats.resultsAdded, 2);
  assert.equal(mergeLibrary(empty, incoming).textsAdded, 0, 'merging twice adds nothing');
  // old (format 1) exports still import
  assert.deepEqual(readExport({ app: 'owntube', format: 1, videos: [], playlists: [] }).texts, []);

  assert.equal((await call('DELETE', `/api/texts/${t.id}`)).status, 204);
  const after = await call('GET', '/api/reading');
  assert.equal(after.body.texts.length, 1);
  assert.equal(after.body.results.length, 2, 'scores stay for the level totals');
  assert.equal(after.body.results[0].textId, '');
});

test('rename a video (title can be changed after adding, never emptied)', async () => {
  const add = await call('POST', '/api/videos/facebook', { url: 'https://www.facebook.com/reel/283872000001', title: '' });
  assert.equal(add.status, 201, JSON.stringify(add.body));
  const id = add.body.video.id;
  const r = await call('PATCH', `/api/videos/${id}`, { title: '  Les nombres en français  ' });
  assert.equal(r.body.video.title, 'Les nombres en français');
  assert.equal((await call('PATCH', `/api/videos/${id}`, { title: ' ' })).status, 400);
});

// ---------- grading and quiz (pure functions) ----------

test('sentences split on . ! ? … but not on M. or initials', () => {
  assert.deepEqual(splitSentences('M. Dupont arrive. Il dit : « Bonjour ! » Puis il part… Fin?\n\nNouveau paragraphe'), ['M. Dupont arrive.', 'Il dit : « Bonjour ! »', 'Puis il part…', 'Fin?', 'Nouveau paragraphe']);
});

test('dictation grading: accents, spelling, missing and extra words', () => {
  const g = gradeSentence("L'élève écrit une dictée très difficile.", "L'eleve ecrit une dicté très très dificile");
  assert.deepEqual(g.counts, { ok: 2, accent: 2, spelling: 2, wrong: 0, missing: 0, extra: 1 });
  assert.deepEqual(g.ops.slice(0, 2).map((o) => [o.type, o.ref, o.typed]), [['accent', "L'élève", "L'eleve"], ['accent', 'écrit', 'ecrit']]);
  const missing = gradeSentence('Le chat dort sur le canapé.', 'Le chat dort le canapé');
  assert.deepEqual(missing.counts, { ok: 5, accent: 0, spelling: 0, wrong: 0, missing: 1, extra: 0 });
  // punctuation and capitals are ignored by default; apostrophes ’ and ' are the same
  assert.equal(gradeDictation(['Qu’il est beau !'], ["qu'il est beau"]).score, 100);
  assert.equal(gradeDictation(['Paris est grand.'], ['paris est grand'], { ignoreCase: false }).counts.spelling, 1);
  // an accent mistake costs half a word
  assert.equal(gradeDictation(['Le café est chaud.'], ['Le cafe est chaud']).score, 88);
  assert.equal(gradeDictation(['Un deux trois.'], ['']).score, 0);
});

test('quiz: gaps come from the text with 4 different choices', () => {
  const text = 'Le chat dort sur le canapé du salon. Les enfants jouent dans le jardin fleuri. La maman prépare une délicieuse soupe aux légumes. Le papa lit le journal dans la cuisine. Le soleil brille au-dessus des montagnes enneigées.';
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const quiz = makeQuiz(text, { count: 5, rand });
  assert.equal(quiz.length, 5);
  for (const q of quiz) {
    assert.equal(q.choices.length, 4);
    assert.equal(new Set(q.choices.map((c) => c.toLowerCase())).size, 4);
    assert.ok(q.choices.includes(q.answer));
    assert.equal(q.before + q.answer + q.after, q.sentence);
  }
  assert.deepEqual(makeQuiz('Trop court.'), []);
});

test('level guess: short simple sentences are easier than long ones', () => {
  const easy = 'Je suis Paul. J’ai dix ans. J’aime le chat. Il est noir. Il mange. Il dort. Ma mère est gentille. Mon père travaille.';
  const hard = 'Les transformations institutionnelles qui ont profondément bouleversé l’administration territoriale française depuis les lois de décentralisation témoignent d’une volonté persistante de rapprocher la décision publique des citoyens, malgré des résistances considérables. Néanmoins, la superposition des échelons administratifs complique considérablement la lisibilité démocratique.';
  assert.equal(guessLevel(easy), 'A1');
  assert.equal(guessLevel(hard), 'B2');
});

test('readUrl refuses addresses that are not web pages', async () => {
  await assert.rejects(readUrl('ftp://example.com', { fetcher: fakeFetch, lookup }), /http/);
});
