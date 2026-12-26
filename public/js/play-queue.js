// The Previous / Next panel and the list of what's in the playlist, for the
// watch page and for the page of a picture or PDF.
import { h, thumbnail } from './ui.js';

export function queuePanels({ queue, item, name, link, go }) {
  const index = queue.findIndex((v) => v.id === item.id);
  const prev = index > 0 ? queue[index - 1] : null;
  const next = index >= 0 && index < queue.length - 1 ? queue[index + 1] : null;
  const word = queue.some((v) => v.kind) ? 'item' : 'video';

  const stepBtn = (v, dir) =>
    h(
      'button',
      {
        class: `btn step-btn ${dir}`,
        type: 'button',
        disabled: !v,
        title: dir === 'prev' ? `Previous ${word} (P)` : `Next ${word} (N)`,
        onclick: () => go(v),
      },
      h('span', { class: 'step-label' }, dir === 'prev' ? '⏮ Previous' : 'Next ⏭'),
      h('span', { class: 'step-title' }, v ? v.title : dir === 'prev' ? `This is the first ${word}` : `This is the last ${word}`),
    );
  const navPanel = h(
    'section',
    { class: 'panel step-panel', 'aria-label': `Previous and next ${word}` },
    h('div', { class: 'step-head' }, h('h2', {}, name), h('span', { class: 'muted' }, `${index + 1} of ${queue.length}`)),
    h('div', { class: 'step-btns' }, stepBtn(prev, 'prev'), stepBtn(next, 'next')),
  );

  const queueList = h(
    'ol',
    { class: 'queue-list' },
    queue.map((v, i) =>
      h(
        'li',
        {},
        h(
          'a',
          { class: `queue-item${v.id === item.id ? ' current' : ''}`, href: link(v), 'aria-current': v.id === item.id ? 'true' : null },
          h('span', { class: 'index' }, v.id === item.id ? '▶' : String(i + 1)),
          thumbnail(v, { badge: false }),
          h('span', { class: 'q-title' }, v.title),
        ),
      ),
    ),
  );
  const queuePanel = h('aside', { class: 'queue' }, h('section', { class: 'panel' }, h('h2', {}, name, h('span', { class: 'muted' }, ` · ${queue.length}`)), queueList));
  return { index, prev, next, navPanel, queuePanel };
}
