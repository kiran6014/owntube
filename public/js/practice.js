// Practice web pages (Khan Academy, Duolingo, …) and the practice clock.
//
// These sites don't allow being shown inside another page, so "Start" opens
// the site in a new tab and this tab keeps the clock:
//   - it counts while Owntube is hidden (you are on the practice tab),
//   - it pauses when you come back to Owntube,
//   - it pauses when the computer reports no mouse or keyboard use for a few
//     minutes (Chrome's idle detection, once allowed), and a session paused for
//     15 minutes ends by itself,
//   - "Done" ends it. The site's daily time ends it too, unless the parent lets
//     the child go on with what they are doing (atEnd 'extend').
//   - "Still there?" checks: the Chrome extension asks, in a window over the
//     site. Without it this page asks (presence.js), and the clock stops until
//     the child comes back here and answers.
// Every 20 seconds the time is sent to the server, which never credits more
// than the time that really passed and never more than today's minutes.
// Reminders at 5, 2 and 1 minutes left: in this tab's title, as a message
// here, and as a browser notification when allowed. The Chrome extension, when
// it is set up, shows its own reminders and closes the site's tab at the end.
import { api } from './api.js';
import { isAdmin, state } from './state.js';
import { h, toast, openModal, confirmDialog } from './ui.js';
import { today } from './tracking.js';
import { askPresence, myPresenceRules, nextCheckIn } from './presence.js';

const BEAT_MS = 20_000;
const TICK_MS = 1000;
const SLEEP_GAP_MS = 90_000; // a gap longer than this between ticks = the computer slept: not counted
const AUTO_END_PAUSED_MS = 15 * 60_000;
const PAGE_COUNTDOWN = 60; // seconds to come back to this tab and answer

const REMINDERS = [5, 2, 1]; // minutes left

export const ENDED = {
  done: 'pressed Done',
  idle: 'no activity',
  limit: 'today’s time used up',
  stopped: 'page closed',
  replaced: 'started another site',
  closed: 'page closed',
  away: 'no answer to “Still there?”',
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
  return Boolean(run) && document.hidden && !run.idle && !run.asking;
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
    const { session } = await api.practiceReport(r.id, { seconds, end, counting: counting() }, { keepalive });
    if (run !== r) return;
    r.saved = session.seconds;
    r.checking = Boolean(session.checking); // the extension is asking right now
    r.ending = false;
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
  r.asking?.cancel();
  r.bar.remove();
  document.title = r.title;
  const how = session.endedBy === 'done' ? '' : ` (${ENDED[session.endedBy] || 'stopped'})`;
  toast(`Practice on ${r.name}: ${duration(session.seconds)} saved${how}.`, session.endedBy === 'limit' ? 'warn' : 'info', 8000);
  if (session.endedBy === 'limit') notify(`Time is up on ${r.name}`, 'Today’s practice time on this site is used up. Come back to Owntube.');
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
      if (r.idle) checkPresence(r, 'idle');
    });
    await detector.start({ threshold: Math.max(60, Math.min((r.idleMinutes || 3) * 60, r.rules?.idleSeconds || Infinity)) * 1000, signal: r.abort.signal });
    r.idleWatch = true;
    paint();
  } catch {
    /* not allowed here: the time limit still applies */
  }
}

/** A browser notification, if the child allowed them (the Owntube tab is in the background while they practise). */
function notify(title, body) {
  try {
    if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, tag: 'owntube-practice', icon: '/favicon.svg' });
  } catch {
    /* some browsers only allow notifications from a service worker */
  }
}

/** "Still there?" asked by this page, when no extension does it. */
async function checkPresence(r, kind) {
  if (run !== r || !r.rules || r.asking) return;
  accumulate();
  r.asking = askPresence({ kind, name: r.name, countdown: PAGE_COUNTDOWN });
  accumulate(); // stops the clock
  paint();
  const here = await r.asking.answer;
  if (run !== r) return;
  r.asking = null;
  r.idle = false;
  r.checkAt = r.saved + r.pending + nextCheckIn(r.rules);
  accumulate();
  paint();
  if (here === false) send('away');
}

