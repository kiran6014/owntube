// Browser check of the vocabulary: words picked from an explanation (under the
// video, in its own window, in the phone app), categories, the test, and the link
// back to the video. Not part of `npm test`:
//   node test/browser/vocab.cjs [screenshot-folder]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium, devices } = require('playwright');

const STUB = `
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = opts.playerVars.start || 0, st = 1; const f = document.createElement('iframe'); f.srcdoc = '<body style="margin:0;height:100vh;background:linear-gradient(135deg,#234,#465)">'; el.replaceWith(f);
  const set = (s) => { if (s !== st) { st = s; opts.events.onStateChange({ data: s }); } };
  setInterval(() => { if (st === 1) t = Math.min(120, t + 0.05); }, 50);
  Object.assign(this, { getCurrentTime: () => t, getDuration: () => 120, seekTo: (x) => { t = x; }, playVideo: () => set(1), pauseVideo: () => set(2), getPlayerState: () => st,
    setPlaybackRate() {}, getPlaybackRate: () => 1, getAvailablePlaybackRates: () => [1], mute() {}, unMute() {}, isMuted: () => false, setVolume() {}, getVolume: () => 100,
    loadModule() {}, unloadModule() {}, setOption() {}, destroy() { f.remove(); } });
  window.__time = () => t; setTimeout(() => opts.events.onReady(), 50);
} };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 20);`;
const TEXT = `**Full Translation:** but my car stalls at the window.

**Word-by-Word Breakdown:**
- **mais** *(meh)* — "but" — A basic connecting word used to show contrast.
- **ma** *(mah)* — "my" — Since voiture is feminine, we use ma.
- **voiture** *(vwah-toor)* — "car" — A feminine noun. The oi makes a "wah" sound.
- **cale** *(kahl)* — "stalls" — From the action word caler (to stall).
- **fenêtre** *(fuh-neh-truh)* — "window" — A feminine noun.

**How to Use It:**
- **Mais ma voiture démarre.** — But my car starts. (Swapped cale for démarre [starts].)`;
const quiet = { log() {}, warn() {}, error() {} };

