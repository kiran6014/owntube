// Auto loops from YouTube captions and chapters (2026-12-21).
//
// For a YouTube video whose description lists chapters, the chapter whose
// title contains words like "English Translation" is found, and one loop is
// made per caption line in that chapter: from the line's start to the next
// line's start (the last one ends where the chapter ends). In those videos
// each line is one slide with the French spoken and the English on screen, so
// a loop holds both.
//
// Captions come from the person's own browser on youtube.com (the loop helper
// bookmark, public/js/loop-bookmarklet.js): YouTube only hands captions to
// its own player, so a server cannot fetch them. Nothing is downloaded but the
// caption text; the video and its sound never leave YouTube.

export const DEFAULT_SETTINGS = Object.freeze({
  // A chapter is used when its title contains one of these (case and accents ignored).
  chapterMatch: ['English Translation'],
  // Caption languages to use, in order of preference.
  languages: ['fr'],
  // Fewer loops than this: the video is skipped (captions probably missing).
  minLoops: 3,
  // A loop longer than this means a caption line is missing: the video is skipped.
  maxLoopSeconds: 60,
  // A loop shorter than this joins the loop before it (slides last 5–15 s).
  minLoopSeconds: 3,
  // Every loop boundary is moved by this many seconds (+ later, - earlier) when loops are made.
  shiftSeconds: 0,
});

const words = (list, max) =>
  (Array.isArray(list) ? list : typeof list === 'string' ? list.split(',') : [])
    .map((s) => String(s).trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, max);

const within = (v, lo, hi, def) => (Number.isFinite(Number(v)) && Number(v) >= lo && Number(v) <= hi ? Number(v) : def);

export function cleanSettings(raw = {}) {
  const d = DEFAULT_SETTINGS;
  const match = words(raw.chapterMatch, 10);
  const langs = words(raw.languages, 5)
    .map((l) => l.toLowerCase())
    .filter((l) => /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/.test(l));
  return {
    chapterMatch: match.length ? match : [...d.chapterMatch],
    languages: langs.length ? langs : [...d.languages],
    minLoops: Math.round(within(raw.minLoops, 1, 100, d.minLoops)),
    maxLoopSeconds: within(raw.maxLoopSeconds, 10, 600, d.maxLoopSeconds),
    minLoopSeconds: within(raw.minLoopSeconds, 0.3, 10, d.minLoopSeconds),
    shiftSeconds: Math.round(within(raw.shiftSeconds, -5, 5, d.shiftSeconds) * 100) / 100,
  };
}

/** "3:33", "03:33", "1:02:03" → seconds, or null. */
function stamp(t) {
  if (!/^\d{1,2}(:\d{2}){1,2}$/.test(t)) return null;
  return t.split(':').reduce((acc, p) => acc * 60 + Number(p), 0);
}

/**
 * Chapters from a video description: lines that start (or end) with a time,
 * like "03:33 Listen and practice French with English Translation".
 * Each chapter ends where the next one starts; the last ends at `duration`.
 */
export function parseChapters(description, duration = null) {
  const found = [];
  for (const raw of String(description || '').split(/\r?\n/)) {
    const line = raw.trim();
    let m = line.match(/^[[(]?(\d{1,2}(?::\d{2}){1,2})[\])]?\s*[-–—:|•.]?\s*(.+)$/);
    let t = m ? stamp(m[1]) : null;
    let title = m ? m[2] : '';
    if (t === null) {
      m = line.match(/^(.+?)\s*[-–—:|•]?\s*[[(]?(\d{1,2}(?::\d{2}){1,2})[\])]?$/);
      t = m ? stamp(m[2]) : null;
      title = m ? m[1] : '';
    }
    title = title.replace(/\s+/g, ' ').trim();
    if (t === null || !title) continue;
    found.push({ start: t, title: title.slice(0, 200) });
  }
  // Keep the first run of times that go up (a description can repeat a list).
  const chapters = [];
  for (const c of found) {
    if (chapters.length && c.start <= chapters[chapters.length - 1].start) break;
    chapters.push(c);
  }
  const dur = Number(duration) > 0 ? Number(duration) : null;
  return chapters.map((c, i) => ({ ...c, end: chapters[i + 1]?.start ?? dur }));
}

