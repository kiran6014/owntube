// Browser check of the "Still there?" checks and of what happens when a
// practice site's time is up, with the real extension loaded in Chromium.
// Not part of `npm test` (needs Playwright):
//   node test/browser/presence.cjs [screenshot-folder] [part]
// The parts (video, random, limits, question, parent) each have their own server
// and browser and run at the same time, about a minute and a half in all.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { spawn } = require('node:child_process');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const STUB = `
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = 0, st = 2, at = 0; const f = document.createElement('iframe'); el.replaceWith(f); window.ytState = () => st;
  const now = () => (st === 1 ? t + (Date.now() - at) / 1000 : t);
  Object.assign(this, { getCurrentTime: now, getDuration: () => 600, seekTo: (x) => { t = x; at = Date.now(); }, playVideo() { if (st !== 1) at = Date.now(); st = 1; }, pauseVideo() { t = now(); st = 2; },
    getPlayerState: () => st, setPlaybackRate() {}, getPlaybackRate: () => 1, getAvailablePlaybackRates: () => [1], mute() {}, unMute() {}, isMuted: () => false,
    setVolume() {}, getVolume: () => 100, loadModule() {}, unloadModule() {}, setOption() {}, destroy() { f.remove(); } });
  setTimeout(() => { opts.events.onReady(); this.playVideo(); }, 50);
} };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 20);`;

const until = async (what, fn, ms = 60_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 250));
  }
};

const PARTS = ['video', 'random', 'limits', 'question', 'parent'];

/** Runs every part in its own process; exits with 1 if one fails. */
async function all(shots) {
  const codes = await Promise.all(PARTS.map((p) => new Promise((res) => spawn(process.execPath, [__filename, shots || '', p], { stdio: 'inherit' }).on('exit', res))));
  if (codes.some((c) => c !== 0)) process.exit(1);
  console.log('presence browser check: ok');
}

async function run(shots, part) {
  const { createApp } = await import('../../server.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-presence-'));
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-profile-'));
  const own = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  const listen = (handler) => new Promise((res) => { const s = http.createServer(handler).listen(0, '127.0.0.1', () => res(s)); });
  const server = await listen(own.app);
  const siteServer = await listen((req, res) => res.setHeader('Content-Type', 'text/html').end('<h1>A practice site</h1>'));
  const base = `http://127.0.0.1:${server.address().port}`;
  const siteUrl = (name) => `http://${name}.localhost:${siteServer.address().port}/`;
  const json = async (cookie, method, url, body) => (await fetch(base + url, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
  const cookieOf = async (url, form) => (await fetch(base + url, { method: 'POST', body: new URLSearchParams(form), redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
  const admin = await cookieOf('/setup', { name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' });
  const { user: kid } = await json(admin, 'POST', '/api/admin/users', { name: 'Maya', email: 'maya@example.com', password: 'maya-pass-1' });
  const maya = await cookieOf('/login', { email: 'maya@example.com', password: 'maya-pass-1' });
  const { video } = await json(maya, 'POST', '/api/videos/youtube', { url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Chez le dentiste' });
  const { token } = await json(admin, 'POST', `/api/admin/extension/${kid.id}/token`, {});
  // Shorter than the parent's form allows, so the check doesn't take half an hour.
  const presence = (p) => own.accounts.store.update((d) => { d.users.find((u) => u.id === kid.id).presence = p; });
  const addSite = async (name, atEnd, minutes) => {
    const { site } = await json(admin, 'POST', '/api/admin/practice', { name, url: siteUrl(name.toLowerCase()), childIds: [kid.id], atEnd });
    await own.family.store.update((d) => { d.practice.find((p) => p.id === site.id).maxMinutes = minutes; });
  };
  const sessions = async () => (await own.tracker.storeFor(kid.id)).data.practice;
  const feed = () => own.family.store.data.notifications.map((n) => n.text);

  const ext = path.join(__dirname, '..', '..', 'extension');
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`], viewport: { width: 1200, height: 800 } });
  const errors = [];
  ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
  const worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  await worker.evaluate((o) => chrome.storage.local.set(o), { acknowledged: new Date().toISOString(), serverUrl: base, token });
  await until('the extension reports', () => own.extension.link(kid.id).version === '1.5.1');
  await ctx.addCookies([{ name: 'owntube_session', value: maya.split('=')[1], url: base }]);
  await ctx.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'application/javascript', body: STUB }));
  await ctx.addInitScript(() => Object.defineProperty(document, 'hidden', { configurable: true, get: () => Boolean(window.fakeHidden) }));

  // ---- a video: asked after no activity, then nobody answers ----
  await presence({ on: true, idleMinutes: 4 / 60, checkMinutes: 0 });
  let page;
  if (part === 'video') {
    page = await ctx.newPage();
    await page.goto(`${base}/#/watch/${video.id}`);
    await page.waitForSelector('.presence-box');
    assert.equal(await page.evaluate(() => window.ytState()), 2, 'paused while asking');
    if (shots) await page.screenshot({ path: path.join(shots, 'video-still-there.png') });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.presence-box[open]'); // Escape doesn’t answer
    await page.getByRole('button', { name: 'I’m here' }).click();
    await until('plays on', () => page.evaluate(() => window.ytState() === 1));
    await page.waitForSelector('.presence-box');
    const gone = page.waitForEvent('close', { timeout: 45_000 });
    await gone; // 30 s without an answer: the extension closes the tab
    await until('the parent is told', () => feed().some((t) => /Chez le dentiste/.test(t)));
    const watched = (await own.tracker.storeFor(kid.id)).data.days;
    assert.ok(Object.values(watched)[0].videos[video.id].seconds >= 6, 'the time before is kept');
    console.log('video: ok');
  }

  // ---- a random check on a video ----
  const answer = async (p, box, wordSel) => {
    const word = await p.textContent(wordSel);
    const input = p.locator(`${box} input`);
    if (await input.count()) await input.fill(word);
    else await p.locator(`${box} button`, { hasText: word }).click();
  };
  if (part === 'random') {
    await presence({ on: true, idleMinutes: 30, checkMinutes: 0.05 });
    page = await ctx.newPage();
    await page.goto(`${base}/#/watch/${video.id}`);
    await page.waitForSelector('.presence-box .presence-word');
    await answer(page, '.presence-box', '.presence-word');
    await until('plays on', () => page.evaluate(() => window.ytState() === 1));
    await page.close();
    console.log('random check: ok');
  }

  // ---- practice sites ----
  await addSite('Khan', 'extend', 0.3);
  await addSite('Duolingo', 'close', 0.3);
  await addSite('Maths', 'close', 15);
  const start = async (name) => {
    page = await ctx.newPage();
    await page.goto(`${base}/#/practice`);
    const [tab] = await Promise.all([ctx.waitForEvent('page'), page.locator('.practice-card', { hasText: name }).getByRole('button', { name: '▶ Start' }).click()]);
    await page.waitForSelector('.practice-bar');
    await page.evaluate(() => { window.fakeHidden = true; document.dispatchEvent(new Event('visibilitychange')); });
    return tab;
  };
  if (part === 'limits') {
    await presence({ on: false });
    const duo = await start('Duolingo');
    if (shots) await page.screenshot({ path: path.join(shots, 'practice-child.png') });
    if (!duo.isClosed()) await duo.waitForEvent('close', { timeout: 90_000 });
    assert.equal((await sessions()).at(-1).endedBy, 'limit');
    await page.close();
    console.log('force close: ok');

    const khan = await start('Khan');
    await until('extra time', async () => (await sessions()).at(-1).seconds > 30, 90_000);
    assert.match(await page.textContent('.practice-bar'), /extra time/);
    await until('the extension knows', () => worker.evaluate(async () => Object.values((await chrome.storage.local.get('practiceSeen')).practiceSeen).some((s) => s.overtime)));
    assert.equal(khan.isClosed(), false, 'Khan stays open');
    await page.bringToFront();
    await page.getByRole('button', { name: '✓ Done' }).click();
    await until('done', async () => (await sessions()).at(-1).endedBy === 'done');
    await khan.close();
    await page.close();
    console.log('let them finish: ok');
  }

  // The extension asks in its own window: answered once, then not.
  if (part === 'question') {
    await presence({ on: true, idleMinutes: 30, checkMinutes: 0.05 });
    const isAsk = (p) => p.url().endsWith('/presence.html');
    const maths = await start('Maths');
    const askWindow = () => until('the question', () => ctx.pages().find(isAsk), 90_000);
    let ask = await askWindow();
    await ask.waitForSelector('#challenge .word');
    assert.ok((await sessions()).at(-1).checking, 'the clock is stopped');
    if (shots) await ask.screenshot({ path: path.join(shots, 'practice-still-there.png') });
    await answer(ask, '#challenge', '#challenge .word');
    await until('answered', async () => !(await sessions()).at(-1).checking);
    assert.equal(maths.isClosed(), false);
    ask = await until('asked again', () => ctx.pages().find((p) => isAsk(p) && p !== ask), 90_000);
    await ask.close(); // closing the question doesn’t get rid of it
    await until('shown again', () => ctx.pages().find((p) => isAsk(p) && !p.isClosed()), 10_000);
    await maths.waitForEvent('close', { timeout: 45_000 });
    await until('ended', async () => (await sessions()).at(-1).endedBy === 'away');
    assert.ok((await sessions()).at(-1).tabsClosed >= 1);
    assert.ok(feed().some((t) => /Still there.*Maths/.test(t)));
    await page.close();
    console.log('practice check: ok');
  }

  // ---- the parent's settings ----
  if (part === 'parent') {
    await presence({ on: true, idleMinutes: 2, checkMinutes: 10 });
    await ctx.addCookies([{ name: 'owntube_session', value: admin.split('=')[1], url: base }]);
    page = await ctx.newPage();
    await page.goto(`${base}/#/admin`);
    const panel = page.locator('.fam-sec', { hasText: 'Still there?' });
    await panel.locator('summary').click();
    await panel.locator('input[type=number]').fill('5');
    await panel.locator('select').selectOption('15');
    if (shots) await panel.screenshot({ path: path.join(shots, 'family-settings.png') });
    await panel.getByRole('button', { name: 'Save' }).click();
    await until('saved', () => own.accounts.byId(kid.id).presence.checkMinutes === 15);
    assert.deepEqual(own.accounts.byId(kid.id).presence, { on: true, idleMinutes: 5, checkMinutes: 15 });
    await page.goto(`${base}/#/practice`);
    await page.locator('.practice-card', { hasText: 'Maths' }).getByRole('button', { name: '✎ Edit' }).click();
    await page.getByLabel('When the time is up').selectOption('extend');
    if (shots) await page.locator('#modal').screenshot({ path: path.join(shots, 'practice-site-option.png') });
    await page.getByRole('button', { name: 'Save' }).click();
    await until('site saved', () => own.family.store.data.practice.find((p) => p.name === 'Maths').atEnd === 'extend');

    // ---- Settings › Download extension ----
    await page.goto(`${base}/#/settings`);
    const extPanel = page.locator('.panel', { hasText: 'Download extension' });
    await until('its version', async () => /Version 1\.5\.1/.test(await extPanel.textContent()));
    if (shots) await extPanel.screenshot({ path: path.join(shots, 'download-extension.png') });
    const [download] = await Promise.all([page.waitForEvent('download'), extPanel.getByRole('link', { name: 'Download extension' }).click()]);
    assert.equal(download.suggestedFilename(), 'owntube-extension-1.5.1.zip');
    console.log('parent: ok');
  }

  assert.deepEqual(errors, []);
  await ctx.close();
  server.close();
  siteServer.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  await fs.rm(profile, { recursive: true, force: true });
}

const [, , folder, only] = process.argv;
(only ? run(folder, only) : all(folder)).catch((e) => {
  console.error(e);
  process.exit(1);
});
