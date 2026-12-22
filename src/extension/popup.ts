import { $ } from '../web/kit';
import type { Status } from './messages';
const ALL = { origins: ['https://*/*', 'http://*/*'] };
const send = (what: 'toggle' | 'status') => chrome.runtime.sendMessage({ to: 'bg', do: what });
function show(s: Status) {
  const b = $<HTMLButtonElement>('power'), on = s.state === 'on'; b.textContent = on ? 'Turn off' : s.state === 'starting' ? 'Starting…' : 'Turn on'; b.dataset.on = String(on);
  $('state').textContent = on ? 'Watching for your hand. Your video stays on this device.' : s.message === 'camera' ? 'Camera access is needed. Opening settings…' : s.message ?? 'Shortcut: Alt+Shift+M';
  if (s.message === 'camera') void chrome.tabs.create({ url: 'options.html?welcome' });
}
$('power').onclick = () => void send('toggle');
chrome.runtime.onMessage.addListener((m: { to?: string; status?: Status }, s) => { if (s.id === chrome.runtime.id && m?.to === 'popup' && m.status) show(m.status); });
void (send('status') as Promise<Status>).then(s => show(s.message === 'camera' ? { state: 'off' } : s));
void chrome.permissions.contains(ALL).then(ok => { $('sites').hidden = ok; });
$('sites').onclick = () => void chrome.permissions.request(ALL).then(ok => { $('sites').hidden = ok; });
