// Saved explanations of loops (parent only) and the overnight run that fills them.
//
// Three to ask, and one of them is chosen for 💡 Explain (`engine`): 'google' (AI
// Mode in a window), 'gemini' (lib/gemini.js) and 'readyserver' (lib/readyserver.js).
// The last answer of each is kept, so you can compare them on the same line.
//
// A run (run.via) is done by the server ('gemini', 'readyserver'; lib/explain-runner.js)
// or by 'chrome': the Chrome extension on the parent's
// computer opens Google AI Mode, reads the answer and sends it here with the
// parent's own token (otp_…, only its hash is stored). For a run the extension
// asks for one line at a time (POST /ext/explain/next) and brings back the
// answer or what went wrong (POST /ext/explain/result), so a run goes on where
// it was after Chrome, the computer or Owntube was restarted.
//
// Storage:
//   DATA_DIR/explanations.json  videos[<videoId>][<loopId>] = { text, fr, at, by, secs,
//                                 others: [{ text, at, by, secs }] }
//                               by: 'google' | 'gemini' | 'readyserver' | 'you'; secs: how long it took
//   DATA_DIR/explain-run.json   { engine, engineRev, readyModel, link: { tokenHash, tokenHint, createdAt } | null, run: null | {
//                                 id, via, state, reason, waitUntil, createdAt, startedAt, endedAt, inARow,
//                                 items: [{ id, videoId, loopId, title, a, fr, en, state, tries, error, at }] } }
// Run states: waiting (for Chrome, or for Google's limit until waitUntil) → running → finished, or stopped (by you, or
// after too many failures) or blocked (Google asked for a sign-in or a check, or
// refused the key).
// Item states: todo, asking, done, failed.

import path from 'node:path';
import crypto from 'node:crypto';
import { Store, newId } from './store.js';
import { answerOf } from '../public/js/test-core.js';
import { DEFAULT_ENGINE, ENGINES, explainUrl, nextQuestion } from '../public/js/explain-prompt.js';

export const MAX_TEXT = 12_000;
const MAX_ITEMS = 3000;
const MAX_TRIES = 3; // a line that was interrupted this often counts as failed
/** Goes up when the default changes: the engine that was saved before is then set to the new default once. */
const ENGINE_REV = 2;
const STOP_AFTER = 5; // failures in a row: something is wrong with the page, not with the line
const ONLINE_MS = 3 * 60_000; // the extension asks every minute
/** Seconds, sent along with each line: how long to wait for an answer, and the random pause after it. */
const TIMES = { answer: 120, pause: [1, 10] };

export class ExplainError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const sameLine = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
const now = () => new Date().toISOString();
const version = ({ text, at, by, secs }) => ({ text, at, by, ...(secs ? { secs } : {}) });
const viaOf = (run) => run.via || 'chrome'; // runs from before the Gemini API
const isActive = (run) => run?.state === 'waiting' || run?.state === 'running';
/** Extension 1.6.0 keeps the Google window open and reads the next answers in it too. */
const readsOn = (version) => {
  const [major, minor] = String(version).split('.').map(Number);
  return major > 1 || (major === 1 && minor >= 6);
};
export const cleanText = (t) => (typeof t === 'string' ? t.replace(/\r\n?/g, '\n').replace(/[^\S\n]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_TEXT) : '');

export class Explanations {
  constructor(dataDir, { times = TIMES } = {}) {
    this.texts = new Store(path.join(dataDir, 'explanations.json'), () => ({ videos: {} }), (d) => ({ ...d, videos: d.videos || {} }));
    this.work = new Store(path.join(dataDir, 'explain-run.json'), () => ({ engine: DEFAULT_ENGINE, engineRev: ENGINE_REV, readyModel: '', link: null, run: null }), (d) => ({ engine: d.engineRev === ENGINE_REV && ENGINES[d.engine] ? d.engine : DEFAULT_ENGINE, engineRev: ENGINE_REV, readyModel: d.readyModel || '', link: d.link || null, run: d.run || null }));
    this.times = times;
    this.trouble = null; // why the extension could not save the last single line: { videoId, loopId, error, at }
    this.seen = null; // the extension's last call: { at, version, client, allowed }
  }

  async load() {
    await Promise.all([this.texts.load(), this.work.load()]);
    return this;
  }

  // ---------- who is asked ----------
  get engine() {
    return this.work.data.engine;
  }

