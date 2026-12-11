// In-memory copy of the library. The server (data/library.json) is the source of truth.
import { api } from './api.js';

const listeners = new Set();

export const state = {
  videos: [],
  playlists: [],
  maxUploadMb: 4096,
  loaded: false,
};

export function videoById(id) {
  return state.videos.find((v) => v.id === id);
}
export function playlistById(id) {
  return state.playlists.find((p) => p.id === id);
}
export function languages() {
  return [...new Set(state.videos.map((v) => v.language).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export async function refresh() {
  const data = await api.library();
  state.videos = data.videos;
  state.playlists = data.playlists;
  state.maxUploadMb = data.maxUploadMb;
  state.lanUrls = data.lanUrls || [];
  state.pinRequired = Boolean(data.pinRequired);
  state.telegram = data.telegram || { enabled: false };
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
