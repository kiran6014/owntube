// Browser check of saved explanations with the real extension in Chromium: the
// 💡 button, several lines in one Google conversation, comparing the answers of
// two engines, the paste box, and a run over a video. Google is a stand-in with the
// structure its AI Mode page had on 2026-12-26 (the question repeated above the
// answer, hidden buttons and tooltips inside it, an answer that grows, the next
// questions below it, and a hidden copy of what is typed in the box).
// Not part of `npm test` (needs Playwright), about a minute and a half:
//   node test/browser/explanations.cjs [screenshot-folder]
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

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** The stand-in for Google AI Mode. */
function googlePage(q, { broken } = {}) {
  const fr = /French: (.*)/.exec(q)[1];
  const parts = broken
    ? ['<div class="n">Something else entirely.</div>']
    : [
        `<div class="n"><strong><span style="display:none"></span><span>Full Translation:</span></strong> Meaning of ${esc(fr)}</div><div class="n"><strong>Word-by-Word Breakdown:</strong></div>`,
        '<ul><li><span><strong>Il</strong> <em>(eel)</em> — "It": the subject.</span></li><li><span><strong>fait</strong> <em>(fay)</em> — "makes"</span><ul><li><span>From <em>faire</em>.</span></li></ul></li></ul>',
        '<div class="n"><strong>How to Use It:</strong></div><ul><li><span><strong>Il fait froid.</strong> <em>(eel fay frwah)</em> — It is cold.</span></li></ul>',
        '<div><div class="n">Send over your <strong>next French sentence or subtitle</strong> whenever you\'re ready!</div></div><div><div>Sponsored</div><div><h4>Learn French fast</h4><ul><li>An advert</li></ul></div></div><div>AI can make mistakes, so double-check responses.</div><div><div role="status"><span style="display:none">Copied to clipboard</span></div><button>Copy</button><div style="display:none">Good response</div><div role="button">More</div></div>',
      ];
  return `<!doctype html><title>${esc(q.slice(0, 60))}</title><h1>AI Mode</h1>
<div><div><span>${esc(q).replace(/\n/g, '<br>')}</span></div>
<h3>AI Mode reply for ${esc(q)}</h3><div class="p"><div data-container-id="main-col"><div style="display:contents" id="a"></div></div></div></div><div aria-live="polite" id="live"></div>
<div id="more"></div><div id="copy" aria-hidden="true"></div><textarea placeholder="Ask anything" style="position:fixed;bottom:0"></textarea>
<script>const box = document.querySelector('textarea'), copy = document.getElementById('copy');
box.addEventListener('input', () => { copy.textContent = box.value; });
box.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !copy.textContent) return;
  e.preventDefault();
  const q = box.value; box.value = ''; copy.textContent = '';
  const fr = (/French: (.*)/.exec(q) || [])[1], turn = document.createElement('div');
  const ask = document.createElement('div'); ask.textContent = q;
  const reply = document.createElement('h3'); reply.textContent = 'AI Mode reply for ' + q;
  const a = document.createElement('div'); turn.append(ask, reply, a); document.getElementById('more').append(turn);
  const rows = fr ? ['<p><strong>Full Translation:</strong> Follow-up on ' + fr + '</p>', '<p><strong>Word-by-Word Breakdown:</strong></p><ul><li>One</li></ul>', '<p><strong>How to Use It:</strong></p><ul><li>Example</li></ul>', '<p>Send over your next subtitle!</p>'] : ['<p>Just a chat.</p>'];
  let k = 0; const t = setInterval(() => { if (k < rows.length) a.insertAdjacentHTML('beforeend', rows[k++]); else clearInterval(t); }, 700);
});
const parts = ${JSON.stringify(parts).replace(/<\//g, '<\\/')}; let i = 0;
const t = setInterval(() => { if (i < parts.length) document.getElementById('a').insertAdjacentHTML('beforeend', parts[i++]); else { clearInterval(t); document.getElementById('live').textContent = 'AI Mode response is ready'; } }, 700);</script>`;
}

const until = async (what, fn, ms = 60_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 250));
  }
};

