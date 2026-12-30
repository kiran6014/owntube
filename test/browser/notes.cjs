// Browser check of notes with pictures: a real tab capture, a stand-in for
// YouTube's player and one for OneDrive.
//   node test/browser/notes.cjs [folder for screenshots]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

// The picture is split in four colours. Paused, it has a white title bar over it, as on YouTube.
const STUB = `
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = opts.playerVars.start || 0, st = 1, rate = 1, muted = false; const dur = 1800;
  const f = document.createElement('iframe'); f.style.border = '0';
  f.srcdoc = '<body style="margin:0;height:100vh;overflow:hidden;background:conic-gradient(from 0deg,#2a6f97 25%,#c0392b 0 50%,#1e8449 0 75%,#b9770e 0)"><div id="t" style="display:none;position:absolute;inset:0 0 auto;height:30vh;background:#fff"></div><p style="position:absolute;bottom:6vh;width:100%;margin:0;text-align:center;font:bold 6vh sans-serif;color:#fff;text-shadow:0 2px 6px #000">Je prends le train à huit heures.</p></body>';
  el.replaceWith(f);
  window.__pauses = 0;
  const bar = (on) => { const d = f.contentDocument && f.contentDocument.getElementById('t'); if (d) d.style.display = on ? 'block' : 'none'; };
  const set = (s) => { if (s !== st) { st = s; if (s === 2) { window.__pauses += 1; bar(true); } else setTimeout(() => st === 1 && bar(false), 800); opts.events.onStateChange({ data: s }); } };
  setInterval(() => { if (st === 1) t = Math.min(dur, t + 0.05 * rate); }, 50);
  Object.assign(this, { getCurrentTime: () => t, getDuration: () => dur, seekTo: (x) => { t = x; }, playVideo: () => set(1), pauseVideo: () => set(2), getPlayerState: () => st,
    setPlaybackRate: (r) => { rate = r; }, getPlaybackRate: () => rate, getAvailablePlaybackRates: () => [1], mute() { muted = true; }, unMute() { muted = false; }, isMuted: () => muted, setVolume() {}, getVolume: () => 100,
    loadModule() {}, unloadModule() {}, setOption() {}, destroy() { f.remove(); } });
  window.__p = this; setTimeout(() => opts.events.onReady(), 50);
} };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 20);`;
const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 45);
const BLUE = [42, 111, 151], RED = [192, 57, 43], GREEN = [30, 132, 73], AMBER = [185, 119, 14];

