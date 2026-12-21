import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { loginAsAdmin } from './helpers.js';
import { parseChapters, pickChapter, chapterLoops, planVideo, cuesFromJson3, cleanSettings, guessLanguage, DEFAULT_SETTINGS } from '../lib/autoloops.js';

const fixture = JSON.parse(await fs.readFile(new URL('./fixtures/driving-story.json', import.meta.url), 'utf8'));

test('reads the chapter list from a description', () => {
  const ch = parseChapters(fixture.description, fixture.duration);
  assert.deepEqual(
    ch.map((c) => [c.start, c.end, c.title]),
    [
      [0, 213, 'Listen and learn French with Subtitles'],
      [213, 693, 'Listen and practice French with English Translation'],
      [693, 896, 'Listen French story for beginners faster'],
      [896, 1070, 'Learn French vocabulary and answer questions'],
    ],
  );
  assert.equal(pickChapter(ch, ['english translation']).start, 213);
  assert.equal(pickChapter(ch, ['nothing like this']), null);
  // Other ways descriptions write chapters.
  const other = parseChapters('Intro - 0:00\n(1:05) Partie deux – traduction anglaise\n[1:02:03] Fin', 4000);
  assert.deepEqual(other.map((c) => c.start), [0, 65, 3723]);
  assert.equal(pickChapter(other, ['TRADUCTION ANGLAISE']).title, 'Partie deux – traduction anglaise');
});

