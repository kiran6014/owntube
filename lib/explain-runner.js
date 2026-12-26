// The run that asks for every line of the chosen videos from the server, with the
// Gemini API or ReadyServer. (With the Chrome extension, the extension asks.)
import { AskError } from './ask.js';

/** Seconds. pause: between two lines (from, to); wait: the first wait when the service gives no time, doubled each time. */
const PACES = {
  gemini: { pause: [6, 9], wait: 30, maxWait: 3600 },
  readyserver: { pause: [1, 3], wait: 15, maxWait: 1800 },
};
const NAMES = { gemini: 'Google', readyserver: 'ReadyServer’s AI' };
const MAX_WAITS = 10; // in a row, about four hours
const MAX_BUSY = 3; // for one line

/**
 * Asks the lines of a run one by one. `ask`: { gemini, readyserver }, each (line) → its explanation.
 * The run itself is kept by Explanations, so it goes on after a restart.
 */
export class ExplainRunner {
  constructor({ explanations, ask, pace = {}, log = console }) {
    Object.assign(this, { explanations, ask, pace, log });
    this.busy = null;
    this.again = false;
    this.wake = () => {};
  }

  mine() {
    const run = this.explanations.run();
    return run?.active && this.ask[run.via] ? run : null;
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
      const { via } = run;
      const pace = { ...PACES[via], ...this.pace };
      const item = await this.explanations.take(via, via);
      if (!item) return;
      let outcome;
      try {
        const from = Date.now();
        outcome = { text: await this.ask[via](item), secs: (Date.now() - from) / 1000 };
        waits = 0;
      } catch (err) {
        if (!(err instanceof AskError)) throw err;
        if (err.kind === 'busy') trouble = { id: item.id, n: trouble.id === item.id ? trouble.n + 1 : 1 };
        if (err.kind === 'setup') outcome = { blocked: err.message };
        else if (err.kind === 'line' || (err.kind === 'busy' && trouble.n >= MAX_BUSY)) outcome = { error: err.message };
        else {
          if (err.kind !== 'day') waits += 1;
          if (waits > MAX_WAITS) outcome = { blocked: `${NAMES[via]} kept refusing for hours. ${err.message}` };
          else {
            const wait = err.waitMs ? err.waitMs + 1000 : Math.min(pace.wait * 2 ** (waits - 1), pace.maxWait) * 1000;
            await this.explanations.postpone(item.id, new Date(Date.now() + wait), err.kind === 'day' ? err.message : err.message.replace(/ Try again in .*$/, ''));
            continue;
          }
        }
      }
      if (!(await this.explanations.result(item.id, outcome))) continue; // finished, stopped, or already going on again
      const [from, to] = pace.pause;
      await this.sleep((from + Math.random() * (to - from)) * 1000);
    }
  }
}
