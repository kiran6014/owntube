// Loop tests, the parts without a screen: the answer text of a loop, which
// loops a test asks, how long it takes and when a missed loop comes back. The
// server tests import this too.
import { shuffle, splitSentences, words } from './grade.js';

export const TEST_MODES = {
  fr: 'Write the French (English shown after)',
  both: 'Write the French and the English',
  gap: 'Fill the gap (write the missing words)',
  meaning: 'Meaning check (pick the English, 4 choices)',
  order: 'Put the lines in order',
};
/** Short names, for the Dashboard and the list of recent tests. */
export const TEST_SHORT = { fr: 'French', both: 'French + English', gap: 'Fill the gap', meaning: 'Meaning', order: 'In order' };
/** A loop scored below this was missed. */
export const PASS = 80;

const EN = new Set("the an i my is are was were to and of in he she it we you they his her our with but not do does have has one day very this that will can be so now let's what who how when where which your their its then".split(' '));
const FR = new Set("je tu il elle nous vous ils elles le la les un une des du de et est sont à au aux dans sur avec pour pas ne que qui mais où ce cette ces mon ma mes ton ta son sa ses très".split(' '));

function looksEnglish(text) {
  if (/[éèêëàâîïôùûüçœ]/i.test(text)) return false;
  const list = words(text).map((w) => w.toLowerCase());
  return list.filter((w) => EN.has(w)).length > list.filter((w) => FR.has(w)).length;
}

/**
 * The right answer for one loop: { fr, en }. Text saved on the loop wins.
 * Otherwise its name is used when it is caption text: a whole line (not cut
 * off with "…"), made by a tool or written as "French — English".
 */
export function answerOf(loop) {
  if (loop.fr || loop.en) return { fr: loop.fr || '', en: loop.en || '' };
  const label = String(loop.label || '').trim();
  const none = { fr: '', en: '' };
  if (!label || label.endsWith('…') || /^Sentence \d+$/i.test(label)) return none;
  const [fr, ...rest] = label.split(' — ');
  if (rest.length) return { fr: fr.trim(), en: rest.join(' — ').trim() };
  if (!loop.auto) return none;
  return looksEnglish(label) ? { fr: '', en: label } : { fr: label, en: '' };
}

/** A loop can be asked when its French is known. */
export const testable = (loop) => Boolean(answerOf(loop).fr);

/** Seconds one loop takes: listening a few times, then answering and checking. */
export function loopSeconds(loop, mode) {
  const { fr, en } = answerOf(loop);
  const long = loop.b - loop.a;
  if (mode === 'gap') return Math.round(15 + 3 * long);
  if (mode === 'meaning') return Math.round(12 + 2 * long);
  if (mode === 'order') return Math.round(8 + 2 * long);
  return Math.round(20 + 3 * long + 4 * words(fr).length + (mode === 'both' ? 3 * words(en).length : 0));
}

/** A loop of a video whose subtitles were read: only its saved French is asked. */
export const subtitled = (video) => (video.textVerified ? (video.loops || []).filter((l) => l.fr) : []);

const same = (x, y) => x.trim().toLowerCase() === y.trim().toLowerCase();

/**
 * The loops of a video that `mode` can ask, in video order. A video can be
 * tested once its subtitles were read (💬), or once it is marked test eligible
 * (🎓) and its loops have text.
 */
export function loopsFor(video, mode) {
  let loops = subtitled(video);
  if (!video.textVerified && video.testEligible) loops = (video.loops || []).filter((l) => testable(l) || (mode === 'meaning' && answerOf(l).en));
  loops = [...loops].sort((x, y) => x.a - y.a);
  if (mode === 'meaning') {
    const withEnglish = loops.filter((l) => answerOf(l).en);
    // Four choices need four different lines.
    return new Set(withEnglish.map((l) => answerOf(l).en.trim().toLowerCase())).size >= 4 ? withEnglish : [];
  }
  return mode === 'order' && loops.length < 3 ? [] : loops;
}

/** Cuts loops that follow one another into groups of 3 to 5 ("Put the lines in order"). */
export function groupLoops(loops) {
  const out = [];
  let at = 0;
  while (at < loops.length) {
    const left = loops.length - at;
    const take = left === 5 || left === 3 ? left : left === 6 ? 3 : 4;
    if (left < 3) break; // only when there are fewer than 3 loops in all
    out.push(loops.slice(at, at + take));
    at += take;
  }
  return out;
}

/** What a test asks at a time, for one video: { videoId, loops } with one loop, or a group to order. */
export const unitsOf = (video, mode) =>
  (mode === 'order' ? groupLoops(loopsFor(video, mode)) : loopsFor(video, mode).map((l) => [l])).map((loops) => ({ videoId: video.id, loops }));

