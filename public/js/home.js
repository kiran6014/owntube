// "My tasks": the videos and playlists the parent assigned, for today, this
// week or this month, split into To do and Done. A video is done when 95 % of
// it was watched in that period (or when the parent marks it done).
import { api } from './api.js';
import { state, viewingChild } from './state.js';
import { h, thumbnail } from './ui.js';
import { today } from './tracking.js';
import { funCard } from './fun.js';

let ticket = 0;
const watchLink = (v) => `#/watch/${v.id}${v.listId ? `?list=${v.listId}` : ''}`;
const PERIOD = { daily: 'Today', weekly: 'This week', monthly: 'This month' };

export async function renderHome(view) {
  const mine = ++ticket;
  if (!view.querySelector('.tasks')) view.replaceChildren(h('div', { class: 'page-header' }, h('h1', {}, 'My tasks')), h('p', { class: 'muted' }, 'Loading…'));
  let data;
  let fun = null;
  try {
    [data, fun] = await Promise.all([api.home(today()), api.funStatus(today()).catch(() => null)]);
  } catch (err) {
    view.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Could not load your tasks'), h('p', {}, err.message)));
    return;
  }
  if (mine !== ticket || !(location.hash || '#/home').startsWith('#/home')) return;
  const todo = data.assignments.filter((a) => !a.done);
  const done = data.assignments.filter((a) => a.done);
  const name = viewingChild() ? `${state.actor.name}’s tasks` : 'My tasks';

  if (!data.assignments.length) {
    view.replaceChildren(
      h('div', { class: 'page-header' }, h('h1', {}, name)),
      funCard(fun) || '', // replaceChildren would print a bare null
      h('div', { class: 'empty' }, h('h2', {}, 'Nothing assigned'), h('p', {}, viewingChild() ? 'Assign videos or playlists on the Family page.' : 'When your parent gives you videos to watch, they show up here.')),
    );
    return;
  }
  view.replaceChildren(
    h('div', { class: 'page-header' }, h('h1', {}, name), h('p', { class: 'sub' }, `${done.length} of ${data.assignments.length} done · a video counts as done when you’ve watched 95 % of it${data.assignments.some((a) => a.time) ? '; a task with minutes a day is done once you’ve watched that long' : ''}`)),
    funCard(fun) || '',
    h(
      'div',
      { class: 'tasks' },
      h('section', {}, h('h2', {}, `To do (${todo.length})`), todo.length ? todo.map((a) => taskCard(a)) : h('p', { class: 'muted' }, 'All done. Well done!')),
      h('section', {}, h('h2', {}, `Done (${done.length})`), done.length ? done.map((a) => taskCard(a)) : h('p', { class: 'muted' }, 'Nothing finished yet in this period.')),
    ),
  );
}

export function taskCard(a, extra = null) {
  return h(
    'article',
    { class: `task${a.done ? ' done' : ''}` },
    h(
      'div',
      { class: 'task-head' },
      h('h3', {}, a.done ? '✓ ' : '', a.title || 'Removed from the library'),
      h('span', { class: 'sched' }, `${a.schedule} · ${PERIOD[a.schedule]}`),
      a.time ? h('span', { class: 'muted', title: `${a.time.minutesPerDay} minutes a day` }, `${a.time.minutes} of ${a.time.goal} min watched${a.schedule === 'daily' ? '' : ` · ${a.time.today} min today`}`) : null,
      a.manual ? h('span', { class: 'muted' }, 'marked done by parent') : null,
      extra,
    ),
    a.items.length
      ? h(
          'ul',
          { class: 'task-items' },
          a.items.map((v) =>
            h(
              'li',
              {},
              thumbnail(v, { badge: false, tag: 'a', href: watchLink(v), 'aria-label': `Play ${v.title}` }),
              h(
                'div',
                { style: 'min-width:0' },
                h('a', { class: 'item-title', href: watchLink(v) }, v.title),
                h('div', { class: `meter${v.done ? ' full' : ''}`, title: `${v.percent}% watched` }, h('span', { style: `width:${v.done ? 100 : v.percent}%` })),
              ),
              h('span', { class: 'muted' }, v.done ? '✓' : `${v.percent}%`),
            ),
          ),
        )
      : h('p', { class: 'muted', style: 'margin:0' }, 'This playlist is empty.'),
  );
}