(async () => {
  const shots = process.argv[2];
  if (shots) await fs.mkdir(shots, { recursive: true });
  const listen = (s) => new Promise((res) => { const x = s.listen(0, '127.0.0.1', () => res(`http://127.0.0.1:${x.address().port}`)); });
  const { createApp } = await import('../../server.js');
  const { createPhoneServer } = await import('../../phone/server.mjs');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-vocab-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: quiet });
  const base = await listen(app);
  const phoneBase = await listen(createPhoneServer({ owntubeUrl: base, log: quiet }));
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const api = async (method, url, body) => (await fetch(base + url, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
  const { video } = await api('POST', '/api/videos/youtube', { url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'En voiture' });
  const loops = [];
  for (const [i, [fr, en]] of [['Je conduis.', 'I drive.'], ['mais ma voiture cale à la fenêtre.', 'but my car stalls at the window.']].entries()) loops.push((await api('POST', `/api/videos/${video.id}/loops`, { a: 5 + i * 40, b: 30 + i * 40, fr, en })).loop);
  await api('PUT', `/api/admin/explain/videos/${video.id}/loops/${loops[1].id}`, { text: TEXT, by: 'google' });

  const browser = await chromium.launch();
  const errors = [];
  const context = async (options, url) => {
    const ctx = await browser.newContext({ colorScheme: 'dark', ...options });
    ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(8000); });
    await ctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url }]);
    await ctx.route(/^https:\/\//, (rt) => (rt.request().url().includes('iframe_api') ? rt.fulfill({ contentType: 'application/javascript', body: STUB }) : rt.abort()));
    return ctx;
  };
  const ctx = await context({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: 2 }, base);
  const page = await ctx.newPage();
  const shot = async (p, name) => {
    const wide = await p.evaluate(() => (document.documentElement.scrollWidth <= innerWidth ? [] : [...document.querySelectorAll('body *')].filter((e) => !e.closest('.sidebar') && e.getBoundingClientRect().right > innerWidth + 1).map((e) => `${e.tagName}.${e.className}`).concat(`page ${document.documentElement.scrollWidth}`).slice(0, 12)));
    assert.deepEqual(wide, [], `${name}: no sideways scroll`);
    if (shots) await p.screenshot({ path: path.join(shots, `${name}.png`) });
  };
  const values = (p) => p.evaluate(() => ['French', 'English', 'Pronunciation', 'Sentence in French'].map((l) => document.querySelector(`.vocab-dialog [aria-label="${l}"]`).value));

  // ---- under the video ----
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.click('.loops li:nth-child(2) .loop-play');
  await page.click('.explain-btn:visible');
  await page.waitForSelector('.explanation');
  await page.dblclick('.explanation strong:text-is("voiture")');
  await page.waitForSelector('.vocab-pick:has-text("Add “voiture”")');
  await page.locator('.vocab-pick').scrollIntoViewIfNeeded();
  await shot(page, 'select-word');
  await page.click('.vocab-pick');
  await page.waitForSelector('.vocab-dialog[open]');
  assert.deepEqual(await values(page), ['la voiture', 'car', 'lah vwah-toor', 'mais ma voiture cale à la fenêtre.']);
  await page.fill('[aria-label="New category"]', 'Driving');
  await page.press('[aria-label="New category"]', 'Enter');
  await page.waitForSelector('.vocab-dialog .chip[aria-pressed="true"]:has-text("Driving")');
  await shot(page, 'add-word');
  await page.click('.vocab-dialog button[type=submit]');
  await page.waitForSelector('.vocab-bar:has-text("“la voiture” is in your vocabulary")');
  await page.dblclick('.explanation strong:text-is("voiture")');
  await page.click('.vocab-pick');
  await page.click('.vocab-dialog button[type=submit]');
  await page.waitForSelector('.vocab-dialog .error:has-text("already in your vocabulary")');
  await page.click('.vocab-dialog button:has-text("Cancel")');

  // ---- in its own window ----
  const [win] = await Promise.all([ctx.waitForEvent('page'), page.click('button:has-text("Own window")')]);
  await win.waitForSelector('.explanation');
  await win.dblclick('.explanation strong:text-is("fenêtre")');
  await win.click('.vocab-pick');
  await win.waitForSelector('.vocab-dialog[open]');
  assert.equal(await page.locator('.vocab-dialog').count(), 0, 'the form opens where you clicked');
  assert.deepEqual((await values(win)).slice(0, 3), ['la fenêtre', 'window', 'lah fuh-neh-truh']);
  await shot(win, 'own-window');
  await win.click('.vocab-dialog button[type=submit]');
  await win.waitForSelector('.vocab-bar:has-text("“la fenêtre” is in your vocabulary")');
  await win.close();

  // ---- by hand: a noun needs its article ----
  await page.goto(`${base}/#/vocabulary`);
  await page.waitForSelector('.vocab-count');
  await page.click('button:has-text("Add a word")');
  await page.fill('.vocab-dialog [aria-label="French"]', 'pain');
  await page.fill('.vocab-dialog [aria-label="English"]', 'bread');
  await page.click('.vocab-dialog button[type=submit]');
  await page.waitForSelector('.vocab-dialog .error:has-text("Choose its article")');
  await page.click('.vocab-articles .chip:text-is("le")');
  await page.click('.vocab-dialog .chip:has-text("Driving")');
  await page.fill('[aria-label="New category"]', 'Food'); // not pressed Add: saved all the same
  await page.click('.vocab-dialog button[type=submit]');
  await page.waitForSelector('.vocab-word:has-text("le pain")');
  assert.match(await page.textContent('.vocab-count'), /0 to repeat · 3 new · 6 questions/);
  await page.click('.vocab-word:has-text("la voiture") .vocab-eye');
  await page.waitForSelector('.vocab-word .vocab-say:visible:has-text("(lah vwah-toor)")');
  await shot(page, 'words');
  await page.click('.vocab-words .chip:has-text("Driving (2)")');
  assert.equal(await page.locator('.vocab-word').count(), 2);
  await page.click('.vocab-words .chip:has-text("All (3)")');

  // ---- the test ----
  const right = { 'la voiture': 'car', 'la fenêtre': 'window', 'le pain': 'bread' };
  await page.click('button:has-text("Start the test")');
  for (let i = 0; i < 6; i += 1) {
    const asked = await page.textContent('.vocab-ask');
    const french = Object.keys(right).find((k) => right[k] === asked);
    assert.equal(Boolean(french), i >= 3, 'French → English first');
    assert.equal(await page.locator('.vocab-run .vocab-say:visible').count(), 0, 'the pronunciation is hidden at first');
    if (!french) {
      if (i === 0) await shot(page, 'test-question');
      await page.fill('.vocab-run input', right[asked]);
    } else await page.fill('.vocab-run input', { 'la fenêtre': 'la fenetre', 'la voiture': 'voiture', 'le pain': 'le pain' }[french]);
    await page.press('.vocab-run input', 'Enter');
    const verdict = await page.textContent('.vocab-run h3');
    if (french === 'la fenêtre') {
      assert.match(verdict, /look at the accents/);
      assert.deepEqual(await page.locator('.vocab-accent').allTextContents(), ['ê', 'e']);
      await page.waitForSelector('.vocab-run .vocab-say:visible');
      await shot(page, 'test-accent');
    } else if (french === 'la voiture') {
      assert.match(verdict, /Not yet/);
      await page.waitForSelector('.notice:has-text("article is part of the word")');
      await shot(page, 'test-article');
      await page.click('button:has-text("I was right")');
      assert.match(await page.textContent('.vocab-run h3'), /✓ Right/);
      await page.click('button:has-text("Count it as missed")');
    } else assert.equal(verdict, '✓ Right');
    // A library refresh in the middle leaves the test alone.
    if (i === 2) await page.evaluate(() => import('/js/state.js').then((s) => s.refresh()));
    await page.click('button:has-text("Next →")');
  }
  assert.match(await page.textContent('.vocab-card'), /Once more/);
  await page.fill('.vocab-run input', 'la voiture');
  await page.press('.vocab-run input', 'Enter');
  await page.keyboard.press('Enter');
  await page.waitForSelector('h1:has-text("5 of 6 right")');
  const { words } = await api('GET', '/api/admin/vocab');
  assert.deepEqual(words.map((w) => [w.fr, w.sides.fr.level, w.sides.en.level]), [['la voiture', 1, 1], ['la fenêtre', 1, 1], ['le pain', 1, 1]]);
  await page.click('button:has-text("Back to my words")');
  await page.waitForSelector('.vocab-today:has-text("Nothing to ask today. Next: 3 words tomorrow.")');
  await shot(page, 'nothing-due');

  // ---- practice changes nothing; the link opens the loop ----
  await page.click('button:has-text("Practise 3 words")');
  await page.press('.vocab-run input', 'Enter');
  await page.click('button:has-text("← Stop")');
  await page.waitForSelector('.vocab-list');
  assert.deepEqual((await api('GET', '/api/admin/vocab')).words, words);
  await page.click('.vocab-word:has-text("la voiture") a:has-text("In the video")');
  await page.waitForSelector('.line-fr:has-text("mais ma voiture cale")');
  await page.waitForFunction(() => window.__time() >= 45 && window.__time() < 70);
  // The same video is open already: the link jumps there again.
  await page.click('.loops li:nth-child(1) .loop-play');
  await page.goto(`${base}/#/vocabulary`);
  await page.click('.vocab-word:has-text("la voiture") a:has-text("In the video")');
  await page.waitForFunction(() => window.__time() >= 45 && window.__time() < 70);

  // ---- delete a category: the words stay ----
  await page.goto(`${base}/#/vocabulary`);
  await page.click('.vocab-words .chip:has-text("Food (1)")');
  await page.click('button:has-text("Delete category")');
  await page.click('#modal button.danger');
  await page.waitForFunction(() => document.querySelectorAll('.vocab-word').length === 3);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.reload();
  await page.waitForSelector('.vocab-word');
  await shot(page, 'website-narrow');

  // ---- TEF mode: a task of the day opens the page ----
  await page.setViewportSize({ width: 1300, height: 900 });
  const day = await page.evaluate(() => import('/js/tracking.js').then((m) => m.today()));
  await api('PUT', `/api/admin/tef?day=${day}`, { on: true });
  await page.goto(`${base}/#/tef`);
  await page.reload();
  await page.waitForSelector('.tef-tasks');
  // Started on a weekend, the first day has no words yet.
  if (![0, 6].includes(new Date(`${day}T12:00:00`).getDay())) {
    await page.click('.tef-task[data-task="vocab"] button:has-text("▶")');
    await page.click('.tef-dialog button:has-text("Start")');
    await page.waitForSelector('.vocab-today');
    await page.waitForSelector('.tef-bar:has-text("Your words")');
    await shot(page, 'tef-task');
    await page.click('.tef-bar button:has-text("Finish task")');
    await page.waitForSelector('.tef-task.done[data-task="vocab"]');
  }

  // ---- the phone app ----
  const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
  const phone = await (await context(iphone, phoneBase)).newPage();
  await phone.goto(`${phoneBase}/#/words`);
  await phone.waitForSelector('.vocab-word');
  await shot(phone, 'phone-words');
  await phone.click('.tabs a:has-text("Play")');
  await phone.goto(`${phoneBase}/#/v/${video.id}?loop=${loops[1].id}`);
  await phone.waitForSelector('.cap-fr:has-text("mais ma voiture cale")');
  await phone.click('.tool:has-text("Explain ✓")');
  await phone.waitForSelector('.sheet .explanation');
  await phone.dblclick('.explanation strong:text-is("cale")');
  await phone.waitForSelector('.vocab-pick:has-text("cale")');
  await shot(phone, 'phone-select');
  await phone.click('.vocab-pick');
  await phone.waitForSelector('.vocab-dialog[open]');
  assert.deepEqual((await values(phone)).slice(0, 3), ['cale', 'stalls', 'kahl']);
  await shot(phone, 'phone-add');
  await phone.click('.vocab-dialog button[type=submit]');
  await phone.waitForSelector('.vocab-bar:has-text("“cale” is in your vocabulary")');
  await phone.click('.sheet button:has-text("Close")');
  await phone.goto(`${phoneBase}/#/words`);
  await phone.click('button:has-text("Start the test")');
  await phone.waitForSelector('.vocab-ask');
  await shot(phone, 'phone-question');
  assert.equal(await phone.locator('.tabs').isVisible(), false);
  await phone.fill('.vocab-run input', 'stalls');
  await phone.click('button:has-text("✓ Check")');
  await phone.click('button:has-text("Next →")');
  await phone.fill('.vocab-run input', 'calé');
  await phone.click('button:has-text("✓ Check")');
  await phone.waitForSelector('h3:has-text("look at the accents")');
  await shot(phone, 'phone-answer');
  await phone.click('button:has-text("Next →")');
  await phone.waitForSelector('h1:has-text("2 of 2 right")');

  assert.deepEqual(errors, []);
  await browser.close();
  console.log('vocabulary: all checks passed');
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
