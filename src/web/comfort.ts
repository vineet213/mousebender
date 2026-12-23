/** Settings for sound, motion and comfort, and the short first lesson. */
import { setComfort } from '../shared/gestures';
import type { Frame } from '../shared/types';
import { $, el, store, type App } from './kit';

export const REACHES = [['0.75', 'Small'], ['1', 'Normal'], ['1.2', 'Wide']] as const;
export const HOLDS = [['1', 'Normal'], ['1.6', 'Longer'], ['2.4', 'Longest']] as const;
interface Host { host: HTMLElement; button: HTMLElement; calm(v: boolean): void; sound(v: boolean): void; practise(): void; preview: { on(): boolean; can(): boolean; set(v: boolean): void } }

export function comfortUI(o: Host) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const saved = store.get('comfort', { reach: '1', hold: '1', steady: false, calm: null as boolean | null }), sound = store.get('sound', true);
  const calm = () => saved.calm ?? motion.matches;
  const apply = () => { setComfort({ reach: +saved.reach, hold: +saved.hold, grace: saved.steady ? 200 : 80 }); o.calm(calm()); store.set('comfort', saved); };
  const check = (id: string, title: string, why: string, on: boolean, set: (v: boolean) => void) => { const i = el('input', { type: 'checkbox', id, checked: on }); i.onchange = () => set(i.checked); return [el('label', { htmlFor: id }, el('span', {}, title, el('small', {}, why)), i), i] as const; };
  const pick = (id: string, title: string, list: readonly (readonly [string, string])[], now: string, set: (v: string) => void) => { const s = el('select', { id }, ...list.map(([v, t]) => el('option', { value: v, selected: v === now }, t))); s.onchange = () => set(s.value); return el('label', { htmlFor: id }, title, s); };
  const [soundRow] = check('s-sound', 'Sound', 'Tones as you draw and cast', sound, v => { store.set('sound', v); o.sound(v); });
  const [calmRow, calmBox] = check('s-calm', 'Calm effects', 'No flashes or shockwaves', calm(), v => { saved.calm = v; apply(); });
  const [steadyRow] = check('s-steady', 'Shaky hands', 'More patient with a pinch that slips', saved.steady, v => { saved.steady = v; apply(); });
  const [viewRow, viewBox] = check('s-view', 'Camera preview', 'See what the camera sees', false, v => o.preview.set(v));
  motion.addEventListener('change', () => { apply(); calmBox.checked = calm(); });
  const refresh = () => { viewRow.hidden = !o.preview.can(); viewBox.checked = o.preview.on(); };
  const open = (v: boolean) => { if (v) refresh(); o.host.hidden = !v; o.button.setAttribute('aria-expanded', String(v)); if (v) o.host.querySelector<HTMLElement>('input,select')?.focus(); };
  const close = () => { if (o.host.hidden) return false; open(false); o.button.focus(); return true; };
  o.host.append(el('h2', {}, 'Settings'), soundRow, calmRow, viewRow,
    pick('s-reach', 'Arm reach', REACHES, saved.reach, v => { saved.reach = v as '1'; apply(); }), pick('s-hold', 'Holding time', HOLDS, saved.hold, v => { saved.hold = v as '1'; apply(); }), steadyRow,
    el('div', { className: 'row' }, el('button', { type: 'button', onclick: close }, 'Done'), el('button', { type: 'button', onclick: () => { close(); o.practise(); } }, 'Practise again')));
  o.button.onclick = () => (o.host.hidden ? open(true) : void close());
  addEventListener('pointerdown', e => { if (!o.host.hidden && !o.host.contains(e.target as Node) && !o.button.contains(e.target as Node)) open(false); }, true);
  o.sound(sound); apply(); refresh();
  return { close, refresh };
}

/** Three small steps, the first time the camera is on. */
export function practice(app: App, demo: (id: string) => void) {
  const STEPS = [['Show your open hand', 'Chest height, elbow resting on the desk.'], ['Touch thumb and finger, then let go', "That's a pinch. It's how you draw."], ['Pinch, draw a triangle, let go', 'One stroke. Watch the ghost first if you like.']] as const;
  let step = -1, since = 0, pinched = false, misses = 0; const box = $('practice');
  const show = (n: number) => {
    step = n; since = 0; pinched = false; misses = 0; const s = STEPS[n]!;
    box.replaceChildren(el('div', {}, el('b', {}, s[0]), el('span', {}, s[1]), el('ol', { 'aria-label': `Step ${n + 1} of 3` }, ...STEPS.map((_, i) => el('li', { className: i < n ? 'done' : '' })))), el('button', { type: 'button', className: 'quiet', onclick: () => end() }, 'Skip'));
    box.hidden = false; if (n === 2) demo('triangle');
  };
  const next = () => { app.sound.good(step + 1); if (step === 2) { end(); app.toast("You're ready. Try the other shapes below."); } else show(step + 1); };
  function end() { stop(); store.set('practised', true); }
  function stop() { step = -1; box.hidden = true; }
  return {
    start() { show(0); }, stop,
    frame(f: Frame) {
      if (step < 0 || step > 1) return; const h = f.hands[0];
      if (step === 0) { if (h?.pose === 'open') { since ||= f.t; if (f.t - since > 500) next(); } else since = 0; return; }
      if (h?.pinching) pinched = true; else if (h && pinched) next();
    },
    cast() { if (step === 2) next(); }, miss() { if (step === 2 && ++misses % 2 === 0) demo('triangle'); },
  };
}
