// The Test page: tests on your saved loops, in the video's own voice with the
// picture covered (the subtitles on it would give the answer away): dictation,
// fill the gap, meaning check and putting lines in order. Loops you miss come
// back in later tests (spaced replay, see test-core.js).
import { api } from './api.js';
import { h, toast, prefs, formatTime } from './ui.js';
import { compareWord, gradeDictation, makeGaps, shuffle } from './grade.js';
import { createPlayer } from './player.js';
import { state, videoById, isAdmin } from './state.js';
import { PASS, TEST_MODES, TEST_SHORT, answerOf, historyOf, isDue, loopSeconds, loopsFor, meaningChoices, pickUnits, unitsOf } from './test-core.js';
import { playSegment } from './segments.js';
import { opView } from './reading.js';

const ACCENTS = ['é', 'è', 'ê', 'ë', 'à', 'â', 'ç', 'î', 'ï', 'ô', 'û', 'ù', 'ü', 'œ', '«', '»'];
const RANDOM_VIDEO = 'random';
const ALL_VIDEOS = 'all';
const ELIGIBLE = 'eligible';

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
/** Does this video have any loop a test can ask? */
export const hasTest = (v) => loopsFor(v, 'fr').length > 0 || loopsFor(v, 'meaning').length > 0;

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
  if (route.id === GUIDED && guided) {
    const { mode, units, onDone } = guided;
    return play(view, units, mode, () => (location.hash = '#/test'), onDone);
  }
  setup(view, route.id === GUIDED ? null : route.id || null, results);
}

/**
 * A test chosen by the TEF plan (js/tef.js), shown at #/test/tef: these loops
 * ("video/loop"), one by one. onDone(score) is called when its score is saved.
 * Returns how many loops can still be asked.
 */
export const GUIDED = 'tef';
let guided = null;
export function setGuidedTest({ mode, keys, onDone }) {
  const wanted = new Set(keys);
  const units = state.videos.filter((v) => v.testEligible).flatMap((v) => unitsOf(v, mode)).filter((u) => wanted.has(`${u.videoId}/${u.loops[0].id}`));
  guided = units.length ? { mode, units, onDone } : null;
  return units.length;
}

// ---------- choosing ----------

