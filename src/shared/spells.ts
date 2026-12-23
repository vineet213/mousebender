/** The spellbook: what each sigil looks like and what it does. */
import type { XY } from './types';

export const ACTIONS = {
  open: { label: 'Open a website', where: 'tabs' },
  reload: { label: 'Reload the page', where: 'tabs' },
  newtab: { label: 'New tab', where: 'tabs' },
  closetab: { label: 'Close this tab', where: 'tabs' },
  reopen: { label: 'Reopen closed tab', where: 'tabs' },
  nexttab: { label: 'Next tab', where: 'tabs' },
  prevtab: { label: 'Previous tab', where: 'tabs' },
  back: { label: 'Go back', where: 'page' },
  forward: { label: 'Go forward', where: 'page' },
  top: { label: 'Scroll to the top', where: 'page' },
  bottom: { label: 'Scroll to the bottom', where: 'page' },
  play: { label: 'Play or pause', where: 'page' },
  mute: { label: 'Mute or unmute', where: 'page' },
  ahead: { label: 'Skip ahead 10 seconds', where: 'page' },
  rewind: { label: 'Go back 10 seconds', where: 'page' },
  faster: { label: 'Change playback speed', where: 'page' },
  nextslide: { label: 'Next slide', where: 'page' },
  prevslide: { label: 'Previous slide', where: 'page' },
  draw: { label: 'Start or stop drawing', where: 'page' },
  clear: { label: 'Clear drawings', where: 'page' },
  secret: { label: 'Something hidden', where: 'page' },
} as const;
export type Action = keyof typeof ACTIONS;

export interface Spell {
  id: string; name: string; action: Action; url?: string;
  /** 0..1 position on the ink colour ramp */
  hue: number;
  /** Example strokes, each a flat x,y list */
  samples: number[][];
  builtin?: boolean; hidden?: boolean;
}

const LIMITS = { spells: 60, samples: 6, points: 128, name: 40, url: 2048, file: 400_000 };
export { LIMITS };

const TAU = Math.PI * 2;
const curve = (n: number, f: (t: number) => [number, number]) => Array.from({ length: n + 1 }, (_, i) => f(i / n)).flat();
const S = {
  circle: curve(48, t => [Math.sin(t * TAU), -Math.cos(t * TAU)]),
  triangle: [0.5, 0, 1, 0.9, 0, 0.9, 0.5, 0],
  square: [0, 0, 1, 0, 1, 1, 0, 1, 0, 0],
  zed: [0, 0, 1, 0, 0, 1, 1, 1],
  caret: [0, 1, 0.5, 0, 1, 1],
  em: [0, 1, 0.12, 0, 0.5, 0.75, 0.88, 0, 1, 1],
  en: [0, 1, 0.02, 0, 0.98, 1, 1, 0],
  why: [0, 0, 0.45, 0.5, 0.95, 0, 0.45, 0.62, 0.1, 1.25],
  gee: [...curve(30, t => [0.5 + 0.5 * Math.cos(-0.75 - t * 4.7), 0.5 + 0.5 * Math.sin(-0.75 - t * 4.7)]), 0.98, 0.52, 0.55, 0.52],
  ess: curve(40, t => t < 0.5
    ? [0.5 + 0.42 * Math.cos(-0.5 - t * 2 * 4.2), 0.27 + 0.27 * Math.sin(-0.5 - t * 2 * 4.2)]
    : [0.5 + 0.42 * Math.cos(-1.57 + (t - 0.5) * 2 * 4.2), 0.81 + 0.27 * Math.sin(-1.57 + (t - 0.5) * 2 * 4.2)]),
  star: [0.2, 1, 0.5, 0, 0.8, 1, 0, 0.38, 1, 0.38, 0.2, 1],
  infinity: curve(60, t => [Math.sin(t * TAU), Math.sin(t * TAU * 2) * 0.42]),
  spiral: curve(80, t => [Math.cos(t * TAU * 2.6) * t, Math.sin(t * TAU * 2.6) * t]),
  heart: curve(50, t => { const a = t * TAU; return [Math.sin(a) ** 3, -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 17]; }),
};
const spell = (id: string, name: string, action: Action, hue: number, shape: number[], extra: Partial<Spell> = {}): Spell =>
  ({ id, name, action, hue, samples: [shape], builtin: true, ...extra });

