// Watch tracking on the watch page: every second while the video plays, note
// where it is; every 15 seconds (and when you leave) send what was watched to
// the server. The server builds watch time per day, completion (95 %) and the
// heatmap of the most-watched parts from it. Google Drive's player can't be
// read, so Drive videos are not tracked.
import { api } from './api.js';

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function trackWatching(player, video) {
  if (video.kind) return { loop() {}, stop() {} }; // audio files don't count as watch or practice time
  let segments = [];
  let current = null; // [from, to] of the stretch being watched now
  let seconds = 0;
  let loops = 0;
  let last = null;
  let sending = false;

  const closeSegment = () => {
    if (current && current[1] - current[0] >= 0.5) segments.push(current);
    current = null;
  };

  const tick = setInterval(() => {
    if (!player?.controllable || player.isPaused?.()) {
      closeSegment();
      last = null;
      return;
    }
    const t = player.getTime();
    if (!Number.isFinite(t)) return;
    seconds += 1;
    // Normal playback moves forward by about one second (up to 2× speed);
    // anything else is a jump (seek, loop back), which starts a new stretch.
    if (last !== null && t >= last && t - last <= 3.5) {
      if (!current) current = [last, t];
      else current[1] = t;
    } else closeSegment();
    last = t;
  }, 1000);

  const flush = (final = false) => {
    if (final) closeSegment();
    const parts = current ? [...segments, [current[0], current[1]]] : segments;
    if ((!parts.length && seconds < 1 && !loops) || sending) return;
    const body = {
      videoId: video.id,
      title: video.title,
      day: today(),
      duration: player?.getDuration?.() || null,
      segments: parts.slice(0, 300),
      seconds: Math.min(seconds, 120),
      loops,
    };
    segments = [];
    if (current) current = [current[1], current[1]]; // keep going from here
    seconds = 0;
    loops = 0;
    sending = true;
    api.progress(body, { keepalive: final }).catch(() => {}).finally(() => (sending = false));
  };
  const timer = setInterval(() => flush(), 15000);
  const onHide = () => document.visibilityState === 'hidden' && flush(true);
  document.addEventListener('visibilitychange', onHide);

  return {
    /** An A-B loop jumped back once more. */
    loop: () => {
      loops += 1;
    },
    stop() {
      clearInterval(tick);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onHide);
      flush(true);
    },
  };
}
