// Browser check of auto loops from YouTube captions (2026-12-21): the
// "Owntube loops" bookmark run on a stand-in for a YouTube watch page (same
// player calls as the real one: getPlayerResponse, loadVideoById, captions
// loaded by the player from /api/timedtext), the loop helper window, a dry
// run, a real run, and the Settings panel.
// Not part of `npm test` (needs Playwright):
//   node test/browser/caption-loops.cjs [screenshot-folder]
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const fixture = require('../fixtures/driving-story.json');

// One video with the chapters and captions, one without French captions, one without chapters.
const VIDEOS = {
  aaaaaaaaaaa: { title: 'Driving story', description: fixture.description, length: fixture.duration, tracks: [{ languageCode: 'en', kind: 'asr' }, { languageCode: 'fr', kind: 'asr' }], cues: fixture.cues },
  bbbbbbbbbbb: { title: 'English only', description: fixture.description, length: 900, tracks: [{ languageCode: 'en', kind: 'asr' }], cues: [] },
  ccccccccccc: { title: 'No chapters', description: 'A story.', length: 600, tracks: [{ languageCode: 'fr' }], cues: fixture.cues },
};

const WATCH = (videos) => `<!doctype html><title>YouTube</title><body><div id="movie_player"></div><script>
const VIDEOS = ${JSON.stringify(videos)};
let current = 'zzzzzzzzzzz', ready = 'zzzzzzzzzzz', muted = false;
const p = document.getElementById('movie_player');
p.getPlayerResponse = () => {
  const v = VIDEOS[ready];
  if (!v) return { videoDetails: { videoId: ready, title: 'Start page', shortDescription: '', lengthSeconds: '60' }, playabilityStatus: { status: 'OK' } };
  return { videoDetails: { videoId: ready, title: v.title, shortDescription: v.description, lengthSeconds: String(v.length) }, playabilityStatus: { status: 'OK' },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: v.tracks.map((t) => ({ ...t, baseUrl: '/api/timedtext?v=' + ready + '&lang=' + t.languageCode + '&exp=xpe' })) } } };
};
p.loadVideoById = (id) => { current = id; setTimeout(() => { ready = id; }, 400); };
p.mute = () => { muted = true; }; p.pauseVideo = () => {}; p.playVideo = () => {}; p.loadModule = () => {};
// Like YouTube: no captions are asked for during an advert, or twice for a video already played.
const asked = new Set();
p.setOption = (mod, opt, track) => {
  if (!track || !track.languageCode || p.classList.contains('ad-showing') || asked.has(current)) return;
  asked.add(current);
  setTimeout(() => fetch('/api/timedtext?v=' + current + '&lang=' + track.languageCode + '&exp=xpe&pot=TOKEN&fmt=srv3'), 300);
};
window.__advert = (ms) => { p.classList.add('ad-showing'); setTimeout(() => p.classList.remove('ad-showing'), ms); };
window.__muted = () => muted;
</script></body>`;

