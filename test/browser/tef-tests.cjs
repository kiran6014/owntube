// Browser check of the timed TEF tests: a listening half whose recordings play
// once by themselves, a reload in the middle, a reading test that ends with its
// clock, the score by question type, and the list of mistakes over two days.
// Not part of `npm test`:
//   node test/browser/tef-tests.cjs [screenshot-folder]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const shots = process.argv[2];
  if (shots) await fs.mkdir(shots, { recursive: true });
  const { createApp } = await import('../../server.js');
  const { loadAll, docsOf, questionsIn } = await import('../../public/js/tef-test-core.js');
  const tests = await loadAll();
  const all = new Map(tests.flatMap((t) => questionsIn(t.docs)).map((q) => [q.id, q]));
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-teftests-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {}, warn() {}, error() {} } });
  const base = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(`http://127.0.0.1:${s.address().port}`)); });
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const saved = async () => (await (await fetch(`${base}/api/admin/tef-tests`, { headers: { cookie } })).json()).attempts;

  const browser = await chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, colorScheme: 'dark', deviceScaleFactor: 2, timezoneId: 'UTC' });
  await ctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: base }]);
  await ctx.route(/^https:\/\//, (rt) => rt.abort());
  const errors = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(10_000);
  const shot = async (name, options) => shots && page.screenshot({ path: path.join(shots, `${name}.png`), ...options });
  const fits = async (what) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${what} fits the width`);
  /** Answers every question on screen; `right(q)` says whether to get it right. */
  const answer = async (right) => {
    for (const id of await page.locator('.tt-question').evaluateAll((els) => els.map((e) => e.dataset.q))) {
      const q = all.get(id);
      await page.locator(`[data-q="${id}"] input[value="${right(q) ? q.right : (q.right + 1) % 4}"]`).check();
    }
  };
  // The page counts time with Date.now(): this makes its clock run faster, or jump a day.
  await page.addInitScript(() => {
    const real = Date.now.bind(Date);
    let from = real();
    let shown = from + Number(sessionStorage.getItem('jump') || 0);
    let speed = 1;
    Date.now = () => shown + (real() - from) * speed;
    window.setSpeed = (s) => { shown = Date.now(); from = real(); speed = s; };
    const D = Date;
    window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now()); } static now() { return D.now(); } };
  });

  await page.goto(base);
  await page.click('[data-nav="tef-tests"]');
  await page.waitForSelector('[data-test="reading-2"]');
  await shot('overview', { fullPage: true });

  // ---- listening: the first half ----
  await page.click('[data-test="listening-1"] [data-section="half1"]');
  await page.waitForSelector('.tef-dialog:has-text("plays once")');
  await page.click('text=🔊 Test the sound');
  await page.click('.tef-dialog .primary');
  await page.waitForSelector('.tt-state:has-text("Read the question")');
  await shot('listening-pictures');
  await page.waitForSelector('.tt-state:has-text("It plays once")', { timeout: 9_000 }); // by itself, after 6 s
  assert.equal(await page.locator('.tt .controls button').count(), 0, 'no way to stop or repeat the recording');
  assert.equal(await page.locator('.tt audio, .tt-lines').count(), 0, 'no player and no text during the test');
  await answer(() => true);
  await page.waitForSelector('.tt-state:has-text("Choose your answer")', { timeout: 40_000 }); // the real recording, to its end
  // A reload does not give a second listen, and keeps the answer.
  await page.reload();
  await page.click('text=▶ Go on');
  await page.waitForSelector('.tt-state:has-text("Choose your answer")');
  assert.equal(await page.locator('.tt-question input:checked').count(), 1);
  await page.evaluate(() => { // from here the recordings are over at once
    HTMLMediaElement.prototype.play = function play() { setTimeout(() => this.onended?.(), 30); return Promise.resolve(); };
  });
  await page.click('text=Next ›');
  const docs = docsOf(tests[0], 'half1');
  for (let i = 1; i < docs.length; i += 1) {
    await page.waitForSelector(`text=· ${i + 1} of ${docs.length} recordings`);
    if (docs[i].title === 'Interview à la radio') await shot('listening-interview');
    await answer((q) => q.part !== 'D');
    await page.click('text=▶ Play now');
    await page.click(i === docs.length - 1 ? 'text=✓ Finish' : 'text=Next ›');
  }
  await page.waitForSelector('h1:has-text("Listening 1: 15 of 20")');
  await shot('result', { fullPage: false });
  assert.match(await page.locator('.tt-bar:has-text("Part D")').innerText(), /0 of 5/);
  assert.equal(await page.locator('.tt-review').count(), 5, 'the wrong ones first');
  await page.check('text=Show the right ones too');
  assert.equal(await page.locator('.tt-answer').count(), 20);
  await page.click('.tt-review summary >> nth=0');
  assert.ok(await page.locator('.tt-lines >> nth=0').isVisible());

  // ---- reading: back and forth, and the clock ends it ----
  await page.click('text=‹ All tests');
  await page.click('[data-test="reading-1"] [data-section="full"]');
  await page.click('.tef-dialog .primary');
  assert.match(await page.innerText('.tt-clock'), /59:|1:00:00/);
  await answer(() => true);
  await page.click('text=Next ›');
  await page.click('.tt-dot >> nth=0');
  assert.equal(await page.locator('.tt-question input:checked').count(), 1, 'the answer is kept');
  await page.click('.tt-dot >> nth=21'); // the graphs
  await page.waitForSelector('.tt-chart');
  await shot('reading-graphs');
  await page.click('.tt-dot >> nth=39');
  await answer(() => false);
  await shot('reading-article');
  // Leaving the page keeps it, and its clock stands still.
  await page.click('[data-nav="library"]');
  await page.click('[data-nav="tef-tests"]');
  await page.waitForSelector('.tt-go:has-text("3 of 40 answered")');
  await page.click('text=▶ Go on');
  await page.waitForSelector('.tt-dot[aria-current] >> nth=1');
  await page.evaluate(() => window.setSpeed(300));
  await page.waitForSelector('h1:has-text("Reading 1: 1 of 40")', { timeout: 30_000 });
  await page.evaluate(() => window.setSpeed(1));
  assert.deepEqual((await saved()).map((a) => [a.test, a.section, Object.keys(a.answers).length]), [['listening-1', 'half1', 20], ['reading-1', 'full', 40]]);

  // ---- the mistakes: right today is not enough ----
  await page.click('text=‹ All tests');
  await page.waitForSelector('h2:has-text("My mistakes (44)")');
  await shot('after-tests', { fullPage: true });
  const practise = async (n, right) => {
    await page.click('#tt-mistakes >> text=/🎧 Listening only|▶ Practise 5 mistakes/');
    for (let i = 0; i < n; i += 1) {
      await answer(right);
      await page.click('text="Check"');
      await page.waitForSelector('.tt-why');
      if (i === 0) await shot(`mistake-${n}`);
      await page.click(i === n - 1 ? 'text=✓ Finish' : 'text=Next ›');
    }
  };
  await practise(5, () => true);
  await page.waitForSelector('h2:has-text("My mistakes (44)")');
  assert.equal(await page.locator('button:has-text("Listening only")').count(), 0, 'done for today');
  await page.evaluate(() => sessionStorage.setItem('jump', String(864e5)));
  await page.reload();
  await page.waitForSelector('button:has-text("Listening only (5)")');
  await practise(5, (q) => q.n !== 31);
  await page.waitForSelector('h2:has-text("My mistakes (40)")');

  // ---- a server that is away: nothing is lost ----
  await page.route('**/api/admin/tef-tests/attempts', (rt) => rt.abort());
  await page.click('[data-test="reading-2"] details summary');
  await page.click('[data-test="reading-2"] [data-section="C"]');
  await page.click('.tef-dialog .primary');
  await answer(() => true);
  await page.click('text=✓ Finish');
  await page.click('.dialog-footer >> text=Finish anyway');
  await page.waitForSelector('h1:has-text("Reading 2: 1 of 5")');
  const before = (await saved()).length;
  await page.unroute('**/api/admin/tef-tests/attempts');
  await page.reload();
  await page.waitForSelector('.tt-history li >> nth=2');
  assert.equal((await saved()).length, before + 1, 'sent when the server is back');

  // ---- small screens, and with a task of TEF mode ----
  for (const [w, height, name] of [[390, 844, 'phone'], [820, 1180, 'tablet']]) {
    await page.setViewportSize({ width: w, height });
    await page.reload();
    await page.waitForSelector('.tt-history li');
    await fits(`overview at ${w}`);
    await shot(`${name}-overview`);
    await page.click('[data-test="listening-2"] [data-section="full"]');
    await page.click('.tef-dialog .primary');
    await page.waitForSelector('.tt-picture');
    await fits(`listening at ${w}`);
    await shot(`${name}-listening`);
    await page.click('text=Stop…');
    await page.click('button:text("Stop for now")');
    await page.click('[data-test="reading-1"] [data-section="full"]');
    await page.click('.tef-dialog .primary');
    await page.click('.tt-dot >> nth=39');
    await fits(`reading at ${w}`);
    await page.evaluate(() => window.scrollTo(0, 500));
    const box = await page.locator('.tt-clock').boundingBox();
    assert.ok(await page.evaluate(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('.tt-head')), [box.x + 5, box.y + 5]), `the clock stays in sight at ${w}`);
    await shot(`${name}-reading`);
    await page.click('text=Stop…');
    await page.click('button:text("Stop for now")');
    await page.click('text=Discard');
    await page.click('.dialog-footer .danger');
  }
  assert.deepEqual(errors, []);
  await browser.close();
  console.log('ok');
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
