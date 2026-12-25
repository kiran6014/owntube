// Browser check of playing half a loop on the watch page (2026-12-25): the first
// or second half, the hidden line and picture, and the whole loop once. Runs
// against a stand-in for YouTube's player. Not part of `npm test`:
//   node test/browser/loop-half.cjs [screenshot-folder]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const STUB = `
window.__log = [];
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = opts.playerVars.start || 0, st = 1, rate = 1, muted = false; const dur = 60;
  const f = document.createElement('iframe'); el.replaceWith(f);
  const set = (s) => { if (s !== st) { st = s; opts.events.onStateChange && opts.events.onStateChange({ data: s }); } };
  setInterval(() => { if (st === 1) { t += 0.05 * rate; if (t >= dur) { t = dur; set(0); } } }, 50);
  Object.assign(this, {
    getCurrentTime: () => t, getDuration: () => dur,
    seekTo: (x) => { window.__log.push(['seek', Math.round(x)]); t = x; const was = st; set(3); setTimeout(() => set(was === 2 ? 2 : 1), 300); },
    playVideo: () => { window.__log.push(['play']); set(1); }, pauseVideo: () => { window.__log.push(['pause']); set(2); },
    getPlayerState: () => st, setPlaybackRate: (r) => { window.__log.push(['rate', r]); rate = r; }, getPlaybackRate: () => rate,
    getAvailablePlaybackRates: () => [0.25, 1], mute: () => { window.__log.push(['mute']); muted = true; }, unMute: () => { window.__log.push(['unmute']); muted = false; },
    isMuted: () => muted, loadModule() {}, unloadModule() {}, setOption() {}, destroy() { f.remove(); },
  });
  setTimeout(() => opts.events.onReady(), 50);
} };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 20);`;

(async () => {
  const shots = process.argv[2];
  const { createApp } = await import('../../server.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-half-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  const server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const post = async (url, body) => (await fetch(`${base}${url}`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const { video } = await post('/api/videos/youtube', { url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Au café' });
  await post(`/api/videos/${video.id}/loops`, { a: 10, b: 14, label: 'Un café, s’il vous plaît. — A coffee, please.', auto: true });
  await post(`/api/videos/${video.id}/loops`, { a: 20, b: 24, label: 'L’addition ! — The bill!', auto: true });

  await fetch(`${base}/api/videos/${video.id}`, { method: 'PATCH', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ textVerified: true }) });

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'dark' });
  await ctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: base }]);
  await ctx.route('https://www.youtube.com/iframe_api', (rt) => rt.fulfill({ contentType: 'application/javascript', body: STUB }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = async (name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });
  const seeks = async () => (await page.evaluate(() => window.__log)).filter((e) => e[0] === 'seek').map((e) => e[1]);
  const pick = async (menu, name) => {
    await page.click(`button.pick-btn[aria-label^="${menu}"]`);
    await page.getByRole('menuitemradio', { name, exact: true }).click();
  };
  const html = () => page.evaluate(() => document.querySelector('.watch').outerHTML);

  await page.goto(`${base}/#/watch/${video.id}`);
  await page.waitForSelector('.loop-seg');
  await page.click('.loops li:nth-child(1) .loop-play');
  assert.equal(await page.isVisible('.half-panel'), false, 'whole loops stay as they were');
  assert.equal(await page.isVisible('.half-cover'), false);

  // ---- first half: 10 to 12 ----
  await pick('Part of the loop', 'First half: hear the French, guess the English');
  await page.waitForSelector('.half-panel:not([hidden])');
  assert.equal(await page.isVisible('.half-cover'), false, 'the video stays visible unless you choose otherwise');
  await page.click('button.pick-btn[aria-label^="Part of the loop"]');
  await page.click('[role="menuitemcheckbox"]:has-text("Hide the video while testing")');
  await page.waitForSelector('.half-cover:not([hidden])');
  await shot('hide-option');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.__log.length = 0; });
  await page.waitForFunction(() => window.__log.filter((e) => e[0] === 'seek').length >= 2);
  const times = await page.evaluate(() => document.querySelector('.yt-time').textContent);
  assert.match(times, /^0:1[0-2]/, 'never into the second half');
  assert.equal(await page.textContent('.half-fr'), 'Un café, s’il vous plaît.');
  assert.ok(!(await html()).includes('A coffee'), 'the answer is nowhere on the page, tooltips included');
  await shot('half');
  await page.click('button:has-text("Show the English")');
  assert.equal(await page.textContent('.half-en'), 'A coffee, please.');
  assert.equal(await page.isVisible('.half-cover'), false);

  // ---- the whole loop once, then stop ----
  await page.click('button:has-text("Play the full loop")');
  await page.waitForSelector('.loop-status:has-text("full loop")');
  await page.evaluate(() => { window.__log.length = 0; });
  await shot('half-answer');
  await page.waitForFunction(() => window.__log.some((e) => e[0] === 'pause'));
  assert.match(await page.textContent('.yt-time'), /^0:1[34]/);
  assert.deepEqual(await seeks(), []);

  // ---- the next loop is a new guess; second half: 22 to 24; remembered ----
  await page.keyboard.press('.');
  await page.waitForSelector('.half-fr:has-text("L’addition")');
  assert.equal(await page.isVisible('.half-cover'), true);
  await page.evaluate(() => { window.__log.length = 0; });
  await pick('Part of the loop', 'Second half: hear the English, guess the French');
  await page.waitForSelector('.half-en:has-text("The bill!")');
  assert.equal(await page.isVisible('button:has-text("Show the French")'), true);
  assert.deepEqual([...new Set(await seeks())], [22]);
  await page.reload();
  await page.waitForSelector('button.pick-btn[aria-label="Part of the loop: Second half: hear the English, guess the French"]');
  assert.equal(await page.isVisible('.half-cover'), false, 'nothing is hidden until a loop plays');
  // Your own A-B, not saved, always plays whole.
  await page.click('.loops li:nth-child(1) .loop-play');
  await page.waitForSelector('.half-cover:not([hidden])');
  await page.keyboard.press('x');
  assert.equal(await page.isVisible('.half-cover'), false);

  assert.equal(await page.evaluate(() => localStorage.getItem('owntube:halfHidePicture')), 'true', 'remembered');

  // ---- study tools: each row on one line, no scrollbar, the 💬 mark included ----
  for (const width of [1920, 1400, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(200);
    const rows = await page.evaluate(() => {
      const bar = document.querySelector('.saved-loops-actions');
      const ab = [...document.querySelectorAll('.study-row')].find((r) => r.textContent.startsWith('A-B')).querySelectorAll('button');
      const spread = (els) => { const m = [...els].map((e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; }); return Math.max(...m) - Math.min(...m); };
      const right = document.querySelector('.study').getBoundingClientRect().right;
      return { mark: !!bar.querySelector('.text-mark'), save: ab[ab.length - 1].getAttribute('aria-label'), scroll: bar.scrollWidth - bar.clientWidth, bar: spread(bar.children), ab: spread(ab), spare: Math.round(right - 15 - ab[ab.length - 1].getBoundingClientRect().right), spareBar: Math.round(right - 15 - bar.lastElementChild.getBoundingClientRect().right), widths: [...ab].map((e) => Math.round(e.offsetWidth)) };
    });
    if (process.env.DEBUG) console.log(width, rows);
    assert.ok(rows.mark, 'the 💬 mark is there');
    assert.equal(rows.save, 'Save A-B');
    assert.ok(rows.scroll <= 0 && rows.bar < 6 && rows.ab < 6, `one line each at ${width}: ${JSON.stringify(rows)}`);
    if (width === 1400) await shot('study-tools');
  }

  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  console.log('half loop checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
