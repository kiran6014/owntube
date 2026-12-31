// TEF mode (parent only): the page with today's tasks, the week and the plan
// (#/tef), and the bar that leads through a task step by step on every page.
// Each step opens the right tool with the right settings and says what to do,
// until you tick "Don't show this again". What the plan says is in tef-plan.js,
// what you did is kept by the server (lib/tef.js).
import { api } from './api.js';
import { state, videoById, playlistById, listLabel } from './state.js';
import { h, toast, openModal, confirmDialog, formDialog, prefs } from './ui.js';
import { today } from './tracking.js';
import { historyOf } from './test-core.js';
import { setGuidedTest, GUIDED } from './test.js';
import { HOW, PRESETS, TASKS, TEST_OF, WEEKS, addDays, forecast, lessonTitle, lessonsOf, loopVideos, mondayOf, nextLevel, nextLesson, planOf, stepsFor, tasksFor, weekOf } from './tef-plan.js';
import { goalsOf, stopAt } from './tef-course.js';

const PAGE = '#/tef';
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const dateText = (day, options = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', options);
const shortDate = (day) => dateText(day, { day: 'numeric', month: 'short' });
const minutesOf = (t) => Math.round(t.seconds / 60);
const nameOf = (t) => t.title || TASKS[t.type][1];
const iconOf = (t) => TASKS[t.type][0];
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

let data = null; // the plan as the server last sent it
let app = { watching: () => null, showTest() {} }; // from app.js
let run = null; // the task being done: { date, id, loop (the one played last), paused, over (this step is finished), seconds (not sent yet) }
let shownDay = null; // the day open on the page, when it is not today
let page = null; // the element the page is drawn in, while it is open
const drafts = new Map(); // "date/task" -> text typed, not saved yet

export const tefOn = () => Boolean(state.tefOn);
/** Is the clock of a task running? Its time is counted there already. */
export const tefRunning = () => Boolean(run && !run.paused);

// ---------- talking to the server, one call after another ----------
let queue = Promise.resolve();
function call(fn) {
  const answer = queue.then(async () => {
    data = await fn();
    state.tefOn = data.on;
    return data;
  });
  queue = answer.catch(() => {});
  return answer;
}
const load = () => call(() => api.tef(today()));
/** Runs an action of the page: draws again, or says what went wrong. */
async function act(fn) {
  try {
    await fn();
    draw();
    return true;
  } catch (err) {
    toast(err.message, 'error');
    return false;
  }
}
const change = (body) => call(() => api.tefChange(today(), body));
const patch = (date, id, body, options) => call(() => api.tefTask(today(), date, id, body, options));
const taskOf = (date, id) => data?.days[date]?.find((t) => t.id === id) || null;
const current = () => run && taskOf(run.date, run.id);
const stepNow = () => current()?.steps[current().step] || null;
/** Names the step going on: `data` is new after every call, so its objects cannot be compared. */
const place = () => (current() ? `${run.date}/${run.id}/${current().step}` : '');
const course = () => playlistById(data.courseId);
const ownVideos = () => [...state.videos, ...state.files];

// ---------- doing a task ----------

async function startTask(date, id) {
  if (run && (run.date !== date || run.id !== id)) await stopTask({ quiet: true });
  let t = taskOf(date, id);
  if (!t) return;
  const again = !t.steps.length || t.status === 'done' || t.status === 'skipped' || !stillThere(t);
  if (again) {
    const { results } = await api.testResults();
    const steps = stepsFor(t, {
      day: date, week: weekOf(data.start, date, data.repeats), videos: ownVideos(), course: course(), lessons: data.lessons, half: data.half, learnt: data.learnt, videoId: data.videoId,
      tested: historyOf(results), fr: historyOf(results, 'fr'), gap: historyOf(results, 'gap'),
    });
    await patch(date, id, { status: 'doing', steps, step: 0 });
  } else await patch(date, id, { status: 'doing' });
  t = taskOf(date, id);
  run = { date, id, paused: false, over: false, seconds: 0 };
  remember();
  await beginStep();
}
/** Its videos were not deleted since it was started. */
const stillThere = (t) => t.steps.every((s) => !s.videoId || videoById(s.videoId));

/** Shows what to do (unless hidden), then opens the tool of the step. */
async function beginStep({ silent = false } = {}) {
  const step = stepNow();
  if (!step) return;
  run.over = false;
  run.paused = false;
  drawBar();
  const onPage = !PRESETS[step.key] && !TEST_OF[step.key] && !toolOf(step);
  if (onPage) {
    shownDay = null;
    goTo(PAGE);
    return draw();
  }
  if (!silent && !data.hidden.includes(step.key)) {
    app.watching()?.guideBy?.(null); // the step before must not play on under the instructions
    run.paused = true;
    const here = place();
    const go = await instructions(step, { start: true });
    if (place() !== here) return;
    if (!go) return drawBar();
    run.paused = false;
  }
  openTool();
  drawBar();
}

/** The page a step opens, for steps that only open one. */
function toolOf(step) {
  if (['course.watch', 'course.first', 'course.rest', 'course.homework', 'course.exam'].includes(step.key)) return `#/watch/${step.videoId}${data.courseId ? `?list=${data.courseId}` : ''}`;
  return HOW[step.key].page || '';
}
function goTo(hash) {
  if (location.hash === hash) return false;
  location.hash = hash;
  return true;
}
function openTool() {
  const step = stepNow();
  if (TEST_OF[step.key]) {
    const here = place();
    const n = setGuidedTest({ mode: TEST_OF[step.key], keys: step.keys, onDone: () => place() === here && stepOver() });
    if (!n) {
      toast('These loops were deleted, have no text, or their video is not marked 🎓. On to the next step.', 'warn');
      return nextStep();
    }
    if (!goTo(`#/test/${GUIDED}`)) app.showTest();
  } else if (PRESETS[step.key]) {
    // A video that opens asks guideFor() when its player is ready; one that is open already is told here.
    if (!goTo(`#/watch/${step.videoId}`)) app.watching()?.guideBy?.(guideFor(step.videoId));
  } else goTo(toolOf(step) || PAGE);
}

/** What the player has to do for the step going on, if it is about this video (watch.js, guideBy()). */
export function guideFor(videoId) {
  const step = run && !run.paused ? stepNow() : null;
  if (!step || step.videoId !== videoId || !PRESETS[step.key]) return null;
  const here = place();
  return { ...PRESETS[step.key], loops: step.loops || [], from: run.loop, onLoop: (id) => { if (place() === here) { run.loop = id; remember(); } }, onEnd: () => place() === here && stepOver() };
}

function stepOver() {
  run.over = true;
  drawBar();
}

async function nextStep() {
  const t = current();
  const step = stepNow();
  if (!t || run.busy) return;
  run.busy = true;
  try {
    if (step.key === 'loops.produce') {
      const video = videoById(step.videoId);
      await call(() => api.tefLearnt(today(), { keys: step.loops.map((l) => `${step.videoId}/${l}`) }));
      if (video && !video.testEligible) {
        await api.setTestEligible(video.id, true);
        video.testEligible = new Date().toISOString();
        toast(`🎓 “${video.title}” is on the Test page now.`);
      }
    }
    if (t.step >= t.steps.length - 1) return await finishTask();
    await flush();
    await patch(run.date, run.id, { step: t.step + 1 });
    run.loop = null;
  } catch (err) {
    return toast(err.message, 'error');
  } finally {
    if (run) run.busy = false;
  }
  await beginStep();
}
async function stepBack() {
  const t = current();
  if (!t?.step) return;
  await act(() => patch(run.date, run.id, { step: t.step - 1 }));
  run.loop = null;
  await beginStep({ silent: true });
}

/** `lesson` false: the lesson of this task goes on tomorrow. */
async function finishTask({ lesson = true } = {}) {
  const t = current();
  const { date, id } = run;
  const step = stepNow();
  await flush();
  await saveDraft(date, id);
  if (lesson && step?.key === 'course.recall') await call(() => api.tefLearnt(today(), { lesson: step.lesson }));
  if (step?.key === 'course.first') await call(() => api.tefLearnt(today(), { half: step.lesson }));
  await patch(date, id, { status: 'done' });
  closeRun();
  toast(`✓ Done: ${nameOf(t)}`);
  shownDay = null;
  goTo(PAGE);
  draw();
  window.scrollTo(0, 0);
}
/** Stops for now; the task keeps its step and its minutes. */
async function stopTask({ quiet = false } = {}) {
  await flush();
  closeRun();
  if (!quiet) goTo(PAGE);
  draw();
}
function closeRun() {
  run = null;
  remember();
  app.watching()?.guideBy?.(null);
  drawBar();
}
function remember() {
  prefs.set('tefRun', run ? { date: run.date, id: run.id, loop: run.loop } : null);
}

// ---------- the clock ----------
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  const passed = (now - lastTick) / 1000;
  lastTick = now;
  const t = current();
  if (!t || run.paused || passed > 90) return; // over 90 s: the computer slept
  run.seconds += passed;
  const all = t.seconds + run.seconds;
  if (run.seconds >= 30) flush().catch(() => {});
  if (all > t.minutes * 120 + 600) {
    // Twice the planned time and more: probably forgotten.
    run.paused = true;
    toast(`The clock of “${nameOf(t)}” is paused: it ran for twice the planned time.`, 'warn', 8000);
    drawBar();
  } else drawClock();
}, 1000);
/** Sends the seconds that are not saved yet. */
async function flush({ keepalive = false } = {}) {
  if (!run || run.seconds < 1) return;
  const mine = run;
  const seconds = Math.min(600, Math.round(mine.seconds));
  mine.seconds = 0;
  try {
    await patch(mine.date, mine.id, { addSeconds: seconds }, { keepalive });
  } catch (err) {
    mine.seconds += seconds; // next time
    throw err;
  }
}
window.addEventListener('pagehide', () => {
  if (run && run.seconds >= 1) {
    api.tefTask(today(), run.date, run.id, { addSeconds: Math.min(600, Math.round(run.seconds)) }, { keepalive: true }).catch(() => {});
    run.seconds = 0;
  }
  for (const [key, text] of drafts) api.tefTask(today(), ...key.split('/'), { text }, { keepalive: true }).catch(() => {});
});