function setup(view, chosenId, results) {
  leaveTest();
  const videos = state.videos.filter(hasTest);
  const eligible = state.videos.filter((v) => v.testEligible);
  const modes = myTestModes();
  const saved = prefs.get('testMode', modes[0]);
  let mode = modes.includes(saved) ? saved : modes[0];
  let source = chosenId;
  let length = 'third';
  let which = 'mix';
  let ownCount = prefs.get('testCount', 10);

  const header = h('div', { class: 'page-header' }, h('h1', {}, '🧪 Test'), h('p', { class: 'sub' }, 'Listen to your loops with the picture hidden and answer.'));
  // Marked 🎓, but none of its loops has text to compare an answer with.
  const waiting = eligible.filter((v) => !hasTest(v));
  const waitingNote = waiting.length
    ? h('p', { class: 'warn-box' }, `🎓 Not ready yet, no subtitle text: ${waiting.map((v) => v.title).join(', ')}. `, isAdmin() ? h('a', { href: '#/subtitles' }, 'Read or type it on 💬 Subtitles') : 'Ask your parent to prepare it.')
    : null;
  if (!videos.length) {
    put(view, header, waitingNote, h('div', { class: 'empty' }, h('h2', {}, 'No videos to test yet'),
      h('p', {}, isAdmin() ? 'A video can be tested once its subtitles were read, or once it is marked test eligible (🎓) and its loops have text.' : 'Ask your parent to prepare a video.'),
      isAdmin() ? h('a', { class: 'btn primary', href: '#/subtitles' }, '💬 Read subtitles') : null));
    return;
  }

  const tested = historyOf(results);
  let units; // video id -> what this mode can ask from it
  let history;
  const usable = (list) => list.filter((v) => units.get(v.id)?.length);
  const count = (list) => list.reduce((n, u) => n + u.loops.length, 0);
  const allOf = (list) => list.flatMap((v) => units.get(v.id));
  const keyed = (list) => list.flatMap((u) => u.loops.map((l) => `${u.videoId}/${l.id}`));

  const poolFor = () => (source === ELIGIBLE ? allOf(usable(eligible)) : source === ALL_VIDEOS || source === RANDOM_VIDEO ? allOf(usable(videos)) : units.get(source) || []);
  const info = h('p', { class: 'muted', role: 'status' });
  const startBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => start() }, '▶ Start the test');
  const countInput = h('input', { type: 'number', min: 1, max: 500, value: ownCount, 'aria-label': 'Number of loops', oninput: (e) => { ownCount = Number(e.target.value) || 1; prefs.set('testCount', ownCount); draw(); } });
  const countField = h('label', { class: 'field narrow' }, h('span', {}, 'Loops'), countInput);
  const lengthValue = () => (length === 'own' ? { count: ownCount } : length === 'third' || length === 'all' ? length : { minutes: Number(length) });
  const options = () => ({ length: lengthValue(), mode, which, history, tested });

  const sourceSel = h('select', { 'aria-label': 'What to test', onchange: (e) => { source = e.target.value; draw(); } });
  const dueOption = h('option', { value: 'due' });
  const whichSel = h('select', { 'aria-label': 'Which loops', onchange: (e) => { which = e.target.value; draw(); } },
    h('option', { value: 'mix' }, 'New and missed first'),
    dueOption,
    h('option', { value: 'repeat' }, 'Practise tested loops again (random)'));

  /** The list of videos depends on the mode: some lack English lines, or have too few loops. */
  function fillSources() {
    units = new Map(videos.map((v) => [v.id, unitsOf(v, mode)]));
    history = historyOf(results, mode);
    const ready = usable(eligible);
    const others = videos.filter((v) => !v.testEligible);
    const option = (value, label, on = true) => h('option', { value, disabled: !on }, label);
    const named = (icon) => (v) => {
      const n = count(units.get(v.id) || []);
      return option(v.id, `${icon} ${v.title} (${n ? `${n} loops` : hasTest(v) ? 'not enough lines for this mode' : 'no subtitle text yet'})`, n > 0);
    };
    put(sourceSel,
      ready.length ? option(ELIGIBLE, '🎓 Random loops from test eligible videos') : null,
      option(RANDOM_VIDEO, '🎲 A random video'),
      option(ALL_VIDEOS, '🎲 Random loops from all videos'),
      eligible.length ? h('optgroup', { label: 'Test eligible' }, [...ready, ...eligible.filter((v) => !ready.includes(v))].map(named('🎓'))) : null,
      eligible.length && others.length ? h('optgroup', { label: 'Other videos with subtitles' }, others.map(named('💬'))) : others.map(named('💬')));
    const valid = [...sourceSel.options].some((o) => o.value === source && !o.disabled);
    if (!valid) source = ready.length ? ELIGIBLE : RANDOM_VIDEO;
    sourceSel.value = source;
  }

  function draw() {
    countField.hidden = length !== 'own';
    const pool = poolFor();
    const keys = keyed(pool);
    const seen = keys.filter((k) => tested.has(k)).length;
    const due = keys.filter((k) => isDue(history.get(k))).length;
    dueOption.textContent = `🔁 Missed loops due now (${due})`;
    const nothing = !pool.length ? 'No video has enough lines for this mode.'
      : which === 'repeat' && !seen ? 'Nothing here has been tested yet. Choose “New and missed first”.'
        : which === 'due' && !due ? 'No missed loop is due here in this mode. Loops you miss come back in later tests.'
          : '';
    startBtn.disabled = Boolean(nothing);
    if (nothing) {
      info.textContent = nothing;
      return;
    }
    const dueNote = due && which !== 'due' ? ` · ${due} missed due again` : '';
    // A random video: the size is worked out once the video is picked.
    if (source === RANDOM_VIDEO) {
      info.textContent = `One of ${usable(videos).length} video(s) is picked when you start.${dueNote}`;
      return;
    }
    const picked = pickUnits(pool, options());
    const minutes = Math.max(1, Math.round(picked.reduce((n, u) => n + u.loops.reduce((m, l) => m + loopSeconds(l, mode), 0), 0) / 60));
    info.textContent = `${count(picked)} of ${which === 'repeat' ? `${seen} tested` : which === 'due' ? `${due} due` : keys.length} loops · about ${minutes} min · ${seen} of ${keys.length} tested so far${dueNote}`;
  }

  const modeSel = h('select', { 'aria-label': 'Mode', onchange: (e) => { mode = e.target.value; prefs.set('testMode', mode); fillSources(); draw(); } },
    modes.map((m) => h('option', { value: m, selected: m === mode }, TEST_MODES[m])));
  const lengthSel = h('select', { 'aria-label': 'Length', onchange: (e) => { length = e.target.value; draw(); } },
    [['third', 'A third of the loops'], ['5', 'About 5 minutes'], ['10', 'About 10 minutes'], ['20', 'About 20 minutes'], ['all', 'All loops'], ['own', 'My own number']].map(([v, t]) => h('option', { value: v }, t)));

  function start() {
    let pool = poolFor();
    if (source === RANDOM_VIDEO) {
      // Pick among videos that have something to ask with this choice.
      const from = usable(videos).filter((v) => pickUnits(units.get(v.id), { ...options(), length: 'all' }).length);
      pool = units.get(from[Math.floor(Math.random() * from.length)].id);
    }
    const picked = pickUnits(pool, options());
    // One video: ask in the video's order. Several: keep them mixed.
    if (source !== ALL_VIDEOS && source !== ELIGIBLE && which !== 'repeat') picked.sort((x, y) => x.loops[0].a - y.loops[0].a);
    if (picked.length) play(view, picked, mode, () => renderTest(view, { id: chosenId }));
  }

  const recent = results.slice(-8).reverse();
  put(view, header, waitingNote,
    h('section', { class: 'panel test-setup' },
      h('label', { class: 'field grow' }, h('span', {}, 'What to test'), sourceSel),
      h('label', { class: 'field' }, h('span', {}, 'Mode'), modeSel),
      h('label', { class: 'field' }, h('span', {}, 'Which loops'), whichSel),
      h('label', { class: 'field' }, h('span', {}, 'Length'), lengthSel),
      countField,
      info,
      h('div', { class: 'controls' }, startBtn),
    ),
    recent.length ? h('section', { class: 'panel' }, h('h2', {}, 'Recent tests'), h('ul', { class: 'score-list' }, recent.map((r) => h('li', {}, `${r.title || 'Test'}: ${r.score}%`, h('span', { class: 'muted' }, ` · ${TEST_SHORT[r.mode] || 'French'} · ${r.items.length} loop(s) · ${new Date(r.date).toLocaleDateString()}`))))) : null,
  );
  fillSources();
  draw();
}

