// Tests of the phone app's own server and its loop player:
//   node --test phone/test/*.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../server.js';
import { createPhoneServer } from '../server.mjs';
import { LoopRunner } from '../public/app/loop-runner.js';
import { captionOf, spanOf } from '../../public/js/loop-half.js';
import { steady } from '../public/app/steady.js';

const quiet = { log() {}, error() {}, warn() {} };
const listen = (s) => new Promise((res) => { const x = s.listen(0, '127.0.0.1', () => res(x)); });
const addr = (s) => `http://127.0.0.1:${s.address().port}`;
let dir;
let owntube;
let phone;
let base;
const PARENT = { email: 'parent@example.com', password: 'parent-pass-1' };
const post = (url, body, headers = {}) => fetch(`${base}${url}`, { method: 'POST', body: new URLSearchParams(body), headers, redirect: 'manual' });

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-phone-'));
  const { app } = await createApp({ dataDir: dir, verifyLinks: false, accessPin: '4821', log: quiet });
  owntube = await listen(app);
  await fetch(`${addr(owntube)}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'Parent', ...PARENT, password2: PARENT.password }), redirect: 'manual' });
  phone = await listen(createPhoneServer({ owntubeUrl: addr(owntube), log: quiet }));
  base = addr(phone);
});
after(async () => {
  phone.close();
  owntube.close();
  await fs.rm(dir, { recursive: true, force: true });
});

test('serves its own pages, the shared modules and nothing else', async () => {
  for (const url of ['/', '/login', '/phone.css', '/app/main.js', '/js/player.js', '/icon-180.png', '/manifest.webmanifest', '/healthz']) assert.equal((await fetch(base + url)).status, 200, url);
  assert.match(await (await fetch(`${base}/login`)).text(), /app\/main\.js/);
  for (const url of ['/js/app.js', '/js/..%2f..%2fserver.js', '/..%2fserver.mjs', '/%2e%2e/server.mjs', '/setup', '/ext/practice', '/app', '/nothing.js']) assert.equal((await fetch(base + url)).status, 404, url);
  const etag = (await fetch(`${base}/phone.css`)).headers.get('etag');
  assert.equal((await fetch(`${base}/phone.css`, { headers: { 'If-None-Match': etag } })).status, 304);
});

test('tells an open app which version is the newest', async () => {
  const res = await fetch(`${base}/version`);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.match(await res.text(), /^[0-9a-f]{8}$/);
});

test('every module the pages import is served', async () => {
  const seen = new Set();
  const queue = ['/app/main.js'];
  while (queue.length) {
    const url = queue.pop();
    if (seen.has(url)) continue;
    seen.add(url);
    const res = await fetch(base + url);
    assert.equal(res.status, 200, url);
    for (const [, from] of (await res.text()).matchAll(/^import [^;]*?from '([^']+)'/gm)) queue.push(new URL(from, base + url).pathname);
  }
  assert.ok(seen.size > 12);
});

test('PIN and login go through Owntube, which still asks for both', async () => {
  // The two servers run on one computer here, yet the PIN is not skipped.
  const first = await fetch(`${base}/api/library/rev`);
  assert.equal(first.status, 401);
  assert.equal((await first.json()).login, undefined, 'the PIN comes first');
  assert.equal((await post('/pin', { pin: '0000' })).status, 401);
  const pin = (await post('/pin', { pin: '4821' })).headers.get('set-cookie').split(';')[0];
  const second = await fetch(`${base}/api/library/rev`, { headers: { cookie: pin } });
  assert.equal((await second.json()).login, true);
  assert.equal((await post('/login', { ...PARENT, password: 'wrong-pass' }, { cookie: pin })).status, 401);
  const session = (await post('/login', PARENT, { cookie: pin, origin: base })).headers.get('set-cookie').split(';')[0];
  const res = await fetch(`${base}/api/library`, { headers: { cookie: `${pin}; ${session}` } });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).me.email, PARENT.email);
  // Another website can't post through the phone server either.
  const evil = await fetch(`${base}/api/playlists`, { method: 'POST', headers: { cookie: `${pin}; ${session}`, origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: '{"name":"x"}' });
  assert.equal(evil.status, 403);
});

test('says so when Owntube is down', async () => {
  const alone = await listen(createPhoneServer({ owntubeUrl: 'http://127.0.0.1:9', log: quiet }));
  const res = await fetch(`${addr(alone)}/api/library`);
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /not answering/);
  alone.close();
});

// ---------- Facebook ----------

test('Facebook: an ignored "play" is noticed, and only moving time counts as playing', () => {
  let now = 0;
  const seen = [];
  const calls = [];
  const fb = { t: 0, said: true, moving: false, getTime: () => fb.t, isPaused: () => fb.said, seek() {}, play: () => calls.push('play'), pause: () => { calls.push('pause'); fb.moving = false; fb.said = true; } };
  const p = steady(fb, { clock: () => now, onStuck: (v) => seen.push(v) });
  const run = (ms) => { for (let i = 0; i < ms / 100; i += 1) { now += 100; if (fb.moving) fb.t += 0.1; p.watch(); } };
  Object.assign(fb, { moving: true, said: false });
  run(500);
  assert.equal(p.isPaused(), false);
  p.toggle();
  run(500);
  assert.equal(p.isPaused(), true);
  p.toggle(); // ignored by the iPhone
  fb.said = false; // even when Facebook says that it plays
  run(2000);
  assert.deepEqual(seen, []);
  run(1000);
  assert.deepEqual(seen, [true]);
  assert.equal(p.isPaused(), true);
  p.toggle();
  assert.deepEqual(calls, ['pause', 'play', 'play'], 'the button never pauses a video that stands still');
  fb.moving = true; // a tap on the video itself
  run(300);
  assert.deepEqual(seen, [true, false]);
  assert.equal(p.isPaused(), false);
});

// ---------- loops ----------

function fakePlayer() {
  const p = { t: 0, paused: true, seeks: [], seek(t) { p.t = t; p.seeks.push(t); }, play() { p.paused = false; }, pause() { p.paused = true; }, toggle() { p.paused = !p.paused; }, isPaused: () => p.paused, getTime: () => p.t };
  return p;
}
const LOOPS = [{ id: 'x', a: 1, b: 3 }, { id: 'y', a: 5, b: 6 }];
/** Lets the player reach the end of the loop. */
function finish(r) {
  r.tick();
  r.player.t = r.current.b;
  r.tick();
}

test('each loop is repeated, then the next one; it stops after the last', () => {
  let laps = 0;
  const r = new LoopRunner({ loops: LOOPS, repeat: 2, onLap: () => (laps += 1) });
  r.player = fakePlayer();
  r.play(LOOPS[0]);
  for (let i = 0; i < 4; i += 1) finish(r);
  assert.deepEqual(r.player.seeks, [1, 1, 5, 5]);
  assert.equal(laps, 4);
  assert.equal(r.isPaused(), true);
  r.toggle(); // play again
  assert.equal(r.player.t, 5);
  assert.equal(r.isPaused(), false);
});

test('starting over, stopping, and a late answer after a seek', () => {
  const r = new LoopRunner({ loops: LOOPS, repeat: 1, then: 'around' });
  r.player = fakePlayer();
  r.play(LOOPS[1]);
  finish(r);
  assert.equal(r.current.id, 'x');
  // YouTube can still report the old time (after B) just after a seek: not a lap.
  r.player.t = 6;
  r.tick();
  assert.equal(r.done, 0);
  r.set({ then: 'stop' });
  r.player.t = 1;
  finish(r);
  assert.equal(r.current.id, 'x');
  assert.equal(r.isPaused(), true);
});

test('pausing between two repeats, jumping inside the loop', async () => {
  const r = new LoopRunner({ loops: LOOPS, repeat: 3, gap: 0.05 });
  r.player = fakePlayer();
  r.play(LOOPS[0]);
  finish(r);
  assert.equal(r.isPaused(), false, 'the pause between repeats counts as playing');
  r.toggle();
  await new Promise((res) => setTimeout(res, 90));
  assert.equal(r.isPaused(), true);
  assert.equal(r.player.seeks.length, 1, 'stays paused');
  r.toggle();
  assert.equal(r.player.seeks.length, 2);
  assert.equal(r.done, 1);
  r.jump(-10);
  assert.equal(r.player.t, 1);
  r.jump(10);
  assert.ok(r.player.t < 3);
});

test('half a loop: the first or second half, then the whole loop once', () => {
  assert.deepEqual(spanOf({ a: 2, b: 6 }, 'all'), { a: 2, b: 6 });
  assert.deepEqual(spanOf({ a: 2, b: 6 }, 'first'), { a: 2, b: 4 });
  assert.deepEqual(spanOf({ a: 2, b: 6 }, 'second'), { a: 4, b: 6 });
  const r = new LoopRunner({ loops: LOOPS, repeat: 2, half: 'first', spanOf });
  r.player = fakePlayer();
  const reach = (t) => { r.tick(); r.player.t = t; r.tick(); };
  r.play(LOOPS[0]); // 1 to 3
  reach(1.9);
  assert.equal(r.done, 0);
  reach(2);
  assert.equal(r.done, 1);
  r.playFull();
  reach(2.5);
  assert.equal(r.current.id, 'x', 'goes past the middle');
  reach(3); // once is enough, whatever the repeats
  assert.equal(r.current.id, 'y');
  assert.equal(r.full, false);
  reach(5.5);
  assert.equal(r.done, 1, 'and the next loop is a half again');
  r.half = 'second';
  r.play(LOOPS[0]);
  assert.equal(r.player.t, 2);
});

test('the text of a loop for reading along', () => {
  assert.deepEqual(captionOf({ fr: 'Oui', en: 'Yes', label: 'x' }), { fr: 'Oui', en: 'Yes', sure: true });
  assert.deepEqual(captionOf({ label: 'Une phrase…' }), { fr: 'Une phrase…', en: '', sure: false });
  assert.deepEqual(captionOf({ label: 'Sentence 4' }), { fr: '', en: '', sure: false });
});