/** Four English lines, one right: the others are loops of the same video, similar in length. */
export function meaningChoices(loop, loops, rand = Math.random) {
  const right = answerOf(loop).en;
  const others = [];
  for (const l of shuffle(loops, rand)) {
    const { en } = answerOf(l);
    if (en && !same(en, right) && !others.some((x) => same(x, en))) others.push(en);
  }
  others.sort((x, y) => Math.abs(x.length - right.length) - Math.abs(y.length - right.length));
  // From the six closest, so the same loop does not always bring the same choices.
  return shuffle([right, ...shuffle(others.slice(0, 6), rand).slice(0, 3)], rand);
}

// ---------- spaced replay ----------

/** Days until a missed loop comes back, after 0, 1, 2… right answers in a row since. */
const REPLAY_DAYS = [0, 1, 3, 7, 14];
const skillOf = (mode) => (mode === 'both' ? 'fr' : mode); // both are the same dictation

/**
 * How each loop went, from the saved results (oldest first):
 * Map "videoId/loopId" → { score, at, missed, streak }. With `mode`, only that
 * kind of test counts: picking the meaning says nothing about spelling.
 */
export function historyOf(results, mode = null) {
  const map = new Map();
  for (const r of results) {
    if (mode && skillOf(r.mode) !== skillOf(mode)) continue;
    for (const i of r.items || []) {
      const key = `${i.videoId}/${i.loopId}`;
      const h = map.get(key) || { missed: false, streak: 0 };
      const ok = i.score >= PASS;
      map.set(key, { score: i.score, at: r.date, missed: h.missed || !ok, streak: ok ? h.streak + 1 : 0 });
    }
  }
  return map;
}

/** A loop you once missed is due again now. Right five times in a row: learnt, no more. */
export function isDue(h, now = Date.now()) {
  if (!h?.missed || h.streak >= REPLAY_DAYS.length) return false;
  // Half a day of slack, so "tomorrow" does not depend on the hour.
  return h.streak === 0 || now - Date.parse(h.at) >= (REPLAY_DAYS[h.streak] - 0.5) * 864e5;
}

/**
 * The units (see unitsOf) to ask. length: 'third' (a third of them), 'all',
 * { count } or { minutes }, in loops. which:
 *  'mix'    - loops never asked and missed loops that are due come first
 *  'due'    - only missed loops that are due
 *  'repeat' - only loops already asked in any mode, in random order
 * `tested` is the history of all modes, `history` that of this mode.
 */
export function pickUnits(units, { length = 'third', mode = 'fr', which = 'mix', history = new Map(), tested = history, now = Date.now(), rand = Math.random } = {}) {
  const any = (u, test) => u.loops.some((l) => test(`${u.videoId}/${l.id}`));
  const due = (u) => any(u, (k) => isDue(history.get(k), now));
  const from = which === 'repeat' ? units.filter((u) => any(u, (k) => tested.has(k))) : which === 'due' ? units.filter(due) : units;
  const ranked = from
    .map((unit) => ({ unit, rank: (which !== 'mix' || due(unit) || any(unit, (k) => !history.has(k)) ? 0 : 1) + rand() }))
    .sort((x, y) => x.rank - y.rank)
    .map((x) => x.unit);
  if (length === 'all') return ranked;
  if (length === 'third') return ranked.slice(0, Math.ceil(ranked.length / 3));
  const out = [];
  let used = 0;
  for (const unit of ranked) {
    const cost = length.count ? unit.loops.length : unit.loops.reduce((n, l) => n + loopSeconds(l, mode), 0);
    if (out.length && used + cost > (length.count ? Math.floor(length.count) : length.minutes * 60)) break;
    used += cost;
    out.push(unit);
  }
  return out;
}

// ---------- splitting a loop's text ----------

/** A first guess of where a line splits when its loop is cut at `share` (0-1) of its time. */
export function splitText(text, share) {
  const t = String(text || '').trim();
  const list = t.split(/\s+/).filter(Boolean);
  if (list.length < 2) return [t, ''];
  // The nearest end of a sentence or clause wins over the nearest word.
  const at = (i) => list.slice(0, i).join(' ').length / t.length;
  const ends = new Set();
  let n = 0;
  for (const s of splitSentences(t)) ends.add((n += s.split(/\s+/).length));
  let best = 1;
  let cost = Infinity;
  for (let i = 1; i < list.length; i += 1) {
    if (/^[?!:;»]+$/.test(list[i])) continue; // French puts a space before these
    const bonus = ends.has(i) ? 0.3 : /[,;:]$/.test(list[i - 1]) ? 0.12 : 0;
    const c = Math.abs(at(i) - share) - bonus;
    if (c < cost) [best, cost] = [i, c];
  }
  return [list.slice(0, best).join(' '), list.slice(best).join(' ')];
}
