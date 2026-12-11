// Owntube front end: routing, sidebar, library grid and playlist editor.
import { api } from './api.js';
import { state, refresh, onChange, videoById, playlistById, languages } from './state.js';
import { h, toast, thumbnail, sourceBadge, confirmDialog, formDialog, openModal, debounce, formatBytes, SOURCE_LABEL, prefs } from './ui.js';
import { initAddDialog, openAddDialog, importPlaylistDialog } from './add.js';
import { renderWatch } from './watch.js';

const view = document.getElementById('view');
const searchInput = document.getElementById('search');
let cleanup = null;
let filters = { source: 'all', language: prefs.get('languageFilter', 'all') };

// ---------- routing ----------
function parseRoute() {
  const hash = location.hash.replace(/^#/, '') || '/library';
  const [path, query = ''] = hash.split('?');
  const params = new URLSearchParams(query);
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'playlist' && parts[1]) return { name: 'playlist', id: parts[1] };
  if (parts[0] === 'watch' && parts[1]) return { name: 'watch', id: parts[1], list: params.get('list') };
  return { name: 'library' };
}

function render({ keepScroll = false } = {}) {
  const route = parseRoute();
  const scroll = window.scrollY;
  const sameWatch = route.name === 'watch' && cleanup?.watching === `${route.id}|${route.list}`;
  if (!sameWatch || state.forceRender) {
    state.forceRender = false;
    cleanup?.();
    cleanup = null;
  } else if (route.name === 'watch') {
    // Same video still open: don't restart the player on a data refresh.
    renderSidebar(route);
    return;
  }
  renderSidebar(route);
  if (!state.loaded) return;
  if (route.name === 'playlist') renderPlaylist(route.id);
  else if (route.name === 'watch') {
    const stop = renderWatch(view, { videoId: route.id, listId: route.list });
    cleanup = Object.assign(() => stop(), { watching: `${route.id}|${route.list}` });
  } else renderLibrary();
  if (keepScroll) window.scrollTo(0, scroll);
}

window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
  view.focus({ preventScroll: true });
});
onChange(() => render({ keepScroll: true }));

// ---------- sidebar ----------
function renderSidebar(route) {
  document.querySelector('[data-nav="library"]').classList.toggle('active', route.name === 'library');
  const nav = document.getElementById('playlist-nav');
  nav.replaceChildren(
    ...state.playlists.map((p) =>
      h(
        'a',
        { class: `nav-item${(route.name === 'playlist' && route.id === p.id) || route.list === p.id ? ' active' : ''}`, href: `#/playlist/${p.id}`, title: p.name },
        h('span', { 'aria-hidden': 'true' }, p.youtubeListId ? '▶' : '≡'),
        h('span', { style: 'overflow:hidden;text-overflow:ellipsis' }, p.name),
        h('span', { class: 'count' }, String(p.videoIds.length)),
      ),
    ),
  );
  if (!state.playlists.length) nav.append(h('p', { class: 'nav-empty' }, 'No playlists yet.'));
}

async function newPlaylist(videoIds = []) {
  const values = await formDialog({ title: 'New playlist', fields: [{ name: 'name', label: 'Name', placeholder: 'e.g. French – listening practice', required: true }], submit: 'Create' });
  if (!values?.name?.trim()) return null;
  try {
    const { playlist } = await api.createPlaylist(values.name.trim());
    if (videoIds.length) await api.addToPlaylist(playlist.id, videoIds);
    await refresh();
    return playlist;
  } catch (err) {
    toast(err.message, 'error');
    return null;
  }
}

// ---------- library ----------
function matchesSearch(v, q) {
  if (!q) return true;
  const hay = [v.title, v.author, v.language, SOURCE_LABEL[v.source], ...(v.notes || []).map((n) => n.text)].join(' ').toLowerCase();
  return q.split(/\s+/).every((word) => hay.includes(word));
}