/** Reminders at 5, 2 and 1 minutes left (each once), then "Done" by itself at the limit. */
function remind(r, total) {
  const left = r.limit - total;
  if (left <= 0 && r.extend) {
    if (r.over) return;
    r.over = true;
    for (const m of REMINDERS) r.reminded.add(m);
    toast(`Today’s time on ${r.name} is done. You can finish what you are doing, then press Done.`, 'warn', 10000);
    notify(`⏰ Today’s time on ${r.name} is done`, 'You can finish what you are doing. Then press Done in Owntube.');
    return;
  }
  if (left <= 0 && !r.ending && !r.checking) {
    r.ending = true;
    send('limit');
    return;
  }
  const due = REMINDERS.filter((m) => left <= m * 60 && !r.reminded.has(m));
  if (!due.length) return;
  for (const m of due) r.reminded.add(m);
  const m = Math.min(...due);
  const text = `${m} minute${m === 1 ? '' : 's'} left on ${r.name}`;
  document.title = `⏰ ${m} min left · ${r.title}`;
  const end = r.extend ? 'You can finish what you are doing after that' : r.extension ? 'When the time is up, the site’s tab closes' : 'When the time is up, practice time stops counting';
  toast(`${text}. ${end}.`, 'warn', 10000);
  notify(`⏰ ${text}`, `${end}.`);
}

function paint() {
  if (!run) return;
  const r = run;
  const total = r.saved + r.pending + (r.wasCounting ? Math.max(0, Math.min(Date.now() - r.last, SLEEP_GAP_MS)) / 1000 : 0);
  r.time.textContent = clock(total);
  r.left.textContent = r.extend && total >= r.limit ? `extra time: ${duration(total - r.limit)}` : `${duration(Math.max(0, r.limit - total))} left today`;
  remind(r, total);
  if (counting() && total >= r.checkAt) return checkPresence(r, 'random');
  const status = r.asking || r.checking
    ? 'paused: answer “Still there?”'
    : counting()
      ? 'counting'
      : r.idle
        ? 'paused: no activity'
        : 'paused while you’re on Owntube';
  r.status.textContent = status;
  r.bar.classList.toggle('paused', !counting() || r.checking);
}

