// Browser check of the phone app at iPhone size, against a stand-in for
// YouTube's player. Not part of the automated tests:
//   node phone/test/phone.browser.cjs [folder for screenshots]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium, devices } = require('playwright');

const STUB = `
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = opts.playerVars.start || 0, st = 1, rate = 1; const dur = 120;
  const f = document.createElement('iframe'); f.srcdoc = '<body style="margin:0;height:100vh;background:linear-gradient(135deg,#234,#465)">'; el.replaceWith(f);
  const set = (s) => { if (s !== st) { st = s; opts.events.onStateChange({ data: s }); } };
  setInterval(() => { if (st === 1) { t = Math.min(dur, t + 0.05 * rate); if (t >= dur) set(0); } }, 50);
  Object.assign(this, { getCurrentTime: () => t, getDuration: () => dur, seekTo: (x) => { t = x; }, playVideo: () => set(1), pauseVideo: () => set(2), getPlayerState: () => st,
    setPlaybackRate: (r) => { rate = r; }, getPlaybackRate: () => rate, getAvailablePlaybackRates: () => [1], mute() {}, unMute() {}, isMuted: () => false, setVolume() {}, getVolume: () => 100,
    loadModule() {}, unloadModule() {}, setOption() {}, destroy() { f.remove(); window.__p = null; } });
  window.__p = this; setTimeout(() => opts.events.onReady(), 50);
} };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 20);`;
const quiet = { log() {}, error: console.error };
const LINES = [['Je suis là. Il fait beau.', 'I am here. The weather is nice.'], ['Elle aime le café.', 'She likes coffee.'], ['Nous allons à la plage.', 'We are going to the beach.'], ['Mon frère mange une pomme.', 'My brother is eating an apple.'], ['Le chat dort encore.', 'The cat is still asleep.'], ['On se retrouve demain devant la gare, vers huit heures et demie.', 'We will meet tomorrow in front of the station, around half past eight.']];

