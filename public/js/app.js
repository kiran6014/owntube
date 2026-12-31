// Owntube front end: routing, sidebar, library grid, playlist editor and settings.
import { layoutSwitch } from './layout.js';
import { renderTest, leaveTest, canTest } from './test.js';
import { renderSubtitles } from './subtitles.js';
import { renderExplanations } from './explanations.js';
import { api, setViewingAs } from './api.js';
import { state, refresh, onChange, videoById, playlistById, languages, watchForChanges, groupsOf, isAdmin, isChild, viewingChild, canSee } from './state.js';
import { h, toast, thumbnail, typeBadges, isPage, countItems, confirmDialog, formDialog, openModal, debounce, formatBytes, SOURCE_LABEL, OPEN_LABEL, KIND_LABEL, prefs } from './ui.js';
import { initAddDialog, openAddDialog, importPlaylistDialog, renameVideoDialog } from './add.js';
import { drawPlaylistNav, drawSharedNav, newSection, sectionPicker } from './sections.js';
import { renderWatch } from './watch.js';
import { renderFilePage } from './file-page.js';
import { addFilesDialog, editFileDialog } from './files.js';
import { renderReading, leaveReading, readingRouteOf } from './reading.js';
import { renderFamily } from './family.js';
import { renderHome } from './home.js';
import { renderDashboard } from './dashboard.js';
import { renderTelegram } from './telegram-page.js';
import { renderPractice, resumePractice } from './practice.js';
import { renderAway } from './presence.js';
import { useSettings, applyLook, settings as mySettings, setPane, setDrawer, drawerOpen, onLook, saveSettings } from './settings.js';
import { focusPanel, revealSettings, studyPanels, settingsGroup } from './settings-page.js';
import { renderTef, initTef, guideFor, tefOn } from './tef.js';
import { renderTefTests, leaveTefTests } from './tef-tests.js';
import { renderVocab } from './vocab.js';
import { renderGrammar, grammarPanel } from './grammar.js';
import { renderHours } from './hours.js';
import { renderNotes } from './notes.js';
import { drivePanel } from './drive-settings.js';
import { driveIcon, watchDrive } from './drive-status.js';
import { captionLoopsPanel } from './auto-loops-panel.js';

const main = document.getElementById('view');
// The watch page lives in its own box so it can keep playing (as a mini player)
// while another page is shown in `view`.
const watchHost = h('div', { class: 'watch-host' });
const view = h('div', { class: 'page-host' });
main.append(watchHost, view);
const searchInput = document.getElementById('search');
let watching = null; // { key, videoId, listId, destroy, background, foreground, isBackground }
let filters = { source: 'all', language: prefs.get('languageFilter', 'all'), loops: prefs.get('loopsFilter', 'all') };
let playlistLoops = prefs.get('playlistLoopsFilter', 'all'); // the same filter on playlist pages
/** Loop status of a video: 'verified', 'check' (has loops, not checked yet) or 'none'. */
const loopStatus = (v) => (!v.loops?.length ? 'none' : v.loopsVerified ? 'verified' : 'check');

/** The menu that filters by loop status, for the Library and the playlist pages. */
const loopFilter = (value, onPick) =>
  h(
    'select',
    { class: 'chip', 'aria-label': 'Filter by loop status', onchange: (e) => onPick(e.target.value) },
    [['all', 'All loop states'], ['verified', '✓ Loops verified'], ['check', '🔁 Loops to check'], ['none', 'No loops']].map(([v, l]) => h('option', { value: v, selected: v === value }, l)),
  );
const playlistFilter = (redraw) => loopFilter(playlistLoops, (v) => { playlistLoops = v; prefs.set('playlistLoopsFilter', v); redraw(); });
/** The rows of a playlist to show: [video, its place in the playlist]. */
const playlistRows = (videos) => videos.map((v, i) => [v, i]).filter(([v]) => playlistLoops === 'all' || loopStatus(v) === playlistLoops);
const nothingLeft = () => h('div', { class: 'empty' }, h('h2', {}, 'Nothing matches'), h('p', {}, 'No video of this playlist has this loop status.'));

// ---------- routing ----------
function parseRoute() {
  // Children start on their tasks, the parent on the library, or on the plan in TEF mode.
  const hash = location.hash.replace(/^#/, '') || (isChild() ? '/home' : tefOn() && !viewingChild() ? '/tef' : '/library');
  const [path, query = ''] = hash.split('?');
  const params = new URLSearchParams(query);
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'playlist' && parts[1]) return { name: 'playlist', id: parts[1] };
  if (parts[0] === 'watch' && parts[1]) return { name: 'watch', id: parts[1], list: params.get('list'), moment: params.has('at') ? { loop: params.get('loop') || '', at: Math.max(0, Number(params.get('at')) || 0) } : null };
  if (parts[0] === 'settings') return { name: 'settings' };
  if (parts[0] === 'admin') return { name: 'admin' };
  if (parts[0] === 'home') return { name: 'home' };
  if (parts[0] === 'dashboard') return { name: 'dashboard' };
  if (parts[0] === 'telegram') return { name: 'telegram' };
  if (parts[0] === 'practice') return { name: 'practice' };
  if (parts[0] === 'away') return { name: 'away' };
  if (parts[0] === 'test') return { name: 'test', id: parts[1] };
  if (parts[0] === 'subtitles') return { name: 'subtitles' };
  if (parts[0] === 'vocabulary') return { name: 'vocabulary' };
  if (parts[0] === 'grammar') return { name: 'grammar', id: parts[1] || '' };
  if (parts[0] === 'hours') return { name: 'hours' };
  if (parts[0] === 'notes') return { name: 'notes' };
  if (parts[0] === 'tef') return { name: 'tef' };
  if (parts[0] === 'tef-tests') return { name: 'tef-tests' };
  if (parts[0] === 'explanations') return { name: 'explanations', id: params.get('video') };
  if (parts[0] === 'reading') return readingRouteOf(parts);
  return { name: 'library' };
}

