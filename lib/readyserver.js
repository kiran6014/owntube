// Explanations from ReadyServer's AI (parent only): the free, OpenAI-compatible
// API for servers rented at ReadyServer (https://readyserver.ai/docs/api/). It
// has no key and no limit per day, but answers only on their private network, so
// it works on the VPS and not on a computer at home.
//
// Their fair use: stream, set max_tokens, wait in the queue instead of asking
// again when it is slow, and back off after a 5xx.
import { AskError, askPatiently } from './ask.js';
import { API_PROMPT, apiQuestion } from '../public/js/explain-prompt.js';

const BASE_URL = 'http://api.readyserver.ai/v1';
/** 3.8 thinks before it answers, which counts as output too. */
export const READY_MODELS = {
  'qwen3.6-27b': { max_tokens: 3000 },
  'qwen3.8-27b': { max_tokens: 8000, reasoning_effort: 'low' },
};
export const DEFAULT_READY_MODEL = 'qwen3.6-27b';
const TIMEOUT_MS = 240_000; // a queued request may wait long

export class ReadyServer {
  constructor({ baseUrl = BASE_URL, timeoutMs = TIMEOUT_MS, retryMs = 2000 } = {}) {
    Object.assign(this, { baseUrl, timeoutMs, retryMs });
    this.asking = new Map(); // a line pressed twice is asked once
  }

  /** Calls `read(response)` within the time limit. */
  async call(path, body, timeoutMs, read) {
    try {
      const res = await fetch(`${this.baseUrl}/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: 'Bearer not-needed', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'error',
      });
      if (!res.ok) throw this.problemOf(res, await res.json().catch(() => null), body?.model);
      return await read(res);
    } catch (err) {
      if (err instanceof AskError) throw err;
      if (err.name === 'TimeoutError') throw new AskError('busy', 'ReadyServer’s AI took too long to answer. It is probably busy.', { retry: false });
      if (err instanceof SyntaxError) throw new AskError('line', 'ReadyServer’s AI sent something Owntube can’t read.');
      if (err.cause?.code === 'UND_ERR_SOCKET' || err.cause?.code === 'ECONNRESET') throw new AskError('busy', 'The connection to ReadyServer’s AI broke off.');
      throw new AskError('setup', `Owntube can’t reach ReadyServer’s AI (${err.cause?.code || err.message}). It answers only to a server rented at ReadyServer, so it works on your VPS and not at home.`);
    }
  }

  problemOf(res, data, model) {
    const said = String(data?.error?.message || data?.message || '').replace(/\s+/g, ' ').trim().slice(0, 250);
    const theirs = said ? ` It said: “${said}”` : '';
    const { status } = res;
    if (status === 404) return new AskError('setup', `ReadyServer’s AI does not know ${model ? `the model ${model}` : 'this address'}.${theirs}`);
    if (status === 401 || status === 403) return new AskError('setup', `ReadyServer’s AI refused this server (${status}).${theirs}`);
    const waitMs = (Number.parseFloat(res.headers.get('retry-after')) || 0) * 1000;
    if (status === 429 || status === 502 || status === 503) return new AskError('limit', 'ReadyServer’s AI is busy right now. Try again in a minute.', { waitMs });
    if (status >= 500) return new AskError('busy', `ReadyServer’s AI had a problem (${status}). Try again in a minute.`, { waitMs });
    return new AskError('line', `ReadyServer’s AI could not use the request (${status}).${theirs}`);
  }

  /** Can it be reached, and does it serve the model? */
  async check(model) {
    const data = await this.call('models', null, 15_000, (res) => res.json());
    if (!data?.data?.some((m) => m.id === model)) throw new AskError('setup', `ReadyServer’s AI answers, but has no model called ${model}.`);
  }

  /** The explanation of { fr, en }. `patient`: someone waits for it, so try again when it is busy. */
  explain(text, { model = DEFAULT_READY_MODEL, patient = false } = {}) {
    const id = JSON.stringify([text.fr, text.en, model]);
    if (!this.asking.has(id)) {
      const ask = (left = this.timeoutMs) => this.request(text, model, left);
      const answer = patient ? askPatiently(ask, { total: this.timeoutMs, wait: this.retryMs }) : ask();
      this.asking.set(id, answer.finally(() => this.asking.delete(id)));
    }
    return this.asking.get(id);
  }

  request(text, model, timeoutMs) {
    const body = {
      model,
      messages: [{ role: 'system', content: API_PROMPT }, { role: 'user', content: apiQuestion(text) }],
      stream: true,
      temperature: 0.3,
      ...READY_MODELS[model],
    };
    return this.call('chat/completions', body, timeoutMs, async (res) => {
      const { answer, why } = await readStream(res.body);
      if (why === 'length') throw new AskError('line', 'The answer was too long and was cut off.');
      if (!why) throw new AskError('busy', 'The answer of ReadyServer’s AI broke off in the middle.');
      if (!answer) throw new AskError('line', 'ReadyServer’s AI sent an empty answer.');
      return answer;
    });
  }
}

/** Server-sent events → the whole answer, and why it ended ('' when it broke off). Thinking comes in another field. */
async function readStream(stream) {
  const decoder = new TextDecoder();
  let rest = '';
  let answer = '';
  let why = '';
  const take = (line) => {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;
    const event = JSON.parse(data);
    if (event.error) throw new AskError('busy', `ReadyServer’s AI had a problem. It said: “${String(event.error.message || '').slice(0, 250)}”`);
    const choice = event.choices?.[0];
    answer += choice?.delta?.content || '';
    why = choice?.finish_reason || why;
  };
  for await (const chunk of stream) {
    rest += decoder.decode(chunk, { stream: true });
    const lines = rest.split(/\r?\n/);
    rest = lines.pop();
    lines.forEach(take);
  }
  take(rest);
  return { answer: answer.trim(), why };
}
