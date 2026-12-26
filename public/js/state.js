// In-memory copy of the library. The server (data/library.json) is the source of truth.
import { api, viewingAs, setViewingAs } from './api.js';

const listeners = new Set();

export const state = {
  videos: [],
  files: [], // pictures, PDFs and audio (`kind`): in playlists only, never in the Library
  playlists: [],
  // Playlists other family members shared with you (read-only), and their videos.
  sharedPlaylists: [],
  sharedVideos: [],
  me: null, // the logged-in account
  actor: null, // whose library is shown (the Admin can view a child's)
  maxUploadMb: 4096,
  loaded: false,
};

export function videoById(id) {
  const mine = (v) => v.id === id;
  return state.videos.find(mine) || state.files.find(mine) || state.sharedVideos.find((v) => v.id === id);
}
export function playlistById(id) {
  return state.playlists.find((p) => p.id === id) || state.sharedPlaylists.find((p) => p.id === id);
}
export const isAdmin = () => state.me?.role === 'admin';
export const isChild = () => state.me?.role === 'child';
/** True when the Admin is looking at a child's library. */
export const viewingChild = () => Boolean(state.me && state.actor && state.me.id !== state.actor.id);
/** Is this page switched on for the logged-in account? (Admin: always.) */
export const canSee = (page) => isAdmin() || (state.me?.pages || []).includes(page);
export function languages() {
  return [...new Set(state.videos.map((v) => v.language).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export async function refresh() {
  let data;
  try {
    data = await api.library();
  } catch (err) {
    // The child this tab was viewing is gone: go back to your own library.
    if (!viewingAs()) throw err;
    setViewingAs('');
    data = await api.library();
  }
  state.videos = data.videos.filter((v) => !v.kind);
  state.files = data.videos.filter((v) => v.kind);
  state.playlists = data.playlists;
  state.me = data.me;
  state.actor = data.actor;
  state.children = data.children || [];
  state.unread = data.unread || 0;
  state.pageNames = data.pageNames || {};
  const shared = data.shared || [];
  state.sharedPlaylists = shared.map((s) => ({ ...s.playlist, readonly: true, owner: s.owner }));
  const seen = new Set(data.videos.map((v) => v.id));
  state.sharedVideos = [];
  for (const s of shared) {
    for (const v of s.videos) {
      if (seen.has(v.id)) continue;
      seen.add(v.id);
      state.sharedVideos.push({ ...v, notes: [], loops: [], sharedBy: s.owner });
    }
  }
  state.maxUploadMb = data.maxUploadMb;
  state.maxFileMb = data.maxFileMb || 50;
  state.lanUrls = data.lanUrls || [];
  state.pinRequired = Boolean(data.pinRequired);
  state.telegram = data.telegram || { enabled: false };
  state.settings = data.settings || state.settings || null; // personal settings (js/settings.js)
  state.rev = data.rev;
  state.loaded = true;
  for (const fn of listeners) fn();
}

// Videos can arrive from elsewhere (Telegram, another device). Check now and
// then, and when you come back to the tab, and reload the library if it
// changed. Skipped while you are typing, so nothing you type is lost.
export function watchForChanges(everyMs = 20_000) {
  const check = async () => {
    if (document.hidden || !state.loaded) return;
    const el = document.activeElement;
    if (el && (el.matches('input, textarea, select, [contenteditable]') || el.closest('dialog[open]'))) return;
    try {
      const { rev } = await api.libraryRev();
      if (rev !== state.rev) await refresh();
    } catch {
      /* server stopped; the next action shows the error */
    }
  };
  setInterval(check, everyMs);
  document.addEventListener('visibilitychange', check);
}

export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
