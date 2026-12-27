// The timed TEF tests (parent only, #/tef-tests): listening with each recording
// played once, reading against the clock, the score by question type, and the
// list of mistakes with its practice. Questions, scores and the list are worked
// out in tef-test-core.js; the server keeps the answers (lib/tef-tests.js).
import { api } from './api.js';
import { h, toast, prefs, openModal, confirmDialog, formatTime } from './ui.js';
import { today } from './tracking.js';
import { KINDS, LONG_READ, PARTS, SKILLS, TESTS, docsOf, loadAll, mistakesOf, partsOverall, questionsIn, readingSeconds, scoreOf, sectionName, testInfo } from './tef-test-core.js';

const RUN = 'tefTestRun'; // the test you are in, so that a reload does not lose it
const UNSENT = 'tefTestUnsent'; // finished, but the server could not be reached
const LETTERS = 'ABCD';
const SPEAKERS = { F1: 'Femme 1', F2: 'Femme 2', M1: 'Homme 1', M2: 'Homme 2' };
const DATE = { day: 'numeric', month: 'short', year: 'numeric' };
const dateText = (day) => new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', DATE);
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
const percent = (s) => (s.total ? Math.round((s.right / s.total) * 100) : 0);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

let host = null;
let tests = []; // the prepared tests of tef-bank/
let attempts = [];
let stop = null; // ends what runs on screen (clock, sound) and keeps its state
let ticket = 0;

const audio = new Audio(); // one element: phones let it go on once you pressed Start
audio.preload = 'auto';

/** Shows a screen; the one before is stopped first. */
function show(...kids) {
  stop?.();
  stop = null;
  host.replaceChildren(h('div', { class: 'tt' }, kids));
}

export function leaveTefTests() {
  ticket += 1;
  stop?.();
  stop = null;
}

/** #/tef-tests */
export async function renderTefTests(view) {
  leaveTefTests();
  const mine = ticket;
  host = view;
  show(h('p', { class: 'muted' }, 'Loading…'));
  try {
    [tests, { attempts }] = await Promise.all([loadAll(), api.tefTests()]);
  } catch (err) {
    if (mine === ticket) show(h('div', { class: 'empty' }, h('h2', {}, 'Could not load the tests'), h('p', {}, err.message), h('button', { class: 'btn', type: 'button', onclick: () => renderTefTests(view) }, 'Try again')));
    return;
  }
  if (mine !== ticket) return;
  await sendUnsent();
  if (mine === ticket) overview();
}

// ---------- saving ----------

/** Saves an attempt. When it fails, it waits in this browser and is sent the next time. */
async function save(attempt) {
  attempts = [...attempts, attempt];
  prefs.set(UNSENT, [...prefs.get(UNSENT, []), attempt]);
  await sendUnsent();
}
async function sendUnsent() {
  for (const a of prefs.get(UNSENT, [])) {
    try {
      ({ attempts } = await api.tefTestSave(a));
    } catch (err) {
      if (err.status !== 400) { // 400: the server will never take it
        const have = new Set(attempts.map((x) => x.id));
        attempts = [...attempts, ...prefs.get(UNSENT, []).filter((x) => !have.has(x.id))];
        return toast(`Your answers are kept in this browser and will be saved later: ${err.message}`, 'warn', 8000);
      }
    }
    prefs.set(UNSENT, prefs.get(UNSENT, []).filter((x) => x.id !== a.id));
  }
}

// ---------- the overview ----------

