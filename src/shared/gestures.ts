/** Turns smoothed hands into intentions. Pure logic: no camera, no DOM, easy to test. */
import type { Frame, Hand, XY } from './types';

export type Swipe = 'left' | 'right';
export type Hold = 'open' | 'crossed' | 'horns' | 'thumb';
export interface Events {
  strokeStart?(p: XY, slot: number): void;
  strokeMove?(p: XY, slot: number): void;
  /** `ok` is false when the hand was lost mid-stroke. */
  strokeEnd?(path: XY[], ok: boolean, slot: number): void;
  point?(p: XY | null): void;
  /** Movement since the last frame, as a share of the screen height. */
  scroll?(dy: number): void;
  dial?(dy: number): void;
  swipe?(dir: Swipe): void;
  /** Called with 0..1 while a pose is held, then `hold` fires once. */
  holding?(pose: Hold, amount: number, at: XY): void;
  hold?(pose: Hold, at: XY): void;
}

/** The middle of the camera view covers the whole screen, so small, rested movements reach everywhere. */
const REACH = { x: 0.62, y: 0.6, cx: 0.5, cy: 0.52 };
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
/** Camera space to screen space: mirrored, 0..1. */
export const toScreen = (p: XY): XY => ({
  x: clamp(0.5 - (p.x - REACH.cx) / REACH.x),
  y: clamp(0.5 + (p.y - REACH.cy) / REACH.y),
});

const HOLD_MS: Record<Hold, number> = { open: 650, crossed: 1000, horns: 650, thumb: 650 };
/** Points this close to letting go are the fingers opening, not the drawing. */
const TAIL_MS = 55;
const LOST_MS = 220;

interface Track {
  stroke: { p: XY; t: number }[] | null;
  seen: number; pose: string; since: number; anchor: XY; fired: boolean; last: XY | null;
  trail: { x: number; y: number; t: number }[];
}
const fresh = (): Track => ({ stroke: null, seen: 0, pose: 'none', since: 0, anchor: { x: 0, y: 0 }, fired: false, last: null, trail: [] });

export class Gestures {
  private tracks = new Map<number, Track>();
  private quietUntil = 0;
  private pointing = false;
  constructor(private on: Events) {}

  reset() {
    for (const [slot, k] of this.tracks) this.end(k, slot, false);
    this.tracks.clear();
    this.stopPointing();
  }
  /** Ignore everything but strokes for a moment, e.g. right after a cast. */
  quiet(t: number, ms: number) { this.quietUntil = Math.max(this.quietUntil, t + ms); }

  frame(f: Frame) {
    let pointed = false;
    for (const h of f.hands) {
      const k = this.tracks.get(h.slot) ?? fresh();
      this.tracks.set(h.slot, k);
      k.seen = f.t;
      if (this.hand(h, k, f)) pointed = true;
    }
    if (!pointed) this.stopPointing();
    for (const [slot, k] of this.tracks) {
      if (f.t - k.seen > LOST_MS) { this.end(k, slot, false); this.tracks.delete(slot); }
    }
  }

  private stopPointing() { if (this.pointing) { this.pointing = false; this.on.point?.(null); } }

  private end(k: Track, slot: number, ok: boolean) {
    if (!k.stroke) return;
    const s = k.stroke, last = s[s.length - 1]!.t;
    const kept = s.filter(q => last - q.t >= TAIL_MS);
    k.stroke = null;
    this.on.strokeEnd?.((kept.length > 3 ? kept : s).map(q => q.p), ok, slot);
  }

  private hand(h: Hand, k: Track, f: Frame): boolean {
    const t = f.t;
    if (h.pinching) {
      const p = toScreen(h.cursor);
      if (!k.stroke) { k.stroke = [{ p, t }]; this.on.strokeStart?.(p, h.slot); }
      else if (k.stroke.length < 4000) { k.stroke.push({ p, t }); this.on.strokeMove?.(p, h.slot); }
      k.pose = 'pinch'; k.last = null; k.trail.length = 0;
      return false;
    }
    if (k.stroke) { this.end(k, h.slot, true); this.quiet(t, 350); }

    if (h.pose !== k.pose) {
      if (isHold(k.pose) && !k.fired) this.on.holding?.(k.pose, 0, toScreen(h.palm));
      k.pose = h.pose; k.since = t; k.anchor = h.palm; k.fired = false; k.last = null; k.trail.length = 0;
    }
    const dy = k.last ? h.palm.y - k.last.y : 0;
    k.last = h.palm;
    if (t < this.quietUntil) { k.since = t; k.anchor = h.palm; k.trail.length = 0; return false; }

    if (h.pose === 'point') {
      this.pointing = true;
      this.on.point?.(toScreen(h.index));
      return true;
    }
    if (h.pose === 'fist') { if (t - k.since > 120 && dy) this.on.scroll?.(dy / REACH.y); return false; }
    if (h.pose === 'peace') { if (t - k.since > 180 && dy) this.on.dial?.(dy / REACH.y); return false; }
    if (h.pose === 'open' && this.swiped(h, k, f)) return false;
    if (isHold(h.pose) && !k.fired) {
      // Holding means holding still. Drifting restarts the clock.
      const moved = Math.hypot((h.palm.x - k.anchor.x) * f.aspect, h.palm.y - k.anchor.y);
      if (moved > h.scale * 0.45) { k.since = t; k.anchor = h.palm; }
      const amount = clamp((t - k.since) / HOLD_MS[h.pose]);
      const at = toScreen(h.palm);
      this.on.holding?.(h.pose, amount, at);
      if (amount >= 1) { k.fired = true; this.on.holding?.(h.pose, 0, at); this.on.hold?.(h.pose, at); }
    }
    return false;
  }

  private swiped(h: Hand, k: Track, f: Frame): boolean {
    k.trail.push({ x: h.palm.x * f.aspect, y: h.palm.y, t: f.t });
    while (k.trail[0] && f.t - k.trail[0].t > 320) k.trail.shift();
    const a = k.trail[0]!, dx = h.palm.x * f.aspect - a.x, dy = h.palm.y - a.y;
    if (Math.abs(dx) < h.scale * 1.5 || Math.abs(dx) < Math.abs(dy) * 2) return false;
    k.trail.length = 0; k.since = f.t; k.anchor = h.palm;
    this.quiet(f.t, 800); // the hand has to travel back
    // The camera sees you mirrored: its rightward motion is your leftward one.
    this.on.swipe?.(dx > 0 ? 'left' : 'right');
    return true;
  }
}
const isHold = (p: string): p is Hold => p in HOLD_MS;
