/** Runs on allowed sites: shows the trail and laser, scrolls, and controls players and slides. */
import { Sketch, paint } from '../shared/sketch';
import type { XY } from '../shared/types';
import { css } from '../web/palette';
import type { Live, PageReply, ToPage } from './messages';

declare global { interface Window { __mousebender?: { stop(): void } } }
// After an update or a second injection, the older copy steps aside.
window.__mousebender?.stop();

const top = window.top === window, art = new Sketch();
let on = false, port: chrome.runtime.Port | null = null, drawing = false;
const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };

// ---- What to control
/** Size, with a large bonus for being in view. Tiny players don't count. */
const shown = (e: Element) => { const r = e.getBoundingClientRect(); if (r.width < 200 || r.height < 110) return 0; return r.width * r.height * (r.bottom > 0 && r.top < innerHeight ? 100 : 1); };
/** The player the person most likely means: playing beats paused, bigger beats smaller. */
function media(): HTMLMediaElement | null {
  const all = [...document.querySelectorAll<HTMLMediaElement>('video,audio')].filter(m => m.readyState > 0 || m.currentSrc);
  const rank = (m: HTMLMediaElement) => (m.paused ? 0 : 1e12) + (m instanceof HTMLVideoElement ? shown(m) : 1) + (m.muted ? 0 : 1);
  const m = all.sort((a, b) => rank(b) - rank(a))[0]; return m && (m instanceof HTMLAudioElement || !m.paused || shown(m)) ? m : null;
}
const isSlides = () => (/(^|\.)docs\.google\.com$/.test(location.hostname) && location.pathname.startsWith('/presentation')) || !!document.querySelector('.reveal .slides,.remark-slides-area,[data-slidev-no],.slidev-layout,.impress-enabled');
function press(key: string, code: number) {
  const docs = [document]; for (const f of document.querySelectorAll('iframe')) try { if (f.contentDocument) docs.push(f.contentDocument); } catch { /* another site */ }
  for (const d of docs) for (const type of ['keydown', 'keyup']) (d.activeElement ?? d.body ?? d).dispatchEvent(new KeyboardEvent(type, { key, code: key, keyCode: code, which: code, bubbles: true, cancelable: true } as KeyboardEventInit));
}
function turn(next: boolean) {
  // Google Slides has real buttons while presenting. Elsewhere, slide tools listen for arrow keys.
  for (const d of [document, ...[...document.querySelectorAll('iframe')].map(f => { try { return f.contentDocument; } catch { return null; } })]) {
    const b = d?.querySelector<HTMLElement>(next ? '.punch-viewer-navbar-next,[aria-label^="Next slide"],[aria-label^="Next (→)"]' : '.punch-viewer-navbar-prev,[aria-label^="Previous slide"],[aria-label^="Previous (←)"]'); if (b) { b.click(); return; }
  }
  next ? press('ArrowRight', 39) : press('ArrowLeft', 37);
}
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function perform(what: string): PageReply {
  if (!on) return {};
  const m = media(), se = document.scrollingElement;
  switch (what) {
    case 'context': return { slides: isSlides(), video: !!m && !m.paused };
    case 'play': if (!m) return {}; if (m.paused) m.play().then(() => say('Playing'), () => say('Click the page once, then try again')); else { m.pause(); say('Paused'); } return { done: true };
    case 'mute': if (!m) return {}; m.muted = !m.muted; say(m.muted ? 'Muted' : 'Sound on'); return { done: true };
    case 'ahead': case 'rewind': if (!m || !Number.isFinite(m.duration)) return {}; m.currentTime = Math.max(0, Math.min(m.duration - 0.1, m.currentTime + (what === 'ahead' ? 10 : -10))); say(clock(m.currentTime)); return { done: true };
    case 'faster': { if (!m) return {}; const r = [1, 1.25, 1.5, 2], n = r[(r.findIndex(v => v >= m.playbackRate - 0.01) + 1) % r.length]!; m.playbackRate = n; say(`Speed ${n}×`); return { done: true }; }
    case 'nextslide': turn(true); return { done: true };
    case 'prevslide': turn(false); return { done: true };
    case 'top': (scroller ?? se)?.scrollTo({ top: 0, behavior: 'smooth' }); return { done: true };
    case 'bottom': { const s = scroller ?? se; s?.scrollTo({ top: s.scrollHeight, behavior: 'smooth' }); return { done: true }; }
    case 'draw': drawing = !drawing; say(drawing ? 'Drawing. Hold up an open palm to stop' : 'Drawing off'); redraw(); return { done: true, draw: drawing };
    case 'clear': art.clear(); redraw(); return { done: true };
  }
  return {};
}

