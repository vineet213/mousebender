/** The see-through layer: reads the camera, decides what the hand means and asks Rust to do it. */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Core } from '../shared/core';
import { Gestures, setComfort, toScreen } from '../shared/gestures';
import { paint } from '../shared/sketch';
import { CAST, toPath } from '../shared/spells';
import { Tracker, fetchBytes } from '../shared/tracker';
import type { Frame, XY } from '../shared/types';
import { Wake } from '../shared/wake';
import { Coach } from '../web/coach';
import { css } from '../web/palette';
import { describe, loadOptions, shapes, type Command, type Status } from './commands';
import { Mouse } from './mouse';

declare const __TEST__: boolean;
const $ = (id: string) => document.getElementById(id)!;
const BASE = new URL('engine/', document.baseURI).href, book = shapes(), px = (p: XY): XY => ({ x: p.x * innerWidth, y: p.y * innerHeight });
let core: Core, tracker: Tracker | null = null, options = loadOptions(), run = 0, mode: Status['mode'] = 'mouse', dragging = false, noteTimer = 0, unseen = 0;

// ---- Asking Rust. Movement is merged, so a slow moment never builds up a queue.
let pointer: XY | null = null, dx = 0, dy = 0, moving = false;
const place = (at: [number, number] | null) => { if (at) { pointer = { x: at[0] / devicePixelRatio, y: at[1] / devicePixelRatio }; draw(); } };
const act = (command: Command) => invoke<[number, number] | null>('act', { command }).then(place, () => {});
async function flush() { if (moving) return; moving = true; while (dx || dy) { const m: Command = { k: 'move', dx, dy }; dx = dy = 0; await act(m); } moving = false; }
/** Clicks wait for the movement before them, so they land in the right place. */
let chain: Promise<unknown> = Promise.resolve();
const button = (k: 'click' | 'right' | 'down' | 'up') => { chain = chain.then(async () => { while (moving || dx || dy) { await flush(); await new Promise(r => setTimeout(r, 0)); } if (options.click || k === 'up') await act({ k }); }); };
const report = (status: Partial<Status> & Pick<Status, 'state'>, r = run) => void invoke('report', { status: { mode, ...status }, run: r }).catch(() => {});

function say(text: string) { const n = $('note'); n.textContent = text; n.hidden = false; clearTimeout(noteTimer); noteTimer = window.setTimeout(() => (n.hidden = true), Math.max(1800, text.length * 75)); }
function ring(at: XY | null, a: number) { const r = $('ring'); r.hidden = a <= 0 || !at; if (at) r.style.transform = `translate(${at.x}px,${at.y}px)`; r.style.setProperty('--a', String(a)); }
const put = (id: string, p: XY | null) => { const e = $(id); e.hidden = !p; if (p) e.style.transform = `translate(${p.x}px,${p.y}px)`; };

const mouse = new Mouse({
  move(x, y) { dx += x; dy += y; void flush(); }, click: () => button('click'), right: () => button('right'),
  down() { dragging = true; button('down'); }, up() { dragging = false; button('up'); }, holding: a => ring(pointer, options.click ? a : 0),
});
const wake = new Wake(); let path: XY[] | null = null, hue = 0; const magic = () => mode === 'magic';
const gestures = new Gestures({
  strokeStart(p) { if (!magic()) return; path = [px(p)]; hue = (hue + 0.137) % 1; draw(); }, strokeMove(p) { if (path) { path.push(px(p)); draw(); } },
  strokeEnd(p, ok, _slot, ms) {
    if (!path) return; path = null; draw(); const q = p.map(px), xs = q.map(v => v.x), ys = q.map(v => v.y), size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    if (size < innerHeight * 0.16 || ms < 350) return; if (!ok) return say('Lost sight of your hand. Keep it inside the camera view');
    const f = core.find(q), s = book[f.cls]; if (!s || f.score < CAST.score || f.margin < CAST.margin) return say('Not sure about that one');
    const c = options.choices[s.id]!; say(`${s.name}: ${describe(c)}`); void act(c.action === 'open' ? { k: 'open', url: c.url! } : { k: 'key', name: c.action });
  },
  point: p => put('dot', magic() && p ? px(p) : null), scroll: d => void act({ k: 'scroll', d }),
  dial(d) { turn -= d; if (Math.abs(turn) > 0.035) { void act({ k: 'volume', up: turn > 0 }); turn = 0; } }, swipe: d => { if (magic()) void act({ k: 'swipe', left: d === 'left' }); },
  holding: (h, a, at) => { if (h === 'thumb' || (h === 'open' && magic())) ring(magic() ? px(at) : pointer ?? px(at), a); },
  hold(h) {
    if (h === 'thumb') { mode = magic() ? 'mouse' : 'magic'; mouse.release(); gestures.release(); put('dot', null); report({ state: 'on' }); say(magic() ? 'Magic mode. Pinch and draw' : 'Mouse mode. Point to move, pinch to click'); }
    else if (h === 'open' && magic()) void act({ k: 'key', name: 'play' });
  },
}); let turn = 0;

