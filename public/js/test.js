// The Test page: dictation on your saved loops. The video's own voice plays a
// loop with the picture covered (the subtitles on it would give the answer
// away); you write what you hear and it is graded like the Reading dictation.
import { api } from './api.js';
import { h, toast, prefs, formatTime } from './ui.js';
import { gradeDictation } from './grade.js';
import { createPlayer } from './player.js';
import { state, videoById, isAdmin } from './state.js';
import { TEST_MODES, answerOf, loopSeconds, pickLoops, subtitled } from './test-core.js';
import { playSegment } from './segments.js';
import { opView } from './reading.js';

const ACCENTS = ['é', 'è', 'ê', 'ë', 'à', 'â', 'ç', 'î', 'ï', 'ô', 'û', 'ù', 'ü', 'œ', '«', '»'];
const RANDOM_VIDEO = 'random';
const ALL_VIDEOS = 'all';

let run = null; // the player and timers of the test on screen
let ticket = 0;

/** Modes the logged-in account may use (the parent chooses them per child). */
export const myTestModes = () => state.me?.testModes || [];
export const canTest = () => myTestModes().length > 0;

export function leaveTest() {
  ticket += 1;
  if (!run) return;
  run.save?.(); // what you already answered counts, also when you stop early
  run.stop?.();
  run.player?.destroy();
  run = null;
}

const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
const poolOf = (v) => subtitled(v).map((loop) => ({ videoId: v.id, loop }));

/** #/test and #/test/<videoId> */
export async function renderTest(view, route) {
  leaveTest();
  const mine = ticket;
  let results = [];
  try {
    ({ results } = await api.testResults());
  } catch (err) {
    toast(err.message, 'error');
  }
  if (mine !== ticket) return;
  setup(view, route.id || null, results);
}

// ---------- choosing ----------

function setup(view, chosenId, results) {
  leaveTest();
  // Only videos whose subtitles were read (💬 Subtitles page).
  const videos = state.videos.filter((v) => poolOf(v).length);
  const modes = myTestModes();
  const saved = prefs.get('testMode', modes[0]);
  let mode = modes.includes(saved) ? saved : modes[0];
  let source = videos.some((v) => v.id === chosenId) ? chosenId : RANDOM_VIDEO;
  let length = 'third';
  let which = 'mix';
  let ownCount = prefs.get('testCount', 10);

  const last = new Map();
  for (const r of results) for (const i of r.items || []) last.set(`${i.videoId}/${i.loopId}`, i.score);

  const header = h('div', { class: 'page-header' }, h('h1', {}, '🧪 Test'), h('p', { class: 'sub' }, 'Listen to a loop with the picture hidden and write what you hear.'));
  if (!videos.length) {
    put(view, header, h('div', { class: 'empty' }, h('h2', {}, 'No videos to test yet'),
      h('p', {}, isAdmin() ? 'Only videos whose subtitles were read can be tested.' : 'Ask your parent to prepare a video.'),
      isAdmin() ? h('a', { class: 'btn primary', href: '#/subtitles' }, '💬 Read subtitles') : null));
    return;
  }

  const poolFor = () => (source === ALL_VIDEOS || source === RANDOM_VIDEO ? videos.flatMap(poolOf) : poolOf(videoById(source)));
  const info = h('p', { class: 'muted', role: 'status' });
  const startBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => start() }, '▶ Start the test');
  const countInput = h('input', { type: 'number', min: 1, max: 500, value: ownCount, 'aria-label': 'Number of loops', oninput: (e) => { ownCount = Number(e.target.value) || 1; prefs.set('testCount', ownCount); draw(); } });
  const countField = h('label', { class: 'field narrow' }, h('span', {}, 'Loops'), countInput);

  const lengthValue = () => (length === 'own' ? { count: ownCount } : length === 'third' || length === 'all' ? length : { minutes: Number(length) });

  function draw() {
    countField.hidden = length !== 'own';
    const pool = poolFor();
    const tested = pool.filter((p) => last.has(`${p.videoId}/${p.loop.id}`)).length;
    const none = which === 'repeat' && !tested;
    startBtn.disabled = none;
    if (none) {
      info.textContent = 'Nothing here has been tested yet. Choose “New and missed first”.';
      return;
    }
    // A random video: the size is worked out once the video is picked.
    if (source === RANDOM_VIDEO) {
      info.textContent = `One of ${videos.length} video(s) is picked when you start.`;
      return;
    }
    const picked = pickLoops(pool, { length: lengthValue(), mode, which, last });
    const minutes = Math.max(1, Math.round(picked.reduce((n, p) => n + loopSeconds(p.loop, mode), 0) / 60));
    info.textContent = `${picked.length} of ${which === 'repeat' ? `${tested} tested` : pool.length} loops · about ${minutes} min · ${tested} of ${pool.length} tested so far`;
  }

  const sourceSel = h('select', { 'aria-label': 'What to test', onchange: (e) => { source = e.target.value; draw(); } },
    h('option', { value: RANDOM_VIDEO, selected: source === RANDOM_VIDEO }, '🎲 A random video'),
    h('option', { value: ALL_VIDEOS, selected: source === ALL_VIDEOS }, '🎲 Random loops from all videos'),
    videos.map((v) => h('option', { value: v.id, selected: source === v.id }, `💬 ${v.title} (${poolOf(v).length} loops)`)));
  const modeSel = h('select', { 'aria-label': 'Mode', onchange: (e) => { mode = e.target.value; prefs.set('testMode', mode); draw(); } },
    modes.map((m) => h('option', { value: m, selected: m === mode }, TEST_MODES[m])));
  const lengthSel = h('select', { 'aria-label': 'Length', onchange: (e) => { length = e.target.value; draw(); } },
    [['third', 'A third of the loops'], ['5', 'About 5 minutes'], ['10', 'About 10 minutes'], ['20', 'About 20 minutes'], ['all', 'All loops'], ['own', 'My own number']].map(([v, t]) => h('option', { value: v }, t)));

  const whichSel = h('select', { 'aria-label': 'Which loops', onchange: (e) => { which = e.target.value; draw(); } },
    h('option', { value: 'mix' }, 'New and missed first'),
    h('option', { value: 'repeat' }, 'Practise tested loops again (random)'));

  function start() {
    let pool = poolFor();
    if (source === RANDOM_VIDEO) {
      // When practising again, pick among videos that have tested loops.
      const from = which === 'repeat' ? videos.filter((v) => poolOf(v).some((p) => last.has(`${p.videoId}/${p.loop.id}`))) : videos;
      pool = poolOf(from[Math.floor(Math.random() * from.length)]);
    }
    let items = pickLoops(pool, { length: lengthValue(), mode, which, last });
    // One video: ask in the video's order. Several: keep them mixed.
    if (source !== ALL_VIDEOS && which !== 'repeat') items = items.sort((x, y) => x.loop.a - y.loop.a);
    if (items.length) play(view, items, mode, () => renderTest(view, { id: chosenId }));
  }

  const recent = results.slice(-8).reverse();
  put(view, header,
    h('section', { class: 'panel test-setup' },
      h('label', { class: 'field grow' }, h('span', {}, 'What to test'), sourceSel),
      h('label', { class: 'field' }, h('span', {}, 'Mode'), modeSel),
      h('label', { class: 'field' }, h('span', {}, 'Which loops'), whichSel),
      h('label', { class: 'field' }, h('span', {}, 'Length'), lengthSel),
      countField,
      info,
      h('div', { class: 'controls' }, startBtn),
    ),
    recent.length ? h('section', { class: 'panel' }, h('h2', {}, 'Recent tests'), h('ul', { class: 'score-list' }, recent.map((r) => h('li', {}, `${r.title || 'Test'}: ${r.score}%`, h('span', { class: 'muted' }, ` · ${r.items.length} loop(s) · ${new Date(r.date).toLocaleDateString()}`))))) : null,
  );
  draw();
}

