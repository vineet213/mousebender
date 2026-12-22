import { readFileSync } from 'node:fs';
import { Core } from '../dist/test/core.js';
import { defaults, toPath } from '../dist/test/spells.js';
export const loadCore = () => Core.load(readFileSync('static/core.wasm'));
/** mulberry32: repeatable randomness for tests */
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** A rough human copy of a shape: turned, stretched, bent, shaky and unevenly paced. */
export function sloppy(flat, rand, k = 1) {
  const p = toPath(flat), n = () => rand() - 0.5, out = [];
  const seg = p.slice(1).map((q, i) => Math.hypot(q.x - p[i].x, q.y - p[i].y)), total = seg.reduce((a, b) => a + b, 0);
  const a = n() * 0.5 * k, sx = 1 + n() * 0.5 * k, sy = 1 + n() * 0.5 * k, kx = n() * 0.16 * k, ky = n() * 0.16 * k, ph = n() * 6;
  const N = 36 + Math.floor(rand() * 60);
  for (let i = 0; i <= N; i++) {
    let d = total * i / N, j = 0;
    while (j < seg.length - 1 && d > seg[j]) d -= seg[j++];
    const t = seg[j] ? d / seg[j] : 0, w = i / N * 5 + ph;
    const x = (p[j].x + (p[j + 1].x - p[j].x) * t) * sx + kx * Math.sin(w), y = (p[j].y + (p[j + 1].y - p[j].y) * t) * sy + ky * Math.cos(w);
    out.push({ x: x * Math.cos(a) - y * Math.sin(a) + n() * 0.03 * k, y: x * Math.sin(a) + y * Math.cos(a) + n() * 0.03 * k });
  }
  return out;
}
export function teachAll(core, book = defaults()) { core.clearBook(); book.forEach((s, i) => s.samples.forEach(f => core.teach(i, toPath(f)))); return book; }
