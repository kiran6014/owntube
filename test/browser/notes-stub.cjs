// Shared by notes.cjs and notes-extension.cjs.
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

module.exports = { STUB, near, BLUE, RED, GREEN, AMBER };
