// Browser check of selecting loops with Shift/Ctrl+click, shifting and merging
// them, and moving A with the - and + keys. Not part of `npm test` (needs Playwright):
//   node test/browser/loop-select.cjs [screenshot-folder]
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


  const nums = () => page.$$eval('.loop-item.selected .loop-num', (e) => e.map((x) => x.textContent));
  const merge = page.locator('.loop-selection button', { hasText: 'Merge' });
  const loops = async () => (await (await fetch(`${base}/api/library`, { headers: J })).json()).videos.find((v) => v.id === video.id).loops;
  const row = (n) => page.locator('.loop-item').nth(n - 1).locator('.loop-play');

  // ---- Shift+click selects a run, Ctrl+click one more ----
  await row(3).click();
  await row(5).click({ modifiers: ['Shift'] });
  assert.deepEqual(await nums(), ['3', '4', '5']);
  assert.equal(await merge.count(), 0, 'no merge for three');
  assert.equal(await page.locator('.loop-seg.selected').count(), 3);
  if (shots) await page.screenshot({ path: path.join(shots, 'selected.png') });

  // ---- shift only those ----
  await page.click('.loop-selection button:has-text("Shift time")');
  assert.match(await page.textContent('dialog[open] h2'), /Shift 3 selected loops/);
  await page.fill('dialog[open] input[type=number]', '1');
  const before = await loops();
  await page.click('dialog[open] button[type=submit]');
  await page.waitForTimeout(500);
  const after = await loops();
  assert.deepEqual(after.map((l, i) => Math.round((l.a - before[i].a) * 10) / 10).slice(0, 7), [0, 0, 1, 1, 1, 0, 0]);
  await page.keyboard.press('Escape');
  assert.deepEqual(await nums(), []);

  // ---- merge only two that follow one another ----
  await row(10).click();
  await row(12).click({ modifiers: ['Control'] });
  assert.deepEqual(await nums(), ['10', '12']);
  assert.equal(await merge.count(), 0, 'not neighbours');
  await row(12).click({ modifiers: ['Control'] });
  await row(11).click({ modifiers: ['Control'] });
  assert.equal(await merge.count(), 1);
  if (shots) await page.screenshot({ path: path.join(shots, 'merge.png') });
  const old = await loops();
  await merge.click();
  await page.waitForTimeout(500);
  const now = await loops();
  assert.equal(now.length, 56);
  assert.deepEqual([now[9].a, now[9].b], [old[9].a, old[10].b]);

  // ---- - and + move A of the loop in use ----
  await row(20).click();
  const a0 = (await loops())[19].a;
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('-');
  await page.keyboard.press('-');
  await page.keyboard.press('=');
  await page.waitForTimeout(900);
  assert.equal((await loops())[19].a, Math.round((a0 - 0.5) * 100) / 100);
  await page.keyboard.press('+');
  await page.waitForTimeout(900);
  assert.equal((await loops())[19].a, a0);

  // ---- the dialog's link opens the folded shortcuts list ----
  await page.keyboard.press('?');
  await page.click('dialog[open] a[href="#/settings"]');
  await page.waitForSelector('#shortcuts[open] .shortcut-table');
  await page.waitForTimeout(300);
  if (shots) await page.screenshot({ path: path.join(shots, 'shortcuts-open.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll on a phone');
  if (shots) await page.screenshot({ path: path.join(shots, 'settings-phone.png'), fullPage: true });

  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  console.log('loop select / shift / merge / A keys: all checks passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
