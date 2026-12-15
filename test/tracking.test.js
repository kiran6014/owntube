import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { login } from './helpers.js';
import { periodOf, topParts, serverDay, addDays, cleanDay } from '../lib/tracking.js';

let server;
let base;
let dataDir;
let admin;
let kid;
const day = serverDay();

const call = async (cookie, method, url, body, headers = {}) => {
  const r = await fetch(base + url, {
    method,
    headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => null) };
};

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-track-'));
  const ctx = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  await new Promise((resolve) => {
    server = ctx.app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
  admin = await login(base);
  const child = { name: 'Maya', email: 'maya@example.com', password: 'maya-pass-1' };
  kid = (await call(admin, 'POST', '/api/admin/users', child)).body.user;
  kid.cookie = await login(base, child);
});
after(async () => {
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
});

test('periods: day, Monday-to-Sunday week, calendar month', () => {
  assert.deepEqual(periodOf('daily', '2026-12-14'), { key: 'D2026-12-14', start: '2026-12-14', end: '2026-12-14', label: '2026-12-14' });
  const w = periodOf('weekly', '2026-12-17'); // a Thursday
  assert.equal(w.start, '2026-12-14');
  assert.equal(w.end, '2026-12-20');
  assert.equal(periodOf('weekly', '2026-12-14').key, w.key);
  const m = periodOf('monthly', '2026-02-10');
  assert.equal(m.start, '2026-02-01');
  assert.equal(m.end, '2026-02-28');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(cleanDay('1999-01-01'), serverDay(), 'far-away dates from the browser are not believed');
});

test('most-replayed parts', () => {
  assert.deepEqual(topParts([1, 1, 1]), []);
  const parts = topParts([1, 1, 4, 4, 1, 2.5, 1]);
  assert.deepEqual(parts[0], { from: 10, to: 20, times: 4 });
});

let video;
let playlist;
test('the parent assigns a video and a playlist; the child sees them under My tasks', async () => {
  video = (await call(admin, 'POST', '/api/videos/youtube', { url: 'https://youtu.be/aaaaaaaaaaa', title: 'Lesson 1' })).body.video;
  const v2 = (await call(admin, 'POST', '/api/videos/youtube', { url: 'https://youtu.be/bbbbbbbbbbb', title: 'Lesson 2' })).body.video;
  playlist = (await call(admin, 'POST', '/api/playlists', { name: 'Week list' })).body.playlist;
  await call(admin, 'POST', `/api/playlists/${playlist.id}/videos`, { videoIds: [v2.id] });

  assert.equal((await call(kid.cookie, 'POST', '/api/admin/assignments', { userId: kid.id, kind: 'video', targetId: video.id, schedule: 'daily' })).status, 403);
  const bad = await call(admin, 'POST', '/api/admin/assignments', { userId: kid.id, kind: 'video', targetId: video.id, schedule: 'hourly' });
  assert.equal(bad.status, 400);
  const a1 = await call(admin, 'POST', '/api/admin/assignments', { userId: kid.id, kind: 'video', targetId: video.id, schedule: 'daily' });
  assert.equal(a1.status, 201);
  const a2 = await call(admin, 'POST', '/api/admin/assignments', { userId: kid.id, kind: 'playlist', targetId: playlist.id, schedule: 'weekly' });
  assert.equal(a2.status, 201);

  const lib = (await call(kid.cookie, 'GET', '/api/library')).body;
  assert.ok(lib.shared.some((s) => s.playlist.name === 'Assigned to you' && s.videos[0].id === video.id));
  assert.ok(lib.shared.some((s) => s.playlist.id === playlist.id && s.playlist.assigned));

  const home = (await call(kid.cookie, 'GET', `/api/home?day=${day}`)).body;
  assert.equal(home.assignments.length, 2);
  assert.ok(home.assignments.every((a) => !a.done));
  assert.equal(home.assignments[0].items[0].title, 'Lesson 1');
});

test('watching 95 % completes the video; replays build the heatmap', async () => {
  const report = (segments, extra = {}) => call(kid.cookie, 'POST', '/api/progress', { videoId: video.id, title: 'Lesson 1', day, duration: 100, segments, seconds: 30, ...extra });
  assert.equal((await report([[0, 50]])).body.completedNow, false);
  let home = (await call(kid.cookie, 'GET', `/api/home?day=${day}`)).body;
  assert.equal(home.assignments[0].items[0].percent, 50);
  // A-B loop on 20–30 s, three times.
  await report([[20, 30], [20, 30], [20, 30]], { loops: 3 });
  const done = await report([[50, 100]]);
  assert.equal(done.body.completedNow, true);

  home = (await call(kid.cookie, 'GET', `/api/home?day=${day}`)).body;
  const daily = home.assignments.find((a) => a.kind === 'video');
  assert.equal(daily.done, true);
  assert.equal(daily.items[0].percent, 100);

  const heat = (await call(kid.cookie, 'GET', `/api/progress/${video.id}`)).body;
  assert.equal(heat.percent, 100);
  assert.equal(heat.loops, 3);
  assert.equal(heat.seconds, 90);
  assert.equal(heat.heat[4], 4); // 20–25 s watched once plus three loops
  assert.deepEqual(heat.top[0], { from: 20, to: 30, times: 4 });

  // The Admin sees Maya's heatmap while viewing her library, and the feed says she finished.
  const asKid = (await call(admin, 'GET', `/api/progress/${video.id}`, null, { 'X-Owntube-As': kid.id })).body;
  assert.equal(asKid.loops, 3);
  assert.equal((await call(admin, 'GET', `/api/progress/${video.id}`)).body.percent, 0);
  const feed = (await call(admin, 'GET', '/api/admin/family')).body.notifications;
  assert.match(feed[0].text, /finished “Lesson 1” \(daily task\)/);
});

