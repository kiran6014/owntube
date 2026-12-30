// The player. A video with saved loops: a small picture, the loop's French and
// English in big letters under it, and the list of loops. A video without loops
// fills the screen. The controls sit at the bottom, in reach of one thumb.
import { videoById, playlistById, isAdmin } from '/js/state.js';
import { h, toast, prefs, formatTime, openModal, isPage } from '/js/ui.js';
import { api } from '/js/api.js';
import { createPlayer } from '/js/player.js';
import { trackWatching } from '/js/tracking.js';
import { captionOf, guessOf, halfFrom, spanOf } from '/js/loop-half.js';
import { explanationView } from '/js/explain.js';
import { ENGINES, byName, explainUrl } from '/js/explain-prompt.js';
import { wordPicker } from '/js/vocab-form.js';
import { sortNotes } from '/js/notes.js';
import { icon } from './icons.js';
import { notesSheet } from './notes-sheet.js';
import { LoopRunner } from './loop-runner.js';
import { keepAwake } from './awake.js';
import { steady } from './steady.js';

const FOREVER = 'forever';
const times = (v) => (v === FOREVER ? Infinity : Number(v));

/** A setting as a button that opens the iPhone's own list of choices. */
function pick(label, options, value, onPick) {
  const sel = h('select', { 'aria-label': label, onchange: () => onPick(sel.value) }, options.map(([v, t]) => h('option', { value: String(v), selected: String(v) === String(value) }, t)));
  return h('label', { class: 'pick' }, h('span', { class: 'cap' }, label), sel);
}

const SIZES = [0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75]; // of the subtitle text

/** The lines to show for a loop in the list; with a guess, only what you hear. */
export function linesOf(loop, i, guess) {
  const { fr, en } = captionOf(loop);
  if (guess) return { main: { fr, en }[guess.heard] || `Loop ${i + 1}`, sub: '' };
  const main = fr || en || loop.label || `Loop ${i + 1}`;
  return { main, sub: fr && en ? en : '' };
}

