// Owntube: a private, local video library.
// Runs only on this computer by default (127.0.0.1). No accounts, no analytics,
// no sharing. YouTube and Google Drive videos are embedded with their own
// players; uploaded files are kept on disk in DATA_DIR/uploads.

import express from 'express';
import multer from 'multer';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, newId } from './lib/store.js';
import {
  parseYouTubeUrl,
  parseDriveUrl,
  parseYouTubePlaylistUrl,
  youTubePlaylistTitle,
  checkYouTube,
  checkDrive,
  youTubeThumbnail,
  driveThumbnail,
} from './lib/sources.js';
import { toWebVtt } from './lib/subtitles.js';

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

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const cleanTitle = (t) => (typeof t === 'string' ? t.trim().slice(0, MAX_TITLE) : '');
const cleanLang = (l) => (typeof l === 'string' ? l.trim().slice(0, 40) : '');

export async function createApp(options = {}) {
  const dataDir = path.resolve(options.dataDir || process.env.DATA_DIR || path.join(ROOT, 'data'));
  const maxUploadMb = Number(options.maxUploadMb || process.env.MAX_UPLOAD_MB || 4096);
  const fetcher = options.fetcher; // injectable for tests
  const verifyLinks = options.verifyLinks ?? process.env.VERIFY_LINKS !== 'false';

  const dirs = {
    uploads: path.join(dataDir, 'uploads'),
    thumbs: path.join(dataDir, 'thumbnails'),
    subs: path.join(dataDir, 'subtitles'),
  };
  for (const d of Object.values(dirs)) await fsp.mkdir(d, { recursive: true });
  const store = await new Store(path.join(dataDir, 'library.json')).load();

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    // YouTube's embedded player needs the page origin as referrer.
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.set('X-Frame-Options', 'DENY');
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  // ---------- static files ----------
  app.use(express.static(path.join(ROOT, 'public')));
  app.get('/vendor/sortable.min.js', (req, res) =>
    res.sendFile(path.join(ROOT, 'node_modules/sortablejs/Sortable.min.js')),
  );
  // Video files are streamed with HTTP range support (seeking works).
  app.use('/media/uploads', express.static(dirs.uploads, { fallthrough: false, index: false }));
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
  const removeFile = async (dir, name) => {
    if (!name) return;
    try {
      await fsp.unlink(path.join(dir, path.basename(name)));
    } catch {
      /* already gone */
    }
  };
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  // ---------- library ----------
  app.get('/api/library', (req, res) => {
    res.json({ ...store.data, maxUploadMb });
  });

  app.post(
    '/api/videos/youtube',
    wrap(async (req, res) => {
      const parsed = parseYouTubeUrl(req.body?.url);
      if (!parsed) {
        throw new HttpError(
          400,
          'That is not a YouTube video link. Paste a link like https://www.youtube.com/watch?v=… or https://youtu.be/… (playlist and channel links are not supported).',
        );
      }
      let warning = null;
      let title = cleanTitle(req.body.title);
      let author = '';
      if (verifyLinks) {
        const check = await checkYouTube(parsed.id, fetcher);
        if (check.ok === false) throw new HttpError(422, check.error);
        if (check.ok) {
          title = title || cleanTitle(check.title);
          author = check.author || '';
        } else warning = check.warning;
      }
      const video = await store.update((data) => {
        const v = {
          id: newId(),
          source: 'youtube',
          youtubeId: parsed.id,
          start: parsed.start,
          url: `https://www.youtube.com/watch?v=${parsed.id}`,
          title: title || `YouTube video ${parsed.id}`,
          author,
          language: cleanLang(req.body.language),
          thumbnail: youTubeThumbnail(parsed.id),
          notes: [],
          subtitles: [],
          addedAt: new Date().toISOString(),
        };
        data.videos.unshift(v);
        return v;
      });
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
      const video = await store.update((data) => {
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
          addedAt: new Date().toISOString(),
        };
        data.videos.unshift(v);
        return v;
      });
      res.status(201).json({ video, warning });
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
        const video = await store.update((data) => {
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

  app.patch(
    '/api/videos/:id',
    wrap(async (req, res) => {
      const video = await store.update((data) => {
        const v = findVideo(data, req.params.id);
        if (req.body.title !== undefined) {
          const t = cleanTitle(req.body.title);
          if (!t) throw new HttpError(400, 'The title cannot be empty.');
          v.title = t;
        }
        if (req.body.language !== undefined) v.language = cleanLang(req.body.language);
        return v;
      });
      res.json({ video });
    }),
  );

  app.delete(
    '/api/videos/:id',
    wrap(async (req, res) => {
      const removed = await store.update((data) => {
        const v = findVideo(data, req.params.id);
        data.videos = data.videos.filter((x) => x.id !== v.id);
        for (const p of data.playlists) p.videoIds = p.videoIds.filter((id) => id !== v.id);
        return v;
      });
      if (removed.source === 'upload') await removeFile(dirs.uploads, removed.file?.storedName);
      if (removed.thumbnail?.startsWith('/media/thumbnails/')) await removeFile(dirs.thumbs, removed.thumbnail);
      for (const s of removed.subtitles || []) await removeFile(dirs.subs, s.storedName);
      res.json({ ok: true });
    }),
  );

  // ---------- notes (timestamped, per video) ----------
  app.post(
    '/api/videos/:id/notes',
    wrap(async (req, res) => {
      const text = typeof req.body.text === 'string' ? req.body.text.trim().slice(0, MAX_NOTE) : '';
      if (!text) throw new HttpError(400, 'Write something before saving the note.');
      const t = Number(req.body.time);
      const note = await store.update((data) => {
        const v = findVideo(data, req.params.id);
        const n = { id: newId(), time: Number.isFinite(t) && t >= 0 ? Math.round(t * 10) / 10 : null, text, createdAt: new Date().toISOString() };
        v.notes.push(n);
        v.notes.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
        return n;
      });
      res.status(201).json({ note });
    }),
  );

  app.delete(
    '/api/videos/:id/notes/:noteId',
    wrap(async (req, res) => {
      await store.update((data) => {
        const v = findVideo(data, req.params.id);
        v.notes = v.notes.filter((n) => n.id !== req.params.noteId);
      });
      res.json({ ok: true });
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
        const sub = await store.update(async (data) => {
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
      const removed = await store.update((data) => {
        const v = findVideo(data, req.params.id);
        const s = v.subtitles.find((x) => x.id === req.params.subId);
        v.subtitles = v.subtitles.filter((x) => x.id !== req.params.subId);
        return s;
      });
      if (removed) await removeFile(dirs.subs, removed.storedName);
      res.json({ ok: true });
    }),
  );

  // ---------- playlists ----------
  app.post(
    '/api/playlists',
    wrap(async (req, res) => {
      const name = cleanTitle(req.body?.name);
      if (!name) throw new HttpError(400, 'Give the playlist a name.');
      const playlist = await store.update((data) => {
        const p = { id: newId(), name, videoIds: [], skipped: [], createdAt: new Date().toISOString() };
        data.playlists.push(p);
        return p;
      });
      res.status(201).json({ playlist });
    }),
  );

  app.patch(
    '/api/playlists/:id',
    wrap(async (req, res) => {
      const playlist = await store.update((data) => {
        const p = findPlaylist(data, req.params.id);
        if (req.body.name !== undefined) {
          const name = cleanTitle(req.body.name);
          if (!name) throw new HttpError(400, 'The playlist name cannot be empty.');
          p.name = name;
        }
        if (req.body.videoIds !== undefined) {
          const ids = req.body.videoIds;
          if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) {
            throw new HttpError(400, 'videoIds must be a list of video ids.');
          }
          const known = new Set(data.videos.map((v) => v.id));
          const unknown = ids.find((x) => !known.has(x));
          if (unknown) throw new HttpError(400, 'One of those videos is no longer in your library. Reload and try again.');
          p.videoIds = [...new Set(ids)];
        }
        return p;
      });
      res.json({ playlist });
    }),
  );

  app.post(
    '/api/playlists/:id/videos',
    wrap(async (req, res) => {
      const ids = Array.isArray(req.body?.videoIds) ? req.body.videoIds : [req.body?.videoId];
      const result = await store.update((data) => {
        const p = findPlaylist(data, req.params.id);
        let added = 0;
        for (const id of ids) {
          findVideo(data, id);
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
      const playlist = await store.update((data) => {
        const p = findPlaylist(data, req.params.id);
        p.videoIds = p.videoIds.filter((id) => id !== req.params.videoId);
        // Remember the skip, so a later "Check YouTube for new videos" doesn't add it back.
        const v = data.videos.find((x) => x.id === req.params.videoId);
        if (p.youtubeListId && v?.youtubeId && !p.skipped.includes(v.youtubeId)) p.skipped.push(v.youtubeId);
        return p;
      });
      res.json({ playlist });
    }),
  );

  app.delete(
    '/api/playlists/:id',
    wrap(async (req, res) => {
      await store.update((data) => {
        findPlaylist(data, req.params.id);
        data.playlists = data.playlists.filter((p) => p.id !== req.params.id);
      });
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
      const result = await store.update((data) => {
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
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server. Check the terminal for details.' : err.message });
  });

  return { app, store, dataDir, maxUploadMb };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number.parseInt(process.env.PORT, 10) || 3000;
  const host = process.env.HOST || '127.0.0.1';
  const { app, dataDir, maxUploadMb } = await createApp();
  const server = app.listen(port, host, (err) => {
    if (err) return; // reported by the 'error' handler below
    console.log(`Owntube is running at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
    console.log(`Data folder: ${dataDir}  (upload limit ${maxUploadMb} MB)`);
    if (host !== '127.0.0.1' && host !== 'localhost') {
      console.warn('Warning: HOST is not 127.0.0.1, so other devices on your network can open this app. It has no login.');
    }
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