(async () => {
  const shots = process.argv[2];
  const { createApp } = await import('../../server.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-caption-loops-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  const server = await new Promise((res) => {
    const s = app.listen(0, '127.0.0.1', () => res(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const J = { cookie, 'Content-Type': 'application/json' };
  const post = async (url, body) => (await fetch(`${base}${url}`, { method: 'POST', headers: J, body: JSON.stringify(body) })).json();
  const ids = {};
  for (const [yt, v] of Object.entries(VIDEOS)) ids[yt] = (await post('/api/videos/youtube', { url: `https://www.youtube.com/watch?v=${yt}`, title: v.title })).video.id;
  // A video with your own loop: must stay untouched.
  const mine = (await post('/api/videos/youtube', { url: 'https://www.youtube.com/watch?v=ddddddddddd', title: 'My own loops' })).video;
  await post(`/api/videos/${mine.id}/loops`, { a: 3, b: 7, label: 'mine' });

  // The three story videos are in a playlist; the one with your own loops and one more are not.
  const pl = (await post('/api/playlists', { name: 'French stories' })).playlist;
  await post(`/api/playlists/${pl.id}/videos`, { videoIds: Object.values(ids) });
  const outside = (await post('/api/videos/youtube', { url: 'https://www.youtube.com/watch?v=eeeeeeeeeee', title: 'Outside the playlist' })).video;

  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const [name, value] = cookie.split('=');
  await context.addCookies([{ name, value, url: base }]);
  // Stand-in for www.youtube.com.
  const timedtext = [];
  await context.route('https://www.youtube.com/**', async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/watch') return route.fulfill({ contentType: 'text/html', body: WATCH(VIDEOS) });
    if (u.pathname === '/api/timedtext') {
      timedtext.push(u.search);
      const v = VIDEOS[u.searchParams.get('v')];
      // Like YouTube: no token, no captions.
      if (!u.searchParams.get('pot') || !v) return route.fulfill({ status: 200, body: '' });
      const events = v.cues.map((c) => ({ tStartMs: Math.round(c.a * 1000), dDurationMs: Math.round((c.b - c.a) * 1000), segs: [{ utf8: c.text }] }));
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ events }) });
    }
    return route.fulfill({ status: 404, body: '' });
  });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Settings panel and the bookmark.
  await page.goto(`${base}/#/settings`);
  await page.click('#caption-loops > summary');
  await page.waitForSelector('#caption-loops .bookmarklet');
  const href = await page.getAttribute('#caption-loops .bookmarklet', 'href');
  assert.match(href, /^javascript:/);
  assert.match(await page.textContent('#caption-loops'), /4 YouTube video\(s\) waiting/);
  if (shots) await page.locator('#caption-loops').screenshot({ path: path.join(shots, 'settings-panel.png') });

  // On "YouTube": click the bookmark.
  const yt = await context.newPage();
  yt.on('pageerror', (e) => errors.push(`youtube: ${e.message}`));
  await yt.goto('https://www.youtube.com/watch?v=zzzzzzzzzzz');
  const code = decodeURIComponent(href.slice('javascript:'.length));
  const [helper] = await Promise.all([yt.waitForEvent('popup'), yt.evaluate(code)]);
  helper.on('pageerror', (e) => errors.push(`helper: ${e.message}`));
  await helper.setViewportSize({ width: 560, height: 900 });
  await helper.waitForSelector('text=Connected to your YouTube tab');
  assert.match(await yt.textContent('body'), /Owntube loop helper: connected/);

  // Nothing is chosen at first: Start is off. Choose by playlist.
  assert.equal(await helper.isDisabled('button:has-text("Start")'), true);
  await helper.selectOption('select[aria-label="Playlist"]', { label: 'Playlist: French stories' });
  const rows = await helper.textContent('.pick-list');
  assert.match(rows, /Driving story/);
  assert.doesNotMatch(rows, /Outside the playlist/);
  assert.doesNotMatch(rows, /My own loops/);
  await helper.click('button:has-text("Choose all shown")');
  assert.match(await helper.textContent('body'), /3 video\(s\) chosen/);
  if (shots) await helper.screenshot({ path: path.join(shots, 'helper-choose.png'), fullPage: true });
  // Dry run (ticked by default before the first run).
  assert.equal(await helper.isChecked('text=Dry run'), true);
  // A 12 s advert comes first: the helper waits for it.
  await yt.evaluate(() => window.__advert(12000));
  await helper.click('button:has-text("Start (3)")');
  await helper.waitForSelector('text=Dry run finished', { timeout: 60000 });
  const dryText = await helper.textContent('.runlist');
  assert.match(dryText, /Driving story.*43 loops \(3:33–11:33\), not saved/s);
  assert.match(dryText, /English only.*No captions came from YouTube/s);
  assert.match(dryText, /No chapters.*no chapter list/s);
  await helper.click('text=Show the 43 loops');
  assert.match(await helper.textContent('.preview'), /3:39–3:53/);
  if (shots) await helper.screenshot({ path: path.join(shots, 'helper-dry-run.png'), fullPage: true });
  let lib = await (await fetch(`${base}/api/library`, { headers: J })).json();
  assert.equal(lib.videos.find((v) => v.id === ids.aaaaaaaaaaa).loops.length, 0, 'dry run saved nothing');
  assert.ok(await yt.evaluate(() => window.__muted()), 'the YouTube player was muted');
  assert.ok(timedtext.every((q) => !q.includes('pot=') || q.includes('fmt=json3') || q.includes('fmt=srv3')));

  // Real run.
  await helper.uncheck('text=Dry run');
  await helper.click('button:has-text("Start (3)")');
  await helper.waitForSelector('text=/Finished: 1 video/', { timeout: 30000 });
  const runText = await helper.textContent('.runlist');
  assert.match(runText, /Driving story.*43 loops saved/s);
  assert.match(await helper.textContent('body'), /Your library from before the run is saved in data\/backups\/auto-loops\/library-/);
  if (shots) await helper.screenshot({ path: path.join(shots, 'helper-run.png'), fullPage: true });
  assert.match(await yt.textContent('body'), /Finished: 1 video\(s\) got loops/);

  lib = await (await fetch(`${base}/api/library`, { headers: J })).json();
  const story = lib.videos.find((v) => v.id === ids.aaaaaaaaaaa);
  assert.equal(story.loops.length, 43);
  assert.ok(story.loops.every((l) => l.auto));
  assert.deepEqual(lib.videos.find((v) => v.id === mine.id).loops.map((l) => l.label), ['mine']);
  const backups = await fs.readdir(path.join(dataDir, 'backups', 'auto-loops'));
  assert.equal(backups.length, 1);
  assert.match(await fs.readFile(path.join(dataDir, 'logs', 'auto-loops.log'), 'utf8'), /done aaaaaaaaaaa/);

  // Settings panel shows the report.
  await page.reload();
  await page.click('#caption-loops > summary');
  await page.click('#caption-loops details > summary');
  const panel = await page.textContent('#caption-loops');
  assert.ok(!/Outside the playlist/.test(panel), 'a video outside the chosen playlist was not run');
  assert.match(panel, /✅ loops saved.*Driving story.*43 loops, 3:33–11:33/s);
  assert.match(panel, /⏭ skipped.*No chapters/s);
  assert.match(panel, /⚠️ problem.*English only/s);
  if (shots) await page.locator('#caption-loops').screenshot({ path: path.join(shots, 'settings-report.png') });

  // The YouTube tab is closed: Start says so and starts nothing (no backup).
  await yt.close();
  await helper.click('button:has-text("Start (")');
  await helper.waitForSelector('text=/no longer connected to a YouTube tab/');
  assert.equal((await fs.readdir(path.join(dataDir, 'backups', 'auto-loops'))).length, 1);

  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  console.log('caption loops browser check: ok');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
