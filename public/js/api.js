// Small wrapper around the local server's JSON API.

// The Admin can open a child's library ("View as"). Kept per browser tab.
const AS_KEY = 'owntube:viewAs';
export function viewingAs() {
  try {
    return sessionStorage.getItem(AS_KEY) || '';
  } catch {
    return '';
  }
}
export function setViewingAs(userId) {
  try {
    if (userId) sessionStorage.setItem(AS_KEY, userId);
    else sessionStorage.removeItem(AS_KEY);
  } catch {
    /* private mode */
  }
}
function headers(extra = {}, as = viewingAs()) {
  return { ...(as ? { 'X-Owntube-As': as } : {}), ...extra };
}

function loggedOut() {
  location.href = '/login';
  return new Error('Please log in again.');
}

async function request(method, url, body, { self = false, as, keepalive = false } = {}) {
  let res;
  const type = body ? { 'Content-Type': 'application/json' } : {};
  try {
    res = await fetch(url, {
      method,
      headers: self ? type : headers(type, as),
      keepalive,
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
  if (res.status === 401 && data?.login) throw loggedOut();
  if (!res.ok) throw Object.assign(new Error(data?.error || `Request failed (${res.status}).`), { status: res.status });
  return data;
}

export const api = {
  library: () => request('GET', '/api/library'),
  libraryRev: () => request('GET', '/api/library/rev'),
  addYouTube: (body) => request('POST', '/api/videos/youtube', body),
  addDrive: (body) => request('POST', '/api/videos/drive', body),
  addDriveFile: (body) => request('POST', '/api/files/drive', body),
  addFacebook: (body) => request('POST', '/api/videos/facebook', body),
  addLoop: (id, body) => request('POST', `/api/videos/${id}/loops`, body),
  updateLoop: (id, loopId, body) => request('PATCH', `/api/videos/${id}/loops/${loopId}`, body),
  deleteLoop: (id, loopId) => request('DELETE', `/api/videos/${id}/loops/${loopId}`),
  deleteAutoLoops: (id) => request('DELETE', `/api/videos/${id}/loops?auto=1`),
  importData: (data, mode) => request('POST', `/api/import?mode=${mode}`, data),
  updateVideo: (id, body) => request('PATCH', `/api/videos/${id}`, body),
  setTextVerified: (id, on) => request('PATCH', `/api/videos/${id}`, { textVerified: on }),
  setTestEligible: (id, on) => request('PATCH', `/api/videos/${id}`, { testEligible: on }),
  setLoopsVerified: (id, on) => request('PATCH', `/api/videos/${id}`, { loopsVerified: on }),
  deleteVideo: (id) => request('DELETE', `/api/videos/${id}`),
  addNote: (id, body) => request('POST', `/api/videos/${id}/notes`, body),
  updateNote: (id, noteId, body) => request('PATCH', `/api/videos/${id}/notes/${noteId}`, body),
  deleteNote: (id, noteId) => request('DELETE', `/api/videos/${id}/notes/${noteId}`),
  deleteSubtitle: (id, subId) => request('DELETE', `/api/videos/${id}/subtitles/${subId}`),
  createPlaylist: (name, sectionId) => request('POST', '/api/playlists', { name, ...(sectionId ? { sectionId } : {}) }),
  /** The order of the playlists, and which section each is in: { playlist id: section id or '' }. */
  arrangePlaylists: (ids, sections) => request('PUT', '/api/playlists/order', { ids, sections }),
  createSection: (name) => request('POST', '/api/playlists/sections', { name }),
  renameSection: (id, name) => request('PATCH', `/api/playlists/sections/${id}`, { name }),
  deleteSection: (id) => request('DELETE', `/api/playlists/sections/${id}`),
  reorderSections: (ids) => request('PUT', '/api/playlists/sections/order', { ids }),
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
  testResults: () => request('GET', '/api/test-results'),
  saveTestResult: (body) => request('POST', '/api/test-results', body),
  importYouTubePlaylist: (body) => request('POST', '/api/playlists/import-youtube', body),
  // accounts (always your own, never the library you're viewing)
  changePassword: (current, password) => request('POST', '/api/me/password', { current, password }, { self: true }),
  family: () => request('GET', '/api/admin/family', null, { self: true }),
  addChild: (body) => request('POST', '/api/admin/users', body, { self: true }),
  updateUser: (id, body) => request('PATCH', `/api/admin/users/${id}`, body, { self: true }),
  markRead: (ids) => request('POST', '/api/admin/notifications/read', ids ? { ids } : {}, { self: true }),
  // watch tracking and assignments
  feed: (days, unread) => request('GET', `/api/admin/feed${days === undefined ? '' : `?days=${days}&unread=${unread ? 1 : 0}`}`, null, { self: true }),
  feedPrefs: (body) => request('PUT', '/api/admin/feed-prefs', body, { self: true }),
  clearNotifications: (body) => request('POST', '/api/admin/notifications/clear', body, { self: true }),
  dashboard: (day, days) => request('GET', `/api/admin/dashboard?day=${day}&days=${days}`, null, { self: true }),
  telegram: () => request('GET', '/api/admin/telegram', null, { self: true }),
  telegramSave: (id, body) => request('PUT', `/api/admin/telegram/${id}`, body, { self: true }),
  telegramEnabled: (id, enabled) => request('POST', `/api/admin/telegram/${id}/enabled`, { enabled }, { self: true }),
  telegramTest: (id, token) => request('POST', `/api/admin/telegram/${id}/test`, { token }, { self: true }),
  telegramRemove: (id) => request('DELETE', `/api/admin/telegram/${id}`, null, { self: true }),
  // Personal settings are always the logged-in person's own (never the library being viewed).
  saveSettings: (body) => request('PUT', '/api/settings', body, { self: true }),
  autoLoops: (id, body) => request('POST', `/api/videos/${id}/loops/auto`, body),
  shiftLoops: (id, body) => request('POST', `/api/videos/${id}/loops/shift`, body),
  splitLoop: (id, loopId, body) => request('POST', `/api/videos/${id}/loops/${loopId}/split`, body),
  mergeLoops: (id, ids) => request('POST', `/api/videos/${id}/loops/merge`, { ids }),
  captionLoops: () => request('GET', '/api/admin/auto-loops', null, { self: true }),
  saveCaptionLoopSettings: (body) => request('PUT', '/api/admin/auto-loops/settings', body, { self: true }),
  ownLibrary: () => request('GET', '/api/library', null, { self: true }),
  /** One child's own library (the Admin only). */
  libraryOf: (userId) => request('GET', '/api/library', null, { as: userId }),
  progress: (body, { keepalive = false } = {}) => request('POST', '/api/progress', body, { self: true, keepalive }),
  presenceAway: (title) => request('POST', '/api/presence/away', { title }, { self: true, keepalive: true }),
  heatmap: (videoId) => request('GET', `/api/progress/${encodeURIComponent(videoId)}`),
  home: (day) => request('GET', `/api/home?day=${day}`),
  assignments: (day) => request('GET', `/api/admin/assignments?day=${day}`, null, { self: true }),
  assign: (body) => request('POST', '/api/admin/assignments', body, { self: true }),
  unassign: (id) => request('DELETE', `/api/admin/assignments/${id}`, null, { self: true }),
  markDone: (id, body) => request('POST', `/api/admin/assignments/${id}/complete`, body, { self: true }),
  // practice web pages (always your own)
  practice: (day) => request('GET', `/api/practice${day ? `?day=${encodeURIComponent(day)}` : ''}`, null, { self: true }),
  practiceStart: (siteId, day) => request('POST', '/api/practice/sessions', { siteId, day }, { self: true }),
  practiceReport: (id, body, { keepalive = false } = {}) => request('POST', `/api/practice/sessions/${id}`, body, { self: true, keepalive }),
  practiceAdd: (body) => request('POST', '/api/admin/practice', body, { self: true }),
  practiceUpdate: (id, body) => request('PATCH', `/api/admin/practice/${id}`, body, { self: true }),
  practiceRemove: (id) => request('DELETE', `/api/admin/practice/${id}`, null, { self: true }),
  // earned fun time
  funStatus: (day) => request('GET', `/api/fun?day=${day}`),
  funPlay: (videoId, day) => request('POST', '/api/fun/play', { videoId, day }, { self: true }),
  funTick: (body) => request('POST', '/api/fun/tick', body, { self: true }),
  funEnd: (pass) => request('POST', '/api/fun/end', { pass }, { self: true, keepalive: true }),
  funAdmin: (day) => request('GET', `/api/admin/fun?day=${day}`, null, { self: true }),
  funSave: (userId, body) => request('PUT', `/api/admin/fun/${userId}`, body, { self: true }),
  funAdjust: (userId, minutes, day) => request('POST', `/api/admin/fun/${userId}/adjust`, { minutes, day }, { self: true }),
  // explanations of loops (parent)
  explain: () => request('GET', '/api/admin/explain'),
  explainOf: (videoId) => request('GET', `/api/admin/explain/videos/${videoId}`),
  explainEngine: (choice) => request('PUT', '/api/admin/explain/engine', choice), // { engine, readyModel }
  explainSave: (videoId, loopId, text, by) => request('PUT', `/api/admin/explain/videos/${videoId}/loops/${loopId}`, { text, by }),
  explainPick: (videoId, loopId, by, only) => request('POST', `/api/admin/explain/videos/${videoId}/loops/${loopId}/pick`, { by, only }),
  explainDelete: (videoId, loopId) => request('DELETE', `/api/admin/explain/videos/${videoId}/loops/${loopId}`),
  explainRun: (videoIds, via) => request('POST', '/api/admin/explain/run', { videoIds, via }),
  explainStop: () => request('POST', '/api/admin/explain/run/stop', {}),
  explainResume: (retry, via) => request('POST', '/api/admin/explain/run/resume', { retry, via }),
  explainAsk: (videoId, loopId, engine) => request('POST', `/api/admin/explain/videos/${videoId}/loops/${loopId}/ask`, { engine }),
  explainCheck: (engine) => request('POST', `/api/admin/explain/${engine}/check`, {}),
  explainToken: () => request('POST', '/api/admin/explain/token', {}),
  explainUnlink: () => request('DELETE', '/api/admin/explain/token'),
  // TEF study plan (parent): every answer is the whole plan
  tef: (day) => request('GET', `/api/admin/tef?day=${day}`, null, { self: true }),
  tefChange: (day, body) => request('PUT', `/api/admin/tef?day=${day}`, body, { self: true }),
  tefLearnt: (day, body) => request('POST', `/api/admin/tef/learnt?day=${day}`, body, { self: true }),
  tefAdd: (day, body) => request('POST', `/api/admin/tef/days/${day}/tasks?day=${day}`, body, { self: true }),
  tefTask: (day, date, id, body, { keepalive = false } = {}) => request('PATCH', `/api/admin/tef/days/${date}/tasks/${id}?day=${day}`, body, { self: true, keepalive }),
  tefRemove: (day, id) => request('DELETE', `/api/admin/tef/days/${day}/tasks/${id}?day=${day}`, null, { self: true }),
  // timed TEF tests (parent): every answer is all attempts
  tefTests: () => request('GET', '/api/admin/tef-tests', null, { self: true }),
  tefTestSave: (attempt, { keepalive = false } = {}) => request('POST', '/api/admin/tef-tests/attempts', attempt, { self: true, keepalive }),
  tefTestDelete: (id) => request('DELETE', `/api/admin/tef-tests/attempts/${id}`, null, { self: true }),
  // vocabulary (parent): every answer is all words and categories
  vocab: () => request('GET', '/api/admin/vocab', null, { self: true }),
  vocabAdd: (body) => request('POST', '/api/admin/vocab/words', body, { self: true }),
  vocabChange: (id, body) => request('PATCH', `/api/admin/vocab/words/${id}`, body, { self: true }),
  vocabDelete: (id) => request('DELETE', `/api/admin/vocab/words/${id}`, null, { self: true }),
  vocabAnswer: (id, day, body) => request('POST', `/api/admin/vocab/words/${id}/answers?day=${day}`, body, { self: true, keepalive: true }),
  vocabRename: (id, name) => request('PATCH', `/api/admin/vocab/categories/${id}`, { name }, { self: true }),
  vocabDrop: (id) => request('DELETE', `/api/admin/vocab/categories/${id}`, null, { self: true }),
  // grammar lessons (parent)
  grammar: () => request('GET', '/api/admin/grammar', null, { self: true }),
  grammarContent: (file) => request('PUT', '/api/admin/grammar/content', file, { self: true }),
  grammarAnswer: (id, day, body) => request('POST', `/api/admin/grammar/items/${id}/answers?day=${day}`, body, { self: true, keepalive: true }),
  grammarTime: () => request('GET', '/api/admin/grammar/time', null, { self: true }),
  grammarTimeAdd: (day, seconds) => request('POST', `/api/admin/grammar/time?day=${day}`, { seconds }, { self: true, keepalive: true }),
  // OneDrive for the pictures of notes (parent): every answer has { onedrive: its status }
  onedrive: (now) => request('GET', `/api/admin/onedrive${now ? '?now=1' : ''}`, null, { self: true }),
  onedriveConnect: (clientId) => request('POST', '/api/admin/onedrive/connect', { clientId }, { self: true }),
  onedriveCancel: () => request('POST', '/api/admin/onedrive/cancel', {}, { self: true }),
  onedriveDisconnect: () => request('DELETE', '/api/admin/onedrive', null, { self: true }),
  onedriveFolders: (id) => request('GET', `/api/admin/onedrive/folders?id=${encodeURIComponent(id)}`, null, { self: true }),
  onedriveMakeFolder: (parent, name) => request('POST', '/api/admin/onedrive/folders', { parent, name }, { self: true }),
  onedriveFolder: (id) => request('PUT', '/api/admin/onedrive/folder', { id }, { self: true }),
  // Chrome extension (parent)
  extAdmin: () => request('GET', '/api/admin/extension', null, { self: true }),
  extVersion: () => request('GET', '/api/admin/extension/version', null, { self: true }),
  extToken: (userId) => request('POST', `/api/admin/extension/${userId}/token`, {}, { self: true }),
  extRemove: (userId) => request('DELETE', `/api/admin/extension/${userId}`, null, { self: true }),
  /** Runs a request in one child's library (used by the Admin page). */
  as: (userId) => ({
    updatePlaylist: (id, body) => request('PATCH', `/api/playlists/${id}`, body, { as: userId }),
    deleteVideo: (id) => request('DELETE', `/api/videos/${id}`, null, { as: userId }),
  }),
};

/** Multipart upload with progress (fetch has no upload progress). */
export function uploadForm(url, formData, onProgress, onStart) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    onStart?.(xhr);
    xhr.open('POST', url);
    for (const [k, v] of Object.entries(headers())) xhr.setRequestHeader(k, v);
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded, e.total);
    };
    xhr.onload = () => {
      const data = xhr.response;
      if (xhr.status === 401 && data?.login) return reject(loggedOut());
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data?.error || `Upload failed (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error('The upload was interrupted. Check that the server is still running and try again.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    xhr.send(formData);
  });
}
