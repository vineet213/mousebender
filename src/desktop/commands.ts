/** What the desktop app may do. Rust keeps the same list (desktop/src/act.rs) and refuses anything else. */
import { defaults, safeUrl, type Spell } from '../shared/spells';

export const KEYS = {
  play: 'Play or pause', mute: 'Mute or unmute', nexttrack: 'Next track', prevtrack: 'Previous track',
  nextslide: 'Next slide', prevslide: 'Previous slide', showdesktop: 'Show the desktop', taskview: 'See all windows', screenshot: 'Take a screenshot',
  nexttab: 'Next browser tab', prevtab: 'Previous browser tab', newtab: 'New browser tab', reopentab: 'Reopen closed tab', back: 'Go back', forward: 'Go forward',
} as const;
export type Key = keyof typeof KEYS;
export type Command =
  | { k: 'move'; dx: number; dy: number } | { k: 'click' | 'right' | 'down' | 'up' | 'beat' } | { k: 'scroll'; d: number }
  | { k: 'volume'; up: boolean } | { k: 'key'; name: Key } | { k: 'swipe'; left: boolean } | { k: 'open'; url: string };

/** `open` or a key, for each built-in shape. */
export interface Choice { action: Key | 'open'; url?: string }
export interface Options { speed: number; click: boolean; wake: boolean; steady: boolean; hold: number; reach: number; choices: Record<string, Choice> }
const CHOICES: Record<string, Choice> = {
  circle: { action: 'taskview' }, triangle: { action: 'play' }, square: { action: 'screenshot' }, y: { action: 'open', url: 'https://www.youtube.com/' }, g: { action: 'open', url: 'https://github.com/' },
  m: { action: 'open', url: 'https://mail.google.com/' }, n: { action: 'newtab' }, z: { action: 'reopentab' }, s: { action: 'nexttrack' }, caret: { action: 'showdesktop' }, star: { action: 'mute' },
};
/** The shapes used on the desktop: the same ones as the extension, without the hidden ones. */
export const shapes = (): Spell[] => defaults().filter(s => s.id in CHOICES);

export function cleanOptions(v: unknown): Options {
  const o = (typeof v === 'object' && v ? v : {}) as Record<string, unknown>, c = (typeof o.choices === 'object' && o.choices ? o.choices : {}) as Record<string, unknown>;
  const choices = Object.fromEntries(Object.entries(CHOICES).map(([id, d]) => {
    const q = (Object.hasOwn(c, id) && typeof c[id] === 'object' && c[id] ? c[id] : {}) as Record<string, unknown>;
    if (q.action === 'open') { const url = safeUrl(q.url); return [id, url ? { action: 'open', url } : d]; }
    return [id, typeof q.action === 'string' && Object.hasOwn(KEYS, q.action) ? { action: q.action as Key } : d];
  })) as Record<string, Choice>;
  const num = (k: string, lo: number, hi: number) => { const n = o[k]; return typeof n === 'number' && n >= lo && n <= hi ? n : 1; };
  return { speed: num('speed', 0.4, 2.5), hold: num('hold', 0.7, 3), reach: num('reach', 0.5, 1.3), click: o.click !== false, wake: o.wake !== false, steady: o.steady === true, choices };
}
export const describe = (c: Choice) => (c.action === 'open' ? `Open ${new URL(c.url!).hostname.replace(/^www\./, '')}` : KEYS[c.action]);
const STORE = 'mb:desktop';
export const loadOptions = () => { try { return cleanOptions(JSON.parse(localStorage.getItem(STORE) ?? 'null')); } catch { return cleanOptions(null); } };
export const saveOptions = (o: Options) => { try { localStorage.setItem(STORE, JSON.stringify(o)); } catch { /* full: keep going without saving */ } };

export interface Status { state: 'off' | 'starting' | 'on' | 'error'; mode: 'mouse' | 'magic'; message?: string }
