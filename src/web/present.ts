/** Present: open a PDF or pictures, swipe between slides, point with a laser, pinch to mark things. */
import type { XY } from '../shared/types';
import { paint, type Stroke } from '../shared/sketch';
import { privateWorker } from '../shared/tracker';
import { $, type App, type Mode } from './kit';

interface PdfPage { getViewport(o: { scale: number }): { width: number; height: number }; render(o: object): { promise: Promise<void> } }
interface Pdf { numPages: number; getPage(n: number): Promise<PdfPage>; loadingTask: { destroy(): Promise<void> } }
interface Picture { image: CanvasImageSource; w: number; h: number }
type Slide = { page: number } | { url: string };
const MAX_FILE = 150 * 1024 * 1024;

export function presentMode(app: App): Mode {
  const canvas = $<HTMLCanvasElement>('slide'), c = canvas.getContext('2d')!; let slides: Slide[] = [], pdf: Pdf | null = null, at = 0, job = 0, image: CanvasImageSource | null = null, iw = 1, ih = 1, began = 0;
  let marks = new Map<number, Stroke[]>(), live = new Map<number, XY[]>(), laser: XY | null = null, trail: { p: XY; t: number }[] = [], fade = 0, slide = 0, dirty = true;

  async function open(files: File[]) {
    const f = files[0]; if (!f) return;
    if (files.some(x => x.size > MAX_FILE)) return app.toast('That file is over 150 MB, which is too big to open here.');
    $('p-status').textContent = 'Opening…';
    try {
      let next: Slide[], doc: Pdf | null = null;
      if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
        const lib = await import(/* @vite-ignore */ new URL('pdf/pdf.mjs', document.baseURI).href) as { GlobalWorkerOptions: { workerPort: Worker | null }; getDocument(o: object): { promise: Promise<Pdf> } };
        lib.GlobalWorkerOptions.workerPort ??= privateWorker(new URL('pdf/pdf.worker.mjs', document.baseURI).href, true);
        // Scripts inside PDFs are never run, and nothing is fetched from elsewhere.
        doc = await lib.getDocument({ data: await f.arrayBuffer(), isEvalSupported: false, enableXfa: false, disableAutoFetch: true, cMapUrl: new URL('pdf/cmaps/', document.baseURI).href, cMapPacked: true, standardFontDataUrl: new URL('pdf/fonts/', document.baseURI).href, wasmUrl: new URL('pdf/wasm/', document.baseURI).href }).promise;
        next = Array.from({ length: doc.numPages }, (_, i) => ({ page: i + 1 }));
      } else {
        const pics = files.filter(x => /^image\/(png|jpeg|webp|gif|avif)$/.test(x.type)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        if (!pics.length) throw new Error('type'); next = pics.map(x => ({ url: URL.createObjectURL(x) }));
      }
      // Make sure the first slide really draws before letting go of what was open.
      let first: Picture; try { first = await picture(next[0]!, doc); } catch (e) { for (const s of next) if ('url' in s) URL.revokeObjectURL(s.url); void doc?.loadingTask.destroy(); throw e; }
      shut(); pdf = doc; slides = next; at = 0; marks = new Map(); began = performance.now(); $('p-open').hidden = true; $('p-bar').hidden = canvas.hidden = false; put(0, first, 0);
    } catch (e) { const why = (e as Error).message === 'type' ? 'Choose a PDF, or PNG, JPEG or WebP pictures.' : (e as { name?: string }).name === 'PasswordException' ? 'That PDF has a password. Save a copy without one and try again.' : "That file couldn't be opened. Try exporting it again as a PDF."; $('p-status').textContent = why; if (slides.length) app.toast(why); }
  }
  async function show(n: number, dir: number) {
    if (n < 0 || n >= slides.length) { app.toast(n < 0 ? 'This is the first slide.' : 'That was the last slide.'); return; }
    at = n; const mine = ++job; $('p-count').textContent = `${n + 1} / ${slides.length}`;
    const got = await picture(slides[n]!, pdf); if (mine === job) put(n, got, dir);
  }
  async function picture(s: Slide, from: Pdf | null): Promise<Picture> {
    if ('url' in s) { const i = new Image(); i.src = s.url; await i.decode(); return { image: i, w: i.naturalWidth, h: i.naturalHeight }; }
    const p = await from!.getPage(s.page), v = p.getViewport({ scale: 1 }), k = Math.min(3, Math.max(1, (Math.max(app.fx.w, 900) * Math.min(devicePixelRatio || 1, 2)) / v.width)), w = p.getViewport({ scale: k }), o = document.createElement('canvas'); o.width = Math.ceil(w.width); o.height = Math.ceil(w.height); await p.render({ canvas: o, canvasContext: o.getContext('2d'), viewport: w }).promise; return { image: o, w: o.width, h: o.height };
  }
  function shut() { job++; for (const s of slides) if ('url' in s) URL.revokeObjectURL(s.url); void pdf?.loadingTask.destroy().catch(() => {}); pdf = null; slides = []; image = null; live.clear(); }
  function put(n: number, p: Picture, dir: number) {
    image = p.image; iw = p.w; ih = p.h; $('p-count').textContent = `${n + 1} / ${slides.length}`;
    fade = dir && !app.fx.calm ? 1 : 0; slide = dir; dirty = true; canvas.setAttribute('aria-label', `Slide ${n + 1} of ${slides.length}`);
  }
  const go = (d: number) => { if (slides.length) { if (at + d >= 0 && at + d < slides.length) { app.sound.tick(); app.fx.shock({ x: d > 0 ? app.fx.w : 0, y: app.fx.h / 2 }, 0.6); } void show(at + d, d).catch(() => app.toast("That slide couldn't be drawn.")); } };
  $<HTMLInputElement>('p-file').onchange = e => { const i = e.target as HTMLInputElement; void open([...(i.files ?? [])]); i.value = ''; };
  $('p-prev').onclick = () => go(-1); $('p-next').onclick = () => go(1); $('p-clear').onclick = () => { marks.delete(at); dirty = true; };
  $('p-close').onclick = () => { shut(); canvas.hidden = $('p-bar').hidden = true; $('p-open').hidden = false; $('p-status').textContent = ''; };
  $('p-full').onclick = () => { if (document.fullscreenElement) void document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => app.toast("Full screen isn't available here.")); };
  document.addEventListener('fullscreenchange', () => { dirty = true; if (document.fullscreenElement && !$('present').hidden) app.toast('Swipe or use the arrow keys. Move the mouse to the edge for controls.'); });
  const zone = $('p-open'); 
  // Anywhere on the page counts as a drop, so a near miss never makes the browser leave.
  const here = () => !$('present').hidden; addEventListener('dragover', e => { e.preventDefault(); if (here()) zone.classList.add('over'); }); addEventListener('dragleave', () => zone.classList.remove('over')); addEventListener('drop', e => { e.preventDefault(); zone.classList.remove('over'); if (here()) void open([...(e.dataTransfer?.files ?? [])]); });

  const box = () => { const { w, h } = app.fx, full = !!document.fullscreenElement, top = full ? 0 : w > 860 ? 68 : 116, foot = full ? 0 : 76, k = Math.min((w - (full ? 0 : 24)) / iw, (h - top - foot) / ih); return { x: (w - iw * k) / 2, y: top + (h - top - foot - ih * k) / 2, k }; };
  const inn = (p: XY): XY => { const b = box(); return { x: (p.x - b.x) / b.k, y: (p.y - b.y) / b.k }; };
  function draw() {
    const { w, h } = app.fx, d = Math.min(devicePixelRatio || 1, 2), b = box(); if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h); if (!image) return; const e = fade * fade; c.globalAlpha = 1 - e; c.translate(e * slide * 90, 0); c.shadowColor = 'rgb(0 0 0 / .5)'; c.shadowBlur = 40; c.shadowOffsetY = 14; c.drawImage(image, b.x, b.y, iw * b.k, ih * b.k); c.shadowColor = 'transparent';
    c.save(); c.translate(b.x, b.y); c.scale(b.k, b.k); for (const s of marks.get(at) ?? []) paint(c, s); for (const p of live.values()) paint(c, { p, color: '#ff5b3a', width: 5 / b.k }); c.restore(); c.globalAlpha = 1;
  }
  return {
    enter() { $('present').hidden = false; canvas.hidden = !slides.length; dirty = true; }, leave() { $('present').hidden = canvas.hidden = true; live.clear(); laser = null; trail = []; $('laser').hidden = true; },
    start(p, slot) { if (slides.length) { live.set(slot, [inn(p)]); dirty = true; } }, move(p, slot) { const l = live.get(slot); if (l) { l.push(inn(p)); dirty = true; } },
    end(path, ok, slot) { if (!live.delete(slot)) return; dirty = true; if (ok && path.length > 3) { const m = marks.get(at) ?? []; m.push({ p: path.map(inn), color: '#ff5b3a', width: 5 / box().k }); marks.set(at, m); } },
    swipe(d) { go(d === 'left' ? 1 : -1); }, point(p) { laser = p; }, holds: ['thumb'], hold(h) { if (h === 'thumb') { marks.get(at)?.pop(); dirty = true; } },
    key(e) { if (!slides.length || (e.key === ' ' && (e.target as Element).closest('button,a'))) return false; if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { go(1); e.preventDefault(); return true; } if (['ArrowLeft', 'PageUp'].includes(e.key)) { go(-1); return true; } return false; },
    frame(dt, t) {
      if (fade > 0) { fade = Math.max(0, fade - dt * 4.5); dirty = true; } if (dirty) { draw(); dirty = fade > 0; }
      if (slides.length) { const s = Math.floor((performance.now() - began) / 1000), x = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; if ($('p-time').textContent !== x) $('p-time').textContent = x; }
      if (laser) trail.push({ p: laser, t }); trail = trail.filter(q => t - q.t < 260); const L = $('laser'); L.hidden = !laser || !slides.length; if (laser) L.style.transform = `translate(${laser.x}px,${laser.y}px)`;
    },
  };
}
