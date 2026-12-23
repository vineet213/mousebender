/**
 * Hidden techniques. Cross your index and middle fingers and hold, or draw a loop or spiral,
 * or type "boundless". Inside:
 *   point / left-drag / one finger / 1            Inward:  everything falls towards you
 *   peace / right-drag / two fingers / 2          Outward: everything is thrown away
 *   both hands / both buttons / three fingers / 3 Collapse: the two meet
 */
import type { Frame } from '../shared/types';
import { toScreen } from '../shared/gestures';
import type { XY } from '../shared/types';
import { $, type App } from './kit';
import { ink } from './palette';

const BLUE = -9; // the shader's cold white
interface Orb { at: XY; to: XY; size: number; want: number }
const orb = (): Orb => ({ at: { x: 0, y: 0 }, to: { x: 0, y: 0 }, size: 0, want: 0 });
type Blast = { at: XY; v: XY; t: number };

export class Secrets {
  active = false;
  private open = 0; private last = 0; private inward = orb(); private outward = orb(); private blast: Blast | null = null; private merge = 0; private handed = false;
  private typed = ''; private konami: string[] = []; private bolts: { pts: XY[]; t: number; w: number }[] = [];
  private mouse: XY = { x: 0, y: 0 };
  private bent: { e: HTMLElement; x: number; y: number; dx: number; dy: number }[] = [];
  /** `release` lets go of any stroke in progress before the scene takes over. */
  constructor(private app: App, private release: () => void) {}
  private get R() { return Math.min(this.app.fx.w, this.app.fx.h) * 0.075; }

  toggle(at: XY) { this.active ? this.leave() : this.enter(at); }
  enter(at: XY) {
    const { fx, sound } = this.app; if (this.active) return; this.release();
    this.active = true; this.mouse = { ...at }; this.last = performance.now(); this.merge = 0;
    fx.heart = { x: 0.5 + (at.x / fx.w - 0.5) * 0.35, y: 0.46 + (at.y / fx.h - 0.5) * 0.2 };
    fx.flash = 0.85; fx.wipe(0.06); fx.timeScale = 0.35; sound.hush(true);
    this.app.core.clearParticles();
    this.app.core.burst(2600, { x: fx.heart.x * fx.w, y: fx.heart.y * fx.h }, { x: 0, y: 0 }, 1500, BLUE, 7);
    document.body.classList.add('boundless'); $('secret-help').hidden = false;
    // Where each part of the page rests, so the orbs can bend it.
    this.bent = [...document.querySelectorAll<HTMLElement>('[data-bend]')].filter(e => e.offsetParent !== null || e.getClientRects().length).map(e => { const r = e.getBoundingClientRect(); return { e, x: r.x + r.width / 2, y: r.y + r.height / 2, dx: 0, dy: 0 }; });
    this.app.toast('You found the Boundless.');
  }
  leave() {
    if (!this.active) return;
    this.active = false; this.inward.want = this.outward.want = 0; this.app.sound.hush(false); this.app.fx.timeScale = 1;
    document.body.classList.remove('boundless'); $('secret-help').hidden = true;
    for (const b of this.bent) b.e.style.transform = ''; this.bent = [];
  }

