/**
 * Turns one hand into a mouse. Pure logic, like gestures.ts.
 *
 *   point            moves the pointer, like a finger on a trackpad
 *   pinch, let go    clicks
 *   pinch and move   drags
 *   pinch and stay   right-clicks
 *
 * Movement is relative: any other pose lifts the finger, so you can bring your hand back to
 * a comfortable spot. Slow movement is scaled down for small targets, fast movement up.
 */
import type { Frame, Hand, XY } from '../shared/types';

export interface MouseEvents {
  /** Shares of the screen height, so it feels the same on every screen. */
  move(dx: number, dy: number): void;
  click(): void; right(): void; down(): void; up(): void;
  /** 0..1 while a pinch is on its way to becoming a right-click. */
  holding?(amount: number): void;
}
/** Closing the fingers nudges the pointer. A pinch lands where you were aiming this long before. */
const REWIND_MS = 130;
/** Letting go between CANCEL_MS and RIGHT_MS does nothing, so a hold can be called off. */
const CANCEL_MS = 480, RIGHT_MS = 800, FREEZE_MS = 300, LOST_MS = 200;
const ease = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Mouse {
  /** 1 is normal. */
  speed = 1;
  /** For shaky hands: slower fine movement, a longer way to a drag, more patience with a slipping pinch. */
  steady = false;
  private slot = -1; private seen = 0; private held = 0; private last: { p: XY; t: number; kind: string } | null = null;
  private recent: { x: number; y: number; t: number }[] = []; private frozen = 0;
  private pinch: { t: number; x: number; y: number; state: 'maybe' | 'drag' | 'done' } | null = null;
  constructor(private on: MouseEvents) {}

  /** Lets go of everything without clicking. */
  release() { if (this.pinch?.state === 'drag') this.on.up(); if (this.pinch?.state === 'maybe') this.on.holding?.(0); this.pinch = null; this.last = null; this.recent = []; }

  frame(f: Frame) {
    // One hand is the mouse. The other can't steal it while the first is in view.
    const h = f.hands.find(q => q.slot === this.slot) ?? (f.t - this.seen > LOST_MS ? f.hands[0] : undefined);
    if (!h) { if (this.slot >= 0 && f.t - this.seen > LOST_MS) { this.release(); this.slot = -1; } return; }
    if (h.slot !== this.slot) { this.release(); this.slot = h.slot; }
    this.seen = f.t;
    if (h.pinching) this.pinched(h, f); else this.open(h, f);
  }

  /** Movement since the last frame, or null right after the tracked point changes. */
  private delta(p: XY, kind: string, h: Hand, f: Frame): XY | null {
    const l = this.last; this.last = { p, t: f.t, kind };
    if (!l || l.kind !== kind || f.t - l.t > LOST_MS) return null;
    const dt = Math.max(0.008, (f.t - l.t) / 1000), size = Math.max(0.04, h.scale), x = (-(p.x - l.p.x) * f.aspect) / size, y = (p.y - l.p.y) / size;
    const v = Math.hypot(x, y) / dt; // palm lengths per second, so distance from the camera doesn't matter
    const gain = this.speed * ease(0, this.steady ? 0.8 : 0.3, v) * ((this.steady ? 0.1 : 0.2) + 0.85 * ease(0.5, 7, v));
    return { x: x * gain, y: y * gain };
  }

  private open(h: Hand, f: Frame) {
    const g = this.pinch;
    // The camera often misses a pinch for a frame or two.
    if (g && f.t - this.held < (this.steady ? 200 : 80)) return;
    if (g) {
      this.pinch = null; this.last = null; this.frozen = f.t + FREEZE_MS; this.recent = [];
      if (g.state === 'drag') this.on.up(); else if (g.state === 'maybe') { this.on.holding?.(0); if (this.held - g.t < CANCEL_MS) this.on.click(); }
      return;
    }
    if (h.pose !== 'point') { this.last = null; return; }
    const d = this.delta(h.index, 'point', h, f);
    // Hold still for a moment after a click, so a second one lands on the same spot.
    if (!d || f.t < this.frozen) return;
    this.recent = this.recent.filter(r => f.t - r.t < REWIND_MS); this.recent.push({ ...d, t: f.t });
    if (d.x || d.y) this.on.move(d.x, d.y);
  }

  private pinched(h: Hand, f: Frame) {
    this.held = f.t;
    const d = this.delta(h.cursor, 'pinch', h, f);
    if (!this.pinch) {
      const back = this.recent.filter(r => f.t - r.t < REWIND_MS).reduce((a, r) => ({ x: a.x + r.x, y: a.y + r.y }), { x: 0, y: 0 }); this.recent = [];
      if (back.x || back.y) this.on.move(-back.x, -back.y);
      this.pinch = { t: f.t, x: 0, y: 0, state: 'maybe' }; return;
    }
    const g = this.pinch; if (!d || g.state === 'done') return;
    if (g.state === 'drag') { if (d.x || d.y) this.on.move(d.x, d.y); return; }
    g.x += d.x; g.y += d.y;
    if (Math.hypot(g.x, g.y) > (this.steady ? 0.06 : 0.028)) { g.state = 'drag'; this.on.holding?.(0); this.on.down(); this.on.move(g.x, g.y); return; }
    const k = (f.t - g.t) / RIGHT_MS; if (k >= 1) { g.state = 'done'; this.on.holding?.(0); this.on.right(); } else if (f.t - g.t > CANCEL_MS) this.on.holding?.(k);
  }
}
