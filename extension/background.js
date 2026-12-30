// Owntube Activity: the background worker.
//
// Every minute (and whenever the tab, window focus or idle state changes) it
// notes which website's tab is in front, adds the seconds to a local tally
// (day + domain + seconds), and every 5 minutes sends the tally to Owntube.
// It also keeps visits: one stretch on one website with its start and end
// time ({ id, domain, from, to }); a visit still going on is sent again with
// a later end.
// Nothing is recorded until the first-run notice was acknowledged and the
// parent connected the extension to Owntube.
//
// Practice time limits: while a practice session runs in Owntube, it asks
// Owntube how much time is left (GET /ext/practice), shows a reminder at 5, 2
// and 1 minutes left, and when the time is up closes the site's tabs and tells
// Owntube (POST /ext/practice/<id>/closed). Same conditions: only after the
// notice was acknowledged and the extension is connected. Sites the parent set
// to "let them finish" stay open; the child is only told that the time is up.
//
// "Still there?" checks: while practice time counts, a small window
// (presence.html) asks for an answer after no mouse or keyboard for a while,
// and at random moments (rules from Owntube, set by the parent). Owntube stops
// the clock while asking (POST /ext/practice/<id>/presence). No answer: the
// site's tabs close and the session ends. For videos the Owntube page asks by
// itself; without an answer it goes to #/away and that tab is closed here.
//
// On the parent's own Chrome it can also save Google's explanations of loops
// (explain.js) and take the pictures for video notes (pictures.js): both off
// until switched on on the settings page.
import { explainAsked, explainLink, explainTest, explainTick } from './explain.js';
import { picturesFor, setUpPictures, takePicture } from './pictures.js';
import { getConfig, domainOf, localDay, onHost, IDLE_SECONDS, REPORT_MINUTES } from './shared.js';

const VERSION = chrome.runtime.getManifest().version;
const MAX_STEP_SECONDS = 90; // a gap longer than this (asleep, worker stopped) isn't counted
const VISIT_GAP_MS = 90_000; // back on the same website within this time = the same visit
const MAX_PENDING_VISITS = 500;

chrome.idle.setDetectionInterval(IDLE_SECONDS);

async function ready() {
  const [{ acknowledged }, cfg] = await Promise.all([chrome.storage.local.get('acknowledged'), getConfig()]);
  return { tracking: Boolean(acknowledged && cfg.serverUrl && cfg.token), acknowledged: Boolean(acknowledged), cfg };
}

/** The website in front right now, or null (no focused window, idle, locked, not a web page). */
async function frontDomain() {
  const state = await chrome.idle.queryState(IDLE_SECONDS);
  if (state !== 'active') return null;
  const win = await chrome.windows.getLastFocused().catch(() => null);
  if (!win || !win.focused || win.incognito) return null;
  const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
  return tab?.url ? domainOf(tab.url) : null;
}

