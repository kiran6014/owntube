// Explanations from Google AI Mode, for the parent's own Chrome (background
// worker). Off until the parent connected it on the extension's settings page
// and allowed google.com there; a child's Chrome never gets that far.
//
//  - 💡 Explain in Owntube opens a Google window and saves the answer on the loop.
//    The window stays open: the next line goes on in the same conversation, and
//    you can ask Google your own questions there (those are not read).
//  - A run (💡 Explanations › Explain all): once a minute Owntube is asked for a
//    line. Lines are asked one after another in one window, with a random pause
//    in between, and the computer is kept awake meanwhile. The list and what is
//    done live in Owntube, so a run goes on after Chrome was closed.
//
// If Google shows a sign-in or an "unusual traffic" check, the run stops and
// says so, and the window stays open. Nothing here answers such a check.
import { cleanServer } from './shared.js';
import { putGoogleQuestion, readGoogleAnswer } from './google-answer.js';

export const GOOGLE = { origins: ['https://www.google.com/*'] };
const VERSION = chrome.runtime.getManifest().version;
const ASK = /#.*[?&]ask=([A-Za-z0-9_-]{4,40})\.([A-Za-z0-9_-]{4,40})\.(\d{10,16})$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The parent's connection, or null when this Chrome is not the parent's. */
export async function explainLink() {
  const { explainServer, explainToken } = await chrome.storage.local.get(['explainServer', 'explainToken']);
  return explainServer && explainToken ? { server: cleanServer(explainServer), token: explainToken } : null;
}