const testOf = (id) => tests.find((t) => t.id === id);
const timed = () => attempts.filter((a) => testOf(a.test)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
/** A saved run whose test still exists. */
function savedRun() {
  const r = prefs.get(RUN, null);
  return r && testOf(r.test) && docsOf(testOf(r.test), r.section).length ? r : null;
}
/** Minutes a listening section takes, a little rounded: the recordings are about 24 s on average. */
function minutesOf(test, section) {
  const docs = docsOf(test, section);
  if (test.kind === 'reading') return Math.round(readingSeconds(docs) / 60);
  return Math.max(1, Math.round(docs.reduce((s, d) => s + before(d) + PARTS.listening[d.part].answer + 24, 0) / 60));
}
const before = (doc) => (doc.questions.length > 1 ? LONG_READ : PARTS.listening[doc.part].read);

function overview() {
  const run = savedRun();
  const mistakes = mistakesOf(attempts, tests);
  show(
    h('div', { class: 'page-header' }, h('h1', {}, '⏱ TEF tests'),
      h('p', { class: 'sub' }, 'Listening and reading as in TEF Canada: 40 questions, four answers, one clock. A wrong answer costs nothing, so answer every question.')),
    run ? goOnPanel(run) : null,
    TESTS.map((t) => testPanel(testOf(t.id))),
    mistakesPanel(mistakes),
    ...Object.keys(KINDS).map(typePanel),
    historyPanel(),
  );
}

function goOnPanel(run) {
  const test = testOf(run.test);
  const total = questionsIn(docsOf(test, run.section)).length;
  return h('section', { class: 'panel tt-go' },
    h('h2', {}, `${test.title} · ${sectionName(test.kind, run.section)}`),
    h('p', {}, `Not finished: ${Object.values(run.answers).filter((x) => x !== null).length} of ${total} answered${test.kind === 'reading' ? `, ${formatTime(run.left)} left` : ''}.`),
    h('div', { class: 'controls' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => play(run) }, '▶ Go on'),
      h('button', { class: 'btn', type: 'button', onclick: () => discard() }, 'Discard')));
}
async function discard() {
  if (!(await confirmDialog({ title: 'Discard this test?', message: 'Its answers are deleted. It does not count in your scores.', confirm: 'Discard' }))) return;
  prefs.set(RUN, null);
  overview();
}

function testPanel(test) {
  const [icon] = KINDS[test.kind];
  const done = timed().filter((a) => a.test === test.id);
  const mark = (section) => {
    const last = done.find((a) => a.section === section);
    if (!last) return null;
    const s = scoreOf(last, test);
    return h('span', { class: 'tt-mark', title: `Last time, ${dateText(last.day)}` }, `${s.right}/${s.total}`);
  };
  const start = (section, primary = false) => h('button', { class: `btn small${primary ? ' primary' : ''}`, type: 'button', 'data-section': section, onclick: () => intro(test, section) },
    section.length === 1 ? sectionName(test.kind, section) : `${sectionName(test.kind, section)} · ${questionsIn(docsOf(test, section)).length} questions · ${minutesOf(test, section)} min`, mark(section));
  return h('section', { class: 'panel', 'data-test': test.id },
    h('h2', {}, `${icon} ${test.title}`),
    h('div', { class: 'controls' }, start('full', true), start('half1'), start('half2')),
    h('details', { class: 'tt-more' }, h('summary', {}, 'One question type only'), h('div', { class: 'controls' }, Object.keys(PARTS[test.kind]).map((p) => start(p)))));
}

function mistakesPanel(list) {
  const again = list.filter((m) => !m.today || m.day < today());
  return h('section', { class: 'panel', id: 'tt-mistakes' },
    h('h2', {}, `🔍 My mistakes (${list.length})`),
    list.length
      ? [h('p', {}, 'Every question you got wrong or left empty. It leaves the list when you get it right on a later day.'),
        h('div', { class: 'controls' },
          h('button', { class: 'btn primary', type: 'button', disabled: !again.length, onclick: () => practise(again) }, again.length ? `▶ Practise ${plural(again.length, 'mistake')}` : 'All right today. Come back tomorrow.'),
          Object.keys(KINDS).map((k) => {
            const some = again.filter((m) => m.doc.kind === k);
            return some.length && some.length < again.length ? h('button', { class: 'btn', type: 'button', onclick: () => practise(some) }, `${KINDS[k][0]} ${KINDS[k][1]} only (${some.length})`) : null;
          })),
        h('details', { class: 'tt-more' }, h('summary', {}, 'Show the list'),
          list.map((m) => reviewItem(m.doc, [m.q], { [m.q.id]: m.given }, `${testInfo(m.doc.test).title} · missed ${m.times === 1 ? 'once' : `${m.times} times`}, last on ${dateText(m.day)}${m.today ? ' · right since, once more on a later day' : ''}`)))]
      : h('p', { class: 'muted' }, 'Nothing here yet. After a test, the questions you missed are listed here with the reason for the right answer.'));
}