// ---- The overlay, sealed off from the page
let host: HTMLElement | null = null, canvas: HTMLCanvasElement, c: CanvasRenderingContext2D, ink: HTMLCanvasElement, dot: HTMLElement, ring: HTMLElement, note: HTMLElement, noteTimer = 0;
function build() {
  if (host?.isConnected || !top) return; host = document.createElement('mouse-bender'); const root = host.attachShadow({ mode: 'closed' });
  const sheet = new CSSStyleSheet(); sheet.replaceSync(`:host{all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important;display:block!important}canvas{position:absolute;inset:0;width:100%;height:100%}
.dot{position:absolute;left:-14px;top:-14px;width:28px;height:28px;border-radius:50%;background:radial-gradient(#fff 0 18%,#ff2a12 34%,rgb(255 42 18/.45) 52%,transparent 72%)}
.ring{position:absolute;left:-24px;top:-24px;width:48px;height:48px;border-radius:50%;background:conic-gradient(#ffb02e calc(var(--a)*1turn),rgb(0 0 0/.3) 0);-webkit-mask:radial-gradient(transparent 18px,#000 19px);mask:radial-gradient(transparent 18px,#000 19px)}
.note{position:absolute;left:50%;top:26px;transform:translateX(-50%);background:#e6fbf3;color:#04262d;border-left:6px solid #ff4a29;font:600 17px/1.3 system-ui,sans-serif;padding:12px 18px;border-radius:4px;max-width:80vw;box-shadow:0 10px 30px rgb(0 20 26/.4)}[hidden]{display:none}`);
  root.adoptedStyleSheets = [sheet]; const add = <K extends 'canvas' | 'div'>(t: K, cls: string) => { const e = document.createElement(t); e.className = cls; root.append(e); return e; };
  ink = add('canvas', 'ink'); canvas = add('canvas', 'trail'); c = canvas.getContext('2d')!; dot = add('div', 'dot'); ring = add('div', 'ring'); note = add('div', 'note'); note.setAttribute('role', 'status'); dot.hidden = ring.hidden = note.hidden = true; place(); redraw();
}
/** Full-screen players hide everything outside themselves, so the overlay moves in with them. */
function place() { if (!host) return; const f = document.fullscreenElement; const home = f && !(f instanceof HTMLVideoElement) ? f : document.documentElement; if (host.parentNode !== home) home.append(host); }
function say(text: string) { if (!top || !on) return; build(); note.textContent = text; note.hidden = false; clearTimeout(noteTimer); noteTimer = window.setTimeout(() => (note.hidden = true), Math.max(1800, text.length * 75)); }
const size = (k: HTMLCanvasElement) => { const d = Math.min(devicePixelRatio || 1, 2), w = Math.round(innerWidth * d), h = Math.round(innerHeight * d); if (k.width !== w || k.height !== h) { k.width = w; k.height = h; } const g = k.getContext('2d')!; g.setTransform(d, 0, 0, d, 0, 0); return g; };
function redraw() { if (!host) return; const g = size(ink); g.clearRect(0, 0, innerWidth, innerHeight); g.translate(0, -scrollY); for (const s of art.strokes) paint(g, s); }

