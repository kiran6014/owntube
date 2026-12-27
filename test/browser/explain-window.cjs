// Browser check of the explanation in its own window: it opens, goes along with the
// loops, asks ReadyServer (a stand-in), survives a reload and another video, and
// goes back under the video. Not part of `npm test`:
//   node test/browser/explain-window.cjs [screenshot-folder]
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
  let up = true;
  const service = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    if (!up) return res.writeHead(400, { 'Content-Type': 'application/json' }).end('{}');
    const fr = /^French: (.*)/m.exec(JSON.parse(raw).messages[1].content)[1];
    await new Promise((r) => { setTimeout(r, 400); });
    const text = `**Full Translation:** Meaning of ${fr}\n\n**Word-by-Word Breakdown:**\n- **Je** *(zhuh)*: I\n- **prends** *(prahn)*: take\n\n**How to Use It:**\n- **Je prends un café.**: I am having a coffee.`;
    return res.writeHead(200, { 'Content-Type': 'text/event-stream' }).end(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
  });
  const listen = (s) => new Promise((res) => { const x = s.listen(0, '127.0.0.1', () => res(`http://127.0.0.1:${x.address().port}`)); });
  const ready = await listen(service);
  const { createApp } = await import('../../server.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-window-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {}, warn() {}, error() {} }, readyServer: { baseUrl: `${ready}/v1` } });
  const base = await listen(app);
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const api = async (method, url, body) => (await fetch(base + url, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
  const add = async (id, title) => {
    const { video } = await api('POST', '/api/videos/youtube', { url: `https://www.youtube.com/watch?v=${id}`, title });
    for (const [i, [fr, en]] of LINES.entries()) await api('POST', `/api/videos/${video.id}/loops`, { a: 4 + i * 20, b: 20 + i * 20, fr, en });
    return video;
  };
  const video = await add('abcdefghijk', 'Une belle journée');
  const other = await add('abcdefghijl', 'Un autre jour');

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

  // ---- ReadyServer answers without being chosen; the panel moves to its window ----
  await page.goto(`${base}/#/watch/${video.id}`);
  await play(1);
  await page.click(explain);
  await page.waitForSelector('.explain-panel:has-text("Asking ReadyServer")');
  await page.waitForSelector('.explanation:has-text("Meaning of Je prends")');
  await page.locator('.explain-panel').scrollIntoViewIfNeeded();
  await shot(page, 'under-the-video');
  let [win] = await Promise.all([ctx.waitForEvent('page'), page.click('button:has-text("Own window")')]);
  win.setDefaultTimeout(10_000);
  await win.waitForSelector('.explanation:has-text("Meaning of Je prends")');
  await win.waitForSelector('.line-fr:has-text("Je prends mon sac.")');
  assert.equal(await page.locator('.explain-panel').count(), 0, 'it is in one place only');
  await shot(win, 'own-window');
  await shot(page, 'video-beside-window');

  // ---- it goes along with the loops, and Explain asks there ----
  await play(2);
  await win.waitForSelector('.explain-panel:has-text("No explanation is saved")');
  await page.click(explain);
  await win.waitForSelector('.explanation:has-text("Meaning of Tu viens")');
  await play(1);
  await win.waitForSelector('.explanation:has-text("Meaning of Je prends")');
  await page.click(explain);
  assert.equal(await win.locator('.explanation').count(), 1, 'pressing it again does not empty the window');

  // ---- edit and delete work in the window ----
  await win.click('button:has-text("Edit")');
  await win.fill('textarea', 'My own words.');
  await win.click('button:has-text("Save")');
  await win.waitForSelector('.toast:has-text("Explanation saved")');
  await win.waitForSelector('.explanation:has-text("My own words")');
  await win.click('button:has-text("Delete")');
  await win.click('.explain-panel .btn.danger');
  await win.waitForSelector('.explain-panel:has-text("No explanation is saved")');

  // ---- ReadyServer can't answer: the Google window is the backup, also from here ----
  up = false;
  await page.click(explain);
  await win.waitForSelector('.explain-panel .notice.warn');
  const [google] = await Promise.all([ctx.waitForEvent('page'), win.click('button:has-text("Ask in a Google window")')]);
  assert.ok(google.url().startsWith('https://www.google.com/search') || (await google.waitForURL('https://www.google.com/**')) === undefined);
  await google.close();
  await win.waitForSelector('textarea');
  await win.click('button:has-text("Cancel")');
  up = true;

  // ---- another video, a reload of either page, a link ----
  await page.goto(`${base}/#/watch/${other.id}`);
  await win.waitForSelector('.explain-panel:has-text("Play a loop")');
  await play(3);
  await page.click(explain);
  await win.waitForSelector('.explanation:has-text("Meaning of On y va")');
  await page.reload();
  await win.waitForSelector('.explain-panel:has-text("Play a loop")');
  await play(3);
  await win.waitForSelector('.explanation:has-text("Meaning of On y va")');
  await win.reload();
  await win.waitForSelector('.explanation:has-text("Meaning of On y va")');
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => localStorage.getItem('owntube:explainWindow')), 'true', 'a reload is not a close');

  // ---- while you guess, the window must not tell the answer ----
  await page.click('.pick-btn[aria-label^="Part of the loop"]');
  await page.click('.pick-list:visible button >> nth=1');
  await win.waitForSelector('.explain-panel:has-text("Hidden while you guess")');
  assert.ok(!(await win.textContent('body')).includes('On y va'));
  await shot(win, 'guessing');
  await page.click('.pick-btn[aria-label^="Part of the loop"]');
  await page.click('.pick-list:visible button >> nth=0');

  // ---- closed by you: back under the video, and it stays there ----
  await win.close();
  await page.waitForSelector('.explain-panel');
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => localStorage.getItem('owntube:explainWindow')), 'false');
  await page.reload();

  // ---- remembered: the next day Explain opens the window by itself ----
  await play(3);
  await page.click(explain);
  [win] = await Promise.all([ctx.waitForEvent('page'), page.click('button:has-text("Own window")')]);
  await win.waitForSelector('.explanation');
  const gone = win.waitForEvent('close');
  await page.close({ runBeforeUnload: false });
  await gone; // it closes with Owntube
  const again = await ctx.newPage();
  await again.goto(`${base}/#/watch/${other.id}`);
  await again.click('.loops li:nth-child(3) .loop-play');
  await again.waitForSelector('.line-fr:has-text("On y va"), .half-panel:visible');
  [win] = await Promise.all([ctx.waitForEvent('page'), again.click(explain)]);
  await win.waitForSelector('.explanation:has-text("Meaning of On y va")');

  // ---- and back with the button ----
  await win.click('button:has-text("Back under the video")');
  await again.waitForSelector('.explain-panel .explanation');
  assert.ok(win.isClosed() || (await win.waitForEvent('close')));

  assert.deepEqual(errors, []);
  console.log('ok');
  await browser.close();
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