function typePanel(kind) {
  const parts = partsOverall(timed(), tests, kind);
  const keys = Object.keys(PARTS[kind]).filter((p) => parts[p]);
  if (!keys.length) return null;
  const weak = keys.reduce((a, b) => (percent(parts[b]) < percent(parts[a]) ? b : a));
  return h('section', { class: 'panel' },
    h('h2', {}, `${KINDS[kind][0]} ${KINDS[kind][1]} by question type, all tests together`),
    bars(keys.map((p) => [sectionName(kind, p), parts[p]])),
    keys.length > 1 && percent(parts[weak]) < 80 ? h('p', { class: 'muted' }, `Weakest so far: ${PARTS[kind][weak].name.toLowerCase()}.`) : null);
}

function historyPanel() {
  const list = timed();
  if (!list.length) return null;
  return h('section', { class: 'panel' }, h('h2', {}, 'My tests'),
    h('ul', { class: 'tt-history' }, list.map((a) => {
      const test = testOf(a.test);
      const s = scoreOf(a, test);
      return h('li', {},
        h('span', { class: 'tt-what' }, h('b', {}, `${KINDS[test.kind][0]} ${test.title}`), h('span', { class: 'muted' }, `${sectionName(test.kind, a.section)} · ${dateText(a.day)} · ${formatTime(a.seconds)}`)),
        h('b', {}, `${s.right}/${s.total}`),
        h('button', { class: 'btn small', type: 'button', onclick: () => result(a) }, 'Open'),
        h('button', { class: 'icon-btn', type: 'button', title: 'Delete this test', 'aria-label': 'Delete this test', onclick: () => remove(a) }, '🗑'));
    })));
}
async function remove(a) {
  if (!(await confirmDialog({ title: 'Delete this test?', message: 'Its score and its mistakes are deleted. The questions stay.' }))) return;
  try {
    ({ attempts } = await api.tefTestDelete(a.id));
    overview();
  } catch (err) {
    toast(err.message, 'error');
  }
}

/** Rows of [name, { right, total }]. */
const bars = (rows) => h('div', { class: 'tt-bars' }, rows.map(([name, s]) => h('div', { class: 'tt-bar' },
  h('span', {}, name), h('span', { class: 'tt-num' }, `${s.right} of ${s.total}`), h('div', { class: `meter${percent(s) >= 80 ? ' full' : ''}` }, h('span', { style: `width:${percent(s)}%` })))));

// ---------- before a test ----------

async function intro(test, section) {
  const docs = docsOf(test, section);
  const n = questionsIn(docs).length;
  const run = savedRun();
  const lines = test.kind === 'listening'
    ? ['Each recording plays once and by itself. You read the question before, and have a few seconds to answer after.', 'There is no way back to a question.', 'Use headphones if you can.']
    : [`You have ${minutesOf(test, section)} minutes. The test ends by itself when the time is over.`, 'You can go back and change your answers.', 'Stuck? Guess and go on.'];
  const sound = test.kind === 'listening' ? h('button', { class: 'btn', type: 'button', onclick: () => {
    audio.src = '/audio/tef/sound-check.mp3';
    audio.play().catch((err) => err.name !== 'AbortError' && toast('The browser did not play the sound. Check that this page may play sound.', 'error'));
  } }, '🔊 Test the sound') : null;
  const go = await openModal((close) => h('div', { class: 'dialog-body tef-dialog' },
    h('header', { class: 'dialog-header' }, h('h2', {}, `${KINDS[test.kind][0]} ${test.title}`), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => close(false) }, '✕')),
    h('p', { class: 'muted' }, `${sectionName(test.kind, section)} · ${plural(n, 'question')} · about ${minutesOf(test, section)} minutes`),
    h('ul', { class: 'tef-how' }, lines.map((l) => h('li', {}, l))),
    run ? h('p', { class: 'warn-box' }, `This replaces the unfinished ${testOf(run.test).title}.`) : null,
    h('footer', { class: 'dialog-footer' }, sound, h('button', { class: 'btn primary', type: 'button', autofocus: true, onclick: () => close(true) }, '▶ Start'))));
  audio.pause();
  if (!go) return;
  play({ id: newId(), test: test.id, section, answers: {}, used: 0, left: test.kind === 'reading' ? readingSeconds(docs) : 0, at: 0, played: false });
}

// ---------- a question ----------