  /** Lightning from the sky to the hand. */
  thunder(at: XY) {
    const { fx, core, sound } = this.app; sound.thunder(); fx.shock(at, 1.3); if (!fx.calm) fx.flash = 0.28;
    for (let b = 0; b < 4; b++) {
      const top = { x: at.x + (Math.random() - 0.5) * fx.w * 0.5, y: -20 }, pts: XY[] = [top];
      for (let i = 1; i < 16; i++) { const f = i / 16, j = (1 - f) * 60 + 14; pts.push({ x: top.x + (at.x - top.x) * f + (Math.random() - 0.5) * j, y: top.y + (at.y - top.y) * f + (Math.random() - 0.5) * 18 }); }
      pts.push(at); this.bolts.push({ pts, t: 0.55 - b * 0.06, w: b ? 1.4 : 3.6 });
    }
    core.burst(1600, at, { x: 0, y: -200 }, 1300, 0.22, 1.5);
  }
  hearts(at: XY) { const { fx, core } = this.app; for (let k = 0; k < 7; k++) { const s = 26 + Math.random() * 70, c = { x: at.x + (Math.random() - 0.5) * fx.w * 0.5, y: at.y + (Math.random() - 0.5) * fx.h * 0.5 }; core.form(420, Array.from({ length: 41 }, (_, i) => { const a = (i / 40) * Math.PI * 2; return { x: c.x + Math.sin(a) ** 3 * s, y: c.y - ((13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 17) * s }; }), at, 0.93, 2.4 + Math.random()); } }

  key(e: KeyboardEvent): boolean {
    this.konami = [...this.konami, e.key.toLowerCase()].slice(-10);
    if (this.konami.join() === 'arrowup,arrowup,arrowdown,arrowdown,arrowleft,arrowright,arrowleft,arrowright,b,a') {
      const { fx, core } = this.app; fx.gravity = fx.gravity ? 0 : -900; core.burst(6000, { x: fx.w / 2, y: fx.h / 2 }, { x: 0, y: 0 }, 1500, Math.random(), 4); this.app.toast(fx.gravity ? 'Up is down now.' : 'Gravity is back to normal.');
    }
    this.typed = (this.typed + e.key.toLowerCase()).slice(-9);
    if (this.typed === 'boundless') { this.toggle({ x: this.app.fx.w / 2, y: this.app.fx.h / 2 }); return true; }
    if (!this.active) return false;
    if (e.key === 'Escape') { this.leave(); return true; }
    if (e.key === '1') { this.hold(this.inward, this.mouse); setTimeout(() => (this.inward.want = 0), 1400); return true; }
    if (e.key === '2') { this.hold(this.outward, this.mouse); setTimeout(() => (this.outward.want = 0), 1400); return true; }
    if (e.key === '3') { this.collapse(this.mouse); return true; }
    return false;
  }
  private hold(o: Orb, p: XY) {
    this.last = performance.now(); if (!o.want) { o === this.inward ? this.app.sound.pull() : this.app.sound.push(); if (o === this.outward) this.app.fx.shock(p, 1); }
    if (o.size < 1) o.at = { ...p }; o.to = { ...p }; o.want = 1;
  }
  /** Mouse and touch: left pulls, right pushes, both together collapse. */
  press(p: XY, buttons: number) {
    this.mouse = p; if (!this.active) return;
    if ((buttons & 3) === 3) { this.collapse(p); return; }
    if (buttons & 1) this.hold(this.inward, p); else this.inward.want = 0;
    if (buttons & 2) this.hold(this.outward, p); else this.outward.want = 0;
  }
  hands(f: Frame) {
    if (!this.active) return; if (!f.hands.length) { if (this.handed) { this.handed = false; this.inward.want = this.outward.want = 0; } return; } this.handed = true;
    const { w, h } = this.app.fx, px = (p: XY) => { const s = toScreen(p); return { x: s.x * w, y: s.y * h }; };
    let i = false, o = false;
    for (const q of f.hands) {
      if (q.pose === 'point' || q.pinching) { this.hold(this.inward, px(q.pinching ? q.cursor : q.index)); i = true; }
      if (q.pose === 'peace' || (q.pose === 'open' && f.hands.length > 1)) { this.hold(this.outward, px(q.palm)); o = true; }
    }
    if (!i) this.inward.want = 0; if (!o) this.outward.want = 0;
  }
  private collapse(p: XY) {
    if (this.blast || this.merge < 0) return;
    const { fx, sound } = this.app, a = Math.atan2(fx.heart.y * fx.h - p.y, fx.heart.x * fx.w - p.x) || 0;
    this.last = performance.now(); sound.collapse(); fx.flash = 0.5; this.merge = -1.2;
    this.blast = { at: { ...p }, v: { x: Math.cos(a) * fx.w * 0.9, y: Math.sin(a) * fx.w * 0.9 }, t: 0 };
    this.inward.want = this.outward.want = 0; this.inward.size = this.outward.size = 0;
  }

  frame(dt: number) {
    const { fx, core } = this.app;
    this.open += ((this.active ? 1 : 0) - this.open) * (1 - Math.exp(-dt * (this.active ? 1.9 : 3.2)));
    fx.deep = this.open < 0.004 ? 0 : Math.min(1, this.open * 1.02); fx.flash *= Math.exp(-dt * 5.5); if (fx.flash < 0.003) fx.flash = 0;
    for (const b of this.bolts) { b.t -= dt; const on = b.t > 0 && (fx.calm || Math.random() > 0.22); if (on) for (let i = 1; i < b.pts.length; i++) fx.line(b.pts[i - 1]!, b.pts[i]!, b.w, [0.75, 0.85, 1], Math.min(1, b.t * 3)); }
    this.bolts = this.bolts.filter(b => b.t > 0);

    let n = 0; core.calm();
    const swell = (o: Orb, inward: boolean) => {
      o.size += (o.want * this.R - o.size) * (1 - Math.exp(-dt * 7)); o.at.x += (o.to.x - o.at.x) * (1 - Math.exp(-dt * 16)); o.at.y += (o.to.y - o.at.y) * (1 - Math.exp(-dt * 16));
      if (o.size < 1) return null; const k = o.size / this.R;
      core.force(n++, o.at, fx.w * 0.75, (inward ? 4200 : -9000) * k, (inward ? 2600 : 0) * k);
      if (Math.random() < 0.9) { const a = Math.random() * 6.283, r = inward ? 260 + Math.random() * 240 : o.size; core.burst(inward ? 10 : 16, { x: o.at.x + Math.cos(a) * r, y: o.at.y + Math.sin(a) * r }, inward ? { x: -Math.sin(a) * 240, y: Math.cos(a) * 240 } : { x: Math.cos(a) * 900, y: Math.sin(a) * 900 }, 60, inward ? 0.63 : 0.985, 0.9); }
      const a = performance.now() / 160; for (let j = 0; j < 3; j++) { const q = a + j * 2.1, d = o.size * 1.8; fx.splat({ x: o.at.x + Math.cos(q) * d, y: o.at.y + Math.sin(q) * d }, inward ? { x: -Math.sin(q) * 420, y: Math.cos(q) * 420 } : { x: Math.cos(q) * 900, y: Math.sin(q) * 900 }, inward ? [0.02, 0.07, 0.3] : [0.3, 0.02, 0.02], 0.55, 0.8); }
      return { at: o.at, size: o.size, power: inward ? 1 : -0.8 };
    };
    fx.lenses[0] = swell(this.inward, true); fx.lenses[1] = swell(this.outward, false); fx.lenses[2] = null;

    // Bring the two together and they become something else.
    if (this.merge < 0) this.merge = Math.min(0, this.merge + dt);
    const both = this.inward.size > this.R * 0.6 && this.outward.size > this.R * 0.6;
    if (both && !this.blast) {
      const d = Math.hypot(this.inward.at.x - this.outward.at.x, this.inward.at.y - this.outward.at.y), mid = { x: (this.inward.at.x + this.outward.at.x) / 2, y: (this.inward.at.y + this.outward.at.y) / 2 };
      if (d < this.R * 6 && Math.random() < 0.6) { const j = () => (Math.random() - 0.5) * 40, m = { x: mid.x + j(), y: mid.y + j() }; fx.line(this.inward.at, m, 1.6, [0.7, 0.4, 1], 0.9); fx.line(m, this.outward.at, 1.6, [0.7, 0.4, 1], 0.9); }
      if (d < this.R * 2.3) this.collapse(mid);
    }
    if (this.blast) {
      const b = this.blast; b.t += dt; const charge = Math.min(1, b.t / 0.7), go = b.t > 0.7;
      if (go) { if (b.t - dt <= 0.7) { fx.shock(b.at, 1.8); fx.flash = 0.6; } b.at.x += b.v.x * dt; b.at.y += b.v.y * dt; }
      const size = this.R * (0.5 + charge * (go ? 1.75 : 1)); fx.lenses[2] = { at: b.at, size, power: 1.1 };
      core.force(n++, b.at, fx.w * 0.6, go ? -6000 : 9000, 5200); core.burst(go ? 120 : 40, b.at, go ? { x: -b.v.x * 0.35, y: -b.v.y * 0.35 } : { x: 0, y: 0 }, go ? 900 : 420, 0.72 + Math.random() * 0.12, 1.3);
      const c = ink(0.74); fx.splat(b.at, { x: go ? b.v.x * 0.8 : 0, y: go ? b.v.y * 0.8 : 0 }, [c[0] * 0.3, c[1] * 0.12, c[2] * 0.62], 0.9, 3.2);
      if (b.t > 3) { this.blast = null; }
    }
    if (this.active) {
      // Nothing quite reaches you here.
      core.force(n++, this.mouse, 130, -5200, 1500);
      for (const b of this.bent) {
        let x = 0, y = 0;
        for (const [o, k] of [[this.inward, 1], [this.outward, -1]] as const) if (o.size > 2) { const dx = o.at.x - b.x, dy = o.at.y - b.y, d = Math.hypot(dx, dy) || 1, g = Math.min(130, 24000 / (d + 60)) * (o.size / this.R) * k; x += (dx / d) * g; y += (dy / d) * g; }
        b.dx += (x - b.dx) * (1 - Math.exp(-dt * 6)); b.dy += (y - b.dy) * (1 - Math.exp(-dt * 6));
        b.e.style.transform = Math.abs(b.dx) + Math.abs(b.dy) > 0.3 ? `translate(${b.dx.toFixed(1)}px,${b.dy.toFixed(1)}px) rotate(${(b.dx * 0.12).toFixed(2)}deg)` : '';
      }
      if (performance.now() - this.last > 45_000) this.leave();
    }
  }
}
