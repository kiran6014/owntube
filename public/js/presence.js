// "Still there?" checks on the page (settings per child: lib/presence.js).
//
// While a video plays, two things bring up the question: no mouse, keyboard or
// touch for the parent's idle limit, and a random check every so often that
// needs one small action (a mouse can be jiggled). The video pauses while the
// child is asked. No answer in time: the video stops and the page goes to
// #/away, where the Chrome extension closes the tab (a page may not close a
// tab the person opened, only the extension can).
//
// Practice sites are normally checked by the extension, in a window over the
// site. The practice clock (practice.js) uses askPresence() when it isn't there.
import { state, isChild } from './state.js';
import { h } from './ui.js';

const WORDS = ['apple', 'river', 'music', 'tiger', 'cloud', 'lemon', 'piano', 'robot', 'snow', 'train', 'garden', 'pencil', 'orange', 'rocket', 'window', 'island'];
const MAX_STEP_MS = 90_000; // a longer gap between two ticks = the computer slept

/** The checks for the logged-in child, or null (off, or not a child). */
export const myPresenceRules = () => (isChild() ? state.me.presenceRules || null : null);

const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** Seconds until the next random check (Infinity when there are none). */
export const nextCheckIn = (rules) => (rules.everySeconds ? rules.everySeconds[0] + Math.random() * (rules.everySeconds[1] - rules.everySeconds[0]) : Infinity);

/** A short sound, for when Owntube is behind another tab. */
function chime() {
  try {
    const ctx = new AudioContext();
    for (const [i, f] of [660, 880].entries()) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0.15;
      osc.frequency.value = f;
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.2);
      osc.stop(ctx.currentTime + i * 0.2 + 0.18);
    }
    setTimeout(() => ctx.close(), 1000);
  } catch {
    /* no sound here */
  }
}

/** The thing to do: just a button after no activity; a word or the right button for a random check. */
function challenge(kind, done) {
  if (kind === 'idle') return h('button', { class: 'btn primary presence-ok', type: 'button', autofocus: true, onclick: done }, 'I’m here');
  const word = pick(WORDS);
  if (Math.random() < 0.5) {
    const input = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', autofocus: true, 'aria-label': `Type ${word}`, oninput: () => input.value.trim().toLowerCase() === word && done() });
    return h('label', { class: 'field' }, h('span', {}, 'Type this word: ', h('b', { class: 'presence-word' }, word)), input);
  }
  const words = [word];
  while (words.length < 4) {
    const w = pick(WORDS);
    if (!words.includes(w)) words.push(w);
  }
  words.sort(() => Math.random() - 0.5);
  return h(
    'div',
    {},
    h('p', {}, 'Tap the word: ', h('b', { class: 'presence-word' }, word)),
    h('div', { class: 'controls' }, words.map((w) => h('button', { class: 'btn', type: 'button', onclick: (e) => (w === word ? done() : (e.currentTarget.disabled = true)) }, w))),
  );
}

/**
 * Shows the box with its countdown. kind: 'idle' or 'random'; name: the video or site.
 * Returns { answer: Promise<boolean>, cancel() }; cancel() takes the box away (answer: null).
 */
export function askPresence({ kind, name, countdown }) {
  const dlg = h('dialog', { class: 'dialog presence-box', 'aria-label': 'Still there?' });
  const title = document.title;
  const until = Date.now() + countdown * 1000;
  let finish;
  const answer = new Promise((resolve) => (finish = resolve));
  let note = null;
  const left = h('b', { class: 'presence-left' });
  const paint = () => {
    const s = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    left.textContent = `${s} s`;
    document.title = `👋 Still there? ${s} s`;
    if (!s) close(false);
  };
  const timer = setInterval(paint, 500);
  function close(value) {
    clearInterval(timer);
    document.title = title;
    note?.close();
    dlg.close();
    dlg.remove();
    finish(value);
  }
  dlg.append(
    h(
      'div',
      { class: 'dialog-body' },
      h('header', { class: 'dialog-header' }, h('h2', {}, '👋 Still there?')),
      h('p', {}, `${name} is paused and time isn’t counting. Answer in `, left, ' or it will close.'),
      challenge(kind, () => close(true)),
      h('p', { class: 'hint' }, 'Time you already earned is kept.'),
    ),
  );
  dlg.addEventListener('cancel', (e) => e.preventDefault());
  // Escape pressed twice closes a dialog whatever the page says: show it again.
  dlg.addEventListener('close', () => dlg.isConnected && dlg.showModal());
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('[autofocus]')?.focus();
  paint();
  if (document.hidden) {
    chime();
    try {
      if (Notification.permission === 'granted') {
        note = new Notification('👋 Still there?', { body: `Come back to Owntube within ${countdown} seconds, or ${name} will close.`, tag: 'owntube-presence', requireInteraction: true });
        note.onclick = () => window.focus();
      }
    } catch {
      /* no notifications here */
    }
  }
  return { answer, cancel: () => dlg.isConnected && close(null) };
}

// How long time has counted without activity, and until the next random check.
// Kept here, not per video, so going to the next video doesn't start over.
let idleFor = 0;
let checkIn = null;

const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'touchmove'];
let listening = false;
function listen() {
  if (listening) return;
  listening = true;
  const active = (e) => {
    // Chrome sends a move without movement when the page changes under a resting mouse.
    if (!e.isTrusted || (e.type === 'pointermove' && e.pointerType === 'mouse' && !e.movementX && !e.movementY)) return;
    idleFor = 0;
  };
  // Not "scroll": the page scrolls by itself while subtitles and loops play.
  for (const t of ACTIVITY) window.addEventListener(t, active, { capture: true, passive: true });
}

/** Watches a playing video. Returns stop(). onAway() is called when nobody answered. */
export function watchPresence(player, { name, rules, onAway }) {
  listen();
  checkIn ??= nextCheckIn(rules);
  let last = Date.now();
  let asking = null;
  let stopped = false;
  const tick = setInterval(async () => {
    const now = Date.now();
    const step = now - last;
    last = now;
    if (asking) {
      // A loop's pause ended meanwhile, or a media key was pressed.
      if (!player.isPaused()) player.pause();
      return;
    }
    if (player.isPaused() || step > MAX_STEP_MS) return;
    idleFor += step / 1000;
    checkIn -= step / 1000;
    const idle = idleFor >= rules.idleSeconds;
    if (!idle && checkIn > 0) return;
    player.pause();
    asking = askPresence({ kind: idle ? 'idle' : 'random', name, countdown: rules.countdown });
    const here = await asking.answer;
    asking = null;
    idleFor = 0;
    if (!idle || checkIn <= 0) checkIn = nextCheckIn(rules);
    if (stopped) return;
    last = Date.now();
    if (here) player.play();
    else onAway();
  }, 1000);
  return () => {
    stopped = true;
    clearInterval(tick);
    asking?.cancel();
  };
}

/** Leaves the page for #/away, where the extension closes the tab. */
export function goAway() {
  // The time is in the address so an old #/away from the history isn't closed again.
  location.replace(`#/away?t=${Date.now()}`);
  // Works only for a tab opened by a page; the extension does the others.
  setTimeout(() => window.close(), 1500);
}

export function renderAway(view) {
  view.replaceChildren(
    h(
      'div',
      { class: 'empty' },
      h('h2', {}, 'Closed: nobody answered'),
      h('p', {}, 'Owntube asked if you were still there and got no answer, so it stopped. The time you earned before that is kept.'),
      h('a', { class: 'btn primary', href: '#/home' }, 'I’m back'),
    ),
  );
}
