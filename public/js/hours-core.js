// The 400-hour plan without a screen: what each minute of study counts for, the
// four stages of 100 hours, and when you finish. The minutes come from the TEF
// mode tasks (lib/tef.js) and from the Grammar page (lib/grammar.js).
import { addDays, mondayOf, tasksFor, weekOf } from './tef-plan.js';

export const GOAL = 400;
export const SKILLS = {
  grammar: ['✏️', 'Grammar'],
  listening: ['🎧', 'Listening'],
  speaking: ['🗣', 'Speaking'],
  reading: ['📖', 'Reading'],
  writing: ['⌨', 'Writing'],
  other: ['📌', 'Other'],
};
/** Hours for each skill in each stage; every stage has 100. */
const LATER = { grammar: 0, listening: 15, speaking: 125 / 3, reading: 15, writing: 85 / 3 };
export const STAGES = [
  { name: 'Foundation 1', hours: { grammar: 50, listening: 5, speaking: 25, reading: 5, writing: 15 } },
  { name: 'Foundation 2', hours: LATER },
  { name: 'Foundation 3', hours: LATER },
  { name: 'Exam preparation', hours: LATER },
];
export const targetOf = (skill) => STAGES.reduce((s, x) => s + (x.hours[skill] || 0), 0);

/** Which skills a task practises. Half and half where it is two. */
const half = (x, y) => ({ [x]: 0.5, [y]: 0.5 });
const EXAM = { listening: 0.25, reading: 0.25, speaking: 0.25, writing: 0.25 };
export const COUNTS = {
  grammar: { grammar: 1 }, grammarfix: { grammar: 1 }, corrections: { grammar: 1 },
  course: half('grammar', 'listening'), loops: half('listening', 'speaking'),
  review: half('listening', 'writing'), weektest: half('listening', 'writing'), light: half('listening', 'writing'),
  vocab: half('reading', 'writing'),
  reading: { reading: 1 }, longread: { reading: 1 }, listening: { listening: 1 }, podcast: { listening: 1 },
  speaking: { speaking: 1 }, conversation: { speaking: 1 }, writing: { writing: 1 }, corrected: { writing: 1 },
  exam: EXAM, mock: EXAM, prepare: { other: 1 }, own: { other: 1 },
};
const zero = () => Object.fromEntries(Object.keys(SKILLS).map((k) => [k, 0]));
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
function count(into, type, hours) {
  for (const [skill, share] of Object.entries(COUNTS[type] || COUNTS.own)) into[skill] += hours * share;
  return into;
}

/** The hours done, by skill. The hours before the plan count like the course: half grammar, half listening. */
export function doneHours(tef, seconds = {}) {
  const done = count(zero(), 'course', tef.hoursBefore);
  for (const tasks of Object.values(tef.days)) for (const t of tasks) count(done, t.type, t.seconds / 3600);
  for (const n of Object.values(seconds)) done.grammar += n / 3600;
  return done;
}

/** The skills fill the stages in order: [{ name, skills: { skill: { done, target } }, done, target }]. */
export function stagesOf(done) {
  const left = { ...done };
  return STAGES.map(({ name, hours }) => {
    const skills = Object.fromEntries(Object.entries(hours).map(([skill, target]) => {
      const mine = Math.min(left[skill], target);
      left[skill] -= mine;
      return [skill, { done: mine, target }];
    }));
    return { name, skills, done: Object.values(skills).reduce((s, x) => s + x.done, 0), target: 100 };
  });
}

/** The tasks the plan has on a day. The course runs `courseDays` more days, counted from `day`. */
const plannedOn = (tef, date, day, courseDays) => tasksFor(weekOf(tef.start, date, tef.repeats), date, { course: date < addDays(day, courseDays) ? 'lesson' : '' });
const hoursOn = (tef, seconds, date) => (tef.days[date] || []).reduce((s, t) => s + t.seconds, 0) / 3600 + (seconds[date] || 0) / 3600;
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);

/**
 * Everything the page shows. tef: the plan with its days; seconds: { day: n } of the
 * Grammar page; courseDays: how many days the course still has a lesson.
 *   { done, total, left, planned (hours the plan had until yesterday), actual (what you did of them),
 *     finish: { day, skills } when you follow the plan from today,
 *     pace: { day, perWeek, days } | null at your own pace of the last two weeks,
 *     target: { day, perWeek, daysLeft } | null, weeks: [{ monday, planned, done, now, future, total }] }
 */
export function hoursPlan(tef, seconds, day, courseDays = 0) {
  const done = doneHours(tef, seconds);
  const total = sum(done);
  const left = Math.max(0, GOAL - total);
  const planOn = (date) => (tef.days[date] || plannedOn(tef, date, day, courseDays)).filter((t) => t.type !== 'own').reduce((s, t) => s + t.minutes, 0) / 60;

  let planned = 0;
  let actual = 0;
  for (let d = tef.start; d < day; d = addDays(d, 1)) {
    planned += planOn(d);
    actual += hoursOn(tef, seconds, d);
  }

  // From today on, every task of the plan for its full time, until the hours are full.
  const finish = { day: '', skills: { ...done } };
  let at = total;
  const future = new Map(); // day → hours
  for (let d = day, i = 0; at < GOAL && i < 1500; d = addDays(d, 1), i += 1) {
    const tasks = (d === day && tef.days[d]) || plannedOn(tef, d, day, courseDays);
    let hours = 0;
    for (const t of tasks) {
      if (t.type === 'own' || t.status === 'done' || t.status === 'skipped' || at >= GOAL) continue;
      const h = Math.min(GOAL - at, Math.max(0, t.minutes * 60 - (t.seconds || 0)) / 3600);
      count(finish.skills, t.type, h);
      hours += h;
      at += h;
    }
    future.set(d, hours);
    if (at >= GOAL - 1e-9) finish.day = d;
    if (finish.day) break;
  }

  // Your own pace: the whole days of the last two weeks, with those without study.
  const from = tef.start && addDays(day, -14) < tef.start ? tef.start : addDays(day, -14);
  const days = tef.start ? Math.max(0, daysBetween(from, day)) : 0;
  let recent = 0;
  for (let i = 0; i < days; i += 1) recent += hoursOn(tef, seconds, addDays(from, i));
  const perDay = days >= 3 ? recent / days : 0;
  const pace = left && perDay > 0.05 ? { day: addDays(day, Math.min(20_000, Math.ceil(left / perDay))), perWeek: perDay * 7, days } : null;

  const daysLeft = tef.target ? Math.max(0, daysBetween(day, tef.target) + 1) : 0;
  const target = tef.target && left ? { day: tef.target, daysLeft, perWeek: daysLeft ? (left / daysLeft) * 7 : 0 } : null;

  const weeks = [];
  let sofar = tef.hoursBefore;
  const last = finish.day || day;
  for (let m = mondayOf(tef.start || day); m <= last; m = addDays(m, 7)) {
    const row = { monday: m, planned: 0, done: 0, now: mondayOf(day) === m, future: m > day, total: 0 };
    let ahead = 0;
    for (let i = 0; i < 7; i += 1) {
      const d = addDays(m, i);
      if (d < tef.start) continue;
      row.planned += planOn(d);
      row.done += hoursOn(tef, seconds, d);
      ahead += future.get(d) || 0;
    }
    sofar += row.done + ahead;
    row.total = Math.min(Math.max(GOAL, total), sofar); // at the end of the week
    weeks.push(row);
  }
  return { done, total, left, planned, actual, finish, pace, target, weeks };
}
