// The Play tab: go on where you stopped, your videos, and your playlists.
import { state, videoById, playlistById } from '/js/state.js';
import { h, thumbnail, prefs, countItems, KIND_LABEL, isPage } from '/js/ui.js';
import { captionOf } from '/js/loop-half.js';
import { icon } from './icons.js';

// Earned fun-time videos stay on the website, which counts their minutes.
const playable = (v) => v && !v.locked;
const videosOf = (list) => list.videoIds.map(videoById).filter(playable);
const link = (v, list) => `#/v/${encodeURIComponent(v.id)}${list ? `?list=${encodeURIComponent(list)}` : ''}`;
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Subtitles were read, or a loop has both its French and its English. */
const hasSubtitles = (v) => (v.loops || []).some((l) => captionOf(l).en && captionOf(l).fr) || Boolean(v.textVerified && v.loops?.length);
/** Its loops have French, but none has English. */
const onlyFrench = (v) => (v.loops || []).some((l) => captionOf(l).sure && captionOf(l).fr) && !v.loops.some((l) => captionOf(l).en);

function videoRow(v, list) {
  const loops = v.loops?.length || 0;
  return h(
    'a',
    { class: 'row', href: link(v, list) },
    thumbnail({ ...v, loops: [] }, { badge: false }),
    h('span', { class: 'row-text' }, h('b', {}, v.title), h('span', { class: 'muted' }, loops ? `🔁 ${count(loops, 'loop')}` : v.kind ? KIND_LABEL[v.kind] : 'No loops', v.testEligible ? ' · 🎓' : '', onlyFrench(v) ? ' · No English text yet' : '')),
  );
}

export function renderLists(view, header) {
  const videos = state.videos.filter(playable);
  const lists = [...state.playlists, ...state.sharedPlaylists].filter((p) => !p.earned && videosOf(p).length);
  const looped = videos.filter((v) => v.loops?.length);
  const subtitled = videos.filter(hasSubtitles);
  const kinds = [['text', 'With subtitles', subtitled.length], ['loops', 'With loops', looped.length], ['lists', 'Playlists', lists.length]].filter(([, , n]) => n);
  // Nothing of the three yet (a child's new library, say): just the videos.
  if (!kinds.length && videos.length) kinds.push(['all', 'Videos', videos.length]);
  if (!kinds.length) {
    view.replaceChildren(header, h('div', { class: 'empty' }, h('h2', {}, 'No videos yet'), h('p', {}, 'Add videos on the Owntube website. They show up here by themselves.')));
    return;
  }
  let kind = prefs.get('phoneKind', 'text');
  if (!kinds.some(([k]) => k === kind)) kind = kinds[0][0];
  const body = h('div', { class: 'card rows' });
  const search = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search', autocomplete: 'off', oninput: () => draw() });
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'What to show' });

  function draw() {
    const words = search.value.trim().toLowerCase();
    const match = (text) => text.toLowerCase().includes(words);
    seg.replaceChildren(...kinds.map(([k, label]) => h('button', { type: 'button', 'aria-pressed': String(k === kind), onclick: () => { kind = k; prefs.set('phoneKind', k); draw(); } }, label)));
    const rows =
      kind === 'lists'
        ? lists.filter((p) => match(p.name)).map((p) => h('a', { class: 'row', href: `#/play/${encodeURIComponent(p.id)}` }, h('span', { class: 'tile-ico' }, icon('list')), h('span', { class: 'row-text' }, h('b', {}, p.name), h('span', { class: 'muted' }, countItems(videosOf(p)))), h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')))
        : ({ text: subtitled, loops: looped }[kind] || videos).filter((v) => match(v.title)).map((v) => videoRow(v));
    body.replaceChildren(...(rows.length ? rows : [h('p', { class: 'muted pad' }, 'Nothing found.')]));
  }
  draw();

  const last = prefs.get('phoneLast', null);
  const again = last && videoById(last.id);
  const noted = videos.reduce((n, v) => n + (v.notes?.length || 0), 0);
  view.replaceChildren(
    header,
    playable(again)
      ? h('a', { class: 'card go-on', href: link(again, playlistById(last.list) ? last.list : null) }, thumbnail({ ...again, loops: [] }, { badge: false }), h('span', { class: 'row-text' }, h('span', { class: 'cap' }, 'Go on with'), h('b', {}, again.title)), h('span', { class: 'round accent' }, icon('start')))
      : '',
    noted ? h('a', { class: 'card row notes-link', href: '#/notes' }, h('span', { class: 'tile-ico' }, icon('note', 22)), h('span', { class: 'row-text' }, h('b', {}, 'Notes'), h('span', { class: 'muted' }, count(noted, 'note'))), h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')) : '',
    seg,
    search,
    body,
  );
}

export function renderPlaylist(view, id) {
  const list = playlistById(id);
  const videos = list ? videosOf(list) : [];
  view.replaceChildren(
    h('header', { class: 'top sub' }, h('a', { class: 'round', href: '#/play', 'aria-label': 'Back' }, icon('back')), h('h1', {}, list?.name || 'Playlist')),
    videos.length ? h('div', { class: 'card rows' }, videos.map((v) => videoRow(v, id))) : h('p', { class: 'muted pad' }, 'This playlist is empty or was removed.'),
  );
}
