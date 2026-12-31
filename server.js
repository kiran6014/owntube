// Owntube: a private video library for a family.
// Runs only on this computer by default (127.0.0.1). Everyone logs in with an
// email and password: one Admin (the parent) and the children's accounts.
// No analytics, no public sharing. YouTube, Google Drive and Facebook videos
// are embedded with their own players; uploaded files are kept on disk in
// DATA_DIR/uploads.

import express from 'express';
import multer from 'multer';
import fsp from 'node:fs/promises';
import os from 'node:os';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, newId, currentRev } from './lib/store.js';
import {
  parseYouTubeUrl,
  parseDriveUrl,
  parseYouTubePlaylistUrl,
  youTubePlaylistTitle,
  checkYouTube,
  checkDrive,
  youTubeThumbnail,
  driveThumbnail,
  fetchWithTimeout,
} from './lib/sources.js';
import { parseFacebookUrl, resolveFacebookShare } from './lib/facebook.js';
import { readExport, mergeLibrary, mergeActivity, EXPORT_FORMAT, cleanText, cleanResult, cleanWords } from './lib/backup.js';
import { readUrl, wikiSearch, wikiRandom, wikiPage, lookupWord, guessLevel, ReadingError, WIKIS } from './lib/reading.js';
import { Explanations, ExplainError } from './lib/explanations.js';
import { Gemini, geminiConfig } from './lib/gemini.js';
import { ReadyServer, READY_MODELS, DEFAULT_READY_MODEL } from './lib/readyserver.js';
import { ExplainRunner } from './lib/explain-runner.js';
import { Tef, TefError } from './lib/tef.js';
import { TefTests } from './lib/tef-tests.js';
import { Vocab, VocabError } from './lib/vocab.js';
import { Grammar, GrammarError } from './lib/grammar.js';
import { OneDrive, OneDriveError, ITEM_ID, fileName } from './lib/onedrive.js';
import { cleanLine } from './lib/notes.js';
import { ENGINES } from './public/js/explain-prompt.js';
import { answerOf } from './public/js/test-core.js';
import { toWebVtt } from './lib/subtitles.js';
import { parseCues, loopsFrom } from './lib/transcript.js';
import { AutoLoops, AutoLoopsError } from './lib/autoloops-runner.js';
import { readSettings, mergeSettings } from './lib/settings.js';
import { telegramConfig } from './lib/telegram.js';
import { BotManager, BotError } from './lib/bots.js';
import { MAX_SECTIONS, cleanSectionName, placePlaylist, sameName } from './lib/sections.js';
import { Accounts, AccountError, publicUser, PAGES } from './lib/accounts.js';
import { Family } from './lib/family.js';
import { Tracker, TrackingError, SCHEDULES, MIN_MINUTES_PER_DAY, MAX_MINUTES_PER_DAY, cleanMinutesPerDay, assignmentStatus, heatmapOf, percentOf, periodOf, daysBetween, addDays, cleanDay, DONE_AT } from './lib/tracking.js';
import { PracticeError, cleanSite, startSession, reportSession, notePresence, closeStale, openSession, practiceSummary, siteStatus, sessionForExtension, noteTabsClosed, upgradeSite, MAX_SITES } from './lib/practice.js';
import { FunTime, FunError, settle, settleStudy, studyToday, charge, sourceKey, lockedCopy, addLog, DEFAULT_MINUTES_PER_TASK, DEFAULT_STUDY_MINUTES, DEFAULT_STUDY_EVERY, STUDY_DAYS } from './lib/fun.js';
import { ExtensionLinks, ExtensionError, readReport, addSiteTime, addVisits, sitesSummary, REPORT_EVERY_MIN, QUIET_AFTER_MIN } from './lib/extension.js';
import { presenceRules, versionAtLeast, PRESENCE_EXTENSION } from './lib/presence.js';
import { zipFolder } from './lib/zip.js';
import { KINDS, MAX_FILE_MB, MAX_ABOUT, extOf, typeOf, withoutExt, refusal, looksRight, dropLoose } from './lib/files.js';
import { installAuth, isLocalRequest, adminOnly, noChildUploads, pageAllowed, testAllowed } from './lib/auth.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

export const VIDEO_TYPES = {
  '.mp4': ['video/mp4'],
  '.m4v': ['video/mp4', 'video/x-m4v'],
  '.webm': ['video/webm'],
  '.ogv': ['video/ogg'],
  '.ogg': ['video/ogg'],
  '.mov': ['video/quicktime'],
};
const IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const MAX_THUMB_BYTES = 2 * 1024 * 1024;
const MAX_SUB_BYTES = 2 * 1024 * 1024;
const MAX_TITLE = 200;
const MAX_NOTE = 2000;
const MAX_PICTURE_MB = 20;
const PICTURE_TYPES = { '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png' };
const MAX_LOOPS = 500;
const MAX_IMPORT_MB = 25;
const LOOP_HELPER_FILES = new Set(['/loop-helper.html', '/js/loop-helper.js', '/css/style.css']);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const cleanTitle = (t) => (typeof t === 'string' ? t.trim().slice(0, MAX_TITLE) : '');
const cleanAbout = (t) => (typeof t === 'string' ? t.replace(/\r\n?/g, '\n').trim().slice(0, MAX_ABOUT) : '');
const cleanLang = (l) => (typeof l === 'string' ? l.trim().slice(0, 40) : '');

