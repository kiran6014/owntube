// The playlists in the menu, grouped in sections like a notebook: French ->
// French playlist 1, French playlist 2. Sections open and close with a click
// (remembered in this browser). Drag playlists within and between sections, and
// sections by their name; on touch screens press and hold first.
import { api } from './api.js';
import { state, refresh, groupsOf } from './state.js';
import { h, toast, openModal, confirmDialog, formDialog, prefs } from './ui.js';

const closed = new Set(prefs.get('closedSections', []));
function setClosed(id, on) {
  if (on) closed.add(id);
  else closed.delete(id);
  prefs.set('closedSections', [...closed]);
}

/** One playlist in the menu. `openId` is the playlist on screen (or playing). */
const navItem = (p, openId, icon, end, title = p.name) =>
  h(
    'a',
    { class: `nav-item${p.id === openId ? ' active' : ''}`, href: `#/playlist/${p.id}`, title, dataset: { id: p.id } },
    h('span', { 'aria-hidden': 'true' }, p.earned ? '🎮' : icon),
    h('span', { class: 'nav-name' }, p.name),
    end,
  );

/** A section: its name (click to open or close), and its playlists. `tools` go after the name. */
function sectionBox(section, items, holdsOpen, tools = null) {
  const lists = h('div', { class: 'nav-lists', dataset: { section: section.id } }, items);
  const arrow = h('span', { class: 'nav-arrow', 'aria-hidden': 'true' });
  const toggle = h(
    'div',
    {
      class: 'nav-section-toggle',
      role: 'button',
      tabindex: '0',
      title: section.name,
      onclick: () => show(lists.hidden),
      onkeydown: (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        show(lists.hidden);
      },
    },
    arrow,
    h('span', { class: 'nav-name' }, section.name),
    h('span', { class: 'count' }, String(items.length)),
  );
  const box = h('div', { class: 'nav-section', dataset: { section: section.id } }, h('div', { class: 'nav-section-head' }, toggle, tools), lists);
  function draw(open) {
    lists.hidden = !open;
    arrow.textContent = open ? '▾' : '▸';
    toggle.setAttribute('aria-expanded', String(open));
    box.classList.toggle('has-active', !open && holdsOpen); // the playlist you are on is in here
  }
  function show(open) {
    setClosed(section.id, !open);
    draw(open);
  }
  box.open = () => lists.hidden && show(true);
  draw(!closed.has(section.id));
  return box;
}

// ---------- your own playlists ----------
let dragging = false;
let sortables = [];

export function drawPlaylistNav(nav, openId) {
  if (dragging) return; // a refresh in the background must not take the playlist out of your hand
  for (const s of sortables) s.destroy();
  sortables = [];
  const item = (p) => navItem(p, openId, p.youtubeListId ? '▶' : '≡', h('span', { class: 'count' }, String(p.videoIds.length)));
  const [loose, ...groups] = groupsOf(state.playlists, state.sections);
  nav.replaceChildren(
    h('div', { class: 'nav-lists', dataset: { section: '' } }, loose.playlists.map(item)),
    ...groups.map(({ section, playlists }) =>
      sectionBox(
        section,
        playlists.map(item),
        playlists.some((p) => p.id === openId),
        h('button', { class: 'icon-btn nav-section-edit', type: 'button', title: 'Rename, move or delete this section', 'aria-label': `Edit section ${section.name}`, onclick: () => editSection(section) }, '⋯'),
      ),
    ),
  );
  if (!state.playlists.length && !state.sections.length) nav.append(h('p', { class: 'nav-empty' }, 'No playlists yet.'));
  makeSortable(nav);
}

function makeSortable(nav) {
  if (!window.Sortable) return;
  const common = { animation: 150, delay: 250, delayOnTouchOnly: true, touchStartThreshold: 6, ghostClass: 'sortable-ghost', chosenClass: 'sortable-chosen' };
  const drop = (save) => async (e) => {
    dragging = false;
    nav.classList.remove('dragging-list');
    if (e.from === e.to && e.oldIndex === e.newIndex) return;
    try {
      await save();
    } catch (err) {
      toast(err.message, 'error');
    }
    await refresh().catch(() => {});
  };
  for (const el of nav.querySelectorAll('.nav-lists')) {
    sortables.push(
      window.Sortable.create(el, {
        ...common,
        group: 'playlists',
        draggable: '.nav-item',
        onStart: () => {
          dragging = true;
          nav.classList.add('dragging-list'); // shows empty sections as a place to drop
        },
        onEnd: drop(() => {
          const items = [...nav.querySelectorAll('.nav-item')];
          return api.arrangePlaylists(
            items.map((a) => a.dataset.id),
            Object.fromEntries(items.map((a) => [a.dataset.id, a.closest('.nav-lists').dataset.section])),
          );
        }),
      }),
    );
  }
  sortables.push(
    window.Sortable.create(nav, {
      ...common,
      draggable: '.nav-section',
      handle: '.nav-section-toggle',
      onStart: () => {
        dragging = true;
      },
      onEnd: drop(() => api.reorderSections([...nav.querySelectorAll('.nav-section')].map((s) => s.dataset.section))),
    }),
  );
  // Holding a playlist over a closed section opens it.
  for (const box of nav.querySelectorAll('.nav-section')) {
    box.addEventListener('dragenter', () => nav.classList.contains('dragging-list') && box.open());
  }
}

