// Family page (Admin only): the children's accounts, their tasks, which pages
// each child sees and which of their playlists the brothers and sisters may see.
// The feed of what the children added is on the Dashboard (dashboard.js).
import { api } from './api.js';
import { TEST_MODES } from './test-core.js';
import { refresh } from './state.js';
import { h, toast, formDialog, confirmDialog, openModal, prefs } from './ui.js';
import { funMinutes } from './fun.js';
import { viewAs } from './app.js';
import { today } from './tracking.js';

let shownAt = 0; // ignore stale responses when the page is re-rendered quickly

export async function renderFamily(view) {
  const ticket = ++shownAt;
  if (!view.querySelector('.family')) view.replaceChildren(h('div', { class: 'page-header' }, h('h1', {}, 'Family')), h('p', { class: 'muted' }, 'Loading…'));
  let data;
  let tasks;
  let fun;
  let ext;
  try {
    [data, tasks, fun, ext] = await Promise.all([api.family(), api.assignments(today()), api.funAdmin(today()), api.extAdmin()]);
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
      h('p', { class: 'sub' }, 'Children log in with their own email and password. They can add links (not upload files); what they add shows on the Dashboard.'),
    ),
    h(
      'div',
      { class: 'family' },
      children.length
        ? h('div', { class: 'family-grid' }, children.map((u) => childPanel(u, data.pageNames, rerender, tasks.children.find((c) => c.user.id === u.id)?.assignments || [], fun.children.find((c) => c.user.id === u.id), ext.children.find((c) => c.user.id === u.id)?.status)))
        : h('section', { class: 'panel' }, h('h2', {}, 'No children yet'), h('p', {}, 'Add an account for each child with “Add a child”. Each child gets their own library, playlists, notes and loops.')),
    ),
  );
}

