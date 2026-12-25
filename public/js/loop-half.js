// Playing half of a loop: these loops say a sentence in French, then in English,
// with a silence in the middle. So one half can be played while you guess the
// other. Used by the watch page and by the phone app.
import { answerOf } from './test-core.js';

/** half: 'all', 'first' (French) or 'second' (English). */
export const HALVES = ['all', 'first', 'second'];
export const halfFrom = (v) => (HALVES.includes(v) ? v : 'all');

/** The stretch that is played: { a, b }. */
export function spanOf({ a, b }, half) {
  const middle = (a + b) / 2;
  return { a: half === 'second' ? middle : a, b: half === 'first' ? middle : b };
}

/** What you hear and what you guess, as keys of captionOf(); null for whole loops. */
export function guessOf(half) {
  if (half === 'first') return { heard: 'fr', hidden: 'en', name: 'English' };
  if (half === 'second') return { heard: 'en', hidden: 'fr', name: 'French' };
  return null;
}

/**
 * The text of a loop for reading along: { fr, en, sure }. A test only asks loops
 * whose French is known for certain; here the loop's name will do as well (one
 * that was cut off with "…", or one you typed). "Sentence 4" is no text.
 */
export function captionOf(loop) {
  const known = answerOf(loop);
  if (known.fr || known.en) return { ...known, sure: true };
  const label = String(loop.label || '').trim();
  if (!label || /^(sentence|loop) \d+$/i.test(label)) return { fr: '', en: '', sure: false };
  const [fr, ...rest] = label.split(' — ');
  return { fr: fr.trim(), en: rest.join(' — ').trim(), sure: false };
}