export async function createApp(options = {}) {
  const dataDir = path.resolve(options.dataDir || process.env.DATA_DIR || path.join(ROOT, 'data'));
  const maxUploadMb = Number(options.maxUploadMb || process.env.MAX_UPLOAD_MB || 4096);
  // Pictures, PDFs and audio (lib/files.js). FILES_DIR puts them outside data/, so backups of data/ skip them.
  const maxFileMb = Number(options.maxFileMb || process.env.MAX_FILE_MB || MAX_FILE_MB);
  const filesDir = path.resolve(options.filesDir || (options.dataDir ? '' : process.env.FILES_DIR) || path.join(dataDir, 'files'));
  const fetcher = options.fetcher; // injectable for tests
  const verifyLinks = options.verifyLinks ?? process.env.VERIFY_LINKS !== 'false';
  // Optional PIN for other devices (phone, iPad) when the app is opened on the network.
  const accessPin = String(options.accessPin ?? process.env.ACCESS_PIN ?? '').trim();
  const lanUrls = options.lanUrls || [];
  // Optional Telegram import (off unless TELEGRAM_BOT_TOKEN is set).
  const telegramSettings = options.telegram ?? telegramConfig();

  const dirs = {
    uploads: path.join(dataDir, 'uploads'),
    thumbs: path.join(dataDir, 'thumbnails'),
    subs: path.join(dataDir, 'subtitles'),
    files: filesDir,
  };
  for (const d of Object.values(dirs)) await fsp.mkdir(d, { recursive: true });
  // The Admin's library is data/library.json: the library from before accounts
  // existed simply becomes the Admin's. Children's libraries live in data/users/.
  const store = await new Store(path.join(dataDir, 'library.json')).load();
  const accounts = await new Accounts(path.join(dataDir, 'accounts.json')).load();
  // Auto loops from YouTube captions (Admin's library; lib/autoloops-runner.js).
  const autoLoops = await new AutoLoops({ dataDir, library: store, log: options.log || console }).load();
  const family = await new Family({ dataDir, accounts, adminStore: store }).load();
  const tracker = new Tracker(dataDir);
  const fun = await new FunTime(dataDir).load();
  const extension = await new ExtensionLinks(dataDir).load();
  const tef = await new Tef(dataDir).load();
  const tefTests = await new TefTests(dataDir).load();
  const vocab = await new Vocab(dataDir).load();
  const grammar = await new Grammar(dataDir).load();
  // Pictures of the parent's video notes go to their OneDrive (lib/onedrive.js).
  const onedrive = await new OneDrive(dataDir, { log: options.log || console, ...options.onedrive }).load();
  const explanations = await new Explanations(dataDir, { times: options.explainTimes }).load();
  // Google's Gemini API for explanations (off unless GEMINI_API_KEY is set).
  const gemini = new Gemini(options.gemini ?? geminiConfig());
  // ReadyServer's free AI: only asked when the parent chose it.
  const readyServer = new ReadyServer(options.readyServer);
  const readyModel = () => (READY_MODELS[explanations.readyModel] ? explanations.readyModel : DEFAULT_READY_MODEL);
  const askEngine = {
    gemini: (line, patient) => gemini.explain(line, { patient }),
    readyserver: (line, patient) => readyServer.explain(line, { patient, model: readyModel() }),
  };
  const explainRunner = new ExplainRunner({ explanations, ask: askEngine, pace: options.explainPace, log: options.log || console });
  explainRunner.kick(); // a run that was going on when Owntube stopped
  const lastSeen = new Map(); // child id -> when they last used Owntube (this run only)
  // Telegram bots: the parent's (page or environment) and one per child if set up.
  const bots = await new BotManager({
    dataDir,
    envSettings: telegramSettings,
    adminId: 'admin',
    fetcher: options.telegramFetcher,
    autoStart: Boolean(options.startTelegram),
    log: options.log || console,
    importerFor: (accountId, cfg) => async (kind, url) => {
      const user = accounts.byId(accountId);
      const lib = await family.libraryFor(accountId);
      const r = kind === 'youtube' ? await addYouTubeVideo(lib, url, { dedupe: true }) : await addFacebookVideo(lib, url);
      const pl = await addToNamedPlaylist(lib, cfg.playlist, r.video.id);
      if (!r.existed) await family.notify(user, 'video', `added “${r.video.title}” from Telegram`, { videoId: r.video.id, source: r.video.source, url: r.video.url });
      return { title: r.video.title, videoId: r.video.id, existed: r.existed, addedToPlaylist: pl.added };
    },
  }).load();
  // Needed to create the Admin from another device (shown in the terminal at start).
  const setupCode = options.setupCode || crypto.randomBytes(5).toString('hex').toUpperCase();

  const app = express();
  app.disable('x-powered-by');
  // Behind a reverse proxy on the same machine (Caddy, nginx), trust its
  // X-Forwarded-* headers so HTTPS is recognised and cookies get "Secure".
  app.set('trust proxy', options.trustProxy ?? process.env.TRUST_PROXY ?? 'loopback');
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    // YouTube's embedded player needs the page origin as referrer.
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.set('X-Frame-Options', 'DENY');
    next();
  });
  // Health check for automatic deploys (deploy/auto/owntube-deploy.sh): answers
  // before the PIN and login, and tells nothing but "up".
  app.get('/healthz', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.type('text').send('ok');
  });
  // ---------- Chrome extension reports (token, not login) ----------
  // The extension (extension/ folder) posts time per website with the child's
  // token. These routes come before the PIN and login checks: the token is the
  // key. Only domains and seconds are accepted.
  app.use('/ext', (req, res, next) => {
    const origin = String(req.headers.origin || '');
    if (origin.startsWith('chrome-extension://')) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.set('Access-Control-Max-Age', '600');
    }
    res.set('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });
  const badChildToken = (token) =>
    token.startsWith('otp_')
      ? 'This token is for your own computer. Paste it in the box about Google’s explanations, further down on the extension’s settings page.'
      : 'This token is not valid. For a child’s computer, make a new one on the Owntube Family page. For your own computer, use the 💡 Explanations page and the box further down.';
  const extAttempts = new Map();
  app.post('/ext/report', express.json({ limit: '200kb' }), async (req, res, next) => {
    try {
      const ip = req.ip;
      const now = Date.now();
      const recent = (extAttempts.get(ip) || []).filter((t) => now - t < 60_000);
      const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const childId = extension.childForToken(token);
      const child = childId ? accounts.byId(childId) : null;
      if (!child || child.role !== 'child') {
        recent.push(now);
        extAttempts.set(ip, recent);
        if (recent.length > 20) return res.status(429).json({ error: 'Too many tries. Wait a minute.' });
        return res.status(401).json({ error: badChildToken(token) });
      }
      const report = readReport(req.body);
      if (await extension.noteReport(child.id, report)) {
        const s = await tracker.storeFor(child.id);
        await s.update((d) => {
          addSiteTime(d, report.entries);
          addVisits(d, report.visits);
        });
      } else if (report.visits.length) {
        // A retried batch: its time was counted, but visits are safe to apply again.
        const s = await tracker.storeFor(child.id);
        await s.update((d) => addVisits(d, report.visits));
      }
      // Where Chrome should go if the extension is removed (tells the parent).
      res.json({ ok: true, child: child.name, reportEveryMin: REPORT_EVERY_MIN, received: report.entries.length, bye: `/ext/bye/${extension.link(child.id).byeId}` });
    } catch (e) {
      if (e instanceof ExtensionError) return res.status(e.status).json({ error: e.message });
      next(e);
    }
  });
  // Practice time limits: the extension asks about the running practice session
  // (reminders at 5, 2 and 1 minutes left) and closes the site's tabs when the
  // time is up, then says so here.
  const extChild = (req, res) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const id = extension.childForToken(token);
    const child = id ? accounts.byId(id) : null;
    if (!child || child.role !== 'child') {
      res.status(401).json({ error: badChildToken(token) });
      return null;
    }
    return child;
  };
  const notifyAway = (child, session) =>
    family.notify(child, 'away', `didn’t answer “Still there?” on ${session.name}, so it was closed (${Math.round(session.seconds / 60)} min kept)`, { siteId: session.siteId });
  app.get('/ext/practice', async (req, res, next) => {
    try {
      const child = extChild(req, res);
      if (!child) return;
      const s = await tracker.storeFor(child.id);
      if (closeStale(s.data)) await s.update(() => {});
      res.json({ session: sessionForExtension(s.data, Date.now(), presenceRules(child.presence)) });
    } catch (e) {
      next(e);
    }
  });
  app.post('/ext/practice/:id/closed', express.json({ limit: '10kb' }), async (req, res, next) => {
    try {
      const child = extChild(req, res);
      if (!child) return;
      const s = await tracker.storeFor(child.id);
      const { session, first } = await s.update((d) => noteTabsClosed(d, String(req.params.id), req.body?.tabs));
      if (first) {
        const n = session.tabsClosed;
        await family.notify(child, 'practice', `reached today’s time on ${session.name}; the Chrome extension closed ${n === 1 ? 'its tab' : `${n} tabs`}`, { siteId: session.siteId });
      }
      res.json({ ok: true });
    } catch (e) {
      if (e instanceof PracticeError) return res.status(e.status).json({ error: e.message });
      next(e);
    }
  });
  // "Still there?" checks: the extension says it is asking, was answered, or
  // wasn't (then it closed the site's tabs and the session ends here).
  app.post('/ext/practice/:id/presence', express.json({ limit: '10kb' }), async (req, res, next) => {
    try {
      const child = extChild(req, res);
      if (!child) return;
      const s = await tracker.storeFor(child.id);
      const { session, ended } = await s.update((d) => notePresence(d, String(req.params.id), req.body?.state, { tabs: req.body?.tabs }));
      if (ended) await notifyAway(child, session);
      res.json({ ok: true, open: session.open, ended });
    } catch (e) {
      if (e instanceof PracticeError) return res.status(e.status).json({ error: e.message });
      next(e);
    }
  });
  // Explanations of loops: the extension on the parent's computer asks for the
  // next line of a run, and brings back what Google AI Mode answered.
  const extParent = (fn) => async (req, res, next) => {
    try {
      if (!explanations.isToken(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''))) {
        return res.status(401).json({ error: 'This token is not valid. Make a new one on the Owntube Explanations page.' });
      }
      const b = req.body || {};
      explanations.noteSeen(b);
      res.json(await fn(b));
    } catch (e) {
      if (e instanceof ExplainError) return res.status(e.status).json({ error: e.message });
      next(e);
    }
  };
  const extJson = express.json({ limit: '200kb' });
  app.post('/ext/explain/hello', extJson, extParent(async () => ({ ok: true })));
  app.post('/ext/explain/next', extJson, extParent(async (b) => ({ item: b.allowed === false ? null : await explanations.next(String(b.client || '')) })));
  app.post('/ext/explain/result', extJson, extParent(async (b) => ({ more: await explanations.result(String(b.id), b) })));
  // One line, asked with the 💡 Explain button: what to ask, then the answer.
  const extLoop = (b) => {
    for (const lib of [store, ...family.libraries.values()]) {
      const loop = lib.data.videos.find((v) => v.id === b.videoId)?.loops?.find((l) => l.id === b.loopId);
      if (loop) return loop;
    }
    throw new ExplainError(404, 'That loop no longer exists.');
  };
  app.post('/ext/explain/line', extJson, extParent(async (b) => explanations.line(extLoop(b))));
  app.post('/ext/explain/save', extJson, extParent(async (b) => {
    await explanations.save(b.videoId, extLoop(b), b.text, 'google');
    return { ok: true };
  }));
  app.post('/ext/explain/trouble', extJson, extParent(async (b) => {
    extLoop(b);
    explanations.noteTrouble(b);
    return { ok: true };
  }));
  // Chrome opens this page when the extension is removed.
  app.get('/ext/bye/:id', async (req, res, next) => {
    try {
      const childId = extension.childForBye(String(req.params.id));
      const child = childId ? accounts.byId(childId) : null;
      if (child) {
        await extension.noteRemoved(child.id);
        await family.notify(child, 'extension', 'removed the Owntube Chrome extension (website tracking is off)');
      }
      res.type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Owntube extension removed</title>
<body style="font-family:system-ui,sans-serif;max-width:34rem;margin:3rem auto;padding:0 1rem;line-height:1.5">
<h1>The Owntube extension was removed</h1><p>It no longer records which websites are visited in this browser.${child ? ' Your parent’s Owntube dashboard shows that it was removed.' : ''}</p></body>`);
    } catch (e) {
      next(e);
    }
  });


  // ---------- optional PIN for other devices ----------
  // This computer (127.0.0.1) never needs the PIN. Other devices on your
  // network enter it once; the browser then remembers it with a cookie.
  if (accessPin) {
    const token = crypto.createHash('sha256').update(`owntube-pin:${accessPin}`).digest('hex');
    const attempts = new Map();
    const isLocal = isLocalRequest;
    const hasToken = (req) => {
      const m = (req.headers.cookie || '').match(/(?:^|;\s*)owntube_pin=([a-f0-9]{64})/);
      return Boolean(m) && crypto.timingSafeEqual(Buffer.from(m[1]), Buffer.from(token));
    };
    app.post('/pin', express.urlencoded({ extended: false, limit: '2kb' }), (req, res) => {
      // req.ip is the visitor's address, also behind Caddy (trust proxy).
      const ip = req.ip;
      const now = Date.now();
      const recent = (attempts.get(ip) || []).filter((t) => now - t < 60_000);
      if (recent.length >= 10) return res.status(429).type('html').send(pinPage('Too many tries. Wait a minute and try again.'));
      recent.push(now);
      attempts.set(ip, recent);
      const given = String(req.body?.pin || '');
      const ok = given.length === accessPin.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(accessPin));
      if (!ok) return res.status(401).type('html').send(pinPage('That PIN is not right.'));
      attempts.delete(ip);
      const secure = (options.cookieSecure ?? process.env.COOKIE_SECURE === 'true') || req.secure ? '; Secure' : '';
      res.set('Set-Cookie', `owntube_pin=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000${secure}`);
      res.redirect(303, '/');
    });
    app.use((req, res, next) => {
      if (isLocal(req) || hasToken(req)) return next();
      if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Enter the Owntube PIN first. Reload the page.' });
      if (req.path === '/favicon.svg') return next();
      // The loop helper opens from a YouTube page, and the PIN cookie (SameSite=Strict)
      // is not sent when another site opens a page. These files hold no personal data;
      // the page's own requests to /api/ do carry the cookie and are checked as usual.
      if (LOOP_HELPER_FILES.has(req.path)) return next();
      res.status(401).type('html').send(pinPage());
    });
  }

  // ---------- accounts: setup, login, and who may do what ----------
  installAuth(app, {
    accounts,
    family,
    setupCode,
    cookieSecure: options.cookieSecure ?? process.env.COOKIE_SECURE === 'true',
    log: options.log || console,
  });

  // When each child last used Owntube (to notice an extension that went quiet).
  app.use((req, res, next) => {
    if (req.user?.role === 'child' && req.path.startsWith('/api/')) lastSeen.set(req.user.id, new Date().toISOString());
    next();
  });

  // The import route takes bigger bodies than the rest of the API.
  const jsonSmall = express.json({ limit: '1mb' });
  app.use((req, res, next) => (req.path === '/api/import' || req.path === '/api/admin/grammar/content' ? next() : jsonSmall(req, res, next)));

  // ---------- static files ----------
  app.use(express.static(path.join(ROOT, 'public')));
  // The subtitle reader (Tesseract) is served by Owntube itself: nothing is loaded from outside.
  const modules = path.join(ROOT, 'node_modules');
  for (const file of ['tesseract.esm.min.js', 'worker.min.js']) {
    app.get(`/vendor/ocr/${file}`, (req, res) => res.sendFile(path.join(modules, 'tesseract.js/dist', file)));
  }
  app.use('/vendor/ocr/core', express.static(path.join(modules, 'tesseract.js-core'), { index: false }));
  for (const lang of ['fra', 'eng']) {
    // Sent as the file it is: the reader unpacks it itself.
    app.get(`/vendor/ocr/lang/${lang}.traineddata.gz`, (req, res) => res.sendFile(path.join(modules, '@tesseract.js-data', lang, '4.0.0_best_int', `${lang}.traineddata.gz`)));
  }
  // The PDF viewer (pdf.js), also for the phone app.
  const pdfjs = path.join(modules, 'pdfjs-dist');
  for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs']) app.get(`/vendor/pdf/${file}`, (req, res) => res.type('text/javascript').sendFile(path.join(pdfjs, 'legacy/build', file)));
  for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) app.use(`/vendor/pdf/${dir}`, express.static(path.join(pdfjs, dir), { index: false }));
  app.get('/vendor/sortable.min.js', (req, res) =>
    res.sendFile(path.join(ROOT, 'node_modules/sortablejs/Sortable.min.js')),
  );
  // Uploaded files of earned ("fun time") videos are only served to a child
  // holding a play pass for that video.
  app.use('/media/uploads', (req, res, next) => {
    if (req.user?.role !== 'child') return next();
    const name = path.basename(decodeURIComponent(req.path));
    const gate = funGate(req.user.id);
    if (!gate.keys.has(`file:${name}`)) return next();
    const lib = family.libraries.get(req.user.id);
    const ids = [...(lib?.data.videos || []), ...store.data.videos].filter((v) => v.file?.storedName === name).map((v) => v.id);
    if (ids.some((id) => fun.hasPass(req.user.id, id))) return next();
    res.status(403).send('Fun time is locked for this video.');
  });
  // Video files are streamed with HTTP range support (seeking works).
  app.use('/media/uploads', express.static(dirs.uploads, { fallthrough: false, index: false }));
  app.use('/media/files', express.static(dirs.files, { fallthrough: false, index: false, setHeaders: (res, file) => res.set('Content-Type', typeOf(file)?.mime || 'application/octet-stream') }));
  app.use('/media/thumbnails', express.static(dirs.thumbs, { fallthrough: false, index: false }));
  app.use(
    '/media/subtitles',
    express.static(dirs.subs, {
      fallthrough: false,
      index: false,
      setHeaders: (res) => res.set('Content-Type', 'text/vtt; charset=utf-8'),
    }),
  );

  // ---------- helpers ----------
  const findVideo = (data, id) => {
    const v = data.videos.find((x) => x.id === id);
    if (!v) throw new HttpError(404, 'That video is no longer in your library.');
    return v;
  };
  const findPlaylist = (data, id) => {
    const p = data.playlists.find((x) => x.id === id);
    if (!p) throw new HttpError(404, 'That playlist no longer exists.');
    return p;
  };
  // Uploaded files can be in more than one library (shared or assigned videos):
  // a file is only deleted when no library uses it any more.
  const removeFile = async (dir, name) => {
    if (!name || family.fileInUse(path.basename(name))) return;
    try {
      await fsp.unlink(path.join(dir, path.basename(name)));
    } catch {
      /* already gone */
    }
  };
  /** Deletes what is on disk for videos and files taken out of a library, unless another library uses it. */
  const forgetFiles = async (removed) => {
    // A child's own copy of a shared picture, PDF or audio (made for their loops
    // or notes) goes too, once no playlist shows it to them any more.
    const stored = new Set(removed.filter((v) => v.kind).map((v) => sourceKey(v)));
    if (stored.size) {
      for (const [userId, lib] of family.libraries) {
        const hidden = (d) => (v) => v.kind && stored.has(sourceKey(v)) && !d.playlists.some((p) => p.videoIds.includes(v.id)) && !family.sharedVideo(userId, v.id);
        if (lib.data.videos.some(hidden(lib.data))) await lib.update((d) => { const gone = d.videos.filter(hidden(d)); d.videos = d.videos.filter((v) => !gone.includes(v)); });
      }
    }
    for (const v of removed) {
      if (v.source === 'upload') await removeFile(v.kind ? dirs.files : dirs.uploads, v.file?.storedName);
      if (v.thumbnail?.startsWith('/media/thumbnails/')) await removeFile(dirs.thumbs, v.thumbnail);
    }
  };
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  // ---------- who may do what ----------
  // Children add links only: no file uploads, no subtitles files, no backups.
  app.post(['/api/videos/upload', '/api/files/upload', '/api/files/:id/replace'], noChildUploads);
  app.post('/api/videos/:id/subtitles', noChildUploads);
  app.use(['/api/export', '/api/import', '/api/admin'], adminOnly);
  app.use(['/api/reading', '/api/texts', '/api/results', '/api/dictionary'], pageAllowed('reading'));
  app.use('/api/practice', pageAllowed('practice'));
  app.use('/api/test-results', testAllowed);

  // A child working with a video from a playlist someone shared with them
  // (notes, loops, renaming) gets their own copy of that video first, so their
  // notes and loops are theirs and the original stays untouched.
  app.use(
    '/api/videos/:id',
    wrap(async (req, res, next) => {
      if (req.method === 'GET' || req.method === 'DELETE' || req.actor.role === 'admin') return next();
      const id = req.params.id;
      if (req.store.data.videos.some((v) => v.id === id)) return next();
      const shared = family.sharedVideo(req.actor.id, id);
      if (shared) await req.store.update((data) => adoptShared(req, data, id));
      next();
    }),
  );
  function adoptShared(req, data, id) {
    const have = data.videos.find((v) => v.id === id);
    if (have) return have;
    const shared = req.actor.role === 'admin' ? null : family.sharedVideo(req.actor.id, id);
    if (!shared) throw new HttpError(404, 'That video is no longer in your library.');
    const copy = { ...structuredClone(shared), notes: [], loops: [], addedAt: new Date().toISOString() };
    delete copy.testEligible; // the owner practised it, not this person
    data.videos.push(copy);
    return copy;
  }

  // ---------- library ----------
  app.get('/api/library', wrap(async (req, res) => {
    const { texts, results, ...library } = req.store.data; // reading data has its own route
    const own = new Set(library.videos.map((v) => v.id));
    const ownLists = new Set(library.playlists.map((p) => p.id));
    // Earned ("fun time") videos: a child gets them without what's needed to
    // play them (see /api/fun/play); the parent viewing the child sees a mark.
    const earned = req.actor.role === 'child' ? funGate(req.actor.id) : null;
    const show = (v) => (!earned || !isEarned(earned, v) ? v : req.user.role === 'child' ? lockedCopy(v) : { ...v, earned: true });
    const earnedLists = new Set(earned ? fun.settings(req.actor.id).playlistIds : []);
    const markList = (p) => (earnedLists.has(p.id) ? { ...p, earned: true } : p);
    res.json({
      ...library,
      videos: library.videos.map(show),
      playlists: library.playlists.map(markList),
      // Playlists other family members shared with this account (read-only).
      shared: family
        .sharedFor(req.actor.id)
        .filter((x) => !ownLists.has(x.playlist.id))
        .map((x) => ({ owner: x.owner, playlist: markList(x.playlist), videos: x.videos.filter((v) => !own.has(v.id)).map(show) })),
      rev: currentRev(),
      // Personal settings follow the person at the keyboard, also while the
      // Admin views a child's library.
      settings: readSettings((await family.libraryFor(req.user.id)).data.settings),
      me: publicUser(req.user),
      actor: publicUser(req.actor),
      children: req.user.role === 'admin' ? accounts.children.map(publicUser) : [],
      tefOn: req.user.role === 'admin' && tef.data.on,
      unread: req.user.role === 'admin' ? family.store.data.notifications.filter((n) => !n.read).length : 0,
      pageNames: PAGES,
      maxUploadMb,
      maxFileMb,
      lanUrls,
      pinRequired: Boolean(accessPin),
      // Never the token: only whether the import is on and where it puts videos.
      telegram: (({ enabled, playlist, bot }) => ({ enabled, playlist, bot }))(bots.status(req.actor.id)),
    });
  }));

  // ---------- personal settings (shortcuts, tap-to-mark, focus) ----------
  // Always the logged-in person's own, never the library being viewed.
  app.put(
    '/api/settings',
    wrap(async (req, res) => {
      const store = await family.libraryFor(req.user.id);
      const settings = await store.update((data) => {
        try {
          data.settings = mergeSettings(data.settings, req.body || {});
        } catch (e) {
          throw new HttpError(400, e.message);
        }
        return data.settings;
      });
      res.json({ settings });
    }),
  );

  // A tiny check the page uses to notice changes made elsewhere (Telegram, another device).
  app.get('/api/library/rev', (req, res) => {
    res.set('Cache-Control', 'no-store').json({ rev: currentRev() });
  });

  // ---------- adding YouTube and Facebook videos ----------
  // Shared by the web page and the Telegram import. Each returns
  // { video, existed, warning } or throws an HttpError with a readable message.
  async function addYouTubeVideo(store, url, { title: givenTitle, language, dedupe = false } = {}) {
    const parsed = parseYouTubeUrl(url);
    if (!parsed) {
      throw new HttpError(
        400,
        'That is not a YouTube video link. Paste a link like https://www.youtube.com/watch?v=… or https://youtu.be/… (playlist and channel links are not supported).',
      );
    }
    if (dedupe) {
      const existing = store.data.videos.find((x) => x.source === 'youtube' && x.youtubeId === parsed.id);
      if (existing) return { video: existing, existed: true, warning: 'This YouTube video is already in your library.' };
    }
    let warning = null;
    let title = cleanTitle(givenTitle);
    let author = '';
    if (verifyLinks) {
      const check = await checkYouTube(parsed.id, fetcher);
      if (check.ok === false) throw new HttpError(422, check.error);
      if (check.ok) {
        title = title || cleanTitle(check.title);
        author = check.author || '';
      } else warning = check.warning;
    }
    return store.update((data) => {
      if (dedupe) {
        const existing = data.videos.find((x) => x.source === 'youtube' && x.youtubeId === parsed.id);
        if (existing) return { video: existing, existed: true, warning: 'This YouTube video is already in your library.' };
      }
      const v = {
        id: newId(),
        source: 'youtube',
        youtubeId: parsed.id,
        start: parsed.start,
        url: `https://www.youtube.com/watch?v=${parsed.id}`,
        title: title || `YouTube video ${parsed.id}`,
        author,
        language: cleanLang(language),
        thumbnail: youTubeThumbnail(parsed.id),
        notes: [],
        subtitles: [],
        loops: [],
        addedAt: new Date().toISOString(),
      };
      data.videos.unshift(v);
      return { video: v, existed: false, warning };
    });
  }

  async function addFacebookVideo(store, url, { title, language } = {}) {
    let parsed = parseFacebookUrl(url);
    if (!parsed) {
      throw new HttpError(400, 'That is not a Facebook link. Paste the link of a public Facebook video or reel.');
    }
    if (parsed.error) throw new HttpError(400, parsed.error);
    if (parsed.share) {
      if (parsed.post) {
        throw new HttpError(
          400,
          'This is a share link to a Facebook post. Open it on Facebook, click the video so it opens on its own, and copy that address (facebook.com/…/videos/… or facebook.com/reel/…).',
        );
      }
      if (!verifyLinks) {
        throw new HttpError(400, 'Short Facebook share links need a quick check online, which is turned off (VERIFY_LINKS=false). Paste the full video address instead.');
      }
      const resolved = await resolveFacebookShare(parsed.url, fetcher || fetchWithTimeout);
      if (!resolved.ok) throw new HttpError(422, resolved.error);
      parsed = resolved.parsed;
    }
    return store.update((data) => {
      const existing = data.videos.find((x) => x.source === 'facebook' && x.facebookId === parsed.id);
      if (existing) return { video: existing, existed: true, warning: 'This Facebook video is already in your library.' };
      const v = {
        id: newId(),
        source: 'facebook',
        facebookId: parsed.id,
        facebookKind: parsed.kind,
        url: parsed.url,
        title: cleanTitle(title) || `Facebook ${parsed.kind} ${parsed.id.slice(-6)}`,
        language: cleanLang(language),
        thumbnail: null,
        notes: [],
        subtitles: [],
        loops: [],
        addedAt: new Date().toISOString(),
      };
      data.videos.unshift(v);
      return {
        video: v,
        existed: false,
        warning: 'Facebook doesn’t let other apps check a video in advance. If it stays blank or shows an error, the video is not public; use “Open on Facebook”.',
      };
    });
  }

  /** Finds a playlist by name (ignoring case) or creates it, then appends the video if it isn't there yet. */
  function addToNamedPlaylist(store, name, videoId) {
    return store.update((data) => {
      const wanted = cleanTitle(name);
      let p = data.playlists.find((x) => x.name.trim().toLowerCase() === wanted.toLowerCase());
      let created = false;
      if (!p) {
        p = { id: newId(), name: wanted, videoIds: [], skipped: [], createdAt: new Date().toISOString() };
        data.playlists.push(p);
        created = true;
      }
      const added = !p.videoIds.includes(videoId);
      if (added) p.videoIds.push(videoId);
      return { playlist: p, created, added };
    });
  }

  app.post(
    '/api/videos/youtube',
    wrap(async (req, res) => {
      const { video, warning } = await addYouTubeVideo(req.store, req.body?.url, req.body || {});
      await family.notify(req.user, 'video', `added the YouTube video “${video.title}”`, { videoId: video.id, source: 'youtube', url: video.url });
      res.status(201).json({ video, warning });
    }),
  );

  app.post(
    '/api/videos/drive',
    wrap(async (req, res) => {
      const parsed = parseDriveUrl(req.body?.url);
      if (!parsed) {
        throw new HttpError(
          400,
          'That is not a Google Drive link. In Drive, right-click the video, choose Share > Copy link, and paste it here.',
        );
      }
      if (parsed.error) throw new HttpError(400, parsed.error);
      let warning = null;
      let title = cleanTitle(req.body.title);
      if (verifyLinks) {
        const check = await checkDrive(parsed.id, fetcher);
        if (check.ok === false) throw new HttpError(422, check.error);
        if (check.ok) title = title || cleanTitle(check.title || '');
        else warning = check.warning;
      }
      const video = await req.store.update((data) => {
        const v = {
          id: newId(),
          source: 'drive',
          driveId: parsed.id,
          url: `https://drive.google.com/file/d/${parsed.id}/view`,
          title: title || 'Google Drive video',
          language: cleanLang(req.body.language),
          thumbnail: driveThumbnail(parsed.id),
          notes: [],
          subtitles: [],
          loops: [],
          addedAt: new Date().toISOString(),
        };
        data.videos.unshift(v);
        return v;
      });
      await family.notify(req.user, 'video', `added the Google Drive video “${video.title}”`, { videoId: video.id, source: 'drive', url: video.url });
      res.status(201).json({ video, warning });
    }),
  );

  app.post(
    '/api/videos/facebook',
    wrap(async (req, res) => {
      const { video, existed, warning } = await addFacebookVideo(req.store, req.body?.url, req.body || {});
      if (!existed) await family.notify(req.user, 'video', `added the Facebook video “${video.title}”`, { videoId: video.id, source: 'facebook', url: video.url });
      res.status(existed ? 200 : 201).json({ video, warning });
    }),
  );

  const upload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, file.fieldname === 'thumbnail' ? dirs.thumbs : dirs.uploads),
      filename: (req, file, cb) => {
        const ext =
          file.fieldname === 'thumbnail'
            ? IMAGE_TYPES[file.mimetype]
            : path.extname(file.originalname).toLowerCase();
        cb(null, `${newId()}${ext}`);
      },
    }),
    limits: { fileSize: maxUploadMb * 1024 * 1024, files: 2, fields: 10 },
    fileFilter: (req, file, cb) => {
      if (file.fieldname === 'thumbnail') {
        return cb(null, Boolean(IMAGE_TYPES[file.mimetype]));
      }
      if (file.fieldname !== 'video') return cb(new HttpError(400, `Unexpected file field "${file.fieldname}".`));
      const ext = path.extname(file.originalname).toLowerCase();
      const allowed = VIDEO_TYPES[ext];
      if (!allowed) {
        return cb(
          new HttpError(
            415,
            `"${file.originalname}" is not a supported video type. Use .mp4, .m4v, .webm, .ogv or .mov (MP4 with H.264 video and AAC audio plays everywhere).`,
          ),
        );
      }
      // Some browsers send an empty or generic type; only reject a type that clearly isn't video.
      if (file.mimetype && file.mimetype !== 'application/octet-stream' && !file.mimetype.startsWith('video/')) {
        return cb(new HttpError(415, `"${file.originalname}" is not a video file (type ${file.mimetype}).`));
      }
      cb(null, true);
    },
  });

  app.post('/api/videos/upload', (req, res, next) => {
    upload.fields([
      { name: 'video', maxCount: 1 },
      { name: 'thumbnail', maxCount: 1 },
    ])(req, res, async (err) => {
      const videoFile = req.files?.video?.[0];
      const thumbFile = req.files?.thumbnail?.[0];
      const cleanup = async () => {
        await removeFile(dirs.uploads, videoFile?.filename);
        await removeFile(dirs.thumbs, thumbFile?.filename);
      };
      try {
        if (err) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            throw new HttpError(413, `That file is larger than the ${maxUploadMb} MB limit. Set MAX_UPLOAD_MB to allow bigger files.`);
          }
          throw err instanceof HttpError ? err : new HttpError(400, err.message);
        }
        if (!videoFile) throw new HttpError(400, 'Choose a video file to upload.');
        if (videoFile.size === 0) throw new HttpError(400, 'That file is empty.');
        let thumbName = thumbFile?.filename;
        if (thumbFile && thumbFile.size > MAX_THUMB_BYTES) {
          await removeFile(dirs.thumbs, thumbFile.filename);
          thumbName = null;
        }
        const video = await req.store.update((data) => {
          const v = {
            id: newId(),
            source: 'upload',
            title: cleanTitle(req.body.title) || cleanTitle(path.parse(videoFile.originalname).name) || 'Uploaded video',
            language: cleanLang(req.body.language),
            file: {
              storedName: videoFile.filename,
              originalName: videoFile.originalname.slice(0, 255),
              size: videoFile.size,
              mime: videoFile.mimetype,
            },
            duration: Number(req.body.duration) > 0 ? Math.round(Number(req.body.duration)) : null,
            thumbnail: thumbName ? `/media/thumbnails/${thumbName}` : null,
            notes: [],
            subtitles: [],
            loops: [],
            addedAt: new Date().toISOString(),
          };
          data.videos.unshift(v);
          return v;
        });
        res.status(201).json({ video });
      } catch (e) {
        await cleanup();
        next(e);
      }
    });
  });

  // ---------- pictures, PDFs and audio (playlists only, lib/files.js) ----------
  const fileUpload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, file.fieldname === 'thumbnail' ? dirs.thumbs : dirs.files),
      filename: (req, file, cb) => cb(null, `${newId()}${file.fieldname === 'thumbnail' ? IMAGE_TYPES[file.mimetype] : extOf(file.originalname)}`),
    }),
    defParamCharset: 'utf8', // names with accents
    limits: { fileSize: maxFileMb * 1024 * 1024, files: 2, fields: 10 },
    fileFilter: (req, file, cb) => {
      if (file.fieldname === 'thumbnail') return cb(null, Boolean(IMAGE_TYPES[file.mimetype]));
      const problem = refusal(file.originalname);
      cb(problem ? new HttpError(415, problem) : null, !problem);
    },
  }).fields([{ name: 'file', maxCount: 1 }, { name: 'thumbnail', maxCount: 1 }]);

  /** Receives one file (and its small preview), checks it, and runs fn(req, res, parts). Nothing stays on disk when it fails. */
  const receiveFile = (fn) => (req, res, next) => {
    fileUpload(req, res, async (err) => {
      const file = req.files?.file?.[0];
      const thumb = req.files?.thumbnail?.[0];
      try {
        if (err?.code === 'LIMIT_FILE_SIZE') throw new HttpError(413, `That file is larger than the ${maxFileMb} MB limit for pictures, PDFs and audio.`);
        if (err) throw err instanceof HttpError ? err : new HttpError(400, err.message);
        if (!file) throw new HttpError(400, 'Choose a file to upload.');
        if (!(await looksRight(file.path, file.originalname))) throw new HttpError(415, `"${file.originalname}" is empty, damaged, or not really a ${extOf(file.originalname)} file.`);
        const small = thumb && thumb.size <= MAX_THUMB_BYTES;
        if (thumb && !small) await removeFile(dirs.thumbs, thumb.filename);
        const duration = Number(req.body.duration);
        await fn(req, res, {
          kind: typeOf(file.originalname).kind,
          file: { storedName: file.filename, originalName: file.originalname.slice(0, 255), size: file.size, mime: typeOf(file.originalname).mime },
          thumbnail: small ? `/media/thumbnails/${thumb.filename}` : null,
          duration: duration > 0 && Number.isFinite(duration) ? Math.round(duration) : null,
        });
      } catch (e) {
        await removeFile(dirs.files, file?.filename);
        await removeFile(dirs.thumbs, thumb?.filename);
        next(e);
      }
    });
  };

  /** Puts a new picture, PDF or audio file in a library and at the end of its playlist. */
  const addFile = (req, item) =>
    req.store.update((data) => {
      const p = findPlaylist(data, String(req.body.playlistId || ''));
      const v = { id: newId(), ...item, about: cleanAbout(req.body.about), language: '', notes: [], subtitles: [], loops: [], addedAt: new Date().toISOString() };
      data.videos.unshift(v);
      p.videoIds.push(v.id);
      return v;
    });

  app.post(
    '/api/files/upload',
    receiveFile(async (req, res, { kind, ...parts }) => {
      const title = cleanTitle(req.body.title) || cleanTitle(withoutExt(parts.file.originalName)) || 'Untitled';
      res.status(201).json({ video: await addFile(req, { source: 'upload', kind, title, ...parts }) });
    }),
  );

  app.post(
    '/api/files/drive',
    wrap(async (req, res) => {
      const parsed = parseDriveUrl(req.body?.url);
      if (!parsed) throw new HttpError(400, 'That is not a Google Drive link. In Drive, right-click the file, choose Share > Copy link, and paste it here.');
      if (parsed.error) throw new HttpError(400, parsed.error);
      findPlaylist(req.store.data, String(req.body.playlistId || ''));
      let warning = null;
      let name = '';
      if (verifyLinks) {
        const check = await checkDrive(parsed.id, fetcher);
        if (check.ok === false) throw new HttpError(422, check.error);
        name = cleanTitle(check.title || '');
        warning = check.warning || null;
      }
      // The file's own name says best what it is; otherwise what you picked.
      if (VIDEO_TYPES[extOf(name)] && !typeOf(name)) throw new HttpError(415, `"${name}" is a video. Add it with "New video".`);
      const kind = typeOf(name)?.kind || (KINDS.includes(req.body.kind) ? req.body.kind : null);
      if (!kind) throw new HttpError(400, 'Owntube could not tell what kind of file this is. Choose Picture, PDF or Audio and add it again.');
      const title = cleanTitle(req.body.title) || withoutExt(name) || { image: 'Google Drive picture', pdf: 'Google Drive PDF', audio: 'Google Drive audio' }[kind];
      const video = await addFile(req, { source: 'drive', kind, driveId: parsed.id, url: `https://drive.google.com/file/d/${parsed.id}/view`, title, thumbnail: kind === 'audio' ? null : driveThumbnail(parsed.id) });
      await family.notify(req.user, 'video', `added the Google Drive file “${video.title}”`, { videoId: video.id, source: 'drive', url: video.url });
      res.status(201).json({ video, warning });
    }),
  );

  // A new file for an item that is there already: a better scan, or the file that
  // a restored backup doesn't have. Title, note, loops and place in the playlists stay.
  app.post(
    '/api/files/:id/replace',
    receiveFile(async (req, res, { kind, ...parts }) => {
      const old = [];
      const video = await req.store.update((data) => {
        const v = findVideo(data, req.params.id);
        if (!v.kind || v.source !== 'upload') throw new HttpError(400, 'Only uploaded pictures, PDFs and audio files can be replaced.');
        if (v.kind !== kind) throw new HttpError(415, `This is ${{ image: 'a picture', pdf: 'a PDF', audio: 'an audio file' }[v.kind]}: choose the same kind of file.`);
        old.push({ ...v });
        return Object.assign(v, parts);
      });
      // Copies in the other libraries play the new file too.
      for (const lib of [store, ...family.libraries.values()]) {
        const same = (v) => v.kind && v.file?.storedName === old[0].file.storedName;
        if (lib.data.videos.some(same)) await lib.update((d) => { for (const v of d.videos.filter(same)) Object.assign(v, structuredClone(parts)); });
      }
      await forgetFiles(old);
      res.json({ video });
    }),
  );

  app.patch(
    '/api/videos/:id',
    wrap(async (req, res) => {
      const video = await req.store.update((data) => {
        const v = findVideo(data, req.params.id);
        if (req.body.title !== undefined) {
          const t = cleanTitle(req.body.title);
          if (!t) throw new HttpError(400, 'The title cannot be empty.');
          v.title = t;
        }
        if (req.body.language !== undefined) v.language = cleanLang(req.body.language);
        if (req.body.about !== undefined && v.kind) v.about = cleanAbout(req.body.about);
        // "Loops verified": the person checked this video's saved loops by hand.
        if (req.body.loopsVerified !== undefined) {
          if (req.body.loopsVerified === true) v.loopsVerified = new Date().toISOString();
          else delete v.loopsVerified;
        }
        // "Subtitles read": the loops' French and English were read off the picture (💬 Subtitles).
        if (req.body.textVerified !== undefined) {
          if (req.body.textVerified === true) v.textVerified = new Date().toISOString();
          else delete v.textVerified;
        }
        // "Test eligible": practised, so the 🧪 Test page lists it by name.
        if (req.body.testEligible !== undefined) {
          if (req.body.testEligible === true) v.testEligible = new Date().toISOString();
          else delete v.testEligible;
        }
        return v;
      });
      // A fun-time video stays locked for the child after renaming it.
      res.json({ video: req.user.role === 'child' && isEarned(funGate(req.user.id), video) ? lockedCopy(video) : video });
    }),
  );

  app.delete(
    '/api/videos/:id',
    wrap(async (req, res) => {
      const removed = await req.store.update((data) => {
        const v = findVideo(data, req.params.id);
        data.videos = data.videos.filter((x) => x.id !== v.id);
        for (const p of data.playlists) p.videoIds = p.videoIds.filter((id) => id !== v.id);
        return v;
      });
      await forgetFiles([removed]);
      for (const s of removed.subtitles || []) await removeFile(dirs.subs, s.storedName);
      if (![store, ...family.libraries.values()].some((l) => l.data.videos.some((v) => v.id === removed.id))) await explanations.removeVideo(removed.id);
      res.json({ ok: true });
    }),
  );

  // ---------- notes (timestamped, per video) ----------
  /** What a note says: its text, the second, and the subtitle line of that moment. */
  function noteFields(body) {
    const t = body?.time === '' || body?.time === null || body?.time === undefined ? NaN : Number(body.time);
    let line = body?.line;
    if (typeof line === 'string') { // from a form with a picture
      try {
        line = JSON.parse(line);
      } catch {
        line = null;
      }
    }
    line = cleanLine(line);
    return { time: Number.isFinite(t) && t >= 0 ? Math.round(t * 10) / 10 : null, text: typeof body?.text === 'string' ? body.text.trim().slice(0, MAX_NOTE) : '', ...(line ? { line } : {}) };
  }
  const addNote = (lib, videoId, fields) =>
    lib.update((data) => {
      const v = findVideo(data, videoId);
      const n = { id: newId(), ...fields, createdAt: new Date().toISOString() };
      v.notes.push(n);
      v.notes.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
      return n;
    });
  app.post(
    '/api/videos/:id/notes',
    wrap(async (req, res) => {
      const fields = noteFields(req.body);
      if (!fields.text && fields.time === null) throw new HttpError(400, 'Write something before saving the note.');
      res.status(201).json({ note: await addNote(req.store, req.params.id, fields) });
    }),
  );

  app.patch(
    '/api/videos/:id/notes/:noteId',
    wrap(async (req, res) => {
      const note = await req.store.update((data) => {
        const n = findVideo(data, req.params.id).notes.find((x) => x.id === req.params.noteId);
        if (!n) throw new HttpError(404, 'That note no longer exists.');
        const { text } = noteFields(req.body);
        if (!text && n.time === null && !n.picture) throw new HttpError(400, 'Write something, or delete the note.');
        n.text = text;
        return n;
      });
      res.json({ note });
    }),
  );

  // A note with a picture (Admin, own library): the picture goes to OneDrive first, and only its place is kept.
  const pictureUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PICTURE_MB * 1024 * 1024, files: 1 } }).single('picture');
  app.post(
    '/api/admin/videos/:id/picture-notes',
    (req, res, next) => pictureUpload(req, res, (err) => next(err && new HttpError(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400, err.code === 'LIMIT_FILE_SIZE' ? `The picture is over ${MAX_PICTURE_MB} MB. Choose a lower resolution.` : err.message))),
    wrap(async (req, res) => {
      const { title } = findVideo(store.data, req.params.id);
      const ext = Object.keys(PICTURE_TYPES).find((e) => PICTURE_TYPES[e] === req.file?.mimetype);
      if (!ext || !typeOf(`x${ext}`).looksRight(req.file.buffer)) throw new HttpError(415, 'That is not a picture.');
      const fields = noteFields(req.body);
      const s = Math.floor(fields.time ?? 0);
      const at = fields.time === null ? '' : ` ${s >= 3600 ? `${Math.floor(s / 3600)}h` : ''}${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m${String(s % 60).padStart(2, '0')}s`;
      const name = `${fileName(title) || 'Video'}${at} ${newId().slice(0, 6)}${ext}`;
      const picture = await onedrive.save(name, req.file.buffer, req.file.mimetype);
      res.status(201).json({ note: await addNote(store, req.params.id, { ...fields, picture }) });
    }),
  );
  app.get(
    '/api/admin/notes/:noteId/picture',
    wrap(async (req, res) => {
      const note = store.data.videos.flatMap((v) => v.notes).find((n) => n.id === req.params.noteId);
      if (!note?.picture) throw new HttpError(404, 'That note has no picture.');
      const bytes = await onedrive.picture(note.picture.id);
      const ext = Object.keys(PICTURE_TYPES).find((e) => typeOf(`x${e}`).looksRight(bytes));
      if (!ext) throw new HttpError(415, 'The file in OneDrive is no longer a picture.');
      res.set({ 'Content-Type': PICTURE_TYPES[ext], 'Cache-Control': 'private, max-age=86400' }).send(bytes);
    }),
  );

  app.delete(
    '/api/videos/:id/notes/:noteId',
    wrap(async (req, res) => {
      const gone = await req.store.update((data) => {
        const v = findVideo(data, req.params.id);
        const n = v.notes.find((x) => x.id === req.params.noteId);
        v.notes = v.notes.filter((x) => x !== n);
        return n;
      });
      // Its picture goes to OneDrive's recycle bin. The note is gone either way.
      let left = '';
      if (gone?.picture && req.store === store && req.user.role === 'admin') await onedrive.remove(gone.picture.id).catch((err) => { left = `The picture is still in OneDrive (${gone.picture.path}). ${err.message}`; });
      res.json({ ok: true, left });
    }),
  );

  // ---------- subtitles (uploaded videos only) ----------
  const subUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_SUB_BYTES, files: 1 } });
  app.post('/api/videos/:id/subtitles', (req, res, next) => {
    subUpload.single('subtitle')(req, res, async (err) => {
      try {
        if (err) {
          if (err.code === 'LIMIT_FILE_SIZE') throw new HttpError(413, 'Subtitle files can be at most 2 MB.');
          throw new HttpError(400, err.message);
        }
        if (!req.file) throw new HttpError(400, 'Choose a .srt or .vtt subtitle file.');
        const ext = path.extname(req.file.originalname).toLowerCase();
        if (ext !== '.srt' && ext !== '.vtt') throw new HttpError(415, 'Subtitles must be a .srt or .vtt file.');
        let vtt;
        try {
          vtt = toWebVtt(req.file.buffer.toString('utf8'));
        } catch (e) {
          throw new HttpError(422, e.message);
        }
        const storedName = `${newId()}.vtt`;
        const sub = await req.store.update(async (data) => {
          const v = findVideo(data, req.params.id);
          if (v.source !== 'upload') {
            throw new HttpError(400, 'Subtitle files can only be added to uploaded videos. For YouTube, use the CC button in the player.');
          }
          await fsp.writeFile(path.join(dirs.subs, storedName), vtt);
          const s = {
            id: newId(),
            storedName,
            label: cleanTitle(req.body.label) || path.parse(req.file.originalname).name.slice(0, 60),
            lang: cleanLang(req.body.lang) || v.language || '',
          };
          v.subtitles.push(s);
          return s;
        });
        res.status(201).json({ subtitle: sub });
      } catch (e) {
        next(e);
      }
    });
  });

  app.delete(
    '/api/videos/:id/subtitles/:subId',
    wrap(async (req, res) => {
      const removed = await req.store.update((data) => {
        const v = findVideo(data, req.params.id);
        const s = v.subtitles.find((x) => x.id === req.params.subId);
        v.subtitles = v.subtitles.filter((x) => x.id !== req.params.subId);
        return s;
      });
      if (removed) await removeFile(dirs.subs, removed.storedName);
      res.json({ ok: true });
    }),
  );

  // ---------- saved A-B loops (per video) ----------
  const readLoopBody = (body, current = {}) => {
    const a = body.a === undefined ? current.a : Number(body.a);
    const b = body.b === undefined ? current.b : Number(body.b);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b <= a) throw new HttpError(400, 'A loop needs a start (A) before its end (B).');
    if (b - a < 0.3) throw new HttpError(400, 'The loop is too short. Make it at least 0.3 seconds long.');
    const label = body.label === undefined ? current.label || '' : typeof body.label === 'string' ? body.label.trim().slice(0, 80) : '';
    // fr / en: the right answers for the loop dictation (🧪 Test).
    const texts = {};
    for (const k of ['fr', 'en']) {
      const v = typeof body[k] === 'string' ? body[k].trim().slice(0, 500) : current[k];
      if (v !== undefined) texts[k] = v;
    }
    return { a: Math.round(a * 100) / 100, b: Math.round(b * 100) / 100, label, ...texts };
  };

  /** Two tap-made "Sentence N" names keep the first; other names are joined. */
  const mergedLabel = (x = '', y = '') => {
    if (/^Sentence \d+$/.test(x) && /^Sentence \d+$/.test(y)) return x;
    return [...new Set([x, y].filter(Boolean))].join(' ').slice(0, 80);
  };

  app.post(
    '/api/videos/:id/loops',
    wrap(async (req, res) => {
      const loop = await req.store.update((data) => {
        const v = findVideo(data, req.params.id);
        v.loops ||= [];
        if (v.loops.length >= MAX_LOOPS) throw new HttpError(400, `A video can have at most ${MAX_LOOPS} saved loops.`);
        // auto: made by a tool (tap-to-mark), so "Replace the auto loops" can redo them.
        const l = { id: newId(), ...readLoopBody(req.body || {}), ...(req.body?.auto === true ? { auto: true } : {}), createdAt: new Date().toISOString() };
        v.loops.push(l);
        v.loops.sort((x, y) => x.a - y.a);
        return l;
      });
      res.status(201).json({ loop });
    }),
  );

  // Automatic loops: one per subtitle line or one per sentence, from a subtitle file of this video, an
  // uploaded .srt/.vtt, or a transcript with timestamps pasted as text.
  app.post(
    '/api/videos/:id/loops/auto',
    wrap(async (req, res) => {
      const b = req.body || {};
      let text = typeof b.text === 'string' ? b.text.slice(0, 2_000_000) : '';
      if (b.subtitleId) {
        const v = findVideo(req.store.data, req.params.id);
        const sub = (v.subtitles || []).find((x) => x.id === b.subtitleId);
        if (!sub) throw new HttpError(404, 'That subtitle file is no longer on this video.');
        text = await fsp.readFile(path.join(dirs.subs, path.basename(sub.storedName)), 'utf8');
      }
      if (!text.trim()) throw new HttpError(400, 'Paste a transcript with timestamps, or choose a .srt or .vtt file.');
      const duration = Number(b.duration) > 0 ? Number(b.duration) : null;
      // mode: 'lines' keeps each subtitle line as its own loop; 'sentences' joins lines until . ? !
      const mode = b.mode === 'sentences' ? 'sentences' : 'lines';
      const made = loopsFrom(parseCues(text, duration), mode);
      if (!made.length) {
        throw new HttpError(422, 'No timestamps were found. Use a .srt or .vtt file, or a transcript where lines start with a time like 0:05 or 00:01:05.');
      }
      const result = await req.store.update((data) => {
        const v = findVideo(data, req.params.id);
        v.loops ||= [];
        if (b.replace) v.loops = v.loops.filter((l) => !l.auto);
        let added = 0;
        for (const l of made) {
          if (v.loops.length >= MAX_LOOPS) break;
          if (v.loops.some((x) => Math.abs(x.a - l.a) < 0.2 && Math.abs(x.b - l.b) < 0.2)) continue;
          v.loops.push({ id: newId(), ...l, auto: true, createdAt: new Date().toISOString() });
          added += 1;
        }
        v.loops.sort((x, y) => x.a - y.a);
        return { added, found: made.length, mode, total: v.loops.length, full: v.loops.length >= MAX_LOOPS, loops: v.loops };
      });
      res.status(201).json(result);
    }),
  );

  // Move every boundary of a video's loops by some seconds (+ later, - earlier).
  // By default only the auto loops; loops you made yourself stay unless asked.
  app.post(
    '/api/videos/:id/loops/shift',
    wrap(async (req, res) => {
      const secs = Number(req.body?.seconds);
      if (!Number.isFinite(secs) || secs === 0 || Math.abs(secs) > 5) throw new HttpError(400, 'Give a shift between -5 and 5 seconds (not 0).');
      // ids: move just these loops (picked on the Watch page), auto or not.
      const ids = req.body?.ids === undefined ? null : new Set(Array.isArray(req.body.ids) ? req.body.ids.map(String) : []);
      if (ids && !ids.size) throw new HttpError(400, 'Select at least one loop to shift.');
      const onlyAuto = !ids && req.body?.onlyAuto !== false;
      const r = await req.store.update((data) => {
        const v = findVideo(data, req.params.id);
        let moved = 0;
        for (const l of v.loops || []) {
          if (ids && !ids.has(l.id)) continue;
          if (onlyAuto && !l.auto) continue;
          const a = Math.max(0, Math.round((l.a + secs) * 100) / 100);
          const b = Math.round((l.b + secs) * 100) / 100;
          if (b - a < 0.3) continue;
          l.a = a;
          l.b = b;
          moved += 1;
        }
        v.loops = v.loops || [];
        v.loops.sort((x, y) => x.a - y.a);
        return { moved, loops: v.loops };
      });
      res.json(r);
    }),
  );

  // Join two loops that follow one another into one. The earlier one stays.
  app.post(
    '/api/videos/:id/loops/merge',
    wrap(async (req, res) => {
      const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(String))] : [];
      if (ids.length !== 2) throw new HttpError(400, 'Select two loops to merge.');
      const r = await req.store.update((data) => {
        const v = findVideo(data, req.params.id);
        v.loops ||= [];
        v.loops.sort((x, y) => x.a - y.a);
        const [i, j] = ids.map((id) => v.loops.findIndex((l) => l.id === id)).sort((x, y) => x - y);
        if (i < 0) throw new HttpError(404, 'That saved loop no longer exists.');
        if (j !== i + 1) throw new HttpError(400, 'Only two loops that follow one another can be merged.');
        const [first, second] = [v.loops[i], v.loops[j]];
        first.a = Math.min(first.a, second.a);
        first.b = Math.max(first.b, second.b);
        first.label = mergedLabel(first.label, second.label);
        for (const k of ['fr', 'en']) {
          if (first[k] === undefined && second[k] === undefined) continue;
          // Only when both are known: half a text would be a wrong answer.
          first[k] = first[k] && second[k] ? `${first[k]} ${second[k]}`.slice(0, 500) : '';
        }
        if (!second.auto) delete first.auto;
        v.loops.splice(j, 1);
        return { loop: first, loops: v.loops };
      });
      res.json(r);
    }),
  );

  // Cut one loop in two at `at` seconds. The first half keeps the id. `parts` may
  // give the name and texts of each half; without them the texts are cleared,
  // because a whole text would be a wrong answer for half a loop.
  app.post(
    '/api/videos/:id/loops/:loopId/split',
    wrap(async (req, res) => {
      const at = Math.round(Number(req.body?.at) * 100) / 100;
      const parts = Array.isArray(req.body?.parts) ? req.body.parts : [];
      const r = await req.store.update((data) => {
        const v = findVideo(data, req.params.id);
        const l = (v.loops || []).find((x) => x.id === req.params.loopId);
        if (!l) throw new HttpError(404, 'That saved loop no longer exists.');
        if (!(at - l.a >= 0.3 && l.b - at >= 0.3)) throw new HttpError(400, 'Split inside the loop, at least 0.3 seconds from its start and its end.');
        if (v.loops.length >= MAX_LOOPS) throw new HttpError(400, `A video can have at most ${MAX_LOOPS} saved loops.`);
        const cleared = { label: l.label, ...(l.fr === undefined ? {} : { fr: '' }), ...(l.en === undefined ? {} : { en: '' }) };
        const half = (part, a, b) => readLoopBody({ ...(part && typeof part === 'object' ? part : {}), a, b }, cleared);
        const second = { id: newId(), ...half(parts[1], at, l.b), ...(l.auto ? { auto: true } : {}), createdAt: new Date().toISOString() };
        Object.assign(l, half(parts[0], l.a, at));
        v.loops.push(second);
        v.loops.sort((x, y) => x.a - y.a);
        return { loop: l, second, loops: v.loops };
      });
      res.status(201).json(r);
    }),
  );

  app.patch(
    '/api/videos/:id/loops/:loopId',
    wrap(async (req, res) => {
      const loop = await req.store.update((data) => {
        const v = findVideo(data, req.params.id);
        const l = (v.loops || []).find((x) => x.id === req.params.loopId);
        if (!l) throw new HttpError(404, 'That saved loop no longer exists.');
        Object.assign(l, readLoopBody(req.body || {}, l));
        v.loops.sort((x, y) => x.a - y.a);
        return l;
      });
      res.json({ loop });
    }),
  );

  // Remove every auto loop of a video (made by ⚡ Auto loops or ✋ Mark sentences); your own loops stay.
  app.delete(
    '/api/videos/:id/loops',
    wrap(async (req, res) => {
      if (req.query.auto !== '1') throw new HttpError(400, 'Only the auto loops can be removed together (add ?auto=1).');
      const result = await req.store.update((data) => {
        const v = findVideo(data, req.params.id);
        const before = (v.loops || []).length;
        v.loops = (v.loops || []).filter((x) => !x.auto);
        return { removed: before - v.loops.length, loops: v.loops };
      });
      res.json(result);
    }),
  );

  app.delete(
    '/api/videos/:id/loops/:loopId',
    wrap(async (req, res) => {
      await req.store.update((data) => {
        const v = findVideo(data, req.params.id);
        v.loops = (v.loops || []).filter((x) => x.id !== req.params.loopId);
      });
      res.json({ ok: true });
    }),
  );

  // ---------- auto loops from YouTube captions (Admin only, under /api/admin) ----------
  // The loop helper page (public/loop-helper.html) gets each video's description and
  // captions from the YouTube tab it was opened from, and sends them here.
  const autoWrap = (fn) =>
    wrap(async (req, res) => {
      try {
        await fn(req, res);
      } catch (err) {
        if (err instanceof AutoLoopsError) throw new HttpError(err.status, err.message);
        throw err;
      }
    });
  app.get(
    '/api/admin/auto-loops',
    autoWrap(async (req, res) => res.json(autoLoops.overview())),
  );
  app.get(
    '/api/admin/auto-loops/log',
    autoWrap(async (req, res) => res.type('text').send((await autoLoops.readLog(300)) || '(nothing logged yet)')),
  );
  app.put(
    '/api/admin/auto-loops/settings',
    autoWrap(async (req, res) => res.json({ settings: await autoLoops.saveSettings(req.body || {}) })),
  );
  app.post(
    '/api/admin/auto-loops/runs',
    autoWrap(async (req, res) => {
      const b = req.body || {};
      res.status(201).json(await autoLoops.startRun({ dry: b.dry === true, videoId: typeof b.videoId === 'string' ? b.videoId : '', videoIds: Array.isArray(b.videoIds) ? b.videoIds.slice(0, 2000) : null, includeSkipped: b.includeSkipped === true, cutGaps: b.cutGaps === true }));
    }),
  );
  app.post(
    '/api/admin/auto-loops/runs/:runId/videos/:videoId',
    autoWrap(async (req, res) => {
      const b = req.body || {};
      const payload = {
        description: typeof b.description === 'string' ? b.description.slice(0, 20000) : '',
        duration: Number(b.duration) > 0 ? Number(b.duration) : null,
        cues: Array.isArray(b.cues) ? b.cues : [],
        track: b.track,
        error: typeof b.error === 'string' ? b.error : '',
      };
      res.json(await autoLoops.submit(String(req.params.runId), String(req.params.videoId), payload));
    }),
  );
  app.post(
    '/api/admin/auto-loops/runs/:runId/finish',
    autoWrap(async (req, res) => res.json({ run: await autoLoops.finishRun(String(req.params.runId), { stopped: req.body?.stopped === true, note: typeof req.body?.note === 'string' ? req.body.note : '' }) })),
  );

  // ---------- explanations of loops (Admin only, under /api/admin; lib/explanations.js) ----------
  const explainWrap = (fn) =>
    wrap(async (req, res) => {
      try {
        res.set('Cache-Control', 'no-store').json(await fn(req));
      } catch (err) {
        if (err instanceof ExplainError) throw new HttpError(err.status, err.message);
        throw err;
      }
    });
  const loopOf = (req) => {
    const loop = (findVideo(req.store.data, req.params.id).loops || []).find((l) => l.id === req.params.loopId);
    if (!loop) throw new HttpError(404, 'That saved loop no longer exists.');
    return loop;
  };
  const explainSetup = () => ({ engine: explanations.engine, readyserver: { model: readyModel(), models: Object.keys(READY_MODELS) }, gemini: gemini.status(), extension: explanations.extension() });
  const explainState = () => ({ ...explainSetup(), run: explanations.run() });
  const viaFrom = (req) => {
    const via = req.body?.via;
    if (via !== undefined && via !== 'chrome' && !Object.hasOwn(askEngine, via)) throw new HttpError(400, 'Choose the Chrome extension, the Gemini API or ReadyServer.');
    if (via === 'gemini' && !gemini.on) throw new HttpError(400, gemini.problem || 'No Gemini key is set yet. The steps are on the 💡 Explanations page.');
    return via;
  };
  app.get('/api/admin/explain', explainWrap((req) => ({
    ...explainState(),
    videos: req.store.data.videos.filter((v) => v.loops?.length).map((v) => ({ id: v.id, ...explanations.count(v) })),
  })));
  app.get('/api/admin/explain/videos/:id', explainWrap((req) => ({ texts: explanations.forVideo(findVideo(req.store.data, req.params.id)), trouble: explanations.trouble, ...explainSetup() })));
  app.put('/api/admin/explain/videos/:id/loops/:loopId', explainWrap(async (req) => ({ explanation: await explanations.save(req.params.id, loopOf(req), req.body?.text, req.body?.by === 'google' ? 'google' : 'you') })));
  app.post('/api/admin/explain/videos/:id/loops/:loopId/pick', explainWrap(async (req) => ({ explanation: await explanations.pick(req.params.id, loopOf(req), { by: String(req.body?.by), only: req.body?.only === true }) })));
  app.delete('/api/admin/explain/videos/:id/loops/:loopId', explainWrap(async (req) => {
    await explanations.remove(req.params.id, loopOf(req));
    return { ok: true };
  }));
  app.put('/api/admin/explain/engine', explainWrap(async (req) => {
    const { engine, readyModel: model } = req.body || {};
    if (engine !== undefined && !Object.hasOwn(ENGINES, engine)) throw new HttpError(400, 'Choose the Google window, Gemini or ReadyServer.');
    if (model !== undefined && !Object.hasOwn(READY_MODELS, model)) throw new HttpError(400, 'ReadyServer has no such model.');
    await explanations.choose({ engine, readyModel: model });
    return explainState();
  }));
  // One line, asked now by the server (Gemini or ReadyServer) and saved on its loop.
  app.post('/api/admin/explain/videos/:id/loops/:loopId/ask', explainWrap(async (req) => {
    const loop = loopOf(req);
    const { fr, en } = answerOf(loop);
    if (!fr) throw new HttpError(400, 'This loop has no French text yet. Type it under 💬 Subtitles first.');
    const engine = req.body?.engine ?? explanations.engine;
    if (!Object.hasOwn(askEngine, engine)) throw new HttpError(400, 'The Google window is opened by your browser, not by the server.');
    const from = Date.now();
    const text = await askEngine[engine]({ fr, en }, true);
    return { explanation: await explanations.save(req.params.id, loop, text, engine, { fr, secs: (Date.now() - from) / 1000 }) };
  }));
  app.post('/api/admin/explain/gemini/check', explainWrap(async () => {
    await gemini.check();
    return { ok: true };
  }));
  app.post('/api/admin/explain/readyserver/check', explainWrap(async () => {
    await readyServer.check(readyModel());
    return { ok: true };
  }));
  app.post('/api/admin/explain/run', explainWrap(async (req) => {
    const ids = new Set(Array.isArray(req.body?.videoIds) ? req.body.videoIds : []);
    const added = await explanations.start(req.store.data.videos.filter((v) => ids.has(v.id)), viaFrom(req));
    explainRunner.kick();
    return { added, ...explainState() };
  }));
  app.post('/api/admin/explain/run/stop', explainWrap(async () => {
    await explanations.stop();
    explainRunner.kick();
    return explainState();
  }));
  app.post('/api/admin/explain/run/resume', explainWrap(async (req) => {
    await explanations.resume({ retry: req.body?.retry === true, via: viaFrom(req) });
    explainRunner.kick();
    return explainState();
  }));
  app.post('/api/admin/explain/token', explainWrap(async () => ({ token: await explanations.newToken(), ...explainState() })));
  app.delete('/api/admin/explain/token', explainWrap(async () => {
    await explanations.revoke();
    return explainState();
  }));

  // ---------- TEF study plan (Admin only, under /api/admin; lib/tef.js) ----------
  // Always the Admin's own library, also while they view a child's. Every answer is the whole plan.
  const tefRoute = (fn) =>
    wrap(async (req, res) => {
      const day = cleanDay(req.query.day);
      try {
        await fn(req, day);
        res.set('Cache-Control', 'no-store').json(await tef.view(store.data, day));
      } catch (err) {
        if (err instanceof TefError) throw new HttpError(err.status, err.message);
        throw err;
      }
    });
  app.get('/api/admin/tef', tefRoute(async () => {}));
  app.put('/api/admin/tef', tefRoute((req, day) => tef.change(store.data, day, req.body || {})));
  app.post('/api/admin/tef/learnt', tefRoute((req, day) => tef.learnt(day, req.body || {})));
  // A task that was started before midnight is still one of that day.
  app.post('/api/admin/tef/days/:date/tasks', tefRoute((req) => tef.addTask(req.params.date, req.body || {})));
  app.patch('/api/admin/tef/days/:date/tasks/:id', tefRoute((req) => tef.changeTask(req.params.date, req.params.id, req.body || {})));
  app.delete('/api/admin/tef/days/:date/tasks/:id', tefRoute((req) => tef.removeTask(req.params.date, req.params.id)));

  // ---------- timed TEF tests (Admin only; lib/tef-tests.js): every answer is all attempts ----------
  const sendTefTests = (res) => res.set('Cache-Control', 'no-store').json(tefTests.data);
  app.get('/api/admin/tef-tests', (req, res) => sendTefTests(res));
  app.post('/api/admin/tef-tests/attempts', wrap(async (req, res) => {
    if (!(await tefTests.add(req.body))) throw new HttpError(400, 'These answers are not from a TEF test.');
    sendTefTests(res);
  }));
  app.delete('/api/admin/tef-tests/attempts/:id', wrap(async (req, res) => {
    await tefTests.remove(req.params.id);
    sendTefTests(res);
  }));

  // ---------- vocabulary (Admin only; lib/vocab.js): every answer is all words and categories ----------
  const vocabRoute = (fn) =>
    wrap(async (req, res) => {
      try {
        const word = await fn(req);
        res.set('Cache-Control', 'no-store').json({ ...vocab.data, ...(word?.id ? { word } : {}) });
      } catch (err) {
        if (err instanceof VocabError) throw new HttpError(err.status, err.message);
        throw err;
      }
    });
  app.get('/api/admin/vocab', vocabRoute(async () => {}));
  app.post('/api/admin/vocab/words', vocabRoute((req) => vocab.add(req.body || {})));
  app.patch('/api/admin/vocab/words/:id', vocabRoute((req) => vocab.change(req.params.id, req.body || {})));
  app.delete('/api/admin/vocab/words/:id', vocabRoute((req) => vocab.remove(req.params.id)));
  app.post('/api/admin/vocab/words/:id/answers', vocabRoute((req) => vocab.answer(req.params.id, cleanDay(req.query.day), req.body || {})));
  app.patch('/api/admin/vocab/categories/:id', vocabRoute((req) => vocab.renameCategory(req.params.id, req.body?.name)));
  app.delete('/api/admin/vocab/categories/:id', vocabRoute((req) => vocab.removeCategory(req.params.id)));

  // ---------- grammar lessons (Admin only; lib/grammar.js) ----------
  // The lessons are sent once; an answer gets back all answers.
  const grammarRoute = (fn) =>
    wrap(async (req, res) => {
      try {
        res.set('Cache-Control', 'no-store').json(await fn(req));
      } catch (err) {
        if (err instanceof GrammarError) throw new HttpError(err.status, err.message);
        throw err;
      }
    });
  app.get('/api/admin/grammar', grammarRoute(async () => grammar.view));
  app.put('/api/admin/grammar/content', express.json({ limit: '10mb' }), grammarRoute(async (req) => {
    const skipped = await grammar.setContent(req.body);
    return { ...grammar.view, skipped };
  }));
  app.post('/api/admin/grammar/items/:id/answers', grammarRoute(async (req) => {
    await grammar.answer(req.params.id, cleanDay(req.query.day), req.body || {});
    return { answers: grammar.answers };
  }));
  app.get('/api/admin/grammar/time', grammarRoute(async () => ({ seconds: grammar.seconds })));
  app.post('/api/admin/grammar/time', grammarRoute(async (req) => {
    await grammar.addTime(cleanDay(req.query.day), req.body?.seconds);
    return { seconds: grammar.seconds };
  }));

  // ---------- OneDrive for the pictures of notes (Admin only; lib/onedrive.js) ----------
  const driveRoute = (fn) => wrap(async (req, res) => {
    const extra = await fn(req);
    res.set('Cache-Control', 'no-store').json({ onedrive: onedrive.status(), ...(extra || {}) });
  });
  app.get('/api/admin/onedrive', driveRoute((req) => onedrive.check({ now: req.query.now === '1' })));
  app.post('/api/admin/onedrive/connect', driveRoute((req) => onedrive.connect(req.body?.clientId)));
  app.post('/api/admin/onedrive/cancel', driveRoute(async () => onedrive.cancelConnect()));
  app.delete('/api/admin/onedrive', driveRoute(() => onedrive.disconnect()));
  app.get('/api/admin/onedrive/folders', driveRoute(async (req) => ({ here: await onedrive.folders(driveId(req.query.id)) })));
  app.post('/api/admin/onedrive/folders', driveRoute(async (req) => ({ here: await onedrive.makeFolder(driveId(req.body?.parent), req.body?.name) })));
  app.put('/api/admin/onedrive/folder', driveRoute((req) => onedrive.chooseFolder(driveId(req.body?.id))));
  function driveId(id) {
    if (!id) return '';
    if (typeof id !== 'string' || !ITEM_ID.test(id)) throw new HttpError(400, 'That is not a OneDrive folder.');
    return id;
  }

  // ---------- export / import (Admin only) ----------
  // One file with the whole family: the Admin's library at the top (so older
  // versions of Owntube can still read it) and each child's library in
  // "family". Passwords are never exported.
  app.get('/api/export', wrap(async (req, res) => {
    const day = new Date().toISOString().slice(0, 10);
    // The files themselves are not in the export, only where each one is stored.
    const withPath = (v) => (v.source === 'upload' && v.file ? { ...v, file: { ...v.file, path: `${v.kind ? 'files' : 'uploads'}/${v.file.storedName}` } } : v);
    const lib = (d) => ({ videos: d.videos.map(withPath), playlists: d.playlists, sections: d.sections || [], texts: d.texts, results: d.results });
    const children = [];
    for (const u of accounts.children) {
      children.push({
        name: u.name,
        email: u.email,
        pages: u.pages,
        testModes: u.testModes || [],
        presence: publicUser(u).presence,
        disabled: Boolean(u.disabled),
        ...lib(family.libraries.get(u.id)?.data || { videos: [], playlists: [], texts: [], results: [] }),
        // What the parent assigned, and what the child watched.
        assignments: family.assignmentsFor(u.id).map(({ kind, targetId, from, schedule, minutesPerDay, title, manual, createdAt }) => ({ kind, targetId, from: from || 'admin', schedule, minutesPerDay, title, manual, createdAt })),
        activity: (await tracker.storeFor(u.id)).data,
      });
    }
    res.set('Content-Disposition', `attachment; filename="owntube-backup-${day}.json"`);
    res.type('application/json').send(
      JSON.stringify(
        {
          app: 'owntube',
          format: EXPORT_FORMAT,
          exportedAt: new Date().toISOString(),
          ...lib(store.data),
          activity: (await tracker.storeFor(accounts.admin.id)).data,
          tef: tef.data,
          tefTests: tefTests.data,
          vocab: vocab.data,
          grammar: grammar.data,
          family: children,
          // Practice web pages, with the children who see them (by email).
          practiceSites: family.store.data.practice.map(({ name, url, childIds: ids, idleMinutes, maxMinutes, sessionsPerDay, after, atEnd }) => ({
            name,
            url,
            childEmails: ids.map((id) => accounts.byId(id)?.email).filter(Boolean),
            idleMinutes,
            maxMinutes,
            sessionsPerDay,
            atEnd: atEnd || 'close',
            after: Object.entries(after || {})
              .map(([kid, siteId]) => ({ childEmail: accounts.byId(kid)?.email, url: family.store.data.practice.find((x) => x.id === siteId)?.url }))
              .filter((a) => a.childEmail && a.url),
          })),
        },
        null,
        2,
      ),
    );
  }));

  /** Puts watch tracking from an export file into one account. */
  async function importActivity(userId, incoming, mode) {
    const s = await tracker.storeFor(userId);
    await s.update((d) => {
      if (mode === 'replace') {
        d.days = incoming.days;
        d.videos = incoming.videos;
        d.practice = incoming.practice || [];
        d.sites = incoming.sites || {};
        d.visits = incoming.visits || [];
      } else mergeActivity(d, incoming);
    });
  }

  /** Merges (or replaces) one library with what was read from an export file. */
  async function importInto(target, incoming, mode, label) {
    return target.update(async (data) => {
      if (mode === 'replace') {
        // Keep a dated copy of the library being replaced.
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        await fsp.writeFile(path.join(dataDir, `library-before-import-${label}-${stamp}.json`), JSON.stringify(data, null, 2));
        data.videos = incoming.videos;
        data.playlists = incoming.playlists;
        data.sections = incoming.sections;
        data.texts = incoming.texts;
        data.results = incoming.results;
        return { videosAdded: incoming.videos.length, playlistsAdded: incoming.playlists.length, notesAdded: 0, loopsAdded: 0, textsAdded: incoming.texts.length, resultsAdded: incoming.results.length };
      }
      return mergeLibrary(data, incoming);
    });
  }

  app.post(
    '/api/import',
    express.json({ limit: `${MAX_IMPORT_MB}mb` }),
    wrap(async (req, res) => {
      const mode = req.query.mode === 'replace' ? 'replace' : 'merge';
      let incoming;
      try {
        incoming = readExport(req.body);
      } catch (e) {
        throw new HttpError(400, e.message);
      }
      // The top of the file goes into the library you are looking at (normally your own).
      const summary = await importInto(req.store, incoming, mode, req.actor.id);
      await importActivity(req.actor.id, incoming.activity, mode);
      if (req.actor.role === 'admin') {
        await tef.import(req.body.tef, mode === 'replace');
        await tefTests.import(req.body.tefTests, mode === 'replace');
        await vocab.import(req.body.vocab, mode === 'replace');
        if (req.body.grammar) await grammar.import(req.body.grammar, mode === 'replace');
      }
      // Children in the file go to the account with the same email. Missing
      // accounts are created turned off: set a password in Admin to use them.
      const children = { matched: 0, created: 0 };
      for (const c of incoming.family) {
        let u = accounts.byEmail(c.email);
        if (u?.role === 'admin') continue;
        if (!u) {
          u = await accounts.createChild({ name: c.name, email: c.email, password: crypto.randomBytes(24).toString('base64url'), pages: c.pages, testModes: c.testModes, presence: c.presence });
          await accounts.updateUser(u.id, { disabled: true });
          children.created += 1;
        } else children.matched += 1;
        const s = await importInto(await family.libraryFor(u.id), c, mode, u.id);
        await importActivity(u.id, c.activity, mode);
        const child = u;
        await family.store.update((d) => {
          if (mode === 'replace') d.assignments = d.assignments.filter((a) => a.userId !== child.id);
          for (const a of c.assignments) {
            if (d.assignments.some((x) => x.userId === child.id && x.kind === a.kind && x.targetId === a.targetId && (x.from || 'admin') === (a.from || 'admin'))) continue;
            d.assignments.push({ id: newId(), userId: child.id, ...a });
          }
        });
        for (const k of Object.keys(summary)) summary[k] += s[k] || 0;
      }
      // Practice web pages: added unless the same address is there already.
      for (const p of incoming.practiceSites || []) {
        const ids = p.childEmails.map((e) => accounts.byEmail(e)?.id).filter(Boolean);
        // Exports from before daily limits get the same upgrade as stored sites.
        const clean = cleanSite(upgradeSite({ ...p, childIds: ids, after: {} }), childIds());
        await family.store.update((d) => {
          if (d.practice.some((x) => x.url === clean.url) || d.practice.length >= MAX_SITES) return;
          d.practice.push({ id: newId(), ...clean, createdAt: new Date().toISOString() });
        });
      }
      // Then the order ("opens after"), now that every site is there. Sites that
      // already had an order keep theirs; one that would make a circle is skipped.
      for (const p of incoming.practiceSites || []) {
        await family.store.update((d) => {
          const site = d.practice.find((x) => x.url === p.url);
          if (!site || Object.keys(site.after || {}).length) return;
          const after = {};
          for (const a of p.after || []) {
            const kid = accounts.byEmail(a.childEmail)?.id;
            const first = d.practice.find((x) => x.url === a.url);
            if (kid && first) after[kid] = first.id;
          }
          if (!Object.keys(after).length) return;
          try {
            Object.assign(site, cleanSite({ after }, childIds(), site, d.practice));
          } catch {
            /* an order that doesn't fit here is left out */
          }
        });
      }
      // Uploaded files are not inside the export: report entries whose file isn't here.
      let missingFiles = 0;
      for (const { store: lib } of await family.all()) {
        for (const v of lib.data.videos) {
          if (v.source !== 'upload') continue;
          try {
            await fsp.access(path.join(v.kind ? dirs.files : dirs.uploads, path.basename(v.file.storedName)));
          } catch {
            missingFiles += 1;
          }
        }
      }
      res.json({ mode, ...summary, skipped: incoming.rejected, missingFiles, children });
    }),
  );

  // ---------- accounts: your own password ----------
  app.post(
    '/api/me/password',
    wrap(async (req, res) => {
      const { current, password } = req.body || {};
      const ok = await accounts.authenticate(req.user.email, current).catch(() => null);
      if (!ok) throw new HttpError(400, 'Your current password is not right.');
      await accounts.updateUser(req.user.id, { password });
      // Changing the password logs out everywhere, so log this browser back in.
      const token = await accounts.createSession(req.user.id);
      const secure = (options.cookieSecure ?? process.env.COOKIE_SECURE === 'true') || req.secure ? '; Secure' : '';
      res.append('Set-Cookie', `owntube_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}${secure}`);
      res.json({ ok: true });
    }),
  );

  // ---------- watch tracking and assignments ----------
  // What an assignment covers: one video, or the videos of one playlist. New
  // tasks come from the child's own library (from: 'child'); older ones, made
  // before that, point into the Admin's library. Pictures, PDFs and audio in a
  // playlist are extras: they don't have to be done and don't count as time.
  const assignmentLibrary = (a) => (a.from === 'child' ? family.libraries.get(a.userId)?.data : store.data) || { videos: [], playlists: [] };
  const assignmentItems = (a) => {
    const lib = assignmentLibrary(a);
    const byId = new Map(lib.videos.map((v) => [v.id, v]));
    const pick = (v, listId) => ({ id: v.id, title: v.title, thumbnail: v.thumbnail, source: v.source, listId });
    if (a.kind === 'video') {
      const v = byId.get(a.targetId);
      return v ? [pick(v, a.from === 'child' ? '' : Family.assignedListId(a.userId))] : [];
    }
    const p = lib.playlists.find((x) => x.id === a.targetId);
    return p ? p.videoIds.map((id) => byId.get(id)).filter((v) => v && !v.kind).map((v) => pick(v, p.id)) : [];
  };
  const assignmentTitle = (a) => {
    const lib = assignmentLibrary(a);
    return a.kind === 'video' ? lib.videos.find((v) => v.id === a.targetId)?.title : lib.playlists.find((p) => p.id === a.targetId)?.name;
  };
  async function statusesFor(userId, day) {
    const activity = (await tracker.storeFor(userId)).data;
    return family.assignmentsFor(userId).map((a) => assignmentStatus({ ...a, title: assignmentTitle(a) || a.title }, assignmentItems(a), activity, day));
  }

  // A video was closed because nobody answered "Still there?" (public/js/presence.js).
  app.post(
    '/api/presence/away',
    wrap(async (req, res) => {
      const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 200) : '';
      await family.notify(req.user, 'away', `didn’t answer “Still there?” while “${title || 'a video'}” was playing, so it was closed`);
      res.json({ ok: true });
    }),
  );

  // The player reports what was watched every few seconds. Tracked for the
  // person watching (also when the Admin is looking at a child's library).
  app.post(
    '/api/progress',
    wrap(async (req, res) => {
      const b = req.body || {};
      const user = req.user;
      // Pictures, PDFs and audio never count as watch or practice time.
      if (req.store.data.videos.some((v) => v.id === b.videoId && v.kind) || family.sharedVideo(user.id, b.videoId)?.kind) return res.json({ ok: true, completedNow: false });
      const activity = (await tracker.storeFor(user.id)).data;
      const day = cleanDay(b.day);
      // Assignments with this video: was it already done in their current period?
      const mine = user.role === 'child' ? family.assignmentsFor(user.id).filter((a) => assignmentItems(a).some((v) => v.id === b.videoId)) : [];
      const before = mine.map((a) => percentOf(activity, b.videoId, daysBetween(periodOf(a.schedule, day).start, periodOf(a.schedule, day).end)));
      // Tasks with a minutes-a-day goal: was the goal already met?
      const timed = mine.filter((a) => a.minutesPerDay);
      const metBefore = timed.map((a) => assignmentStatus(a, assignmentItems(a), activity, day).done);
      let result;
      try {
        result = await tracker.record(user.id, b);
      } catch (e) {
        if (e instanceof TrackingError) throw new HttpError(400, e.message);
        throw e;
      }
      for (const [i, a] of timed.entries()) {
        if (metBefore[i] || !assignmentStatus(a, assignmentItems(a), activity, day).done) continue;
        const title = assignmentTitle(a) || a.title || 'a playlist';
        await family.notify(user, 'done', `watched ${a.minutesPerDay} min a day of “${title}” (${a.schedule} task)`, { videoId: b.videoId, assignmentId: a.id });
      }
      for (const [i, a] of mine.entries()) {
        if (a.minutesPerDay) continue;
        const p = periodOf(a.schedule, day);
        const after = percentOf(activity, b.videoId, daysBetween(p.start, p.end));
        if (before[i] < DONE_AT && after >= DONE_AT) {
          const title = activity.videos[b.videoId]?.title || 'a video';
          await family.notify(user, 'done', `finished “${title}” (${a.schedule} task)`, { videoId: b.videoId, assignmentId: a.id });
        }
      }
      res.json({ ok: true, completedNow: result.completedNow });
    }),
  );

  // Heatmap of one video for the library being viewed (the Admin sees a child's).
  app.get(
    '/api/progress/:videoId',
    wrap(async (req, res) => {
      const activity = (await tracker.storeFor(req.actor.id)).data;
      res.set('Cache-Control', 'no-store').json(heatmapOf(activity, String(req.params.videoId)));
    }),
  );

  // A child's home page: assigned videos and playlists, to do and done.
  app.get(
    '/api/home',
    wrap(async (req, res) => {
      const day = cleanDay(req.query.day);
      res.set('Cache-Control', 'no-store').json({ day, assignments: await statusesFor(req.actor.id, day) });
    }),
  );

  // The parent's dashboard: one card per person (the Admin too) with watch time
  // per day, time per video, tasks done, most-replayed parts and recent events.
  app.get(
    '/api/admin/dashboard',
    wrap(async (req, res) => {
      const day = cleanDay(req.query.day);
      const span = [7, 14, 30].includes(Number(req.query.days)) ? Number(req.query.days) : 7;
      const days = daysBetween(addDays(day, -(span - 1)), day);
      const week = daysBetween(periodOf('weekly', day).start, day);
      const notifications = family.store.data.notifications;
      const people = [];
      for (const u of [accounts.admin, ...accounts.children].filter(Boolean)) {
        const activityStore = await tracker.storeFor(u.id);
        if (closeStale(activityStore.data)) await activityStore.update(() => {});
        const activity = activityStore.data;
        const lib = u.role === 'admin' ? store : family.libraries.get(u.id);
        // The player reports a title; older reports may lack one, so fall back to the library's.
        const titles = new Map((lib?.data.videos || []).map((v) => [v.id, v.title]));
        const titleOf = (id) => activity.videos[id]?.title || titles.get(id) || 'Video';
        const sum = (list) => Math.round(list.reduce((n, d) => n + (activity.days[d]?.seconds || 0), 0));
        // Time per video in the chosen days.
        const perVideo = new Map();
        for (const d of days) {
          for (const [id, v] of Object.entries(activity.days[d]?.videos || {})) perVideo.set(id, (perVideo.get(id) || 0) + (v.seconds || 0));
        }
        const videos = [...perVideo.entries()]
          .filter(([, sec]) => sec >= 1)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([id, sec]) => {
            const h = heatmapOf(activity, id);
            return { id, title: titleOf(id), seconds: Math.round(sec), percent: h.percent, completed: Boolean(h.completedAt), loops: h.loops };
          });
        // Most-replayed stretches over all videos watched in those days.
        const replayed = [];
        for (const id of perVideo.keys()) {
          for (const p of heatmapOf(activity, id).top) replayed.push({ videoId: id, title: titleOf(id), ...p });
        }
        replayed.sort((a, b) => b.times - a.times);
        const tasks = u.role === 'child' ? await statusesFor(u.id, day) : [];
        people.push({
          user: publicUser(u),
          today: sum([day]),
          week: sum(week),
          total: sum(days),
          perDay: days.map((d) => ({ day: d, seconds: Math.round(activity.days[d]?.seconds || 0) })),
          videos,
          replayed: replayed.slice(0, 5),
          completedVideos: Object.values(activity.videos).filter((v) => v.completedAt).length,
          tasks: { total: tasks.length, done: tasks.filter((t) => t.done).length, list: tasks.map((t) => ({ id: t.id, title: t.title, schedule: t.schedule, done: t.done, manual: t.manual, time: t.time })) },
          saves: lib ? lib.data.videos.filter((v) => !v.kind).length : 0,
          recent: notifications.filter((n) => n.userId === u.id && !n.cleared).slice(0, 8),
          practice: practiceSummary(activity, { day, days, week }),
          fun: u.role === 'child' ? await funStatus(u.id, day) : null,
          tests: (lib?.data.results || [])
            .filter((r) => r.kind === 'loops' && r.date >= new Date(Date.now() - span * 864e5).toISOString())
            .slice(-10)
            .reverse()
            .map((r) => ({ date: r.date, title: r.title, mode: r.mode, score: r.score, loops: r.items.length })),
          sites: u.role === 'child' ? { ...sitesSummary(activity, { day, days, week, since: new Date(Date.now() - (span + 1) * 864e5).toISOString() }), extension: extension.status(u.id, { lastSeenAt: lastSeen.get(u.id) || null }) } : null,
        });
      }
      res.set('Cache-Control', 'no-store').json({
        day,
        days: span,
        people,
        notifications: notifications.slice(0, 100),
        unread: notifications.filter((n) => !n.read).length,
      });
    }),
  );

  app.get(
    '/api/admin/assignments',
    wrap(async (req, res) => {
      const day = cleanDay(req.query.day);
      const out = [];
      for (const u of accounts.children) out.push({ user: publicUser(u), assignments: await statusesFor(u.id, day) });
      res.set('Cache-Control', 'no-store').json({ day, children: out });
    }),
  );

  app.post(
    '/api/admin/assignments',
    wrap(async (req, res) => {
      const { userId, kind, targetId, schedule } = req.body || {};
      const child = accounts.byId(String(userId));
      if (!child || child.role !== 'child') throw new HttpError(400, 'Choose a child.');
      if (!['video', 'playlist'].includes(kind)) throw new HttpError(400, 'Choose a video or a playlist.');
      if (!SCHEDULES.includes(schedule)) throw new HttpError(400, 'Choose daily, weekly or monthly.');
      const minutesPerDay = cleanMinutesPerDay(req.body?.minutesPerDay);
      if (minutesPerDay === undefined) throw new HttpError(400, `Minutes a day must be a whole number from ${MIN_MINUTES_PER_DAY} to ${MAX_MINUTES_PER_DAY}.`);
      // The dashboard assigns from the child's own library (from: 'child');
      // without it the target is in the Admin's library, as before.
      const from = req.body?.from === 'child' ? 'child' : 'admin';
      const lib = from === 'child' ? (await family.libraryFor(child.id)).data : store.data;
      const target = kind === 'video' ? lib.videos.find((v) => v.id === targetId && !v.kind) : lib.playlists.find((p) => p.id === targetId);
      if (!target) throw new HttpError(404, from === 'child' ? `That video or playlist is not in ${child.name}’s library any more.` : 'That video or playlist is not in your library any more.');
      if (kind === 'playlist' && target.videoIds.length && !target.videoIds.some((id) => lib.videos.some((v) => v.id === id && !v.kind))) throw new HttpError(400, 'That playlist only has pictures, PDFs or audio, which can’t be tracked as a task. Add a video to it first.');
      const assignment = await family.store.update((d) => {
        const same = d.assignments.find((a) => a.userId === child.id && a.kind === kind && a.targetId === targetId && (a.from || 'admin') === from);
        if (same) {
          same.schedule = schedule;
          if (minutesPerDay) same.minutesPerDay = minutesPerDay;
          else delete same.minutesPerDay;
          return same;
        }
        const a = { id: newId(), userId: child.id, kind, targetId, from, title: target.title || target.name, schedule, ...(minutesPerDay ? { minutesPerDay } : {}), manual: {}, createdAt: new Date().toISOString() };
        d.assignments.push(a);
        return a;
      });
      res.status(201).json({ assignment });
    }),
  );

  app.delete(
    '/api/admin/assignments/:id',
    wrap(async (req, res) => {
      await family.store.update((d) => {
        d.assignments = d.assignments.filter((a) => a.id !== req.params.id);
      });
      res.json({ ok: true });
    }),
  );

  // The parent marks an assignment (or one video of it) done, or not done, for its current period.
  app.post(
    '/api/admin/assignments/:id/complete',
    wrap(async (req, res) => {
      const day = cleanDay(req.body?.day);
      const assignment = await family.store.update((d) => {
        const a = d.assignments.find((x) => x.id === req.params.id);
        if (!a) throw new HttpError(404, 'That assignment no longer exists.');
        const key = periodOf(a.schedule, day).key + (req.body?.videoId ? `|${req.body.videoId}` : '');
        a.manual ||= {};
        if (req.body?.done === false) delete a.manual[key];
        else a.manual[key] = new Date().toISOString();
        return a;
      });
      const [status] = (await statusesFor(assignment.userId, day)).filter((x) => x.id === assignment.id);
      res.json({ assignment: status });
    }),
  );

  // ---------- practice web pages and the time spent on them ----------
  const practiceWrap = (fn) =>
    wrap(async (req, res) => {
      try {
        await fn(req, res);
      } catch (e) {
        if (e instanceof PracticeError) throw new HttpError(e.status, e.message);
        throw e;
      }
    });
  const childIds = () => accounts.children.map((u) => u.id);
  const sitesFor = (user) => (user.role === 'admin' ? family.store.data.practice : family.store.data.practice.filter((p) => p.childIds.includes(user.id)));
  // What the page needs: the sites this person may open, their running session and latest sessions.
  app.get(
    '/api/practice',
    practiceWrap(async (req, res) => {
      const s = await tracker.storeFor(req.user.id);
      if (closeStale(s.data)) await s.update(() => {});
      const mine = s.data.practice;
      const day = cleanDay(req.query.day);
      const all = family.store.data.practice;
      const status = (p) => siteStatus(p, s.data, { userId: req.user.id, day, sites: all });
      res.set('Cache-Control', 'no-store').json({
        day,
        // Children see their own status only, never who else has the site.
        sites: sitesFor(req.user).map((p) =>
          req.user.role === 'admin' ? { ...p, status: status(p) } : { id: p.id, name: p.name, url: p.url, idleMinutes: p.idleMinutes, maxMinutes: p.maxMinutes, sessionsPerDay: p.sessionsPerDay, atEnd: p.atEnd || 'close', status: status(p) },
        ),
        open: openSession(s.data),
        // Whether the Chrome extension reports for this child (it closes the tab when time is up).
        extension: req.user.role === 'child' ? (({ linked, state, version }) => ({ linked, state: state || null, asks: state === 'ok' && versionAtLeast(version, PRESENCE_EXTENSION) }))(extension.status(req.user.id, { lastSeenAt: lastSeen.get(req.user.id) || null })) : null,
        recent: mine.filter((x) => !x.open && x.seconds > 0).slice(-8).reverse(),
        children: req.user.role === 'admin' ? accounts.children.map((u) => ({ id: u.id, name: u.name, practicePage: (u.pages || []).includes('practice') })) : [],
      });
    }),
  );
  app.post(
    '/api/practice/sessions',
    practiceWrap(async (req, res) => {
      const site = sitesFor(req.user).find((p) => p.id === req.body?.siteId);
      if (!site) throw new HttpError(404, 'That practice site is not available any more.');
      const s = await tracker.storeFor(req.user.id);
      const day = cleanDay(req.body?.day);
      const session = await s.update((d) => {
        closeStale(d);
        const st = siteStatus(site, d, { userId: req.user.id, day, sites: family.store.data.practice });
        if (st.state === 'running') return openSession(d); // already open: carry on
        if (st.state === 'locked') throw new HttpError(403, `${site.name} opens after you finish ${st.lockedBy.name} today.`);
        if (st.state === 'used') {
          throw new HttpError(403, st.remaining <= 0 ? `You’ve used today’s ${site.maxMinutes} minutes on ${site.name}. It opens again tomorrow.` : `You’ve had today’s ${st.sessionsPerDay === 1 ? 'session' : `${st.sessionsPerDay} sessions`} on ${site.name}. It opens again tomorrow.`);
        }
        return startSession(d, site, day, Date.now(), { limitSeconds: st.remaining });
      });
      res.status(201).json({ session });
    }),
  );
  app.post(
    '/api/practice/sessions/:id',
    practiceWrap(async (req, res) => {
      const s = await tracker.storeFor(req.user.id);
      const before = s.data.practice.find((x) => x.id === req.params.id);
      const wasOpen = Boolean(before?.open);
      const counting = typeof req.body?.counting === 'boolean' ? req.body.counting : null;
      const session = await s.update((d) => reportSession(d, req.params.id, { seconds: req.body?.seconds, end: req.body?.end || null, counting }));
      if (wasOpen && !session.open && req.user.role === 'child' && session.endedBy === 'away') await notifyAway(req.user, session);
      else if (wasOpen && !session.open && req.user.role === 'child' && session.seconds >= 60) {
        await family.notify(req.user, 'practice', `practised ${session.name} for ${Math.round(session.seconds / 60)} min`, { siteId: session.siteId });
      }
      res.json({ session });
    }),
  );
  // The parent adds, changes and removes sites. Choosing a child also switches
  // their Practice page on.
  async function showPracticePage(ids) {
    for (const id of ids) {
      const u = accounts.byId(id);
      if (u && !(u.pages || []).includes('practice')) await accounts.updateUser(u.id, { pages: [...u.pages, 'practice'] });
    }
  }
  app.post(
    '/api/admin/practice',
    practiceWrap(async (req, res) => {
      if (family.store.data.practice.length >= MAX_SITES) throw new HttpError(400, `You can add at most ${MAX_SITES} practice sites.`);
      const clean = cleanSite(req.body, childIds(), {}, family.store.data.practice);
      const site = await family.store.update((d) => {
        const p = { id: newId(), ...clean, createdAt: new Date().toISOString() };
        d.practice.push(p);
        return p;
      });
      await showPracticePage(site.childIds);
      res.status(201).json({ site });
    }),
  );
  app.patch(
    '/api/admin/practice/:id',
    practiceWrap(async (req, res) => {
      const site = await family.store.update((d) => {
        const p = d.practice.find((x) => x.id === req.params.id);
        if (!p) throw new HttpError(404, 'That practice site no longer exists.');
        Object.assign(p, cleanSite(req.body, childIds(), p, d.practice));
        return p;
      });
      await showPracticePage(site.childIds);
      res.json({ site });
    }),
  );
  app.delete(
    '/api/admin/practice/:id',
    practiceWrap(async (req, res) => {
      await family.store.update((d) => {
        d.practice = d.practice.filter((x) => x.id !== req.params.id);
        // A site that had to wait for this one opens freely now.
        for (const p of d.practice) for (const [kid, id] of Object.entries(p.after || {})) if (id === req.params.id) delete p.after[kid];
      });
      res.json({ ok: true });
    }),
  );

  // ---------- earned fun time ----------
  /** The videos in a child's earned playlists, by id and by what they play. */
  function funGate(childId) {
    const cfg = fun.store.data.children[childId];
    const ids = new Set();
    const keys = new Set();
    if (!cfg?.playlistIds?.length) return { ids, keys };
    const lists = new Set(cfg.playlistIds);
    for (const lib of [family.libraries.get(childId), store].filter(Boolean)) {
      const byId = new Map(lib.data.videos.map((v) => [v.id, v]));
      for (const p of lib.data.playlists) {
        if (!lists.has(p.id)) continue;
        for (const id of p.videoIds) {
          if (byId.get(id)?.kind) continue; // pictures, PDFs and audio cost no fun minutes
          ids.add(id);
          const k = sourceKey(byId.get(id));
          if (k) keys.add(k);
        }
      }
    }
    return { ids, keys };
  }
  const isEarned = (gate, v) => gate.ids.has(v.id) || gate.keys.has(sourceKey(v));

  /**
   * Study time per day that earns fun minutes: practice-site sessions plus
   * watching the videos of the child's tasks (not the fun-time videos).
   * Last STUDY_DAYS days up to `day`, from the server's own records.
   */
  async function studyDays(childId, day) {
    const activity = (await tracker.storeFor(childId)).data;
    const gate = funGate(childId);
    const ids = new Set();
    for (const a of family.assignmentsFor(childId)) for (const v of assignmentItems(a)) if (!gate.ids.has(v.id)) ids.add(v.id);
    const out = [];
    for (let i = STUDY_DAYS - 1; i >= 0; i -= 1) {
      const d = addDays(day, -i);
      let seconds = 0;
      for (const s of activity.practice || []) if (s.day === d) seconds += s.seconds || 0;
      const vids = activity.days[d]?.videos || {};
      for (const id of ids) seconds += vids[id]?.seconds || 0;
      out.push({ day: d, seconds });
    }
    return out;
  }

  /** Today's state for a child: unlocked? minutes left? Credits newly finished tasks and study time. */
  async function funStatus(childId, day) {
    const study = await studyDays(childId, day);
    const cfg0 = fun.settings(childId);
    const statuses = cfg0.playlistIds.length ? await statusesFor(childId, day) : null;
    return fun.update(childId, (cfg) => {
      const s = settleStudy(cfg, study);
      const base = {
        balance: Math.round(cfg.balance),
        minutesPerTask: cfg.minutesPerTask,
        study: { ...studyToday(cfg, study[study.length - 1].seconds, day), earnedNow: s.earnedNow },
        playlistIds: cfg.playlistIds,
      };
      if (!statuses) return { configured: false, unlocked: true, left: 0, ...base };
      const r = settle(cfg, statuses);
      return { configured: true, ...r, tasks: statuses.length, ...base, balance: Math.round(cfg.balance) };
    });
  }

  const funWrap = (fn) =>
    wrap(async (req, res) => {
      try {
        await fn(req, res);
      } catch (e) {
        if (e instanceof FunError) return res.status(e.status).json({ error: e.message, reason: e.reason });
        throw e;
      }
    });
  const lockedMessage = (st) =>
    st.left
      ? `Fun time is locked. Finish today's tasks first (${st.left} left).`
      : 'You have no fun-time minutes left. Finish tasks to earn more.';

  app.get(
    '/api/fun',
    funWrap(async (req, res) => {
      if (req.actor.role !== 'child') return res.json({ configured: false });
      res.set('Cache-Control', 'no-store').json(await funStatus(req.actor.id, cleanDay(req.query.day)));
    }),
  );

  // A child asks to play a video. Earned videos need the day's tasks done and minutes left.
  app.post(
    '/api/fun/play',
    funWrap(async (req, res) => {
      const id = String(req.body?.videoId || '');
      const user = req.user;
      const lib = await family.libraryFor(user.role === 'child' ? user.id : req.actor.id);
      const video = lib.data.videos.find((v) => v.id === id) || (user.role === 'child' ? family.sharedVideo(user.id, id) : null);
      if (!video) throw new HttpError(404, 'That video is no longer in your library.');
      if (user.role !== 'child' || !isEarned(funGate(user.id), video)) return res.json({ video, free: true });
      const st = await funStatus(user.id, cleanDay(req.body?.day));
      if (!st.unlocked) throw new FunError(403, lockedMessage(st), 'locked');
      if (st.balance <= 0) throw new FunError(403, lockedMessage(st), 'empty');
      res.json({ video, pass: fun.newPass(user.id, video), balance: st.balance, unlocked: true });
    }),
  );

  // Every ~15 s while an earned video is open, and on play/pause: pay for the time it played.
  app.post(
    '/api/fun/tick',
    funWrap(async (req, res) => {
      const user = req.user;
      const pass = fun.pass(req.body?.pass, user.id);
      if (!pass) return res.json({ stop: true, reason: 'expired', error: 'The fun-time check ran out. Open the video again.' });
      const st = await funStatus(user.id, cleanDay(req.body?.day));
      const playing = Boolean(req.body?.playing);
      const out = await fun.update(user.id, (cfg) => {
        const cost = charge(cfg, pass, playing);
        if (cost >= 1) {
          const last = cfg.log[0];
          // One log line per video and day, added up.
          if (last && last.kind === 'used' && last.videoId === pass.videoId && last.at.slice(0, 10) === new Date().toISOString().slice(0, 10)) last.seconds = Math.round(last.seconds + cost);
          else {
            addLog(cfg, 'used', cost, '');
            cfg.log[0].videoId = pass.videoId;
          }
        }
        let reason = null;
        if (!st.unlocked) reason = 'locked';
        else if (cfg.balance <= 0) reason = 'empty';
        return { balance: Math.round(cfg.balance), reason };
      });
      if (out.reason) {
        fun.endPass(req.body.pass);
        return res.json({ stop: true, reason: out.reason, balance: out.balance, error: out.reason === 'empty' ? 'Your fun-time minutes are used up. Finish tasks to earn more.' : lockedMessage(st) });
      }
      res.json({ stop: false, balance: out.balance });
    }),
  );
  app.post(
    '/api/fun/end',
    funWrap(async (req, res) => {
      const pass = fun.pass(req.body?.pass, req.user.id);
      if (pass) {
        await fun.update(req.user.id, (cfg) => charge(cfg, pass, false));
        fun.endPass(req.body.pass);
      }
      res.json({ ok: true });
    }),
  );

  // Children may not take videos out of an earned playlist, or delete it.
  const guardEarnedList = (req, res, next) => {
    if (req.user?.role !== 'child') return next();
    if (!fun.settings(req.user.id).playlistIds.includes(req.params.id)) return next();
    const p = req.store?.data.playlists.find((x) => x.id === req.params.id);
    const removes = req.method === 'DELETE' || (req.method === 'PATCH' && Array.isArray(req.body?.videoIds) && p && p.videoIds.some((id) => !req.body.videoIds.includes(id)));
    if (removes) return res.status(403).json({ error: 'This is a fun-time playlist. Only your parent can take videos out of it.' });
    next();
  };
  app.patch('/api/playlists/:id', guardEarnedList);
  app.delete('/api/playlists/:id', guardEarnedList);
  app.delete('/api/playlists/:id/videos/:videoId', guardEarnedList);

  // ---------- fun time settings (parent) ----------
  async function funSummary(u, day) {
    const lib = await family.libraryFor(u.id);
    const candidates = [
      ...lib.data.playlists.map((p) => ({ id: p.id, name: p.name, count: p.videoIds.length, owner: u.name })),
      ...family
        .sharedFor(u.id)
        .filter((x) => x.owner.role === 'admin' && !x.playlist.id.startsWith('assigned-'))
        .map((x) => ({ id: x.playlist.id, name: x.playlist.name, count: x.playlist.videoIds.length, owner: x.owner.name, assigned: Boolean(x.playlist.assigned) })),
    ];
    const status = await funStatus(u.id, day); // first: it credits newly earned minutes
    const cfg = fun.settings(u.id);
    return { user: publicUser(u), candidates, settings: { playlistIds: cfg.playlistIds, minutesPerTask: cfg.minutesPerTask, studyMinutes: cfg.studyMinutes, studyEvery: cfg.studyEvery, balance: Math.round(cfg.balance), log: cfg.log.slice(0, 20) }, status };
  }
  app.get(
    '/api/admin/fun',
    funWrap(async (req, res) => {
      const day = cleanDay(req.query.day);
      const out = [];
      for (const u of accounts.children) out.push(await funSummary(u, day));
      res.set('Cache-Control', 'no-store').json({ children: out, defaultMinutesPerTask: DEFAULT_MINUTES_PER_TASK, defaultStudyMinutes: DEFAULT_STUDY_MINUTES, defaultStudyEvery: DEFAULT_STUDY_EVERY });
    }),
  );
  const funChild = (id) => {
    const u = accounts.byId(String(id));
    if (!u || u.role !== 'child') throw new HttpError(404, 'That child account no longer exists.');
    return u;
  };
  app.put(
    '/api/admin/fun/:userId',
    funWrap(async (req, res) => {
      const u = funChild(req.params.userId);
      const b = req.body || {};
      await fun.update(u.id, (cfg) => {
        if (Array.isArray(b.playlistIds)) cfg.playlistIds = [...new Set(b.playlistIds.filter((x) => typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x)))].slice(0, 200);
        if (b.minutesPerTask !== undefined) {
          const m = Math.round(Number(b.minutesPerTask));
          if (!Number.isFinite(m) || m < 0 || m > 240) throw new HttpError(400, 'Minutes per task must be between 0 and 240.');
          cfg.minutesPerTask = m;
        }
        if (b.studyMinutes !== undefined) {
          const m = Math.round(Number(b.studyMinutes));
          if (!Number.isFinite(m) || m < 0 || m > 60) throw new HttpError(400, 'Fun minutes for study time must be between 0 and 60.');
          cfg.studyMinutes = m;
        }
        if (b.studyEvery !== undefined) {
          const m = Math.round(Number(b.studyEvery));
          if (!Number.isFinite(m) || m < 5 || m > 240) throw new HttpError(400, 'Study time per payment must be between 5 and 240 minutes.');
          cfg.studyEvery = m;
        }
      });
      res.json(await funSummary(u, cleanDay(b.day)));
    }),
  );
  // Add or take away minutes by hand (e.g. a bonus, or a correction).
  app.post(
    '/api/admin/fun/:userId/adjust',
    funWrap(async (req, res) => {
      const u = funChild(req.params.userId);
      const minutes = Math.round(Number(req.body?.minutes));
      if (!Number.isFinite(minutes) || minutes === 0 || Math.abs(minutes) > 1440) throw new HttpError(400, 'Enter the minutes to add (or a minus number to take away).');
      await fun.update(u.id, (cfg) => {
        const before = cfg.balance;
        cfg.balance = Math.max(0, cfg.balance + minutes * 60);
        addLog(cfg, 'parent', cfg.balance - before, minutes > 0 ? 'added by parent' : 'taken away by parent');
      });
      res.json(await funSummary(u, cleanDay(req.body?.day)));
    }),
  );

  // ---------- Chrome extension (parent): tokens and status ----------
  const extStatus = (u) => extension.status(u.id, { lastSeenAt: lastSeen.get(u.id) || null });
  app.get('/api/admin/extension', (req, res) => {
    res.set('Cache-Control', 'no-store').json({
      children: accounts.children.map((u) => ({ user: publicUser(u), status: extStatus(u) })),
      reportEveryMin: REPORT_EVERY_MIN,
    });
  });
  // Settings › Download the extension: the extension/ folder as a .zip, always
  // the version that belongs to this server.
  const extensionDir = path.join(ROOT, 'extension');
  const extensionVersion = async () => JSON.parse(await fsp.readFile(path.join(extensionDir, 'manifest.json'), 'utf8')).version;
  app.get('/api/admin/extension/version', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store').json({ version: await extensionVersion() });
  }));
  app.get('/api/admin/extension/download', wrap(async (req, res) => {
    const file = await zipFolder(extensionDir, 'owntube-extension');
    res.set('Cache-Control', 'no-store');
    res.set('Content-Disposition', `attachment; filename="owntube-extension-${await extensionVersion()}.zip"`);
    res.type('application/zip').send(file);
  }));
  app.post(
    '/api/admin/extension/:userId/token',
    wrap(async (req, res) => {
      const u = accounts.byId(String(req.params.userId));
      if (!u || u.role !== 'child') throw new HttpError(404, 'That child account no longer exists.');
      const token = await extension.newToken(u.id);
      res.json({ token, status: extStatus(u) });
    }),
  );
  app.delete(
    '/api/admin/extension/:userId',
    wrap(async (req, res) => {
      await extension.revoke(String(req.params.userId));
      res.json({ ok: true });
    }),
  );
  // Every few minutes: tell the parent once when an extension goes quiet while
  // the child is using Owntube (it may have been turned off).
  const extTimer = setInterval(async () => {
    for (const u of accounts.children) {
      const st = extStatus(u);
      const link = extension.link(u.id);
      if (!st.linked || !st.alert || st.state === 'removed' || link.alertedAt) continue;
      await extension.store.update((d) => {
        if (d.children[u.id]) d.children[u.id].alertedAt = new Date().toISOString();
      });
      await family.notify(u, 'extension', `used Owntube, but the Chrome extension hasn’t reported for over ${QUIET_AFTER_MIN} minutes (it may be turned off, or they’re on another device)`);
    }
  }, 5 * 60_000);
  extTimer.unref?.();

  // ---------- Telegram page (Admin): one bot per account ----------
  const botWrap = (fn) =>
    wrap(async (req, res) => {
      try {
        await fn(req, res);
      } catch (e) {
        if (e instanceof BotError) throw new HttpError(e.status, e.message);
        throw e;
      }
    });
  const botAccount = (id) => {
    const u = accounts.byId(String(id));
    if (!u) throw new HttpError(404, 'That account no longer exists.');
    return u;
  };
  app.get(
    '/api/admin/telegram',
    botWrap(async (req, res) => {
      const out = [];
      for (const u of [accounts.admin, ...accounts.children].filter(Boolean)) {
        const lib = await family.libraryFor(u.id);
        out.push({ user: publicUser(u), status: bots.status(u.id), playlists: lib.data.playlists.map((p) => p.name) });
      }
      res.set('Cache-Control', 'no-store').json({ accounts: out, defaultPlaylist: 'Tinbox' });
    }),
  );
  app.put(
    '/api/admin/telegram/:userId',
    botWrap(async (req, res) => {
      const u = botAccount(req.params.userId);
      res.json({ status: await bots.save(u.id, req.body || {}) });
    }),
  );
  app.post(
    '/api/admin/telegram/:userId/enabled',
    botWrap(async (req, res) => {
      const u = botAccount(req.params.userId);
      res.json({ status: await bots.setEnabled(u.id, req.body?.enabled !== false) });
    }),
  );
  app.post(
    '/api/admin/telegram/:userId/test',
    botWrap(async (req, res) => {
      const u = botAccount(req.params.userId);
      res.json(await bots.test(u.id, req.body?.token));
    }),
  );
  app.delete(
    '/api/admin/telegram/:userId',
    botWrap(async (req, res) => {
      const u = botAccount(req.params.userId);
      res.json({ status: await bots.remove(u.id) });
    }),
  );

  // ---------- Admin portal: children's accounts, pages, notifications ----------
  const summaryOf = (u) => {
    const lib = u.role === 'admin' ? store : family.libraries.get(u.id);
    const d = lib?.data || { videos: [], playlists: [], texts: [] };
    return {
      ...publicUser(u),
      videos: d.videos.filter((v) => !v.kind).length,
      texts: d.texts.length,
      playlists: d.playlists.map((p) => ({ id: p.id, name: p.name, count: p.videoIds.length, shared: Boolean(p.shared) })),
    };
  };

  app.get('/api/admin/family', (req, res) => {
    const { notifications } = family.store.data;
    res.set('Cache-Control', 'no-store').json({
      users: [accounts.admin, ...accounts.children].filter(Boolean).map(summaryOf),
      pageNames: PAGES,
      notifications: notifications.slice(0, 200),
      unread: notifications.filter((n) => !n.read).length,
    });
  });

  app.post(
    '/api/admin/users',
    wrap(async (req, res) => {
      const u = await accounts.createChild(req.body || {});
      await family.libraryFor(u.id);
      res.status(201).json({ user: summaryOf(u) });
    }),
  );

  app.patch(
    '/api/admin/users/:id',
    wrap(async (req, res) => {
      const b = req.body || {};
      const changes = {};
      for (const k of ['name', 'email', 'pages', 'testModes', 'presence', 'disabled', 'password']) if (b[k] !== undefined) changes[k] = b[k];
      const u = await accounts.updateUser(req.params.id, changes);
      res.json({ user: summaryOf(u) });
    }),
  );

  // The dashboard feed. Lines are "read" (seen) or not; "clear" hides a line
  // from the feed but keeps it in History. Everything is stored in family.json,
  // so it looks the same from every browser.
  //   GET  /api/admin/feed?days=1|2|3|7|14|30|history&unread=1
  //   POST /api/admin/notifications/clear   { ids: [...] } or { allRead: true }
  //   PUT  /api/admin/feed-prefs            { days, unreadOnly }
  const FEED_DAYS = [1, 2, 3, 7, 14, 30];
  const feedPrefs = () => {
    const p = family.store.data.feedPrefs || {};
    return { days: p.days === 'history' || FEED_DAYS.includes(p.days) ? p.days : 7, unreadOnly: p.unreadOnly !== false };
  };
  app.get('/api/admin/feed', (req, res) => {
    const prefs = feedPrefs();
    const days = req.query.days === undefined ? prefs.days : req.query.days === 'history' ? 'history' : FEED_DAYS.includes(Number(req.query.days)) ? Number(req.query.days) : prefs.days;
    const unreadOnly = req.query.unread === undefined ? prefs.unreadOnly : req.query.unread === '1';
    const all = family.store.data.notifications;
    let items;
    if (days === 'history') items = all.slice(0, 300); // everything, cleared lines too
    else {
      const since = Date.now() - days * 864e5;
      items = all.filter((n) => !n.cleared && Date.parse(n.at) >= since && (!unreadOnly || !n.read)).slice(0, 200);
    }
    res.set('Cache-Control', 'no-store').json({
      items,
      days,
      unreadOnly,
      unread: all.filter((n) => !n.read).length,
      readUncleared: all.filter((n) => n.read && !n.cleared).length,
      total: all.length,
    });
  });
  app.put(
    '/api/admin/feed-prefs',
    wrap(async (req, res) => {
      const b = req.body || {};
      await family.store.update((d) => {
        const cur = { days: 7, unreadOnly: true, ...(d.feedPrefs || {}) };
        if (b.days === 'history' || FEED_DAYS.includes(Number(b.days))) cur.days = b.days === 'history' ? 'history' : Number(b.days);
        if (typeof b.unreadOnly === 'boolean') cur.unreadOnly = b.unreadOnly;
        d.feedPrefs = cur;
      });
      res.json(feedPrefs());
    }),
  );
  app.post(
    '/api/admin/notifications/clear',
    wrap(async (req, res) => {
      const b = req.body || {};
      const ids = Array.isArray(b.ids) ? new Set(b.ids.filter((x) => typeof x === 'string')) : null;
      if (!ids && b.allRead !== true) throw new HttpError(400, 'Say which lines to clear (ids) or send allRead: true.');
      const cleared = await family.store.update((d) => {
        let n = 0;
        for (const x of d.notifications) {
          const hit = ids ? ids.has(x.id) : x.read;
          if (!hit || x.cleared) continue;
          x.cleared = true;
          x.read = true; // a cleared line counts as seen
          n += 1;
        }
        return n;
      });
      res.json({ cleared });
    }),
  );

  app.post(
    '/api/admin/notifications/read',
    wrap(async (req, res) => {
      const ids = Array.isArray(req.body?.ids) ? new Set(req.body.ids) : null;
      await family.store.update((d) => {
        for (const n of d.notifications) if (!ids || ids.has(n.id)) n.read = true;
      });
      res.json({ ok: true });
    }),
  );

  // ---------- reading texts, quizzes and dictation ----------
  const readingOpts = { fetcher: fetcher || undefined, lookup: options.lookup };
  const readingWrap = (fn) =>
    wrap(async (req, res, next) => {
      try {
        await fn(req, res, next);
      } catch (e) {
        if (e instanceof ReadingError) throw new HttpError(e.status, e.message);
        throw e;
      }
    });
  const findText = (data, tid) => {
    const t = data.texts.find((x) => x.id === tid);
    if (!t) throw new HttpError(404, 'That text is no longer in your reading list.');
    return t;
  };
  const wordCache = new Map();

  app.get('/api/reading', (req, res) => {
    res.set('Cache-Control', 'no-store').json({ texts: req.store.data.texts, results: req.store.data.results, wikis: Object.fromEntries(Object.entries(WIKIS).map(([k, w]) => [k, w.name])) });
  });

  app.post(
    '/api/reading/fetch',
    readingWrap(async (req, res) => {
      const page = await readUrl(req.body?.url, readingOpts);
      res.json({ ...page, levelGuess: guessLevel(page.body) });
    }),
  );

  app.get(
    '/api/reading/wiki/:site/search',
    readingWrap(async (req, res) => {
      res.json({ results: await wikiSearch(req.params.site, req.query.q, readingOpts.fetcher) });
    }),
  );

  app.get(
    '/api/reading/wiki/:site/page',
    readingWrap(async (req, res) => {
      const title = req.query.random === '1' ? await wikiRandom(req.params.site, readingOpts.fetcher) : req.query.title;
      const page = await wikiPage(req.params.site, title, readingOpts.fetcher);
      res.json({ ...page, levelGuess: guessLevel(page.body) });
    }),
  );

  app.get(
    '/api/dictionary/:word',
    readingWrap(async (req, res) => {
      const key = String(req.params.word).toLowerCase();
      if (!wordCache.has(key)) {
        const found = await lookupWord(req.params.word, readingOpts.fetcher);
        if (wordCache.size > 2000) wordCache.clear();
        wordCache.set(key, found);
      }
      res.json(wordCache.get(key));
    }),
  );

  app.post(
    '/api/texts',
    wrap(async (req, res) => {
      const clean = cleanText({ ...req.body, id: undefined, createdAt: undefined, dictationPos: 0 });
      if (!clean) throw new HttpError(400, 'Paste or fetch some text first.');
      const text = await req.store.update((data) => {
        data.texts.unshift(clean);
        return clean;
      });
      await family.notify(req.user, 'text', `added the reading text “${text.title}”`, { textId: text.id });
      res.status(201).json({ text });
    }),
  );

  app.patch(
    '/api/texts/:id',
    wrap(async (req, res) => {
      const text = await req.store.update((data) => {
        const t = findText(data, req.params.id);
        const merged = cleanText({ ...t, ...req.body, id: t.id, createdAt: t.createdAt });
        if (!merged) throw new HttpError(400, 'The text cannot be empty.');
        if (req.body.words !== undefined) merged.words = cleanWords(req.body.words);
        Object.assign(t, merged);
        return t;
      });
      res.json({ text });
    }),
  );

  app.delete(
    '/api/texts/:id',
    wrap(async (req, res) => {
      await req.store.update((data) => {
        findText(data, req.params.id);
        data.texts = data.texts.filter((t) => t.id !== req.params.id);
        // Scores stay (they count towards your level totals) but lose the link.
        for (const r of data.results) if (r.textId === req.params.id) r.textId = '';
      });
      res.status(204).end();
    }),
  );

  app.post(
    '/api/results',
    wrap(async (req, res) => {
      const clean = cleanResult({ ...req.body, id: undefined, date: undefined });
      if (!clean) throw new HttpError(400, 'That result could not be saved.');
      const result = await req.store.update((data) => {
        const t = clean.textId ? data.texts.find((x) => x.id === clean.textId) : null;
        if (t && !clean.level) clean.level = t.level;
        data.results.push(clean);
        if (data.results.length > 50000) data.results.splice(0, data.results.length - 50000);
        return clean;
      });
      res.status(201).json({ result });
    }),
  );

  // ---------- loop tests (🧪 Test) ----------
  app.get('/api/test-results', (req, res) => {
    res.set('Cache-Control', 'no-store').json({ results: (req.store.data.results || []).filter((r) => r.kind === 'loops').slice(-1000) }); // enough history for the spaced replay
  });
  app.post(
    '/api/test-results',
    wrap(async (req, res) => {
      const clean = cleanResult({ ...req.body, kind: 'loops', id: undefined, date: undefined });
      if (!clean || !clean.items.length) throw new HttpError(400, 'That result could not be saved.');
      await req.store.update((data) => {
        data.results ||= [];
        data.results.push(clean);
        if (data.results.length > 50000) data.results.splice(0, data.results.length - 50000);
      });
      res.status(201).json({ result: clean });
    }),
  );

  // ---------- playlists ----------
  app.post(
    '/api/playlists',
    wrap(async (req, res) => {
      const name = cleanTitle(req.body?.name);
      if (!name) throw new HttpError(400, 'Give the playlist a name.');
      const playlist = await req.store.update((data) => {
        const p = { id: newId(), name, videoIds: [], skipped: [], createdAt: new Date().toISOString() };
        if (req.body.sectionId) placePlaylist(p, findSection(data, req.body.sectionId).id, data.sections);
        data.playlists.push(p);
        return p;
      });
      await family.notify(req.user, 'playlist', `created the playlist “${playlist.name}”`, { playlistId: playlist.id });
      res.status(201).json({ playlist });
    }),
  );

  // ---------- sections of the playlist menu (lib/sections.js) ----------
  const findSection = (data, id) => {
    const s = (data.sections || []).find((x) => x.id === id);
    if (!s) throw new HttpError(404, 'That section no longer exists.');
    return s;
  };
  /** A new name for a section: not empty, and not the name of another one. */
  const sectionName = (data, raw, id = null) => {
    const name = cleanSectionName(raw);
    if (!name) throw new HttpError(400, 'Give the section a name.');
    if ((data.sections || []).some((s) => s.id !== id && sameName(s.name, name))) throw new HttpError(409, `You already have a section called “${name}”.`);
    return name;
  };
  app.post(
    '/api/playlists/sections',
    wrap(async (req, res) => {
      const section = await req.store.update((data) => {
        data.sections ||= [];
        if (data.sections.length >= MAX_SECTIONS) throw new HttpError(400, `You can have up to ${MAX_SECTIONS} sections.`);
        const s = { id: newId(), name: sectionName(data, req.body?.name) };
        data.sections.push(s);
        return s;
      });
      res.status(201).json({ section });
    }),
  );
  app.put(
    '/api/playlists/sections/order',
    wrap(async (req, res) => {
      const ids = req.body?.ids;
      if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) throw new HttpError(400, 'ids must be a list of section ids.');
      const order = await req.store.update((data) => {
        const rank = new Map([...new Set(ids)].map((id, i) => [id, i]));
        data.sections = [...(data.sections || [])].sort((a, b) => (rank.get(a.id) ?? ids.length) - (rank.get(b.id) ?? ids.length));
        return data.sections.map((s) => s.id);
      });
      res.json({ ids: order });
    }),
  );
  app.patch(
    '/api/playlists/sections/:sectionId',
    wrap(async (req, res) => {
      const section = await req.store.update((data) => {
        const s = findSection(data, req.params.sectionId);
        s.name = sectionName(data, req.body?.name, s.id);
        return s;
      });
      res.json({ section });
    }),
  );
  // Deleting a section keeps its playlists; they go back to the top, without a section.
  app.delete(
    '/api/playlists/sections/:sectionId',
    wrap(async (req, res) => {
      await req.store.update((data) => {
        const gone = findSection(data, req.params.sectionId);
        data.sections = data.sections.filter((s) => s.id !== gone.id);
        for (const p of data.playlists) if (p.sectionId === gone.id) delete p.sectionId;
      });
      res.json({ ok: true });
    }),
  );

  // Drag the playlists themselves into a new order (the order of the list is the order shown).
  // Registered before /:id routes. Ids not mentioned keep their relative order at the end.
  // `sections` ({ playlist id: section id, '' for none }) moves playlists between sections in the same save.
  app.put(
    '/api/playlists/order',
    wrap(async (req, res) => {
      const ids = req.body?.ids;
      if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) throw new HttpError(400, 'ids must be a list of playlist ids.');
      const places = req.body.sections ?? {};
      if (typeof places !== 'object' || Array.isArray(places)) throw new HttpError(400, 'sections must say which section each playlist is in.');
      const order = await req.store.update((data) => {
        const moves = data.playlists.filter((p) => Object.hasOwn(places, p.id));
        for (const p of moves) if (places[p.id]) findSection(data, places[p.id]); // all of it, or nothing
        for (const p of moves) placePlaylist(p, places[p.id], data.sections);
        const rank = new Map([...new Set(ids)].map((id, i) => [id, i]));
        const known = data.playlists.map((p, i) => ({ p, i }));
        known.sort((a, b) => (rank.has(a.p.id) ? rank.get(a.p.id) : ids.length) - (rank.has(b.p.id) ? rank.get(b.p.id) : ids.length) || a.i - b.i);
        data.playlists = known.map((x) => x.p);
        return data.playlists.map((p) => p.id);
      });
      res.json({ ids: order });
    }),
  );

  app.patch(
    '/api/playlists/:id',
    wrap(async (req, res) => {
      let loose = [];
      const playlist = await req.store.update((data) => {
        const p = findPlaylist(data, req.params.id);
        if (req.body.name !== undefined) {
          const name = cleanTitle(req.body.name);
          if (!name) throw new HttpError(400, 'The playlist name cannot be empty.');
          p.name = name;
        }
        if (req.body.shared !== undefined) {
          if (req.user.role !== 'admin') throw new HttpError(403, 'Only the parent (Admin) can choose who sees a playlist.');
          p.shared = Boolean(req.body.shared);
        }
        if (req.body.sectionId !== undefined && (req.body.sectionId || '') !== (p.sectionId || '')) {
          placePlaylist(p, req.body.sectionId && findSection(data, req.body.sectionId).id, data.sections || []);
          data.playlists = [...data.playlists.filter((x) => x !== p), p]; // it goes to the end of its new section
        }
        if (req.body.videoIds !== undefined) {
          const ids = req.body.videoIds;
          if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) {
            throw new HttpError(400, 'videoIds must be a list of video ids.');
          }
          const known = new Set(data.videos.map((v) => v.id));
          const unknown = ids.find((x) => !known.has(x));
          if (unknown) throw new HttpError(400, 'One of those videos is no longer in your library. Reload and try again.');
          const before = p.videoIds;
          p.videoIds = [...new Set(ids)];
          loose = dropLoose(data, before);
        }
        return p;
      });
      await forgetFiles(loose);
      res.json({ playlist });
    }),
  );

  app.post(
    '/api/playlists/:id/videos',
    wrap(async (req, res) => {
      const ids = Array.isArray(req.body?.videoIds) ? req.body.videoIds : [req.body?.videoId];
      const result = await req.store.update((data) => {
        const p = findPlaylist(data, req.params.id);
        let added = 0;
        for (const id of ids) {
          adoptShared(req, data, id);
          if (!p.videoIds.includes(id)) {
            p.videoIds.push(id);
            added += 1;
          }
        }
        return { playlist: p, added };
      });
      res.json(result);
    }),
  );

  app.delete(
    '/api/playlists/:id/videos/:videoId',
    wrap(async (req, res) => {
      let loose = [];
      const playlist = await req.store.update((data) => {
        const p = findPlaylist(data, req.params.id);
        p.videoIds = p.videoIds.filter((id) => id !== req.params.videoId);
        // Remember the skip, so a later "Check YouTube for new videos" doesn't add it back.
        const v = data.videos.find((x) => x.id === req.params.videoId);
        if (p.youtubeListId && v?.youtubeId && !p.skipped.includes(v.youtubeId)) p.skipped.push(v.youtubeId);
        loose = dropLoose(data, [req.params.videoId]);
        return p;
      });
      await forgetFiles(loose);
      res.json({ playlist });
    }),
  );

  app.delete(
    '/api/playlists/:id',
    wrap(async (req, res) => {
      const loose = await req.store.update((data) => {
        const gone = findPlaylist(data, req.params.id);
        data.playlists = data.playlists.filter((p) => p.id !== gone.id);
        return dropLoose(data, gone.videoIds);
      });
      await forgetFiles(loose);
      res.json({ ok: true });
    }),
  );

  // ---------- YouTube playlist import ----------
  // The browser reads the playlist's video IDs with YouTube's own embedded
  // player (no API key needed). The server then looks up titles and saves.
  app.post(
    '/api/youtube/playlist-url',
    wrap(async (req, res) => {
      const parsed = parseYouTubePlaylistUrl(req.body?.url);
      if (!parsed) throw new HttpError(400, 'That is not a YouTube playlist link. It should contain "list=…".');
      if (parsed.error) throw new HttpError(400, parsed.error);
      const title = verifyLinks ? await youTubePlaylistTitle(parsed.listId, fetcher) : null;
      res.json({ listId: parsed.listId, title });
    }),
  );

  app.post(
    '/api/youtube/lookup',
    wrap(async (req, res) => {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x) => /^[A-Za-z0-9_-]{11}$/.test(x)).slice(0, 500) : [];
      const results = new Array(ids.length);
      let next = 0;
      const worker = async () => {
        while (next < ids.length) {
          const i = next++;
          const id = ids[i];
          const check = verifyLinks ? await checkYouTube(id, fetcher) : { ok: null };
          results[i] = {
            youtubeId: id,
            title: check.ok ? check.title : null,
            author: check.ok ? check.author : null,
            error: check.ok === false ? check.error : null,
          };
        }
      };
      await Promise.all(Array.from({ length: Math.min(6, ids.length) }, worker));
      res.json({ videos: results });
    }),
  );

  app.post(
    '/api/playlists/import-youtube',
    wrap(async (req, res) => {
      const { listId, playlistId } = req.body || {};
      if (typeof listId !== 'string' || !/^[A-Za-z0-9_-]{10,64}$/.test(listId)) {
        throw new HttpError(400, 'Missing or invalid YouTube playlist ID.');
      }
      const include = (Array.isArray(req.body.include) ? req.body.include : []).filter(
        (x) => x && /^[A-Za-z0-9_-]{11}$/.test(x.youtubeId),
      );
      const skip = (Array.isArray(req.body.skip) ? req.body.skip : []).filter((x) => /^[A-Za-z0-9_-]{11}$/.test(x));
      const language = cleanLang(req.body.language);
      const result = await req.store.update((data) => {
        let p;
        if (playlistId) {
          p = findPlaylist(data, playlistId);
        } else {
          p = {
            id: newId(),
            name: cleanTitle(req.body.name) || 'YouTube playlist',
            videoIds: [],
            skipped: [],
            createdAt: new Date().toISOString(),
          };
          data.playlists.push(p);
        }
        p.youtubeListId = listId;
        p.skipped = [...new Set([...(p.skipped || []), ...skip])].filter((id) => !include.some((x) => x.youtubeId === id));
        p.syncedAt = new Date().toISOString();
        let added = 0;
        const newVideos = [];
        for (const item of include) {
          let v = data.videos.find((x) => x.source === 'youtube' && x.youtubeId === item.youtubeId);
          if (!v) {
            v = {
              id: newId(),
              source: 'youtube',
              youtubeId: item.youtubeId,
              start: 0,
              url: `https://www.youtube.com/watch?v=${item.youtubeId}`,
              title: cleanTitle(item.title) || `YouTube video ${item.youtubeId}`,
              author: cleanTitle(item.author),
              language: language || '',
              thumbnail: youTubeThumbnail(item.youtubeId),
              notes: [],
              subtitles: [],
              loops: [],
              addedAt: new Date().toISOString(),
            };
            newVideos.push(v);
          }
          if (!p.videoIds.includes(v.id)) {
            p.videoIds.push(v.id);
            added += 1;
          }
        }
        data.videos.unshift(...newVideos);
        return { playlist: p, added, created: newVideos.length };
      });
      if (result.added) await family.notify(req.user, 'playlist', `imported ${result.added} video(s) from YouTube into “${result.playlist.name}”`, { playlistId: result.playlist.id });
      res.json(result);
    }),
  );

  // ---------- errors ----------
  app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown API route.' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.status === 404 && req.path.startsWith('/media/')) {
      return res.status(404).send('File not found. It may have been deleted from the data folder.');
    }
    if (err instanceof AccountError || err instanceof OneDriveError) return res.status(err.status).json({ error: err.message });
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server. Check the terminal for details.' : err.message });
  });

  // ---------- Telegram import ----------
  bots.prepare(['admin', ...accounts.children.map((u) => u.id)]);
  const telegram = bots.importers.get('admin') || null; // the parent's bot (tests use it)

  return { app, store, autoLoops, accounts, family, tracker, fun, extension, explanations, onedrive, bots, setupCode, dataDir, maxUploadMb, telegram, telegramSettings };
}

