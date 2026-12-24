// Browser check of splitting a loop, the test eligible mark (🎓) and the test
// modes fill the gap, meaning and order, against a stand-in for YouTube's
// player. Not part of `npm test`:
//   node test/browser/loop-modes.cjs [folder for screenshots]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const STUB = `
window.__ytMuted = window.__ytMuted || false; window.__ytVol = 100;
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = 0, st = 1, rate = Number(sessionStorage.getItem('ytRate') || window.__startRate || 1); let shownRate = rate; window.__rate = () => rate; window.__setRate = (r) => { rate = r; shownRate = r; }; const dur = 600;
  const f = document.createElement('iframe'); el.replaceWith(f);
  const set = (s) => { if (s !== st) { st = s; opts.events.onStateChange && opts.events.onStateChange({ data: s }); } };
  setInterval(() => { if (st === 1) t = Math.min(dur, t + 0.05 * rate); }, 50);
  // isMuted() answers a moment late, like the real player.
  let shownMuted = window.__ytMuted;
  const setM = (m) => { window.__ytMuted = m; setTimeout(() => { shownMuted = m; }, 300); };
  Object.assign(this, {
    getCurrentTime: () => t, getDuration: () => dur, seekTo: (x) => { t = x; },
    playVideo: () => set(1), pauseVideo: () => set(2), getPlayerState: () => st,
    setPlaybackRate: (r) => { rate = r; sessionStorage.setItem('ytRate', r); setTimeout(() => { shownRate = r; }, 1500); }, getPlaybackRate: () => shownRate, getAvailablePlaybackRates: () => [0.25, 1],
    mute() { setM(true); }, unMute() { setM(false); }, isMuted: () => shownMuted,
    setVolume(v) { window.__ytVol = v; }, getVolume: () => window.__ytVol,
    loadModule() {}, unloadModule() {}, setOption() {}, destroy() { f.remove(); },
  });
  window.__p = this; setTimeout(() => opts.events.onReady(), 50);
} };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 20);`;

(async () => {
  const shots = process.argv[2];
  const { createApp } = await import('../../server.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-loopmodes-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  const server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const J = { cookie, 'Content-Type': 'application/json' };
  const add = async (id, title) => (await (await fetch(`${base}/api/videos/youtube`, { method: 'POST', headers: J, body: JSON.stringify({ url: `https://www.youtube.com/watch?v=${id}`, title }) })).json()).video;
  const video = await add('abcdefghijk', 'Une leçon de français');
  const empty = await add('bcdefghijkl', 'Sans texte');
  const api = async (method, url, body) => (await fetch(`${base}${url}`, { method, headers: J, body: body && JSON.stringify(body) })).json();
  const texts = [['Je suis là. Il fait beau.', 'I am here. The weather is nice.'], ['Elle aime le café.', 'She likes coffee.'], ['Nous allons à la plage.', 'We are going to the beach.'], ['Mon frère mange une pomme.', 'My brother is eating an apple.'], ['Le chat dort encore.', 'The cat is still asleep.']];
  for (const [i, [fr, en]] of texts.entries()) await api('POST', `/api/videos/${video.id}/loops`, { a: 5 + i * 2, b: 6.5 + i * 2, fr, en });
  await api('POST', `/api/videos/${empty.id}/loops`, { a: 1, b: 3, label: 'Sentence 1' });
  await api('PATCH', `/api/videos/${empty.id}`, { testEligible: true });
  const loopsNow = async () => (await api('GET', '/api/library')).videos.find((v) => v.id === video.id).loops;

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'dark' });
  await ctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: base }]);
  await ctx.route('https://www.youtube.com/iframe_api', (rt) => rt.fulfill({ contentType: 'application/javascript', body: STUB }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  const shot = (name) => (shots ? page.screenshot({ path: path.join(shots, `${name}.png`) }) : null);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // ---- split from the pen dialog, at the playhead ----
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.waitForSelector('.loop-item');
  await page.waitForFunction(() => window.__p?.getDuration());
  await page.waitForTimeout(600); // the page starts the video by itself
  await page.evaluate(() => { window.__p.pauseVideo(); window.__p.seekTo(5.7); });
  await page.click('button[aria-label="Edit loop 1"]');
  await shot('edit-loop');
  await page.click('dialog[open] button:has-text("Split into two")');
  await page.waitForSelector('dialog[open] h2:has-text("Split loop")');
  const values = await page.locator('dialog[open] input').evaluateAll((l) => l.map((x) => x.value));
  assert.deepEqual(values, ['0:05.7', 'Je suis là.', 'I am here.', 'Il fait beau.', 'The weather is nice.']);
  await shot('split-loop');
  await page.click('dialog[open] button:has-text("✂ Split")');
  await page.waitForFunction(() => document.querySelectorAll('.loop-item').length === 6);
  assert.deepEqual((await loopsNow()).slice(0, 2).map((l) => [l.a, l.b, l.fr, l.en]), [[5, 5.7, 'Je suis là.', 'I am here.'], [5.7, 6.5, 'Il fait beau.', 'The weather is nice.']]);
  // The playhead is elsewhere: the middle of the loop.
  await page.click('button[aria-label="Edit loop 6"]');
  await page.click('dialog[open] button:has-text("Split into two")');
  await page.waitForSelector('dialog[open] h2:has-text("Split loop")');
  assert.match(await page.inputValue('dialog[open] input >> nth=0'), /^0:13\.[78]$/);
  await page.click('dialog[open] button:has-text("Cancel")');

  // ---- mark as test eligible ----
  assert.equal(await page.isVisible('a:has-text("Test me")'), false);
  await page.click('button[aria-label^="Mark as test eligible"]');
  await page.waitForSelector('a:has-text("Test me")');
  await shot('eligible');
  await page.goto(`${base}/#/library`);
  await page.waitForSelector('.loops-badge:has-text("🎓"):visible');
  await page.goto(`${base}/#/test`);
  await page.waitForSelector('.test-setup');
  const source = 'select[aria-label="What to test"]';
  assert.equal(await page.locator('iframe').count(), 0, 'the mini player is closed for a test');
  assert.equal(await page.inputValue(source), 'eligible');
  assert.deepEqual(await page.locator(`${source} optgroup[label="Test eligible"] option`).evaluateAll((l) => l.map((o) => [o.textContent, o.disabled])), [['🎓 Une leçon de français (6 loops)', false], ['🎓 Sans texte (no subtitle text yet)', true]]);
  assert.match(await page.textContent('.warn-box'), /Not ready yet.*Sans texte/);
  await page.selectOption(source, video.id);
  await page.selectOption('select[aria-label="Length"]', 'all');
  await shot('test-setup');

  const run = async (mode) => {
    await page.selectOption('select[aria-label="Mode"]', mode);
    await page.click('button:has-text("Start the test")');
    await page.waitForSelector('.test-form');
    assert.equal(await page.isVisible('.test-cover'), true, 'picture hidden');
  };
  const again = async () => {
    await page.click('button:has-text("New test")');
    await page.waitForSelector('.test-setup');
    await page.selectOption(source, video.id);
    await page.selectOption('select[aria-label="Length"]', 'all');
  };
  const step = () => page.click('.test-result .btn.primary');

  // ---- fill the gap: first loop right, second wrong, stop ----
  await run('gap');
  const fr = (await loopsNow()).map((l) => l.fr);
  // What is missing: the words of the line that are not on the page.
  const fill = async (line) => {
    const pattern = await page.locator('.gap-line').evaluate((p) => [...p.childNodes].map((n) => (n.nodeType === 3 ? n.data.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '(.+?)')).join(''));
    const words = line.match(new RegExp(`^${pattern}$`)).slice(1);
    for (const [i, w] of words.entries()) await page.fill(`.gap >> nth=${i}`, w);
  };
  await shot('gap');
  await fill(fr[0]);
  await page.press('.gap >> nth=-1', 'Enter');
  assert.equal(await page.textContent('.test-result h3'), '100%');
  assert.equal(await page.isVisible('.test-cover'), false, 'picture shown after checking');
  await step();
  await page.fill('.gap >> nth=0', 'zzz');
  await page.click('button:has-text("Check")');
  assert.equal(await page.textContent('.test-result h3'), '0%');
  assert.match(await page.textContent('.test-result'), /comes back in a later test/);
  await shot('gap-checked');
  await page.click('button:has-text("Stop the test")');

  // ---- the missed one is due again, in this mode only ----
  await page.waitForSelector('.test-setup');
  await page.selectOption(source, video.id);
  await page.selectOption('select[aria-label="Length"]', 'all');
  const due = () => page.textContent('option[value="due"]');
  assert.match(await due(), /\(1\)/);
  await page.selectOption('select[aria-label="Mode"]', 'meaning');
  assert.match(await due(), /\(0\)/);
  await page.selectOption('select[aria-label="Mode"]', 'gap');
  await page.selectOption('select[aria-label="Which loops"]', 'due');
  await run('gap');
  assert.match(await page.textContent('.page-header h2'), /Loop 1 of 1/);
  await fill(fr[1]);
  await page.click('button:has-text("Check")');
  await step();
  await again();
  assert.match(await due(), /\(0\)/, 'right today: back tomorrow');

  // ---- meaning: 4 choices ----
  await run('meaning');
  const en = (await loopsNow()).map((l) => l.en);
  for (let i = 0; i < 6; i++) {
    assert.equal(await page.locator('.choice').count(), 4);
    if (i === 1) await shot('meaning');
    if (i) await page.locator('.choice').getByText(en[i], { exact: true }).click();
    else await page.locator('.choice').filter({ hasNotText: en[0] }).first().click();
    assert.match(await page.textContent('.test-result h3'), i ? /Right/ : /Not that one/);
    if (!i) await shot('meaning-checked');
    await step();
  }
  assert.match(await page.textContent('.page-header h1'), /Score: 83%/);
  await shot('finish');
  await again();

  // ---- order: two groups of three; the group is played loop by loop ----
  await run('order');
  assert.match(await page.textContent('.page-header h2'), /Group 1 of 2/);
  await page.evaluate(() => { window.__seeks = []; const s = window.__p.seekTo; window.__p.seekTo = (x) => { window.__seeks.push(x); s(x); }; });
  await page.click('button:has-text("Replay")');
  await page.waitForTimeout(4500);
  assert.deepEqual(await page.evaluate(() => window.__seeks), [5, 5.7, 7]);
  assert.equal(await page.isDisabled('button:has-text("Check")'), true);
  for (const line of fr.slice(0, 3)) await page.click(`button[aria-label="Place next: ${line}"]`);
  await page.click(`button[aria-label="Take back: ${fr[2]}"]`);
  await shot('order');
  await page.click(`button[aria-label="Place next: ${fr[2]}"]`);
  await page.click('button:has-text("Check")');
  assert.equal(await page.textContent('.test-result h3'), '100%');
  await step();
  for (const line of [fr[4], fr[3], fr[5]]) await page.click(`button[aria-label="Place next: ${line}"]`);
  await page.click('button:has-text("Check")');
  assert.equal(await page.textContent('.test-result h3'), '33%');
  await shot('order-checked');
  await step();
  await page.click('button:has-text("New test")');
  await page.waitForSelector('.test-setup');
  const saved = (await api('GET', '/api/test-results')).results;
  assert.deepEqual(saved.map((r) => [r.mode, r.items.length]), [['gap', 2], ['gap', 1], ['meaning', 6], ['order', 6]]);

  // ---- phone width ----
  await page.setViewportSize({ width: 390, height: 844 });
  for (const mode of ['gap', 'meaning', 'order']) {
    await page.goto(`${base}/#/library`);
    await page.goto(`${base}/#/test/${video.id}`);
    await page.waitForSelector('.test-setup');
    assert.equal(await page.inputValue(source), video.id);
    await run(mode);
    await page.waitForTimeout(200);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 391), `${mode}: no sideways scroll`);
    await shot(`phone-${mode}`);
  }

  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  console.log('split, test eligible and test modes: all checks passed');
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