const bars4 = (years, values) => {
  const top = Math.max(...values, 1);
  return h('span', { class: 'tt-chart' }, values.map((v, i) => h('span', {}, h('i', { style: `height:${Math.round((v / top) * 70)}px` }), h('small', {}, years[i]))));
};
/** What stands in an answer: words, a picture or a small chart. `named`: say what a picture shows (only after the test). */
function optionBody(q, i, named = false) {
  if (q.charts) return h('span', { role: 'img', 'aria-label': q.charts.map((y, k) => `${y}: ${q.o[i][k]}`).join(', ') }, bars4(q.charts, q.o[i]));
  if (q.pictures) return [h('span', { class: 'tt-picture', role: 'img', 'aria-label': q.alt[i] }, q.o[i]), named ? h('span', { class: 'muted' }, q.alt[i]) : null];
  return h('span', {}, q.o[i]);
}
const isGrid = (q) => Boolean(q.charts || q.pictures);

/** A question to answer. onPick(place in q.o) */
function questionBox(q, given, onPick) {
  return h('fieldset', { class: 'tt-question', 'data-q': q.id },
    h('legend', {}, h('b', {}, `${q.n}. `), q.q),
    h('div', { class: `tt-options${isGrid(q) ? ' grid' : ''}` }, q.order.map((i, place) => h('label', { class: 'tt-option' },
      h('input', { type: 'radio', name: q.id, value: i, checked: given === i, onchange: () => onPick(i) }),
      h('b', {}, LETTERS[place]), optionBody(q, i)))));
}
const docText = (doc) => [
  doc.instruction ? h('p', { class: 'muted' }, doc.instruction) : null,
  doc.text ? h('div', { class: 'tt-text', lang: 'fr' }, doc.text.replace(/___\((\d)\)___/g, '……($1)……')) : null,
];

/** A question after the test: your answer, the right one and why. */
function reviewItem(doc, questions, answers, about) {
  return h('article', { class: 'tt-review' },
    h('p', { class: 'muted small' }, about),
    doc.title ? h('h3', {}, doc.title) : null,
    docText(doc),
    doc.audio ? h('audio', { controls: true, preload: 'none', src: doc.audio }) : null,
    doc.lines ? h('details', { class: 'tt-more' }, h('summary', {}, 'Read what was said'), h('div', { class: 'tt-lines', lang: 'fr' }, doc.lines.map(([who, text]) => h('p', {}, doc.lines.length > 1 ? h('b', {}, `${SPEAKERS[who]} : `) : null, text)))) : null,
    questions.map((q) => {
      const given = answers[q.id];
      const ok = given === q.right;
      return h('div', { class: 'tt-answer' },
        h('p', {}, h('b', {}, `${ok ? '✓' : '✗'} ${q.n}. `), q.q),
        h('ul', { class: `tt-options${isGrid(q) ? ' grid' : ''}` }, q.order.map((i, place) => h('li', { class: `tt-option${i === q.right ? ' right' : i === given ? ' wrong' : ''}` },
          h('b', {}, LETTERS[place]), optionBody(q, i, true), i === q.right ? h('span', { class: 'tt-tag' }, given === i ? '✓ your answer' : '✓ right') : i === given ? h('span', { class: 'tt-tag' }, 'your answer') : null))),
        given === null ? h('p', { class: 'muted' }, 'You left it empty.') : null,
        h('p', { class: 'tt-why' }, q.why));
    }));
}

// ---------- doing a test ----------

const keep = (run) => prefs.set(RUN, run);

function play(run) {
  const test = testOf(run.test);
  (test.kind === 'reading' ? playReading : playListening)(run, test, docsOf(test, run.section));
}

/** Calls tick(seconds passed) four times a second. A computer that slept does not lose you time. */
function clock(tick) {
  let last = Date.now();
  const timer = setInterval(() => {
    const now = Date.now();
    const passed = (now - last) / 1000;
    last = now;
    if (passed < 90) tick(passed);
  }, 250);
  return () => clearInterval(timer);
}

function head(run, test, extra) {
  const leave = async () => {
    const choice = await openModal((close) => h('div', { class: 'dialog-body' },
      h('header', { class: 'dialog-header' }, h('h2', {}, 'Stop the test?')),
      h('p', {}, 'Stop for now, and it waits on this page in this browser. Or finish: questions without an answer count as wrong.'),
      h('footer', { class: 'dialog-footer' },
        h('button', { class: 'btn', type: 'button', onclick: () => close(null) }, 'Go on'),
        h('button', { class: 'btn', type: 'button', onclick: () => close('stop') }, 'Stop for now'),
        h('button', { class: 'btn primary', type: 'button', onclick: () => close('finish') }, 'Finish'))));
    if (choice === 'stop') overview();
    if (choice === 'finish') finish(run);
  };
  return h('div', { class: 'tt-head' },
    h('b', {}, `${test.title} · ${sectionName(test.kind, run.section)}`),
    extra,
    h('button', { class: 'btn small', type: 'button', onclick: leave }, 'Stop…'));
}

