// Practice web pages (Khan Academy, Duolingo, …) and the practice clock.
//
// These sites don't allow being shown inside another page, so "Start" opens
// the site in a new tab and this tab keeps the clock:
//   - it counts while Owntube is hidden (you are on the practice tab),
//   - it pauses when you come back to Owntube,
//   - it pauses when the computer reports no mouse or keyboard use for a few
//     minutes (Chrome's idle detection, once allowed), and a session paused for
//     15 minutes ends by itself,
//   - "Done" ends it. The site's time limit ends it too.
// Every 20 seconds the time is sent to the server, which never credits more
// than the time that really passed.
import { api } from './api.js';
import { isAdmin, state } from './state.js';
import { h, toast, openModal, confirmDialog } from './ui.js';
import { today } from './tracking.js';

const BEAT_MS = 20_000;
const TICK_MS = 1000;
const SLEEP_GAP_MS = 90_000; // a gap longer than this between ticks = the computer slept: not counted
const AUTO_END_PAUSED_MS = 15 * 60_000;

export const ENDED = {
  done: 'pressed Done',
  idle: 'no activity',
  limit: 'time limit reached',
  stopped: 'page closed',
  replaced: 'started another site',
  closed: 'page closed',
};

export const duration = (s) => {
  s = Math.round(s || 0);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};
const clock = (s) => {
  s = Math.floor(s);
  const hh = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(hh ? 2 : 1, '0');
  return `${hh ? `${hh}:` : ''}${mm}:${String(s % 60).padStart(2, '0')}`;
};

// ---------- idle detection (Chrome and Edge, with permission) ----------
const idleSupported = () => 'IdleDetector' in window;
async function idlePermission() {
  if (!idleSupported()) return 'unsupported';
  try {
    const p = await navigator.permissions.query({ name: 'idle-detection' });
    return p.state; // granted, denied, prompt
  } catch {
    return 'prompt';
  }
}

// ---------- the running session (one at a time, kept across pages) ----------
let run = null; // { id, name, url, maxMinutes, idleMinutes, saved, pending, last, idle, pausedSince, timers, detector, bar }

function counting() {
  return Boolean(run) && document.hidden && !run.idle;
}

/** Adds the time since the last tick if the clock was running. */
function accumulate() {
  if (!run) return;
  const now = Date.now();
  const gap = now - run.last;
  if (run.wasCounting && gap > 0 && gap < SLEEP_GAP_MS) run.pending += gap / 1000;
  run.last = now;
  run.wasCounting = counting();
  if (run.wasCounting) run.pausedSince = null;
  else run.pausedSince ||= now;
}

async function send(end = null, { keepalive = false } = {}) {
  if (!run) return;
  accumulate();
  const r = run;
  const seconds = Math.round(r.pending * 10) / 10;
  r.pending = 0;
  try {
    const { session } = await api.practiceReport(r.id, { seconds, end }, { keepalive });
    if (run !== r) return;
    r.saved = session.seconds;
    if (!session.open) finish(session);
  } catch (err) {
    if (run !== r) return;
    r.pending += seconds; // try again with the next report
    if (/not running/.test(err.message)) finish({ endedBy: 'stopped', seconds: r.saved, name: r.name });
  }
}

function finish(session) {
  const r = run;
  if (!r) return;
  run = null;
  for (const t of r.timers) clearInterval(t);
  document.removeEventListener('visibilitychange', r.onVisibility);
  window.removeEventListener('pagehide', r.onHide);
  r.abort?.abort();
  r.bar.remove();
  const how = session.endedBy === 'done' ? '' : ` (${ENDED[session.endedBy] || 'stopped'})`;
  toast(`Practice on ${r.name}: ${duration(session.seconds)} saved${how}.`, session.endedBy === 'limit' ? 'warn' : 'info', 8000);
  if (location.hash.startsWith('#/practice')) renderPractice(document.querySelector('.page-host'));
}

