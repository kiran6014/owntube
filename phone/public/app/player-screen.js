// The player: saved loops with repeats, a pause between them and speed; or the
// whole video. The controls sit at the bottom, in reach of one thumb.
import { videoById, playlistById } from '/js/state.js';
import { h, toast, prefs, formatTime } from '/js/ui.js';
import { createPlayer } from '/js/player.js';
import { trackWatching } from '/js/tracking.js';
import { answerOf } from '/js/test-core.js';
import { icon } from './icons.js';
import { LoopRunner } from './loop-runner.js';
import { keepAwake } from './awake.js';

const FOREVER = 'forever';
const times = (v) => (v === FOREVER ? Infinity : Number(v));

/** A setting as a button that opens the iPhone's own list of choices. */
function pick(label, options, value, onPick) {
  const sel = h('select', { 'aria-label': label, onchange: () => onPick(sel.value) }, options.map(([v, t]) => h('option', { value: String(v), selected: String(v) === String(value) }, t)));
  return h('label', { class: 'pick' }, h('span', { class: 'cap' }, label), sel);
}

/** The lines to show for a loop. */
export function linesOf(loop, i) {
  const { fr, en } = answerOf(loop);
  const main = fr || en || loop.label || `Loop ${i + 1}`;
  return { main, sub: fr && en ? en : '' };
}

