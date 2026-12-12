// Small wrapper around the local server's JSON API.

async function request(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Could not reach the Owntube server. Is it still running in your terminal?');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON */
  }
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status}).`);
  return data;
}

export const api = {
  library: () => request('GET', '/api/library'),
  libraryRev: () => request('GET', '/api/library/rev'),
  addYouTube: (body) => request('POST', '/api/videos/youtube', body),
  addDrive: (body) => request('POST', '/api/videos/drive', body),
  addFacebook: (body) => request('POST', '/api/videos/facebook', body),
  addLoop: (id, body) => request('POST', `/api/videos/${id}/loops`, body),
  updateLoop: (id, loopId, body) => request('PATCH', `/api/videos/${id}/loops/${loopId}`, body),
  deleteLoop: (id, loopId) => request('DELETE', `/api/videos/${id}/loops/${loopId}`),
  importData: (data, mode) => request('POST', `/api/import?mode=${mode}`, data),
  updateVideo: (id, body) => request('PATCH', `/api/videos/${id}`, body),
  deleteVideo: (id) => request('DELETE', `/api/videos/${id}`),
  addNote: (id, body) => request('POST', `/api/videos/${id}/notes`, body),
  deleteNote: (id, noteId) => request('DELETE', `/api/videos/${id}/notes/${noteId}`),
  deleteSubtitle: (id, subId) => request('DELETE', `/api/videos/${id}/subtitles/${subId}`),
  createPlaylist: (name) => request('POST', '/api/playlists', { name }),
  updatePlaylist: (id, body) => request('PATCH', `/api/playlists/${id}`, body),
  deletePlaylist: (id) => request('DELETE', `/api/playlists/${id}`),
  addToPlaylist: (id, videoIds) => request('POST', `/api/playlists/${id}/videos`, { videoIds }),
  removeFromPlaylist: (id, videoId) => request('DELETE', `/api/playlists/${id}/videos/${videoId}`),
  playlistUrl: (url) => request('POST', '/api/youtube/playlist-url', { url }),
  lookupYouTube: (ids) => request('POST', '/api/youtube/lookup', { ids }),
  reading: () => request('GET', '/api/reading'),
  readUrl: (url) => request('POST', '/api/reading/fetch', { url }),
  wikiSearch: (site, q) => request('GET', `/api/reading/wiki/${site}/search?q=${encodeURIComponent(q)}`),
  wikiPage: (site, title) => request('GET', `/api/reading/wiki/${site}/page?title=${encodeURIComponent(title)}`),
  wikiRandom: (site) => request('GET', `/api/reading/wiki/${site}/page?random=1`),
  lookupWord: (word) => request('GET', `/api/dictionary/${encodeURIComponent(word)}`),
  createText: (body) => request('POST', '/api/texts', body),
  updateText: (id, body) => request('PATCH', `/api/texts/${id}`, body),
  deleteText: (id) => request('DELETE', `/api/texts/${id}`),
  saveResult: (body) => request('POST', '/api/results', body),
  importYouTubePlaylist: (body) => request('POST', '/api/playlists/import-youtube', body),
};

/** Multipart upload with progress (fetch has no upload progress). */
export function uploadForm(url, formData, onProgress, onStart) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    onStart?.(xhr);
    xhr.open('POST', url);
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded, e.total);
    };
    xhr.onload = () => {
      const data = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data?.error || `Upload failed (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error('The upload was interrupted. Check that the server is still running and try again.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    xhr.send(formData);
  });
}
