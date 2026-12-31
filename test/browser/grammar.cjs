// Browser check of the Grammar pages and the 400-hour plan: import, rules, an
// exercise with a miss and "I was right", the review, the recommended video, the
// clock, and the hours by skill and week. Not part of `npm test`:
//   node test/browser/grammar.cjs [screenshot-folder] [file with lessons]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium, devices } = require('playwright');

(async () => {
  const shots = process.argv[2];
  if (shots) await fs.mkdir(shots, { recursive: true });
  const { createApp } = await import('../../server.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-grammar-'));
  // Ten days of TEF mode, a little behind the plan.
  const day = (n) => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000 + n * 864e5).toISOString().slice(0, 10);
  const days = {};
  for (let n = -10; n < 0; n += 1) days[day(n)] = [['course', 90, 80], ['loops', 45, 45], ['speaking', 20, 12], ['reading', 20, 20], ['review', 65, 30]].map(([type, minutes, done]) => ({ id: type, type, minutes, status: 'done', seconds: done * 60 }));
  await fs.writeFile(path.join(dataDir, 'tef.json'), JSON.stringify({ on: false, start: day(-10), hoursBefore: 50, days }));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {}, warn() {}, error() {} } });
  const server = await new Promise((res) => { const x = app.listen(0, '127.0.0.1', () => res(x)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const api = async (url) => (await fetch(base + url, { headers: { cookie } })).json();

  const browser = await chromium.launch();
  const errors = [];
  const context = async (options) => {
    const ctx = await browser.newContext({ colorScheme: 'dark', ...options });
    ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(8000); });
    await ctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: base }]);
    await ctx.route(/^https:\/\//, (rt) => (rt.request().url().includes('/embed/') ? rt.fulfill({ contentType: 'text/html', body: '<body style="background:#246">' }) : rt.abort()));
    return ctx;
  };
  const shot = async (p, name, full = false) => {
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `${name}: no sideways scroll (${wide})`);
    if (shots) await p.screenshot({ path: path.join(shots, `${name}.png`), fullPage: full });
  };
  const ctx = await context({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const sample = path.join(__dirname, '../fixtures/grammar-sample.json');

  // ---------- import, topics, one topic ----------
  await page.goto(`${base}/#/settings`);
  await page.locator('[aria-label="File with grammar lessons"]').waitFor();
  await page.goto(`${base}/#/grammar`);
  await page.setInputFiles('[aria-label="File with grammar lessons"]', sample);
  await page.click('text=Import the lessons');
  await page.click('.grammar-topics a.next');
  await page.locator('.grammar-rules table').waitFor();
  assert.equal(await page.locator('.grammar-rules thead th').count(), 2);
  assert.equal(await page.locator('.grammar iframe').count(), 0, 'nothing from YouTube before you ask');
  await page.click('text=▶ Watch it here');
  assert.match(await page.locator('.grammar iframe').getAttribute('src'), /youtube-nocookie\.com\/embed\/abcdefghijk/);
  await page.click('text=✕ Close the video');

  // ---------- an exercise ----------
  const box = page.locator('[aria-label="Your answer"]');
  await page.locator('.grammar-exercises button', { hasText: 'Start' }).first().click();
  await box.fill('la porte est verte');
  await box.press('Enter');
  await page.locator('.vocab-ok').waitFor();
  await page.keyboard.press('Enter'); // Next has the focus
  await box.fill('aimes');
  await box.press('Enter');
  await page.locator('.vocab-no').waitFor();
  await page.click('text=Look at the rules');
  await page.locator('.grammar-look table').waitFor();
  await page.click('text=Next →');
  await page.click('text=I don’t know');
  await page.click('text=I was right');
  await page.locator('.vocab-ok').waitFor();
  await page.click('text=Next →');
  assert.match(await page.locator('.vocab-card').innerText(), /Once more/);
  await box.fill("J'aime");
  await box.press('Enter');
  await page.click('text=Next →');
  await page.locator('h1', { hasText: '2 of 3 right' }).waitFor();
  const { answers } = await api('/api/admin/grammar');
  assert.deepEqual(['c1-1', 'c1-2', 'c1-3'].map((id) => Boolean(answers[id].due)), [false, true, false]);
  await page.click('text=Back to the topic');
  await page.locator('.grammar-exercises button', { hasText: 'Start' }).first().click();
  await page.click('.grammar-choices >> text=est bleu');
  await page.locator('.vocab-ok').waitFor();
  await page.click('text=← Stop');
  await page.locator('text=1 of 2 done').waitFor();

  // ---------- the review, once the day has come ----------
  const file = path.join(dataDir, 'grammar.json');
  await page.goto('about:blank');
  await new Promise((res) => setTimeout(res, 300));
  const saved = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.ok(Object.values(saved.seconds)[0] >= 1, 'the time on the page is kept');

  // ---------- the hours ----------
  await page.goto(`${base}/#/hours`);
  await page.locator('.hours-weeks').first().waitFor();
  const text = await page.locator('.hours').innerText();
  assert.match(text, /81 h of 400/); // 50 before, 10 days of 187 minutes
  assert.match(text, /behind the plan/);
  await page.fill('[aria-label="Your own date to finish"]', day(100));
  await page.locator('.hours-target', { hasText: 'h a week from today' }).waitFor();
  assert.equal(await page.locator('.hours-stages li.now b').innerText(), 'Foundation 1');
  await shot(page, 'hours', true);

  // ---------- with the lessons given, for a look ----------
  if (process.argv[3]) {
    const content = await fs.readFile(process.argv[3], 'utf8');
    const put = await (await fetch(`${base}/api/admin/grammar/content`, { method: 'PUT', headers: { cookie, 'Content-Type': 'application/json' }, body: content })).json();
    assert.equal(put.skipped, 0);
    const entries = put.topics.slice(0, 4).flatMap((t) => t.exercises.flatMap((e) => e.items));
    for (const [i, x] of entries.slice(0, 50).entries()) await fetch(`${base}/api/admin/grammar/items/${x.id}/answers?day=${day(i % 9 ? 0 : -1)}`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: `s${i}`, ok: i % 9 !== 0 }) });
    await page.goto('about:blank');
    await page.goto(`${base}/#/grammar`);
    await page.locator('text=▶ Repeat them').waitFor();
    await shot(page, 'grammar');
    for (const t of put.topics) {
      await page.goto(`${base}/#/grammar/${t.id}`);
      await page.locator('h1', { hasText: t.title }).waitFor();
      await shot(page, `topic-${t.id}`, true);
    }
    await page.goto(`${base}/#/grammar/avoir`);
    await page.locator('.grammar-exercises button', { hasText: 'Start' }).nth(2).click();
    await box.fill('Elle a peur du chat');
    await shot(page, 'question');
    await box.press('Enter');
    await page.locator('.test-result h3').waitFor();
    await shot(page, 'answer');
  }

  const phone = await (await context({ ...devices['iPhone 13'] })).newPage();
  for (const [name, ready] of [['grammar', '.grammar-topics'], [process.argv[3] ? 'grammar/devoir' : 'grammar/colours', '.grammar-exercises'], ['hours', '.hours-weeks']]) {
    await phone.goto(`${base}/#/${name}`);
    await phone.locator(ready).first().waitFor();
    await shot(phone, `phone-${name.replace('/', '-')}`);
  }
  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  console.log('grammar and hours: ok');
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