(async () => {
  const shots = process.argv[2];
  const { createApp } = await import('../../server.js');
  const { CLIENT, fakeOneDrive } = await import('../fake-onedrive.js');
  const drive = await fakeOneDrive();
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-notes-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {}, warn() {}, error: console.error }, onedrive: drive.options });
  const server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const post = async (url, body) => (await fetch(base + url, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const { video } = await post('/api/videos/youtube', { url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Une matinée à la gare' });
  const { video: other } = await post('/api/videos/youtube', { url: 'https://www.youtube.com/watch?v=bcdefghijkl', title: 'Les courses au marché' });
  await post(`/api/videos/${video.id}/loops`, { a: 20, b: 60, fr: 'Je prends le train à huit heures.', en: 'I take the train at eight.' });
  await post(`/api/videos/${video.id}/loops`, { a: 60, b: 90, fr: 'Le quai est au bout du couloir.', en: 'The platform is at the end of the hallway.' });
  const notes = async (id = video.id) => (await (await fetch(`${base}/api/library`, { headers: { cookie } })).json()).videos.find((v) => v.id === id).notes;

  const browser = await chromium.launch({ channel: 'chromium', args: ['--auto-accept-this-tab-capture', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 860 }, deviceScaleFactor: shots ? 2 : 1 });
  await ctx.addCookies([{ name: cookie.split('=')[0], value: cookie.slice(cookie.indexOf('=') + 1), url: base }]);
  await ctx.route('**/iframe_api*', (route) => route.fulfill({ contentType: 'text/javascript', body: STUB }));
  await ctx.route(/ytimg\.com/, (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#355"/></svg>' }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack));
  const shot = async (name, target = page) => shots && target.screenshot({ path: path.join(shots, `${name}.png`) });
  const at = (t) => page.evaluate((x) => { window.__p.seekTo(x); window.__p.playVideo(); }, t);
  /** The size of a saved picture and its colour at places given as shares of it. */
  const look = (id, spots) => page.evaluate(async ([url, places]) => {
    const img = await createImageBitmap(await (await fetch(url)).blob());
    const c = new OffscreenCanvas(img.width, img.height).getContext('2d');
    c.drawImage(img, 0, 0);
    return { w: img.width, h: img.height, colours: places.map(([x, y]) => [...c.getImageData(Math.floor(x * img.width), Math.floor(y * img.height), 1, 1).data].slice(0, 3)) };
  }, [`/api/admin/notes/${id}/picture`, spots]);

  // ---- not set up: no cloud, no green tab; a note still works without a picture ----
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.waitForFunction(() => window.__p);
  assert.equal(await page.locator('.topbar .drive-icon').isVisible(), false);
  assert.equal(await page.locator('.side-tab.has').count(), 0);
  await at(25);
  await page.keyboard.press('n');
  await page.locator('dialog.snip').waitFor();
  assert.match(await page.locator('dialog.snip .notice').textContent(), /not connected yet/);
  await page.locator('dialog.snip').getByRole('link', { name: 'Set it up in Settings' }).click();

  // ---- Settings: connect with a code, choose a folder ----
  const panel = page.locator('#onedrive');
  await panel.getByLabel(/Application \(client\) ID/).waitFor();
  await shot('settings-setup', panel);
  await panel.getByLabel(/Application \(client\) ID/).fill(CLIENT);
  await panel.getByRole('button', { name: /Connect/ }).click();
  await panel.getByText('ABCD1234').waitFor();
  await shot('settings-code', panel);
  drive.approved = true;
  await panel.getByRole('button', { name: /Choose|Change/ }).first().waitFor();
  await page.locator('.topbar .drive-icon[data-state=ok]').waitFor();
  await panel.getByRole('button', { name: /Choose|Change/ }).first().click();
  await page.locator('.drive-folders').waitFor();
  await shot('settings-folder');
  await page.keyboard.press('Escape');
  await shot('settings-connected', panel);

  // ---- N: pause, picture without YouTube's title, a part, text ----
  await page.goto(`${base}/#/watch/${video.id}`);
  await page.waitForFunction(() => window.__p);
  await at(30);
  await page.waitForTimeout(1200);
  await page.keyboard.press('n');
  const dialog = page.locator('dialog.snip');
  await dialog.locator('canvas').waitFor({ timeout: 20_000 });
  assert.equal(await page.evaluate(() => window.__p.getPlayerState()), 2, 'paused while you write');
  assert.equal(await page.evaluate(() => window.__p.isMuted()), false, 'the sound is back');
  const box = await dialog.locator('canvas').boundingBox();
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.05);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.95, box.y + box.height * 0.45, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.type('prendre le train: to take the train');
  assert.match(await dialog.locator('.snip-info').textContent(), /Selected part/);
  await shot('snip');
  await page.keyboard.press('Enter');
  await dialog.waitFor({ state: 'detached' });
  await page.waitForFunction(() => window.__p.getPlayerState() === 1);
  let [n1] = await notes();
  assert.ok(Math.abs(n1.time - 31.2) < 1.2, `time ${n1.time}`);
  assert.equal(n1.line.fr, 'Je prends le train à huit heures.');
  let seen = await look(n1.id, [[0.5, 0.1], [0.1, 0.5], [0.9, 0.5]]);
  assert.ok(seen.colours.every((c) => near(c, BLUE)), `the selected part only, without the title: ${JSON.stringify(seen)}`);
  assert.ok(Math.abs(seen.w / seen.h - 16 / 9) < 0.06);

  // ---- the tab is green, open or not ----
  const notesTab = page.getByRole('tab', { name: /^Notes/ });
  assert.equal(await notesTab.evaluate((e) => getComputedStyle(e).backgroundColor), 'rgb(57, 255, 20)');
  await page.getByRole('tab', { name: /^Loops/ }).click();
  assert.equal(await notesTab.evaluate((e) => getComputedStyle(e).backgroundColor), 'rgb(57, 255, 20)');
  assert.equal(await page.locator('.notes-box').isVisible(), false);

  // ---- C: the whole picture, the video never stops ----
  await at(64);
  const before = await page.evaluate(() => window.__pauses);
  await page.waitForTimeout(1000);
  await page.keyboard.press('c');
  await page.getByText(/📸 Saved/).waitFor();
  assert.equal(await page.evaluate(() => window.__pauses), before, 'never paused');
  assert.equal(await page.evaluate(() => window.__p.getPlayerState()), 1);
  const n2 = (await notes()).find((n) => n.time > 60);
  assert.equal(n2.line.fr, 'Le quai est au bout du couloir.');
  seen = await look(n2.id, [[0.75, 0.2], [0.75, 0.7], [0.25, 0.7], [0.25, 0.2], [0.01, 0.02], [0.99, 0.98]]);
  // 480 lines, or fewer when the video is smaller than that on the screen: never made larger.
  const shownAs = await page.locator('.player-frame').boundingBox();
  assert.ok(seen.h <= 480 && seen.h >= Math.min(480, shownAs.height) - 3, `${seen.h} of ${shownAs.height}`);
  assert.ok(Math.abs(seen.w / seen.h - 16 / 9) < 0.02, `${seen.w} × ${seen.h}`);
  [BLUE, RED, GREEN, AMBER, AMBER, RED].forEach((c, i) => assert.ok(near(seen.colours[i], c), `corner ${i}: ${seen.colours[i]}`));

  // ---- size from Settings; OneDrive away: cloud, and the picture waits ----
  await notesTab.click();
  drive.down = true;
  await page.getByRole('button', { name: '📸 Snapshot' }).last().click();
  await page.locator('.notes-unsaved li').waitFor();
  await page.locator('.topbar .drive-icon[data-state=problem]').waitFor();
  await shot('problem');
  assert.equal((await notes()).length, 2);
  await page.evaluate((id) => { location.hash = `#/watch/${id}`; }, other.id);
  await page.locator('.notes-unsaved li').waitFor({ state: 'detached' });
  await page.evaluate((id) => { location.hash = `#/watch/${id}`; }, video.id);
  await page.locator('.notes-unsaved li').waitFor();
  drive.down = false;
  await page.locator('.notes-unsaved').getByRole('button', { name: 'Try again' }).click();
  await page.locator('.notes-unsaved li').waitFor({ state: 'detached' });
  await page.locator('.topbar .drive-icon[data-state=ok]').waitFor();
  assert.equal((await notes()).length, 3);

  // ---- ⏱ only the time ----
  await at(75);
  await page.getByRole('button', { name: '⏱ Time' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.notes-box .note').length === 4);
  const timed = (await notes()).find((n) => !n.picture);
  assert.equal(timed.text, '');
  assert.equal(timed.line.en, 'The platform is at the end of the hallway.');
  await page.waitForFunction(() => [...document.querySelectorAll('.notes-box .note-picture img')].every((i) => i.naturalWidth > 0));
  await page.waitForFunction(() => !document.querySelector('#toasts > *'));
  await shot('watch');
  await page.locator('.notes-box .note .time-link').first().click();
  assert.ok(Math.abs(await page.evaluate(() => window.__p.getCurrentTime()) - (await notes())[0].time) < 1);

  // ---- full screen: the note window lies over the video ----
  await page.evaluate(() => document.querySelector('.player-frame').requestFullscreen?.());
  await page.waitForTimeout(400);
  await page.keyboard.press('n');
  await dialog.locator('canvas').waitFor({ timeout: 20_000 });
  assert.equal(await dialog.isVisible(), true);
  await dialog.getByRole('button', { name: '⏱ Time only' }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.evaluate(() => document.fullscreenElement && document.exitFullscreen());
  assert.equal((await notes()).length, 5);

  // ---- the Notes page: all videos, search, picture, word, change, delete ----
  await post(`/api/videos/${other.id}/notes`, { text: 'une botte de radis', time: 12 });
  await page.goto(`${base}/#/notes`);
  await page.reload();
  await page.locator('.notes-group').nth(1).waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('.note-picture img')].every((i) => i.naturalWidth > 0));
  await shot('notes-page');
  await page.getByLabel('Search your notes').fill('RADIS');
  assert.equal(await page.locator('.note').count(), 1);
  await page.getByLabel('Search your notes').fill('a huit heures');
  assert.ok(await page.locator('.note').count() >= 1, 'finds the subtitle, accents or not');
  await page.getByLabel('Search your notes').fill('');
  await page.getByRole('button', { name: /With a picture/ }).click();
  assert.equal(await page.locator('.note').count(), 3);
  await page.locator('.note-picture').first().click();
  await page.locator('.note-view img').waitFor();
  assert.match(await page.locator('.note-view').textContent(), /In OneDrive: \/Owntube notes\//);
  await page.getByRole('button', { name: 'Close' }).click();
  await page.locator('.note').first().getByRole('button', { name: 'Add a word to the vocabulary' }).click();
  await page.locator('.vocab-dialog').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.note').first().getByRole('button', { name: /Delete/ }).click();
  await page.locator('#modal').getByRole('button', { name: 'Delete' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.note').length === 2);
  assert.equal([...drive.items.values()].filter((x) => x.bytes).length, 2);
  await page.locator('.note .time-link').first().click();
  await page.waitForFunction(() => location.hash.startsWith('#/watch/'));

  // ---- no sideways scroll, at a phone's width and a laptop's ----
  for (const width of [390, 768, 1300]) {
    await page.setViewportSize({ width, height: 860 });
    for (const where of ['#/notes', `#/watch/${video.id}`, '#/settings']) {
      await page.evaluate((w) => { location.hash = w; }, where);
      await page.waitForTimeout(500);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(over <= 0, `${where} at ${width}: ${over} px too wide`);
    }
  }
  assert.deepEqual(errors, []);
  await browser.close();
  server.closeAllConnections();
  server.close();
  drive.close();
  console.log('ok: notes');
})().catch((err) => { console.error(err); process.exit(1); });