function renderLibrary() {
  const q = searchInput.value.trim().toLowerCase();
  const langs = languages();
  if (filters.language !== 'all' && !langs.includes(filters.language)) filters.language = 'all';
  const videos = state.videos.filter(
    (v) => (filters.source === 'all' || v.source === filters.source) && (filters.language === 'all' || v.language === filters.language) && matchesSearch(v, q),
  );

  const chip = (value, label) =>
    h('button', { class: 'chip', type: 'button', 'aria-pressed': String(filters.source === value), onclick: () => { filters.source = value; renderLibrary(); } }, label);

  const header = h(
    'div',
    { class: 'page-header' },
    h('h1', {}, 'Library'),
    h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by source' }, chip('all', 'All'), chip('youtube', 'YouTube'), chip('drive', 'Google Drive'), chip('upload', 'Uploaded')),
    langs.length
      ? h(
          'select',
          { class: 'chip', 'aria-label': 'Filter by language', onchange: (e) => { filters.language = e.target.value; prefs.set('languageFilter', filters.language); renderLibrary(); } },
          h('option', { value: 'all' }, 'All languages'),
          langs.map((l) => h('option', { value: l, selected: l === filters.language }, l)),
        )
      : null,
    h('p', { class: 'sub' }, `${videos.length} of ${state.videos.length} videos${q ? ` matching “${searchInput.value.trim()}”` : ''}`),
  );

  if (!state.videos.length) {
    view.replaceChildren(
      header,
      h(
        'div',
        { class: 'empty' },
        h('h2', {}, 'Your library is empty'),
        h('p', {}, 'Paste a YouTube or Google Drive link, import a YouTube playlist, or upload a video from your computer.'),
        h('div', { class: 'controls', style: 'justify-content:center' },
          h('button', { class: 'btn primary', type: 'button', onclick: () => openAddDialog() }, '＋ Add a link'),
          h('button', { class: 'btn', type: 'button', onclick: () => openAddDialog({ tab: 'upload' }) }, '⬆ Upload a file'),
        ),
      ),
    );
    return;
  }

  view.replaceChildren(
    header,
    videos.length
      ? h('div', { class: 'grid' }, videos.map(videoCard))
      : h('div', { class: 'empty' }, h('h2', {}, 'Nothing matches'), h('p', {}, 'Try a different search or filter.')),
  );
}

function videoCard(v) {
  const meta = [
    v.language ? h('span', { class: 'lang' }, v.language) : null,
    v.author ? h('span', {}, v.author) : null,
    v.source === 'upload' && v.file ? h('span', {}, formatBytes(v.file.size)) : null,
    v.notes?.length ? h('span', {}, `${v.notes.length} note${v.notes.length > 1 ? 's' : ''}`) : null,
  ];
  return h(
    'article',
    { class: 'card' },
    (() => {
      const t = thumbnail(v, { tag: 'a', href: `#/watch/${v.id}`, 'aria-label': `Play ${v.title}` });
      t.append(h('span', { class: 'play-icon', 'aria-hidden': 'true' }, '▶'));
      return t;
    })(),
    h(
      'div',
      { class: 'card-body' },
      h('div', { class: 'card-text' }, h('h3', { class: 'card-title', title: v.title }, v.title), h('div', { class: 'card-meta' }, meta)),
      videoMenu(v),
    ),
  );
}