// Changes are done one after another so two events can't lose seconds.
let queue = Promise.resolve();
function serial(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

/** Adds the time since the last check to the tally, then notes what is in front now. */
function checkpoint() {
  return serial(async () => {
    const now = Date.now();
    const { current, pending = {}, today = {}, visit = null, visitsPending = {} } = await chrome.storage.local.get(['current', 'pending', 'today', 'visit', 'visitsPending']);
    const { tracking } = await ready();
    let openVisit = visit;
    if (current && tracking) {
      const seconds = Math.min(Math.max(0, (now - current.since) / 1000), MAX_STEP_SECONDS);
      if (seconds >= 1) {
        // The visit: the same website right after the last counted stretch continues it.
        const stepEnd = current.since + seconds * 1000;
        if (openVisit && openVisit.domain === current.domain && current.since - openVisit.to <= VISIT_GAP_MS) openVisit.to = stepEnd;
        else openVisit = { id: crypto.randomUUID().replace(/-/g, '').slice(0, 20), domain: current.domain, from: current.since, to: stepEnd };
        visitsPending[openVisit.id] = { ...openVisit };
        const ids = Object.keys(visitsPending);
        if (ids.length > MAX_PENDING_VISITS) for (const id of ids.slice(0, ids.length - MAX_PENDING_VISITS)) delete visitsPending[id];
        const day = localDay(current.since);
        const key = `${day}|${current.domain}`;
        pending[key] = Math.round(((pending[key] || 0) + seconds) * 10) / 10;
        // A small copy for the popup ("today on this computer").
        if (today.day !== day) {
          today.day = day;
          today.domains = {};
        }
        today.domains[current.domain] = (today.domains[current.domain] || 0) + seconds;
      }
    }
    const domain = tracking ? await frontDomain() : null;
    await chrome.storage.local.set({ current: domain ? { domain, since: now } : null, pending, today, visit: openVisit, visitsPending });
  });
}

/** Sends the tally (or just "still here") to Owntube. A failed batch is sent again, unchanged. */
function report() {
  return serial(async () => {
    const { acknowledged, cfg } = await ready();
    if (!cfg.serverUrl || !cfg.token) return;
    let { sending, pending = {}, visitsPending = {} } = await chrome.storage.local.get(['sending', 'pending', 'visitsPending']);
    if (!sending) {
      const entries = Object.entries(pending).map(([k, seconds]) => {
        const [day, domain] = k.split('|');
        return { day, domain, seconds };
      });
      const visits = Object.values(visitsPending);
      sending = { batch: crypto.randomUUID().replace(/-/g, ''), entries, visits };
      await chrome.storage.local.set({ sending, pending: {}, visitsPending: {} });
    }
    try {
      const res = await fetch(`${cfg.serverUrl}/ext/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.token}` },
        body: JSON.stringify({ batch: sending.batch, version: VERSION, acknowledged, entries: sending.entries, visits: sending.visits || [] }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Owntube answered ${res.status}.`);
      await chrome.storage.local.set({ sending: null, lastOkAt: new Date().toISOString(), lastError: '', child: data.child || '' });
      // When the extension is removed, Chrome opens this page, which tells the parent.
      if (data.bye) chrome.runtime.setUninstallURL(`${cfg.serverUrl}${data.bye}`);
    } catch (err) {
      await chrome.storage.local.set({ lastError: String(err.message || err).slice(0, 200), lastErrorAt: new Date().toISOString() });
    }
  });
}

// ---------- practice time limits ----------
const PRACTICE_RECHECK_S = 60; // while a session runs, ask again at least this often
let practiceTimer = null;

function notify(id, title, message) {
  chrome.notifications.create(id, { type: 'basic', iconUrl: 'icons/icon128.png', title, message, priority: 2 }, () => void chrome.runtime.lastError);
}

/** Asks again after `seconds`: a timer for short waits (the worker stays awake), an alarm for longer ones. */
function practiceAgainIn(seconds) {
  clearTimeout(practiceTimer);
  const s = Math.max(3, Math.round(seconds));
  if (s < 30) practiceTimer = setTimeout(checkPractice, s * 1000);
  chrome.alarms.create('practice', { when: Date.now() + Math.max(s, 30) * 1000 });
}

const siteTabs = async (host) => (await chrome.tabs.query({})).filter((t) => t.url && onHost(t.url, host));

/** Closes every tab of the site and returns how many were closed. */
async function closeSiteTabs(host) {
  const tabs = await siteTabs(host);
  if (tabs.length) await chrome.tabs.remove(tabs.map((t) => t.id)).catch(() => {});
  return tabs.length;
}

// ---------- "Still there?" checks ----------
const WORDS = ['apple', 'river', 'music', 'tiger', 'cloud', 'lemon', 'piano', 'robot', 'snow', 'train', 'garden', 'pencil', 'orange', 'rocket', 'window', 'island'];
const PRESENCE_RECHECK_S = 30; // look for no activity this often while time counts
const AWAY_TAB_MS = 60_000; // #/away pages older than this (from the history) aren't closed
const randomMs = ([a, b]) => (a + Math.random() * (b - a)) * 1000;

/** What to do for an answer: a button after no activity; a word to type or tap for a random check. */
function challenge(kind) {
  if (kind === 'idle') return { type: 'button' };
  const words = [...WORDS].sort(() => Math.random() - 0.5).slice(0, 4);
  return { type: Math.random() < 0.5 ? 'type' : 'tap', word: words[Math.floor(Math.random() * 4)], words };
}

async function tellPresence(id, body) {
  const { cfg } = await ready();
  const res = await fetch(`${cfg.serverUrl}/ext/practice/${id}/presence`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.token}` },
    body: JSON.stringify(body),
  });
  // 404: the session is gone (Owntube was reset), nothing left to tell.
  if (!res.ok && res.status !== 404) throw new Error(`Owntube answered ${res.status}.`);
  return res.json();
}

async function openAskWindow() {
  const win = await chrome.windows.create({ url: chrome.runtime.getURL('presence.html'), type: 'popup', focused: true, width: 440, height: 360 });
  return win.id;
}

/**
 * Looks whether to ask now. Called with every practice check. Returns the
 * seconds until it wants to look again.
 * storage.presence = { id, nextAt, seenAt, ask: null | { name, until, windowId, type, word, words } }
 */
async function checkPresence(session) {
  const { presence: saved } = await chrome.storage.local.get('presence');
  const rules = session?.open ? session.presence : null;
  if (!rules) {
    if (saved) {
      await chrome.storage.local.set({ presence: null });
      if (saved.ask) await chrome.windows.remove(saved.ask.windowId).catch(() => {});
    }
    return Infinity;
  }
  const now = Date.now();
  const p = saved?.id === session.id ? saved : { id: session.id, seenAt: now, nextAt: rules.everySeconds ? now + randomMs(rules.everySeconds) : null, ask: null };
  if (p.ask) {
    // The window counts down by itself; this is for when it was lost.
    if (now < p.ask.until) return (p.ask.until - now) / 1000 + 2;
    await nobodyThere(p, session.name, session.host);
    return Infinity;
  }
  // Time that doesn't count (the child is on Owntube) moves the random check on.
  if (!session.counting && p.nextAt) p.nextAt += now - p.seenAt;
  p.seenAt = now;
  if (session.counting) {
    const idle = (await chrome.idle.queryState(Math.max(15, rules.idleSeconds))) !== 'active';
    const random = Boolean(p.nextAt) && now >= p.nextAt;
    if (idle || random) {
      const { open } = await tellPresence(session.id, { state: 'asking' });
      if (!open) return Infinity;
      const ask = { name: session.name, host: session.host, every: rules.everySeconds, until: Date.now() + rules.countdown * 1000, windowId: null, ...challenge(idle ? 'idle' : 'random') };
      await chrome.storage.local.set({ presence: { ...p, ask } });
      ask.windowId = await openAskWindow();
      await chrome.storage.local.set({ presence: { ...p, ask } });
      return rules.countdown + 2;
    }
  }
  await chrome.storage.local.set({ presence: p });
  return Math.min(PRESENCE_RECHECK_S, p.nextAt ? (p.nextAt - now) / 1000 : Infinity);
}

/** The window's answer: true or, when its countdown ran out, false. */
async function presenceAnswer(here) {
  const { presence: p } = await chrome.storage.local.get('presence');
  if (!p?.ask) return;
  const { name, host, windowId, every } = p.ask;
  if (!here) return nobodyThere(p, name, host);
  await chrome.storage.local.set({
    presence: { ...p, seenAt: Date.now(), nextAt: every ? Date.now() + randomMs(every) : null, ask: null },
    presencePending: { id: p.id, body: { state: 'here' } },
  });
  await chrome.windows.remove(windowId).catch(() => {});
  await sendPending();
  practiceAgainIn(PRESENCE_RECHECK_S);
}

/** Nobody answered: end the session in Owntube and close the question and the site's tabs. */
async function nobodyThere(p, name, host) {
  const tabs = (await siteTabs(host)).length;
  await chrome.storage.local.set({ presence: null, presencePending: { id: p.id, body: { state: 'away', tabs } } });
  await chrome.windows.remove(p.ask.windowId).catch(() => {});
  chrome.action.setBadgeText({ text: '' });
  const r = await sendPending().catch(() => null);
  if (r && !r.ended) return; // the child had pressed Done in Owntube meanwhile
  await closeSiteTabs(host);
  notify(`practice-${p.id}-away`, `${name} was closed`, 'Nobody answered “Still there?”. The time earned before that is kept.');
}

/** Tells Owntube the answer; tried again at the next check if it can't be reached. */
async function sendPending() {
  const { presencePending: m } = await chrome.storage.local.get('presencePending');
  if (!m) return null;
  const r = await tellPresence(m.id, m.body);
  await chrome.storage.local.set({ presencePending: null });
  return r;
}

/** An Owntube tab whose video was stopped because nobody answered (…/#/away?t=<when>). */
async function closeAwayTab(tabId, url) {
  const m = /#\/away\?t=(\d+)$/.exec(url);
  if (!m || Math.abs(Date.now() - Number(m[1])) > AWAY_TAB_MS) return;
  const { tracking, cfg } = await ready();
  if (!tracking || new URL(url).origin !== new URL(cfg.serverUrl).origin) return;
  // A moment for the page to send its last watch time.
  setTimeout(() => chrome.tabs.remove(tabId).catch(() => {}), 1000);
}

// One practice check or answer at a time, so two events can't ask twice.
let practiceQueue = Promise.resolve();
function practiceSerial(fn) {
  const run = practiceQueue.then(fn, fn);
  practiceQueue = run.catch(() => {});
  return practiceQueue;
}
const checkPractice = () => practiceSerial(practiceStep);

let lastPracticeCheck = 0;
async function practiceStep() {
  lastPracticeCheck = Date.now();
  const { tracking, cfg } = await ready();
  if (!tracking) return;
  let session;
  try {
    await sendPending();
    const res = await fetch(`${cfg.serverUrl}/ext/practice`, { headers: { Authorization: `Bearer ${cfg.token}` } });
    if (!res.ok) return;
    ({ session } = await res.json());
  } catch {
    return; // offline: try at the next tick
  }
  const { practiceSeen = {} } = await chrome.storage.local.get('practiceSeen');
  if (!session) {
    chrome.action.setBadgeText({ text: '' });
    await checkPresence(null);
    return;
  }
  if (!practiceSeen[session.id]) {
    // Reminders the session started past (a 5-minute session) aren't shown.
    practiceSeen[session.id] = { reminded: session.reminders.filter((m) => m * 60 >= session.limitSeconds - 2) };
  }
  const seen = practiceSeen[session.id];
  let again = Infinity;
  if (session.open) {
    const left = session.remaining;
    // Reminders at 5, 2 and 1 minutes left: once each, only the latest if several are due.
    const due = session.reminders.filter((m) => left <= m * 60 + 2 && !seen.reminded.includes(m));
    if (due.length) {
      seen.reminded.push(...due);
      const m = Math.min(...due);
      notify(`practice-${session.id}-${m}`, `⏰ ${m} minute${m === 1 ? '' : 's'} left on ${session.name}`, session.atEnd === 'extend' ? 'After that you can finish what you are doing.' : `When today’s time is up, ${session.name} will close.`);
    }
    if (session.overtime && !seen.overtime) {
      seen.overtime = true;
      notify(`practice-${session.id}-end`, `Today’s time on ${session.name} is done`, 'You can finish what you are doing. Then press Done in Owntube.');
    }
    chrome.action.setBadgeBackgroundColor({ color: '#ffb020' });
    chrome.action.setBadgeText({ text: session.overtime ? '✓' : left <= 300 ? `${Math.max(1, Math.ceil(left / 60))}m` : '' });
    // Ask again at the next reminder or the end, whichever comes first (and at least every minute).
    const marks = [...session.reminders.map((m) => left - m * 60 - 1), left + 2].filter((x) => x > 0);
    again = Math.min(PRACTICE_RECHECK_S, ...marks);
  } else if (session.closeTabs && !seen.closed) {
    const tabs = await closeSiteTabs(session.host);
    seen.closed = true;
    chrome.action.setBadgeText({ text: '' });
    notify(`practice-${session.id}-end`, `Time is up on ${session.name}`, tabs ? `Today’s practice time is used up, so ${session.name} was closed.` : `Today’s practice time on ${session.name} is used up.`);
    try {
      await fetch(`${cfg.serverUrl}/ext/practice/${session.id}/closed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.token}` },
        body: JSON.stringify({ tabs }),
      });
    } catch {
      seen.closed = false; // tell Owntube next time (the tabs are already closed)
    }
  }
  // Keep only the latest few sessions.
  const keep = Object.fromEntries(Object.entries(practiceSeen).slice(-20));
  await chrome.storage.local.set({ practiceSeen: keep });
  again = Math.min(again, await checkPresence(session));
  if (Number.isFinite(again)) practiceAgainIn(again);
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  setUpPictures(); // an update takes the page script away
  chrome.alarms.create('tick', { periodInMinutes: 1 });
  chrome.alarms.create('report', { periodInMinutes: REPORT_MINUTES });
  if (reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
});
chrome.runtime.onStartup.addListener(async () => {
  chrome.alarms.create('tick', { periodInMinutes: 1 });
  chrome.alarms.create('report', { periodInMinutes: REPORT_MINUTES });
  const { acknowledged } = await chrome.storage.local.get('acknowledged');
  // Until the notice is read, show it again at every start of Chrome.
  // (The parent's own Chrome, connected for explanations or pictures only, records nothing.)
  if (!acknowledged && !(await explainLink()) && !(await picturesFor())) chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
  checkpoint();
  explainTick();
});
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === 'practice') return checkPractice();
  if (a.name === 'tick') explainTick();
  await checkpoint();
  if (a.name === 'report') await report();
  if (a.name === 'tick') await checkPractice();
});
chrome.tabs.onActivated.addListener(() => checkpoint());
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.url) closeAwayTab(tabId, change.url);
  if (change.url) explainAsked(change.url);
  if (change.url && tab.active) {
    checkpoint();
    // A practice site may just have been opened from Owntube: start the reminders without waiting a minute.
    if (Date.now() - lastPracticeCheck > 15_000) checkPractice();
  }
});
chrome.windows.onFocusChanged.addListener(() => checkpoint());
chrome.idle.onStateChanged.addListener(async () => {
  checkpoint();
  // Ask "Still there?" right away instead of at the next look.
  if ((await chrome.storage.local.get('presence')).presence) checkPractice();
});
// The question was closed instead of answered: show it again while there is time.
chrome.windows.onRemoved.addListener((windowId) =>
  practiceSerial(async () => {
    const { presence: p } = await chrome.storage.local.get('presence');
    if (!p?.ask || p.ask.windowId !== windowId || p.ask.until - Date.now() < 1000) return;
    p.ask.windowId = await openAskWindow();
    await chrome.storage.local.set({ presence: p });
  }),
);
chrome.storage.onChanged.addListener((changes) => {
  if (changes.picturesServer || changes.token) setUpPictures();
  if (changes.acknowledged || changes.serverUrl || changes.token) checkpoint().then(report);
});
chrome.permissions.onAdded.addListener(() => setUpPictures());
chrome.permissions.onRemoved.addListener(() => setUpPictures());
// Pages of the extension ask for a report now ("Save and test").
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === 'take-picture') {
    takePicture(sender).then((url) => reply({ url }), (err) => reply({ error: err.message }));
    return true;
  }
  if (msg?.type === 'pictures-on') {
    setUpPictures().then(reply, (err) => reply({ error: err.message }));
    return true;
  }
  if (msg?.type === 'presence') {
    practiceSerial(() => presenceAnswer(msg.here === true)).then(() => reply({}));
    return true;
  }
  if (msg?.type === 'explain-test') {
    explainTest().then((r) => {
      reply(r);
      explainTick();
    });
    return true;
  }
  if (msg?.type === 'report-now') {
    checkpoint()
      .then(report)
      .then(() => chrome.storage.local.get(['lastOkAt', 'lastError', 'child']))
      .then(reply);
    return true;
  }
  return false;
});
