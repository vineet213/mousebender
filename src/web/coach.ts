/** Tells you, in plain words, what the camera can and can't see. Also looks after your arm. */
import type { Frame } from '../shared/types';
import type { Stats } from '../shared/tracker';

const REST_AFTER = 10 * 60_000, GONE_AFTER = 10 * 60_000, FORGET = 60_000;
export interface CoachHost { say(text: string, detail: string): void; announce(text: string): void; stats: Stats; rest(): void; gone(): void }

/** What is worth saying about this frame. First match wins. */
export function advice(f: Frame | null, unseen: number, paused: boolean): string {
  if (paused) return 'Paused';
  const h = f?.hands[0];
  if (!h) return unseen > 1500 ? "Can't see your hand. Raise it to chest height and face a light." : 'Looking for your hand';
  if (h.scale > 0.38) return 'Too close. Move back a little.';
  if (h.pts.some(p => p.x < 0.02 || p.x > 0.98 || p.y < 0.02 || p.y > 0.98)) return 'Your hand is leaving the picture.';
  return h.pinching ? 'Drawing' : 'Ready. Pinch to draw.';
}

export class Coach {
  private on = false; private last: Frame | null = null; private seen = 0; private busy = 0; private next = 0; private paused = false;
  private said = ''; private spoke = 0; private then = 0;
  constructor(private o: CoachHost) {}
  start() { this.on = true; this.last = null; this.seen = this.then = performance.now(); this.busy = 0; this.said = ''; }
  stop() { this.on = false; this.last = null; }
  frame(f: Frame, paused: boolean) { this.last = f; this.paused = paused; if (f.hands.length) this.seen = performance.now(); }
  tick(now: number) {
    if (!this.on || now < this.next) return;
    this.next = now + 500; const dt = Math.min(2000, now - this.then); this.then = now; const unseen = now - this.seen;
    if (unseen < 1000 && !this.paused) this.busy += dt; else if (unseen > FORGET) this.busy = 0;
    if (this.busy > REST_AFTER) { this.busy = 0; this.o.rest(); }
    if (unseen > GONE_AFTER) { this.o.gone(); return; }
    const t = advice(this.last, unseen, this.paused), s = this.o.stats;
    this.o.say(t, s.fps ? `${Math.round(s.lag)} ms behind, ${Math.round(s.fps)} frames a second` : '');
    // Screen readers hear changes, but not every flicker.
    if (t !== this.said && t !== 'Drawing' && now - this.spoke > 3000) { this.said = t; this.spoke = now; this.o.announce(t); }
  }
}
