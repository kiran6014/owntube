// Browser check that playback never stays slow by itself (loop pauses, a speed
// YouTube remembered), against a stand-in for its player. Not part of `npm test`:
//   node test/browser/slow-speed.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const STUB = `
window.__ytMuted = window.__ytMuted || false; window.__ytVol = 100;
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = 0, st = 1, rate = Number(sessionStorage.getItem('ytRate') || window.__startRate || 1); let shownRate = rate; window.__rate = () => rate; window.__setRate = (r) => { rate = r; shownRate = r; }; const dur = 600;
  const f = document.createElement('iframe'); el.replaceWith(f);
  const set = (s) => { if (s !== st) { st = s; opts.events.onStateChange && opts.events.onStateChange({ data: s }); } };
  setInterval(() => { if (st === 1) t = Math.min(dur, t + 0.05 * rate); }, 50);
  // isMuted() answers a moment late, like the real player.
  let shownMuted = window.__ytMuted;
  const setM = (m) => { window.__ytMuted = m; setTimeout(() => { shownMuted = m; }, 300); };
  Object.assign(this, {
    getCurrentTime: () => t, getDuration: () => dur, seekTo: (x) => { t = x; },
    playVideo: () => set(1), pauseVideo: () => set(2), getPlayerState: () => st,
    setPlaybackRate: (r) => { rate = r; sessionStorage.setItem('ytRate', r); setTimeout(() => { shownRate = r; }, 1500); }, getPlaybackRate: () => shownRate, getAvailablePlaybackRates: () => [0.25, 1],
    mute() { setM(true); }, unMute() { setM(false); }, isMuted: () => shownMuted,
    setVolume(v) { window.__ytVol = v; }, getVolume: () => window.__ytVol,
    loadModule() {}, unloadModule() {}, setOption() {}, destroy() { f.remove(); },
  });
  setTimeout(() => opts.events.onReady(), 50);
} };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 20);`;

(async () => {
  const shots = process.argv[2];
  const { createApp } = await import('../../server.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-loopbar-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  const server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const J = { cookie, 'Content-Type': 'application/json' };
  const add = async (id, title) => (await (await fetch(`${base}/api/videos/youtube`, { method: 'POST', headers: J, body: JSON.stringify({ url: `https://www.youtube.com/watch?v=${id}`, title }) })).json()).video;
  const video = await add('abcdefghijk', 'Une leçon de français');
  const other = await add('bcdefghijkl', 'Deuxième leçon');
  // 57 touching loops, like a video marked sentence by sentence.
  for (let i = 0; i < 57; i++) {
    await fetch(`${base}/api/videos/${video.id}/loops`, { method: 'POST', headers: J, body: JSON.stringify({ a: 20 + i * 4.3, b: 20 + (i + 1) * 4.3, label: `Sentence ${i + 1}`, auto: true }) });
  }

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'dark' });
  await ctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: base }]);
  await ctx.route('https://www.youtube.com/iframe_api', (rt) => rt.fulfill({ contentType: 'application/javascript', body: STUB }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.waitForSelector('.loop-bar:not([hidden])');
  await page.waitForTimeout(400);
  if (shots) await page.screenshot({ path: path.join(shots, 'watch-before-zoom.png') });


  const rate = () => page.evaluate(() => window.__rate());

  // ---- YouTube remembered a slow speed: normal speed comes back ----
  await page.evaluate(() => sessionStorage.setItem('ytRate', '0.25'));
  await page.reload();
  await page.waitForSelector('.loop-bar:not([hidden])');
  await page.waitForTimeout(2500);
  assert.equal(await rate(), 1, 'remembered slow speed');

  // ---- short loop with a pause: the speed comes back after every pause ----
  await fetch(`${base}/api/videos/${video.id}/loops`, { method: 'POST', headers: J, body: JSON.stringify({ a: 5, b: 5.4 }) });
  await page.evaluate(() => localStorage.setItem('owntube:loopGap', '1'));
  await page.reload();
  await page.waitForSelector('.loop-bar:not([hidden])');
  await page.locator('.loop-play').first().click();
  await page.waitForTimeout(7000);
  await page.locator('button[title="Loop between A and B (R)"]').click(); // loop off
  await page.waitForTimeout(2500);
  assert.equal(await rate(), 1, 'after looping with pauses');

  // ---- the player slows down by itself ----
  await page.evaluate(() => window.__setRate(0.5));
  await page.waitForTimeout(3000);
  assert.equal(await rate(), 1, 'sudden slow-down');

  // ---- a speed you choose stays ----
  const slower = page.getByRole('button', { name: /^Slower by 0.1/ });
  const faster = page.getByRole('button', { name: /^Faster by 0.1/ });
  const shown = async () => (await page.textContent('.speed-bar .pick-btn')).trim();
  assert.equal(await shown(), '1.0×');
  await slower.click();
  await slower.click();
  assert.equal(await shown(), '0.8×');
  await page.waitForTimeout(3000);
  assert.equal(await rate(), 0.8);
  for (let i = 0; i < 4; i++) await faster.click();
  assert.deepEqual([await shown(), await rate()], ['1.2×', 1.2]);
  await page.keyboard.press(']'); // the shortcut takes the same step
  assert.equal(await shown(), '1.3×');
  await page.click('.speed-bar .pick-btn'); // the middle: normal speed
  assert.deepEqual([await shown(), await rate()], ['1.0×', 1]);
  for (let i = 0; i < 5; i++) await slower.click();
  assert.deepEqual([await shown(), await slower.isDisabled()], ['0.5×', true]);
  // A speed from before the bar goes to the nearest tenth.
  await page.evaluate(() => localStorage.setItem('owntube:rate', '0.75'));
  await page.reload();
  await page.waitForSelector('.speed-bar');
  assert.equal(await shown(), '0.75×');
  await faster.click();
  assert.equal(await shown(), '0.8×');

  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  console.log('speed stays as you chose it: all checks passed');
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
