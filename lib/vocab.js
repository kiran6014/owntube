// The parent's vocabulary: words with their meaning, pronunciation, the subtitle
// they came from and their categories, and when each one is asked again
// (public/js/vocab-core.js has the schedule).
//
// Storage: DATA_DIR/vocab.json
//   { categories: [{ id, name }],
//     words: [{ id, fr, en, say, usage: { fr, en, videoId, loopId, at } | null, categories: [ids], createdAt,
//               started: day of the first answer or '', sides: { fr, en } }] }
//   side: { level, due, last? }: `last` is the last answer { id, from (the level before it) }, so an
//   answer sent twice counts once, and "I was right" can correct it.

import path from 'node:path';
import { Store, newId } from './store.js';
import { SIDES, afterAnswer, sameWord } from '../public/js/vocab-core.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_WORDS = 20_000;
const MAX_CATEGORIES = 300;

export class VocabError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const str = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const isId = (v) => typeof v === 'string' && ID.test(v);
const isDay = (d) => typeof d === 'string' && DAY.test(d) && !Number.isNaN(Date.parse(d));
const sameName = (x, y) => x.toLocaleLowerCase() === y.toLocaleLowerCase();
const list = (v) => (Array.isArray(v) ? v : []);

function cleanUsage(u) {
  const fr = str(u?.fr, 500);
  if (!fr) return null;
  return { fr, en: str(u.en, 500), videoId: isId(u.videoId) ? u.videoId : '', loopId: isId(u.loopId) ? u.loopId : '', at: Number.isFinite(u.at) && u.at >= 0 ? Math.round(u.at * 100) / 100 : 0 };
}
/** What you can type. */
const cleanFields = (w) => ({ fr: str(w?.fr, 200), en: str(w?.en, 300), say: str(w?.say, 200).replace(/^\((.*)\)$/, '$1'), usage: cleanUsage(w?.usage) });

function cleanSide(s) {
  const level = Number.isInteger(s?.level) && s.level > 0 ? Math.min(s.level, 99) : 0;
  return { level, due: level && isDay(s.due) ? s.due : '', ...(isId(s?.last?.id) && Number.isInteger(s.last.from) ? { last: { id: s.last.id, from: Math.min(99, Math.max(0, s.last.from)) } } : {}) };
}

export function cleanVocab(raw) {
  const ids = new Set();
  const once = (x) => isId(x?.id) && !ids.has(x.id) && ids.add(x.id);
  const categories = [];
  for (const c of list(raw?.categories)) {
    const name = str(c?.name, 60);
    if (name && once(c) && !categories.some((x) => sameName(x.name, name))) categories.push({ id: c.id, name });
  }
  const known = new Set(categories.map((c) => c.id));
  const words = [];
  for (const w of list(raw?.words)) {
    const f = cleanFields(w);
    if (!f.fr || !f.en || !once(w)) continue;
    words.push({
      id: w.id,
      ...f,
      categories: [...new Set(list(w.categories))].filter((c) => known.has(c)),
      createdAt: Number.isFinite(Date.parse(w.createdAt)) ? new Date(w.createdAt).toISOString() : new Date().toISOString(),
      started: isDay(w.started) ? w.started : '',
      sides: { fr: cleanSide(w.sides?.fr), en: cleanSide(w.sides?.en) },
    });
  }
  return { categories: categories.slice(0, MAX_CATEGORIES), words: words.slice(0, MAX_WORDS) };
}

export class Vocab {
  constructor(dataDir) {
    this.store = new Store(path.join(dataDir, 'vocab.json'), () => ({ categories: [], words: [] }), cleanVocab);
  }

  async load() {
    await this.store.load();
    return this;
  }

  get data() {
    return this.store.data;
  }