// ---------- the questions ----------
// Each takes { loops, video, check } and returns
//   nodes:   what to show
//   ready(): may it be checked?
//   grade(): locks the answer; { results: [{ loop, score, total, correct }], view }
//   focus(), and insert(c) when there is something to type in

const enterChecks = (el, check, replay) =>
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      replay(e.shiftKey ? 0.75 : 1);
    } else if (!e.shiftKey) {
      e.preventDefault();
      check();
    }
  });
const TYPING = { spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off' };
const bothLines = ({ fr, en }) => [fr ? h('p', {}, h('strong', {}, 'French: '), fr) : null, en ? h('p', {}, h('strong', {}, 'English: '), en) : null];

/** Puts a letter at the cursor of the box used last. */
function typingIn(boxes) {
  let last = boxes[0];
  for (const el of boxes) el.addEventListener('focus', () => (last = el));
  return (c) => {
    if (last.readOnly) return;
    const { selectionStart: a, selectionEnd: b, value } = last;
    last.value = value.slice(0, a) + c + value.slice(b);
    last.focus();
    last.setSelectionRange(a + c.length, a + c.length);
  };
}

function dictation({ loops: [loop], check, replay }, withEnglish) {
  const answer = answerOf(loop);
  const wantsEnglish = withEnglish && Boolean(answer.en);
  const box = (label, lang, placeholder) => {
    const el = h('textarea', { rows: 2, lang, 'aria-label': label, placeholder, ...TYPING });
    enterChecks(el, check, replay);
    return el;
  };
  const fr = box('French', 'fr', 'Write the French you hear…');
  const en = wantsEnglish ? box('English', 'en', 'Now what it means in English…') : null;
  const boxes = en ? [fr, en] : [fr];
  return {
    nodes: boxes,
    insert: typingIn(boxes),
    focus: () => fr.focus(),
    ready: () => true,
    grade() {
      for (const el of boxes) el.readOnly = true;
      const g = gradeDictation(wantsEnglish ? [answer.fr, answer.en] : [answer.fr], boxes.map((el) => el.value));
      const line = (name, i, right) => h('div', { class: 'graded' }, h('strong', {}, `${name}: `), g.sentences[i].ops.flatMap((op) => [opView(op), ' ']), h('div', { class: 'muted small' }, 'Right: ', right));
      return {
        results: [{ loop, score: g.score, total: g.total, correct: g.counts.ok }],
        view: [line('French', 0, answer.fr), wantsEnglish ? line('English', 1, answer.en) : answer.en ? h('p', {}, h('strong', {}, 'English: '), answer.en) : null],
      };
    },
  };
}

function gaps({ loops: [loop], check, replay }) {
  const answer = answerOf(loop);
  const boxes = [];
  const parts = makeGaps(answer.fr).map((p) => {
    if (!p.gap) return p.text;
    const el = h('input', { type: 'text', class: 'gap', lang: 'fr', size: Math.max(6, p.gap.length + 2), 'aria-label': `Missing word ${boxes.length + 1}`, ...TYPING });
    enterChecks(el, () => {
      const next = boxes.find((b) => !b.el.value.trim());
      if (next) next.el.focus(); // Enter goes to the next empty gap first
      else check();
    }, replay);
    boxes.push({ el, word: p.gap });
    return el;
  });
  return {
    nodes: [h('p', { class: 'gap-line', lang: 'fr' }, parts)],
    insert: typingIn(boxes.map((b) => b.el)),
    focus: () => boxes[0].el.focus(),
    ready: () => true,
    grade() {
      const ops = boxes.map(({ el, word }) => {
        const typed = el.value.trim();
        const type = typed ? compareWord(word, typed) : 'missing';
        el.readOnly = true;
        el.classList.add(type === 'ok' ? 'right' : 'wrong');
        return { type, ref: word, typed };
      });
      const points = ops.reduce((n, op) => n + (op.type === 'ok' ? 1 : op.type === 'accent' ? 0.5 : 0), 0);
      return {
        results: [{ loop, score: Math.round((points / ops.length) * 100), total: ops.length, correct: ops.filter((op) => op.type === 'ok').length }],
        view: [h('div', { class: 'graded' }, ops.flatMap((op) => [opView(op), ' '])), bothLines(answer)],
      };
    },
  };
}

function meaning({ loops: [loop], video, check }) {
  const answer = answerOf(loop);
  let picked = null;
  const buttons = meaningChoices(loop, loopsFor(video, 'meaning')).map((text) =>
    h('button', { class: 'btn choice', type: 'button', lang: 'en', dataset: { text }, onclick: () => { picked = text; check(); } }, text));
  return {
    nodes: [h('p', { class: 'muted' }, 'What does it mean?'), h('div', { class: 'choices', role: 'group', 'aria-label': 'What does it mean?' }, buttons)],
    focus: () => {},
    ready: () => picked !== null,
    byChoice: true, // choosing is checking: no Check button
    grade() {
      for (const b of buttons) {
        b.disabled = true;
        if (b.dataset.text === answer.en) b.classList.add('right');
        else if (b.dataset.text === picked) b.classList.add('wrong');
      }
      const ok = picked === answer.en;
      return { results: [{ loop, score: ok ? 100 : 0, total: 1, correct: ok ? 1 : 0 }], view: bothLines(answer) };
    },
  };
}

function ordering({ loops, changed }) {
  const lines = loops.map((loop) => ({ loop, text: answerOf(loop).fr }));
  let left = shuffle(lines, Math.random);
  // Never shown already in order.
  if (left.every((l, i) => l === lines[i])) left = [...left.slice(1), left[0]];
  const placed = [];
  const answerList = h('ol', { class: 'order-list', 'aria-label': 'Your order' });
  const leftList = h('div', { class: 'choices', role: 'group', 'aria-label': 'Lines to place' });
  let locked = false;
  function drawLines(focusNext) {
    const button = (l, from, to, label) =>
      h('button', { class: 'btn choice', type: 'button', lang: 'fr', disabled: locked, 'aria-label': `${label}: ${l.text}`, onclick: () => { from.splice(from.indexOf(l), 1); to.push(l); drawLines(true); changed(); } }, l.text);
    put(answerList, placed.map((l) => h('li', {}, button(l, placed, left, 'Take back'))));
    put(leftList, left.map((l) => button(l, left, placed, 'Place next')));
    if (focusNext) (leftList.querySelector('button') || answerList.querySelector('button'))?.focus();
  }
  drawLines();
  return {
    nodes: [h('p', { class: 'muted' }, 'Tap the lines in the order you hear them. Tap a placed line to take it back.'), answerList, leftList],
    focus: () => {},
    ready: () => !left.length,
    grade() {
      locked = true;
      drawLines();
      // By text: two loops with the same line can stand in either place.
      const right = lines.map((l, i) => placed[i].text === l.text);
      [...answerList.children].forEach((li, i) => li.firstChild.classList.add(right[i] ? 'right' : 'wrong'));
      return {
        results: lines.map((l, i) => ({ loop: l.loop, score: right[i] ? 100 : 0, total: 1, correct: right[i] ? 1 : 0 })),
        view: [h('strong', {}, 'The right order:'), h('ol', {}, lines.map((l) => h('li', {}, l.text, answerOf(l.loop).en ? h('div', { class: 'muted small' }, answerOf(l.loop).en) : null)))],
      };
    },
  };
}

const QUESTIONS = { fr: (q) => dictation(q, false), both: (q) => dictation(q, true), gap: gaps, meaning, order: ordering };

// ---------- the test ----------

function play(view, units, mode, back, onDone = null) {
  leaveTest();
  const done = []; // per unit: [{ videoId, loop, score, total, correct }]
  let index = 0;
  run = { player: null, stop: null, save: null, videoId: null, ready: false, pending: null };
  const mine = run;

  const stage = h('div', { class: 'test-player' });
  const cover = h('div', { class: 'test-cover' }, h('span', {}, '🙈 Picture hidden while you answer'));
  const frame = h('div', { class: 'test-frame' }, stage, cover);
  const heading = h('h2', {});
  const hint = h('p', { class: 'muted small' }, 'If nothing plays, press Replay (on a phone, tap the hidden picture once).');
  const form = h('div', { class: 'test-form' });

  function segment(rate = 1) {
    const { videoId, loops } = units[index];
    const video = videoById(videoId);
    if (!video) return;
    mine.pending = { loops, rate };
    if (mine.videoId !== videoId) {
      mine.stop?.();
      mine.player?.destroy();
      mine.videoId = videoId;
      mine.ready = false;
      mine.player = createPlayer(stage, video, {
        startAt: loops[0].a,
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

  /** Plays the loops of the question one after another. */
  function start(i = 0) {
    mine.stop?.();
    const { loops, rate } = mine.pending;
    mine.stop = playSegment(mine.player, loops[i], rate, () => {
      if (run === mine && i + 1 < loops.length) start(i + 1);
    });
  }

  function ask() {
    const { videoId, loops } = units[index];
    cover.hidden = false;
    heading.textContent = `${mode === 'order' ? 'Group' : 'Loop'} ${index + 1} of ${units.length}`;
    let checked = false;
    const result = h('div', { class: 'test-result', 'aria-live': 'polite' });
    const checkBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => check() }, mode === 'order' ? '✓ Check' : '✓ Check (Enter)');
    const question = QUESTIONS[mode]({ loops, video: videoById(videoId), check, replay: segment, changed: () => (checkBtn.disabled = !question.ready()) });
    checkBtn.disabled = !question.ready();

    function check() {
      if (checked || !question.ready()) return;
      checked = true;
      checkBtn.disabled = true;
      cover.hidden = true;
      const { results, view: details } = question.grade();
      done[index] = results.map((r) => ({ videoId, ...r }));
      const score = Math.round(results.reduce((n, r) => n + r.score, 0) / results.length);
      const next = index + 1 < units.length;
      const nextBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => { if (next) { index += 1; ask(); } else finish(); } }, !next ? 'Finish' : mode === 'order' ? 'Next group →' : 'Next loop →');
      put(result,
        h('h3', {}, mode === 'meaning' ? (score ? '✓ Right' : '✗ Not that one') : `${score}%`),
        details,
        results.some((r) => r.score < PASS) ? h('p', { class: 'muted small' }, '🔁 It comes back in a later test.') : null,
        h('div', { class: 'controls' }, nextBtn, h('button', { class: 'btn', type: 'button', onclick: () => segment(1) }, '▶ Watch it now')),
      );
      nextBtn.focus();
    }

    put(form,
      h('div', { class: 'controls' },
        h('button', { class: 'btn', type: 'button', title: question.insert ? 'Ctrl+Enter in the box' : '', onclick: () => segment(1) }, '▶ Replay'),
        h('button', { class: 'btn', type: 'button', title: question.insert ? 'Ctrl+Shift+Enter' : '', onclick: () => segment(0.75) }, '🐢 Slow'),
        h('span', { class: 'muted' }, `${Math.round(loops.reduce((n, l) => n + l.b - l.a, 0))} s`),
      ),
      question.nodes,
      question.insert ? h('div', { class: 'accent-bar' }, ACCENTS.map((c) => h('button', { class: 'btn small', type: 'button', onclick: () => question.insert(c) }, c))) : null,
      question.byChoice ? null : h('div', { class: 'controls' }, checkBtn),
      result,
    );
    segment(1);
    question.focus();
  }

  function summary() {
    const answered = done.filter(Boolean).flat();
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
    const { answered, score, title } = summary();
    const missed = answered.filter((d) => d.score < PASS);
    const again = units.filter((u, i) => done[i]?.some((d) => d.score < PASS));
    const saving = mine.save(); // before “New test”, which reads the scores again
    if (onDone) saving.then(() => onDone(score));
    put(view,
      h('div', { class: 'page-header' }, h('h1', {}, `Score: ${score}%`), h('p', { class: 'sub' }, `${title} · ${answered.length - missed.length} of ${answered.length} loops at ${PASS}% or better`)),
      h('section', { class: 'panel' },
        missed.length ? [h('h2', {}, 'To practise again'), h('p', { class: 'muted small' }, 'These come first in your next tests, then after 1, 3, 7 and 14 days while you get them right.'), h('ul', { class: 'score-list' }, missed.map((d) => h('li', {}, `${d.score}% · ${answerOf(d.loop).fr || answerOf(d.loop).en}`, h('span', { class: 'muted' }, ` · ${formatTime(d.loop.a)}`))))] : h('p', {}, 'Nothing to repeat. Bravo !'),
        h('div', { class: 'controls' },
          again.length ? h('button', { class: 'btn primary', type: 'button', onclick: () => play(view, again, mode, back, onDone) }, '↻ Try the missed ones') : null,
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
