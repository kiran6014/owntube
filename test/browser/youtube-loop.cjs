// Browser check of A-B loops on YouTube videos, against a stand-in for YouTube's player.
// Not part of `npm test` (needs Playwright): run `node test/browser/youtube-loop.cjs`.
//
// The stand-in behaves like YouTube where loops are concerned: seekTo goes through
// BUFFERING for 300 ms, time only moves while PLAYING, mute and speed work, and the
// video ENDs at its length. It checks: endless repeats, a pause between repeats that
// never pauses the player, a repeat count that stops after N, and a loop whose B is
// the end of the video.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const STUB = `
window.__log = [];
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, opts) {
  let t = opts.playerVars.start || 0, st = 1, rate = 1, muted = false; const dur = 60;
  const f = document.createElement('iframe'); el.replaceWith(f);
  const set = (s) => { if (s !== st) { st = s; opts.events.onStateChange && opts.events.onStateChange({ data: s }); } };
  setInterval(() => { if (st === 1) { t += 0.05 * rate; if (t >= dur) { t = dur; set(0); } } }, 50);
  Object.assign(this, {
    getCurrentTime: () => t, getDuration: () => dur,
    seekTo: (x) => { window.__log.push(['seek', Math.round(x)]); t = x; const was = st; set(3); setTimeout(() => set(was === 2 ? 2 : 1), 300); },
    playVideo: () => { window.__log.push(['play']); set(1); }, pauseVideo: () => { window.__log.push(['pause']); set(2); },
    getPlayerState: () => st, setPlaybackRate: (r) => { window.__log.push(['rate', r]); rate = r; }, getPlaybackRate: () => rate,
    getAvailablePlaybackRates: () => [0.25, 1], mute: () => { window.__log.push(['mute']); muted = true; }, unMute: () => { window.__log.push(['unmute']); muted = false; },
    isMuted: () => muted, loadModule() {}, unloadModule() {}, setOption() {}, destroy() { f.remove(); },
  });
  setTimeout(() => opts.events.onReady(), 50);
} };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 20);`;

(async () => {
  const { createApp } = await import('../../server.js');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'owntube-loop-'));
  const { app } = await createApp({ dataDir, verifyLinks: false, log: { log() {} } });
  const server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(`${base}/setup`, { method: 'POST', body: new URLSearchParams({ name: 'P', email: 'p@example.com', password: 'parent-pass-1', password2: 'parent-pass-1' }), redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const J = { cookie, 'Content-Type': 'application/json' };
  const addVideo = async (a, b) => {
    const v = (await (await fetch(`${base}/api/videos/youtube`, { method: 'POST', headers: J, body: JSON.stringify({ url: `https://www.youtube.com/watch?v=${Math.random().toString(36).slice(2, 13).padEnd(11, 'x')}`, title: 'YT' }) })).json()).video;
    await fetch(`${base}/api/videos/${v.id}/loops`, { method: 'POST', headers: J, body: JSON.stringify({ a, b }) });
    return v.id;
  };
  const browser = await chromium.launch();

  async function scenario(name, { a = 10, b = 12, gap = '0', repeat = 'Infinity', ms = 12000 }) {
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 800 } });
    await ctx.addCookies([{ name: 'owntube_session', value: cookie.split('=')[1], url: base }]);
    await ctx.route('https://www.youtube.com/iframe_api', (rt) => rt.fulfill({ contentType: 'application/javascript', body: STUB }));
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/#/watch/${await addVideo(a, b)}`);
    await page.waitForSelector('.loop-seg');
    await page.click('button.pick-btn[aria-label^="Pause between repeats"]');
    await page.getByRole('menuitemradio', { name: gap === '0' ? 'No pause' : `Pause ${gap}s between`, exact: true }).click();
    if (repeat !== 'Infinity') {
      await page.click('button.pick-btn[aria-label^="Loop repeats"]');
      await page.getByRole('menuitemradio', { name: `Play ${repeat}×`, exact: true }).click();
    }
    await page.click('.loops li:nth-child(1) .loop-play');
    await page.waitForTimeout(ms);
    const log = await page.evaluate(() => window.__log);
    const count = (k) => log.filter((e) => e[0] === k).length;
    const backToA = log.filter((e) => e[0] === 'seek' && e[1] === a).length;
    const state = await page.evaluate(() => ({ time: document.querySelector('.yt-time')?.textContent }));
    await ctx.close();
    assert.deepEqual(errors, [], `${name}: page errors`);
    return { backToA, pauses: count('pause'), mutes: count('mute'), unmutes: count('unmute'), rates: log.filter((e) => e[0] === 'rate').map((e) => e[1]), state };
  }

  let res = await scenario('endless, no pause', { gap: '0', ms: 10000 });
  assert.ok(res.backToA >= 4, `endless loop keeps repeating (${res.backToA})`);
  assert.equal(res.pauses, 0);

  res = await scenario('pause of 2 s between repeats', { gap: '2', ms: 12000 });
  assert.ok(res.backToA >= 2, `repeats with a pause (${res.backToA})`);
  assert.equal(res.pauses, 0, 'YouTube is never paused between repeats');
  assert.ok(res.mutes >= 2 && res.unmutes >= res.mutes - 1, 'muted during the gap and unmuted after');
  assert.deepEqual([...new Set(res.rates)].sort(), [0.25, 1], 'slowed during the gap, speed restored');

  res = await scenario('three repeats, then stop', { repeat: '3', ms: 12000 });
  assert.equal(res.backToA, 3, 'start at A + 2 jumps back = played 3 times, then stops');
  assert.equal(res.pauses, 1, 'paused once after the last repeat');

  res = await scenario('loop that ends where the video ends', { a: 56, b: 60, ms: 14000 });
  assert.ok(res.backToA >= 2, `repeats even when the video reaches its end (${res.backToA})`);

  await browser.close();
  server.close();
  await fs.rm(dataDir, { recursive: true, force: true });
  console.log('YouTube loop checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