function closeWatch() {
  watching?.destroy();
  watching = null;
  watchHost.replaceChildren();
}

/** Opens a video on the watch page. In the background it plays in the mini player. */
function openWatch(videoId, listId, { background = false, moment = null } = {}) {
  closeWatch();
  const ctl = renderWatch(watchHost, {
    videoId,
    listId,
    background,
    // Autoplay next while you're on another page: keep going in the mini player.
    onAdvance: (v) => openWatch(v.id, listId, { background: true }),
    onClose: () => closeWatch(),
    guide: () => guideFor(videoId),
    moment,
  });
  watching = Object.assign(ctl, { key: `${videoId}|${listId}`, videoId });
}

let readingShown = null; // the reading page on screen, so a library refresh doesn't wipe what you typed
let testShown = null;
let tefTestsShown = false;
let fileShown = null; // the picture or PDF on screen: { key, close }
function render({ keepScroll = false } = {}) {
  const route = parseRoute();
  if (route.name === 'reading' && keepScroll && readingShown === location.hash) {
    renderSidebar(route);
    return;
  }
  if (route.name !== 'reading' && readingShown) {
    leaveReading();
    readingShown = null;
  }
  // A library refresh must not restart a test you are in the middle of.
  if (route.name === 'test' && keepScroll && testShown === location.hash) {
    renderSidebar(route);
    return;
  }
  if (route.name !== 'test' && testShown) {
    leaveTest();
    testShown = null;
  }
  if (route.name === 'tef-tests' && keepScroll && tefTestsShown) {
    renderSidebar(route);
    return;
  }
  if (route.name !== 'tef-tests' && tefTestsShown) {
    leaveTefTests();
    tefTestsShown = false;
  }
  const file = route.name === 'watch' && isPage(videoById(route.id)) ? videoById(route.id) : null;
  // A library refresh keeps the page of a PDF you are reading, unless the file, its note or its playlist changed.
  const fileKey = file && JSON.stringify([route, file, playlistById(route.list)?.videoIds]);
  if (fileShown && fileShown.key === fileKey && keepScroll && !state.forceRender) {
    renderSidebar(route);
    return;
  }
  fileShown?.close();
  fileShown = null;
  const scroll = window.scrollY;
  // The side panes hide only on the Watch page (style.css: html[data-route]).
  if (document.documentElement.dataset.route !== route.name) {
    setDrawer('left', false);
    setDrawer('right', false);
  }
  document.documentElement.dataset.route = route.name;
  renderSidebar(route);
  if (!state.loaded) return;
  // A video playing in the mini player was deleted: stop it.
  if (watching && !videoById(watching.videoId)) closeWatch();

  if (route.name === 'watch' && !file) {
    view.replaceChildren();
    const key = `${route.id}|${route.list}`;
    if (watching?.key === key && !state.forceRender) {
      // Same video still open (or coming back from the mini player): keep it playing.
      if (watching.isBackground()) watching.foreground();
      if (route.moment && !keepScroll) watching.playMoment?.(route.moment); // a link to a moment, not a reload of the library
      return;
    }
    state.forceRender = false;
    openWatch(route.id, route.list, { moment: route.moment });
    return;
  }

  // Another page: a playing video moves to the mini player (and to the browser's
  // picture-in-picture window where it can), unless you turned that off.
  // Not on the Test page, also when it was in the mini player already: its sound
  // would mix with the loop being asked, and its picture shows the subtitles.
  const ownPlayer = ['test', 'tef-tests', 'subtitles', 'away'].includes(route.name) || route.page === 'video';
  if (watching && (ownPlayer || !watching.isBackground())) {
    if (watching.keepsPlaying() && !ownPlayer) watching.background();
    else closeWatch();
  }
  if (file) {
    state.forceRender = false;
    fileShown = { key: fileKey, close: renderFilePage(view, route.id, route.list) };
    if (keepScroll) window.scrollTo(0, scroll);
    return;
  }
  const page = { library: 'library', playlist: 'playlists', settings: 'settings', reading: 'reading', practice: 'practice' }[route.name];
  if (['admin', 'dashboard', 'telegram', 'subtitles', 'explanations', 'vocabulary', 'grammar', 'hours', 'notes', 'tef', 'tef-tests'].includes(route.name) && !isAdmin()) renderOff('This page is only for the parent.');
  else if (page && !canSee(page)) renderOff(`The ${state.pageNames?.[page] || page} page is turned off for your account.`);
  else if (route.name === 'admin') renderFamily(view);
  else if (route.name === 'home') renderHome(view);
  else if (route.name === 'dashboard') renderDashboard(view);
  else if (route.name === 'telegram') renderTelegram(view);
  else if (route.name === 'vocabulary') state.loaded && renderVocab(view);
  else if (route.name === 'grammar') renderGrammar(view, route.id);
  else if (route.name === 'hours') state.loaded && renderHours(view);
  else if (route.name === 'notes') renderNotes(view);
  else if (route.name === 'tef') renderTef(view);
  else if (route.name === 'tef-tests') {
    if (state.loaded) {
      tefTestsShown = true;
      renderTefTests(view);
    }
  }
  else if (route.name === 'subtitles') renderSubtitles(view);
  else if (route.name === 'explanations') renderExplanations(view, route.id);
  else if (route.name === 'practice') renderPractice(view);
  else if (route.name === 'away') renderAway(view);
  else if (route.name === 'test') {
    if (!canTest()) renderOff('Testing is turned off for your account.');
    else if (state.loaded) {
      testShown = location.hash;
      renderTest(view, route);
    }
  }
  else if (route.name === 'playlist') renderPlaylist(route.id);
  else if (route.name === 'settings') renderSettings();
  else if (route.name === 'reading') {
    readingShown = location.hash;
    renderReading(view, route);
  }
  else renderLibrary();
  if (keepScroll) window.scrollTo(0, scroll);
}

