/** Page start-up, input from hands, mouse and touch, and the main loop. */
import { Core } from '../shared/core';
import { Gestures, toScreen, type Hold } from '../shared/gestures';
import { CAST, defaults, toPath, type Spell } from '../shared/spells';
import { Tracker, fetchBytes } from '../shared/tracker';
import type { Frame, XY } from '../shared/types';
import { bookUI } from '../shared/bookui';
import { castMode, centre, dense } from './cast';
import { drawMode } from './draw';
import { duelMode } from './duel';
import { FX } from './fx';
import { $, fit, loadBook, saveBook, store, type App, type Mode } from './kit';
import { ink } from './palette';
import { Coach } from './coach';
import { Liquid } from './liquid';
import { comfortUI, practice } from './comfort';
import { presentMode } from './present';
import { Secrets } from './secrets';
import { Sound } from './sound';

declare const __TEST__: boolean;
const BASE = new URL('engine/', document.baseURI).href;
const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17]];

async function boot() {
  const core = await Core.load(await fetchBytes(`${BASE}core.wasm`)), canvas = $<HTMLCanvasElement>('gl'), fx = new FX(canvas, core), sound = new Sound();
  let book = await loadBook(), toastTimer = 0, mode: Mode = {}, modeName = '';
  const teach = () => { core.clearBook(); book.forEach((s, i) => s.samples.forEach(f => core.teach(i, toPath(f)))); };
  teach();
  const app: App = {
    fx, core, sound, get book() { return book; },
    toast(t) { const e = $('toast'); e.textContent = t; e.hidden = false; clearTimeout(toastTimer); toastTimer = window.setTimeout(() => (e.hidden = true), Math.max(2600, t.length * 75)); },
    recognise(path) { const f = core.find(path), spell = book[f.cls]; return spell && f.score >= CAST.score && f.margin >= CAST.margin ? { spell, score: f.score } : null; },
    setBook(b) { book = b; teach(); saveBook(b); },
    go(m) { location.hash = m; },
    missed() { lesson.miss(); },
    reward(s: Spell, path: XY[]) {
      lesson.cast();
      const c = centre(path), xs = path.map(p => p.x), ys = path.map(p => p.y), w = Math.max(140, Math.max(...xs) - Math.min(...xs)), h = Math.max(140, Math.max(...ys) - Math.min(...ys));
      sound.cast(s.hue); fx.shock(c, 1.25); core.form(6500, dense(fit(s.samples[0]!, c.x - w / 2, c.y - h / 2, w, h), 9), c, s.hue, 2.1); core.burst(1500, c, { x: 0, y: 0 }, 1250, s.hue + 0.08, 1.3);
      const k = ink(s.hue), k2 = ink(s.hue + 0.16); for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, r = Math.min(w, h) * 0.3; fx.splat({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r }, { x: Math.cos(a) * 900, y: Math.sin(a) * 900 }, i % 2 ? k : k2, 0.26, 2.2); }
    },
  };
  const secrets = new Secrets(app, () => drop());
  const cast = castMode(app, (s, at) => { if (s.id === 'heart') secrets.hearts(at); else secrets.enter(at); });
  const editor = bookUI({ core, get: () => book, set: b => app.setBook(b), toast: app.toast, teachAll: teach, host: $('book') });
  const spellbook: Mode = { enter() { $('spellbook').hidden = false; editor.render(); }, leave() { $('spellbook').hidden = true; }, end(p, ok) { if (ok) editor.stroke(p); }, scroll(dy) { $('spellbook').scrollTop -= dy * fx.h * 2.2; } };
  const modes: Record<string, Mode> = { cast, draw: drawMode(app, teach), present: presentMode(app), duel: duelMode(app), spellbook };
  const route = () => {
    const n = Object.hasOwn(modes, location.hash.slice(1)) ? location.hash.slice(1) : 'cast'; if (n === modeName) return;
    drop(); core.clearParticles(); mode.leave?.(); secrets.leave(); if (modeName) document.body.classList.remove(`in-${modeName}`); document.body.classList.add(`in-${n}`); modeName = n; mode = modes[n]!; mode.enter?.();
    document.querySelectorAll<HTMLAnchorElement>('nav a').forEach(a => (a.hash === `#${n}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  };

  // ---- Strokes, from any source, in pixels
  const speed = new Map<number, { p: XY; t: number }>(); let air: { p: XY[]; hue: number } | null = null;
  const pens = new Map<number, XY[]>();
  /** Lets go of every unfinished stroke, e.g. when the mode changes under it. */
  function drop() { for (const [id, l] of pens) if (speed.has(10 + id)) finish(l, false, 10 + id); pens.clear(); gestures.release(); }
  const px = (p: XY): XY => ({ x: p.x * fx.w, y: p.y * fx.h });
  const begin = (p: XY, slot: number) => { speed.set(slot, { p, t: performance.now() }); if (secrets.active) return; sound.draw(0); if (modeName === 'spellbook') air = { p: [p], hue: 0.2 }; mode.start?.(p, slot); };
  const go = (p: XY, slot: number) => { const s = speed.get(slot), t = performance.now(); if (s && t - s.t > 8) { if (!secrets.active) sound.draw((Math.hypot(p.x - s.p.x, p.y - s.p.y) / (t - s.t)) * 1000); speed.set(slot, { p, t }); } if (secrets.active) return; air?.p.push(p); if (air) editor.preview(air.p.map(q => ({ x: q.x / fx.w, y: q.y / fx.h }))); mode.move?.(p, slot); };
  const finish = (path: XY[], ok: boolean, slot: number) => { speed.delete(slot); if (!speed.size) sound.draw(null); air = null; mode.end?.(path, ok && !secrets.active, slot); };

  // ---- Mouse, pen and touch
  const where = (e: PointerEvent): XY => ({ x: e.clientX, y: e.clientY });
  let last: XY | null = null;
  /** Fingers stand in for mouse buttons: one pulls, two push, three collapse. */
  const touch = (e: PointerEvent) => (e.pointerType === 'touch' ? Math.min(3, pens.size) : e.buttons);
  canvas.addEventListener('contextmenu', e => { if (secrets.active) e.preventDefault(); });
  canvas.addEventListener('pointerdown', e => {
    sound.wake(); const p = where(e); canvas.setPointerCapture(e.pointerId);
    if (secrets.active) { secrets.press(p, 0); pens.set(e.pointerId, [p]); secrets.press(p, touch(e)); return; }
    if (e.button) return; pens.set(e.pointerId, [p]); begin(p, 10 + e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    const p = where(e), l = pens.get(e.pointerId); if (secrets.active) { secrets.press(p, touch(e)); last = p; return; }
    if (l) for (const q of e.getCoalescedEvents?.() ?? [e]) { const c = where(q); l.push(c); go(c, 10 + e.pointerId); }
    else if (last && (modeName === 'cast' || modeName === 'duel')) { const v = { x: (p.x - last.x) * 12, y: (p.y - last.y) * 12 }; fx.splat(p, v, ink(performance.now() / 9000), Math.min(0.05, Math.hypot(v.x, v.y) / 9000), 0.8); }
    last = p; if (modeName === 'present' && e.pointerType === 'mouse' && !l) mode.point?.(e.altKey ? p : null);
  });
  const lift = (e: PointerEvent, ok: boolean) => { const l = pens.get(e.pointerId); pens.delete(e.pointerId); if (secrets.active) { secrets.press(where(e), touch(e)); return; } if (l) finish(l, ok, 10 + e.pointerId); };
  canvas.addEventListener('pointerup', e => lift(e, true)); canvas.addEventListener('pointercancel', e => lift(e, false));
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && comfort.close()) return; if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) return; sound.wake(); if (e.key.toLowerCase() === 'p' && !e.ctrlKey && !e.metaKey && camera === 'on') { pause(!resting); return; } if (secrets.key(e)) { e.preventDefault(); return; } mode.key?.(e);
  });

  // ---- Hands
  let frame: Frame | null = null, frameAt = 0; const holds = new Map<Hold, HTMLElement>();
  const answers = (h: Hold) => (h === 'crossed' ? secrets.active || modeName === 'cast' : secrets.active ? false : h === 'horns' ? modeName === 'cast' : !!mode.holds?.includes(h));
  const gestures = new Gestures({
    strokeStart: (p, s) => begin(px(p), s), strokeMove: (p, s) => go(px(p), s), strokeEnd: (p, ok, s) => finish(p.map(px), ok, s),
    point: p => { if (!secrets.active) mode.point?.(p && px(p)); }, swipe: d => { if (secrets.active) return; if (mode.swipe) mode.swipe(d); else { const y = fx.h / 2, s = d === 'left' ? -1 : 1; sound.tick(); for (let i = 0; i < 10; i++) fx.splat({ x: fx.w / 2 - s * fx.w * 0.3, y: y + (i - 5) * 34 }, { x: s * 2200, y: 0 }, ink(0.5 + i * 0.03), 0.16, 1.6); } },
    scroll: d => { if (!secrets.active) mode.scroll?.(d); }, dial: d => mode.dial?.(d),
    holding(h, k, at) {
      // Rings only for poses that do something here. The hidden ones stay out of talks and drawings.
      if (k > 0 && !answers(h)) return;
      let e = holds.get(h); if (k <= 0) { e?.remove(); holds.delete(h); return; } if (!e) { e = document.createElement('i'); $('cursors').append(e); holds.set(h, e); } const p = px(at); e.style.transform = `translate(${p.x}px,${p.y}px)`; e.style.setProperty('--p', String(k));
    },
    hold(h, at) { if (!answers(h)) return; const p = px(at); if (h === 'crossed') secrets.toggle(p); else if (secrets.active) return; else if (h === 'horns') secrets.thunder(p); else mode.hold?.(h, p); },
  });
  const bones = $<HTMLCanvasElement>('bones').getContext('2d')!;
  const sketchHands = (f: Frame) => {
    bones.clearRect(0, 0, 320, 240); bones.lineWidth = 4; bones.lineCap = bones.lineJoin = 'round';
    for (const h of f.hands) { bones.strokeStyle = h.pinching ? '#ffb02e' : '#e6fbf3'; bones.beginPath(); for (const b of BONES) b.forEach((i, k) => { const p = h.pts[i]!; bones[k ? 'lineTo' : 'moveTo'](p.x * 320, p.y * 240); }); bones.stroke(); }
  };
  const tracker = new Tracker({
    base: BASE, core,
    onProgress: k => { if (k < 1) label(`Loading ${Math.round(k * 100)}%`); },
    onError: m => { stopCamera(); app.toast(m); },
    onFrame(f) {
      if (!$('view').hidden) sketchHands(f);
      coach.frame(f, paused()); if (paused()) return;
      frame = f; frameAt = performance.now(); gestures.frame(f); secrets.hands(f); lesson.frame(f);
    },
  });
  const label = (t: string) => { $('cam').textContent = t; $('hero-cam').textContent = t; $('cam').classList.toggle('main', t !== 'Stop camera'); };
  // Paused by choice, or while typing: a hand near the face or keyboard should do nothing.
  let resting = false; const typing = () => /^(text|search|url)$/.test((document.activeElement as HTMLInputElement | null)?.type ?? ''), paused = () => resting || typing();
  const pause = (v: boolean) => { if (camera !== 'on') v = false; if (v === resting) return; resting = v; if (v) { gestures.release(); frame = null; } $('paused').hidden = !v; $('pause').textContent = v ? 'Resume' : 'Pause'; };
  $('pause').onclick = () => pause(!resting); $('resume').onclick = () => pause(false);
  const lesson = practice(app, cast.demo);
  const coach = new Coach({ say: (t, detail) => { $('stats').textContent = t; $('stats').title = detail; }, announce: t => { $('coach').textContent = t; }, stats: tracker.stats, rest: () => app.toast('Rest your arm for a moment. Keeping your elbow on the desk helps.'), gone: () => { stopCamera(); app.toast('Camera turned off. No hand seen for 10 minutes.'); } });
  let camera: 'off' | 'starting' | 'on' = 'off';
  function stopCamera() { tracker.stop(); gestures.reset(); frame = null; pause(false); camera = 'off'; coach.stop(); lesson.stop(); label('Use my hand'); $('view').hidden = true; $<HTMLVideoElement>('preview').srcObject = null; }
  async function toggleCamera() {
    sound.wake(); if (camera !== 'off') { stopCamera(); return; }
    if (!navigator.mediaDevices?.getUserMedia) { app.toast('This browser or page has no camera access. Drawing with your mouse works.'); return; }
    camera = 'starting'; label('Allow the camera…');
    try {
      const s = await tracker.start(); camera = 'on'; label('Stop camera'); document.body.classList.add('touched'); $('view').hidden = false; const v = $<HTMLVideoElement>('preview'); v.srcObject = s; void v.play().catch(() => {});
      coach.start(); if (modeName === 'cast' && !store.get('practised', false)) lesson.start(); else app.toast('Raise your hand. Pinch thumb and finger to draw.');
    } catch (e) {
      const n = (e as Error).name; if ((e as Error).message === 'stopped') return; stopCamera(); console.warn('Camera or tracking failed:', e);
      app.toast(n === 'NotAllowedError' ? 'The camera is blocked for this page. Allow it in the address bar, or draw with your mouse.' : n === 'NotFoundError' ? 'No camera found. You can draw with your mouse.' : n === 'NotReadableError' ? 'Another app is using the camera. Close it and try again.' : "Hand tracking couldn't start on this device. Drawing with your mouse works.");
    }
  }
  $('cam').onclick = $('hero-cam').onclick = () => void toggleCamera();
  $('view-off').onclick = () => { $('view').hidden = true; comfort.refresh(); app.toast('Preview hidden. The camera is still on. Bring it back in Settings.'); };
  const comfort = comfortUI({ host: $('settings'), button: $('set'), calm: v => { fx.calm = v; }, sound: v => { if (navigator.userActivation?.hasBeenActive) sound.wake(); sound.set(v); }, preview: { on: () => !$('view').hidden, can: () => camera === 'on', set: v => { $('view').hidden = !v; } }, practise: () => { go2('cast'); if (camera === 'on') lesson.start(); else app.toast('Turn the camera on first.'); } });
  const go2 = (m: string) => { location.hash = m; };
  if (matchMedia('(pointer: coarse)').matches) { const t = ['One finger pulls.', 'Two fingers push.', 'Three collapse.']; $('secret-help').querySelectorAll('span').forEach((e, i) => (e.textContent = t[i]!)); }
  $('secret-out').onclick = () => secrets.leave();

  addEventListener('hashchange', route); route();

  // ---- Loop
  const liquid = new Liquid(fx); let then = performance.now(), idle = 0;
  const tips = [0, 1].map(s => { const e = document.createElement('b'); e.hidden = true; $('cursors').append(e); return [s, e] as const; });
  const drawHands = (now: number) => {
    const f = frame && now - frameAt <= 260 ? frame : null;
    // Over paper, slides and the spellbook the drawn hand would be hidden, so a plain cursor takes over.
    const covered = !secrets.active && (modeName === 'spellbook' || !$('board').hidden || !$('slide').hidden);
    for (const [s, e] of tips) { const h = covered && f?.hands.find(q => q.slot === s); e.hidden = !h; if (h) { const p = px(toScreen(h.cursor)); e.style.transform = `translate(${p.x}px,${p.y}px) scale(${1.25 - h.pinch * 0.5})`; e.classList.toggle('on', h.pinching); } }
    if (!f) return; const ahead = Math.min(0.03, (now - f.t) / 1000) * 0.6; // lean into the motion to hide camera delay
    for (const h of f.hands) {
      const deep = secrets.active, c = deep ? [0.8, 0.88, 1] as [number, number, number] : ink(0.42 + h.slot * 0.4);
      // The hand keeps its true proportions and a modest size, centred on the point that draws.
      const at = px(toScreen({ x: h.cursor.x + h.velocity.x * ahead, y: h.cursor.y + h.velocity.y * ahead })), k = Math.min(78, fx.w * 0.13) / Math.max(0.04, h.scale);
      const z = h.pts.map(p => ({ x: at.x - (p.x - h.cursor.x) * f.aspect * k, y: at.y + (p.y - h.cursor.y) * k }));
      for (const b of BONES) for (let i = 1; i < b.length; i++) fx.line(z[b[i - 1]!]!, z[b[i]!]!, 1.5, c, 0.34); for (const i of [4, 8, 12, 16, 20]) fx.line(z[i]!, z[i]!, i < 9 ? 3 + h.pinch * 3 : 2.6, h.pinching && i < 9 ? [1, 0.7, 0.2] : c, 0.8);
      if (h.pinch > 0.25 && !h.pinching) fx.line(z[4]!, z[8]!, 1, [1, 0.75, 0.3], h.pinch * 0.6);
    }
  };
  const loop = (now: number) => {
    requestAnimationFrame(loop); if (document.hidden || fx.lost) { then = now; return; }
    const real = Math.max(0.001, (now - then) / 1000), dt = Math.min(real, 0.05); then = now;
    fx.resize(); liquid.frame(dt, now, secrets.active); secrets.frame(dt); if (!secrets.active) mode.frame?.(dt, now); if (air) fx.trail(air.p, 6, air.hue); drawHands(now);
    if (!fx.calm && (idle += dt) > 0.12 && !secrets.active) { idle = 0; const a = now / 5200, k = ink(now / 26000); fx.splat({ x: fx.w * (0.5 + 0.46 * Math.sin(a * 1.3)), y: fx.h * (0.62 + 0.34 * Math.cos(a)) }, { x: Math.cos(a * 1.3) * 340, y: -Math.sin(a) * 260 }, k, 0.085, 3.4); }
    fx.render(dt, real);
    if (camera === 'on') coach.tick(now);
  };
  requestAnimationFrame(loop);
  canvas.addEventListener('webglcontextlost', () => problem('The graphics card reset itself.', 'Reload the page to carry on. Your spellbook is saved.'));
  // The bar wraps to more lines when text is large, so everything below it follows its real height.
  const bar = document.querySelector('header')!, below = () => document.documentElement.style.setProperty('--top', `${Math.ceil(bar.getBoundingClientRect().height)}px`);
  new ResizeObserver(below).observe(bar); below();

  // Test builds only: feed in hands without a camera. Removed from what ships.
  if (__TEST__) Object.assign(window, { __mb: { gestures, secrets, fx, core, tracker, app, defaults, frame: (f: Frame) => { frame = f; frameAt = performance.now(); gestures.frame(f); secrets.hands(f); } } });
}
function problem(title: string, text: string) { const h = document.createElement('h2'), p = document.createElement('p'), b = document.createElement('button'); h.textContent = title; p.textContent = text; b.textContent = 'Reload'; b.className = 'main'; b.onclick = () => location.reload(); $('fail').replaceChildren(h, p, b); $('fail').hidden = false; }
boot().catch(e => { console.error(e); if ((e as Error).message === 'webgl') problem('This needs WebGL 2', 'Turn on hardware acceleration in your browser settings, or try a current version of Chrome, Edge, Brave, Firefox or Safari.'); else problem("Mousebender couldn't start", 'Check your connection and reload the page.'); });
