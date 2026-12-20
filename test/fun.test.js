import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { login } from './helpers.js';
import { serverDay } from '../lib/tracking.js';
import { settle, settleStudy, charge, blankSettings, lockedCopy, MAX_TICK } from '../lib/fun.js';

let server;
let base;
let dataDir;
let ctx;
let admin;
let kid;
const day = serverDay();

const call = async (cookie, method, url, body) => {
  const r = await fetch(base + url, {
    method,
    headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => null) };
};
/** Pretends the last report of the child's play pass was `seconds` ago. */
const age = (passId, seconds) => {
  ctx.fun.passes.get(passId).lastTick -= seconds * 1000;
};

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-fun-'));
  ctx = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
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

test('settle: locked until every task is done, then minutes per task, once per period; balance carries over', () => {
  const cfg = { ...blankSettings(), minutesPerTask: 10 };
  const t = (id, done, key = 'D2026-12-14') => ({ id, done, period: { key } });
  assert.deepEqual(settle(cfg, [t('a', true), t('b', false)]), { unlocked: false, left: 1, earnedNow: 0 });
  assert.equal(cfg.balance, 0);
  assert.equal(settle(cfg, [t('a', true), t('b', true)]).earnedNow, 1200);
  assert.equal(settle(cfg, [t('a', true), t('b', true)]).earnedNow, 0, 'no double pay');
  cfg.balance -= 500;
  // Next day: locked again until done; the 700 seconds left are kept.
  assert.equal(settle(cfg, [t('a', false, 'D2026-12-15')]).unlocked, false);
  assert.equal(cfg.balance, 700);
  settle(cfg, [t('a', true, 'D2026-12-15')]);
  assert.equal(cfg.balance, 1300);
  // No tasks at all: unlocked, nothing earned.
  assert.deepEqual(settle(cfg, []), { unlocked: true, left: 0, earnedNow: 0 });
});

test('charge: only time while playing, capped after a silence, never below zero', () => {
  const cfg = { ...blankSettings(), balance: 100 };
  const now = 1_000_000;
  const pass = { lastTick: now - 30_000, playing: false };
  assert.equal(charge(cfg, pass, true, now), 0, 'it was paused');
  assert.equal(charge(cfg, pass, true, now + 15_000), 15);
  assert.equal(charge(cfg, pass, false, now + 15_000 + 600_000), MAX_TICK, 'a long silence costs at most MAX_TICK');
  assert.equal(cfg.balance, 100 - 15 - MAX_TICK);
  charge(cfg, pass, true, now + 700_000);
  assert.equal(charge(cfg, pass, true, now + 760_000), 100 - 15 - MAX_TICK);
  assert.equal(cfg.balance, 0);
  assert.equal(lockedCopy({ id: 'x', source: 'youtube', youtubeId: 'abc', url: 'u', title: 'T' }).youtubeId, undefined);
});