/** IPv4 addresses of this computer on the local network (Wi-Fi / Ethernet). */
function networkAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

function pinPage(message = '') {
  const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Owntube</title><link rel="icon" href="/favicon.svg">
<style>body{font-family:system-ui,sans-serif;background:#0f1115;color:#eef0f4;display:grid;place-items:center;min-height:100vh;margin:0}
form{background:#181b22;border:1px solid #2e3340;border-radius:16px;padding:24px;width:min(340px,90vw);display:grid;gap:12px}
input,button{font:inherit;padding:10px 12px;border-radius:10px;border:1px solid #2e3340}input{background:#0f1115;color:inherit;font-size:1.3rem;letter-spacing:.2em;text-align:center}
button{background:#ff4d5a;border-color:#ff4d5a;color:#fff;font-weight:600}p{margin:0;color:#9aa3b2}.err{color:#ff6b6b}</style></head>
<body><form method="post" action="/pin"><h1 style="margin:0;font-size:1.3rem">Owntube</h1><p>Enter the PIN set on the computer that runs Owntube.</p>
${message ? `<p class="err">${esc(message)}</p>` : ''}<input name="pin" type="password" inputmode="numeric" autocomplete="current-password" autofocus required aria-label="PIN">
<button type="submit">Open</button></form></body></html>`;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number.parseInt(process.env.PORT, 10) || 3000;
  const lan = process.argv.includes('--lan');
  const host = lan ? '0.0.0.0' : process.env.HOST || '127.0.0.1';
  const shared = host !== '127.0.0.1' && host !== 'localhost' && host !== '::1';
  // In Docker the container's own addresses mean nothing to you, so show
  // OWNTUBE_URLS (if set) or a hint instead.
  const docker = process.env.OWNTUBE_DOCKER === '1';
  const customUrls = String(process.env.OWNTUBE_URLS || '')
    .split(',')
    .map((u) => u.trim())
    .filter((u) => /^https?:\/\/\S+$/i.test(u));
  const lanUrls = !shared
    ? []
    : customUrls.length
      ? customUrls
      : docker
        ? ['http://<address of this device>:<port in docker-compose.yml, 3010 by default>']
        : networkAddresses().map((ip) => `http://${ip}:${port}`);
  if (shared && /^change-?me/i.test(process.env.ACCESS_PIN || '')) {
    console.error('ACCESS_PIN is still the example value. Choose your own PIN in the .env file, then start Owntube again.');
    process.exit(1);
  }
  const { app, dataDir, maxUploadMb, bots, telegramSettings, accounts, setupCode } = await createApp({ lanUrls, startTelegram: true });
  const server = app.listen(port, host, (err) => {
    if (err) return; // reported by the 'error' handler below
    console.log(docker ? 'Owntube is running in Docker.' : `Owntube is running at http://localhost:${port}`);
    console.log(`Data folder: ${dataDir}  (upload limit ${maxUploadMb} MB)`);
    if (!accounts.hasAdmin()) {
      console.log('');
      console.log('First run: open Owntube in your browser and create the Admin (parent) account.');
      console.log(`If you set it up from another device (phone, or a server you reach over the internet), enter this setup code: ${setupCode}`);
    }
    if (shared) {
      console.log('');
      console.log('Phone / iPad access is ON. On a device connected to the same Wi-Fi, open:');
      for (const url of lanUrls) console.log(`  ${url}`);
      if (process.env.ACCESS_PIN) {
        console.log('Other devices must enter your ACCESS_PIN once.');
      } else {
        console.warn('Warning: there is no ACCESS_PIN, so anyone on this network can open Owntube and change your library.');
        console.warn('Set one first, for example in PowerShell:  $env:ACCESS_PIN="4821"; npm.cmd run start:lan');
      }
      console.log('Only do this on your own home network. Stop with Ctrl+C.');
    }
    if (telegramSettings.error) console.warn(`Telegram import is off: ${telegramSettings.error}`);
    bots.startAll();
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${port} is already in use by another program. Start Owntube on another port, for example:`);
      console.error('  PowerShell:    $env:PORT=3010; npm.cmd start');
      console.error('  macOS/Linux:   PORT=3010 npm start');
    } else {
      console.error(err.message);
    }
    process.exit(1);
  });
}
