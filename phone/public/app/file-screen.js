// A picture or PDF of a playlist, over the whole screen, with the note under it
// and Previous / Next through the playlist. Audio files use the player screen.
import { videoById, playlistById } from '/js/state.js';
import { h, typeBadges } from '/js/ui.js';
import { fileView } from '/js/file-view.js';
import { icon } from './icons.js';

export function renderFile(view, id, listId) {
  const item = videoById(id);
  const list = listId && playlistById(listId);
  const queue = list ? list.videoIds.map(videoById).filter((v) => v && !v.locked) : [];
  const at = queue.findIndex((v) => v.id === id);
  const shown = fileView(item);
  const step = (v, pic, label) => h('button', { class: 'round', type: 'button', 'aria-label': label, disabled: !v, onclick: () => { location.hash = `#/v/${encodeURIComponent(v.id)}?list=${encodeURIComponent(list.id)}`; } }, icon(pic, 24));
  view.replaceChildren(
    h(
      'div',
      { class: 'file-screen' },
      h('header', { class: 'top sub' }, h('a', { class: 'round', href: list ? `#/play/${encodeURIComponent(list.id)}` : '#/play', 'aria-label': 'Back' }, icon('back')), h('h1', {}, item.title)),
      shown.el,
      item.about ? h('p', { class: 'file-about' }, item.about) : null,
      h('footer', { class: 'file-nav' }, step(queue[at - 1], 'prev', 'Previous'), h('span', { class: 'muted' }, typeBadges(item), at < 0 ? '' : ` · ${at + 1} of ${queue.length}`), step(at < 0 ? null : queue[at + 1], 'next', 'Next')),
    ),
  );
  return () => shown.destroy();
}
