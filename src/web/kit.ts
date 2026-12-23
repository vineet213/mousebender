/** Small helpers shared by the page. Text always goes in as text, never as markup. */
import type { Core } from '../shared/core';
import { cleanBook, defaults, toPath, type Spell } from '../shared/spells';
import type { Hold, Swipe } from '../shared/gestures';
import type { XY } from '../shared/types';
import type { FX } from './fx';
import type { Sound } from './sound';
import { css } from './palette';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
type Child = Node | string | null | false | undefined;
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Record<string, unknown>> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k in e && k !== 'list') (e as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, String(v));
  }
  e.append(...kids.filter((c): c is Node | string => !!c || c === ''));
  return e;
}

export interface Mode {
  enter?(): void; leave?(): void;
  start?(p: XY, slot: number): void; move?(p: XY, slot: number): void; end?(path: XY[], ok: boolean, slot: number): void;
  point?(p: XY | null): void; swipe?(d: Swipe): void; hold?(h: Hold, at: XY): void; dial?(dy: number): void; scroll?(dy: number): void;
  /** Held poses this mode answers to. Others show no ring. */
  holds?: Hold[];
  key?(e: KeyboardEvent): boolean | void;
  frame?(dt: number, t: number): void;
}
export interface App {
  fx: FX; core: Core; sound: Sound; book: Spell[];
  toast(text: string): void;
  recognise(path: XY[]): { spell: Spell; score: number } | null;
  setBook(b: Spell[]): void;
  go(mode: string): void;
  reward(spell: Spell, path: XY[]): void;
  missed(): void;
}

const NS = 'http://www.w3.org/2000/svg';
/** Fits a stroke into a box without stretching it. */
export function fit(flat: readonly number[], x: number, y: number, w: number, h: number): XY[] {
  const p = toPath(flat), xs = p.map(q => q.x), ys = p.map(q => q.y), x0 = Math.min(...xs), y0 = Math.min(...ys), pw = Math.max(...xs) - x0 || 1e-6, ph = Math.max(...ys) - y0 || 1e-6, k = Math.min(w / pw, h / ph);
  return p.map(q => ({ x: x + w / 2 + (q.x - x0 - pw / 2) * k, y: y + h / 2 + (q.y - y0 - ph / 2) * k }));
}
export function glyph(s: Pick<Spell, 'samples' | 'hue'>, size = 34): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg'), pts = fit(s.samples[0]!, 6, 6, 36, 36);
  svg.setAttribute('viewBox', '0 0 48 48'); svg.setAttribute('width', String(size)); svg.setAttribute('height', String(size)); svg.setAttribute('aria-hidden', 'true');
  const l = document.createElementNS(NS, 'polyline'); l.setAttribute('points', pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')); l.setAttribute('fill', 'none'); l.setAttribute('stroke', css(s.hue)); l.setAttribute('stroke-width', '4'); l.setAttribute('stroke-linecap', 'round'); l.setAttribute('stroke-linejoin', 'round');
  const c = document.createElementNS(NS, 'circle'), a = pts[0]!; c.setAttribute('cx', String(a.x)); c.setAttribute('cy', String(a.y)); c.setAttribute('r', '4.6'); c.setAttribute('fill', '#fff');
  svg.append(l, c); return svg;
}

export const store = {
  get<T>(k: string, fallback: T): T { try { const v = localStorage.getItem(`mb:${k}`); return v === null ? fallback : JSON.parse(v) as T; } catch { return fallback; } },
  set(k: string, v: unknown) { try { localStorage.setItem(`mb:${k}`, JSON.stringify(v)); } catch { /* private window or full: carry on without saving */ } },
};

/** Inside the extension the playground shares the extension's spellbook. On the web it uses the browser's own storage. */
const ext = typeof chrome !== 'undefined' && location.protocol === 'chrome-extension:' && !!chrome.storage?.local;
export const loadBook = async () => cleanBook(ext ? (await chrome.storage.local.get('book')).book : store.get<unknown>('book', null)) ?? defaults();
export const saveBook = (book: Spell[]) => { if (ext) void chrome.storage.local.set({ book }).then(() => chrome.runtime.sendMessage({ to: 'bg', do: 'changed' })).catch(() => {}); else store.set('book', book); };
