// "Add a video" dialog: YouTube links, Google Drive links, YouTube playlists and file uploads.
import { api, uploadForm } from './api.js';
import { state, refresh, languages, playlistById, listLabel } from './state.js';
import { h, toast, openModal, formDialog, thumbnail, formatBytes, prefs } from './ui.js';
import { readYouTubePlaylist } from './player.js';

const ALLOWED_EXT = ['.mp4', '.m4v', '.webm', '.ogv', '.ogg', '.mov'];
const $ = (id) => document.getElementById(id);

// ---- link detection (mirrors lib/sources.js on the server, which has the final say) ----
function detectLink(text) {
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  if (host === 'youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com') {
    const list = url.searchParams.get('list');
    const hasVideo = host === 'youtu.be' || url.searchParams.has('v') || /^\/(shorts|embed|live)\//.test(url.pathname);
    return { source: 'youtube', list, hasVideo };
  }
  if (host === 'drive.google.com' || host === 'docs.google.com') return { source: 'drive' };
  if (/^((www|m|web|mbasic|touch|business)\.)?facebook\.com$/.test(host) || host === 'fb.watch' || host === 'fb.com') return { source: 'facebook' };
  return { source: 'unknown' };
}

let mode = 'link';
let currentXhr = null;

export function initAddDialog() {
  const dlg = $('add-dialog');
  const form = $('add-form');

  for (const tab of dlg.querySelectorAll('.tab')) {
    tab.addEventListener('click', () => setMode(tab.dataset.tab));
  }
  $('add-url').addEventListener('input', updateDetected);
  $('add-file').addEventListener('change', () => {
    const file = $('add-file').files[0];
    showError(file ? validateFile(file) : null);
    if (file && !$('add-title-input').value) $('add-title-input').placeholder = file.name.replace(/\.[^.]+$/, '');
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.submitter?.value === 'cancel') return dlg.close();
    submit();
  });
  dlg.addEventListener('close', () => {
    currentXhr?.abort();
    currentXhr = null;
  });
}

function setMode(next) {
  mode = next;
  for (const tab of document.querySelectorAll('#add-dialog .tab')) tab.setAttribute('aria-selected', String(tab.dataset.tab === next));
  for (const panel of document.querySelectorAll('#add-dialog .tab-panel')) panel.hidden = panel.dataset.panel !== next;
  showError(null);
}

export function openAddDialog({ playlistId, tab = 'link' } = {}) {
  const dlg = $('add-dialog');
  // Children add links only; uploading is for the parent.
  const child = state.me?.role === 'child';
  dlg.querySelector('.tab[data-tab="upload"]').hidden = child;
  if (child) tab = 'link';
  $('add-form').reset();
  $('add-title-input').placeholder = 'Filled in automatically when possible';
  $('add-language').value = prefs.get('lastLanguage', '');
  $('language-list').replaceChildren(...languages().map((l) => h('option', { value: l })));
  const select = $('add-playlist');
  select.replaceChildren(
    h('option', { value: '' }, '— None —'),
    ...state.playlists.map((p) => h('option', { value: p.id, selected: p.id === playlistId }, listLabel(p))),
  );
  $('upload-progress').hidden = true;
  $('upload-hint').textContent = `MP4 (H.264 + AAC) plays in every browser. WebM, OGV and MOV also accepted. Up to ${formatBytes(state.maxUploadMb * 1024 * 1024)}.`;
  updateDetected();
  setMode(tab);
  setBusy(false);
  dlg.showModal();
  (tab === 'link' ? $('add-url') : $('add-file')).focus();
}

function updateDetected() {
  const el = $('add-detected');
  const text = $('add-url').value.trim();
  el.className = 'hint';
  el.replaceChildren();
  if (!text) return;
  const d = detectLink(text);
  if (!d) return (el.textContent = 'That doesn’t look like a link yet.');
  if (d.source === 'youtube' && d.list) {
    el.className = 'hint ok';
    if (d.hasVideo) {
      el.append(
        'YouTube video that is part of a playlist. ',
        h('label', { class: 'switch' }, h('input', { type: 'checkbox', id: 'add-whole-list' }), 'Import the whole playlist instead'),
      );
    } else {
      el.textContent = 'YouTube playlist: you’ll choose which videos to import (and skip) next.';
    }
    return;
  }
  if (d.source === 'youtube') return Object.assign(el, { className: 'hint ok', textContent: 'YouTube video: will play in YouTube’s embedded player.' });
  if (d.source === 'drive') return Object.assign(el, { className: 'hint ok', textContent: 'Google Drive file: will play in Drive’s preview player. The file must be shared as “Anyone with the link”.' });
  if (d.source === 'facebook') return Object.assign(el, { className: 'hint ok', textContent: 'Facebook video: will play in Facebook’s embedded player. Only public videos and reels work. Type a title, because Facebook doesn’t share it.' });
  el.textContent = 'Only YouTube, Google Drive and Facebook links are supported. To add a file from your computer, use “Upload a file”.';
}

