import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { cleanTef } from '../lib/tef.js';
import { serverDay } from '../lib/tracking.js';
import { ADMIN, login } from './helpers.js';
import { HOW, PLAN, PRESETS, TASKS, TEST_OF, WEEKS, aboutOf, addDays, forecast, lessonAbout, mondayOf, nextLevel, stepsFor, tasksFor, weekOf, weekOne, weekday } from '../public/js/tef-plan.js';
import { ROAD_TO_A1, courseLessons, goalsOf, lessonName } from '../public/js/tef-course.js';

const sum = (tasks) => tasks.reduce((n, t) => n + t.minutes, 0);
const types = (tasks) => tasks.map((t) => t.type);

test('tef: weeks start on Mondays, also when you begin on a weekend', () => {
  assert.equal(weekday('2026-12-28'), 0);
  assert.equal(weekOne('2026-12-27'), '2026-12-28');
  assert.equal(weekOne('2026-12-30'), '2026-12-28');
  assert.equal(mondayOf('2027-01-03'), '2026-12-28');
  const week = (day, repeats) => weekOf('2026-12-27', day, repeats);
  assert.deepEqual(['2026-12-27', '2026-12-28', '2027-01-03', '2027-01-04', '2027-04-24'].map((d) => week(d)), [0, 1, 1, 2, WEEKS]);
  assert.equal(week('2027-04-26'), 12, 'after the last week, weeks 12 to 16 go round');
  assert.equal(week('2027-05-31'), 12);
  // Repeating week 1 leaves the days before it alone.
  assert.deepEqual(['2027-01-03', '2027-01-04', '2027-01-11'].map((d) => week(d, ['2027-01-04'])), [1, 1, 2]);
});

test('tef: 4 hours on weekdays, 6 on weekend days, every week, with and without a course', () => {
  assert.equal(PLAN.length, WEEKS);
  for (const w of PLAN) assert.equal(w.days.length, 5);
  for (const course of ['Lesson', '']) {
    for (let n = 1; n <= WEEKS; n += 1) {
      for (let d = 0; d < 7; d += 1) {
        const day = addDays('2026-12-28', 7 * (n - 1) + d);
        const tasks = tasksFor(n, day, { course });
        const mock = n === WEEKS && d === 5;
        assert.equal(sum(tasks), mock ? 210 : d < 5 ? 240 : 360, `${day} ${course}`);
        for (const t of tasks) assert.ok(t.about !== undefined && t.about !== '' && t.minutes > 0, `${day} ${t.type}`);
        if (!mock) assert.equal(types(tasks).includes('course'), Boolean(course));
      }
    }
    const first = tasksFor(0, '2026-12-27', { course });
    assert.equal(sum(first), 240);
    assert.equal(first[0].type, 'prepare', 'nothing to review on the first day');
  }
  for (const type of Object.keys(TASKS)) assert.ok(Object.keys(HOW).some((k) => k.startsWith(`${type}.`)), `${type} has instructions`);
  for (const key of [...Object.keys(PRESETS), ...Object.keys(TEST_OF)]) assert.ok(HOW[key]?.how.length, key);
  assert.deepEqual(nextLevel(50, '2026-12-27'), { level: 'A2', hours: 285, day: '2027-02-17' });
  assert.equal(nextLevel(5000, '2026-12-27').day, '2026-12-27');
});

const titles = [
  'French Course 2026 : Road to A1 !',
  "Learning French for Beginners - Unité 1, Lesson 3 : Parler Français",
  'Learning French for Beginners - Unité 1, Lesson 3 : Homeworks',
  "Learning French for Beginners - Unité 1, Lesson 4 : J'étudie à Lille",
  'Learning French for Beginners - Unité 1, Lesson 4 : Homeworks',
  'Learning French for Beginners - Unité 1 - EXAMEN FINAL !',
  'French Vocabulary, Pronunciation, Sentences : Unité 1',
  'Learning French for Beginners - Unité 2 - Introduction',
  'French for Beginners : Unité 6, Chap.1 : Verbes Pronominaux',
  'French for Beginners : Unité 6, Chap.1 : Devoirs',
];
const youtube = ['QwG3VmSxwYa', 'cANsEsE3AZs', 'EZDMdsOCNEw', 'eyAT9YDGFnA', 'nreKIOyKf6Q', 'lKcISoCacaE', 'nm6TNNbkEY0', 'kmwlk9Ug800', 'nfuPmcQOPpc', 'ug0n6t1l65I'];