function begin(session, site, { extension = false } = {}) {
  if (run) finish({ endedBy: 'replaced', seconds: run.saved, name: run.name });
  const r = {
    id: session.id,
    name: session.name,
    url: site?.url || '',
    maxMinutes: site?.maxMinutes || session.maxMinutes || 15,
    limit: session.limitSeconds || (site?.maxMinutes || session.maxMinutes || 15) * 60,
    reminded: new Set(),
    extension,
    extend: session.atEnd === 'extend',
    // Who asks "Still there?": the extension if it can, else this page.
    rules: extensionAsks ? null : myPresenceRules(),
    checkAt: Infinity,
    title: document.title,
    idleMinutes: site?.idleMinutes || 3,
    saved: session.seconds || 0,
    pending: 0,
    last: Date.now(),
    wasCounting: false,
    idle: false,
    pausedSince: null,
    timers: [],
  };
  if (r.rules) r.checkAt = r.saved + nextCheckIn(r.rules);
  if (r.extend && r.saved >= r.limit) r.over = true;
  r.time = h('b', { class: 'practice-time' }, '0:00');
  r.status = h('span', { class: 'practice-status' });
  r.left = h('span', { class: 'practice-left muted' });
  // Reminders already passed (after a reload) aren't shown again.
  // A 5-minute session doesn't start with "5 minutes left".
  for (const m of REMINDERS) if (r.limit - r.saved <= m * 60) r.reminded.add(m);
  r.bar = h(
    'div',
    { class: 'practice-bar', role: 'status' },
    h('span', { 'aria-hidden': 'true' }, '🎯'),
    h('span', { class: 'practice-name' }, r.name),
    r.time,
    r.left,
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
  if (run && run.url === site.url) return; // already running: just open the site again
  try {
    if (run) await send('done');
    const { session } = await api.practiceStart(site.id, today());
    begin(session, site, { extension: extensionOn });
    if (location.hash.startsWith('#/practice')) renderPractice(document.querySelector('.page-host'));
  } catch (err) {
    toast(err.message, 'error');
  }
}

/** On page load: pick up a session that is still running (after a reload). */
export async function resumePractice() {
  if (run || !state.me || (state.me.role === 'child' && !(state.me.pages || []).includes('practice'))) return;
  try {
    const data = await api.practice(today());
    extensionOn = data.extension?.state === 'ok';
    extensionAsks = Boolean(data.extension?.asks);
    if (data.open) begin(data.open, data.sites.find((s) => s.id === data.open.siteId), { extension: extensionOn });
  } catch {
    /* page off or server busy */
  }
}

// ---------- the Practice page ----------
let ticket = 0;
let extensionOn = false; // the child's Chrome extension reports (it closes the tab when time is up)
let extensionAsks = false; // … and is new enough to ask "Still there?"

export async function renderPractice(view) {
  if (!view) return;
  const mine = ++ticket;
  if (!view.querySelector('.practice')) view.replaceChildren(h('div', { class: 'page-header' }, h('h1', {}, 'Practice')), h('p', { class: 'muted' }, 'Loading…'));
  let data;
  try {
    data = await api.practice(today());
  } catch (err) {
    view.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Could not load practice sites'), h('p', {}, err.message)));
    return;
  }
  if (mine !== ticket || !location.hash.startsWith('#/practice')) return;
  const rerender = () => renderPractice(view);
  const admin = isAdmin();
  const perm = await idlePermission();
  extensionOn = data.extension?.state === 'ok';
  extensionAsks = Boolean(data.extension?.asks);

  // Reminders as browser notifications (the Owntube tab is in the background while practising).
  const notifyBox =
    !admin && 'Notification' in window && Notification.permission === 'default'
      ? h(
          'p',
          { class: 'hint' },
          'Get a reminder when 5, 2 and 1 minutes are left, even while you’re on the practice site. ',
          h(
            'button',
            {
              class: 'btn small',
              type: 'button',
              onclick: async () => {
                try {
                  await Notification.requestPermission();
                } catch {
                  /* not supported */
                }
                rerender();
              },
            },
            'Allow reminders',
          ),
        )
      : null;
  // Children: what happens at the end of the time, depending on the Chrome extension.
  const extBox =
    admin || !data.sites.length
      ? null
      : extensionOn
        ? h('p', { class: 'hint' }, '⏰ Each site has a time limit for today. The Owntube Chrome extension shows reminders at 5, 2 and 1 minutes left and closes the site’s tab when the time is up, unless the site says you may finish what you’re doing.')
        : h(
            'p',
            { class: 'hint warn-note' },
            '⏰ Each site has a time limit for today. The Owntube Chrome extension isn’t reporting from your Chrome right now, so the site’s tab won’t close by itself when the time is up. Practice time still stops counting at the limit, and your parent sees it.',
          );

  const rules = myPresenceRules();
  const presenceBox =
    !rules || !data.sites.length
      ? null
      : h(
          'p',
          { class: 'hint' },
          extensionAsks
            ? `👋 Now and then a small window asks “Still there?”. Answer within ${rules.countdown} seconds, or the clock stops and the site closes.`
            : `👋 Now and then Owntube asks “Still there?” (you hear a sound). Come back to this tab and answer within ${PAGE_COUNTDOWN} seconds, or the session ends.`,
        );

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
      admin ? h('button', { class: 'btn primary', type: 'button', onclick: () => editSite(null, data, rerender) }, '＋ Add a site') : null,
      h(
        'p',
        { class: 'sub' },
        admin
          ? 'Web pages your children practise on, such as Khan Academy or Duolingo. Each opens in a new tab; Owntube keeps the time and shows it on the Dashboard.'
          : 'Press Start: the site opens in a new tab and the clock runs while you practise there. Come back and press Done when you finish. Each site has its own time for today.',
      ),
    ),
    h(
      'div',
      { class: 'practice' },
      data.sites.length
        ? h('div', { class: 'practice-grid' }, data.sites.map((s) => siteCard(s, data, rerender)))
        : h('div', { class: 'empty' }, h('h2', {}, 'No practice sites yet'), h('p', {}, admin ? 'Add a site with “＋ Add a site” and choose which children see it.' : 'Your parent hasn’t added any practice sites for you yet.')),
      extBox,
      presenceBox,
      notifyBox,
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
    s.open ? null : h('span', { class: 'muted' }, ENDED[s.endedBy] || '', s.tabsClosedAt ? ' · tab closed by the extension' : ''),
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
  const st = s.status || { state: 'ready' };
  const sessions = s.sessionsPerDay || 1;
  const limits = `${s.maxMinutes} min a day · ${sessions === 1 ? 'one session' : `${sessions} sessions`} a day`;
  const who = isAdmin() ? 'they’re' : 'you’re';
  const atEnd = s.atEnd === 'extend' ? `may finish what ${who} doing when time is up` : 'closes when time is up';
  // What the child sees: open, running, finished for today, or locked behind another site.
  const stateLine = isAdmin()
    ? null
    : st.state === 'locked'
      ? h('p', { class: 'practice-state locked' }, `🔒 Opens after you finish ${st.lockedBy.name} today`)
      : st.state === 'used'
        ? h('p', { class: 'practice-state used' }, `✓ Done for today (${duration(st.usedSeconds)}). Opens again tomorrow.`)
        : st.state === 'running'
          ? h('p', { class: 'practice-state' }, '⏱ Running now')
          : h('p', { class: 'practice-state' }, `${duration(st.remaining)} left today${st.sessionsLeft < sessions ? ` · ${st.sessionsLeft} session${st.sessionsLeft === 1 ? '' : 's'} left` : ''}`);
  // The parent sees the order per child.
  const order = isAdmin()
    ? Object.entries(s.after || {})
        .map(([kid, id]) => {
          const child = data.children.find((c) => c.id === kid)?.name;
          const first = data.sites.find((x) => x.id === id)?.name;
          return child && first ? `${child}: after ${first}` : null;
        })
        .filter(Boolean)
    : [];
  const blocked = !isAdmin() && (st.state === 'locked' || st.state === 'used');
  return h(
    'article',
    { class: `panel practice-card${blocked ? ' is-locked' : ''}` },
    h('div', { class: 'practice-icon', 'aria-hidden': 'true' }, st.state === 'locked' && !isAdmin() ? '🔒' : (s.name || host).slice(0, 1).toUpperCase()),
    h('div', { class: 'practice-text' }, h('h3', {}, s.name), h('span', { class: 'muted' }, host), h('span', { class: 'muted' }, limits), h('span', { class: 'muted' }, atEnd)),
    stateLine,
    isAdmin() ? h('p', { class: 'muted practice-who' }, names.length ? `For ${names.join(', ')}` : 'Not shown to any child yet') : null,
    order.length ? h('p', { class: 'muted practice-who' }, `🔒 Order: ${order.join(' · ')}`) : null,
    h(
      'div',
      { class: 'controls' },
      h(
        'button',
        { class: 'btn primary', type: 'button', disabled: blocked, onclick: () => startPractice(s) },
        st.state === 'locked' && !isAdmin() ? '🔒 Locked' : st.state === 'used' && !isAdmin() ? 'Done for today' : run?.url === s.url ? '↻ Back to the site' : '▶ Start',
      ),
      isAdmin() ? h('button', { class: 'btn small', type: 'button', onclick: () => editSite(s, data, rerender) }, '✎ Edit') : null,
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
async function editSite(site, data, rerender) {
  const { children } = data;
  const others = data.sites.filter((x) => x.id !== site?.id);
  const values = await openModal((close) => {
    const name = h('input', { type: 'text', maxlength: 80, value: site?.name || '', placeholder: 'e.g. Khan Academy' });
    const url = h('input', { type: 'url', inputmode: 'url', maxlength: 500, required: true, value: site?.url || '', placeholder: 'https://www.khanacademy.org' });
    const idle = h('input', { type: 'number', min: 1, max: 30, value: site?.idleMinutes || 3 });
    const max = h('input', { type: 'number', min: 5, max: 240, value: site?.maxMinutes || 15 });
    const perDay = h('input', { type: 'number', min: 1, max: 10, value: site?.sessionsPerDay || 1 });
    const atEnd = h(
      'select',
      {},
      h('option', { value: 'close', selected: site?.atEnd !== 'extend' }, 'Force close the site (e.g. games, Duolingo)'),
      h('option', { value: 'extend', selected: site?.atEnd === 'extend' }, 'Let them finish what they’re doing (e.g. Khan Academy)'),
    );
    // Per child: show the site, and optionally only after another site is finished for the day.
    const boxes = children.map((c) => {
      const box = h('input', { type: 'checkbox', checked: Boolean(site?.childIds?.includes(c.id)) });
      const after = h(
        'select',
        { 'aria-label': `${c.name}: opens after`, disabled: !box.checked || !others.length },
        h('option', { value: '' }, 'Any time (no order)'),
        others.map((o) => h('option', { value: o.id, selected: site?.after?.[c.id] === o.id }, `After ${o.name}`)),
      );
      box.addEventListener('change', () => {
        after.disabled = !box.checked || !others.length;
      });
      return { c, box, after };
    });
    return h(
      'form',
      {
        class: 'dialog-body',
        onsubmit: (e) => {
          e.preventDefault();
          const picked = boxes.filter((b) => b.box.checked);
          close({
            name: name.value,
            url: url.value,
            idleMinutes: Number(idle.value),
            maxMinutes: Number(max.value),
            sessionsPerDay: Number(perDay.value),
            atEnd: atEnd.value,
            childIds: picked.map((b) => b.c.id),
            after: Object.fromEntries(picked.filter((b) => b.after.value).map((b) => [b.c.id, b.after.value])),
          });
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
          ? boxes.map(({ c, box, after }) =>
              h('div', { class: 'practice-child-row' }, h('label', { class: 'check' }, box, ` ${c.name}`, c.practicePage ? '' : h('small', { class: 'muted' }, ' (turns their Practice page on)')), after),
            )
          : h('p', { class: 'muted' }, 'Add a child on the Family page first.'),
        others.length
          ? h('p', { class: 'hint' }, 'Optional order: “After Khan Academy” keeps this site locked for that child until they finish Khan Academy for the day (its minutes or sessions used up). Leave “Any time” for no order.')
          : null,
      ),
      h(
        'div',
        { class: 'field-row' },
        h('label', { class: 'field' }, h('span', {}, 'Minutes a day'), max),
        h('label', { class: 'field' }, h('span', {}, 'Sessions a day'), perDay),
        h('label', { class: 'field' }, h('span', {}, 'Pause after no activity (min)'), idle),
      ),
      h('p', { class: 'hint' }, 'A session counts once it has a minute of practice. Reminders come at 5, 2 and 1 minutes left.'),
      h('label', { class: 'field' }, h('span', {}, 'When the time is up'), atEnd),
      h('p', { class: 'hint' }, 'Force close needs the Owntube Chrome extension on the child’s Chrome. Extra time after the limit counts as practice too (at most 4 hours a day on one site), and “Still there?” checks go on as long as they are switched on for the child on the Family page.'),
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
