// Owntube Activity: the background worker.
//
// Every minute (and whenever the tab, window focus or idle state changes) it
// notes which website's tab is in front, adds the seconds to a local tally
// (day + domain + seconds), and every 5 minutes sends the tally to Owntube.
// Nothing is recorded until the first-run notice was acknowledged and the
// parent connected the extension to Owntube.
import { getConfig, domainOf, localDay, IDLE_SECONDS, REPORT_MINUTES } from './shared.js';

const VERSION = chrome.runtime.getManifest().version;
const MAX_STEP_SECONDS = 90; // a gap longer than this (asleep, worker stopped) isn't counted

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
    const { current, pending = {}, today = {} } = await chrome.storage.local.get(['current', 'pending', 'today']);
    const { tracking } = await ready();
    if (current && tracking) {
      const seconds = Math.min(Math.max(0, (now - current.since) / 1000), MAX_STEP_SECONDS);
      if (seconds >= 1) {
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
    await chrome.storage.local.set({ current: domain ? { domain, since: now } : null, pending, today });
  });
}

/** Sends the tally (or just "still here") to Owntube. A failed batch is sent again, unchanged. */
function report() {
  return serial(async () => {
    const { acknowledged, cfg } = await ready();
    if (!cfg.serverUrl || !cfg.token) return;
    let { sending, pending = {} } = await chrome.storage.local.get(['sending', 'pending']);
    if (!sending) {
      const entries = Object.entries(pending).map(([k, seconds]) => {
        const [day, domain] = k.split('|');
        return { day, domain, seconds };
      });
      sending = { batch: crypto.randomUUID().replace(/-/g, ''), entries };
      await chrome.storage.local.set({ sending, pending: {} });
    }
    try {
      const res = await fetch(`${cfg.serverUrl}/ext/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.token}` },
        body: JSON.stringify({ batch: sending.batch, version: VERSION, acknowledged, entries: sending.entries }),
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

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  chrome.alarms.create('tick', { periodInMinutes: 1 });
  chrome.alarms.create('report', { periodInMinutes: REPORT_MINUTES });
  if (reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
});
chrome.runtime.onStartup.addListener(async () => {
  chrome.alarms.create('tick', { periodInMinutes: 1 });
  chrome.alarms.create('report', { periodInMinutes: REPORT_MINUTES });
  const { acknowledged } = await chrome.storage.local.get('acknowledged');
  // Until the notice is read, show it again at every start of Chrome.
  if (!acknowledged) chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
  checkpoint();
});
chrome.alarms.onAlarm.addListener(async (a) => {
  await checkpoint();
  if (a.name === 'report') await report();
});
chrome.tabs.onActivated.addListener(() => checkpoint());
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.url && tab.active) checkpoint();
});
chrome.windows.onFocusChanged.addListener(() => checkpoint());
chrome.idle.onStateChanged.addListener(() => checkpoint());
chrome.storage.onChanged.addListener((changes) => {
  if (changes.acknowledged || changes.serverUrl || changes.token) checkpoint().then(report);
});
// Pages of the extension ask for a report now ("Save and test").
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === 'report-now') {
    checkpoint()
      .then(report)
      .then(() => chrome.storage.local.get(['lastOkAt', 'lastError', 'child']))
      .then(reply);
    return true;
  }
  return false;
});