  get readyModel() {
    return this.work.data.readyModel;
  }

  async choose({ engine = this.engine, readyModel = this.readyModel }) {
    await this.work.update((d) => { Object.assign(d, { engine, readyModel }); });
  }

  // ---------- the parent's extension ----------
  async newToken() {
    const token = `otp_${crypto.randomBytes(24).toString('base64url')}`;
    await this.work.update((d) => { d.link = { tokenHash: hash(token), tokenHint: token.slice(-4), createdAt: now() }; });
    this.seen = null;
    return token;
  }

  async revoke() {
    await this.work.update((d) => { d.link = null; });
    this.seen = null;
  }

  isToken(token) {
    const link = this.work.data.link;
    if (!link || typeof token !== 'string' || !token.startsWith('otp_') || token.length > 100) return false;
    return crypto.timingSafeEqual(Buffer.from(link.tokenHash), Buffer.from(hash(token)));
  }

  noteSeen({ version, client, allowed }) {
    this.seen = { at: Date.now(), version: String(version || '').slice(0, 20), client: String(client || '').slice(0, 60), allowed: allowed !== false };
  }

  extension() {
    const { link } = this.work.data;
    return {
      linked: Boolean(link),
      tokenHint: link?.tokenHint || '',
      online: Boolean(this.seen && Date.now() - this.seen.at < ONLINE_MS && this.seen.allowed),
      allowed: this.seen?.allowed ?? true, // false: Chrome has not been told that it may use google.com
      lastSeenAt: this.seen ? new Date(this.seen.at).toISOString() : null,
      version: this.seen?.version || '',
      current: readsOn(this.seen?.version || ''),
    };
  }

  // ---------- saved texts ----------
  /** The saved explanation of a loop: its own, else that of the same French line in this video. */
  find(videoId, loop) {
    const id = this.idOf(videoId, loop);
    if (!id) return null;
    const x = this.texts.data.videos[videoId][id];
    return { ...x, changed: sameLine(x.fr) !== sameLine(answerOf(loop).fr || loop.label) };
  }

  /** Under which loop's id it is saved. */
  idOf(videoId, loop) {
    const saved = this.texts.data.videos[videoId];
    if (!saved) return null;
    if (saved[loop.id]) return loop.id;
    // Loops made again (⚡ Auto loops) have new ids: their line is still the same.
    const fr = sameLine(answerOf(loop).fr || loop.label);
    return (fr && Object.keys(saved).find((id) => sameLine(saved[id].fr) === fr)) || null;
  }

  forVideo(video) {
    const out = {};
    for (const l of video.loops || []) {
      const x = this.find(video.id, l);
      if (x) out[l.id] = { text: x.text, at: x.at, by: x.by, secs: x.secs, others: x.others || [], changed: x.changed };
    }
    return out;
  }

  /** How many lines of a video can be explained, and how many are. */
  count(video) {
    let lines = 0;
    let saved = 0;
    for (const l of video.loops || []) {
      if (!answerOf(l).fr) continue;
      lines += 1;
      const x = this.find(video.id, l);
      if (x && !x.changed) saved += 1;
    }
    return { lines, saved };
  }

  /** Your own correction ('you') takes the place of what it corrects; an answer goes beside those of the others. */
  async save(videoId, loop, text, by, { fr = answerOf(loop).fr || loop.label || '', secs } = {}) {
    const t = cleanText(text);
    if (!t) throw new ExplainError(400, 'There is no text to save.');
    await this.texts.update((d) => {
      const videos = (d.videos[videoId] ||= {});
      const before = videos[this.idOf(videoId, loop)];
      const others = before && sameLine(before.fr) === sameLine(fr) ? [...(by === 'you' ? [] : [version(before)]), ...(before.others || [])].filter((o) => o.by !== by) : [];
      videos[loop.id] = { text: t, fr, at: now(), by, ...(secs ? { secs: Math.round(secs) || 1 } : {}), ...(others.length ? { others } : {}) };
    });
    return this.find(videoId, loop);
  }