function validateFile(file) {
  const ext = (file.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  if (!ALLOWED_EXT.includes(ext)) return `“${file.name}” is not a supported video type. Use ${ALLOWED_EXT.join(', ')}.`;
  if (file.type && !file.type.startsWith('video/') && file.type !== 'application/octet-stream') return `“${file.name}” is not a video file.`;
  if (file.size === 0) return 'That file is empty.';
  if (file.size > state.maxUploadMb * 1024 * 1024) return `That file is ${formatBytes(file.size)}, more than the ${formatBytes(state.maxUploadMb * 1024 * 1024)} limit.`;
  return null;
}

function showError(message) {
  const el = $('add-error');
  el.hidden = !message;
  el.textContent = message || '';
}

function setBusy(busy, label) {
  const btn = $('add-submit');
  btn.disabled = busy;
  btn.textContent = busy ? label || 'Adding…' : 'Add to library';
}

async function submit() {
  showError(null);
  const title = $('add-title-input').value.trim();
  const language = $('add-language').value.trim();
  const playlistId = $('add-playlist').value;
  if (language) prefs.set('lastLanguage', language);

  try {
    let result;
    if (mode === 'link') {
      const url = $('add-url').value.trim();
      if (!url) return showError('Paste a YouTube, Google Drive or Facebook link first.');
      const d = detectLink(url);
      if (!d || d.source === 'unknown') return showError('Only YouTube, Google Drive and Facebook links are supported.');
      if (d.source === 'youtube' && d.list && (!d.hasVideo || $('add-whole-list')?.checked)) {
        setBusy(true, 'Checking playlist…');
        const info = await api.playlistUrl(url);
        $('add-dialog').close();
        return importPlaylistDialog({ listId: info.listId, name: title || info.title, language });
      }
      setBusy(true, 'Checking link…');
      const add = { youtube: api.addYouTube, drive: api.addDrive, facebook: api.addFacebook }[d.source];
      result = await add({ url, title, language });
    } else {
      const file = $('add-file').files[0];
      if (!file) return showError('Choose a video file to upload.');
      const problem = validateFile(file);
      if (problem) return showError(problem);
      setBusy(true, 'Preparing…');
      const meta = await readFileMeta(file);
      const form = new FormData();
      form.append('title', title);
      form.append('language', language);
      if (meta.duration) form.append('duration', String(meta.duration));
      if (meta.thumbnail) form.append('thumbnail', meta.thumbnail, 'thumbnail.jpg');
      form.append('video', file);
      const progress = $('upload-progress');
      progress.hidden = false;
      const bar = progress.querySelector('.progress-bar span');
      const text = progress.querySelector('.progress-text');
      setBusy(true, 'Uploading…');
      result = await uploadForm(
        '/api/videos/upload',
        form,
        (loaded, total) => {
          bar.style.width = `${(loaded / total) * 100}%`;
          text.textContent = `${formatBytes(loaded)} / ${formatBytes(total)}`;
        },
        (xhr) => (currentXhr = xhr),
      );
      currentXhr = null;
    }

    if (playlistId) await api.addToPlaylist(playlistId, [result.video.id]);
    await refresh();
    $('add-dialog').close();
    toast(`Added “${result.video.title}”${playlistId ? ` to ${playlistById(playlistId)?.name}` : ''}.`);
    if (result.warning) toast(result.warning, 'warn', 8000);
    if (result.video.source === 'upload' && !result.video.thumbnail) {
      toast('Your browser could not preview this file, so it may not play here. MP4 (H.264 + AAC) is the safest format.', 'warn', 8000);
    }
  } catch (err) {
    if (err.message !== 'Upload cancelled.') showError(err.message);
  } finally {
    setBusy(false);
  }
}

/** Reads duration and grabs a thumbnail frame in the browser (no server-side ffmpeg needed). */
function readFileMeta(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'metadata';
    v.playsInline = true;
    let duration = null;
    const done = (thumbnail) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      v.removeAttribute('src');
      resolve({ duration, thumbnail });
    };
    const timer = setTimeout(() => done(null), 10000);
    v.onloadedmetadata = () => {
      duration = Number.isFinite(v.duration) ? v.duration : null;
      v.currentTime = Math.min(5, (v.duration || 2) / 4);
    };
    v.onseeked = () => {
      try {
        const w = 640;
        const c = document.createElement('canvas');
        c.width = w;
        c.height = v.videoWidth ? Math.round((w * v.videoHeight) / v.videoWidth) : 360;
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        c.toBlob((b) => done(b), 'image/jpeg', 0.8);
      } catch {
        done(null);
      }
    };
    v.onerror = () => done(null);
    v.src = url;
  });
}

