/** Copies the visible headline into the water, and turns words into clouds of points. */
import type { XY } from '../shared/types';
import type { FX } from './fx';

const HEADLINES = '#cast .hero h1,#p-open h2,#u-menu h2';
export class Liquid {
  private key = ''; private want = 0; private canvas = document.createElement('canvas'); private due = 0;
  constructor(private fx: FX) {}

  /** The real text stays in the page for reading aloud and searching. Only its ink moves to the water. */
  frame(dt: number, now: number, off: boolean) {
    if (now > this.due) { this.due = now + 120; this.look(off); }
    this.fx.words += (this.want - this.fx.words) * (1 - Math.exp(-dt * (this.want ? 3.2 : 9))); if (this.fx.words < 0.003) this.fx.words = 0;
  }
  private look(off: boolean) {
    const e = off || this.fx.calm ? undefined : [...document.querySelectorAll<HTMLElement>(HEADLINES)].find(h => h.getClientRects().length > 0);
    const hidden = !e || (e.closest('#cast') !== null && document.body.classList.contains('touched')) || !document.fonts.check('40px Dela');
    document.body.classList.toggle('liquid', !hidden); this.want = hidden ? 0 : 1; if (hidden) { this.key = ''; return; }
    const r = e.getBoundingClientRect(), key = [e.textContent, r.x | 0, r.y | 0, r.width | 0, this.fx.w, this.fx.h, getComputedStyle(e).fontSize].join(); if (key === this.key) return; this.key = key;
    this.draw(e);
  }
  private draw(e: HTMLElement) {
    const { w, h } = this.fx, d = Math.min(devicePixelRatio || 1, 2, 2600 / w), k = this.canvas; k.width = Math.round(w * d); k.height = Math.round(h * d);
    const c = k.getContext('2d')!; c.fillStyle = '#000'; c.fillRect(0, 0, k.width, k.height); c.scale(d, d); c.fillStyle = '#fff'; c.font = `${getComputedStyle(e).fontSize} Dela`; c.textBaseline = 'alphabetic';
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), range = document.createRange();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) for (const m of (n.textContent ?? '').matchAll(/\S+/g)) { range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length); const r = range.getBoundingClientRect(), t = c.measureText(m[0]); c.fillText(m[0], r.x, r.y + (r.height + t.fontBoundingBoxAscent - t.fontBoundingBoxDescent) / 2); }
    this.fx.setWords(k);
  }
}

const sheet = document.createElement('canvas');
/** Points that fill a word, centred on `at` and no wider than `width`. */
export function cloud(text: string, at: XY, width: number, size: number, max = 4000): XY[] {
  const c = sheet.getContext('2d', { willReadFrequently: true })!; c.font = `${size}px Dela`; size *= Math.min(1, width / Math.max(1, c.measureText(text).width)); if (size < 14) return [];
  c.font = `${size}px Dela`; const w = Math.ceil(c.measureText(text).width) + 4, h = Math.ceil(size * 1.5); sheet.width = w; sheet.height = h; c.font = `${size}px Dela`; c.textBaseline = 'middle'; c.fillText(text, 2, h / 2);
  const px = c.getImageData(0, 0, w, h).data, all: XY[] = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3]! > 130) all.push({ x: at.x - w / 2 + x, y: at.y - h / 2 + y });
  // Shuffled, so any slice of it still covers the whole word.
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j]!, all[i]!]; } return all.slice(0, max);
}
