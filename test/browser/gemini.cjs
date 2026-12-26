// Browser check of explanations with a Gemini key: the 💡 button and "Explain all
// loops" on the watch page, the 💡 Explanations page, and the phone app. Google's
// server and YouTube's player are stand-ins. Not part of `npm test`:
//   node test/browser/gemini.cjs [screenshot-folder]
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

const LINES = [['Il fait beau aujourd’hui.', 'The weather is nice today.'], ['Je prends mon sac.', 'I take my bag.'], ['Tu viens avec moi ?', 'Are you coming with me?'], ['On y va.', 'Let’s go.']];
// Bullets as Gemini writes them: "*   " with four spaces for the point below.
const answer = (fr) => `**Full Translation:** Meaning of ${fr}

**Word-by-Word Breakdown:**
*   **Je** *(zhuh)*: I
    *   The person who speaks.
*   **prends** *(prahn)*: take, from **prendre**

---
**How to Use It:**
- **Je prends un café.** *(zhuh prahn uhn kah-fay)*: I am having a coffee.
- **Je prends trois et j’ajoute deux.** : I take three and add two.`;

(async () => {
  const shots = process.argv[2];
  if (shots) await fs.mkdir(shots, { recursive: true });
  let mode = 'good';
  const asked = [];
  const google = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const send = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    if (req.method === 'GET') return send(200, {});
    const fr = /^French: (.*)/.exec(JSON.parse(raw).contents[0].parts[0].text)[1];
    asked.push(fr);
    await new Promise((r) => { setTimeout(r, 500); });
    if (mode === 'day') return send(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota', details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } });
    return send(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: answer(fr) }] } }] });
  });
  const listen = (s) => new Promise((res) => { const x = s.listen(0, '127.0.0.1', () => res(x)); });
  const at = (s) => `http://127.0.0.1:${s.address().port}`;
  await listen(google);
  const { createApp } = await import('../../server.js');
  const { createPhoneServer } = await import('../../phone/server.mjs');
  const quiet = { log() {}, warn() {}, error() {} };
  const make = async (gemini) => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-gemini-'));
    const { app } = await createApp({ dataDir, verifyLinks: false, log: quiet, gemini, explainPace: { pause: [0.5, 0.5] } });
    const base = at(await listen(app));
    const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
    const cookie = r.headers.get('set-cookie').split(';')[0];
    const api = async (method, url, body) => (await fetch(base + url, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
    return { base, cookie, api };
  };
  const own = await make({ apiKey: 'AIzaTestKey_0123456789-abcdefghijkl', model: 'gemini-3.8-flash', baseUrl: `${at(google)}/v1beta` });
  const { video } = await own.api('POST', '/api/videos/youtube', { url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Une belle journée' });
  for (const [i, [fr, en]] of LINES.entries()) await own.api('POST', `/api/videos/${video.id}/loops`, { a: 4 + i * 6, b: 8 + i * 6, fr, en });

  await own.api('PUT', '/api/admin/explain/engine', { engine: 'gemini' });

  const browser = await chromium.launch();
  const errors = [];
  const open = async (to, cookie, options) => {
    const ctx = await browser.newContext({ colorScheme: 'dark', deviceScaleFactor: 2, ...options });
    await ctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: to }]);
    await ctx.route(/^https:\/\//, (rt) => (rt.request().url() === 'https://www.youtube.com/iframe_api' ? rt.fulfill({ contentType: 'application/javascript', body: STUB }) : rt.abort()));
    const page = await ctx.newPage();
    page.setDefaultTimeout(15_000);
    page.on('pageerror', (e) => errors.push(e.message));
    return page;
  };
  const shot = async (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });

  // ---- one line on the watch page ----
  const page = await open(own.base, own.cookie, { viewport: { width: 1300, height: 900 } });
  await page.goto(`${own.base}/#/watch/${video.id}`);
  await page.click('.loops li:nth-child(2) .loop-play');
  await page.waitForSelector('.line-fr:has-text("Je prends")');
  await page.click('.explain-btn:visible');
  await page.waitForSelector('.explain-panel:has-text("Asking Gemini")');
  await page.waitForSelector('.explanation li li:has-text("The person who speaks")');
  await page.waitForSelector('.explain-btn:visible:has-text("✓")');
  assert.ok(!(await page.textContent('.explanation')).includes('*'), 'no Markdown signs are left');
  assert.equal(page.context().pages().length, 1, 'no Google window');
  await page.locator('.explain-panel').scrollIntoViewIfNeeded();
  await shot(page, 'one-line');

  // ---- the day's limit: said so, with other ways ----
  mode = 'day';
  await page.click('.loops li:nth-child(3) .loop-play');
  await page.waitForSelector('.line-fr:has-text("Tu viens")');
  await page.click('.explain-btn:visible');
  await page.waitForSelector('.explain-panel .notice:has-text("limit of the Gemini key")');
  await page.waitForSelector('.explain-panel button:has-text("Ask in a Google window")');
  await shot(page, 'day-limit');

  // ---- all loops: waits for the next day, then goes on ----
  await page.click('.loops li:nth-child(2) .loop-play');
  await page.waitForSelector('.explain-panel .explanation');
  await page.click('.explain-panel button:has-text("Explain all loops")');
  await page.waitForSelector('.toast:has-text("3 lines added")');
  await page.goto(`${own.base}/#/explanations`);
  await page.waitForSelector('.explain-run h2:has-text("Waiting for Google")');
  await page.waitForSelector('.explain-run .notice:has-text("It goes on by itself")');
  await shot(page, 'run-waiting');
  mode = 'good';
  await page.click('.explain-run button:has-text("Try now")');
  await page.waitForSelector('.explain-run h2:has-text("Finished")', { timeout: 20_000 });
  await page.waitForSelector('.subs-row:has-text("all 4 lines explained")');
  await page.click('button:has-text("Check the key")');
  await page.waitForSelector('.toast:has-text("The key works")');
  assert.equal(asked.filter((x) => x === LINES[1][0]).length, 1, 'a saved line is not asked again');
  await shot(page, 'page-with-key');

  // ---- the phone app ----
  await own.api('DELETE', `/api/admin/explain/videos/${video.id}/loops/${(await own.api('GET', '/api/library')).videos[0].loops[0].id}`);
  const phoneBase = at(await listen(createPhoneServer({ owntubeUrl: own.base, log: quiet })));
  const phone = await open(phoneBase, own.cookie, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
  await phone.goto(`${phoneBase}/#/v/${video.id}`);
  await phone.click('.loop-rows li:nth-child(1) .loop');
  await phone.click('.captions a:has-text("Explain")');
  await phone.waitForSelector('dialog:has-text("Asking Gemini")');
  await phone.waitForSelector('dialog .explanation li li:has-text("The person who speaks")');
  await phone.waitForTimeout(300);
  await shot(phone, 'phone');
  await phone.click('dialog button:has-text("Close")');
  await phone.waitForSelector('.captions a:has-text("Explain ✓")');
  assert.equal(phone.context().pages().length, 1);

  // ---- without a key: the steps ----
  const none = await make({});
  const bare = await open(none.base, none.cookie, { viewport: { width: 1300, height: 900 } });
  await bare.goto(`${none.base}/#/explanations`);
  await bare.waitForSelector('.panel:has-text("No key is set") li:has-text("Create API key")');
  await shot(bare, 'page-without-key');

  assert.deepEqual(errors, []);
  console.log('ok');
  await browser.close();
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
