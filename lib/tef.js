// The TEF study plan of the parent: is TEF mode on, the tasks of each day with
// what was done, the loops and lessons learnt, and which instructions are
// hidden. What the plan says is in public/js/tef-plan.js; a day's tasks are
// written down here when the day starts, so a later change of the plan leaves
// the record of that day alone.
//
// Storage: DATA_DIR/tef.json
//   { on, start, repeats: [mondays], courseId (null: found by itself, '': none),
//     videoId, hoursBefore, target (the day you want to have 400 hours, or ''), hidden: [step keys], learnt: { "video/loop": day },
//     lessons: { lessonId: day }, half: { lessonId: day } (first half of a long lesson), days: { day: [task] } }
//   task: { id, type, title?, minutes, about, loops?, status, seconds, step, steps, text, doneAt }

import path from 'node:path';
import { Store, newId } from './store.js';
import { STEP_KEYS, TYPES, addDays, grammarTopic, lessonAbout, lessonsOf, mondayOf, nextLesson, tasksFor, weekOf, weekOne } from '../public/js/tef-plan.js';
import { DONE_BEFORE, ROAD_TO_A1 } from '../public/js/tef-course.js';

const STATUS = ['todo', 'doing', 'done', 'skipped'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const KEY = /^[A-Za-z0-9_-]{1,64}\/[A-Za-z0-9_-]{1,64}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_DAY_SECONDS = 24 * 3600;
export const MAX_TEXT = 10_000;

export class TefError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const EMPTY = () => ({ on: false, start: '', repeats: [], courseId: null, videoId: '', hoursBefore: 50, target: '', hidden: [], learnt: {}, lessons: {}, half: {}, days: {} });
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v, min, max, or) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(max, Math.max(min, Math.round(Number(v)))) : or);
const isId = (v) => typeof v === 'string' && ID.test(v);
const isDay = (d) => typeof d === 'string' && DAY.test(d) && !Number.isNaN(Date.parse(d));
const object = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
const dated = (o, ok) => Object.fromEntries(Object.entries(object(o)).filter(([k, d]) => ok.test(k) && isDay(d)));

function cleanSteps(list) {
  return (Array.isArray(list) ? list : []).filter((s) => STEP_KEYS.includes(s?.key)).slice(0, 60).map((s) => ({
    key: s.key,
    ...(isId(s.videoId) ? { videoId: s.videoId } : {}),
    ...(isId(s.lesson) ? { lesson: s.lesson } : {}),
    ...(Array.isArray(s.loops) ? { loops: s.loops.filter(isId).slice(0, 200) } : {}),
    ...(Array.isArray(s.keys) ? { keys: s.keys.filter((x) => typeof x === 'string' && KEY.test(x)).slice(0, 500) } : {}),
  }));
}

function cleanTask(t) {
  if (!t || typeof t !== 'object' || !isId(t.id) || !TYPES.includes(t.type)) return null;
  const steps = cleanSteps(t.steps);
  return {
    id: t.id,
    type: t.type,
    ...(t.type === 'own' ? { title: str(t.title, 120) || 'My task' } : {}),
    minutes: int(t.minutes, 1, 600, 15),
    about: str(t.about, 300),
    ...(t.loops ? { loops: int(t.loops, 1, 200, 20) } : {}),
    status: STATUS.includes(t.status) ? t.status : 'todo',
    seconds: int(t.seconds, 0, MAX_DAY_SECONDS, 0),
    step: int(t.step, 0, Math.max(0, steps.length - 1), 0),
    steps,
    text: typeof t.text === 'string' ? t.text.slice(0, MAX_TEXT) : '',
    ...(Number.isFinite(Date.parse(t.doneAt)) ? { doneAt: new Date(t.doneAt).toISOString() } : {}),
  };
}

