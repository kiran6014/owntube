// Notes on videos: one note as a row (under the video, on the 📝 Notes page and in the
// phone app), and that page, which lists and searches the notes of all videos.
import { api } from './api.js';
import { confirmDialog, formDialog, formatTime, h, openModal, thumbnail, toast } from './ui.js';
import { isAdmin, state, viewingChild } from './state.js';
import { wordForm } from './vocab-form.js';
import { fold, suggest } from './vocab-core.js';
import { driveIcon, lookAtDrive } from './drive-status.js';

/** Pictures and vocabulary are the parent's own. */
const mine = () => isAdmin() && !viewingChild();
const pictureUrl = (note) => `/api/admin/notes/${encodeURIComponent(note.id)}/picture`;
export const sortNotes = (notes) => notes.sort((x, y) => (x.time ?? Infinity) - (y.time ?? Infinity));

function openPicture(note, title) {
  openModal((close) => h('div', { class: 'dialog-body note-view' },
    h('img', { src: pictureUrl(note), alt: note.text || `Picture from “${title}”` }),
    note.text ? h('p', {}, note.text) : null,
    note.line ? lineView(note.line) : null,
    h('p', { class: 'muted small' }, `In OneDrive: ${note.picture.path}`),
    h('footer', { class: 'dialog-footer' }, h('button', { class: 'btn', type: 'button', autofocus: true, onclick: () => close() }, 'Close'))));
  document.getElementById('modal').classList.add('wide');
  document.getElementById('modal').addEventListener('close', (e) => e.target.classList.remove('wide'), { once: true });
}

const lineView = ({ fr, en }) => h('p', { class: 'note-line' }, fr ? h('span', { lang: 'fr' }, fr) : null, fr && en ? ' ' : null, en ? h('span', { class: 'muted' }, en) : null);

/**
 * One note as a list row. jump: what the time does here, a function, or an address
 * for a link; onChange(note or null) after it was changed or deleted.
 */
