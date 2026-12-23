// Loop dictation, the parts without a screen: the answer text of a loop, which
// loops a test asks and how long it takes. The server tests import this too.
import { words } from './grade.js';

export const TEST_MODES = { fr: 'Write the French (English shown after)', both: 'Write the French and the English' };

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

/** Seconds one loop takes: listening a few times, then writing and checking. */
export function loopSeconds(loop, mode) {
  const { fr, en } = answerOf(loop);
  return Math.round(20 + 3 * (loop.b - loop.a) + 4 * words(fr).length + (mode === 'both' ? 3 * words(en).length : 0));
}

/** A loop of a video whose subtitles were read: only its saved French is asked. */
export const subtitled = (video) => (video.textVerified ? (video.loops || []).filter((l) => l.fr) : []);

/**
 * The loops to ask. pool: [{ videoId, loop }]. length: 'third' (a third of
 * them), 'all', { count } or { minutes }. Loops never asked or missed last time
 * come first, unless `which` is 'repeat': then only loops already asked, in random
 * order. `last` maps "videoId/loopId" to the latest score.
 */
export function pickLoops(pool, { length = 'third', mode = 'fr', which = 'mix', last = new Map(), rand = Math.random } = {}) {
  const asked = (item) => last.has(`${item.videoId}/${item.loop.id}`);
  const ranked = (which === 'repeat' ? pool.filter(asked) : pool)
    .map((item) => {
      const score = last.get(`${item.videoId}/${item.loop.id}`);
      return { item, rank: (which === 'repeat' || score === undefined || score < 80 ? 0 : 1) + rand() };
    })
    .sort((x, y) => x.rank - y.rank)
    .map((x) => x.item);
  if (length === 'all') return ranked;
  if (length === 'third') return ranked.slice(0, Math.ceil(ranked.length / 3));
  if (length.count) return ranked.slice(0, Math.max(1, Math.floor(length.count)));
  const out = [];
  let seconds = 0;
  for (const item of ranked) {
    seconds += loopSeconds(item.loop, mode);
    if (out.length && seconds > length.minutes * 60) break;
    out.push(item);
  }
  return out;
}
