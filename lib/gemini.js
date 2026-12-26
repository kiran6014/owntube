// Explanations from Google's Gemini API (parent only): one request per line, and
// the run that asks for every line of a video from the server, so no Google
// window, Chrome or computer has to stay open.
//
// Only the French and English text of the line and the tutor prompt are sent.
// The key comes from GEMINI_API_KEY and stays in memory: it is sent to Google in
// a header and never written to the data folder, an export, a log or an answer.
import { ExplainError } from './explanations.js';
import { GEMINI_PROMPT, geminiQuestion } from '../public/js/explain-prompt.js';

export const DEFAULT_MODEL = 'gemini-3.8-flash';
const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const TIMEOUT_MS = 90_000;
const MAX_TOKENS = 8192; // thinking counts too

/** What went wrong: 'setup' (key or model: no line will work), 'limit', 'busy', 'day' (come back later) or 'line' (this line only). */
export class GeminiError extends ExplainError {
  constructor(kind, message, { waitMs = 0 } = {}) {
    super(kind === 'limit' || kind === 'day' ? 429 : 424, message); // not 5xx: its message would be hidden
    this.kind = kind;
    this.waitMs = waitMs;
  }
}

/** GEMINI_API_KEY and GEMINI_MODEL. `problem` says what is wrong with them, without repeating the key. */
export function geminiConfig(env = process.env) {
  const tidy = (v) => String(v || '').trim().replace(/^(["'])(.*)\1$/, '$2').trim();
  const apiKey = tidy(env.GEMINI_API_KEY);
  const model = tidy(env.GEMINI_MODEL).replace(/^models\//, '') || DEFAULT_MODEL;
  if (!apiKey) return { apiKey: '', model, problem: '' };
  if (!/^[\w.-]{20,300}$/.test(apiKey)) return { apiKey: '', model, problem: 'GEMINI_API_KEY does not look like a key. Copy it again from Google AI Studio, without spaces.' };
  if (!/^[\w.-]{1,100}$/.test(model)) return { apiKey: '', model: '', problem: 'GEMINI_MODEL is not a model name. It should look like gemini-3.8-flash.' };
  return { apiKey, model, problem: '' };
}

/** Free requests per day are counted from midnight in California. */
export function msToNextQuotaDay(at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return (24 * 3600 - (p.hour * 3600 + p.minute * 60 + p.second)) * 1000 + 2 * 60_000;
}

export class Gemini {
  constructor({ apiKey = '', model = DEFAULT_MODEL, problem = '', baseUrl = BASE_URL, timeoutMs = TIMEOUT_MS } = {}) {
    this.key = apiKey;
    Object.assign(this, { model, problem, baseUrl, timeoutMs });
    Object.defineProperty(this, 'key', { enumerable: false }); // not in a printed object
    this.asking = new Map(); // a line pressed twice is asked once
  }

  get on() {
    return Boolean(this.key);
  }

  /** For the page. */
  status() {
    return { on: this.on, model: this.model, problem: this.problem };
  }

  async call(path, body) {
    if (!this.on) throw new GeminiError('setup', this.problem || 'No Gemini key is set. The steps are on the 💡 Explanations page.');
    let res;
    let data;
    try {
      res = await fetch(`${this.baseUrl}/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'x-goog-api-key': this.key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: 'error',
      });
      data = await res.json().catch(() => null);
    } catch (err) {
      throw new GeminiError('busy', err.name === 'TimeoutError' ? 'Google took too long to answer.' : 'Owntube could not reach Google.');
    }
    if (!res.ok) throw this.problemOf(res.status, data);
    return data;
  }

  problemOf(status, data) {
    const error = (Array.isArray(data) ? data[0] : data)?.error || {};
    const details = Array.isArray(error.details) ? error.details : [];
    const said = String(error.message || '').replaceAll(this.key, '…').replace(/\s+/g, ' ').trim().slice(0, 250);
    const google = said ? ` Google said: “${said}”` : '';
    if (details.some((d) => d.reason === 'API_KEY_INVALID') || status === 401) {
      return new GeminiError('setup', 'Google does not accept the Gemini key. Check GEMINI_API_KEY in the .env file, or make a new key in Google AI Studio.');
    }
    if (status === 404) return new GeminiError('setup', `Google has no model called ${this.model} for this key. Put another one in GEMINI_MODEL in the .env file.`);
    if (status === 402 || status === 403 || error.status === 'FAILED_PRECONDITION') return new GeminiError('setup', `Google refused the request for this key.${google}`);
    if (status === 429) {
      const quotas = details.flatMap((d) => d.violations || []);
      if (/\blimit: 0\b/.test(said)) return new GeminiError('setup', `Your key has no free use of ${this.model}. Put another model in GEMINI_MODEL in the .env file.`);
      if (error.code === 'quota_exceeded' || quotas.some((q) => /per_?day/i.test(`${q.quotaId} ${q.quotaMetric}`))) {
        return new GeminiError('day', `Today’s limit of the Gemini key is used up (${this.model}). Google starts a new day at midnight in California.`, { waitMs: msToNextQuotaDay() });
      }
      const seconds = Number.parseFloat(details.find((d) => d.retryDelay)?.retryDelay) || 0;
      return new GeminiError('limit', `Too many questions at once for this key. Try again in ${seconds > 0 ? `${Math.ceil(seconds)} seconds` : 'a minute'}.`, { waitMs: seconds * 1000 });
    }
    if (status === 503) return new GeminiError('limit', 'Google’s model is overloaded right now. Try again in a minute.');
    if (status === 408 || status >= 500) return new GeminiError('busy', `Google had a problem (${status}). Try again in a minute.`);
    return new GeminiError('line', `Google could not use the request (${status}).${google}`);
  }

  /** Is the key good, and does it know the model? Costs none of the free requests. */
  async check() {
    await this.call(`models/${this.model}`);
  }

  /** The explanation of { fr, en }. */
  explain(text) {
    const id = JSON.stringify([text.fr, text.en]);
    if (!this.asking.has(id)) this.asking.set(id, this.request(text).finally(() => this.asking.delete(id)));
    return this.asking.get(id);
  }

  async request(text) {
    const data = await this.call(`models/${this.model}:generateContent`, {
      systemInstruction: { parts: [{ text: GEMINI_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: geminiQuestion(text) }] }],
      generationConfig: {
        maxOutputTokens: MAX_TOKENS,
        // Gemini 3 and later think before they answer; a subtitle needs little of it.
        ...(/^gemini-([3-9]|\d\d)/.test(this.model) ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {}),
      },
    });
    if (data?.promptFeedback?.blockReason) throw new GeminiError('line', `Google’s filter refused this line (${data.promptFeedback.blockReason}).`);
    const candidate = data?.candidates?.[0];
    const answer = (candidate?.content?.parts || []).filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('').trim();
    const why = candidate?.finishReason;
    if (why === 'MAX_TOKENS') throw new GeminiError('line', 'The answer was too long and was cut off.');
    if (why && why !== 'STOP') throw new GeminiError('line', `Google stopped before the answer was complete (${why}).`);
    if (!answer) throw new GeminiError('line', 'Google sent an empty answer.');
    return answer;
  }
}

/** Seconds → ms. pause: between two lines (from, to); wait: the first wait when Google gives no time, doubled each time. */
const PACE = { pause: [6, 9], wait: 30, maxWait: 3600 };
const MAX_WAITS = 10; // in a row, about four hours
const MAX_BUSY = 3; // for one line

/** Asks the lines of a run one by one. The run itself is kept by Explanations, so it goes on after a restart. */
export class GeminiRunner {
  constructor({ explanations, gemini, pace = {}, log = console }) {
    Object.assign(this, { explanations, gemini, log, pace: { ...PACE, ...pace } });
    this.busy = null;
    this.again = false;
    this.wake = () => {};
  }

  mine() {
    const run = this.explanations.run();
    return run?.active && run.via === 'gemini' ? run : null;
  }

  /** Call it after every change of the run, and once at the start. */
  kick() {
    if (this.busy) {
      this.again = true;
      this.wake();
      return;
    }
    if (!this.mine()) return;
    this.busy = this.loop()
      .catch((err) => this.log.error?.(`Explanations run: ${err.message}`))
      .finally(() => {
        this.busy = null;
        if (this.again) {
          this.again = false;
          this.kick();
        }
      });
  }

  sleep(ms) {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      timer.unref?.();
      this.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  async loop() {
    let waits = 0;
    let trouble = { id: null, n: 0 };
    for (;;) {
      const run = this.mine();
      if (!run) return;
      const left = run.waitUntil ? Date.parse(run.waitUntil) - Date.now() : 0;
      if (left > 0) {
        await this.sleep(left);
        continue; // stopped or told to try now in the meantime?
      }
      const item = await this.explanations.take('gemini', 'gemini');
      if (!item) return;
      let outcome;
      try {
        outcome = { text: await this.gemini.explain(item) };
        waits = 0;
      } catch (err) {
        if (!(err instanceof GeminiError)) throw err;
        if (err.kind === 'busy') trouble = { id: item.id, n: trouble.id === item.id ? trouble.n + 1 : 1 };
        if (err.kind === 'setup') outcome = { blocked: err.message };
        else if (err.kind === 'line' || (err.kind === 'busy' && trouble.n >= MAX_BUSY)) outcome = { error: err.message };
        else {
          if (err.kind !== 'day') waits += 1;
          if (waits > MAX_WAITS) outcome = { blocked: `Google kept refusing for hours. ${err.message}` };
          else {
            const wait = err.waitMs ? err.waitMs + 1000 : Math.min(this.pace.wait * 2 ** (waits - 1), this.pace.maxWait) * 1000;
            await this.explanations.postpone(item.id, new Date(Date.now() + wait), err.kind === 'day' ? err.message : err.message.replace(/ Try again in .*$/, ''));
            continue;
          }
        }
      }
      if (!(await this.explanations.result(item.id, outcome))) continue; // finished, stopped, or already going on again
      const [from, to] = this.pace.pause;
      await this.sleep((from + Math.random() * (to - from)) * 1000);
    }
  }
}
