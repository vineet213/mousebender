/** Cast: draw a sigil, see what it does. A ghost hand shows how until you join in. */
import { ACTIONS, type Spell } from '../shared/spells';
import type { XY } from '../shared/types';
import { $, el, fit, glyph, type App, type Mode } from './kit';
import { ink } from './palette';
import { cloud } from './liquid';

export function outcome(s: Spell) { return s.action === 'open' && s.url ? `Opens ${new URL(s.url).hostname.replace(/^www\./, '')}` : ACTIONS[s.action].label; }

export function castMode(app: App, secret: (s: Spell, at: XY) => void): Mode & { strip(): void; demo(id: string): void } {
  const { fx } = app; const strokes = new Map<number, { p: XY[]; hue: number }>(); let done = false, hue = 0, word: { text: string; hue: number; at: XY; wait: number } | null = null; const seen = (v: boolean) => document.body.classList.toggle('touched', v), touched = () => document.body.classList.contains('touched');
  let ghost: { path: XY[]; hue: number; t: number; at: number } | null = null, wait = 0.5, which = 0; let hide = 0;

  const chips = () => {
    $('strip').replaceChildren(...app.book.filter(s => !s.hidden).map(s => {
      const b = el('button', { className: 'chip', type: 'button', 'data-bend': '', onclick: () => show(s) }, glyph(s, 40), el('span', {}, el('b', {}, s.name), el('small', {}, outcome(s))));
      b.setAttribute('aria-label', `${s.name}: ${outcome(s)}. Show me how to draw it.`); return b;
    }));
  };
  function show(s: Spell) {
    const box = Math.min(fx.w * 0.6, fx.h * 0.42); ghost = { path: dense(fit(s.samples[0]!, fx.w * (fx.w > 820 && !touched() ? 0.66 : 0.5) - box / 2, fx.h * (fx.w > 820 ? 0.42 : 0.36) - box / 2, box, box)), hue: s.hue, t: 0, at: 0 };
  }
  const card = (s: Spell | null) => {
    const c = $('card'); clearTimeout(hide);
    c.replaceChildren(...(s ? [glyph(s, 56), el('div', {}, el('b', {}, s.name), el('span', {}, s.action === 'open' ? outcome(s) : `${outcome(s)}, in the extension`)), s.action === 'open' && s.url ? el('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open it') : ''] : [el('div', {}, el('b', {}, 'Not sure about that one'), el('span', {}, 'Draw it bigger, in one stroke. ' + (app.book.some(s => !s.hidden) ? 'Tap a sigil below to see how.' : 'Your spellbook is empty, so teach it one first.')))]));
    c.hidden = false; hide = window.setTimeout(() => (c.hidden = true), s ? 4200 : 2600);
  };
  return {
    strip: chips,
    /** Replays how to draw a sigil. */
    demo(id) { const s = app.book.find(q => q.id === id) ?? app.book.find(q => !q.hidden); if (s) show(s); },
    enter() { $('cast').hidden = false; if (!done && $('view').hidden) seen(false); chips(); wait = 0.6; },
    leave() { $('cast').hidden = true; strokes.clear(); ghost = null; $('card').hidden = true; },
    start(p, slot) { seen(true); word = null; app.core.loosen(); ghost = null; wait = 9; hue = (hue + 0.137) % 1; strokes.set(slot, { p: [p], hue }); app.core.burst(90, p, { x: 0, y: 0 }, 260, hue, 0.7); },
    move(p, slot) {
      const s = strokes.get(slot); if (!s) return; const a = s.p[s.p.length - 1]!; s.p.push(p);
      flow(app, a, p, s.hue);
    },
    end(path, ok, slot) {
      const s = strokes.get(slot); strokes.delete(slot); if (!s) return;
      const xs = path.map(p => p.x), ys = path.map(p => p.y), size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      if (size < 48) { if (!done && $('view').hidden) seen(false); return; } // a tap, not a drawing
      if (!ok) { app.toast('Lost sight of your hand. Keep it inside the camera view.'); return; }
      done = true;
      const hit = app.recognise(path);
      if (!hit) { app.missed(); app.sound.miss(); app.core.burst(260, path[path.length - 1]!, { x: 0, y: 160 }, 240, s.hue, 0.9); card(null); return; }
      app.reward(hit.spell, path);
      if (hit.spell.action === 'secret') secret(hit.spell, centre(path)); else { card(hit.spell); word = { text: hit.spell.action === 'open' && hit.spell.url ? new URL(hit.spell.url).hostname.replace(/^www\./, '') : hit.spell.name, hue: hit.spell.hue, at: centre(path), wait: 1.05 }; }
    },
    frame(dt) {
      // The sigil holds for a moment, then its particles stream into what it means.
      if (word && (word.wait -= dt) <= 0) {
        const w = word, wide = Math.min(fx.w * 0.8, 980); word = null; const at = { x: Math.min(fx.w - wide / 2 - 16, Math.max(wide / 2 + 16, w.at.x)), y: Math.min(fx.h * 0.6, Math.max(fx.h * 0.3, w.at.y)) };
        const p = cloud(w.text, at, wide, Math.min(120, fx.w * 0.12)); if (p.length) { app.core.morph(p, w.hue, 2.4); fx.shock(at, 0.8); app.sound.good(4); const k = ink(w.hue); for (let i = 0; i < 10; i++) fx.splat({ x: at.x + (i / 9 - 0.5) * wide * 0.7, y: at.y }, { x: (i - 4.5) * 90, y: i % 2 ? 380 : -380 }, k, 0.12, 2.4); }
      }
      for (const s of strokes.values()) fx.trail(s.p, 7, s.hue);
      if (ghost) {
        const g = ghost, secs = 1.5, n = Math.min(g.path.length, Math.floor((g.t / secs) * g.path.length)); g.t += dt;
        for (let i = Math.max(1, g.at); i < n; i++) flow(app, g.path[i - 1]!, g.path[i]!, g.hue, 0.8);
        g.at = Math.max(1, n); fx.trail(g.path.slice(0, n), 6, g.hue, Math.min(1, (secs + 0.7 - g.t) * 2));
        if (g.t > secs && g.t - dt <= secs) { const e = centre(g.path); app.core.form(2600, g.path, e, g.hue, 2.2); fx.shock(e, 0.7); }
        if (g.t > secs + 0.7) { ghost = null; wait = 1.7; }
      } else if (!touched() && !strokes.size && (wait -= dt) < 0) { const open = app.book.filter(s => !s.hidden); if (open.length) show(open[[3, 0, 10, 5, 4, 1][which++ % 6]! % open.length]!); }
    },
  };
}
export const centre = (p: readonly XY[]): XY => { const xs = p.map(q => q.x), ys = p.map(q => q.y); return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }; };
export function dense(p: XY[], step = 5): XY[] {
  const o: XY[] = [p[0]!]; for (let i = 1; i < p.length; i++) { const a = p[i - 1]!, b = p[i]!, n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step)); for (let k = 1; k <= n; k++) o.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }); } return o;
}
/** Ink and sparks between two points. */
export function flow(app: App, a: XY, b: XY, hue: number, k = 1) {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy); if (d < 0.5) return;
  const n = Math.min(6, Math.ceil(d / 14)), c = ink(hue);
  for (let i = 1; i <= n; i++) app.fx.splat({ x: a.x + (dx * i) / n, y: a.y + (dy * i) / n }, { x: dx * 26 * k, y: dy * 26 * k }, c, 0.34 * k * Math.min(1, d / 8 / n + 0.35), 0.85);
  app.core.burst(Math.min(14, 2 + d / 5), b, { x: dx * 6, y: dy * 6 }, 90, hue, 0.8);
}
