// Browser check of the zoomable loop bar, the sound controls (and the sound
// coming back after loop gaps), the TS/TE badge and the study tools layout,
// against a stand-in for YouTube's player. The stand-in remembers "muted" for
// the next player, like YouTube does. Not part of `npm test` (needs Playwright):
//   node test/browser/loop-bar.cjs [screenshot-folder]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const STUB = `
window.__ytMuted = window.__ytMuted || false; window.__ytVol = 100;
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = 0, st = 1, rate = 1; const dur = 600;
  const f = document.createElement('iframe'); el.replaceWith(f);
  const set = (s) => { if (s !== st) { st = s; opts.events.onStateChange && opts.events.onStateChange({ data: s }); } };
  setInterval(() => { if (st === 1) t = Math.min(dur, t + 0.05 * rate); }, 50);
  // isMuted() answers a moment late, like the real player.
  let shownMuted = window.__ytMuted;
  const setM = (m) => { window.__ytMuted = m; setTimeout(() => { shownMuted = m; }, 300); };
  Object.assign(this, {
    getCurrentTime: () => t, getDuration: () => dur, seekTo: (x) => { t = x; },
    playVideo: () => set(1), pauseVideo: () => set(2), getPlayerState: () => st,
    setPlaybackRate: (r) => { rate = r; }, getPlaybackRate: () => rate, getAvailablePlaybackRates: () => [0.25, 1],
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

  // ---- neighbours have different colours ----
  const colours = await page.$$eval('.loop-seg', (els) => els.map((e) => [parseFloat(e.style.left), getComputedStyle(e).backgroundColor]).sort((x, y) => x[0] - y[0]).map((x) => x[1]));
  assert.equal(colours.length, 57);
  for (let i = 1; i < colours.length; i++) assert.notEqual(colours[i], colours[i - 1], `loops ${i} and ${i + 1} differ`);
  assert.equal(await page.isDisabled('.loop-zoom-reset'), true, 'R is off at full view');
  assert.equal((await page.textContent('.loop-zoom-reset')).trim(), 'R');

  // ---- wheel zooms around the pointer ----
  const box = await page.locator('.loop-track').boundingBox();
  const atX = (x) => page.evaluate((cx) => { const r = document.querySelector('.loop-track').getBoundingClientRect(); return cx - r.left; }, x);
  const segCount = () => page.$$eval('.loop-seg', (e) => e.length);
  const xMid = box.x + box.width * 0.3;
  const segUnder = () => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.getAttribute('aria-label'), [xMid, box.y + box.height / 2]);
  const before = await segUnder();
  await page.mouse.move(xMid, box.y + box.height / 2);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(40); }
  const zoomedCount = await segCount();
  assert.ok(zoomedCount < 57 && zoomedCount > 2, `zoomed in: ${zoomedCount} loops in view`);
  assert.equal(await segUnder(), before, 'the loop under the pointer stays under it');
  assert.equal(await page.isDisabled('.loop-zoom-reset'), false, 'R on when zoomed');
  const width = await page.$eval('.loop-seg', (e) => e.getBoundingClientRect().width);
  assert.ok(width > 40, `loops are wide when zoomed (${width}px)`);
  if (shots) await page.screenshot({ path: path.join(shots, 'loop-bar-zoomed.png') });

  // ---- drag pans, without jumping the video ----
  const t0 = await page.evaluate(() => document.querySelector('.yt-time').textContent);
  const firstLeft = await page.$eval('.loop-seg', (e) => e.getAttribute('aria-label'));
  await page.mouse.move(box.x + box.width * 0.6, box.y + 4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + 4, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  assert.notEqual(await page.$eval('.loop-seg', (e) => e.getAttribute('aria-label')), firstLeft, 'dragging moved along the bar');
  const loopOnAfterDrag = await page.evaluate(() => document.querySelector('.loop-status').textContent);
  assert.equal(loopOnAfterDrag, '', 'the drag did not start a loop');
  // Shift + wheel pans too.
  const lbl = await page.$eval('.loop-seg', (e) => e.getAttribute('aria-label'));
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 400);
  await page.keyboard.up('Shift');
  await page.waitForTimeout(100);
  assert.notEqual(await page.$eval('.loop-seg', (e) => e.getAttribute('aria-label')), lbl, 'Shift + wheel moved along the bar');

  // ---- R resets ----
  await page.click('.loop-zoom-reset');
  assert.equal(await segCount(), 57, 'R shows the whole video again');
  assert.equal(await page.isDisabled('.loop-zoom-reset'), true);
  void t0; void atX;

  // ---- sound: mute button and volume ----
  await page.click('.yt-mute');
  assert.match(await page.textContent('.yt-mute'), /Muted/);
  assert.equal(await page.evaluate(() => window.__ytMuted), true);
  if (shots) await page.screenshot({ path: path.join(shots, 'muted.png'), clip: { x: 0, y: 0, width: 1400, height: 700 } });
  await page.keyboard.press('u');
  assert.equal(await page.evaluate(() => window.__ytMuted), false, 'U unmutes');
  await page.fill('.yt-vol', '40');
  await page.dispatchEvent('.yt-vol', 'input');
  assert.equal(await page.evaluate(() => window.__ytVol), 40);

  // ---- sound comes back after many loop gaps (quick repeats with a pause) ----
  await page.click('button.pick-btn[aria-label^="Pause between repeats"]');
  await page.getByRole('menuitemradio', { name: 'Pause 1s between' }).click();
  await page.click('.loop-seg >> nth=0'); // 4.3 s loop, 1 s gap
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(1500);
    // Pressing Loop/Clear in the middle of a gap used to be a way to lose it.
    if (i === 1) { await page.keyboard.press('x'); await page.click('.loop-seg >> nth=1'); }
  }
  await page.keyboard.press('x');
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => window.__ytMuted), false, 'sound on after the loop');
  // Leave the page during a gap: the next video must not start muted.
  await page.click('.loop-seg >> nth=2');
  for (let i = 0; i < 80; i++) {
    if (await page.evaluate(() => window.__ytMuted)) break;
    await page.waitForTimeout(100);
  }
  assert.equal(await page.evaluate(() => window.__ytMuted), true, 'caught a gap');
  await page.goto(`${base}/#/watch/${other.id}`);
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => window.__ytMuted), false, 'next video has sound');
  assert.equal(await page.evaluate(() => window.__ytVol), 40, 'and your volume');

  // ---- TS / TE ----
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.waitForSelector('.yt-bar');
  await page.waitForTimeout(500);
  await page.keyboard.press('g');
  assert.equal(await page.textContent('.mark-next-code'), 'TS');
  await page.keyboard.press('t');
  assert.equal(await page.textContent('.mark-next-code'), 'TE');
  assert.match(await page.textContent('.mark-next'), /ends Sentence 58/);
  if (shots) await page.screenshot({ path: path.join(shots, 'mark-te.png'), clip: { x: 0, y: 0, width: 1400, height: 800 } });
  await page.keyboard.press('Backspace');
  assert.equal(await page.textContent('.mark-next-code'), 'TS');
  await page.keyboard.press('g');

  // ---- study tools: grouped, loop times on one line ----
  const rows = await page.$$eval('.study-row .study-label', (e) => e.map((x) => x.textContent));
  assert.deepEqual(rows, ['Playback', 'A-B loop', 'Repeats', 'Play']);
  const oneLine = await page.$$eval('.loop-time', (els) => els.every((e) => e.getBoundingClientRect().height < 20));
  assert.ok(oneLine, 'loop times fit on one line');
  if (shots) await page.locator('.panel.study').screenshot({ path: path.join(shots, 'study-tools.png') });
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.waitForTimeout(300);
  assert.ok(await page.$$eval('.loop-time', (els) => els.every((e) => e.getBoundingClientRect().height < 20)), 'one line at 1024 wide');
  if (shots) await page.screenshot({ path: path.join(shots, 'watch-1024.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  if (shots) await page.screenshot({ path: path.join(shots, 'watch-390.png'), fullPage: true });

  assert.deepEqual(errors, [], 'no page errors');
  await browser.close();
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  console.log('loop bar / sound / TS-TE / study tools: all checks passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
