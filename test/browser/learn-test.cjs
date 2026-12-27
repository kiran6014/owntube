// Browser check of Learn and Test mode, the brightness of the explanation's own
// window, choices saved by an earlier version, and the groups, filter and sort of
// the Explanations page. Not part of `npm test`:
//   node test/browser/learn-test.cjs [screenshot-folder]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const STUB = `
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = opts.playerVars.start || 0, st = 1; const f = document.createElement('iframe'); el.replaceWith(f);
  const set = (s) => { if (s !== st) { st = s; opts.events.onStateChange({ data: s }); } };
  setInterval(() => { if (st === 1) t = Math.min(120, t + 0.05); }, 50);
  Object.assign(this, { getCurrentTime: () => t, getDuration: () => 120, seekTo: (x) => { t = x; }, playVideo: () => set(1), pauseVideo: () => set(2), getPlayerState: () => st,
    setPlaybackRate() {}, getPlaybackRate: () => 1, getAvailablePlaybackRates: () => [1], mute() {}, unMute() {}, isMuted: () => false, setVolume() {}, getVolume: () => 100,
    loadModule() {}, unloadModule() {}, setOption() {}, destroy() { f.remove(); } });
  setTimeout(() => opts.events.onReady(), 50);
} };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 20);`;

const LINES = [['Je prends mon sac.', 'I take my bag.'], ['Tu viens avec moi ?', 'Are you coming with me?'], ['On y va.', 'Let’s go.']];

(async () => {
  const shots = process.argv[2];
  if (shots) await fs.mkdir(shots, { recursive: true });
  let slow = 300;
  const service = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const fr = /^French: (.*)/m.exec(JSON.parse(raw).messages[1].content)[1];
    await new Promise((r) => { setTimeout(r, slow); });
    const text = `**Full Translation:** Meaning of ${fr}\n\n**Word-by-Word Breakdown:**\n- **Je** *(zhuh)*: I\n- **prends** *(prahn)*: take\n\n**How to Use It:**\n- **Je prends un café.**: I am having a coffee.`;
    return res.writeHead(200, { 'Content-Type': 'text/event-stream' }).end(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
  });
  const listen = (s) => new Promise((res) => { const x = s.listen(0, '127.0.0.1', () => res(`http://127.0.0.1:${x.address().port}`)); });
  const ready = await listen(service);
  const { createApp } = await import('../../server.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-learn-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {}, warn() {}, error() {} }, readyServer: { baseUrl: `${ready}/v1` } });
  const base = await listen(app);
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const api = async (method, url, body) => (await fetch(base + url, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
  const add = async (id, title, n = LINES.length) => {
    const { video } = await api('POST', '/api/videos/youtube', { url: `https://www.youtube.com/watch?v=${id}`, title });
    for (const [i, [fr, en]] of LINES.slice(0, n).entries()) await api('POST', `/api/videos/${video.id}/loops`, { a: 4 + i * 20, b: 20 + i * 20, fr, en });
    return video;
  };
  const video = await add('abcdefghijk', 'Une belle journée');

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, colorScheme: 'dark', deviceScaleFactor: 2 });
  const errors = [];
  ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
  await ctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: base }]);
  await ctx.route(/^https:\/\//, (rt) => {
    const url = rt.request().url();
    if (url === 'https://www.youtube.com/iframe_api') return rt.fulfill({ contentType: 'application/javascript', body: STUB });
    if (url.startsWith('https://www.google.com/')) return rt.fulfill({ contentType: 'text/html', headers: { 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups' }, body: 'AI Mode' });
    return rt.abort();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10_000);
  const shot = async (p, name) => shots && p.screenshot({ path: path.join(shots, `${name}.png`) });
  const play = async (n) => {
    await page.click(`.loops li:nth-child(${n}) .loop-play`);
    await page.waitForSelector(`.line-fr:has-text("${LINES[n - 1][0]}")`);
  };
  const explain = '.explain-btn:visible';

  // ---- choices of an earlier version that are gone: the closest one ----
  await page.goto(`${base}/#/library`);
  await page.evaluate(() => { localStorage.setItem('owntube:loopRepeat', '8'); localStorage.setItem('owntube:loopGap', '8'); });
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.waitForSelector('.loops li');
  assert.equal(await page.textContent('.pick-btn[aria-label^="Loop repeats"]'), '🔁 7×');
  assert.equal(await page.textContent('.cycle-btn'), '⏸ 5s');
  await page.click('.cycle-btn');
  await page.click('.pick-btn[aria-label^="Loop repeats"]');
  await page.click('.pick-list:visible button >> nth=5');

  // ---- Learn mode (at first): each loop shows its explanation by itself ----
  const pressed = (name) => page.getAttribute(`button[aria-label="${name} mode"]`, 'aria-pressed');
  assert.deepEqual([await pressed('Learn'), await pressed('Test')], ['true', 'false']);
  await play(1);
  await page.click(explain);
  await page.waitForSelector('.explanation:has-text("Meaning of Je prends")');
  const [win] = await Promise.all([ctx.waitForEvent('page'), page.click('button:has-text("Own window")')]);
  win.setDefaultTimeout(10_000);
  await win.setViewportSize({ width: 560, height: 700 });
  const other = await api('GET', '/api/library').then((l) => l.videos.find((v) => v.id === video.id).loops[2]);
  await api('PUT', `/api/admin/explain/videos/${video.id}/loops/${other.id}`, { text: 'Saved meanwhile.' }); // by a run, say
  await play(3);
  await win.waitForSelector('.explanation:has-text("Saved meanwhile")');
  // While line 2 is being asked, line 1 shows its own; the answer is there when you are back.
  await play(2);
  await win.waitForSelector('.explain-panel:has-text("No explanation is saved")');
  slow = 2500;
  await page.click(explain);
  await win.waitForSelector('.explain-panel:has-text("Asking ReadyServer")');
  await play(1);
  await win.waitForSelector('.explanation:has-text("Meaning of Je prends")');
  await play(2);
  await win.waitForSelector('.explain-panel:has-text("Asking ReadyServer")');
  await win.waitForSelector('.explanation:has-text("Meaning of Tu viens")');
  await shot(page, 'learn-mode');

  // ---- Test mode: hidden for each loop, shown when you ask ----
  await page.click('button[aria-label="Test mode"]');
  await win.waitForSelector('.explain-panel:has-text("Test mode: the explanation is hidden")');
  assert.ok(!(await win.textContent('body')).includes('Meaning of'));
  await page.waitForTimeout(600);
  await shot(win, 'test-mode-hidden');
  await win.click('button:has-text("Show explanation")');
  await win.waitForSelector('.explanation:has-text("Meaning of Tu viens")');
  await page.waitForTimeout(700);
  assert.equal(await win.locator('.explanation').count(), 1, 'it stays while the same loop repeats');
  await shot(win, 'test-mode-shown');
  await win.click('button:has-text("Hide")');
  assert.equal(await win.locator('.explanation').count(), 0);
  await page.click(explain); // 💡 does the same
  await win.waitForSelector('.explanation');
  await page.click(explain);
  await win.waitForSelector('button:has-text("Show explanation")');
  await win.click('button:has-text("Show explanation")');
  await play(1);
  await win.waitForSelector('button:has-text("Show explanation")');
  assert.equal(await win.locator('.explanation').count(), 0, 'the next loop starts hidden');
  await page.reload();
  await play(1);
  assert.equal(await pressed('Test'), 'true', 'remembered');
  await win.waitForSelector('button:has-text("Show explanation")');
  await page.locator('.saved-loops').scrollIntoViewIfNeeded();
  await shot(page, 'test-mode');
  if (shots) await page.locator('.panel.study').screenshot({ path: path.join(shots, 'study-tools.png') });
  const tops = await page.$$eval('.saved-loops-actions > *', (els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  assert.ok(Math.max(...tops) - Math.min(...tops) < 10, `toolbar on one line (${tops})`);
  await page.click('button[aria-label="Learn mode"]');
  await win.waitForSelector('.explanation:has-text("Meaning of Je prends")');

  // ---- brightness of the window only ----
  const colour = (p, sel) => p.$eval(sel, (e) => getComputedStyle(e).color);
  const bright = await colour(win, '.explanation');
  const main = await colour(page, 'body');
  await shot(win, 'brightness-100');
  const slide = async (v) => win.$eval('#explain-dim', (e, x) => { e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  await slide(50);
  assert.notEqual(await colour(win, '.explanation'), bright);
  assert.equal(await colour(page, 'body'), main, 'the main page stays as it is');
  await shot(win, 'brightness-50');
  await win.reload();
  await win.waitForSelector('.explanation');
  assert.equal(await win.inputValue('#explain-dim'), '50', 'remembered');
  await slide(100);
  // Dimming the main page leaves the window alone.
  await page.$eval('#top-dim', (e) => { e.value = 40; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(700);
  assert.equal(await colour(win, '.explanation'), bright);
  await page.$eval('#top-dim', (e) => { e.value = 100; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(700);

  // ---- the Explanations page: ready videos first ----
  const market = await add('abcdefghij1', 'Au marché');
  const small = await add('abcdefghij2', 'Zoé à l’école', 2);
  await add('abcdefghij3', 'Pas encore relu');
  const done = await add('abcdefghij4', 'Déjà fini', 1);
  for (const v of [market, small, done]) await api('PATCH', `/api/videos/${v.id}`, { textVerified: true });
  await api('POST', `/api/videos/${small.id}/loops`, { a: 90, b: 95 }); // no text
  const finished = await api('GET', '/api/library').then((l) => l.videos.find((v) => v.id === done.id));
  await api('PUT', `/api/admin/explain/videos/${done.id}/loops/${finished.loops[0].id}`, { text: 'Done.' });
  await page.goto(`${base}/#/explanations`);
  await page.reload();
  await page.waitForSelector('.explain-list .subs-row');
  const groups = () => page.$$eval('.explain-list section', (s) => s.map((x) => [x.dataset.group, [...x.querySelectorAll('.subs-title')].map((t) => t.textContent)]));
  assert.deepEqual(await groups(), [['ready', ['Zoé à l’école', 'Au marché']], ['notReady', ['Pas encore relu']], ['done', ['Déjà fini', 'Une belle journée']]]);
  assert.match(await page.textContent('.subs-row:has-text("Zoé")'), /1 without text/);
  await page.locator('.explain-filter').scrollIntoViewIfNeeded();
  await shot(page, 'explanations-groups');
  const sort = page.locator('.explain-filter > .btn');
  await sort.click();
  assert.equal(await sort.textContent(), '⇅ Title A–Z');
  assert.deepEqual((await groups())[0][1], ['Au marché', 'Zoé à l’école']);
  await sort.click();
  assert.deepEqual((await groups())[0][1], ['Au marché', 'Zoé à l’école'], 'most lines first');
  // Ticks that a filter would hide are taken off, so the button counts what you see.
  await page.check('.subs-row:has-text("Pas encore relu") input');
  await page.check('.subs-row:has-text("Au marché") input');
  await page.click('.chip:has-text("Subtitles ready")');
  assert.deepEqual((await groups()).map(([g]) => g), ['ready']);
  assert.equal(await page.textContent('.explain-list ~ .controls .btn.primary'), '💡 Explain 3 lines');
  await shot(page, 'explanations-ready');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits a phone');
  await page.locator('.explain-filter').scrollIntoViewIfNeeded();
  await shot(page, 'explanations-390');

  assert.deepEqual(errors, []);
  console.log('ok');
  await browser.close();
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
