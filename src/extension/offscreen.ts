/** Hidden page that reads the camera and turns hands into actions. Frames never leave it. */
import { Core } from '../shared/core';
import { Gestures, setComfort, type Hold } from '../shared/gestures';
import { ACTIONS, CAST, toPath, type Spell } from '../shared/spells';
import { Tracker, fetchBytes } from '../shared/tracker';
import type { XY } from '../shared/types';
import type { Comfort } from '../shared/gestures';
import { SETTINGS, type FromEngine, type Live, type Settings, type Status, type ToEngine } from './messages';

const IDLE_OFF = 10 * 60_000, BASE = chrome.runtime.getURL('engine/');
/** True while another program is in front. Then only play, pause and mute get through. */
let away = false;
let core: Core, tracker: Tracker | null = null, book: Spell[] = [], set: Settings = SETTINGS, drawing = false, seen = 0, timer = 0;

const tell = (m: FromEngine) => void chrome.runtime.sendMessage(m).catch(() => {});
const report = (status: Status) => tell({ to: 'bg', do: 'state', status });

// Pages connect here to show trails and scroll. Only the tab in front, as named by the background
// script, is ever sent anything. A page cannot put itself forward.
const pages = new Map<number, chrome.runtime.Port>(); let front = 0;
chrome.runtime.onConnect.addListener(p => {
  if (p.name !== 'page' || p.sender?.id !== chrome.runtime.id || !p.sender.tab || p.sender.frameId !== 0) return;
  const id = p.sender.tab.id ?? 0; pages.set(id, p); if (id === front) drawing = false;
  p.onDisconnect.addListener(() => { if (pages.get(id) === p) { pages.delete(id); if (id === front) drawing = false; } });
});
const live = (m: Live) => { try { pages.get(front)?.postMessage(m); } catch { /* the page has just gone */ } };

function finish(path: XY[], ok: boolean, slot: number, ms: number) {
  // Drawing on the page: keep the line, don't cast.
  if (drawing) return live({ k: 'end', slot, hit: null, quiet: true });
  const p = path.map(q => ({ x: q.x * 16, y: q.y * 9 })), xs = p.map(q => q.x), ys = p.map(q => q.y); // undo the stretch of a wide screen
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (!ok && size > 2 && !away) return live({ k: 'end', slot, hit: null, lost: true });
  // Small or hasty loops are fingers fidgeting, not sigils.
  if (!ok || size < 2 || ms < 350 || away) return live({ k: 'end', slot, hit: null, quiet: true });
  const f = core.find(p), s = book[f.cls];
  if (!s || f.score < CAST.score || f.margin < CAST.margin) return live({ k: 'end', slot, hit: null });
  live({ k: 'end', slot, hit: { name: s.name, hue: s.hue, what: s.action === 'secret' ? 'something hidden. Draw it in the playground' : s.action === 'open' && s.url ? new URL(s.url).hostname : ACTIONS[s.action].label } });
  if (s.action !== 'secret') tell({ to: 'bg', do: 'act', action: s.action, spell: s.id });
}
const HOLDS: Partial<Record<Hold, [keyof Settings, 'play' | 'mute']>> = { open: ['palm', 'play'], thumb: ['mute', 'mute'] };
const gestures = new Gestures({
  strokeStart: (p, slot) => live({ k: 'start', p, slot }), strokeMove: (p, slot) => live({ k: 'move', p, slot }), strokeEnd: finish,
  point: p => { if (set.laser) live({ k: 'laser', p }); }, scroll: d => { if (set.scroll && !drawing) live({ k: 'scroll', d }); }, dial: d => { if (set.volume && !drawing) live({ k: 'dial', d }); },
  swipe: dir => { if (set.swipe && !drawing && !away) tell({ to: 'bg', do: 'swipe', dir }); },
  holding: (h, a, p) => { const k = HOLDS[h]; if (k && (drawing || set[k[0]])) live({ k: 'hold', p, a }); },
  hold: h => {
    if (drawing) { if (h === 'open') tell({ to: 'bg', do: 'act', action: 'draw' }); if (h === 'thumb') live({ k: 'undo' }); return; }
    const k = HOLDS[h]; if (k && set[k[0]]) tell({ to: 'bg', do: 'act', action: k[1] });
  },
});

declare const __TEST__: boolean;
if (__TEST__) chrome.runtime.onMessage.addListener(m => { if (m?.to === 'test') for (const f of m.frames) gestures.frame(f); });

function use(b: Spell[], s: Settings, c: Partial<Comfort>) { setComfort(c); book = b; set = s; core.clearBook(); b.forEach((q, i) => q.samples.forEach(f => core.teach(i, toPath(f)))); }
function stop() { clearInterval(timer); gestures.reset(); tracker?.stop(); tracker = null; }
async function start(b: Spell[], s: Settings, c: Partial<Comfort>) {
  if (tracker) { use(b, s, c); return; }
  try {
    core ??= await Core.load(await fetchBytes(`${BASE}core.wasm`)); use(b, s, c);
    const t = tracker = new Tracker({ base: BASE, core, onError: message => { stop(); report({ state: 'error', message }); }, onFrame: f => { if (f.hands.length) seen = Date.now(); gestures.frame(f); } });
    await t.start(); seen = Date.now(); report({ state: 'on' });
    timer = setInterval(() => { if (Date.now() - seen > IDLE_OFF) { stop(); report({ state: 'off', message: 'Turned off after 10 minutes without a hand.' }); } }, 15_000) as unknown as number;
  } catch (e) {
    const n = (e as Error).name, m = (e as Error).message; stop(); if (m === 'stopped') return;
    report({ state: 'error', message: n === 'NotAllowedError' ? 'camera' : n === 'NotFoundError' ? 'No camera found.' : n === 'NotReadableError' ? 'Another app is using the camera.' : `Hand tracking couldn't start. ${m}`.slice(0, 200) });
  }
}
chrome.runtime.onMessage.addListener((m: ToEngine, sender) => {
  if (sender.id !== chrome.runtime.id || sender.tab || m?.to !== 'engine') return;
  if (m.do === 'start') void start(m.book, m.settings, m.comfort); else if (m.do === 'stop') stop(); else if (m.do === 'focus') { away = m.away; if (m.tab !== front) { gestures.reset(); front = m.tab; drawing = false; } } else if (m.do === 'draw') { drawing = m.on; live({ k: 'drawing', on: drawing }); } else if (m.do === 'update' && tracker) use(m.book, m.settings, m.comfort);
});
