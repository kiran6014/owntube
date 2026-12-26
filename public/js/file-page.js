// The page of a picture or PDF in a playlist: the file, its note, Previous / Next
// and the rest of the playlist. Audio files open on the watch page (watch.js).
import { state, videoById, playlistById } from './state.js';
import { h, typeBadges, OPEN_LABEL } from './ui.js';
import { fileView } from './file-view.js';
import { queuePanels } from './play-queue.js';
import { editFileDialog } from './files.js';
import { keyMap } from './settings.js';

/** Returns a function that closes the page. */
export function renderFilePage(view, id, listId) {
  const item = videoById(id);
  let playlist = listId ? playlistById(listId) : null;
  // Opened without a playlist: any playlist that has it gives Previous / Next.
  if (!playlist?.videoIds.includes(id)) playlist = [...state.playlists, ...state.sharedPlaylists].find((p) => p.videoIds.includes(id)) || null;
  const queue = playlist ? playlist.videoIds.map(videoById).filter(Boolean) : [item];
  const link = (v) => `#/watch/${v.id}${playlist ? `?list=${playlist.id}` : ''}`;
  const go = (v) => v && (location.hash = link(v));
  const { index, prev, next, navPanel, queuePanel } = queuePanels({ queue, item, name: playlist?.name || 'This file', link, go });
  const shown = fileView(item);
  const mine = state.files.some((v) => v.id === id);

  view.replaceChildren(
    h(
      'div',
      { class: 'watch file-page' },
      h(
        'div',
        { class: 'watch-main' },
        shown.el,
        h('h1', { class: 'watch-title' }, h('span', {}, item.title), mine ? h('button', { class: 'icon-btn rename-btn', type: 'button', title: 'Edit the title and note', 'aria-label': 'Edit the title and note', onclick: () => editFileDialog(item) }, '✎') : null),
        h(
          'div',
          { class: 'watch-meta' },
          typeBadges(item),
          playlist ? h('span', {}, `${index + 1} of ${queue.length} in `, h('a', { href: `#/playlist/${playlist.id}` }, playlist.name)) : null,
          item.url ? h('a', { href: item.url, target: '_blank', rel: 'noopener noreferrer' }, `${OPEN_LABEL[item.source]} ↗`) : null,
        ),
        item.about ? h('p', { class: 'file-about' }, item.about) : null,
        item.source === 'drive' ? h('p', { class: 'muted' }, 'Seeing “You need access” or a sign-in page? In Drive choose Share › General access › Anyone with the link.') : null,
      ),
      h('div', { class: 'watch-side' }, navPanel),
      queuePanel,
    ),
  );

  // ← and → turn the pages of a PDF; your Next and Previous keys go through the playlist.
  function onKey(e) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, textarea, select') || document.querySelector('dialog[open]')) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      if (shown.step(key === 'ArrowLeft' ? -1 : 1)) e.preventDefault();
      return;
    }
    const action = keyMap()[key];
    if (action === 'next') go(next);
    else if (action === 'prev') go(prev);
  }
  window.addEventListener('keydown', onKey);
  return () => {
    window.removeEventListener('keydown', onKey);
    shown.destroy();
  };
}