test('tef: a chapter and its homework are one lesson', () => {
  const lessons = courseLessons(titles.map((title, i) => ({ id: `v${i}`, title, youtubeId: youtube[i] })));
  assert.deepEqual(lessons.map((l) => [l.id, l.before.length, l.homework.map((v) => v.id), l.exam]), [
    ['v1', 1, ['v2'], false],
    ['v3', 0, ['v4'], false],
    ['v5', 0, ['v6'], true],
    ['v8', 1, ['v9'], false],
  ]);
  assert.equal(lessonName(titles[3]), "Unité 1, Lesson 4 : J'étudie à Lille");
  assert.ok(goalsOf(lessons[1]).known);
  assert.deepEqual([goalsOf(lessons[0]).known, goalsOf(lessons[0]).points[0]], [false, 'The topic: Parler Français']);
  // Another playlist, without chapters: each video is a lesson.
  assert.equal(courseLessons([{ id: 'a', title: 'Au café' }, { id: 'b', title: 'La gare' }]).length, 2);
});

test('tef: the steps of new loops and of the review', () => {
  const loop = (id, i, extra) => ({ id, a: i * 5, b: i * 5 + 4, fr: `Phrase ${id}`, en: id, ...extra });
  const videos = [
    { id: 'done', title: 'Practised', testEligible: 'x', loops: [loop('p', 0)] },
    { id: 'one', title: 'One', loops: [loop('a', 0), loop('b', 1), loop('c', 2), { id: 'x', a: 20, b: 24, label: 'Sentence 4' }] },
    { id: 'two', title: 'Two', loops: [loop('d', 0), loop('e', 1)] },
  ];
  const day = '2027-01-20';
  const now = Date.parse(`${day}T12:00:00Z`);
  const steps = (type, ctx, loops) => stepsFor({ type, loops }, { day, week: 4, videos, now, ...ctx });

  const fresh = steps('loops', { learnt: { 'one/a': day }, tested: new Map() }, 3);
  assert.deepEqual(fresh.map((s) => s.key), [...Object.keys(PRESETS).slice(0, 5), ...Object.keys(PRESETS).slice(0, 5)]);
  assert.deepEqual([fresh[0].videoId, fresh[0].loops, fresh[5].videoId, fresh[5].loops], ['one', ['b', 'c'], 'two', ['d']], 'a loop without text or already learnt is left out');
  assert.equal(steps('loops', { videoId: 'two' }, 1)[0].videoId, 'two', 'the video you chose comes first');
  assert.deepEqual(steps('loops', { videos: [] }, 5), [{ key: 'loops.none' }]);

  const h = (at, missed = false) => ({ score: missed ? 40 : 100, at: `${at}T10:00:00Z`, missed, streak: missed ? 0 : 1 });
  const marked = videos.map((v) => ({ ...v, testEligible: 'x' }));
  const review = steps('review', {
    videos: marked,
    learnt: { 'one/a': '2027-01-19', 'one/b': '2027-01-10', 'one/c': '2027-01-01', 'two/d': '2027-01-02', 'gone/z': '2027-01-01', 'two/e': day },
    fr: new Map([['one/b', h('2027-01-11', true)], ['one/c', h('2027-01-02')], ['two/d', h('2027-01-18')]]),
    gap: new Map([['one/c', h('2027-01-08')]]),
  });
  assert.deepEqual(review.map((s) => [s.key, s.keys]), [
    ['review.due', ['one/b']],
    ['review.fr', ['one/a']],
    ['review.gap', ['one/b', 'two/d']],
    ['review.old', ['one/c']],
  ]);
  assert.deepEqual(steps('review', { videos: marked }), [{ key: 'review.free' }]);
  // A video without 🎓 is never tested, however often its loops were missed.
  const missed = { videos: videos.filter((v) => v.id !== 'done'), learnt: { 'one/a': '2027-01-19' }, fr: new Map([['one/b', h('2027-01-11', true)]]) };
  assert.deepEqual(steps('review', missed), [{ key: 'review.free' }]);
  assert.deepEqual(steps('weektest', missed), [{ key: 'review.free' }]);
});

