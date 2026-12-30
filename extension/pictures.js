// Pictures of the video for notes (📝 Note and 📸 Snapshot in Owntube), for the
// parent's own Chrome (background worker). Off until switched on on the settings
// page. Without it Owntube has to ask to share the tab, and Chrome keeps a bar on
// the screen for as long as it is shared.
//
// Chrome lets an extension take a picture of a tab only with access to all
// websites; there is no smaller permission for it. What is done with it:
//  - owntube-page.js runs on your Owntube's address and nowhere else;
//  - a picture is taken only when that page asks, of that page's own tab, while it
//    is in front, and it is given to that page and to nobody else.
import { cleanServer, getConfig } from './shared.js';

export const PICTURES = { origins: ['<all_urls>'] };
const SCRIPT = 'owntube-page';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The Owntube that may ask, as an origin, or null: switched off, not allowed, or a child's Chrome. */
export async function picturesFor() {
  const { picturesServer } = await chrome.storage.local.get('picturesServer');
  if (!picturesServer || (await getConfig()).token || !(await chrome.permissions.contains(PICTURES))) return null;
  try {
    return new URL(cleanServer(picturesServer)).origin;
  } catch {
    return null;
  }
}

async function setUp() {
  const origin = await picturesFor();
  if ((await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT] })).length) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT] });
  if (!origin) return { ok: false };
  await chrome.scripting.registerContentScripts([{ id: SCRIPT, js: ['owntube-page.js'], matches: [`${origin}/*`], runAt: 'document_start', persistAcrossSessions: true }]);
  // Pages that are open already get it now.
  for (const tab of await chrome.tabs.query({ url: `${origin}/*` })) await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['owntube-page.js'] }).catch(() => {});
  return { ok: true };
}
// One after another: switching on fires several events at once.
let queue = Promise.resolve();
export function setUpPictures() {
  const run = queue.then(setUp, setUp);
  queue = run.catch(() => {});
  return run;
}

/** The tab the message came from, as it is on the screen. */
export async function takePicture(sender) {
  const origin = await picturesFor();
  if (!origin || sender.frameId !== 0 || !sender.tab || new URL(sender.url).origin !== origin) throw new Error('Not switched on for this page.');
  for (let left = 3; ; left -= 1) {
    const tab = await chrome.tabs.get(sender.tab.id);
    if (!tab.active) throw new Error('The Owntube tab is not in front.');
    try {
      return await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    } catch (err) {
      if (!left || !/MAX_CAPTURE/i.test(err.message)) throw err; // Chrome allows two a second
      await sleep(550);
    }
  }
}
