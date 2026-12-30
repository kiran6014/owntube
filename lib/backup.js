// Export and import of the library data (videos, playlists, notes, saved loops).
// Uploaded files are NOT part of the export file, only their names and paths:
// copy the data/uploads and data/files folders for those (see README, "Backup, export and import").

import { newId } from './store.js';
import { TEST_MODE_KEYS } from './accounts.js';
import { MAX_SECTIONS, cleanSections, placePlaylist, sameName } from './sections.js';
import { KINDS, MAX_ABOUT, typeOf } from './files.js';
import { cleanLine, cleanPicture } from './notes.js';

// Format 2 added reading texts and practice results. Format 3 added the
// children's libraries ("family"). Format 1 and 2 files still import.
export const EXPORT_FORMAT = 3;
export const LEVELS = ['A1', 'A2', 'B1', 'B2'];
const MAX_TEXT_CHARS = 30000;
const SOURCES = new Set(['youtube', 'drive', 'upload', 'facebook']);
const SAFE_FILE = /^[A-Za-z0-9_-]{1,64}\.[A-Za-z0-9]{1,8}$/;
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const date = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : new Date().toISOString());
const id = (v) => (typeof v === 'string' && SAFE_ID.test(v) ? v : newId());

function cleanThumb(t) {
  if (typeof t !== 'string') return null;
  const local = t.match(/^\/media\/thumbnails\/([^/]+)$/);
  if (local) return SAFE_FILE.test(local[1]) ? t : null;
  if (/^https:\/\/(i\.ytimg\.com|drive\.google\.com)\//.test(t)) return t.slice(0, 500);
  return null;
}

function cleanNotes(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((n) => n && (str(n.text, 2000) || num(n.time) !== null || cleanPicture(n.picture)))
    .slice(0, 5000)
    .map((n) => {
      const line = cleanLine(n.line);
      const picture = cleanPicture(n.picture);
      return { id: id(n.id), time: num(n.time), text: str(n.text, 2000), ...(line ? { line } : {}), ...(picture ? { picture } : {}), createdAt: date(n.createdAt) };
    });
}

export function cleanLoops(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((l) => l && num(l.a) !== null && num(l.b) !== null && l.b > l.a)
    .slice(0, 500)
    .map((l) => ({ id: id(l.id), a: Math.round(l.a * 100) / 100, b: Math.round(l.b * 100) / 100, label: str(l.label, 80), ...(typeof l.fr === 'string' && l.fr ? { fr: str(l.fr, 500) } : {}), ...(typeof l.en === 'string' && l.en ? { en: str(l.en, 500) } : {}), ...(l.auto === true ? { auto: true } : {}), createdAt: date(l.createdAt) }))
    .sort((x, y) => x.a - y.a);
}

function cleanVideo(v) {
  if (!v || typeof v !== 'object' || !SOURCES.has(v.source)) return null;
  const base = {
    id: id(v.id),
    source: v.source,
    title: str(v.title, 200) || 'Untitled video',
    language: str(v.language, 40),
    thumbnail: cleanThumb(v.thumbnail),
    notes: cleanNotes(v.notes),
    loops: cleanLoops(v.loops),
    subtitles: [],
    addedAt: date(v.addedAt),
  };
  // Pictures, PDFs and audio files, which live in playlists only (lib/files.js).
  if (v.kind !== undefined) {
    if (!KINDS.includes(v.kind) || !['upload', 'drive'].includes(v.source)) return null;
    if (v.source === 'upload' && typeOf(v.file?.storedName)?.kind !== v.kind) return null;
    base.kind = v.kind;
    base.about = str(v.about, MAX_ABOUT);
  }
  if (v.loopsVerified) base.loopsVerified = date(v.loopsVerified);
  if (v.textVerified) base.textVerified = date(v.textVerified);
  if (v.testEligible) base.testEligible = date(v.testEligible);
  if (v.author) base.author = str(v.author, 200);
  if (v.duration) base.duration = num(v.duration);
  if (v.source === 'youtube') {
    if (!/^[A-Za-z0-9_-]{11}$/.test(v.youtubeId || '')) return null;
    return { ...base, youtubeId: v.youtubeId, start: num(v.start) || 0, url: `https://www.youtube.com/watch?v=${v.youtubeId}` };
  }
  if (v.source === 'drive') {
    if (!/^[A-Za-z0-9_-]{20,}$/.test(v.driveId || '')) return null;
    return { ...base, driveId: v.driveId, url: `https://drive.google.com/file/d/${v.driveId}/view` };
  }
  if (v.source === 'facebook') {
    if (!/^\d{5,25}$/.test(v.facebookId || '') || typeof v.url !== 'string' || !/^https:\/\/www\.facebook\.com\//.test(v.url)) return null;
    return { ...base, facebookId: v.facebookId, facebookKind: v.facebookKind === 'reel' ? 'reel' : 'video', url: v.url.slice(0, 500) };
  }
  // upload
  const f = v.file;
  if (!f || !SAFE_FILE.test(f.storedName || '')) return null;
  const subtitles = (Array.isArray(v.subtitles) ? v.subtitles : [])
    .filter((s) => s && SAFE_FILE.test(s.storedName || ''))
    .map((s) => ({ id: id(s.id), storedName: s.storedName, label: str(s.label, 200) || 'Subtitles', lang: str(s.lang, 40) }));
  return {
    ...base,
    subtitles,
    file: { storedName: f.storedName, originalName: str(f.originalName, 255), size: num(f.size) || 0, mime: str(f.mime, 100) },
  };
}

const level = (v) => (LEVELS.includes(v) ? v : '');
const httpUrl = (v) => (typeof v === 'string' && /^https?:\/\/\S+$/i.test(v.trim()) ? v.trim().slice(0, 1000) : '');
const int = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : 0);

export function cleanWords(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list
    .filter((w) => w && typeof w.word === 'string' && w.word.trim())
    .map((w) => ({ word: str(w.word, 60), meaning: str(w.meaning, 300) }))
    .filter((w) => !seen.has(w.word.toLowerCase()) && seen.add(w.word.toLowerCase()))
    .slice(0, 1000);
}

/** A reading text, cleaned. Returns null when it has no text. */
export function cleanText(t) {
  if (!t || typeof t !== 'object') return null;
  const body = typeof t.body === 'string' ? t.body.replace(/\r\n?/g, '\n').trim().slice(0, MAX_TEXT_CHARS) : '';
  if (!body) return null;
  return {
    id: id(t.id),
    title: str(t.title, 200) || 'Untitled text',
    level: level(t.level),
    body,
    sourceUrl: httpUrl(t.sourceUrl),
    sourceName: str(t.sourceName, 100),
    words: cleanWords(t.words),
    dictationPos: int(t.dictationPos, 100000),
    createdAt: date(t.createdAt),
  };
}

/** A quiz or dictation result, cleaned. */
export function cleanResult(r) {
  if (!r || typeof r !== 'object' || !['quiz', 'dictation', 'loops'].includes(r.kind)) return null;
  const score = typeof r.score === 'number' && Number.isFinite(r.score) ? Math.max(0, Math.min(100, Math.round(r.score))) : null;
  if (score === null) return null;
  const out = { id: id(r.id), kind: r.kind, textId: typeof r.textId === 'string' && SAFE_ID.test(r.textId) ? r.textId : '', level: level(r.level), score, total: int(r.total, 100000), correct: int(r.correct, 100000), date: date(r.date) };
  if (r.kind === 'dictation') for (const k of ['accents', 'spelling', 'missing', 'extra', 'wrong']) out[k] = int(r[k], 100000);
  if (r.kind === 'loops') {
    out.title = str(r.title, 200);
    out.mode = TEST_MODE_KEYS.includes(r.mode) ? r.mode : 'fr';
    out.items = (Array.isArray(r.items) ? r.items : [])
      .filter((i) => i && SAFE_ID.test(i.videoId || '') && SAFE_ID.test(i.loopId || ''))
      .slice(0, 500)
      .map((i) => ({ videoId: i.videoId, loopId: i.loopId, score: Math.max(0, Math.min(100, Math.round(Number(i.score) || 0))) }));
  }
  return out;
}

/** Validates an export file. Throws an Error with a readable message if it isn't one. */
export function readExport(raw, nested = false) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('This file is not an Owntube export.');
  if (raw.app && raw.app !== 'owntube') throw new Error('This file was made by another app, not Owntube.');
  if (!Array.isArray(raw.videos) || !Array.isArray(raw.playlists)) throw new Error('This file is not an Owntube export (it has no videos or playlists list).');
  if (raw.format && raw.format > EXPORT_FORMAT) throw new Error('This export was made by a newer version of Owntube. Update Owntube first.');

  let rejected = 0;
  const videos = [];
  const seen = new Set();
  for (const v of raw.videos) {
    const clean = cleanVideo(v);
    if (!clean || seen.has(clean.id)) {
      rejected += 1;
      continue;
    }
    seen.add(clean.id);
    videos.push(clean);
  }
  const sections = cleanSections(raw.sections);
  const playlists = raw.playlists
    .filter((p) => p && typeof p === 'object')
    .map((p) => {
      const out = {
        id: id(p.id),
        name: str(p.name, 200) || 'Imported playlist',
        videoIds: [...new Set((Array.isArray(p.videoIds) ? p.videoIds : []).filter((x) => seen.has(x)))],
        skipped: (Array.isArray(p.skipped) ? p.skipped : []).filter((x) => typeof x === 'string' && /^[A-Za-z0-9_-]{11}$/.test(x)),
        createdAt: date(p.createdAt),
      };
      if (typeof p.youtubeListId === 'string' && /^[A-Za-z0-9_-]{10,64}$/.test(p.youtubeListId)) out.youtubeListId = p.youtubeListId;
      if (p.syncedAt) out.syncedAt = date(p.syncedAt);
      if (p.shared === true) out.shared = true;
      return placePlaylist(out, p.sectionId, sections);
    });
  const texts = [];
  const textIds = new Set();
  for (const t of Array.isArray(raw.texts) ? raw.texts : []) {
    const clean = cleanText(t);
    if (!clean || textIds.has(clean.id)) {
      rejected += 1;
      continue;
    }
    textIds.add(clean.id);
    texts.push(clean);
  }
  const results = (Array.isArray(raw.results) ? raw.results : []).map(cleanResult).filter(Boolean).slice(0, 50000);
  // Children's libraries (format 3), matched to accounts by email on import.
  const family = [];
  for (const c of Array.isArray(raw.family) && !nested ? raw.family : []) {
    const email = str(c?.email, 200).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !Array.isArray(c.videos) || !Array.isArray(c.playlists)) {
      rejected += 1;
      continue;
    }
    const lib = readExport(c, true);
    rejected += lib.rejected;
    const assignments = (Array.isArray(c.assignments) ? c.assignments : [])
      .filter((a) => a && ['video', 'playlist'].includes(a.kind) && SAFE_ID.test(a.targetId || '') && ['daily', 'weekly', 'monthly'].includes(a.schedule))
      .slice(0, 1000)
      .map((a) => {
        const minutes = Number(a.minutesPerDay);
        return {
          kind: a.kind,
          targetId: a.targetId,
          from: a.from === 'child' ? 'child' : 'admin',
          schedule: a.schedule,
          ...(Number.isInteger(minutes) && minutes >= 5 && minutes <= 120 ? { minutesPerDay: minutes } : {}),
          title: str(a.title, 200),
          manual: cleanManual(a.manual),
          createdAt: date(a.createdAt),
        };
      });
    family.push({ ...lib, name: str(c.name, 60) || email.split('@')[0], email, pages: Array.isArray(c.pages) ? c.pages.filter((x) => typeof x === 'string') : undefined, testModes: Array.isArray(c.testModes) ? c.testModes.filter((x) => typeof x === 'string') : undefined, presence: c.presence && typeof c.presence === 'object' ? c.presence : undefined, assignments });
  }
  return { videos, playlists, sections, texts, results, rejected, family, activity: cleanActivity(raw.activity), practiceSites: nested ? [] : cleanPracticeSites(raw.practiceSites) };
}

