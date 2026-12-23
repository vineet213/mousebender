/** The control panel. It can switch things on and off, but never touches the mouse itself. */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { safeUrl } from '../shared/spells';
import { HOLDS, REACHES } from '../web/comfort';
import { $, el, glyph } from '../web/kit';
import { KEYS, loadOptions, saveOptions, shapes, type Choice, type Key, type Options, type Status } from './commands';

let options = loadOptions(), on = false;
const change = (o: Partial<Options>) => { options = { ...options, ...o }; saveOptions(options); };
function show(s: Status) {
  on = s.state === 'on' || s.state === 'starting'; const b = $('power'); b.textContent = on ? 'Turn off' : 'Turn on'; b.dataset.on = String(on);
  $('state').textContent = s.state === 'on' ? `On, in ${s.mode === 'mouse' ? 'Mouse' : 'Magic'} mode.` : s.state === 'starting' ? 'Starting the camera…' : s.message ?? 'Off. The camera is off too.';
}
$('power').onclick = () => void invoke('power', { on: !on });
void listen<Status>('status', e => show(e.payload)); void invoke<Status>('status').then(show);

const choose = (id: string, c: Choice) => change({ choices: { ...options.choices, [id]: c } });
$('sigils').append(...shapes().map(s => {
  const now = options.choices[s.id]!, pick = el('select', { id: `act-${s.id}`, 'aria-label': `What ${s.name} does` }, el('option', { value: 'open', selected: now.action === 'open' }, 'Open a website'), ...(Object.keys(KEYS) as Key[]).map(k => el('option', { value: k, selected: k === now.action }, KEYS[k])));
  const url = el('input', { type: 'text', id: `url-${s.id}`, value: now.url ?? '', placeholder: 'example.com', hidden: now.action !== 'open', 'aria-label': `Website for ${s.name}` }), err = el('small', { className: 'err', role: 'alert' });
  const save = () => { err.textContent = ''; url.hidden = pick.value !== 'open'; if (pick.value !== 'open') return choose(s.id, { action: pick.value as Key }); const u = safeUrl(url.value); if (!u) { err.textContent = url.value ? 'Use a normal web address, like example.com.' : 'Type the website to open.'; return; } url.value = u; choose(s.id, { action: 'open', url: u }); };
  pick.onchange = save; url.onchange = save; return el('li', {}, glyph(s, 72), el('div', { className: 'what' }, el('b', {}, s.name), pick, url, err));
}));

const row = (id: string, title: string, why: string, field: HTMLElement) => el('label', { htmlFor: id }, el('b', {}, title), el('span', {}, why), field);
const speed = el('input', { type: 'range', id: 'speed', min: '0.4', max: '2.5', step: '0.1', value: String(options.speed) }); speed.oninput = () => change({ speed: +speed.value });
const tick = (id: string, now: boolean, set: (v: boolean) => void) => { const i = el('input', { type: 'checkbox', id, checked: now }); i.onchange = () => set(i.checked); return i; };
const pick = (id: string, list: readonly (readonly [string, string])[], now: number, set: (n: number) => void) => { const s = el('select', { id }, ...list.map(([v, t]) => el('option', { value: v, selected: +v === now }, t))); s.onchange = () => set(+s.value); return s; };
$('comfort').append(
  row('speed', 'Pointer speed', 'Slow is easier for small buttons', speed),
  row('click', 'Clicking', 'Turn off to point without clicking', tick('click', options.click, click => change({ click }))),
  row('wake', 'Wake up', 'Ignore my hand until I show an open palm', tick('wake', options.wake, wake => change({ wake }))),
  row('steady', 'Shaky hands', 'Steadier pointer, more patient pinch', tick('steady', options.steady, steady => change({ steady }))),
  row('hold', 'Holding time', 'How long to hold a palm or thumb', pick('hold', HOLDS, options.hold, hold => change({ hold }))),
  row('reach', 'Arm reach', 'For drawing sigils and the laser', pick('reach', REACHES, options.reach, reach => change({ reach }))),
);
