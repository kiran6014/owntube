// Browser check of reading subtitles off the picture (📷 Read subtitles), with a
// real tab capture and Tesseract, against a stand-in for YouTube's player.
//   node test/browser/ocr.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const STUB = `
window.__ytMuted = window.__ytMuted || false; window.__ytVol = 100;
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = 0, st = 1, rate = Number(sessionStorage.getItem('ytRate') || window.__startRate || 1); let shownRate = rate; window.__rate = () => rate; window.__setRate = (r) => { rate = r; shownRate = r; }; const dur = 600;
  const f = document.createElement('iframe'); f.style.border = '0'; el.replaceWith(f);
  const slides = [[5, 'Je m\u2019appelle Camille.', 'My name is Camille.'], [7, 'J\u2019aime vraiment la musique.', 'I really love music.'], [9, 'Il fait très beau à la mer.', 'The weather is lovely at the sea.'], [30, 'À demain !', ''], [36, 'Je prends mon sac.', 'I take my bag.'], [40, 'Je mange.', 'I eat.']];
  const css = 'position:absolute;left:0;right:0;height:15.5%;background:#000;color:#fff;font:bold 3.6vw sans-serif;display:flex;align-items:center;justify-content:center;';
  let shown = '';
  setInterval(() => {
    const s = slides.filter((x) => t >= x[0] - 0.3).pop();
    const d = f.contentDocument;
    if (!d || !d.body || !s || shown === s[1]) return;
    shown = s[1];
    // The scene reaches a little into both strips, as on the real slides.
    d.body.style.cssText = 'margin:0;height:100vh;background:repeating-radial-gradient(ellipse at 30% 50%, #c63 0 9px, #38a 11px 23px, #dc6 25px 31px, #222 33px 40px);';
    d.body.innerHTML = '<div style="' + css + 'top:0">' + s[1] + '</div><div style="' + css + 'bottom:0">' + s[2] + '</div>';
  }, 100);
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
  for (const a of [36, 40]) await fetch(`${base}/api/videos/${video.id}/loops`, { method: 'POST', headers: J, body: JSON.stringify({ a, b: a + 3 }) });

  const browser = await chromium.launch({ channel: 'chromium', args: ['--auto-accept-this-tab-capture'] });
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
  await page.goto(`${base}/#/subtitles`);
  await page.waitForSelector('.empty');
  await api('PATCH', `/api/videos/${video.id}`, { loopsVerified: true });
  await page.reload();
  await page.click('button:has-text("Read 1 video")');
  await page.waitForTimeout(6000);
  if (shots) await page.screenshot({ path: path.join(shots, 'ocr-reading.png') });
  await page.waitForSelector('.ocr-gaps li', { timeout: 90000 }).catch(async () => { throw new Error(await page.textContent('.ocr-screen')); });
  const log = await page.textContent('.ocr-log');
  console.log(log);
  assert.match(log, /6 of 6 loops saved/);
  assert.match(await page.textContent('.ocr-gaps'), /Missing lines \(1\)/);
  await page.fill('.ocr-gaps textarea[lang="en"]', 'See you tomorrow!');
  if (shots) await page.screenshot({ path: path.join(shots, 'ocr-gaps.png'), fullPage: true });
  await page.click('.ocr-screen button:has-text("Save and close")');
  await page.waitForSelector('.ocr-screen', { state: 'detached' });
  assert.equal((await api('GET', '/api/library')).videos.find((x) => x.id === video.id).loops[3].en, 'See you tomorrow!');
  // ---- later: ✎ missing, with the slide shown on ▶ ----
  const last = (await api('GET', '/api/library')).videos.find((x) => x.id === video.id).loops[3];
  await api('PATCH', `/api/videos/${video.id}/loops/${last.id}`, { en: '' });
  await page.reload();
  await page.click('button:has-text("1 missing")');
  // The slide shows by itself, large enough to read, and stays after the loop has played.
  await page.waitForSelector('dialog .test-player iframe');
  await page.waitForTimeout(4500);
  const box = await page.locator('dialog .test-player iframe').boundingBox();
  assert.ok(box.width > 300 && box.height > 160, `picture visible in the dialog (${JSON.stringify(box)})`);
  assert.match(await page.frameLocator('dialog .test-player iframe').locator('body').textContent(), /À demain/);
  const now = await page.evaluate(() => [window.__p.getCurrentTime(), window.__p.getPlayerState()]);
  assert.ok(now[0] > 30 && now[0] < 33 && now[1] === 2, `paused on this loop's slide (${now})`);
  await page.click('dialog button[aria-label^="Show"]');
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.__p.getPlayerState()), 1, 'plays again');
  if (shots) await page.screenshot({ path: path.join(shots, 'ocr-missing.png') });
  await page.fill('dialog textarea[lang="en"]', 'See you tomorrow!');
  await page.click('dialog button:has-text("Save")');
  await page.waitForSelector('button:has-text("missing")', { state: 'detached' });
  assert.equal(await page.locator('dialog .test-player iframe').count(), 0, 'player closed with the dialog');
  const v = (await api('GET', '/api/library')).videos.find((x) => x.id === video.id);
  assert.ok(v.textVerified, 'marked as read');
  console.log(v.loops.map((l) => `${l.fr} / ${l.en}`).join(' | '));
  assert.match(v.loops[0].fr, /^Je m.appelle Camille\.$/);
  assert.equal(v.loops[1].en, 'I really love music.');
  assert.equal(v.loops[2].en, 'The weather is lovely at the sea.');
  assert.deepEqual(v.loops.slice(4).map((l) => [l.fr, l.en]), [['Je prends mon sac.', 'I take my bag.'], ['Je mange.', 'I eat.']], 'short lines');
  await page.waitForSelector('.subs-row:has-text("subtitles read")');
  if (shots) await page.screenshot({ path: path.join(shots, 'subtitles-page.png') });
  await page.goto(`${base}/#/library`);
  await page.waitForSelector('.loops-badge:has-text("💬")');

  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  console.log('reading subtitles from the screen: all checks passed');
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
