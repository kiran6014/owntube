// Runs of the auto loops from YouTube captions (lib/autoloops.js) for the
// Admin's library: which videos are waiting, a copy of library.json before a
// run saves anything, a log file, and a report of what each video got.
//
// Files (in DATA_DIR):
//   auto-loops.json                    settings + report (per video) + recent runs
//   logs/auto-loops.log                one line per event (kept to about 1 MB)
//   backups/auto-loops/library-*.json  library.json before each saving run (last 14)
//
// Videos that already have loops (yours or any other) are never touched.

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Store, newId } from './store.js';
import { cleanSettings, planVideo, loopTexts, clock } from './autoloops.js';

const KEEP_BACKUPS = 14;
const KEEP_RUNS = 20;
const MAX_LOG_BYTES = 1024 * 1024;
const RUN_TTL_MS = 6 * 3600 * 1000;

export class AutoLoopsError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const empty = () => ({ settings: cleanSettings({}), videos: {}, runs: [] });
const fix = (raw) => ({
  settings: cleanSettings(raw?.settings || {}),
  videos: raw?.videos && typeof raw.videos === 'object' ? raw.videos : {},
  runs: Array.isArray(raw?.runs) ? raw.runs.slice(0, KEEP_RUNS) : [],
});

const stampName = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');

export class AutoLoops {
  /** @param {{ dataDir: string, library: Store, log?: { log: Function } }} opts */
  constructor({ dataDir, library, log }) {
    this.dataDir = dataDir;
    this.library = library;
    this.console = log || console;
    this.state = new Store(path.join(dataDir, 'auto-loops.json'), empty, fix);
    this.logFile = path.join(dataDir, 'logs', 'auto-loops.log');
    this.backupDir = path.join(dataDir, 'backups', 'auto-loops');
    this.runs = new Map(); // runId -> { id, dry, videos:Set, startedAt, counts }
  }

  async load() {
    await this.state.load();
    return this;
  }

  get settings() {
    return this.state.data.settings;
  }

  async saveSettings(raw) {
    return this.state.update((d) => {
      d.settings = cleanSettings({ ...d.settings, ...raw });
      return d.settings;
    });
  }

  async log(line) {
    const text = `${new Date().toISOString()} ${line}\n`;
    try {
      await fs.mkdir(path.dirname(this.logFile), { recursive: true });
      const st = await fs.stat(this.logFile).catch(() => null);
      if (st && st.size > MAX_LOG_BYTES) await fs.rename(this.logFile, `${this.logFile}.1`);
      await fs.appendFile(this.logFile, text);
    } catch (err) {
      this.console.log?.(`auto loops: could not write the log: ${err.message}`);
    }
  }

  async readLog(lines = 200) {
    try {
      const text = await fs.readFile(this.logFile, 'utf8');
      return text.trimEnd().split('\n').slice(-lines).join('\n');
    } catch {
      return '';
    }
  }

  /**
   * YouTube videos waiting for loops: no loops yet, not done before and,
   * unless `includeSkipped`, not skipped for good (no chapter list, no match).
   */
  waiting({ includeSkipped = false } = {}) {
    const report = this.state.data.videos;
    return this.library.data.videos
      .filter((v) => v.source === 'youtube' && v.youtubeId && !(v.loops || []).length)
      .filter((v) => {
        const r = report[v.id];
        if (!r) return true;
        if (r.status === 'done') return false;
        if (r.status === 'skipped') return includeSkipped;
        return true;
      })
      .map((v) => ({ id: v.id, youtubeId: v.youtubeId, title: v.title }));
  }