export const defaults = (): Spell[] => [
  spell('circle', 'Circle', 'nexttab', 0.05, S.circle),
  spell('triangle', 'Triangle', 'play', 0.62, S.triangle),
  spell('square', 'Square', 'draw', 0.3, S.square),
  spell('y', 'Y', 'open', 0.0, S.why, { url: 'https://www.youtube.com/' }),
  spell('g', 'G', 'open', 0.45, S.gee, { url: 'https://github.com/' }),
  spell('m', 'M', 'open', 0.15, S.em, { url: 'https://mail.google.com/' }),
  spell('n', 'N', 'newtab', 0.75, S.en),
  spell('z', 'Z', 'reopen', 0.9, S.zed),
  spell('s', 'S', 'faster', 0.55, S.ess),
  spell('caret', 'Peak', 'top', 0.35, S.caret),
  spell('star', 'Star', 'clear', 0.2, S.star),
  spell('infinity', 'Loop', 'secret', 0.5, S.infinity, { hidden: true }),
  spell('spiral', 'Spiral', 'secret', 0.5, S.spiral, { hidden: true }),
  spell('heart', 'Heart', 'secret', 0.97, S.heart, { hidden: true }),
];

export const toPath = (flat: readonly number[]): XY[] => {
  const p: XY[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) p.push({ x: flat[i]!, y: flat[i + 1]! });
  return p;
};

/** Even, compact copy of a stroke, scaled to a unit box, ready to save as an example. */
export function toSample(path: readonly XY[], n = 48): number[] {
  const xs = path.map(p => p.x), ys = path.map(p => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), size = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0) || 1;
  const m = Math.min(n, path.length), out: number[] = [];
  for (let i = 0; i < m; i++) {
    const p = path[Math.round((i * (path.length - 1)) / Math.max(1, m - 1))]!;
    out.push(+((p.x - x0) / size).toFixed(4), +((p.y - y0) / size).toFixed(4));
  }
  return out;
}

/** Only plain web links. Blocks javascript:, data:, file: and links that hide a login. */
export function safeUrl(input: unknown): string | null {
  if (typeof input !== 'string' || !input.trim() || input.length > LIMITS.url) return null;
  const text = input.trim();
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) && !/^(localhost|[\w-]+(\.[\w-]+)+):\d+(\/|$)/i.test(text) ? text : `https://${text}`);
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password || !u.hostname) return null;
    return u.href;
  } catch { return null; }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Rebuilds a spell from untrusted data, field by field. Returns null if anything is off. */
export function cleanSpell(v: unknown): Spell | null {
  if (!isObj(v)) return null;
  const { id, name, action, hue, samples } = v;
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(id)) return null;
  if (typeof name !== 'string') return null;
  // Control and text-direction characters could disguise a name in the list.
  const label = name.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, LIMITS.name);
  if (!label || typeof action !== 'string' || !Object.hasOwn(ACTIONS, action)) return null;
  if (!Array.isArray(samples) || !samples.length || samples.length > LIMITS.samples) return null;
  const strokes: number[][] = [];
  for (const s of samples) {
    if (!Array.isArray(s) || s.length < 4 || s.length > LIMITS.points * 2 || s.length % 2) return null;
    if (!s.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e4)) return null;
    strokes.push(s.slice() as number[]);
  }
  const out: Spell = { id, name: label, action: action as Action, hue: typeof hue === 'number' && hue >= 0 && hue <= 1 ? hue : 0.1, samples: strokes };
  if (action === 'open') {
    const url = safeUrl(v.url);
    if (!url) return null;
    out.url = url;
  }
  if (v.builtin === true) out.builtin = true;
  if (v.hidden === true && action === 'secret') out.hidden = true;
  return out;
}

export function cleanBook(v: unknown): Spell[] | null {
  if (!Array.isArray(v) || v.length > LIMITS.spells) return null;
  const seen = new Set<string>(), out: Spell[] = [];
  for (const s of v) {
    const c = cleanSpell(s);
    if (!c || seen.has(c.id)) return null;
    seen.add(c.id); out.push(c);
  }
  return out;
}

export const exportPack = (book: readonly Spell[]) =>
  JSON.stringify({ mousebender: 1, spells: book.filter(s => !s.hidden).map(({ builtin: _b, ...s }) => s) });

export function importPack(text: string): Spell[] {
  if (text.length > LIMITS.file) throw new Error('That file is too big to be a spell pack.');
  let v: unknown;
  try { v = JSON.parse(text); } catch { throw new Error("That file isn't a spell pack."); }
  if (!isObj(v) || v.mousebender !== 1) throw new Error("That file isn't a spell pack.");
  const book = cleanBook(v.spells);
  if (!book?.length) throw new Error('That pack is damaged or has an unsafe link, so nothing was added.');
  return book.map(({ builtin: _b, hidden: _h, ...s }) => s);
}

/** Minimum confidence and lead over the runner-up before a sigil counts. */
export const CAST = { score: 0.68, margin: 0.035 };
