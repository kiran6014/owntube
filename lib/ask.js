// What the two services that Owntube's server asks for explanations share (the
// Gemini API and ReadyServer): the error, and trying again when a service is busy.
import { ExplainError } from './explanations.js';

/**
 * What went wrong:
 *   'setup'  key, model or network: no line will work
 *   'limit'  too many questions, or overloaded: later
 *   'busy'   a passing problem
 *   'day'    today's free use is spent: tomorrow
 *   'line'   this line only
 * `retry: false`: asking again at once would only add to the queue.
 */
export class AskError extends ExplainError {
  constructor(kind, message, { waitMs = 0, retry = true } = {}) {
    super(kind === 'limit' || kind === 'day' ? 429 : 424, message); // not 5xx: its message would be hidden
    Object.assign(this, { kind, waitMs, retry });
  }
}

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

/**
 * For one line that you wait for: tries again, a little later each time, while
 * the service is busy, but never longer than `total`. `ask` gets the time left.
 */
export async function askPatiently(ask, { total, tries = 3, wait = 2000 }) {
  const start = Date.now();
  for (let n = 1; ; n += 1) {
    const left = total - (Date.now() - start);
    try {
      return await ask(left);
    } catch (err) {
      if (!(err instanceof AskError) || !err.retry || (err.kind !== 'busy' && err.kind !== 'limit')) throw err;
      const pause = Math.max(err.waitMs, wait * 2 ** (n - 1)) * (1 + Math.random() * 0.3);
      if (n < tries && Date.now() - start + pause < total * 0.8) {
        await sleep(pause);
        continue;
      }
      if (n > 1) err.message = `${err.message} (Tried ${n} times.)`;
      throw err;
    }
  }
}