  /** Starts a run: the list of videos to do, and a copy of library.json first (unless dry). */
  async startRun({ dry = false, videoId = '', videoIds = null, includeSkipped = false, cutGaps = false } = {}) {
    let videos;
    if (Array.isArray(videoIds)) {
      // Videos you ticked: only YouTube videos that have no loops yet (the rest are left alone).
      const want = new Set(videoIds.map(String));
      videos = this.library.data.videos
        .filter((v) => want.has(v.id) && v.source === 'youtube' && v.youtubeId && (dry || !(v.loops || []).length))
        .map((v) => ({ id: v.id, youtubeId: v.youtubeId, title: v.title }));
      if (!videos.length) throw new AutoLoopsError(400, 'None of the chosen videos can get loops (they must be YouTube videos without saved loops).');
    } else if (videoId) {
      const v = this.library.data.videos.find((x) => x.id === videoId);
      if (!v) throw new AutoLoopsError(404, 'That video is no longer in your library.');
      if (v.source !== 'youtube' || !v.youtubeId) throw new AutoLoopsError(400, 'Auto loops from captions only work for YouTube videos.');
      if ((v.loops || []).length && !dry) throw new AutoLoopsError(409, `“${v.title}” already has ${v.loops.length} saved loop(s), so it is left alone. Remove them first if you want new ones.`);
      videos = [{ id: v.id, youtubeId: v.youtubeId, title: v.title }];
    } else {
      videos = this.waiting({ includeSkipped });
    }
    this.cleanupRuns();
    const run = { id: crypto.randomBytes(8).toString('hex'), dry: Boolean(dry), videos: new Set(videos.map((v) => v.id)), startedAt: new Date().toISOString(), counts: { done: 0, skipped: 0, failed: 0, loops: 0 }, backup: null, cutGaps: cutGaps === true };
    if (!run.dry && videos.length) run.backup = await this.backup();
    this.runs.set(run.id, run);
    await this.log(`run ${run.id} started${run.dry ? ' (dry run: nothing is saved)' : ''}: ${videos.length} video(s)${run.backup ? `, backup ${path.basename(run.backup)}` : ''}`);
    return { runId: run.id, dry: run.dry, cutGaps: run.cutGaps, videos, backup: run.backup ? path.relative(this.dataDir, run.backup) : null, settings: this.settings };
  }

  cleanupRuns() {
    const now = Date.now();
    for (const [id, r] of this.runs) if (now - Date.parse(r.startedAt) > RUN_TTL_MS) this.runs.delete(id);
  }

  async backup() {
    await fs.mkdir(this.backupDir, { recursive: true });
    const file = path.join(this.backupDir, `library-${stampName()}.json`);
    await fs.writeFile(file, JSON.stringify(this.library.data, null, 2));
    const old = (await fs.readdir(this.backupDir)).filter((f) => /^library-\d{8}-\d{6}\.json$/.test(f)).sort();
    for (const f of old.slice(0, Math.max(0, old.length - KEEP_BACKUPS))) await fs.unlink(path.join(this.backupDir, f)).catch(() => {});
    return file;
  }

