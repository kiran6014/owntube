// Browser check of 💡 Explain on the watch page and of the loop filter on
// playlist pages (2026-12-25). YouTube's player is a stand-in; the Google page
// is one too, sent with the header the real one has. Not part of `npm test`:
//   node test/browser/explain.cjs [screenshot-folder]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const STUB = `
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = opts.playerVars.start || 0, st = 1, rate = 1; const dur = 120;
  const f = document.createElement('iframe'); el.replaceWith(f);
  const set = (s) => { if (s !== st) { st = s; opts.events.onStateChange({ data: s }); } };
  setInterval(() => { if (st === 1) t = Math.min(dur, t + 0.05 * rate); }, 50);
  Object.assign(this, { getCurrentTime: () => t, getDuration: () => dur, seekTo: (x) => { t = x; }, playVideo: () => set(1), pauseVideo: () => set(2), getPlayerState: () => st,
    setPlaybackRate: (r) => { rate = r; }, getPlaybackRate: () => rate, getAvailablePlaybackRates: () => [0.25, 1], mute() {}, unMute() {}, isMuted: () => false, setVolume() {}, getVolume: () => 100,
    loadModule() {}, unloadModule() {}, setOption() {}, destroy() { f.remove(); } });
  window.__p = this; setTimeout(() => opts.events.onReady(), 50);
} };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 20);`;

(async () => {
  const shots = process.argv[2];
  const { createApp } = await import('../../server.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-explain-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  const server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const api = async (method, url, body) => (await fetch(`${base}${url}`, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
  const add = async (id, title) => (await api('POST', '/api/videos/youtube', { url: `https://www.youtube.com/watch?v=${id}`, title })).video;
  const video = await add('abcdefghijk', 'Verified');
  const loop = (v, a, fr, en) => api('POST', `/api/videos/${v.id}/loops`, { a, b: a + 3, fr, en });
  await loop(video, 4, 'Mes matières préférées sont les mathématiques et la physique.', 'My favorite subjects are mathematics and physics.');
  await loop(video, 10, 'Je prends mon sac.', 'I take my bag.');
  await loop(video, 20);
  await api('PATCH', `/api/videos/${video.id}`, { loopsVerified: true });
  const none = await add('bcdefghijkl', 'No loops');
  const check = await add('cdefghijklm', 'To check');
  await loop(check, 5);
  const last = await add('defghijklmn', 'No loops either');
  const list = (await api('POST', '/api/playlists', { name: 'Mixed' })).playlist;
  await api('POST', `/api/playlists/${list.id}/videos`, { videoIds: [none.id, video.id, last.id, check.id] });

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'dark', permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: base }]);
  await ctx.route('https://www.youtube.com/iframe_api', (rt) => rt.fulfill({ contentType: 'application/javascript', body: STUB }));
  await ctx.route('https://www.google.com/**', (rt) => rt.fulfill({ contentType: 'text/html', headers: { 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups' }, body: '<title>Google</title>AI Mode' }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = async (name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });
  const state = () => page.evaluate(() => window.__p.getPlayerState());

  // ---- the first line opens the window, with the prompt and both lines ----
  await api('PUT', '/api/admin/explain/engine', { engine: 'google' });
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.waitForSelector('.line-panel .muted');
  // Exactly one Explain button, whatever the page shows.
  const oneButton = async (when) => assert.equal(await page.locator('.explain-btn:visible').count(), 1, `one Explain button ${when}`);
  await oneButton('before a loop plays');
  await page.click('.explain-btn:visible');
  await page.waitForSelector('.toast:has-text("Play a loop first")');
  await page.click('.loops li:nth-child(1) .loop-play');
  await page.waitForSelector('.line-fr:has-text("Mes matières")');
  await shot('explain-line');
  const [google] = await Promise.all([ctx.waitForEvent('page'), page.click('.line-panel .explain-btn')]);
  await google.waitForLoadState();
  const q = new URL(google.url()).searchParams;
  assert.equal(q.get('udm'), '50');
  assert.match(q.get('q'), /^Act as my French tutor for a complete beginner\./);
  assert.ok(q.get('q').endsWith('\n\nFrench: Mes matières préférées sont les mathématiques et la physique.\nEnglish: My favorite subjects are mathematics and physics.'));
  assert.equal(await state(), 2, 'paused while you read');

  // ---- the next line: no second window, the line is copied ----
  await page.bringToFront();
  await page.click('.loops li:nth-child(2) .loop-play');
  await page.waitForSelector('.line-fr:has-text("Je prends")');
  await page.click('.line-panel .explain-btn');
  await page.waitForSelector('.toast:has-text("Line copied")');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Explain this subtitle in the same format:\nFrench: Je prends mon sac.\nEnglish: I take my bag.');
  assert.equal(ctx.pages().length, 2, 'still one Google window');
  await shot('explain-copied');
  await google.close();
  const [again] = await Promise.all([ctx.waitForEvent('page'), page.click('.toast-btn')]);
  await again.waitForLoadState();
  assert.ok(new URL(again.url()).searchParams.get('q').endsWith('English: I take my bag.'));
  await again.close();

  // ---- in the silence between repeats it stays paused, and goes on after ----
  const pick = async (menu, name) => {
    await page.click(`button.pick-btn[aria-label^="${menu}"]`);
    await page.getByRole('menuitemradio', { name, exact: true }).click();
  };
  const pressPause = async (to) => {
    const btn = page.locator('.cycle-btn');
    for (let i = 0; i < 5 && !(await btn.getAttribute('aria-label')).endsWith(`: ${to}`); i++) await btn.click();
    assert.ok((await btn.getAttribute('aria-label')).endsWith(`: ${to}`));
  };
  await pressPause('2 s');
  await page.evaluate(() => window.__p.playVideo());
  await page.evaluate(() => window.__p.seekTo(12.8));
  await page.waitForTimeout(700);
  await page.click('.line-panel .explain-btn');
  await page.waitForTimeout(2500);
  assert.equal(await state(), 2, 'the next repeat does not start by itself');
  await page.keyboard.press('k');
  await page.waitForTimeout(400);
  const t = await page.evaluate(() => window.__p.getCurrentTime());
  assert.ok((await state()) === 1 && t >= 10 && t < 11.5, `the loop starts over (${t})`);
  await page.click('.loops li:nth-child(3) .loop-play');
  await page.waitForSelector('.line-panel:has-text("No text is saved")');
  await oneButton('on a loop without text');
  const windows = ctx.pages().length;
  await page.click('.explain-btn:visible');
  await page.waitForSelector('.toast:has-text("this loop has no French text")');
  assert.equal(ctx.pages().length, windows, 'nothing opens without a line');

  // ---- guessing: the button stays, the answer is nowhere on the page ----
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  for (const [half, name] of [['First half: hear the French, guess the English', 'English'], ['Second half: hear the English, guess the French', 'French']]) {
    await pick('Part of the loop', half);
    await page.click('.loops li:nth-child(1) .loop-play');
    await page.waitForSelector(`button:has-text("Show the ${name}")`);
    await page.waitForTimeout(400);
    await oneButton(`while the ${name} is hidden`);
    assert.ok(!(await page.evaluate(() => document.querySelector('.watch').outerHTML)).includes(name === 'English' ? 'My favorite' : 'Mes matières'));
    if (name === 'English') await shot('explain-half');
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await page.click('.explain-btn:visible');
    await page.waitForFunction(() => navigator.clipboard.readText().then(Boolean));
    assert.match(await copied(), /French: Mes matières[^]*English: My favorite/);
    await page.click(`button:has-text("Show the ${name}")`);
    await oneButton(`with the ${name} shown`);
    await page.click('button:has-text("Play the full loop")');
    await oneButton('in the full loop');
  }
  await pick('Part of the loop', 'Whole loop');
  await oneButton('back on whole loops');

  // ---- loops without text, and no loops at all ----
  for (const [v, words] of [[check, 'have no text yet'], [none, 'no saved loops yet']]) {
    await page.goto(`${base}/#/watch/${v.id}`);
    await page.waitForSelector(`.line-panel:has-text("${words}")`);
    await oneButton(`when the video says "${words}"`);
    if (v === none) await shot('explain-no-loops');
  }

  // ---- playlist page: the loop filter; moving a row keeps hidden ones in place ----
  await page.goto(`${base}/#/playlist/${list.id}`);
  const titles = () => page.locator('#playlist-rows .row-title').allTextContents();
  const filter = 'select[aria-label="Filter by loop status"]';
  await page.waitForSelector('#playlist-rows');
  assert.equal((await titles()).length, 4);
  await page.selectOption(filter, 'verified');
  assert.deepEqual(await titles(), ['Verified']);
  await page.selectOption(filter, 'check');
  assert.deepEqual(await titles(), ['To check']);
  await page.selectOption(filter, 'none');
  assert.deepEqual(await titles(), ['No loops', 'No loops either']);
  await shot('playlist-filter');
  await page.click('button[aria-label="Move No loops either up"]');
  await page.waitForFunction(() => document.querySelector('#playlist-rows .row-title').textContent === 'No loops either');
  assert.deepEqual((await api('GET', '/api/library')).playlists[0].videoIds, [last.id, video.id, none.id, check.id]);
  await page.reload();
  await page.waitForSelector('#playlist-rows');
  assert.equal((await titles()).length, 2, 'the filter is remembered');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.waitForSelector('.line-panel:visible');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');

  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  console.log('explain and playlist filter: all checks passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