/** What is on disk, or in an export file, made valid. */
export function cleanTef(raw) {
  const r = object(raw);
  const days = {};
  for (const [day, tasks] of Object.entries(object(r.days))) if (isDay(day) && Array.isArray(tasks)) days[day] = tasks.map(cleanTask).filter(Boolean).slice(0, 60);
  return {
    on: r.on === true,
    start: isDay(r.start) ? r.start : '',
    repeats: (Array.isArray(r.repeats) ? r.repeats : []).filter(isDay).slice(0, 100),
    courseId: r.courseId === '' || isId(r.courseId) ? r.courseId : null,
    videoId: isId(r.videoId) ? r.videoId : '',
    hoursBefore: int(r.hoursBefore, 0, 5000, 50),
    target: isDay(r.target) ? r.target : '',
    hidden: STEP_KEYS.filter((k) => Array.isArray(r.hidden) && r.hidden.includes(k)),
    learnt: dated(r.learnt, KEY),
    lessons: dated(r.lessons, ID),
    half: dated(r.half, ID),
    days,
  };
}

/** Was anything done with this task yet? */
const touched = (t) => t.type === 'own' || t.status !== 'todo' || t.seconds > 0 || Boolean(t.text);

export class Tef {
  constructor(dataDir) {
    this.store = new Store(path.join(dataDir, 'tef.json'), EMPTY, cleanTef);
  }

  async load() {
    await this.store.load();
    return this;
  }

  get data() {
    return this.store.data;
  }

  /** The course playlist: the one you chose, or else the "Road to A1" one, or one called NFL or NLF. */
  courseOf(library, d = this.data) {
    if (d.courseId === '') return null;
    return library.playlists.find((p) => p.id === d.courseId)
      || library.playlists.find((p) => p.youtubeListId === ROAD_TO_A1)
      || library.playlists.find((p) => /\b(NFL|NLF)\b/i.test(p.name))
      || null;
  }

