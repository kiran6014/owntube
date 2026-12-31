// The parent's grammar lessons: the content (rules and exercises, from a file you
// import once: it is not part of Owntube's code), your answers, and the time
// spent on the page. How answers are checked and when a missed question comes
// back is in public/js/grammar-core.js.
//
// Storage: DATA_DIR/grammar-content.json
//   { title, topics: [{ id, title, group, lesson?, video?: { youtubeId, title }, rules (text, see readRules),
//     exercises: [{ id, how, source, kind, strict?, options?, items: [{ id, q, a: [answers], en?, hint? }] }] }] }
// and DATA_DIR/grammar.json
//   { answers: { itemId: { level, due, ok, day, last: { id, from (the record before it, or null) } } }, seconds: { day: n } }
//   `last` lets an answer sent twice count once, and "I was right" correct it.

import path from 'node:path';
import { Store } from './store.js';
import { GAP, KINDS, afterTry } from '../public/js/grammar-core.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const YOUTUBE = /^[A-Za-z0-9_-]{11}$/;
const MAX = { topics: 300, exercises: 60, items: 100, all: 20_000 };
export const FORMAT = 'owntube-grammar';
export const VERSION = 1;

export class GrammarError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const str = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const isId = (v) => typeof v === 'string' && ID.test(v);
const isDay = (d) => typeof d === 'string' && DAY.test(d) && !Number.isNaN(Date.parse(d));
const list = (v) => (Array.isArray(v) ? v : []);
const object = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
const texts = (v, max, n) => list(v).map((x) => str(x, max)).filter(Boolean).slice(0, n);

/** What can be used of a content file. */
export function cleanContent(raw) {
  const ids = new Set();
  const once = (x) => isId(x?.id) && !ids.has(x.id) && ids.add(x.id);
  const topics = [];
  let count = 0;
  for (const t of list(raw?.topics).slice(0, MAX.topics)) {
    const title = str(t?.title, 120);
    if (!title || !once(t)) continue;
    const exercises = [];
    for (const e of list(t.exercises).slice(0, MAX.exercises)) {
      if (!KINDS.includes(e?.kind) || !once(e)) continue;
      const options = e.kind === 'match' ? texts(e.options, 300, 30) : [];
      const items = [];
      for (const i of list(e.items).slice(0, MAX.items)) {
        const q = str(i?.q, 500);
        const a = texts(i?.a, 300, 12);
        if (!q || !a.length || (e.kind === 'gap') !== (q.split(GAP).length === 2) || (e.kind === 'match' && !options.includes(a[0])) || count >= MAX.all || !once(i)) continue;
        count += 1;
        items.push({ id: i.id, q, a, ...(str(i.en, 300) ? { en: str(i.en, 300) } : {}), ...(str(i.hint, 200) ? { hint: str(i.hint, 200) } : {}) });
      }
      if (items.length) exercises.push({ id: e.id, how: str(e.how, 300), source: str(e.source, 200), kind: e.kind, ...(e.strict === true ? { strict: true } : {}), ...(options.length ? { options } : {}), items });
    }
    const lesson = Number.isInteger(t.lesson) && t.lesson > 0 && t.lesson < 1000 ? t.lesson : 0;
    topics.push({
      id: t.id, title, group: str(t.group, 60) || 'Grammar', ...(lesson ? { lesson } : {}),
      ...(YOUTUBE.test(t.video?.youtubeId || '') ? { video: { youtubeId: t.video.youtubeId, title: str(t.video.title, 200) } } : {}),
      rules: typeof t.rules === 'string' ? t.rules.slice(0, 20_000) : '',
      exercises,
    });
  }
  return { title: str(raw?.title, 200), topics };
}

