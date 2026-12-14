// Family page (Admin only): the children's accounts, which pages each child
// sees, which of their playlists the brothers and sisters may see, and a feed
// of what the children added.
import { api } from './api.js';
import { refresh } from './state.js';
import { h, toast, formDialog, confirmDialog } from './ui.js';
import { viewAs } from './app.js';

let shownAt = 0; // ignore stale responses when the page is re-rendered quickly

export async function renderFamily(view) {
  const ticket = ++shownAt;
  if (!view.querySelector('.family')) view.replaceChildren(h('div', { class: 'page-header' }, h('h1', {}, 'Family')), h('p', { class: 'muted' }, 'Loading…'));
  let data;
  try {
    data = await api.family();
  } catch (err) {
    view.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Could not load the family page'), h('p', {}, err.message)));
    return;
  }
  if (ticket !== shownAt || !location.hash.startsWith('#/admin')) return;
  const children = data.users.filter((u) => u.role === 'child');
  const rerender = () => renderFamily(view);

  view.replaceChildren(
    h(
      'div',
      { class: 'page-header' },
      h('h1', {}, 'Family'),
      h('button', { class: 'btn primary', type: 'button', onclick: () => addChild(rerender) }, '＋ Add a child'),
      h('p', { class: 'sub' }, 'Children log in with their own email and password. They can add links (not upload files), and you see what they add below.'),
    ),
    h(
      'div',
      { class: 'family' },
      feedPanel(data, rerender),
      children.length
        ? h('div', { class: 'family-grid' }, children.map((u) => childPanel(u, data.pageNames, rerender)))
        : h('section', { class: 'panel' }, h('h2', {}, 'No children yet'), h('p', {}, 'Add an account for each child with “Add a child”. Each child gets their own library, playlists, notes and loops.')),
    ),
  );
}

