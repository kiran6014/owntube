// Dashboard (Admin only): one screen with everyone's numbers. Watch time per
// day, time per video, tasks done, most-replayed parts, and the feed of what
// the children added or finished.
import { api } from './api.js';
import { h, formatTime, prefs } from './ui.js';
import { feedPanel, when, EXT_STATE } from './family.js';
import { today } from './tracking.js';
import { TEST_SHORT } from './test-core.js';
import { sessionRow } from './practice.js';

let ticket = 0;

const minutes = (s) => {
  if (s > 0 && s < 60) return `${Math.round(s)} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};

export async function renderDashboard(view) {
  const mine = ++ticket;
  const span = prefs.get('dashboardDays', 7);
  if (!view.querySelector('.dash')) view.replaceChildren(h('div', { class: 'page-header' }, h('h1', {}, 'Dashboard')), h('p', { class: 'muted' }, 'Loading…'));
  let data;
  try {
    data = await api.dashboard(today(), span);
  } catch (err) {
    view.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Could not load the dashboard'), h('p', {}, err.message)));
    return;
  }
  if (mine !== ticket || !location.hash.startsWith('#/dashboard')) return;
  const rerender = () => renderDashboard(view);
  const chip = (n) =>
    h('button', { class: 'chip', type: 'button', 'aria-pressed': String(span === n), onclick: () => { prefs.set('dashboardDays', n); rerender(); } }, `${n} days`);

  view.replaceChildren(
    h('div', { class: 'page-header' }, h('h1', {}, 'Dashboard'), h('div', { class: 'chips', role: 'group', 'aria-label': 'Period' }, chip(7), chip(14), chip(30)), h('p', { class: 'sub' }, `Watch time, tasks, replays and practice sites for everyone, the last ${span} days up to today.`)),
    h(
      'div',
      { class: 'dash' },
      feedPanel(),
      h('div', { class: 'family-grid dash-grid' }, data.people.map((p) => personCard(p, span))),
    ),
  );
}

function tile(label, value, sub) {
  return h('div', { class: 'tile' }, h('span', { class: 'tile-label' }, label), h('span', { class: 'tile-value' }, value), sub ? h('span', { class: 'tile-sub' }, sub) : null);
}

/** Minutes per day as bars (one series, so no legend). Hover or tap a bar for its value; the table below has every number. */
function dayBars(perDay) {
  const max = Math.max(60, ...perDay.map((d) => d.seconds));
  const label = (d) => new Date(`${d.day}T12:00:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric' });
  const bars = h(
    'div',
    { class: 'bars', role: 'img', 'aria-label': `Minutes watched per day: ${perDay.map((d) => `${label(d)} ${Math.round(d.seconds / 60)}`).join(', ')}` },
    perDay.map((d) =>
      h(
        'div',
        { class: 'bar-col', title: `${label(d)}: ${minutes(d.seconds)}` },
        h('span', { class: 'bar', style: `height:${d.seconds ? Math.max(3, (d.seconds / max) * 100) : 0}%` }),
      ),
    ),
  );
  const axis = h('div', { class: 'bar-axis' }, h('span', {}, label(perDay[0])), h('span', {}, label(perDay.at(-1))));
  const table = h(
    'details',
    { class: 'help' },
    h('summary', {}, 'Show as a table'),
    h('table', { class: 'dash-table' }, h('tbody', {}, perDay.map((d) => h('tr', {}, h('td', {}, label(d)), h('td', { class: 'num' }, minutes(d.seconds)))))),
  );
  return [bars, axis, table];
}

