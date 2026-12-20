// Practice web pages (Khan Academy, Duolingo, any site) and the time spent on them.
//
// The parent adds a site and chooses which children see it. Such sites refuse
// to be shown inside another page, so the child's browser opens them in a new
// tab, and the Owntube tab keeps the clock: it counts while Owntube is hidden
// (the child is on the practice tab) and the person is not idle, and stops on
// "Done", after a stretch with no activity, or at the site's daily time.
// The page reports every ~20 seconds; the server never credits more than the
// time that really passed, so a stopped or sleeping page can't add time.
//
// Daily limits (enforced here, on the server):
//   - maxMinutes: minutes a day on the site (default 15). A session never
//     gets more than what is left of today's minutes.
//   - sessionsPerDay: how many sessions a day (default 1). A session counts
//     once it has a minute of practice (or reached the time limit).
//   - after: { childId: siteId } optional order. The site stays locked for
//     that child until the other site is finished for today (no minutes or
//     sessions left on it). Off unless the parent sets it.
// The Chrome extension (extension.js, GET /ext/practice) shows reminders at
// 5, 2 and 1 minutes left and closes the site's tabs when the time is up.
//
// Storage:
//   DATA_DIR/family.json         practice: [{ id, name, url, childIds, idleMinutes, maxMinutes, sessionsPerDay, after, createdAt }]
//   DATA_DIR/activity/<id>.json  practice: [{ id, siteId, name, host, day, start, end, lastBeat, seconds, open, endedBy,
//                                             limitSeconds, counting, tabsClosedAt, tabsClosed }]

import { newId } from './store.js';

export const MAX_SITES = 100;
export const MAX_SESSIONS = 3000; // per person; the oldest are dropped
export const BEAT_SLACK = 5; // seconds of network delay allowed per report
export const MAX_BEAT = 120; // most seconds one report can add
export const STALE_AFTER = 3 * 60; // seconds without a report before a session is closed
export const DEFAULT_IDLE_MINUTES = 3;
export const DEFAULT_MAX_MINUTES = 15; // minutes a day per site
export const DEFAULT_SESSIONS_PER_DAY = 1;
export const MAX_SESSIONS_PER_DAY = 10;
export const COUNTED_SESSION = 60; // seconds of practice after which a session uses up one of the day's sessions
export const REMINDERS = [5, 2, 1]; // minutes left
export const CLOSE_TABS_WITHIN = 30 * 60; // seconds after the time ran out that the extension may still close the tabs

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

/**
 * Reads a practice site from the parent's form. Throws a PracticeError with a readable message.
 * `sites` (all practice sites) is needed to check the order ("opens after").
 */
export function cleanSite(body, childIds, current = {}, sites = []) {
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
  const kids = [...new Set(wanted.map(String))].filter((id) => childIds.includes(id));
  // Order: { childId: siteId }. Only for children who see this site, pointing at
  // another site that child also sees.
  const after = {};
  const rawAfter = b.after && typeof b.after === 'object' ? b.after : b.after === undefined ? current.after || {} : {};
  for (const [kid, siteId] of Object.entries(rawAfter)) {
    if (!siteId || !kids.includes(kid)) continue;
    const other = sites.find((x) => x.id === siteId);
    if (!other || other.id === current.id) continue;
    if (!other.childIds.includes(kid)) {
      if (b.after === undefined) continue; // an old order that no longer fits is dropped
      throw new PracticeError(400, `“${other.name}” isn’t shown to that child, so it can’t come first.`);
    }
    after[kid] = other.id;
  }
  const site = {
    name: name || parsed.hostname.replace(/^www\./, ''),
    url: parsed.href,
    childIds: kids,
    idleMinutes: clampInt(b.idleMinutes ?? current.idleMinutes, 1, 30, DEFAULT_IDLE_MINUTES),
    maxMinutes: clampInt(b.maxMinutes ?? current.maxMinutes, 5, 240, DEFAULT_MAX_MINUTES),
    sessionsPerDay: clampInt(b.sessionsPerDay ?? current.sessionsPerDay, 1, MAX_SESSIONS_PER_DAY, DEFAULT_SESSIONS_PER_DAY),
    after,
  };
  const loop = orderLoop([...sites.filter((x) => x.id !== current.id), { ...site, id: current.id || '(new)' }]);
  if (loop) throw new PracticeError(400, `That order goes in a circle (${loop.join(' → ')}), so no site could ever open. Pick a different “opens after”.`);
  return site;
}