export function renderPlayer(view, id, listId) {
  const video = videoById(id);
  const list = listId && playlistById(listId);
  const back = h('a', { class: 'round', href: list ? `#/play/${encodeURIComponent(list.id)}` : '#/play', 'aria-label': 'Back' }, icon('back'));
  if (!video || video.locked) {
    view.replaceChildren(h('header', { class: 'top sub' }, back, h('h1', {}, 'Video')), h('p', { class: 'muted pad' }, video ? 'Fun-time videos play on the Owntube website.' : 'This video is no longer in your library.'));
    return null;
  }
  prefs.set('phoneLast', { id, list: list?.id || null });

  const loops = [...(video.loops || [])].sort((x, y) => x.a - y.a);
  const canControl = video.source !== 'drive'; // Drive's player can't be controlled
  let mode = loops.length && canControl ? prefs.get(`phoneMode:${id}`, 'loops') : 'whole';
  let rounds = 0; // whole video: times it was played to the end
  let player = null;
  let tracking = null;
  let started = false; // it has played at least once
  let scrubbing = false;
  let closed = false;
  const awake = keepAwake();
  const savedLoop = loops.find((l) => l.id === prefs.get(`phoneLoop:${id}`, null)) || loops[0];

  // ---------- parts of the screen ----------
  const stage = h('div', { class: 'stage' });
  const shield = h('button', { class: 'shield', type: 'button', 'aria-label': 'Play or pause', onclick: () => toggle() });
  const hint = h('p', { class: 'start-hint', hidden: true }, 'Tap the video once to start');
  const frame = h('div', { class: 'frame' }, stage, canControl ? shield : null);
  const settings = h('div', { class: 'picks' });
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'What to play' });
  const loopList = h('ol', { class: 'card rows loop-rows' });
  const now = h('span', { class: 'now', role: 'status' });
  const clock = h('span', { class: 'clock' });
  const bar = h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Position in the video' });
  const playBtn = h('button', { class: 'big', type: 'button', onclick: () => toggle() });
  const ctl = (pic, label, fn) => h('button', { class: 'ctl', type: 'button', 'aria-label': label, onclick: fn }, typeof pic === 'string' && pic.length > 3 ? icon(pic, 30) : pic);
  const controls = h(
    'div',
    { class: 'controls-bar' },
    h('div', { class: 'now-row' }, now, clock),
    bar,
    h('div', { class: 'ctls' }, ctl('prev', 'Previous', () => step(-1)), ctl('−3', 'Back 3 seconds', () => jump(-3)), playBtn, ctl('+3', 'Forward 3 seconds', () => jump(3)), ctl('next', 'Next', () => step(1))),
  );

  // ---------- loops ----------
  const runner = new LoopRunner({
    loops,
    repeat: times(prefs.get('phoneRepeat', 3)),
    gap: Number(prefs.get('phoneGap', 1)),
    then: prefs.get('phoneThen', 'next'),
    onLap: () => tracking?.loop(),
    onChange: () => {
      if (runner.current) prefs.set(`phoneLoop:${id}`, runner.current.id);
      paint();
    },
  });

  function drawLoops() {
    loopList.replaceChildren(
      ...loops.map((l, i) => {
        const { main, sub } = linesOf(l, i);
        return h('li', {}, h('button', { class: 'loop', type: 'button', dataset: { id: l.id }, onclick: () => runner.play(l) }, h('span', { class: 'num' }, String(i + 1)), h('span', { class: 'row-text' }, h('b', {}, main), sub ? h('span', { class: 'muted' }, sub) : null), h('span', { class: 'muted time' }, formatTime(l.a))));
      }),
    );
  }

  function drawSettings() {
    const whole = mode === 'whole';
    const key = whole ? 'phoneRepeatWhole' : 'phoneRepeat';
    settings.replaceChildren(
      pick('Repeat', [[1, 'Once'], [2, '2×'], [3, '3×'], [5, '5×'], [10, '10×'], [FOREVER, '∞']], prefs.get(key, whole ? 1 : 3), (v) => {
        prefs.set(key, v);
        rounds = 0;
        if (!whole) runner.set({ repeat: times(v) });
      }),
      ...(video.source === 'facebook' ? [] : [pick('Speed', [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.25, 1.5].map((r) => [r, `${r}×`]), prefs.get('phoneRate', 1), (v) => { prefs.set('phoneRate', Number(v)); player?.setRate(Number(v)); })]),
      ...(whole ? [] : [
        pick('Pause', [[0, 'None'], [1, '1 s'], [2, '2 s'], [3, '3 s'], [5, '5 s'], [8, '8 s']], prefs.get('phoneGap', 1), (v) => { prefs.set('phoneGap', Number(v)); runner.set({ gap: Number(v) }); }),
        pick('Then', [['next', 'Next loop'], ['around', 'Next, then start over'], ['stop', 'Stop']], prefs.get('phoneThen', 'next'), (v) => { prefs.set('phoneThen', v); runner.set({ then: v }); }),
      ]),
    );
  }

  function setMode(m) {
    if (mode === m) return;
    mode = m;
    prefs.set(`phoneMode:${id}`, m);
    rounds = 0;
    if (m === 'loops') runner.play(runner.current || savedLoop);
    else runner.stop();
    draw();
  }

  function draw() {
    seg.hidden = !loops.length || !canControl;
    seg.replaceChildren(...[['loops', `Loops (${loops.length})`], ['whole', 'Whole video']].map(([m, t]) => h('button', { type: 'button', 'aria-pressed': String(m === mode), onclick: () => setMode(m) }, t)));
    loopList.hidden = mode !== 'loops';
    drawSettings();
    paint();
  }

  // ---------- controls ----------
  function toggle() {
    if (!player) return;
    if (mode === 'loops') runner.toggle();
    else player.toggle();
    paint();
  }
  function jump(seconds) {
    if (!player) return;
    if (mode === 'loops') runner.jump(seconds);
    else player.seek(player.getTime() + seconds);
  }
  const queue = list ? list.videoIds.map(videoById).filter((v) => v && !v.locked) : [];
  const neighbour = (dir) => queue[queue.findIndex((v) => v.id === id) + dir];
  function openVideo(v) {
    location.hash = `#/v/${encodeURIComponent(v.id)}?list=${encodeURIComponent(list.id)}`;
  }
  function step(dir) {
    if (mode === 'loops') return runner.step(dir);
    const v = queue.length ? neighbour(dir) : null;
    if (v) openVideo(v);
    else if (dir < 0) player?.seek(0);
    else toast(list ? 'That was the last video.' : 'Open a playlist to go from video to video.', 'info', 2000);
  }
  bar.addEventListener('input', () => {
    scrubbing = true;
    clock.textContent = formatTime((bar.value / 1000) * (player?.getDuration() || 0));
  });
  bar.addEventListener('change', () => {
    scrubbing = false;
    const d = player?.getDuration();
    if (!(d > 0)) return;
    const t = (bar.value / 1000) * d;
    if (mode === 'loops') {
      const at = loops.find((l) => t >= l.a && t < l.b);
      if (at) return runner.play(at, t);
      setMode('whole'); // you moved to a part without a loop
    }
    player.seek(t);
    player.play();
  });

  // ---------- dark screen, for listening at night ----------
  const darkLine = h('p', { class: 'dark-line' });
  const darkInfo = h('p', { class: 'dark-info' });
  let tapTimer = null;
  const dark = h('div', { class: 'dark', role: 'button', tabindex: 0, hidden: true, 'aria-label': 'Dark screen. Tap to pause or play, tap twice to leave.', onclick: () => {
    if (tapTimer) {
      clearTimeout(tapTimer);
      tapTimer = null;
      dark.hidden = true;
      return;
    }
    tapTimer = setTimeout(() => { tapTimer = null; toggle(); }, 320);
  } }, darkLine, darkInfo, h('p', { class: 'dark-info' }, 'Tap: pause or play · Tap twice: leave'));
  const darkBtn = h('button', { class: 'round', type: 'button', 'aria-label': 'Dark screen', onclick: () => { dark.hidden = false; dark.focus(); } }, icon('moon', 22));

  // ---------- what is shown now ----------
  let shownLoop;
  let shownPaused;
  function paint() {
    const paused = !player || (mode === 'loops' ? runner.isPaused() : player.isPaused());
    if (paused !== shownPaused) {
      shownPaused = paused;
      playBtn.replaceChildren(icon(paused ? 'start' : 'pause', 34));
      playBtn.setAttribute('aria-label', paused ? 'Play' : 'Pause');
      awake.set(!paused);
    }
    const l = mode === 'loops' ? runner.current : null;
    const i = loops.indexOf(l);
    const lap = l ? (runner.repeat === Infinity ? `${runner.done + 1}×` : `${Math.min(runner.done + 1, runner.repeat)}/${runner.repeat}`) : '';
    const text = l ? `Loop ${i + 1} of ${loops.length} · ${lap}` : video.title;
    if (now.textContent !== text) now.textContent = text;
    darkLine.textContent = l ? linesOf(l, i).main : video.title;
    darkInfo.textContent = `${paused ? 'Paused' : 'Playing'}${l ? ` · ${text}` : ''}`;
    if (l !== shownLoop) {
      shownLoop = l;
      for (const b of loopList.querySelectorAll('.loop')) {
        const on = b.dataset.id === l?.id;
        b.classList.toggle('on', on);
        if (on) b.setAttribute('aria-current', 'true');
        else b.removeAttribute('aria-current');
        if (on && started) b.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }
    }
  }

  // ---------- the player ----------
  const startAt = mode === 'loops' ? savedLoop.a : prefs.get(`pos:${id}`, video.start || 0);
  player = createPlayer(stage, video, {
    startAt,
    ownControls: true,
    subtitles: false,
    onReady: () => {
      if (closed) return;
      if (!canControl) return;
      player.setRate(prefs.get('phoneRate', 1));
      tracking = trackWatching(player, video);
      runner.player = player;
      if (mode === 'loops') runner.play(savedLoop);
      setTimeout(() => { if (!started && !closed) hint.hidden = false; }, 1500);
    },
    onEnded: () => {
      if (mode === 'loops') return runner.videoEnded();
      rounds += 1;
      prefs.set(`pos:${id}`, 0);
      if (rounds < times(prefs.get('phoneRepeatWhole', 1))) {
        player.seek(0);
        player.play();
      } else if (list && neighbour(1)) openVideo(neighbour(1));
    },
    onError: (message) => {
      hint.hidden = true;
      stage.replaceChildren(h('p', { class: 'player-error' }, message));
      closePlayer();
    },
  });
  if (player.element) player.element.controls = false; // our own controls are below

  let ticks = 0;
  const timer = setInterval(() => {
    if (!player || !canControl) return;
    if (!started && !player.isPaused()) {
      started = true;
      hint.hidden = true;
      // The first tap must reach YouTube's own player (iPhone rule); after
      // that a tap on the picture pauses, without YouTube's overlay.
      frame.classList.add('started');
    }
    if (mode === 'loops') runner.tick();
    ticks += 1;
    if (ticks % 4) return;
    player.checkRate?.();
    paint();
    const d = Number(player.getDuration());
    const t = Number(player.getTime());
    if (!(d > 0) || scrubbing) return;
    bar.value = String(Math.round((t / d) * 1000));
    clock.textContent = `${formatTime(t)} / ${formatTime(d)}`;
    if (mode === 'whole' && ticks % 60 === 0 && t > 10 && t < d - 15) prefs.set(`pos:${id}`, Math.floor(t));
  }, 80);

  function closePlayer() {
    tracking?.stop();
    tracking = null;
    runner.player = null;
    runner.stop();
    const p = player;
    player = null;
    return p;
  }

  drawLoops();
  view.replaceChildren(
    h('header', { class: 'top sub' }, back, h('h1', {}, video.title), canControl ? darkBtn : null),
    frame,
    hint,
    canControl ? null : h('p', { class: 'card note' }, 'Google Drive’s player has its own controls: loops, repeat and speed are not available for this video.'),
    seg,
    canControl ? settings : null,
    loopList,
    canControl && !loops.length ? h('p', { class: 'muted pad' }, 'No saved loops yet. Make them on the Owntube website and they show up here.') : null,
    canControl ? controls : null,
    dark,
  );
  for (const n of [...view.childNodes]) if (n.nodeType === 3) n.remove(); // replaceChildren prints a bare null
  draw();

  return () => {
    closed = true;
    clearInterval(timer);
    clearTimeout(tapTimer);
    awake.stop();
    closePlayer()?.destroy();
  };
}
