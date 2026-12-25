// An app on the Home Screen can stay in the iPhone's memory for days, so it
// would go on showing the version it was opened with. This asks the server
// which version is the newest, and loads it.

const ask = () => fetch('/version', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : null)).catch(() => null);
const mine = ask(); // the version that is running now
let newer = false;

export const runningVersion = () => mine;
export const isOutdated = () => newer;

/** Calls onNewer when the app comes back to the screen and there is a new version. */
export function watchVersion(onNewer) {
  const check = async () => {
    if (document.hidden || newer) return;
    const [was, is] = await Promise.all([mine, ask()]);
    if (!was || !is || was === is) return;
    newer = true;
    onNewer();
  };
  document.addEventListener('visibilitychange', check);
  window.addEventListener('pageshow', (e) => e.persisted && check());
  setInterval(check, 10 * 60_000);
}

/** Throws away every stored copy of the app's files and starts again. You stay logged in. */
export async function clearAndReload() {
  try {
    const workers = (await navigator.serviceWorker?.getRegistrations()) || [];
    await Promise.all(workers.map((w) => w.unregister()));
    if (window.caches) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
    const files = performance.getEntriesByType('resource').map((e) => new URL(e.name)).filter((u) => u.origin === location.origin && /^\/(app|js)\/|\.css$/.test(u.pathname));
    // "reload" goes past the browser's store and replaces what is in it.
    await Promise.all(['/', ...new Set(files.map((u) => u.pathname))].map((u) => fetch(u, { cache: 'reload' })));
  } catch {
    /* no connection: the reload below says so */
  }
  location.reload();
}