/**
 * Sites from before daily limits: one session a day. The minutes the parent
 * set are kept as they are (an earlier version turned every 60 into 15, which
 * also cut sites that were deliberately set to an hour); only a site with no
 * minutes at all gets the default.
 */
export function upgradeSite(p) {
  if (!p || typeof p !== 'object' || p.sessionsPerDay) return p;
  return {
    ...p,
    maxMinutes: p.maxMinutes || DEFAULT_MAX_MINUTES,
    sessionsPerDay: DEFAULT_SESSIONS_PER_DAY,
    after: p.after && typeof p.after === 'object' ? p.after : {},
  };
}

/** A circle in the order for any child (A after B, B after A), as site names; null if there is none. */
export function orderLoop(sites) {
  const byId = new Map(sites.map((x) => [x.id, x]));
  const kids = new Set(sites.flatMap((x) => Object.keys(x.after || {})));
  for (const kid of kids) {
    for (const start of sites) {
      const seen = [];
      let cur = start;
      while (cur && cur.after?.[kid]) {
        if (seen.includes(cur.id)) return [...seen.slice(seen.indexOf(cur.id)), cur.id].map((id) => byId.get(id)?.name || id);
        seen.push(cur.id);
        cur = byId.get(cur.after[kid]);
      }
    }
  }
  return null;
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

/** Today's practice on one site: seconds and sessions used. */
export function dayUsage(activity, siteId, day) {
  let seconds = 0;
  let sessions = 0;
  for (const s of activity.practice || []) {
    if (s.siteId !== siteId || s.day !== day) continue;
    seconds += s.seconds || 0;
    if (s.open || s.seconds >= COUNTED_SESSION || s.endedBy === 'limit') sessions += 1;
  }
  return { seconds, sessions };
}

/**
 * Whether a person may start a site today:
 *   ready   - may start; `remaining` seconds are left today
 *   running - its session is open now
 *   used    - today's minutes or sessions are used up (finished for today)
 *   locked  - the parent set an order and `lockedBy` isn't finished yet today
 */
export function siteStatus(site, activity, { userId, day, sites = [] }) {
  const limit = (site.maxMinutes || DEFAULT_MAX_MINUTES) * 60;
  const perDay = site.sessionsPerDay || DEFAULT_SESSIONS_PER_DAY;
  const used = dayUsage(activity, site.id, day);
  const remaining = Math.max(0, Math.round(limit - used.seconds));
  const sessionsLeft = Math.max(0, perDay - used.sessions);
  const base = { remaining, sessionsLeft, usedSeconds: Math.round(used.seconds), sessionsUsed: used.sessions, limitSeconds: limit, sessionsPerDay: perDay };
  const open = openSession(activity);
  if (open && open.siteId === site.id) return { ...base, state: 'running' };
  if (remaining <= 0 || sessionsLeft <= 0) return { ...base, state: 'used' };
  const firstId = site.after?.[userId];
  const first = firstId && sites.find((x) => x.id === firstId && x.childIds.includes(userId));
  if (first && siteStatus(first, activity, { userId, day, sites: [] }).state !== 'used') {
    return { ...base, state: 'locked', lockedBy: { id: first.id, name: first.name } };
  }
  return { ...base, state: 'ready' };
}

/** Starts a session (one at a time: a session still open is ended first). `limitSeconds`: what is left today. */
export function startSession(activity, site, day, now = Date.now(), { limitSeconds = null } = {}) {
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
    limitSeconds: limitSeconds ?? (site.maxMinutes || DEFAULT_MAX_MINUTES) * 60,
    counting: false,
  };
  activity.practice.push(s);
  if (activity.practice.length > MAX_SESSIONS) activity.practice.splice(0, activity.practice.length - MAX_SESSIONS);
  return s;
}