const fold = (s) =>
  String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** The first chapter whose title contains one of `match`, or null. */
export function pickChapter(chapters, match) {
  const wanted = (match || []).map(fold).filter(Boolean);
  return chapters.find((c) => wanted.some((w) => fold(c.title).includes(w))) || null;
}

/** Cues from YouTube's caption format "json3": [{ a, b, text }] in seconds. */
export function cuesFromJson3(json) {
  const out = [];
  for (const e of json?.events || []) {
    if (!Array.isArray(e.segs)) continue;
    const text = e.segs
      .map((s) => s.utf8 || '')
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;
    const a = Number(e.tStartMs) / 1000;
    if (!Number.isFinite(a)) continue;
    out.push({ a, b: (Number(e.tStartMs) + (Number(e.dDurationMs) || 0)) / 1000, text });
  }
  return out.sort((x, y) => x.a - y.a);
}

/** Cues sent by the browser: checked and cleaned. */
export function cleanCues(list) {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, 10000)
    .map((c) => ({ a: Number(c?.a), b: Number(c?.b), text: typeof c?.text === 'string' ? c.text.replace(/\s+/g, ' ').trim().slice(0, 500) : '' }))
    .filter((c) => Number.isFinite(c.a) && c.a >= 0 && c.a < 86400 && c.text)
    .map((c) => ({ ...c, b: Number.isFinite(c.b) && c.b > c.a ? c.b : c.a }))
    .sort((x, y) => x.a - y.a);
}

// "[Musique]", "[Music]", "(applaudissements)": a tag, not a spoken line.
const isTag = (text) => /^[[(♪][^\])]*[\])♪]?$/.test(text.trim()) || /^♪+$/.test(text.trim());

const round = (n) => Math.round(n * 100) / 100;
const label = (t) => (t.length > 80 ? `${t.slice(0, 77).trimEnd()}…` : t);

