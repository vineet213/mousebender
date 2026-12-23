/**
 * Lets hand control stay on all day. Until you show an open hand for a moment, scratching your
 * nose or holding a cup does nothing. It dozes off again after a while without a gesture.
 */
import type { Frame } from './types';

const SHOW_MS = 250, AWAKE_MS = 10_000;
export class Wake {
  on = true;
  private until = -1; private since = 0;
  /** Call for every frame. Returns true on the frame that wakes it. */
  frame(f: Frame): boolean {
    if (!f.hands.some(h => h.pose === 'open')) { this.since = 0; return false; }
    this.since ||= f.t; if (f.t - this.since < SHOW_MS) return false;
    const was = this.awake(f.t); this.until = f.t + AWAKE_MS; return !was && this.on;
  }
  awake(t: number) { return !this.on || t < this.until; }
  /** A gesture was used, so stay awake a while longer. */
  used(t: number) { if (this.on && this.awake(t)) this.until = t + AWAKE_MS; }
  sleep() { this.until = -1; this.since = 0; }
}
