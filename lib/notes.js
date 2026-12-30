// The parts of a video note besides its time and text, cleaned (for new notes and
// for export files).
//   line: { fr, en, loopId } the subtitle at that moment
//   picture: { id, path } where its picture is in the parent's OneDrive (lib/onedrive.js)
import { ITEM_ID } from './onedrive.js';

const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function cleanLine(l) {
  const fr = text(l?.fr, 500);
  const en = text(l?.en, 500);
  if (!fr && !en) return null;
  return { fr, en, loopId: typeof l.loopId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(l.loopId) ? l.loopId : '' };
}

export function cleanPicture(p) {
  if (typeof p?.id !== 'string' || !ITEM_ID.test(p.id)) return null;
  return { id: p.id, path: text(p.path, 1000) };
}
