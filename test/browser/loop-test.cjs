// Browser check of loop dictation (🧪 Test), against a stand-in for YouTube's
// player. Not part of `npm test`:
//   node test/browser/loop-test.cjs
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
  window.__p = this; setTimeout(() => opts.events.onReady(), 50);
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
  const texts = [['Je suis là.', 'I am here.'], ['Il fait très beau.', 'The weather is very nice.'], ['Elle aime le café.', 'She likes coffee.']];
  for (let i = 0; i < 3; i++) {
    await fetch(`${base}/api/videos/${video.id}/loops`, { method: 'POST', headers: J, body: JSON.stringify({ a: 5 + i * 2, b: 6.5 + i * 2, label: `${texts[i][0]} — ${texts[i][1]}` }) });
  }
  await fetch(`${base}/api/videos/${video.id}/loops`, { method: 'POST', headers: J, body: JSON.stringify({ a: 30, b: 33, label: 'Sentence 4' }) });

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



  // ---- from the Watch page: Test me ----
  await page.click('a:has-text("Test me")');
  await page.waitForSelector('.test-setup');
  assert.match(await page.textContent('.test-setup'), /1 of 3 loops .*1 loop\(s\) have no text yet/);
  if (shots) await page.screenshot({ path: path.join(shots, 'test-setup.png') });

  // ---- the parent adds the missing text ----
  await page.click('button:has-text("Test texts")');
  await page.locator('dialog textarea[lang="fr"]').nth(3).fill('À demain.');
  await page.click('dialog button:has-text("Save")');
  await page.waitForFunction(() => /2 of 4 loops/.test(document.querySelector('.test-setup')?.textContent || ''));

  // ---- all loops, French and English ----
  await page.selectOption('select[aria-label="Mode"]', 'both');
  await page.selectOption('select[aria-label="Length"]', 'all');
  await page.click('button:has-text("Start the test")');
  await page.waitForSelector('.test-form textarea');
  assert.equal(await page.isVisible('.test-cover'), true, 'picture hidden');
  const inPage = await page.textContent('#view');
  assert.ok(!inPage.includes('Je suis'), 'no answer on screen');
  const state = () => page.evaluate(() => window.__p.getPlayerState());
  await page.waitForTimeout(3000);
  assert.equal(await state(), 2, 'stops at the end of the loop');
  if (shots) await page.screenshot({ path: path.join(shots, 'test-ask.png') });

  // Loop 1: French and English, checked with Enter.
  await page.fill('textarea[aria-label="French"]', 'je suis la');
  await page.fill('textarea[aria-label="English"]', 'I am here');
  await page.press('textarea[aria-label="English"]', 'Enter');
  assert.equal(await page.isVisible('.test-cover'), false, 'picture shown after checking');
  assert.match(await page.textContent('.test-result'), /92%[\s\S]*Right: Je suis là\./);
  if (shots) await page.screenshot({ path: path.join(shots, 'test-checked.png'), fullPage: true });
  await page.click('button:has-text("Next loop")');
  assert.equal(await page.isVisible('.test-cover'), true);
  for (let i = 2; i <= 4; i++) {
    await page.fill('textarea[aria-label="French"]', i === 4 ? 'À demain' : 'non');
    await page.click('button:has-text("Check")');
    await page.click(i === 4 ? 'button:has-text("Finish")' : 'button:has-text("Next loop")');
  }
  await page.waitForSelector('button:has-text("Try the missed ones")');
  if (shots) await page.screenshot({ path: path.join(shots, 'test-score.png') });
  await page.waitForTimeout(500);
  const saved = (await (await fetch(`${base}/api/test-results`, { headers: J })).json()).results;
  assert.equal(saved.length, 1);
  assert.equal(saved[0].items.length, 4);
  await page.click('button:has-text("New test")');
  await page.waitForSelector('.score-list');

  // ---- random loops from all videos, and leaving the page ----
  await page.selectOption('select[aria-label="What to test"]', 'all');
  await page.click('button:has-text("Start the test")');
  await page.waitForSelector('.test-form textarea');
  await page.click('a[data-nav="library"]');
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.test-frame').count(), 0);

  // ---- phone width ----
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/#/test/${video.id}`);
  await page.click('button:has-text("Start the test")');
  await page.waitForSelector('.test-form textarea');
  await page.waitForTimeout(500);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 391), 'no sideways scroll');
  if (shots) await page.screenshot({ path: path.join(shots, 'test-phone.png') });

  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  console.log('loop dictation: all checks passed');
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