function personCard(p, span) {
  const u = p.user;
  return h(
    'section',
    { class: 'panel person' },
    h('h3', {}, u.name, h('span', { class: 'tag' }, u.role === 'admin' ? 'you' : 'child')),
    h(
      'div',
      { class: 'tiles' },
      tile('Today', minutes(p.today)),
      tile('This week', minutes(p.week)),
      tile(`${span} days`, minutes(p.total)),
      u.role === 'child' ? tile('Tasks done', p.tasks.total ? `${p.tasks.done} of ${p.tasks.total}` : '–', p.tasks.total ? 'this day / week / month' : 'none assigned') : tile('Videos completed', String(p.completedVideos)),
    ),
    p.fun?.configured
      ? h('p', { class: 'muted fun-line' }, p.fun.unlocked ? '🎮 Fun time open' : `🔒 Fun time locked (${p.fun.left} task${p.fun.left === 1 ? '' : 's'} left)`, ` · ${Math.floor(p.fun.balance / 60)} min saved`, p.fun.study ? ` · ${Math.floor(p.fun.study.todaySeconds / 60)} min practice + assigned videos today` : '')
      : null,
    dayBars(p.perDay),
    u.role === 'child' && p.tasks.list.length
      ? h('div', {}, h('h4', {}, 'Assigned vs done'), h('ul', { class: 'assign-list' }, p.tasks.list.map((t) => h('li', {}, h('span', { class: 'assign-title' }, t.done ? '✓ ' : '○ ', t.title || '(removed)'), h('span', { class: 'sched' }, t.schedule), t.time ? h('span', { class: 'sched goal' }, `${t.time.minutesPerDay} min/day`) : null, h('span', { class: 'muted' }, t.done ? (t.manual ? 'done by you' : 'done') : t.time ? `${t.time.minutes} of ${t.time.goal} min` : 'to do')))))
      : null,
    h('h4', {}, 'Time per video'),
    p.videos.length
      ? h(
          'table',
          { class: 'dash-table' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Video'), h('th', { class: 'num' }, 'Time'), h('th', { class: 'num' }, 'Watched'), h('th', { class: 'num' }, 'Loops'))),
          h('tbody', {}, p.videos.map((v) => h('tr', {}, h('td', { class: 'vt', title: v.title }, v.completed ? '✓ ' : '', v.title), h('td', { class: 'num' }, minutes(v.seconds)), h('td', { class: 'num' }, `${v.percent}%`), h('td', { class: 'num' }, String(v.loops))))),
        )
      : h('p', { class: 'muted' }, `Nothing watched in the last ${span} days.`),
    p.tests.length
      ? h('div', {}, h('h4', {}, 'Loop tests'), h('ul', { class: 'assign-list' }, p.tests.map((t) => h('li', {}, h('span', { class: 'assign-title', title: t.title }, t.title || 'Test'), h('span', { class: 'sched' }, TEST_SHORT[t.mode] || 'French'), h('span', { class: 'muted' }, `${t.loops} loop(s) · ${new Date(t.date).toLocaleDateString()}`), h('b', {}, `${t.score}%`)))))
      : null,
    practiceSection(p.practice, span),
    h('h4', {}, 'Most replayed parts'),
    p.replayed.length
      ? h('ul', { class: 'assign-list' }, p.replayed.map((r) => h('li', {}, h('span', { class: 'assign-title', title: r.title }, r.title), h('span', { class: 'muted' }, `${formatTime(r.from)}–${formatTime(r.to)}`), h('b', {}, `${r.times}×`))))
      : h('p', { class: 'muted' }, 'No part was watched more than once yet.'),
    u.role === 'child'
      ? [
          h('h4', {}, `Recent saves and finished tasks · ${p.saves} videos in their library`),
          p.recent.length
            ? h('ul', { class: 'feed' }, p.recent.map((n) => h('li', {}, h('time', { datetime: n.at }, when(n.at)), h('span', { class: 'feed-text' }, n.text))))
            : h('p', { class: 'muted' }, 'Nothing added yet.'),
        ]
      : null,
    // Websites from the Chrome extension come last, after everything Owntube itself measured.
    sitesSection(p.sites, span),
  );
}

/** Time on practice web pages (Khan Academy, Duolingo…): totals, per site, and the latest sessions. */
function practiceSection(pr, span) {
  if (!pr || (!pr.recent.length && !pr.total)) return null;
  return h(
    'div',
    { class: 'dash-practice' },
    h('h4', {}, '🎯 Practice sites'),
    h('div', { class: 'tiles' }, tile('Today', minutes(pr.today)), tile('This week', minutes(pr.week)), tile(`${span} days`, minutes(pr.total))),
    pr.sites.length
      ? h(
          'table',
          { class: 'dash-table' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Site'), h('th', { class: 'num' }, 'Time'), h('th', { class: 'num' }, 'Sessions'))),
          h('tbody', {}, pr.sites.map((s) => h('tr', {}, h('td', { class: 'vt', title: s.host }, s.name), h('td', { class: 'num' }, minutes(s.seconds)), h('td', { class: 'num' }, String(s.sessions))))),
        )
      : h('p', { class: 'muted' }, `No practice in the last ${span} days.`),
    pr.recent.length ? h('details', { class: 'help' }, h('summary', {}, 'Latest sessions'), h('ul', { class: 'assign-list' }, pr.recent.map((s) => sessionRow(s)))) : null,
  );
}

/** Time per website from the Chrome extension (domains only). */
function sitesSection(si, span) {
  if (!si) return null;
  const st = si.extension;
  if (!st?.linked && !si.total) return null;
  return h(
    'div',
    { class: 'dash-practice' },
    h('h4', {}, '🌐 Websites (Chrome extension)'),
    st?.linked
      ? h('p', { class: `muted${st.alert ? ' ext-alert' : ''}`, style: 'margin:0' }, st.alert ? '⚠ ' : '', EXT_STATE[st.state] || st.state, st.lastReportAt ? ` · last report ${when(st.lastReportAt)}` : '')
      : h('p', { class: 'muted', style: 'margin:0' }, 'The extension is disconnected; earlier data is shown.'),
    h('div', { class: 'tiles' }, tile('Today', minutes(si.today)), tile('This week', minutes(si.week)), tile(`${span} days`, minutes(si.total))),
    si.domains.length
      ? h(
          'table',
          { class: 'dash-table' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Website'), h('th', { class: 'num' }, 'Time'))),
          h('tbody', {}, si.domains.map((d) => h('tr', {}, h('td', { class: 'vt', title: d.domain }, d.domain), h('td', { class: 'num' }, minutes(d.seconds))))),
        )
      : h('p', { class: 'muted' }, `No websites recorded in the last ${span} days.`),
    si.more ? h('p', { class: 'muted', style: 'margin:0' }, `and ${si.more} more`) : null,
    visitsTable(si, span),
  );
}

const VISITS_SHOWN = 40;

/** Each visit with its date and from–to times, in this browser's (the parent's) time zone. */
function visitsTable(si, span) {
  // The period in local days: from the start of the first day to now.
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (span - 1));
  const list = (si.visits || []).filter((v) => new Date(v.to) >= start);
  const zone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      return '';
    }
  })();
  const head = h('h5', { class: 'visits-head' }, 'Visits: from – to', h('span', { class: 'muted' }, zone ? ` · your time (${zone})` : ' · your time'));
  if (!list.length) {
    return h(
      'div',
      { class: 'dash-visits' },
      head,
      h('p', { class: 'muted', style: 'margin:0' }, si.visitsSince ? `No visits in the last ${span} days.` : 'Visit times are recorded from extension version 1.2.0 on. Reload the extension on the child’s computer to update it.'),
    );
  }
  const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const time = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dayLabel = (d) => d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const rows = (items) => {
    const out = [];
    let lastDay = '';
    for (const v of items) {
      const from = new Date(v.from);
      const to = new Date(v.to);
      const k = dayKey(from);
      if (k !== lastDay) {
        out.push(h('tr', { class: 'visit-day' }, h('th', { colspan: 4 }, dayLabel(from))));
        lastDay = k;
      }
      const sameDay = dayKey(to) === k;
      out.push(
        h(
          'tr',
          {},
          h('td', { class: 'visit-time' }, h('time', { datetime: v.from, title: from.toLocaleString() }, time(from))),
          h('td', { class: 'visit-time' }, h('time', { datetime: v.to, title: to.toLocaleString() }, sameDay ? time(to) : `${dayLabel(to)} ${time(to)}`)),
          h('td', { class: 'vt', title: v.domain }, v.domain),
          h('td', { class: 'num' }, minutes(Math.max(0, (to - from) / 1000))),
        ),
      );
    }
    return out;
  };
  const tbody = h('tbody', {}, rows(list.slice(0, VISITS_SHOWN)));
  const rest = list.length - VISITS_SHOWN;
  return h(
    'div',
    { class: 'dash-visits' },
    head,
    h('table', { class: 'dash-table visits-table' }, h('thead', {}, h('tr', {}, h('th', { class: 'visit-time' }, 'From'), h('th', { class: 'visit-time' }, 'To'), h('th', {}, 'Website'), h('th', { class: 'num' }, 'Time'))), tbody),
    rest > 0
      ? h(
          'button',
          {
            class: 'btn small',
            type: 'button',
            onclick: (e) => {
              tbody.replaceChildren(...rows(list));
              e.currentTarget.remove();
            },
          },
          `Show all ${list.length} visits`,
        )
      : null,
    si.moreVisits ? h('p', { class: 'muted', style: 'margin:0' }, `Only the latest ${si.visits.length} visits are listed.`) : null,
  );
}
