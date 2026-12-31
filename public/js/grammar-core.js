// The grammar lessons without a screen: how the rules are written, how an answer
// is checked, when a missed question comes back, and what is left in a topic.
// The server (lib/grammar.js) uses it too.
import { gradeSentence } from './grade.js';
import { INTERVALS, afterAnswer, fold, markAccents } from './vocab-core.js';

export { INTERVALS };
export const GAP = '____';
export const KINDS = ['gap', 'write', 'match'];

// ---------- the rules of a topic ----------

/**
 * Rules are plain text, one block per line:
 *   "# heading", "! something to watch out for", "> français = English",
 *   "| cell | cell" (a table; "|| cell | cell" is its heading row), or a paragraph.
 * Returns [{ type: 'heading'|'tip'|'text', text } | { type: 'example', fr, en } | { type: 'table', head, rows }].
 */
export function readRules(text) {
  const blocks = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line[0] === '|') {
      const head = line.startsWith('||');
      const cells = line.slice(head ? 2 : 1).split('|').map((c) => c.trim());
      let table = blocks.at(-1);
      if (table?.type !== 'table' || head) blocks.push((table = { type: 'table', head: null, rows: [] }));
      if (head) table.head = cells;
      else table.rows.push(cells);
    } else if (line.startsWith('# ')) blocks.push({ type: 'heading', text: line.slice(2).trim() });
    else if (line.startsWith('! ')) blocks.push({ type: 'tip', text: line.slice(2).trim() });
    else if (line.startsWith('> ')) {
      const at = line.indexOf(' = ');
      blocks.push(at < 0 ? { type: 'example', fr: line.slice(2).trim(), en: '' } : { type: 'example', fr: line.slice(2, at).trim(), en: line.slice(at + 3).trim() });
    } else blocks.push({ type: 'text', text: line });
  }
  return blocks;
}
/** "a **bold** and an *italic* word" → [[text, '' | 'b' | 'i']]. */
export function readMarks(text) {
  const out = [];
  let at = 0;
  for (const m of String(text || '').matchAll(/\*\*(.+?)\*\*|\*(.+?)\*/g)) {
    if (m.index > at) out.push([text.slice(at, m.index), '']);
    out.push(m[1] ? [m[1], 'b'] : [m[2], 'i']);
    at = m.index + m[0].length;
  }
  if (at < String(text || '').length) out.push([text.slice(at), '']);
  return out;
}

// ---------- checking an answer ----------