const lines = new Map<number, { p: XY[]; hue: number }>(); let sparks: { x: number; y: number; vx: number; vy: number; l: number; hue: number }[] = [], raf = 0, hue = 0, then = 0, trail = true;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
function frame(now: number) {
  raf = 0; if (!host) return; const dt = Math.min(0.05, (now - then) / 1000 || 0.016); then = now; c = size(canvas); c.clearRect(0, 0, innerWidth, innerHeight); c.globalCompositeOperation = 'source-over';
  for (const l of lines.values()) {
    if (drawing) { paint(c, { p: l.p, color: '#ff4a29', width: 5 }); continue; } if (!trail) continue; const p = l.p.slice(-400);
    // A dark edge keeps the light readable on white pages.
    c.globalAlpha = 0.25; paint(c, { p, color: '#021a20', width: 11 }); c.globalAlpha = 0.45; paint(c, { p, color: css(l.hue), width: 14 }); c.globalAlpha = 1; paint(c, { p, color: css(l.hue), width: 7 }); paint(c, { p, color: '#fff', width: 2.6 });
  }
  for (const s of sparks) { s.l -= dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 0.96; s.vy = s.vy * 0.96 + 160 * dt; c.globalAlpha = Math.max(0, Math.min(1, s.l * 2)); c.fillStyle = css(s.hue); c.beginPath(); c.arc(s.x, s.y, 1 + s.l * 2.6, 0, 7); c.fill(); }
  c.globalAlpha = 1; sparks = sparks.filter(s => s.l > 0); if (lines.size || sparks.length) kick();
}
const kick = () => { raf ||= requestAnimationFrame(frame); };
const spray = (p: XY, n: number, v: number, h: number) => { if (calm || !trail) return; for (let i = 0; i < n && sparks.length < 700; i++) { const a = Math.random() * 6.283, s = v * Math.random(); sparks.push({ x: p.x, y: p.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, l: 0.3 + Math.random() * 0.7, hue: h + Math.random() * 0.1 }); } };

/** The part of the page under the middle of the screen that actually scrolls. */
let scroller: Element | null = null, glide = 0, gliding = 0;
function findScroller() { let e: Element | null = document.elementFromPoint(innerWidth / 2, innerHeight / 2); for (; e && e !== document.body && e !== document.documentElement; e = e.parentElement) { const o = getComputedStyle(e).overflowY; if ((o === 'auto' || o === 'scroll') && e.scrollHeight > e.clientHeight + 40) return e; } return document.scrollingElement; }
let lastScroll = 0;
function scroll(d: number) {
  const now = performance.now(); if (now - lastScroll > 700 || !scroller?.isConnected) scroller = findScroller(); lastScroll = now; glide -= d * innerHeight * 2.4; // like dragging the page
  const run = () => { gliding = 0; const s = glide * 0.28; glide -= s; scroller?.scrollBy({ top: s, behavior: 'instant' }); if (Math.abs(glide) > 0.6) gliding = requestAnimationFrame(run); else glide = 0; }; gliding ||= requestAnimationFrame(run);
}