test('tef: a long lesson takes two days, and the plan shows when each comes', () => {
  const list = [['a', 'Unité 2, Chapitre 6 : Parler de son Amoureux'], ['b', 'Unité 2 : Examen Final !'], ['c', 'Unité 3, Chapitre 1 : Le Marché Parisien', 'fw0wTgn_CDs'], ['d', 'NLF French Course for Beginners, Unité 3.1 : Devoirs'], ['e', 'Unité 7, Chap. 3 : Le règlement']];
  const videos = list.map(([id, title, youtubeId = id]) => ({ id, title, youtubeId }));
  const course = { videoIds: ['a', 'b', 'c', 'd', 'e'] };
  const lessons = courseLessons(videos);
  const done = { a: '2027-01-05', b: '2027-01-06' };
  const steps = (half) => stepsFor({ type: 'course' }, { day: '2027-01-07', week: 2, videos, course, lessons: done, half }).map((s) => [s.key, s.videoId]);
  assert.deepEqual(steps({}), [['course.goals', 'c'], ['course.first', 'c']]);
  assert.deepEqual(steps({ c: '2027-01-07' }), [['course.rest', 'c'], ['course.homework', 'd'], ['course.recall', 'c']]);
  assert.match(lessonAbout(lessons[2]), /Marché Parisien\. Day 1 of 2: up to minute 45$/);
  assert.match(lessonAbout(lessons[2], { c: '2027-01-07' }), /Day 2 of 2/);
  assert.equal(lessonAbout(lessons[0]), 'Unité 2, Chapitre 6 : Parler de son Amoureux');

  const state = { start: '2026-12-27', repeats: [], days: {}, lessons: done, half: {} };
  // Friday: the first half today, the rest on Saturday, the next lesson on Sunday.
  let weeks = forecast(state, '2027-01-08', lessons);
  assert.deepEqual([weeks[1].monday, weeks[1].lessons, weeks[2].lessons], ['2027-01-04', ['2.6', 'exam 2', '3.1', '7.3'], []]);
  assert.equal(weeks[2].grammar[0], PLAN[2].grammar, 'after the course, grammar goes on with the past');
  weeks = forecast(state, '2027-01-09', lessons);
  assert.deepEqual([weeks[1].lessons, weeks[2].lessons], [['2.6', 'exam 2', '3.1'], ['7.3']], 'a day later, the last lesson moves to Monday');
  assert.deepEqual(forecast({ ...state, half: { c: '2027-01-08' } }, '2027-01-09', lessons)[1].lessons.at(-1), '7.3');
  // Without a course, grammar is there from the first week.
  assert.equal(forecast({ ...state, lessons: {} }, '2026-12-27')[0].grammar[0], PLAN[0].grammar);
});

test('tef: the checks are in weeks 5, 8, 11 and 17', () => {
  assert.deepEqual(PLAN.map((w, i) => (w.check ? i + 1 : 0)).filter(Boolean), [5, 8, 11, 17]);
  assert.match(aboutOf('exam', 5, 6, true), /^First check.*Unités 1 to 5/);
  assert.match(aboutOf('exam', 8, 6, true), /^A2 check/);
  assert.match(aboutOf('exam', 3, 6, true), /your day and your family/);
});

test('tef: a damaged file is made valid', () => {
  const d = cleanTef({ on: 'yes', start: 'soon', courseId: 7, hidden: ['nope', 'loops.learn'], learnt: { 'a/b': '2027-01-01', 'a/c': 'x', '../': '2027-01-01' }, days: { '2027-01-01': [{ id: 'review', type: 'review', status: 'odd', seconds: -5, steps: [{ key: '<b>' }] }, { type: 'x' }], bad: [] } });
  assert.deepEqual([d.on, d.start, d.courseId, d.hidden, d.learnt, Object.keys(d.days)], [false, '', null, ['loops.learn'], { 'a/b': '2027-01-01' }, ['2027-01-01']]);
  assert.deepEqual(d.days['2027-01-01'].map((t) => [t.status, t.seconds, t.steps]), [['todo', 0, []]]);
});

