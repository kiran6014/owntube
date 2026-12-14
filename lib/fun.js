// Earned fun time: playlists a child can only watch after finishing the day's
// tasks, paid for with minutes earned per finished task.
//
// - The parent marks playlists as "earned" for a child (the child's own
//   playlists, or the parent's playlists the child can see).
// - Each day these playlists are locked until every task on the child's
//   "My tasks" for that day is done (daily tasks, and this week's and this
//   month's tasks). Then every finished task earns `minutesPerTask` minutes,
//   once per task and period.
// - Unused minutes carry over to the next day: only the unlock resets daily.
// - The server, not the page, decides: the child's library doesn't contain the
//   addresses of earned videos (YouTube id, file, …) until the server hands out
//   a "play pass" for one, and every ~15 seconds of playing is paid from the
//   balance on the server. When the balance reaches zero (or the day's tasks
//   are no longer all done) the server says stop and the page leaves the video.
//
// Storage: DATA_DIR/fun.json
//   children[<id>] = { playlistIds, minutesPerTask, balance (seconds), credited: { "<task>|<period>": iso }, log: [...] }

import path from 'node:path';
import crypto from 'node:crypto';
import { Store } from './store.js';

export const DEFAULT_MINUTES_PER_TASK = 15;
export const MAX_TICK = 60; // most seconds one report can cost (a page that stopped reporting)
export const PASS_TTL = 90; // seconds a play pass lives without a report
const MAX_LOG = 200;

export class FunError extends Error {
  constructor(status, message, reason) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

const empty = () => ({ version: 1, children: {} });
const fix = (d) => ({ version: 1, children: d && typeof d.children === 'object' && d.children ? d.children : {} });

export const blankSettings = () => ({ playlistIds: [], minutesPerTask: DEFAULT_MINUTES_PER_TASK, balance: 0, credited: {}, log: [] });

/** What identifies a video's content, so a re-added link is still recognised. */
export function sourceKey(v) {
  if (!v) return '';
  if (v.source === 'youtube' && v.youtubeId) return `yt:${v.youtubeId}`;
  if (v.source === 'facebook' && v.facebookId) return `fb:${v.facebookId}`;
  if (v.source === 'drive' && v.driveId) return `drive:${v.driveId}`;
  if (v.source === 'upload' && v.file?.storedName) return `file:${v.file.storedName}`;
  return '';
}

/** The fields that would let a page play the video. Removed from earned videos until a play pass is given. */
export const PLAYABLE_FIELDS = ['youtubeId', 'facebookId', 'driveId', 'file', 'url', 'start', 'subtitles'];
export function lockedCopy(v) {
  const out = { ...v, earned: true, locked: true };
  for (const k of PLAYABLE_FIELDS) delete out[k];
  out.subtitles = [];
  return out;
}

/**
 * Credits minutes for finished tasks when all of the day's tasks are done.
 * @param cfg       the child's settings (changed in place)
 * @param statuses  assignmentStatus() of every task for that day
 * @returns { unlocked, left, earnedNow (seconds) }
 */
export function settle(cfg, statuses, now = new Date()) {
  const left = statuses.filter((s) => !s.done).length;
  const unlocked = left === 0;
  let earnedNow = 0;
  if (unlocked) {
    for (const s of statuses) {
      const key = `${s.id}|${s.period.key}`;
      if (cfg.credited[key]) continue;
      cfg.credited[key] = now.toISOString();
      earnedNow += cfg.minutesPerTask * 60;
    }
    if (earnedNow) {
      cfg.balance += earnedNow;
      addLog(cfg, 'earned', earnedNow, `${statuses.length} task(s) done`, now);
    }
  }
  // Forget credits older than about a year.
  const cutoff = now.getTime() - 400 * 864e5;
  for (const [k, at] of Object.entries(cfg.credited)) if (Date.parse(at) < cutoff) delete cfg.credited[k];
  return { unlocked, left, earnedNow };
}

export function addLog(cfg, kind, seconds, note, now = new Date()) {
  cfg.log.unshift({ at: now.toISOString(), kind, seconds: Math.round(seconds), note: String(note || '').slice(0, 120) });
  if (cfg.log.length > MAX_LOG) cfg.log.length = MAX_LOG;
}

export class FunTime {
  constructor(dataDir) {
    this.store = new Store(path.join(dataDir, 'fun.json'), empty, fix);
    this.passes = new Map(); // pass id -> { userId, videoId, key, lastTick, playing }
  }

  async load() {
    await this.store.load();
    return this;
  }

  settings(childId) {
    const c = this.store.data.children[childId];
    return c ? { ...blankSettings(), ...c } : blankSettings();
  }

  /** Changes a child's settings (inside the store's queue). */
  update(childId, fn) {
    return this.store.update((d) => {
      const c = (d.children[childId] = { ...blankSettings(), ...(d.children[childId] || {}) });
      return fn(c);
    });
  }

  newPass(userId, video) {
    this.prunePasses();
    // One video at a time per child: a new pass ends the others.
    for (const [id, p] of this.passes) if (p.userId === userId) this.passes.delete(id);
    const id = crypto.randomBytes(12).toString('hex');
    this.passes.set(id, { userId, videoId: video.id, key: sourceKey(video), lastTick: Date.now(), playing: false });
    return id;
  }

  pass(id, userId) {
    this.prunePasses();
    const p = this.passes.get(String(id || ''));
    return p && p.userId === userId ? p : null;
  }

  /** True while the child holds a live pass for this video (used to serve uploaded files). */
  hasPass(userId, videoId) {
    this.prunePasses();
    for (const p of this.passes.values()) if (p.userId === userId && p.videoId === videoId) return true;
    return false;
  }

  endPass(id) {
    this.passes.delete(id);
  }

  prunePasses(now = Date.now()) {
    for (const [id, p] of this.passes) if (now - p.lastTick > PASS_TTL * 1000) this.passes.delete(id);
  }
}

/**
 * Pays for the time since the last report if the video was playing.
 * Returns the seconds charged. A report after a long silence costs at most MAX_TICK.
 */
export function charge(cfg, pass, playing, now = Date.now()) {
  let cost = 0;
  if (pass.playing) cost = Math.min(Math.max(0, (now - pass.lastTick) / 1000), MAX_TICK);
  cost = Math.min(cost, cfg.balance);
  cfg.balance = Math.max(0, Math.round((cfg.balance - cost) * 10) / 10);
  pass.lastTick = now;
  pass.playing = Boolean(playing);
  return cost;
}