  #word(d, id) {
    const w = d.words.find((x) => x.id === id);
    if (!w) throw new VocabError(404, 'That word is no longer in your vocabulary.');
    return w;
  }

  /** The ids of these category names; new names are added. */
  #categories(d, names) {
    const ids = [];
    for (const raw of list(names).slice(0, 50)) {
      const name = str(raw, 60);
      if (!name) continue;
      let c = d.categories.find((x) => sameName(x.name, name));
      if (!c) {
        if (d.categories.length >= MAX_CATEGORIES) throw new VocabError(400, 'There are too many categories.');
        d.categories.push((c = { id: newId(), name }));
      }
      if (!ids.includes(c.id)) ids.push(c.id);
    }
    return ids;
  }

  #check(d, f, id = '') {
    if (!f.fr) throw new VocabError(400, 'Write the French word.');
    if (!f.en) throw new VocabError(400, 'Write what it means in English.');
    const twin = d.words.find((w) => w.id !== id && sameWord(w.fr, f.fr));
    if (twin) throw new VocabError(409, `“${twin.fr}” is already in your vocabulary (${twin.en}).`);
  }

  /** body: { fr, en, say, usage, categories: [names] } */
  async add(body) {
    return this.store.update((d) => {
      if (d.words.length >= MAX_WORDS) throw new VocabError(400, 'The vocabulary is full.');
      const f = cleanFields(body);
      this.#check(d, f);
      const w = { id: newId(), ...f, categories: this.#categories(d, body?.categories), createdAt: new Date().toISOString(), started: '', sides: { fr: cleanSide(), en: cleanSide() } };
      d.words.push(w);
      return w;
    });
  }

  /** Only what is in the body changes; the schedule stays. */
  async change(id, body) {
    return this.store.update((d) => {
      const w = this.#word(d, id);
      const f = cleanFields({ ...w, ...body });
      this.#check(d, f, id);
      const categories = body?.categories === undefined ? w.categories : this.#categories(d, body.categories);
      return Object.assign(w, f, { categories });
    });
  }

  async remove(id) {
    await this.store.update((d) => {
      this.#word(d, id);
      d.words = d.words.filter((w) => w.id !== id);
    });
  }

  /** An answer of a test: { id (of the answer), side, ok }. The same id again corrects it. */
  async answer(wordId, day, { id, side, ok }) {
    if (!isId(id) || !Object.hasOwn(SIDES, side) || typeof ok !== 'boolean') throw new VocabError(400, 'That is not an answer.');
    return this.store.update((d) => {
      const w = this.#word(d, wordId);
      const s = w.sides[side];
      const from = s.last?.id === id ? s.last.from : s.level;
      w.sides[side] = { ...afterAnswer(from, ok, day), last: { id, from } };
      w.started ||= day;
      return w;
    });
  }

  async renameCategory(id, name) {
    await this.store.update((d) => {
      const c = d.categories.find((x) => x.id === id);
      const clean = str(name, 60);
      if (!c) throw new VocabError(404, 'That category no longer exists.');
      if (!clean) throw new VocabError(400, 'Give the category a name.');
      if (d.categories.some((x) => x !== c && sameName(x.name, clean))) throw new VocabError(409, `There already is a category “${clean}”.`);
      c.name = clean;
    });
  }

  /** Its words stay. */
  async removeCategory(id) {
    await this.store.update((d) => {
      d.categories = d.categories.filter((c) => c.id !== id);
      for (const w of d.words) w.categories = w.categories.filter((c) => c !== id);
    });
  }

  /** From an export file. replace: as in the file; else only words that are missing here. */
  async import(raw, replace) {
    if (!Array.isArray(raw?.words)) return;
    const incoming = cleanVocab(raw);
    await this.store.update((d) => {
      if (replace) return void Object.assign(d, incoming);
      const names = new Map(incoming.categories.map((c) => [c.id, c.name]));
      for (const w of incoming.words) {
        if (d.words.length >= MAX_WORDS || d.words.some((x) => x.id === w.id || sameWord(x.fr, w.fr))) continue;
        d.words.push({ ...w, categories: this.#categories(d, w.categories.map((c) => names.get(c))) });
      }
    });
  }
}
