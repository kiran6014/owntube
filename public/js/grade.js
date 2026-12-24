// Pure text helpers for reading practice: sentence splitting, the
// dictation grader and the fill-in-the-gap quiz. No DOM here, so the server
// tests can import this file too.

const APOS = /[’ʼ`´]/g;
export const stripAccents = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
const norm = (s) => s.replace(APOS, "'").normalize('NFC');

// Abbreviations that end with a dot but don't end a sentence.
const ABBREV = /(?:^|\s)(?:M|Mme|Mlle|MM|Dr|St|Ste|av|J\.-C|etc|cf|p|ex|env|n°|vol|chap|art)\.$/i;

/** Splits text into sentences (paragraph breaks always end a sentence). */
export function splitSentences(text) {
  const out = [];
  for (const para of String(text || '').split(/\n{2,}/)) {
    // French puts a space before closing quotes ("Bonjour ! »"): keep the quote with its sentence.
    const lines = para.replace(/([.!?…])\s+([»”])/g, '$1\u2060$2').split('\n');
    for (const lineText of lines) {
      let buf = '';
      const parts = lineText.split(/(?<=[.!?…]\u2060?["»”)]?)\s+/);
      for (const part of parts) {
        buf = buf ? `${buf} ${part}` : part;
        if (ABBREV.test(buf) || /\b[A-Z]\.$/.test(buf)) continue;
        if (buf.trim()) out.push(buf.trim().replace(/\u2060/g, ' '));
        buf = '';
      }
      if (buf.trim()) out.push(buf.trim().replace(/\u2060/g, ' '));
    }
  }
  return out.filter((s) => /\p{L}/u.test(s));
}

/** Word tokens (letters, digits, inner apostrophes and hyphens). */
export function words(text) {
  return norm(String(text || '')).match(/[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*'?/gu) || [];
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

/** How a typed word compares with the right one: ok | accent | spelling | wrong. */
export function compareWord(ref, typed, { ignoreCase = true } = {}) {
  let r = norm(ref);
  let t = norm(typed);
  if (ignoreCase) {
    r = r.toLowerCase();
    t = t.toLowerCase();
  }
  if (r === t) return 'ok';
  if (!ignoreCase && r.toLowerCase() === t.toLowerCase()) return 'spelling';
  const ra = stripAccents(r).toLowerCase();
  const ta = stripAccents(t).toLowerCase();
  if (ra === ta) return 'accent';
  const d = levenshtein(ra, ta);
  if (d <= Math.max(1, Math.floor(Math.max(ra.length, ta.length) * 0.4))) return 'spelling';
  return 'wrong';
}

const COST = { ok: 0, accent: 0.3, spelling: 0.6, wrong: 1 };

/**
 * Compares what you typed with the right sentence, word by word.
 * Returns { ops: [{ type, ref, typed }], counts, points, total } where type is
 * ok | accent | spelling | wrong | missing | extra.
 */
export function gradeSentence(reference, typed, opts = {}) {
  const r = words(reference);
  const t = words(typed);
  const n = r.length;
  const m = t.length;
  const cmp = Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => compareWord(r[i], t[j], opts)));
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 1; i <= n; i += 1) dp[i][0] = i;
  for (let j = 1; j <= m; j += 1) dp[0][j] = j;
  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      dp[i][j] = Math.min(dp[i - 1][j - 1] + COST[cmp[i - 1][j - 1]], dp[i - 1][j] + 1, dp[i][j - 1] + 1);
    }
  }
  const ops = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + COST[cmp[i - 1][j - 1]]) {
      ops.push({ type: cmp[i - 1][j - 1], ref: r[i - 1], typed: t[j - 1] });
      i -= 1;
      j -= 1;
    } else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      ops.push({ type: 'missing', ref: r[i - 1], typed: '' });
      i -= 1;
    } else {
      ops.push({ type: 'extra', ref: '', typed: t[j - 1] });
      j -= 1;
    }
  }
  ops.reverse();
  const counts = { ok: 0, accent: 0, spelling: 0, wrong: 0, missing: 0, extra: 0 };
  for (const op of ops) counts[op.type] += 1;
  return { ops, counts, total: n, points: scorePoints(counts) };
}

// A right word = 1 point, a word right except for its accents = ½ point,
// each extra word you added takes off ½ point.
const scorePoints = (c) => c.ok + c.accent * 0.5 - c.extra * 0.5;

/** Grades several sentences. typed[i] goes with sentences[i]. Score is 0–100. */
export function gradeDictation(sentences, typed, opts = {}) {
  const graded = sentences.map((s, i) => gradeSentence(s, typed[i] || '', opts));
  const counts = { ok: 0, accent: 0, spelling: 0, wrong: 0, missing: 0, extra: 0 };
  let total = 0;
  for (const g of graded) {
    total += g.total;
    for (const k of Object.keys(counts)) counts[k] += g.counts[k];
  }
  const score = total ? Math.max(0, Math.round((scorePoints(counts) / total) * 100)) : 0;
  return { sentences: graded, counts, total, score };
}

// ---------- quiz ----------

const STOP = new Set(
  'alors au aucun aussi autre avant avec avoir bon car ce cela ces cet cette ceux chaque ci comme comment dans des du dedans dehors depuis devrait doit donc dos début elle elles en encore est et étaient étais était étions été être eu fait faites fois font hors ici il ils je juste la le les leur là ma maintenant mais mes mine moins mon même ni nommés notre nous ou où par parce pas peut peu pièce plupart pour pourquoi quand que quel quelle quelles quels qui sa sans ses seulement si sien son sont sous soyez sujet sur ta tandis tellement tels tes ton tous tout toute toutes très tu voient vont votre vous vu ça sont avait avaient sera seront serait leurs dont entre aux une un lui nos vos cette celui celle ont été elle aussi'.split(' '),
);

export function shuffle(list, rand) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const k = Math.floor(rand() * (i + 1));
    [a[i], a[k]] = [a[k], a[i]];
  }
  return a;
}

const contentWord = (w) => w.length >= 4 && !STOP.has(w.toLowerCase()) && !/\d/.test(w) && !w.includes("'");

/**
 * Makes a fill-in-the-gap quiz from the text: each question is a sentence with
 * one word missing and 4 words to choose from (all from the same text).
 * Returns [{ sentence, before, after, answer, choices }].
 */
export function makeQuiz(text, { count = 5, rand = Math.random } = {}) {
  const sentences = splitSentences(text).filter((s) => words(s).length >= 5 && s.length <= 300);
  const pool = [...new Set(words(text).filter(contentWord))];
  if (pool.length < 4) return [];
  const chosen = shuffle(sentences, rand).slice(0, count * 3);
  const questions = [];
  const used = new Set();
  for (const s of chosen) {
    if (questions.length >= count) break;
    const candidates = words(s).filter((w) => contentWord(w) && !used.has(w.toLowerCase()));
    if (!candidates.length) continue;
    const answer = shuffle(candidates, rand).sort((a, b) => b.length - a.length)[0];
    // Distractors: other words from the text, preferring the same ending and length.
    const others = pool.filter((w) => w.toLowerCase() !== answer.toLowerCase());
    const scored = shuffle(others, rand)
      .map((w) => ({ w, s: (w.slice(-2) === answer.slice(-2) ? 2 : 0) + (Math.abs(w.length - answer.length) <= 2 ? 1 : 0) }))
      .sort((a, b) => b.s - a.s);
    const distractors = [];
    for (const { w } of scored) {
      if (distractors.length >= 3) break;
      if (!distractors.some((d) => d.toLowerCase() === w.toLowerCase())) distractors.push(w);
    }
    if (distractors.length < 3) continue;
    const re = new RegExp(`(^|[^\\p{L}])${answer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'u');
    const sn = norm(s);
    const m = re.exec(sn);
    if (!m) continue;
    const at = m.index + m[1].length;
    used.add(answer.toLowerCase());
    questions.push({ sentence: s, before: sn.slice(0, at), after: sn.slice(at + answer.length), answer, choices: shuffle([answer, ...distractors], rand) });
  }
  return questions;
}

