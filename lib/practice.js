// Practice web pages (Khan Academy, Duolingo, any site) and the time spent on them.
//
// The parent adds a site and chooses which children see it. Such sites refuse
// to be shown inside another page, so the child's browser opens them in a new
// tab, and the Owntube tab keeps the clock: it counts while Owntube is hidden
// (the child is on the practice tab) and the person is not idle, and stops on
// "Done", after a stretch with no activity, or at the site's time limit.
// The page reports every ~20 seconds; the server never credits more than the
// time that really passed, so a stopped or sleeping page can't add time.
//
// Storage:
//   DATA_DIR/family.json         practice: [{ id, name, url, childIds, idleMinutes, maxMinutes, createdAt }]
//   DATA_DIR/activity/<id>.json  practice: [{ id, siteId, name, host, start, end, lastBeat, seconds, open, endedBy }]

import { newId } from './store.js';

export const MAX_SITES = 100;
export const MAX_SESSIONS = 3000; // per person; the oldest are dropped
export const BEAT_SLACK = 5; // seconds of network delay allowed per report
export const MAX_BEAT = 120; // most seconds one report can add
export const STALE_AFTER = 3 * 60; // seconds without a report before a session is closed
export const DEFAULT_IDLE_MINUTES = 3;
export const DEFAULT_MAX_MINUTES = 60;

export class PracticeError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const clampInt = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** Reads a practice site from the parent's form. Throws a PracticeError with a readable message. */
export function cleanSite(body, childIds, current = {}) {
  const b = body || {};
  const name = typeof b.name === 'string' ? b.name.trim().slice(0, 80) : current.name || '';
  let url = typeof b.url === 'string' ? b.url.trim() : current.url || '';
  if (url && !/^[a-z][a-z0-9+.-]*:/i.test(url)) url = `https://${url}`;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new PracticeError(400, 'Paste the web address of the site, e.g. https://www.khanacademy.org');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new PracticeError(400, 'Only http:// and https:// web addresses can be added.');
  if (url.length > 500) throw new PracticeError(400, 'That web address is too long.');
  const wanted = Array.isArray(b.childIds) ? b.childIds : current.childIds || [];
  return {
    name: name || parsed.hostname.replace(/^www\./, ''),
    url: parsed.href,
    childIds: [...new Set(wanted.map(String))].filter((id) => childIds.includes(id)),
    idleMinutes: clampInt(b.idleMinutes ?? current.idleMinutes, 1, 30, DEFAULT_IDLE_MINUTES),
    maxMinutes: clampInt(b.maxMinutes ?? current.maxMinutes, 5, 240, DEFAULT_MAX_MINUTES),
  };
}

export const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

const iso = (ms) => new Date(ms).toISOString();
const round = (n) => Math.round(n * 10) / 10;

/** Ends a session. `at` is when the clock last ran (the last report, for a page that went away). */
function close(s, reason, at) {
  s.open = false;
  s.end = at;
  s.endedBy = reason;
}

/** Closes sessions whose page stopped reporting (tab closed, computer asleep, offline). */
export function closeStale(activity, now = Date.now()) {
  let changed = false;
  for (const s of activity.practice || []) {
    if (s.open && now - Date.parse(s.lastBeat) > STALE_AFTER * 1000) {
      close(s, 'stopped', s.lastBeat);
      changed = true;
    }
  }
  return changed;
}

export const openSession = (activity) => (activity.practice || []).find((s) => s.open) || null;

/** Starts a session (one at a time: a session still open is ended first). */
export function startSession(activity, site, day, now = Date.now()) {
  activity.practice ||= [];
  closeStale(activity, now);
  const running = openSession(activity);
  if (running) close(running, 'replaced', iso(now));
  const s = {
    id: newId(),
    siteId: site.id,
    name: site.name,
    host: hostOf(site.url),
    day,
    start: iso(now),
    end: null,
    lastBeat: iso(now),
    seconds: 0,
    open: true,
    endedBy: null,
    maxMinutes: site.maxMinutes,
  };
  activity.practice.push(s);
  if (activity.practice.length > MAX_SESSIONS) activity.practice.splice(0, activity.practice.length - MAX_SESSIONS);
  return s;
}

/**
 * Adds a report from the page: `seconds` of practice since its last report.
 * Never more than the time that really passed since then (plus a little slack).
 * With `end`, the session is closed (reason: done, idle, limit, closed).
 */
export function reportSession(activity, id, { seconds = 0, end = null } = {}, now = Date.now()) {
  const s = (activity.practice || []).find((x) => x.id === id);
  if (!s) throw new PracticeError(404, 'That practice session is not running any more.');
  if (!s.open) return s;
  const passed = Math.max(0, (now - Date.parse(s.lastBeat)) / 1000);
  // A page that stopped reporting for a while (sleep, offline) only gets its last stretch.
  const allowed = passed > STALE_AFTER ? 0 : Math.min(passed + BEAT_SLACK, MAX_BEAT);
  const add = Math.min(Math.max(0, Number(seconds) || 0), allowed);
  const limit = (s.maxMinutes || DEFAULT_MAX_MINUTES) * 60;
  s.seconds = round(Math.min(limit, s.seconds + add));
  s.lastBeat = iso(now);
  if (s.seconds >= limit) close(s, 'limit', iso(now));
  else if (end) close(s, ['done', 'idle', 'closed'].includes(end) ? end : 'done', iso(now));
  return s;
}

/**
 * Practice time for the dashboard: today, this week, the chosen days, per site,
 * and the latest sessions. Each session counts on the day (the child's calendar
 * day) it started.
 */
export function practiceSummary(activity, { day, days, week, recent = 10 }) {
  const sessions = (activity.practice || []).filter((s) => s.seconds > 0 || s.open);
  const inDays = (list) => {
    const set = new Set(list);
    return sessions.filter((s) => set.has(s.day));
  };
  const sum = (list) => Math.round(list.reduce((n, s) => n + s.seconds, 0));
  const span = inDays(days);
  const bySite = new Map();
  for (const s of span) {
    const e = bySite.get(s.siteId) || { siteId: s.siteId, name: s.name, host: s.host, seconds: 0, sessions: 0 };
    e.seconds += s.seconds;
    e.sessions += 1;
    bySite.set(s.siteId, e);
  }
  return {
    today: sum(inDays([day])),
    week: sum(inDays(week)),
    total: sum(span),
    perDay: days.map((d) => ({ day: d, seconds: sum(inDays([d])) })),
    sites: [...bySite.values()].map((e) => ({ ...e, seconds: Math.round(e.seconds) })).sort((a, b) => b.seconds - a.seconds),
    recent: sessions
      .slice(-recent)
      .reverse()
      .map(({ id, siteId, name, host, day: d, start, end, seconds, open, endedBy }) => ({ id, siteId, name, host, day: d, start, end, seconds: Math.round(seconds), open, endedBy })),
  };
}

