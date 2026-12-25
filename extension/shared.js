// Shared by the background worker and the extension's pages.
// What this extension records, in plain words. Shown on the first-run page,
// in the toolbar popup and on the settings page.
export const DISCLOSURE = [
  'This extension records which websites you visit in Chrome and how long you spend on each one, and sends that to your parent’s Owntube dashboard.',
  'It records only the website’s name (for example khanacademy.org), the minutes spent there and when each visit started and ended, counted while a Chrome window is in front and you are using the computer.',
  'It does not record the pages you open on a website, page titles, what you type, passwords, or what is on the page.',
  'Practice sites with a time limit (set by your parent in Owntube): it shows a reminder when 5, 2 and 1 minutes are left, and closes that site’s tabs when today’s time is up (on some sites your parent lets you finish what you are doing). Your parent is told when it closed them.',
  'If your parent switched on “Still there?” checks: while practice time counts, a small window asks you to answer when the mouse and keyboard weren’t used for a while, and now and then at random. If you don’t answer in 30 seconds, the practice session ends, the site’s tabs close and your parent is told. The same happens to a video in Owntube when you don’t answer the question there.',
  'It also hides the title strip, the dimming and the “More videos” box that YouTube draws over videos shown inside Owntube. This only changes how those videos look on your screen: nothing is read from the video or sent anywhere. You can turn it off in the extension’s toolbar popup.',
  'Your parent can see this information. If the extension is turned off or removed, your parent’s dashboard shows that it stopped.',
];

export const IDLE_SECONDS = 120; // no mouse or keyboard for 2 minutes = not using the computer
export const REPORT_MINUTES = 5;

/** The settings: from the parent's Chrome policy (managed) if set, else the settings page. */
export async function getConfig() {
  const local = await chrome.storage.local.get(['serverUrl', 'token']);
  let managed = {};
  try {
    managed = await chrome.storage.managed.get(['serverUrl', 'token']);
  } catch {
    /* not managed */
  }
  return {
    serverUrl: cleanServer(managed.serverUrl || local.serverUrl || ''),
    token: String(managed.token || local.token || '').trim(),
    managed: Boolean(managed.serverUrl || managed.token),
  };
}

export function cleanServer(u) {
  const t = String(u || '').trim().replace(/\/+$/, '');
  if (!t) return '';
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

/** "https://www.khanacademy.org/math/…" → "khanacademy.org". Only http(s) pages count. */
export function domainOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.hostname.toLowerCase().replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

export function localDay(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function minutes(s) {
  const m = Math.round((s || 0) / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

/** True if `url` is on `host` (a practice site's domain, without "www.") or one of its subdomains. */
export function onHost(url, host) {
  const d = domainOf(url);
  if (!d || !host) return false;
  return d === host || d.endsWith(`.${host}`);
}
