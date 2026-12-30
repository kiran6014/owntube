// Browser check of note pictures taken by the Owntube extension: no question and no
// shared tab, only for the Owntube address, never on a child's Chrome.
//   node test/browser/notes-extension.cjs [folder for screenshots]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { STUB, near, BLUE, RED, GREEN, AMBER } = require('./notes-stub.cjs');

(async () => {
  const shots = process.argv[2];
  const { createApp } = await import('../../server.js');
  const { CLIENT, fakeOneDrive } = await import('../fake-onedrive.js');
  const drive = await fakeOneDrive();
  drive.approved = true;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-notes-'));
  const { app, onedrive } = await createApp({ dataDir, verifyLinks: false, log: { log() {}, warn() {}, error: console.error }, onedrive: drive.options });
  const server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const api = async (method, url, body) => (await fetch(base + url, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
  const { video } = await api('POST', '/api/videos/youtube', { url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Une matinée à la gare' });
  await api('POST', '/api/admin/onedrive/connect', { clientId: CLIENT });
  for (let i = 0; i < 100 && !onedrive.data.folder; i += 1) await new Promise((res) => setTimeout(res, 30));
  const notes = async () => (await api('GET', '/api/library')).videos.find((v) => v.id === video.id).notes;

  // Chrome's question can't be answered by a script, so this copy of the extension has
  // the permission from the start; everything else is as shipped.
  const ext = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-ext-'));
  await fs.cp(path.join(__dirname, '..', '..', 'extension'), ext, { recursive: true });
  const manifest = JSON.parse(await fs.readFile(path.join(ext, 'manifest.json'), 'utf8'));
  manifest.host_permissions = manifest.optional_host_permissions;
  delete manifest.optional_host_permissions;
  await fs.writeFile(path.join(ext, 'manifest.json'), JSON.stringify(manifest));
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-profile-'));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--auto-accept-this-tab-capture', '--autoplay-policy=no-user-gesture-required'], viewport: { width: 1300, height: 860 } });
  await ctx.addCookies([{ name: cookie.split('=')[0], value: cookie.slice(cookie.indexOf('=') + 1), url: base }]);
  await ctx.route('**/iframe_api*', (route) => route.fulfill({ contentType: 'text/javascript', body: STUB }));
  await ctx.route('https://other.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<p>Another website</p>' }));
  // Counts the questions to share the tab.
  await ctx.addInitScript(() => {
    window.__asked = 0;
    const ask = navigator.mediaDevices?.getDisplayMedia.bind(navigator.mediaDevices);
    if (ask) navigator.mediaDevices.getDisplayMedia = (o) => { window.__asked += 1; return ask(o); };
  });
  const worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const id = new URL(worker.url()).host;
  const page = await ctx.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack));
  const at = (t) => page.evaluate((x) => { window.__p.seekTo(x); window.__p.playVideo(); }, t);
  const look = (note, spots) => page.evaluate(async ([url, places]) => {
    const img = await createImageBitmap(await (await fetch(url)).blob());
    const c = new OffscreenCanvas(img.width, img.height).getContext('2d');
    c.drawImage(img, 0, 0);
    return { ratio: img.width / img.height, colours: places.map(([x, y]) => [...c.getImageData(Math.floor(x * img.width), Math.floor(y * img.height), 1, 1).data].slice(0, 3)) };
  }, [`/api/admin/notes/${note}/picture`, spots]);
  const hasMark = (p = page) => p.evaluate(() => document.documentElement.dataset.owntubePictures === 'on');
  const corners = [[0.75, 0.2], [0.75, 0.7], [0.25, 0.7], [0.25, 0.2], [0.01, 0.02], [0.99, 0.98]];
  const isVideo = (seen) => {
    assert.ok(Math.abs(seen.ratio - 16 / 9) < 0.02, `${seen.ratio}`);
    [BLUE, RED, GREEN, AMBER, AMBER, RED].forEach((c, i) => assert.ok(near(seen.colours[i], c), `corner ${i}: ${seen.colours[i]}`));
  };

  // ---- the page is open already; switched on, it works without a reload ----
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.waitForFunction(() => window.__p);
  assert.equal(await hasMark(), false, 'off until switched on');
  const options = await ctx.newPage();
  await options.goto(`chrome-extension://${id}/options.html`);
  await options.fill('#pictures-server', `${base}/`);
  if (shots) await options.locator('#pictures').screenshot({ path: path.join(shots, 'extension-settings.png') });
  await options.click('#pictures-form button[type=submit]');
  await options.waitForSelector('#pictures-result.ok');
  await page.bringToFront();
  await page.waitForFunction(() => document.documentElement.dataset.owntubePictures === 'on');

  // ---- snapshot: the video never stops, nothing is asked ----
  await at(64);
  await page.waitForTimeout(1200);
  const pauses = await page.evaluate(() => window.__pauses);
  await page.keyboard.press('c');
  await page.getByText(/📸 Saved/).waitFor();
  assert.equal(await page.evaluate(() => window.__pauses), pauses);
  assert.equal(await page.evaluate(() => window.__asked), 0, 'no question');
  isVideo(await look((await notes())[0].id, corners));

  // ---- quick ones after each other: Chrome allows two a second ----
  for (let i = 0; i < 4; i += 1) {
    await page.keyboard.press('c');
    await page.waitForTimeout(250);
  }
  await page.waitForFunction(() => document.querySelectorAll('.note').length >= 3);
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => window.__asked), 0);

  // ---- note: the picture is from before the pause, so without YouTube's title ----
  const before = (await notes()).length;
  await at(30);
  await page.waitForTimeout(1200);
  await page.keyboard.press('n');
  await page.locator('dialog.snip canvas').waitFor();
  assert.equal(await page.evaluate(() => window.__p.getPlayerState()), 2);
  await page.keyboard.press('Enter');
  await page.locator('dialog.snip').waitFor({ state: 'detached' });
  const all = await notes();
  assert.equal(all.length, before + 1);
  isVideo(await look(all[0].id, corners));
  assert.equal(await page.evaluate(() => window.__asked), 0);

  // ---- only for Owntube ----
  const elsewhere = await ctx.newPage();
  await elsewhere.goto('https://other.test/');
  assert.equal(await hasMark(elsewhere), false);
  await elsewhere.close();

  // ---- Settings say so ----
  await page.bringToFront();
  await page.evaluate(() => { location.hash = '#/settings'; });
  await page.waitForSelector('text=The Owntube extension takes the pictures', { state: 'attached' });
  await page.evaluate((v) => { location.hash = `#/watch/${v}`; }, video.id);
  await page.waitForFunction(() => window.__p);

  // ---- switched off while the page is open: the tab is shared instead, and the picture still comes ----
  await options.bringToFront();
  await options.click('#pictures-off');
  await options.waitForSelector('#pictures-off', { state: 'hidden' });
  await page.bringToFront();
  await at(100);
  await page.waitForTimeout(1200);
  const n = (await notes()).length;
  await page.keyboard.press('c');
  await page.waitForFunction(() => window.__asked === 1);
  for (let i = 0; i < 40 && (await notes()).length === n; i += 1) await page.waitForTimeout(100);
  isVideo(await look((await notes()).find((x) => x.time > 95).id, corners));
  await page.reload();
  await page.waitForFunction(() => window.__p);
  assert.equal(await hasMark(), false);

  // ---- a child's Chrome: not offered, and not active even when it was on ----
  await options.bringToFront();
  await options.evaluate((server) => chrome.storage.local.set({ picturesServer: server, serverUrl: server, token: 'otx_child' }), base);
  await options.reload();
  await options.waitForSelector('#pictures', { state: 'hidden' });
  await page.reload();
  await page.waitForFunction(() => window.__p);
  assert.equal(await hasMark(), false);

  assert.deepEqual(errors, []);
  await ctx.close();
  server.closeAllConnections();
  server.close();
  drive.close();
  console.log('ok: notes with the extension');
})().catch((err) => { console.error(err); process.exit(1); });