function videoMenu(v) {
  const list = h('div', { class: 'menu-list', role: 'menu', hidden: true });
  const btn = h('button', { class: 'icon-btn', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': `Options for ${v.title}`, onclick: (e) => { e.stopPropagation(); toggle(); } }, '⋮');
  const close = () => {
    list.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', close);
  };
  const toggle = () => {
    const open = list.hidden;
    document.querySelectorAll('.menu-list:not([hidden])').forEach((m) => (m.hidden = true));
    list.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (open) setTimeout(() => document.addEventListener('click', close), 0);
  };
  const item = (label, fn) => h('button', { type: 'button', role: 'menuitem', onclick: () => { close(); fn(); } }, label);
  list.append(
    item('▶ Play', () => (location.hash = `#/watch/${v.id}`)),
    item('＋ Add to playlist…', () => addToPlaylistDialog([v.id])),
    item('✎ Edit title / language', () => editVideo(v)),
    v.url ? item(v.source === 'youtube' ? '↗ Open on YouTube' : '↗ Open in Drive', () => window.open(v.url, '_blank', 'noopener')) : null,
    item('🗑 Delete', () => deleteVideo(v)),
  );
  return h('div', { class: 'menu' }, btn, list);
}

async function editVideo(v) {
  const values = await formDialog({
    title: 'Edit video',
    fields: [
      { name: 'title', label: 'Title', value: v.title, required: true },
      { name: 'language', label: 'Language', value: v.language, list: 'language-list', maxlength: 40 },
    ],
  });
  if (!values) return;
  try {
    await api.updateVideo(v.id, values);
    await refresh();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function deleteVideo(v) {
  const inLists = state.playlists.filter((p) => p.videoIds.includes(v.id)).length;
  const ok = await confirmDialog({
    title: 'Delete video?',
    message:
      `“${v.title}” will be removed from your library${inLists ? ` and from ${inLists} playlist(s)` : ''}, with its notes.` +
      (v.source === 'upload' ? ' The uploaded file will be deleted from the data folder.' : ' The video itself stays on YouTube/Drive.'),
  });
  if (!ok) return;
  try {
    await api.deleteVideo(v.id);
    await refresh();
    toast('Video deleted.');
  } catch (err) {
    toast(err.message, 'error');
  }
}

/** Pick a playlist (or create one) for the given videos. */
async function addToPlaylistDialog(videoIds) {
  const choice = await openModal((close) =>
    h(
      'div',
      { class: 'dialog-body' },
      h('header', { class: 'dialog-header' }, h('h2', {}, 'Add to playlist'), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => close() }, '✕')),
      state.playlists.length
        ? h(
            'div',
            { class: 'rows' },
            state.playlists.map((p) => {
              const already = videoIds.every((id) => p.videoIds.includes(id));
              return h('button', { class: 'btn', type: 'button', style: 'justify-content:space-between', disabled: already, onclick: () => close(p.id) }, p.name, h('span', { class: 'muted' }, already ? 'already added' : `${p.videoIds.length} videos`));
            }),
          )
        : h('p', { class: 'muted' }, 'You have no playlists yet.'),
      h('footer', { class: 'dialog-footer' }, h('button', { class: 'btn primary', type: 'button', onclick: () => close('new') }, '＋ New playlist')),
    ),
  );
  if (!choice) return;
  if (choice === 'new') {
    const p = await newPlaylist(videoIds);
    if (p) toast(`Added to “${p.name}”.`);
    return;
  }
  try {
    await api.addToPlaylist(choice, videoIds);
    await refresh();
    toast(`Added to “${playlistById(choice).name}”.`);
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ---------- playlist editor ----------
function renderPlaylist(id) {
  const p = playlistById(id);
  if (!p) {
    view.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Playlist not found'), h('a', { class: 'btn', href: '#/library' }, 'Back to library')));
    return;
  }
  const videos = p.videoIds.map(videoById).filter(Boolean);

  const nameInput = h('input', {
    class: 'playlist-name',
    value: p.name,
    maxlength: 200,
    'aria-label': 'Playlist name',
    onchange: async (e) => {
      const name = e.target.value.trim();
      if (!name) return (e.target.value = p.name);
      try {
        await api.updatePlaylist(p.id, { name });
        await refresh();
      } catch (err) {
        toast(err.message, 'error');
      }
    },
  });

  const header = h(
    'div',
    { class: 'page-header' },
    nameInput,
    h('a', { class: `btn primary${videos.length ? '' : ' disabled'}`, href: videos.length ? `#/watch/${videos[0].id}?list=${p.id}` : null, 'aria-disabled': videos.length ? null : 'true' }, '▶ Play all'),
    h('button', { class: 'btn', type: 'button', onclick: () => pickVideosDialog(p) }, '＋ Add from library'),
    h('button', { class: 'btn', type: 'button', onclick: () => openAddDialog({ playlistId: p.id }) }, '＋ New video'),
    h('button', { class: 'btn danger', type: 'button', onclick: () => deletePlaylist(p) }, 'Delete playlist'),
    h('p', { class: 'sub' }, `${videos.length} video${videos.length === 1 ? '' : 's'} · drag ⠿ to reorder`),
  );

  const sync = p.youtubeListId
    ? h(
        'div',
        { class: 'sync-box' },
        h('span', {}, '▶ Linked to a ', h('a', { href: `https://www.youtube.com/playlist?list=${encodeURIComponent(p.youtubeListId)}`, target: '_blank', rel: 'noopener noreferrer' }, 'YouTube playlist ↗')),
        p.skipped?.length ? h('span', {}, `${p.skipped.length} skipped`) : null,
        p.syncedAt ? h('span', {}, `checked ${new Date(p.syncedAt).toLocaleDateString()}`) : null,
        h('button', { class: 'btn small', type: 'button', onclick: () => importPlaylistDialog({ listId: p.youtubeListId, playlist: p }) }, '⟳ Check for new videos'),
      )
    : null;

  if (!videos.length) {
    view.replaceChildren(...[header, sync].filter(Boolean), h('div', { class: 'empty' }, h('h2', {}, 'This playlist is empty'), h('p', {}, 'Add videos from your library, or add a new one.')));
    return;
  }

  const list = h(
    'ol',
    { class: 'rows', id: 'playlist-rows' },
    videos.map((v, i) =>
      h(
        'li',
        { class: 'row', dataset: { id: v.id } },
        h('span', { class: 'handle', title: 'Drag to reorder', 'aria-hidden': 'true' }, '⠿'),
        h('span', { class: 'index' }, String(i + 1)),
        thumbnail(v, { badge: false, tag: 'a', href: `#/watch/${v.id}?list=${p.id}`, 'aria-label': `Play ${v.title}` }),
        h('div', { style: 'min-width:0' }, h('div', { class: 'row-title' }, v.title), h('div', { class: 'card-meta' }, sourceBadge(v.source), v.language ? h('span', { class: 'lang' }, v.language) : null)),
        h(
          'div',
          { class: 'row-actions' },
          h('button', { class: 'icon-btn', type: 'button', title: 'Move up', 'aria-label': `Move ${v.title} up`, disabled: i === 0, onclick: () => move(i, i - 1) }, '↑'),
          h('button', { class: 'icon-btn', type: 'button', title: 'Move down', 'aria-label': `Move ${v.title} down`, disabled: i === videos.length - 1, onclick: () => move(i, i + 1) }, '↓'),
          h('button', { class: 'icon-btn', type: 'button', title: 'Remove from playlist', 'aria-label': `Remove ${v.title} from playlist`, onclick: () => removeFromPlaylist(p, v) }, '✕'),
        ),
      ),
    ),
  );

  async function saveOrder(ids) {
    try {
      await api.updatePlaylist(p.id, { videoIds: ids });
    } catch (err) {
      toast(err.message, 'error');
    }
    await refresh();
  }
  function move(from, to) {
    const ids = [...p.videoIds];
    const [item] = ids.splice(from, 1);
    ids.splice(to, 0, item);
    saveOrder(ids);
  }

  view.replaceChildren(...[header, sync, list].filter(Boolean));
  if (window.Sortable) {
    window.Sortable.create(list, {
      handle: '.handle',
      animation: 150,
      ghostClass: 'sortable-ghost',
      chosenClass: 'sortable-chosen',
      delayOnTouchOnly: true,
      delay: 120,
      onEnd: (e) => {
        if (e.oldIndex === e.newIndex) return;
        saveOrder([...list.children].map((li) => li.dataset.id));
      },
    });
  }
}

async function removeFromPlaylist(p, v) {
  try {
    await api.removeFromPlaylist(p.id, v.id);
    await refresh();
    toast(p.youtubeListId ? `Removed and skipped “${v.title}”. It stays in your library.` : `Removed “${v.title}” from the playlist. It stays in your library.`);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function deletePlaylist(p) {
  const ok = await confirmDialog({ title: 'Delete playlist?', message: `“${p.name}” will be deleted. The videos stay in your library.` });
  if (!ok) return;
  try {
    await api.deletePlaylist(p.id);
    location.hash = '#/library';
    await refresh();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function pickVideosDialog(p) {
  const candidates = state.videos.filter((v) => !p.videoIds.includes(v.id));
  if (!candidates.length) {
    toast('Every video in your library is already in this playlist.');
    return;
  }
  const boxes = [];
  const filter = h('input', { type: 'search', placeholder: 'Filter…', 'aria-label': 'Filter videos' });
  const list = h(
    'ul',
    { class: 'pick-list' },
    candidates.map((v) => {
      const box = h('input', { type: 'checkbox', value: v.id });
      boxes.push(box);
      return h('li', { dataset: { text: `${v.title} ${v.language}`.toLowerCase() } }, h('label', {}, box, thumbnail(v, { badge: false }), h('span', { class: 'pick-title' }, v.title, h('small', {}, [SOURCE_LABEL[v.source], v.language].filter(Boolean).join(' · ')))));
    }),
  );
  filter.addEventListener('input', () => {
    const q = filter.value.trim().toLowerCase();
    for (const li of list.children) li.hidden = q && !li.dataset.text.includes(q);
  });
  const ids = await openModal((close) =>
    h(
      'div',
      { class: 'dialog-body' },
      h('header', { class: 'dialog-header' }, h('h2', {}, `Add to “${p.name}”`), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => close() }, '✕')),
      filter,
      list,
      h(
        'footer',
        { class: 'dialog-footer' },
        h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'),
        h('button', { class: 'btn primary', type: 'button', onclick: () => close(boxes.filter((b) => b.checked).map((b) => b.value)) }, 'Add selected'),
      ),
    ),
  );
  if (!ids?.length) return;
  try {
    const { added } = await api.addToPlaylist(p.id, ids);
    await refresh();
    toast(`${added} video(s) added.`);
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ---------- start ----------
document.getElementById('add-video-btn').addEventListener('click', () => {
  const route = parseRoute();
  openAddDialog({ playlistId: route.name === 'playlist' ? route.id : undefined });
});
document.getElementById('new-playlist-btn').addEventListener('click', async () => {
  const p = await newPlaylist();
  if (p) location.hash = `#/playlist/${p.id}`;
});
searchInput.addEventListener(
  'input',
  debounce(() => {
    if (parseRoute().name !== 'library') location.hash = '#/library';
    else renderLibrary();
  }, 150),
);
initAddDialog();

refresh()
  .then(() => render())
  .catch((err) => {
    view.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Could not load your library'), h('p', {}, err.message)));
  });