// ---------- YouTube playlist import / sync ----------

/**
 * Reads a YouTube playlist and lets the person choose which videos to import.
 * With `playlist` given, only shows videos not yet in that Owntube playlist ("Check for new videos").
 */
export async function importPlaylistDialog({ listId, name, language, playlist = null }) {
  const existing = playlist;
  let rows = [];
  let status;
  let listEl;
  let submitBtn;
  let nameInput;
  let langInput;
  let countEl;

  const result = openModal((close) => {
    status = h('p', { class: 'hint', 'aria-live': 'polite' }, 'Reading the playlist from YouTube…');
    listEl = h('ul', { class: 'pick-list' });
    countEl = h('span', { class: 'muted' });
    nameInput = h('input', { type: 'text', value: name || existing?.name || 'YouTube playlist', maxlength: 200 });
    langInput = h('input', { type: 'text', value: language || prefs.get('lastLanguage', ''), maxlength: 40 });
    submitBtn = h('button', { class: 'btn primary', type: 'submit', disabled: true }, existing ? 'Add selected' : 'Import playlist');
    const setAll = (checked) => {
      for (const r of rows) if (!r.disabled) r.box.checked = checked;
      updateCount();
    };
    return h(
      'form',
      {
        class: 'dialog-body',
        onsubmit: async (e) => {
          e.preventDefault();
          const include = rows.filter((r) => !r.disabled && r.box.checked).map((r) => ({ youtubeId: r.youtubeId, title: r.title, author: r.author }));
          const skip = rows.filter((r) => !r.disabled && !r.box.checked).map((r) => r.youtubeId);
          submitBtn.disabled = true;
          submitBtn.textContent = 'Saving…';
          try {
            const res = await api.importYouTubePlaylist({
              listId,
              playlistId: existing?.id,
              name: nameInput.value.trim(),
              language: langInput.value.trim(),
              include,
              skip,
            });
            if (langInput.value.trim()) prefs.set('lastLanguage', langInput.value.trim());
            close(res);
          } catch (err) {
            status.className = 'error';
            status.textContent = err.message;
            submitBtn.disabled = false;
            submitBtn.textContent = existing ? 'Add selected' : 'Import playlist';
          }
        },
      },
      h('header', { class: 'dialog-header' }, h('h2', {}, existing ? `Check “${existing.name}” for new videos` : 'Import a YouTube playlist'), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => close() }, '✕')),
      existing
        ? null
        : h('div', { class: 'field-row' }, h('label', { class: 'field' }, h('span', {}, 'Playlist name in Owntube'), nameInput), h('label', { class: 'field narrow' }, h('span', {}, 'Language'), langInput)),
      status,
      h(
        'div',
        { class: 'pick-tools' },
        h('button', { class: 'btn small', type: 'button', onclick: () => setAll(true) }, 'Select all'),
        h('button', { class: 'btn small', type: 'button', onclick: () => setAll(false) }, 'Select none'),
        countEl,
      ),
      listEl,
      h('p', { class: 'hint' }, 'Unticked videos are skipped. Owntube remembers them, so “Check for new videos” won’t offer them again (you can still bring them back from there).'),
      h('footer', { class: 'dialog-footer' }, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'), submitBtn),
    );
  });

  function updateCount() {
    const n = rows.filter((r) => !r.disabled && r.box.checked).length;
    countEl.textContent = `${n} selected`;
    submitBtn.disabled = rows.length === 0 || (!existing && n === 0);
  }

  try {
    const ids = await readYouTubePlaylist(listId);
    const inPlaylist = new Set(
      (existing?.videoIds || []).map((id) => state.videos.find((v) => v.id === id)?.youtubeId).filter(Boolean),
    );
    const skipped = new Set(existing?.skipped || []);
    let candidates = ids;
    if (existing) candidates = ids.filter((id) => !inPlaylist.has(id));
    if (!candidates.length) {
      status.textContent = existing ? 'No new videos. Everything in the YouTube playlist is already here.' : 'This playlist is empty.';
      return result.then(() => null);
    }
    status.textContent = `Found ${ids.length} videos. Looking up titles…`;
    const info = [];
    for (let i = 0; i < candidates.length; i += 50) {
      const batch = await api.lookupYouTube(candidates.slice(i, i + 50));
      info.push(...batch.videos);
      status.textContent = `Looking up titles… ${info.length} / ${candidates.length}`;
    }
    // New videos first, previously skipped ones after (unticked), so they can be restored.
    info.sort((a, b) => Number(skipped.has(a.youtubeId)) - Number(skipped.has(b.youtubeId)));
    rows = info.map((v) => {
      const wasSkipped = skipped.has(v.youtubeId);
      const box = h('input', { type: 'checkbox', checked: !v.error && !wasSkipped, onchange: updateCount });
      const thumb = thumbnail({ source: 'youtube', thumbnail: `https://i.ytimg.com/vi/${v.youtubeId}/mqdefault.jpg` }, { badge: false });
      const note = v.error ? v.error : wasSkipped ? 'Skipped before' : v.author || '';
      listEl.append(h('li', {}, h('label', {}, box, thumb, h('span', { class: 'pick-title' }, v.title || `Video ${v.youtubeId}`, note ? h('small', {}, note) : null))));
      return { ...v, box, disabled: false };
    });
    const unavailable = info.filter((v) => v.error).length;
    status.textContent = existing
      ? `${info.length - [...skipped].filter((id) => info.some((v) => v.youtubeId === id)).length} new video(s).`
      : `${ids.length} videos in this playlist.${unavailable ? ` ${unavailable} can’t be embedded and are unticked.` : ''}`;
    updateCount();
  } catch (err) {
    status.className = 'error';
    status.textContent = err.message;
  }

  const res = await result;
  if (res) {
    await refresh();
    toast(`${res.added} video(s) added to “${res.playlist.name}”.`);
    location.hash = `#/playlist/${res.playlist.id}`;
  }
  return res;
}