/** The two sides of the gap, without the verb in brackets behind it: "Je ____ (finir) tôt." → ["Je ", " tôt."]. */
function around(q) {
  const [before, after = ''] = q.split(GAP);
  return [before.replace(/^\([^)]*\)\s*/, ''), after.replace(/^\s*\([^)]*\)/, '').replace(/\s*\((?:à|de)\)\s*$/, '')];
}
/** The sentence with the answer in its place. */
export function wholeOf(item, answer = item.a[0]) {
  if (!item.q.includes(GAP)) return answer;
  const [before, after] = around(item.q);
  // "Je ____ (avoir)" has two answers: "ai" and "J’ai".
  const elided = /^j[’']/i.test(answer) && /\bje\s*$/i.test(before);
  const start = elided ? before.replace(/\bje\s*$/i, '') : /[’']\s*$/.test(before) ? before.trimEnd() : before;
  return `${start}${/[’']$/.test(answer) ? answer + after.trimStart() : answer + after}`.replace(/\s+([.,?!-])/g, '$1').replace(/\s+/g, ' ').trim();
}

/** Compared word by word; what is before an apostrophe is a word too. */
const spaced = (s) => fold(s).replace(/'/g, "' ").trim();
const words = (s) => spaced(s).split(' ').filter(Boolean);
/** In a gap you may write the words around it too: "nous parlons", or the whole sentence. */
function fits(item, answer, typed) {
  const mine = fold(typed);
  const right = fold(answer);
  if (!mine) return false;
  if (mine === right || (right.endsWith("'") && mine === right.slice(0, -1))) return true;
  if (!item.q.includes(GAP)) return false;
  const whole = wholeOf(item, answer);
  if (mine === fold(whole)) return true;
  const [before, after] = around(item.q).map(words);
  const [a, b] = [` ${spaced(typed)} `, spaced(answer).replace(/^j' (?=.)/, '')];
  const at = a.indexOf(` ${b} `);
  if (at < 0) return false;
  const [left, rest] = [a.slice(0, at).trim(), a.slice(at + b.length + 1).trim()];
  return ` ${before.join(' ')}`.endsWith(left ? ` ${left}` : '') && `${after.join(' ')} `.startsWith(rest ? `${rest} ` : '');
}
const exact = (s) => s.normalize('NFC').toLowerCase().replace(/[’ʼ`´‘]/g, "'").replace(/[^\p{L}\p{N}']+/gu, ' ').trim();

/**
 * { ok, accents, right, marks, ops }. right: the accepted answer nearest to what you wrote.
 * Accents are forgiven but shown (`marks`), except where they are what is practised (strict).
 */
export function checkItem(item, typed, { strict = false } = {}) {
  const clean = String(typed || '').trim();
  const hits = item.a.filter((a) => fits(item, a, clean));
  if (hits.length) {
    // Of several right answers, the one with the same accents.
    const mine = exact(clean);
    const same = hits.find((a) => mine.includes(exact(a)) || exact(a) === `${mine}'`);
    if (same) return { ok: true, accents: false, right: same, marks: null, ops: null };
    const right = hits[0];
    return { ok: !strict, accents: true, right, marks: fold(right) === fold(clean) ? markAccents(right, clean) : null, ops: null };
  }
  const near = item.a.map((a) => ({ a, g: gradeSentence(a, clean) })).sort((x, y) => y.g.points / y.g.total - x.g.points / x.g.total)[0];
  return { ok: false, accents: false, right: item.a[0], ...(near && near.g.points > 0 ? { right: near.a } : {}), marks: null, ops: item.q.includes(GAP) ? null : near?.g.ops || null };
}

// ---------- when a question comes back ----------

/**
 * The record of a question after an answer: { level, due, ok, day }.
 * Right the first time: done, it does not come back. Missed: tomorrow, then after
 * 3, 7, 14, 30 and 60 days, each time it is right on its day. A right answer
 * before its day leaves the day as it is.
 */
export function afterTry(rec, ok, day) {
  if (!ok) return { ...afterAnswer(0, false, day), ok: false, day };
  if (!rec?.due) return { level: rec?.level || 0, due: '', ok: true, day };
  if (rec.due > day) return { level: rec.level, due: rec.due, ok: true, day };
  return { ...afterAnswer(rec.level, true, day), ok: true, day };
}

export const itemsOf = (topic) => topic.exercises.flatMap((exercise) => exercise.items.map((item) => ({ topic, exercise, item })));
/** The missed questions of today: [{ topic, exercise, item }], the longest waiting first. */
export function dueItems(topics, answers, day) {
  return topics.flatMap(itemsOf).filter(({ item }) => answers[item.id]?.due && answers[item.id].due <= day)
    .sort((x, y) => (answers[x.item.id].due < answers[y.item.id].due ? -1 : answers[x.item.id].due > answers[y.item.id].due ? 1 : 0));
}
/** { all, done, open (missed, still coming back), right (at the last answer) } of some items. */
export function progressOf(items, answers) {
  const seen = items.map((i) => answers[(i.item || i).id]).filter(Boolean);
  return { all: items.length, done: seen.length, open: seen.filter((r) => r.due).length, right: seen.filter((r) => r.ok).length };
}
/** The first topic with questions you have not answered. */
export const nextTopic = (topics, answers) => topics.find((t) => progressOf(itemsOf(t), answers).done < itemsOf(t).length) || null;