  #plan(d, library, day) {
    const course = this.courseOf(library, d);
    const lesson = nextLesson(library.videos, course, d.lessons);
    const grammarDone = Object.entries(d.days).filter(([k, tasks]) => k < day && tasks.some((t) => t.type === 'grammar' && t.status === 'done')).length;
    const fresh = tasksFor(weekOf(d.start, day, d.repeats), day, { course: lesson ? lessonAbout(lesson, d.half) : '', grammar: grammarTopic(grammarDone, Boolean(course)) });
    return fresh.map((t) => cleanTask({ ...t, status: 'todo' }));
  }

  /** Writes a day down, or plans again what you have not touched (another course, a repeated week). */
  #replan(d, library, day) {
    const kept = (d.days[day] || []).filter(touched);
    const plan = this.#plan(d, library, day);
    const byId = new Map(kept.map((t) => [t.id, t]));
    d.days[day] = [...plan.map((t) => byId.get(t.id) || t), ...kept.filter((t) => !plan.some((p) => p.id === t.id))];
  }

  /** The state for the page; the tasks of today are written down first. */
  async view(library, day) {
    if (this.data.on && !this.data.days[day]) {
      await this.store.update((d) => {
        this.#firstDay(d, library);
        if (!d.days[day]) this.#replan(d, library, day);
      });
    }
    const d = this.data;
    const course = this.courseOf(library, d);
    return { ...d, day, courseId: course?.id || '', week: d.start ? weekOf(d.start, day, d.repeats) : 0, weekOne: d.start ? weekOne(d.start) : '' };
  }

  /** The lessons finished before the plan began. */
  #firstDay(d, library) {
    if (Object.keys(d.lessons).length || Object.keys(d.days).length) return;
    const lessons = lessonsOf(library.videos, this.courseOf(library, d));
    const last = lessons.findIndex((l) => [l.main, ...l.homework].some((v) => v.youtubeId === DONE_BEFORE));
    for (const l of lessons.slice(0, last + 1)) d.lessons[l.id] = addDays(d.start, -1);
  }

  async change(library, day, b) {
    await this.store.update((d) => {
      if (b.on !== undefined) {
        d.on = b.on === true;
        if (d.on && !d.start) d.start = day;
        if (d.on) this.#firstDay(d, library);
      }
      if (b.hide !== undefined) {
        if (!STEP_KEYS.includes(b.hide)) throw new TefError(400, 'That step is not in the plan.');
        if (!d.hidden.includes(b.hide)) d.hidden.push(b.hide);
      }
      if (b.show !== undefined) d.hidden = b.show === 'all' ? [] : d.hidden.filter((k) => k !== b.show);
      if (b.videoId !== undefined) d.videoId = library.videos.some((v) => v.id === b.videoId) ? b.videoId : '';
      if (b.hoursBefore !== undefined) d.hoursBefore = int(b.hoursBefore, 0, 5000, d.hoursBefore);
      if (b.target !== undefined) d.target = isDay(b.target) ? b.target : '';
      if (b.courseId !== undefined) {
        if (b.courseId !== '' && !library.playlists.some((p) => p.id === b.courseId)) throw new TefError(404, 'That playlist no longer exists.');
        d.courseId = b.courseId;
      }
      if (b.lesson !== undefined) {
        // "My next lesson is this one": everything before it is done, it and what follows is not.
        const lessons = lessonsOf(library.videos, this.courseOf(library, d));
        const at = b.lesson === 'end' ? lessons.length : lessons.findIndex((l) => l.id === b.lesson);
        if (at < 0) throw new TefError(404, 'That lesson is not in the course playlist.');
        lessons.forEach((l, i) => {
          if (i < at) return void (d.lessons[l.id] ||= day);
          delete d.lessons[l.id];
          delete d.half[l.id];
        });
      }
      if (b.repeatWeek !== undefined) {
        const monday = addDays(mondayOf(day), 7);
        d.repeats = d.repeats.filter((m) => m !== monday);
        if (b.repeatWeek === true) d.repeats.push(monday);
      }
      if (d.on && d.days[day] && (b.courseId !== undefined || b.lesson !== undefined)) this.#replan(d, library, day);
    });
  }

  #task(d, day, id) {
    const t = isDay(day) && d.days[day]?.find((x) => x.id === id);
    if (!t) throw new TefError(404, 'That task is not in the plan of this day.');
    return t;
  }

  async addTask(day, b) {
    const title = str(b.title, 120);
    if (!title) throw new TefError(400, 'Give the task a name.');
    return this.store.update((d) => {
      if (!isDay(day) || !d.days[day]) throw new TefError(404, 'This day has no plan yet.');
      if (d.days[day].length >= 40) throw new TefError(400, 'This day has enough tasks.');
      const t = cleanTask({ id: newId(), type: 'own', title, minutes: int(b.minutes, 1, 600, 15) });
      d.days[day].push(t);
      return t;
    });
  }

  async removeTask(day, id) {
    await this.store.update((d) => {
      if (this.#task(d, day, id).type !== 'own') throw new TefError(400, 'Only tasks you added can be deleted. Skip this one instead.');
      d.days[day] = d.days[day].filter((t) => t.id !== id);
    });
  }

  async changeTask(day, id, b) {
    return this.store.update((d) => {
      const t = this.#task(d, day, id);
      if (b.status !== undefined && !STATUS.includes(b.status)) throw new TefError(400, 'A task is to do, started, done or skipped.');
      const next = cleanTask({
        ...t,
        status: b.status ?? t.status,
        steps: b.steps ?? t.steps,
        step: b.step ?? t.step,
        text: b.text ?? t.text,
        seconds: t.seconds + int(b.addSeconds, 0, 600, 0), // the page reports every half minute
      });
      if (next.status !== 'done') delete next.doneAt;
      else if (t.status !== 'done') next.doneAt = new Date().toISOString();
      return Object.assign(t, next, next.doneAt ? {} : { doneAt: undefined });
    });
  }

  /** Loops that went through all five steps, a finished lesson, or the first half of a long one. */
  async learnt(day, { keys = [], lesson, half }) {
    await this.store.update((d) => {
      for (const k of Array.isArray(keys) ? keys.slice(0, 500) : []) if (typeof k === 'string' && KEY.test(k)) d.learnt[k] ||= day;
      if (isId(lesson)) d.lessons[lesson] ||= day;
      if (isId(half)) d.half[half] ||= day;
    });
  }

  /** From an export file. replace: as in the file; else only days and marks that are missing here. */
  async import(raw, replace) {
    const incoming = cleanTef(raw);
    if (!incoming.start) return;
    await this.store.update((d) => {
      if (replace || !d.start) return Object.assign(d, incoming);
      d.days = { ...incoming.days, ...d.days };
      d.learnt = { ...incoming.learnt, ...d.learnt };
      d.lessons = { ...incoming.lessons, ...d.lessons };
      d.half = { ...incoming.half, ...d.half };
    });
  }
}