export function when(iso) {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

const FEED_RANGES = [1, 2, 3, 7, 14, 30];

/**
 * "What the children added": unread lines of the last days by default.
 * ✓ marks a line as seen, Clear hides it from this view (it stays under
 * History), "Clear all read" hides every line already seen. The state and the
 * chosen range live on the server, so every browser shows the same.
 */
export function feedPanel(onChange) {
  const list = h('div', { class: 'feed-body' }, h('p', { class: 'muted' }, 'Loading…'));
  const toolbar = h('div', { class: 'feed-tools' });
  const panel = h('section', { class: 'panel feed-panel' }, h('div', { class: 'controls' }, h('h2', { style: 'margin:0' }, 'What the children added')), toolbar, list);
  let cur = null;

  const reload = async (days, unread) => {
    try {
      cur = await api.feed(days, unread);
    } catch (err) {
      list.replaceChildren(h('p', { class: 'muted' }, err.message));
      return;
    }
    paint();
  };
  const act = async (fn) => {
    try {
      await fn();
    } catch (err) {
      toast(err.message, 'error');
    }
    await reload(cur.days, cur.unreadOnly);
    await refresh().catch(() => {}); // the unread badge in the sidebar
    onChange?.();
  };
  const setPrefs = async (body) => {
    try {
      await api.feedPrefs(body);
    } catch (err) {
      toast(err.message, 'error');
    }
    await reload();
  };

  function paint() {
    const history = cur.days === 'history';
    const chip = (days, label) =>
      h('button', { class: 'chip', type: 'button', 'aria-pressed': String(cur.days === days), onclick: () => setPrefs({ days }) }, label);
    toolbar.replaceChildren(
      h('div', { class: 'chips', role: 'group', 'aria-label': 'How far back' }, FEED_RANGES.map((n) => chip(n, n === 1 ? '1 day' : `${n} days`)), chip('history', 'History')),
      history
        ? h('span', { class: 'muted' }, `Every line ever recorded (${cur.total}), including the ones you cleared.`)
        : h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: cur.unreadOnly, onchange: (e) => setPrefs({ unreadOnly: e.target.checked }) }), 'Unread only'),
      h(
        'span',
        { class: 'feed-actions' },
        cur.unread ? h('button', { class: 'btn small', type: 'button', onclick: () => act(() => api.markRead()) }, `Mark ${cur.unread} as seen`) : null,
        cur.readUncleared ? h('button', { class: 'btn small', type: 'button', title: 'Hide every line you have already seen. They stay in History.', onclick: () => act(() => api.clearNotifications({ allRead: true })) }, `Clear all read (${cur.readUncleared})`) : null,
      ),
    );
    if (!cur.items.length) {
      list.replaceChildren(h('p', { class: 'muted' }, history ? 'Nothing recorded yet.' : cur.unreadOnly ? 'Nothing unread in this period. Switch off “Unread only” or choose History to see older lines.' : 'Nothing in this period.'));
      return;
    }
    list.replaceChildren(
      h(
        'ul',
        { class: 'feed' },
        cur.items.map((n) =>
          h(
            'li',
            { class: `${n.read ? '' : 'unread'}${n.cleared ? ' cleared' : ''}` },
            h('time', { datetime: n.at, title: new Date(n.at).toLocaleString() }, when(n.at)),
            h('span', { class: 'feed-text', title: `${n.userName} ${n.text}` }, h('b', {}, n.userName), ' ', n.text),
            n.url ? h('a', { class: 'btn small', href: n.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open ↗') : null,
            n.kind === 'video' && n.videoId && !n.cleared ? h('button', { class: 'btn small danger', type: 'button', onclick: () => removeVideo(n, () => reload(cur.days, cur.unreadOnly)) }, 'Remove') : null,
            n.cleared
              ? h('span', { class: 'muted feed-tag' }, 'cleared')
              : h('button', { class: 'icon-btn feed-clear', type: 'button', title: 'Clear: hide this line (kept in History)', 'aria-label': 'Clear this line', onclick: () => act(() => api.clearNotifications({ ids: [n.id] })) }, '✕'),
          ),
        ),
      ),
    );
  }
  reload();
  return panel;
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

function childPanel(u, pageNames, rerender, assignments, fun, ext) {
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
  const tasksDone = assignments.filter((a) => a.done).length;
  const funOn = Boolean(fun?.settings.playlistIds.length);
  const sections = [
    section(u, 'tasks', 'Tasks', assignments.length ? `${tasksDone} of ${assignments.length} done` : 'none assigned', [
      h('div', { class: 'sec-bar' }, h('button', { class: 'btn small', type: 'button', onclick: () => assignDialog(u, rerender) }, '＋ Assign')),
      assignments.length
        ? h('ul', { class: 'assign-list' }, assignments.map((a) => assignmentRow(a, rerender)))
        : h('p', { class: 'muted' }, 'Nothing assigned. Assign a video or playlist to watch every day, week or month.'),
    ], assignments.length > 0),
    funPanel(u, fun, rerender, funOn),
    presencePanel(u, save),
    extPanel(u, ext, rerender),
    section(u, 'testing', 'Testing (on saved loops)', u.testModes.length ? `${u.testModes.length} mode${u.testModes.length > 1 ? 's' : ''}` : 'off', [
      h('p', { class: 'hint' }, 'Tick the modes this child may use. With none ticked, the Test page is hidden.'),
      h('div', { class: 'page-toggles' }, Object.entries(TEST_MODES).map(([key, label]) =>
        h('label', {},
          h('input', {
            type: 'checkbox',
            checked: u.testModes.includes(key),
            onchange: (e) => {
              const testModes = e.target.checked ? [...u.testModes, key] : u.testModes.filter((m) => m !== key);
              save({ testModes }, `“${label}” is now ${e.target.checked ? 'on' : 'off'} for ${u.name}.`);
            },
          }),
          label,
        ))),
    ], false),
    section(u, 'pages', 'Pages this child sees', `${u.pages.length} of ${Object.keys(pageNames).length}`, [h('div', { class: 'page-toggles' }, pageBoxes)], false),
    section(
      u,
      'sharing',
      'Playlist sharing',
      `${u.playlists.filter((p) => p.shared).length} of ${u.playlists.length} shared`,
      [
        h('p', { class: 'hint' }, 'Tick a playlist to let the other children see it (read-only).'),
        u.playlists.length
          ? h(
              'table',
              { class: 'fam-table' },
              h('thead', {}, h('tr', {}, h('th', {}, 'Playlist'), h('th', { class: 'num' }, 'Videos'), h('th', { class: 'num' }, 'Shared'))),
              h(
                'tbody',
                {},
                u.playlists.map((p) =>
                  h(
                    'tr',
                    {},
                    h('td', { class: 'vt', title: p.name }, p.name),
                    h('td', { class: 'num' }, String(p.count)),
                    h(
                      'td',
                      { class: 'num' },
                      h(
                        'label',
                        { class: 'switch', title: 'Show this playlist to the other children (read-only)' },
                        h('input', {
                          type: 'checkbox',
                          checked: p.shared,
                          'aria-label': `Share ${p.name}`,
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
                      ),
                    ),
                  ),
                ),
              ),
            )
          : h('p', { class: 'muted' }, 'No playlists yet.'),
      ],
      false,
    ),
  ];
  return h(
    'section',
    { class: 'panel person child-card' },
    h(
      'header',
      { class: 'child-head' },
      h(
        'div',
        { class: 'child-id' },
        h('h3', {}, u.name, h('span', { class: `tag${u.disabled ? ' off' : ''}` }, u.disabled ? 'turned off' : 'active')),
        h('p', { class: 'muted' }, u.email),
        h('p', { class: 'muted' }, `${u.videos} videos · ${u.playlists.length} playlists · ${u.texts} texts`, u.lastLoginAt ? ` · last login ${when(u.lastLoginAt)}` : ''),
      ),
      funOn
        ? h(
            'div',
            { class: 'fun-chip', title: 'Fun-time minutes saved, ready to use' },
            h('span', { class: 'fun-chip-num' }, funMinutes(fun.settings.balance)),
            h('span', { class: 'fun-chip-sub' }, fun.status.unlocked ? '🎮 open today' : `🔒 ${fun.status.left} task${fun.status.left === 1 ? '' : 's'} to do`),
          )
        : null,
      h(
        'div',
        { class: 'child-actions' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => viewAs(u.id) }, `Open ${u.name}’s library`),
        h('button', { class: 'btn', type: 'button', onclick: () => editChild(u, save) }, '✎ Edit'),
        h('button', { class: 'btn', type: 'button', onclick: () => resetPassword(u, save) }, 'New password'),
        h('button', { class: `btn${u.disabled ? '' : ' danger'}`, type: 'button', onclick: () => save({ disabled: !u.disabled }, u.disabled ? `${u.name} can log in again.` : `${u.name} is logged out and can’t log in.`) }, u.disabled ? 'Turn on' : 'Turn off'),
      ),
    ),
    ...sections.filter(Boolean),
  );
}

/** A collapsible block of the child card. Open or closed is remembered in this browser. */
function section(u, key, title, summary, body, openByDefault = true) {
  const k = `family:${u.id}:${key}`;
  const el = h(
    'details',
    { class: 'fam-sec', open: prefs.get(k, openByDefault) },
    h('summary', {}, h('span', { class: 'fam-sec-title' }, title), summary ? h('span', { class: 'fam-sec-sum' }, summary) : null),
    h('div', { class: 'fam-sec-body' }, ...body.filter(Boolean)),
  );
  el.addEventListener('toggle', () => prefs.set(k, el.open));
  return el;
}

function assignmentRow(a, rerender) {
  const pct = a.items.length ? Math.round(a.items.reduce((n, v) => n + (v.done ? 100 : v.percent), 0) / a.items.length) : 0;
  const act = async (fn, message) => {
    try {
      await fn();
      if (message) toast(message);
    } catch (err) {
      toast(err.message, 'error');
    }
    rerender();
  };
  return h(
    'li',
    {},
    h('span', { class: 'assign-title', title: a.title }, a.done ? '✓ ' : '', a.kind === 'playlist' ? '≡ ' : '▶ ', a.title || '(removed)'),
    h('span', { class: 'sched' }, a.schedule),
    a.time ? h('span', { class: 'sched goal' }, `${a.time.minutesPerDay} min/day`) : null,
    h('span', { class: 'muted' }, a.done ? (a.manual ? 'done (by you)' : 'done') : a.time ? `${a.time.minutes} of ${a.time.goal} min` : `${pct}%`),
    a.done && a.manual
      ? h('button', { class: 'btn small', type: 'button', onclick: () => act(() => api.markDone(a.id, { day: today(), done: false })) }, 'Undo')
      : !a.done
        ? h('button', { class: 'btn small', type: 'button', title: `Mark done for ${a.period.label}`, onclick: () => act(() => api.markDone(a.id, { day: today(), done: true }), 'Marked done for this period.') }, 'Mark done')
        : null,
    h('button', { class: 'icon-btn', type: 'button', title: 'Remove this task', 'aria-label': `Remove task ${a.title}`, onclick: () => act(() => api.unassign(a.id), 'Task removed.') }, '✕'),
  );
}

async function assignDialog(u, rerender) {
  // Tasks come from the child's own library: their playlists and videos.
  let lib;
  try {
    lib = await api.libraryOf(u.id);
  } catch (err) {
    return toast(err.message, 'error');
  }
  // Fun-time (earned) lists and videos are rewards, not tasks.
  lib = { sections: lib.sections || [], videos: lib.videos.filter((v) => !v.earned && !v.kind), playlists: lib.playlists.filter((p) => !p.earned) };
  if (!lib.videos.length) return toast(`${u.name}’s library is empty. Add videos to it first (View as ${u.name}).`, 'warn');
  const what = h(
    'select',
    { 'aria-label': 'Playlist or video' },
    lib.playlists.length ? h('optgroup', { label: 'Playlists' }, lib.playlists.map((p) => h('option', { value: `playlist:${p.id}` }, `${listLabel(p, lib.sections)} (${p.videoIds.length})`))) : null,
    h('optgroup', { label: 'Videos' }, lib.videos.map((v) => h('option', { value: `video:${v.id}` }, v.title))),
  );
  const schedule = h('select', { 'aria-label': 'How often' }, h('option', { value: 'daily' }, 'Every day'), h('option', { value: 'weekly' }, 'Every week'), h('option', { value: 'monthly' }, 'Every month'));
  const minutes = h(
    'select',
    { 'aria-label': 'Minutes a day' },
    h('option', { value: '' }, 'No time goal (finish every video)'),
    MINUTE_CHOICES.map((m) => h('option', { value: String(m) }, `${m} minutes a day`)),
  );
  const hint = h('p', { class: 'hint' });
  const explain = () => {
    const m = Number(minutes.value);
    const per = { daily: 'that day', weekly: 'that week (Monday to Sunday)', monthly: 'that month' }[schedule.value];
    const n = { daily: 1, weekly: 7, monthly: 30 }[schedule.value];
    hint.textContent = m
      ? `It shows under My tasks. It counts as done when ${u.name} has watched ${m} minutes a day of it${n > 1 ? `, about ${m * n} minutes ${per}` : ' that day'}; you can also mark it done yourself.`
      : `It shows under My tasks. It counts as done when 95 % of each video was watched in ${per}; you can also mark it done yourself.`;
  };
  minutes.addEventListener('change', explain);
  schedule.addEventListener('change', explain);
  explain();
  const choice = await openModal((close) =>
    h(
      'form',
      { class: 'dialog-body', onsubmit: (e) => { e.preventDefault(); close({ target: what.value, schedule: schedule.value, minutesPerDay: minutes.value ? Number(minutes.value) : null }); } },
      h('header', { class: 'dialog-header' }, h('h2', {}, `Assign to ${u.name}`)),
      h('label', { class: 'field' }, h('span', {}, `From ${u.name}’s library`), what),
      h('label', { class: 'field' }, h('span', {}, 'How often'), schedule),
      h('label', { class: 'field' }, h('span', {}, 'Minutes a day'), minutes),
      hint,
      h('footer', { class: 'dialog-footer' }, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'), h('button', { class: 'btn primary', type: 'submit' }, 'Assign')),
    ),
  );
  if (!choice) return;
  const [kind, targetId] = choice.target.split(':');
  try {
    await api.assign({ userId: u.id, kind, targetId, from: 'child', schedule: choice.schedule, minutesPerDay: choice.minutesPerDay });
    toast(`Assigned to ${u.name}.`);
  } catch (err) {
    toast(err.message, 'error');
  }
  rerender();
}

const MINUTE_CHOICES = [5, 10, 15, 20, 30, 45, 60, 90, 120];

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

/** Fun time: which playlists are earned, minutes per task, the balance. */
function funPanel(u, fun, rerender, on) {
  if (!fun) return null;
  const cfg = fun.settings;
  const st = fun.status;
  const act = async (fn, message) => {
    try {
      await fn();
      if (message) toast(message);
    } catch (err) {
      toast(err.message, 'error');
    }
    rerender();
  };
  const chosen = new Set(cfg.playlistIds);
  const minutes = h('input', { type: 'number', min: 0, max: 240, value: cfg.minutesPerTask, style: 'width:5em', 'aria-label': 'Minutes earned per finished task' });
  const studyMinutes = h('input', { type: 'number', min: 0, max: 60, value: cfg.studyMinutes ?? 5, style: 'width:4.5em', 'aria-label': 'Fun minutes earned for study time' });
  const studyEvery = h('input', { type: 'number', min: 5, max: 240, value: cfg.studyEvery ?? 30, style: 'width:4.5em', 'aria-label': 'Minutes of practice or assigned videos per payment' });
  const study = st.study;
  const adjust = async () => {
    const v = await formDialog({ title: `Add or remove fun minutes for ${u.name}`, submit: 'Apply', fields: [{ name: 'minutes', label: `Minutes to add, or a minus number to take away (now ${funMinutes(cfg.balance)})`, type: 'number', value: '15', required: true }] });
    if (v) act(() => api.funAdjust(u.id, Number(v.minutes), today()), 'Balance changed.');
  };
  const sum = cfg.playlistIds.length ? `${funMinutes(cfg.balance)} saved · ${st.unlocked ? 'open today' : `locked, ${st.left} task${st.left === 1 ? '' : 's'} to do`}` : 'off';
  const last = (cfg.log || []).slice(0, 5);
  const LOG = { earned: 'earned by tasks', study: 'earned by study time', used: 'used', parent: 'changed by you' };
  return section(u, 'fun', '🎮 Fun time', sum, [
    h(
      'div',
      { class: 'fun-balance' },
      h(
        'div',
        { class: 'fun-balance-top' },
        h('div', {}, h('span', { class: 'fun-big' }, funMinutes(cfg.balance)), h('span', { class: 'muted' }, ' saved, ready to use')),
        h('button', { class: 'btn small', type: 'button', onclick: adjust }, '± Add or remove minutes'),
      ),
      h('div', { class: 'muted' }, `Each finished task earns ${cfg.minutesPerTask} min · every ${cfg.studyEvery ?? 30} min of practice or assigned videos earns ${cfg.studyMinutes ?? 5} min · unused minutes carry over`),
      study ? h('div', { class: 'muted' }, `Today: ${Math.floor(study.todaySeconds / 60)} min of practice and assigned videos${study.minutes ? ` · ${Math.ceil(study.nextInSeconds / 60)} min to the next ${study.minutes} fun minutes` : ''}`) : null,
    ),
    h('p', { class: 'hint' }, 'Tick the playlists that are earned. They open each day once every task above is done.'),
    fun.candidates.length
      ? h(
          'table',
          { class: 'fam-table' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Playlist'), h('th', { class: 'num' }, 'Videos'), h('th', { class: 'num' }, 'Earned'))),
          h(
            'tbody',
            {},
            fun.candidates.map((p) =>
              h(
                'tr',
                {},
                h('td', { class: 'vt', title: p.name }, p.name, h('small', { class: 'muted' }, ` · ${p.owner === u.name ? 'their own' : 'yours'}${p.assigned ? ', assigned' : ''}`)),
                h('td', { class: 'num' }, String(p.count)),
                h(
                  'td',
                  { class: 'num' },
                  h('label', { class: 'switch' }, h('input', {
                    type: 'checkbox',
                    checked: chosen.has(p.id),
                    'aria-label': `${p.name} is earned fun time`,
                    onchange: (e) => {
                      const ids = e.target.checked ? [...chosen, p.id] : [...chosen].filter((x) => x !== p.id);
                      act(() => api.funSave(u.id, { playlistIds: ids, day: today() }), e.target.checked ? `“${p.name}” is now fun time for ${u.name}.` : `“${p.name}” is a normal playlist again.`);
                    },
                  })),
                ),
              ),
            ),
          ),
        )
      : h('p', { class: 'muted' }, 'No playlists to choose: share one of yours (playlist page, “Children can see it”) or let the child make one.'),
    h(
      'form',
      {
        class: 'sec-bar',
        onsubmit: (e) => {
          e.preventDefault();
          act(() => api.funSave(u.id, { minutesPerTask: Number(minutes.value), studyMinutes: Number(studyMinutes.value), studyEvery: Number(studyEvery.value), day: today() }), 'Saved.');
        },
      },
      h('label', {}, 'Minutes per finished task ', minutes),
      h('label', {}, studyMinutes, ' fun min for every ', studyEvery, ' min of practice or assigned videos'),
      h('button', { class: 'btn small', type: 'submit' }, 'Save'),
    ),
    last.length
      ? h('details', { class: 'help' }, h('summary', {}, 'Latest changes'), h('ul', { class: 'assign-list' }, last.map((l) => h('li', {}, h('span', { class: 'muted' }, when(l.at)), h('span', {}, `${LOG[l.kind] || l.kind} ${funMinutes(Math.abs(l.seconds))}`), l.note ? h('span', { class: 'muted' }, l.note) : null))))
      : null,
  ], on);
}

/** "Still there?" checks: on or off, the idle limit, and how often to ask at random. */
function presencePanel(u, save) {
  const p = u.presence;
  const on = h('input', { type: 'checkbox', checked: p.on });
  const idle = h('input', { type: 'number', min: 1, max: 30, required: true, value: p.idleMinutes, style: 'width:4.5em' });
  const every = [0, 5, 10, 15, 20, 30];
  if (!every.includes(p.checkMinutes)) every.push(p.checkMinutes);
  const check = h('select', {}, every.sort((a, b) => a - b).map((m) => h('option', { value: String(m), selected: m === p.checkMinutes }, m ? `about every ${m} min` : 'never')));
  const sum = p.on ? `after ${p.idleMinutes} min without activity${p.checkMinutes ? ` · at random about every ${p.checkMinutes} min` : ''}` : 'off';
  return section(u, 'presence', '👋 “Still there?” checks', sum, [
    h('p', { class: 'hint' }, `While a video or practice site earns time, ${u.name} is asked to answer. The clock and the video stop while asking. With no answer in 30 seconds, the session ends and the tab closes; time already earned is kept and you get a line on the Dashboard.`),
    h(
      'form',
      {
        class: 'sec-bar',
        onsubmit: (e) => {
          e.preventDefault();
          save({ presence: { on: on.checked, idleMinutes: Number(idle.value), checkMinutes: Number(check.value) } }, `“Still there?” checks are ${on.checked ? 'on' : 'off'} for ${u.name}.`);
        },
      },
      h('label', { class: 'switch' }, on, 'On'),
      h('label', {}, 'No mouse, keys or touch for ', idle, ' min'),
      h('label', {}, 'Random check ', check),
      h('button', { class: 'btn small', type: 'submit' }, 'Save'),
    ),
    h('p', { class: 'hint' }, 'Closing tabs, and asking on top of a practice site, need the Owntube Chrome extension 1.4.0 or newer. Fun-time videos aren’t checked: they spend minutes.'),
  ], false);
}

export const EXT_STATE = {
  ok: '✓ reporting',
  unread: 'reporting, but the child hasn’t read the notice yet (nothing is counted until then)',
  waiting: 'token made, no report yet',
  quiet: 'not reporting lately',
  removed: 'removed from Chrome',
};

/** The Chrome extension for this child: token and whether it reports. */
function extPanel(u, st, rerender) {
  if (!st) return null;
  const make = async () => {
    if (st.linked && !(await confirmDialog({ title: 'Make a new token?', message: `The extension on ${u.name}’s Chrome stops reporting until you paste the new token into it.`, confirm: 'Make new token', danger: false }))) return;
    let r;
    try {
      r = await api.extToken(u.id);
    } catch (err) {
      return toast(err.message, 'error');
    }
    await openModal((close) =>
      h(
        'div',
        { class: 'dialog-body' },
        h('header', { class: 'dialog-header' }, h('h2', {}, `Extension token for ${u.name}`)),
        h('p', {}, 'Paste this into the Owntube Activity extension’s settings on the child’s Chrome (or into the Chrome policy). It is shown only now.'),
        h('input', { type: 'text', readonly: true, value: r.token, class: 'token-box', onfocus: (e) => e.target.select() }),
        h('p', { class: 'hint' }, 'Owntube address to use: ', h('code', {}, location.origin)),
        h('footer', { class: 'dialog-footer' }, h('button', { class: 'btn', type: 'button', onclick: () => navigator.clipboard?.writeText(r.token).then(() => toast('Copied.')) }, 'Copy'), h('button', { class: 'btn primary', type: 'button', onclick: () => close() }, 'Done')),
      ),
    );
    rerender();
  };
  const remove = async () => {
    if (!(await confirmDialog({ title: 'Disconnect the extension?', message: `The token stops working. Website time already recorded for ${u.name} stays.`, confirm: 'Disconnect' }))) return;
    try {
      await api.extRemove(u.id);
    } catch (err) {
      toast(err.message, 'error');
    }
    rerender();
  };
  const last = st.lastReportAt ? new Date(st.lastReportAt) : null;
  const sum = st.linked ? `${st.alert ? '⚠ ' : ''}${EXT_STATE[st.state] || st.state}${last ? ` · last report ${when(st.lastReportAt)}` : ''}` : 'not set up';
  return section(u, 'ext', '🌐 Chrome extension', sum, [
    h('p', { class: 'hint' }, 'Records which websites (domain only) and for how long, in Chrome. The child is told so when it starts. See the README for installing it.'),
    h(
      'div',
      { class: 'sec-bar' },
      h('button', { class: 'btn small', type: 'button', onclick: make }, st.linked ? 'New token' : 'Make a token'),
      st.linked ? h('button', { class: 'btn small danger', type: 'button', onclick: remove }, 'Disconnect') : null,
      st.linked ? h('span', { class: 'muted' }, `token …${st.tokenHint}${st.version ? ` · v${st.version}` : ''}`) : null,
    ),
  ], Boolean(st.alert));
}
