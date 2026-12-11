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
  state.loaded = true;
  for (const fn of listeners) fn();
}

export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