// ---------- playlists shared with you ----------
/** Read-only, in the sections of whoever shared them. */
export function drawSharedNav(nav, openId) {
  const lists = state.sharedPlaylists;
  const item = (p) => navItem(p, openId, '⇄', h('span', { class: 'nav-shared-owner' }, p.owner.name), `${p.name} (from ${p.owner.name})`);
  const sections = [...new Map(lists.filter((p) => p.section).map((p) => [p.section.id, p.section])).values()];
  nav.replaceChildren(
    ...(lists.length ? [h('div', { class: 'nav-heading' }, h('span', {}, 'Shared with you'))] : []),
    ...lists.filter((p) => !p.section).map(item),
    ...sections.map((section) => {
      const own = lists.filter((p) => p.section?.id === section.id);
      return sectionBox(section, own.map(item), own.some((p) => p.id === openId));
    }),
  );
}

// ---------- making and changing sections ----------
/** Asks for a name and makes a section. Resolves to it, or null. */
export async function newSection() {
  const values = await formDialog({ title: 'New section', fields: [{ name: 'name', label: 'Name', placeholder: 'e.g. French', maxlength: 60, required: true, hint: 'A section groups playlists in the menu. Drag playlists into it, or choose it on the playlist’s page.' }], submit: 'Create' });
  if (!values?.name?.trim()) return null;
  try {
    const { section } = await api.createSection(values.name);
    await refresh();
    return section;
  } catch (err) {
    toast(err.message, 'error');
    return null;
  }
}

async function editSection(section) {
  const at = state.sections.findIndex((s) => s.id === section.id);
  const input = h('input', { type: 'text', value: section.name, maxlength: 60, required: true });
  const choice = await openModal((close) =>
    h(
      'form',
      {
        class: 'dialog-body',
        onsubmit: (e) => {
          e.preventDefault();
          close('save');
        },
      },
      h('header', { class: 'dialog-header' }, h('h2', {}, 'Section'), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => close() }, '✕')),
      h('label', { class: 'field' }, h('span', {}, 'Name'), input),
      h(
        'div',
        { class: 'section-moves' },
        h('button', { class: 'btn', type: 'button', disabled: at <= 0, onclick: () => close('up') }, '↑ Move up'),
        h('button', { class: 'btn', type: 'button', disabled: at === state.sections.length - 1, onclick: () => close('down') }, '↓ Move down'),
      ),
      h('footer', { class: 'dialog-footer' }, h('button', { class: 'btn danger dialog-extra', type: 'button', onclick: () => close('delete') }, 'Delete section'), h('button', { class: 'btn primary', type: 'submit' }, 'Save')),
    ),
  );
  if (!choice) return;
  try {
    const name = input.value.trim();
    if (choice === 'delete') {
      if (!(await confirmDialog({ title: 'Delete section?', message: `“${section.name}” will be deleted. Its playlists stay, without a section.` }))) return;
      await api.deleteSection(section.id);
      setClosed(section.id, false);
    } else {
      if (name && name !== section.name) await api.renameSection(section.id, name);
      if (choice !== 'save') {
        const ids = state.sections.map((s) => s.id);
        const to = at + (choice === 'up' ? -1 : 1);
        [ids[at], ids[to]] = [ids[to], ids[at]];
        await api.reorderSections(ids);
      }
    }
    await refresh();
  } catch (err) {
    toast(err.message, 'error');
  }
}

/** On a playlist's page: which section it is in. */
export function sectionPicker(p) {
  const NEW = 'new';
  const select = h(
    'select',
    {
      class: 'chip',
      'aria-label': 'Section',
      title: 'The section of the menu this playlist is in',
      onchange: async () => {
        let id = select.value;
        if (id === NEW) {
          id = (await newSection())?.id;
          if (!id) return (select.value = p.sectionId || '');
        }
        try {
          await api.updatePlaylist(p.id, { sectionId: id });
          setClosed(id, false); // so you see where it went
          await refresh();
        } catch (err) {
          toast(err.message, 'error');
          select.value = p.sectionId || '';
        }
      },
    },
    h('option', { value: '' }, 'No section'),
    state.sections.map((s) => h('option', { value: s.id, selected: s.id === p.sectionId }, `Section: ${s.name}`)),
    h('option', { value: NEW }, '＋ New section…'),
  );
  return select;
}