async function startIdleWatch(r) {
  if ((await idlePermission()) !== 'granted') return;
  try {
    r.abort = new AbortController();
    const detector = new window.IdleDetector();
    detector.addEventListener('change', () => {
      accumulate();
      r.idle = detector.userState === 'idle' || detector.screenState === 'locked';
      accumulate();
      paint();
    });
    await detector.start({ threshold: Math.max(60, (r.idleMinutes || 3) * 60) * 1000, signal: r.abort.signal });
    r.idleWatch = true;
    paint();
  } catch {
    /* not allowed here: the time limit still applies */
  }
}

function paint() {
  if (!run) return;
  const r = run;
  const total = r.saved + r.pending + (r.wasCounting ? Math.max(0, Math.min(Date.now() - r.last, SLEEP_GAP_MS)) / 1000 : 0);
  r.time.textContent = clock(total);
  const status = counting()
    ? 'counting'
    : r.idle
      ? 'paused: no activity'
      : 'paused while you’re on Owntube';
  r.status.textContent = status;
  r.bar.classList.toggle('paused', !counting());
}

function begin(session, site) {
  if (run) finish({ endedBy: 'replaced', seconds: run.saved, name: run.name });
  const r = {
    id: session.id,
    name: session.name,
    url: site?.url || '',
    maxMinutes: site?.maxMinutes || session.maxMinutes || 60,
    idleMinutes: site?.idleMinutes || 3,
    saved: session.seconds || 0,
    pending: 0,
    last: Date.now(),
    wasCounting: false,
    idle: false,
    pausedSince: null,
    timers: [],
  };
  r.time = h('b', { class: 'practice-time' }, '0:00');
  r.status = h('span', { class: 'practice-status' });
  r.bar = h(
    'div',
    { class: 'practice-bar', role: 'status' },
    h('span', { 'aria-hidden': 'true' }, '🎯'),
    h('span', { class: 'practice-name' }, r.name),
    r.time,
    r.status,
    r.url ? h('a', { class: 'btn small', href: r.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open site ↗') : null,
    h('button', { class: 'btn small primary', type: 'button', onclick: () => send('done') }, '✓ Done'),
  );
  document.body.append(r.bar);
  run = r;
  r.wasCounting = counting();
  r.onVisibility = () => {
    accumulate();
    paint();
    // Coming back to Owntube: save what was practised right away.
    if (!document.hidden) send();
  };
  r.onHide = () => send(null, { keepalive: true });
  document.addEventListener('visibilitychange', r.onVisibility);
  window.addEventListener('pagehide', r.onHide);
  r.timers.push(
    setInterval(() => {
      accumulate();
      paint();
      if (r.pausedSince && Date.now() - r.pausedSince > AUTO_END_PAUSED_MS) send('idle');
    }, TICK_MS),
    setInterval(() => send(), BEAT_MS),
  );
  startIdleWatch(r);
  paint();
}

/** Opens the site in a new tab (right away, so the browser allows it) and starts the clock. */
async function startPractice(site) {
  window.open(site.url, '_blank', 'noopener,noreferrer');
  try {
    if (run) await send('done');
    const { session } = await api.practiceStart(site.id, today());
    begin(session, site);
  } catch (err) {
    toast(err.message, 'error');
  }
}

/** On page load: pick up a session that is still running (after a reload). */
export async function resumePractice() {
  if (run || !state.me || (state.me.role === 'child' && !(state.me.pages || []).includes('practice'))) return;
  try {
    const data = await api.practice();
    if (data.open) begin(data.open, data.sites.find((s) => s.id === data.open.siteId));
  } catch {
    /* page off or server busy */
  }
}

// ---------- the Practice page ----------
let ticket = 0;

export async function renderPractice(view) {
  if (!view) return;
  const mine = ++ticket;
  if (!view.querySelector('.practice')) view.replaceChildren(h('div', { class: 'page-header' }, h('h1', {}, 'Practice')), h('p', { class: 'muted' }, 'Loading…'));
  let data;
  try {
    data = await api.practice();
  } catch (err) {
    view.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Could not load practice sites'), h('p', {}, err.message)));
    return;
  }
  if (mine !== ticket || !location.hash.startsWith('#/practice')) return;
  const rerender = () => renderPractice(view);
  const admin = isAdmin();
  const perm = await idlePermission();

  const idleBox =
    perm === 'unsupported'
      ? h('p', { class: 'hint' }, 'This browser can’t tell Owntube when you stop using the computer, so the clock runs while you’re away from Owntube, up to each site’s time limit. Press Done when you finish.')
      : perm === 'granted'
        ? h('p', { class: 'hint' }, '✓ Activity check is on: the clock pauses when the mouse and keyboard aren’t used for a few minutes.')
        : h(
            'p',
            { class: 'hint' },
            'Let Owntube pause the clock when the computer isn’t used for a few minutes. ',
            h(
              'button',
              {
                class: 'btn small',
                type: 'button',
                disabled: perm === 'denied',
                onclick: async () => {
                  try {
                    const answer = await window.IdleDetector.requestPermission();
                    toast(answer === 'granted' ? 'Activity check is on.' : 'Activity check is off. The time limit still applies.');
                  } catch (err) {
                    toast(err.message, 'error');
                  }
                  rerender();
                },
              },
              perm === 'denied' ? 'Blocked in browser settings' : 'Turn on activity check',
            ),
          );

  view.replaceChildren(
    h(
      'div',
      { class: 'page-header' },
      h('h1', {}, 'Practice'),
      admin ? h('button', { class: 'btn primary', type: 'button', onclick: () => editSite(null, data.children, rerender) }, '＋ Add a site') : null,
      h(
        'p',
        { class: 'sub' },
        admin
          ? 'Web pages your children practise on, such as Khan Academy or Duolingo. Each opens in a new tab; Owntube keeps the time and shows it on the Dashboard.'
          : 'Press Start: the site opens in a new tab and the clock runs while you practise there. Come back and press Done when you finish.',
      ),
    ),
    h(
      'div',
      { class: 'practice' },
      data.sites.length
        ? h('div', { class: 'practice-grid' }, data.sites.map((s) => siteCard(s, data, rerender)))
        : h('div', { class: 'empty' }, h('h2', {}, 'No practice sites yet'), h('p', {}, admin ? 'Add a site with “＋ Add a site” and choose which children see it.' : 'Your parent hasn’t added any practice sites for you yet.')),
      idleBox,
      data.recent.length
        ? h(
            'section',
            { class: 'panel' },
            h('h2', {}, admin ? 'Your latest sessions' : 'Your latest practice'),
            h('ul', { class: 'assign-list' }, data.recent.map((s) => sessionRow(s))),
          )
        : null,
    ),
  );
}

export function sessionRow(s) {
  const start = new Date(s.start);
  return h(
    'li',
    {},
    h('span', { class: 'assign-title' }, s.name),
    h('span', { class: 'muted', title: start.toLocaleString() }, `${start.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`),
    h('b', {}, s.open ? `${duration(s.seconds)} · running` : duration(s.seconds)),
    s.open ? null : h('span', { class: 'muted' }, ENDED[s.endedBy] || ''),
  );
}

function siteCard(s, data, rerender) {
  const host = (() => {
    try {
      return new URL(s.url).hostname.replace(/^www\./, '');
    } catch {
      return s.url;
    }
  })();
  const names = (s.childIds || []).map((id) => data.children.find((c) => c.id === id)?.name).filter(Boolean);
  return h(
    'article',
    { class: 'panel practice-card' },
    h('div', { class: 'practice-icon', 'aria-hidden': 'true' }, (s.name || host).slice(0, 1).toUpperCase()),
    h('div', { class: 'practice-text' }, h('h3', {}, s.name), h('span', { class: 'muted' }, host), h('span', { class: 'muted' }, `Time limit ${s.maxMinutes} min per session`)),
    isAdmin() ? h('p', { class: 'muted practice-who' }, names.length ? `For ${names.join(', ')}` : 'Not shown to any child yet') : null,
    h(
      'div',
      { class: 'controls' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => startPractice(s) }, run?.url === s.url ? '↻ Start again' : '▶ Start'),
      isAdmin() ? h('button', { class: 'btn small', type: 'button', onclick: () => editSite(s, data.children, rerender) }, '✎ Edit') : null,
      isAdmin()
        ? h(
            'button',
            {
              class: 'btn small danger',
              type: 'button',
              onclick: async () => {
                if (!(await confirmDialog({ title: 'Remove this site?', message: `“${s.name}” will no longer be shown. Time already practised stays on the Dashboard.`, confirm: 'Remove' }))) return;
                try {
                  await api.practiceRemove(s.id);
                } catch (err) {
                  toast(err.message, 'error');
                }
                rerender();
              },
            },
            'Remove',
          )
        : null,
    ),
  );
}

/** Add or edit a site (parent). */
async function editSite(site, children, rerender) {
  const values = await openModal((close) => {
    const name = h('input', { type: 'text', maxlength: 80, value: site?.name || '', placeholder: 'e.g. Khan Academy' });
    const url = h('input', { type: 'url', inputmode: 'url', maxlength: 500, required: true, value: site?.url || '', placeholder: 'https://www.khanacademy.org' });
    const idle = h('input', { type: 'number', min: 1, max: 30, value: site?.idleMinutes || 3 });
    const max = h('input', { type: 'number', min: 5, max: 240, value: site?.maxMinutes || 60 });
    const boxes = children.map((c) => ({ c, box: h('input', { type: 'checkbox', checked: Boolean(site?.childIds?.includes(c.id)) }) }));
    return h(
      'form',
      {
        class: 'dialog-body',
        onsubmit: (e) => {
          e.preventDefault();
          close({ name: name.value, url: url.value, idleMinutes: Number(idle.value), maxMinutes: Number(max.value), childIds: boxes.filter((b) => b.box.checked).map((b) => b.c.id) });
        },
      },
      h('header', { class: 'dialog-header' }, h('h2', {}, site ? 'Edit practice site' : 'Add a practice site')),
      h('label', { class: 'field' }, h('span', {}, 'Web address'), url),
      h('label', { class: 'field' }, h('span', {}, 'Name'), name),
      h(
        'fieldset',
        { class: 'field' },
        h('legend', {}, 'Show to'),
        children.length
          ? boxes.map(({ c, box }) => h('label', { class: 'check' }, box, ` ${c.name}`, c.practicePage ? '' : h('small', { class: 'muted' }, ' (turns their Practice page on)')))
          : h('p', { class: 'muted' }, 'Add a child on the Family page first.'),
      ),
      h(
        'div',
        { class: 'field-row' },
        h('label', { class: 'field' }, h('span', {}, 'Pause after no activity (min)'), idle),
        h('label', { class: 'field' }, h('span', {}, 'Time limit per session (min)'), max),
      ),
      h('p', { class: 'hint' }, 'The site opens in a new tab. Most sites (Khan Academy, Duolingo…) don’t allow being shown inside Owntube.'),
      h('footer', { class: 'dialog-footer' }, h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'), h('button', { class: 'btn primary', type: 'submit' }, site ? 'Save' : 'Add site')),
    );
  });
  if (!values) return;
  try {
    if (site) await api.practiceUpdate(site.id, values);
    else await api.practiceAdd(values);
    toast(site ? 'Saved.' : 'Site added.');
  } catch (err) {
    toast(err.message, 'error');
  }
  rerender();
}
