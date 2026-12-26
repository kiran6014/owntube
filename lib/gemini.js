// Explanations from Google's Gemini API (parent only): one request per line, from
// the server, so no Google window, Chrome or computer has to stay open.
//
// Only the French and English text of the line and the tutor prompt are sent.
// The key comes from GEMINI_API_KEY and stays in memory: it is sent to Google in
// a header and never written to the data folder, an export, a log or an answer.
import { AskError, askPatiently } from './ask.js';
import { API_PROMPT, apiQuestion } from '../public/js/explain-prompt.js';

export const DEFAULT_MODEL = 'gemini-3.8-flash';
const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const TIMEOUT_MS = 60_000;
const PATIENCE = { total: 60_000, each: 30_000 }; // for one line that you wait for; `each`: for one try
const MAX_TOKENS = 8192; // thinking counts too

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
  constructor({ apiKey = '', model = DEFAULT_MODEL, problem = '', baseUrl = BASE_URL, timeoutMs = TIMEOUT_MS, retryMs = 2000 } = {}) {
    this.key = apiKey;
    Object.assign(this, { model, problem, baseUrl, timeoutMs, retryMs });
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

  async call(path, body, timeoutMs = this.timeoutMs) {
    if (!this.on) throw new AskError('setup', this.problem || 'No Gemini key is set. The steps are on the 💡 Explanations page.');
    let res;
    let data;
    try {
      res = await fetch(`${this.baseUrl}/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'x-goog-api-key': this.key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'error',
      });
      data = await res.json().catch(() => null);
    } catch (err) {
      throw new AskError('busy', err.name === 'TimeoutError' ? 'Gemini took too long to answer. It is probably overloaded.' : 'Owntube could not reach Google.');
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
      return new AskError('setup', 'Google does not accept the Gemini key. Check GEMINI_API_KEY in the .env file, or make a new key in Google AI Studio.');
    }
    if (status === 404) return new AskError('setup', `Google has no model called ${this.model} for this key. Put another one in GEMINI_MODEL in the .env file.`);
    if (status === 402 || status === 403 || error.status === 'FAILED_PRECONDITION') return new AskError('setup', `Google refused the request for this key.${google}`);
    if (status === 429) {
      const quotas = details.flatMap((d) => d.violations || []);
      if (/\blimit: 0\b/.test(said)) return new AskError('setup', `Your key has no free use of ${this.model}. Put another model in GEMINI_MODEL in the .env file.`);
      if (error.code === 'quota_exceeded' || quotas.some((q) => /per_?day/i.test(`${q.quotaId} ${q.quotaMetric}`))) {
        return new AskError('day', `Today’s limit of the Gemini key is used up (${this.model}). Google starts a new day at midnight in California.`, { waitMs: msToNextQuotaDay() });
      }
      const seconds = Number.parseFloat(details.find((d) => d.retryDelay)?.retryDelay) || 0;
      return new AskError('limit', `Too many questions at once for this key. Try again in ${seconds > 0 ? `${Math.ceil(seconds)} seconds` : 'a minute'}.`, { waitMs: seconds * 1000 });
    }
    if (status === 503) return new AskError('limit', 'Google’s model is overloaded right now. Try again in a minute.');
    if (status === 408 || status >= 500) return new AskError('busy', `Google had a problem (${status}). Try again in a minute.`);
    return new AskError('line', `Google could not use the request (${status}).${google}`);
  }

  /** Is the key good, and does it know the model? Costs none of the free requests. */
  async check() {
    await this.call(`models/${this.model}`);
  }

  /** The explanation of { fr, en }. `patient`: someone waits for it, so try again when Google is busy, for a minute at most. */
  explain(text, { patient = false } = {}) {
    const id = JSON.stringify([text.fr, text.en]);
    if (!this.asking.has(id)) {
      const answer = patient
        ? askPatiently((left) => this.request(text, Math.min(left, PATIENCE.each)), { total: PATIENCE.total, wait: this.retryMs })
        : this.request(text);
      this.asking.set(id, answer.finally(() => this.asking.delete(id)));
    }
    return this.asking.get(id);
  }

  async request(text, timeoutMs) {
    const data = await this.call(`models/${this.model}:generateContent`, {
      systemInstruction: { parts: [{ text: API_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: apiQuestion(text) }] }],
      generationConfig: {
        maxOutputTokens: MAX_TOKENS,
        // Gemini 3 and later think before they answer; a subtitle needs little of it.
        ...(/^gemini-([3-9]|\d\d)/.test(this.model) ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {}),
      },
    }, timeoutMs);
    if (data?.promptFeedback?.blockReason) throw new AskError('line', `Google’s filter refused this line (${data.promptFeedback.blockReason}).`);
    const candidate = data?.candidates?.[0];
    const answer = (candidate?.content?.parts || []).filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('').trim();
    const why = candidate?.finishReason;
    if (why === 'MAX_TOKENS') throw new AskError('line', 'The answer was too long and was cut off.');
    if (why && why !== 'STOP') throw new AskError('line', `Google stopped before the answer was complete (${why}).`);
    if (!answer) throw new AskError('line', 'Google sent an empty answer.');
    return answer;
  }
}
