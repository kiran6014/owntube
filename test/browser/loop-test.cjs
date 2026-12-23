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



  const api = async (method, url, body) => (await fetch(`${base}${url}`, { method, headers: J, body: body && JSON.stringify(body) })).json();
  const loopsOf = async () => (await api('GET', '/api/library')).videos.find((v) => v.id === video.id);

  // ---- not read yet: nothing to test, no Test me button ----
  assert.equal(await page.locator('a:has-text("Test me")').count(), 0);
  await page.goto(`${base}/#/test`);
  await page.waitForSelector('.empty');
  assert.match(await page.textContent('#view'), /No videos to test yet/);

  // ---- subtitles read for this video (three loops have text) ----
  for (const l of (await loopsOf()).loops) {
    const [fr, en] = l.label.split(' — ');
    if (en) await api('PATCH', `/api/videos/${video.id}/loops/${l.id}`, { fr, en });
  }
  await api('PATCH', `/api/videos/${video.id}`, { textVerified: true });
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.reload();
  await page.click('a:has-text("Test me")');
  await page.waitForSelector('.test-setup');
  assert.match(await page.textContent('.test-setup'), /1 of 3 loops .*0 of 3 tested/);
  assert.equal(await page.locator('select[aria-label="What to test"] option').count(), 3, 'only the video that was read');

  // nothing tested yet, so nothing to practise again
  await page.selectOption('select[aria-label="Which loops"]', 'repeat');
  assert.equal(await page.isDisabled('button:has-text("Start the test")'), true);
  await page.selectOption('select[aria-label="Which loops"]', 'mix');

  // ---- two loops, French and English; the test ends after them ----
  await page.selectOption('select[aria-label="Mode"]', 'both');
  await page.selectOption('select[aria-label="Length"]', 'own');
  await page.fill('input[aria-label="Number of loops"]', '2');
  await page.click('button:has-text("Start the test")');
  await page.waitForSelector('.test-form textarea');
  assert.equal(await page.isVisible('.test-cover'), true, 'picture hidden');
  await page.waitForTimeout(3000);
  assert.equal(await page.evaluate(() => window.__p.getPlayerState()), 2, 'stops at the end of the loop');
  if (shots) await page.screenshot({ path: path.join(shots, 'test-ask.png') });
  for (let i = 1; i <= 2; i++) {
    await page.fill('textarea[aria-label="French"]', 'non');
    await page.fill('textarea[aria-label="English"]', 'no');
    await page.press('textarea[aria-label="English"]', 'Enter');
    assert.equal(await page.isVisible('.test-cover'), false, 'picture shown after checking');
    await page.click(i === 2 ? 'button:has-text("Finish")' : 'button:has-text("Next loop")');
  }
  await page.click('button:has-text("New test")');
  await page.waitForSelector('.test-setup');
  assert.equal((await api('GET', '/api/test-results')).results[0].items.length, 2);

  // ---- practise the tested ones again; stopping early keeps what was answered ----
  await page.selectOption('select[aria-label="Which loops"]', 'repeat');
  await page.selectOption('select[aria-label="Length"]', 'all');
  assert.match(await page.textContent('.test-setup'), /2 of 2 tested loops/);
  await page.click('button:has-text("Start the test")');
  await page.waitForSelector('.test-form textarea');
  assert.match(await page.textContent('h2'), /Loop 1 of 2/);
  await page.fill('textarea[aria-label="French"]', 'non');
  await page.click('button:has-text("Check")');
  await page.click('button:has-text("Stop the test")');
  await page.waitForSelector('.test-setup');
  const saved = (await api('GET', '/api/test-results')).results;
  assert.equal(saved.length, 2);
  assert.equal(saved[1].items.length, 1);

  // ---- brightness, top right ----
  await page.fill('#top-dim', '60');
  await page.dispatchEvent('#top-dim', 'input');
  await page.waitForTimeout(800);
  assert.equal((await api('GET', '/api/library')).settings.textLevel, 60);
  assert.equal(await page.locator('.dim-slider').count(), 1);
  await page.fill('#top-dim', '100');
  await page.dispatchEvent('#top-dim', 'input');

  // ---- the lines in Reading, spoken by the video ----
  await page.goto(`${base}/#/reading`);
  await page.click('.video-texts a');
  await page.waitForSelector('.video-lines li');
  assert.equal(await page.locator('.video-lines li').count(), 3);
  await page.click('button[aria-label="Play line 2"]');
  await page.waitForTimeout(3000);
  const at = await page.evaluate(() => [window.__p.getCurrentTime(), window.__p.getPlayerState()]);
  assert.ok(at[0] >= 8.4 && at[0] < 9.5 && at[1] === 2, `line 2 played and stopped (${at})`);
  await page.click('button:has-text("Play all")');
  await page.waitForTimeout(7000);
  assert.match(await page.textContent('.video-reading'), /Play all/);
  assert.equal(await page.locator('.video-lines li.speaking').evaluate((li) => [...li.parentNode.children].indexOf(li)), 2);
  if (shots) await page.screenshot({ path: path.join(shots, 'reading-video.png') });
  await page.uncheck('label:has-text("Show English") input');
  assert.equal(await page.isVisible('.line-en'), false);

  // ---- random loops from all videos, and leaving the page ----
  await page.goto(`${base}/#/test`);
  await page.waitForSelector('.test-setup');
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