const sourceKey = (v) =>
  v.source === 'youtube' ? `yt:${v.youtubeId}` : v.source === 'drive' ? `drive:${v.driveId}` : v.source === 'facebook' ? `fb:${v.facebookId}` : `file:${v.file?.storedName}`;

function mergeById(target, items) {
  let added = 0;
  const ids = new Set(target.map((x) => x.id));
  for (const item of items) {
    if (ids.has(item.id)) continue;
    target.push(item);
    added += 1;
  }
  return added;
}

/**
 * Merges an imported library into the current one (in place).
 * Nothing that already exists is deleted or overwritten: missing videos,
 * playlists, notes and loops are added.
 */
export function mergeLibrary(current, incoming) {
  const stats = { videosAdded: 0, playlistsAdded: 0, notesAdded: 0, loopsAdded: 0, textsAdded: 0, resultsAdded: 0 };
  const byId = new Map(current.videos.map((v) => [v.id, v]));
  const byKey = new Map(current.videos.map((v) => [sourceKey(v), v]));
  const idMap = new Map();
  const newVideos = [];
  for (const v of incoming.videos) {
    const existing = byId.get(v.id) || byKey.get(sourceKey(v));
    if (existing) {
      idMap.set(v.id, existing.id);
      existing.notes ||= [];
      existing.loops ||= [];
      stats.notesAdded += mergeById(existing.notes, v.notes);
      stats.loopsAdded += mergeById(existing.loops, v.loops);
      existing.notes.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
      existing.loops.sort((a, b) => a.a - b.a);
    } else {
      idMap.set(v.id, v.id);
      newVideos.push(v);
      byKey.set(sourceKey(v), v);
      stats.videosAdded += 1;
    }
  }
  current.videos.push(...newVideos);

  // Sections are matched by id or name; playlists you already have stay where they are.
  current.sections ||= [];
  const sectionMap = new Map();
  for (const s of incoming.sections || []) {
    let have = current.sections.find((x) => x.id === s.id) || current.sections.find((x) => sameName(x.name, s.name));
    if (!have && current.sections.length < MAX_SECTIONS) current.sections.push((have = { ...s }));
    if (have) sectionMap.set(s.id, have.id);
  }

  const playlistIds = new Map(current.playlists.map((p) => [p.id, p]));
  for (const p of incoming.playlists) {
    const videoIds = [...new Set(p.videoIds.map((x) => idMap.get(x)).filter(Boolean))];
    const existing = playlistIds.get(p.id);
    if (existing) {
      for (const vid of videoIds) if (!existing.videoIds.includes(vid)) existing.videoIds.push(vid);
      existing.skipped = [...new Set([...(existing.skipped || []), ...p.skipped])];
    } else {
      current.playlists.push(placePlaylist({ ...p, videoIds }, sectionMap.get(p.sectionId), current.sections));
      stats.playlistsAdded += 1;
    }
  }
  current.texts ||= [];
  current.results ||= [];
  stats.textsAdded = mergeById(current.texts, incoming.texts || []);
  stats.resultsAdded = mergeById(current.results, incoming.results || []);
  current.results.sort((a, b) => a.date.localeCompare(b.date));
  return stats;
}