let finishing = null;
async function finish(run) {
  if (finishing === run.id) return;
  finishing = run.id;
  const attempt = { id: run.id, test: run.test, section: run.section, day: today(), at: new Date().toISOString(), seconds: Math.round(run.used), answers: { ...run.answers } };
  if (!Object.keys(attempt.answers).length) {
    prefs.set(RUN, null);
    return overview();
  }
  stop?.();
  stop = null;
  prefs.set(RUN, null);
  const mine = ticket;
  await save(attempt);
  if (mine === ticket) result(attempt);
}

/** Reading: any order, one clock for all. run.at is the text on screen. */
function playReading(run, test, docs) {
  const all = questionsIn(docs);
  const time = h('span', { class: 'tt-clock', role: 'timer' });
  const map = h('nav', { class: 'tt-map', 'aria-label': 'Questions' });
  const body = h('div', { class: 'tt-doc' });
  const foot = h('div', { class: 'controls' });

  const drawTime = () => {
    time.textContent = `⏱ ${formatTime(Math.ceil(run.left))}`;
    time.classList.toggle('low', run.left <= 300);
  };
  const drawMap = () => map.replaceChildren(...docs.flatMap((d, i) => d.questions.map((q) => {
    const answered = Number.isInteger(run.answers[q.id]);
    return h('button', { type: 'button', class: `tt-dot${answered ? ' answered' : ''}`, 'aria-current': i === run.at ? 'true' : null, 'aria-label': `Question ${q.n}${answered ? ', answered' : ''}`, onclick: () => go(i) }, String(q.n));
  })));
  function go(i) {
    run.at = i;
    const doc = docs[i];
    for (const q of doc.questions) if (!(q.id in run.answers)) run.answers[q.id] = null; // seen
    keep(run);
    body.replaceChildren(
      h('p', { class: 'muted' }, sectionName('reading', doc.part)),
      h('h2', {}, doc.title || ''),
      ...docText(doc).filter(Boolean),
      ...doc.questions.map((q) => questionBox(q, run.answers[q.id], (pick) => {
        run.answers[q.id] = pick;
        keep(run);
        drawMap();
      })));
    foot.replaceChildren(
      h('button', { class: 'btn', type: 'button', disabled: i === 0, onclick: () => turn(-1) }, '‹ Back'),
      h('button', { class: `btn${i < docs.length - 1 ? ' primary' : ''}`, type: 'button', disabled: i === docs.length - 1, onclick: () => turn(1) }, 'Next ›'),
      h('span', { class: 'spacer' }),
      h('button', { class: `btn${i === docs.length - 1 ? ' primary' : ''}`, type: 'button', onclick: () => end() }, '✓ Finish'));
    drawMap();
  }
  function turn(by) {
    go(run.at + by);
    window.scrollTo(0, 0);
  }
  async function end() {
    const empty = all.filter((q) => !Number.isInteger(run.answers[q.id])).length;
    if (empty && !(await confirmDialog({ title: `${plural(empty, 'question')} without an answer`, message: 'A wrong answer costs nothing: guess before you finish.', confirm: 'Finish anyway', danger: false }))) return;
    finish(run);
  }

  show(head(run, test, time), map, body, foot);
  run.at = Math.min(run.at, docs.length - 1);
  go(run.at);
  drawTime();
  let sinceKept = 0;
  const end4 = clock((passed) => {
    run.left -= passed;
    run.used += passed;
    sinceKept += passed;
    if (sinceKept > 5) { keep(run); sinceKept = 0; }
    if (run.left > 0) return drawTime();
    run.left = 0;
    for (const q of all) if (!(q.id in run.answers)) run.answers[q.id] = null; // the time was too short for them
    document.getElementById('modal').close();
    toast('The time is over.', 'warn');
    finish(run);
  });
  stop = () => {
    end4();
    if (finishing !== run.id) keep(run);
  };
}

