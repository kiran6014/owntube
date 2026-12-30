// The vocabulary without a screen: when a word comes back, what is asked today,
// how an answer is checked, and what an explanation says about the text you
// selected. The server (lib/vocab.js) and the phone app use it too.
import { gradeSentence, shuffle, stripAccents } from './grade.js';

/** Days until a word comes back, after each right answer in a row. One more after the last: learnt. */
export const INTERVALS = [1, 3, 7, 14, 30, 60];
export const NEW_PER_DAY = 20;
/** The two directions, each with its own schedule: what you see → what you write. */
export const SIDES = { fr: 'French → English', en: 'English → French' };

const DAY = 864e5;
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

// ---------- the schedule ----------

/**
 * One direction after an answer. `level` counts the right answers in a row; a miss
 * goes back to the start: tomorrow. Learnt words have no `due`.
 */
export function afterAnswer(level, ok, day) {
  const next = ok ? level + 1 : 1;
  return next > INTERVALS.length ? { level: next, due: '' } : { level: next, due: addDays(day, INTERVALS[next - 1]) };
}
export const isLearnt = (side) => side.level > INTERVALS.length;
/** Was this word asked before, in either direction? */
export const isStarted = (word) => Boolean(word.started);
const isDue = (word, side, day) => isStarted(word) && !isLearnt(word.sides[side]) && (word.sides[side].due || '') <= day;
export const sidesOf = (dir) => (SIDES[dir] ? [dir] : Object.keys(SIDES));

/**
 * What to ask today: { due, fresh, waiting } where due and fresh are lists of
 * { word, side } and `waiting` counts the new words that are left for later days.
 */
export function todaysWords(words, day, { dir = 'both', category = '' } = {}) {
  const sides = sidesOf(dir);
  const list = inCategory(words, category);
  const room = Math.max(0, NEW_PER_DAY - words.filter((w) => w.started === day).length);
  const unseen = list.filter((w) => !isStarted(w)).sort((x, y) => (x.createdAt < y.createdAt ? -1 : 1));
  const pairs = (from, ok) => from.flatMap((word) => sides.filter((side) => ok(word, side)).map((side) => ({ word, side })));
  return { due: pairs(list, (w, s) => isDue(w, s, day)), fresh: pairs(unseen.slice(0, room), () => true), waiting: Math.max(0, unseen.length - room) };
}
/** category: '' all, 'none' words without one, or an id. */
export const inCategory = (words, category) => (!category ? words : words.filter((w) => (category === 'none' ? !w.categories.length : w.categories.includes(category))));

/** The order of a test: mixed, and French → English first, so one direction does not give the other away at once. */
export function testOrder(items, rand = Math.random) {
  return Object.keys(SIDES).flatMap((side) => shuffle(items.filter((i) => i.side === side), rand));
}

/** "New", "Learnt", or the day it comes back (the first of the two directions). */
export function statusOf(word) {
  if (!isStarted(word)) return { kind: 'new' };
  const open = Object.values(word.sides).filter((s) => !isLearnt(s));
  return open.length ? { kind: 'due', day: open.map((s) => s.due || '').sort()[0] || word.started } : { kind: 'learnt' };
}

// ---------- comparing texts ----------

