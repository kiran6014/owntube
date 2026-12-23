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
    .map((c) => ({ a: Number(c?.a), b: Number(c?.b), text: typeof c?.text === 'string' ? c.text.replace(/^(?:>>\s*)+/, '').replace(/\s+/g, ' ').trim().slice(0, 500) : '' }))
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
export function chapterLoops(cues, chapter, { minLoopSeconds = DEFAULT_SETTINGS.minLoopSeconds, cutAfter = 0 } = {}) {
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
    let b = next ?? (end !== null ? end : Math.max(l.b, l.a + 2));
    // Captions missing for a long stretch: the loop stops where its own line stops on screen.
    if (cutAfter && b - l.a > cutAfter) b = Math.min(b, Math.max(l.b, l.a + 2));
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

// ---------- videos whose only captions are English ----------
// Some videos have no French caption track: YouTube hears the whole video as
// English, so its (auto) English captions hold the French lines as YouTube
// spelled them and the English translation, mixed. Each loop then is one
// French line plus its English line, and ends at the end of the English line.

const EN_WORDS = new Set(
  "the an i i'm i'll i've my is are was were to and of in at he she it we you they his her him them our us with for but not do does did have has had one day very little about every many too there here this that will can cannot am be go get from by so now let's story finally sometimes more please what who how when where which your their its if then than also after before time first last again always never home work".split(' '),
);
const FR_WORDS = new Set(
  "je j' tu il elle nous vous ils elles le la les l' un une des du de d' et est sont à au aux dans sur avec pour par pas ne n' que qu' qui mais ou où ce cet cette ces se s' m' t' lui leur mon ma mes ton ta ses notre nos très aussi tout tous toute ai suis es sommes êtes ont fait fais dit vais va vont veux peux peut aime jour maison".split(' '),
);
const ELISIONS = new Set(["j'", "l'", "d'", "n'", "s'", "m'", "t'", "qu'", "c'"]);
const ACCENTED = /[éèêëàâîïôùûüçœ]/;

/** 'fr', 'en', or null when the words don't tell (a single word, a name). */
export function guessLanguage(text) {
  let fr = 0;
  let en = 0;
  const tokens = String(text).toLowerCase().replace(/[’‘]/g, "'").match(/[\p{L}]+(?:'[\p{L}]+)?/gu) || [];
  tokens.forEach((tok, i) => {
    if (EN_WORDS.has(tok)) en += 1;
    else if (tok === 'a' && i === 0) en += 1;
    else if (tok.includes("'")) {
      const head = `${tok.split("'")[0]}'`;
      if (ELISIONS.has(head)) fr += 1;
      else en += 0.5; // don't, it's…
    } else if (FR_WORDS.has(tok)) fr += 1;
    if (ACCENTED.test(tok)) fr += 1;
  });
  return en > fr ? 'en' : fr > en ? 'fr' : null;
}

// How long before its English line the French line is spoken (about 5 to 9 seconds in these videos).
const FRENCH_LEAD = 9;
const INTRO = /\b(listen|repeat|translation|presenter)\b/i;
// The next chapter's intro can start a few seconds before its chapter mark.
const OUTRO = /\b(finally, we will|without subtitles|answer the questions)\b/i;

/**
 * Loops from one mixed track: cues are told apart as French or English, cues
 * that overlap are one on-screen line (a block), and each English block closes
 * a loop. A loop starts where the one before ended (the first one where the
 * chapter's intro, "Now, let's listen to the story with translation…", ends).
 * It ends at the end of its English line, or at the next French line if that
 * starts first (YouTube shows a cue until the next one has gone, so a cue's
 * end is later than the voice). French lines YouTube didn't catch (some videos
 * have none at all, only the English lines) are still inside their loop: the
 * loop runs from the end of the English line before.
 */
export function bilingualLoops(cues, chapter, { cutAfter = 0 } = {}) {
  const end = chapter.end;
  let prev = null;
  const items = [];
  for (const c of cues) {
    if (c.a < chapter.start - 0.05 || (end !== null && c.a >= end - 0.05) || isTag(c.text) || (OUTRO.test(c.text) && (end === null || c.a > end - 15))) continue;
    const lang = guessLanguage(c.text) || prev;
    if (!lang) continue;
    prev = lang;
    items.push({ ...c, lang });
  }
  const blocks = [];
  for (const c of items) {
    const last = blocks[blocks.length - 1];
    if (last && last.lang === c.lang && c.a < last.b - 0.05) {
      last.b = Math.max(last.b, c.b);
      if (!last.text.includes(c.text)) last.text = `${last.text} ${c.text}`;
    } else blocks.push({ lang: c.lang, a: c.a, b: c.b, text: c.text });
  }
  const en = blocks.filter((b) => b.lang === 'en').length;
  if (en < 3) return { ok: false, reason: `Only ${en} English line(s) in the chapter's captions, so there is nothing to make loops from.` };
  // Skip the chapter's intro and anything before it.
  let from = 0;
  const firstEn = blocks.findIndex((b) => b.lang === 'en');
  if (firstEn >= 0 && blocks[firstEn].a - chapter.start < 25 && INTRO.test(blocks[firstEn].text)) from = firstEn + 1;
  const use = blocks.slice(from);
  if (!use.length) return { ok: false, reason: 'Only the intro was found in the chapter.' };
  const loops = [];
  // The first loop starts at its French line; when the captions have none (the French isn't
  // written down), at the end of the intro, or at the chapter's start.
  let start = use[0].lang === 'fr' ? use[0].a : from > 0 ? blocks[from - 1].b : chapter.start;
  let words = [];
  use.forEach((b, i) => {
    words.push(b);
    if (b.lang !== 'en') return;
    const next = use[i + 1];
    const stop = Math.min(b.b, next ? next.a : Infinity, end ?? Infinity);
    // Captions missing for a long stretch: the French line comes a few seconds before its English line.
    if (cutAfter && stop - start > cutAfter) start = Math.max(start, b.a - FRENCH_LEAD);
    if (stop - start >= 0.3) {
      const text = (lang) => words.filter((w) => w.lang === lang).map((w) => w.text).join(' ');
      loops.push({ a: round(start), b: round(stop), label: label([text('fr'), text('en')].filter(Boolean).join(' — ')) });
      start = stop;
    }
    words = [];
  });
  return { ok: true, loops };
}

/**
 * The whole French and English of one loop, from the caption lines that start
 * inside it (loop names are cut at 80 characters). shift: seconds the loop was
 * moved by after it was made.
 */
export function loopTexts(cues, loop, shift = 0) {
  const texts = { fr: [], en: [] };
  let lang = 'fr';
  for (const c of cleanCues(cues)) {
    if (c.a < loop.a - shift - 0.05 || c.a >= loop.b - shift - 0.05 || isTag(c.text)) continue;
    lang = guessLanguage(c.text) || lang;
    if (!texts[lang].includes(c.text)) texts[lang].push(c.text);
  }
  const out = {};
  for (const k of ['fr', 'en']) if (texts[k].length) out[k] = texts[k].join(' ').slice(0, 500);
  return out;
}

/**
 * Everything for one video. Returns
 *   { ok: true, chapter, loops }
 *   { ok: false, code, reason, permanent }  permanent: trying again won't help
 * until the description changes.
 */
export function planVideo({ description, duration, cues, track }, settings = DEFAULT_SETTINGS) {
  const s = cleanSettings(settings);
  // Save the loops on both sides of a stretch without captions instead of skipping the video.
  const cutAfter = settings?.cutGaps === true ? s.maxLoopSeconds : 0;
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
  let loops;
  // The only captions are English ones (YouTube heard the whole video as English).
  const english = Boolean(track && /^en(-|$)/i.test(String(track.lang || '')));
  if (english) {
    const r = bilingualLoops(list, chapter, { cutAfter });
    if (!r.ok) return { ok: false, code: 'not-bilingual', reason: r.reason, chapter };
    loops = r.loops;
  } else loops = chapterLoops(list, chapter, { ...s, cutAfter });
  if (s.shiftSeconds) {
    const top = dur || Infinity;
    loops = loops.map((l) => ({ a: round(Math.min(top, Math.max(0, l.a + s.shiftSeconds))), b: round(Math.min(top, Math.max(0, l.b + s.shiftSeconds))), label: l.label })).filter((l) => l.b - l.a >= 0.3);
  }
  if (loops.length < s.minLoops) return { ok: false, code: 'too-few', reason: `Only ${loops.length} caption line(s) in ${clock(chapter.start)}–${clock(chapter.end)}; at least ${s.minLoops} are needed.`, chapter, loops };
  const long = loops.find((l) => l.b - l.a > s.maxLoopSeconds);
  if (long) return { ok: false, code: 'gap', reason: `A loop would be ${Math.round(long.b - long.a)} s long (from ${clock(long.a)}): captions seem to be missing there. In the loop helper, tick the box about missing captions to save the loops around that stretch.`, chapter, loops };
  if (loops.length > 500) return { ok: false, code: 'too-many', reason: `${loops.length} loops is more than a video can hold (500).`, chapter };
  // Stretches of the chapter left without a loop (only after cutting around missing captions).
  const gaps = [];
  for (let i = 1; i < loops.length; i++) if (loops[i].a - loops[i - 1].b > 5) gaps.push({ a: loops[i - 1].b, b: loops[i].a });
  return { ok: true, chapter, loops, gaps, mode: english ? 'english-track' : 'chapter-lines' };
}

export function clock(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
