// Owntube Phone: signing in, the three tabs and moving between screens.
import { state, refresh, onChange, videoById, watchForChanges, isAdmin } from '/js/state.js';
import { setViewingAs } from '/js/api.js';
import { h, toast, openModal, prefs, isPage } from '/js/ui.js';
import { renderTest, leaveTest, canTest } from '/js/test.js';
import { loopsFor } from '/js/test-core.js';
import { renderVocab } from '/js/vocab.js';
import { renderNotes } from '/js/notes.js';
import { watchDrive } from '/js/drive-status.js';
import { icon } from './icons.js';
import { renderLists, renderPlaylist } from './lists.js';
import { renderPlayer } from './player-screen.js';
import { renderFile } from './file-screen.js';
import { renderDashboard } from './dashboard.js';
import { clearAndReload, isOutdated, runningVersion, watchVersion } from './version.js';

const view = document.getElementById('view');
const tabs = document.getElementById('tabs');
let leave = null; // cleans up the screen that is shown

// ---------- signing in ----------

/** What Owntube wants first: 'pin', 'login' or null. Throws when it can't be reached. */
async function needs() {
  const res = await fetch('/api/library/rev');
  if (res.ok) return null;
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) return body.login ? 'login' : 'pin';
  throw new Error(body.error || 'Owntube is not answering right now.');
}

function signIn(kind) {
  tabs.hidden = true;
  document.body.dataset.screen = 'signin';
  const error = h('p', { class: 'error', role: 'alert' });
  const button = h('button', { class: 'btn primary wide', type: 'submit' }, kind === 'pin' ? 'Continue' : 'Log in');
  const fields =
    kind === 'pin'
      ? [h('input', { name: 'pin', type: 'password', inputmode: 'numeric', autocomplete: 'off', placeholder: 'PIN', 'aria-label': 'PIN', required: true })]
      : [
          h('input', { name: 'email', type: 'email', autocomplete: 'username', autocapitalize: 'off', placeholder: 'Email', 'aria-label': 'Email', required: true }),
          h('input', { name: 'password', type: 'password', autocomplete: 'current-password', placeholder: 'Password', 'aria-label': 'Password', required: true }),
        ];
  const form = h(
    'form',
    {
      class: 'signin',
      onsubmit: async (e) => {
        e.preventDefault();
        button.disabled = true;
        error.textContent = '';
        try {
          const res = await fetch(kind === 'pin' ? '/pin' : '/login', { method: 'POST', body: new URLSearchParams(new FormData(form)) });
          if (res.status === 429) error.textContent = 'Too many tries. Wait a few minutes and try again.';
          else if (res.status === 401) error.textContent = kind === 'pin' ? 'That PIN is not right.' : 'That email and password don’t match.';
          else if (!res.ok) error.textContent = 'Owntube is not answering right now. Try again in a minute.';
          else return await start();
        } catch {
          error.textContent = 'No connection. Check your internet and try again.';
        }
        button.disabled = false;
      },
    },
    h('img', { src: '/icon-192.png', alt: '', width: 84, height: 84 }),
    h('h1', {}, 'Owntube'),
    h('p', { class: 'muted' }, kind === 'pin' ? 'Enter your Owntube PIN.' : 'Use the same login as on the Owntube website.'),
    h('div', { class: 'card fields' }, fields),
    error,
    button,
  );
  view.replaceChildren(form);
}

function noConnection(message) {
  tabs.hidden = true;
  view.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Can’t reach Owntube'), h('p', {}, message), h('button', { class: 'btn primary', type: 'button', onclick: start }, 'Try again')));
}

let listening = false;
async function start() {
  try {
    const first = await needs();
    if (first) return signIn(first);
    setViewingAs(''); // always your own library here
    await refresh();
  } catch (err) {
    return noConnection(err instanceof TypeError ? 'Check your internet connection.' : err.message);
  }
  if (location.pathname !== '/') history.replaceState(null, '', `/${location.hash}`);
  // Picking the meaning needs no keyboard: the best first choice on a phone.
  if (prefs.get('testMode', null) === null && (state.me?.testModes || []).includes('meaning') && state.videos.some((v) => loopsFor(v, 'meaning').length)) prefs.set('testMode', 'meaning');
  if (!listening) {
    listening = true;
    watchForChanges(60_000);
    watchDrive();
    onChange(() => document.body.dataset.screen === 'lists' && show());
    window.addEventListener('hashchange', show);
  }
  show();
}

// ---------- screens ----------