  /** Shows the answer of another one from now on, or (`only`) keeps just this one. */
  async pick(videoId, loop, { by, only }) {
    await this.texts.update((d) => {
      const x = d.videos[videoId]?.[this.idOf(videoId, loop)];
      const other = x?.others?.find((o) => o.by === by);
      if (!x || (x.by !== by && !other)) throw new ExplainError(404, 'That explanation is no longer saved.');
      const others = only ? [] : [version(x), ...(x.others || [])].filter((o) => o.by !== by);
      if (other) {
        delete x.secs;
        Object.assign(x, other);
      }
      x.others = others;
    });
    return this.find(videoId, loop);
  }

  async remove(videoId, loop) {
    await this.texts.update((d) => {
      const saved = d.videos[videoId];
      if (!saved) return;
      const fr = sameLine(answerOf(loop).fr || loop.label);
      delete saved[loop.id];
      for (const [id, x] of Object.entries(saved)) if (fr && sameLine(x.fr) === fr) delete saved[id];
      if (!Object.keys(saved).length) delete d.videos[videoId];
    });
  }

  async removeVideo(videoId) {
    if (this.texts.data.videos[videoId]) await this.texts.update((d) => { delete d.videos[videoId]; });
  }

  // ---------- the run ----------
  /** What the page shows: counts, and the lines that failed. */
  run() {
    const { run } = this.work.data;
    if (!run) return null;
    const { items, ...rest } = run;
    const count = (s) => items.filter((i) => i.state === s).length;
    const videos = new Map();
    for (const i of items) {
      const v = videos.get(i.videoId) || { id: i.videoId, title: i.title, total: 0, done: 0, failed: 0 };
      v.total += 1;
      if (i.state === 'done') v.done += 1;
      if (i.state === 'failed') v.failed += 1;
      videos.set(i.videoId, v);
    }
    return {
      ...rest,
      via: viaOf(run),
      active: isActive(run),
      total: items.length,
      done: count('done'),
      failed: count('failed'),
      left: count('todo') + count('asking'),
      now: items.find((i) => i.state === 'asking') || null,
      videos: [...videos.values()],
      failures: items.filter((i) => i.state === 'failed').map(({ videoId, title, a, fr, error }) => ({ videoId, title, a, fr, error })),
    };
  }

  /** Adds every line without an explanation of these videos: to the run that is going on, or to a new one. */
  async start(videos, via = 'chrome') {
    return this.work.update((d) => {
      const going = isActive(d.run) ? d.run : null;
      const items = going?.items || [];
      const have = new Set(items.filter((i) => i.state !== 'failed').map((i) => `${i.videoId}|${sameLine(i.fr)}`));
      const add = [];
      for (const v of videos) {
        for (const l of v.loops || []) {
          const { fr, en } = answerOf(l);
          const key = `${v.id}|${sameLine(fr)}`;
          if (!fr || have.has(key)) continue; // no text, or the same line twice
          const x = this.find(v.id, l);
          if (x && !x.changed) continue;
          have.add(key);
          add.push({ id: newId(), videoId: v.id, loopId: l.id, title: v.title, a: l.a, fr, en, state: 'todo', tries: 0, error: '', at: null });
        }
      }
      if (!add.length) throw new ExplainError(400, going ? 'These lines are already in the run.' : 'Every line of these videos already has an explanation.');
      if (items.length + add.length > MAX_ITEMS) throw new ExplainError(400, `A run can have at most ${MAX_ITEMS} lines. Choose fewer videos.`);
      if (going) going.items.push(...add);
      else d.run = { id: newId(), via, state: 'waiting', reason: '', waitUntil: null, createdAt: now(), startedAt: null, endedAt: null, inARow: 0, items: add };
      return add.length;
    });
  }

  async stop() {
    await this.work.update(({ run }) => {
      if (!isActive(run)) return;
      Object.assign(run, { state: 'stopped', reason: 'You stopped it.', waitUntil: null, endedAt: now() });
      for (const i of run.items) if (i.state === 'asking') i.state = 'todo';
    });
  }

  /** Goes on with what is left; `retry` also asks the failed lines again, `via` asks the other way from now on. */
  async resume({ retry = false, via } = {}) {
    await this.work.update(({ run }) => {
      if (!run) throw new ExplainError(404, 'There is no run to go on with.');
      if (retry) for (const i of run.items) if (i.state === 'failed') Object.assign(i, { state: 'todo', tries: 0, error: '' });
      if (!run.items.some((i) => i.state === 'todo' || i.state === 'asking')) throw new ExplainError(400, 'Nothing is left to ask.');
      if (via && via !== viaOf(run)) Object.assign(run, { via, client: null });
      if (!isActive(run)) Object.assign(run, { state: 'waiting', reason: '', endedAt: null, inARow: 0 });
      if (run.waitUntil) Object.assign(run, { reason: '', waitUntil: null }); // try now
    });
  }

