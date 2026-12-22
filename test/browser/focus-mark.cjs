// Browser check of tap-to-mark loops, rebinding shortcuts, focus mode and
// text brightness, against a stand-in for YouTube's player (time moves while
// "playing"). Not part of `npm test` (needs Playwright):
//   node test/browser/focus-mark.cjs [screenshot-folder]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const STUB = `
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = 0, st = 1, rate = 1; const dur = 120;
  const f = document.createElement('iframe'); el.replaceWith(f);
  const set = (s) => { if (s !== st) { st = s; opts.events.onStateChange && opts.events.onStateChange({ data: s }); } };
  setInterval(() => { if (st === 1) t = Math.min(dur, t + 0.05 * rate); }, 50);
  Object.assign(this, {
    getCurrentTime: () => t, getDuration: () => dur, seekTo: (x) => { t = x; },
    playVideo: () => set(1), pauseVideo: () => set(2), getPlayerState: () => st,
    setPlaybackRate: (r) => { rate = r; }, getPlaybackRate: () => rate, getAvailablePlaybackRates: () => [0.25, 1],
    mute() {}, unMute() {}, isMuted: () => false, loadModule() {}, unloadModule() {}, setOption() {}, destroy() { f.remove(); },
  });
  setTimeout(() => opts.events.onReady(), 50);
} };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 20);`;

(async () => {
  const shots = process.argv[2];
  const { createApp } = await import('../../server.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-focus-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  const server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const J = { cookie, 'Content-Type': 'application/json' };
  const video = (await (await fetch(`${base}/api/videos/youtube`, { method: 'POST', headers: J, body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Une leçon de français' }) })).json()).video;
  const loops = async () => (await (await fetch(`${base}/api/library`, { headers: J })).json()).videos[0].loops;

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'dark' });
  await ctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: base }]);
  await ctx.route('https://www.youtube.com/iframe_api', (rt) => rt.fulfill({ contentType: 'application/javascript', body: STUB }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.waitForSelector('.yt-bar');
  await page.waitForTimeout(500);
  const now = () => page.evaluate(() => document.querySelector('.yt-time').textContent);

  // ---- tap-to-mark: G starts, T taps, Backspace undoes ----
  await page.locator('body').click({ position: { x: 5, y: 300 } }).catch(() => {});
  await page.keyboard.press('g');
  assert.equal(await page.isVisible('.mark-bar'), true, 'mark bar shows');
  await page.waitForTimeout(1000);
  await page.keyboard.press('t');
  await page.waitForTimeout(1500);
  await page.keyboard.press('t');
  await page.waitForTimeout(1500);
  await page.keyboard.press('t');
  await page.waitForTimeout(600);
  let ls = await loops();
  assert.deepEqual(ls.map((l) => l.label), ['Sentence 1', 'Sentence 2']);
  assert.ok(ls.every((l) => l.auto === true));
  assert.ok(Math.abs(ls[0].b - ls[1].a) < 0.01, 'loops meet at the tap');
  assert.ok(Math.abs(ls[0].b - ls[0].a - 1.5) < 0.3, `about 1.5 s long (${ls[0].b - ls[0].a})`);
  if (shots) await page.screenshot({ path: path.join(shots, 'mark-sentences.png') });
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(500);
  ls = await loops();
  assert.deepEqual(ls.map((l) => l.label), ['Sentence 1'], 'Backspace undid the last loop');
  await page.keyboard.press('t'); // a new tap continues from the remaining last tap
  await page.waitForTimeout(500);
  ls = await loops();
  assert.deepEqual(ls.map((l) => l.label), ['Sentence 1', 'Sentence 2']);
  await page.keyboard.press('g');
  assert.equal(await page.isVisible('.mark-bar'), false, 'G finishes');

  // ---- focus: F hides both panes, F again pins them ----
  await page.keyboard.press('f');
  await page.waitForTimeout(400);
  assert.equal(await page.isVisible('.sidebar'), false, 'left menu hidden');
  assert.equal(await page.isVisible('.watch-side'), false, 'right panel hidden');
  const wide = await page.evaluate(() => document.querySelector('.player-frame').getBoundingClientRect().width);
  if (shots) await page.screenshot({ path: path.join(shots, 'focus-mode.png') });
  // Open the right panel as a drawer, then the left menu.
  await page.click('.tools-btn');
  assert.equal(await page.isVisible('.watch-side'), true, 'Tools opens the panel');
  if (shots) await page.screenshot({ path: path.join(shots, 'focus-tools-drawer.png') });
  await page.click('#menu-btn');
  assert.equal(await page.isVisible('.sidebar'), true, '☰ opens the menu');
  assert.equal(await page.isVisible('.watch-side'), false, 'clicking elsewhere closed the panel');
  await page.click('#pin-left-btn');
  await page.waitForTimeout(400);
  let s = (await (await fetch(`${base}/api/library`, { headers: J })).json()).settings;
  assert.deepEqual(s.focus, { left: 'pinned', right: 'hidden' });
  await page.keyboard.press('f'); // one is pinned → hide both
  await page.keyboard.press('f'); // both hidden → pin both
  await page.waitForTimeout(400);
  s = (await (await fetch(`${base}/api/library`, { headers: J })).json()).settings;
  assert.deepEqual(s.focus, { left: 'pinned', right: 'pinned' });
  assert.ok(wide > 900, `video is wide in focus mode (${wide})`);

  // ---- Settings: text brightness and rebinding ----
  await page.goto(`${base}/#/settings`);
  await page.click('#shortcuts > summary');
  await page.waitForSelector('.shortcut-table');
  const before = await page.evaluate(() => getComputedStyle(document.querySelector('.sidebar .nav-item')).color);
  await page.fill('#focus-settings input[type=range]', '60');
  await page.dispatchEvent('#focus-settings input[type=range]', 'input');
  await page.waitForTimeout(800);
  const after = await page.evaluate(() => getComputedStyle(document.querySelector('.sidebar .nav-item')).color);
  assert.notEqual(before, after, `left menu text dimmed (${before} → ${after})`);
  s = (await (await fetch(`${base}/api/library`, { headers: J })).json()).settings;
  assert.equal(s.textLevel, 60);

  // Rebind "tap" from T to J.
  const tapRow = page.locator('.shortcut-table tr', { hasText: 'tap at a sentence start' });
  await tapRow.locator('.key-btn').first().click();
  await page.keyboard.press('j');
  await page.waitForTimeout(400);
  // J for "Set loop start" too: a warning asks to move it.
  const aRow = page.locator('.shortcut-table tr', { hasText: 'Set loop start' });
  await aRow.locator('.key-btn').first().click();
  await page.keyboard.press('j');
  await page.waitForSelector('dialog[open]');
  assert.match(await page.textContent('dialog[open]'), /already used/);
  if (shots) await page.screenshot({ path: path.join(shots, 'shortcut-duplicate.png') });
  await page.click('dialog[open] button:has-text("Cancel")');
  await page.waitForTimeout(400);
  s = (await (await fetch(`${base}/api/library`, { headers: J })).json()).settings;
  assert.deepEqual(s.shortcuts, { markTap: ['j'] });
  if (shots) await page.screenshot({ path: path.join(shots, 'settings.png'), fullPage: true });

  // The new key works on the Watch page; the old one doesn't.
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.waitForSelector('.yt-bar');
  await page.waitForTimeout(800);
  await page.keyboard.press('g');
  await page.keyboard.press('j');
  await page.waitForTimeout(1200);
  await page.keyboard.press('t');
  await page.keyboard.press('j');
  await page.waitForTimeout(600);
  ls = await loops();
  assert.equal(ls.length, 3, 'J made a loop, T did nothing');
  if (shots) await page.screenshot({ path: path.join(shots, 'watch-dimmed.png') });

  // Mobile layout: hiding still works.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.waitForSelector('.yt-bar');
  if (shots) await page.screenshot({ path: path.join(shots, 'watch-mobile.png') });

  assert.deepEqual(errors, [], 'no page errors');
  await browser.close();
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  console.log('focus / tap-to-mark / shortcuts: all checks passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
