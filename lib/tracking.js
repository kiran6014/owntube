// Watch tracking: how long each person watched (per day and per video), which
// parts of a video they watched, and how often (the heatmap, A-B loops
// included), and whether a video counts as completed (95 % of it watched).
//
// Storage: DATA_DIR/activity/<account id>.json
//   days[YYYY-MM-DD] = { seconds, videos: { <videoId>: { seconds, cover: [bin…], loops } } }
//   videos[<videoId>] = { title, duration, heat: [count per bin], loops, seconds,
//                         completedAt, lastWatchedAt }
// A bin is BIN seconds of the video. "cover" lists the bins watched that day,
// so completion can be counted per day, week or month.

import path from 'node:path';
import { Store } from './store.js';

export const BIN = 5; // seconds per heatmap bin
export const DONE_AT = 0.95; // share of a video that must be watched to complete it
const MAX_SECONDS = 12 * 3600; // longest video tracked
const MAX_BINS = MAX_SECONDS / BIN;
const MAX_SEGMENTS = 300;
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const SCHEDULES = ['daily', 'weekly', 'monthly'];
export const MIN_MINUTES_PER_DAY = 5;
export const MAX_MINUTES_PER_DAY = 120;

/** A task's minutes-a-day goal: null for none, undefined when not valid. */
export function cleanMinutesPerDay(value) {
  if (value === undefined || value === null || value === '' || value === 0 || value === '0') return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= MIN_MINUTES_PER_DAY && n <= MAX_MINUTES_PER_DAY ? n : undefined;
}

export class TrackingError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

const emptyActivity = () => ({ version: 1, days: {}, videos: {}, practice: [], sites: {} });
const fixActivity = (d) => ({
  version: 1,
  days: d && typeof d.days === 'object' && d.days ? d.days : {},
  videos: d && typeof d.videos === 'object' && d.videos ? d.videos : {},
  // Time on practice web pages (see practice.js).
  practice: Array.isArray(d?.practice) ? d.practice : [],
  // Time per website from the Chrome extension (see extension.js).
  sites: d && typeof d.sites === 'object' && d.sites && !Array.isArray(d.sites) ? d.sites : {},
});

// ---------- dates and periods (all as YYYY-MM-DD strings, in the person's own time zone) ----------
export const isDay = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
const toDate = (d) => new Date(`${d}T00:00:00Z`);
const fmt = (date) => date.toISOString().slice(0, 10);
export const addDays = (d, n) => fmt(new Date(toDate(d).getTime() + n * 864e5));
export const serverDay = () => fmt(new Date());

/** A day sent by the browser, if it is believable (within a day of the server's date), else the server's. */
export function cleanDay(d) {
  if (!isDay(d)) return serverDay();
  const diff = Math.abs(toDate(d).getTime() - toDate(serverDay()).getTime());
  return diff <= 2 * 864e5 ? d : serverDay();
}