function when(iso) {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function feedPanel(data, rerender) {
  const items = data.notifications.slice(0, 50);
  return h(
    'section',
    { class: 'panel' },
    h(
      'div',
      { class: 'controls' },
      h('h2', { style: 'margin:0' }, 'What the children added'),
      data.unread
        ? h(
            'button',
            {
              class: 'btn small',
              type: 'button',
              style: 'margin-left:auto',
              onclick: async () => {
                await api.markRead();
                await refresh();
                rerender();
              },
            },
            `Mark ${data.unread} as seen`,
          )
        : null,
    ),
    items.length
      ? h(
          'ul',
          { class: 'feed' },
          items.map((n) =>
            h(
              'li',
              { class: n.read ? '' : 'unread' },
              h('time', { datetime: n.at, title: new Date(n.at).toLocaleString() }, when(n.at)),
              h('span', { class: 'feed-text' }, h('b', {}, n.userName), ' ', n.text),
              n.url ? h('a', { class: 'btn small', href: n.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open ↗') : null,
              n.kind === 'video' && n.videoId ? h('button', { class: 'btn small danger', type: 'button', onclick: () => removeVideo(n, rerender) }, 'Remove') : null,
            ),
          ),
        )
      : h('p', { class: 'muted' }, 'Nothing yet. When a child adds a video, a playlist or a reading text, it shows up here.'),
  );
}

async function removeVideo(n, rerender) {
  const ok = await confirmDialog({ title: 'Remove this video?', message: `Remove it from ${n.userName}’s library and playlists? Their notes and loops on it go too.`, confirm: 'Remove' });
  if (!ok) return;
  try {
    await api.as(n.userId).deleteVideo(n.videoId);
    toast('Removed.');
  } catch (err) {
    toast(err.message, 'error');
  }
  rerender();
}

function childPanel(u, pageNames, rerender) {
  const save = async (body, message) => {
    try {
      await api.updateUser(u.id, body);
      if (message) toast(message);
      await refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
    rerender();
  };
  const pageBoxes = Object.entries(pageNames).map(([key, label]) =>
    h(
      'label',
      {},
      h('input', {
        type: 'checkbox',
        checked: u.pages.includes(key),
        onchange: (e) => {
          const pages = e.target.checked ? [...u.pages, key] : u.pages.filter((p) => p !== key);
          save({ pages }, `${label} is now ${e.target.checked ? 'on' : 'off'} for ${u.name}.`);
        },
      }),
      label,
    ),
  );
  return h(
    'section',
    { class: 'panel person' },
    h('h3', {}, u.name, h('span', { class: `tag${u.disabled ? ' off' : ''}` }, u.disabled ? 'turned off' : 'active')),
    h('p', { class: 'muted', style: 'margin:0' }, `${u.email} · ${u.videos} videos · ${u.playlists.length} playlists · ${u.texts} texts`, u.lastLoginAt ? ` · last login ${when(u.lastLoginAt)}` : ''),
    h('div', { class: 'controls' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => viewAs(u.id) }, `Open ${u.name}’s library`),
      h('button', { class: 'btn', type: 'button', onclick: () => editChild(u, save) }, '✎ Edit'),
      h('button', { class: 'btn', type: 'button', onclick: () => resetPassword(u, save) }, 'New password'),
      h('button', { class: `btn${u.disabled ? '' : ' danger'}`, type: 'button', onclick: () => save({ disabled: !u.disabled }, u.disabled ? `${u.name} can log in again.` : `${u.name} is logged out and can’t log in.`) }, u.disabled ? 'Turn on' : 'Turn off'),
    ),
    h('h4', { style: 'margin:6px 0 0' }, 'Pages this child sees'),
    h('div', { class: 'page-toggles' }, pageBoxes),
    h('h4', { style: 'margin:6px 0 0' }, 'Playlists · tick to let brothers and sisters see one'),
    u.playlists.length
      ? h(
          'ul',
          { class: 'share-list' },
          u.playlists.map((p) =>
            h(
              'li',
              {},
              h('span', { title: p.name }, p.name),
              h('span', { class: 'muted' }, `${p.count}`),
              h(
                'label',
                { class: 'switch' },
                h('input', {
                  type: 'checkbox',
                  checked: p.shared,
                  onchange: async (e) => {
                    try {
                      await api.as(u.id).updatePlaylist(p.id, { shared: e.target.checked });
                      toast(e.target.checked ? `The others can now see “${p.name}”.` : `“${p.name}” is private to ${u.name} again.`);
                    } catch (err) {
                      e.target.checked = !e.target.checked;
                      toast(err.message, 'error');
                    }
                  },
                }),
                h('span', {}, 'shared'),
              ),
            ),
          ),
        )
      : h('p', { class: 'muted', style: 'margin:0' }, 'No playlists yet.'),
  );
}

async function addChild(rerender) {
  const values = await formDialog({
    title: 'Add a child',
    submit: 'Create account',
    fields: [
      { name: 'name', label: 'Name', required: true, maxlength: 60 },
      { name: 'email', label: 'Email (used to log in)', type: 'email', required: true, autocomplete: 'off' },
      { name: 'password', label: 'Password (at least 8 characters)', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' },
    ],
  });
  if (!values) return;
  try {
    await api.addChild(values);
    toast(`Account created. ${values.name} can now log in with ${values.email}.`);
    await refresh();
  } catch (err) {
    toast(err.message, 'error');
  }
  rerender();
}

async function editChild(u, save) {
  const values = await formDialog({
    title: `Edit ${u.name}`,
    fields: [
      { name: 'name', label: 'Name', value: u.name, required: true, maxlength: 60 },
      { name: 'email', label: 'Email', value: u.email, type: 'email', required: true },
    ],
  });
  if (values) await save(values, 'Saved.');
}

async function resetPassword(u, save) {
  const values = await formDialog({
    title: `New password for ${u.name}`,
    submit: 'Set password',
    fields: [{ name: 'password', label: 'New password (at least 8 characters)', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }],
  });
  if (values) await save({ password: values.password }, `New password set. ${u.name} needs to log in again.`);
}
