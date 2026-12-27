// Sections group a person's playlists in the menu, like the sections of a
// notebook: French -> "French playlist 1", "French playlist 2". A library keeps
// them in `sections` ([{ id, name }], in the order shown); a playlist names its
// section in `sectionId`. Playlists without one are shown first, on their own.

export const MAX_SECTIONS = 100;
export const MAX_SECTION_NAME = 60;
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export const cleanSectionName = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_SECTION_NAME) : '');
export const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

/** Sections from disk or an export file: valid ones only, each id once. */
export function cleanSections(list) {
  const seen = new Set();
  const out = [];
  for (const s of Array.isArray(list) ? list : []) {
    const name = cleanSectionName(s?.name);
    if (!name || !SAFE_ID.test(s.id || '') || seen.has(s.id) || out.length >= MAX_SECTIONS) continue;
    seen.add(s.id);
    out.push({ id: s.id, name });
  }
  return out;
}

/** Puts a playlist in a section, or in none when the id is empty or unknown. */
export function placePlaylist(playlist, sectionId, sections) {
  if (sectionId && sections.some((s) => s.id === sectionId)) playlist.sectionId = sectionId;
  else delete playlist.sectionId;
  return playlist;
}

/** The playlists as the menu shows them: without a section first, then section by section. */
export function inSectionOrder(data) {
  const rank = new Map((data.sections || []).map((s, i) => [s.id, i]));
  return data.playlists
    .map((p, i) => ({ p, i, r: rank.get(p.sectionId) ?? -1 }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.p);
}
