// The Owntube Chrome extension (extension/ folder): which websites a child
// visits in Chrome and for how long, sent to the parent's dashboard.
//
// What is recorded: the website's domain (e.g. "khanacademy.org") and the
// seconds the child spent on it, per day. Never page addresses beyond the
// domain, page titles or page content. The extension tells the child this on
// its first run and in its toolbar popup.
//
// Each child gets a long-lived token (shown once on the Family page) that the
// extension sends with every report. Only a SHA-256 hash of it is stored.
// Reports go to POST /ext/report; when the extension is removed, Chrome opens
// /ext/bye/<id>, which tells the parent.
//
// Storage:
//   DATA_DIR/extension.json      children[<id>] = { tokenHash, tokenHint, createdAt, byeId, lastReportAt, version, removedAt, batches: [...] }
//   DATA_DIR/activity/<id>.json  sites[YYYY-MM-DD][domain] = seconds

import path from 'node:path';
import crypto from 'node:crypto';
import { Store } from './store.js';

export const REPORT_EVERY_MIN = 5; // the extension reports this often while Chrome is open
export const QUIET_AFTER_MIN = 20; // no report for this long while the child uses Owntube → warn the parent
const MAX_DAY_SECONDS = 24 * 3600;
const MAX_BATCH_SECONDS = 8 * 3600; // what one report can add (Chrome offline for a while)
const MAX_ENTRIES = 500;
const MAX_BATCH_IDS = 50;

export class ExtensionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const isDay = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);

/** A website's domain, cleaned: lower case, no "www.", no port, path or user. Null if it isn't one. */
export function cleanDomain(d) {
  if (typeof d !== 'string') return null;
  let host = d.trim().toLowerCase();
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(host)) {
    try {
      host = new URL(host).hostname;
    } catch {
      return null;
    }
  }
  host = host.replace(/^www\./, '').replace(/\.$/, '');
  if (host.length > 253 || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) {
    // IPv4 addresses (a router page, a local server) are kept as they are.
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && host !== 'localhost') return null;
  }
  return host;
}

/**
 * Reads a report: { batch, version, entries: [{ day, domain, seconds }] }.
 * Returns the cleaned entries (same day+domain added up). Throws on nonsense.
 */
export function readReport(body) {
  const b = body || {};
  const entries = Array.isArray(b.entries) ? b.entries.slice(0, MAX_ENTRIES) : [];
  const sums = new Map();
  let total = 0;
  for (const e of entries) {
    const domain = cleanDomain(e?.domain);
    const seconds = Number(e?.seconds);
    if (!domain || !isDay(e?.day) || !Number.isFinite(seconds) || seconds <= 0) continue;
    const s = Math.min(seconds, MAX_DAY_SECONDS);
    total += s;
    const k = `${e.day}|${domain}`;
    sums.set(k, (sums.get(k) || 0) + s);
  }
  if (total > MAX_BATCH_SECONDS) throw new ExtensionError(400, 'That report covers more time than possible.');
  return {
    batch: typeof b.batch === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(b.batch) ? b.batch : null,
    version: typeof b.version === 'string' ? b.version.slice(0, 20) : '',
    acknowledged: b.acknowledged !== false,
    entries: [...sums.entries()].map(([k, seconds]) => {
      const [day, domain] = k.split('|');
      return { day, domain, seconds: Math.round(seconds * 10) / 10 };
    }),
  };
}

/** Adds cleaned entries to a person's activity (sites per day), never past 24 h a day. */
export function addSiteTime(activity, entries) {
  activity.sites ||= {};
  for (const { day, domain, seconds } of entries) {
    const d = (activity.sites[day] ||= {});
    const dayTotal = Object.values(d).reduce((n, s) => n + s, 0);
    const add = Math.max(0, Math.min(seconds, MAX_DAY_SECONDS - dayTotal));
    if (add > 0) d[domain] = Math.round(((d[domain] || 0) + add) * 10) / 10;
  }
}