function cleanManual(m) {
  const out = {};
  if (m && typeof m === 'object') for (const [k, v] of Object.entries(m).slice(0, 2000)) if (/^[DWM][0-9-]{7,10}(\|[A-Za-z0-9_-]{1,64})?$/.test(k)) out[k] = date(v);
  return out;
}

const nums = (list, max) => (Array.isArray(list) ? list.slice(0, max).map((n) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0)) : []);

/** Watch tracking from an export file (see lib/tracking.js for the shape). */
export function cleanActivity(a) {
  const out = { version: 1, days: {}, videos: {} };
  if (!a || typeof a !== 'object') return out;
  for (const [day, d] of Object.entries(a.days || {}).slice(0, 5000)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !d || typeof d !== 'object') continue;
    const videos = {};
    for (const [id, v] of Object.entries(d.videos || {}).slice(0, 2000)) {
      if (!SAFE_ID.test(id) || !v) continue;
      videos[id] = { seconds: num(v.seconds) || 0, cover: nums(v.cover, 8640).map(Math.floor), loops: int(v.loops, 1e7) };
    }
    out.days[day] = { seconds: num(d.seconds) || 0, videos };
  }
  for (const [id, v] of Object.entries(a.videos || {}).slice(0, 20000)) {
    if (!SAFE_ID.test(id) || !v) continue;
    out.videos[id] = { title: str(v.title, 200), duration: num(v.duration), heat: nums(v.heat, 8640), loops: int(v.loops, 1e7), seconds: num(v.seconds) || 0 };
    if (v.completedAt) out.videos[id].completedAt = date(v.completedAt);
    if (v.lastWatchedAt) out.videos[id].lastWatchedAt = date(v.lastWatchedAt);
  }
  // Time on practice web pages (lib/practice.js). Sessions come back closed.
  out.practice = [];
  for (const s of Array.isArray(a.practice) ? a.practice.slice(-3000) : []) {
    if (!s || !SAFE_ID.test(s.id || '') || !/^\d{4}-\d{2}-\d{2}$/.test(s.day || '')) continue;
    const start = date(s.start);
    out.practice.push({
      id: s.id,
      siteId: SAFE_ID.test(s.siteId || '') ? s.siteId : '',
      name: str(s.name, 80),
      host: str(s.host, 200),
      day: s.day,
      start,
      end: s.end ? date(s.end) : start,
      lastBeat: s.lastBeat ? date(s.lastBeat) : start,
      seconds: Math.min(num(s.seconds) || 0, 24 * 3600),
      open: false,
      endedBy: str(s.endedBy, 20) || 'stopped',
    });
  }
  // Time per website from the Chrome extension: sites[day][domain] = seconds.
  out.sites = {};
  for (const [day, d] of Object.entries(a.sites && typeof a.sites === 'object' ? a.sites : {}).slice(0, 5000)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !d || typeof d !== 'object') continue;
    const row = {};
    for (const [domain, sec] of Object.entries(d).slice(0, 2000)) {
      if (/^[a-z0-9.-]{1,253}$/.test(domain) && num(sec)) row[domain] = Math.min(num(sec), 86400);
    }
    out.sites[day] = row;
  }
  // Visits from the Chrome extension: { id, domain, from, to }.
  out.visits = [];
  for (const v of Array.isArray(a.visits) ? a.visits.slice(-5000) : []) {
    if (!v || !/^[A-Za-z0-9_-]{8,40}$/.test(v.id || '') || !/^[a-z0-9.-]{1,253}$/.test(v.domain || '')) continue;
    const from = Date.parse(v.from);
    const to = Date.parse(v.to);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) continue;
    out.visits.push({ id: v.id, domain: v.domain, from: new Date(from).toISOString(), to: new Date(to).toISOString() });
  }
  return out;
}

