/** Draw: an air whiteboard. Pinch to draw, thumbs up to undo, and rough shapes snap into neat ones. */
import { Sketch, paint, tidy } from '../shared/sketch';
import type { XY } from '../shared/types';
import { $, store, type App, type Mode } from './kit';

const INKS = ['#fff6e4', '#ff5b3a', '#ffb02e', '#35d9c4', '#5aa9ff', '#ff7aa5', '#0d2b33'];
export function drawMode(app: App, teach: () => void): Mode {
  const canvas = $<HTMLCanvasElement>('board'), c = canvas.getContext('2d')!, art = new Sketch(), live = new Map<number, XY[]>();
  let color = INKS[1]!, width = 6, snap = store.get('snap', true), paper = store.get<'water' | 'white' | 'dark'>('paper', 'water'), rubber = false, dirty = true, W = 0, H = 0;
  const PAPER = { water: 'transparent', white: '#ffffff', dark: '#0b1b20' };

  const draw = () => {
    const d = Math.min(devicePixelRatio || 1, 2); if (W !== app.fx.w || H !== app.fx.h || canvas.width !== Math.round(app.fx.w * d)) { W = app.fx.w; H = app.fx.h; canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); }
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, W, H); for (const s of art.strokes) paint(c, s); for (const p of live.values()) paint(c, { p, color, width });
    dirty = false; $<HTMLButtonElement>('d-undo').disabled = !art.canUndo; $<HTMLButtonElement>('d-redo').disabled = !art.canRedo; $('d-hint').hidden = art.strokes.length + live.size > 0;
  };
  const sync = () => {
    $('inks').querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(!rubber && INKS[i] === color)));
    $('d-snap').setAttribute('aria-pressed', String(snap)); $('d-rub').setAttribute('aria-pressed', String(rubber)); canvas.style.background = PAPER[paper]; document.body.classList.toggle('paper-white', paper === 'white'); $<HTMLSelectElement>('d-paper').value = paper; dirty = true;
  };
  INKS.forEach((k, i) => { const b = document.createElement('button'); b.type = 'button'; b.style.setProperty('--ink', k); b.setAttribute('aria-label', ['White', 'Red', 'Yellow', 'Teal', 'Blue', 'Pink', 'Black'][i]! + ' ink'); b.onclick = () => { color = k; rubber = false; sync(); }; $('inks').append(b); });
  const undo = () => { if (art.undo()) { dirty = true; app.sound.tick(); } }, redo = () => { if (art.redo()) dirty = true; };
  $('d-undo').onclick = undo; $('d-redo').onclick = redo; $('d-clear').onclick = () => { art.clear(); dirty = true; };
  $('d-snap').onclick = () => { snap = !snap; store.set('snap', snap); sync(); }; $('d-rub').onclick = () => { rubber = !rubber; sync(); };
  $<HTMLInputElement>('d-width').oninput = e => { width = +(e.target as HTMLInputElement).value; };
  $<HTMLSelectElement>('d-paper').onchange = e => { paper = (e.target as HTMLSelectElement).value as typeof paper; store.set('paper', paper); sync(); };
  $('d-save').onclick = () => {
    const o = document.createElement('canvas'); o.width = canvas.width; o.height = canvas.height; const x = o.getContext('2d')!; if (paper !== 'water') { x.fillStyle = PAPER[paper]; x.fillRect(0, 0, o.width, o.height); } x.drawImage(canvas, 0, 0);
    o.toBlob(b => { if (!b) return; const a = document.createElement('a'), u = URL.createObjectURL(b); a.href = u; a.download = `mousebender-${new Date().toLocaleDateString('sv')}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); app.toast('Drawing saved as a picture.'); }, 'image/png');
  };
  const rub = (p: XY) => { if (art.erase(p, 18)) dirty = true; };
  return {
    enter() { $('draw').hidden = canvas.hidden = false; sync(); draw(); }, leave() { $('draw').hidden = canvas.hidden = true; live.clear(); document.body.classList.remove('paper-white'); },
    start(p, slot) { if (rubber) return rub(p); live.set(slot, [p]); dirty = true; },
    move(p, slot) { if (rubber) return rub(p); const l = live.get(slot); if (!l) return; l.push(p); dirty = true; },
    end(path, _ok, slot) {
      art.endErase(); if (!live.delete(slot) || !path.length) return; dirty = true;
      const neat = snap ? tidy(app.core, path, teach) : null; art.add({ p: neat ?? path, color, width });
      if (neat) { app.sound.good(1); app.core.form(700, neat, path[path.length - 1]!, INKS.indexOf(color) / 7, 0.8); }
    },
    holds: ['thumb'],
    hold(h) { if (h === 'thumb') { undo(); app.toast('Undone'); } },
    key(e) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return true; } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return true; } return false; },
    frame() { if (dirty || W !== app.fx.w || H !== app.fx.h) draw(); },
  };
}
