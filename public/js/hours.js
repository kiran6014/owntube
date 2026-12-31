// The 400-hour plan (parent, #/hours): how far you are by skill and by stage,
// planned and done week by week, and when you finish. Nothing is entered here:
// the hours come from TEF mode and the Grammar page (hours-core.js).
import { api } from './api.js';
import { state, playlistById } from './state.js';
import { h, toast } from './ui.js';
import { today } from './tracking.js';
import { lessonsOf } from './tef-plan.js';
import { stopAt } from './tef-course.js';
import { GOAL, SKILLS, STAGES, hoursPlan, stagesOf, targetOf } from './hours-core.js';

const long = (day) => new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const short = (day) => new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
/** "7.5", "12", "0": tenths only below ten hours. */
const hrs = (n) => (n >= 9.95 ? String(Math.round(n)) : String(Math.round(n * 10) / 10));
const meter = (done, all, label) => h('span', { class: `meter${done >= all - 1e-6 ? ' full' : ''}`, role: 'img', 'aria-label': label }, h('span', { style: `width:${all ? Math.min(100, (done / all) * 100) : 0}%` }));

let page = null;
export async function renderHours(view) {
  // The library was loaded again: the page stays until the new numbers are there.
  if (!page || !view.contains(page)) view.replaceChildren((page = h('div', { class: 'hours' }, h('p', { class: 'muted' }, 'Loading…'))));
  const mine = page;
  try {
    const [tef, { seconds }] = await Promise.all([api.tef(today()), api.grammarTime()]);
    if (page === mine) draw(tef, seconds);
  } catch (err) {
    if (page === mine) mine.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Could not load the plan'), h('p', {}, err.message)));
  }
}

function draw(tef, seconds) {
  const title = h('div', { class: 'page-header' }, h('h1', {}, `🏁 ${GOAL} hours of French`), h('p', { class: 'sub' }, `Four stages of 100 hours, counted from your TEF mode tasks and the Grammar page.`));
  if (!tef.start) {
    return page.replaceChildren(title, h('section', { class: 'panel' }, h('p', {}, 'The hours are planned by TEF mode. Start it, and this page follows them.'), h('div', { class: 'controls' }, h('a', { class: 'btn primary', href: '#/tef' }, '📅 Open TEF mode'))));
  }
  const videos = [...state.videos, ...state.files];
  const open = lessonsOf(videos, playlistById(tef.courseId)).filter((l) => !tef.lessons[l.id]);
  const courseDays = open.reduce((n, l) => n + (stopAt(l) && !tef.half?.[l.id] ? 2 : 1), 0);
  const p = hoursPlan(tef, seconds, tef.day, courseDays);

  const change = async (body) => {
    try {
      draw(await api.tefChange(today(), body), seconds);
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  page.replaceChildren(title, summary(p, tef, change), stages(p), skills(p), weeks(p), counting(tef, change));
}

function summary(p, tef, change) {
  const gap = p.actual - p.planned;
  const fact = (value, label) => h('div', { class: 'tef-stat' }, h('b', {}, value), h('span', { class: 'muted' }, label));
  const behind = !p.planned ? 'Your first day: nothing to compare yet.' : Math.abs(gap) < 0.5 ? 'You are on the plan.' : gap < 0 ? `You are ${hrs(-gap)} h behind the plan: ${hrs(p.actual)} of ${hrs(p.planned)} h done until yesterday.` : `You are ${hrs(gap)} h ahead of the plan: ${hrs(p.actual)} of ${hrs(p.planned)} h until yesterday.`;
  const pick = h('input', { type: 'date', value: tef.target || '', min: tef.day, 'aria-label': 'Your own date to finish', onchange: (e) => change({ target: e.target.value }) });
  return h('section', { class: 'panel hours-top', 'aria-label': 'Where you are' },
    h('p', { class: 'hours-total' }, h('b', {}, `${hrs(p.total)} h`), ` of ${GOAL}`, h('span', { class: 'muted' }, p.left ? ` · ${hrs(p.left)} h to go` : ' · done 🎉')),
    meter(p.total, GOAL, `${hrs(p.total)} of ${GOAL} hours`),
    p.left ? h('div', { class: 'tef-stats' },
      p.finish.day ? fact(long(p.finish.day), 'when you do every task of the plan') : null,
      p.pace ? fact(long(p.pace.day), `at your own pace: ${hrs(p.pace.perWeek)} h a week in the last ${p.pace.days} days`) : fact('—', 'at your own pace: shown after three days')) : null,
    h('p', { class: gap < -0.5 && p.planned ? 'hours-behind' : '' }, behind),
    p.left ? h('p', { class: 'hours-target' }, h('label', {}, 'I want to finish by ', pick), p.target ? h('span', {}, p.target.daysLeft ? ` That takes ${hrs(p.target.perWeek)} h a week from today${p.finish.day > p.target.day ? ', more than the plan has.' : '.'}` : ' That day has passed.') : null) : null);
}

function stages(p) {
  const now = Math.min(STAGES.length - 1, Math.floor(p.total / 100));
  return h('section', { class: 'panel' }, h('h2', {}, 'Stages'), h('ol', { class: 'hours-stages' }, STAGES.map((s, i) => {
    const done = Math.min(100, Math.max(0, p.total - i * 100));
    return h('li', { class: i === now ? 'now' : '' }, h('b', {}, s.name), h('span', { class: 'muted small' }, `${i * 100} to ${(i + 1) * 100} h`), meter(done, 100, `${hrs(done)} of 100 hours`), h('span', { class: 'small' }, done >= 100 ? '✓ Done' : `${hrs(done)} h`));
  })));
}

function skills(p) {
  const by = stagesOf(p.done);
  const now = Math.min(STAGES.length - 1, Math.floor(p.total / 100));
  const names = Object.keys(SKILLS).filter((k) => k !== 'other');
  const short = p.finish.day ? names.filter((k) => p.finish.skills[k] < targetOf(k) - 5) : [];
  const cell = (x) => (x?.target ? h('td', { class: x.done >= x.target - 1e-6 ? 'full' : '' }, `${hrs(x.done)} / ${hrs(x.target)}`) : h('td', { class: 'muted' }, '–'));
  return h('section', { class: 'panel' }, h('h2', {}, 'By skill'),
    h('div', { class: 'tef-scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Hours done / planned'), STAGES.map((s, i) => h('th', { class: i === now ? 'now' : '' }, s.name)), h('th', {}, 'All'), h('th', {}, 'At the finish'))),
      h('tbody', {}, names.map((k) => h('tr', {}, h('th', { scope: 'row' }, `${SKILLS[k][0]} ${SKILLS[k][1]}`), by.map((s) => cell(s.skills[k])),
        h('td', {}, h('b', {}, `${hrs(p.done[k])} / ${hrs(targetOf(k))}`), meter(p.done[k], targetOf(k), `${hrs(p.done[k])} of ${hrs(targetOf(k))} hours`)),
        h('td', { class: short.includes(k) ? 'hours-behind' : '' }, p.finish.day ? `about ${Math.round(p.finish.skills[k])}` : '–'))),
      p.done.other >= 0.05 ? h('tr', {}, h('th', { scope: 'row' }, `${SKILLS.other[0]} ${SKILLS.other[1]}`), STAGES.map(() => h('td', { class: 'muted' }, '–')), h('td', {}, hrs(p.done.other)), h('td', {}, p.finish.day ? `about ${Math.round(p.finish.skills.other)}` : '–')) : null))),
    short.length ? h('p', { class: 'notice warn' }, `With the plan as it is, you reach ${GOAL} hours with less ${list(short.map((k) => SKILLS[k][1].toLowerCase()))} than this split asks for. Give some of the other time to ${short.length > 1 ? 'them' : 'it'}, for example with more conversation.`) : null,
    h('p', { class: 'muted small' }, '“At the finish” is what you will have if you do every task of the TEF plan until the 400 hours are full.'));
}
const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);