/** Practice web pages from an export file; children are named by email. */
export function cleanPracticeSites(list) {
  const out = [];
  for (const p of Array.isArray(list) ? list.slice(0, 100) : []) {
    const url = str(p?.url, 500);
    if (!/^https?:\/\//i.test(url)) continue;
    out.push({
      name: str(p.name, 80) || url,
      url,
      childEmails: (Array.isArray(p.childEmails) ? p.childEmails : []).map((e) => str(e, 200).toLowerCase()).filter(Boolean),
      idleMinutes: p.idleMinutes,
      maxMinutes: p.maxMinutes,
      sessionsPerDay: p.sessionsPerDay,
      atEnd: p.atEnd,
      // Order: which site comes first for which child, by email and web address.
      after: (Array.isArray(p.after) ? p.after.slice(0, 50) : [])
        .map((a) => ({ childEmail: str(a?.childEmail, 200).toLowerCase(), url: str(a?.url, 500) }))
        .filter((a) => a.childEmail && /^https?:\/\//i.test(a.url)),
    });
  }
  return out;
}

/** Adds days and videos that aren't tracked yet; what is already there stays. */
export function mergeActivity(current, incoming) {
  for (const [day, d] of Object.entries(incoming.days)) if (!current.days[day]) current.days[day] = d;
  for (const [id, v] of Object.entries(incoming.videos)) if (!current.videos[id]) current.videos[id] = v;
  current.sites ||= {};
  for (const [day, d] of Object.entries(incoming.sites || {})) if (!current.sites[day]) current.sites[day] = d;
  current.visits ||= [];
  const seenVisits = new Set(current.visits.map((v) => v.id));
  const newVisits = (incoming.visits || []).filter((v) => !seenVisits.has(v.id));
  if (newVisits.length) current.visits = [...current.visits, ...newVisits].sort((a, b) => a.from.localeCompare(b.from)).slice(-5000);
  current.practice ||= [];
  const have = new Set(current.practice.map((s) => s.id));
  const added = (incoming.practice || []).filter((s) => !have.has(s.id));
  if (added.length) current.practice = [...current.practice, ...added].sort((a, b) => a.start.localeCompare(b.start));
}
