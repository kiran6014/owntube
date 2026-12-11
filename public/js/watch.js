// The watch page: player, next/previous, study tools (speed, A-B loop, notes,
// subtitles) and the play queue.
import { api, uploadForm } from './api.js';
import { state, videoById, playlistById, refresh } from './state.js';
import { h, formatTime, parseTime, sourceBadge, thumbnail, toast, openModal, prefs, confirmDialog } from './ui.js';
import { createPlayer } from './player.js';

const SPEEDS = [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const REPEATS = [
  [Infinity, 'Repeat forever'],
  [2, 'Play 2×'],
  [3, 'Play 3×'],
  [5, 'Play 5×'],
  [10, 'Play 10×'],
];
const GAPS = [0, 1, 2, 3, 5, 8];

export function renderWatch(view, { videoId, listId }) {
  const video = videoById(videoId);
  if (!video) {
    view.replaceChildren(
      h('div', { class: 'empty' }, h('h2', {}, 'Video not found'), h('p', {}, 'It may have been deleted.'), h('a', { class: 'btn', href: '#/library' }, 'Back to library')),
    );
    return () => {};
  }
  let playlist = listId ? playlistById(listId) : null;
  if (playlist && !playlist.videoIds.includes(video.id)) playlist = null; // video was removed from that playlist
  const queue = playlist ? playlist.videoIds.map(videoById).filter(Boolean) : state.videos;
  const index = queue.findIndex((v) => v.id === video.id);
  const prev = index > 0 ? queue[index - 1] : null;
  const next = index >= 0 && index < queue.length - 1 ? queue[index + 1] : null;
  const link = (v) => `#/watch/${v.id}${playlist ? `?list=${playlist.id}` : ''}`;
  const go = (v) => v && (location.hash = link(v));

  const cleanups = [];
  let player = null;
  let destroyed = false;

  // ---------- preferences ----------
  let autoplay = prefs.get('autoplayNext', true);
  let subtitlesOn = prefs.get('subtitles', true);
  let rate = prefs.get('rate', 1);

  // ---------- player ----------
  const frame = h('div', { class: 'player-frame' });
  const holder = h('div');
  frame.append(holder);

  const savedPos = prefs.get(`pos:${video.id}`, 0);
  const startAt = savedPos > 10 ? savedPos : undefined;

  function showError(message) {
    frame.querySelector('.player-error')?.remove();
    let skipTimer = null;
    const actions = h('div', { class: 'actions' });
    if (video.url) actions.append(h('a', { class: 'btn', href: video.url, target: '_blank', rel: 'noopener noreferrer' }, video.source === 'youtube' ? 'Watch on YouTube' : 'Open in Google Drive'));
    if (next) actions.append(h('button', { class: 'btn primary', type: 'button', onclick: () => go(next) }, 'Skip to next'));
    const countdown = h('p', { class: 'muted' });
    const box = h('div', { class: 'box' }, h('h3', {}, 'Can’t play this video'), h('p', {}, message), actions, countdown);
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
  const title = h('h1', { class: 'watch-title' }, video.title);
  const meta = h(
    'div',
    { class: 'watch-meta' },
    sourceBadge(video.source),
    video.language ? h('span', { class: 'lang' }, video.language) : null,
    video.author ? h('span', {}, video.author) : null,
    playlist ? h('span', {}, `${index + 1} of ${queue.length} in `, h('a', { href: `#/playlist/${playlist.id}` }, playlist.name)) : h('span', {}, `${index + 1} of ${queue.length} in library`),
    video.url ? h('a', { href: video.url, target: '_blank', rel: 'noopener noreferrer' }, video.source === 'youtube' ? 'Open on YouTube ↗' : 'Open in Drive ↗') : null,
  );
  if (startAt) {
    const resumed = h('span', {}, `Resumed at ${formatTime(startAt)} · `, h('button', { class: 'time-link', type: 'button', onclick: () => { player?.seek(0); resumed.remove(); } }, 'start over'));
    meta.append(resumed);
  }

  const autoplayBox = h('input', { type: 'checkbox', checked: autoplay, onchange: (e) => { autoplay = e.target.checked; prefs.set('autoplayNext', autoplay); } });
  const subsBtn = h('button', { class: 'btn', type: 'button', 'aria-pressed': String(subtitlesOn), title: 'Show or hide subtitles (S)', onclick: () => toggleSubtitles() }, 'CC Subtitles');
  const subSelect =
    video.source === 'upload' && video.subtitles.length > 1
      ? h('select', { class: 'chip', 'aria-label': 'Subtitle track', onchange: (e) => player?.setSubtitles(subtitlesOn, e.target.value) }, video.subtitles.map((s) => h('option', { value: s.id }, s.label)))
      : null;
  const controls = h(
    'div',
    { class: 'controls' },
    h('button', { class: 'btn', type: 'button', disabled: !prev, title: 'Previous (P)', onclick: () => go(prev) }, '⏮ Previous'),
    h('button', { class: 'btn', type: 'button', disabled: !next, title: 'Next (N)', onclick: () => go(next) }, 'Next ⏭'),
    video.source !== 'drive' && (video.source === 'youtube' || video.subtitles.length) ? subsBtn : null,
    subSelect,
    h('span', { class: 'spacer' }),
    h('label', { class: 'switch' }, autoplayBox, 'Autoplay next'),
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
          h('p', {}, h('b', {}, 'Google Drive player. '), 'Drive doesn’t let other apps control its player, so speed, A-B loop, notes at the current time and auto-advance are not available here. Use Next when you’re done.'),
          h('p', {}, 'Seeing “You need access”, a sign-in page, or “No preview available”? In Drive choose ', h('b', {}, 'Share › General access › Anyone with the link'), '. If Drive says the video is still processing, wait and reload. Very large or unusual files may never preview; upload them here instead.'),
        )
      : null;

  // ---------- study tools ----------
  const loop = { a: null, b: null, on: false, repeat: prefs.get('loopRepeat', Infinity), gap: prefs.get('loopGap', 0), done: 0, waiting: null };
  const loopStatus = h('span', { class: 'loop-status' });
  const loopBtn = h('button', { class: 'btn', type: 'button', 'aria-pressed': 'false', title: 'Loop between A and B (R)', onclick: () => setLoop(!loop.on) }, '🔁 Loop');
  const speedSelect = h(
    'select',
    { class: 'chip', 'aria-label': 'Playback speed', title: 'Speed ([ and ])', onchange: (e) => setRate(Number(e.target.value)) },
    SPEEDS.map((s) => h('option', { value: s, selected: s === rate }, `${s}×`)),
  );
  const repeatSelect = h(
    'select',
    { class: 'chip', 'aria-label': 'Loop repeats', onchange: (e) => { loop.repeat = Number(e.target.value); loop.done = 0; prefs.set('loopRepeat', loop.repeat === Infinity ? null : loop.repeat); updateLoopUi(); } },
    REPEATS.map(([n, label]) => h('option', { value: n, selected: n === (loop.repeat ?? Infinity) }, label)),
  );
  if (loop.repeat === null) loop.repeat = Infinity;
  const gapSelect = h(
    'select',
    { class: 'chip', 'aria-label': 'Pause between repeats', onchange: (e) => { loop.gap = Number(e.target.value); prefs.set('loopGap', loop.gap); } },
    GAPS.map((g) => h('option', { value: g, selected: g === loop.gap }, g ? `Pause ${g}s between` : 'No pause')),
  );

  const study =
    video.source !== 'drive'
      ? h(
          'section',
          { class: 'panel', 'aria-label': 'Study tools' },
          h('h2', {}, 'Study tools'),
          h(
            'div',
            { class: 'study-grid' },
            h('div', { class: 'study-group' }, h('span', {}, 'Speed'), speedSelect),
            h(
              'div',
              { class: 'study-group' },
              h('button', { class: 'btn', type: 'button', title: 'Back 3 seconds (←)', onclick: () => jump(-3) }, '⟲ 3s'),
              h('button', { class: 'btn', type: 'button', title: 'Forward 3 seconds (→)', onclick: () => jump(3) }, '3s ⟳'),
            ),
            h(
              'div',
              { class: 'study-group' },
              h('span', {}, 'A-B'),
              h('button', { class: 'btn', type: 'button', title: 'Set start point (A)', onclick: setA }, 'Set A'),
              h('button', { class: 'btn', type: 'button', title: 'Set end point (B)', onclick: setB }, 'Set B'),
              loopBtn,
              h('button', { class: 'btn small', type: 'button', title: 'Clear A-B (X)', onclick: clearLoop }, 'Clear'),
              loopStatus,
            ),
            h('div', { class: 'study-group' }, repeatSelect, gapSelect),
          ),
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
    speedSelect.value = String(r);
  }
  function stepRate(dir) {
    const i = SPEEDS.indexOf(rate);
    const nextRate = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, (i < 0 ? SPEEDS.indexOf(1) : i) + dir))];
    setRate(nextRate);
    toast(`Speed ${nextRate}×`, 'info', 1200);
  }
  function setA() {
    if (!player?.controllable) return;
    loop.a = player.getTime();
    if (loop.b !== null && loop.b <= loop.a + 0.3) loop.b = null;
    loop.done = 0;
    updateLoopUi();
  }
  function setB() {
    if (!player?.controllable) return;
    const t = player.getTime();
    if (loop.a === null) loop.a = Math.max(0, t - 5);
    if (t <= loop.a + 0.3) return toast('B must be after A.', 'warn', 2000);
    loop.b = t;
    loop.done = 0;
    setLoop(true);
  }
  function setLoop(on) {
    if (on && (loop.a === null || loop.b === null)) {
      toast('Set A and B first: press A at the start of the sentence and B at its end.', 'warn', 3500);
      on = false;
    }
    loop.on = on;
    loop.done = 0;
    clearTimeout(loop.waiting);
    loop.waiting = null;
    if (on) {
      const t = player.getTime();
      if (t < loop.a || t > loop.b) player.seek(loop.a);
      player.play();
    }
    updateLoopUi();
  }
  function clearLoop() {
    loop.a = loop.b = null;
    setLoop(false);
  }
  function updateLoopUi() {
    loopBtn.setAttribute('aria-pressed', String(loop.on));
    const a = loop.a === null ? '–' : formatTime(loop.a);
    const b = loop.b === null ? '–' : formatTime(loop.b);
    const count = loop.on && loop.repeat !== Infinity ? ` · ${Math.min(loop.done + 1, loop.repeat)}/${loop.repeat}` : '';
    loopStatus.textContent = loop.a === null && loop.b === null ? '' : `A ${a} → B ${b}${count}`;
  }
  updateLoopUi();

  const loopTimer = setInterval(() => {
    if (!loop.on || loop.waiting || !player?.controllable) return;
    const t = player.getTime();
    if (t >= loop.b || t < loop.a - 1) {
      if (t < loop.a - 1) return player.seek(loop.a); // person scrubbed backwards: restart the segment
      loop.done += 1;
      if (loop.repeat !== Infinity && loop.done >= loop.repeat) {
        loop.on = false;
        loop.done = 0;
        updateLoopUi();
        return;
      }
      updateLoopUi();
      if (loop.gap > 0) {
        player.pause();
        loop.waiting = setTimeout(() => {
          loop.waiting = null;
          if (!loop.on) return;
          player.seek(loop.a);
          player.play();
        }, loop.gap * 1000);
      } else player.seek(loop.a);
    }
  }, 80);
  cleanups.push(() => {
    clearInterval(loopTimer);
    clearTimeout(loop.waiting);
  });

  // Remember where you stopped (in this browser only).
  const posTimer = setInterval(() => {
    if (!player?.controllable) return;
    const t = player.getTime();
    const d = player.getDuration();
    if (t > 10 && (!d || t < d - 15)) prefs.set(`pos:${video.id}`, Math.floor(t));
  }, 5000);
  cleanups.push(() => clearInterval(posTimer));

  // ---------- notes ----------
  const timeInput = h('input', { type: 'text', inputmode: 'numeric', placeholder: 'm:ss', 'aria-label': 'Note time', maxlength: 9 });
  const noteText = h('textarea', { rows: 2, maxlength: 2000, placeholder: 'A word, phrase or question…', 'aria-label': 'Note' });
  const notesList = h('ul', { class: 'notes' });
  const nowBtn = h('button', { class: 'btn', type: 'button', title: 'Use the current time', disabled: video.source === 'drive', onclick: () => (timeInput.value = formatTime(player.getTime())) }, '⏱ Now');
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
          const { note } = await api.addNote(video.id, { text, time });
          video.notes.push(note);
          video.notes.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
          noteText.value = '';
          timeInput.value = '';
          renderNotes();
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
    notesList.replaceChildren(
      ...video.notes.map((n) =>
        h(
          'li',
          { class: 'note' },
          h('button', { class: 'time-link time', type: 'button', disabled: n.time === null || !player?.controllable, title: 'Jump here', onclick: () => { player.seek(n.time); player.play(); } }, n.time === null ? '—' : formatTime(n.time)),
          h('span', { class: 'text' }, n.text),
          h(
            'button',
            {
              class: 'icon-btn',
              type: 'button',
              'aria-label': 'Delete note',
              title: 'Delete note',
              onclick: async () => {
                try {
                  await api.deleteNote(video.id, n.id);
                  video.notes = video.notes.filter((x) => x.id !== n.id);
                  renderNotes();
                } catch (err) {
                  toast(err.message, 'error');
                }
              },
            },
            '✕',
          ),
        ),
      ),
    );
    if (!video.notes.length) notesList.append(h('li', { class: 'muted' }, 'No notes yet.'));
  }
  renderNotes();
  const notesPanel = h('section', { class: 'panel', 'aria-label': 'Notes' }, h('h2', {}, 'Notes ', h('span', { class: 'muted' }, '· saved with this video')), noteForm, notesList);

  // ---------- subtitles manager (uploads) ----------
  let subsPanel = null;
  if (video.source === 'upload') {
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
      h('h2', {}, 'Subtitle files ', h('span', { class: 'muted' }, '· .srt or .vtt, e.g. French and English')),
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

  // ---------- queue ----------
  const queueList = h(
    'ol',
    { class: 'queue-list' },
    queue.map((v, i) =>
      h(
        'li',
        {},
        h(
          'a',
          { class: `queue-item${v.id === video.id ? ' current' : ''}`, href: link(v), 'aria-current': v.id === video.id ? 'true' : null },
          h('span', { class: 'index' }, v.id === video.id ? '▶' : String(i + 1)),
          thumbnail(v, { badge: false }),
          h('span', { class: 'q-title' }, v.title),
        ),
      ),
    ),
  );
  const queuePanel = h(
    'aside',
    { class: 'queue' },
    h('section', { class: 'panel' }, h('h2', {}, playlist ? playlist.name : 'Library', h('span', { class: 'muted' }, ` · ${queue.length}`)), queueList),
  );

  view.replaceChildren(
    h(
      'div',
      { class: 'watch' },
      h('div', { class: 'watch-main' }, frame, title, meta, controls, driveNotice),
      h('div', { class: 'watch-side' }, study, notesPanel, subsPanel),
      queuePanel,
    ),
  );

  // Create the player last, once its container is in the page.
  player = createPlayer(holder, video, {
    subtitles: subtitlesOn,
    startAt,
    onReady: () => {
      if (destroyed) return;
      if (rate !== 1) player.setRate(rate);
      renderNotes();
    },
    onEnded: () => {
      prefs.set(`pos:${video.id}`, 0);
      if (loop.on) return;
      if (autoplay && next) go(next);
    },
    onError: (message) => showError(message),
  });
  if (rate !== 1) player.setRate(rate);

  // ---------- keyboard shortcuts ----------
  function onKey(e) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable) return;
    if (document.querySelector('dialog[open]')) return;
    const onVideo = tag === 'VIDEO';
    const key = e.key;
    const actions = {
      ' ': () => !onVideo && tag !== 'BUTTON' && tag !== 'A' && player.toggle(),
      k: () => player.toggle(),
      ArrowLeft: () => !onVideo && jump(-3),
      ArrowRight: () => !onVideo && jump(3),
      '[': () => stepRate(-1),
      ']': () => stepRate(1),
      a: setA,
      b: setB,
      r: () => setLoop(!loop.on),
      x: clearLoop,
      s: () => video.source !== 'drive' && toggleSubtitles(),
      n: () => go(next),
      p: () => go(prev),
      m: () => {
        if (player.controllable) {
          player.pause();
          timeInput.value = formatTime(player.getTime());
        }
        noteText.focus();
      },
      '?': showShortcuts,
    };
    const fn = actions[key.length === 1 ? key.toLowerCase() : key] || actions[key];
    if (!fn) return;
    const handled = fn();
    if (handled !== false) e.preventDefault();
  }
  window.addEventListener('keydown', onKey);
  cleanups.push(() => window.removeEventListener('keydown', onKey));

  return () => {
    destroyed = true;
    for (const fn of cleanups) fn();
    player?.destroy();
  };
}

function showShortcuts() {
  const rows = [
    ['Space / K', 'Play or pause'],
    ['← / →', 'Back / forward 3 seconds'],
    ['[ / ]', 'Slower / faster'],
    ['A / B', 'Set loop start / end'],
    ['R', 'Loop on or off'],
    ['X', 'Clear loop'],
    ['S', 'Subtitles on or off'],
    ['M', 'Pause and write a note at this moment'],
    ['N / P', 'Next / previous video'],
  ];
  openModal((close) =>
    h(
      'div',
      { class: 'dialog-body' },
      h('header', { class: 'dialog-header' }, h('h2', {}, 'Keyboard shortcuts'), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => close() }, '✕')),
      h('dl', { class: 'kbd-list' }, rows.map(([k, d]) => [h('dt', {}, k.split(' / ').map((x, i) => [i ? ' / ' : '', h('kbd', {}, x)])), h('dd', { style: 'margin:0' }, d)])),
      h('p', { class: 'hint' }, 'Shortcuts work when the page has focus. After clicking inside the YouTube or Drive player, click outside it first. Google Drive videos only support N and P.'),
    ),
  );
}