// ---------- rename a video (and file it in a playlist) ----------
export const RENAME_DEFAULT_PLAYLIST = 'Tinbox';
const NO_PLAYLIST = '';
const NEW_PREFIX = 'new:';

/**
 * The "Rename video" dialog: a title (all selected, so typing replaces it) and
 * a playlist to put the video in, "Tinbox" by default (created if needed).
 * Resolves to the updated video, or null when cancelled.
 */
export async function renameVideoDialog(video) {
  const own = state.playlists;
  const tinbox = own.find((p) => p.name.trim().toLowerCase() === RENAME_DEFAULT_PLAYLIST.toLowerCase());
  const options = [
    ...(tinbox ? [] : [{ value: `${NEW_PREFIX}${RENAME_DEFAULT_PLAYLIST}`, label: `${RENAME_DEFAULT_PLAYLIST} (new playlist)` }]),
    ...own.map((p) => ({ value: p.id, label: p.videoIds.includes(video.id) ? `${listLabel(p)} (already in it)` : listLabel(p) })),
    { value: NO_PLAYLIST, label: '— Don’t add to a playlist —' },
  ];
  const values = await formDialog({
    title: 'Rename video',
    fields: [
      { name: 'title', label: 'Title', value: video.title, required: true, selectAll: true },
      { name: 'playlist', label: 'Playlist', value: tinbox ? tinbox.id : `${NEW_PREFIX}${RENAME_DEFAULT_PLAYLIST}`, options },
    ],
  });
  if (!values?.title?.trim()) return null;
  try {
    const { video: v } = await api.updateVideo(video.id, { title: values.title });
    let listName = '';
    if (values.playlist) {
      let id = values.playlist;
      if (id.startsWith(NEW_PREFIX)) {
        const { playlist } = await api.createPlaylist(id.slice(NEW_PREFIX.length));
        id = playlist.id;
      }
      const target = state.playlists.find((p) => p.id === id);
      if (!target?.videoIds.includes(v.id)) {
        await api.addToPlaylist(id, [v.id]);
        listName = target?.name || RENAME_DEFAULT_PLAYLIST;
      }
    }
    await refresh();
    toast(listName ? `Renamed and added to “${listName}”.` : 'Renamed.');
    return v;
  } catch (err) {
    toast(err.message, 'error');
    return null;
  }
}
