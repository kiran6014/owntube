// The watch page: player, next/previous, study tools (speed, A-B loop, notes,
// subtitles) and the play queue.
import { api, uploadForm } from './api.js';
import { canTest, hasTest } from './test.js';
import { answerOf, splitText } from './test-core.js';
import { captionOf, guessOf, halfFrom, spanOf } from './loop-half.js';
import { explainPanel } from './explain-panel.js';
import { state, videoById, playlistById, refresh, isAdmin, viewingChild } from './state.js';
import { h, formatTime, parseTime, typeBadges, isPage, toast, openModal, prefs, confirmDialog, formDialog, OPEN_LABEL } from './ui.js';
import { createPlayer } from './player.js';
import { trackWatching } from './tracking.js';
import { goAway, myPresenceRules, watchPresence } from './presence.js';
import { renameVideoDialog } from './add.js';
import { startFun, idlePlayer } from './fun.js';
import { ACTIONS, settings, keyMap, shortcutKeys, keyLabel, toggleFocus, setPane, setDrawer, drawerOpen, onLook } from './settings.js';
import { revealSettings } from './settings-page.js';
import { queuePanels } from './play-queue.js';
import { editFileDialog } from './files.js';
import { noteRow, sortNotes } from './notes.js';
import { noteDialog } from './note-dialog.js';
import { isReady, ownPicture, shareTab, tabPicture, toFile } from './capture.js';
import { driveReady, lookAtDrive } from './drive-status.js';

const SPEED = { min: 0.5, max: 2, step: 0.1 };
const REPEATS = [
  ...[1, 2, 5, 7, 10].map((n) => [n, n === 1 ? 'Play once' : `Play ${n}×`]),
  [Infinity, 'Repeat forever'],
];
const GAPS = [1, 2, 3, 5, 0]; // seconds; 0: no pause
/** A choice saved by an earlier version that is no longer in the list: the one closest to it. */
const nearest = (list, v) => (list.includes(v) ? v : list.reduce((best, x) => (Math.abs(x - v) < Math.abs(best - v) ? x : best)));

/** 1 → "1.0×", 0.75 → "0.75×". */
const speedText = (r) => `${Number(r.toFixed(2)) === Number(r.toFixed(1)) ? r.toFixed(1) : r.toFixed(2)}×`;

/** The next speed up (1) or down (-1), on whole tenths: 0.75 goes to 0.8 or 0.7. */
function nextSpeed(rate, dir) {
  const tenths = rate / SPEED.step;
  const next = dir > 0 ? Math.floor(tenths + 1e-6) + 1 : Math.ceil(tenths - 1e-6) - 1;
  return Math.min(SPEED.max, Math.max(SPEED.min, Math.round(next) / 10));
}

/** A bar of three: a button on each side of the current value, which always shows. */
function stepBar(middle, { back, forward, onStep }) {
  const side = ([sign, title], dir) => h('button', { class: 'btn small step-side', type: 'button', title, 'aria-label': title, onclick: () => onStep(dir) }, sign);
  const minus = side(back, -1);
  const plus = side(forward, 1);
  return {
    parts: [minus, middle, plus],
    /** Greys a side out at the end of the range. */
    ends(atStart, atEnd) {
      minus.disabled = atStart;
      plus.disabled = atEnd;
    },
  };
}

/**
 * A small button that shows its current setting and opens a list of choices
 * on click (used for the loop repeats, the pause between them and what comes after).
 * With `step` ({ back, forward: [sign, title], around }) it gets a button on each side that
 * goes one choice back or on; `around` goes from the last choice to the first.
 */
function pickMenu({ label, options, value, show, onPick, extra = null, step = null }) {
  let current = value;
  const btn = h('button', { class: 'btn small pick-btn', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' });
  const list = h('div', { class: 'menu-list pick-list', role: 'menu', 'aria-label': label, hidden: true });
  const bar = step && stepBar(btn, { ...step, onStep: (dir) => pick(options[(at() + dir + options.length) % options.length][0], false) });
  const at = () => options.findIndex(([v]) => v === current);
  const wrap = h('span', { class: `menu pick${bar ? ' step-bar' : ''}`, role: bar ? 'group' : null, 'aria-label': bar ? label : null }, ...(bar ? bar.parts : [btn]), list);
  // An on/off choice under the list (extra: { text, on, onToggle }); the menu stays open.
  const extraCheck = h('span', { class: 'pick-check', 'aria-hidden': 'true' });
  const extraBtn = extra && h('button', { class: 'pick-extra', type: 'button', role: 'menuitemcheckbox', onclick: () => { extra.on = !extra.on; drawExtra(); extra.onToggle(extra.on); } }, extraCheck, extra.text);
  function drawExtra() {
    extraCheck.textContent = extra.on ? '☑' : '☐';
    extraBtn.setAttribute('aria-checked', String(extra.on));
  }
  if (extra) drawExtra();
  const textOf = (v) => options.find(([o]) => o === v)?.[1] ?? String(v);
  function update() {
    btn.textContent = show(current);
    if (bar && !step.around) bar.ends(at() <= 0, at() === options.length - 1);
    btn.title = `${label}: ${textOf(current)}`;
    btn.setAttribute('aria-label', `${label}: ${textOf(current)}`);
    list.replaceChildren(
      ...options.map(([v, text]) =>
        h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(v === current), onclick: () => pick(v) }, h('span', { class: 'pick-check', 'aria-hidden': 'true' }, v === current ? '✓' : ''), text),
      ),
      ...(extra ? [extraBtn] : []),
    );
  }
  function pick(v, focus = true) {
    current = v;
    close();
    update();
    onPick(v);
    if (focus) btn.focus();
  }
  const onDoc = (e) => {
    if (!wrap.contains(e.target)) close();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      btn.focus();
    }
  };
  function close() {
    list.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onDoc, true);
    wrap.removeEventListener('keydown', onKey);
  }
  btn.addEventListener('click', () => {
    if (!list.hidden) return close();
    list.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onDoc, true);
    wrap.addEventListener('keydown', onKey);
    (list.querySelector('[aria-checked="true"]') || list.firstElementChild)?.focus();
  });
  update();
  /** Shows another choice without picking it (a step of the TEF plan sets it). */
  wrap.show = (v) => { current = v; update(); };
  return wrap;
}

/** A small button that goes to the next choice with each press; after the last one comes the first. */
function cycleButton({ label, options, value, show, onPick }) {
  let at = options.findIndex(([v]) => v === value);
  const btn = h('button', { class: 'btn small pick-btn cycle-btn', type: 'button', onclick: () => {
    at = (at + 1) % options.length;
    update();
    onPick(options[at][0]);
  } });
  function update() {
    btn.textContent = show(options[at][0]);
    btn.title = `${label}: ${options[at][1]}. Press for: ${options[(at + 1) % options.length][1]}`;
    btn.setAttribute('aria-label', `${label}: ${options[at][1]}`);
  }
  update();
  btn.show = (v) => { at = options.findIndex(([o]) => o === v); update(); };
  return btn;
}

/** 83.46 → "1:23.4" (loops need tenths of a second). */
function formatPrecise(t) {
  if (!Number.isFinite(t)) return '–';
  return `${formatTime(t)}.${Math.floor((t % 1) * 10)}`;
}

/** Snapshots that did not reach OneDrive, by video: they survive a look at another page. */
const unsavedShots = new Map();

/**
 * Renders the watch page into `view` and returns a controller:
 *   destroy(), background() (keep playing in the mini player while another page
 *   is shown), foreground(), isBackground(), keepsPlaying().
 * onAdvance(video) is called instead of changing the page when the next video
 * should start while you're on another page; onClose() when the mini player's ✕
 * is pressed there. guide() is the step of the TEF plan this video is opened
 * for, if any (see guideBy() below). moment: { loop, at } to start with (a loop's id, or seconds).
 */
