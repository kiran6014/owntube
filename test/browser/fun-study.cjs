// Browser check of this release: saved loop names on their own line (from an
// SRT made one loop per line through the Auto loops dialog), the parent's fun
// panel (study-time rate, add or remove minutes) and the child's fun card.
// Not part of `npm test` (needs Playwright):
//   node test/browser/fun-study.cjs [screenshot-folder]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const STUB = `
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = 0, st = 2; const f = document.createElement('iframe'); el.replaceWith(f);
  Object.assign(this, { getCurrentTime: () => t, getDuration: () => 600, seekTo: (x) => { t = x; }, playVideo() { st = 1; }, pauseVideo() { st = 2; },
    getPlayerState: () => st, setPlaybackRate() {}, getPlaybackRate: () => 1, getAvailablePlaybackRates: () => [1], mute() {}, unMute() {}, isMuted: () => false,
    setVolume() {}, getVolume: () => 100, loadModule() {}, unloadModule() {}, setOption() {}, destroy() { f.remove(); } });
  setTimeout(() => opts.events.onReady(), 50);
} };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 20);`;

const SRT = `1
00:04:20,000 --> 00:04:29,000
Définitivement, j'ai peur du dentiste. Je n'ai pas bien dormi la nuit

2
00:04:29,000 --> 00:04:41,000
dernière parce que ma dent me fait

3
00:04:41,000 --> 00:04:55,000
mal. Ça fait très mal. Je sais que je dois aller chez le

4
00:04:55,000 --> 00:05:03,000
dentiste, mais j'ai très peur de lui.
`;

(async () => {
  const shots = process.argv[2];
  const { createApp } = await import('../../server.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-funstudy-'));
  const ctxApp = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  const server = await new Promise((res) => { const s = ctxApp.app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const J = { cookie, 'Content-Type': 'application/json' };
  const post = async (url, body, method = 'POST') => (await fetch(base + url, { method, headers: J, body: JSON.stringify(body) })).json();
  const video = (await post('/api/videos/youtube', { url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Chez le dentiste' })).video;

  const browser = await chromium.launch();
  const bctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'dark' });
  await bctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: base }]);
  await bctx.route('https://www.youtube.com/iframe_api', (rt) => rt.fulfill({ contentType: 'application/javascript', body: STUB }));
  const page = await bctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.waitForSelector('.saved-loops');

  // ---- Auto loops dialog: one loop per line is the default ----
  await page.getByRole('button', { name: '⚡ Auto loops' }).click();
  const mode = page.getByLabel('How to make the loops');
  assert.equal(await mode.inputValue(), 'lines');
  await page.fill('.dialog-body textarea', SRT);
  await page.getByRole('button', { name: 'Make loops' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.loop-item').length === 4);
  const labels = await page.$$eval('.loop-label', (els) => els.map((e) => [e.textContent, e.getBoundingClientRect().width]));
  assert.equal(labels[1][0], 'dernière parce que ma dent me fait');
  for (const [text, w] of labels) assert.ok(w > 250, `name “${text}” has room (${w}px)`);
  const time = await page.$eval('.loop-item .loop-time', (e) => e.getBoundingClientRect());
  const label = await page.$eval('.loop-item .loop-label', (e) => e.getBoundingClientRect());
  assert.ok(label.top >= time.bottom - 1, 'the name is on its own line under the times');
  assert.match(await page.getAttribute('.loop-item .loop-play', 'title'), /Définitivement/);
  if (shots) await page.locator('.saved-loops').screenshot({ path: path.join(shots, 'saved-loops.png') });

  // ---- parent: fun panel with study rate and add/remove ----
  const kid = (await post('/api/admin/users', { name: 'Maya', email: 'maya@example.com', password: 'maya-pass-1' })).user;
  const list = (await post('/api/playlists', { name: 'Cartoons' })).playlist;
  await post(`/api/playlists/${list.id}`, { shared: true }, 'PATCH');
  await post(`/api/admin/fun/${kid.id}`, { playlistIds: [list.id] }, 'PUT');
  const day = new Date().toISOString().slice(0, 10);
  const st = await ctxApp.tracker.storeFor(kid.id);
  await st.update((d) => { d.practice.push({ id: 'p1', siteId: 'x', name: 'Duolingo', host: 'duolingo.com', day, start: new Date().toISOString(), end: new Date().toISOString(), lastBeat: new Date().toISOString(), seconds: 42 * 60, open: false, endedBy: 'done' }); });
  await page.goto(`${base}/#/admin`);
  await page.waitForSelector('.fun-balance');
  assert.match(await page.textContent('.fun-balance'), /Today: 42 min of practice and assigned videos · 18 min to the next 5 fun minutes/);
  assert.match(await page.textContent('.fun-balance .fun-big'), /5/);
  await page.getByRole('button', { name: '± Add or remove minutes' }).click();
  await page.fill('.dialog-body input[type=number]', '-2');
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.waitForFunction(() => /3/.test(document.querySelector('.fun-balance .fun-big')?.textContent || ''));
  assert.match(await page.textContent('.child-card'), /changed by you/);
  if (shots) await page.locator('.child-card').screenshot({ path: path.join(shots, 'parent-fun-panel.png') });

  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  console.log('fun-study browser check: ok');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