test('one loop per caption line in the chapter, start to next start', () => {
  const plan = planVideo(fixture, DEFAULT_SETTINGS);
  assert.equal(plan.ok, true, plan.reason);
  const loops = plan.loops;
  // 3:39 is the first line of chapter 2; chapter 1's last line (3:25) is left out.
  assert.equal(loops[0].a, 219);
  assert.equal(loops[0].b, 233);
  assert.match(loops[0].label, /^ici j'ai peur/);
  // [Musique] at 11:07 is not a loop: the line before runs to the next spoken line.
  const before = loops.find((l) => l.a === 650);
  assert.equal(before.b, 668);
  assert.ok(!loops.some((l) => /musique/i.test(l.label)));
  // The last line ends where the chapter ends (11:33), not at chapter 3's first line.
  assert.deepEqual(loops.at(-1), { a: 678, b: 693, label: loops.at(-1).label });
  assert.equal(loops.length, 43);
  // No gaps and no overlaps.
  for (let i = 1; i < loops.length; i++) assert.equal(loops[i].a, loops[i - 1].b);
});

test('skips with a reason when something looks wrong', () => {
  assert.equal(planVideo({ ...fixture, description: 'No chapters here' }).code, 'no-chapters');
  assert.equal(planVideo({ ...fixture, description: '0:00 Intro\n1:00 Story' }).code, 'no-match');
  assert.equal(planVideo({ ...fixture, cues: [] }).code, 'no-captions');
  // The description's chapter is after the end of the video (copied description).
  assert.equal(planVideo({ ...fixture, duration: 200 }).code, 'chapter-past-end');
  // Missing lines leave a long hole.
  const holey = fixture.cues.filter((c) => c.a < 300 || c.a > 400);
  const r = planVideo({ ...fixture, cues: holey });
  assert.equal(r.code, 'gap');
  assert.match(r.reason, /captions seem to be missing/);
  assert.equal(planVideo({ ...fixture, cues: fixture.cues.slice(0, 9) }, { minLoops: 3 }).code, 'too-few');
});

test('newer auto captions: two pieces on one screen are one loop, stray English words join the loop before', () => {
  const day = JSON.parse(readFileSync(new URL('./fixtures/perfect-day.json', import.meta.url), 'utf8'));
  const plan = planVideo(day);
  assert.equal(plan.ok, true, plan.reason);
  const at = (a) => plan.loops.find((l) => l.a === a);
  assert.equal(plan.loops.length, 56);
  // Chapter 2 starts at 3:25; its first line is at 3:32.8.
  assert.equal(plan.loops[0].a, 212.84);
  // "Aujourd'hui, je veux vous parler de ma" + "journée parfaite." shown together.
  assert.deepEqual(at(232.28), { a: 232.28, b: 247.84, label: "Aujourd'hui, je veux … journée parfaite." });
  // "Ja." / "lunch about life." / "relax parch.": bits of the English, not a slide.
  assert.equal(at(395.72).b, 404.44);
  assert.equal(at(451.88).b, 463.6);
  assert.equal(at(352.8).b, 367.8);
  assert.ok(!plan.loops.some((l) => /^(Ja\.|lunch|relax|Saturday)/.test(l.label)));
  // A new line that starts without a capital but after a pause is its own slide.
  assert.equal(at(293.88).label, 'et bois du …');
  // The last loop ends at the chapter end (12:00).
  assert.equal(plan.loops.at(-1).b, 720);
  for (let i = 1; i < plan.loops.length; i++) assert.equal(plan.loops[i].a, plan.loops[i - 1].b);
});

test('very short loops join the loop before; repeated rolling lines count once', () => {
  const ch = { start: 0, end: 40 };
  const loops = chapterLoops(
    [
      { a: 1, b: 2, text: 'un' },
      { a: 2, b: 3, text: 'deux' },
      { a: 9, b: 12, text: 'trois' },
      { a: 9.01, b: 12, text: 'trois' },
      { a: 15, b: 17, text: '[Music]' },
      { a: 17, b: 20, text: 'quatre' },
      { a: 30, b: 32, text: 'cinq' },
      { a: 31, b: 34, text: '[Musique] six' },
    ],
    ch,
  );
  assert.deepEqual(loops, [
    { a: 1, b: 9, label: 'un deux' },
    { a: 9, b: 17, label: 'trois' },
    { a: 17, b: 31, label: 'quatre cinq' },
    { a: 31, b: 40, label: 'six' },
  ]);
});

test('reads YouTube json3 captions', () => {
  const cues = cuesFromJson3({
    events: [
      { tStartMs: 1964, dDurationMs: 2020, segs: [{ utf8: '[musique]' }] },
      { tStartMs: 20950, aAppend: 1, segs: [{ utf8: '\n' }] },
      { tStartMs: 220480, dDurationMs: 4897, segs: [{ utf8: "J'ai " }, { utf8: 'maintenant', tOffsetMs: 300 }] },
      { tStartMs: 300000 },
    ],
  });
  assert.deepEqual(cues, [
    { a: 1.964, b: 3.984, text: '[musique]' },
    { a: 220.48, b: 225.377, text: "J'ai maintenant" },
  ]);
});

test('settings are checked', () => {
  const s = cleanSettings({ chapterMatch: 'English Translation, traduction ', languages: ['FR', 'bad lang!'], minLoops: 0, maxLoopSeconds: 90 });
  assert.deepEqual(s.chapterMatch, ['English Translation', 'traduction']);
  assert.deepEqual(s.languages, ['fr']);
  assert.equal(s.minLoops, DEFAULT_SETTINGS.minLoops);
  assert.equal(s.maxLoopSeconds, 90);
});

// ---------- API ----------
let server;
let base;
let dataDir;
let ctx;

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-autoloops-'));
  ctx = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  server = await new Promise((res) => {
    const s = ctx.app.listen(0, '127.0.0.1', () => res(s));
  });
  base = `http://127.0.0.1:${server.address().port}`;
  await loginAsAdmin(base);
});
after(() => server?.close());