// ---------- the test ----------

function play(view, items, mode, back) {
  leaveTest();
  const done = [];
  let index = 0;
  run = { player: null, stop: null, save: null, videoId: null, ready: false, pending: null };
  const mine = run;

  const stage = h('div', { class: 'test-player' });
  const cover = h('div', { class: 'test-cover' }, h('span', {}, '🙈 Picture hidden while you write'));
  const frame = h('div', { class: 'test-frame' }, stage, cover);
  const heading = h('h2', {});
  const hint = h('p', { class: 'muted small' }, 'If nothing plays, press Replay (on a phone, tap the hidden picture once).');
  const form = h('div', { class: 'test-form' });

  function segment(rate = 1) {
    const { videoId, loop } = items[index];
    const video = videoById(videoId);
    if (!video) return;
    mine.pending = { loop, rate };
    if (mine.videoId !== videoId) {
      mine.player?.destroy();
      mine.videoId = videoId;
      mine.ready = false;
      mine.player = createPlayer(stage, video, {
        startAt: loop.a,
        ownControls: true,
        subtitles: false,
        onReady: () => {
          if (run !== mine) return;
          mine.ready = true;
          start();
        },
        onError: (message) => toast(message, 'error'),
      });
    } else if (mine.ready) start();
  }

  function start() {
    mine.stop?.();
    mine.stop = playSegment(mine.player, mine.pending.loop, mine.pending.rate);
  }

  function ask() {
    const { loop } = items[index];
    const answer = answerOf(loop);
    const wantsEnglish = mode === 'both' && Boolean(answer.en);
    cover.hidden = false;
    heading.textContent = `Loop ${index + 1} of ${items.length}`;
    let lastBox = null;
    const box = (label, lang, placeholder) => {
      const el = h('textarea', { rows: 2, lang, spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', 'aria-label': label, placeholder });
      el.addEventListener('focus', () => (lastBox = el));
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          segment(e.shiftKey ? 0.75 : 1);
        } else if (!e.shiftKey) {
          e.preventDefault();
          if (!checked) check();
        }
      });
      return el;
    };
    const fr = box('French', 'fr', 'Write the French you hear…');
    const en = wantsEnglish ? box('English', 'en', 'Now what it means in English…') : null;
    const result = h('div', { class: 'test-result', 'aria-live': 'polite' });
    let checked = false;

    const insert = (c) => {
      const el = lastBox || fr;
      if (el.readOnly) return;
      const { selectionStart: a, selectionEnd: b, value } = el;
      el.value = value.slice(0, a) + c + value.slice(b);
      el.focus();
      el.setSelectionRange(a + c.length, a + c.length);
    };

    const checkBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => check() }, '✓ Check (Enter)');

    function check() {
      checked = true;
      checkBtn.disabled = true;
      fr.readOnly = true;
      if (en) en.readOnly = true;
      cover.hidden = true;
      const g = gradeDictation(wantsEnglish ? [answer.fr, answer.en] : [answer.fr], wantsEnglish ? [fr.value, en.value] : [fr.value]);
      done[index] = { ...items[index], score: g.score, total: g.total, correct: g.counts.ok, counts: g.counts };
      const line = (name, i, right) => h('div', { class: 'graded' }, h('strong', {}, `${name}: `), g.sentences[i].ops.flatMap((op) => [opView(op), ' ']), h('div', { class: 'muted small' }, 'Right: ', right));
      const next = index + 1 < items.length;
      const nextBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => { if (next) { index += 1; ask(); } else finish(); } }, next ? 'Next loop →' : 'Finish');
      put(result,
        h('h3', {}, `${g.score}%`),
        line('French', 0, answer.fr),
        wantsEnglish ? line('English', 1, answer.en) : answer.en ? h('p', {}, h('strong', {}, 'English: '), answer.en) : null,
        h('div', { class: 'controls' }, nextBtn, h('button', { class: 'btn', type: 'button', onclick: () => segment(1) }, '▶ Watch it now')),
      );
      nextBtn.focus();
    }

    put(form,
      h('div', { class: 'controls' },
        h('button', { class: 'btn', type: 'button', title: 'Ctrl+Enter in the box', onclick: () => segment(1) }, '▶ Replay'),
        h('button', { class: 'btn', type: 'button', title: 'Ctrl+Shift+Enter', onclick: () => segment(0.75) }, '🐢 Slow'),
        h('span', { class: 'muted' }, `${Math.round(loop.b - loop.a)} s`),
      ),
      fr,
      en,
      h('div', { class: 'accent-bar' }, ACCENTS.map((c) => h('button', { class: 'btn small', type: 'button', onclick: () => insert(c) }, c))),
      h('div', { class: 'controls' }, checkBtn),
      result,
    );
    segment(1);
    fr.focus();
  }

  function summary() {
    const answered = done.filter(Boolean);
    const total = answered.reduce((n, d) => n + d.total, 0);
    const score = total ? Math.round(answered.reduce((n, d) => n + d.score * d.total, 0) / total) : 0;
    const ids = new Set(answered.map((d) => d.videoId));
    const title = ids.size === 1 ? videoById(answered[0].videoId)?.title || 'Test' : 'Random loops';
    return { answered, total, score, title };
  }

  let saved = false;
  mine.save = async () => {
    const { answered, total, score, title } = summary();
    if (saved || !answered.length) return;
    saved = true;
    try {
      await api.saveTestResult({ title, mode, score, total, correct: answered.reduce((n, d) => n + d.correct, 0), items: answered.map((d) => ({ videoId: d.videoId, loopId: d.loop.id, score: d.score })) });
    } catch (err) {
      toast(`The score was not saved: ${err.message}`, 'error');
    }
  };

  async function finish() {
    mine.stop?.();
    mine.player?.destroy();
    mine.player = null;
    const { score, title } = summary();
    const missed = done.filter((d) => d.score < 80);
    const saving = mine.save(); // before “New test”, which reads the scores again
    put(view,
      h('div', { class: 'page-header' }, h('h1', {}, `Score: ${score}%`), h('p', { class: 'sub' }, `${title} · ${done.length - missed.length} of ${done.length} loops at 80% or better`)),
      h('section', { class: 'panel' },
        missed.length ? [h('h2', {}, 'To practise again'), h('ul', { class: 'score-list' }, missed.map((d) => h('li', {}, `${d.score}% · ${answerOf(d.loop).fr}`, h('span', { class: 'muted' }, ` · ${formatTime(d.loop.a)}`))))] : h('p', {}, 'Nothing to repeat. Bravo !'),
        h('div', { class: 'controls' },
          missed.length ? h('button', { class: 'btn primary', type: 'button', onclick: () => play(view, missed.map(({ videoId, loop }) => ({ videoId, loop })), mode, back) }, '↻ Try the missed ones') : null,
          h('button', { class: 'btn', type: 'button', onclick: async () => { await saving; back(); } }, 'New test'),
        ),
      ),
    );
  }

  put(view,
    h('div', { class: 'page-header' }, h('button', { class: 'btn small', type: 'button', onclick: async () => { await mine.save(); back(); } }, '← Stop the test'), heading),
    h('section', { class: 'panel test-run' }, frame, hint, form),
  );
  ask();
}
