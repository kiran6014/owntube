// Plays one loop of a video once, in the video's own voice (Test and Reading).

/** Returns a function that stops watching. onEnd() runs when B is reached. */
export function playSegment(player, { a, b }, rate = 1, onEnd) {
  let inside = false; // the time has reached the loop (a seek takes a moment)
  player.setRate(rate);
  player.seek(a);
  player.play();
  const timer = setInterval(() => {
    const t = player.getTime();
    if (t >= a - 1 && t < b) inside = true;
    else if (inside && t >= b) {
      clearInterval(timer);
      player.pause();
      onEnd?.();
    }
  }, 100);
  return () => clearInterval(timer);
}
