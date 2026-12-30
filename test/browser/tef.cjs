// Browser check of TEF mode: the plan of the day, instructions with "Don't show
// this again", new loops through all five steps with the plan's settings, the
// next day's review, a course lesson, a reload in the middle, and your own
// settings coming back. Not part of `npm test`:
//   node test/browser/tef.cjs [screenshot-folder]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

// The clock of this YouTube runs six times as fast.
const STUB = `
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = opts.playerVars.start || 0, st = 1; const f = document.createElement('iframe'); el.replaceWith(f);
  const set = (s) => { if (s !== st) { st = s; opts.events.onStateChange({ data: s }); } };
  setInterval(() => { if (st === 1) t = Math.min(600, t + 0.3); }, 50);
  Object.assign(this, { getCurrentTime: () => t, getDuration: () => 600, seekTo: (x) => { t = x; }, playVideo: () => set(1), pauseVideo: () => set(2), getPlayerState: () => st,
    setPlaybackRate() {}, getPlaybackRate: () => 1, getAvailablePlaybackRates: () => [1], mute() {}, unMute() {}, isMuted: () => false, setVolume() {}, getVolume: () => 100,
    loadModule() {}, unloadModule() {}, setOption() {}, destroy() { f.remove(); } });
  setTimeout(() => opts.events.onReady(), 50);
} };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 20);`;
const LINES = [['Je prends mon sac.', 'I take my bag.'], ['Tu viens avec moi ?', 'Are you coming with me?'], ['On y va.', 'Let’s go.']];
const COURSE = [['cANsEsE3AZs', 'Unité 1, Lesson 3 : Parler Français'], ['EZDMdsOCNEw', 'Unité 1, Lesson 3 : Homeworks'], ['eyAT9YDGFnA', "Unité 1, Lesson 4 : J'étudie à Lille"], ['nreKIOyKf6Q', 'Unité 1, Lesson 4 : Homeworks'], ['kpnIlRjNdPk', 'Unité 1, Lesson 5 : Quel Est le Numéro de Téléphone ?']];

