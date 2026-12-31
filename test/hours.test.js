import test from 'node:test';
import assert from 'node:assert/strict';
import { TYPES, addDays } from '../public/js/tef-plan.js';
import { COUNTS, GOAL, SKILLS, STAGES, doneHours, hoursPlan, stagesOf, targetOf } from '../public/js/hours-core.js';

const near = (x, y, message) => assert.ok(Math.abs(x - y) < 0.01, `${message || ''} ${x} is not ${y}`);
const task = (type, hours, status = 'done', minutes = 60) => ({ id: type, type, minutes, status, seconds: hours * 3600 });
const START = '2026-12-27';
const plan = (more = {}) => ({ start: START, repeats: [], hoursBefore: 50, target: '', days: {}, ...more });

test('hours: every task counts once, and the stages add up to 400', () => {
  for (const type of TYPES) near(Object.values(COUNTS[type]).reduce((a, b) => a + b, 0), 1, type);
  for (const s of STAGES) near(Object.values(s.hours).reduce((a, b) => a + b, 0), 100, s.name);
  near(Object.keys(SKILLS).reduce((s, k) => s + targetOf(k), 0), GOAL);
  assert.deepEqual(['grammar', 'listening', 'speaking', 'reading', 'writing'].map((k) => Math.round(targetOf(k))), [50, 50, 150, 50, 100]);
});

test('hours: done by skill, with the grammar page and the hours before', () => {
  const done = doneHours(plan({ days: { [START]: [task('loops', 2), task('exam', 4), task('own', 1)] } }), { [START]: 1800 });
  near(done.grammar, 25.5);
  near(done.listening, 25 + 1 + 1);
  near(done.speaking, 1 + 1);
  near(done.other, 1);
  const stages = stagesOf(done);
  near(stages[0].skills.listening.done, 5, 'the first stage is full');
  near(stages[1].skills.listening.done, 15);
  near(stages[2].skills.listening.done, 7, 'the rest goes on to the next ones');
});

test('hours: planned and done, the finish, your pace and your own date', () => {
  const day = '2027-01-04'; // Monday of week 2
  const days = {};
  for (let d = START; d < day; d = addDays(d, 1)) days[d] = [task('grammar', 2, 'done', 180), task('own', 1, 'done', 500)];
  const p = hoursPlan(plan({ days, target: '2027-04-30' }), {}, day);
  near(p.total, 50 + 8 * 3);
  near(p.planned, 8 * 3, 'your own tasks are not in the plan');
  near(p.actual, 8 * 3);
  near(p.pace.perWeek, 21);
  assert.equal(p.pace.day, addDays(day, Math.ceil((GOAL - 74) / 3)));
  near(Object.values(p.finish.skills).reduce((a, b) => a + b, 0), GOAL, 'the finish has 400 hours');
  // 326 hours at 32 a week: a little over ten weeks.
  assert.ok(p.finish.day >= '2027-03-14' && p.finish.day <= '2027-03-18', p.finish.day);
  assert.ok(p.finish.skills.speaking < targetOf('speaking'));
  assert.equal(p.target.daysLeft, 117);
  near(p.target.perWeek, (326 / 117) * 7);
  assert.equal(p.weeks[0].monday, '2026-12-21');
  near(p.weeks.at(-1).total, GOAL);
  assert.deepEqual(p.weeks.filter((w) => w.now).map((w) => w.monday), [day]);
});

test('hours: what is done or skipped today is not planned again; finished at 400', () => {
  const today = { [START]: [task('course', 1.5, 'done', 90), task('loops', 0, 'skipped', 45), task('reading', 0.25, 'doing', 30)] };
  const p = hoursPlan(plan({ days: today }), {}, START);
  assert.equal(p.pace, null);
  near(p.planned, 0);
  near(p.weeks[1].total - p.weeks[0].total, p.weeks[1].planned, 'the next week follows the plan');
  near(p.weeks[0].total, 50 + 1.75 + 0.25);
  const over = hoursPlan(plan({ hoursBefore: 410 }), {}, START);
  assert.deepEqual([over.left, over.pace, over.target], [0, null, null]);
});