// ---------- instructions ----------

const howList = (key) => h('ul', { class: 'tef-how' }, HOW[key].how.map((line) => h('li', {}, line)));
const linksOf = (key) => (HOW[key].links || []).map(([name, url]) => (url.startsWith('#') ? h('a', { class: 'btn small', href: url }, name) : h('a', { class: 'btn small', href: url, target: '_blank', rel: 'noopener noreferrer' }, `${name} ↗`)));
/** "Don't show this again", saved at once. */
function hideBox(key) {
  return h('label', { class: 'switch' }, h('input', {
    type: 'checkbox', checked: data.hidden.includes(key),
    onchange: (e) => change(e.target.checked ? { hide: key } : { show: key }).catch((err) => toast(err.message, 'error')),
  }), 'Don’t show this again');
}
/** The minute at which a long lesson is cut in two. */
function minuteOf(step) {
  if (step.key !== 'course.first' && step.key !== 'course.rest') return '';
  const stop = stopAt({ main: videoById(step.videoId) });
  return step.key === 'course.first' ? `up to minute ${stop}` : `from minute ${stop}`;
}
/** Where the step is: "Step 3 of 5 · Une belle journée · 20 loops". */
function whereText(t, step) {
  const n = step.keys?.length || step.loops?.length;
  return [`Step ${t.step + 1} of ${t.steps.length}`, step.videoId ? videoById(step.videoId)?.title : '', minuteOf(step), n ? `${n} loop${n === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
}
/** The instructions of a step in a dialog. Resolves to true when Start is pressed. */
function instructions(step, { start = false } = {}) {
  const t = current();
  return openModal((close) =>
    h('div', { class: 'dialog-body tef-dialog' },
      h('header', { class: 'dialog-header' }, h('h2', {}, `${iconOf(t)} ${HOW[step.key].title}`), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => close(false) }, '✕')),
      h('p', { class: 'muted' }, whereText(t, step)),
      howList(step.key),
      hideBox(step.key),
      h('footer', { class: 'dialog-footer' },
        // On a phone the bar has no room for these two.
        start ? '' : h('span', { class: 'tef-more-steps' },
          t.step ? h('button', { class: 'btn', type: 'button', onclick: () => { close(false); stepBack(); } }, '‹ Step before') : '',
          h('button', { class: 'btn', type: 'button', onclick: () => { close(false); beginStep({ silent: true }); } }, '↺ Open again')),
        h('button', { class: 'btn primary', type: 'button', autofocus: true, onclick: () => close(true) }, start ? '▶ Start' : 'OK'))));
}

// ---------- the bar at the bottom ----------

const bar = h('section', { class: 'tef-bar', hidden: true, 'aria-label': 'TEF task' });
document.body.append(bar);
const clockText = h('span', { class: 'tef-clock' });
let small = Boolean(prefs.get('tefBarSmall', false)); // only the timer chip in the corner

/** The whole bar, or only the chip; kept for the next task and the next visit. */
function shrinkBar(on) {
  small = on;
  prefs.set('tefBarSmall', on);
  drawBar();
  bar.querySelector(on ? '.tef-chip' : '.tef-shrink')?.focus();
}

function drawClock() {
  const t = current();
  if (!t) return;
  const seconds = t.seconds + run.seconds;
  clockText.replaceChildren(clock(seconds), small ? '' : h('span', { class: 'tef-wide' }, ` / ${t.minutes} min`));
  clockText.classList.toggle('over', seconds >= t.minutes * 60);
  clockText.title = seconds >= t.minutes * 60 ? 'The planned time is over: finish, or go on if you like.' : 'Time on this task, and the time planned for it';
}
function drawBar() {
  const t = current();
  const step = stepNow();
  bar.hidden = !t || !step;
  const root = document.documentElement;
  if (bar.hidden) return root.removeAttribute('data-tef-bar');
  root.setAttribute('data-tef-bar', small ? 'small' : 'line');
  drawClock();
  const last = t.step >= t.steps.length - 1;
  const icon = (sign, title, onclick, props = {}) => h('button', { class: 'btn small icon', type: 'button', title, 'aria-label': title, onclick, ...props }, sign);
  const wide = (text) => h('span', { class: 'tef-wide' }, text); // not on a phone
  const player = PRESETS[step.key];
  bar.classList.toggle('paused', run.paused);
  bar.classList.toggle('small', small);
  if (small) {
    const title = `${HOW[step.key].title}${run.over ? ', this step is finished' : run.paused ? ', paused' : ''}. Show the task bar`;
    return bar.replaceChildren(h('button', { class: `tef-chip${run.over ? ' over' : ''}`, type: 'button', title, 'aria-label': title, onclick: () => shrinkBar(false) },
      h('span', { 'aria-hidden': 'true' }, run.over ? '✓' : run.paused ? '⏸' : iconOf(t)), clockText));
  }
  bar.replaceChildren(
    h('a', { class: 'tef-now', href: PAGE, title: whereText(t, step) },
      h('b', {}, `${iconOf(t)} ${HOW[step.key].title}`),
      h('span', { class: 'muted' }, run.over ? '✓ This step is finished' : run.paused ? 'Paused' : [`Step ${t.step + 1} of ${t.steps.length}`, minuteOf(step) || nameOf(t)].join(' · '))),
    clockText,
    icon(run.paused ? '▶' : '⏸', run.paused ? 'Go on with this step' : 'Pause the clock', () => pause()),
    icon('?', 'What to do in this step', () => instructions(step)),
    icon('↺', 'Open this step again', () => beginStep({ silent: true }), { class: 'btn small icon tef-wide' }),
    t.step ? icon('‹', 'Step before', () => stepBack(), { class: 'btn small icon tef-wide' }) : '',
    player?.then === 'stop' ? h('button', { class: `btn small${run.over ? '' : ' primary'}`, type: 'button', onclick: () => app.watching()?.stepLoop?.(1) }, 'Next loop') : '',
    h('button', { class: `btn small${run.over || player?.then !== 'stop' ? ' primary' : ''} tef-next`, type: 'button', onclick: () => nextStep() }, ...(last ? ['✓ Finish', wide(' task')] : ['Next', wide(' step'), ' →'])),
    icon('▾', 'Shrink to a small timer in the corner', () => shrinkBar(true), { class: 'btn small icon tef-shrink' }),
    icon('✕', 'Stop for now. The task keeps its place.', () => stopTask()));
}
function pause() {
  run.paused = !run.paused;
  const ctl = app.watching();
  if (run.paused) {
    flush().catch(() => {});
    if (ctl?.isGuided?.()) ctl.hold();
  } else if (ctl?.isGuided?.() && !ctl.isBackground()) ctl.resume();
  else openTool();
  drawBar();
}

// ---------- the page ----------

/** #/tef */
export async function renderTef(view) {
  page = h('div', { class: 'tef' });
  view.replaceChildren(page);
  if (data) draw();
  else page.append(h('p', { class: 'muted' }, 'Loading…'));
  const mine = page;
  try {
    await load();
  } catch (err) {
    if (page === mine) page.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Could not load the plan'), h('p', {}, err.message)));
    return;
  }
  if (page === mine) draw();
}

function draw() {
  if (!page?.isConnected || !data) return;
  // What you are typing stays: the page is drawn again when you leave the box.
  if (page.contains(document.activeElement) && document.activeElement.matches('textarea')) return;
  if (!data.on) return page.replaceChildren(...intro());
  const day = data.day;
  const tasks = data.days[day] || [];
  const n = data.week;
  page.replaceChildren(
    h('div', { class: 'page-header' },
      h('h1', {}, `Today, ${dateText(day)}`),
      h('button', { class: 'btn small', type: 'button', onclick: () => leave() }, 'Leave TEF mode'),
      h('p', { class: 'sub' }, n ? `Week ${n} of ${WEEKS} · ${planOf(n, data.days[data.day]?.some((t) => t.type === 'course')).output}` : `First day. Week 1 starts on ${dateText(data.weekOne)}.`)),
    run && run.date === day && isPageStep() ? stepCard() : nextCard(tasks),
    dayPanel(day),
    weekPanel(),
    progressPanel(),
    planPanel(),
    choicesPanel(),
  );
}
const isPageStep = () => {
  const step = stepNow();
  return step && !PRESETS[step.key] && !TEST_OF[step.key] && !toolOf(step);
};

function intro() {
  const begun = Boolean(data.start);
  return [
    h('div', { class: 'page-header' }, h('h1', {}, 'TEF mode'), h('p', { class: 'sub' }, 'Your study plan for TEF Canada, CLB 7, one task at a time.')),
    h('section', { class: 'panel tef-card' },
      h('h2', {}, begun ? 'Go on with your plan' : 'Start today'),
      h('p', {}, 'Every day has its tasks, in order. Press Start and Owntube opens the right tool with the right settings, tells you what to do, and keeps the time. All pages of Owntube stay as they are.'),
      h('div', { class: 'controls' }, h('button', { class: 'btn primary', type: 'button', onclick: () => act(() => change({ on: true })) }, '▶ Start TEF mode'))),
    begun ? progressPanel() : '',
  ];
}
async function leave() {
  if (run) await stopTask({ quiet: true });
  await act(() => change({ on: false }));
}

/** The next task, large. */
function nextCard(tasks) {
  const t = run ? current() : tasks.find((x) => x.status === 'doing') || tasks.find((x) => x.status === 'todo');
  if (!t) {
    const done = tasks.filter((x) => x.status === 'done').reduce((s, x) => s + minutesOf(x), 0);
    return h('section', { class: 'panel tef-card' }, h('h2', {}, 'Finished for today 🎉'), h('p', {}, `${done} minutes of study. Tomorrow’s plan is in the week below.`));
  }
  const doing = t.status === 'doing';
  return h('section', { class: 'panel tef-card' },
    h('p', { class: 'muted' }, run ? 'Going on now' : doing ? 'Started, not finished' : 'Next'),
    h('h2', {}, `${iconOf(t)} ${nameOf(t)}`),
    t.about ? h('p', {}, t.about) : null,
    h('div', { class: 'controls' },
      h('button', { class: 'btn primary tef-start', type: 'button', onclick: () => (run ? beginStep({ silent: true }) : go(t)) }, run ? '↺ Open this step' : doing ? '▶ Go on' : '▶ Start'),
      h('span', { class: 'muted' }, `${t.minutes} min${t.seconds ? ` · ${minutesOf(t)} done` : ''}`)));
}
const go = (t, date = data.day) => startTask(date, t.id).catch((err) => toast(err.message, 'error'));

/** A step without a tool of its own: its instructions, and a box for what you write. */
function stepCard() {
  const t = current();
  const step = stepNow();
  const how = HOW[step.key];
  const hidden = data.hidden.includes(step.key);
  const lesson = step.lesson && lessonsOf(ownVideos(), course()).find((l) => l.id === step.lesson);
  const goals = lesson && step.key === 'course.goals' ? goalsOf(lesson) : null;
  const last = t.step >= t.steps.length - 1;
  return h('section', { class: 'panel tef-card' },
    h('p', { class: 'muted' }, `${nameOf(t)} · step ${t.step + 1} of ${t.steps.length} · ${t.minutes} min`),
    h('h2', {}, `${iconOf(t)} ${how.title}`),
    t.about ? h('p', { class: 'tef-about' }, t.about) : null,
    goals ? [h('ul', { class: 'tef-goals' }, goals.points.map((p) => h('li', {}, p))),
      lesson.exam ? null : h('p', { class: 'muted small' }, `${goals.known ? 'Written from the title of the lesson.' : 'General points: nothing is written for this lesson yet.'} If the teacher names other points at the start, follow the teacher.`)] : null,
    hidden ? h('button', { class: 'btn small', type: 'button', onclick: () => act(() => change({ show: step.key })) }, '? Show the instructions') : [howList(step.key), hideBox(step.key)],
    linksOf(step.key).length ? h('div', { class: 'controls' }, linksOf(step.key)) : null,
    how.write ? textBox(run.date, t) : null,
    h('div', { class: 'controls' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => nextStep() }, !last ? 'Next step →' : step.key === 'course.recall' ? '✓ I finished this lesson' : '✓ Finish task'),
      step.key === 'course.recall' ? h('button', { class: 'btn', type: 'button', onclick: () => finishTask({ lesson: false }).catch((err) => toast(err.message, 'error')) }, 'Go on with it tomorrow') : null));
}

function textBox(date, t) {
  const key = `${date}/${t.id}`;
  const count = h('span', { class: 'muted small' });
  let timer = null;
  const area = h('textarea', { rows: 6, spellcheck: 'false', maxlength: 10000, 'aria-label': 'Your text', placeholder: 'Écrivez ici…' }, drafts.get(key) ?? t.text);
  const show = () => {
    const words = (area.value.match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu) || []).length;
    count.textContent = `${words} word${words === 1 ? '' : 's'} · saved with this day`;
  };
  area.addEventListener('input', () => {
    drafts.set(key, area.value);
    show();
    clearTimeout(timer);
    timer = setTimeout(() => saveDraft(date, t.id).catch((err) => toast(err.message, 'error')), 1500);
  });
  show();
  return h('label', { class: 'field' }, h('span', {}, 'Your text'), area, count);
}
async function saveDraft(date, id) {
  const key = `${date}/${id}`;
  if (!drafts.has(key)) return;
  const text = drafts.get(key);
  await patch(date, id, { text });
  if (drafts.get(key) === text) drafts.delete(key);
}

const sums = (tasks) => ({ planned: tasks.filter((t) => t.status !== 'skipped').reduce((s, t) => s + t.minutes, 0), done: tasks.reduce((s, t) => s + minutesOf(t), 0), finished: tasks.filter((t) => t.status === 'done').length });

/** The tasks of today, or of the day you picked in the week. */
function dayPanel(day) {
  const shown = shownDay || day;
  const record = data.days[shown];
  const tasks = record || (shown > day ? plannedFor(shown) : []);
  const live = shown === day;
  const { planned, done, finished } = sums(tasks);
  let used = 0;
  let broken = false;
  const rows = tasks.flatMap((t) => {
    const pause = live && !broken && used > 0 && used + t.minutes / 2 >= planned / 2;
    used += t.minutes;
    if (pause) broken = true;
    return [pause ? h('li', { class: 'tef-break muted' }, '☕ A longer break here: two sessions work better than one') : null, taskRow(t, shown, live, Boolean(record))];
  });
  return h('section', { class: 'panel' },
    h('div', { class: 'tef-head' },
      h('h2', {}, live ? 'Today’s tasks' : dateText(shown)),
      h('span', { class: 'muted' }, record ? `${finished} of ${tasks.length} done · ${done} of ${planned} min` : tasks.length ? `Planned · ${planned} min` : ''),
      live ? null : h('button', { class: 'btn small', type: 'button', onclick: () => { shownDay = null; draw(); } }, '← Today')),
    tasks.length ? h('ol', { class: 'tef-tasks' }, rows) : h('p', { class: 'muted' }, 'Nothing was recorded on this day.'),
    live ? h('button', { class: 'btn small', type: 'button', onclick: () => addOwn(day) }, '＋ Add my own task') : null);
}
/** A day that has not come yet. The lesson and the grammar depend on what you finish before. */
function plannedFor(day) {
  const lesson = course() && nextLesson(ownVideos(), course(), data.lessons);
  return tasksFor(weekOf(data.start, day, data.repeats), day, { course: lesson ? 'The next lesson' : '', grammar: 'The next topic' }).map((t) => ({ ...t, status: 'todo', seconds: 0, text: '', steps: [], step: 0 }));
}
function taskRow(t, date, live, recorded) {
  const mark = { done: '✓', doing: '◐', skipped: '–', todo: '' }[t.status];
  const going = run?.date === date && run.id === t.id;
  const button = (text, title, onclick, cls = '') => h('button', { class: `btn small${cls}`, type: 'button', title, 'aria-label': `${title}: ${nameOf(t)}`, onclick }, text);
  const set = (status) => act(async () => {
    if (run?.id === t.id) await stopTask({ quiet: true });
    await patch(date, t.id, { status });
  });
  const state = { done: 'Done', doing: 'Started', skipped: 'Skipped', todo: recorded && !live ? 'Not done' : 'Planned' }[t.status];
  return h('li', { class: `tef-task ${t.status}${going ? ' going' : ''}`, dataset: { task: t.id } },
    h('span', { class: 'tef-mark', role: 'img', 'aria-label': state, title: state }, mark),
    h('div', { class: 'tef-what' },
      h('b', {}, `${iconOf(t)} ${nameOf(t)}`),
      t.about ? h('span', { class: 'muted' }, t.about) : null,
      t.loops ? h('span', { class: 'muted' }, `${t.loops} loops`) : null,
      t.text && !going ? h('details', {}, h('summary', {}, 'Your text'), h('p', { class: 'tef-text' }, t.text)) : null),
    h('span', { class: 'tef-min' }, t.seconds ? `${minutesOf(t)} / ${t.minutes} min` : `${t.minutes} min`),
    live
      ? h('span', { class: 'tef-buttons' },
          going ? null : t.status === 'done' || t.status === 'skipped' ? button('↩', 'Not done after all', () => set('todo')) : [button('▶', t.status === 'doing' ? 'Go on' : 'Start', () => go(t)), button('✓', 'Mark as done', () => set('done')), button('Skip', 'Skip today', () => set('skipped'))],
          t.type === 'own' && !going ? button('🗑', 'Delete', () => act(() => call(() => api.tefRemove(date, t.id)))) : null)
      : null);
}
async function addOwn(day) {
  const v = await formDialog({ title: 'My own task', submit: 'Add', fields: [{ name: 'title', label: 'What', required: true, maxlength: 120, placeholder: 'e.g. Homework for my tutor' }, { name: 'minutes', label: 'Minutes', value: '15', type: 'number' }] });
  if (v) await act(() => call(() => api.tefAdd(day, { title: v.title, minutes: v.minutes })));
}

/** Monday to Sunday: minutes done and planned. A day opens on a click. */
function weekPanel() {
  const today = data.day;
  const monday = mondayOf(shownDay || today);
  const move = (n) => { shownDay = addDays(monday, n); draw(); };
  const days = DAYS.map((name, i) => {
    const day = addDays(monday, i);
    const before = day < data.start;
    const tasks = data.days[day] || (day > today ? plannedFor(day) : []);
    const { planned, done } = sums(tasks);
    const share = planned ? Math.min(100, (done / planned) * 100) : 0;
    return h('button', { class: `tef-day${day === today ? ' today' : ''}`, type: 'button', disabled: before, 'aria-pressed': String((shownDay || today) === day), onclick: () => { shownDay = day === today ? null : day; draw(); } },
      h('b', {}, name), h('span', { class: 'muted' }, shortDate(day)),
      h('span', { class: `meter${share >= 100 ? ' full' : ''}` }, h('span', { style: `width:${share}%` })),
      h('span', { class: 'small' }, before ? '' : tasks.length ? (day > today ? `${planned} min` : `${done} / ${planned}`) : 'no record'));
  });
  return h('section', { class: 'panel' },
    h('div', { class: 'tef-head' }, h('h2', {}, `Week of ${shortDate(monday)}`),
      h('span', { class: 'tef-buttons' },
        h('button', { class: 'btn small', type: 'button', disabled: addDays(monday, -1) < data.start, 'aria-label': 'Week before', onclick: () => move(-1) }, '‹'),
        h('button', { class: 'btn small', type: 'button', 'aria-label': 'Next week', onclick: () => move(7) }, '›'))),
    h('div', { class: 'tef-week' }, days));
}

function progressPanel() {
  const all = Object.values(data.days).flat();
  const hours = data.hoursBefore + all.reduce((s, t) => s + t.seconds, 0) / 3600;
  const next = nextLevel(hours, data.day);
  const lessons = lessonsOf(ownVideos(), course());
  const done = lessons.filter((l) => data.lessons[l.id]).length;
  const stat = (value, label) => h('div', { class: 'tef-stat' }, h('b', {}, value), h('span', { class: 'muted' }, label));
  return h('section', { class: 'panel' }, h('h2', {}, 'So far'),
    h('div', { class: 'tef-stats' },
      stat(`${Math.floor(hours)} h`, `of French, with the ${data.hoursBefore} h before the plan`),
      stat(String(Object.keys(data.learnt).length), 'loops learnt'),
      lessons.length ? stat(`${done} of ${lessons.length}`, 'course lessons') : null,
      stat(String(all.filter((t) => t.status === 'done').length), 'tasks finished')),
    h('p', { class: 'muted small' }, `${next.level} takes about ${next.hours} hours in all. With 32 hours a week you get there around ${dateText(next.day, { day: 'numeric', month: 'long', year: 'numeric' })}.`),
    h('div', { class: 'controls' }, h('a', { class: 'btn small', href: '#/hours' }, '🏁 The 400-hour plan')));
}

function planPanel() {
  const lessons = lessonsOf(ownVideos(), course());
  const rows = forecast(data, data.day, lessons).map((w) => h('tr', { class: data.week === w.n ? 'now' : '' }, h('td', {}, String(w.n)), h('td', {}, shortDate(w.monday)), h('td', {}, w.loops ? String(w.loops) : '–'),
    h('td', {}, [w.lessons.length > 1 ? `Lessons ${w.lessons[0]} to ${w.lessons.at(-1)}` : w.lessons.length ? `Lesson ${w.lessons[0]}` : '', ...w.grammar].filter(Boolean).join('; ')),
    h('td', {}, w.output, w.check ? h('div', { class: 'muted small' }, w.check) : null)));
  return h('details', { class: 'panel tef-more' }, h('summary', {}, 'The whole plan, week by week'),
    h('div', { class: 'tef-scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Week', 'Starts', 'New loops', lessons.length ? 'Course, then grammar' : 'Grammar', 'Speaking, writing and exam practice'].map((x) => h('th', {}, x)))), h('tbody', {}, rows))),
    lessons.length ? h('p', { class: 'muted small' }, 'This is how it goes with a lesson every day from now on; long lessons take two days. While the course runs, it teaches the grammar. The grammar topics start after its last lesson.') : null);
}

function choicesPanel() {
  const lists = state.playlists;
  const lessons = lessonsOf(ownVideos(), course());
  const at = lessons.find((l) => !data.lessons[l.id]);
  const videos = loopVideos(state.videos, { videoId: data.videoId, learnt: data.learnt, course: course() });
  const monday = addDays(mondayOf(data.day), 7);
  const repeating = data.repeats.includes(monday);
  const select = (label, options, value, onPick, hint) => h('label', { class: 'field' }, h('span', {}, label), h('select', { onchange: (e) => onPick(e.target.value) }, options.map(([v, text]) => h('option', { value: v, selected: v === value }, text))), hint ? h('small', { class: 'hint' }, hint) : null);
  return h('details', { class: 'panel tef-more', open: !lessons.length }, h('summary', {}, 'Choices'),
    h('div', { class: 'tef-choices' },
      select('Course playlist', [['', 'No course'], ...lists.map((p) => [p.id, listLabel(p)])], data.courseId, (courseId) => act(() => change({ courseId })), lessons.length ? '' : 'Pick the playlist of your course, and each day gets its next lesson.'),
      lessons.length ? select('My next lesson', [...lessons.map((l) => [l.id, lessonTitle(l)]), ['end', 'All lessons are finished']], at?.id || 'end', (lesson) => act(() => change({ lesson }))) : null,
      select('Take new loops first from', [['', 'Chosen by the plan'], ...videos.map((x) => [x.video.id, `${x.video.title} (${x.loops.length} new)`])], data.videoId, (videoId) => act(() => change({ videoId })), videos.length ? '' : 'No video has new loops with French text. Read some on 💬 Subtitles.')),
    h('div', { class: 'controls' },
      h('button', { class: 'btn small', type: 'button', disabled: !data.hidden.length, onclick: () => act(() => change({ show: 'all' })) }, `Show all instructions again (${data.hidden.length} hidden)`),
      h('button', { class: 'btn small', type: 'button', onclick: () => repeatWeek(!repeating) }, repeating ? '↩ Don’t repeat this week' : 'Repeat this week')));
}
async function repeatWeek(on) {
  if (on && !(await confirmDialog({ title: 'Repeat this week?', message: 'Next week has the same plan as this one, and everything after it moves one week later.', confirm: 'Repeat this week', danger: false }))) return;
  await act(() => change({ repeatWeek: on }));
}

// ---------- start ----------
/** From app.js, once the library is there: goes on with the task that was open before a reload, paused. */
export async function initTef(hooks) {
  app = hooks;
  const saved = prefs.get('tefRun', null);
  if (state.me?.role !== 'admin' || !state.tefOn || !saved) return;
  try {
    await load();
  } catch {
    return;
  }
  const t = taskOf(saved.date, saved.id);
  if (run || t?.status !== 'doing' || !stillThere(t)) return;
  run = { ...saved, paused: true, over: false, seconds: 0 };
  drawBar();
  draw();
}
