// What a picture of a subtitle says, from Tesseract's answer. Without a screen,
// so the server tests can import it.

/** A line read with less certainty than this is not kept. */
const SURE = 60;

// Subtitles have no "|": the reader means a capital I.
const clean = (text) => text.replace(/\|/g, 'I').replace(/\s+/g, ' ').trim().slice(0, 500);

/**
 * The subtitle in a strip of the picture, or '' when it can't be read well.
 * `height` is the strip's; `bottom` tells which strip it is. The other edge of
 * the strip can cut through the scene, which is then read as a line of nonsense.
 * It says nothing about the subtitle, and must not count: beside a short line
 * it would pull the average down, beside a long one it would be saved with it.
 */
export function subtitleOf(data, { height, bottom }) {
  const lines = (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines)).filter((l) => l.text.trim());
  const cutOff = ({ bbox }) => (bottom ? bbox.y0 <= height * 0.02 : bbox.y1 >= height * 0.98);
  const kept = lines.filter((l) => l.confidence >= SURE || !cutOff(l));
  const words = kept.flatMap((l) => l.words);
  const confidence = words.reduce((sum, w) => sum + w.confidence, 0) / (words.length || 1);
  const text = clean(kept.map((l) => l.text).join(' '));
  return confidence >= SURE && /\p{L}.*\p{L}/u.test(text) ? text : '';
}