/** Shown instead of a page the parent turned off. Links to the pages that are on. */
function renderOff(message) {
  const links = [
    canSee('library') ? h('a', { class: 'btn', href: '#/library' }, 'Library') : null,
    canSee('reading') ? h('a', { class: 'btn', href: '#/reading' }, 'Reading') : null,
    canSee('practice') ? h('a', { class: 'btn', href: '#/practice' }, 'Practice') : null,
  ].filter(Boolean);
  const firstList = canSee('playlists') && (state.playlists[0] || state.sharedPlaylists[0]);
  if (firstList) links.push(h('a', { class: 'btn', href: `#/playlist/${firstList.id}` }, 'Playlists'));
  view.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Not available'), h('p', {}, message), links.length ? h('div', { class: 'controls', style: 'justify-content:center' }, links) : null));
}

window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
  main.focus({ preventScroll: true });
});
onChange(() => useSettings(state.settings)); // before the page draws
onChange(() => render({ keepScroll: true }));
onChange(watchDrive);
// A tiny cloud at the top: does the OneDrive with the pictures of your notes work?
document.getElementById('add-video-btn').before(driveIcon({ href: '#/settings', onclick: () => { revealSettings('onedrive'); if (location.hash === '#/settings') render(); } }));

// ---------- left menu: pinned or hidden on the Watch page ----------
// Hidden: ☰ opens it over the page for a moment (it closes when you pick
// something or click elsewhere); 📌 Pin keeps it. See js/settings.js.
const menuBtn = document.getElementById('menu-btn');
const pinLeftBtn = document.getElementById('pin-left-btn');
function updateMenuBtn() {
  const hidden = mySettings().focus?.left === 'hidden';
  const label = !hidden ? 'Hide the menu' : drawerOpen('left') ? 'Close the menu' : 'Show the menu';
  menuBtn.title = label;
  menuBtn.setAttribute('aria-label', label);
  menuBtn.setAttribute('aria-expanded', String(!hidden || drawerOpen('left')));
}
onLook(updateMenuBtn);
menuBtn.addEventListener('click', () => {
  if (mySettings().focus?.left !== 'hidden') setPane('left', 'hidden').catch((err) => toast(err.message, 'error'));
  else setDrawer('left', !drawerOpen('left'));
});
pinLeftBtn.addEventListener('click', () => setPane('left', 'pinned').catch((err) => toast(err.message, 'error')));
// A drawer closes when you click outside it or press Esc.
document.addEventListener('click', (e) => {
  if (drawerOpen('left') && !e.target.closest('.sidebar, #menu-btn')) setDrawer('left', false);
  else if (drawerOpen('left') && e.target.closest('.sidebar a')) setDrawer('left', false);
  if (drawerOpen('right') && !e.target.closest('.watch-side, .tools-btn, dialog')) setDrawer('right', false);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
  if (drawerOpen('left')) setDrawer('left', false);
  if (drawerOpen('right')) setDrawer('right', false);
});
applyLook();

// ---------- text brightness, top right ----------
const topDim = document.getElementById('top-dim');
const topDimOut = document.getElementById('top-dim-out');
let dimTimer = null;
function paintDim(s = mySettings()) {
  if (document.activeElement === topDim) return;
  topDim.value = s.textLevel ?? 100;
  topDimOut.textContent = `${topDim.value}%`;
}
onLook(paintDim);
paintDim();
topDim.addEventListener('input', () => {
  topDimOut.textContent = `${topDim.value}%`;
  const root = document.documentElement;
  root.style.setProperty('--text-level', `${topDim.value}%`);
  if (Number(topDim.value) < 100) root.dataset.dim = '';
  else delete root.dataset.dim;
  clearTimeout(dimTimer);
  dimTimer = setTimeout(() => saveSettings({ textLevel: Number(topDim.value) }).catch((err) => toast(err.message, 'error')), 400);
});