/**
 * Blanks words of one subtitle line (🧪 Test, "Fill the gap"): about one in
 * four, at most 3, content words first and never the word before an apostrophe.
 * Returns the line in pieces, in order: [{ text } | { gap }].
 */
export function makeGaps(line, { rand = Math.random } = {}) {
  const text = norm(String(line || ''));
  const all = [...text.matchAll(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*(?!['\p{L}\p{N}])/gu)];
  const content = all.filter((m) => contentWord(m[0]));
  const from = content.length ? content : [...all].sort((x, y) => y[0].length - x[0].length).slice(0, 1);
  const count = Math.max(1, Math.min(3, Math.round(words(text).length / 4)));
  const chosen = shuffle(from, rand).slice(0, count).sort((x, y) => x.index - y.index);
  const out = [];
  let at = 0;
  for (const m of chosen) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ gap: m[0] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

// ---------- level guess ----------

/** A rough CEFR guess (A1–B2) from sentence and word length. Only a hint. */
export function guessLevel(text) {
  const sentences = splitSentences(text);
  const all = words(text);
  if (all.length < 20 || !sentences.length) return '';
  const perSentence = all.length / sentences.length;
  const long = all.filter((w) => w.length >= 9).length / all.length;
  const score = perSentence + long * 60;
  if (score < 13) return 'A1';
  if (score < 19) return 'A2';
  if (score < 26) return 'B1';
  return 'B2';
}
