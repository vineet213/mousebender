/** The spellbook editor, shared by the page and the extension's settings. */
import type { Core } from './core';
import { ACTIONS, CAST, LIMITS, cleanSpell, defaults, exportPack, importPack, safeUrl, toPath, toSample, type Action, type Spell } from './spells';
import type { XY } from './types';
import { el, glyph } from '../web/kit';

export interface BookHost { core: Core; get(): Spell[]; set(b: Spell[]): void; toast(t: string): void; teachAll(): void; host: HTMLElement }
export interface BookUI { render(): void; /** Feed a stroke drawn elsewhere, e.g. with a hand. */ stroke(path: XY[]): void; /** Show a stroke while it is drawn elsewhere. Positions are 0..1. */ preview(path: XY[]): void; readonly teaching: boolean }

export function bookUI(o: BookHost): BookUI {
  let taught: number[][] = [], teaching = false;
  const options = (now: Action) => (Object.keys(ACTIONS) as Action[]).filter(a => a !== 'secret').map(a => el('option', { value: a, selected: a === now }, ACTIONS[a].label));
  const save = (b: Spell[]) => { o.set(b); render(); };
  const patch = (id: string, p: Partial<Spell>) => { note.replaceChildren(); o.set(o.get().map(s => (s.id === id ? { ...s, ...p } : s))); };

  function row(s: Spell) {
    const url = el('input', { type: 'text', inputMode: 'url', id: `url-${s.id}`, value: s.url ?? '', placeholder: 'example.com', maxLength: LIMITS.url, hidden: s.action !== 'open', 'aria-label': `Website for ${s.name}` });
    const err = el('small', { className: 'err', role: 'alert' });
    const pick = el('select', { id: `act-${s.id}`, 'aria-label': `What ${s.name} does` }, ...options(s.action));
    const commit = () => {
      const a = pick.value as Action; url.hidden = a !== 'open'; err.textContent = '';
      if (a === 'open') { const u = safeUrl(url.value); if (!u) { err.textContent = url.value ? 'Use a normal web address, like example.com.' : 'Type the website to open.'; return; } url.value = u; patch(s.id, { action: a, url: u }); } else patch(s.id, { action: a, url: undefined });
    };
    pick.onchange = commit; url.onchange = commit;
    return el('li', {}, glyph(s, 54), el('div', { className: 'what' }, el('b', {}, s.name), pick, url, err),
      el('button', { type: 'button', className: 'quiet', 'aria-label': `Remove ${s.name}`, onclick: () => { const b = o.get(), i = b.findIndex(q => q.id === s.id); save(b.filter(q => q.id !== s.id)); offerUndo(`${s.name} removed. `, () => { const now = o.get(); if (!now.some(q => q.id === s.id)) save([...now.slice(0, i), s, ...now.slice(i)]); }); } }, 'Remove'));
  }
  function offerUndo(text: string, undo: () => void) { const b = el('button', { type: 'button', className: 'link', onclick: () => { undo(); note.replaceChildren(); add.focus(); } }, 'Undo'); note.replaceChildren(text, b); b.focus({ preventScroll: true }); }

  const pad = el('canvas', { className: 'pad', tabIndex: 0, 'aria-label': 'Draw your new sigil here, three times' }), note = el('p', { className: 'note', role: 'status' });
  const say = el('p', { className: 'say', role: 'status' }), name = el('input', { id: 'new-name', type: 'text', maxLength: LIMITS.name, placeholder: 'Lightning' }), act = el('select', { id: 'new-act' }, ...options('open')), link = el('input', { id: 'new-url', type: 'text', inputMode: 'url', placeholder: 'example.com', maxLength: LIMITS.url }), linkRow = el('label', { htmlFor: 'new-url' }, 'Website', link), form = el('form', { hidden: true }, el('label', { htmlFor: 'new-name' }, 'Name', name), el('label', { htmlFor: 'new-act' }, 'What it does', act), linkRow, el('div', { className: 'row' }, el('button', { type: 'submit', className: 'main' }, 'Save sigil'), el('button', { type: 'button', className: 'quiet', onclick: () => stop() }, 'Cancel')));
  act.onchange = () => { linkRow.hidden = act.value !== 'open'; };
  const teacher = el('section', { className: 'teach', hidden: true }, el('h3', {}, 'Teach a new sigil'), say, pad, form);
  const list = el('ul', { className: 'spells' }), file = el('input', { type: 'file', accept: '.json,application/json', hidden: true, id: 'pack-file' });
  let sure = 0; const reset = el('button', { type: 'button', className: 'quiet', onclick: () => { if (performance.now() - sure > 4000) { sure = performance.now(); reset.textContent = 'Tap again to reset everything'; setTimeout(() => (reset.textContent = 'Reset to defaults'), 4000); return; } sure = 0; reset.textContent = 'Reset to defaults'; const b = o.get(); save(defaults()); offerUndo('Back to the original sigils. ', () => save(b)); } }, 'Reset to defaults');
  file.onchange = async () => {
    const f = file.files?.[0]; file.value = ''; if (!f) return;
    try {
      if (f.size > LIMITS.file) throw new Error('That file is too big to be a spell pack.');
      const got = importPack(await f.text()), mine = o.get(), ids = new Set(mine.map(s => s.id)); let n = 0; const add = got.filter(s => !mine.some(m => m.name === s.name && m.action === s.action && m.url === s.url)).map(s => { let id = s.id; while (ids.has(id)) id = `u${Date.now().toString(36)}${n++}`; ids.add(id); return { ...s, id }; });
      if (mine.length + add.length > LIMITS.spells) throw new Error(`Your spellbook can hold ${LIMITS.spells} sigils. Remove some first.`);
      const links = add.filter(s => s.url).map(s => new URL(s.url!).hostname);
      const b = [...mine, ...add]; save(b); note.replaceChildren(add.length ? `Added ${add.length} ${add.length === 1 ? 'sigil' : 'sigils'}.${links.length ? ` They can open: ${[...new Set(links)].join(', ')}. ` : ' '}` : 'You already have everything in that pack.', add.length ? el('button', { type: 'button', className: 'link', onclick: () => { save(mine); note.replaceChildren(); } }, 'Undo') : '');
    } catch (e) { note.textContent = (e as Error).message; }
  };
  const add = el('button', { type: 'button', className: 'main', onclick: () => begin() }, 'Teach a new sigil');
  const share = () => { const u = URL.createObjectURL(new Blob([exportPack(o.get())], { type: 'application/json' })); el('a', { href: u, download: 'my-sigils.json' }).click(); setTimeout(() => URL.revokeObjectURL(u), 5000); };
  o.host.replaceChildren(el('div', { className: 'bar' }, add, el('button', { type: 'button', onclick: share }, 'Export'), el('button', { type: 'button', onclick: () => file.click() }, 'Import'), reset, file), note, teacher, list);

  function begin() { if (o.get().length >= LIMITS.spells) return o.toast(`Your spellbook is full at ${LIMITS.spells} sigils.`); taught = []; teaching = true; teacher.hidden = false; pad.hidden = false; form.hidden = true; name.value = ''; link.value = ''; step(); paint([]); teacher.scrollIntoView({ block: 'nearest' }); pad.focus({ preventScroll: true }); }
  function stop() { teaching = false; teacher.hidden = true; }
  const step = () => { say.textContent = ['Draw it in one stroke, without lifting. Three times in all.', 'Good. Now the same shape again.', 'One more, a little messier this time.'][taught.length] ?? 'Got it. Now give it a job.'; };
  function paint(now: XY[]) {
    const d = Math.min(devicePixelRatio || 1, 2), w = pad.clientWidth, h = pad.clientHeight; if (!w) return; pad.width = w * d; pad.height = h * d; const c = pad.getContext('2d')!; c.scale(d, d); c.lineCap = c.lineJoin = 'round';
    const stroke = (p: XY[], color: string, lw: number) => { c.strokeStyle = color; c.lineWidth = lw; c.beginPath(); p.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.stroke(); };
    for (const t of taught) { const k = Math.min(w, h) * 0.6; stroke(toPath(t).map(p => ({ x: (w - k) / 2 + p.x * k, y: (h - k) / 2 + p.y * k })), 'rgb(53 217 196 / .4)', 4); } if (now.length) stroke(now, '#ffb02e', 6);
  }
  function learn(path: XY[]) {
    if (!teaching || taught.length >= 3) return; const xs = path.map(p => p.x), ys = path.map(p => p.y);
    if (path.length < 5 || Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 40) { say.textContent = 'That was too small to learn. Draw it bigger.'; return; }
    if (taught.length) { o.core.clearBook(); taught.forEach(t => o.core.teach(0, toPath(t))); const f = o.core.find(path); o.teachAll(); if (f.score < 0.5) { say.textContent = "That looked different from your first one. Try to repeat the same shape."; paint([]); return; } }
    else { o.teachAll(); const f = o.core.find(path), like = o.get()[f.cls]; if (like && f.score >= CAST.score + 0.08) { say.textContent = like.hidden ? 'That shape is already taken by something hidden. Try another.' : `That looks a lot like ${like.name}. Pick a shape that stands out more.`; paint([]); return; } }
    taught.push(toSample(path)); step(); paint([]); if (taught.length === 3) { form.hidden = false; pad.hidden = true; linkRow.hidden = act.value !== 'open'; name.focus(); }
  }
  let live: XY[] | null = null; const at = (e: PointerEvent): XY => { const r = pad.getBoundingClientRect(); return { x: e.clientX - r.x, y: e.clientY - r.y }; };
  pad.onpointerdown = e => { pad.setPointerCapture(e.pointerId); live = [at(e)]; }; pad.onpointermove = e => { if (live) { for (const q of e.getCoalescedEvents?.() ?? [e]) live.push(at(q)); paint(live); } }; pad.onpointerup = () => { const l = live; live = null; if (l) learn(l); }; pad.onpointercancel = () => { live = null; paint([]); };
  form.onsubmit = e => {
    e.preventDefault(); const s = cleanSpell({ id: `u${Date.now().toString(36)}`, name: name.value, action: act.value, url: link.value, hue: Math.random(), samples: taught });
    if (!s) { say.textContent = !name.value.trim() ? 'Give your sigil a name.' : 'Use a normal web address, like example.com.'; (name.value.trim() ? link : name).focus(); return; }
    save([s, ...o.get()]); stop(); note.textContent = `${s.name} is in your spellbook. Go and cast it.`;
  };
  function render() { const all = o.get().filter(s => !s.hidden).map(row); list.replaceChildren(...(all.length ? all : [el('li', { className: 'empty' }, 'Your spellbook is empty. Teach a sigil, import a pack, or reset to defaults.')])); }
  return { render, stroke: learn, preview(p) { if (teaching && !pad.hidden) paint(p.map(q => ({ x: q.x * pad.clientWidth, y: q.y * pad.clientHeight }))); }, get teaching() { return teaching; } };
}
