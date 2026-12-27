// Browser check of the loop polish (2026-12-20): loop badge on thumbnails,
// continue mode, CC staying off after a loop jumps back, saved loops sort, no
// name line under loops, Repeats as small menu buttons, the one-line saved
// loops toolbar, and a loop bar click scrolling the list to that loop.
// Runs against a stand-in for YouTube's player that, like the real one, loads
// its captions again after a seek when the player was made with captions on.
// Not part of `npm test` (needs Playwright):
//   node test/browser/loop-polish.cjs [screenshot-folder]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const STUB = `
window.__caps = null; window.__seeks = 0;
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = 0, st = 1, rate = 1; const dur = 600;
  const f = document.createElement('iframe'); el.replaceWith(f);
  const set = (s) => { if (s !== st) { st = s; opts.events.onStateChange && opts.events.onStateChange({ data: s }); } };
  setInterval(() => { if (st === 1) t = Math.min(dur, t + 0.05 * rate); }, 50);
  window.__caps = Boolean(opts.playerVars.cc_load_policy);
  Object.assign(this, {
    getCurrentTime: () => t, getDuration: () => dur,
    // Like YouTube: a seek brings captions back when the player started with them on.
    seekTo: (x) => { t = x; window.__seeks++; if (opts.playerVars.cc_load_policy) setTimeout(() => { window.__caps = true; }, 100); },
    playVideo: () => set(1), pauseVideo: () => set(2), getPlayerState: () => st,
    setPlaybackRate: (r) => { rate = r; }, getPlaybackRate: () => rate, getAvailablePlaybackRates: () => [0.25, 1],
    mute() {}, unMute() {}, isMuted: () => false, setVolume() {}, getVolume: () => 100,
    loadModule() { window.__caps = true; }, unloadModule() { window.__caps = false; }, setOption() {}, destroy() { f.remove(); },
  });
  setTimeout(() => opts.events.onReady(), 50);
} };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 20);`;

(async () => {
  const shots = process.argv[2];
  const { createApp } = await import('../../server.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-polish-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  const server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const J = { cookie, 'Content-Type': 'application/json' };
  const post = async (url, body) => (await fetch(`${base}${url}`, { method: 'POST', headers: J, body: JSON.stringify(body) })).json();
  const get = async (url) => (await fetch(`${base}${url}`, { headers: J })).json();
  const add = async (id, title) => (await post('/api/videos/youtube', { url: `https://www.youtube.com/watch?v=${id}`, title })).video;
  const video = await add('abcdefghijk', 'Une leçon de français');
  const plain = await add('bcdefghijkl', 'Sans boucles');
  for (let i = 0; i < 30; i++) await post(`/api/videos/${video.id}/loops`, { a: 20 + i * 4, b: 20 + (i + 1) * 4, label: `Phrase numéro ${i + 1} avec un texte assez long`, auto: true });
  const list = (await post('/api/playlists', { name: 'Français' })).playlist;
  await post(`/api/playlists/${list.id}/videos`, { videoIds: [video.id, plain.id] });

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'dark' });
  await ctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: base }]);
  await ctx.route('https://www.youtube.com/iframe_api', (rt) => rt.fulfill({ contentType: 'application/javascript', body: STUB }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // ---- 1. loop badge in the library and the playlist ----
  await page.goto(`${base}/#/library`);
  await page.waitForSelector('.card');
  const badges = await page.$$eval('.card', (cards) => cards.map((c) => [c.querySelector('.card-title').textContent, c.querySelector('.loops-badge')?.textContent || null]));
  assert.deepEqual(Object.fromEntries(badges), { 'Une leçon de français': '🔁 30', 'Sans boucles': null });
  if (shots) await page.screenshot({ path: path.join(shots, 'library-badge.png'), clip: { x: 0, y: 0, width: 1400, height: 500 } });
  await page.goto(`${base}/#/playlist/${list.id}`);
  await page.waitForSelector('.row');
  assert.equal(await page.$$eval('.row .loops-badge', (e) => e.length), 1, 'playlist row badge');
  if (shots) await page.screenshot({ path: path.join(shots, 'playlist-badge.png'), clip: { x: 0, y: 0, width: 1400, height: 500 } });

  // ---- watch page ----
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.waitForSelector('.loop-bar:not([hidden])');
  await page.waitForTimeout(400);

  // ---- 5. no name line under loops; name on hover ----
  assert.equal(await page.$$eval('.loop-label', (e) => e.length), 0);
  assert.match(await page.getAttribute('.loop-item .loop-play', 'title'), /Phrase numéro/);

  // ---- 7. toolbar on one line, icons only ----
  const tops = await page.$$eval('.saved-loops-actions > *', (els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  assert.ok(Math.max(...tops) - Math.min(...tops) < 10, `toolbar on one line (${tops})`);
  for (const name of ['Previous saved loop', 'Next saved loop', 'Save A-B', 'Auto loops', 'Mark sentences']) assert.equal(await page.getByRole('button', { name, exact: true }).count(), 1, name);

  // ---- shift loops (2026-12-21): +0.5 s on every auto loop, from the dialog ----
  assert.equal(await page.getByRole('button', { name: 'Shift loops', exact: true }).count(), 1);
  const startsBefore = (await get(`/api/library`)).videos.find((v) => v.id === video.id).loops.map((l) => l.a);
  await page.getByRole('button', { name: 'Shift loops', exact: true }).click();
  await page.waitForSelector('.dialog-header:has-text("Shift loops")');
  assert.equal(await page.inputValue('input[aria-label="Seconds"]'), '0.5');
  if (shots) await page.screenshot({ path: path.join(shots, 'shift-dialog.png') });
  await page.click('button[type=submit]:has-text("Shift loops")');
  await page.waitForSelector('text=/30 loop\\(s\\) moved by \\+0.5 s/');
  const startsAfter = (await get(`/api/library`)).videos.find((v) => v.id === video.id).loops.map((l) => l.a);
  assert.deepEqual(startsAfter, startsBefore.map((a) => Math.round((a + 0.5) * 100) / 100));
  await post(`/api/videos/${video.id}/loops/shift`, { seconds: -0.5 }); // back, for the checks below
  await page.reload();
  await page.waitForSelector('.loop-bar:not([hidden])');

  // ---- 6. Repeats: three small buttons side by side, choices on click ----
  const pickTops = await page.$$eval('.pick-btn', (els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  assert.equal(pickTops.length, 5); // speed, repeats, pause, then, part of the loop
  assert.equal(new Set(pickTops.slice(1, 4)).size, 1, 'repeats buttons side by side');
  await page.click('button.pick-btn[aria-label^="Loop repeats"]');
  assert.equal(await page.isVisible('.pick-list[aria-label="Loop repeats"]'), true);
  if (shots) await page.locator('.panel.study').screenshot({ path: path.join(shots, 'repeats-menu.png') });
  assert.deepEqual(await page.$$eval('.pick-list[aria-label="Loop repeats"] button', (b) => b.map((x) => x.textContent.replace('✓', ''))), ['Play once', 'Play 2×', 'Play 5×', 'Play 7×', 'Play 10×', 'Repeat forever']);
  await page.getByRole('menuitemradio', { name: 'Play 2×' }).click();
  assert.equal(await page.isVisible('.pick-list[aria-label="Loop repeats"]'), false, 'menu closes');
  assert.equal((await page.textContent('button.pick-btn[aria-label^="Loop repeats"]')).trim(), '🔁 2×');
  // − and + beside it: one repeat fewer or more, forever after 10×.
  const repeats = async () => (await page.textContent('button.pick-btn[aria-label^="Loop repeats"]')).trim();
  await page.getByRole('button', { name: 'More repeats' }).click();
  assert.equal(await repeats(), '🔁 5×');
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'More repeats' }).click();
  assert.equal(await repeats(), '🔁 ∞');
  assert.equal(await page.getByRole('button', { name: 'More repeats' }).isDisabled(), true);
  assert.equal(await page.evaluate(() => localStorage.getItem('owntube:loopRepeat')), 'null', 'forever is remembered');
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Fewer repeats' }).click();
  assert.equal(await repeats(), '🔁 1×');
  assert.equal(await page.getByRole('button', { name: 'Fewer repeats' }).isDisabled(), true);
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'More repeats' }).click(); // forever, for the checks below
  // The pause has no list: each press is the next one.
  const pauses = [(await page.textContent('.cycle-btn')).trim()];
  for (let i = 0; i < 5; i++) { await page.click('.cycle-btn'); pauses.push((await page.textContent('.cycle-btn')).trim()); }
  assert.deepEqual(pauses, ['⏸ No pause', '⏸ 1s', '⏸ 2s', '⏸ 3s', '⏸ 5s', '⏸ No pause']);
  // ‹ and › beside Whole go round: French, English, whole.
  const part = async () => (await page.textContent('button.pick-btn[aria-label^="Part of the loop"]')).trim();
  const next = page.getByRole('button', { name: /^Next: whole loop/ });
  const parts = [await part()];
  for (let i = 0; i < 3; i++) { await next.click(); parts.push(await part()); }
  assert.deepEqual(parts, ['◯ Whole', '◐ French', '◑ English', '◯ Whole']);
  await page.click('button.pick-btn[aria-label^="After the repeats"]');
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('.pick-list[aria-label="After the repeats"]'), false, 'Escape closes');

  // ---- 8. clicking a loop on the bar scrolls the list to it ----
  await page.click('.loop-seg >> nth=24');
  await page.waitForTimeout(200);
  const seen = await page.evaluate(() => {
    const ul = document.querySelector('.loops');
    const li = document.querySelector('.loop-item.active');
    const a = ul.getBoundingClientRect();
    const b = li.getBoundingClientRect();
    return { inView: b.top >= a.top - 1 && b.bottom <= a.bottom + 1, num: li.querySelector('.loop-num').textContent, scrolled: ul.scrollTop > 0, flash: li.classList.contains('flash') };
  });
  assert.deepEqual(seen, { inView: true, num: '25', scrolled: true, flash: true });

  // ---- 3. CC off stays off when the loop jumps back to A ----
  await page.click('button:has-text("CC Subtitles")');
  assert.equal(await page.evaluate(() => window.__caps), false, 'captions off');
  const seeks = await page.evaluate(() => window.__seeks);
  await page.waitForFunction((n) => window.__seeks > n, seeks, { timeout: 8000 }); // loop restart
  await page.waitForTimeout(700);
  assert.equal(await page.evaluate(() => window.__caps), false, 'captions still off after the loop restarted');
  await page.click('button:has-text("CC Subtitles")');
  assert.equal(await page.evaluate(() => window.__caps), true, 'captions back on');

  // ---- 2. continue mode: moving B moves the next loop's A ----
  await page.click('button[aria-label^="Continue mode"]');
  assert.equal(await page.getAttribute('button[aria-label^="Continue mode"]', 'aria-pressed'), 'true');
  const item = page.locator('.loop-item', { has: page.locator('.loop-num', { hasText: /^5$/ }) });
  await item.locator('[data-nudge$=":b:+"]').click();
  await page.waitForTimeout(900); // saved after the clicking stops
  let loops = (await get('/api/library')).videos.find((v) => v.id === video.id).loops;
  assert.equal(loops[4].b, 40.5, 'loop 5 B moved');
  assert.equal(loops[5].a, 40.5, 'loop 6 A followed');
  const item6 = page.locator('.loop-item', { has: page.locator('.loop-num', { hasText: /^6$/ }) });
  await item6.locator('[data-nudge$=":a:-"]').click();
  await page.waitForTimeout(900);
  loops = (await get('/api/library')).videos.find((v) => v.id === video.id).loops;
  assert.deepEqual([loops[4].b, loops[5].a], [40, 40], 'moving A moves the B before it');
  // Save A-B in continue mode: the next A starts at its end.
  await page.keyboard.press('x');
  await page.evaluate(() => document.activeElement?.blur());
  await page.click('.yt-seek'); // anywhere past the loops
  await page.evaluate(() => document.activeElement?.blur());
  await page.waitForTimeout(300);
  await page.keyboard.press('a');
  await page.waitForTimeout(1200);
  await page.keyboard.press('b');
  await page.keyboard.press('l');
  await page.waitForTimeout(400);
  const savedB = await page.evaluate(() => document.querySelector('.loop-status').textContent);
  assert.match(savedB, /^A \d+:\d+ → B –$/, `A carried on from the saved B (${savedB})`);
  loops = (await get('/api/library')).videos.find((v) => v.id === video.id).loops;
  assert.equal(loops.length, 31);
  // Continue mode off again: nudging B leaves the neighbour alone.
  await page.click('button[aria-label^="Continue mode"]');
  await item.locator('[data-nudge$=":b:-"]').click();
  await page.waitForTimeout(900);
  loops = (await get('/api/library')).videos.find((v) => v.id === video.id).loops;
  assert.deepEqual([loops[4].b, loops[5].a], [39.5, 40], 'without continue mode the next loop stays');
  if (shots) await page.locator('.panel.study').screenshot({ path: path.join(shots, 'study-tools.png') });

  // ---- 4. sort: newest at the top or bottom, remembered ----
  await post(`/api/videos/${video.id}/loops`, { a: 2, b: 5, label: 'Made last' });
  await page.reload();
  await page.waitForSelector('.loop-item');
  const firstLast = async () => page.$$eval('.loop-item .loop-play', (els) => [els[0].title, els[els.length - 1].title]);
  await page.evaluate(() => localStorage.setItem('owntube:loopSort', 'bottom')); // what the old version stored for everyone
  await page.reload();
  await page.waitForSelector('.loop-item');
  // Default: video time order, so a loop added by hand lands where it belongs (here first, at 0:02).
  assert.match((await firstLast())[0], /Made last/, 'time order by default');
  assert.equal(await page.textContent('.loop-item:first-child .loop-num'), '1', 'numbers follow time order');
  await page.click('button[aria-label^="Loop order"]');
  assert.match((await firstLast())[1], /Made last/, 'newest added at the bottom');
  await page.click('button[aria-label^="Loop order"]');
  assert.match((await firstLast())[0], /Made last/, 'newest added at the top');
  await page.reload();
  await page.waitForSelector('.loop-item');
  assert.match((await firstLast())[0], /Made last/, 'remembered after reload');
  await page.evaluate(() => localStorage.removeItem('owntube:loopOrder'));

  // ---- phone width: toolbar still one line ----
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const tops390 = await page.$$eval('.saved-loops-actions > *', (els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  assert.ok(Math.max(...tops390) - Math.min(...tops390) < 10, `one line on a phone (${tops390})`);
  if (shots) await page.screenshot({ path: path.join(shots, 'watch-390.png'), fullPage: true });

  // ---- loops verified: one click on the watch page, shown and filterable in the library ----
  await page.click('.saved-loops-actions button[aria-label^="Mark these loops"]');
  await page.waitForSelector('.saved-loops-actions button[aria-label^="Loops verified"]');
  await page.goto(`${base}/#/library`);
  await page.waitForSelector('.card');
  assert.match(await page.$eval('.card:has(a[aria-label="Play Une leçon de français"]) .loops-badge', (e) => e.textContent), /^🔁 \d+ ✓$/);
  const others = await add('cdefghijklm', 'Pas vérifiée');
  await post(`/api/videos/${others.id}/loops`, { a: 1, b: 4, label: 'x' });
  await page.reload();
  await page.waitForSelector('.card');
  const shown = async (v) => {
    await page.selectOption('select[aria-label="Filter by loop status"]', v);
    return (await page.$$eval('.card-title', (e) => e.map((x) => x.textContent))).sort();
  };
  assert.deepEqual(await shown('verified'), ['Une leçon de français']);
  assert.deepEqual(await shown('check'), ['Pas vérifiée']);
  assert.deepEqual(await shown('none'), ['Sans boucles']);
  assert.equal((await shown('all')).length, 3);
  if (shots) await page.screenshot({ path: path.join(shots, 'verified-filter.png'), clip: { x: 0, y: 0, width: 1400, height: 400 } });

  assert.deepEqual(errors, [], 'no page errors');
  await browser.close();
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  console.log('loop polish: all checks passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