export function renderPlayer(view, id, listId) {
  const video = videoById(id);
  const list = listId && playlistById(listId);
  const back = h('a', { class: 'round', href: list ? `#/play/${encodeURIComponent(list.id)}` : '#/play', 'aria-label': 'Back' }, icon('back'));
  const home = h('a', { class: 'round', href: '#/play', 'aria-label': 'Home: choose a video' }, icon('home', 22));
  if (!video || video.locked) {
    view.replaceChildren(h('header', { class: 'top sub' }, back, h('h1', {}, 'Video'), home), h('p', { class: 'muted pad' }, video ? 'Fun-time videos play on the Owntube website.' : 'This video is no longer in your library.'));
    return null;
  }
  prefs.set('phoneLast', { id, list: list?.id || null });

  const loops = [...(video.loops || [])].sort((x, y) => x.a - y.a);
  const canControl = video.source !== 'drive'; // Drive's player can't be controlled
  const full = !loops.length || !canControl; // nothing to list: the picture gets the whole screen
  const hasText = loops.some((l) => captionOf(l).fr || captionOf(l).en);
  // Facebook's player needs your taps itself (see steady.js): nothing lies over it.
  const facebook = video.source === 'facebook';
  const audio = video.kind === 'audio' && canControl; // no picture: its name instead
  let mode = !full ? prefs.get(`phoneMode:${id}`, 'loops') : 'whole';
  let rounds = 0; // whole video: times it was played to the end
  let player = null;
  let tracking = null;
  let started = false; // it has played at least once
  let scrubbing = false;
  let closed = false;
  let shownLoop; // the loop marked in the list
  const awake = keepAwake();
  const savedLoop = loops.find((l) => l.id === prefs.get(`phoneLoop:${id}`, null)) || loops[0];

  // ---------- parts of the screen ----------
  const stage = h('div', { class: 'stage' });
  const shield = h('button', { class: 'shield', type: 'button', 'aria-label': full ? 'Show or hide the controls' : 'Play or pause', onclick: () => (full ? showChrome(screen.classList.contains('idle')) : toggle()) });
  const hint = h('p', { class: 'start-hint', hidden: true }, audio ? 'Press play to start' : 'Tap the video once to start');
  const cover = h('div', { class: 'cover', hidden: true }, 'Picture hidden while you guess');
  const frame = h('div', { class: 'frame' }, audio ? h('p', { class: 'audio-face' }, h('span', { 'aria-hidden': 'true' }, '🎵'), video.title, video.about ? h('small', {}, video.about) : null) : null, stage, cover, canControl && !facebook ? shield : null);
  const peek = full && facebook ? h('button', { class: 'round peek', type: 'button', 'aria-label': 'Show the controls', onclick: () => showChrome(true) }, icon('sliders', 22)) : null;
  const settings = h('div', { class: 'picks' });
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'What to play' });
  const halves = h('div', { class: 'seg halves', role: 'group', 'aria-label': 'Part of each loop' });
  const modes = h('div', { class: 'modes' }, seg, halves);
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

  // ---------- subtitles: the loop's own text, French over English ----------
  const frLine = h('p', { class: 'cap-fr', lang: 'fr' });
  const enLine = h('button', { class: 'cap-en', type: 'button', onclick: () => { if (guessing()) return; prefs.set('phoneEnglish', !prefs.get('phoneEnglish', true)); drawText(); } });
  const noText = h('p', { class: 'cap-none' });
  const noEnglish = h('p', { class: 'cap-none no-en' }, 'No English text yet');
  // The saved explanation of the line. Without one Owntube asks Gemini or ReadyServer if you chose it, else the
  // button is a plain link to Google AI Mode: the iPhone always opens those.
  let explained = {};
  let engine = 'google';
  const explain = h('a', { class: 'tool', target: '_blank', rel: 'noopener', onclick: (e) => {
    if (!facebook && !shownPaused) toggle();
    const saved = textOf && explained[textOf.id];
    if (!saved && engine === 'google') return;
    e.preventDefault();
    const url = explain.href;
    if (!saved) return askServer(textOf, url);
    openExplanation(textOf, saved, url);
  } }, 'Explain');
  const googleLink = (url) => h('a', { class: 'explain-again', href: url, target: '_blank', rel: 'noopener' }, 'Ask Google instead');
  function askServer(about, url) {
    const status = h('p', { role: 'status' }, `Asking ${ENGINES[engine]}. This can take half a minute, or longer when it is busy.`);
    let shut;
    openModal((close) => {
      shut = close;
      return h('div', { class: 'sheet-body' }, h('h2', { lang: 'fr' }, captionOf(about).fr), status, h('button', { class: 'btn wide', type: 'button', autofocus: true, onclick: () => close() }, 'Close'), googleLink(url));
    });
    api.explainAsk(id, about.id, engine).then(({ explanation }) => {
      explained[about.id] = explanation;
      drawText();
      if (!status.closest('dialog[open]')) return; // you closed it: it is saved, and Explain opens it
      shut();
      openExplanation(about, explanation, url);
    }).catch((err) => { status.textContent = err.message; });
  }
  function openExplanation(about, saved, url) {
    const text = h('div', {}, h('h2', { lang: 'fr' }, captionOf(about).fr), explanationView(saved.text));
    const bar = wordPicker(text, () => ({ text: saved.text, line: captionOf(about), videoId: id, loopId: about.id, at: about.a }));
    openModal((close) => h('div', { class: 'sheet-body' },
      saved.changed ? h('p', { class: 'muted' }, 'The French of this loop was changed after this was saved.') : null,
      text,
      bar,
      h('p', { class: 'muted' }, `From: ${byName(saved.by)}`),
      h('button', { class: 'btn wide', type: 'button', autofocus: true, onclick: () => close() }, 'Close'),
      googleLink(url)));
  }
  if (isAdmin() && hasText) api.explainOf(id).then((r) => { explained = r.texts; engine = r.engine; drawText(); }).catch(() => {}); // without it: Google
  // Playing half a loop: the other line stays hidden until you ask for it.
  let revealed = false;
  const guessing = () => (mode === 'loops' ? guessOf(runner.half) : null);
  const revealBtn = h('button', { class: 'tool', type: 'button', onclick: () => { revealed = true; drawText(); } });
  const fullBtn = h('button', { class: 'tool', type: 'button', onclick: () => { revealed = true; runner.playFull(); drawText(); } }, 'Play the full loop');
  const guessRow = h('div', { class: 'cap-tools guess', hidden: true }, revealBtn, fullBtn);
  const sizeBtn = (label, name, dir) => h('button', { class: 'tool', type: 'button', 'aria-label': name, onclick: () => resize(dir) }, label);
  const focusBtn = h('button', { class: 'tool', type: 'button', 'aria-pressed': 'false', onclick: () => {
    const on = screen.classList.toggle('focus');
    focusBtn.setAttribute('aria-pressed', String(on));
    focusBtn.textContent = on ? 'Show video' : 'Only text';
    if (!on) reveal(shownLoop);
  } }, 'Only text');
  const captions = h('section', { class: 'captions', 'aria-label': 'Subtitles' }, h('div', { class: 'cap-text' }, frLine, enLine, noEnglish, noText), guessRow, h('div', { class: 'cap-tools', hidden: !hasText }, sizeBtn('A−', 'Smaller text', -1), sizeBtn('A+', 'Larger text', 1), focusBtn, explain));
  let textOf = null; // the loop whose text is shown

  function resize(dir) {
    const at = SIZES.indexOf(prefs.get('phoneText', 1));
    prefs.set('phoneText', SIZES[Math.min(SIZES.length - 1, Math.max(0, (at < 0 ? 2 : at) + dir))]);
    drawText();
  }
  function drawText() {
    const { sure, ...text } = textOf ? captionOf(textOf) : { fr: '', en: '' };
    const guess = textOf && guessing();
    const hide = Boolean(guess) && !revealed;
    // Explain stays while you guess: whether you look at the answer is up to you.
    explain.hidden = !isAdmin() || !text.fr;
    if (!explain.hidden) {
      explain.href = explainUrl(text);
      explain.textContent = explained[textOf.id] ? 'Explain ✓' : 'Explain';
    }
    if (hide) text[guess.hidden] = '';
    const { fr, en } = text;
    const show = Boolean(guess) || prefs.get('phoneEnglish', true);
    guessRow.hidden = !guess;
    revealBtn.hidden = !hide;
    if (guess) revealBtn.textContent = `Show the ${guess.name}`;
    // The subtitles on the picture would give it away.
    cover.hidden = !hide || !started;
    screen.style.setProperty('--size', prefs.get('phoneText', 1));
    frLine.textContent = darkFr.textContent = fr;
    frLine.lang = sure ? 'fr' : '';
    frLine.hidden = !fr;
    noText.hidden = Boolean(fr || en) || (hasText && !textOf) || (audio && !hasText);
    noText.textContent = hide && hasText ? 'Listen, then guess.' : hasText ? 'No text is saved for this loop.' : 'The loops of this video have no subtitle text yet. Read or type it on the Owntube website under 💬 Subtitles, and it shows here.';
    enLine.textContent = show ? en : 'Show English';
    enLine.hidden = !en;
    noEnglish.hidden = !fr || !sure || Boolean(en) || hide || !show;
    enLine.classList.toggle('off', !show);
    enLine.setAttribute('aria-label', guess ? en : show ? `${en} (tap to hide the English)` : 'Show English');
    darkEn.textContent = show ? en : '';
  }

  // ---------- loops ----------
  const runner = new LoopRunner({
    loops,
    repeat: times(prefs.get('phoneRepeat', 3)),
    // Facebook can't be started again by itself after a pause, so it never stops between repeats.
    gap: facebook ? 0 : Number(prefs.get('phoneGap', 1)),
    then: prefs.get('phoneThen', 'next'),
    half: halfFrom(prefs.get('phoneHalf', 'all')),
    spanOf,
    onLap: () => tracking?.loop(),
    onChange: () => {
      if (runner.current) prefs.set(`phoneLoop:${id}`, runner.current.id);
      paint();
    },
  });

  function drawHalves() {
    halves.hidden = mode !== 'loops';
    halves.replaceChildren(...[['all', 'Whole loop', 'Whole loop'], ['first', 'French', 'French half'], ['second', 'English', 'English half']].map(([v, t, name]) => h('button', { type: 'button', 'aria-label': name, 'aria-pressed': String(v === runner.half), onclick: () => {
      if (v === runner.half) return;
      prefs.set('phoneHalf', v);
      runner.half = v;
      revealed = false;
      runner.play(runner.current || savedLoop);
      drawHalves();
      drawLoops();
      drawText();
    } }, t)));
  }

  function drawLoops() {
    shownLoop = undefined; // paint() marks the current loop again
    loopList.replaceChildren(
      ...loops.map((l, i) => {
        const { main, sub } = linesOf(l, i, guessOf(runner.half));
        return h('li', {}, h('button', { class: 'loop', type: 'button', dataset: { id: l.id }, onclick: () => { revealed = false; runner.play(l); drawText(); } }, h('span', { class: 'num' }, String(i + 1)), h('span', { class: 'row-text' }, h('b', {}, main), sub ? h('span', { class: 'muted' }, sub) : null), h('span', { class: 'muted time' }, formatTime(l.a))));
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
      ...(facebook ? [] : [pick('Speed', [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.25, 1.5].map((r) => [r, `${r}×`]), prefs.get('phoneRate', 1), (v) => { prefs.set('phoneRate', Number(v)); player?.setRate(Number(v)); })]),
      ...(whole ? [] : [
        facebook ? null : pick('Pause', [[0, 'None'], [1, '1 s'], [2, '2 s'], [3, '3 s'], [5, '5 s'], [8, '8 s']], prefs.get('phoneGap', 1), (v) => { prefs.set('phoneGap', Number(v)); runner.set({ gap: Number(v) }); }),
        pick('Then', [['next', 'Next loop'], ['around', 'Next, then start over'], ['stop', 'Stop']], prefs.get('phoneThen', 'next'), (v) => { prefs.set('phoneThen', v); runner.set({ then: v }); }),
      ].filter(Boolean)),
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
    seg.hidden = full;
    seg.replaceChildren(...[['loops', `Loops (${loops.length})`, `Loops (${loops.length})`], audio ? ['whole', 'All', 'Whole audio'] : ['whole', 'Video', 'Whole video']].map(([m, t, name]) => h('button', { type: 'button', 'aria-label': name, 'aria-pressed': String(m === mode), onclick: () => setMode(m) }, t)));
    loopList.hidden = mode !== 'loops';
    drawHalves();
    drawSettings();
    paint();
    drawText();
  }

  // ---------- controls ----------
  function toggle() {
    if (!player) return;
    // Facebook ignored "play" and you press it again: start its player anew, at the same second.
    if (started && player.isStuck?.()) return openPlayer(player.getTime());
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
    else toast(list ? 'That was the last one.' : 'Open a playlist to go from video to video.', 'info', 2000);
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
  const darkFr = h('p', { class: 'dark-line', lang: 'fr' });
  const darkEn = h('p', { class: 'dark-line en' });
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
  } }, darkFr, darkEn, darkInfo, h('p', { class: 'dark-info' }, 'Tap: pause or play · Tap twice: leave'));
  const darkBtn = h('button', { class: 'round', type: 'button', 'aria-label': 'Dark screen', onclick: () => { dark.hidden = false; dark.focus({ preventScroll: true }); } }, icon('moon', 22));

  // ---------- notes: the video stops while you write ----------
  const notesBtn = h('button', { class: 'round notes-btn', type: 'button', onclick: () => {
    let goOn = !shownPaused && canControl && !facebook; // when the sheet closes
    if (goOn) toggle();
    const fresh = videoById(id) || video; // the library may have been loaded again
    sortNotes(fresh.notes || []);
    const text = textOf && captionOf(textOf);
    sheet = notesSheet(fresh, {
      time: canControl && player ? Math.round(player.getTime() * 10) / 10 : null,
      line: text && (text.fr || text.en) ? { fr: text.fr, en: text.en, loopId: textOf.id } : null,
      jump: (t) => {
        goOn = false;
        if (mode === 'loops') {
          const l = loops.find((x) => t >= x.a && t < x.b);
          if (l) return runner.play(l, t);
          setMode('whole');
        }
        player?.seek(t);
        player?.play();
      },
      onChange: drawNotes,
    });
    sheet.addEventListener('close', () => goOn && !closed && shownPaused && toggle());
  } }, icon('note', 22));
  let sheet = null;
  function drawNotes() {
    const n = (videoById(id) || video).notes?.length || 0;
    notesBtn.classList.toggle('has', n > 0);
    notesBtn.setAttribute('aria-label', n ? `Notes: ${n}` : 'Notes: none yet');
  }
  drawNotes();

  // ---------- full screen: the controls go away while the video plays ----------
  let idleTimer = null;
  function showChrome(on) {
    if (!full) return;
    clearTimeout(idleTimer);
    screen.classList.toggle('idle', !on);
    if (on && canControl) idleTimer = setTimeout(() => (started && !shownPaused && !scrubbing ? showChrome(false) : showChrome(true)), 3500);
  }

  /** Scrolls the list, and nothing else, to a loop. */
  function reveal(l) {
    const row = l && [...loopList.querySelectorAll('.loop')].find((b) => b.dataset.id === l.id);
    if (!row || screen.classList.contains('focus')) return;
    const top = loopList.scrollTop + row.getBoundingClientRect().top - loopList.getBoundingClientRect().top;
    loopList.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  // ---------- what is shown now ----------
  let shownPaused;
  function paint() {
    const paused = !player || (mode === 'loops' ? runner.isPaused() : player.isPaused());
    if (paused !== shownPaused) {
      shownPaused = paused;
      playBtn.replaceChildren(icon(paused ? 'start' : 'pause', 34));
      playBtn.setAttribute('aria-label', paused ? 'Play' : 'Pause');
      awake.set(!paused);
      if (paused) showChrome(true);
    }
    const l = mode === 'loops' ? runner.current : null;
    const i = loops.indexOf(l);
    const lap = l ? (runner.full ? 'full loop' : runner.repeat === Infinity ? `${runner.done + 1}×` : `${Math.min(runner.done + 1, runner.repeat)}/${runner.repeat}`) : '';
    const text = l ? `Loop ${i + 1} of ${loops.length} · ${lap}` : video.title;
    if (now.textContent !== text) now.textContent = text;
    // The whole video has subtitles too, wherever there is a loop.
    const t = l || !player ? 0 : player.getTime();
    const spoken = l || loops.find((x) => t >= x.a && t < x.b) || null;
    if (spoken !== textOf) {
      textOf = spoken;
      revealed = false;
      drawText();
    }
    darkInfo.textContent = `${paused ? 'Paused' : 'Playing'}${l ? ` · ${text}` : ''}`;
    if (l !== shownLoop) {
      shownLoop = l;
      for (const b of loopList.querySelectorAll('.loop')) {
        const on = b.dataset.id === l?.id;
        b.classList.toggle('on', on);
        if (on) b.setAttribute('aria-current', 'true');
        else b.removeAttribute('aria-current');
      }
      if (started) reveal(l);
    }
  }

  // ---------- the screen ----------
  const head = h('div', { class: 'head' }, h('header', { class: 'top sub' }, back, h('h1', {}, video.title), notesBtn, canControl ? darkBtn : null, home), frame, peek, hint, full ? null : captions);
  const screen = h('div', { class: `watch${full ? ' full' : ''}${canControl ? '' : ' plain'}${facebook ? ' fb' : ''}` }, head, full ? null : [modes, settings, loopList], canControl ? controls : null, dark);
  if (full && canControl) controls.prepend(settings);
  drawLoops();
  view.replaceChildren(screen);
  drawText();
  draw();
  showChrome(true);

  // ---------- the player ----------
  function openPlayer(from) {
    closePlayer()?.destroy();
    hint.hidden = true;
    const made = createPlayer(stage, video, {
      startAt: from,
      ownControls: true,
      subtitles: false,
      onReady: () => {
        if (closed || !canControl || !player) return;
        player.setRate(prefs.get('phoneRate', 1));
        tracking = trackWatching(player, video);
        runner.player = player;
        if (mode === 'loops') runner.play(runner.current || savedLoop, started ? from : undefined);
        else if (started) player.play();
        setTimeout(() => { if (!started && !closed) hint.hidden = false; }, 1500);
      },
      onEnded: () => {
        if (mode === 'loops') return runner.videoEnded();
        rounds += 1;
        prefs.set(`pos:${id}`, 0);
        if (rounds < times(prefs.get('phoneRepeatWhole', 1))) {
          player.seek(0);
          player.play();
        } else {
          // Goes on by itself to what can play; pictures and PDFs wait for you.
          const after = queue.slice(queue.findIndex((v) => v.id === id) + 1).find((v) => !isPage(v));
          if (after) openVideo(after);
        }
      },
      onError: (message) => {
        hint.hidden = true;
        stage.replaceChildren(h('p', { class: 'player-error' }, message));
        closePlayer();
      },
    });
    player = facebook ? steady(made, { onStuck: (stuck) => {
      hint.textContent = started ? 'Tap the video to go on' : 'Tap the video once to start';
      hint.hidden = !stuck;
      if (stuck) showChrome(true);
    } }) : made;
    if (player.element) player.element.controls = false; // our own controls are below
  }
  openPlayer(mode === 'loops' ? savedLoop.a : prefs.get(`pos:${id}`, video.start || 0));

  let ticks = 0;
  const timer = setInterval(() => {
    if (!player || !canControl) return;
    player.watch?.();
    if (!started && !player.isPaused()) {
      started = true;
      hint.hidden = true;
      // The first tap must reach YouTube's own player (iPhone rule); after
      // that a tap on the picture pauses, without YouTube's overlay.
      frame.classList.add('started');
      drawText();
      reveal(shownLoop);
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

  return () => {
    closed = true;
    sheet?.close();
    clearInterval(timer);
    clearTimeout(tapTimer);
    clearTimeout(idleTimer);
    awake.stop();
    closePlayer()?.destroy();
  };
}