function weeks(p) {
  const most = Math.max(1, ...p.weeks.map((w) => Math.max(w.planned, w.done)));
  const now = p.weeks.findIndex((w) => w.now);
  const row = (w) => h('tr', { class: w.now ? 'now' : '' }, h('td', {}, `${short(w.monday)}${w.now ? ' · this week' : ''}`),
    h('td', { class: 'hours-bars' }, h('span', { class: 'plan', style: `width:${(w.planned / most) * 100}%` }), h('span', { class: 'done', style: `width:${(w.done / most) * 100}%` })),
    h('td', {}, w.future ? '–' : `${hrs(w.done)} h`), h('td', {}, `${hrs(w.planned)} h`), h('td', {}, `${w.future || w.now ? '→ ' : ''}${Math.round(w.total)} h`));
  const table = (rows) => h('div', { class: 'tef-scroll' }, h('table', { class: 'hours-weeks' }, h('thead', {}, h('tr', {}, ['Week of', '', 'Done', 'Planned', 'In all'].map((x) => h('th', {}, x)))), h('tbody', {}, rows.map(row))));
  const near = p.weeks.slice(Math.max(0, now - 3), now + 4);
  return h('section', { class: 'panel' }, h('h2', {}, 'Week by week'),
    table(near),
    h('p', { class: 'muted small' }, 'Outline: planned. Filled: done. → is where the plan takes you by the end of that week.'),
    p.weeks.length > near.length ? h('details', { class: 'tef-more' }, h('summary', {}, `All ${p.weeks.length} weeks`), table(p.weeks)) : null);
}

function counting(tef, change) {
  const before = h('input', { type: 'number', min: 0, max: 5000, value: String(tef.hoursBefore), 'aria-label': 'Hours before the plan', onchange: (e) => change({ hoursBefore: e.target.value }) });
  return h('details', { class: 'panel tef-more hours-how' }, h('summary', {}, 'How the hours are counted'),
    h('ul', {},
      h('li', {}, 'Only time with a clock counts: the tasks of TEF mode while you do them, and the Grammar page while you use it. Ticking a task ✓ without starting it adds no time.'),
      h('li', {}, 'A course lesson counts half as grammar and half as listening, loops half as listening and half as speaking, tests and reviews half as listening and half as writing, vocabulary half as reading and half as writing. Exam practice counts a quarter for each of the four skills.'),
      h('li', {}, 'Preparing loops and your own tasks count in the total only.'),
      h('li', {}, h('label', {}, 'Hours of French before the plan: ', before), ' They count like the course: half grammar, half listening.')));
}
