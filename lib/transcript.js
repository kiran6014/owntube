// Automatic A-B loops: one loop per subtitle line, or lines joined into
// sentences (the person chooses), from subtitles (.srt / .vtt) or
// from a transcript with timestamps pasted as text (for example YouTube's
// "Show transcript" panel, copied). Nothing is downloaded from YouTube: you
// paste or upload the text yourself.

const MIN_LOOP = 1.2; // seconds; shorter sentences are merged with the next one
const MAX_LOOP = 20; // seconds; a long stretch without a full stop is cut here
const SENTENCE_END = /[.!?…。！？]["»”’)\]]*$/;

/** "1:02:03.5", "02:03", "00:00:01,000" or "83" → seconds, or null. */
export function parseStamp(text) {
  const t = String(text).trim().replace(',', '.');
  if (!/^\d{1,3}(:\d{1,2}){0,2}(\.\d+)?$/.test(t)) return null;
  return t.split(':').reduce((acc, p) => acc * 60 + Number(p), 0);
}

const clean = (s) =>
  s
    .replace(/<[^>]+>/g, '') // VTT tags like <c> or <00:00:01.000>
    .replace(/\{\\[^}]*\}/g, '') // SRT/ASS styling
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

/** Cues from SRT or WebVTT text: [{ a, b, text }]. */
export function parseSubtitles(text) {
  const cues = [];
  const blocks = String(text).replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const m = lines[i].match(/([\d:.,]+)\s*-->\s*([\d:.,]+)/);
    if (!m) continue;
    const a = parseStamp(m[1]);
    const b = parseStamp(m[2]);
    const body = clean(lines.slice(i + 1).join(' '));
    if (a === null || b === null || b <= a || !body) continue;
    cues.push({ a, b, text: body });
  }
  // Auto-generated captions repeat the previous line in "rolling" cues: drop exact repeats.
  return cues.filter((c, i) => i === 0 || c.text !== cues[i - 1].text).sort((x, y) => x.a - y.a);
}

/**
 * Cues from a pasted transcript. Accepts a timestamp at the start of a line
 * ("0:05 Bonjour", "[00:05] Bonjour", "(0:05) Bonjour") or on its own line
 * followed by the text (how YouTube's transcript panel copies).
 * Each cue ends where the next one starts; the last one ends at `duration`.
 */
export function parseTranscript(text, duration = null) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
  const starts = [];
  let current = null;
  for (const line of lines) {
    const m = line.match(/^[[(]?(\d{1,3}(?::\d{1,2}){1,2}(?:[.,]\d+)?)[\])]?\s*(?:[-–:]\s*)?(.*)$/);
    const at = m ? parseStamp(m[1]) : null;
    if (at !== null) {
      current = { a: at, text: clean(m[2] || '') };
      starts.push(current);
    } else if (current) {
      current.text = clean(`${current.text} ${line}`);
    }
  }
  const cues = starts.filter((c) => c.text).sort((x, y) => x.a - y.a);
  return cues.map((c, i) => {
    const next = cues[i + 1]?.a;
    const guess = c.a + Math.min(8, Math.max(1.5, c.text.split(' ').length * 0.45));
    const b = next !== undefined && next > c.a ? next : duration && duration > c.a ? Math.min(duration, guess) : guess;
    return { a: c.a, b, text: c.text };
  });
}

/** Subtitles or transcript, whichever the text is. */
export function parseCues(text, duration) {
  return /-->/.test(text) ? parseSubtitles(text) : parseTranscript(text, duration);
}

/**
 * Joins cues into sentences: a loop ends at a full stop, question or
 * exclamation mark. Very short sentences join the next one, and very long
 * stretches without punctuation are cut at about MAX_LOOP seconds.
 */
export function sentenceLoops(cues, { min = MIN_LOOP, max = MAX_LOOP } = {}) {
  const loops = [];
  let cur = null;
  const flush = () => {
    if (cur && cur.b - cur.a >= 0.3) loops.push({ a: round(cur.a), b: round(cur.b), label: label(cur.text) });
    cur = null;
  };
  for (const c of cues) {
    if (cur && c.a - cur.b > 3) flush(); // a long silence also ends a sentence
    if (!cur) cur = { ...c };
    else {
      cur.b = Math.max(cur.b, c.b);
      cur.text = `${cur.text} ${c.text}`;
    }
    const long = cur.b - cur.a;
    if ((SENTENCE_END.test(cur.text) && long >= min) || long >= max) flush();
  }
  // A short tail joins the loop before it.
  if (cur && cur.b - cur.a < min && loops.length) {
    const last = loops[loops.length - 1];
    last.b = round(Math.max(last.b, cur.b));
    last.label = label(`${last.label} ${cur.text}`);
    cur = null;
  }
  flush();
  return loops;
}

/**
 * One loop per subtitle line, exactly as timed in the file: nothing is joined
 * (lines shorter than 0.3 s are left out).
 */
export function lineLoops(cues) {
  return cues.filter((c) => c.b - c.a >= 0.3).map((c) => ({ a: round(c.a), b: round(c.b), label: label(c.text) }));
}

/** 'lines' (one loop per subtitle line) or 'sentences' (lines joined into sentences). */
export const loopsFrom = (cues, mode) => (mode === 'sentences' ? sentenceLoops(cues) : lineLoops(cues));

const round = (n) => Math.round(n * 100) / 100;
function label(text) {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > 80 ? `${t.slice(0, 77).trimEnd()}…` : t;
}