(async () => {
  const shots = process.argv[2];
  if (shots) await fs.mkdir(shots, { recursive: true });
  const { createApp } = await import('../../server.js');
  const { addDays } = await import('../../public/js/tef-plan.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-tef-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {}, warn() {}, error() {} } });
  const base = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(`http://127.0.0.1:${s.address().port}`)); });
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const api = async (method, url, body) => (await fetch(base + url, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
  const add = async (id, title) => (await api('POST', '/api/videos/youtube', { url: `https://www.youtube.com/watch?v=${id}`, title })).video;
  const video = await add('abcdefghijk', 'Une belle journée');
  for (const [i, [fr, en]] of LINES.entries()) await api('POST', `/api/videos/${video.id}/loops`, { a: 20 + i * 20, b: 26 + i * 20, fr, en });
  const lessons = [];
  for (const [id, title] of COURSE) lessons.push((await add(id, `Learning French for Beginners - ${title}`)).id);
  const { playlist } = await api('POST', '/api/playlists', { name: 'NFL' });
  await api('POST', `/api/playlists/${playlist.id}/videos`, { videoIds: lessons });

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, colorScheme: 'dark', deviceScaleFactor: 2, timezoneId: 'UTC' });
  const errors = [];
  await ctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: base }]);
  await ctx.route(/^https:\/\//, (rt) => (rt.request().url() === 'https://www.youtube.com/iframe_api' ? rt.fulfill({ contentType: 'application/javascript', body: STUB }) : rt.abort()));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(8_000);
  const shot = async (name, options) => shots && page.screenshot({ path: path.join(shots, `${name}.png`), ...options });
  const prefs = (key) => page.evaluate((k) => localStorage.getItem(`owntube:${k}`), key);
  const row = (id) => page.locator(`[data-task="${id}"]`);
  const next = '.tef-next';
  const bar = (text) => page.waitForSelector(`.tef-now:has-text("${text}")`);
  const status = async (id) => (await row(id).getAttribute('class')).split(' ')[1];

  // ---- before: everything as it was ----
  await page.goto(base);
  await page.waitForSelector('h1:has-text("Library")');
  await page.evaluate(() => { localStorage.setItem('owntube:loopHalf', '"second"'); localStorage.setItem('owntube:loopRepeat', '7'); });
  await page.click('[data-nav="tef"]');
  await page.click('text=▶ Start TEF mode');
  await page.waitForSelector('.tef-tasks');
  await shot('today', { fullPage: true });
  await page.click('text=The whole plan, week by week');
  assert.match(await page.locator('.tef-more tbody tr').first().innerText(), /1\.5; Passé composé/);
  await page.locator('.tef-more').first().scrollIntoViewIfNeeded();
  if (shots) await page.locator('.tef-more').first().screenshot({ path: path.join(shots, 'plan.png') });
  await page.click('text=The whole plan, week by week');
  assert.match(await row('course').innerText(), /Unité 1, Lesson 4 : J'étudie à Lille/);

  // ---- new loops: instructions first, then the player as the plan says ----
  await row('loops').locator('text=▶').click();
  await page.waitForSelector('.tef-dialog:has-text("First listen")');
  await shot('instructions');
  await page.check('.tef-dialog input[type=checkbox]');
  await page.click('.tef-dialog .primary');
  await page.waitForSelector('.half-cover:visible');
  await page.waitForSelector('.half-text:has-text("The text is hidden")');
  assert.equal(await page.locator('.line-fr:visible, .half-fr:visible').count(), 0, 'no text in the first listen');
  await shot('first-listen');
  await bar('This step is finished');
  await page.click('.tef-shrink');
  await page.waitForSelector('.tef-chip.over:has-text("✓")');
  await shot('chip-finished');
  await page.click('.tef-chip');

  await page.click(next);
  await page.waitForSelector('.tef-dialog:has-text("Learn")');
  await page.click('.tef-dialog .primary');
  await page.waitForSelector(`.line-fr:has-text("${LINES[0][0]}")`);
  assert.match(await page.innerText('.study-controls:has(.cycle-btn)'), /2×/);

  // ---- paused, reloaded: the same step and loop ----
  await page.waitForSelector(`.line-fr:has-text("${LINES[1][0]}")`);
  await page.click('[aria-label="Pause the clock"]');
  await bar('Paused');
  await page.reload();
  await bar('Paused');
  await page.click('[aria-label="Go on with this step"]');
  await page.waitForSelector(`.line-fr:has-text("${LINES[1][0]}")`);
  await bar('This step is finished');

  await page.click(next);
  await page.click('.tef-dialog .primary');
  await bar('Shadow');
  assert.match(await page.innerText('.study-controls:has(.cycle-btn)'), /5×[^]*3s/);
  await shot('shadow');
  await page.click('.tef-shrink');
  await shot('chip');
  await page.click('.tef-chip');
  await page.click(next); // you may go on before the end
  await page.click('.tef-dialog .primary');
  await bar('Recall');
  for (const [i, [fr]] of LINES.entries()) {
    await page.waitForSelector(`.half-fr:has-text("${fr}")`);
    assert.equal(await page.locator('.half-en').count(), 0);
    if (!i) {
      await page.click('text=Show the English');
      await page.waitForSelector('.half-en');
    }
    await page.click('.tef-bar >> text=Next loop');
  }
  await bar('This step is finished');
  await page.click(next);
  await page.click('.tef-dialog .primary');
  await page.waitForSelector(`.half-en:has-text("${LINES[0][1]}")`);
  await shot('produce');
  await page.click(next);
  await page.waitForSelector('.tef-task.done[data-task="loops"]');
  let d = await api('GET', `/api/admin/tef?day=${new Date().toISOString().slice(0, 10)}`);
  assert.equal(Object.keys(d.learnt).length, 3);
  assert.deepEqual(d.hidden, ['loops.first']);
  assert.ok((await api('GET', '/api/library')).videos.find((v) => v.id === video.id).testEligible);
  // Your own settings were never touched.
  assert.deepEqual([await prefs('loopHalf'), await prefs('loopRepeat'), await prefs('studyMode')], ['"second"', '7', null]);
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.waitForSelector('.pick-btn:has-text("◑ English")');
  await page.click('[data-nav="tef"]');

  // ---- the course lesson ----
  await row('course').locator('text=▶').click();
  await page.waitForSelector('.tef-goals:has-text("à + city")');
  await shot('lesson');
  await page.click('.tef-card >> text=Next step');
  await page.click('.tef-dialog .primary');
  await page.waitForURL(new RegExp(lessons[2]));
  await page.click(next);
  await page.click('.tef-dialog .primary');
  await page.waitForURL(new RegExp(lessons[3]));
  await page.click(next);
  await page.fill('.tef-card textarea', 'J’étudie à Lille et j’habite à Paris.');
  await page.waitForSelector('text=7 words');
  await page.click('text=I finished this lesson');
  await page.waitForSelector('.tef-task.done[data-task="course"]');
  assert.match(await page.innerText('.tef-stats'), /2 of 3/);
  await row('course').locator('summary').click();
  assert.match(await row('course').innerText(), /J’étudie à Lille et/);

  // ---- a page of its own, your own task, skipping ----
  await row('speaking').locator('text=▶').click();
  await page.waitForSelector('.tef-card:has-text("Speak and record")');
  await page.click('[aria-label^="Stop for now"]');
  assert.equal(await status('speaking'), 'doing');
  await row('writing').locator('text=Skip').click();
  await page.waitForSelector('.tef-task.skipped[data-task="writing"]');
  await page.click('text=＋ Add my own task');
  await page.fill('#modal input >> nth=0', 'Tutor homework');
  await page.click('#modal .primary');
  await page.waitForSelector('.tef-task:has-text("Tutor homework")');
  await shot('later', { fullPage: true });

  // ---- phone and iPad: nothing sticks out ----
  await row('speaking').locator('text=▶').click();
  await page.waitForSelector('.tef-bar:visible');
  for (const [width, height] of [[390, 844], [820, 1180], [1024, 700]]) {
    await page.setViewportSize({ width, height });
    await page.reload();
    await bar('Paused');
    await page.waitForSelector('.tef-tasks');
    const wide = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('.tef-bar > *, .tef-task > *')].map((e) => Math.round(e.getBoundingClientRect().right - innerWidth))]);
    assert.ok(Math.max(...wide) <= 0, `${width}: ${wide}`);
    const tall = () => page.locator('.tef-bar').evaluate((e) => e.getBoundingClientRect().height);
    assert.ok(await tall() <= 40, `${width}: the bar is one thin line`);
    assert.ok(await page.locator('.tef-now b').evaluate((e) => e.getBoundingClientRect().width) > 40, `${width}: the task has a name`);
    if (width === 390) await shot('phone');
    await page.click('.tef-shrink');
    assert.equal(await page.locator('.tef-next').count(), 0);
    await page.reload();
    await page.waitForSelector('.tef-chip:has-text("0:")'); // still small after a reload
    assert.ok(await page.locator('.tef-bar').evaluate((e) => e.getBoundingClientRect().width) < 130);
    if (width === 390) await shot('phone-chip');
    await page.click('.tef-chip');
    await bar('');
  }
  await page.setViewportSize({ width: 1300, height: 900 });
  await page.click('[aria-label^="Stop for now"]');

  // ---- the next day: yesterday's loops are asked, the next lesson is due ----
  await page.clock.install({ time: new Date(Date.now() + 864e5) });
  await page.goto('about:blank');
  await page.goto(base); // starts on the plan now
  await page.waitForSelector('.tef-tasks');
  const tomorrow = addDays(new Date().toISOString().slice(0, 10), 1);
  assert.match(await row('course').innerText(), /Lesson 5/);
  d = await api('GET', `/api/admin/tef?day=${tomorrow}`);
  assert.equal(Object.keys(d.days).length, 2);
  const test = d.days[tomorrow].find((t) => ['review', 'weektest'].includes(t.type));
  if (test) {
    await row(test.id).locator('text=▶').click();
    await page.waitForSelector('.tef-dialog:has-text("Write the French")');
    await page.click('.tef-dialog .primary');
    for (const [i, [fr]] of LINES.entries()) {
      await page.waitForSelector(`h2:has-text("Loop ${i + 1} of 3")`);
      await page.fill('.test-form textarea', i ? fr : 'non');
      await page.press('.test-form textarea', 'Enter');
      if (!i) await shot('review');
      await page.click('.test-result .primary');
    }
    await bar('This step is finished');
    assert.equal((await api('GET', '/api/test-results')).results.length, 1);
    await page.click('[aria-label^="Stop for now"]');
  }

  // ---- leaving: the Library is the first page again ----
  await page.click('text=Leave TEF mode');
  await page.waitForSelector('text=Go on with your plan');
  await page.goto('about:blank');
  await page.goto(base);
  await page.waitForSelector('h1:has-text("Library")');
  assert.equal(await page.locator('.tef-bar:visible').count(), 0);

  assert.deepEqual(errors, []);
  await browser.close();
  console.log('TEF mode: all checks passed');
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