const letters = (s) => String(s || '').normalize('NFC').replace(/[’ʼ`´‘]/g, "'").replace(/\s+/g, ' ').trim();
/** One letter without its accent, as typed on an English keyboard; '' for punctuation. */
const foldChar = (c) => {
  const l = c.toLowerCase();
  if (l === 'œ') return 'oe';
  if (l === 'æ') return 'ae';
  if (l === '-' || l === '‑') return ' ';
  return /[\p{L}\p{N}' ]/u.test(l) ? stripAccents(l) : '';
};
export const fold = (s) => [...letters(s)].map(foldChar).join('').replace(/ *' */g, "'").replace(/ +/g, ' ').trim();

const ARTICLE = /^(?:(le|la|les|un|une|des)\s+|(l)['’]\s*)(?=\S)/i;
/** { article, rest } of "la voiture"; article is '' without one. */
export function splitArticle(text) {
  const t = letters(text);
  const m = ARTICLE.exec(t);
  return m ? { article: (m[1] || "l'").toLowerCase(), rest: t.slice(m[0].length) } : { article: '', rest: t };
}
/** le and un say the same about a noun, and so do la and une. l' does not tell its gender. */
const KIND = { le: 'm', un: 'm', la: 'f', une: 'f', les: 'p', des: 'p', "l'": 'any' };
function sameArticle(x, y) {
  if (x === y) return true;
  if (!x || !y) return false;
  const [a, b] = [KIND[x], KIND[y]];
  return a === b || (a === 'any' && b !== 'p') || (b === 'any' && a !== 'p');
}
/** Two entries for the same word: "une voiture" and "la voiture". */
export function sameWord(x, y) {
  const [a, b] = [splitArticle(x), splitArticle(y)];
  return fold(a.rest) === fold(b.rest) && letters(a.rest).toLowerCase() === letters(b.rest).toLowerCase() && sameArticle(a.article, b.article);
}

/** "beau / belle" are two right answers. */
const options = (text) => String(text || '').split(/\s*[/;]\s*/).map((s) => s.trim()).filter(Boolean);

/** The letters of both texts, with those that differ marked: { right: [[text, wrong]], typed: [[text, wrong]] }. */
export function markAccents(right, typed) {
  const spread = (s) => {
    const out = [];
    let at = 0;
    for (const c of letters(s)) {
      const f = foldChar(c);
      out.push({ c, at, n: f.length });
      at += f.length;
    }
    return out;
  };
  const [r, t] = [spread(right), spread(typed)];
  const covers = (list, at) => list.find((x) => x.n && at >= x.at && at < x.at + x.n);
  const mark = (list, other) => list.map((x) => [x.c, x.n > 0 && !/[\s-]/.test(x.c) && covers(other, x.at)?.c.toLowerCase() !== x.c.toLowerCase()]);
  const join = (list) => list.reduce((out, [c, bad]) => {
    if (out.length && out.at(-1)[1] === bad) out.at(-1)[0] += c;
    else out.push([c, bad]);
    return out;
  }, []);
  return { right: join(mark(r, t)), typed: join(mark(t, r)) };
}

/**
 * Checks what you wrote in French: { ok, accents, right, marks, ops, article }.
 * Accents are forgiven but shown (`marks`), the article is not: it is part of the word.
 */
export function checkFrench(right, typed) {
  const all = options(right);
  for (const o of all) {
    if (fold(o) === fold(typed)) {
      const marks = markAccents(o, typed);
      return { ok: true, accents: marks.right.some(([, bad]) => bad), right: o, marks };
    }
  }
  for (const o of all) {
    const [a, b] = [splitArticle(o), splitArticle(typed)];
    if (fold(a.rest) !== fold(b.rest)) continue;
    const ok = sameArticle(a.article, b.article);
    const marks = markAccents(a.rest, b.rest);
    return { ok, accents: ok && marks.right.some(([, bad]) => bad), right: o, marks: ok ? marks : null, article: ok ? '' : b.article ? 'wrong' : 'missing', ops: ok ? null : gradeSentence(o, typed).ops };
  }
  const graded = all.map((o) => ({ o, g: gradeSentence(o, typed) })).sort((x, y) => y.g.points / y.g.total - x.g.points / x.g.total)[0];
  return { ok: false, accents: false, right: graded?.o || right, marks: null, ops: graded?.g.ops || [] };
}

/** English without what does not matter: brackets, "to", articles, capitals. */
const plainEnglish = (s) => fold(s).replace(/^(?:to|the|an?) (?=\S)/, '').trim();
/** Any of the meanings is right: "light (or fire)", "start / begin", "big, large". */
export function checkEnglish(right, typed) {
  const all = [];
  for (const o of String(right || '').split(/\s*[/;,]\s*|\s+or\s+/i)) all.push(o, o.replace(/\([^)]*\)?/g, ' '));
  for (const [, inside] of String(right || '').matchAll(/\(\s*(?:or\s+)?([^)]*)\)/gi)) all.push(...inside.split(/\s*[/;,]\s*|\s+or\s+/i));
  all.push(right);
  const mine = plainEnglish(typed);
  return { ok: Boolean(mine) && all.some((o) => plainEnglish(o) === mine), right };
}
export const checkAnswer = (word, side, typed) => (side === 'fr' ? checkEnglish(word.en, typed) : checkFrench(word.fr, typed));

// ---------- what an explanation says about the selected text ----------

const plain = (s) => s.replace(/\*+/g, '').replace(/\s+/g, ' ').trim();
const unquote = (s) => s.replace(/^[\s:–—-]+/, '').replace(/^[“”"«']+|[“”"»'.,:;]+$/g, '').trim();
const DASH = /\s+[—–-]\s+/;

/** The lines "**word** *(pronunciation)* — "meaning" — note" of an explanation: [{ head, say, en, note }]. */
export function readItems(text) {
  const items = [];
  const lines = String(text || '').split('\n');
  lines.forEach((line, i) => {
    let body = line.trim();
    const listed = /^([-•*]|\d+[.)])\s+/.exec(body);
    if (listed) body = body.slice(listed[0].length);
    const bold = /^\*\*(.+?)\*\*/.exec(body);
    if (!bold && !listed) return;
    let head = bold ? bold[1] : '';
    let rest = plain(bold ? body.slice(bold[0].length) : body);
    if (!bold) {
      const m = /^([^(:—–]+?)\s*(?=\(|:|\s[—–-]\s)/.exec(rest);
      if (!m) return;
      head = m[1];
      rest = rest.slice(m[0].length).trim();
    }
    // The pronunciation can stand inside the bold part too.
    const inHead = /^(.+?)\s*\(([^)]+)\)\s*:?$/.exec(plain(head));
    head = inHead ? inHead[1] : plain(head);
    let say = inHead ? inHead[2] : '';
    const m = /^\s*\(([^)]*)\)/.exec(rest);
    if (m) {
      say ||= m[1];
      rest = rest.slice(m[0].length);
    }
    rest = rest.replace(/^[\s:–—-]+/, '');
    if (!rest) rest = plain((lines[i + 1] || '').replace(/^\s+[-•*]\s+/, '')).replace(/^[^:]{0,20}\bmeaning:\s*/i, ''); // written below it
    // "start" / "begin", or up to the dash, or the first sentence.
    const quoted = /^[“"]([^”"]+)[”"]((?:\s*(?:\/|,|or)\s*[“"][^”"]+[”"])*)(\s*\((?:or|also)[^)]*\))?/.exec(rest);
    let en;
    let note;
    if (quoted) {
      en = [quoted[1], ...[...quoted[2].matchAll(/[“"]([^”"]+)[”"]/g)].map((x) => x[1])].map(unquote).join(' / ') + (quoted[3] ? ` ${quoted[3].trim().replace(/[“”"]/g, '')}` : '');
      note = rest.slice(quoted[0].length);
    } else {
      [en, ...note] = rest.split(DASH);
      note = note.join(' — ');
      if (!note) {
        const end = /[.;:]\s/.exec(en);
        if (end) [en, note] = [en.slice(0, end.index), en.slice(end.index + 1)];
      }
      en = unquote(en.replace(/\s*\((?:swapped|changed|replaced)\b.*$/i, ''));
    }
    head = head.replace(/[:\s]+$/, '');
    if (!head || /^(full translation|word-by-word breakdown|how to use it|natural english meaning)$/i.test(head)) return;
    items.push({ head, say: say.trim(), en, note: note.replace(/^[\s:.;,–—-]+/, '').trim() });
  });
  return items;
}

const SMALL = new Set("le la les l un une des du de d au aux ce cet cette ces mon ma mes ton ta tes son sa ses notre nos votre vos leur leurs je tu il elle on nous vous ils elles me te se y en et ou où mais donc que qui ne pas à dans sur sous avec pour par sans".split(' '));
const MASCULINE = /(?:^|\s)(un|le|mon|ton|son|ce|cet|du|au)\s$/i; // before a vowel mon, ton and son say nothing
const FEMININE = /(?:^|\s)(une|la|ma|ta|sa|cette)\s$/i;
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const VOWEL = /^[aeiouyàâäéèêëîïôöùûüœæh]/i;

/** 'm', 'f' or '' (not a noun, or not said). */
export function genderOf(head, note, { text = '', fr = '' } = {}) {
  if (SMALL.has(head.toLowerCase()) || /\s/.test(head)) return '';
  const said = /(?:^|[.;(]\s*)(?:an?|the|this is an?)?\s*(?:\w+\s)?(masculine|feminine)(?:\s\w+)?\snoun/i.exec(note) || /(?:^|[.;]\s*)(?:an?\s)?noun\b[\s,(]*(masculine|feminine)/i.exec(note);
  const word = escaped(head);
  const elsewhere = said || new RegExp(`(?:^|[^\\p{L}])${word}\\*{0,2} is (?:an? )?(masculine|feminine)`, 'iu').exec(text);
  if (elsewhere) return elsewhere[1].toLowerCase()[0];
  // The word before it in the subtitle, unless it is an adjective ("un grand…") or a verb ("je le vois").
  if (/\b(adjective|verb|action|describ\w*|colou?r|size|adverb|connecting|pronoun|preposition)\b/i.test(note) || !note) return '';
  const line = letters(fr);
  const at = line.search(new RegExp(`(?<![\\p{L}])${word}(?![\\p{L}])`, 'iu'));
  if (at < 0) return '';
  const before = line.slice(0, at);
  if (FEMININE.test(before)) return 'f';
  const m = MASCULINE.exec(before);
  return m && !(VOWEL.test(head) && /^[mts]on$/i.test(m[1])) ? 'm' : '';
}

const trimmed = (s) => plain(String(s || '')).replace(/^[\s"“”«».,;:!?()…—–-]+|[\s"“”«».,;:!?()…—–-]+$/g, '');

/**
 * The form for the text you selected in an explanation: { fr, en, say, noun }.
 * noun: true (it has its article), false (surely none), null (say which it is).
 * line: the subtitle, { fr, en }.
 */
export function suggest(selected, explanation = '', line = {}) {
  const items = readItems(explanation);
  // A whole line of the list was selected: "vois (vwah) — "see" — …".
  const row = /^\s*[^(—–]+?\s*\([^)]+\)\s*(?:[:—–-]|$)/.test(selected) ? readItems(`- ${plain(selected)}`)[0] : null;
  const fr = trimmed(row ? row.head : selected);
  const { article, rest } = splitArticle(fr);
  const find = (s) => items.find((i) => fold(i.head) === fold(s));
  let item = find(fr);
  const noun = !item && article ? find(rest) : null;
  const words = fr.split(/\s+/);
  let { say = '', en = '' } = item || row || {};
  if (noun) {
    const small = find(article);
    say = small?.say ? `${small.say} ${noun.say}` : noun.say;
    en = noun.en;
  } else if (!item && !row) {
    if (fr && fold(fr) === fold(line.fr)) en = line.en || '';
    // Word by word: the pronunciations in a row.
    const parts = words.map(find);
    if (words.length > 1 && parts.every((p) => p?.say)) say = parts.map((p) => p.say).join(' ');
    if (words.length === 1) item = items.find((i) => i.head.split(/[\s']+/).some((w) => fold(w) === fold(fr)));
    if (words.length === 1 && item) [say, en] = [item.say, item.en];
  }
  if (article) return { fr, en, say, noun: true };
  if (words.length > 1) return { fr, en, say, noun: false };
  const about = item || row;
  // The capital of the first word of a sentence goes, that of a name stays.
  const base = fold(line.fr).split(/[ ']/)[0] === fold(fr) && !/\b(name|country|city|proper)\b/i.test(about?.note || '') ? fr[0].toLowerCase() + fr.slice(1) : fr;
  const gender = about ? genderOf(fr, about.note, { text: explanation, fr: line.fr }) : '';
  if (gender) {
    const full = withArticle(base, gender === 'm' ? 'un' : 'une', true);
    return { fr: full, en, say: withArticleSound(say, '', splitArticle(full).article), noun: true };
  }
  const other = SMALL.has(fr.toLowerCase()) || /\b(verb|action|adjective|adverb|describ\w*|colou?r word|size word|pronoun|preposition|connecting word)\b/i.test(about?.note || '');
  return { fr: base, en, say, noun: other ? false : null };
}

/** Puts another article before the word. auto: le or la, but un or une before a vowel, where l' would hide the gender. */
export function withArticle(text, article, auto = false) {
  const { rest } = splitArticle(text);
  if (!article) return rest;
  const a = auto && !VOWEL.test(rest) ? { un: 'le', une: 'la' }[article] || article : article;
  return `${a} ${rest}`;
}

/** How the articles sound, in the style of the explanations. */
const SOUNDS = { le: 'luh', la: 'lah', les: 'lay', un: 'uhn', une: 'oon', des: 'day' };
/** The pronunciation after the article was changed: "luh fuh" for "fuh". What you typed yourself stays. */
export function withArticleSound(say, from, to) {
  if (!say) return '';
  const old = SOUNDS[from];
  const bare = old && say.toLowerCase().startsWith(`${old} `) ? say.slice(old.length + 1) : say;
  return SOUNDS[to] ? `${SOUNDS[to]} ${bare}` : bare;
}
