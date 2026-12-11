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
  addYouTube: (body) => request('POST', '/api/videos/youtube', body),
  addDrive: (body) => request('POST', '/api/videos/drive', body),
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