const cleanRecord = (r) => ({ level: Number.isInteger(r.level) && r.level > 0 ? Math.min(99, r.level) : 0, due: isDay(r.due) ? r.due : '', ok: r.ok === true, day: r.day });
export function cleanProgress(raw) {
  const answers = {};
  for (const [id, r] of Object.entries(object(raw?.answers))) {
    if (!isId(id) || !isDay(r?.day)) continue;
    answers[id] = { ...cleanRecord(r), ...(isId(r.last?.id) ? { last: { id: r.last.id, from: isDay(r.last.from?.day) ? cleanRecord(r.last.from) : null } } : {}) };
  }
  const seconds = Object.fromEntries(Object.entries(object(raw?.seconds)).filter(([d, n]) => isDay(d) && Number.isFinite(n) && n > 0).map(([d, n]) => [d, Math.min(86_400, Math.round(n))]));
  return { answers, seconds };
}

export class Grammar {
  constructor(dataDir) {
    this.content = new Store(path.join(dataDir, 'grammar-content.json'), () => ({ title: '', topics: [] }), cleanContent);
    this.store = new Store(path.join(dataDir, 'grammar.json'), () => ({ answers: {}, seconds: {} }), cleanProgress);
  }

  async load() {
    await this.content.load();
    await this.store.load();
    return this;
  }

  /** For the page: the lessons, and your answers without what only the server needs. */
  get view() {
    return { ...this.content.data, answers: this.answers };
  }
  get answers() {
    return Object.fromEntries(Object.entries(this.store.data.answers).map(([id, { last: _, ...r }]) => [id, r]));
  }
  get seconds() {
    return this.store.data.seconds;
  }
  /** For the export file. */
  get data() {
    return { content: this.content.data, ...this.store.data };
  }

  /** A content file takes the place of the one before; answers stay with their questions. Returns how many questions could not be used. */
  async setContent(raw) {
    if (raw?.format !== FORMAT) throw new GrammarError(400, 'This is not a file with grammar lessons for Owntube.');
    if (!(Number(raw.version) <= VERSION)) throw new GrammarError(400, 'This file was made for a newer version of Owntube. Update Owntube first.');
    const clean = cleanContent(raw);
    if (!clean.topics.length) throw new GrammarError(400, 'No lessons were found in this file.');
    await this.content.update((d) => Object.assign(d, clean));
    const count = (topics) => topics.reduce((n, t) => n + list(t?.exercises).reduce((m, e) => m + list(e?.items).length, 0), 0);
    return count(list(raw.topics)) - count(clean.topics);
  }

  #has(id) {
    return this.content.data.topics.some((t) => t.exercises.some((e) => e.items.some((i) => i.id === id)));
  }

  /** { id (of the answer), ok }. The same id again corrects it. */
  async answer(itemId, day, { id, ok }) {
    if (!isId(id) || typeof ok !== 'boolean') throw new GrammarError(400, 'That is not an answer.');
    if (!this.#has(itemId)) throw new GrammarError(404, 'That question is no longer in your lessons.');
    await this.store.update((d) => {
      const old = d.answers[itemId];
      let from = null;
      if (old?.last?.id === id) from = old.last.from;
      else if (old) from = cleanRecord(old);
      d.answers[itemId] = { ...afterTry(from, ok, day), last: { id, from } };
    });
  }

  /** The page reports the time spent every half minute. */
  async addTime(day, seconds) {
    const n = Math.min(600, Math.max(0, Math.round(Number(seconds) || 0)));
    if (n) await this.store.update((d) => { d.seconds[day] = Math.min(86_400, (d.seconds[day] || 0) + n); });
  }

  /** From an export file. replace: as in the file; else only what is missing here. */
  async import(raw, replace) {
    if (!raw || typeof raw !== 'object') return;
    const content = cleanContent(raw.content);
    if (content.topics.length && (replace || !this.content.data.topics.length)) await this.content.update((d) => Object.assign(d, content));
    const mine = cleanProgress(raw);
    await this.store.update((d) => {
      if (replace) return void Object.assign(d, mine);
      d.answers = { ...mine.answers, ...d.answers };
      d.seconds = { ...mine.seconds, ...d.seconds };
    });
  }
}
