// Browser check of the playlist sections in the menu: making, opening, closing,
// dragging, the playlist page's picker, a child's view and the phone layout.
// Not part of `npm test`:
//   node test/browser/sections.cjs [screenshot-folder]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const shots = process.argv[2];
  if (shots) await fs.mkdir(shots, { recursive: true });
  const { createApp } = await import('../../server.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-sections-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  const server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const form = async (url, f) => (await fetch(`${base}${url}`, { method: 'POST', body: new URLSearchParams(f), redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
  const cookie = await form('/setup', { name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' });
  const call = async (method, url, body, as = cookie) => (await fetch(`${base}${url}`, { method, headers: { cookie: as, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
  await call('POST', '/api/admin/users', { name: 'Leo', email: 'leo@example.com', password: 'leo-pass-1234' });
  const leo = await form('/login', { email: 'leo@example.com', password: 'leo-pass-1234' });
  const { video } = await call('POST', '/api/videos/youtube', { url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Une leçon' });
  const lists = {};
  for (const name of ['Tinbox', 'French playlist 1', 'French playlist 2', 'Algebra', 'Geometry']) {
    lists[name] = (await call('POST', '/api/playlists', { name })).playlist;
    await call('POST', `/api/playlists/${lists[name].id}/videos`, { videoIds: [video.id] });
  }

  const browser = await chromium.launch();
  const errors = [];
  const open = async (as, options) => {
    const ctx = await browser.newContext({ colorScheme: 'dark', deviceScaleFactor: 2, ...options });
    await ctx.addCookies([{ name: 'owntube_session', value: as.split('=')[1], url: base }]);
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(e.message));
    return page;
  };
  const shot = (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });
  const page = await open(cookie, { viewport: { width: 1400, height: 900 } });
  /** The menu as text: { '': [names], French: [names] }. */
  const menu = (p = page, nav = '#playlist-nav') =>
    p.$$eval(`${nav} .nav-lists`, (els) => Object.fromEntries(els.map((el) => [el.closest('.nav-section')?.querySelector('.nav-name').textContent || '', [...el.querySelectorAll('.nav-item .nav-name')].map((x) => x.textContent)])));
  const settle = () => page.waitForTimeout(500);
  const drag = async (from, to, position) => {
    await page.locator(from).dragTo(page.locator(to), { steps: 12, ...(position ? { targetPosition: position } : {}) });
    await settle();
  };
  const listItem = (name) => `#playlist-nav .nav-item[data-id="${lists[name].id}"]`;

  // ---- make two sections ----
  await page.goto(`${base}/#/library`);
  await page.waitForSelector('#playlist-nav .nav-item');
  for (const name of ['French', 'Maths']) {
    await page.click('#new-section-btn');
    await page.fill('dialog[open] input[type=text]', name);
    await page.click('dialog[open] button[type=submit]');
    await page.waitForSelector(`.nav-section-toggle:has-text("${name}")`);
  }
  // ---- fill them: by dragging, and from the playlist's page ----
  await page.locator(listItem('French playlist 1')).hover();
  await page.mouse.down();
  await page.mouse.move(100, 500, { steps: 4 });
  const french = await page.locator('.nav-section', { hasText: 'French' }).locator('.nav-lists').first().boundingBox();
  assert.ok(french.height >= 30, 'an empty section is a place to drop');
  await page.mouse.move(french.x + 40, french.y + 15, { steps: 8 });
  // The list above got shorter, so the section moved up: follow it.
  await page.waitForTimeout(400);
  const now = await page.locator('.nav-section', { hasText: 'French' }).locator('.nav-lists').first().boundingBox();
  await page.mouse.move(now.x + 40, now.y + 15, { steps: 4 });
  await page.mouse.up();
  await settle();
  assert.deepEqual((await menu()).French, ['French playlist 1'], 'dragged into the empty section');

  for (const [name, section] of [['French playlist 2', 'French'], ['Algebra', 'Maths'], ['Geometry', 'Maths']]) {
    await page.goto(`${base}/#/playlist/${lists[name].id}`);
    await page.waitForFunction((n) => document.querySelector('.playlist-name')?.value === n, name);
    await page.selectOption('select[aria-label="Section"]', { label: `Section: ${section}` });
    await settle();
  }
  const full = { '': ['Tinbox'], French: ['French playlist 1', 'French playlist 2'], Maths: ['Algebra', 'Geometry'] };
  assert.deepEqual(await menu(), full);
  await shot(page, 'menu');

  // ---- order inside a section, and of the sections ----
  await drag(listItem('French playlist 2'), listItem('French playlist 1'), { x: 40, y: 4 });
  assert.deepEqual((await menu()).French, ['French playlist 2', 'French playlist 1']);
  await drag('.nav-section-toggle:has-text("Maths")', '.nav-section-toggle:has-text("French")', { x: 40, y: 3 });
  assert.deepEqual(Object.keys(await menu()), ['', 'Maths', 'French'], 'section dragged by its name');
  await page.click('button[aria-label="Edit section Maths"]');
  await shot(page, 'edit-section');
  await page.click('dialog[open] button:has-text("Move down")');
  await settle();
  assert.deepEqual(Object.keys(await menu()), ['', 'French', 'Maths']);

  // ---- closed stays closed after a reload; a held playlist opens it ----
  await page.click('.nav-section-toggle:has-text("Maths")');
  await page.reload();
  await page.waitForSelector('.nav-section-toggle');
  assert.equal(await page.isVisible(listItem('Algebra')), false);
  assert.equal(await page.getAttribute('.nav-section-toggle:has-text("Maths")', 'aria-expanded'), 'false');
  await shot(page, 'closed');
  await page.locator(listItem('Tinbox')).hover();
  await page.mouse.down();
  for (let i = 0; i < 2; i++) { // twice: the menu moves up when the playlist leaves the top
    const maths = await page.locator('.nav-section-toggle:has-text("Maths")').boundingBox();
    await page.mouse.move(maths.x + 40, maths.y + 10, { steps: 10 });
    await page.waitForTimeout(400);
  }
  await page.waitForSelector(listItem('Algebra'));
  const algebra = await page.locator(listItem('Algebra')).boundingBox();
  await page.mouse.move(algebra.x + 40, algebra.y + 30, { steps: 6 });
  await page.mouse.up();
  await settle();
  assert.ok((await menu()).Maths.includes('Tinbox'), 'dropped into the section that opened');
  await call('PATCH', `/api/playlists/${lists.Tinbox.id}`, { sectionId: '' });

  // ---- drop-downs name the section; a new playlist starts in the one you are in ----
  await page.goto(`${base}/#/playlist/${lists.Algebra.id}`);
  await page.reload();
  await page.waitForSelector('select[aria-label="Section"]');
  await page.click('#add-video-btn');
  assert.ok((await page.$$eval('#add-playlist option', (o) => o.map((x) => x.textContent))).includes('Maths › Algebra'));
  await page.keyboard.press('Escape');
  await page.click('#new-playlist-btn');
  await page.fill('dialog[open] input[type=text]', 'Fractions');
  await page.click('dialog[open] button[type=submit]');
  await page.waitForFunction(() => document.querySelector('.playlist-name')?.value === 'Fractions');
  assert.ok((await menu()).Maths.includes('Fractions'));

  // ---- a child sees shared playlists under the parent's sections, without tools ----
  for (const n of ['Tinbox', 'French playlist 1', 'Algebra']) await call('PATCH', `/api/playlists/${lists[n].id}`, { shared: true });
  await call('POST', '/api/playlists/sections', { name: 'Leo’s own' }, leo);
  const kid = await open(leo, { viewport: { width: 1400, height: 900 } });
  await kid.goto(`${base}/#/library`);
  await kid.waitForSelector('#shared-nav .nav-section');
  assert.deepEqual(await menu(kid, '#shared-nav'), { French: ['French playlist 1'], Maths: ['Algebra'] });
  assert.equal(await kid.locator('#shared-nav .nav-section-edit').count(), 0);
  assert.equal(await kid.locator('#shared-nav > .nav-item').count(), 1, 'Tinbox has no section');
  await shot(kid, 'child');

  // ---- phone: the menu is one row ----
  const phone = await open(cookie, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await phone.goto(`${base}/#/playlist/${lists['French playlist 1'].id}`);
  await phone.waitForSelector('.nav-section');
  await phone.locator('.nav-section-toggle:has-text("French")').scrollIntoViewIfNeeded();
  await phone.locator('.sidebar').evaluate((el) => { el.scrollLeft = document.querySelector('.nav-section').getBoundingClientRect().left + el.scrollLeft - 10; });
  await shot(phone, 'phone');
  const heights = await phone.$$eval('#playlist-nav .nav-section-head, #playlist-nav .nav-item', (els) => els.map((e) => e.getBoundingClientRect()).filter((r) => r.width).map((r) => Math.round(r.top + r.height / 2)));
  assert.ok(Math.max(...heights) - Math.min(...heights) <= 2, `one row (${heights})`);
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no sideways scrolling');
  await phone.locator('.nav-section-toggle:has-text("French")').tap();
  assert.equal(await phone.isVisible(listItem('French playlist 1')), false);
  assert.equal(await phone.locator('.nav-section.has-active').count(), 1, 'the closed section shows that you are in it');

  // ---- delete: the playlists stay ----
  await page.click('button[aria-label="Edit section French"]');
  await page.click('dialog[open] button:has-text("Delete section")');
  await page.click('dialog[open] button.danger:has-text("Delete")');
  await settle();
  const last = await menu();
  assert.equal('French' in last, false);
  assert.ok(last[''].includes('French playlist 1') && last[''].includes('French playlist 2'));

  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  console.log('playlist sections: all checks passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