/**
 * Adds a report from the page: `seconds` of practice since its last report.
 * Never more than the time that really passed since then (plus a little slack).
 * With `end`, the session is closed (reason: done, idle, limit, closed). `counting`: whether
 * the page's clock is running now (lets the extension estimate the time left).
 */
export function reportSession(activity, id, { seconds = 0, end = null, counting = null } = {}, now = Date.now()) {
  const s = (activity.practice || []).find((x) => x.id === id);
  if (!s) throw new PracticeError(404, 'That practice session is not running any more.');
  if (!s.open) return s;
  const passed = Math.max(0, (now - Date.parse(s.lastBeat)) / 1000);
  // A page that stopped reporting for a while (sleep, offline) only gets its last stretch.
  const allowed = passed > STALE_AFTER ? 0 : Math.min(passed + BEAT_SLACK, MAX_BEAT);
  const add = Math.min(Math.max(0, Number(seconds) || 0), allowed);
  const limit = sessionLimit(s);
  s.seconds = round(Math.min(limit, s.seconds + add));
  s.lastBeat = iso(now);
  if (counting !== null) s.counting = Boolean(counting);
  // Within a second of the limit counts as reached (the page and the server round differently).
  if (s.seconds >= limit - 1) {
    s.seconds = limit;
    close(s, 'limit', iso(now));
  } else if (end === 'limit') close(s, 'limit', iso(now)); // the page's clock reached the limit first
  else if (end) close(s, ['done', 'idle', 'closed'].includes(end) ? end : 'done', iso(now));
  return s;
}

export const sessionLimit = (s) => s.limitSeconds ?? (s.maxMinutes || DEFAULT_MAX_MINUTES) * 60;

/**
 * What the Chrome extension needs about the practice session: the one running
 * now (with an estimate of the seconds left, for reminders), or one that just
 * ran out of time and whose tabs haven't been closed yet. Null otherwise.
 */
export function sessionForExtension(activity, now = Date.now()) {
  const list = activity.practice || [];
  const open = list.find((s) => s.open);
  const pick = open || [...list].reverse().find((s) => s.endedBy === 'limit' && !s.tabsClosedAt && now - Date.parse(s.end) <= CLOSE_TABS_WITHIN * 1000);
  if (!pick) return null;
  const limit = sessionLimit(pick);
  // The page reports every ~20 s; while it says the clock is counting, count the time since.
  const since = pick.open && pick.counting ? Math.min(Math.max(0, (now - Date.parse(pick.lastBeat)) / 1000), 60) : 0;
  return {
    id: pick.id,
    name: pick.name,
    host: pick.host,
    open: pick.open,
    endedBy: pick.endedBy,
    counting: Boolean(pick.open && pick.counting),
    remaining: pick.open ? Math.max(0, Math.round(limit - pick.seconds - since)) : 0,
    limitSeconds: limit,
    closeTabs: !pick.open && pick.endedBy === 'limit' && !pick.tabsClosedAt,
    reminders: REMINDERS,
  };
}

/** The extension closed the site's tabs after the time ran out. */
export function noteTabsClosed(activity, id, tabs, now = Date.now()) {
  const s = (activity.practice || []).find((x) => x.id === id);
  if (!s) throw new PracticeError(404, 'That practice session doesn’t exist.');
  if (s.open || s.endedBy !== 'limit') throw new PracticeError(409, 'That session’s time isn’t up.');
  if (s.tabsClosedAt) return { session: s, first: false };
  s.tabsClosedAt = iso(now);
  s.tabsClosed = Math.max(0, Math.min(50, Math.round(Number(tabs) || 0)));
  return { session: s, first: true };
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
      .map(({ id, siteId, name, host, day: d, start, end, seconds, open, endedBy, tabsClosedAt }) => ({ id, siteId, name, host, day: d, start, end, seconds: Math.round(seconds), open, endedBy, tabsClosedAt: tabsClosedAt || null })),
  };
}

