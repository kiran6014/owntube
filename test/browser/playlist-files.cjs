// Browser check of pictures, PDFs and audio in playlists (2026-12-26): adding by
// upload and by dropping, the viewer, the audio player with loops, and the phone
// app. Makes its own files (needs ffmpeg). Not part of `npm test`:
//   node test/browser/playlist-files.cjs [screenshot-folder]
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium, devices } = require('playwright');

(async () => {
  const shots = process.argv[2];
  const { createApp } = await import('../../server.js');
  const { createPhoneServer } = await import('../../phone/server.mjs');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-pf-'));
  const made = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-pf-made-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  const listen = (s) => new Promise((res) => { const x = s.listen(0, '127.0.0.1', () => res(x)); });
  const server = await listen(app);
  const base = `http://127.0.0.1:${server.address().port}`;
  const phone = await listen(createPhoneServer({ owntubeUrl: base }));
  const phoneBase = `http://127.0.0.1:${phone.address().port}`;
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const post = async (url, body) => (await fetch(`${base}${url}`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const { playlist } = await post('/api/playlists', { name: 'Leçon 3 : au marché' });

  // A UTF-8 locale, or Chromium can't read files with accents in their names.
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' }, args: ['--autoplay-policy=no-user-gesture-required'] });
  const file = (name) => path.join(made, name);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1600x1000:d=1', '-frames:v', '1', file('Affiche du marché.jpg')]);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=f=440:d=30', file('Dialogue.mp3')]);
  {
    const p = await browser.newPage();
    await p.setContent([1, 2, 3].map((n) => `<section style="break-after:page;font:22px sans-serif"><h1>Fiche ${n}</h1><p>Complétez les phrases avec le bon article.</p><ol>${'<li>Je voudrais ____ pommes, s’il vous plaît.</li>'.repeat(9)}</ol></section>`).join(''));
    await p.pdf({ path: file('Fiche d’exercices.pdf'), format: 'A4' });
    await p.close();
  }
  await fs.writeFile(file('notes.txt'), 'x');

  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'dark', deviceScaleFactor: shots ? 2 : 1 });
  await ctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: base }]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = (name, p = page) => shots && p.screenshot({ path: path.join(shots, `${name}.png`) });
  const drawn = (p) => p.waitForFunction(() => {
    const c = document.querySelector('.pdf-sheet canvas');
    if (!c?.width || !document.querySelector('.file-error').hidden) return false;
    const d = c.getContext('2d').getImageData(0, 0, c.width, Math.min(c.height, 600)).data;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] && d[i] < 90) return true;
    return false;
  });

  // ---- add three files at once; a wrong one is named ----
  await page.goto(`${base}/#/playlist/${playlist.id}`);
  await page.click('button:has-text("Picture, PDF or audio")');
  await page.setInputFiles('.files-dialog input[type=file]', ['Affiche du marché.jpg', 'Fiche d’exercices.pdf', 'notes.txt'].map(file));
  await page.waitForSelector('.file-list li.bad:has-text("notes.txt")');
  await page.fill('.files-dialog textarea', 'Fais la page 2, puis montre-moi.');
  await shot('add-files');
  await page.click('.file-list li.bad .icon-btn');
  await page.click('.files-dialog button[type=submit]');
  await page.waitForSelector('#playlist-rows .row >> nth=1');
  assert.equal(await page.locator('#playlist-rows .thumb img').count(), 2, 'a picture and the PDF’s first page');

  // ---- drop one on the page ----
  const bytes = (await fs.readFile(file('Dialogue.mp3'))).toString('base64');
  await page.evaluate((b64) => {
    const dt = new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'Dialogue.mp3', { type: 'audio/mpeg' }));
    for (const type of ['dragover', 'drop']) document.querySelector('.rows').dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, bytes);
  await page.waitForSelector('.file-list li:has-text("Dialogue.mp3")');
  await page.click('.files-dialog button[type=submit]');
  await page.waitForSelector('#playlist-rows .row >> nth=2');
  assert.match(await page.textContent('.page-header .sub'), /3 items/);
  await shot('playlist');
  await page.goto(`${base}/#/library`);
  await page.waitForSelector('.empty:has-text("empty")'); // never in the Library

  // ---- picture, then the PDF, page by page ----
  await page.goto(`${base}/#/playlist/${playlist.id}`);
  await page.click('.row:has-text("Affiche") .thumb');
  await page.waitForFunction(() => document.querySelector('.file-image img')?.naturalWidth === 1600);
  await shot('picture');
  await page.click('.file-image');
  assert.ok(await page.evaluate(() => document.querySelector('.file-image').scrollWidth > document.querySelector('.file-image').clientWidth));
  await page.keyboard.press('n');
  await page.waitForSelector('.pdf-count:has-text("1 / 3")');
  await drawn(page);
  await page.keyboard.press('ArrowRight');
  await page.waitForSelector('.pdf-count:has-text("2 / 3")');
  await page.waitForTimeout(400);
  await shot('pdf');
  assert.match(await page.textContent('.file-about'), /page 2/);
  await page.click('[aria-label="Larger"]');
  assert.ok(await page.evaluate(() => document.querySelector('.pdf-sheet').scrollWidth > document.querySelector('.pdf-sheet').clientWidth));
  // Editing the note keeps the page you were on.
  await page.click('.rename-btn');
  await page.fill('#modal textarea', 'Fais la page 2 et la page 3.');
  await page.click('#modal button[type=submit]');
  await page.waitForSelector('.file-about:has-text("la page 3")');
  await page.waitForSelector('.pdf-count:has-text("2 / 3")');

  // ---- audio: speed, a loop, and on in the mini player while reading the PDF ----
  await page.click('.step-btn.next');
  await page.waitForSelector('.player-frame audio');
  await page.waitForFunction(() => document.querySelector('audio').currentTime > 0.3);
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: /^Slower by 0.1/ }).click();
  assert.equal(await page.evaluate(() => document.querySelector('audio').playbackRate), 0.8);
  // Changed in the browser's own menu: the bar follows.
  await page.evaluate(() => { document.querySelector('audio').playbackRate = 1.25; });
  await page.waitForFunction(() => document.querySelector('.speed-bar .pick-btn').textContent === '1.25×');
  await page.evaluate(() => { document.querySelector('audio').currentTime = 5; });
  await page.click('button:text-is("Set A")');
  await page.evaluate(() => { document.querySelector('audio').currentTime = 7; });
  await page.click('button:text-is("Set B")');
  await page.click('[aria-label="Save A-B"]');
  await page.waitForSelector('.loops li');
  await page.click('.loops li .loop-play');
  await page.evaluate(() => { document.querySelector('audio').currentTime = 6.7; });
  await page.waitForFunction(() => document.querySelector('audio').currentTime < 6);
  await shot('audio');
  assert.equal(await page.locator('[aria-label="Subtitle files"], .btn:has-text("Tall frame"):visible, .btn:has-text("Test me"):visible').count(), 0);
  await page.click('.queue-item:has-text("exercices")');
  await page.waitForSelector('.pdf-count');
  assert.equal(await page.evaluate(() => document.querySelector('.player-frame.docked audio')?.paused), false, 'the audio goes on');
  await page.waitForTimeout(400);
  await shot('pdf-with-audio');
  assert.equal(await page.evaluate(() => fetch('/api/library').then((x) => x.json()).then((l) => l.videos.length)), 3);

  // ---- a file that is not there (after a restored backup) says what to do ----
  const lib = await (await fetch(`${base}/api/library`, { headers: { cookie } })).json();
  const pdf = lib.videos.find((v) => v.kind === 'pdf');
  const on = path.join(dataDir, 'files', pdf.file.storedName);
  await fs.rename(on, `${on}.away`);
  await page.goto('about:blank');
  await page.goto(`${base}/#/watch/${pdf.id}?list=${playlist.id}`);
  await page.waitForSelector('.file-error:has-text("not on the server")');
  await page.click('.rename-btn');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('button:has-text("Replace the file")')]);
  await chooser.setFiles(file('Fiche d’exercices.pdf'));
  await page.waitForSelector('.pdf-count:has-text("/ 3")');
  await drawn(page);

  // ---- narrow screen ----
  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(400);
  await shot('pdf-390');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nothing sticks out');

  // ---- the phone app ----
  const pctx = await browser.newContext({ ...devices['iPhone 13'], colorScheme: 'dark' });
  await pctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: phoneBase }]);
  const ph = await pctx.newPage();
  ph.setDefaultTimeout(10000);
  ph.on('pageerror', (e) => errors.push(`phone: ${e.message}`));
  await ph.goto(`${phoneBase}/#/play/${playlist.id}`);
  await ph.waitForSelector('.row:has-text("exercices")');
  await shot('phone-playlist', ph);
  await ph.click('.row:has-text("exercices")');
  await drawn(ph);
  await shot('phone-pdf', ph);
  await ph.click('[aria-label="Next"]');
  await ph.waitForSelector('.audio-face:has-text("Dialogue")');
  await ph.waitForSelector('.loop');
  await ph.waitForTimeout(500);
  await shot('phone-audio', ph);
  await ph.goto(`${phoneBase}/#/play/${playlist.id}`);
  await ph.click('.row:has-text("Affiche")');
  await ph.waitForFunction(() => document.querySelector('.file-image img')?.naturalWidth === 1600);

  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  phone.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  await fs.rm(made, { recursive: true, force: true });
  console.log('Playlist files: all good.');
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