function frame(f: Frame) {
  if (!f.hands.length) { if (++unseen === 3) { put('tip', null); ring(null, 0); } } else unseen = 0;
  if (wake.frame(f)) say('Ready');
  // Asleep: nothing moves, clicks or draws. A drag or stroke already under way is never cut short.
  if (!wake.awake(f.t) && !dragging && !path) { put('tip', null); put('dot', null); ring(null, 0); mouse.release(); gestures.reset(); return; }
  if (f.hands.some(q => q.pinching || q.pose === 'point' || q.pose === 'fist' || q.pose === 'peace' || q.pose === 'thumb')) wake.used(f.t);
  if (!magic()) { mouse.frame(f); if (dragging) void act({ k: 'beat' }); }
  gestures.frame(f); const h = f.hands[0], t = $('tip'); t.classList.toggle('magic', magic());
  if (h) put('tip', magic() ? (h.pose === 'point' ? null : px(toScreen(h.cursor))) : pointer);
}
let raf = 0; const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
function draw() { raf ||= requestAnimationFrame(() => {
  raf = 0; const k = $('trail') as HTMLCanvasElement, d = devicePixelRatio, w = Math.round(innerWidth * d), h = Math.round(innerHeight * d); if (k.width !== w || k.height !== h) { k.width = w; k.height = h; }
  const c = k.getContext('2d')!; c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, innerWidth, innerHeight); if (!magic() && pointer && !$('tip').hidden) put('tip', pointer);
  if (path) { c.globalAlpha = 0.3; paint(c, { p: path, color: '#021a20', width: 13 }); if (!calm) { c.globalAlpha = 0.45; paint(c, { p: path, color: css(hue), width: 17 }); } c.globalAlpha = 1; paint(c, { p: path, color: css(hue), width: 8 }); paint(c, { p: path, color: '#fff', width: 3 }); }
}); }

const coach = new Coach({ say() {}, announce: t => { if (/see your hand|Too close|leaving/.test(t)) say(t); }, stats: { fps: 0, ms: 0, lag: 0, delegate: '' }, rest: () => say('Rest your arm for a moment. Keep your elbow on the desk'), gone: () => { stop(); report({ state: 'off', message: undefined }); } });
let clock = 0;
function apply() { options = loadOptions(); setComfort({ hold: options.hold, reach: options.reach, grace: options.steady ? 200 : 80 }); mouse.speed = options.speed; mouse.steady = options.steady; if (wake.on !== options.wake) { wake.on = options.wake; wake.sleep(); } }
function stop() { clearInterval(clock); coach.stop(); mouse.release(); gestures.reset(); wake.sleep(); path = null; dx = dy = 0; tracker?.stop(); tracker = null; for (const id of ['dot', 'ring', 'tip', 'note']) $(id).hidden = true; draw(); }
async function start(r: number) {
  apply(); if (tracker) return;
  try {
    core ??= await Core.load(await fetchBytes(`${BASE}core.wasm`)); core.clearBook(); book.forEach((s, i) => s.samples.forEach(q => core.teach(i, toPath(q)))); if (r !== run) return;
    const mine = tracker = new Tracker({ base: BASE, core, onError: message => { stop(); report({ state: 'error', message }, r); }, onFrame: f => { coach.frame(f, false); frame(f); } });
    await mine.start(); if (r !== run) return void mine.stop();
    coach.start(); clock = window.setInterval(() => coach.tick(performance.now()), 500); report({ state: 'on' }, r); say(magic() ? 'Magic mode. Show an open palm to begin' : 'Hand control on. Show an open palm, then point to move');
  } catch (e) {
    const n = (e as Error).name, m = (e as Error).message; if (m === 'stopped' || r !== run) return; stop();
    report({ state: 'error', message: n === 'NotAllowedError' ? 'Windows is blocking the camera. Open Settings, Privacy, Camera, and allow desktop apps.' : n === 'NotFoundError' ? 'No camera found. Plug one in and try again.' : n === 'NotReadableError' ? 'Another app is using the camera. Close it and try again.' : `Hand tracking couldn't start. ${m}`.slice(0, 220) }, r);
  }
}
void listen<{ on: boolean; run: number }>('power', ({ payload: p }) => { run = p.run; if (p.on) void start(p.run); else { stop(); report({ state: 'off' }, p.run); } });
addEventListener('storage', apply);
if (__TEST__) Object.assign(window, { __mb: { act, frame, tracker: () => tracker, mode: () => mode } });
