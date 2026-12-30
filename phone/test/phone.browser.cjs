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
// A tall reel in a stand-in for Facebook's player. Like an iPhone it ignores
// play() after a pause, until you tap inside its own frame.
const FB_STUB = `
const subs = {};
window.FB = { init() {}, Event: { subscribe: (n, f) => { subs[n] = f; }, unsubscribe() {} }, XFBML: { parse(host) {
  const el = host.querySelector('.fb-video'); const f = document.createElement('iframe'); f.srcdoc = '<body style="margin:0;height:100vh;background:linear-gradient(#654,#246)">';
  f.style.cssText = 'width:400px;height:711px;border:0'; el.append(f);
  let t = 0, muted = false, st = 0, stopped = false; const on = {}; const emit = (n) => on[n] && on[n](); setInterval(() => { if (st) t += 0.1; }, 100);
  const go = () => { st = 1; emit('startedPlaying'); }; const halt = () => { st = 0; stopped = true; emit('paused'); };
  f.addEventListener('load', () => f.contentDocument.addEventListener('click', () => (st ? halt() : go()))); window.__fb = { time: () => t, made: (window.__fb?.made || 0) + 1 };
  const p = { subscribe: (n, f) => { on[n] = f; return { release() {} }; }, getCurrentPosition: () => t, getDuration: () => 60, seek: (x) => { t = x; }, play: () => stopped || go(), pause: halt, isMuted: () => muted, unmute() {}, getVolume: () => 1, setVolume() {} };
  setTimeout(() => { subs['xfbml.ready']({ type: 'video', id: el.id, instance: p }); p.play(); }, 100);
} } };
window.fbAsyncInit();`;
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
  const reel = (await api('POST', '/api/videos/facebook', { url: 'https://www.facebook.com/reel/1234567890123456', title: 'A reel' })).video;
  const drive = (await api('POST', '/api/videos/drive', { url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view', title: 'From Drive' })).video;
  const cut = await video('fghijklmnop', 'Cut-off names');
  await api('POST', `/api/videos/${cut.id}/loops`, { a: 5, b: 8, label: 'Une phrase très longue…' });
  const bare = await video('ghijklmnopq', 'Bare loops');
  await api('POST', `/api/videos/${bare.id}/loops`, { a: 5, b: 8, label: 'Sentence 1' });
  const french = await video('hijklmnopqr', 'French only');
  await api('POST', `/api/videos/${french.id}/loops`, { a: 5, b: 8, fr: 'Je reste.' });
  await api('PUT', '/api/admin/explain/engine', { engine: 'google' }); // Explain opens Google's page here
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
    await ctx.route(/^https:\/\//, (rt) => (rt.request().url().includes('connect.facebook.net') ? rt.fulfill({ contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: FB_STUB }) : rt.request().url().includes('iframe_api') ? rt.fulfill({ contentType: 'application/javascript', body: STUB }) : rt.abort()));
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
  assert.deepEqual(await page.locator('.tabs a').allTextContents(), ['Play', 'Test', 'Words', 'Dashboard']);
  assert.deepEqual(await page.locator('.seg button').allTextContents(), ['With subtitles', 'With loops', 'Playlists']);
  assert.deepEqual(await page.locator('.rows .row b').allTextContents(), ['Un matin à la gare : dialogue lent avec sous-titres'], 'videos with subtitles first');
  await shot('home-subtitles');
  await page.click('.seg button:has-text("With loops")');
  assert.equal(await page.locator('.rows .row').count(), 4);
  assert.deepEqual(await page.locator('.rows .row:has-text("No English text yet") b').allTextContents(), ['French only']);
  await shot('home-loops');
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
  assert.equal(await page.textContent('.cap-fr'), LINES[1][0]);
  assert.equal(await page.textContent('.cap-en'), LINES[1][1]);
  await page.waitForTimeout(400);
  // Only the list of loops scrolls: the page, picture, text, buttons and controls stay.
  const places = () => page.evaluate(() => ['.top', '.frame', '.cap-fr', '.cap-tools:not([hidden])', '.modes', '.picks', '.controls-bar'].map((x) => Math.round(document.querySelector(`.watch ${x}`).getBoundingClientRect().top)));
  const fixed = await places();
  const scrolled = await page.evaluate(() => {
    const list = document.querySelector('.loop-rows');
    list.scrollTo(0, 9999);
    document.querySelector('.watch').scrollTo(0, 9999);
    window.scrollTo(0, 9999);
    return { list: list.scrollTop, watch: document.querySelector('.watch').scrollTop, page: window.scrollY, height: list.clientHeight };
  });
  assert.ok(scrolled.list > 0 && scrolled.watch === 0 && scrolled.page === 0, JSON.stringify(scrolled));
  assert.deepEqual(await places(), fixed);
  if (process.env.DEBUG) console.log(fixed, scrolled);
  await shot('player');
  await page.waitForSelector('.now:has-text("Loop 3 of 6 · 1/2")');
  await page.click('button[aria-label="Next"]');
  await page.waitForSelector('.now:has-text("Loop 4 of 6")');
  await page.click('button[aria-label="Pause"]');
  const at = await page.evaluate(() => window.__p.getCurrentTime());
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.__p.getCurrentTime()), at, 'stays paused');
  // Explain: a link to Google AI Mode with the prompt and both lines.
  const google = new URL(await page.getAttribute('.captions a:has-text("Explain")', 'href'));
  assert.equal(google.origin + google.pathname + google.searchParams.get('udm'), 'https://www.google.com/search50');
  assert.match(google.searchParams.get('q'), /^Act as my French tutor/);
  assert.ok(google.searchParams.get('q').endsWith(`French: ${LINES[3][0]}\nEnglish: ${LINES[3][1]}`));
  // A saved explanation opens at once instead of Google.
  const { videos: [first] } = await api('GET', `/api/library`).then((l) => ({ videos: l.videos.filter((v) => v.id === v1.id) }));
  await api('PUT', `/api/admin/explain/videos/${v1.id}/loops/${first.loops[3].id}`, { text: '**Full Translation:** The answer.\n**Word-by-Word Breakdown:**\n- **Je** *(zhuh)* — I\n  - The basic pronoun.\n**How to Use It:**\n- **Je prends un café.** — I am having a coffee.' });
  const here = page.url();
  await page.reload();
  await page.waitForSelector('.captions a:has-text("Explain")');
  await page.click('.loop-rows li:nth-child(4) .loop');
  await page.click('.captions a:has-text("Explain ✓")');
  await page.waitForSelector('dialog .explanation li li:has-text("The basic pronoun")');
  await page.waitForTimeout(300);
  await shot('saved-explanation');
  assert.equal(page.url(), here, 'nothing else was opened');
  await page.click('dialog button:has-text("Close")');
  await api('DELETE', `/api/admin/explain/videos/${v1.id}/loops/${first.loops[3].id}`);
  await page.reload();
  await page.click('.loop-rows li:nth-child(4) .loop');
  await page.waitForSelector('button.big[aria-label="Pause"]');
  await page.click('button.big[aria-label="Pause"]');
  // Subtitles: text size, hiding the English, only text.
  const size = () => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.cap-fr')).fontSize));
  const small = await size();
  await page.click('button[aria-label="Larger text"]');
  assert.ok((await size()) > small);
  await page.click('.cap-en');
  assert.equal(await page.textContent('.cap-en'), 'Show English');
  await page.click('.cap-en');
  assert.equal(await page.textContent('.cap-en'), LINES[3][1]);
  await page.click('button:has-text("Only text")');
  assert.equal(await page.isVisible('.loop'), false);
  assert.ok((await page.locator('.frame').boundingBox()).height < 80);
  await shot('only-text');
  await page.click('button:has-text("Show video")');
  assert.equal(await page.isVisible('.loop >> nth=3'), true);
  await page.click('button[aria-label="Play"]');
  await page.waitForSelector('button.big[aria-label="Pause"]');
  const [tab] = await Promise.all([page.context().waitForEvent('page'), page.click('.captions a:has-text("Explain")')]);
  await tab.close();
  await page.click('button.big[aria-label="Play"]'); // Explain paused it
  await page.waitForSelector('button.big[aria-label="Pause"]');
  // The list scrolls to the loop that plays, so tap by script here.
  const tapPart = (sel) => page.locator(sel).evaluate((b) => b.click());
  // Half a loop: the English is hidden until you ask, then the whole loop once.
  await tapPart('.halves button[aria-label="French half"]');
  await page.selectOption('select[aria-label="Repeat"]', '10');
  await tapPart('.loop >> nth=1'); // 7 to 8 s
  await page.waitForSelector('.now:has-text("Loop 2 of 6 · 2/10")');
  assert.ok((await page.evaluate(() => window.__p.getCurrentTime())) < 7.8, 'only the first half');
  assert.equal(await page.textContent('.cap-fr'), LINES[1][0]);
  assert.equal(await page.isVisible('.cap-en'), false);
  assert.equal(await page.isVisible('.cover'), true);
  assert.equal(await page.isVisible('.captions a:has-text("Explain")'), true, 'Explain stays while you guess');
  assert.ok(!(await page.textContent('#view')).includes(LINES[1][1]), 'the answer is nowhere on the screen');
  await page.waitForTimeout(400);
  await shot('half');
  await page.click('button:has-text("Show the English")');
  assert.equal(await page.textContent('.cap-en'), LINES[1][1]);
  assert.equal(await page.isVisible('.cover'), false);
  await page.click('button:has-text("Play the full loop")');
  await page.waitForSelector('.now:has-text("full loop")');
  await shot('half-answer');
  await page.waitForSelector('.now:has-text("Loop 3 of 6 · 1/10")');
  assert.equal(await page.isVisible('.cap-en'), false, 'the next loop is a new guess');
  await tapPart('.halves button[aria-label="English half"]');
  await page.waitForSelector('button:has-text("Show the French")');
  assert.equal(await page.isVisible('.cap-fr'), false);
  await tapPart('.halves button:has-text("Whole loop")');
  assert.equal(await page.isVisible('.cap-fr'), true);
  // Dark screen: a tap pauses, two taps leave.
  await page.click('button[aria-label="Dark screen"]');
  await page.click('.dark', { position: { x: 100, y: 100 } });
  await page.waitForSelector('.dark-info:has-text("Paused")');
  await shot('dark-screen');
  await page.dblclick('.dark', { position: { x: 100, y: 100 } });
  assert.equal(await page.isVisible('.dark'), false);
  // The whole video, then the next one in the playlist.
  await page.click('.seg button[aria-label="Whole video"]');
  assert.equal(await page.isVisible('.loop'), false);
  await page.click('button[aria-label="Next"]');
  await page.waitForSelector('.top h1:has-text("Les courses")');
  await page.waitForSelector('.frame.started');
  // No loops: the picture fills the screen and the controls go away by themselves.
  assert.equal((await page.locator('.frame').boundingBox()).height, page.viewportSize().height);
  assert.doesNotMatch(await page.textContent('#view'), /No saved loops/);
  await shot('full-controls');
  await page.waitForSelector('.watch.idle', { state: 'attached' });
  await page.waitForTimeout(400);
  await shot('full');
  await page.click('.shield', { position: { x: 180, y: 300 } });
  await page.waitForSelector('.watch:not(.idle)', { state: 'attached' });
  await page.evaluate(() => window.__p.pauseVideo());
  await page.click('a[aria-label="Back"]');
  await page.waitForSelector('.top h1:has-text("Commute")');
  assert.equal(await page.evaluate(() => window.__p), null, 'leaving stops the video');
  await page.click('a[aria-label="Back"]');
  await page.waitForSelector('.go-on:has-text("Les courses")');
  await shot('play');

  // ---- a Facebook reel and a Drive video use the whole screen ----
  await page.goto(`${base}/#/v/${reel.id}`);
  await page.waitForSelector('.frame.started');
  await page.waitForTimeout(300);
  const box = await page.locator('.fb-host iframe').boundingBox();
  const { width, height } = page.viewportSize();
  assert.ok(Math.abs(box.width - width) < 2 || Math.abs(box.height - height) < 2, 'the reel is as large as fits');
  assert.ok(box.width <= width + 1 && box.height <= height + 1 && box.x >= -1 && box.y >= -1, 'and not cut off');
  await page.waitForSelector('.watch.idle', { state: 'attached' });
  await page.waitForTimeout(400);
  await shot('reel');
  // The phone's own button pauses it; "play" is then ignored, so say what to do.
  await page.click('.peek');
  await page.waitForSelector('.watch:not(.idle)', { state: 'attached' });
  await page.click('button.big[aria-label="Pause"]');
  await page.click('button.big[aria-label="Play"]');
  await page.waitForSelector('.start-hint:has-text("Tap the video to go on")');
  await shot('reel-stuck');
  const tapVideo = () => page.touchscreen.tap(width / 2, height / 2);
  await tapVideo();
  await page.waitForSelector('button.big[aria-label="Pause"]');
  assert.equal(await page.isVisible('.start-hint'), false);
  await page.waitForSelector('.watch.idle', { state: 'attached' });
  await tapVideo(); // pauses, and the controls come back
  await page.waitForSelector('.watch:not(.idle) button.big[aria-label="Play"]');
  await page.click('button.big[aria-label="Play"]');
  await page.waitForSelector('.start-hint:has-text("Tap the video to go on")');
  const stoppedAt = await page.evaluate(() => window.__fb.time());
  await page.click('button.big[aria-label="Play"]'); // again: a fresh player, same second
  await page.waitForSelector('button.big[aria-label="Pause"]');
  assert.equal(await page.evaluate(() => window.__fb.made), 2);
  assert.ok((await page.evaluate(() => window.__fb.time())) >= stoppedAt);
  await page.click('a[aria-label^="Home"]');
  await page.waitForSelector('.top h1:has-text("Play")');
  // Loops whose text a test can't use, and loops without any text.
  await page.goto(`${base}/#/v/${cut.id}`);
  await page.waitForSelector('.cap-fr:has-text("Une phrase très longue…")');
  await page.goto(`${base}/#/v/${french.id}`);
  await page.waitForSelector('.cap-fr:has-text("Je reste.")');
  assert.equal(await page.isVisible('.no-en'), true);
  await shot('no-english');
  await page.goto(`${base}/#/v/${bare.id}`);
  await page.waitForSelector('.cap-none:has-text("no subtitle text yet")');
  await page.waitForSelector('.frame.started');
  await shot('no-text');
  await page.goto(`${base}/#/v/${drive.id}`);
  await page.waitForSelector('.watch.plain', { state: 'attached' });
  assert.ok((await page.locator('.stage iframe').boundingBox()).height > height - 80);
  // From the Home Screen there is no browser bar, so more loops fit; a small iPhone has less.
  for (const [name, w, hh] of [['player-home-screen', 390, 844], ['player-small', 375, 667], ['player-narrow', 320, 568]]) {
    await page.setViewportSize({ width: w, height: hh });
    await page.goto(`${base}/#/play`);
    await page.goto(`${base}/#/v/${v1.id}`);
    await page.waitForSelector('.frame.started');
    await page.click('.seg button[aria-label^="Loops"]');
    await page.waitForTimeout(500);
    if (w >= 375) assert.ok(await page.evaluate(() => document.querySelector('.modes').offsetHeight < 50 && [...document.querySelectorAll('.modes button')].every((b) => b.scrollWidth <= b.clientWidth)), `${name}: one line, nothing cut off`);
    await shot(name);
    assert.ok((await page.locator('.loop-rows').boundingBox()).height >= 72, `${name}: room for the list`);
  }
  // Lying on its side: the picture and the text side by side.
  await page.setViewportSize({ width: 750, height: 342 });
  await page.goto(`${base}/#/v/${v1.id}`);
  await page.waitForSelector('.frame.started');
  await page.waitForTimeout(300);
  assert.ok((await page.locator('.loop-rows').boundingBox()).height >= 72, 'on its side: room for the list');
  await shot('landscape');
  await page.setViewportSize({ width, height });
  await page.goto(`${base}/#/play`);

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

  // ---- notes: add one while a loop plays, green button, all notes, back to the loop ----
  await page.goto(`${base}/#/v/${v1.id}?loop=${(await api('GET', '/api/library')).videos.find((v) => v.id === v1.id).loops[1].id}`);
  await page.waitForFunction(() => window.__p && window.__p.getPlayerState() === 1);
  await page.waitForTimeout(600);
  assert.equal(await page.locator('.notes-btn.has').count(), 0);
  await page.waitForFunction(() => !document.querySelector('#toasts > *'));
  await page.click('.notes-btn');
  const sheet = page.locator('.notes-sheet');
  assert.match(await sheet.textContent(), /Elle aime le café\..*No notes for this video yet/s);
  await sheet.getByRole('button', { name: /^Add note at 0:0/ }).click();
  await sheet.locator('.note').waitFor();
  await sheet.getByLabel('Note', { exact: true }).fill('le café: coffee, but also the place');
  await sheet.getByRole('button', { name: /^Add note at/ }).click();
  await page.waitForFunction(() => document.querySelectorAll('.notes-sheet .note').length === 2);
  await shot('notes-sheet');
  await sheet.getByRole('button', { name: 'Close' }).click();
  assert.equal(await page.locator('.notes-btn.has').count(), 1);
  await page.waitForFunction(() => window.__p.getPlayerState() === 1); // it goes on
  await shot('notes-button');
  await page.goto(`${base}/#/play`);
  await page.click('.notes-link');
  await page.waitForSelector('.notes-group');
  assert.equal(await page.locator('.note').count(), 2);
  await page.fill('input[type=search]', 'place');
  assert.equal(await page.locator('.note').count(), 1);
  await shot('notes-all');
  await page.click('.note a.time');
  await page.waitForFunction(() => /Loop 2 of/.test(document.querySelector('.now')?.textContent || ''));
  await api('POST', `/api/videos/${v2.id}/notes`, { text: 'here', time: 40 });
  await page.goto(`${base}/#/notes`);
  await page.reload();
  await page.click('.note a.time >> nth=0');
  await page.waitForFunction(() => window.__p && window.__p.getCurrentTime() >= 39.9);
  await page.goto(`${base}/#/v/${drive.id}`);
  await page.click('.notes-btn');
  await sheet.getByRole('button', { name: 'Add note', exact: true }).click();
  await sheet.getByText('Write something first.').waitFor();
  await page.goto(`${base}/#/play`);
  await page.waitForSelector('.rows');
  assert.equal(await page.locator('.notes-sheet').count(), 0, 'leaving the video closes it');

  // ---- a new version: loaded when you come back to the app; the cache button ----
  await page.evaluate(() => { window.__old = true; });
  await page.route('**/version', (rt) => rt.fulfill({ body: 'ffffffff' }));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => !window.__old && document.querySelector('.top'));
  await page.evaluate(() => { window.__old = true; });
  await page.click('button[aria-label="Your account"]');
  await page.waitForSelector('.version:has-text("Version ffffffff")');
  await shot('account');
  await page.click('button:has-text("Clear cache and reload")');
  await page.waitForFunction(() => !window.__old && document.querySelector('.top'));
  assert.equal(await page.isVisible('input[name=email]'), false, 'still logged in');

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
