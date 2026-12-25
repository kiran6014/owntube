// The subtitle text of a loop, for reading along.
import { answerOf } from '/js/test-core.js';

/**
 * { fr, en, sure }. A test only asks loops whose French is known for certain;
 * for reading along the loop's name will do as well (one that was cut off with
 * "…", or one you typed). "Sentence 4" is no text.
 */
export function captionOf(loop) {
  const known = answerOf(loop);
  if (known.fr || known.en) return { ...known, sure: true };
  const label = String(loop.label || '').trim();
  if (!label || /^(sentence|loop) \d+$/i.test(label)) return { fr: '', en: '', sure: false };
  const [fr, ...rest] = label.split(' — ');
  return { fr: fr.trim(), en: rest.join(' — ').trim(), sure: false };
}
