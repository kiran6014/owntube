// The timed TEF tests without a screen: which tests there are, their parts and
// times, the order of the answers, the score by question type and the list of
// mistakes. The questions are in js/tef-bank/, the recordings in /audio/tef/.

/** The tests, in the order they are meant to be used. A new one needs its file in js/tef-bank/ and a line here. */
export const TESTS = [
  { id: 'listening-1', kind: 'listening', title: 'Listening 1' },
  { id: 'listening-2', kind: 'listening', title: 'Listening 2' },
  { id: 'reading-1', kind: 'reading', title: 'Reading 1' },
  { id: 'reading-2', kind: 'reading', title: 'Reading 2' },
];
export const testInfo = (id) => TESTS.find((t) => t.id === id) || null;
export const KINDS = { listening: ['🎧', 'Listening'], reading: ['📖', 'Reading'] };

/** The question types of the exam. read and answer: seconds before and after a recording. */
export const PARTS = {
  listening: {
    A: { name: 'Conversations with pictures', read: 6, answer: 10 },
    B: { name: 'Announcements, voicemails, street interviews', read: 8, answer: 12 },
    C: { name: 'Radio: columns, interviews, reports', read: 10, answer: 15 },
    D: { name: 'News, talks and other recordings', read: 10, answer: 15 },
  },
  reading: {
    A: { name: 'Everyday documents' },
    B: { name: 'Missing words' },
    C: { name: 'Quick reading and graphs' },
    D: { name: 'Work and official documents' },
    E: { name: 'Press articles' },
  },
};
export const SKILLS = {
  idea: 'Main idea or purpose',
  detail: 'Precise information',
  inference: 'Opinion, tone, what is meant',
  language: 'Grammar and vocabulary',
};
const READING_SECONDS = 90; // per question: 40 in 60 minutes
export const LONG_READ = 20; // seconds before an interview: two questions to read

// ---------- a test ----------

/** Always the same shuffle for the same question, so that you can talk about "answer B". */
function shuffled(n, key) {
  let seed = 2166136261;
  for (const c of key) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619) >>> 0;
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i -= 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((seed / 2 ** 32) * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/**
 * Numbers the recordings or texts and the questions of a file in tef-bank/.
 * A question gets: id ("reading-1/12"), n, right (its right answer) and order
 * (the places in `o`, as they are shown).
 */
export function prepare(raw) {
  let n = 0;
  return {
    ...raw,
    docs: raw.docs.map((d, i) => ({
      ...d,
      n: i + 1,
      test: raw.id,
      kind: raw.kind,
      audio: raw.kind === 'listening' ? `/audio/tef/${raw.id}/${i + 1}.mp3` : '',
      questions: d.questions.map((q) => {
        n += 1;
        const id = `${raw.id}/${n}`;
        return { ...q, id, n, part: d.part, right: q.a || 0, order: q.fixed ? [0, 1, 2, 3] : shuffled(q.o.length, id) };
      }),
    })),
  };
}
const loaded = new Map();
export function loadTest(id) {
  if (!testInfo(id)) return Promise.reject(new Error('There is no such test.'));
  if (!loaded.has(id)) loaded.set(id, import(`./tef-bank/${id}.js`).then((m) => prepare(m.default)).catch((err) => { loaded.delete(id); throw err; }));
  return loaded.get(id);
}
export const loadAll = () => Promise.all(TESTS.map((t) => loadTest(t.id)));

/** 'full', 'half1', 'half2' or the letter of a part → its recordings or texts. */
export const docsOf = (test, section) => test.docs.filter((d) => section === 'full' || section === `half${d.half}` || section === d.part);
export const isSection = (kind, section) => Boolean(PARTS[kind]) && (['full', 'half1', 'half2'].includes(section) || Object.hasOwn(PARTS[kind], section));
export const sectionName = (kind, section) => ({ full: 'Full test', half1: 'First half', half2: 'Second half' })[section] || `Part ${section}: ${PARTS[kind]?.[section]?.name || ''}`;
export const questionsIn = (docs) => docs.flatMap((d) => d.questions);
export const readingSeconds = (docs) => questionsIn(docs).length * READING_SECONDS;

// ---------- the score ----------

const tally = (map, key, right) => {
  map[key] ||= { right: 0, total: 0 };
  map[key].total += 1;
  if (right) map[key].right += 1;
};
/** { right, total, parts: { A: { right, total } }, skills: { idea: … } }. A question without an answer is not right. */
export function scoreOf(attempt, test) {
  const out = { right: 0, total: 0, parts: {}, skills: {} };
  for (const q of questionsIn(docsOf(test, attempt.section))) {
    const right = attempt.answers[q.id] === q.right;
    out.total += 1;
    if (right) out.right += 1;
    tally(out.parts, q.part, right);
    tally(out.skills, q.skill, right);
  }
  return out;
}

const byTime = (attempts) => [...attempts].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

/** All timed tests of a kind together: { A: { right, total } }. */
export function partsOverall(attempts, tests, kind) {
  const out = {};
  for (const a of attempts) {
    const test = tests.find((t) => t.id === a.test);
    if (test?.kind !== kind) continue;
    for (const [part, s] of Object.entries(scoreOf(a, test).parts)) {
      out[part] ||= { right: 0, total: 0 };
      out[part].right += s.right;
      out[part].total += s.total;
    }
  }
  return out;
}

/**
 * The list of mistakes: every question you got wrong or left empty. It leaves
 * the list when you get it right on a later day: right after reading the
 * explanation would prove little.
 * → [{ q, doc, times (missed), day (last missed), given, today (right on the day it was missed) }], newest first
 */
export function mistakesOf(attempts, tests) {
  const all = new Map(tests.flatMap((t) => t.docs.flatMap((doc) => doc.questions.map((q) => [q.id, { q, doc }]))));
  const list = new Map();
  for (const a of byTime(attempts)) {
    for (const [id, given] of Object.entries(a.answers)) {
      const known = all.get(id);
      if (!known) continue;
      const old = list.get(id);
      if (given !== known.q.right) {
        list.delete(id); // to the end: the newest
        list.set(id, { ...known, times: (old?.times || 0) + 1, day: a.day, given, today: false });
      } else if (old && a.day > old.day) list.delete(id);
      else if (old) old.today = true;
    }
  }
  return [...list.values()].reverse();
}
