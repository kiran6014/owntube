// Browser check of the compact study tools and menu (2026-12-27): every row of
// the study tools is one line at every width, the pause between repeats never
// moves the button beside it, and the menu is close together.
// Not part of `npm test` (needs Playwright):
//   node test/browser/compact.cjs [screenshot-folder]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const STUB = `
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = 0, st = 1, rate = 1; const f = document.createElement('iframe'); el.replaceWith(f);
  const set = (s) => { if (s !== st) { st = s; opts.events.onStateChange && opts.events.onStateChange({ data: s }); } };
  setInterval(() => { if (st === 1) t += 0.05 * rate; }, 50);
  Object.assign(this, { getCurrentTime: () => t, getDuration: () => 6000, seekTo: (x) => { t = x; }, playVideo: () => set(1), pauseVideo: () => set(2), getPlayerState: () => st,
    setPlaybackRate: (r) => { rate = r; }, getPlaybackRate: () => rate, getAvailablePlaybackRates: () => [0.25, 1], mute() {}, unMute() {}, isMuted: () => false, setVolume() {}, getVolume: () => 100,
    loadModule() {}, unloadModule() {}, setOption() {}, destroy() { f.remove(); } });
  setTimeout(() => opts.events.onReady(), 50);
} };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 20);`;

(async () => {
  const shots = process.argv[2];
  if (shots) await fs.mkdir(shots, { recursive: true });
  const { createApp } = await import('../../server.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-compact-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  const server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const post = async (url, body) => (await fetch(`${base}${url}`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const ids = [];
  for (const [id, title] of [['abcdefghijk', 'START LEARNING French with stories'], ['bcdefghijkl', 'Au bureau'], ['cdefghijklm', 'BEGIN TO UNDERSTAND French']]) ids.push((await post('/api/videos/youtube', { url: `https://www.youtube.com/watch?v=${id}`, title })).video.id);
  for (let i = 0; i < 30; i++) await post(`/api/videos/${ids[1]}/loops`, { a: 3600 + i * 4, b: 3603 + i * 4, label: `Phrase ${i + 1}`, auto: true });
  const list = (await post('/api/playlists', { name: '10 French Stories in Present Tense (A1 and A2)' })).playlist;
  await post(`/api/playlists/${list.id}/videos`, { videoIds: ids });

  const browser = await chromium.launch();
  const errors = [];
  const check = async (name, options) => {
    const ctx = await browser.newContext({ colorScheme: 'dark', deviceScaleFactor: 2, ...options });
    await ctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: base }]);
    await ctx.route('https://www.youtube.com/iframe_api', (rt) => rt.fulfill({ contentType: 'application/javascript', body: STUB }));
    await ctx.route('https://i.ytimg.com/**', (rt) => rt.abort());
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await page.goto(`${base}/#/playlist/${list.id}`);
    await page.goto(`${base}/#/watch/${ids[1]}?list=${list.id}`);
    await page.waitForSelector('.loop-bar:not([hidden])');
    await page.click('.loop-play >> nth=29');
    await page.waitForSelector('.loop-status:has-text("#30")');

    const oneLine = () => page.evaluate(() => {
      const wrong = [];
      for (const row of document.querySelectorAll('.step-panel, .study-head, .study-row, .study-controls, .saved-loops-actions')) {
        const box = row.getBoundingClientRect();
        const parts = [...row.children].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect());
        const middles = parts.map((b) => (b.top + b.bottom) / 2);
        const what = `${row.className} ${row.textContent.slice(0, 30)}`;
        if (Math.max(...middles) - Math.min(...middles) > 6 || box.height > 60) wrong.push(`${what}: more than one line`);
        if (Math.max(...parts.map((b) => b.right)) > row.closest('.panel').getBoundingClientRect().right - 8) wrong.push(`${what}: too wide`);
      }
      const status = document.querySelector('.loop-status');
      if (status.scrollWidth > status.clientWidth) wrong.push('times of A and B are cut off');
      if (document.documentElement.scrollWidth > innerWidth) wrong.push('the page scrolls sideways');
      return wrong;
    });
    assert.deepEqual(await oneLine(), [], name);

    // Pause: 0s, 1s, 2s, 3s, 5s. The button after it stays where it is.
    const place = () => page.evaluate(() => {
      const b = document.querySelector('button[aria-label^="After the repeats"]').getBoundingClientRect();
      const panel = document.querySelector('.study').getBoundingClientRect();
      return [Math.round(b.left - panel.left), Math.round(b.top - panel.top)];
    });
    const at = await place();
    const seen = [];
    for (let i = 0; i < 5; i++) {
      seen.push((await page.textContent('.cycle-btn')).trim());
      assert.deepEqual(await place(), at, `${name}: the next button moved at ${seen.at(-1)}`);
      await page.click('.cycle-btn');
    }
    assert.deepEqual(seen, ['⏸ 0s', '⏸ 1s', '⏸ 2s', '⏸ 3s', '⏸ 5s']);
    // The widest text in every bar.
    for (let i = 0; i < 6 && (await page.getByRole('button', { name: 'More repeats' }).isEnabled()); i++) await page.getByRole('button', { name: 'More repeats' }).click();
    await page.getByRole('button', { name: 'Fewer repeats' }).click();
    assert.deepEqual(await oneLine(), [], `${name}, 10×`);
    const height = Math.round(await page.$eval('.saved-loops', (e) => e.getBoundingClientRect().top - document.querySelector('.study').getBoundingClientRect().top));
    const menu = Math.round(await page.$eval('[data-nav="library"]', (e) => e.getBoundingClientRect().height));
    console.log(`${name}: study tools ${height}px above the saved loops, menu item ${menu}px`);
    if (shots) {
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: name.startsWith('phone') });
      await page.locator('.watch-side').screenshot({ path: path.join(shots, `${name}-tools.png`) });
    }
    await ctx.close();
    return { height, menu };
  };

  const [desktop] = await Promise.all([
    check('desktop-1400', { viewport: { width: 1400, height: 900 } }),
    check('desktop-1150', { viewport: { width: 1150, height: 800 } }),
    check('tablet-1024', { viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true }),
    check('phone-390', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }),
    check('phone-360', { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true }),
  ]);
  assert.ok(desktop.menu <= 34, `menu items close together (${desktop.menu})`);
  assert.ok(desktop.height <= 190, `study tools compact (${desktop.height})`);
  assert.deepEqual(errors, [], 'no page errors');
  await browser.close();
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  console.log('compact study tools and menu: all checks passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