/** The period of a schedule that contains `day`: a day, a week (Monday to Sunday) or a calendar month. */
export function periodOf(schedule, day) {
  if (schedule === 'weekly') {
    const dow = (toDate(day).getUTCDay() + 6) % 7; // Monday = 0
    const start = addDays(day, -dow);
    return { key: `W${start}`, start, end: addDays(start, 6), label: `week of ${start}` };
  }
  if (schedule === 'monthly') {
    const start = `${day.slice(0, 7)}-01`;
    const d = toDate(start);
    const end = fmt(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
    return { key: `M${day.slice(0, 7)}`, start, end, label: day.slice(0, 7) };
  }
  return { key: `D${day}`, start: day, end: day, label: day };
}

export function daysBetween(start, end) {
  const out = [];
  for (let d = start; d <= end && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

// ---------- the tracker ----------
export class Tracker {
  constructor(dataDir) {
    this.dir = path.join(dataDir, 'activity');
    this.stores = new Map();
  }

  async storeFor(userId) {
    if (!SAFE_ID.test(userId)) throw new Error('Bad account id.');
    // Keep the loading promise, so two requests at once share one store
    // (two stores would both write the new file and race on its temp name).
    let s = this.stores.get(userId);
    if (!s) {
      s = new Store(path.join(this.dir, `${userId}.json`), emptyActivity, fixActivity).load();
      this.stores.set(userId, s);
      s.catch(() => this.stores.delete(userId));
    }
    return s;
  }

  /**
   * Adds a report from the player.
   * @param {object} r { videoId, title, day, duration, segments: [[from, to] seconds…], seconds, loops }
   * @returns {Promise<{ completedNow: boolean }>}
   */
  async record(userId, r) {
    if (!r || !SAFE_ID.test(r.videoId || '')) throw new TrackingError('Missing video.');
    const day = cleanDay(r.day);
    const duration = Number(r.duration) > 0 && Number(r.duration) <= MAX_SECONDS ? Number(r.duration) : null;
    const limit = duration ? duration + 2 : MAX_SECONDS;
    const segments = (Array.isArray(r.segments) ? r.segments : [])
      .slice(0, MAX_SEGMENTS)
      .map((s) => (Array.isArray(s) ? [Number(s[0]), Number(s[1])] : null))
      .filter((s) => s && Number.isFinite(s[0]) && Number.isFinite(s[1]) && s[0] >= 0 && s[1] > s[0] && s[1] <= limit && s[1] - s[0] <= 600);
    // Watch time: wall-clock seconds of playing, at most what one report can cover.
    const seconds = Math.max(0, Math.min(Number(r.seconds) || 0, 120));
    const loops = Math.max(0, Math.min(Math.round(Number(r.loops) || 0), 500));
    const store = await this.storeFor(userId);
    return store.update((d) => {
      const v = (d.videos[r.videoId] ||= { title: '', duration: null, heat: [], loops: 0, seconds: 0 });
      if (typeof r.title === 'string' && r.title.trim()) v.title = r.title.trim().slice(0, 200);
      if (duration) v.duration = Math.round(duration * 10) / 10;
      const dayData = (d.days[day] ||= { seconds: 0, videos: {} });
      const dv = (dayData.videos[r.videoId] ||= { seconds: 0, cover: [], loops: 0 });
      const cover = new Set(dv.cover);
      for (const [a, b] of segments) {
        const first = Math.floor(a / BIN);
        const last = Math.min(Math.floor((b - 0.001) / BIN), MAX_BINS - 1);
        for (let i = first; i <= last; i++) {
          const overlap = Math.min(b, (i + 1) * BIN) - Math.max(a, i * BIN);
          if (overlap <= 0) continue;
          while (v.heat.length <= i) v.heat.push(0);
          v.heat[i] = Math.round((v.heat[i] + overlap / BIN) * 100) / 100;
          // A bin counts as watched once most of it was seen.
          if (overlap >= BIN * 0.5 || (duration && b >= duration - 0.5 && i === last)) cover.add(i);
        }
      }
      dv.cover = [...cover].sort((x, y) => x - y);
      dv.seconds = Math.round((dv.seconds + seconds) * 10) / 10;
      dv.loops += loops;
      dayData.seconds = Math.round((dayData.seconds + seconds) * 10) / 10;
      v.seconds = Math.round((v.seconds + seconds) * 10) / 10;
      v.loops += loops;
      v.lastWatchedAt = new Date().toISOString();
      let completedNow = false;
      if (!v.completedAt && v.duration && percentOf(d, r.videoId, null) >= DONE_AT) {
        v.completedAt = new Date().toISOString();
        completedNow = true;
      }
      return { completedNow, day };
    });
  }
}

/**
 * Share (0–1) of a video watched in the given days (null = ever). Needs the
 * video's duration, which the player reports the first time it is watched.
 */
export function percentOf(activity, videoId, days) {
  const v = activity.videos[videoId];
  if (!v?.duration) return 0;
  const bins = new Set();
  const list = days || Object.keys(activity.days);
  for (const day of list) for (const b of activity.days[day]?.videos?.[videoId]?.cover || []) bins.add(b);
  const total = Math.ceil(v.duration / BIN);
  // The last bin may be shorter than BIN seconds; count bins, not seconds.
  return Math.min(1, bins.size / total);
}

/** The heatmap of one video for the browser: counts per bin, and where the most-replayed parts are. */
export function heatmapOf(activity, videoId) {
  const v = activity.videos[videoId];
  if (!v) return { bin: BIN, heat: [], duration: null, percent: 0, completedAt: null, loops: 0, seconds: 0, top: [] };
  return {
    bin: BIN,
    heat: v.heat,
    duration: v.duration,
    percent: Math.round(percentOf(activity, videoId, null) * 100),
    completedAt: v.completedAt || null,
    loops: v.loops || 0,
    seconds: Math.round(v.seconds || 0),
    top: topParts(v.heat),
  };
}

/** The (up to) three most-watched stretches of a video, as { from, to, times } in seconds. */
export function topParts(heat, count = 3) {
  if (!heat?.length) return [];
  const max = Math.max(...heat);
  if (max < 1.5) return []; // nothing was watched more than once
  const parts = [];
  let i = 0;
  while (i < heat.length) {
    if (heat[i] >= Math.max(1.5, max * 0.6)) {
      let j = i;
      let peak = 0;
      while (j < heat.length && heat[j] >= Math.max(1.5, max * 0.6)) peak = Math.max(peak, heat[j++]);
      parts.push({ from: i * BIN, to: j * BIN, times: Math.round(peak * 10) / 10 });
      i = j;
    } else i += 1;
  }
  return parts.sort((a, b) => b.times - a.times).slice(0, count);
}

/**
 * Where one assignment stands in its current period.
 * @param assignment { id, kind: 'video'|'playlist', targetId, schedule, minutesPerDay?, manual: { [key]: iso } }
 * @param items      the videos it covers: [{ id, title, thumbnail, source }]
 *
 * Without minutesPerDay the task is done when 95 % of every video was watched
 * in the period. With it, the task is a time goal instead: done when the
 * minutes spent on its videos in the period reach minutesPerDay for each day
 * of the period (so a weekly task of 20 min a day needs 140 min that week).
 */
export function assignmentStatus(assignment, items, activity, day) {
  const period = periodOf(assignment.schedule, day);
  const days = daysBetween(period.start, period.end);
  const manual = assignment.manual || {};
  const all = Boolean(manual[period.key]);
  const out = items.map((v) => {
    const pct = percentOf(activity, v.id, days);
    const byHand = all || Boolean(manual[`${period.key}|${v.id}`]);
    return { ...v, percent: Math.round(pct * 100), done: byHand || pct >= DONE_AT, manual: byHand };
  });
  const perDay = Number(assignment.minutesPerDay) || 0;
  let time = null;
  if (perDay) {
    const ids = new Set(items.map((v) => v.id));
    const secondsIn = (list) => list.reduce((n, d) => n + [...ids].reduce((m, id) => m + (activity.days[d]?.videos?.[id]?.seconds || 0), 0), 0);
    const goal = perDay * days.length;
    const minutes = Math.floor(secondsIn(days) / 60);
    time = { minutesPerDay: perDay, goal, minutes, today: Math.floor(secondsIn([day]) / 60), met: minutes >= goal };
  }
  return {
    id: assignment.id,
    kind: assignment.kind,
    targetId: assignment.targetId,
    from: assignment.from || 'admin',
    title: assignment.title,
    schedule: assignment.schedule,
    minutesPerDay: perDay || null,
    time,
    period,
    items: out,
    done: all || (time ? time.met && items.length > 0 : out.length > 0 && out.every((x) => x.done)),
    manual: all,
    createdAt: assignment.createdAt,
  };
}

/** Seconds watched per day for the given days. */
export function secondsPerDay(activity, days) {
  return days.map((day) => ({ day, seconds: Math.round(activity.days[day]?.seconds || 0) }));
}