const call = async (method, url, body) => {
  const r = await fetch(`${base}${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {
    /* text */
  }
  return { status: r.status, data };
};
const add = async (id, title) => (await call('POST', '/api/videos/youtube', { url: `https://www.youtube.com/watch?v=${id}`, title })).data.video;

test('a run saves loops only on videos without loops, with a backup, log and report', async () => {
  const story = await add('aaaaaaaaaaa', 'Driving story');
  const mine = await add('bbbbbbbbbbb', 'Already looped by hand');
  const other = await add('ccccccccccc', 'No chapters');
  const myLoop = (await call('POST', `/api/videos/${mine.id}/loops`, { a: 5, b: 9, label: 'my own' })).data.loop;

  let o = (await call('GET', '/api/admin/auto-loops')).data;
  assert.equal(o.waiting, 2);
  assert.deepEqual(o.settings.chapterMatch, ['English Translation']);

  // Dry run first: shows loops, saves nothing.
  const dry = (await call('POST', '/api/admin/auto-loops/runs', { dry: true })).data;
  assert.equal(dry.dry, true);
  assert.equal(dry.backup, null);
  assert.deepEqual(dry.videos.map((v) => v.title).sort(), ['Driving story', 'No chapters']);
  const preview = (await call('POST', `/api/admin/auto-loops/runs/${dry.runId}/videos/${story.id}`, { description: fixture.description, duration: fixture.duration, cues: fixture.cues, track: { lang: 'fr', kind: 'asr' } })).data;
  assert.equal(preview.status, 'preview');
  assert.equal(preview.loops, 43);
  assert.equal(preview.preview.length, 43);
  await call('POST', `/api/admin/auto-loops/runs/${dry.runId}/finish`, {});
  let lib = (await call('GET', '/api/library')).data;
  assert.equal(lib.videos.find((v) => v.id === story.id).loops.length, 0);

  // A video that has loops can't be picked on its own either.
  const refused = await call('POST', '/api/admin/auto-loops/runs', { videoId: mine.id });
  assert.equal(refused.status, 409);
  assert.match(refused.data.error, /already has 1 saved loop/);

  // The real run.
  const run = (await call('POST', '/api/admin/auto-loops/runs', {})).data;
  assert.match(run.backup, /^backups[\\/]auto-loops[\\/]library-\d{8}-\d{6}\.json$/);
  const backup = JSON.parse(await fs.readFile(path.join(dataDir, run.backup), 'utf8'));
  assert.equal(backup.videos.length, 3);
  const done = (await call('POST', `/api/admin/auto-loops/runs/${run.runId}/videos/${story.id}`, { description: fixture.description, duration: fixture.duration, cues: fixture.cues, track: { lang: 'fr', kind: 'asr' } })).data;
  assert.equal(done.status, 'done');
  assert.equal(done.loops, 43);
  const skipped = (await call('POST', `/api/admin/auto-loops/runs/${run.runId}/videos/${other.id}`, { description: 'Just a story.', duration: 300, cues: fixture.cues })).data;
  assert.equal(skipped.status, 'skipped');
  assert.equal(skipped.code, 'no-chapters');
  // Not in this run.
  assert.equal((await call('POST', `/api/admin/auto-loops/runs/${run.runId}/videos/${mine.id}`, { description: fixture.description, cues: fixture.cues })).status, 400);
  const fin = (await call('POST', `/api/admin/auto-loops/runs/${run.runId}/finish`, {})).data.run;
  assert.equal(fin.done, 1);
  assert.equal(fin.skipped, 1);
  assert.equal(fin.loops, 43);

  lib = (await call('GET', '/api/library')).data;
  const s = lib.videos.find((v) => v.id === story.id);
  assert.equal(s.loops.length, 43);
  assert.ok(s.loops.every((l) => l.auto === true && l.id));
  assert.equal(s.loops[0].a, 219);
  // The hand-made loop is exactly as it was.
  assert.deepEqual(lib.videos.find((v) => v.id === mine.id).loops, [myLoop]);

  o = (await call('GET', '/api/admin/auto-loops')).data;
  assert.equal(o.waiting, 0); // done and skipped are not waiting any more
  assert.equal(o.waitingWithSkipped, 1);
  assert.equal(o.runs[0].done, 1);
  assert.equal(o.report.find((r) => r.videoId === story.id).status, 'done');
  assert.equal(o.report.find((r) => r.videoId === story.id).chapter.start, 213);
  const log = (await call('GET', '/api/admin/auto-loops/log')).data;
  assert.match(log, /done aaaaaaaaaaa “Driving story”: 43 loops, 3:33–11:33/);
  assert.match(log, /skipped ccccccccccc “No chapters”: no-chapters/);

  // A second run never touches the video that now has loops.
  const again = (await call('POST', '/api/admin/auto-loops/runs', { includeSkipped: true })).data;
  assert.deepEqual(again.videos.map((v) => v.id), [other.id]);
  await call('POST', `/api/admin/auto-loops/runs/${again.runId}/finish`, { stopped: true });
});

test('only the chosen videos are run, and never one that has loops', async () => {
  const a = await add('fffffffffff', 'Chosen');
  const b = await add('ggggggggggg', 'Not chosen');
  const c = await add('hhhhhhhhhhh', 'Chosen but has loops');
  await call('POST', `/api/videos/${c.id}/loops`, { a: 1, b: 4 });
  const run = (await call('POST', '/api/admin/auto-loops/runs', { videoIds: [a.id, c.id, 'nope'] })).data;
  assert.deepEqual(run.videos.map((v) => v.id), [a.id]);
  assert.equal((await call('POST', `/api/admin/auto-loops/runs/${run.runId}/videos/${b.id}`, { description: fixture.description, cues: fixture.cues })).status, 400);
  await call('POST', `/api/admin/auto-loops/runs/${run.runId}/finish`, { stopped: true });
  const none = await call('POST', '/api/admin/auto-loops/runs', { videoIds: [c.id] });
  assert.equal(none.status, 400);
  assert.match(none.data.error, /None of the chosen videos/);
});

test('tells French and English lines apart', () => {
  assert.equal(guessLanguage('Je m\'appelle Amelia.'), 'fr');
  assert.equal(guessLanguage('Une visite surprise.'), 'fr');
  assert.equal(guessLanguage('Il dit "Surprise."'), 'fr');
  assert.equal(guessLanguage('A surprise visit.'), 'en');
  assert.equal(guessLanguage('He sends me photos, too.'), 'en');
  assert.equal(guessLanguage('I live in England.'), 'en');
  assert.equal(guessLanguage('À la maison, j\'étudie de nouveaux mots.'), 'fr');
  assert.equal(guessLanguage('personnes.'), null); // a single word: goes with the line before
});

test('only an English track: each loop is a French line and its English line, ending at the English line', () => {
  const v = JSON.parse(readFileSync(new URL('./fixtures/une-visite-surprise.json', import.meta.url), 'utf8'));
  const plan = planVideo(v);
  assert.equal(plan.ok, true, plan.reason);
  assert.equal(plan.mode, 'english-track');
  assert.equal(plan.loops.length, 60);
  // Starts after the "Now, let's listen to the story with translation…" intro, at the first French line.
  assert.deepEqual(plan.loops[0], { a: 283.04, b: 290.24, label: 'Une visite surprise. — A surprise visit.' });
  // French line, then its English line; the loop ends where the next French line starts.
  assert.deepEqual(plan.loops[21], { a: 488.12, b: 496.48, label: 'Il est occupé au travail. — He is busy at work.' });
  // Second half: the French isn't in the captions. The loop runs from the end of the English line before to the end of this one.
  assert.deepEqual(plan.loops.find((l) => l.label === 'She smiles and listens.'), { a: 603.76, b: 614.16, label: 'She smiles and listens.' });
  // The last loop stops at the chapter end (13:57).
  assert.equal(plan.loops.at(-1).b, 837);
  for (let i = 1; i < plan.loops.length; i++) assert.equal(plan.loops[i].a, plan.loops[i - 1].b);
  // A French track is still read line by line, as before.
  assert.equal(planVideo({ ...v, track: { lang: 'fr', kind: 'asr' } }).mode, 'chapter-lines');
  // Only English lines (YouTube didn't write the French down at all): every loop ends at the end of
  // its English line and starts where the one before ended, so the spoken French is inside it.
  const onlyEn = planVideo({ ...v, cues: v.cues.filter((c) => guessLanguage(c.text) !== 'fr' && !['personnes.', 'ligne.', 'jours.', 'endroits.'].includes(c.text)) });
  assert.equal(onlyEn.ok, true, onlyEn.reason);
  assert.equal(onlyEn.loops.length, 60);
  assert.deepEqual(onlyEn.loops[0], { a: 286.4, b: 293.84, label: 'A surprise visit.' });
  assert.deepEqual(onlyEn.loops[1], { a: 293.84, b: 301.16, label: 'My name is Amelia.' });
  assert.equal(onlyEn.loops.at(-1).b, 837);
  // Too few English lines to be a story.
  assert.equal(planVideo({ ...v, cues: v.cues.filter((c) => guessLanguage(c.text) === 'en').slice(0, 2) }).code, 'not-bilingual');
});

test('English lines only (the real track of a "Le nouveau voisin" video): a loop per English line', () => {
  const v = JSON.parse(readFileSync(new URL('./fixtures/le-nouveau-voisin.json', import.meta.url), 'utf8'));
  const plan = planVideo(v);
  assert.equal(plan.ok, true, plan.reason);
  assert.equal(plan.mode, 'english-track');
  assert.equal(plan.loops.length, 74);
  // The "Now let's listen…" intro is skipped; the first loop is the French title and its English line.
  assert.deepEqual(plan.loops[0], { a: 253, b: 259.56, label: 'The new neighbor.' });
  // ">> " speaker marks are dropped, and each loop starts where the one before ended.
  assert.deepEqual(plan.loops[1], { a: 259.56, b: 265.64, label: 'My name is Paula.' });
  // A one-word cue shown together with the line before it (“P” / “step.”) belongs to that line.
  assert.deepEqual(plan.loops.find((l) => l.a === 480.6), { a: 480.6, b: 497.48, label: 'But then I hear other … P' });
  // The next chapter's intro (“Finally, we will listen…”) shown a few seconds early is left out.
  assert.deepEqual(plan.loops.at(-1), { a: 887.08, b: 899.6, label: 'can turn into a …' });
  for (let i = 1; i < plan.loops.length; i++) assert.equal(plan.loops[i].a, plan.loops[i - 1].b);
});

test('YouTube wrote no captions for two minutes: skipped, or loops saved around the hole when asked', () => {
  const v = JSON.parse(readFileSync(new URL('./fixtures/vivre-son-reve.json', import.meta.url), 'utf8'));
  const skipped = planVideo(v);
  assert.equal(skipped.code, 'gap');
  assert.match(skipped.reason, /121 s long \(from 7:47\)/);
  const cut = planVideo(v, { cutGaps: true });
  assert.equal(cut.ok, true, cut.reason);
  assert.equal(cut.loops.length, 55);
  assert.deepEqual(cut.gaps, [{ a: 466.92, b: 574.4 }]);
  const i = cut.loops.findIndex((l) => l.a === 574.4);
  assert.deepEqual(cut.loops[i - 1], { a: 459.88, b: 466.92, label: 'And' });
  assert.equal(cut.loops[0].a, 260); // no intro in the chapter: starts at the chapter start
  assert.equal(cut.loops.at(-1).b, 932);
  // The same for a French track: a loop stops where its own line stops on screen.
  const fr = chapterLoops([{ a: 0, b: 3, text: 'un' }, { a: 10, b: 13, text: 'deux' }, { a: 15, b: 18, text: 'trois' }, { a: 120, b: 123, text: 'quatre' }, { a: 130, b: 133, text: 'cinq' }], { start: 0, end: 140 }, { minLoopSeconds: 3, cutAfter: 60 });
  assert.deepEqual(fr.map((l) => [l.a, l.b]), [[0, 10], [10, 15], [15, 18], [120, 130], [130, 140]]);
});

test('shift: moves loops later or earlier, own loops only when asked', async () => {
  const v = await add('iiiiiiiiiii', 'Shift me');
  const mine = (await call('POST', `/api/videos/${v.id}/loops`, { a: 10, b: 14, label: 'mine' })).data.loop;
  const auto = (await call('POST', `/api/videos/${v.id}/loops`, { a: 0.2, b: 5, label: 'auto', auto: true })).data.loop;
  let r = (await call('POST', `/api/videos/${v.id}/loops/shift`, { seconds: 0.5 })).data;
  assert.equal(r.moved, 1);
  assert.deepEqual(r.loops.find((l) => l.id === auto.id), { ...auto, a: 0.7, b: 5.5 });
  assert.deepEqual(r.loops.find((l) => l.id === mine.id), mine);
  r = (await call('POST', `/api/videos/${v.id}/loops/shift`, { seconds: -1, onlyAuto: false })).data;
  assert.equal(r.moved, 2);
  assert.equal(r.loops.find((l) => l.id === auto.id).a, 0); // not before the start
  assert.equal(r.loops.find((l) => l.id === mine.id).a, 9);
  for (const seconds of [0, 6, 'x']) assert.equal((await call('POST', `/api/videos/${v.id}/loops/shift`, { seconds })).status, 400);
});

test('loops verified: mark, unmark and survive export/import', async () => {
  const v = await add('jjjjjjjjjjj', 'Verify me');
  assert.equal(v.loopsVerified, undefined);
  let r = (await call('PATCH', `/api/videos/${v.id}`, { loopsVerified: true })).data.video;
  assert.match(r.loopsVerified, /^\d{4}-/);
  const lib = (await call('GET', '/api/library')).data;
  assert.ok(lib.videos.find((x) => x.id === v.id).loopsVerified);
  const out = (await call('GET', '/api/export')).data;
  assert.ok(out.videos.find((x) => x.id === v.id).loopsVerified);
  r = (await call('PATCH', `/api/videos/${v.id}`, { loopsVerified: false })).data.video;
  assert.equal(r.loopsVerified, undefined);
});

test('the shift setting moves every new loop', () => {
  const day = JSON.parse(readFileSync(new URL('./fixtures/perfect-day.json', import.meta.url), 'utf8'));
  const plain = planVideo(day);
  const later = planVideo(day, { shiftSeconds: 0.5 });
  assert.equal(later.loops.length, plain.loops.length);
  assert.equal(later.loops[0].a, plain.loops[0].a + 0.5);
  assert.equal(later.loops[5].b, Math.round((plain.loops[5].b + 0.5) * 100) / 100);
  assert.equal(cleanSettings({ shiftSeconds: 9 }).shiftSeconds, 0);
  assert.equal(cleanSettings({ shiftSeconds: -0.5 }).shiftSeconds, -0.5);
});

test('a run saves loops from an English-only track and says so', async () => {
  const v = JSON.parse(readFileSync(new URL('./fixtures/une-visite-surprise.json', import.meta.url), 'utf8'));
  const vid = await add('jjjjjjjjjjj', 'Une visite surprise');
  const run = (await call('POST', '/api/admin/auto-loops/runs', { videoIds: [vid.id] })).data;
  const r = (await call('POST', `/api/admin/auto-loops/runs/${run.runId}/videos/${vid.id}`, { description: v.description, duration: v.duration, cues: v.cues, track: v.track })).data;
  assert.equal(r.status, 'done');
  assert.equal(r.loops, 60);
  assert.equal(r.mode, 'english-track');
  await call('POST', `/api/admin/auto-loops/runs/${run.runId}/finish`, {});
});

test('a run can save loops around a stretch without captions, and reports it', async () => {
  const v = JSON.parse(readFileSync(new URL('./fixtures/vivre-son-reve.json', import.meta.url), 'utf8'));
  const vid = await add('kkkkkkkkkkk', 'Vivre son rêve');
  let run = (await call('POST', '/api/admin/auto-loops/runs', { videoIds: [vid.id] })).data;
  const payload = { description: v.description, duration: v.duration, cues: v.cues, track: v.track };
  const no = (await call('POST', `/api/admin/auto-loops/runs/${run.runId}/videos/${vid.id}`, payload)).data;
  assert.equal(no.status, 'failed');
  assert.equal(no.code, 'gap');
  await call('POST', `/api/admin/auto-loops/runs/${run.runId}/finish`, {});
  run = (await call('POST', '/api/admin/auto-loops/runs', { videoIds: [vid.id], cutGaps: true })).data;
  assert.equal(run.cutGaps, true);
  const yes = (await call('POST', `/api/admin/auto-loops/runs/${run.runId}/videos/${vid.id}`, payload)).data;
  assert.equal(yes.status, 'done');
  assert.equal(yes.loops, 55);
  assert.deepEqual(yes.gaps, [{ a: 466.92, b: 574.4 }]);
  await call('POST', `/api/admin/auto-loops/runs/${run.runId}/finish`, {});
});

test('loops added during a run win: the video is left alone', async () => {
  const v = await add('ddddddddddd', 'Race');
  const run = (await call('POST', '/api/admin/auto-loops/runs', { videoId: v.id })).data;
  await call('POST', `/api/videos/${v.id}/loops`, { a: 1, b: 3 });
  const r = (await call('POST', `/api/admin/auto-loops/runs/${run.runId}/videos/${v.id}`, { description: fixture.description, duration: fixture.duration, cues: fixture.cues })).data;
  assert.equal(r.status, 'failed');
  assert.equal(r.code, 'has-loops');
  const lib = (await call('GET', '/api/library')).data;
  assert.equal(lib.videos.find((x) => x.id === v.id).loops.length, 1);
});

test('a browser error is reported; settings can be changed', async () => {
  const v = await add('eeeeeeeeeee', 'No captions');
  const run = (await call('POST', '/api/admin/auto-loops/runs', { videoId: v.id })).data;
  const r = (await call('POST', `/api/admin/auto-loops/runs/${run.runId}/videos/${v.id}`, { error: 'This video has no French captions on YouTube.', description: fixture.description, duration: 1070 })).data;
  assert.equal(r.status, 'failed');
  assert.match(r.reason, /no French captions/);
  const s = (await call('PUT', '/api/admin/auto-loops/settings', { chapterMatch: ['English Translation', 'traduction'] })).data.settings;
  assert.deepEqual(s.chapterMatch, ['English Translation', 'traduction']);
  const saved = JSON.parse(await fs.readFile(path.join(dataDir, 'auto-loops.json'), 'utf8'));
  assert.deepEqual(saved.settings.chapterMatch, ['English Translation', 'traduction']);
});

test('the loop helper page opens without the PIN; its API calls still need login', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-autoloops-pin-'));
  const c = await createApp({ dataDir: dir, verifyLinks: false, accessPin: '4821', log: { log() {} } });
  const s = await new Promise((res) => {
    const x = c.app.listen(0, '127.0.0.1', () => res(x));
  });
  const b = `http://127.0.0.1:${s.address().port}`;
  try {
    // As if from another device through a proxy: the PIN is needed for the app…
    const far = { 'X-Forwarded-For': '192.168.1.50' };
    const app = await globalThis.__owntubeFetch(`${b}/`, { headers: far, redirect: 'manual' });
    assert.equal(app.status, 401);
    // …but not for the loop helper page itself (no personal data in it).
    const page = await globalThis.__owntubeFetch(`${b}/loop-helper.html`, { headers: far });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Owntube loop helper/);
    assert.equal((await globalThis.__owntubeFetch(`${b}/js/loop-helper.js`, { headers: far })).status, 200);
    // Its API calls still need the PIN and a login.
    assert.equal((await globalThis.__owntubeFetch(`${b}/api/admin/auto-loops`, { headers: far })).status, 401);
    assert.equal((await globalThis.__owntubeFetch(`${b}/api/admin/auto-loops`)).status, 401);
  } finally {
    s.close();
  }
});