async function call(link, what, body = {}) {
  let { explainClient } = await chrome.storage.local.get('explainClient');
  if (!explainClient) {
    explainClient = crypto.randomUUID();
    await chrome.storage.local.set({ explainClient });
  }
  const allowed = await chrome.permissions.contains(GOOGLE);
  const res = await fetch(`${link.server}/ext/explain/${what}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${link.token}` },
    body: JSON.stringify({ client: explainClient, version: VERSION, allowed, ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Owntube answered ${res.status}.`), { status: res.status });
  return data;
}

/** Sends an answer. If Owntube can't be reached it is kept and sent before the next line. */
async function deliver(link, what, body) {
  try {
    return await call(link, what, body);
  } catch (err) {
    if (err.status && err.status < 500) throw err; // refused: sending it again won't help
    const { explainUnsent = [] } = await chrome.storage.local.get('explainUnsent');
    await chrome.storage.local.set({ explainUnsent: [...explainUnsent, { what, body }].slice(-50) });
    throw err;
  }
}
async function sendUnsent(link) {
  const { explainUnsent = [] } = await chrome.storage.local.get('explainUnsent');
  while (explainUnsent.length) {
    try {
      await call(link, explainUnsent[0].what, explainUnsent[0].body);
    } catch (err) {
      if (!err.status || err.status >= 500) throw err;
    }
    explainUnsent.shift();
    await chrome.storage.local.set({ explainUnsent });
  }
}

/** Pages Google shows instead of an answer, known by their address. */
function blockedBy(url) {
  if (/^https:\/\/www\.google\.[a-z.]+\/sorry\//.test(url)) return 'Google showed its “unusual traffic” check.';
  if (/^https:\/\/accounts\.google\./.test(url)) return 'Google asked you to sign in.';
  if (/^https:\/\/consent\.google\./.test(url)) return 'Google asked you to accept its terms.';
  return '';
}

/** Waits for the answer to be complete: { text } | { error } | { blocked } | { closed }. */
async function readAnswer(tabId, question, seconds, next = null) {
  const until = Date.now() + seconds * 1000;
  let last = '';
  let since = 0;
  let opened = false; // the page could be looked at
  while (Date.now() < until) {
    await sleep(1000); // each look also keeps Chrome from stopping this worker
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return { closed: true };
    const blocked = blockedBy(tab.url || '');
    if (blocked) return { blocked };
    let r;
    try {
      [{ result: r }] = await chrome.scripting.executeScript({ target: { tabId }, func: readGoogleAnswer, args: [question, next] });
    } catch {
      continue; // still loading, or an error page
    }
    opened = true;
    if (r?.blocked) return { blocked: r.blocked };
    if (!r?.text) continue;
    if (r.text !== last) {
      last = r.text;
      since = Date.now();
      continue;
    }
    // Complete when it has stopped growing; without all headings only after a long silence.
    const quiet = Date.now() - since;
    if (quiet >= (!r.whole ? 20_000 : r.ready ? 1500 : 6000)) return { text: last };
  }
  return { error: !opened ? 'Google’s page did not open.' : last ? 'The answer was not finished in time.' : 'No answer in the usual format was found on Google’s page.' };
}

const questionIn = (url) => new URL(url).searchParams.get('q') || '';

// ---------- a run ----------
let busy = false;

/** Looks for work; called every minute. */
export async function explainTick() {
  if (busy) return;
  const link = await explainLink();
  if (!link) return;
  busy = true;
  try {
    await sendUnsent(link);
    await work(link);
    await chrome.storage.local.set({ explainError: '' });
  } catch (err) {
    await chrome.storage.local.set({ explainError: String(err.message || err).slice(0, 200) });
  } finally {
    busy = false;
  }
}

async function work(link) {
  let windowId = null;
  let tabId = null;
  let keep = false; // leave the window open: Google wants something from you
  try {
    for (;;) {
      const { item } = await call(link, 'next');
      if (!item) return;
      if (tabId === null) {
        chrome.power.requestKeepAwake('system'); // the screen may still go dark
        const win = await chrome.windows.create({ url: item.url, type: 'popup', focused: false, width: 520, height: 800 });
        windowId = win.id;
        tabId = win.tabs[0].id;
      } else {
        await chrome.tabs.update(tabId, { url: item.url }).catch(() => {}); // closed: seen below
      }
      const r = await readAnswer(tabId, questionIn(item.url), item.answerSeconds);
      keep = Boolean(r.blocked);
      const { more } = await deliver(link, 'result', { id: item.id, ...r });
      if (!more) return;
      const [from, to] = item.pauseSeconds;
      await sleep((from + Math.random() * (to - from)) * 1000);
    }
  } finally {
    chrome.power.releaseKeepAwake();
    if (windowId !== null && !keep) await chrome.windows.remove(windowId).catch(() => {});
  }
}

// ---------- one line, from the 💡 Explain button ----------
let latest = 0;

/** The Google window of the button, while it still shows a conversation. */
async function openChat() {
  const { explainTabId } = await chrome.storage.session.get('explainTabId');
  const tab = explainTabId ? await chrome.tabs.get(explainTabId).catch(() => null) : null;
  return tab && /^https:\/\/www\.google\.com\/search\?/.test(tab.url || '') ? tab : null;
}

/** A new conversation, in the window that is there or in a new one beside the video. */
async function newChat(url) {
  const { explainTabId } = await chrome.storage.session.get('explainTabId');
  const old = explainTabId ? await chrome.tabs.update(explainTabId, { url }).catch(() => null) : null;
  if (old) return old;
  const w = 480;
  const window = { url, type: 'popup', focused: true, width: w, height: 800 };
  const at = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
  // At the right edge of Chrome; where Chrome likes when that is off the screen.
  const win = await chrome.windows.create(at ? { ...window, height: at.height, left: at.left + at.width - w, top: at.top } : window).catch(() => chrome.windows.create(window));
  await chrome.storage.session.set({ explainTabId: win.tabs[0].id });
  return win.tabs[0];
}

/**
 * Owntube can't talk to the extension directly, so its page adds
 * ?ask=<video>.<loop>.<when> to its own address for a moment. The first line
 * starts a conversation. The next ones are put in its box, and you press Enter.
 */
export async function explainAsked(url) {
  const m = ASK.exec(url);
  if (!m || Math.abs(Date.now() - Number(m[3])) > 60_000 || Number(m[3]) === latest) return;
  const link = await explainLink();
  if (!link || new URL(url).origin !== new URL(link.server).origin || !(await chrome.permissions.contains(GOOGLE))) return;
  latest = Number(m[3]);
  const about = { videoId: m[1], loopId: m[2] };
  try {
    const q = await call(link, 'line', about);
    let tab = await openChat();
    let next = null;
    if (tab) {
      await chrome.windows.update(tab.windowId, { focused: true });
      const run = async (func, args) => (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args }))[0].result;
      const before = (await run(readGoogleAnswer, [q.next, {}]).catch(() => null))?.text || '';
      if (await run(putGoogleQuestion, [q.next]).catch(() => false)) next = { before };
    }
    if (!next) {
      tab = await newChat(q.url);
      await chrome.windows.update(tab.windowId, { focused: true });
    }
    // A question you still have to send gets more time.
    const r = await readAnswer(tab.id, next ? q.next : questionIn(q.url), q.answerSeconds + (next ? 60 : 0), next);
    if (r.text) await deliver(link, 'save', { ...about, text: r.text });
    else await call(link, 'trouble', { ...about, error: r.closed ? 'The Google window was closed before the answer was complete.' : r.blocked || r.error });
  } catch (err) {
    const error = String(err.message || err).slice(0, 200);
    await chrome.storage.local.set({ explainError: error });
    await call(link, 'trouble', { ...about, error: `The extension could not ask Google: ${error}` }).catch(() => {});
  }
}

/** "Save and test" on the settings page. */
export async function explainTest() {
  const link = await explainLink();
  if (!link) return { error: 'Not connected.' };
  try {
    await call(link, 'hello');
    return { ok: true };
  } catch (err) {
    return { error: err.message };
  }
}