(async () => {
  const shots = process.argv[2];
  const { createApp } = await import('../../server.js');
  const { createPhoneServer } = await import('../server.mjs');
  const listen = (s) => new Promise((res) => { const x = s.listen(0, '127.0.0.1', () => res(x)); });
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-phone-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, accessPin: '4821', log: quiet });
  const owntube = await listen(app);
  const web = `http://127.0.0.1:${owntube.address().port}`;
  const phone = await listen(createPhoneServer({ owntubeUrl: web, log: quiet }));
  const base = `http://127.0.0.1:${phone.address().port}`;

  // ---- a family: one parent, two children, videos, loops, tasks ----
  const setup = await fetch(`${web}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'Parent', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = setup.headers.get('set-cookie').split(';')[0];
  const api = async (method, url, body, as) => {
    const r = await fetch(`${web}${url}`, { method, headers: { cookie, 'Content-Type': 'application/json', ...(as ? { 'X-Owntube-As': as } : {}) }, body: body && JSON.stringify(body) });
    const data = await r.json();
    assert.ok(r.ok, `${method} ${url}: ${data.error}`);
    return data;
  };
  const video = async (id, title, as) => (await api('POST', '/api/videos/youtube', { url: `https://www.youtube.com/watch?v=${id}`, title }, as)).video;
  const v1 = await video('abcdefghijk', 'Un matin à la gare : dialogue lent avec sous-titres');
  const v2 = await video('bcdefghijkl', 'Les courses au marché');
  for (const [i, [fr, en]] of LINES.entries()) await api('POST', `/api/videos/${v1.id}/loops`, { a: 5 + i * 2, b: 6 + i * 2, fr, en });
  await api('PATCH', `/api/videos/${v1.id}`, { testEligible: true });
  const list = (await api('POST', '/api/playlists', { name: 'Commute' })).playlist;
  await api('POST', `/api/playlists/${list.id}/videos`, { videoIds: [v1.id, v2.id] });
  const child = async (name) => (await api('POST', '/api/admin/users', { name, email: `${name.toLowerCase()}@example.com`, password: 'child-pass-1' })).user;
  const maya = await child('Maya');
  await child('Leo');
  const kidVideo = await video('cdefghijklm', 'Counting to one hundred', maya.id);
  await video('efghijklmno', 'The planets song', maya.id);
  const funVideo = await video('defghijklmn', 'Cartoon', maya.id);
  const funList = (await api('POST', '/api/playlists', { name: 'Fun' }, maya.id)).playlist;
  await api('POST', `/api/playlists/${funList.id}/videos`, { videoIds: [funVideo.id] }, maya.id);
  const d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  await api('PUT', `/api/admin/fun/${maya.id}`, { playlistIds: [funList.id], day });
  await api('POST', '/api/admin/assignments', { userId: maya.id, kind: 'video', targetId: kidVideo.id, from: 'child', schedule: 'daily' });

  const browser = await chromium.launch();
  const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
  const context = async () => {
    const ctx = await browser.newContext({ ...iphone });
    await ctx.route(/^https:\/\//, (rt) => (rt.request().url().includes('iframe_api') ? rt.fulfill({ contentType: 'application/javascript', body: STUB }) : rt.abort()));
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror', (e) => errors.push(e.message));
    return page;
  };
  const errors = [];
  const page = await context();
  const shot = async (name) => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: no sideways scroll`);
    if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) });
  };
  const signIn = async (p, email, password) => {
    await p.goto(base);
    await p.fill('input[name=pin]', '4821');
    await p.click('button:has-text("Continue")');
    await p.fill('input[name=email]', email);
    await p.fill('input[name=password]', password);
    await p.click('button:has-text("Log in")');
    await p.waitForSelector('.rows');
  };

  // ---- sign in ----
  await page.goto(base);
  await page.fill('input[name=pin]', '1');
  await page.click('button:has-text("Continue")');
  await page.waitForSelector('text=That PIN is not right.');
  await shot('sign-in');
  await signIn(page, 'p@example.com', 'parent-pass-1');
  assert.deepEqual(await page.locator('.tabs a').allTextContents(), ['Play', 'Test', 'Dashboard']);
  assert.equal(await page.locator('.rows .row').count(), 1, 'videos with loops first');
  await page.click('.seg button:has-text("Playlists")');
  await page.click('.rows a:has-text("Commute")');
  await page.waitForSelector('.top h1:has-text("Commute")');
  assert.equal(await page.locator('.rows .row').count(), 2);

  // ---- play loops with repeats ----
  await page.click('.rows a:has-text("Un matin")');
  await page.waitForSelector('.frame.started');
  await page.selectOption('select[aria-label="Repeat"]', '2');
  await page.selectOption('select[aria-label="Pause"]', '0');
  await page.click('.loop >> nth=1');
  await page.waitForSelector('.now:has-text("Loop 2 of 6 · 2/2")');
  await shot('player');
  await page.waitForSelector('.now:has-text("Loop 3 of 6 · 1/2")');
  await page.click('button[aria-label="Next"]');
  await page.waitForSelector('.now:has-text("Loop 4 of 6")');
  await page.click('button[aria-label="Pause"]');
  const at = await page.evaluate(() => window.__p.getCurrentTime());
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.__p.getCurrentTime()), at, 'stays paused');
  await page.click('button[aria-label="Play"]');
  await page.waitForSelector('button.big[aria-label="Pause"]');
  // Dark screen: a tap pauses, two taps leave.
  await page.click('button[aria-label="Dark screen"]');
  await page.click('.dark', { position: { x: 100, y: 100 } });
  await page.waitForSelector('.dark-info:has-text("Paused")');
  await shot('dark-screen');
  await page.dblclick('.dark', { position: { x: 100, y: 100 } });
  assert.equal(await page.isVisible('.dark'), false);
  // The whole video, then the next one in the playlist.
  await page.click('.seg button:has-text("Whole video")');
  assert.equal(await page.isVisible('.loop'), false);
  await page.click('button[aria-label="Next"]');
  await page.waitForSelector('.top h1:has-text("Les courses")');
  await page.waitForSelector('text=No saved loops yet');
  await page.waitForSelector('.frame.started');
  await page.evaluate(() => window.__p.pauseVideo());
  await page.click('a[aria-label="Back"]');
  await page.waitForSelector('.top h1:has-text("Commute")');
  assert.equal(await page.evaluate(() => window.__p), null, 'leaving stops the video');
  await page.click('a[aria-label="Back"]');
  await page.waitForSelector('.go-on:has-text("Les courses")');
  await page.click('.seg button:has-text("All videos")');
  await shot('play');

  // ---- a loop test ----
  await page.click('.tabs a:has-text("Test")');
  await page.waitForSelector('.test-setup');
  assert.equal(await page.inputValue('select[aria-label="Mode"]'), 'meaning', 'no typing needed at first');
  await shot('test-setup');
  await page.click('button:has-text("Start the test")');
  await page.waitForSelector('.btn.choice');
  await page.waitForTimeout(300);
  await shot('test-meaning');
  const right = new Set(LINES.map(([, en]) => en));
  assert.ok(right.has(await page.locator('.btn.choice').first().getAttribute('data-text')));
  await page.click('.btn.choice >> nth=0');
  await page.waitForSelector('.test-result h3');
  await shot('test-checked');
  await page.click('button:has-text("Stop the test")');
  await page.waitForSelector('text=Recent tests');
  assert.equal((await api('GET', '/api/test-results')).results.length, 1, 'the score is saved in Owntube');
  for (const mode of ['gap', 'order', 'fr']) {
    await page.selectOption('select[aria-label="Mode"]', mode);
    await page.click('button:has-text("Start the test")');
    await page.waitForSelector('.test-form');
    await page.waitForTimeout(200);
    await shot(`test-${mode}`);
    await page.click('button:has-text("Stop the test")');
    await page.waitForSelector('.test-setup');
  }

  // ---- dashboard ----
  await page.click('.tabs a:has-text("Dashboard")');
  await page.waitForSelector('text=Counting to one hundred');
  await page.click('button[aria-label^="Mark Counting"]');
  await page.waitForSelector('text=1 of 1 done');
  await page.waitForSelector('button:has-text("Undo")');
  await page.click('button:has-text("Give a task")');
  await page.waitForSelector('dialog[open]');
  await shot('give-task');
  await page.selectOption('dialog select >> nth=0', { label: 'The planets song' });
  await page.selectOption('dialog select >> nth=1', 'weekly');
  await page.selectOption('dialog select >> nth=2', '15');
  await page.click('button:has-text("Give this task")');
  await page.waitForSelector('text=1 of 2 done');
  const before = parseInt(await page.textContent('.row:has-text("min saved") b'), 10);
  await page.click('button:has-text("Change")');
  await page.click('.amounts button:has-text("+15")');
  await page.waitForSelector(`text=${before + 15} min saved`);
  await page.waitForTimeout(2600);
  await shot('dashboard');
  await page.click('.remove >> nth=1');
  await page.click('dialog button:has-text("Remove")');
  await page.waitForSelector('text=1 of 1 done');
  await page.click('.seg button:has-text("Leo")');
  await page.waitForSelector('h2:has-text("Leo")');

  // ---- a child: no dashboard, no test until the parent allows it ----
  const kid = await context();
  await signIn(kid, 'maya@example.com', 'child-pass-1');
  assert.equal(await kid.isVisible('.tabs'), false, 'only Play');
  assert.match(await kid.textContent('.rows'), /Counting/);
  assert.doesNotMatch(await kid.textContent('#view'), /Cartoon|Fun/, 'fun-time videos stay on the website');
  await kid.goto(`${base}/#/dash`);
  await kid.waitForSelector('.top h1:has-text("Play")');

  // ---- log out ----
  await page.click('button[aria-label="Your account"]');
  await page.click('button:has-text("Log out")');
  await page.waitForSelector('input[name=email]');

  assert.deepEqual(errors, []);
  await browser.close();
  phone.close();
  owntube.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  console.log('phone app: all checks passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
