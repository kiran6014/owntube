// Earned fun time on the page. The server decides everything (see lib/fun.js):
// it gives a "play pass" only when the day's tasks are done and minutes are
// left, charges the minutes while the video plays (reported every 15 seconds
// and on every play/pause), and answers "stop" when they run out.
import { api } from './api.js';
import { h } from './ui.js';
import { today } from './tracking.js';

const TICK_MS = 15_000;

export const funMinutes = (s) => {
  if (s > 0 && s < 60) return 'less than a minute';
  const m = Math.floor((s || 0) / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
};

/** A stand-in player while a fun-time video is locked: every action does nothing. */
export function idlePlayer() {
  return new Proxy(
    {},
    {
      get: (t, key) => {
        if (key === 'controllable' || key === 'element') return key === 'controllable' ? false : null;
        if (key === 'isPaused') return () => true;
        if (key === 'getTime' || key === 'getDuration') return () => NaN;
        return () => {};
      },
    },
  );
}

/**
 * Asks the server to play an earned video.
 * onAllowed(fullVideo, controller) / onDenied(message) / onStop(message).
 * controller.watch(player) starts charging; controller.stop() ends the pass.
 */
export async function startFun(videoId, { onAllowed, onDenied, onStop }) {
  let res;
  try {
    res = await api.funPlay(videoId, today());
  } catch (err) {
    return onDenied(err.message);
  }
  let pass = res.pass;
  let balance = res.balance ?? 0;
  let player = null;
  let wasPlaying = false;
  let timers = [];
  let stopped = false;
  const badge = h('span', { class: 'fun-badge', title: 'Fun-time minutes left' });
  const paint = () => {
    const sec = Math.max(0, Math.floor(balance));
    badge.textContent = `🎮 ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} fun time left`;
  };
  paint();
  const playing = () => (player?.controllable ? !player.isPaused() : true); // Drive's player can't be read: counts while open
  const send = async () => {
    if (stopped || !pass) return;
    let r;
    try {
      r = await api.funTick({ pass, playing: playing(), day: today() });
    } catch {
      return; // offline: the server only charges what it saw; the pass runs out on its own
    }
    if (stopped) return;
    if (r.stop && r.reason === 'expired') {
      // The page was asleep or offline for a while: ask again.
      try {
        const again = await api.funPlay(videoId, today());
        pass = again.pass;
        balance = again.balance;
        paint();
        return;
      } catch (err) {
        return finish(err.message);
      }
    }
    if (typeof r.balance === 'number') balance = r.balance;
    paint();
    if (r.stop) finish(r.error || 'Fun time is over.');
  };
  const finish = (message) => {
    if (stopped) return;
    ctl.stop();
    onStop(message);
  };
  const ctl = {
    badge,
    watch(p) {
      player = p;
      timers.push(
        setInterval(() => {
          // Play or pause: tell the server at once (resuming needs minutes left).
          const now = playing();
          if (now !== wasPlaying) {
            wasPlaying = now;
            send();
          }
          // Between reports, count down on the page.
          if (now && balance > 0) {
            balance = Math.max(0, balance - 1);
            paint();
          }
        }, 1000),
        setInterval(send, TICK_MS),
      );
    },
    stop() {
      if (stopped) return;
      stopped = true;
      for (const t of timers) clearInterval(t);
      timers = [];
      if (pass) api.funEnd(pass).catch(() => {});
    },
  };
  onAllowed(res.video, ctl);
}

/** The fun-time box on "My tasks": the minutes saved are the big number. */
export function funCard(st) {
  if (!st?.configured) return null;
  const locked = !st.unlocked;
  return h(
    'section',
    { class: `panel fun-card${locked ? ' locked' : ''}` },
    h('h2', {}, locked ? '🔒 Fun time is locked' : '🎮 Fun time is open'),
    h(
      'div',
      { class: 'fun-card-main' },
      h('div', { class: 'fun-card-balance', 'aria-label': `Fun time saved: ${funMinutes(st.balance)}` }, h('span', { class: 'fun-big' }, funMinutes(st.balance)), h('span', { class: 'muted' }, 'saved for you')),
      h(
        'p',
        {},
        locked
          ? `Finish today's tasks to open your fun playlists (${st.left} left).`
          : st.balance > 0
            ? 'Minutes you don’t use are kept for tomorrow.'
            : 'All tasks are done, but you have no fun-time minutes left.',
        h('br'),
        h('span', { class: 'muted' }, `Each finished task earns ${st.minutesPerTask} minutes.`),
        st.study?.minutes
          ? [
              h('br'),
              h('span', { class: 'muted' }, `Every ${st.study.every} minutes of practice or assigned videos earns ${st.study.minutes} more. Today: ${Math.floor(st.study.todaySeconds / 60)} min, ${Math.ceil(st.study.nextInSeconds / 60)} min to go for the next ${st.study.minutes}.`),
            ]
          : null,
      ),
    ),
  );
}