  /** The next line for the extension, or null. `client` is one Chrome: a second one waits while the first is busy. */
  async next(client) {
    const item = await this.take(client, 'chrome');
    return item && { id: item.id, url: explainUrl(item), answerSeconds: this.times.answer, pauseSeconds: this.times.pause };
  }

  noteTrouble({ videoId, loopId, error }) {
    this.trouble = { videoId, loopId, error: String(error || 'No answer.').slice(0, 300), at: now() };
  }

  /** One line for the extension: `url` starts a conversation with it, `next` goes on in the open one. */
  line(loop) {
    const text = answerOf(loop);
    if (!text.fr) throw new ExplainError(400, 'This loop has no French text yet.');
    return { url: explainUrl(text), next: nextQuestion(text), answerSeconds: this.times.answer };
  }

  /** The next line for whoever asks it, marked as being asked. */
  async take(client, via) {
    const mine = (run) => isActive(run) && viaOf(run) === via;
    if (!mine(this.work.data.run)) return null;
    return this.work.update(({ run }) => {
      if (!mine(run)) return null;
      if (run.client && run.client !== client && Date.now() - Date.parse(run.askedAt) < (this.times.answer + 60) * 1000) return null;
      // Still "asking": Chrome or the computer stopped in the middle of it.
      for (const i of run.items) {
        if (i.state !== 'asking') continue;
        if (i.tries >= MAX_TRIES) Object.assign(i, { state: 'failed', error: 'It was interrupted each time.' });
        else i.state = 'todo';
      }
      const item = run.items.find((i) => i.state === 'todo');
      if (!item) {
        Object.assign(run, { state: 'finished', endedAt: now() });
        return null;
      }
      Object.assign(item, { state: 'asking', tries: item.tries + 1, at: now() });
      Object.assign(run, { state: 'running', reason: '', waitUntil: null, startedAt: run.startedAt || now(), client, askedAt: now() });
      return { id: item.id, fr: item.fr, en: item.en };
    });
  }

  /** Google said "later": the line goes back, and the run waits. */
  async postpone(id, until, reason) {
    await this.work.update(({ run }) => {
      const item = run?.items.find((i) => i.id === id);
      if (!isActive(run) || item?.state !== 'asking') return; // stopped meanwhile
      Object.assign(item, { state: 'todo', tries: 0 });
      Object.assign(run, { state: 'waiting', reason, waitUntil: until.toISOString() });
    });
  }

  /** What came of a line: { text }, { error } or { blocked: why } / { closed: true }. Returns true to go on. */
  async result(id, { text, secs, error, blocked, closed } = {}) {
    const item = this.work.data.run?.items.find((i) => i.id === id);
    if (!item) return false;
    const t = cleanText(text);
    // Saved even when the run was stopped meanwhile: the answer is there.
    if (t) await this.save(item.videoId, { id: item.loopId }, t, viaOf(this.work.data.run) === 'chrome' ? 'google' : viaOf(this.work.data.run), { fr: item.fr, secs });
    return this.work.update(({ run }) => {
      const i = run?.items.find((x) => x.id === id);
      if (!i) return false;
      if (t) {
        Object.assign(i, { state: 'done', error: '', at: now() });
        run.inARow = 0;
      } else if (!isActive(run)) {
        return false;
      } else if (blocked || closed) {
        Object.assign(i, { state: 'todo', tries: 0 });
        Object.assign(run, { state: blocked ? 'blocked' : 'stopped', reason: closed ? 'The Google window was closed.' : String(blocked).slice(0, 300), endedAt: now() });
      } else {
        Object.assign(i, { state: 'failed', error: String(error || 'No answer.').slice(0, 300), at: now() });
        run.inARow += 1;
        if (run.inARow >= STOP_AFTER) Object.assign(run, { state: 'stopped', reason: `${STOP_AFTER} lines in a row failed, so it stopped: ${i.error}`, endedAt: now() });
      }
      if (isActive(run) && !run.items.some((x) => x.state === 'todo' || x.state === 'asking')) Object.assign(run, { state: 'finished', endedAt: now() });
      return isActive(run);
    });
  }
}
