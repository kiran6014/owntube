// What you answered in the timed TEF tests (parent only). The questions are in
// public/js/tef-bank/ and the score is worked out from the answers
// (public/js/tef-test-core.js), so a corrected question corrects old scores.
//
// Storage: DATA_DIR/tef-tests.json
//   { attempts: [{ id, test ('' for practised mistakes), section, day, at, seconds, answers: { "reading-1/12": 0-3, or null when left empty } }] }
//   A question that was never shown has no answer in the list.

import path from 'node:path';
import { Store } from './store.js';
import { isSection, testInfo } from '../public/js/tef-test-core.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{8,64}$/;
const QUESTION = /^(listening|reading)-\d{1,3}\/\d{1,3}$/;
const MAX_ATTEMPTS = 3000;
const MAX_ANSWERS = 500;

function cleanAnswers(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([k, v]) => QUESTION.test(k) && (v === null || (Number.isInteger(v) && v >= 0 && v <= 3))).slice(0, MAX_ANSWERS));
}

/** One attempt made valid, or null. */
export function cleanAttempt(a) {
  if (!a || typeof a !== 'object' || !ID.test(a.id) || typeof a.id !== 'string') return null;
  const practice = a.section === 'mistakes';
  if (!practice && !isSection(testInfo(a.test)?.kind, a.section)) return null;
  if (typeof a.day !== 'string' || !DAY.test(a.day) || Number.isNaN(Date.parse(a.day)) || !Number.isFinite(Date.parse(a.at))) return null;
  const answers = cleanAnswers(a.answers);
  if (!Object.keys(answers).length) return null;
  return {
    id: a.id,
    test: practice ? '' : a.test,
    section: a.section,
    day: a.day,
    at: new Date(a.at).toISOString(),
    seconds: Math.min(86_400, Math.max(0, Math.round(Number(a.seconds) || 0))),
    answers,
  };
}

export function cleanTefTests(raw) {
  const seen = new Set();
  const attempts = (Array.isArray(raw?.attempts) ? raw.attempts : []).map(cleanAttempt).filter((a) => a && !seen.has(a.id) && seen.add(a.id));
  return { attempts: attempts.slice(-MAX_ATTEMPTS) };
}

export class TefTests {
  constructor(dataDir) {
    this.store = new Store(path.join(dataDir, 'tef-tests.json'), () => ({ attempts: [] }), cleanTefTests);
  }

  async load() {
    await this.store.load();
    return this;
  }

  get data() {
    return this.store.data;
  }

  /** Saves an attempt; sent twice (a lost answer), it is saved once. Returns false when it is not valid. */
  async add(body) {
    const attempt = cleanAttempt(body);
    if (!attempt) return false;
    await this.store.update((d) => {
      if (d.attempts.some((a) => a.id === attempt.id)) return;
      d.attempts.push(attempt);
      if (d.attempts.length > MAX_ATTEMPTS) d.attempts.shift();
    });
    return true;
  }

  async remove(id) {
    await this.store.update((d) => {
      d.attempts = d.attempts.filter((a) => a.id !== id);
    });
  }

  /** From an export file. replace: as in the file; else only attempts that are missing here. */
  async import(raw, replace) {
    if (!Array.isArray(raw?.attempts)) return;
    await this.store.update((d) => Object.assign(d, cleanTefTests({ attempts: replace ? raw.attempts : [...d.attempts, ...raw.attempts] })));
  }
}
