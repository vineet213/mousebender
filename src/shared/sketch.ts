/** Drawings as data: smooth strokes, tidy shapes, undo and redo. Used by the page and the extension. */
import type { Core } from './core';
import { defaults, toPath } from './spells';
import type { XY } from './types';

export interface Stroke { p: XY[]; color: string; width: number }

/** Draws a stroke with soft corners. */
export function paint(c: CanvasRenderingContext2D, s: Stroke) {
  const p = s.p; if (!p.length) return;
  c.strokeStyle = c.fillStyle = s.color; c.lineWidth = s.width; c.lineCap = c.lineJoin = 'round'; c.beginPath();
  if (p.length < 3) { c.moveTo(p[0]!.x, p[0]!.y); c.lineTo(p[p.length - 1]!.x + 0.01, p[p.length - 1]!.y); c.stroke(); return; }
  c.moveTo(p[0]!.x, p[0]!.y);
  for (let i = 1; i < p.length - 1; i++) { const a = p[i]!, b = p[i + 1]!; c.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2); }
  c.lineTo(p[p.length - 1]!.x, p[p.length - 1]!.y); c.stroke();
}

const KINDS = ['circle', 'triangle', 'square'] as const;
/** Turns a wobbly line, circle, triangle or box into a clean one. Returns null to keep it as drawn. */
export function tidy(core: Core, path: XY[], teach: () => void): XY[] | null {
  if (path.length < 6) return null;
  const a = path[0]!, b = path[path.length - 1]!, chord = Math.hypot(b.x - a.x, b.y - a.y);
  let len = 0; for (let i = 1; i < path.length; i++) len += Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.y - path[i - 1]!.y);
  const off = Math.max(...path.map(q => Math.abs((b.y - a.y) * q.x - (b.x - a.x) * q.y + b.x * a.y - b.y * a.x) / (chord || 1)));
  if (chord > 40 && len / chord < 1.12 && off / chord < 0.055) {
    const flat = Math.abs(b.y - a.y) / chord < 0.07, tall = Math.abs(b.x - a.x) / chord < 0.07;
    return [a, { x: tall ? a.x : b.x, y: flat ? a.y : b.y }];
  }
  const xs = path.map(q => q.x), ys = path.map(q => q.y), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  if (Math.min(w, h) < 24 || chord > (w + h) * 0.22) return null;
  core.clearBook(); const all = defaults();
  KINDS.forEach((k, i) => core.teach(i, toPath(all.find(s => s.id === k)!.samples[0]!)));
  const f = core.find(path); teach(); // put the person's own spellbook back
  if (f.cls < 0 || f.score < 0.74 || f.margin < 0.04) return null;
  const even = Math.abs(w - h) / Math.max(w, h) < 0.14, W = even ? (w + h) / 2 : w, H = even ? (w + h) / 2 : h, cx = x0 + w / 2, cy = y0 + h / 2;
  if (f.cls === 0) return Array.from({ length: 73 }, (_, i) => ({ x: cx + Math.cos((i / 72) * Math.PI * 2) * W / 2, y: cy + Math.sin((i / 72) * Math.PI * 2) * H / 2 }));
  if (f.cls === 2) return corners([[cx - W / 2, cy - H / 2], [cx + W / 2, cy - H / 2], [cx + W / 2, cy + H / 2], [cx - W / 2, cy + H / 2]]);
  return corners([[cx, y0], [x0 + w, y0 + h], [x0, y0 + h]]);
}
// Doubled corner points keep `paint` from rounding them away.
const corners = (c: [number, number][]): XY[] => [...c, c[0]!].flatMap(([x, y]) => [{ x, y }, { x, y }]);

export class Sketch {
  strokes: Stroke[] = []; private past: Stroke[][] = []; private future: Stroke[][] = [];
  private save() { this.past.push(this.strokes); if (this.past.length > 100) this.past.shift(); this.future = []; }
  add(s: Stroke) { this.save(); this.strokes = [...this.strokes, s]; }
  clear() { if (this.strokes.length) { this.save(); this.strokes = []; } }
  undo() { const p = this.past.pop(); if (!p) return false; this.future.push(this.strokes); this.strokes = p; return true; }
  redo() { const f = this.future.pop(); if (!f) return false; this.past.push(this.strokes); this.strokes = f; return true; }
  private rubbing = false;
  /** Rubs out whole strokes near a point. One continuous rub is one undo step. */
  erase(at: XY, r: number) {
    const keep = this.strokes.filter(s => !s.p.some((q, i) => { const o = s.p[i + 1] ?? q, dx = o.x - q.x, dy = o.y - q.y, t = Math.max(0, Math.min(1, ((at.x - q.x) * dx + (at.y - q.y) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(q.x + dx * t - at.x, q.y + dy * t - at.y) < r + s.width / 2; }));
    if (keep.length === this.strokes.length) return false;
    if (!this.rubbing) { this.save(); this.rubbing = true; } this.strokes = keep; return true;
  }
  endErase() { this.rubbing = false; }
  get canUndo() { return this.past.length > 0; } get canRedo() { return this.future.length > 0; }
}