// ---------- the server ----------
let server;
let base;
let dataDir;
let admin;
const call = async (method, url, body, cookie = admin) => {
  const r = await fetch(base + url, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-tef-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {}, warn() {}, error() {} } });
  server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
  admin = await login(base, ADMIN);
});
after(async () => {
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('tef: a day is planned, recorded and kept', async () => {
  const day = serverDay();
  const at = `/api/admin/tef?day=${day}`;
  const ids = [];
  for (const [i, title] of titles.entries()) ids.push((await call('POST', '/api/videos/youtube', { url: `https://www.youtube.com/watch?v=${youtube[i]}`, title })).body.video.id);
  const { playlist } = (await call('POST', '/api/playlists', { name: 'NFL' })).body;
  await call('POST', `/api/playlists/${playlist.id}/videos`, { videoIds: ids });

  let d = (await call('GET', at)).body;
  assert.deepEqual([d.on, d.days], [false, {}], 'nothing happens before you turn it on');
  assert.equal((await call('GET', '/api/library')).body.tefOn, false);

  d = (await call('PUT', at, { on: true })).body;
  assert.deepEqual([d.start, d.courseId], [day, playlist.id], 'the course playlist is found by its name');
  assert.equal((await call('GET', '/api/library')).body.tefOn, true);
  assert.deepEqual(Object.keys(d.lessons), [ids[1]], 'Unité 1, Lesson 3 was finished before');
  const course = d.days[day].find((t) => t.type === 'course');
  assert.equal(course.about, "Unité 1, Lesson 4 : J'étudie à Lille");

  const task = (id, body, date = day) => call('PATCH', `/api/admin/tef/days/${date}/tasks/${id}?day=${day}`, body);
  d = (await task('course', { status: 'doing', steps: [{ key: 'course.goals', videoId: ids[3], lesson: ids[3], evil: 1 }, { key: 'course.recall' }], step: 1, addSeconds: 30 })).body;
  d = (await task('course', { addSeconds: 45, text: 'J’étudie à Lille.' })).body;
  let t = d.days[day].find((x) => x.id === 'course');
  assert.deepEqual([t.seconds, t.step, t.text, t.steps[0]], [75, 1, 'J’étudie à Lille.', { key: 'course.goals', videoId: ids[3], lesson: ids[3] }]);
  await call('POST', `/api/admin/tef/learnt?day=${day}`, { keys: ['a/b', '<script>'], lesson: ids[3] });
  d = (await task('course', { status: 'done' })).body;
  t = d.days[day].find((x) => x.id === 'course');
  assert.ok(t.doneAt);
  assert.deepEqual([d.learnt, d.lessons[ids[3]]], [{ 'a/b': day }, day]);
  d = (await task('course', { status: 'todo' })).body;
  assert.equal(d.days[day].find((x) => x.id === 'course').doneAt, undefined);
  assert.equal((await task('course', { status: 'maybe' })).status, 400);
  assert.equal((await task('nothing', { status: 'done' })).status, 404);
  assert.equal((await task('course', { status: 'done' }, '__proto__')).status, 404);

  // Your own tasks.
  d = (await call('POST', `/api/admin/tef/days/${day}/tasks?day=${day}`, { title: 'Tutor homework', minutes: 20 })).body;
  const own = d.days[day].at(-1);
  assert.deepEqual([own.type, own.title, own.minutes], ['own', 'Tutor homework', 20]);
  assert.equal((await call('POST', `/api/admin/tef/days/${day}/tasks?day=${day}`, { title: ' ' })).status, 400);
  assert.equal((await call('DELETE', `/api/admin/tef/days/${day}/tasks/course?day=${day}`)).status, 400);

  // Another lesson or no course: what you did today stays, the rest is planned again.
  d = (await call('PUT', at, { lesson: ids[8] })).body;
  assert.deepEqual(Object.keys(d.lessons).sort(), [ids[1], ids[3], ids[5]].sort());
  d = (await call('PUT', at, { courseId: '' })).body;
  assert.equal(d.courseId, '');
  assert.ok(d.days[day].some((x) => x.id === 'course'), 'it was started, so it stays');
  assert.ok(d.days[day].some((x) => x.id === own.id));
  assert.equal((await call('PUT', at, { courseId: 'gone' })).status, 404);

  await call('POST', `/api/admin/tef/learnt?day=${day}`, { half: ids[8] });
  assert.deepEqual((await call('GET', at)).body.half, { [ids[8]]: day });

  // Instructions, and a repeated week.
  d = (await call('PUT', at, { hide: 'loops.learn' })).body;
  assert.deepEqual(d.hidden, ['loops.learn']);
  assert.equal((await call('PUT', at, { hide: 'x' })).status, 400);
  assert.deepEqual((await call('PUT', at, { show: 'all' })).body.hidden, []);
  d = (await call('PUT', at, { repeatWeek: true })).body;
  assert.deepEqual(d.repeats, [addDays(mondayOf(day), 7)]);
  assert.deepEqual((await call('PUT', at, { repeatWeek: false })).body.repeats, []);

  assert.equal((await call('DELETE', `/api/admin/tef/days/${day}/tasks/${own.id}?day=${day}`)).status, 200);
  d = (await call('PUT', at, { on: false })).body;
  assert.ok(d.days[day].length, 'leaving TEF mode keeps the record');

  // Export and import.
  const file = (await call('GET', '/api/export')).body;
  assert.equal(file.tef.start, day);
  await call('POST', `/api/admin/tef/learnt?day=${day}`, { keys: ['c/d'] });
  await call('POST', '/api/import?mode=merge', file);
  assert.deepEqual(Object.keys((await call('GET', at)).body.learnt), ['a/b', 'c/d']);
  await call('POST', '/api/import?mode=replace', file);
  assert.deepEqual(Object.keys((await call('GET', at)).body.learnt), ['a/b']);
});

test('tef: the plan is the parent’s only', async () => {
  await call('POST', '/api/admin/users', { name: 'Leo', email: 'leo@example.com', password: 'leo-pass-123' });
  const leo = await login(base, { email: 'leo@example.com', password: 'leo-pass-123' });
  assert.equal((await call('GET', '/api/admin/tef', null, leo)).status, 403);
  assert.equal((await call('GET', '/api/library', null, leo)).body.tefOn, false);
  assert.ok(ROAD_TO_A1);
});