// ---------- sidebar ----------
function renderSidebar(route) {
  document.querySelector('[data-nav="library"]').classList.toggle('active', route.name === 'library');
  document.querySelector('[data-nav="settings"]').classList.toggle('active', route.name === 'settings');
  document.querySelector('[data-nav="reading"]').classList.toggle('active', route.name === 'reading');
  document.querySelector('[data-nav="practice"]').classList.toggle('active', route.name === 'practice');
  const testLink = document.querySelector('[data-nav="test"]');
  testLink.hidden = !canTest();
  testLink.classList.toggle('active', route.name === 'test');
  const homeLink = document.querySelector('[data-nav="home"]');
  homeLink.hidden = !(isChild() || viewingChild());
  homeLink.classList.toggle('active', route.name === 'home');
  const dashLink = document.querySelector('[data-nav="dashboard"]');
  dashLink.hidden = !isAdmin();
  dashLink.classList.toggle('active', route.name === 'dashboard');
  const tgLink = document.querySelector('[data-nav="telegram"]');
  tgLink.hidden = !isAdmin();
  tgLink.classList.toggle('active', route.name === 'telegram');
  const subsLink = document.querySelector('[data-nav="subtitles"]');
  subsLink.hidden = !isAdmin();
  subsLink.classList.toggle('active', route.name === 'subtitles');
  const explainLink = document.querySelector('[data-nav="explanations"]');
  explainLink.hidden = !isAdmin();
  explainLink.classList.toggle('active', route.name === 'explanations');
  const vocabLink = document.querySelector('[data-nav="vocabulary"]');
  vocabLink.hidden = !isAdmin() || viewingChild();
  vocabLink.classList.toggle('active', route.name === 'vocabulary');
  for (const name of ['grammar', 'hours']) {
    const link = document.querySelector(`[data-nav="${name}"]`);
    link.hidden = !isAdmin() || viewingChild();
    link.classList.toggle('active', route.name === name);
  }
  const notesLink = document.querySelector('[data-nav="notes"]');
  notesLink.hidden = !isAdmin();
  notesLink.classList.toggle('active', route.name === 'notes');
  const tefLink = document.querySelector('[data-nav="tef"]');
  tefLink.hidden = !isAdmin() || viewingChild();
  tefLink.classList.toggle('active', route.name === 'tef');
  const tefTestsLink = document.querySelector('[data-nav="tef-tests"]');
  tefTestsLink.hidden = !isAdmin() || viewingChild();
  tefTestsLink.classList.toggle('active', route.name === 'tef-tests');
  const adminLink = document.querySelector('[data-nav="admin"]');
  adminLink.hidden = !isAdmin();
  adminLink.classList.toggle('active', route.name === 'admin');
  const unread = document.getElementById('admin-unread');
  unread.hidden = !state.unread;
  unread.textContent = state.unread ? String(state.unread) : '';
  for (const el of document.querySelectorAll('[data-page]')) el.hidden = !canSee(el.dataset.page);
  document.getElementById('settings-label').textContent = isAdmin() ? 'Settings & backup' : 'Settings';
  document.getElementById('account-name').textContent = state.me ? `${state.me.name}${isAdmin() ? ' (parent)' : ''}` : '';
  document.getElementById('add-video-btn').hidden = Boolean(state.me) && !canSee('library') && !canSee('playlists');
  const banner = document.getElementById('viewing-banner');
  banner.hidden = !viewingChild();
  if (viewingChild()) {
    banner.replaceChildren(
      h('span', {}, 'Viewing ', h('b', {}, `${state.actor.name}’s`), ' library'),
      h('button', { class: 'btn small', type: 'button', onclick: () => viewAs('') }, '← Back to mine'),
    );
  }
  const openList = route.name === 'playlist' ? route.id : route.list;
  drawSharedNav(document.getElementById('shared-nav'), openList);
  drawPlaylistNav(document.getElementById('playlist-nav'), openList);
}

/** The Admin opens a child's library (or '' for their own). */
export async function viewAs(userId) {
  setViewingAs(userId);
  try {
    await refresh();
  } catch (err) {
    toast(err.message, 'error');
  }
  location.hash = '#/library';
}