test('an earned playlist: locked, unlocked by tasks, paid per minute, stopped at zero', async () => {
  const add = async (cookie, id, title) => (await call(cookie, 'POST', '/api/videos/youtube', { url: `https://youtu.be/${id}`, title })).body.video;
  const cartoon = await add(admin, 'aaaaaaaaaaa', 'Cartoon');
  const lesson = await add(admin, 'bbbbbbbbbbb', 'Lesson');
  const fun = (await call(admin, 'POST', '/api/playlists', { name: 'Cartoons' })).body.playlist;
  await call(admin, 'POST', `/api/playlists/${fun.id}/videos`, { videoIds: [cartoon.id] });
  await call(admin, 'PATCH', `/api/playlists/${fun.id}`, { shared: true });
  await call(admin, 'POST', '/api/admin/assignments', { userId: kid.id, kind: 'video', targetId: lesson.id, schedule: 'daily' });

  // Before it's marked earned the child sees everything.
  let lib = (await call(kid.cookie, 'GET', '/api/library')).body;
  assert.equal(lib.shared.find((s) => s.playlist.id === fun.id).videos[0].youtubeId, 'aaaaaaaaaaa');

  const cands = (await call(admin, 'GET', `/api/admin/fun?day=${day}`)).body.children[0].candidates;
  assert.ok(cands.some((c) => c.id === fun.id));
  const set = await call(admin, 'PUT', `/api/admin/fun/${kid.id}`, { playlistIds: [fun.id], minutesPerTask: 15 });
  assert.equal(set.status, 200);
  assert.equal(set.body.status.unlocked, false);
  assert.equal((await call(kid.cookie, 'PUT', `/api/admin/fun/${kid.id}`, { minutesPerTask: 999 })).status, 403);

  // The child's library no longer holds what's needed to play it.
  lib = (await call(kid.cookie, 'GET', '/api/library')).body;
  const shared = lib.shared.find((s) => s.playlist.id === fun.id);
  assert.equal(shared.playlist.earned, true);
  assert.equal(shared.videos[0].youtubeId, undefined);
  assert.equal(shared.videos[0].url, undefined);
  assert.equal(shared.videos[0].locked, true);
  // Re-adding the same YouTube link doesn't get round it.
  const copy = await add(kid.cookie, 'aaaaaaaaaaa', 'my copy');
  lib = (await call(kid.cookie, 'GET', '/api/library')).body;
  assert.equal(lib.videos.find((v) => v.id === copy.id).locked, true);
  // The parent viewing the child's library sees the mark but not a lock.
  const r = await fetch(`${base}/api/library`, { headers: { cookie: admin, 'X-Owntube-As': kid.id } });
  assert.equal((await r.json()).videos.find((v) => v.id === copy.id).youtubeId, 'aaaaaaaaaaa');

  let play = await call(kid.cookie, 'POST', '/api/fun/play', { videoId: cartoon.id, day });
  assert.equal(play.status, 403);
  assert.equal(play.body.reason, 'locked');
  assert.match(play.body.error, /1 left/);
  // Lessons are not gated, in any order.
  const free = await call(kid.cookie, 'POST', '/api/fun/play', { videoId: lesson.id, day });
  assert.equal(free.body.free, true);

  // Finish the task: 95 % of the lesson watched today.
  await call(kid.cookie, 'POST', '/api/progress', { videoId: lesson.id, day, duration: 20, segments: [[0, 20]], seconds: 20 });
  const st = (await call(kid.cookie, 'GET', `/api/fun?day=${day}`)).body;
  assert.equal(st.unlocked, true);
  assert.equal(st.balance, 900);

  play = await call(kid.cookie, 'POST', '/api/fun/play', { videoId: cartoon.id, day });
  assert.equal(play.status, 200);
  assert.equal(play.body.video.youtubeId, 'aaaaaaaaaaa');
  const pass = play.body.pass;
  let tick = await call(kid.cookie, 'POST', '/api/fun/tick', { pass, playing: true, day });
  assert.equal(tick.body.balance, 900, 'nothing played yet');
  age(pass, 30);
  tick = await call(kid.cookie, 'POST', '/api/fun/tick', { pass, playing: false, day });
  assert.ok(tick.body.balance <= 870 && tick.body.balance >= 869, `30 s paid (${tick.body.balance})`);
  // Paused for 10 minutes: free.
  age(pass, 600);
  ctx.fun.passes.get(pass).lastTick = Date.now() - 20_000; // keep the pass alive
  tick = await call(kid.cookie, 'POST', '/api/fun/tick', { pass, playing: true, day });
  assert.ok(tick.body.balance >= 869, 'pause costs nothing');

  // Parent takes most of it away; the next report runs out and says stop.
  await call(admin, 'POST', `/api/admin/fun/${kid.id}/adjust`, { minutes: -14 });
  age(pass, 45);
  tick = await call(kid.cookie, 'POST', '/api/fun/tick', { pass, playing: true, day });
  assert.equal(tick.body.stop, true);
  assert.equal(tick.body.reason, 'empty');
  assert.equal(tick.body.balance, 0);
  // The pass is gone and a new one is refused.
  assert.equal((await call(kid.cookie, 'POST', '/api/fun/tick', { pass, playing: true, day })).body.reason, 'expired');
  play = await call(kid.cookie, 'POST', '/api/fun/play', { videoId: cartoon.id, day });
  assert.equal(play.body.reason, 'empty');

  // A bonus from the parent opens it again; minutes stay for tomorrow.
  await call(admin, 'POST', `/api/admin/fun/${kid.id}/adjust`, { minutes: 5 });
  assert.equal((await call(kid.cookie, 'POST', '/api/fun/play', { videoId: cartoon.id, day })).status, 200);
  const dash = (await call(admin, 'GET', `/api/admin/dashboard?day=${day}&days=7`)).body;
  assert.equal(dash.people.find((p) => p.user.id === kid.id).fun.balance, 300);

  // A new task relocks it until done.
  const extra = await add(admin, 'ccccccccccc', 'Extra');
  await call(admin, 'POST', '/api/admin/assignments', { userId: kid.id, kind: 'video', targetId: extra.id, schedule: 'daily' });
  assert.equal((await call(kid.cookie, 'POST', '/api/fun/play', { videoId: cartoon.id, day })).body.reason, 'locked');
});

