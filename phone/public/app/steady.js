// Facebook's player on an iPhone: after a pause it can ignore "play" from our
// button (iOS wants a tap inside Facebook's own player), and what it reports can
// differ from what happens. So this looks at the time instead: a video plays
// when its time moves. No screen in here, so the tests can run it.

const PAUSED_AFTER = 400; // ms without movement, when Facebook says it is paused
const STALLED_AFTER = 1500; // … and when it says that it plays
const ANSWER_WITHIN = 2500; // "play" must move the time within this

/**
 * Wraps a player of player.js. Call watch() often (every 80 ms or so).
 * onStuck(true) = "play" was ignored; onStuck(false) = it plays after all.
 */
export function steady(player, { onStuck, clock = Date.now } = {}) {
  let last = null; // the time seen last
  let movedAt = -Infinity;
  let askedAt = null; // when "play" was asked and not answered yet
  let stuck = false;

  const isPaused = () => clock() - movedAt >= (player.isPaused() ? PAUSED_AFTER : STALLED_AFTER);
  const setStuck = (v) => {
    if (v === stuck) return;
    stuck = v;
    onStuck?.(v);
  };
  const self = {
    ...player,
    isPaused,
    isStuck: () => stuck,
    seek(t) {
      last = null; // a jump is not playing
      return player.seek(t);
    },
    play() {
      askedAt ??= clock();
      return player.play();
    },
    pause() {
      askedAt = null;
      setStuck(false);
      movedAt = -Infinity;
      last = null; // the last bit played before the pause is not playing either
      return player.pause();
    },
    toggle: () => (isPaused() ? self.play() : self.pause()),
    watch() {
      const t = Number(player.getTime());
      if (last !== null && t > last && t - last < 1) {
        movedAt = clock();
        askedAt = null;
        setStuck(false);
      } else if (askedAt !== null && clock() - askedAt > ANSWER_WITHIN) {
        askedAt = null;
        setStuck(true);
      }
      last = t;
    },
  };
  return self;
}