async function newPlaylist(videoIds = []) {
  // On a playlist's page, a new one goes in the same section unless you choose another.
  const route = parseRoute();
  const sectionId = (route.name === 'playlist' && state.playlists.find((p) => p.id === route.id)?.sectionId) || '';
  const fields = [
    { name: 'name', label: 'Name', placeholder: 'e.g. Listening practice', required: true },
    ...(state.sections.length ? [{ name: 'section', label: 'Section', value: sectionId, options: [{ value: '', label: 'No section' }, ...state.sections.map((s) => ({ value: s.id, label: s.name }))] }] : []),
  ];
  const values = await formDialog({ title: 'New playlist', fields, submit: 'Create' });
  if (!values?.name?.trim()) return null;
  try {
    const { playlist } = await api.createPlaylist(values.name.trim(), values.section);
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
    (v) => (filters.source === 'all' || v.source === filters.source) && (filters.language === 'all' || v.language === filters.language) && (filters.loops === 'all' || loopStatus(v) === filters.loops) && matchesSearch(v, q),
  );

  const chip = (value, label) =>
    h('button', { class: 'chip', type: 'button', 'aria-pressed': String(filters.source === value), onclick: () => { filters.source = value; renderLibrary(); } }, label);

  const header = h(
    'div',
    { class: 'page-header' },
    h('h1', {}, viewingChild() ? `${state.actor.name}’s library` : 'Library'),
    h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by source' }, chip('all', 'All'), chip('youtube', 'YouTube'), chip('drive', 'Google Drive'), chip('facebook', 'Facebook'), chip('upload', 'Uploaded')),
    loopFilter(filters.loops, (v) => { filters.loops = v; prefs.set('loopsFilter', v); renderLibrary(); }),
    langs.length
      ? h(
          'select',
          { class: 'chip', 'aria-label': 'Filter by language', onchange: (e) => { filters.language = e.target.value; prefs.set('languageFilter', filters.language); renderLibrary(); } },
          h('option', { value: 'all' }, 'All languages'),
          langs.map((l) => h('option', { value: l, selected: l === filters.language }, l)),
        )
      : null,
    h('p', { class: 'sub' }, `${videos.length} of ${state.videos.length} videos${q ? ` matching “${searchInput.value.trim()}”` : ''}`),
    layoutSwitch(),
  );

  if (!state.videos.length) {
    view.replaceChildren(
      header,
      h(
        'div',
        { class: 'empty' },
        h('h2', {}, viewingChild() ? `${state.actor.name}’s library is empty` : 'Your library is empty'),
        h('p', {}, isChild() ? 'Paste a YouTube, Google Drive or Facebook link, or import a YouTube playlist.' : 'Paste a YouTube, Google Drive or Facebook link, import a YouTube playlist, or upload a video from your computer.'),
        h('div', { class: 'controls', style: 'justify-content:center' },
          h('button', { class: 'btn primary', type: 'button', onclick: () => openAddDialog() }, '＋ Add a link'),
          isChild() ? null : h('button', { class: 'btn', type: 'button', onclick: () => openAddDialog({ tab: 'upload' }) }, '⬆ Upload a file'),
        ),
        state.sharedPlaylists.length ? h('p', { class: 'shared-note' }, 'Playlists shared with you are listed under “Shared with you”.') : null,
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
    v.earned ? h('span', { class: 'fun-tag', title: 'Fun time: plays when today’s tasks are done and minutes are left' }, '🎮 fun time') : null,
    v.language ? h('span', { class: 'lang' }, v.language) : null,
    v.author ? h('span', {}, v.author) : null,
    v.source === 'upload' && v.file ? h('span', {}, formatBytes(v.file.size)) : null,
    v.notes?.length ? h('span', {}, `${v.notes.length} note${v.notes.length > 1 ? 's' : ''}`) : null,
    v.loops?.length ? h('span', {}, `${v.loops.length} loop${v.loops.length > 1 ? 's' : ''}`) : null,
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
    item('✎ Rename', () => editVideo(v)),
    v.loops?.length ? item(v.loopsVerified ? '↩ Loops: mark as not checked' : '✓ Loops: mark as verified', () => toggleVerified(v)) : null,
    v.loops?.length && canTest() ? item(v.testEligible ? '↩ Test: remove from eligible' : '🎓 Test: mark as eligible', () => toggleEligible(v)) : null,
    v.url ? item(`↗ ${OPEN_LABEL[v.source]}`, () => window.open(v.url, '_blank', 'noopener')) : null,
    item('🗑 Delete', () => deleteVideo(v)),
  );
  return h('div', { class: 'menu' }, btn, list);
}

async function toggleVerified(v) {
  try {
    await api.setLoopsVerified(v.id, !v.loopsVerified);
    await refresh();
    toast(v.loopsVerified ? 'Marked as not checked.' : 'Loops marked as verified.');
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function toggleEligible(v) {
  try {
    await api.setTestEligible(v.id, !v.testEligible);
    await refresh();
    toast(v.testEligible ? 'Removed from the test eligible videos.' : 'Test eligible: it is listed under “What to test”.');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function editVideo(v) {
  if (v.kind) return editFileDialog(v);
  return renameVideoDialog(v);
}

async function deleteVideo(v) {
  const inLists = state.playlists.filter((p) => p.videoIds.includes(v.id)).length;
  const ok = await confirmDialog({
    title: 'Delete video?',
    message:
      `“${v.title}” will be removed from your library${inLists ? ` and from ${inLists} playlist(s)` : ''}, with its notes.` +
      (v.source === 'upload' ? ' The uploaded file will be deleted from the data folder.' : ` The video itself stays on ${SOURCE_LABEL[v.source]}.`),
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
            groupsOf(state.playlists, state.sections).filter((g) => g.playlists.length).flatMap(({ section, playlists }) => [section ? h('h3', { class: 'rows-section' }, section.name) : null, ...playlists.map((p) => {
              const already = videoIds.every((id) => p.videoIds.includes(id));
              return h('button', { class: 'btn', type: 'button', style: 'justify-content:space-between', disabled: already, onclick: () => close(p.id) }, p.name, h('span', { class: 'muted' }, already ? 'already added' : countItems(p.videoIds.map(videoById).filter(Boolean))));
            })]),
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
  if (p.readonly) return renderSharedPlaylist(p, videos);
  const rows = playlistRows(videos);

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
    h('button', { class: 'btn', type: 'button', title: isChild() ? 'Add a picture, PDF or audio file from Google Drive' : 'Add pictures, PDFs or audio files. You can also drop them on this page.', onclick: () => addFilesDialog(p.id) }, '＋ Picture, PDF or audio'),
    h('button', { class: 'btn danger', type: 'button', onclick: () => deletePlaylist(p) }, 'Delete playlist'),
    sectionPicker(p),
    isAdmin() ? shareSwitch(p) : null,
    videos.length ? playlistFilter(() => renderPlaylist(id)) : null,
    h('p', { class: 'sub' }, `${rows.length < videos.length ? `${rows.length} of ` : ''}${countItems(videos)} · drag ⠿ to reorder`),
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
    view.replaceChildren(...[header, sync].filter(Boolean), h('div', { class: 'empty' }, h('h2', {}, 'This playlist is empty'), h('p', {}, `Add videos from your library, add a new one, or add pictures, PDFs and audio files${isChild() ? ' from Google Drive' : ''}.`)));
    return;
  }

  const list = h(
    'ol',
    { class: 'rows', id: 'playlist-rows' },
    rows.map(([v, place], i) =>
      h(
        'li',
        { class: 'row', dataset: { id: v.id } },
        h('span', { class: 'handle', title: 'Drag to reorder', 'aria-hidden': 'true' }, '⠿'),
        h('span', { class: 'index' }, String(place + 1)),
        thumbnail(v, { badge: false, tag: 'a', href: `#/watch/${v.id}?list=${p.id}`, 'aria-label': `Play ${v.title}` }),
        h('div', { style: 'min-width:0' }, h('div', { class: 'row-title' }, v.title), h('div', { class: 'card-meta' }, typeBadges(v), v.language ? h('span', { class: 'lang' }, v.language) : null, v.about ? h('span', { class: 'row-about', title: v.about }, v.about) : null)),
        h(
          'div',
          { class: 'row-actions' },
          h('button', { class: 'icon-btn', type: 'button', title: 'Move up', 'aria-label': `Move ${v.title} up`, disabled: i === 0, onclick: () => move(i, i - 1) }, '↑'),
          h('button', { class: 'icon-btn', type: 'button', title: 'Move down', 'aria-label': `Move ${v.title} down`, disabled: i === rows.length - 1, onclick: () => move(i, i + 1) }, '↓'),
          h('button', { class: 'icon-btn', type: 'button', title: v.kind ? 'Edit the title and note' : 'Rename', 'aria-label': `${v.kind ? 'Edit' : 'Rename'} ${v.title}`, onclick: () => editVideo(v) }, '✎'),
          h('button', { class: 'icon-btn', type: 'button', title: 'Remove from playlist', 'aria-label': `Remove ${v.title} from playlist`, onclick: () => removeFromPlaylist(p, v) }, '✕'),
        ),
      ),
    ),
  );

  /** Saves a new order of the rows shown; videos the filter hides keep their place. */
  async function saveOrder(shown) {
    const moved = new Set(shown);
    let next = 0;
    const ids = p.videoIds.map((x) => (moved.has(x) ? shown[next++] : x));
    try {
      await api.updatePlaylist(p.id, { videoIds: ids });
    } catch (err) {
      toast(err.message, 'error');
    }
    await refresh();
  }
  function move(from, to) {
    const ids = rows.map(([v]) => v.id);
    const [item] = ids.splice(from, 1);
    ids.splice(to, 0, item);
    saveOrder(ids);
  }

  view.replaceChildren(...[header, sync, rows.length ? list : nothingLeft()].filter(Boolean));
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

/** Admin only: may the (other) children see this playlist? */
function shareSwitch(p) {
  const box = h('input', {
    type: 'checkbox',
    checked: Boolean(p.shared),
    onchange: async (e) => {
      try {
        await api.updatePlaylist(p.id, { shared: e.target.checked });
        toast(e.target.checked ? 'Shared: the children can see this playlist.' : 'This playlist is private again.');
        await refresh();
      } catch (err) {
        e.target.checked = !e.target.checked;
        toast(err.message, 'error');
      }
    },
  });
  return h('label', { class: 'switch', title: 'Shared playlists are read-only for the others' }, box, h('span', {}, viewingChild() ? `Brothers and sisters of ${state.actor.name} can see it` : 'Children can see it'));
}

/** A playlist someone else shared: play it, nothing to edit. */
function renderSharedPlaylist(p, videos) {
  const rows = playlistRows(videos);
  view.replaceChildren(
    h(
      'div',
      { class: 'page-header' },
      h('h1', {}, p.name),
      h('a', { class: `btn primary${videos.length ? '' : ' disabled'}`, href: videos.length ? `#/watch/${videos[0].id}?list=${p.id}` : null, 'aria-disabled': videos.length ? null : 'true' }, '▶ Play all'),
      videos.length ? playlistFilter(() => renderSharedPlaylist(p, videos)) : null,
      h('p', { class: 'sub' }, `Shared by ${p.owner.name} · ${rows.length < videos.length ? `${rows.length} of ` : ''}${countItems(videos)} · notes and loops you add are saved in your own library`),
      p.earned ? h('p', { class: 'sub' }, '🎮 Fun-time playlist: it opens when today’s tasks are done, and uses your fun-time minutes while a video plays.') : null,
    ),
    videos.length && !rows.length ? nothingLeft() : videos.length
      ? h(
          'ol',
          { class: 'rows readonly' },
          rows.map(([v, place]) =>
            h(
              'li',
              { class: 'row' },
              h('span', { class: 'index' }, String(place + 1)),
              thumbnail(v, { badge: false, tag: 'a', href: `#/watch/${v.id}?list=${p.id}`, 'aria-label': `Play ${v.title}` }),
              h('div', { style: 'min-width:0' }, h('div', { class: 'row-title' }, v.title), h('div', { class: 'card-meta' }, typeBadges(v), v.language ? h('span', { class: 'lang' }, v.language) : null, v.about ? h('span', { class: 'row-about', title: v.about }, v.about) : null)),
            ),
          ),
        )
      : h('div', { class: 'empty' }, h('h2', {}, 'This playlist is empty')),
  );
}

/** Pictures, PDFs and audio that are in this playlist and in no other: removing them deletes them. */
const onlyHere = (p, videos) => videos.filter((v) => v?.kind && !state.playlists.some((x) => x.id !== p.id && x.videoIds.includes(v.id)));
const fateOf = (v) => (v.source === 'upload' ? 'The uploaded file will be deleted.' : 'The file itself stays in Google Drive.');

async function removeFromPlaylist(p, v) {
  const last = onlyHere(p, [v]).length > 0;
  if (last && !(await confirmDialog({ title: 'Remove this file?', message: `“${v.title}” is in no other playlist, so it will be deleted from Owntube with its note${v.kind === 'audio' ? 's and loops' : ''}. ${fateOf(v)}`, confirm: 'Remove' }))) return;
  try {
    await api.removeFromPlaylist(p.id, v.id);
    await refresh();
    toast(v.kind ? `Removed “${v.title}”.` : p.youtubeListId ? `Removed and skipped “${v.title}”. It stays in your library.` : `Removed “${v.title}” from the playlist. It stays in your library.`);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function deletePlaylist(p) {
  const lost = onlyHere(p, p.videoIds.map(videoById)).length;
  const ok = await confirmDialog({ title: 'Delete playlist?', message: `“${p.name}” will be deleted. The videos stay in your library.${lost ? ` ${lost} picture(s), PDF(s) or audio file(s) that are only in this playlist will be deleted with it.` : ''}` });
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
  // Also the pictures, PDFs and audio of your other playlists.
  const candidates = [...state.videos, ...state.files].filter((v) => !p.videoIds.includes(v.id));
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
      return h('li', { dataset: { text: `${v.title} ${v.language}`.toLowerCase() } }, h('label', {}, box, thumbnail(v, { badge: false }), h('span', { class: 'pick-title' }, v.title, h('small', {}, [v.kind && KIND_LABEL[v.kind], SOURCE_LABEL[v.source], v.language].filter(Boolean).join(' · ')))));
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


// ---------- settings: layout, backup, phone access ----------
let lastImport = ''; // shown again after the page re-renders with the new data
function renderSettings() {
  const fileInput = h('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Owntube export file' });
  const modeMerge = h('input', { type: 'radio', name: 'import-mode', value: 'merge', checked: true });
  const modeReplace = h('input', { type: 'radio', name: 'import-mode', value: 'replace' });
  const result = h('p', { class: lastImport ? 'hint ok' : 'hint', 'aria-live': 'polite' }, lastImport);
  const importBtn = h('button', { class: 'btn primary', type: 'submit' }, 'Import');

  async function doImport(e) {
    e.preventDefault();
    const file = fileInput.files[0];
    if (!file) return toast('Choose an Owntube export file (.json) first.', 'warn');
    if (file.size > 25 * 1024 * 1024) return toast('That file is too big to be an Owntube export (over 25 MB).', 'error');
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      return toast('That file is not a valid export: it could not be read as JSON.', 'error');
    }
    const mode = modeReplace.checked ? 'replace' : 'merge';
    if (mode === 'replace') {
      const ok = await confirmDialog({
        title: 'Replace your library?',
        message: `Your current ${state.videos.length} videos and ${state.playlists.length} playlists will be replaced by the file’s contents. A copy of the current library is kept in the data folder first.`,
        confirm: 'Replace',
      });
      if (!ok) return;
    }
    importBtn.disabled = true;
    try {
      const r = await api.importData(data, mode);
      const parts =
        mode === 'replace'
          ? [`Libraries replaced: ${r.videosAdded} videos, ${r.playlistsAdded} playlists, ${r.textsAdded || 0} reading texts.`]
          : [`Added ${r.videosAdded} videos, ${r.playlistsAdded} playlists, ${r.notesAdded} notes, ${r.loopsAdded} saved loops, ${r.textsAdded || 0} reading texts and ${r.resultsAdded || 0} scores. Nothing was deleted.`];
      if (r.children?.created) parts.push(`${r.children.created} child account(s) were created, turned off: set a password for each on the Family page and turn them on.`);
      if (r.skipped) parts.push(`${r.skipped} entries in the file were not valid and were skipped.`);
      if (r.missingFiles) parts.push(`${r.missingFiles} uploaded file(s) are not on this computer yet: copy the folders data/uploads (videos) and data/files (pictures, PDFs, audio) from the old one, or add a picture, PDF or audio file again with ✎ › Replace the file.`);
      lastImport = parts.join(' ');
      toast(mode === 'replace' ? 'Library replaced.' : 'Import finished.');
      await refresh(); // re-renders this page with the result
    } catch (err) {
      result.className = 'hint';
      toast(err.message, 'error');
    } finally {
      importBtn.disabled = false;
    }
  }

  const uploads = [...state.videos, ...state.files].filter((v) => v.source === 'upload');
  const lan = state.lanUrls || [];
  const layoutPanel = h('section', { class: 'panel' }, h('h3', {}, 'Page layout'), h('p', { class: 'muted' }, 'Auto chooses from your screen size. Pick Desktop, iPad or Mobile to force that layout in this browser.'), layoutSwitch());
  const screenGroup = settingsGroup('Screen', layoutPanel, focusPanel());
  if (!isAdmin() || viewingChild()) {
    view.replaceChildren(
      h('div', { class: 'page-header' }, h('h1', {}, 'Settings')),
      h(
        'div',
        { class: 'settings' },
        screenGroup,
        settingsGroup('Loops and keys', ...studyPanels()),
        settingsGroup(
          viewingChild() ? 'Backup' : 'Account',
          viewingChild()
            ? h('section', { class: 'panel' }, h('h3', {}, 'Backup'), h('p', {}, 'Export and import are on your own Settings page. One export file holds the whole family.'), h('button', { class: 'btn', type: 'button', onclick: () => viewAs('').then(() => (location.hash = '#/settings')) }, '← Back to my settings'))
            : passwordPanel(),
        ),
      ),
    );
    return;
  }
  const backupPanels = [
      h(
        'section',
        { class: 'panel' },
        h('h3', {}, 'Export'),
        h('p', {}, `Download one file with your ${state.videos.length} videos, ${state.playlists.length} playlists, notes, saved loops, reading texts and scores, and the same for each child’s account (${state.children?.length || 0}). Passwords are not included.`),
        h('p', { class: 'muted' }, uploads.length ? `Your ${uploads.length} uploaded file(s) are not inside this file, only their names and paths. To move them too, copy the folders data/uploads (videos) and data/files (pictures, PDFs, audio), with data/thumbnails and data/subtitles.` : 'Uploaded files are not inside this file, only their names and paths.'),
        h('div', { class: 'controls' }, h('a', { class: 'btn primary', href: '/api/export', download: '' }, '⬇ Export data')),
      ),
      h(
        'section',
        { class: 'panel' },
        h('h3', {}, 'Import'),
        h(
          'form',
          { class: 'import-form', onsubmit: doImport },
          fileInput,
          h('label', { class: 'switch' }, modeMerge, h('span', {}, h('b', {}, 'Merge'), ' (recommended): add what’s missing, keep everything you have')),
          h('label', { class: 'switch' }, modeReplace, h('span', {}, h('b', {}, 'Replace'), ': make the library exactly like the file')),
          h('div', { class: 'controls' }, importBtn),
          result,
        ),
      ),
  ];
  const devicePanels = [
      extensionPanel(),
      h(
        'section',
        { class: 'panel' },
        h('h3', {}, 'Phone & iPad'),
        lan.length
          ? [
              h('p', {}, 'Phone / iPad access is on. On a device on the same Wi-Fi, open:'),
              h('ul', {}, lan.map((u) => h('li', {}, h('code', {}, u)))),
              h('p', { class: 'muted' }, state.pinRequired ? 'Other devices ask for your PIN once.' : 'Warning: no PIN is set, so anyone on this Wi-Fi can open and change your library. See the README to set ACCESS_PIN.'),
            ]
          : [
              h('p', {}, 'Owntube only accepts connections from this computer right now (private mode).'),
              h('p', { class: 'muted' }, 'To watch on your phone or iPad over your home Wi-Fi, stop Owntube (Ctrl+C) and start it with:'),
              h('pre', { class: 'code' }, '$env:ACCESS_PIN="4821"; npm.cmd run start:lan'),
              h('p', { class: 'muted' }, 'Choose your own PIN. The terminal then shows the address to open on the phone. Details are in the README, “Phone and iPad”.'),
            ],
      ),
      h(
        'section',
        { class: 'panel' },
        h('h3', {}, 'Telegram import'),
        state.telegram?.enabled
          ? [
              h('p', {}, `On. Send a YouTube or Facebook link to your Owntube bot in Telegram and it is added to the playlist “${state.telegram.playlist}”.`),
              h('p', { class: 'muted' }, 'Only your own Telegram account is listened to. New videos show up here within about 20 seconds.'),
            ]
          : [h('p', {}, 'Off. Turn it on to add videos by sending links to your own Telegram bot, for example from your phone.')],
        h('div', { class: 'controls' }, h('a', { class: 'btn', href: '#/telegram' }, '✈ Set up bots for you and the children')),
      ),
  ];
  view.replaceChildren(
    h('div', { class: 'page-header' }, h('h1', {}, 'Settings & backup')),
    h(
      'div',
      { class: 'settings' },
      screenGroup,
      settingsGroup('Loops and keys', ...studyPanels(), drivePanel(), captionLoopsPanel()),
      settingsGroup('Phone and devices', ...devicePanels),
      settingsGroup('Account and backup', passwordPanel(), ...backupPanels, grammarPanel()),
    ),
  );
}

/** Download the Chrome extension, with its version and how to install it. */
function extensionPanel() {
  const version = h('b', {}, '…');
  api.extVersion().then((r) => (version.textContent = r.version)).catch((err) => (version.textContent = err.message));
  return h(
    'section',
    { class: 'panel' },
    h('h3', {}, 'Chrome extension'),
    h('p', {}, 'For a child’s Chrome: time per website, closing practice sites, and “Still there?” checks. For your own Chrome: it can save Google’s explanations (', h('a', { href: '#/explanations' }, '💡 Explanations'), ') and take the pictures of video notes without a sharing bar. Version ', version, '.'),
    h('div', { class: 'controls' }, h('a', { class: 'btn primary', href: '/api/admin/extension/download', download: '' }, '⬇ Download extension')),
    h(
      'ol',
      { class: 'steps' },
      h('li', {}, 'On the child’s computer, log in to Owntube as yourself, open this page and download it.'),
      h('li', {}, 'Right-click the file › Extract All, to a folder that stays there (not Downloads if you clean it up).'),
      h('li', {}, 'In Chrome open ', h('code', {}, 'chrome://extensions'), ' and switch on Developer mode (top right).'),
      h('li', {}, 'Press Load unpacked and choose the ', h('code', {}, 'owntube-extension'), ' folder inside.'),
      h('li', {}, 'First time only: make a token on the ', h('a', { href: '#/admin' }, 'Family page'), ' and paste it in the extension’s settings. Then log out of Owntube there.'),
    ),
    h('p', { class: 'muted' }, 'To update: extract the new file over the same folder (replace the files), then press ↻ on the extension in chrome://extensions. The token stays.'),
  );
}

/** Change your own password. */
function passwordPanel() {
  const current = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const next = h('input', { type: 'password', autocomplete: 'new-password', minlength: 8, required: true });
  const again = h('input', { type: 'password', autocomplete: 'new-password', minlength: 8, required: true });
  return h(
    'section',
    { class: 'panel' },
    h('h3', {}, 'Your account'),
    h('p', {}, `Logged in as ${state.me?.name} (${state.me?.email}).`),
    h(
      'form',
      {
        class: 'import-form',
        onsubmit: async (e) => {
          e.preventDefault();
          if (next.value !== again.value) return toast('The two new passwords are not the same.', 'error');
          try {
            await api.changePassword(current.value, next.value);
            e.target.reset();
            toast('Password changed. Other devices need to log in again.');
          } catch (err) {
            toast(err.message, 'error');
          }
        },
      },
      h('label', { class: 'field' }, h('span', {}, 'Current password'), current),
      h('label', { class: 'field' }, h('span', {}, 'New password (at least 8 characters)'), next),
      h('label', { class: 'field' }, h('span', {}, 'New password again'), again),
      h('div', { class: 'controls' }, h('button', { class: 'btn', type: 'submit' }, 'Change password')),
    ),
  );
}

// ---------- drop files on a playlist page ----------
const dropList = (e) => {
  if (isChild() || !e.dataTransfer?.types.includes('Files') || document.querySelector('dialog[open]')) return null;
  const route = parseRoute();
  return state.playlists.find((p) => route.name === 'playlist' && p.id === route.id) || null;
};
window.addEventListener('dragover', (e) => {
  const list = dropList(e);
  view.classList.toggle('drop-here', Boolean(list));
  if (list) e.preventDefault();
});
window.addEventListener('dragleave', (e) => e.relatedTarget || view.classList.remove('drop-here'));
window.addEventListener('drop', (e) => {
  const list = dropList(e);
  view.classList.remove('drop-here');
  if (!list) return;
  e.preventDefault();
  addFilesDialog(list.id, [...e.dataTransfer.files]);
});

// ---------- start ----------
document.getElementById('add-video-btn').addEventListener('click', () => {
  const route = parseRoute();
  openAddDialog({ playlistId: route.name === 'playlist' ? route.id : undefined });
});
document.getElementById('new-playlist-btn').addEventListener('click', async () => {
  const p = await newPlaylist();
  if (p) location.hash = `#/playlist/${p.id}`;
});
document.getElementById('new-section-btn').addEventListener('click', newSection);
searchInput.addEventListener(
  'input',
  debounce(() => {
    if (parseRoute().name !== 'library') location.hash = '#/library';
    else renderLibrary();
  }, 150),
);
initAddDialog();
watchForChanges();

refresh()
  .then(() => {
    initTef({ watching: () => watching, showTest: () => render() });
    render();
    resumePractice(); // a practice clock that was running before a reload
  })
  .catch((err) => {
    view.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Could not load your library'), h('p', {}, err.message)));
  });