const px = (p: XY): XY => ({ x: p.x * innerWidth, y: p.y * innerHeight });
function receive(m: Live) {
  build();
  switch (m.k) {
    case 'start': lines.set(m.slot, { p: [px(m.p)], hue: (hue = (hue + 0.137) % 1) }); kick(); break;
    case 'move': { const l = lines.get(m.slot); if (l) { const p = px(m.p); l.p.push(p); if (!drawing) spray(p, 2, 70, l.hue); kick(); } break; }
    case 'end': { const l = lines.get(m.slot); lines.delete(m.slot); if (!l) break; if (drawing) { art.add({ p: l.p.map(q => ({ x: q.x, y: q.y + scrollY })), color: '#ff4a29', width: 5 }); redraw(); } else if (m.hit) { for (let i = 0; i < l.p.length; i += 2) spray(l.p[i]!, 6, 420, m.hit.hue); say(`${m.hit.name}: ${m.hit.what}`); } else if (m.lost) say('Lost sight of your hand. Keep it inside the camera view'); else if (!m.quiet) say('Not sure about that one'); kick(); break; }
    case 'laser': dot.hidden = !m.p; if (m.p) { const p = px(m.p); dot.style.transform = `translate(${p.x}px,${p.y}px)`; } break;
    case 'hold': ring.hidden = m.a <= 0; { const p = px(m.p); ring.style.transform = `translate(${p.x}px,${p.y}px)`; ring.style.setProperty('--a', String(m.a)); } break;
    case 'scroll': scroll(m.d); break;
    case 'dial': { const v = media(); if (v) { v.muted = false; v.volume = Math.max(0, Math.min(1, v.volume - m.d * 1.6)); say(`Volume ${Math.round(v.volume * 100)}%`); } break; }
    case 'drawing': drawing = m.on; redraw(); break;
    case 'awake': say('Ready'); break;
    case 'undo': if (art.undo()) redraw(); break;
  }
}

function link() {
  if (!top || !alive()) return; const want = on && document.visibilityState === 'visible';
  if (want && !port) { try { port = chrome.runtime.connect({ name: 'page' }); port.onMessage.addListener((m: Live) => receive(m)); port.onDisconnect.addListener(() => { port = null; drawing = false; void chrome.runtime?.lastError; }); } catch { port = null; } }
  else if (!want && port) { port.disconnect(); port = null; lines.clear(); drawing = false; if (host) { dot.hidden = ring.hidden = true; kick(); } }
}
let leaving = 0;
const power = (v: boolean) => {
  clearTimeout(leaving); const was = on && !!host;
  // Say goodbye before going, so it's never a mystery whether the camera is still on.
  if (!v && was && document.visibilityState === 'visible') say('Hand control off');
  on = v; if (!v) { drawing = false; lines.clear(); art.clear(); redraw(); if (host) dot.hidden = ring.hidden = true; leaving = window.setTimeout(() => { host?.remove(); host = null; }, was ? 1500 : 0); } link();
};
const hear = (m: ToPage, s: chrome.runtime.MessageSender, reply: (r: PageReply) => void) => {
  if (s.id !== chrome.runtime.id || m?.to !== 'page') return;
  if (m.do === 'power') { power(m.on); return; } if (m.do === 'say') { say(m.text); return; }
  if (m.sub ? top : !top) return; const r = perform(m.do); if (!m.sub || r.done || r.video || r.slides) reply(r); return;
};
const again = () => { if (document.visibilityState === 'visible') void chrome.runtime.sendMessage({ to: 'bg', do: 'hello' }).then((r?: { on: boolean; trail: boolean }) => { if (r) { on = r.on; trail = r.trail; link(); } }, () => {}); else link(); };
const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && art.strokes.length && e.isTrusted) { art.clear(); redraw(); } };
let queued = 0; const moved = () => { if (art.strokes.length) queued ||= requestAnimationFrame(() => { queued = 0; redraw(); }); };
chrome.runtime.onMessage.addListener(hear); document.addEventListener('visibilitychange', again); window.addEventListener('focus', again); document.addEventListener('fullscreenchange', place); window.addEventListener('keydown', esc, true); window.addEventListener('scroll', moved, { passive: true }); window.addEventListener('resize', moved);
window.__mousebender = { stop() { try { chrome.runtime.onMessage.removeListener(hear); } catch { /* already gone */ } port?.disconnect(); port = null; host?.remove(); host = null; document.removeEventListener('visibilitychange', again); window.removeEventListener('focus', again); document.removeEventListener('fullscreenchange', place); window.removeEventListener('keydown', esc, true); window.removeEventListener('scroll', moved); window.removeEventListener('resize', moved); } };
again();
