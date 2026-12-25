// Keeps the iPhone from locking while a video plays (a locked phone stops
// YouTube). Needs iOS 16.4, or iOS 18.4 for the app on the Home Screen; on
// older ones nothing happens and the phone's own Auto-Lock time counts.
export function keepAwake() {
  let wanted = false;
  let lock = null;
  let asking = false;
  async function update() {
    if (asking) return;
    asking = true;
    try {
      if (wanted && !lock && !document.hidden) {
        lock = await navigator.wakeLock?.request('screen');
        lock?.addEventListener('release', () => (lock = null));
      } else if (!wanted && lock) {
        await lock.release();
        lock = null;
      }
    } catch {
      /* not allowed now, for example on low battery */
    }
    asking = false;
    if (!wanted && lock) update(); // changed while asking
  }
  document.addEventListener('visibilitychange', update); // iOS lets go when you leave the app
  return {
    set(on) {
      wanted = on;
      update();
    },
    stop() {
      wanted = false;
      document.removeEventListener('visibilitychange', update);
      update();
    },
  };
}