/** Time per website for the dashboard. */
export function sitesSummary(activity, { day, days, week, top = 12 }) {
  const sites = activity.sites || {};
  const sumDays = (list) => Math.round(list.reduce((n, d) => n + Object.values(sites[d] || {}).reduce((a, s) => a + s, 0), 0));
  const per = new Map();
  for (const d of days) for (const [domain, s] of Object.entries(sites[d] || {})) per.set(domain, (per.get(domain) || 0) + s);
  const list = [...per.entries()].sort((a, b) => b[1] - a[1]);
  return {
    today: sumDays([day]),
    week: sumDays(week),
    total: sumDays(days),
    perDay: days.map((d) => ({ day: d, seconds: sumDays([d]) })),
    domains: list.slice(0, top).map(([domain, seconds]) => ({ domain, seconds: Math.round(seconds) })),
    more: Math.max(0, list.length - top),
  };
}

export class ExtensionLinks {
  constructor(dataDir) {
    this.store = new Store(path.join(dataDir, 'extension.json'), () => ({ version: 1, children: {} }), (d) => ({ version: 1, children: d?.children && typeof d.children === 'object' ? d.children : {} }));
  }

  async load() {
    await this.store.load();
    return this;
  }

  /** Makes a new token for a child (the old one stops working). Returns the token: shown once. */
  async newToken(childId) {
    const token = `otx_${crypto.randomBytes(24).toString('base64url')}`;
    await this.store.update((d) => {
      const c = d.children[childId] || {};
      d.children[childId] = {
        ...c,
        tokenHash: hash(token),
        tokenHint: token.slice(-4),
        createdAt: new Date().toISOString(),
        byeId: crypto.randomBytes(12).toString('hex'),
        removedAt: null,
        batches: [],
      };
    });
    return token;
  }

  async revoke(childId) {
    await this.store.update((d) => {
      delete d.children[childId];
    });
  }

  /** The child whose token this is, or null. */
  childForToken(token) {
    if (typeof token !== 'string' || !token.startsWith('otx_') || token.length > 100) return null;
    const h = Buffer.from(hash(token));
    for (const [id, c] of Object.entries(this.store.data.children)) {
      if (c.tokenHash && crypto.timingSafeEqual(Buffer.from(c.tokenHash), h)) return id;
    }
    return null;
  }

  childForBye(byeId) {
    for (const [id, c] of Object.entries(this.store.data.children)) if (c.byeId && c.byeId === byeId) return id;
    return null;
  }

  link(childId) {
    return this.store.data.children[childId] || null;
  }

  /** Public status for the parent (never the token or its hash). */
  status(childId, { lastSeenAt = null, now = Date.now() } = {}) {
    const c = this.link(childId);
    if (!c) return { linked: false };
    const last = c.lastReportAt ? Date.parse(c.lastReportAt) : null;
    const quietMs = QUIET_AFTER_MIN * 60_000;
    const seen = lastSeenAt ? Date.parse(lastSeenAt) : null;
    let state = 'waiting'; // set up, never reported yet
    if (c.removedAt && (!last || Date.parse(c.removedAt) > last)) state = 'removed';
    else if (last && now - last <= quietMs) state = c.acknowledged === false ? 'unread' : 'ok';
    else if (last) state = 'quiet';
    // Owntube was used lately, but the extension stayed silent: maybe turned off.
    const usingOwntube = Boolean(seen && now - seen < quietMs && (!last || seen - last > quietMs));
    return {
      linked: true,
      state,
      alert: state === 'removed' || (usingOwntube && state !== 'ok' && state !== 'unread'),
      lastReportAt: c.lastReportAt || null,
      version: c.version || '',
      createdAt: c.createdAt,
      removedAt: c.removedAt || null,
      tokenHint: c.tokenHint,
      byeId: c.byeId,
    };
  }

  /** Records a report. Returns false when this batch was already received (a retry). */
  async noteReport(childId, report) {
    return this.store.update((d) => {
      const c = d.children[childId];
      if (!c) return false;
      c.batches ||= [];
      if (report.batch && c.batches.includes(report.batch)) {
        c.lastReportAt = new Date().toISOString();
        return false; // a retry of a report already counted
      }
      if (report.batch) {
        c.batches.push(report.batch);
        if (c.batches.length > MAX_BATCH_IDS) c.batches.splice(0, c.batches.length - MAX_BATCH_IDS);
      }
      c.lastReportAt = new Date().toISOString();
      c.version = report.version || c.version || '';
      c.acknowledged = report.acknowledged;
      c.removedAt = null;
      c.alertedAt = null;
      return true;
    });
  }

  async noteRemoved(childId) {
    await this.store.update((d) => {
      const c = d.children[childId];
      if (c) c.removedAt = new Date().toISOString();
    });
  }
}
