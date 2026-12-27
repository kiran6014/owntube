// A tiny JSON-file store for the library and playlists.
// Writes go to a temp file first and are then renamed over the real file, so
// a crash mid-write never leaves a half-written library.json behind. A backup
// of the previous version is kept as library.json.bak.

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { cleanSections, placePlaylist } from './sections.js';

const EMPTY = () => ({ version: 1, videos: [], playlists: [], sections: [], texts: [], results: [] });

export function newId() {
  return crypto.randomBytes(8).toString('hex');
}

// Goes up on every save of any store, so pages can notice changes made elsewhere.
let globalRev = 0;
export const currentRev = () => globalRev;

export class Store {
  /**
   * @param {string} file
   * @param {() => object} [empty]          new, empty contents (default: a library)
   * @param {(raw: object) => object} [fix] cleans what was read from disk (default: a library)
   */
  constructor(file, empty = EMPTY, fix = normalize) {
    this.file = file;
    this.empty = empty;
    this.fix = fix;
    this.data = null;
    this.queue = Promise.resolve();
    this.rev = 0; // goes up on every save, so pages can notice changes
  }

  async load() {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    try {
      const raw = await fs.readFile(this.file, 'utf8');
      this.data = this.fix(JSON.parse(raw));
    } catch (err) {
      if (err.code === 'ENOENT') {
        this.data = this.empty();
        await this.save();
      } else {
        // Don't silently replace a library we can't read.
        throw new Error(
          `Could not read ${this.file}: ${err.message}. Fix or remove the file (a backup may exist at ${this.file}.bak).`,
        );
      }
    }
    return this;
  }

  /** Run a change against the data and save it. Changes are applied one at a time. */
  update(fn) {
    const run = this.queue.then(async () => {
      const result = await fn(this.data);
      await this.save();
      return result;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  async save() {
    this.rev += 1;
    globalRev += 1;
    const tmp = `${this.file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(this.data, null, 2));
    try {
      await fs.copyFile(this.file, `${this.file}.bak`);
    } catch {
      // first save: nothing to back up
    }
    await fs.rename(tmp, this.file);
  }
}

export function normalize(data) {
  const out = EMPTY();
  if (data && Array.isArray(data.videos)) {
    out.videos = data.videos.map((v) => ({ notes: [], subtitles: [], loops: [], language: '', ...v }));
  }
  if (data) out.sections = cleanSections(data.sections);
  if (data && Array.isArray(data.playlists)) {
    const ids = new Set(out.videos.map((v) => v.id));
    out.playlists = data.playlists.map((p) =>
      placePlaylist({ ...p, videoIds: (p.videoIds || []).filter((id) => ids.has(id)), skipped: Array.isArray(p.skipped) ? p.skipped : [] }, p.sectionId, out.sections),
    );
  }
  // Reading texts and practice results (quiz and dictation scores).
  if (data && Array.isArray(data.texts)) out.texts = data.texts.map((t) => ({ words: [], level: '', sourceUrl: '', ...t }));
  if (data && Array.isArray(data.results)) out.results = data.results;
  // Personal settings (lib/settings.js checks them when they are read).
  if (data && data.settings && typeof data.settings === 'object') out.settings = data.settings;
  return out;
}