  /**
   * Captions of one video arrived from the browser. Makes the loops and,
   * unless it's a dry run, saves them (only if the video still has none).
   */
  async submit(runId, videoId, payload = {}) {
    const run = this.runs.get(runId);
    if (!run) throw new AutoLoopsError(404, 'This run has ended. Start it again from the loop helper.');
    if (!run.videos.has(videoId)) throw new AutoLoopsError(400, 'That video is not part of this run.');
    const v = this.library.data.videos.find((x) => x.id === videoId);
    if (!v) throw new AutoLoopsError(404, 'That video is no longer in your library.');
    const title = v.title;
    const base = { videoId, youtubeId: v.youtubeId, title, at: new Date().toISOString(), dry: run.dry };
    let entry;
    if (payload.error) {
      // The browser could not get the captions (none in French, video unavailable…).
      const plan = payload.description ? planVideo({ description: payload.description, duration: payload.duration, cues: [] }, this.settings) : null;
      if (plan?.permanent) entry = { ...base, status: 'skipped', code: plan.code, reason: plan.reason };
      else entry = { ...base, status: 'failed', code: 'browser', reason: String(payload.error).slice(0, 300) };
    } else {
      const plan = planVideo({ description: payload.description, duration: payload.duration || v.duration, cues: payload.cues, track: payload.track }, { ...this.settings, cutGaps: run.cutGaps });
      if (!plan.ok) {
        entry = { ...base, status: plan.permanent ? 'skipped' : 'failed', code: plan.code, reason: plan.reason, ...(plan.chapter ? { chapter: chapterOf(plan.chapter) } : {}) };
        if (run.dry && plan.loops) entry.preview = plan.loops;
      } else if (run.dry) {
        entry = { ...base, status: 'preview', chapter: chapterOf(plan.chapter), loops: plan.loops.length, preview: plan.loops, track: trackOf(payload.track), mode: plan.mode, gaps: gapsOf(plan) };
      } else {
        const saved = await this.library.update((data) => {
          const video = data.videos.find((x) => x.id === videoId);
          if (!video) return { gone: true };
          if ((video.loops || []).length) return { had: video.loops.length };
          const now = new Date().toISOString();
          video.loops = plan.loops.map((l) => ({ id: newId(), ...l, ...loopTexts(payload.cues, l, this.settings.shiftSeconds), auto: true, createdAt: now }));
          return { added: video.loops.length };
        });
        if (saved.gone) entry = { ...base, status: 'failed', code: 'gone', reason: 'The video was removed from your library during the run.' };
        else if (saved.had) entry = { ...base, status: 'failed', code: 'has-loops', reason: `It got ${saved.had} loop(s) during the run, so it was left alone.` };
        else entry = { ...base, status: 'done', chapter: chapterOf(plan.chapter), loops: saved.added, track: trackOf(payload.track), mode: plan.mode, gaps: gapsOf(plan) };
      }
    }
    const key = entry.status === 'preview' ? 'done' : entry.status;
    run.counts[key] = (run.counts[key] || 0) + 1;
    if (entry.loops && !run.dry) run.counts.loops += entry.loops;
    // A dry run doesn't change the report of a video, only shows the result.
    if (!run.dry) {
      await this.state.update((d) => {
        d.videos[videoId] = (({ preview, ...rest }) => rest)(entry);
      });
    }
    await this.log(`run ${runId} ${entry.status} ${v.youtubeId} “${title}”: ${entry.status === 'done' || entry.status === 'preview' ? `${entry.loops} loops, ${clock(entry.chapter.start)}–${clock(entry.chapter.end)}` : `${entry.code}: ${entry.reason}`}`);
    return entry;
  }

  async finishRun(runId, { stopped = false, note = '' } = {}) {
    const run = this.runs.get(runId);
    if (!run) return null;
    this.runs.delete(runId);
    const summary = { id: run.id, dry: run.dry, startedAt: run.startedAt, endedAt: new Date().toISOString(), videos: run.videos.size, ...run.counts, stopped: Boolean(stopped), ...(note ? { note: String(note).slice(0, 200) } : {}), backup: run.backup ? path.relative(this.dataDir, run.backup) : null };
    await this.state.update((d) => {
      d.runs = [summary, ...d.runs].slice(0, KEEP_RUNS);
    });
    await this.log(`run ${runId} ${stopped ? 'stopped' : 'finished'}: ${run.counts.done} done, ${run.counts.skipped} skipped, ${run.counts.failed} failed${note ? ` (${note})` : ''}`);
    return summary;
  }

  /** For the Settings page: settings, waiting count, recent runs, and the per-video report. */
  overview() {
    const titles = new Map(this.library.data.videos.map((v) => [v.id, v]));
    const report = Object.values(this.state.data.videos)
      .map((r) => {
        const v = titles.get(r.videoId);
        return { ...r, title: v?.title || r.title, inLibrary: Boolean(v), loopsNow: v ? (v.loops || []).length : 0 };
      })
      .sort((a, b) => String(b.at).localeCompare(String(a.at)))
      .slice(0, 300);
    return { settings: this.settings, waiting: this.waiting().length, waitingWithSkipped: this.waiting({ includeSkipped: true }).length, runs: this.state.data.runs, report };
  }
}

const gapsOf = (plan) => (plan.gaps || []).slice(0, 20).map((g) => ({ a: g.a, b: g.b }));
const chapterOf = (c) => ({ title: c.title, start: c.start, end: c.end });
const trackOf = (t) => (t && typeof t === 'object' ? { lang: String(t.lang || '').slice(0, 20), kind: t.kind === 'asr' ? 'asr' : 'manual' } : undefined);