test('bad reports are refused or trimmed', async () => {
  assert.equal((await call(kid.cookie, 'POST', '/api/progress', { videoId: '../x' })).status, 400);
  const r = await call(kid.cookie, 'POST', '/api/progress', { videoId: video.id, day, duration: 100, segments: [[-5, 10], [90, 500], 'x'], seconds: 99999 });
  assert.equal(r.status, 200);
  const heat = (await call(kid.cookie, 'GET', `/api/progress/${video.id}`)).body;
  assert.equal(heat.seconds, 210); // 90 + at most 120 per report
});

test('the parent can mark a task done by hand and undo it', async () => {
  const tasks = (await call(admin, 'GET', `/api/admin/assignments?day=${day}`)).body.children[0].assignments;
  const weekly = tasks.find((a) => a.kind === 'playlist');
  assert.equal(weekly.done, false);
  assert.equal(weekly.period.key, periodOf('weekly', day).key);
  const marked = await call(admin, 'POST', `/api/admin/assignments/${weekly.id}/complete`, { day });
  assert.equal(marked.body.assignment.done, true);
  assert.equal(marked.body.assignment.manual, true);
  const undo = await call(admin, 'POST', `/api/admin/assignments/${weekly.id}/complete`, { day, done: false });
  assert.equal(undo.body.assignment.done, false);
  const next = (await call(admin, 'GET', `/api/admin/assignments?day=${day}`)).body.children[0].assignments;
  assert.equal(next.find((a) => a.kind === 'video').done, true);
  await call(admin, 'DELETE', `/api/admin/assignments/${weekly.id}`);
  assert.equal((await call(kid.cookie, 'GET', `/api/home?day=${day}`)).body.assignments.length, 1);
});

