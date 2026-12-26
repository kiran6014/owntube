// Pictures, PDFs and audio files in playlists.
//
// They are kept with the videos of a library (so playlists, notes, loops,
// sharing and the export work the same) but carry `kind`: 'image', 'pdf' or
// 'audio'. Anything with a kind lives in playlists only: it is not shown in the
// Library, is not a task, and its time doesn't count as practice or fun time.
//
// Uploaded files are stored in FILES_DIR (data/files unless set), apart from the
// uploaded videos, so that backups can leave them out. The list of files, with
// their stored names, is part of library.json and of the export.

import path from 'node:path';
import fsp from 'node:fs/promises';

export const KINDS = ['image', 'pdf', 'audio'];
export const MAX_FILE_MB = 50;
export const MAX_ABOUT = 2000;

const starts = (...bytes) => (b) => bytes.every((x, i) => b[i] === x);
const text = (at, s) => (b) => b.toString('latin1', at, at + s.length) === s;
const any = (...tests) => (b) => tests.some((t) => t(b));
const all = (...tests) => (b) => tests.every((t) => t(b));
const id3 = text(0, 'ID3');
const mpegFrame = (b) => b[0] === 0xff && (b[1] & 0xe0) === 0xe0;

/** By file ending: what it is, the type it is served as, and how its first bytes must look. */
export const FILE_TYPES = {
  '.jpg': { kind: 'image', mime: 'image/jpeg', looksRight: starts(0xff, 0xd8, 0xff) },
  '.jpeg': { kind: 'image', mime: 'image/jpeg', looksRight: starts(0xff, 0xd8, 0xff) },
  '.png': { kind: 'image', mime: 'image/png', looksRight: starts(0x89, 0x50, 0x4e, 0x47) },
  '.gif': { kind: 'image', mime: 'image/gif', looksRight: text(0, 'GIF8') },
  '.webp': { kind: 'image', mime: 'image/webp', looksRight: all(text(0, 'RIFF'), text(8, 'WEBP')) },
  '.pdf': { kind: 'pdf', mime: 'application/pdf', looksRight: (b) => b.toString('latin1', 0, 1024).includes('%PDF-') },
  '.mp3': { kind: 'audio', mime: 'audio/mpeg', looksRight: any(id3, mpegFrame) },
  '.m4a': { kind: 'audio', mime: 'audio/mp4', looksRight: text(4, 'ftyp') },
  '.aac': { kind: 'audio', mime: 'audio/aac', looksRight: any(id3, mpegFrame) },
  '.wav': { kind: 'audio', mime: 'audio/wav', looksRight: all(text(0, 'RIFF'), text(8, 'WAVE')) },
  '.ogg': { kind: 'audio', mime: 'audio/ogg', looksRight: text(0, 'OggS') },
  '.oga': { kind: 'audio', mime: 'audio/ogg', looksRight: text(0, 'OggS') },
  '.opus': { kind: 'audio', mime: 'audio/ogg', looksRight: text(0, 'OggS') },
  '.flac': { kind: 'audio', mime: 'audio/flac', looksRight: any(id3, text(0, 'fLaC')) },
};

export const extOf = (name) => path.extname(String(name || '')).toLowerCase();
export const typeOf = (name) => FILE_TYPES[extOf(name)] || null;
/** "Leçon 3.pdf" → "Leçon 3" (only endings we know, so "Unit 2.1" stays whole). */
export const withoutExt = (name) => (typeOf(name) ? String(name).slice(0, -extOf(name).length) : String(name));

/** Why this file name can't be added, or null. */
export function refusal(name) {
  if (typeOf(name)) return null;
  const ext = extOf(name);
  if (ext === '.heic' || ext === '.heif') return `"${name}" is an iPhone HEIC photo, which most browsers can't show. Save or export it as JPG and add that.`;
  return `"${name}" is not a supported file. Use a picture (.jpg, .png, .gif, .webp), a .pdf, or audio (.mp3, .m4a, .aac, .wav, .ogg, .opus, .flac). Videos are added with "New video".`;
}

/** True when the stored file really is what its name says. */
export async function looksRight(file, name) {
  const type = typeOf(name);
  if (!type) return false;
  const fh = await fsp.open(file);
  try {
    const { buffer, bytesRead } = await fh.read(Buffer.alloc(1100), 0, 1100, 0);
    return bytesRead > 11 && type.looksRight(buffer.subarray(0, bytesRead));
  } finally {
    await fh.close();
  }
}

/**
 * Takes files out of a library that were just removed from a playlist and are in
 * none any more: nothing else shows them. Returns what was taken out.
 */
export function dropLoose(data, ids) {
  const kept = new Set(data.playlists.flatMap((p) => p.videoIds));
  const gone = new Set(ids.filter((id) => !kept.has(id)));
  const out = data.videos.filter((v) => v.kind && gone.has(v.id));
  if (out.length) data.videos = data.videos.filter((v) => !out.includes(v));
  return out;
}