const TABS = [
  ['play', 'Play', 'play', () => true],
  ['test', 'Test', 'test', canTest],
  ['words', 'Words', 'words', isAdmin],
  ['dash', 'Dashboard', 'dash', isAdmin],
];

function drawTabs(current) {
  const shown = TABS.filter(([, , , on]) => on());
  tabs.hidden = shown.length < 2;
  tabs.replaceChildren(...shown.map(([key, label, pic]) => h('a', { href: `#/${key}`, class: key === current ? 'on' : '', 'aria-current': key === current ? 'page' : null }, icon(pic), label)));
}

function show() {
  leave?.();
  leave = null;
  if (isOutdated()) return location.reload(); // moving to another screen: a good moment
  leaveTest();
  const [route, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  let [name, id] = route.split('/').map(decodeURIComponent);
  if (name === 'subtitles') {
    // The shared test page links there; reading subtitles is done on the website.
    toast('Open Owntube on your computer to read or type subtitles.', 'info');
    location.replace('#/test');
    return;
  }
  if ((name === 'test' && !canTest()) || (['dash', 'words'].includes(name) && !isAdmin()) || !['play', 'v', 'test', 'words', 'dash', 'notes'].includes(name)) name = 'play';
  drawTabs(['v', 'notes'].includes(name) ? 'play' : name);
  const header = (title) => h('header', { class: 'top' }, h('h1', {}, title), h('button', { class: 'round', type: 'button', 'aria-label': 'Your account', onclick: account }, icon('more')));
  document.body.dataset.screen = name === 'v' ? 'player' : name === 'play' ? 'lists' : name;
  if (name === 'v') {
    // From a word or a note: its loop, else its time.
    const loop = new URLSearchParams(query).get('loop');
    const at = Number(new URLSearchParams(query).get('at'));
    if (loop && videoById(id)?.loops?.some((l) => l.id === loop)) {
      prefs.set(`phoneLoop:${id}`, loop);
      prefs.set(`phoneMode:${id}`, 'loops');
    } else if (at > 0) {
      prefs.set(`pos:${id}`, at);
      prefs.set(`phoneMode:${id}`, 'whole');
    }
    leave = (isPage(videoById(id)) ? renderFile : renderPlayer)(view, id, new URLSearchParams(query).get('list'));
  } else if (name === 'test') {
    const body = h('div', { class: 'test' });
    view.replaceChildren(body);
    renderTest(body, { id });
  } else if (name === 'words') {
    const body = h('div', { class: 'test' });
    view.replaceChildren(body);
    renderVocab(body, { route: 'v', header: header('Words') });
  } else if (name === 'notes') {
    const body = h('div');
    view.replaceChildren(h('header', { class: 'top sub' }, h('a', { class: 'round', href: '#/play', 'aria-label': 'Back' }, icon('back')), h('h1', {}, 'Notes')), body);
    renderNotes(body, { route: 'v', header: '' });
  } else if (name === 'dash') leave = renderDashboard(view, header('Dashboard'));
  else if (id) renderPlaylist(view, id);
  else renderLists(view, header('Play'));
  if (document.body.dataset.at !== location.hash) window.scrollTo(0, 0);
  document.body.dataset.at = location.hash;
}

function account() {
  const version = h('p', { class: 'muted version' });
  runningVersion().then((v) => (version.textContent = v ? `Version ${v}` : ''));
  const installed = window.navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  openModal((close) =>
    h(
      'div',
      { class: 'sheet-body' },
      h('h2', {}, state.me.name),
      h('p', { class: 'muted' }, state.me.email),
      installed ? null : h('p', { class: 'card note' }, h('b', {}, 'Put it on your Home Screen: '), 'in Safari tap Share, then “Add to Home Screen”. It then opens full screen like an app.'),
      h('p', { class: 'muted' }, 'To add videos, make loops or change family settings, use the Owntube website.'),
      h('button', { class: 'btn wide', type: 'button', onclick: (e) => {
        e.currentTarget.disabled = true;
        e.currentTarget.textContent = 'Loading the newest version…';
        clearAndReload();
      } }, 'Clear cache and reload'),
      h('button', { class: 'btn wide danger', type: 'button', onclick: async () => {
        await fetch('/logout', { method: 'POST' }).catch(() => {});
        location.replace('/');
      } }, 'Log out'),
      h('button', { class: 'btn wide', type: 'button', onclick: () => close() }, 'Close'),
      version,
    ),
  );
}

// A video or a test is never interrupted: there the new version comes when you
// go to another screen.
watchVersion(() => {
  if (['lists', 'dash'].includes(document.body.dataset.screen) && !document.querySelector('dialog[open]')) location.reload();
});
start();