/** Listening: one recording after the other: read, listen once, answer. run.at is the recording, run.played: it was heard. */
function playListening(run, test, docs) {
  const body = h('div', { class: 'tt-doc' });
  const state = h('p', { class: 'tt-state', role: 'status' });
  const meter = h('div', { class: 'meter' }, h('span', {}));
  const foot = h('div', { class: 'controls' });
  const count = h('span', { class: 'muted' });
  let phase = ''; // 'read', 'play', 'answer', or 'stuck': the browser or the network did not play it
  let left = 0;
  let whole = 1;

  const doc = () => docs[run.at];
  const drawPhase = () => {
    const s = Math.max(0, Math.ceil(left));
    state.textContent = { read: `Read the question. The recording starts in ${s} s.`, play: '🔊 Listen. It plays once.', answer: `Choose your answer. The next one comes in ${s} s.`, stuck: 'The recording does not play.' }[phase];
    const share = phase === 'play' ? (audio.duration ? audio.currentTime / audio.duration : 0) : phase === 'stuck' ? 0 : 1 - left / whole;
    meter.firstChild.style.width = `${Math.round(Math.min(1, Math.max(0, share)) * 100)}%`;
  };
  const button = (text, onclick, primary = true) => h('button', { class: `btn${primary ? ' primary' : ''}`, type: 'button', onclick }, text);
  const enter = (name, seconds = 0) => {
    phase = name;
    left = seconds;
    whole = seconds || 1;
    foot.replaceChildren(...(name === 'read' ? [button('▶ Play now', () => sound(), false)]
      : name === 'answer' ? [button(run.at === docs.length - 1 ? '✓ Finish' : 'Next ›', () => next())]
        : name === 'stuck' ? [button('▶ Try again', () => sound()), button('Skip it', () => { run.played = true; next(); }, false)] : []));
    drawPhase();
  };
  function open() {
    const d = doc();
    for (const q of d.questions) if (!(q.id in run.answers)) run.answers[q.id] = null; // seen
    keep(run);
    count.textContent = `Question ${d.questions.map((q) => q.n).join(' and ')} · ${run.at + 1} of ${docs.length} recordings`;
    body.replaceChildren(
      h('p', { class: 'muted' }, sectionName('listening', d.part)),
      d.title ? h('h2', {}, d.title) : '',
      ...d.questions.map((q) => questionBox(q, run.answers[q.id], (pick) => { run.answers[q.id] = pick; keep(run); })));
    window.scrollTo(0, 0);
    audio.src = d.audio; // loads while you read
    if (run.played) enter('answer', PARTS.listening[d.part].answer);
    else enter('read', before(d));
  }
  async function sound() {
    enter('play');
    if (audio.error) audio.load();
    try {
      await audio.play();
    } catch (err) {
      if (phase === 'play' && err.name !== 'AbortError') enter('stuck');
    }
  }
  function next() {
    if (run.at >= docs.length - 1) return finish(run);
    run.at += 1;
    run.played = false;
    open();
  }
  audio.onended = () => {
    if (phase !== 'play') return;
    run.played = true;
    keep(run);
    enter('answer', PARTS.listening[doc().part].answer);
  };
  audio.onerror = () => phase === 'play' && enter('stuck');

  show(head(run, test, count), state, meter, body, foot);
  run.at = Math.min(run.at, docs.length - 1);
  const end = clock((passed) => {
    run.used += passed;
    if (phase === 'play') return drawPhase();
    if (phase === 'stuck') return;
    left -= passed;
    // The question "Stop the test?" holds the clock between two recordings.
    if (document.querySelector('dialog[open]')) left += passed;
    if (left > 0) return drawPhase();
    if (phase === 'read') sound();
    else next();
  });
  stop = () => {
    end();
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    if (finishing === run.id) return;
    keep(run);
  };
  open();
}

// ---------- the result ----------