// First letter is a capital: a new sentence (only newer auto captions have capitals).
const startsUpper = (t) => {
  const ch = t.replace(/^[\s"'«“‘(\[¿¡-]+/, '').charAt(0);
  return ch !== ch.toLowerCase() && ch === ch.toUpperCase();
};

/**
 * One loop per caption line inside the chapter: from its start to the next
 * line's start; the last loop ends at the chapter's end. Tags like [Musique]
 * are left out, and the same line repeated (rolling captions) counts once.
 *
 * Newer YouTube auto captions show a long line in two pieces on screen at the
 * same time ("Aujourd'hui, je veux vous parler de ma" + "journée parfaite.",
 * both leaving the screen together). Such a second piece that starts with a
 * small letter is the same slide, so it joins the line before it.
 * A short piece sharing the screen with the next sentence (often a word the
 * captions caught from the English) and any loop shorter than `minLoopSeconds`
 * join the loop before.
 */
export function chapterLoops(cues, chapter, { minLoopSeconds = DEFAULT_SETTINGS.minLoopSeconds } = {}) {
  const end = chapter.end;
  const lines = [];
  for (const c of cues) {
    if (c.a < chapter.start - 0.05 || (end !== null && c.a >= end - 0.05)) continue;
    if (isTag(c.text)) continue;
    const text = c.text.replace(/\s*[[(](musique|music|applaudissements|applause|rires|laughter)[\])]\s*/gi, ' ').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const last = lines[lines.length - 1];
    if (last && last.text === text) continue;
    const sameWindow = last && c.a < last.b - 0.05 && Math.abs(c.b - last.b) < 0.15;
    if (last && (Math.abs(last.a - c.a) < 0.05 || (sameWindow && !startsUpper(text)))) {
      last.text = `${last.text} ${text}`;
      last.b = Math.max(last.b, c.b);
      continue;
    }
    lines.push({ a: c.a, b: c.b, text });
  }
  // A short piece that shares the screen with the next sentence is usually a word the
  // captions caught from the English read after the French: it belongs to the loop before.
  for (let i = lines.length - 2; i >= 1; i--) {
    const l = lines[i];
    const n = lines[i + 1];
    if (n.a < l.b - 0.05 && Math.abs(n.b - l.b) < 0.15 && n.a - l.a < 4) {
      lines[i - 1].text = `${lines[i - 1].text} ${l.text}`;
      lines.splice(i, 1);
    }
  }
  const loops = lines.map((l, i) => {
    const next = lines[i + 1]?.a;
    const b = next ?? (end !== null ? end : Math.max(l.b, l.a + 2));
    return { a: l.a, b, text: l.text };
  });
  // Very short loops join the loop before them (the first one joins the next).
  const merged = [];
  for (const l of loops) {
    const prev = merged[merged.length - 1];
    if (prev && (l.b - l.a < minLoopSeconds || prev.b - prev.a < minLoopSeconds)) {
      prev.b = l.b;
      prev.text = `${prev.text} ${l.text}`;
    } else merged.push({ ...l });
  }
  return merged.map((l) => ({ a: round(l.a), b: round(l.b), label: label(l.text) }));
}

/**
 * Everything for one video. Returns
 *   { ok: true, chapter, loops }
 *   { ok: false, code, reason, permanent }  permanent: trying again won't help
 * until the description changes.
 */
export function planVideo({ description, duration, cues }, settings = DEFAULT_SETTINGS) {
  const s = cleanSettings(settings);
  const dur = Number(duration) > 0 ? Number(duration) : null;
  const chapters = parseChapters(description, dur);
  if (chapters.length < 2) return { ok: false, permanent: true, code: 'no-chapters', reason: 'The description has no chapter list (lines like “03:33 Chapter title”).' };
  const chapter = pickChapter(chapters, s.chapterMatch);
  if (!chapter) return { ok: false, permanent: true, code: 'no-match', reason: `No chapter title contains “${s.chapterMatch.join('” or “')}”.`, chapters };
  if (dur && chapter.start >= dur) return { ok: false, permanent: true, code: 'chapter-past-end', reason: `The chapter “${chapter.title}” starts at ${clock(chapter.start)}, after the video ends (${clock(dur)}). The description is probably out of date.` };
  if (dur && (chapter.end === null || chapter.end > dur)) chapter.end = dur;
  if (chapter.end === null) return { ok: false, code: 'no-end', reason: `“${chapter.title}” is the last chapter and the video length is unknown, so its end is unknown.` };
  const list = cleanCues(cues);
  if (!list.length) return { ok: false, code: 'no-captions', reason: 'No captions came from YouTube for this video.', chapter };
  let loops = chapterLoops(list, chapter, s);
  if (s.shiftSeconds) {
    const top = dur || Infinity;
    loops = loops.map((l) => ({ a: round(Math.min(top, Math.max(0, l.a + s.shiftSeconds))), b: round(Math.min(top, Math.max(0, l.b + s.shiftSeconds))), label: l.label })).filter((l) => l.b - l.a >= 0.3);
  }
  if (loops.length < s.minLoops) return { ok: false, code: 'too-few', reason: `Only ${loops.length} caption line(s) in ${clock(chapter.start)}–${clock(chapter.end)}; at least ${s.minLoops} are needed.`, chapter, loops };
  const long = loops.find((l) => l.b - l.a > s.maxLoopSeconds);
  if (long) return { ok: false, code: 'gap', reason: `A loop would be ${Math.round(long.b - long.a)} s long (from ${clock(long.a)}): captions seem to be missing there.`, chapter, loops };
  if (loops.length > 500) return { ok: false, code: 'too-many', reason: `${loops.length} loops is more than a video can hold (500).`, chapter };
  return { ok: true, chapter, loops };
}

export function clock(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