test('children can’t empty their own earned playlist; uploaded fun videos need a pass', async () => {
  const v = (await call(kid.cookie, 'POST', '/api/videos/youtube', { url: 'https://youtu.be/ddddddddddd', title: 'Game video' })).body.video;
  const list = (await call(kid.cookie, 'POST', '/api/playlists', { name: 'My games' })).body.playlist;
  await call(kid.cookie, 'POST', `/api/playlists/${list.id}/videos`, { videoIds: [v.id] });
  const cfg = (await call(admin, 'GET', `/api/admin/fun?day=${day}`)).body.children[0];
  assert.ok(cfg.candidates.some((c) => c.id === list.id), 'the child’s own playlists can be marked');

  // An uploaded file in a parent playlist.
  const form = new FormData();
  form.append('video', new Blob([Buffer.alloc(64)], { type: 'video/mp4' }), 'clip.mp4');
  form.append('title', 'Clip');
  const up = await (await fetch(`${base}/api/videos/upload`, { method: 'POST', headers: { cookie: admin }, body: form })).json();
  const fileList = (await call(admin, 'POST', '/api/playlists', { name: 'Fun clips' })).body.playlist;
  await call(admin, 'POST', `/api/playlists/${fileList.id}/videos`, { videoIds: [up.video.id] });
  await call(admin, 'PATCH', `/api/playlists/${fileList.id}`, { shared: true });
  const fileUrl = `/media/uploads/${up.video.file.storedName}`;
  assert.equal((await fetch(base + fileUrl, { headers: { cookie: kid.cookie } })).status, 200, 'not earned yet: served');

  await call(admin, 'PUT', `/api/admin/fun/${kid.id}`, { playlistIds: [...cfg.settings.playlistIds, list.id, fileList.id] });
  assert.equal((await call(kid.cookie, 'DELETE', `/api/playlists/${list.id}/videos/${v.id}`)).status, 403);
  assert.equal((await call(kid.cookie, 'PATCH', `/api/playlists/${list.id}`, { videoIds: [] })).status, 403);
  assert.equal((await call(kid.cookie, 'DELETE', `/api/playlists/${list.id}`)).status, 403);
  assert.equal((await call(kid.cookie, 'PATCH', `/api/playlists/${list.id}`, { name: 'Games' })).status, 200, 'renaming is fine');

  assert.equal((await fetch(base + fileUrl, { headers: { cookie: kid.cookie } })).status, 403, 'earned file without a pass');
  assert.equal((await fetch(base + fileUrl, { headers: { cookie: admin } })).status, 200, 'the parent is never gated');
  // Finish all tasks (two lessons from the test above) and get a pass.
  const tasks = (await call(kid.cookie, 'GET', `/api/home?day=${day}`)).body.assignments;
  for (const a of tasks) for (const it of a.items) await call(kid.cookie, 'POST', '/api/progress', { videoId: it.id, day, duration: 20, segments: [[0, 20]], seconds: 20 });
  const play = await call(kid.cookie, 'POST', '/api/fun/play', { videoId: up.video.id, day });
  assert.equal(play.status, 200, JSON.stringify(play.body));
  assert.equal((await fetch(base + fileUrl, { headers: { cookie: kid.cookie } })).status, 200, 'served with a pass');
  await call(kid.cookie, 'POST', '/api/fun/end', { pass: play.body.pass });
  assert.equal((await fetch(base + fileUrl, { headers: { cookie: kid.cookie } })).status, 403);
});