function result(attempt) {
  const test = testOf(attempt.test);
  const docs = docsOf(test, attempt.section);
  const s = scoreOf(attempt, test);
  const list = h('div', {});
  const isWrong = (q) => attempt.answers[q.id] !== q.right;
  const draw = (all) => {
    const shown = docs.map((d) => [d, d.questions.filter((q) => all || isWrong(q))]).filter(([, qs]) => qs.length);
    list.replaceChildren(...(shown.length ? shown.map(([d, qs]) => reviewItem(d, qs, Object.fromEntries(qs.map((q) => [q.id, attempt.answers[q.id] ?? null])), sectionName(test.kind, d.part))) : [h('p', {}, 'Nothing wrong in this test. 🎉')]));
  };
  const which = h('label', { class: 'switch' }, h('input', { type: 'checkbox', onchange: (e) => draw(e.target.checked) }), 'Show the right ones too');
  draw(false);
  // 25 of 40 is the aim of the plan's mock exam (tef-plan.js).
  const aim = attempt.section === 'full' ? `Your plan aims at 25 of 40 in the mock exam at the end of April. ${s.right >= 25 ? 'You are there.' : ''}` : '';
  show(
    h('div', { class: 'page-header' }, h('h1', {}, `${KINDS[test.kind][0]} ${test.title}: ${s.right} of ${s.total}`),
      h('button', { class: 'btn', type: 'button', onclick: () => { overview(); window.scrollTo(0, 0); } }, '‹ All tests'),
      h('p', { class: 'sub' }, `${sectionName(test.kind, attempt.section)} · ${dateText(attempt.day)} · ${formatTime(attempt.seconds)}`)),
    h('section', { class: 'panel' }, h('h2', {}, 'By question type'), bars(Object.entries(s.parts).map(([p, x]) => [sectionName(test.kind, p), x])),
      h('h2', { class: 'tt-second' }, 'By what was asked'), bars(Object.keys(SKILLS).filter((k) => s.skills[k]).map((k) => [SKILLS[k], s.skills[k]])),
      h('p', { class: 'muted' }, aim, ' This is practice: only the real exam gives a CLB level.')),
    h('section', { class: 'panel' }, h('div', { class: 'tef-head' }, h('h2', {}, 'Answers'), which), list),
  );
  window.scrollTo(0, 0);
}

// ---------- practising mistakes ----------

/** One question after the other, without a clock; the reason comes after each answer. */
function practise(items) {
  const answers = {};
  let used = 0;
  let at = 0;
  const body = h('div', { class: 'tt-doc' });
  const foot = h('div', { class: 'controls' });
  const count = h('span', { class: 'muted' });
  let saved = false;
  /** What was answered counts, also when you stop early. */
  const store = () => {
    if (saved || !Object.keys(answers).length) return null;
    saved = true;
    return save({ id: newId(), test: '', section: 'mistakes', day: today(), at: new Date().toISOString(), seconds: Math.round(used), answers });
  };
  const end = async () => {
    const mine = ticket;
    const right = items.filter((m) => answers[m.q.id] === m.q.right).length;
    const n = Object.keys(answers).length;
    await store();
    if (mine !== ticket) return;
    if (n) toast(`${right} of ${n} right. Those leave the list if you missed them on an earlier day.`);
    overview();
  };
  function ask() {
    const { q, doc } = items[at];
    let pick = null;
    const check = h('button', { class: 'btn primary', type: 'button', disabled: true, onclick: () => answer() }, 'Check');
    count.textContent = `${at + 1} of ${items.length}`;
    body.replaceChildren(
      h('p', { class: 'muted' }, `${testInfo(doc.test).title} · ${sectionName(doc.kind, doc.part)}`),
      doc.title ? h('h2', {}, doc.title) : '',
      ...docText(doc).filter(Boolean),
      doc.audio ? h('audio', { controls: true, preload: 'auto', src: doc.audio }) : '',
      questionBox(q, null, (i) => { pick = i; check.disabled = false; }));
    foot.replaceChildren(check);
    function answer() {
      answers[q.id] = pick;
      body.replaceChildren(reviewItem(doc, [q], { [q.id]: pick }, pick === q.right ? '✓ Right' : '✗ Not right: it stays on the list'));
      foot.replaceChildren(h('button', { class: 'btn primary', type: 'button', autofocus: true, onclick: () => { at += 1; if (at < items.length) ask(); else end(); } }, at < items.length - 1 ? 'Next ›' : '✓ Finish'));
      foot.firstChild.focus({ preventScroll: true });
    }
    window.scrollTo(0, 0);
  }
  show(h('div', { class: 'tt-head' }, h('b', {}, '🔍 My mistakes'), count, h('button', { class: 'btn small', type: 'button', onclick: () => end() }, 'Stop')), body, foot);
  const endClock = clock((passed) => { used += passed; });
  stop = () => {
    endClock();
    store();
  };
  ask();
}

window.addEventListener('pagehide', () => leaveTefTests());
// The browser may bring the page back as it was, with its clock stopped.
window.addEventListener('pageshow', (e) => e.persisted && location.hash === '#/tef-tests' && host && renderTefTests(host));
