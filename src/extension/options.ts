import { bookUI } from '../shared/bookui';
import { Core } from '../shared/core';
import { cleanBook, defaults, toPath, type Spell } from '../shared/spells';
import { fetchBytes } from '../shared/tracker';
import { $, el } from '../web/kit';
import { SETTING_LABELS, cleanSettings, type Settings, type Status } from './messages';

const ALL = { origins: ['https://*/*', 'http://*/*'] };
const changed = () => chrome.runtime.sendMessage({ to: 'bg', do: 'changed' }).catch(() => {});
const toast = (t: string) => { const e = $('toast'); e.textContent = t; e.hidden = false; setTimeout(() => (e.hidden = true), 3200); };

const camera = async () => { const s = await navigator.permissions.query({ name: 'camera' as PermissionName }); const ok = s.state === 'granted'; $('cam').hidden = ok; $('cam-ok').hidden = !ok; };
$('cam').onclick = async () => { try { (await navigator.mediaDevices.getUserMedia({ video: true })).getTracks().forEach(t => t.stop()); } catch (e) { toast((e as Error).name === 'NotFoundError' ? 'No camera found. Plug one in and try again.' : 'The camera is blocked. Click the icon at the left of the address bar to allow it.'); } await camera(); };
const sites = async () => { const ok = await chrome.permissions.contains(ALL); $('sites').hidden = ok; $('sites-ok').hidden = !ok; };
$('sites').onclick = async () => { await chrome.permissions.request(ALL); await sites(); };
const show = (s: Status) => { $('power').textContent = s.state === 'on' ? 'Turn off' : s.state === 'starting' ? 'Starting…' : 'Turn on'; $('state').textContent = s.message === 'camera' ? 'Allow the camera first.' : s.message ?? ''; };
$('power').onclick = () => void chrome.runtime.sendMessage({ to: 'bg', do: 'toggle' });
chrome.runtime.onMessage.addListener((m: { to?: string; status?: Status }, s) => { if (s.id === chrome.runtime.id && m?.to === 'popup' && m.status) show(m.status); });

async function main() {
  void camera(); void sites(); void (chrome.runtime.sendMessage({ to: 'bg', do: 'status' }) as Promise<Status>).then(show);
  const v = await chrome.storage.local.get(['book', 'settings']); let book: Spell[] = cleanBook(v.book) ?? defaults(), settings: Settings = cleanSettings(v.settings);
  $('toggles').append(...(Object.keys(SETTING_LABELS) as (keyof Settings)[]).map(k => { const i = el('input', { type: 'checkbox', id: `set-${k}`, checked: settings[k] }); i.onchange = () => { settings = { ...settings, [k]: i.checked }; void chrome.storage.local.set({ settings }).then(changed); }; return el('label', { htmlFor: `set-${k}` }, i, el('div', {}, el('b', {}, SETTING_LABELS[k][0]), el('span', {}, SETTING_LABELS[k][1]))); }));
  const core = await Core.load(await fetchBytes(chrome.runtime.getURL('engine/core.wasm'))), teachAll = () => { core.clearBook(); book.forEach((s, i) => s.samples.forEach(f => core.teach(i, toPath(f)))); }; teachAll();
  bookUI({ core, get: () => book, set: b => { book = b; teachAll(); void chrome.storage.local.set({ book }).then(changed, () => toast("Couldn't save. Your browser's storage may be full.")); }, toast, teachAll, host: $('book') }).render();
}
void main();