export function noteRow(video, note, { jump = null, onChange }) {
  const time = note.time === null ? '—' : formatTime(note.time);
  const act = async (fn) => {
    try {
      await fn();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const word = h('button', { class: 'icon-btn', type: 'button', title: 'Add a word to the vocabulary (select it in the note first, or type it)', 'aria-label': 'Add a word to the vocabulary', onclick: () => {
    const s = getSelection();
    const chosen = s.rangeCount && !s.isCollapsed && row.contains(s.getRangeAt(0).commonAncestorContainer) ? s.toString().replace(/\s+/g, ' ').trim().slice(0, 200) : '';
    const line = note.line || { fr: '', en: '' };
    const usage = line.fr ? { fr: line.fr, en: line.en, videoId: video.id, loopId: line.loopId, at: note.time || 0 } : null;
    wordForm({ start: { ...(chosen ? suggest(chosen, '', line) : {}), usage } }).then((w) => w && toast(`“${w.fr}” is in your vocabulary.`));
  } }, '🔤');
  word.addEventListener('pointerdown', (e) => e.preventDefault()); // keeps the selection
  const picture = note.picture && mine()
    ? h('button', { class: 'note-picture', type: 'button', title: 'Show it larger', 'aria-label': `Picture at ${time}`, onclick: () => openPicture(note, video.title) },
        h('img', { src: pictureUrl(note), alt: '', loading: 'lazy', decoding: 'async', onerror: (e) => {
          e.target.replaceWith(h('span', { class: 'note-missing' }, '🖼 Not reachable in OneDrive'));
          lookAtDrive(true, true);
        } }))
    : null;
  const row = h('li', { class: 'note', dataset: { id: note.id } },
    typeof jump === 'string' && note.time !== null
      ? h('a', { class: 'time-link time', href: jump, title: 'Open the video here' }, time)
      : h('button', { class: 'time-link time', type: 'button', disabled: note.time === null || !jump, title: 'Jump here', onclick: () => jump(note.time) }, time),
    h('div', { class: 'note-body' }, picture, note.text ? h('span', { class: 'text' }, note.text) : null, note.line ? lineView(note.line) : null),
    h('div', { class: 'note-actions' },
      mine() ? word : null,
      h('button', { class: 'icon-btn', type: 'button', title: 'Change the text', 'aria-label': `Change the note at ${time}`, onclick: async () => {
        const v = await formDialog({ title: `Note at ${time}`, fields: [{ name: 'text', label: 'Text', value: note.text, multiline: true, maxlength: 2000 }] });
        if (v) act(async () => onChange(Object.assign(note, (await api.updateNote(video.id, note.id, { text: v.text })).note)));
      } }, '✎'),
      h('button', { class: 'icon-btn', type: 'button', title: 'Delete note', 'aria-label': `Delete the note at ${time}`, onclick: async () => {
        if (note.picture && !(await confirmDialog({ title: 'Delete this note?', message: 'Its picture goes to the recycle bin of your OneDrive.' }))) return;
        act(async () => {
          const { left } = await api.deleteNote(video.id, note.id);
          if (left) toast(left, 'warn', 9000);
          onChange(null);
        });
      } }, '✕')));
  return row;
}

// ---------- the 📝 Notes page ----------

const PAGE = 100; // notes shown at a time
let shown = null; // the page on screen: { host, root, draw }

/** route: where videos open ("watch", or "v" in the phone app). header: shown instead of the page's own title. */
export function renderNotes(host, { route = 'watch', header = null } = {}) {
  // The library is loaded again whenever something was saved: what you searched stays.
  if (shown?.host === host && host.contains(shown.root)) return shown.draw();
  let query = '';
  let only = false; // with a picture
  let limit = PAGE;
  const list = h('div', { class: 'notes-groups' });
  const info = h('p', { class: 'muted small', role: 'status' });
  const more = h('button', { class: 'btn', type: 'button', onclick: () => { limit += PAGE; draw(); } }, 'Show more');
  const search = h('input', { type: 'search', placeholder: 'Search your notes', 'aria-label': 'Search your notes', autocomplete: 'off', oninput: () => { query = search.value; limit = PAGE; draw(); } });
  const pictures = h('button', { class: 'chip', type: 'button', 'aria-pressed': 'false', onclick: () => {
    only = !only;
    pictures.setAttribute('aria-pressed', String(only));
    limit = PAGE;
    draw();
  } }, '🖼 With a picture');
  const root = h('div', { class: 'notes-page' },
    header ?? h('div', { class: 'page-header' }, h('h1', {}, '📝 Notes'), h('p', { class: 'sub' }, 'The notes of all your videos.')),
    h('div', { class: 'notes-find' }, search, pictures, route === 'watch' ? null : driveIcon()), info, list, more);
  shown = { host, root, draw };
  host.replaceChildren(root);

  function draw() {
    const wanted = fold(query);
    const groups = [...state.videos, ...state.files]
      .map((video) => {
        const title = fold(video.title).includes(wanted);
        return { video, notes: (video.notes || []).filter((n) => (!only || n.picture) && (!wanted || title || fold(`${n.text} | ${n.line?.fr || ''} | ${n.line?.en || ''}`).includes(wanted))) };
      })
      .filter((g) => g.notes.length)
      .map((g) => ({ ...g, last: g.notes.reduce((x, n) => (n.createdAt > x ? n.createdAt : x), '') }))
      .sort((x, y) => (x.last < y.last ? 1 : -1));
    const total = groups.reduce((n, g) => n + g.notes.length, 0);
    const any = [...state.videos, ...state.files].some((v) => v.notes?.length);
    info.textContent = total ? `${total} note${total === 1 ? '' : 's'} in ${groups.length} video${groups.length === 1 ? '' : 's'}` : any ? 'No note matches.' : 'No notes yet. Open a video and press 📝 Note.';
    let left = limit;
    const parts = [];
    for (const { video, notes } of groups) {
      if (left <= 0) break;
      const some = notes.slice(0, left);
      left -= some.length;
      const link = (n) => `#/${route}/${encodeURIComponent(video.id)}?${new URLSearchParams({ ...(n.line?.loopId ? { loop: n.line.loopId } : {}), at: String(n.time ?? 0) })}`;
      parts.push(h('section', { class: 'panel notes-group' },
        h('h2', {}, h('a', { href: `#/${route}/${encodeURIComponent(video.id)}` }, thumbnail(video, { badge: false }), h('span', {}, video.title))),
        h('ul', { class: 'notes' }, some.map((n) => noteRow(video, n, { jump: link(n), onChange: (x) => {
          if (!x) video.notes = video.notes.filter((y) => y !== n);
          draw();
        } })))));
    }
    list.replaceChildren(...parts);
    more.hidden = total <= limit;
  }
  draw();
}
