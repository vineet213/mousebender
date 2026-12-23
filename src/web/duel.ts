/** Duel: runes sink towards you. Draw a rune's shape to break it. Forty-five seconds, three wards. */
import type { Spell } from '../shared/spells';
import type { XY } from '../shared/types';
import { $, fit, store, type App, type Mode } from './kit';
import { centre, flow } from './cast';

interface Rune { s: Spell; x: number; y: number; v: number; size: number; sway: number; born: number }
const LENGTH = 45;
/** Runes appear below the score, never behind the menu. */
const TOP = () => (innerWidth > 860 ? 140 : 190);
export function duelMode(app: App): Mode {
  const { fx, core, sound } = app; let runes: Rune[] = [], on = false, left = 0, score = 0, streak = 0, wards = 3, next = 0, last = '', hue = 0, best = store.get('best', 0); const live = new Map<number, { p: XY[]; hue: number }>();
  const hud = () => { $('u-score').textContent = String(score); $('u-streak').textContent = streak > 1 ? `×${Math.min(5, 1 + Math.floor(streak / 3))}` : ''; $('u-time').textContent = `${Math.max(0, Math.ceil(left))}s`; $('u-wards').textContent = '●'.repeat(wards) + '○'.repeat(3 - wards); $('u-wards').setAttribute('aria-label', `${wards} of 3 wards left`); };
  const begin = () => { const pool = usable(); if (pool.length < 2) return app.toast('You need at least two sigils in your spellbook to play.'); runes = []; on = true; left = LENGTH; score = streak = 0; wards = 3; next = 0.4; $('u-menu').hidden = true; $('u-hud').hidden = false; sound.good(0); hud(); };
  const finish = () => { on = false; const record = score > best; if (record) { best = score; store.set('best', best); core.burst(5000, { x: fx.w / 2, y: fx.h * 0.4 }, { x: 0, y: 0 }, 1200, 0.2, 3); } for (const r of runes) core.burst(150, r, { x: 0, y: 0 }, 300, r.s.hue, 1); runes = []; sound.over(); $('u-hud').hidden = true; $('u-menu').hidden = false; $('u-title').textContent = record && score ? `New best: ${score}` : wards ? `Time! You scored ${score}` : `Your wards broke at ${score}`; $('u-text').textContent = `Best so far: ${best}. Breaking several in a row multiplies your points.`; $('u-go').textContent = 'Play again'; };
  const usable = () => app.book.filter(s => !s.hidden);
  $('u-go').onclick = begin;
  const hurt = (r: Rune) => { wards--; streak = 0; sound.miss(); fx.shock({ x: r.x, y: fx.h - 90 }, 1.2); core.burst(700, { x: r.x, y: fx.h - 90 }, { x: 0, y: -300 }, 600, 0, 1.3); hud(); if (wards <= 0) finish(); };
  return {
    enter() { $('duel').hidden = false; $('u-menu').hidden = false; $('u-hud').hidden = true; }, leave() { $('duel').hidden = true; on = false; runes = []; live.clear(); },
    start(p, slot) { hue = (hue + 0.13) % 1; live.set(slot, { p: [p], hue }); }, move(p, slot) { const l = live.get(slot); if (!l) return; flow(app, l.p[l.p.length - 1]!, p, l.hue, 0.7); l.p.push(p); },
    end(path, ok, slot) {
      if (!live.delete(slot) || !ok || !on || path.length < 4) return; const hit = app.recognise(path);
      const prey = hit && runes.filter(r => r.s.id === hit.spell.id).sort((a, b) => b.y - a.y)[0];
      if (!prey) { streak = 0; sound.miss(); hud(); return; }
      runes.splice(runes.indexOf(prey), 1); streak++; const mult = Math.min(5, 1 + Math.floor(streak / 3)), pts = (10 + Math.round((1 - prey.y / fx.h) * 10)) * mult; score += pts; sound.good(streak); sound.cast(prey.s.hue);
      const from = centre(path); fx.shock(prey, 1.1); core.form(1500, [from, { x: (from.x + prey.x) / 2, y: Math.min(from.y, prey.y) - 60 }, prey], from, prey.s.hue, 0.5); core.burst(1500, prey, { x: 0, y: -80 }, 950, prey.s.hue, 1.3); for (let i = 0; i < 8; i++) fx.splat(prey, { x: Math.cos(i * 0.785) * 700, y: Math.sin(i * 0.785) * 700 }, [0.4, 0.4, 0.4], 0.7, 1.6); hud();
    },
    key(e) { if (!on && e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) { begin(); return true; } return false; },
    frame(dt, t) {
      for (const l of live.values()) fx.trail(l.p, 6, l.hue); if (!on) return;
      left -= dt; next -= dt; const hard = 1 - left / LENGTH;
      if (next <= 0 && left > 3) { const pool = usable(), size = Math.min(fx.w, fx.h) * 0.15, near = pool.slice(0, 4 + Math.floor(hard * 8)).filter(q => q.id !== last), s = near[Math.floor(Math.random() * near.length)]!; last = s.id; runes.push({ s, x: size + Math.random() * (fx.w - size * 2), y: TOP() + size / 2, v: (fx.h - 100 - TOP() - size / 2) * (0.075 + hard * 0.085), size, sway: Math.random() * 6, born: t }); next = 2.3 - hard * 1.2; }
      for (const r of [...runes]) { r.y += r.v * dt; const x = r.x + Math.sin(t / 900 + r.sway) * 14, near = r.y / fx.h, p = fit(r.s.samples[0]!, x - r.size / 2, r.y - r.size / 2, r.size, r.size); fx.trail(p, 4 + Math.max(0, near - 0.6) * 8, r.s.hue, (0.8 + 0.2 * Math.sin(t / 300)) * Math.min(1, (t - r.born) / 500), false); if (Math.random() < 0.3) core.burst(2, p[Math.floor(Math.random() * p.length)]!, { x: 0, y: -40 }, 30, r.s.hue, 0.8); if (r.y > fx.h - 100) { runes.splice(runes.indexOf(r), 1); hurt(r); if (!on) return; } }
      if (left <= 0) finish(); else hud();
    },
  };
}