test('export and import keep assignments and watch history', async () => {
  const exp = (await call(admin, 'GET', '/api/export')).body;
  const maya = exp.family[0];
  assert.equal(maya.assignments.length, 1);
  assert.equal(maya.activity.videos[video.id].loops, 3);
  const dir2 = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-track2-'));
  const c2 = await createApp({ dataDir: dir2, verifyLinks: false, log: { log() {} } });
  const s2 = await new Promise((resolve) => {
    const s = c2.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const b2 = `http://127.0.0.1:${s2.address().port}`;
  try {
    const cookie = await login(b2);
    const r = await fetch(`${b2}/api/import?mode=merge`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(exp) });
    assert.equal(r.status, 200);
    const tasks = await (await fetch(`${b2}/api/admin/assignments?day=${day}`, { headers: { cookie } })).json();
    const a = tasks.children[0].assignments[0];
    assert.equal(a.title, 'Lesson 1');
    assert.equal(a.done, true, 'the watch history came along');
  } finally {
    s2.close();
    await fs.rm(dir2, { recursive: true, force: true });
  }
});

test('the dashboard shows everyone: time per day and video, tasks, replays, saves', async () => {
  assert.equal((await call(kid.cookie, 'GET', '/api/admin/dashboard')).status, 403);
  const d = (await call(admin, 'GET', `/api/admin/dashboard?day=${day}&days=7`)).body;
  assert.equal(d.days, 7);
  assert.deepEqual(d.people.map((p) => p.user.role), ['admin', 'child']);
  const maya = d.people[1];
  assert.equal(maya.perDay.length, 7);
  assert.equal(maya.perDay.at(-1).day, day);
  assert.equal(maya.today, 210);
  assert.equal(maya.week, 210);
  assert.equal(maya.videos[0].title, 'Lesson 1');
  assert.equal(maya.videos[0].percent, 100);
  assert.equal(maya.videos[0].loops, 3);
  assert.deepEqual(maya.replayed[0], { videoId: video.id, title: 'Lesson 1', from: 20, to: 30, times: 4 });
  assert.equal(maya.tasks.total, 1);
  assert.equal(maya.tasks.done, 1);
  assert.match(maya.recent[0].text, /finished/);
  assert.ok(d.notifications.length >= 1);
  assert.equal(d.people[0].today, 0);
});

test('tasks from the child’s own library, with a minutes-a-day goal', async () => {
  const who = { name: 'Leo', email: 'leo@example.com', password: 'leo-pass-1' };
  const leo = (await call(admin, 'POST', '/api/admin/users', who)).body.user;
  const leoCookie = await login(base, who);
  const as = { 'X-Owntube-As': leo.id };
  // Leo's own playlist (the Admin adds it while viewing Leo's library).
  const v = (await call(admin, 'POST', '/api/videos/youtube', { url: 'https://youtu.be/ccccccccccc', title: 'Leo song' }, as)).body.video;
  const list = (await call(admin, 'POST', '/api/playlists', { name: 'Leo list' }, as)).body.playlist;
  await call(admin, 'POST', `/api/playlists/${list.id}/videos`, { videoIds: [v.id] }, as);
  // The dialog reads Leo's library, not the Admin's.
  const seen = (await call(admin, 'GET', '/api/library', null, as)).body;
  assert.deepEqual(seen.playlists.map((p) => p.name), ['Leo list']);

  // Not in the Admin's library: refused unless it is from Leo's.
  assert.equal((await call(admin, 'POST', '/api/admin/assignments', { userId: leo.id, kind: 'playlist', targetId: list.id, schedule: 'daily' })).status, 404);
  for (const bad of [3, 121, 7.5, 'x']) {
    const r = await call(admin, 'POST', '/api/admin/assignments', { userId: leo.id, kind: 'playlist', targetId: list.id, from: 'child', schedule: 'daily', minutesPerDay: bad });
    assert.equal(r.status, 400, `minutesPerDay ${bad}`);
  }
  const made = await call(admin, 'POST', '/api/admin/assignments', { userId: leo.id, kind: 'playlist', targetId: list.id, from: 'child', schedule: 'daily', minutesPerDay: 5 });
  assert.equal(made.status, 201);

  // Leo's own list is not shown again as an assigned shared list.
  const lib = (await call(leoCookie, 'GET', '/api/library')).body;
  assert.equal(lib.shared.length, 0);

  let home = (await call(leoCookie, 'GET', `/api/home?day=${day}`)).body;
  assert.equal(home.assignments.length, 1);
  let task = home.assignments[0];
  assert.equal(task.title, 'Leo list');
  assert.equal(task.from, 'child');
  assert.equal(task.items[0].listId, list.id);
  assert.deepEqual(task.time, { minutesPerDay: 5, goal: 5, minutes: 0, today: 0, met: false });

  // 4 minutes is not enough even if the video was watched to the end.
  const report = (seconds, segments) => call(leoCookie, 'POST', '/api/progress', { videoId: v.id, day, duration: 60, segments, seconds });
  for (let i = 0; i < 2; i++) await report(120, [[0, 60]]);
  home = (await call(leoCookie, 'GET', `/api/home?day=${day}`)).body;
  task = home.assignments[0];
  assert.equal(task.time.minutes, 4);
  assert.equal(task.done, false, 'a time goal is about minutes, not finishing the video');
  await report(60, [[0, 60]]);
  task = (await call(leoCookie, 'GET', `/api/home?day=${day}`)).body.assignments[0];
  assert.equal(task.time.minutes, 5);
  assert.equal(task.done, true);
  const feed = (await call(admin, 'GET', '/api/admin/family')).body.notifications;
  assert.ok(feed.some((n) => /watched 5 min a day of “Leo list” \(daily task\)/.test(n.text)));

  // The dashboard shows the goal, and video titles from the library when the player sent none.
  const dash = (await call(admin, 'GET', `/api/admin/dashboard?day=${day}`)).body.people.find((p) => p.user.id === leo.id);
  assert.equal(dash.tasks.list[0].time.minutesPerDay, 5);
  assert.equal(dash.videos[0].title, 'Leo song');

  // Changing the schedule to weekly and the goal: the same task, a weekly goal.
  const again = await call(admin, 'POST', '/api/admin/assignments', { userId: leo.id, kind: 'playlist', targetId: list.id, from: 'child', schedule: 'weekly', minutesPerDay: 10 });
  assert.equal(again.body.assignment?.id || again.body.id, made.body.assignment?.id || made.body.id);
  task = (await call(leoCookie, 'GET', `/api/home?day=${day}`)).body.assignments[0];
  assert.equal(task.time.goal, 70);
  assert.equal(task.done, false);
  // No goal: back to "finish every video".
  await call(admin, 'POST', '/api/admin/assignments', { userId: leo.id, kind: 'playlist', targetId: list.id, from: 'child', schedule: 'weekly' });
  task = (await call(leoCookie, 'GET', `/api/home?day=${day}`)).body.assignments[0];
  assert.equal(task.time, null);
  assert.equal(task.done, true);

  // The export keeps where the task points.
  await call(admin, 'POST', '/api/admin/assignments', { userId: leo.id, kind: 'video', targetId: v.id, from: 'child', schedule: 'daily', minutesPerDay: 20 });
  const exp = (await call(admin, 'GET', '/api/export')).body;
  const leoOut = exp.family.find((c) => c.email === who.email);
  assert.deepEqual(
    leoOut.assignments.map(({ kind, from, schedule, minutesPerDay }) => ({ kind, from, schedule, minutesPerDay })),
    [
      { kind: 'playlist', from: 'child', schedule: 'weekly', minutesPerDay: undefined },
      { kind: 'video', from: 'child', schedule: 'daily', minutesPerDay: 20 },
    ],
  );
});
