// Plays saved loops: each one `repeat` times with a pause of `gap` seconds in
// between, then the next one. No screen in here, so the tests can run it.
export class LoopRunner {
  /**
   * then: 'next' (stop after the last loop), 'around' (start over) or 'stop'.
   * half: 'all', or only the 'first' or 'second' half of each loop, cut by
   * spanOf (loop-half.js of the web app).
   */
  constructor({ loops, repeat = 3, gap = 0, then = 'next', half = 'all', spanOf = (l) => l, onLap, onChange }) {
    Object.assign(this, { loops, repeat, gap, then, half, spanOf, onLap, onChange });
    this.full = false; // this loop is played whole once, after its half
    this.player = null;
    this.current = null;
    this.done = 0; // times the current loop was played to its end
    this.active = false;
    this.pending = null; // what comes after the pause between repeats
    this.timer = null;
    this.arrived = false; // the time has reached the loop (a seek takes a moment)
    this.soughtAt = 0;
    this.finished = false; // the last repeat of the last loop is over
    this.pausedByYou = false;
  }

  set(options) {
    Object.assign(this, options);
    this.onChange?.();
  }

  play(loop, from) {
    if (!loop) return;
    this.#begin(loop, false);
    const { a, b } = this.span();
    this.#go(from >= a && from < b ? from : a);
  }

  /** The answer: the whole loop once, then on to what comes after the repeats. */
  playFull() {
    if (!this.current) return;
    this.#begin(this.current, true);
    this.#go(this.current.a);
  }

  /** The stretch of the current loop that is played. */
  span() {
    return this.spanOf(this.current, this.full ? 'all' : this.half);
  }

  #begin(loop, full) {
    this.#cancel();
    this.current = loop;
    this.full = full;
    this.done = 0;
    this.active = true;
  }

  stop() {
    this.#cancel();
    this.active = false;
    this.finished = false;
  }

  /** Next or previous loop. */
  step(dir) {
    const next = this.loops[this.loops.indexOf(this.current) + dir];
    if (next) this.play(next);
    else if (dir < 0) this.play(this.current || this.loops[0]);
    else if (this.then === 'around') this.play(this.loops[0]);
  }

  /** Back or forward, but never out of the loop. */
  jump(seconds) {
    if (!this.player || !this.current || this.pending) return;
    const { a, b } = this.span();
    this.player.seek(Math.min(Math.max(a, this.player.getTime() + seconds), Math.max(a, b - 0.3)));
  }

  toggle() {
    if (!this.player) return;
    if (this.finished) return this.play(this.current);
    if (this.timer) {
      // Paused during the quiet moment between two repeats: go on from there later.
      clearTimeout(this.timer);
      this.timer = null;
      this.player.hold?.(false);
      this.player.pause();
      this.pausedByYou = true;
    } else if (this.pending) {
      const go = this.pending;
      this.pending = null;
      go();
    } else {
      this.pausedByYou = !this.player.isPaused();
      this.player.toggle();
    }
    this.onChange?.();
  }

  isPaused() {
    return this.timer ? false : !this.player || this.player.isPaused();
  }

  /** The video itself is over: that is the end of a loop at its very end. */
  videoEnded() {
    if (this.active && this.current && !this.pending && !this.finished) this.#lap();
  }

  /** Call often (every 80 ms or so). */
  tick(now = Date.now()) {
    const p = this.player;
    if (!p || !this.active || !this.current || this.pending || this.finished) return;
    if (p.isPaused()) {
      // A seek can leave YouTube paused by itself; carry on unless you paused it.
      if (this.arrived || this.pausedByYou || this.nudged || now - this.soughtAt < 900) return;
      this.nudged = true;
      p.play();
      return;
    }
    const t = p.getTime();
    const { a, b } = this.span();
    if (!this.arrived) {
      if (t >= a - 1.1 && t < b) this.arrived = true;
      else if (now - this.soughtAt > 2500) {
        this.soughtAt = now;
        p.seek(a);
      }
    } else if (t >= b) this.#lap();
  }

  #go(from) {
    this.pending = null;
    this.timer = null;
    this.arrived = false;
    this.finished = false;
    this.nudged = false;
    this.pausedByYou = false;
    this.soughtAt = Date.now();
    this.player?.hold?.(false);
    this.player?.seek(from);
    this.player?.play();
    this.onChange?.();
  }

  #lap() {
    this.done += 1;
    this.onLap?.();
    const go = () => this.#go(this.span().a);
    if (!this.full && this.done < this.repeat) return this.#after(go);
    const i = this.loops.indexOf(this.current);
    const next = this.then === 'stop' ? null : this.loops[i + 1] || (this.then === 'around' ? this.loops[0] : null);
    if (next) {
      return this.#after(() => {
        this.current = next;
        this.full = false;
        this.done = 0;
        this.#go(this.span().a);
      });
    }
    this.finished = true;
    this.player.pause();
    this.onChange?.();
  }

  /** Waits `gap` seconds: quietly where the player can (YouTube), else paused. */
  #after(go) {
    if (!(this.gap > 0)) return go();
    if (this.player.hold) this.player.hold(true);
    else this.player.pause();
    this.pending = go;
    this.timer = setTimeout(go, this.gap * 1000);
  }

  #cancel() {
    clearTimeout(this.timer);
    this.timer = null;
    this.pending = null;
    this.player?.hold?.(false); // never leave the sound off
  }
}