export function renderWatch(view, { videoId, listId, background = false, onAdvance, onClose, guide, moment = null }) {
  const video = videoById(videoId);
  if (!video) {
    view.replaceChildren(
      h('div', { class: 'empty' }, h('h2', {}, 'Video not found'), h('p', {}, 'It may have been deleted.'), h('a', { class: 'btn', href: '#/library' }, 'Back to library')),
    );
    return { destroy() {}, background() {}, foreground() {}, isBackground: () => background, keepsPlaying: () => false };
  }
  let playlist = listId ? playlistById(listId) : null;
  if (playlist && !playlist.videoIds.includes(video.id)) playlist = null; // video was removed from that playlist
  const queue = playlist ? playlist.videoIds.map(videoById).filter(Boolean) : state.videos;
  const index = queue.findIndex((v) => v.id === video.id);
  const prev = index > 0 ? queue[index - 1] : null;
  const next = index >= 0 && index < queue.length - 1 ? queue[index + 1] : null;
  const link = (v) => `#/watch/${v.id}${playlist ? `?list=${playlist.id}` : ''}`;
  const go = (v) => {
    // The mini player skips pictures and PDFs: they need the page.
    if (inBackground && isPage(v)) v = queue.slice(queue.indexOf(v)).find((x) => !isPage(x));
    if (!v) return;
    if (inBackground) onAdvance?.(v);
    else location.hash = link(v);
  };
  let inBackground = background;

  const cleanups = [];
  let player = null;
  let tracking = null;
  let destroyed = false;

  // ---------- preferences ----------
  let autoplay = prefs.get('autoplayNext', true);
  let subtitlesOn = prefs.get('subtitles', true);
  let rate = prefs.get('rate', 1);

  // ---------- player ----------
  const frame = h('div', { class: 'player-frame' });
  const holder = h('div', { class: 'player-holder' });
  frame.append(holder);
  // The slot keeps the video's place in the page while the player floats as a mini player.
  const slot = h('div', { class: 'player-slot' }, frame);

  // Wide (16:9) or tall (9:16) frame. Facebook reels start tall; the Facebook
  // player also reports its real shape. The ⇕ button switches by hand and is
  // remembered for this video in this browser.
  const shapeKey = `shape:${video.id}`;
  let shapeChosen = prefs.get(shapeKey, null);
  let shape = shapeChosen || (video.source === 'facebook' && video.facebookKind === 'reel' ? 'tall' : 'wide');
  const shapeBtn = h('button', { class: 'btn', type: 'button', title: 'Switch between a wide frame and a tall frame for vertical videos like reels and shorts', onclick: () => { shapeChosen = shape === 'tall' ? 'wide' : 'tall'; prefs.set(shapeKey, shapeChosen); applyShape(shapeChosen); } });
  function applyShape(s) {
    shape = s;
    slot.classList.toggle('tall', s === 'tall');
    frame.classList.toggle('tall', s === 'tall');
    shapeBtn.textContent = s === 'tall' ? '▭ Wide frame' : '▯ Tall frame';
    shapeBtn.setAttribute('aria-pressed', String(s === 'tall'));
  }
  applyShape(shape);
  // An audio file has no picture: a low frame with its name and the browser's own bar.
  if (video.kind === 'audio' && video.source === 'upload') {
    slot.classList.add('audio');
    frame.classList.add('audio');
    frame.append(h('div', { class: 'audio-face', 'aria-hidden': 'true' }, '🎵 ', video.title));
  }

  const savedPos = prefs.get(`pos:${video.id}`, 0);
  const startAt = savedPos > 10 ? savedPos : undefined;
  let resumeAt = null; // set when the player is rebuilt (switching controls)

  function showError(message) {
    errorShown = true;
    frame.querySelector('.player-error')?.remove();
    let skipTimer = null;
    const actions = h('div', { class: 'actions' });
    if (video.url) actions.append(h('a', { class: 'btn', href: video.url, target: '_blank', rel: 'noopener noreferrer' }, OPEN_LABEL[video.source]));
    if (next) actions.append(h('button', { class: 'btn primary', type: 'button', onclick: () => go(next) }, 'Skip to next'));
    const countdown = h('p', { class: 'muted' });
    const box = h('div', { class: 'box' }, h('h3', {}, video.kind ? 'Can’t play this file' : 'Can’t play this video'), h('p', {}, message), actions, countdown);
    frame.append(h('div', { class: 'player-error', role: 'alert' }, box));
    if (next && autoplay) {
      let left = 6;
      countdown.append(`Skipping to the next video in ${left}s… `, h('button', { class: 'btn small', type: 'button', onclick: () => { clearInterval(skipTimer); countdown.remove(); } }, 'Stay here'));
      skipTimer = setInterval(() => {
        left -= 1;
        if (left <= 0) {
          clearInterval(skipTimer);
          go(next);
        } else countdown.firstChild.textContent = `Skipping to the next video in ${left}s… `;
      }, 1000);
      cleanups.push(() => clearInterval(skipTimer));
    }
  }

  // ---------- header + controls ----------
  const titleText = h('span', {}, video.title);
  // Rename right here (Facebook reels and Telegram imports often arrive with a placeholder title).
  const renameBtn = h('button', {
    class: 'icon-btn rename-btn', type: 'button', title: 'Rename this video', 'aria-label': 'Rename this video',
    onclick: async () => {
      const v = await (video.kind ? editFileDialog(video) : renameVideoDialog(video));
      if (!v) return;
      video.title = v.title;
      titleText.textContent = v.title;
      if (!video.kind) return;
      Object.assign(video, { about: v.about, file: v.file });
      showAbout();
    },
  }, '✎');
  const title = h('h1', { class: 'watch-title' }, titleText, renameBtn);
  const aboutText = h('p', { class: 'file-about' }); // the note of an audio file
  const showAbout = () => { aboutText.textContent = video.about || ''; aboutText.hidden = !video.about; };
  showAbout();
  const meta = h(
    'div',
    { class: 'watch-meta' },
    typeBadges(video),
    video.language ? h('span', { class: 'lang' }, video.language) : null,
    video.author ? h('span', {}, video.author) : null,
    playlist ? h('span', {}, `${index + 1} of ${queue.length} in `, h('a', { href: `#/playlist/${playlist.id}` }, playlist.name)) : h('span', {}, `${index + 1} of ${queue.length} in library`),
    video.url ? h('a', { href: video.url, target: '_blank', rel: 'noopener noreferrer' }, `${OPEN_LABEL[video.source]} ↗`) : null,
  );
  if (startAt) {
    const resumed = h('span', {}, `Resumed at ${formatTime(startAt)} · `, h('button', { class: 'time-link', type: 'button', onclick: () => { player?.seek(0); resumed.remove(); } }, 'start over'));
    meta.append(resumed);
  }

  // ---------- mini player and picture-in-picture ----------
  // Uploaded files can use the browser's own picture-in-picture window. YouTube,
  // Drive and Facebook players live inside an iframe that other sites can't pop
  // out, so for those the player floats in a corner of this page instead.
  let miniWanted = prefs.get('miniPlayer', true);
  let miniPages = prefs.get('miniOtherPages', true);
  let autoPip = false; // we opened the browser's picture-in-picture window ourselves
  let errorShown = false;
  let pinned = false; // floated by the button, not by scrolling
  let dismissed = false; // closed with ✕ until the video is back in view
  let outOfView = false;
  const nativePip = video.source === 'upload' && !video.kind && document.pictureInPictureEnabled;
  const pipBtn = h(
    'button',
    { class: 'btn', type: 'button', 'aria-pressed': 'false', title: nativePip ? 'Picture-in-picture: keep the video in a small window (I)' : 'Float the video in a corner while you use the page (I)', onclick: () => togglePip() },
    nativePip ? '⧉ Picture-in-picture' : '⧉ Mini player',
  );
  const miniBox = h('input', { type: 'checkbox', checked: miniWanted, onchange: (e) => { miniWanted = e.target.checked; prefs.set('miniPlayer', miniWanted); updateDock(); } });
  const miniBar = h(
    'div',
    { class: 'mini-bar' },
    h('button', { class: 'mini-btn', type: 'button', title: 'Back to the video', onclick: () => {
      if (inBackground) return (location.hash = link(video));
      pinned = false;
      updateDock();
      slot.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } }, video.kind ? '↑ Back to audio' : '↑ Back to video'),
    h('button', { class: 'mini-btn', type: 'button', title: 'Move to the other side', 'aria-label': 'Move mini player to the other side', onclick: () => { frame.classList.toggle('left'); prefs.set('miniLeft', frame.classList.contains('left')); } }, '⇆'),
    h('button', { class: 'mini-btn', type: 'button', title: 'Close the mini player', 'aria-label': 'Close mini player', onclick: () => {
      if (inBackground) return onClose?.();
      pinned = false;
      dismissed = true;
      updateDock();
    } }, '✕'),
  );
  frame.append(miniBar);
  if (prefs.get('miniLeft', false)) frame.classList.add('left');
  function updateDock() {
    const docked = inBackground || pinned || (miniWanted && outOfView && !dismissed);
    if (docked === frame.classList.contains('docked')) return;
    frame.classList.toggle('docked', docked);
    if (!nativePip) pipBtn.setAttribute('aria-pressed', String(docked));
  }
  async function togglePip() {
    if (nativePip && player?.canPip?.()) {
      try {
        await player.togglePip();
      } catch {
        toast('Picture-in-picture is not available right now. Start the video first, then try again.', 'warn');
      }
      return;
    }
    pinned = !frame.classList.contains('docked');
    dismissed = !pinned;
    updateDock();
  }
  const observer = new IntersectionObserver(
    ([entry]) => {
      outOfView = entry.intersectionRatio < 0.4 && entry.boundingClientRect.top < 0;
      if (!outOfView) dismissed = false;
      updateDock();
    },
    { threshold: [0, 0.4, 1] },
  );
  observer.observe(slot);
  cleanups.push(() => observer.disconnect());

  const miniPagesBox = h('input', { type: 'checkbox', checked: miniPages, onchange: (e) => { miniPages = e.target.checked; prefs.set('miniOtherPages', miniPages); } });
  const autoplayBox = h('input', { type: 'checkbox', checked: autoplay, onchange: (e) => { autoplay = e.target.checked; prefs.set('autoplayNext', autoplay); } });
  const subsBtn = h('button', { class: 'btn', type: 'button', 'aria-pressed': String(subtitlesOn), title: 'Show or hide subtitles (S)', onclick: () => toggleSubtitles() }, 'CC Subtitles');
  const subSelect =
    video.source === 'upload' && video.subtitles.length > 1
      ? h('select', { class: 'chip', 'aria-label': 'Subtitle track', onchange: (e) => player?.setSubtitles(subtitlesOn, e.target.value) }, video.subtitles.map((s) => h('option', { value: s.id }, s.label)))
      : null;
  let nativeControls = prefs.get('ytNativeControls', false); // see "Owntube's own control bar" below
  const nativeBox = h('input', { type: 'checkbox', checked: nativeControls, onchange: (e) => { nativeControls = e.target.checked; prefs.set('ytNativeControls', nativeControls); rebuildPlayer(); } });
  const controls = h(
    'div',
    { class: 'controls' },
    video.source !== 'drive' && (video.source === 'youtube' || video.subtitles.length) ? subsBtn : null,
    subSelect,
    pipBtn,
    video.kind ? null : shapeBtn,
    h('span', { class: 'spacer' }),
    h('label', { class: 'switch' }, miniBox, 'Mini player when scrolling'),
    h('label', { class: 'switch', title: 'Keep the video playing in a corner when you open the library, a playlist or settings' }, miniPagesBox, 'Mini player on other pages'),
    h('label', { class: 'switch' }, autoplayBox, 'Autoplay next'),
    video.source === 'youtube' ? h('label', { class: 'switch', title: 'Turn on to use YouTube’s own control bar. Its hover overlay (title, dimming, More videos) then appears over the video.' }, nativeBox, 'YouTube’s own controls') : null,
    h('button', { class: 'icon-btn', type: 'button', title: 'Keyboard shortcuts (?)', 'aria-label': 'Keyboard shortcuts', onclick: showShortcuts }, '⌨'),
  );

  function toggleSubtitles() {
    subtitlesOn = !subtitlesOn;
    prefs.set('subtitles', subtitlesOn);
    subsBtn.setAttribute('aria-pressed', String(subtitlesOn));
    player?.setSubtitles(subtitlesOn, subSelect?.value);
    toast(subtitlesOn ? 'Subtitles on' : 'Subtitles off', 'info', 1500);
  }

  // ---------- Drive notice ----------
  const driveNotice =
    video.source === 'drive'
      ? h(
          'div',
          { class: 'notice' },
          h('p', {}, h('b', {}, 'Google Drive player. '), 'Drive doesn’t let other apps control its player, so speed, A-B loop, notes at the current time and auto-advance are not available here. Use Next when you’re done.', video.kind ? ' To get them, download the file from Drive and upload it to the playlist instead.' : ''),
          h('p', {}, 'Seeing “You need access”, a sign-in page, or “No preview available”? In Drive choose ', h('b', {}, 'Share › General access › Anyone with the link'), '. If Drive says the video is still processing, wait and reload. Very large or unusual files may never preview; upload them here instead.'),
        )
      : null;

  // ---------- study tools ----------
  const loop = { a: null, b: null, on: false, repeat: prefs.get('loopRepeat', Infinity), gap: prefs.get('loopGap', 0), done: 0, waiting: null, half: halfFrom(prefs.get('loopHalf', 'all')), full: false };
  const loopStatus = h('span', { class: 'loop-status' });
  const loopBtn = h('button', { class: 'btn small', type: 'button', 'aria-pressed': 'false', title: 'Loop between A and B (R)', onclick: () => setLoop(!loop.on) }, 'Loop');
  // Speed: − and + change it by 0.1, the button between them shows it and goes back to normal.
  const speedBtn = h('button', { class: 'btn small pick-btn', type: 'button', onclick: () => setRate(1) });
  const speed = stepBar(speedBtn, { back: ['−', 'Slower by 0.1 ([)'], forward: ['+', 'Faster by 0.1 (])'], onStep: (dir) => setRate(nextSpeed(rate, dir)) });
  const speedBar = h('span', { class: 'step-bar speed-bar', role: 'group', 'aria-label': 'Playback speed' }, speed.parts);
  function drawSpeed() {
    speedBtn.textContent = speedText(rate);
    speedBtn.title = `Speed ${speedText(rate)}${rate === 1 ? '' : '. Click for normal speed'}`;
    speedBtn.setAttribute('aria-label', speedBtn.title);
    speed.ends(rate <= SPEED.min, rate >= SPEED.max);
  }
  drawSpeed();
  loop.repeat = loop.repeat === null ? Infinity : nearest(REPEATS.map(([n]) => n), loop.repeat);
  loop.gap = nearest(GAPS, loop.gap);
  // Repeats, pause and "then" side by side. Each shows its setting on the button
  // and opens its choices on click; repeats also has − and +, and the pause changes with each press.
  const repeatMenu = pickMenu({
    label: 'Loop repeats',
    options: REPEATS,
    value: loop.repeat,
    show: (n) => `🔁 ${n === Infinity ? '∞' : `${n}×`}`,
    step: { back: ['−', 'Fewer repeats'], forward: ['+', 'More repeats (after 10×: forever)'] },
    onPick: (n) => {
      loop.repeat = n;
      loop.done = 0;
      prefs.set('loopRepeat', n === Infinity ? null : n);
      updateLoopUi();
    },
  });
  const gapBtn = cycleButton({
    label: 'Pause between repeats',
    options: GAPS.map((g) => [g, g ? `${g} s` : 'no pause']),
    value: loop.gap,
    show: (g) => `⏸ ${g}s`,
    onPick: (g) => {
      loop.gap = g;
      prefs.set('loopGap', g);
    },
  });

  // ---------- half of a loop: hear the French, guess the English (or the other way round) ----------
  // For saved loops only. The other line stays hidden until you ask (and the
  // picture too, if you chose that); then the whole loop can be played once.
  let guessing = false; // a half loop was started and is still the one in use
  let revealed = false;
  let hidePicture = prefs.get('halfHidePicture', false);
  const halfMenu = pickMenu({
    label: 'Part of the loop',
    options: [
      ['all', 'Whole loop'],
      ['first', 'First half: hear the French, guess the English'],
      ['second', 'Second half: hear the English, guess the French'],
    ],
    value: loop.half,
    show: (v) => ({ all: '◯ Whole', first: '◐ French', second: '◑ English' })[v],
    step: { back: ['‹', 'Previous: whole loop, French or English'], forward: ['›', 'Next: whole loop, French or English'], around: true },
    onPick: (v) => {
      loop.half = v;
      prefs.set('loopHalf', v);
      const l = video.loops.find((x) => x.id === activeLoopId);
      if (l && (loop.on || guessing)) playSavedLoop(l);
      else renderLoops();
      updateHalfUi();
    },
    extra: {
      text: 'Hide the video while testing',
      on: hidePicture,
      onToggle: (on) => {
        hidePicture = on;
        prefs.set('halfHidePicture', on);
        updateHalfUi();
      },
    },
  });
  /** The stretch that is played now: all of A-B, or half of a saved loop. */
  const span = () => spanOf(loop, activeLoopId && !loop.full ? loop.half : 'all');
  /** A loop's name for the list; while guessing only the line you hear. */
  function nameOf(l) {
    const guess = guessOf(loop.half);
    return guess ? captionOf(l)[guess.heard] : l.label;
  }
  const halfCover = h('div', { class: 'half-cover', hidden: true }, '🙈 Picture hidden while you guess');
  frame.append(halfCover);
  const halfText = h('div', { class: 'half-text', 'aria-live': 'polite' });
  let halfShown = null; // what halfText shows, so a repeat doesn't announce it again
  const revealBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => { revealed = true; updateHalfUi(); fullBtn.focus(); } });
  const fullBtn = h('button', { class: 'btn', type: 'button', onclick: () => playFullLoop() }, '▶ Play the full loop');
  /**
   * 💡 on a subtitle line: its saved explanation, or else a new one is asked
   * (explain-panel.js). The parent always has this button,
   * also while guessing; without a French line it says why.
   */
  let testing = prefs.get('studyMode', 'learn') === 'test';
  const explained = isAdmin() ? explainPanel(video, { onChange: () => markExplained(), test: testing }) : null;
  if (explained) cleanups.push(() => explained.destroy());
  const explainBtn = () => isAdmin() && h('button', { class: 'btn explain-btn', type: 'button', title: 'Explain this line: the saved explanation, or else a new one is asked', onclick: () => {
    updateLine();
    const text = lineLoop && captionOf(lineLoop);
    if (!text?.fr) return toast(video.loops.some((x) => captionOf(x).fr) && !lineLoop ? 'Play a loop first, then press Explain.' : `Nothing to explain yet: this ${lineLoop ? 'loop' : 'video'} has no French text. ${video.loops.length ? 'Read or type it under 💬 Subtitles.' : 'Save loops first, then read or type their text under 💬 Subtitles.'}`, 'info', 6000);
    pauseToRead();
    explained.press(lineLoop.id, text);
  } }, '💡 Explain');
  const halfPanel = h('section', { class: 'half-panel', hidden: true, 'aria-label': 'Guess the other half' }, halfText, h('div', { class: 'half-actions' }, revealBtn, fullBtn, explainBtn()));
  // The subtitle of the loop that plays, or was played last, under the video.
  let lineLoop = null;
  const lineText = h('div', { class: 'line-text' });
  const linePanel = h('section', { class: 'line-panel', hidden: true, 'aria-label': 'Subtitle' }, lineText, explainBtn());
  let lineShown = null; // what lineText shows
  /** ✓ on the button when this line's explanation is saved. */
  function markExplained() {
    const has = Boolean(lineLoop && explained?.has(lineLoop.id));
    for (const b of [linePanel, halfPanel].map((p) => p.querySelector('.explain-btn'))) if (b) b.textContent = has ? '💡 Explain ✓' : '💡 Explain';
  }
  function updateLine() {
    if (!player?.controllable) return;
    const t = player.getTime();
    const now = video.loops.find((x) => x.id === activeLoopId) || video.loops.find((x) => t >= x.a && t < x.b);
    lineLoop = now || video.loops.find((x) => x.id === lineLoop?.id) || null;
    const { fr, en, sure } = lineLoop ? captionOf(lineLoop) : { fr: '', en: '' };
    const secret = !halfPanel.hidden && !revealed; // the answer must not be on the page
    const some = video.loops.some((x) => captionOf(x).fr);
    linePanel.hidden = !halfPanel.hidden || !(some || (isAdmin() && !video.kind));
    const shown = secret ? '' : JSON.stringify([fr, en, sure, some, Boolean(lineLoop), video.loops.length > 0]);
    if (explained && lineLoop) explained.follow(lineLoop.id, { fr, en }, secret);
    markExplained();
    if (shown === lineShown) return;
    lineShown = shown;
    if (secret) return lineText.replaceChildren();
    lineText.replaceChildren(
      fr || en ? h('p', { class: 'line-fr', lang: fr && sure ? 'fr' : null }, fr || en) : h('p', { class: 'muted' }, lineLoop ? 'No text is saved for this loop.' : some ? 'The subtitle shows here when a loop starts.' : video.loops.length ? 'The loops of this video have no text yet.' : 'This video has no saved loops yet.'),
      ...(fr && en ? [h('p', { class: 'line-en' }, en)] : []),
    );
  }
  const lineTimer = setInterval(updateLine, 250);
  cleanups.push(() => clearInterval(lineTimer));
  function updateHalfUi() {
    const l = guessing ? video.loops.find((x) => x.id === activeLoopId) : null;
    const guess = l ? guessOf(loop.half) : null;
    halfPanel.hidden = !guess;
    halfCover.hidden = !guess || revealed || !hidePicture;
    updateLine();
    if (!guess) return;
    revealBtn.hidden = revealed;
    revealBtn.textContent = `Show the ${guess.name}`;
    const text = captionOf(l);
    const shown = JSON.stringify([l.id, text, loop.half, revealed, Boolean(guided?.hideText)]);
    if (shown === halfShown) return;
    halfShown = shown;
    if (guided?.hideText && !revealed) return halfText.replaceChildren(h('p', { class: 'muted' }, 'Listen. The text is hidden in this step.'));
    const line = (key) => h('p', { class: `half-${key}`, lang: text.sure ? key : null }, text[key]);
    halfText.replaceChildren(
      text[guess.heard] ? line(guess.heard) : h('p', { class: 'muted' }, 'Listen, then guess.'),
      ...(!revealed ? [] : [text[guess.hidden] ? line(guess.hidden) : h('p', { class: 'muted' }, `No ${guess.name} text is saved for this loop. Look at the picture.`)]),
    );
  }
  /** The answer: the whole loop once, then what comes after the repeats. */
  function playFullLoop() {
    if (!player?.controllable || loop.a === null) return;
    revealed = true;
    player.seek(loop.a);
    setLoop(true, { full: true });
  }

  // ---------- saved loops (markers) ----------
  // Several A-B loops per video, saved in data/library.json with the video.
  video.loops ||= [];
  let activeLoopId = null;
  let loopThen = prefs.get('loopThen', 'stop');
  const thenMenu = pickMenu({
    label: 'After the repeats',
    options: [
      ['stop', 'Then stop'],
      ['next', 'Then next saved loop'],
    ],
    value: loopThen,
    show: (v) => (v === 'next' ? '⏭' : '⏹'),
    onPick: (v) => {
      loopThen = v;
      prefs.set('loopThen', v);
    },
  });
  // Continue mode: loops follow one another with no gap. Moving a loop's B
  // moves the next loop's A with it (and moving A moves the B before it), and
  // after "Save A-B" the next A starts where that loop ended. Handy for fixing
  // loops made from inaccurate subtitles.
  let chain = prefs.get('loopChain', false);
  const chainBtn = h('button', { class: 'btn small icon', type: 'button', onclick: () => setChain(!chain) }, '⛓');
  function setChain(on) {
    chain = on;
    prefs.set('loopChain', on);
    chainBtn.setAttribute('aria-pressed', String(on));
    chainBtn.setAttribute('aria-label', 'Continue mode: each loop starts where the one before ends');
    chainBtn.title = on
      ? 'Continue mode is ON: moving a B moves the next loop’s A too, and after Save A-B the next A starts at that B. Click to turn off.'
      : 'Continue mode: each loop starts where the one before ends (moving a B moves the next loop’s A). Click to turn on.';
  }
  setChain(chain);
  // The list's order: by video time (default), or by when each loop was made, newest at the bottom or the top.
  // The numbers always follow the video's time order.
  const SORTS = ['time', 'bottom', 'top'];
  const SORT_LABEL = { time: ['⏱', 'In video time order (loops you add land where they belong)'], bottom: ['⇣', 'Newest added at the bottom'], top: ['⇡', 'Newest added at the top'] };
  let sortMode = SORTS.includes(prefs.get('loopOrder', 'time')) ? prefs.get('loopOrder', 'time') : 'time';
  const sortBtn = h('button', { class: 'btn small icon', type: 'button', onclick: () => { touched = true; setSort(SORTS[(SORTS.indexOf(sortMode) + 1) % SORTS.length]); renderLoops(); } });
  let touched = false;
  function setSort(mode) {
    sortMode = mode;
    if (touched) prefs.set('loopOrder', mode); // only a click is a choice; the old 'loopSort' key held the old default for everyone
    const next = SORT_LABEL[SORTS[(SORTS.indexOf(mode) + 1) % SORTS.length]][1];
    sortBtn.textContent = SORT_LABEL[mode][0];
    sortBtn.title = `${SORT_LABEL[mode][1]}. Click for: ${next.toLowerCase()}.`;
    sortBtn.setAttribute('aria-label', `Loop order: ${SORT_LABEL[mode][1]}. Click to change.`);
  }
  setSort(sortMode);
  const loopsList = h('ol', { class: 'loops' });
  // Shift+click picks a run of loops, Ctrl/⌘+click adds or removes one. The
  // picked loops can be shifted in time; two that follow one another can merge.
  const selected = new Set();
  let anchorId = null;
  const selectionBar = h('div', { class: 'loop-selection', hidden: true, role: 'group', 'aria-label': 'Selected loops' });
  const loopCount = h('span', { class: 'tab-count' });
  const noteCount = h('span', { class: 'tab-count' });
  // Loops and Notes share the place under the study tools. Notes glows green when this video has some.
  const notesBox = h('div', { class: 'notes-box', id: 'side-notes', role: 'tabpanel', 'aria-label': 'Notes' });
  const loopsBox = h('div', { class: 'loops-box', id: 'side-loops', role: 'tabpanel', 'aria-label': 'Saved loops' });
  const sideTab = (key, name, count, title) => h('button', { class: 'side-tab', type: 'button', role: 'tab', title, 'aria-controls': `side-${key}`, onclick: () => showSide(key), onkeydown: (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    const other = key === 'loops' ? 'notes' : 'loops';
    showSide(other);
    (other === 'loops' ? loopsTab : notesTab).focus();
  } }, name, count);
  const loopsTab = sideTab('loops', 'Loops', loopCount, 'Saved loops are remembered with this video');
  const notesTab = sideTab('notes', 'Notes', noteCount, 'Your notes on this video');
  function showSide(key, save = true) {
    if (save) prefs.set('sideTab', key);
    for (const [k, tab, box] of [['loops', loopsTab, loopsBox], ['notes', notesTab, notesBox]]) {
      tab.setAttribute('aria-selected', String(k === key));
      tab.tabIndex = k === key ? 0 : -1;
      box.hidden = k !== key;
    }
  }
  showSide(prefs.get('sideTab', 'loops') === 'notes' ? 'notes' : 'loops', false);
  // ✓ = "I checked these loops by hand". Shows in the library and can be filtered there.
  const verifyBtn = h('button', { class: 'btn small icon', type: 'button', onclick: async () => {
    try {
      const { video: v } = await api.setLoopsVerified(video.id, !video.loopsVerified);
      // The page may hold an older copy than the library list (it is replaced on refresh): set both.
      for (const x of new Set([video, videoById(video.id)])) if (x) { if (v.loopsVerified) x.loopsVerified = v.loopsVerified; else delete x.loopsVerified; }
      paintVerify();
    } catch (err) {
      toast(err.message, 'error');
    }
  } }, '✓');
  function paintVerify() {
    const on = !!video.loopsVerified;
    verifyBtn.setAttribute('aria-pressed', String(on));
    verifyBtn.classList.toggle('primary', on);
    const t = on ? 'Loops verified. Click to mark them as not checked.' : 'Mark these loops as verified (you checked them)';
    verifyBtn.title = t;
    verifyBtn.setAttribute('aria-label', t);
  }
  paintVerify();
  // 🎓 = "I practised this video": the Test page lists it by name.
  const eligibleBtn = h('button', { class: 'btn small icon', type: 'button', onclick: async () => {
    try {
      const { video: v } = await api.setTestEligible(video.id, !video.testEligible);
      for (const x of new Set([video, videoById(video.id)])) if (x) { if (v.testEligible) x.testEligible = v.testEligible; else delete x.testEligible; }
      paintEligible();
      toast(!v.testEligible ? 'Removed from the test eligible videos.' : hasTest(video) ? 'Test eligible: listed under “What to test” on the 🧪 Test page.' : 'Test eligible. Its loops have no text yet: read or type it on 💬 Subtitles first.', 'info', 3500);
    } catch (err) {
      toast(err.message, 'error');
    }
  } }, '🎓');
  function paintEligible() {
    const on = !!video.testEligible;
    eligibleBtn.setAttribute('aria-pressed', String(on));
    eligibleBtn.classList.toggle('primary', on);
    const t = on ? 'Test eligible. Click to take it off the Test page’s list.' : 'Mark as test eligible (you practised this video)';
    eligibleBtn.title = t;
    eligibleBtn.setAttribute('aria-label', t);
    testBtn.hidden = !hasTest(video);
  }
  const testBtn = h('a', { class: 'btn', href: `#/test/${video.id}`, title: 'Test yourself on this video’s loops' }, '🧪 Test me');
  paintEligible();
  // L and T (parent only, like the explanations): show the explanation of each loop, or hide it.
  const modeBtn = (letter, name, test, about) => h('button', { class: 'btn small icon mode-btn', type: 'button', 'aria-label': `${name} mode`, title: `${name} mode: ${about}`, onclick: () => {
    if (testing === test) return;
    testing = test;
    prefs.set('studyMode', test ? 'test' : 'learn');
    explained.setTest(test);
    paintMode();
    toast(`${name} mode: ${about}`, 'info', 2500);
  } }, letter);
  const learnBtn = modeBtn('L', 'Learn', false, 'the open explanation shows by itself for each loop');
  const testModeBtn = modeBtn('T', 'Test', true, 'the explanation of each loop is hidden until you show it');
  function paintMode() {
    learnBtn.setAttribute('aria-pressed', String(!testing));
    testModeBtn.setAttribute('aria-pressed', String(testing));
  }
  paintMode();
  const textMark = video.textVerified ? h('span', { class: 'text-mark', role: 'img', title: 'Subtitles read: ready to test and read', 'aria-label': 'Subtitles read' }, '💬') : null;
  const savedLoopsSection = h(
    'div',
    { class: 'saved-loops' },
    h(
      'div',
      { class: 'side-tabs', role: 'tablist', 'aria-label': 'Loops and notes of this video' },
      loopsTab,
      notesTab,
    ),
    notesBox,
    loopsBox,
  );
  loopsBox.append(
      h(
        'div',
        { class: 'study-controls saved-loops-actions' },
        h('button', { class: 'btn small icon', type: 'button', title: 'Previous saved loop (,)', 'aria-label': 'Previous saved loop', onclick: () => stepLoop(-1) }, '⏮'),
        h('button', { class: 'btn small icon', type: 'button', title: 'Next saved loop (.)', 'aria-label': 'Next saved loop', onclick: () => stepLoop(1) }, '⏭'),
        h('span', { class: 'study-sep', 'aria-hidden': 'true' }),
        explained ? h('span', { class: 'mode-pair', role: 'group', 'aria-label': 'Learn or Test mode' }, learnBtn, testModeBtn) : null,
        video.source === 'drive' ? null : h('button', { class: 'btn small icon', type: 'button', title: 'Auto loops: from subtitles or a transcript, one per line or one per sentence', 'aria-label': 'Auto loops', onclick: () => autoLoopsDialog() }, '⚡'),
        verifyBtn, canTest() && !video.kind ? eligibleBtn : null, textMark,
        h('button', { class: 'btn small icon', type: 'button', title: 'Shift loops: move every loop boundary a little earlier or later', 'aria-label': 'Shift loops', onclick: () => shiftLoopsDialog() }, '⇆'),
      ),
    selectionBar,
    loopsList,
  );
  /** A click on a loop (in the list or on the bar): Shift or Ctrl/⌘ selects, a plain click plays. */
  function clickLoop(e, l, options) {
    if (!e.shiftKey && !e.ctrlKey && !e.metaKey) {
      selected.clear();
      anchorId = l.id;
      return playSavedLoop(l, options);
    }
    if (e.shiftKey) {
      const order = displayOrder().map(([x]) => x.id);
      const from = order.includes(anchorId) ? anchorId : order.includes(activeLoopId) ? activeLoopId : l.id;
      anchorId = from;
      const [i, j] = [order.indexOf(from), order.indexOf(l.id)].sort((x, y) => x - y);
      if (!e.ctrlKey && !e.metaKey) selected.clear();
      for (const id of order.slice(i, j + 1)) selected.add(id);
    } else {
      // The first Ctrl+click keeps the loop you were on as part of the selection.
      if (!selected.size && activeLoopId && activeLoopId !== l.id) selected.add(activeLoopId);
      if (!selected.delete(l.id)) selected.add(l.id);
      anchorId = l.id;
    }
    renderLoops();
    loopsList.querySelector(`[data-loop-id="${l.id}"] .loop-play`)?.focus({ preventScroll: true });
  }
  function clearSelection() {
    if (!selected.size) return false;
    selected.clear();
    renderLoops();
  }
  function renderSelection() {
    for (const id of selected) if (!video.loops.some((l) => l.id === id)) selected.delete(id);
    selectionBar.hidden = !selected.size;
    if (!selected.size) return selectionBar.replaceChildren();
    const picked = video.loops.map((l, i) => [l, i]).filter(([l]) => selected.has(l.id));
    const consecutive = picked.length === 2 && picked[1][1] === picked[0][1] + 1;
    selectionBar.replaceChildren(
      h('b', {}, `${selected.size} selected`),
      h('button', { class: 'btn small', type: 'button', title: 'Move the start and end of the selected loops earlier or later', onclick: () => shiftLoopsDialog() }, '⇆ Shift time'),
      ...(consecutive ? [h('button', { class: 'btn small', type: 'button', title: `Join loops ${picked[0][1] + 1} and ${picked[1][1] + 1} into one`, onclick: () => mergeSelected() }, '⨝ Merge')] : []),
      h('button', { class: 'icon-btn', type: 'button', title: 'Clear the selection (Esc)', 'aria-label': 'Clear the selection', onclick: clearSelection }, '✕'),
    );
  }
  /** After the server moved or joined loops: the A-B in use follows the active loop. */
  function syncActive() {
    const l = video.loops.find((x) => x.id === activeLoopId);
    if (!l) return;
    loop.a = l.a;
    loop.b = l.b;
    loop.done = 0;
    updateLoopUi();
  }
  async function mergeSelected() {
    const ids = [...selected];
    try {
      await flushSaves();
      const r = await api.mergeLoops(video.id, ids);
      video.loops = r.loops;
      if (ids.includes(activeLoopId)) activeLoopId = r.loop.id;
      selected.clear();
      anchorId = r.loop.id;
      syncActive();
      renderLoops();
      toast(`Merged into loop ${video.loops.findIndex((l) => l.id === r.loop.id) + 1}.`, 'info', 1800);
      refresh().catch(() => {});
    } catch (err) {
      toast(err.message, 'error');
    }
  }
  /** Moves every loop boundary by some seconds (for loops whose times are a little early or late). */
  async function shiftLoopsDialog() {
    if (!(video.loops || []).length) return toast('This video has no saved loops yet.', 'info');
    const SHIFT_KEY = 'owntube:loopShift';
    const amount = h('input', { type: 'number', step: 0.1, min: -5, max: 5, value: localStorage.getItem(SHIFT_KEY) || '0.5', style: 'max-width:7em', 'aria-label': 'Seconds' });
    const onlyAuto = h('input', { type: 'checkbox', checked: (video.loops || []).some((l) => l.auto) });
    const ids = selected.size ? [...selected] : null;
    const heading = ids ? `Shift ${ids.length} selected loop${ids.length > 1 ? 's' : ''}` : 'Shift loops';
    const choice = await openModal((close) =>
      h(
        'form',
        { class: 'dialog-body', onsubmit: (e) => { e.preventDefault(); close({ seconds: Number(amount.value), ...(ids ? { ids } : { onlyAuto: onlyAuto.checked }) }); } },
        h('header', { class: 'dialog-header' }, h('h2', {}, heading), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => close() }, '✕')),
        h('label', { class: 'field' }, h('span', {}, `Move ${ids ? 'the selected loops’' : 'every loop'} start and end by (seconds)`), amount),
        h('p', { class: 'hint' }, 'A plus number moves them later (for example +0.5 when each loop cuts the end of a sentence), a minus number earlier. You can shift again or press Shift loops with the opposite number to undo.'),
        ids ? h('p', { class: 'hint' }, 'Only the loops you selected move.') : h('label', { class: 'switch' }, onlyAuto, h('span', {}, 'Only the auto loops (your own loops stay)')),
        h('footer', { class: 'dialog-footer' }, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'), h('button', { class: 'btn primary', type: 'submit' }, 'Shift loops')),
      ),
    );
    if (!choice) return;
    if (!Number.isFinite(choice.seconds) || choice.seconds === 0 || Math.abs(choice.seconds) > 5) return toast('Use a number between -5 and 5, not 0.', 'error');
    try {
      await flushSaves();
      const r = await api.shiftLoops(video.id, choice);
      localStorage.setItem(SHIFT_KEY, String(choice.seconds));
      video.loops = r.loops;
      syncActive();
      renderLoops();
      toast(`${r.moved} loop(s) moved by ${choice.seconds > 0 ? '+' : ''}${choice.seconds} s.`);
      refresh().catch(() => {});
    } catch (err) {
      toast(err.message, 'error');
    }
  }
  /** One loop per sentence from a subtitle file or a pasted transcript with times. */
  async function autoLoopsDialog() {
    const text = h('textarea', { rows: 8, spellcheck: 'false', placeholder: '0:01\nBonjour à tous.\n0:04\nAujourd’hui on parle de…\n\n(or paste the contents of a .srt / .vtt file)' });
    const file = h('input', { type: 'file', accept: '.srt,.vtt,.txt,text/vtt,text/plain', 'aria-label': 'Subtitle or transcript file' });
    file.addEventListener('change', async () => {
      const f = file.files[0];
      if (!f) return;
      if (f.size > 2 * 1024 * 1024) return toast('That file is too big for subtitles (over 2 MB).', 'error');
      text.value = await f.text();
    });
    const subs = video.subtitles || [];
    const pick = subs.length
      ? h('select', { 'aria-label': 'Use a subtitle file of this video' }, h('option', { value: '' }, 'Pasted text or chosen file'), subs.map((x) => h('option', { value: x.id }, `Subtitles: ${x.label}`)))
      : null;
    const replace = h('input', { type: 'checkbox', checked: video.loops.some((l) => l.auto) });
    // One loop per line keeps the file's own timing; joining makes one loop per sentence (. ? !).
    const MODE_KEY = 'owntube:autoLoopMode';
    const mode = h(
      'select',
      { 'aria-label': 'How to make the loops' },
      h('option', { value: 'lines' }, 'One loop per subtitle line (as timed in the file)'),
      h('option', { value: 'sentences' }, 'Join lines into sentences (ends at . ? !)'),
    );
    mode.value = localStorage.getItem(MODE_KEY) === 'sentences' ? 'sentences' : 'lines';
    const choice = await openModal((close) =>
      h(
        'form',
        { class: 'dialog-body', onsubmit: (e) => { e.preventDefault(); localStorage.setItem(MODE_KEY, mode.value); close({ text: text.value, subtitleId: pick?.value || '', replace: replace.checked, mode: mode.value }); } },
        h('header', { class: 'dialog-header' }, h('h2', {}, 'Auto loops'), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => close() }, '✕')),
        pick ? h('label', { class: 'field' }, h('span', {}, 'From'), pick) : null,
        h('label', { class: 'field' }, h('span', {}, 'A .srt or .vtt file, or a transcript as text'), file),
        text,
        h('label', { class: 'field' }, h('span', {}, 'Loops'), mode),
        h(
          'details',
          { class: 'help' },
          h('summary', {}, 'Where to get a transcript'),
          h('ol', {},
            h('li', {}, 'YouTube: under the video, open the description (…more), press ', h('b', {}, 'Show transcript'), ', select the whole transcript with the mouse, copy, and paste it here. The lines with times (0:05) are used; nothing is downloaded from YouTube.'),
            h('li', {}, 'Your own videos: use the .srt or .vtt subtitle file (or one you added to this video).'),
            h('li', {}, '“One loop per subtitle line” keeps every line as its own loop. “Join lines into sentences” joins short lines until the sentence ends (. ? !).'),
          ),
        ),
        h('label', { class: 'switch' }, replace, h('span', {}, 'Replace the auto loops made before (your own loops stay)')),
        h('footer', { class: 'dialog-footer' }, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'), h('button', { class: 'btn primary', type: 'submit' }, 'Make loops')),
      ),
    );
    if (!choice) return;
    try {
      const r = await api.autoLoops(video.id, { ...choice, duration: player?.getDuration?.() || null });
      video.loops = r.loops;
      renderLoops();
      toast(`${r.added} loop(s) made from ${r.found} ${r.mode === 'sentences' ? 'sentence(s)' : 'subtitle line(s)'}.${r.full ? ' The video has reached the limit of saved loops.' : ''}`);
      refresh().catch(() => {});
    } catch (err) {
      toast(err.message, 'error');
    }
  }
  // ---------- YouTube: Owntube's own control bar ----------
  // YouTube's hover overlay (title strip, dimming, control bar, "More videos")
  // can't be switched off on a player that has controls. So by default the
  // YouTube player is created with controls=0 and Owntube draws the bar under
  // the video: play/pause, position, full screen. The switch "YouTube's own
  // controls" brings the native bar back (the player is rebuilt at the same
  // spot); with it on, a loop only has the clear layer to hold the overlay off.
  const ownControls = () => video.source === 'youtube' && !nativeControls;
  const ytPlay = h('button', { class: 'btn small', type: 'button', title: 'Play or pause (Space)', 'aria-label': 'Play or pause', onclick: () => togglePlay() }, '▶');
  const ytTime = h('span', { class: 'yt-time muted' }, '0:00');
  const ytSeek = h('input', { class: 'yt-seek', type: 'range', min: 0, max: 1000, value: 0, step: 1, 'aria-label': 'Position in the video' });
  let seeking = false;
  ytSeek.addEventListener('input', () => {
    seeking = true;
    const d = Number(player?.getDuration?.());
    if (d > 0) ytTime.textContent = `${formatTime((ytSeek.value / 1000) * d)} / ${formatTime(d)}`;
  });
  ytSeek.addEventListener('change', () => {
    const d = Number(player?.getDuration?.());
    if (d > 0) player.seek((ytSeek.value / 1000) * d);
    seeking = false;
  });
  const ytFull = h('button', { class: 'btn small', type: 'button', title: 'Full screen', 'aria-label': 'Full screen', onclick: () => (document.fullscreenElement ? document.exitFullscreen() : frame.requestFullscreen?.())?.catch?.(() => {}) }, '⛶');
  // Sound: a mute button and a volume slider. Your choice is kept in this
  // browser and given to every YouTube player (see player.js "want").
  const sound = { muted: prefs.get('ytMuted', false), volume: prefs.get('ytVolume', 100) };
  const ytMute = h('button', { class: 'btn small yt-mute', type: 'button', onclick: () => toggleMute() });
  const ytVol = h('input', { class: 'yt-vol', type: 'range', min: 0, max: 100, step: 1, value: sound.volume, 'aria-label': 'Volume' });
  ytVol.addEventListener('input', () => {
    sound.volume = Number(ytVol.value);
    if (sound.volume > 0) sound.muted = false;
    else sound.muted = true;
    player?.setVolume?.(sound.volume);
    player?.setMuted?.(sound.muted);
    saveSound();
  });
  function saveSound() {
    prefs.set('ytMuted', sound.muted);
    prefs.set('ytVolume', sound.volume);
    updateSoundUi();
  }
  function toggleMute() {
    if (video.source !== 'youtube' || !player?.setMuted) return false;
    sound.muted = !sound.muted;
    if (!sound.muted && sound.volume === 0) sound.volume = 50;
    player.setVolume(sound.volume);
    player.setMuted(sound.muted);
    saveSound();
    toast(sound.muted ? 'Sound off' : 'Sound on', 'info', 1000);
  }
  function updateSoundUi() {
    ytMute.textContent = sound.muted ? '🔇 Muted' : sound.volume < 50 ? '🔉' : '🔊';
    ytMute.classList.toggle('is-muted', sound.muted);
    ytMute.setAttribute('aria-pressed', String(sound.muted));
    ytMute.setAttribute('aria-label', sound.muted ? 'Sound is off: turn it on' : 'Turn the sound off');
    ytMute.title = `${sound.muted ? 'Sound is off. Click to turn it on' : 'Mute'} (${keysOf('mute') || 'no key'})`;
    ytVol.value = String(sound.muted ? 0 : sound.volume);
    ytVol.classList.toggle('is-muted', sound.muted);
  }
  const ytSound = h('span', { class: 'yt-sound' }, ytMute, ytVol);
  const ytBar = h('div', { class: 'yt-bar', hidden: !ownControls() }, ytPlay, ytTime, ytSeek, ytSound, ytFull);
  function updateYtBar() {
    if (player?.controllable && !loop.waiting) player.checkRate?.(); // with either control bar
    ytBar.hidden = !ownControls() || errorShown;
    if (ytBar.hidden || !player?.controllable) return;
    if (!loop.waiting) player.checkSound?.(); // sound back if anything left it muted
    const d = Number(player.getDuration?.());
    const t = Number(player.getTime?.());
    ytPlay.textContent = player.isPaused() ? '▶' : '⏸';
    if (!(d > 0) || seeking) return;
    ytSeek.value = Math.round((t / d) * 1000);
    ytTime.textContent = `${formatTime(t)} / ${formatTime(d)}`;
  }
  const ytBarTimer = setInterval(updateYtBar, 250);
  cleanups.push(() => clearInterval(ytBarTimer));
  /** Builds the YouTube player again (other controls), carrying on from the same second. */
  function rebuildPlayer() {
    if (!player?.controllable || destroyed) return;
    const t = Number(player.getTime());
    const wasPaused = player.isPaused();
    if (Number.isFinite(t)) resumeAt = Math.floor(t);
    tracking?.stop();
    tracking = null;
    if (loop.waiting) player.hold?.(false);
    clearTimeout(loop.waiting);
    loop.waiting = null;
    player.destroy();
    holder.replaceChildren();
    startPlayer();
    if (wasPaused) setTimeout(() => player?.pause?.(), 1500);
    updateShield();
    updateYtBar();
  }

  // ---------- keep YouTube's own overlay away while a loop plays ----------
  // YouTube dims the video and shows its title bar, "More videos" and controls
  // when its player is PAUSED (and when the pointer is over it). The old gap
  // between repeats used pauseVideo(), so the paused screen showed every
  // repeat. Now a loop on YouTube never pauses: the gap is faked by holding at
  // the start of the sentence, muted and in the slowest speed (player.hold),
  // so the picture stays visible and YouTube thinks it is playing.
  // While a loop is on, a clear layer also sits over the player so that
  // hovering doesn't bring up YouTube's controls: a click pauses or plays, a
  // double click goes full screen. Turn the loop off (R or Loop) to get
  // YouTube's own controls back.
  const shield = h('div', { class: 'loop-shield', hidden: true, title: 'Click to pause or play · double-click for full screen' });
  if (video.source === 'youtube') {
    shield.addEventListener('click', () => togglePlay());
    shield.addEventListener('dblclick', () => (document.fullscreenElement ? document.exitFullscreen() : frame.requestFullscreen?.()).catch?.(() => {}));
    frame.append(shield);
  }
  function updateShield() {
    if (video.source !== 'youtube') return;
    shield.hidden = !((ownControls() || loop.on) && !errorShown && !video.locked);
  }
  /** Play or pause from our own buttons; a loop that was paused by hand stays paused. */
  function togglePlay() {
    if (!player) return;
    userPausedLoop = !player.isPaused();
    player.toggle();
  }
  /** Pauses, also in the silence between two repeats; Play goes on with the same loop. */
  function pauseToRead() {
    if (loop.waiting) {
      clearTimeout(loop.waiting);
      loop.waiting = null;
      if (!loop.on) loop.done = loop.full ? 0 : loop.repeat - 1; // the next loop was due: this one once more first
      loop.on = true;
      player.hold?.(false);
      player.seek(span().a);
      player.pause();
      userPausedLoop = true;
      updateLoopUi();
    } else if (!player.isPaused()) togglePlay();
  }
  /** Waits between repeats: hold quietly where the player can (YouTube), else pause. */
  function holdPlayer() {
    if (player.hold) player.hold(true);
    else player.pause();
  }

  // ---------- loop timeline under the player ----------
  // The saved loops as coloured stretches of the video's length; the loop that
  // is playing has its own colour, an unsaved A-B is outlined. Click a stretch
  // to play that loop, or anywhere else on the bar to jump there.
  // Zoom: the mouse wheel zooms in and out around the pointer; when zoomed,
  // drag the bar (or scroll sideways, or Shift + wheel) to move along it.
  // The small R at the end shows the whole video again.
  // Neighbouring loops take turns through a set of colours (in time order), so
  // loops that touch never melt into one block.
  const loopTrack = h('div', { class: 'loop-track' });
  const loopHead = h('span', { class: 'loop-playhead', 'aria-hidden': 'true' });
  const zoomReset = h('button', { class: 'loop-zoom-reset', type: 'button', title: 'Show the whole video (reset zoom)', 'aria-label': 'Reset zoom', onclick: () => setView(0, barDuration) }, 'R');
  const loopBar = h(
    'div',
    { class: 'loop-bar', hidden: true },
    h('span', { class: 'loop-bar-label', 'aria-hidden': 'true' }, 'Loops'),
    h('div', { class: 'loop-track-wrap' }, loopTrack, loopHead),
    zoomReset,
  );
  let barDuration = 0;
  const barView = { from: 0, to: 0 }; // the stretch of the video the bar shows, in seconds
  const MIN_VIEW = 3; // seconds: the deepest zoom
  let lastZoomInput = 0;
  const zoomed = () => barDuration > 0 && barView.to - barView.from < barDuration - 0.01;
  function setView(from, to) {
    if (!barDuration) return;
    lastZoomInput = Date.now();
    const span = Math.min(barDuration, Math.max(Math.min(MIN_VIEW, barDuration), to - from));
    from = Math.min(Math.max(0, from), barDuration - span);
    barView.from = from;
    barView.to = from + span;
    renderLoopBar();
  }
  const timeAt = (clientX) => {
    const r = loopTrack.getBoundingClientRect();
    return barView.from + ((clientX - r.left) / r.width) * (barView.to - barView.from);
  };
  loopTrack.addEventListener(
    'wheel',
    (e) => {
      if (!barDuration) return;
      e.preventDefault();
      const r = loopTrack.getBoundingClientRect();
      const span = barView.to - barView.from;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.width : 1; // lines / pages → pixels
      const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit;
      const dy = e.shiftKey ? 0 : e.deltaY * unit;
      if (Math.abs(dx) > Math.abs(dy)) {
        // sideways: move along the zoomed bar
        if (zoomed()) setView(barView.from + (dx / r.width) * span, barView.to + (dx / r.width) * span);
        return;
      }
      const factor = Math.exp(dy * 0.0015); // wheel down = zoom out, up = in
      const at = timeAt(e.clientX);
      const frac = (at - barView.from) / span;
      const next = span * factor;
      setView(at - frac * next, at - frac * next + next);
    },
    { passive: false },
  );
  // Drag to move along a zoomed bar; a click without a drag still jumps there.
  let drag = null;
  let dragged = false;
  loopTrack.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !zoomed()) return;
    drag = { x: e.clientX, from: barView.from, to: barView.to, id: e.pointerId };
    dragged = false;
  });
  loopTrack.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (!dragged && Math.abs(dx) < 5) return;
    if (!dragged) {
      dragged = true;
      loopTrack.setPointerCapture?.(e.pointerId);
      loopTrack.classList.add('dragging');
    }
    const r = loopTrack.getBoundingClientRect();
    const shift = (dx / r.width) * (drag.to - drag.from);
    setView(drag.from - shift, drag.to - shift);
  });
  const endDrag = () => {
    drag = null;
    loopTrack.classList.remove('dragging');
  };
  loopTrack.addEventListener('pointerup', endDrag);
  loopTrack.addEventListener('pointercancel', endDrag);
  // A drag ends in a click on whatever is under the pointer: swallow it.
  loopTrack.addEventListener(
    'click',
    (e) => {
      if (!dragged) return;
      dragged = false;
      e.stopPropagation();
      e.preventDefault();
    },
    true,
  );
  loopTrack.addEventListener('click', (e) => {
    if (e.target !== loopTrack || !barDuration || !player?.controllable) return;
    player.seek(Math.max(0, Math.min(barDuration, timeAt(e.clientX))));
  });
  const SEG_COLOURS = 4; // .loop-seg.c0 … .c3 in style.css
  const pos = (t) => ((t - barView.from) / (barView.to - barView.from)) * 100;
  const pct = (t) => `${Math.min(100, Math.max(0, pos(t)))}%`;
  const place = (a, b) => `left:${pos(a)}%;width:${((b - a) / (barView.to - barView.from)) * 100}%`;
  function renderLoopBar() {
    const d = player?.controllable ? Number(player.getDuration?.()) : 0;
    const newDuration = Number.isFinite(d) && d > 0 ? d : 0;
    if (newDuration !== barDuration) {
      barDuration = newDuration;
      barView.from = 0;
      barView.to = barDuration;
    }
    const pending = loop.a !== null && loop.b !== null && !video.loops.some((l) => l.id === activeLoopId);
    loopBar.hidden = !barDuration || (!video.loops.length && !pending);
    if (loopBar.hidden) return;
    const isZoomed = zoomed();
    loopBar.classList.toggle('zoomed', isZoomed);
    zoomReset.disabled = !isZoomed;
    zoomReset.title = isZoomed ? `Showing ${formatTime(barView.from)} – ${formatTime(barView.to)}. Click to show the whole video (reset zoom)` : 'Zoom with the mouse wheel over the bar; R shows the whole video again';
    // Colours go by time order, so the loops on either side of one always differ.
    const order = video.loops.map((l, i) => i).sort((x, y) => video.loops[x].a - video.loops[y].a);
    const colour = new Map(order.map((idx, k) => [idx, k % SEG_COLOURS]));
    const segs = [];
    video.loops.forEach((l, i) => {
      if (l.b < barView.from || l.a > barView.to) return; // outside the zoomed stretch
      segs.push(
        h('button', {
          class: `loop-seg c${colour.get(i)}${l.id === activeLoopId ? ' active' : ''}${selected.has(l.id) ? ' selected' : ''}`,
          type: 'button',
          style: place(l.a, l.b),
          title: `Loop ${i + 1} · ${formatPrecise(l.a)} – ${formatPrecise(l.b)}${nameOf(l) ? ` · ${nameOf(l)}` : ''}`,
          'aria-label': `Play loop ${i + 1}, ${formatPrecise(l.a)} to ${formatPrecise(l.b)}`,
          onclick: (e) => clickLoop(e, l, { flash: true }),
        }),
      );
    });
    if (pending) segs.push(h('span', { class: 'loop-seg pending', style: place(loop.a, loop.b), title: `A-B (not saved) · ${formatPrecise(loop.a)} – ${formatPrecise(loop.b)}` }));
    loopTrack.replaceChildren(...segs);
    movePlayhead();
  }
  function movePlayhead() {
    if (loopBar.hidden || !barDuration) return;
    const t = Number(player?.getTime?.());
    const p = Number.isFinite(t) ? pos(t) : 0;
    // Zoomed in and the video has moved off the stretch shown: follow it, a
    // page at a time, unless you've just been zooming or dragging yourself.
    if (zoomed() && (p < 0 || p > 100) && !drag && Date.now() - lastZoomInput > 2500) {
      const span = barView.to - barView.from;
      return setView(t - span * 0.1, t + span * 0.9);
    }
    loopHead.hidden = p < 0 || p > 100; // off the zoomed stretch
    loopHead.style.left = pct(Number.isFinite(t) ? t : 0);
  }
  const barTimer = setInterval(() => {
    // The length is only known once the player has loaded the video.
    if (!barDuration && player?.controllable && Number(player.getDuration?.()) > 0) renderLoopBar();
    else movePlayhead();
  }, 250);
  cleanups.push(() => clearInterval(barTimer));

  // ---------- nudging a saved loop by half a second ----------
  const NUDGE = 0.5;
  const MIN_LOOP = 0.3; // the server refuses shorter loops
  const saveTimers = new Map();
  function nudgeLoop(l, which, delta, { focus = true } = {}) {
    if (!player?.controllable) return;
    const d = Number(player.getDuration?.());
    const end = Number.isFinite(d) && d > 0 ? d : Infinity;
    const round = (t) => Math.round(t * 100) / 100;
    let { a, b } = l;
    // Continue mode: the loop before (for A) or after (for B) moves with it.
    const { prev, next } = chain ? neighbours(l) : {};
    if (which === 'a') a = round(Math.min(Math.max(prev ? prev.a + MIN_LOOP : 0, a + delta), b - MIN_LOOP));
    else b = round(Math.min(Math.max(a + MIN_LOOP, b + delta), next ? next.b - MIN_LOOP : end));
    if (a === l.a && b === l.b) return toast(which === 'a' ? 'A can’t move further that way.' : 'B can’t move further that way.', 'info', 1500);
    l.a = a;
    l.b = b;
    if (which === 'a' && prev && prev.b !== a) {
      prev.b = a;
      scheduleSave(prev);
    }
    if (which === 'b' && next && next.a !== b) {
      next.a = b;
      scheduleSave(next);
    }
    video.loops.sort((x, y) => x.a - y.a);
    // Play the changed loop: from A when A moved, from just before B when B moved.
    loop.a = a;
    loop.b = b;
    activeLoopId = l.id;
    if (!loop.on) setLoop(true);
    loop.done = 0;
    const played = span();
    player.seek(which === 'a' ? played.a : Math.max(played.a, played.b - 1.5));
    player.play();
    updateLoopUi();
    renderLoops();
    // Not after a key press: a focused button would take the next Space.
    if (focus) loopsList.querySelector(`[data-nudge="${l.id}:${which}:${delta > 0 ? '+' : '-'}"]`)?.focus();
    else revealLoop(l.id);
    scheduleSave(l);
  }
  /** The − and + keys: A of the loop in use, saved or not yet saved. */
  function nudgeA(delta) {
    if (!player?.controllable) return false;
    if (loop.a === null) return toast('Set A first, or play a saved loop.', 'info', 2000);
    const saved = video.loops.find((l) => l.id === activeLoopId);
    if (saved) nudgeLoop(saved, 'a', delta, { focus: false });
    else {
      const d = Number(player.getDuration?.());
      const max = loop.b !== null ? loop.b - MIN_LOOP : d > 0 ? d - MIN_LOOP : Infinity;
      loop.a = Math.round(Math.max(0, Math.min(max, loop.a + delta)) * 100) / 100;
      loop.done = 0;
      player.seek(loop.a);
      player.play();
      updateLoopUi();
    }
    toast(`A ${formatPrecise(loop.a)}`, 'info', 1000);
  }
  /** The loops just before and after this one in time order. */
  function neighbours(l) {
    const i = video.loops.indexOf(l);
    return { prev: video.loops[i - 1] || null, next: video.loops[i + 1] || null };
  }
  /** Saves a loop's times once the clicking stops. */
  function scheduleSave(l) {
    clearTimeout(saveTimers.get(l.id));
    saveTimers.set(
      l.id,
      setTimeout(async () => {
        saveTimers.delete(l.id);
        try {
          const { loop: saved } = await api.updateLoop(video.id, l.id, { a: l.a, b: l.b });
          Object.assign(l, saved);
        } catch (err) {
          toast(err.message, 'error');
        }
      }, 500),
    );
  }
  /** Saves waiting nudges now, so they can't undo a later shift or merge. */
  async function flushSaves() {
    const waiting = [...saveTimers];
    saveTimers.clear();
    for (const [id, t] of waiting) {
      clearTimeout(t);
      const l = video.loops.find((x) => x.id === id);
      if (l) await api.updateLoop(video.id, id, { a: l.a, b: l.b });
    }
  }
  cleanups.push(() => {
    // Leaving the page: save what is still waiting.
    for (const [id, t] of saveTimers) {
      clearTimeout(t);
      const l = video.loops.find((x) => x.id === id);
      if (l) api.updateLoop(video.id, id, { a: l.a, b: l.b }).catch(() => {});
    }
    saveTimers.clear();
  });
  const nudgeBtn = (l, i, which, delta) =>
    h(
      'button',
      {
        class: 'nudge-btn',
        type: 'button',
        dataset: { nudge: `${l.id}:${which}:${delta > 0 ? '+' : '-'}` },
        title: `${which.toUpperCase()} ${delta > 0 ? 'later' : 'earlier'} by ${NUDGE} s`,
        'aria-label': `Loop ${i + 1}: move ${which.toUpperCase()} ${delta > 0 ? 'later' : 'earlier'} by half a second`,
        onclick: () => nudgeLoop(l, which, delta),
      },
      delta > 0 ? '+' : '−',
    );
  const nudges = (l, i) =>
    h(
      'span',
      { class: 'loop-nudge', role: 'group', 'aria-label': `Adjust loop ${i + 1}` },
      h('span', { class: 'nudge-key' }, 'A'),
      nudgeBtn(l, i, 'a', -NUDGE),
      nudgeBtn(l, i, 'a', NUDGE),
      h('span', { class: 'nudge-key' }, 'B'),
      nudgeBtn(l, i, 'b', -NUDGE),
      nudgeBtn(l, i, 'b', NUDGE),
    );

  // Newest by when the loop was made; loops made together (auto loops) go by time.
  const created = (l) => String(l.createdAt || '');
  function displayOrder() {
    const items = video.loops.map((l, i) => [l, i]);
    if (sortMode === 'time') return items;
    items.sort(([x, i], [y, j]) => (created(x) < created(y) ? -1 : created(x) > created(y) ? 1 : i - j));
    return sortMode === 'top' ? items.reverse() : items;
  }
  function renderLoops() {
    updateHalfUi();
    renderSelection();
    renderLoopBar();
    loopCount.textContent = video.loops.length ? ` ${video.loops.length}` : '';
    loopsList.replaceChildren(
      ...displayOrder().map(([l, i]) =>
        h(
          'li',
          { class: `loop-item${l.id === activeLoopId ? ' active' : ''}${selected.has(l.id) ? ' selected' : ''}`, dataset: { loopId: l.id } },
          h(
            'button',
            { class: 'loop-play', type: 'button', title: `${nameOf(l) ? `Play this loop: ${nameOf(l)}` : 'Play this loop'} (Shift+click to select)`, 'aria-label': `Play loop ${i + 1}${nameOf(l) ? `: ${nameOf(l)}` : ''}`, 'aria-pressed': selected.size ? String(selected.has(l.id)) : null, onclick: (e) => clickLoop(e, l) },
            h('span', { class: 'loop-num' }, String(i + 1)),
            h('span', { class: 'loop-time' }, `${formatPrecise(l.a)} – ${formatPrecise(l.b)}`),
          ),
          nudges(l, i),
          h('button', { class: 'icon-btn', type: 'button', title: 'Rename or adjust', 'aria-label': `Edit loop ${i + 1}`, onclick: () => editSavedLoop(l) }, '✎'),
          h('button', { class: 'icon-btn', type: 'button', title: 'Delete loop', 'aria-label': `Delete loop ${i + 1}`, onclick: () => deleteSavedLoop(l) }, '✕'),
        ),
      ),
    );
    if (!video.loops.length) loopsList.append(h('li', { class: 'muted' }, 'None yet. Set A and B, then “Save A-B” (or press L) to keep a sentence for later.'));
  }
  async function saveLoop() {
    if (loop.a === null || loop.b === null) return toast('Set A and B first, then save the loop.', 'warn', 3000);
    const dup = video.loops.find((l) => Math.abs(l.a - loop.a) < 0.2 && Math.abs(l.b - loop.b) < 0.2);
    if (dup) return toast(`That loop is already saved as number ${video.loops.indexOf(dup) + 1}.`, 'info', 2500);
    try {
      const { loop: saved } = await api.addLoop(video.id, { a: loop.a, b: loop.b });
      video.loops.push(saved);
      video.loops.sort((x, y) => x.a - y.a);
      activeLoopId = saved.id;
      renderLoops();
      toast(`Loop ${video.loops.indexOf(saved) + 1} saved.${chain ? ' Next A starts at its end: set B.' : ''}`, 'info', 1800);
      if (chain && player?.controllable) {
        // Continue mode: carry on from this loop's end with A already set there.
        loop.a = saved.b;
        loop.b = null;
        activeLoopId = null;
        setLoop(false);
        player.seek(saved.b);
        player.play();
        renderLoops();
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  }
  function playSavedLoop(l, { flash = false } = {}) {
    if (!player?.controllable) return;
    loop.a = l.a;
    loop.b = l.b;
    activeLoopId = l.id;
    loop.full = false;
    revealed = false;
    guided?.onLoop?.(l.id);
    renderLoops();
    revealLoop(l.id, flash);
    player.seek(span().a);
    setLoop(true);
  }
  /** From a link: the loop, or the second when that loop is gone. */
  function playMoment({ loop: id, at }) {
    if (!player?.controllable) return;
    const l = video.loops.find((x) => x.id === id);
    if (l) return playSavedLoop(l, { flash: true });
    if (loop.on) setLoop(false);
    player.seek(at);
    if (player.isPaused()) player.play?.();
  }
  /** Scrolls the saved loops list (only the list, not the page) to this loop's line. */
  function revealLoop(id, flash) {
    const li = [...loopsList.children].find((x) => x.dataset.loopId === id);
    if (!li) return;
    const top = li.offsetTop - loopsList.offsetTop;
    if (top < loopsList.scrollTop || top + li.offsetHeight > loopsList.scrollTop + loopsList.clientHeight) {
      loopsList.scrollTop = Math.max(0, top - (loopsList.clientHeight - li.offsetHeight) / 2);
    }
    if (flash) {
      li.classList.add('flash');
      setTimeout(() => li.classList.remove('flash'), 1200);
    }
  }
  function stepLoop(dir) {
    if (!video.loops.length) return toast('No saved loops yet.', 'info', 1800);
    const loops = loopsInUse();
    const i = loops.findIndex((l) => l.id === activeLoopId);
    let next;
    if (i >= 0) next = loops[i + dir];
    else {
      const t = player?.getTime() ?? 0;
      next = dir > 0 ? loops.find((l) => l.a > t - 0.5) : [...loops].reverse().find((l) => l.a < t - 0.5);
    }
    if (!next && dir > 0 && guided) return endOfStep();
    if (!next) return toast(dir > 0 ? 'That was the last saved loop.' : 'That was the first saved loop.', 'info', 1800);
    playSavedLoop(next);
  }
  /**
   * Cuts a loop in two, at the playhead when it is inside the loop (else in the
   * middle). Known texts are divided too: a first guess, to correct here.
   */
  async function splitSavedLoop(l, playhead) {
    if (l.b - l.a < 2 * MIN_LOOP) return toast('This loop is too short to split.', 'warn');
    const here = Math.round((playhead ?? -1) * 10) / 10;
    const inside = (t) => t - l.a >= MIN_LOOP - 1e-6 && l.b - t >= MIN_LOOP - 1e-6;
    const fromPlayhead = inside(here);
    const start = Math.round((fromPlayhead ? here : (l.a + l.b) / 2) * 10) / 10;
    const texts = answerOf(l);
    const langs = ['fr', 'en'].filter((k) => texts[k]);
    const share = (start - l.a) / (l.b - l.a);
    const guess = Object.fromEntries(langs.map((k) => [k, splitText(texts[k], share)]));
    const name = { fr: 'French', en: 'English' };
    const values = await formDialog({
      title: 'Split loop into two',
      submit: '✂ Split',
      fields: [
        { name: 'at', label: `Split at (between ${formatPrecise(l.a)} and ${formatPrecise(l.b)})`, value: formatPrecise(start + 0.001), maxlength: 12, hint: fromPlayhead ? 'Where the video is now.' : 'The middle of the loop. To split elsewhere, pause the video there first or type the time.' },
        ...[0, 1].flatMap((i) => langs.map((k) => ({ name: `${k}${i}`, label: `${name[k]}, ${i ? 'second' : 'first'} loop`, value: guess[k][i], maxlength: 500 }))),
      ],
    });
    if (!values) return;
    const at = parseTime(values.at);
    if (at === null) return toast('Write the time like 1:23 or 1:23.4.', 'warn');
    // A name that is the caption itself is divided with it; your own name stays on both.
    const captionName = langs.length && Boolean(answerOf({ label: l.label, auto: l.auto }).fr || answerOf({ label: l.label, auto: l.auto }).en);
    const parts = [0, 1].map((i) => {
      const own = Object.fromEntries(langs.map((k) => [k, values[`${k}${i}`].trim()]));
      return { ...own, ...(captionName ? { label: Object.values(own).filter(Boolean).join(' — ') } : {}) };
    });
    try {
      await flushSaves();
      const r = await api.splitLoop(video.id, l.id, { at, parts });
      video.loops = r.loops;
      if (activeLoopId === l.id) syncActive();
      renderLoops();
      const n = video.loops.findIndex((x) => x.id === r.loop.id) + 1;
      toast(`Split into loops ${n} and ${n + 1}.`, 'info', 2000);
      refresh().catch(() => {});
    } catch (err) {
      toast(err.message, 'error');
    }
  }
  async function editSavedLoop(l) {
    const playhead = player?.controllable ? player.getTime() : null; // before the dialog: the loop may play on
    const values = await formDialog({
      title: 'Edit saved loop',
      fields: [
        { name: 'label', label: 'Name (optional)', value: l.label, placeholder: 'e.g. “Je voudrais…”', maxlength: 80 },
        { name: 'a', label: 'Start (A), like 1:23.4', value: formatPrecise(l.a), maxlength: 12 },
        { name: 'b', label: 'End (B)', value: formatPrecise(l.b), maxlength: 12 },
      ],
      extra: { label: '✂ Split into two…', value: 'split' },
    });
    if (!values) return;
    if (values === 'split') return splitSavedLoop(l, playhead);
    const a = parseTime(values.a);
    const b = parseTime(values.b);
    if (a === null || b === null) return toast('Write the times like 1:23 or 1:23.4.', 'warn');
    try {
      const { prev, next } = chain ? neighbours(l) : {};
      const { loop: saved } = await api.updateLoop(video.id, l.id, { label: values.label, a, b });
      Object.assign(l, saved);
      // Continue mode: the neighbours follow, as long as they stay long enough.
      for (const [n, change] of [
        [prev, { b: l.a }],
        [next, { a: l.b }],
      ]) {
        if (!n) continue;
        const na = change.a ?? n.a;
        const nb = change.b ?? n.b;
        if (na === n.a && nb === n.b) continue;
        if (nb - na < MIN_LOOP) {
          toast('A neighbouring loop would get too short, so it was left as it was.', 'info', 2500);
          continue;
        }
        Object.assign(n, (await api.updateLoop(video.id, n.id, change)).loop);
      }
      video.loops.sort((x, y) => x.a - y.a);
      if (activeLoopId === l.id) {
        loop.a = l.a;
        loop.b = l.b;
        updateLoopUi();
      }
      renderLoops();
    } catch (err) {
      toast(err.message, 'error');
    }
  }
  async function deleteSavedLoop(l) {
    try {
      await api.deleteLoop(video.id, l.id);
      video.loops = video.loops.filter((x) => x.id !== l.id);
      if (activeLoopId === l.id) activeLoopId = null;
      renderLoops();
    } catch (err) {
      toast(err.message, 'error');
    }
  }
  renderLoops();

  // ---------- tap-to-mark: ✋ Mark sentences ----------
  // Play the video and press the tap key (T) each time a sentence starts.
  // Every tap after the first saves a loop from the tap before it to this one,
  // named "Sentence N" and marked auto. The tap is moved a little earlier (the
  // tap offset in Settings, 0.3 s by default) because you hear the start before
  // your finger presses. Backspace undoes the last tap (and its loop).
  const MIN_GAP = 0.3; // the server refuses shorter loops
  let marking = false;
  let taps = []; // [{ t, saving: Promise<loop|null> }]
  const markCount = h('span', { class: 'mark-count' });
  const markHint = h('span', { class: 'muted mark-hint' });
  // What the next tap does: TS (green) starts a sentence, TE (orange) ends the
  // open one, and the same tap starts the sentence after it.
  const markNextCode = h('b', { class: 'mark-next-code' });
  const markNextText = h('span', {});
  const markNext = h('span', { class: 'mark-next', role: 'status', 'aria-live': 'polite' }, markNextCode, markNextText);
  const markTapBtn = h('button', { class: 'btn primary mark-tap', type: 'button', onclick: () => markTap() }, 'Tap: sentence starts');
  const markUndoBtn = h('button', { class: 'btn', type: 'button', onclick: () => markUndo() }, '↶ Undo tap');
  const clearAutoBtn = h('button', { class: 'btn small', type: 'button', title: 'Delete every auto loop of this video (your own loops stay)', onclick: () => clearAutoLoops() }, '🗑 Remove auto loops');
  const markBar = h(
    'div',
    { class: 'mark-bar', hidden: true, role: 'group', 'aria-label': 'Mark sentences' },
    h('b', {}, '✋ Marking sentences'),
    markNext,
    markTapBtn,
    markUndoBtn,
    markCount,
    h('span', { class: 'spacer' }),
    clearAutoBtn,
    h('button', { class: 'btn', type: 'button', onclick: () => setMarking(false) }, 'Done'),
    markHint,
  );
  const markBtn = h('button', { class: 'btn small icon', type: 'button', 'aria-pressed': 'false', 'aria-label': 'Mark sentences', onclick: () => setMarking(!marking) }, '✋');
  savedLoopsSection.querySelector('.saved-loops-actions').append(video.source !== 'drive' ? markBtn : '', h('span', { class: 'study-sep', 'aria-hidden': 'true' }), chainBtn, sortBtn);
  const keysOf = (id) => shortcutKeys()[id].map(keyLabel).join(' / ');
  function updateMarkUi() {
    markBar.hidden = !marking;
    markBtn.setAttribute('aria-pressed', String(marking));
    markBtn.title = `Mark sentences: tap a key at each sentence start to make loops (${keysOf('markMode') || 'no key'})`;
    markTapBtn.title = `Tap at each sentence start (${keysOf('markTap') || 'no key'})`;
    markUndoBtn.title = `Undo the last tap (${keysOf('markUndo') || 'no key'})`;
    markTapBtn.textContent = `Tap${keysOf('markTap') ? ` (${keysOf('markTap')})` : ''}`;
    markUndoBtn.disabled = !taps.length;
    const made = taps.filter((x) => x.made).length;
    const last = taps[taps.length - 1];
    markCount.textContent = !taps.length ? 'No taps yet' : `${made} loop(s) made · open sentence from ${formatPrecise(last.t)}`;
    const ends = taps.length > 0;
    markNext.classList.toggle('te', ends);
    markNextCode.textContent = ends ? 'TE' : 'TS';
    markNextText.textContent = ends ? `next tap ends Sentence ${nextSentenceNumber()} and starts the next` : 'next tap starts a sentence';
    markNext.title = ends ? 'TE: the next tap ends the open sentence (it is saved as a loop) and starts the next one' : 'TS: the next tap starts a sentence';
    const autos = video.loops.filter((l) => l.auto).length;
    clearAutoBtn.hidden = !autos;
    clearAutoBtn.textContent = `🗑 Remove auto loops (${autos})`;
    markHint.textContent = `Taps are moved ${settings().tapOffset ?? 0.3} s earlier (Settings › Mark sentences). Tap once more at the end of the last sentence.`;
  }
  function setMarking(on) {
    if (on && !player?.controllable) return toast('Marking needs a player Owntube can control (not Google Drive).', 'warn');
    marking = on;
    if (on) {
      taps = [];
      if (loop.on) setLoop(false); // a running loop would jump back under your taps
      toast(`Play the video and press ${keysOf('markTap') || 'Tap'} at each sentence start.`, 'info', 3500);
    } else if (taps.some((x) => x.made)) {
      toast(`${taps.filter((x) => x.made).length} sentence loop(s) saved.`, 'info', 2500);
    }
    updateMarkUi();
  }
  /** Next free "Sentence N" number for this video. */
  function nextSentenceNumber() {
    let n = 0;
    for (const l of video.loops) {
      const m = /^Sentence (\d+)$/.exec(l.label || '');
      if (m) n = Math.max(n, Number(m[1]));
    }
    return n + 1 + taps.filter((x) => x.pending).length;
  }
  function markTap() {
    if (!marking || !player?.controllable) return;
    const offset = Number(settings().tapOffset ?? 0.3);
    const t = Math.round(Math.max(0, Number(player.getTime()) - offset) * 100) / 100;
    if (!Number.isFinite(t)) return;
    const prevTap = taps[taps.length - 1];
    const tap = { t, made: false, pending: false, saving: Promise.resolve(null) };
    if (prevTap && t > prevTap.t) {
      if (t - prevTap.t < MIN_GAP) return toast('That tap is too close to the one before it.', 'info', 1500);
      const label = `Sentence ${nextSentenceNumber()}`;
      tap.pending = true;
      tap.saving = api
        .addLoop(video.id, { a: prevTap.t, b: t, label, auto: true })
        .then(({ loop: saved }) => {
          video.loops.push(saved);
          video.loops.sort((x, y) => x.a - y.a);
          tap.made = true;
          renderLoops();
          return saved;
        })
        .catch((err) => {
          toast(err.message, 'error');
          return null;
        })
        .finally(() => {
          tap.pending = false;
          updateMarkUi();
        });
    }
    // A tap before the previous one (you went back) starts a new run of sentences.
    taps.push(tap);
    updateMarkUi();
  }
  async function markUndo() {
    if (!marking) return false;
    const tap = taps.pop();
    if (!tap) return toast('No taps to undo.', 'info', 1500);
    updateMarkUi();
    const saved = await tap.saving;
    if (saved) {
      try {
        await api.deleteLoop(video.id, saved.id);
        video.loops = video.loops.filter((x) => x.id !== saved.id);
        if (activeLoopId === saved.id) activeLoopId = null;
        renderLoops();
        toast(`Removed “${saved.label}”.`, 'info', 1500);
      } catch (err) {
        toast(err.message, 'error');
      }
    }
    updateMarkUi();
  }
  async function clearAutoLoops() {
    const n = video.loops.filter((l) => l.auto).length;
    if (!n) return;
    const ok = await confirmDialog({ title: 'Remove the auto loops?', message: `${n} loop(s) made by ✋ Mark sentences or ⚡ Auto loops will be deleted from this video. Loops you saved yourself stay.`, confirm: 'Remove' });
    if (!ok) return;
    try {
      const r = await api.deleteAutoLoops(video.id);
      video.loops = r.loops;
      taps = [];
      if (!video.loops.some((l) => l.id === activeLoopId)) activeLoopId = null;
      renderLoops();
      updateMarkUi();
      toast(`${r.removed} auto loop(s) removed.`, 'info', 2000);
    } catch (err) {
      toast(err.message, 'error');
    }
  }
  updateMarkUi();
  updateSoundUi();

  // One line per group: Speed, A-B, Repeats, Play, then the saved loops. The times of A and B are beside the title.
  const studyRow = (label, ...controls) => h('div', { class: 'study-row' }, h('span', { class: 'study-label' }, label), h('div', { class: 'study-controls' }, ...controls));
  const study =
    video.source !== 'drive'
      ? h(
          'section',
          { class: 'panel study', 'aria-label': 'Study tools' },
          h('div', { class: 'study-head' }, h('h2', {}, 'Study tools'), loopStatus),
          h(
            'div',
            { class: 'study-grid' },
            studyRow(
              'Speed',
              video.source === 'facebook' ? h('span', { class: 'muted small-note' }, 'not on Facebook') : speedBar,
              h('button', { class: 'btn small', type: 'button', title: 'Back 3 seconds (←)', onclick: () => jump(-3) }, '⟲ 3s'),
              h('button', { class: 'btn small', type: 'button', title: 'Forward 3 seconds (→)', onclick: () => jump(3) }, '3s ⟳'),
            ),
            studyRow(
              'A-B',
              h('button', { class: 'btn small', type: 'button', title: 'Set start point (A)', onclick: setA }, 'Set A'),
              h('button', { class: 'btn small', type: 'button', title: 'Set end point (B)', onclick: setB }, 'Set B'),
              loopBtn,
              h('button', { class: 'btn small', type: 'button', title: 'Clear A-B (X)', onclick: clearLoop }, 'Clear'),
              h('button', { class: 'btn small primary icon', type: 'button', title: 'Save A-B: keep the current A-B as a loop (L)', 'aria-label': 'Save A-B', onclick: () => saveLoop() }, '＋'),
            ),
            studyRow('Repeats', repeatMenu, gapBtn, thenMenu),
            studyRow('Play', halfMenu),
          ),
          savedLoopsSection,
        )
      : null;

  function jump(delta) {
    if (!player?.controllable) return;
    player.seek(player.getTime() + delta);
  }
  function setRate(r) {
    rate = r;
    prefs.set('rate', r);
    player?.setRate(r);
    drawSpeed();
  }
  function stepRate(dir) {
    setRate(nextSpeed(rate, dir));
    toast(`Speed ${speedText(rate)}`, 'info', 1200);
  }
  function setA() {
    if (!player?.controllable) return;
    loop.a = player.getTime();
    if (loop.b !== null && loop.b <= loop.a + 0.3) loop.b = null;
    loop.done = 0;
    activeLoopId = null;
    renderLoops();
    updateLoopUi();
  }
  function setB() {
    if (!player?.controllable) return;
    const t = player.getTime();
    if (loop.a === null) loop.a = Math.max(0, t - 5);
    if (t <= loop.a + 0.3) return toast('B must be after A.', 'warn', 2000);
    loop.b = t;
    loop.done = 0;
    activeLoopId = null;
    renderLoops();
    setLoop(true);
  }
  function setLoop(on, { full = false } = {}) {
    if (on && (loop.a === null || loop.b === null)) {
      toast('Set A and B first: press A at the start of the sentence and B at its end.', 'warn', 3500);
      on = false;
    }
    loop.on = on;
    loop.full = on && full;
    loop.done = 0;
    guessing = on && loop.half !== 'all' && Boolean(activeLoopId);
    userPausedLoop = false;
    if (loop.waiting) player?.hold?.(false);
    clearTimeout(loop.waiting);
    loop.waiting = null;
    if (on) {
      const t = player.getTime();
      const { a, b } = span();
      if (t < a || t > b) player.seek(a);
      player.play();
    }
    updateLoopUi();
  }
  function clearLoop() {
    loop.a = loop.b = null;
    activeLoopId = null;
    renderLoops();
    setLoop(false);
  }
  function updateLoopUi() {
    loopBtn.setAttribute('aria-pressed', String(loop.on));
    const a = loop.a === null ? '–' : formatTime(loop.a);
    const b = loop.b === null ? '–' : formatTime(loop.b);
    const count = loop.on && loop.full ? ' · full loop' : loop.on && loop.repeat !== Infinity ? ` · ${Math.min(loop.done + 1, loop.repeat)}/${loop.repeat}` : '';
    const n = video.loops.findIndex((l) => l.id === activeLoopId);
    loopStatus.textContent = loop.a === null && loop.b === null ? '' : `${n >= 0 ? `#${n + 1} ` : ''}A ${a} → B ${b}${count}`;
    renderLoopBar();
    updateShield();
    updateHalfUi();
  }
  updateLoopUi();

  // Back to A for the next repeat. The loop must keep going by itself: a video
  // that reached its very end (B at the end) is ENDED, not playing, and a seek
  // can leave YouTube buffering or paused, so check a moment later and press
  // play if the person didn't pause it.
  function restartLoop() {
    const wasPlaying = !player.isPaused() || Boolean(player.isEnded?.());
    player.seek(span().a);
    if (wasPlaying) {
      player.play();
      keepLoopPlaying();
    }
  }
  function keepLoopPlaying() {
    const check = setTimeout(() => {
      loopWatchdogs.delete(check);
      if (loop.on && !loop.waiting && !posing && !destroyed && player?.isPaused() && !userPausedLoop) player.play();
    }, 800);
    loopWatchdogs.add(check);
  }
  const loopWatchdogs = new Set();
  let userPausedLoop = false; // set by our own pause buttons so the loop doesn't override them
  cleanups.push(() => loopWatchdogs.forEach(clearTimeout));

  const loopTimer = setInterval(() => {
    if (posing) return; // the video plays a few seconds for a clean picture
    if (guessing && !loop.on && !loop.waiting && !player.isPaused()) {
      // The repeats are over and you let the video play on: no more guessing.
      if (Math.abs(player.getTime() - span().b) > 1) {
        guessing = false;
        updateHalfUi();
      }
    }
    if (!loop.on || loop.waiting || !player?.controllable) return;
    const t = player.getTime();
    const { a, b } = span();
    if (t >= b || t < a - 1) {
      if (t < a - 1) return player.seek(a); // person scrubbed backwards: restart the segment
      loop.done += 1;
      tracking?.loop();
      if (loop.full || (loop.repeat !== Infinity && loop.done >= loop.repeat)) {
        const loops = loopsInUse();
        const i = loops.findIndex((l) => l.id === activeLoopId);
        const following = loopThen === 'next' ? (i >= 0 ? loops[i + 1] || (guided?.again && loops[0]) : loops.find((l) => l.a >= loop.b - 0.5)) : null;
        loop.on = false;
        loop.done = 0;
        if (following) {
          if (loop.gap > 0) {
            holdPlayer();
            loop.waiting = setTimeout(() => {
              loop.waiting = null;
              player.hold?.(false);
              playSavedLoop(following);
            }, loop.gap * 1000);
          } else playSavedLoop(following);
          return;
        }
        player.pause();
        updateLoopUi();
        if (guided && loopThen === 'next') endOfStep();
        return;
      }
      updateLoopUi();
      if (loop.gap > 0) {
        holdPlayer();
        loop.waiting = setTimeout(() => {
          loop.waiting = null;
          if (!loop.on) return player.hold?.(false);
          player.hold?.(false);
          player.seek(span().a);
          player.play();
          keepLoopPlaying();
        }, loop.gap * 1000);
      } else restartLoop();
    }
  }, 80);
  cleanups.push(() => {
    clearInterval(loopTimer);
    if (loop.waiting) player?.hold?.(false); // never leave the next video muted
    clearTimeout(loop.waiting);
    loop.waiting = null;
  });

  // Remember where you stopped (in this browser only).
  const posTimer = setInterval(() => {
    if (!player?.controllable) return;
    const t = player.getTime();
    const d = player.getDuration();
    if (t > 10 && (!d || t < d - 15)) prefs.set(`pos:${video.id}`, Math.floor(t));
  }, 5000);
  cleanups.push(() => clearInterval(posTimer));

  // ---------- a step of the TEF plan (js/tef.js) ----------
  // The step sets the study tools for its loops: which half, how often, the
  // pause, what comes after, and what is hidden. Nothing of that is saved as
  // your own choice, and guideBy(null) brings your own choices back.
  let guided = null; // { loops: [ids], half, repeat, gap, then, hidePicture, hideText, test, again, from, onLoop, onEnd }
  /** The loops that are played: all, or only those of the step. */
  function loopsInUse() {
    return guided ? video.loops.filter((l) => guided.loops.includes(l.id)) : video.loops;
  }
  function endOfStep() {
    player.pause();
    guided.onEnd?.();
  }
  function guideBy(step) {
    if (!step && !guided) return;
    if (loop.on || loop.waiting) setLoop(false);
    guided = step;
    halfShown = null;
    const own = (key, fallback) => prefs.get(key, fallback);
    loop.half = step ? step.half : halfFrom(own('loopHalf', 'all'));
    loop.repeat = step ? step.repeat : nearest(REPEATS.map(([n]) => n), own('loopRepeat', Infinity) ?? Infinity);
    loop.gap = step ? step.gap : nearest(GAPS, own('loopGap', 0));
    loopThen = step ? step.then : own('loopThen', 'stop');
    hidePicture = step ? Boolean(step.hidePicture) : own('halfHidePicture', false);
    testing = step ? step.test : own('studyMode', 'learn') === 'test';
    halfMenu.show(loop.half);
    repeatMenu.show(loop.repeat);
    gapBtn.show(loop.gap);
    thenMenu.show(loopThen);
    explained?.setTest(testing);
    paintMode();
    const first = step && (loopsInUse().find((l) => l.id === step.from) || loopsInUse()[0]);
    if (first) playSavedLoop(first);
    else renderLoops();
  }

  // ---------- most-watched parts (heatmap) ----------
  const heatPanel = h('div', { class: 'heat', hidden: true });
  function showHeat(info) {
    if (!info?.heat?.length || !info.duration) return;
    const max = Math.max(...info.heat, 1);
    const bins = Math.ceil(info.duration / info.bin);
    const bar = h(
      'div',
      { class: 'heat-bar', role: 'img', 'aria-label': 'How often each part of this video was watched' },
      Array.from({ length: bins }, (_, i) => {
        const n = info.heat[i] || 0;
        return h('span', {
          style: `opacity:${n ? 0.25 + 0.75 * (n / max) : 0.08}`,
          title: `${formatTime(i * info.bin)} · watched ${Math.round(n * 10) / 10}×`,
          onclick: () => player?.controllable && player.seek(i * info.bin),
        });
      }),
    );
    const who = state.actor && state.me && state.actor.id !== state.me.id ? `${state.actor.name}: ` : '';
    heatPanel.replaceChildren(
      h(
        'div',
        { class: 'heat-head' },
        h('b', {}, `${who}${info.percent}% watched`),
        info.completedAt ? h('span', { class: 'heat-done' }, '✓ completed') : null,
        info.loops ? h('span', { class: 'muted' }, `${info.loops} loop repeats`) : null,
        info.top.length
          ? h('span', { class: 'muted' }, 'Most replayed: ', info.top.map((p, i) => [i ? ', ' : '', h('button', { class: 'linkish', type: 'button', onclick: () => player?.controllable && player.seek(p.from) }, `${formatTime(p.from)}–${formatTime(p.to)} (${p.times}×)`)]))
          : null,
      ),
      bar,
    );
    heatPanel.hidden = false;
  }
  if (video.source !== 'drive' && !video.kind) api.heatmap(video.id).then(showHeat).catch(() => {});

  // ---------- notes ----------
  // Three ways: 📝 pauses, takes the picture and lets you drag over a part (note-dialog.js);
  // 📸 saves the whole picture while the video plays on; ⏱ keeps only the time. Each note
  // also keeps the subtitle line of that moment. Pictures are the parent's: they go to
  // the parent's OneDrive, and only their place is kept here.
  const hasPicture = isAdmin() && !viewingChild() && video.kind !== 'audio';
  const timeInput = h('input', { type: 'text', inputmode: 'numeric', placeholder: 'm:ss', 'aria-label': 'Note time', maxlength: 9 });
  const noteText = h('textarea', { rows: 2, maxlength: 2000, placeholder: 'A word, phrase or question…', 'aria-label': 'Note' });
  const notesList = h('ul', { class: 'notes' });
  const unsavedList = h('ul', { class: 'notes-unsaved', role: 'alert' });
  const nowBtn = h('button', { class: 'btn', type: 'button', title: 'Use the current time', disabled: video.source === 'drive', onclick: () => (timeInput.value = formatTime(player.getTime())) }, '⏱ Now');
  const momentNow = () => (player?.controllable ? Math.max(0, Number(player.getTime()) || 0) : null);
  /** The subtitle at a second: of the loop that plays, else of the loop there. */
  function lineAt(t) {
    if (t === null) return null;
    const inside = (l) => l && t >= l.a - 0.3 && t <= l.b + 0.3;
    const active = video.loops.find((x) => x.id === activeLoopId);
    const l = inside(active) ? active : video.loops.find((x) => t >= x.a && t < x.b);
    const { fr, en } = l ? captionOf(l) : {};
    return fr || en ? { fr, en, loopId: l.id } : null;
  }
  function keepNote(note) {
    // The page may hold an older copy than the library list (it is replaced on refresh): set both.
    for (const v of new Set([video, videoById(video.id)])) {
      if (!v || v.notes?.some((n) => n.id === note.id)) continue;
      v.notes = sortNotes([...(v.notes || []), note]);
    }
    renderNotes();
  }
  const saveNote = async (fields) => keepNote((await api.addNote(video.id, fields)).note);
  async function savePicture({ canvas, part, size, text = '', time, line }) {
    const form = new FormData();
    form.append('text', text);
    if (time !== null) form.append('time', String(time));
    if (line) form.append('line', JSON.stringify(line));
    form.append('picture', await toFile(canvas, size, part), 'picture');
    try {
      keepNote((await uploadForm(`/api/admin/videos/${encodeURIComponent(video.id)}/picture-notes`, form)).note);
    } finally {
      lookAtDrive(false, true); // the cloud at the top shows at once when something is wrong
    }
  }

  let posing = false; // a picture is being taken
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  /** Puts the whole video on the screen with nothing over it. Returns a function that puts things back. */
  async function clearView() {
    const root = document.documentElement;
    let moved = !halfCover.hidden || Boolean(document.querySelector('#toasts > *'));
    root.classList.add('taking-picture');
    for (const side of ['left', 'right']) if (drawerOpen(side)) { setDrawer(side, false); moved = true; }
    if (!document.fullscreenElement) {
      if (pinned) { pinned = false; updateDock(); moved = true; }
      const r = slot.getBoundingClientRect();
      const bar = document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0;
      if (frame.classList.contains('docked') || r.top < bar - 1 || r.bottom > window.innerHeight + 1) {
        window.scrollTo({ top: window.scrollY + r.top - bar - 8, behavior: 'instant' });
        moved = true;
        await wait(250);
      }
    }
    if (moved) await wait(250); // the shared picture is a moment behind
    return () => root.classList.remove('taking-picture');
  }
  /** The picture of now. Without the extension it asks to share the tab the first time (not for uploaded videos). */
  async function picture() {
    if (player?.element) return ownPicture(player.element);
    await shareTab();
    const back = await clearView();
    try {
      return await tabPicture(frame);
    } finally {
      back();
    }
  }
  /**
   * The picture after the question to share the tab: the video is paused by then and
   * YouTube has drawn its title over it. A few seconds played without sound clear that away.
   */
  async function replayedPicture(t) {
    await shareTab();
    if (video.source !== 'youtube' || !player?.controllable) return picture();
    const back = await clearView();
    const muted = player.isMuted();
    posing = true;
    try {
      player.setMuted(true);
      player.seek(Math.max(0, t - 3.5));
      player.play();
      const began = Date.now();
      await wait(300);
      while (!destroyed && player.getTime() < t - 0.05 && Date.now() - began < 12_000 / Math.min(1, rate)) await wait(40);
      if (t < 3.5) await wait(250);
      return await tabPicture(frame);
    } finally {
      if (!destroyed) {
        player.pause();
        player.setMuted(muted);
      }
      posing = false;
      back();
    }
  }
  const NO_DRIVE = () => h('span', {}, 'Pictures go to your OneDrive, which is not connected yet. ', h('a', { href: '#/settings', onclick: () => { document.querySelector('dialog.snip')?.close(); revealSettings('onedrive'); } }, 'Set it up in Settings'), '. You can save the time and your text now.');

  let taking = false; // one at a time
  /** 📝: pause, picture, choose a part, text. */
  async function takeNote() {
    if (!hasPicture) return writeNote();
    if (taking || errorShown || video.locked) return;
    taking = true;
    const time = momentNow();
    const line = lineAt(time);
    const played = Boolean(player?.controllable) && (!player.isPaused() || Boolean(loop.waiting));
    let canvas = null;
    let why = null;
    try {
      if (!driveReady()) {
        if (player?.controllable) pauseToRead();
        why = NO_DRIVE();
      } else if (player?.element || isReady()) {
        // Before the pause: a paused YouTube video has its title over the picture.
        const shot = picture();
        if (player?.element && player.controllable) pauseToRead();
        canvas = await shot.catch((err) => {
          if (!err.again) throw err;
          if (player?.controllable) pauseToRead();
          return replayedPicture(time);
        });
        if (player?.controllable) pauseToRead();
      } else {
        if (player?.controllable) pauseToRead();
        canvas = await replayedPicture(time);
      }
    } catch (err) {
      if (player?.controllable) pauseToRead();
      why = err.message;
    }
    if (!destroyed) await noteDialog({ canvas, why, time, line, size: settings().noteSize || '480', save: ({ picture: withPicture, ...rest }) => (withPicture ? savePicture({ ...rest, canvas, time, line }) : saveNote({ text: rest.text, time, line })) });
    taking = false;
    if (played && !destroyed && player?.controllable && player.isPaused()) togglePlay();
  }

  /** 📸: the whole picture, saved while the video plays on. */
  async function takeSnapshot() {
    if (!hasPicture || taking || errorShown || video.locked) return;
    if (!driveReady()) return toast('Pictures go to your OneDrive, which is not connected yet. Set it up in Settings › Video notes and OneDrive.', 'warn', 6000);
    taking = true;
    let shot;
    try {
      const canvas = await picture().catch((err) => (err.again ? picture() : Promise.reject(err)));
      const time = momentNow();
      shot = { canvas, time, line: lineAt(time), size: settings().noteSize || '480' };
    } catch (err) {
      return toast(err.message, 'warn', 6000);
    } finally {
      taking = false;
    }
    frame.classList.remove('snapped');
    void frame.offsetWidth; // starts the flash again
    frame.classList.add('snapped');
    sendSnapshot(shot);
  }
  // Pictures that did not reach OneDrive stay here, to try again.
  if (!unsavedShots.has(video.id)) unsavedShots.set(video.id, new Set());
  const unsaved = unsavedShots.get(video.id);
  async function sendSnapshot(shot) {
    try {
      await savePicture(shot);
      unsaved.delete(shot);
      toast(`📸 Saved${shot.time === null ? '' : ` at ${formatTime(shot.time)}`}.`, 'info', 1500);
    } catch (err) {
      shot.error = err.message;
      unsaved.add(shot);
      toast(`The picture was not saved. ${err.message} Try again under Notes${destroyed ? ` of “${video.title}”` : ''}.`, 'error');
    }
    drawUnsaved();
  }
  function drawUnsaved() {
    unsavedList.replaceChildren(...[...unsaved].map((shot) => h('li', { class: 'notice warn' },
      h('p', {}, `Picture${shot.time === null ? '' : ` at ${formatTime(shot.time)}`} not saved. ${shot.error}`),
      h('div', { class: 'study-controls' },
        h('button', { class: 'btn small', type: 'button', onclick: (e) => { e.target.disabled = true; sendSnapshot(shot); } }, 'Try again'),
        h('button', { class: 'btn small', type: 'button', onclick: () => { unsaved.delete(shot); drawUnsaved(); } }, 'Discard')))));
  }
  const leaving = (e) => { if ([...unsavedShots.values()].some((x) => x.size)) e.preventDefault(); };
  window.addEventListener('beforeunload', leaving);
  cleanups.push(() => window.removeEventListener('beforeunload', leaving));

  /** ⏱: only the moment, with its subtitle line; the video plays on. */
  async function markTime() {
    const time = momentNow();
    if (time === null) return toast('Google Drive’s player doesn’t tell the time.', 'info');
    try {
      await saveNote({ time, line: lineAt(time), text: '' });
      toast(`⏱ ${formatTime(time)} noted.`, 'info', 1500);
    } catch (err) {
      toast(err.message, 'error');
    }
  }
  /** Pause and write at this moment, without a picture. */
  function writeNote() {
    if (player?.controllable) {
      pauseToRead();
      timeInput.value = formatTime(player.getTime());
    }
    showSide('notes');
    if (settings().focus?.right === 'hidden') setDrawer('right', true);
    noteText.focus();
  }

  const noteForm = h(
    'form',
    {
      class: 'note-form',
      onsubmit: async (e) => {
        e.preventDefault();
        const text = noteText.value.trim();
        if (!text) return noteText.focus();
        const timeText = timeInput.value.trim();
        const time = timeText ? parseTime(timeText) : null;
        if (timeText && time === null) return toast('Write the time like 1:23 or leave it empty.', 'warn');
        try {
          await saveNote({ text, time, line: lineAt(time) });
          noteText.value = '';
          timeInput.value = '';
        } catch (err) {
          toast(err.message, 'error');
        }
      },
    },
    timeInput,
    nowBtn,
    noteText,
    h('button', { class: 'btn primary', type: 'submit' }, 'Save note'),
  );
  noteText.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      noteForm.requestSubmit();
    }
  });
  function renderNotes() {
    const n = video.notes.length;
    noteCount.textContent = n ? ` ${n}` : '';
    notesTab.classList.toggle('has', n > 0);
    notesTab.setAttribute('aria-label', n ? `Notes: ${n}` : 'Notes');
    notesList.replaceChildren(...video.notes.map((note) => noteRow(video, note, {
      jump: player?.controllable ? (t) => { if (loop.on) setLoop(false); player.seek(t); player.play(); } : null,
      onChange: (changed) => {
        if (!changed) for (const v of new Set([video, videoById(video.id)])) if (v) v.notes = v.notes.filter((x) => x.id !== note.id);
        renderNotes();
      },
    })));
    if (!n) notesList.append(h('li', { class: 'muted' }, 'No notes yet.'));
  }
  const keyHint = (id) => (keysOf(id) ? ` (${keysOf(id)})` : '');
  const noteBtns = () => [
    h('button', { class: 'btn', type: 'button', title: `Pause and take a note${hasPicture ? ' with a picture of the video' : ''}${keyHint(hasPicture ? 'snip' : 'note')}`, onclick: () => takeNote() }, '📝 Note'),
    hasPicture ? h('button', { class: 'btn', type: 'button', title: `Save the whole picture without pausing${keyHint('snap')}`, onclick: () => takeSnapshot() }, '📸 Snapshot') : null,
  ];
  notesBox.append(h('div', { class: 'study-controls note-tools' }, ...noteBtns().filter(Boolean), video.source === 'drive' ? '' : h('button', { class: 'btn', type: 'button', title: 'Keep this moment and its subtitle, without pausing', onclick: () => markTime() }, '⏱ Time')), unsavedList, notesList, noteForm);
  drawUnsaved();
  renderNotes();
  // Drive has no study tools to sit under.
  if (!study) showSide('notes', false);
  const notesPanel = study ? null : h('section', { class: 'panel', 'aria-label': 'Notes' }, h('h2', {}, 'Notes'), notesBox);
  controls.querySelector('.spacer').before(...noteBtns().filter(Boolean));

  // ---------- subtitles manager (uploads) ----------
  let subsPanel = null;
  if (video.source === 'upload' && !video.kind && state.me?.role !== 'child') { // children can't upload files
    const fileInput = h('input', { type: 'file', accept: '.srt,.vtt', 'aria-label': 'Subtitle file' });
    const list = h(
      'ul',
      { class: 'sub-list' },
      video.subtitles.map((s) =>
        h(
          'li',
          {},
          h('span', {}, s.label),
          s.lang ? h('span', { class: 'lang' }, s.lang) : null,
          h(
            'button',
            {
              class: 'btn small danger',
              type: 'button',
              onclick: async () => {
                if (!(await confirmDialog({ title: 'Remove subtitles?', message: `Remove “${s.label}” from this video?`, confirm: 'Remove' }))) return;
                try {
                  await api.deleteSubtitle(video.id, s.id);
                  state.forceRender = true;
                  await refresh();
                } catch (err) {
                  toast(err.message, 'error');
                }
              },
            },
            'Remove',
          ),
        ),
      ),
    );
    subsPanel = h(
      'section',
      { class: 'panel', 'aria-label': 'Subtitle files' },
      h('h2', {}, 'Subtitle files ', h('span', { class: 'muted' }, '· .srt or .vtt, one per language')),
      video.subtitles.length ? list : h('p', { class: 'muted' }, 'No subtitles yet. Add a .srt or .vtt file that matches this video.'),
      h(
        'form',
        {
          class: 'controls',
          onsubmit: async (e) => {
            e.preventDefault();
            const file = fileInput.files[0];
            if (!file) return toast('Choose a .srt or .vtt file first.', 'warn');
            if (!/\.(srt|vtt)$/i.test(file.name)) return toast('Subtitles must be a .srt or .vtt file.', 'error');
            if (file.size > 2 * 1024 * 1024) return toast('Subtitle files can be at most 2 MB.', 'error');
            const form = new FormData();
            form.append('subtitle', file);
            form.append('label', file.name.replace(/\.[^.]+$/, ''));
            form.append('lang', video.language || '');
            try {
              await uploadForm(`/api/videos/${video.id}/subtitles`, form);
              toast('Subtitles added.');
              state.forceRender = true;
              await refresh();
            } catch (err) {
              toast(err.message, 'error');
            }
          },
        },
        fileInput,
        h('button', { class: 'btn', type: 'submit' }, 'Add subtitles'),
      ),
    );
  }

  // ---------- previous / next, and the queue ----------
  // Previous / Next sit at the top of the right-hand column, above the study tools
  // and saved loops (on a phone that column comes right under the video).
  const { navPanel, queuePanel } = queuePanels({ queue, item: video, name: playlist ? playlist.name : 'Library', link, go });

  // ---------- focus: hide or pin the side panes, text brightness ----------
  // Saved with your account (js/settings.js); a hidden pane opens over the
  // page for a moment and 📌 Pin keeps it.
  const toolsBtn = h('button', { class: 'btn tools-btn', type: 'button', 'aria-controls': 'watch-side', onclick: () => {
    if (settings().focus?.right !== 'hidden') setPane('right', 'hidden').catch((err) => toast(err.message, 'error'));
    else setDrawer('right', !drawerOpen('right'));
  } });
  const focusBtn = h('button', { class: 'btn', type: 'button', onclick: () => toggleFocus().catch((err) => toast(err.message, 'error')) }, '◱ Focus');
  const pinRightBtn = h('button', { class: 'btn small pin-btn', type: 'button', title: 'Keep this panel shown', onclick: () => setPane('right', 'pinned').catch((err) => toast(err.message, 'error')) }, '📌 Pin this panel');
  function updateFocusUi() {
    const f = settings().focus || {};
    const hidden = f.right === 'hidden';
    toolsBtn.textContent = !hidden ? 'Hide tools ⇥' : drawerOpen('right') ? 'Close tools ⇥' : '⇤ Tools';
    toolsBtn.title = `${!hidden ? 'Hide the right panel' : 'Open the right panel'} (${keysOf('rightPane') || 'no key'})`;
    toolsBtn.setAttribute('aria-expanded', String(!hidden || drawerOpen('right')));
    const both = f.left === 'hidden' && f.right === 'hidden';
    focusBtn.setAttribute('aria-pressed', String(both));
    focusBtn.title = `${both ? 'Show the menu and the right panel again' : 'Hide the menu and the right panel'} (${keysOf('focus') || 'no key'})`;
  }
  cleanups.push(onLook(updateFocusUi));
  updateFocusUi();
  if (canTest() && !video.kind) controls.querySelector('.spacer').before(testBtn);
  controls.querySelector('.spacer').before(toolsBtn, focusBtn);

  const root = h(
      'div',
      { class: 'watch' },
      h('div', { class: 'watch-main' }, slot, linePanel, halfPanel, ytBar, loopBar, markBar, explained?.el || '', title, meta, aboutText, controls, driveNotice, heatPanel),
      h('div', { class: 'watch-side', id: 'watch-side' }, pinRightBtn, navPanel, study, notesPanel, subsPanel),
      queuePanel,
    );
  view.replaceChildren(root);

  // Create the player last, once its container is in the page.
  function startPlayer() {
    player = createPlayer(holder, video, {
      subtitles: subtitlesOn,
      startAt: resumeAt ?? (moment ? moment.at : startAt),
      ownControls: ownControls(),
      sound: ownControls() ? { ...sound } : null,
      onReady: () => {
        if (destroyed) return;
        player.setRate(rate); // also 1×: YouTube may remember another speed
        renderNotes();
        const step = guide?.();
        if (step) guideBy(step);
        else if (moment) playMoment(moment);
        moment = null;
      },
      // Changed in the player's own menu: the bar shows that speed too.
      onRate: (r) => {
        if (destroyed || r === rate) return;
        rate = r;
        prefs.set('rate', r);
        drawSpeed();
      },
      onEnded: () => {
        prefs.set(`pos:${video.id}`, 0);
        if (loop.on) return;
        if (autoplay && next) go(next);
      },
      onError: (message) => showError(message),
      onShape: (s) => {
        if (!shapeChosen && s !== shape) applyShape(s);
      },
    });
    if (player.element) {
      const el = player.element;
      const onEnter = () => frame.classList.add('in-pip');
      const onLeave = () => {
        frame.classList.remove('in-pip');
        autoPip = false;
      };
      el.addEventListener('enterpictureinpicture', onEnter);
      el.addEventListener('leavepictureinpicture', onLeave);
    }
    player.setRate(rate); // also 1×: YouTube may remember another speed
    // Watch time, completion and the heatmap (not for Drive: its player can't be read).
    if (player.controllable) {
      tracking = trackWatching(player, video);
      cleanups.unshift(() => tracking?.stop());
      // "Still there?" checks for children. Not for fun-time videos: those spend
      // minutes instead of earning them.
      const rules = myPresenceRules();
      if (rules && !video.earned && !video.kind) {
        cleanups.push(
          watchPresence(player, {
            name: `“${video.title}”`,
            rules,
            onAway: () => {
              api.presenceAway(video.title).catch(() => {});
              goAway(); // app.js closes the player there, which sends the last watch time
            },
          }),
        );
      }
    }
  }
  // Fun-time videos: the server must say yes (tasks done, minutes left) and
  // only then sends what's needed to play; it charges the minutes as it plays.
  let funCtl = null;
  if (video.locked) {
    player = idlePlayer();
    const box = h('div', { class: 'box' }, h('h3', {}, '🎮 Fun time'), h('p', {}, 'Checking your fun-time minutes…'));
    const lockEl = h('div', { class: 'player-error fun-lock', role: 'status' }, box);
    frame.append(lockEl);
    const stopHere = (message) => {
      errorShown = true;
      funCtl?.stop();
      funCtl = null;
      tracking?.stop();
      tracking = null;
      player?.pause?.();
      player?.destroy?.();
      player = idlePlayer();
      holder.replaceChildren();
      frame.append(lockEl);
      box.replaceChildren(h('h3', {}, '🎮 Fun time is over'), h('p', {}, message), h('div', { class: 'actions' }, h('a', { class: 'btn primary', href: '#/home' }, 'My tasks'), h('a', { class: 'btn', href: '#/library' }, 'Library')));
      toast(message, 'warn', 8000);
      if (inBackground) onClose?.();
      else if (location.hash.startsWith('#/watch/')) location.hash = '#/library';
    };
    startFun(video.id, {
      onAllowed: (full, ctl) => {
        if (destroyed) return ctl.stop();
        Object.assign(video, full, { locked: false });
        funCtl = ctl;
        lockEl.remove();
        startPlayer();
        ctl.watch(player);
        meta.append(ctl.badge);
      },
      onDenied: (message) => {
        errorShown = true; // nothing playing: don't keep it as a mini player
        if (inBackground) return onClose?.();
        box.replaceChildren(h('h3', {}, '🔒 Fun time is locked'), h('p', {}, message), h('div', { class: 'actions' }, h('a', { class: 'btn primary', href: '#/home' }, 'My tasks'), next ? h('button', { class: 'btn', type: 'button', onclick: () => go(next) }, 'Skip to next') : null));
      },
      onStop: stopHere,
    });
    cleanups.push(() => funCtl?.stop());
  } else startPlayer();

  // ---------- keyboard shortcuts ----------
  // Keys come from your settings (Settings › Keyboard shortcuts, js/settings.js).
  function onKey(e) {
    if (inBackground || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable) return;
    if (document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape' && selected.size) {
      e.preventDefault();
      return clearSelection();
    }
    const onVideo = tag === 'VIDEO' || tag === 'AUDIO';
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    // Keep what the browser does with Space on a button or link, and with
    // Space and the arrows on an uploaded video's own controls.
    if (key === ' ' && (onVideo || tag === 'BUTTON' || tag === 'A')) return;
    if (key.startsWith('Arrow') && onVideo) return;
    const actions = {
      playPause: () => togglePlay(),
      back: () => jump(-3),
      forward: () => jump(3),
      slower: () => stepRate(-1),
      faster: () => stepRate(1),
      setA,
      setB,
      aEarlier: () => nudgeA(-NUDGE),
      aLater: () => nudgeA(NUDGE),
      loop: () => setLoop(!loop.on),
      clearLoop,
      saveLoop: () => saveLoop(),
      prevLoop: () => stepLoop(-1),
      nextLoop: () => stepLoop(1),
      markMode: () => video.source !== 'drive' && setMarking(!marking),
      markTap: () => (marking ? markTap() : false),
      markUndo: () => (marking ? markUndo() : false),
      pip: () => togglePip(),
      subtitles: () => video.source !== 'drive' && toggleSubtitles(),
      mute: () => toggleMute(),
      next: () => go(next),
      prev: () => go(prev),
      note: () => writeNote(),
      snip: () => takeNote(),
      snap: () => takeSnapshot(),
      focus: () => toggleFocus().catch((err) => toast(err.message, 'error')),
      leftPane: () => setPane('left', settings().focus?.left === 'hidden' ? 'pinned' : 'hidden').catch((err) => toast(err.message, 'error')),
      rightPane: () => setPane('right', settings().focus?.right === 'hidden' ? 'pinned' : 'hidden').catch((err) => toast(err.message, 'error')),
      help: showShortcuts,
    };
    const fn = actions[keyMap()[key]];
    if (!fn) return;
    const handled = fn();
    if (handled !== false) e.preventDefault();
  }
  window.addEventListener('keydown', onKey);
  cleanups.push(() => window.removeEventListener('keydown', onKey));

  // ---------- other pages: mini player / picture-in-picture ----------
  function toBackground() {
    if (inBackground) return;
    inBackground = true;
    root.classList.add('in-background');
    updateDock();
    // Uploaded files: try the browser's own picture-in-picture window. It needs
    // the click that opened the other page, so it can fail; the mini player stays.
    if (player?.canPip?.() && !player.isPaused() && document.pictureInPictureElement !== player.element) {
      player.element
        .requestPictureInPicture()
        .then(() => (autoPip = true))
        .catch(() => {});
    }
  }
  function toForeground() {
    if (!inBackground) return;
    inBackground = false;
    root.classList.remove('in-background');
    if (autoPip && document.pictureInPictureElement === player?.element) document.exitPictureInPicture().catch(() => {});
    autoPip = false;
    updateDock();
  }
  if (background) {
    inBackground = false;
    toBackground();
  }

  return {
    destroy() {
      destroyed = true;
      for (const fn of cleanups) fn();
      player?.destroy();
    },
    background: toBackground,
    foreground: toForeground,
    guideBy,
    playMoment,
    isGuided: () => Boolean(guided),
    stepLoop,
    /** Pause and go on, also in the silence between two repeats. */
    hold: () => player?.controllable && pauseToRead(),
    resume: () => player?.controllable && loop.on && player.isPaused() && togglePlay(),
    isBackground: () => inBackground,
    keepsPlaying: () => miniPages && !errorShown && !destroyed,
  };
}

function showShortcuts() {
  const keys = shortcutKeys();
  const rows = ACTIONS.filter((a) => keys[a.id].length).map((a) => [keys[a.id].map(keyLabel), a.label]);
  openModal((close) =>
    h(
      'div',
      { class: 'dialog-body' },
      h('header', { class: 'dialog-header' }, h('h2', {}, 'Keyboard shortcuts'), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => close() }, '✕')),
      h('dl', { class: 'kbd-list' }, rows.map(([k, d]) => [h('dt', {}, k.map((x, i) => [i ? ' / ' : '', h('kbd', {}, x)])), h('dd', { style: 'margin:0' }, d)])),
      h('p', { class: 'hint' }, 'Shortcuts work when the page has focus. After clicking inside the YouTube, Drive or Facebook player, click outside it first. Google Drive videos only support Next, Previous and picture-in-picture.'),
      h('p', {}, h('a', { href: '#/settings', onclick: () => { revealSettings('shortcuts'); close(); } }, 'Change the keys in Settings › Keyboard shortcuts')),
    ),
  );
}
