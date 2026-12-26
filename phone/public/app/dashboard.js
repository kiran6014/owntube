// The Dashboard tab (parent only): one child at a time, with today's practice,
// the week, tasks, fun minutes and test scores, and the few things you change
// on the go. Everything else is on the website.
import { api } from '/js/api.js';
import { h, toast, openModal, confirmDialog, prefs } from '/js/ui.js';
import { today } from '/js/tracking.js';
import { TEST_SHORT } from '/js/test-core.js';

const minutes = (s) => {
  const m = Math.round((s || 0) / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};
const weekday = (day, style) => new Date(`${day}T12:00:00`).toLocaleDateString([], { weekday: style });
const EVERY = { daily: 'Every day', weekly: 'Every week', monthly: 'Every month' };

export function renderDashboard(view, header) {
  let closed = false;
  let data = null;
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Child' });
  const body = h('div', {}, h('p', { class: 'muted pad' }, 'Loading…'));
  view.replaceChildren(header, seg, body);
  seg.hidden = true;

  async function load() {
    try {
      const fresh = await api.dashboard(today(), 7);
      if (closed) return;
      data = fresh;
      draw();
    } catch (err) {
      if (closed) return;
      if (data) toast(err.message, 'error');
      else body.replaceChildren(h('div', { class: 'empty' }, h('p', {}, err.message), h('button', { class: 'btn', type: 'button', onclick: load }, 'Try again')));
    }
  }
  /** Runs a change, then shows the new numbers. */
  async function change(fn, message) {
    try {
      await fn();
      if (message) toast(message, 'info', 2500);
    } catch (err) {
      toast(err.message, 'error');
    }
    await load();
  }

  function draw() {
    const children = data.people.filter((p) => p.user.role === 'child');
    if (!children.length) {
      body.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'No children yet'), h('p', {}, 'Add an account for each child on the Family page of the Owntube website.')));
      return;
    }
    const p = children.find((c) => c.user.id === prefs.get('phoneChild', null)) || children[0];
    seg.hidden = children.length < 2;
    seg.replaceChildren(...children.map((c) => h('button', { type: 'button', 'aria-pressed': String(c === p), onclick: () => { prefs.set('phoneChild', c.user.id); draw(); } }, c.user.name)));
    body.replaceChildren(...childCards(p));
  }

  function childCards(p) {
    const u = p.user;
    const { list, done, total } = p.tasks;
    return [
      h(
        'section',
        { class: 'card pad' },
        h('h2', {}, u.name),
        h('div', { class: 'stats' }, stat('Watched today', minutes(p.today)), stat('This week', minutes(p.week)), stat('Practice sites today', minutes(p.practice?.today))),
        bars(p.perDay),
      ),
      h('h3', { class: 'group' }, 'Tasks', total ? h('span', {}, `${done} of ${total} done`) : null),
      h(
        'section',
        { class: 'card rows' },
        total ? h('div', { class: 'meter', role: 'progressbar', 'aria-label': 'Tasks done', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': done }, h('span', { style: `width:${(done / total) * 100}%` })) : null,
        list.map((t) => taskRow(t)),
        h('button', { class: 'row action', type: 'button', onclick: () => assign(u) }, '＋ Give a task'),
      ),
      p.fun?.configured
        ? [
            h('h3', { class: 'group' }, 'Fun time'),
            h('section', { class: 'card rows' }, h('div', { class: 'row' }, h('span', { class: 'row-text' }, h('b', {}, `${Math.floor(p.fun.balance / 60)} min saved`), h('span', { class: 'muted' }, p.fun.unlocked ? 'Open now' : `Locked, ${p.fun.left} task${p.fun.left === 1 ? '' : 's'} to do`)), h('button', { class: 'btn small', type: 'button', onclick: () => funMinutes(u, p.fun.balance) }, 'Change'))),
          ]
        : [],
      h('h3', { class: 'group' }, 'Loop tests, last 7 days'),
      h('section', { class: 'card rows' }, p.tests.length ? p.tests.slice(0, 5).map((t) => h('div', { class: 'row' }, h('span', { class: 'row-text' }, h('b', {}, t.title || 'Test'), h('span', { class: 'muted' }, `${TEST_SHORT[t.mode] || 'French'} · ${t.loops} loop${t.loops === 1 ? '' : 's'} · ${new Date(t.date).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}`)), h('span', { class: `score${t.score >= 80 ? ' good' : ''}` }, `${t.score}%`))) : h('p', { class: 'muted pad' }, 'No tests yet.')),
    ].flat();
  }

  const stat = (label, value) => h('div', {}, h('b', {}, value), h('span', { class: 'muted' }, label));

  /** Minutes watched on each of the last 7 days. */
  function bars(perDay) {
    const max = Math.max(1800, ...perDay.map((d) => d.seconds));
    return h(
      'div',
      { class: 'bars', role: 'img', 'aria-label': `Watched per day: ${perDay.map((d) => `${weekday(d.day, 'long')} ${minutes(d.seconds)}`).join(', ')}` },
      perDay.map((d) => h('div', {}, h('small', {}, d.seconds >= 30 ? String(Math.round(d.seconds / 60)) : ''), h('span', { class: 'track' }, h('span', { style: `height:${(d.seconds / max) * 100}%` })), h('small', {}, weekday(d.day, 'narrow')))),
    );
  }

  function taskRow(t) {
    const set = (done) => change(() => api.markDone(t.id, { day: today(), done }), done ? 'Marked as done.' : null);
    const status = t.done ? (t.manual ? 'Done (marked by you)' : 'Done') : t.time ? `${t.time.minutes} of ${t.time.goal} min` : 'To do';
    return h(
      'div',
      { class: 'row' },
      h('span', { class: `tick${t.done ? ' on' : ''}`, 'aria-hidden': 'true' }, t.done ? '✓' : ''),
      h('span', { class: 'row-text' }, h('b', {}, t.title || '(removed)'), h('span', { class: 'muted' }, `${EVERY[t.schedule]} · ${status}`)),
      !t.done ? h('button', { class: 'btn small', type: 'button', 'aria-label': `Mark ${t.title} as done`, onclick: () => set(true) }, 'Done') : t.manual ? h('button', { class: 'btn small', type: 'button', 'aria-label': `Undo ${t.title}`, onclick: () => set(false) }, 'Undo') : null,
      h('button', { class: 'remove', type: 'button', 'aria-label': `Remove the task ${t.title}`, onclick: async () => {
        if (await confirmDialog({ title: 'Remove this task?', message: `“${t.title}” is no longer asked. The video stays in the library.`, confirm: 'Remove' })) change(() => api.unassign(t.id), 'Task removed.');
      } }, '✕'),
    );
  }

  async function assign(u) {
    let lib;
    try {
      lib = await api.libraryOf(u.id);
    } catch (err) {
      return toast(err.message, 'error');
    }
    // Fun-time videos are rewards, not tasks.
    const lists = lib.playlists.filter((x) => !x.earned && x.videoIds.length);
    const videos = lib.videos.filter((x) => !x.earned && !x.kind); // pictures, PDFs and audio aren't tasks
    if (!videos.length) return toast(`${u.name}’s library is empty. Add videos to it on the website first.`, 'warn');
    const what = h('select', {}, lists.length ? h('optgroup', { label: 'Playlists' }, lists.map((x) => h('option', { value: `playlist:${x.id}` }, `${x.name} (${x.videoIds.length})`))) : null, h('optgroup', { label: 'Videos' }, videos.map((x) => h('option', { value: `video:${x.id}` }, x.title))));
    const often = h('select', {}, Object.entries(EVERY).map(([v, t]) => h('option', { value: v }, t)));
    const goal = h('select', {}, h('option', { value: '' }, 'Watch all of it'), [5, 10, 15, 20, 30, 45, 60].map((m) => h('option', { value: String(m) }, `${m} minutes a day`)));
    const field = (label, el) => h('label', { class: 'field' }, h('span', {}, label), el);
    const ok = await openModal((close) =>
      h('form', { class: 'sheet-body', onsubmit: (e) => { e.preventDefault(); close(true); } }, h('h2', {}, `A task for ${u.name}`), field('What', what), field('How often', often), field('Done when', goal), h('button', { class: 'btn primary wide', type: 'submit' }, 'Give this task'), h('button', { class: 'btn wide', type: 'button', onclick: () => close(false) }, 'Cancel')),
    );
    if (!ok) return;
    const [kind, targetId] = what.value.split(':');
    change(() => api.assign({ userId: u.id, kind, targetId, from: 'child', schedule: often.value, minutesPerDay: goal.value ? Number(goal.value) : null }), `Given to ${u.name}.`);
  }

  async function funMinutes(u, balance) {
    const n = await openModal((close) =>
      h('div', { class: 'sheet-body' }, h('h2', {}, `Fun minutes for ${u.name}`), h('p', { class: 'muted' }, `${Math.floor(balance / 60)} min saved now.`), h('div', { class: 'amounts' }, [5, 15, 30, -5, -15, -30].map((m) => h('button', { class: 'btn', type: 'button', onclick: () => close(m) }, `${m > 0 ? '+' : '−'}${Math.abs(m)}`))), h('button', { class: 'btn wide', type: 'button', onclick: () => close(0) }, 'Cancel')),
    );
    if (n) change(() => api.funAdjust(u.id, n, today()), `${n > 0 ? 'Added' : 'Took away'} ${Math.abs(n)} minutes.`);
  }

  const onShow = () => !document.hidden && load();
  document.addEventListener('visibilitychange', onShow);
  load();
  return () => {
    closed = true;
    document.removeEventListener('visibilitychange', onShow);
  };
}