test('settleStudy: 5 minutes per full 30 of study a day, paid once; rate changes only touch unpaid time', () => {
  const cfg = blankSettings();
  const now = new Date('2026-12-20T12:00:00Z');
  // Days before the first check (before the update) aren't paid for.
  assert.equal(settleStudy(cfg, [{ day: '2026-12-19', seconds: 120 * 60 }, { day: '2026-12-20', seconds: 29 * 60 }], now).earnedNow, 0);
  assert.equal(cfg.studySince, '2026-12-20');
  assert.equal(settleStudy(cfg, [{ day: '2026-12-20', seconds: 61 * 60 }], now).earnedNow, 600, 'two blocks of 30');
  assert.equal(settleStudy(cfg, [{ day: '2026-12-20', seconds: 61 * 60 }], now).earnedNow, 0, 'no double pay');
  assert.equal(cfg.balance, 600);
  assert.equal(cfg.log.filter((l) => l.kind === 'study').length, 1);
  // The leftover minute plus 29 more makes the third block.
  assert.equal(settleStudy(cfg, [{ day: '2026-12-20', seconds: 90 * 60 }], now).earnedNow, 300);
  assert.equal(cfg.log.filter((l) => l.kind === 'study').length, 1, 'one log line per day');
  assert.equal(cfg.log[0].seconds, 900);
  // A higher rate: every 10 minutes earns 2.
  cfg.studyEvery = 10;
  cfg.studyMinutes = 2;
  assert.equal(settleStudy(cfg, [{ day: '2026-12-20', seconds: 110 * 60 }], now).earnedNow, 240);
  // Off (0 minutes): the time is used up without pay, so switching it on later doesn't pay for the past.
  cfg.studyMinutes = 0;
  assert.equal(settleStudy(cfg, [{ day: '2026-12-21', seconds: 30 * 60 }], now).earnedNow, 0);
  cfg.studyMinutes = 5;
  assert.equal(settleStudy(cfg, [{ day: '2026-12-21', seconds: 30 * 60 }], now).earnedNow, 0);
});

test('practice time and assigned videos earn fun minutes on the server; the parent can add and take away', async () => {
  const who = { name: 'Ravi', email: 'ravi@example.com', password: 'ravi-pass-1' };
  const ravi = (await call(admin, 'POST', '/api/admin/users', who)).body.user;
  ravi.cookie = await login(base, who);
  const lesson = (await call(admin, 'POST', '/api/videos/youtube', { url: 'https://youtu.be/rrrrrrrrrrr', title: 'Long lesson' })).body.video;
  const other = (await call(admin, 'POST', '/api/videos/youtube', { url: 'https://youtu.be/sssssssssss', title: 'Not assigned' })).body.video;
  await call(admin, 'POST', '/api/admin/assignments', { userId: ravi.id, kind: 'video', targetId: lesson.id, schedule: 'daily' });
  const status = async () => (await call(admin, 'GET', `/api/admin/fun?day=${day}`)).body.children.find((c) => c.user.id === ravi.id);
  assert.equal((await status()).settings.balance, 0);
  // 20 minutes of practice and 12 of the assigned video (8 of another video don't count): one block of 30.
  const st = await ctx.tracker.storeFor(ravi.id);
  await st.update((d) => {
    d.practice.push({ id: 'p1', siteId: 'x', name: 'Duolingo', host: 'duolingo.com', day, start: new Date().toISOString(), end: new Date().toISOString(), lastBeat: new Date().toISOString(), seconds: 20 * 60, open: false, endedBy: 'done' });
    d.days[day] = { seconds: 20 * 60, videos: { [lesson.id]: { seconds: 12 * 60, cover: [] }, [other.id]: { seconds: 8 * 60, cover: [] } } };
  });
  let s = await status();
  assert.equal(s.settings.balance, 300, '5 minutes for 32 minutes of study');
  assert.equal(s.status.study.todaySeconds, 32 * 60);
  assert.equal(s.status.study.nextInSeconds, 28 * 60);
  assert.equal((await status()).settings.balance, 300, 'credited once');
  assert.equal((await call(ravi.cookie, 'GET', `/api/fun?day=${day}`)).body.study.minutes, 5, 'the child sees the rate');
  // The parent changes the rate: every 10 minutes earns 1. 2 unpaid minutes are left, so nothing yet.
  const saved = await call(admin, 'PUT', `/api/admin/fun/${ravi.id}`, { studyMinutes: 1, studyEvery: 10, day });
  assert.equal(saved.body.settings.studyEvery, 10);
  assert.equal(saved.body.settings.balance, 300);
  assert.equal((await call(admin, 'PUT', `/api/admin/fun/${ravi.id}`, { studyEvery: 1 })).status, 400);
  // Add and take away by hand; never below zero; each shows in the log.
  let adj = await call(admin, 'POST', `/api/admin/fun/${ravi.id}/adjust`, { minutes: 10, day });
  assert.equal(adj.body.settings.balance, 900);
  adj = await call(admin, 'POST', `/api/admin/fun/${ravi.id}/adjust`, { minutes: -30, day });
  assert.equal(adj.body.settings.balance, 0);
  assert.deepEqual(adj.body.settings.log.slice(0, 3).map((l) => l.kind), ['parent', 'parent', 'study']);
  assert.equal((await call(ravi.cookie, 'POST', `/api/admin/fun/${ravi.id}/adjust`, { minutes: 10 })).status, 403, 'children can’t');
});