(async () => {
  const shots = process.argv[2];
  const { createApp } = await import('../../server.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-expl-'));
  let readyDown = false;
  const ready = http.createServer(async (req, res) => {
    if (req.method === 'GET') return res.end(JSON.stringify({ data: [{ id: 'qwen3.6-27b' }] }));
    for await (const c of req) void c;
    await new Promise((r2) => { setTimeout(r2, 700); });
    if (readyDown) return res.writeHead(503).end('{}');
    return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: '**Full Translation:** From the server.\n**Word-by-Word Breakdown:**\n- **À** *(ah)*: until\n- **demain** *(duh-man)*: tomorrow' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise((res) => { ready.listen(0, '127.0.0.1', res); });
  const own = await createApp({ dataDir, verifyLinks: false, readyServer: { baseUrl: `http://127.0.0.1:${ready.address().port}/v1`, retryMs: 50 }, log: { log() {} }, explainTimes: { answer: 25, pause: [1, 2] } });
  const server = await new Promise((res) => { const s = own.app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const api = async (method, url, body) => (await fetch(base + url, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
  const { video } = await api('POST', '/api/videos/youtube', { url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Une belle journée' });
  const LINES = [['Il fait beau aujourd’hui.', 'The weather is nice today.'], ['Je prends mon sac.', 'I take my bag.'], ['Tu viens avec moi ?', 'Are you coming with me?'], ['On y va.', 'Let’s go.'], ['À demain !', 'See you tomorrow!']];
  const loops = [];
  for (const [i, [fr, en]] of LINES.entries()) loops.push((await api('POST', `/api/videos/${video.id}/loops`, { a: 4 + i * 6, b: 8 + i * 6, fr, en })).loop);

  // Chrome's question for google.com can't be answered by a script, so this copy
  // of the extension has the permission from the start.
  const ext = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-ext-'));
  await fs.cp(path.join(__dirname, '..', '..', 'extension'), ext, { recursive: true });
  const manifest = JSON.parse(await fs.readFile(path.join(ext, 'manifest.json'), 'utf8'));
  manifest.host_permissions = manifest.optional_host_permissions.filter((x) => x.includes('google'));
  delete manifest.optional_host_permissions;
  await fs.writeFile(path.join(ext, 'manifest.json'), JSON.stringify(manifest));
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-profile-'));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`], viewport: { width: 1300, height: 900 }, colorScheme: 'dark' });
  const errors = [];
  ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
  await ctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: base }]);
  await ctx.route('https://www.youtube.com/iframe_api', (rt) => rt.fulfill({ contentType: 'application/javascript', body: STUB }));
  const asked = []; // the French lines, with when
  let trouble = {}; // French line → 'broken' or 'sorry'
  await ctx.route('https://www.google.com/**', (rt) => {
    const url = new URL(rt.request().url());
    const html = (body) => rt.fulfill({ contentType: 'text/html; charset=utf-8', headers: { 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups' }, body });
    if (url.pathname.startsWith('/sorry/')) return html('<form id="captcha-form"></form>Our systems have detected unusual traffic');
    if (url.pathname !== '/search') return rt.fulfill({ status: 204 });
    const q = url.searchParams.get('q');
    const fr = /French: (.*)/.exec(q)[1];
    asked.push({ fr, at: Date.now() });
    if (trouble[fr] === 'sorry') return html('<script>location.replace("/sorry/index?continue=x")</script>');
    return html(googlePage(q, { broken: trouble[fr] === 'broken' }));
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15_000);
  const shot = async (name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });
  const googles = () => ctx.pages().filter((p) => p.url().startsWith('https://www.google.com'));
  const saved = async () => (await api('GET', `/api/admin/explain/videos/${video.id}`)).texts;

  // ---- without the extension: Google opens, and the answer is pasted ----
  await api('PUT', '/api/admin/explain/engine', { engine: 'google' });
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.click('.loops li:nth-child(2) .loop-play');
  await page.waitForSelector('.line-fr:has-text("Je prends")');
  const [g] = await Promise.all([ctx.waitForEvent('page'), page.click('.explain-btn:visible')]);
  await g.waitForLoadState();
  await g.close();
  await page.fill('.explain-edit textarea', 'Full Translation: I take my bag.\n- Je = I\n<img src=x onerror=alert(1)>');
  await page.click('.explain-edit button:has-text("Save")');
  await page.waitForSelector('.explanation li:has-text("Je = I")');
  assert.equal(await page.locator('.explanation img').count(), 0, 'pasted text is only text');
  await page.waitForSelector('.explain-btn:visible:has-text("✓")');

  // ---- edit, then delete ----
  await page.click('.explain-panel button:has-text("Edit")');
  await page.fill('.explain-edit textarea', 'I take my bag, corrected.');
  await page.click('.explain-edit button:has-text("Save")');
  await page.waitForSelector('.explanation:has-text("corrected")');
  await page.click('.explain-panel button:has-text("Delete")');
  await page.click('.explain-panel .btn.danger');
  await page.waitForSelector('.explain-panel', { state: 'hidden' });
  assert.deepEqual(await saved(), {});
  console.log('paste, edit, delete: ok');

  // ---- connect the extension on its settings page ----
  await page.goto(`${base}/#/explanations`);
  await page.click('button:has-text("Make a token")');
  const token = await page.inputValue('#modal input');
  await page.click('#modal button:has-text("Done")');
  const worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const options = await ctx.newPage();
  await options.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
  // Left in the child's box by 1.5.0: it is moved when the page opens.
  await worker.evaluate((o) => chrome.storage.local.set(o), { serverUrl: base, token });
  await options.reload();
  await options.waitForSelector('#explain-result:has-text("in the wrong box")');
  assert.equal(await options.inputValue('#explain-token'), token);
  assert.deepEqual(await worker.evaluate(() => chrome.storage.local.get(['serverUrl', 'token'])), {});
  // Pasted in the child's box: connected all the same.
  await options.fill('#explain-server', '');
  await options.fill('#explain-token', '');
  await options.fill('#server', base);
  await options.fill('#token', token);
  await options.click('#form button[type="submit"]');
  await options.waitForSelector('#explain-result.ok', { timeout: 8000 }).catch(async () => { throw new Error(`settings page: ${await options.textContent('#explain-result')}`); });
  if (shots) await options.screenshot({ path: path.join(shots, 'extension-settings.png'), fullPage: true });
  await options.close();
  await page.waitForSelector('text=✓ Connected (extension');

  // ---- 💡 one line: read, saved on the loop, and the window stays open ----
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.click('.loops li:nth-child(1) .loop-play');
  await page.waitForSelector('.line-fr:has-text("Il fait beau")');
  const here = page.url();
  await page.click('.explain-btn:visible');
  await page.waitForSelector('.explain-panel:has-text("Asked in the Google window")');
  await page.waitForSelector('.explanation strong:has-text("Full Translation:")', { timeout: 30_000 });
  assert.equal(googles().length, 1);
  assert.equal(page.url(), here, 'the address is as before');
  assert.equal((await saved())[loops[0].id].text, [
    '**Full Translation:** Meaning of Il fait beau aujourd’hui.',
    '**Word-by-Word Breakdown:**',
    '- **Il** *(eel)* — "It": the subject.',
    '- **fait** *(fay)* — "makes"',
    '  - From *faire*.',
    '**How to Use It:**',
    '- **Il fait froid.** *(eel fay frwah)* — It is cold.',
  ].join('\n'), 'the whole answer, without buttons, adverts and Google’s closing line');
  await page.locator('.explain-panel').scrollIntoViewIfNeeded();
  await shot('saved-explanation');
  // Next time: at once, without Google.
  await page.reload();
  await page.click('.loops li:nth-child(1) .loop-play');
  await page.waitForSelector('.explain-btn:visible:has-text("✓")');
  const before = asked.length;
  await page.click('.explain-btn:visible');
  await page.waitForSelector('.explanation li');
  assert.equal(asked.length, before);
  // The open panel goes along to a loop without one, and hides while guessing.
  await page.click('.loops li:nth-child(3) .loop-play');
  await page.waitForSelector('.explain-panel:has-text("No explanation is saved")');
  await page.click('.loops li:nth-child(1) .loop-play');
  await page.waitForSelector('.explanation li');
  await page.click('button.pick-btn[aria-label^="Part of the loop"]');
  await page.getByRole('menuitemradio', { name: 'First half: hear the French, guess the English', exact: true }).click();
  await page.waitForSelector('.explain-panel:has-text("Hidden while you guess")');
  assert.equal(await page.locator('.explanation').count(), 0);
  await page.click('button.pick-btn[aria-label^="Part of the loop"]');
  await page.getByRole('menuitemradio', { name: 'Whole loop', exact: true }).click();
  console.log('one line: ok');

  // ---- the next line: in the same conversation, you press Enter ----
  await page.reload();
  const chat = googles()[0];
  const next = async (n, text) => {
    await page.click(`.loops li:nth-child(${n}) .loop-play`);
    await page.waitForSelector(`.line-fr:has-text("${text}")`);
    await page.click('.explain-btn:visible');
    await until('the line is in the box', async () => (await chat.inputValue('textarea')).includes(`French: ${text}`));
  };
  const count = asked.length;
  await next(2, 'Je prends mon sac.');
  await page.waitForTimeout(8000);
  assert.equal((await saved())[loops[1].id], undefined, 'not sent yet: the answer above it is not taken for this one');
  await chat.press('textarea', 'Enter');
  await page.waitForSelector('.explanation:has-text("Follow-up on Je prends mon sac.")', { timeout: 30_000 });
  assert.equal((await saved())[loops[1].id].text, '**Full Translation:** Follow-up on Je prends mon sac.\n**Word-by-Word Breakdown:**\n- One\n**How to Use It:**\n- Example');
  // Your own question in between, and two lines right after each other: each gets its own answer.
  await chat.fill('textarea', 'What is a verb?');
  await chat.press('textarea', 'Enter');
  await next(3, 'Tu viens avec moi ?');
  await chat.press('textarea', 'Enter');
  await next(4, 'On y va.');
  await chat.press('textarea', 'Enter');
  await until('both are saved', async () => { const s = await saved(); return s[loops[2].id] && s[loops[3].id]; }, 40_000);
  assert.match((await saved())[loops[2].id].text, /Follow-up on Tu viens avec moi \?/);
  assert.match((await saved())[loops[3].id].text, /Follow-up on On y va\./);
  // The same line again: not the old answer.
  const old = (await saved())[loops[3].id].at;
  await page.waitForSelector('.explanation:has-text("On y va")');
  await page.click('.explain-panel button:has-text("Ask again")');
  await until('it is in the box', async () => (await chat.inputValue('textarea')).includes('On y va.'));
  await page.waitForTimeout(8000);
  assert.equal((await saved())[loops[3].id].at, old);
  assert.equal(asked.length, count, 'no new conversation');
  assert.equal(googles().length, 1, 'one window all the time');
  if (shots) await chat.screenshot({ path: path.join(shots, 'google-window.png') });
  // Closed: says so, and the next line opens a new one.
  await chat.close();
  await page.waitForSelector('.explain-panel .notice:has-text("window was closed")');
  await page.click('.loops li:nth-child(5) .loop-play');
  await page.waitForSelector('.line-fr:has-text("À demain")');
  await page.click('.explain-btn:visible');
  await page.waitForSelector('.explanation:has-text("Meaning of À demain !")', { timeout: 30_000 });
  assert.equal(googles().length, 1);
  await googles()[0].close();
  console.log('one conversation: ok');

  // ---- ReadyServer on the same line: compare, keep the best ----
  await page.selectOption('.explain-panel .explain-with select', 'readyserver');
  await page.click('.explain-panel button:has-text("Ask again")');
  await page.waitForSelector('.explain-panel:has-text("Asking ReadyServer")');
  await shot('asking-readyserver');
  await page.waitForSelector('.explanation:has-text("From the server")');
  await page.waitForSelector('.explain-versions .chip[aria-pressed="true"]:has-text("ReadyServer · 1 s")');
  await page.locator('.explain-panel').scrollIntoViewIfNeeded();
  await shot('compare');
  await page.click('.explain-versions .chip:has-text("Google window")');
  await page.waitForSelector('.explanation:has-text("Meaning of À demain !")');
  await page.click('.explain-versions button:has-text("Keep only this one")');
  await page.waitForSelector('.explain-by:has-text("From: Google window")');
  readyDown = true;
  await page.click('.explain-panel button:has-text("Ask again")');
  await page.waitForSelector('.explain-panel .notice:has-text("busy right now")');
  await shot('readyserver-busy');
  await page.goto(`${base}/#/explanations`);
  await page.waitForSelector('.explain-engine input[value="readyserver"]:checked');
  await page.click('button:has-text("Test the connection")');
  await page.waitForSelector('.toast:has-text("answers and has the model")');
  await shot('engines');
  await page.check('.explain-engine input[value="google"]');
  await page.waitForSelector('.toast:has-text("now asks: Google window")');
  for (const l of loops.slice(1)) await api('DELETE', `/api/admin/explain/videos/${video.id}/loops/${l.id}`);
  console.log('compare: ok');

  // ---- a run: one failure, then Google's check ----
  trouble = { 'Tu viens avec moi ?': 'broken', 'À demain !': 'sorry' };
  asked.length = 0;
  await page.goto(`${base}/#/explanations?video=${video.id}`);
  await page.reload();
  await page.waitForSelector('button:has-text("Explain 4 lines")');
  await shot('page-before');
  await page.click('button:has-text("Explain 4 lines")');
  await page.waitForSelector('.explain-run');
  await worker.evaluate(() => chrome.alarms.create('tick', { when: Date.now(), periodInMinutes: 1 })); // not a minute later
  await page.waitForSelector('.explain-run h2:has-text("Running")', { timeout: 70_000 });
  await until('the first line', async () => own.explanations.run().done === 1);
  await page.waitForSelector('.explain-run:has-text("1 of 4 lines saved")');
  await shot('running');
  assert.equal(googles().length, 1, 'one window for the whole run');
  await page.waitForSelector('.explain-run h2:has-text("It could not go on")', { timeout: 90_000 });
  assert.deepEqual(asked.map((x) => x.fr), LINES.slice(1).map(([fr]) => fr), 'each line once, in order');
  let run = own.explanations.run();
  assert.deepEqual([run.done, run.failed, run.left], [2, 1, 1]);
  await page.waitForSelector('.explain-failures:has-text("No answer in the usual format")');
  assert.match(googles()[0].url(), /\/sorry\//, 'the window stays open so you can see it');
  await shot('blocked');
  await page.waitForTimeout(3000);
  assert.equal(asked.length, 4, 'nothing more is asked');

  // ---- the next morning: go on, and try the failed one again ----
  trouble = {};
  await googles()[0].close();
  await page.click('.explain-run button:has-text("failed again")');
  await worker.evaluate(() => chrome.alarms.create('tick', { when: Date.now(), periodInMinutes: 1 }));
  await page.waitForSelector('.explain-run h2:has-text("Finished")', { timeout: 90_000 });
  run = own.explanations.run();
  assert.deepEqual([run.done, run.failed, run.left], [4, 0, 0]);
  assert.equal(Object.keys(await saved()).length, 5);
  for (const [i, l] of loops.entries()) assert.ok((await saved())[l.id].text.includes(`Meaning of ${LINES[i][0]}`), `line ${i + 1} has its own answer`);
  await until('the run’s window is closed', () => googles().length === 0);
  await page.waitForSelector('.subs-row:has-text("all 5 lines explained")');
  await shot('finished');
  console.log('run: ok');

  // ---- closing the window stops the run ----
  await api('DELETE', `/api/admin/explain/videos/${video.id}/loops/${loops[3].id}`);
  await api('POST', '/api/admin/explain/run', { videoIds: [video.id] });
  await worker.evaluate(() => chrome.alarms.create('tick', { when: Date.now(), periodInMinutes: 1 }));
  await (await until('the window', () => googles()[0], 70_000)).close();
  await until('stopped', () => own.explanations.run().state === 'stopped');
  assert.equal(own.explanations.run().left, 1);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.waitForSelector('.explain-run h2');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
  await shot('page-390');
  assert.deepEqual(errors, []);
  await ctx.close();
  server.close();
  for (const d of [dataDir, ext, profile]) await fs.rm(d, { recursive: true, force: true });
  console.log('explanations: all checks passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
