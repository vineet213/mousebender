/** The conductor: owns on/off, tab actions and permissions. Holds no camera or hand data. */
import { ACTIONS, cleanBook, defaults, safeUrl, type Action, type Spell } from '../shared/spells';
import { cleanComfort, cleanSettings, type FromEngine, type Control, type PageReply, type State, type Status, type ToEngine, type ToPage } from './messages';

const ENGINE = 'offscreen.html', SCRIPT = 'mousebender-page';
const load = async () => { const v = await chrome.storage.local.get(['book', 'settings', 'comfort']); return { book: cleanBook(v.book) ?? defaults(), settings: cleanSettings(v.settings), comfort: cleanComfort(v.comfort) }; };
const status = async (): Promise<Status> => {
  const s = (await chrome.storage.session.get('status')).status as Status | undefined;
  // If the browser closed the camera page, the saved state is out of date.
  return s && s.state !== 'off' && s.state !== 'error' && !(await running()) ? { state: 'off' } : s ?? { state: 'off' };
};
const running = async () => (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType] })).length > 0;

async function setStatus(s: Status) {
  await chrome.storage.session.set({ status: s });
  const text: Record<State, string> = { off: '', starting: '…', on: 'ON', error: '!' };
  await chrome.action.setBadgeBackgroundColor({ color: s.state === 'error' ? '#b3261e' : '#ff4a29' });
  await chrome.action.setBadgeText({ text: text[s.state] });
  chrome.runtime.sendMessage({ to: 'popup', status: s }).catch(() => {});
}
const engine = (m: ToEngine) => chrome.runtime.sendMessage(m).catch(() => {});

async function power(on: boolean, why?: Status) {
  if (on) {
    await setStatus({ state: 'starting' });
    try { if (!(await running())) await chrome.offscreen.createDocument({ url: ENGINE, reasons: ['USER_MEDIA' as chrome.offscreen.Reason], justification: 'Reads the camera to recognise hand gestures. Video is processed on this device and never stored or sent.' }); }
    catch (e) { if (!(await running())) return setStatus({ state: 'error', message: String((e as Error).message ?? e) }); }
    await engine({ to: 'engine', do: 'start', ...(await load()) }); await focus();
  } else {
    await engine({ to: 'engine', do: 'stop' });
    if (await running()) await chrome.offscreen.closeDocument().catch(() => {});
    await setStatus(why ?? { state: 'off' });
  }
  await everyPage({ to: 'page', do: 'power', on });
}
async function everyPage(m: ToPage) { for (const t of await chrome.tabs.query({})) if (t.id && (!('on' in m) || !m.on || await allowed(t.url))) chrome.tabs.sendMessage(t.id, m).catch(() => {}); }

// Turning on and off quickly must not overlap.
let queue: Promise<unknown> = Promise.resolve();
const inTurn = (f: () => Promise<unknown>) => (queue = queue.then(f, f).catch(e => console.warn(e)));
const toggle = () => inTurn(async () => { const s = (await status()).state; await power(s === 'off' || s === 'error'); });

const active = async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
/** Ask the main page first, then its embedded frames (players and slides often live in one). */
async function page(tab: number, what: Action | 'context'): Promise<PageReply> {
  const ask = (m: ToPage, o?: chrome.tabs.MessageSendOptions) => chrome.tabs.sendMessage(tab, m, o ?? {}).catch(() => undefined) as Promise<PageReply | undefined>;
  if (!(await allowed((await chrome.tabs.get(tab)).url))) return {};
  const top = await ask({ to: 'page', do: what }, { frameId: 0 });
  if (what === 'context' ? top?.video || top?.slides : top?.done) return top!;
  return (await ask({ to: 'page', do: what, sub: true })) ?? top ?? {};
}

let lastTab = 0;
async function act(a: Action, spellId?: string) {
  const tab = await active(), id = tab?.id;
  if (ACTIONS[a].where === 'tabs') {
    // A misread must never open or close a pile of tabs.
    const now = Date.now(); if (now - lastTab < 1200) return; lastTab = now;
    if (a === 'open') { const s: Spell | undefined = (await load()).book.find(q => q.id === spellId && q.action === 'open'), u = safeUrl(s?.url); if (u) await chrome.tabs.create({ url: u }); }
    else if (a === 'newtab') await chrome.tabs.create({});
    else if (a === 'reopen') await chrome.sessions.restore().catch(() => {});
    else if (id && a === 'reload') await chrome.tabs.reload(id);
    else if (id && a === 'closetab') { if (!tab.pinned) await chrome.tabs.remove(id); }
    else if (tab && (a === 'nexttab' || a === 'prevtab')) await step(tab, a === 'nexttab' ? 1 : -1);
    return;
  }
  if (!id) return;
  if (a === 'back') return void chrome.tabs.goBack(id).catch(() => {});
  if (a === 'forward') return void chrome.tabs.goForward(id).catch(() => {});
  const r = await page(id, a);
  if (a === 'draw') await engine({ to: 'engine', do: 'draw', on: !!r.draw });
}
async function step(tab: chrome.tabs.Tab, by: number) { const all = await chrome.tabs.query({ windowId: tab.windowId }), n = all[(tab.index + by + all.length) % all.length]; if (n?.id && n.id !== tab.id) await chrome.tabs.update(n.id, { active: true }); }
async function swipe(dir: 'left' | 'right') {
  const tab = await active(); if (!tab?.id) return; const c = await page(tab.id, 'context'), on = dir === 'left';
  if (c.slides) await page(tab.id, on ? 'nextslide' : 'prevslide'); else if (c.video) await page(tab.id, on ? 'ahead' : 'rewind'); else await step(tab, on ? 1 : -1);
}

/** Is this address on a site the person has allowed? Addresses of other sites aren't visible to us at all. */
const allowed = async (url?: string) => { try { return !!url && /^https?:/.test(url) && await chrome.permissions.contains({ origins: [`${new URL(url).origin}/*`] }); } catch { return false; } };
/** Tells the camera page which tab may see the hand: the one in front, on an allowed site, or none. */
async function focus() {
  if (!(await running())) return;
  const w = await chrome.windows.getLastFocused().catch(() => null), t = w?.focused ? (await chrome.tabs.query({ active: true, windowId: w.id }))[0] : undefined;
  await engine({ to: 'engine', do: 'focus', tab: t?.id && (await allowed(t.url)) ? t.id : 0, away: !w?.focused });
}
chrome.tabs.onActivated.addListener(() => void focus());
chrome.windows.onFocusChanged.addListener(() => void focus());
chrome.tabs.onUpdated.addListener((_id, c, t) => { if (t.active && (c.url || c.status === 'complete')) void focus(); });

const mine = (s: chrome.runtime.MessageSender, file: string) => s.id === chrome.runtime.id && s.url?.split(/[?#]/)[0] === chrome.runtime.getURL(file);
chrome.runtime.onMessage.addListener((m: Control | FromEngine | { to: 'bg'; do: 'hello' }, sender, reply) => {
  if (sender.id !== chrome.runtime.id || m?.to !== 'bg') return;
  // Pages may only ask whether the extension is on. A hijacked page cannot trigger anything else.
  if (m.do === 'hello') { void Promise.all([status(), load(), allowed(sender.url)]).then(([s, { settings: { trail } }, ok]) => reply({ on: ok && (s.state === 'on' || s.state === 'starting'), trail })); return true; }
  if (!sender.tab && mine(sender, ENGINE)) {
    if (m.do === 'act' && Object.hasOwn(ACTIONS, m.action)) void act(m.action, m.spell).catch(console.warn);
    else if (m.do === 'swipe') void swipe(m.dir === 'left' ? 'left' : 'right').catch(console.warn);
    else if (m.do === 'state') void inTurn(async () => { const up = m.status.state === 'on' || m.status.state === 'starting'; if (!up) await power(false, m.status); else if (await running()) { await setStatus(m.status); if (m.status.state === 'on') { const t = await active(); if (t?.id) chrome.tabs.sendMessage(t.id, { to: 'page', do: 'say', text: 'Hand control on. Show an open palm to begin' } satisfies ToPage, { frameId: 0 }).catch(() => {}); } } });
    return;
  }
  if (['popup.html', 'options.html', 'app.html'].some(f => mine(sender, f))) {
    if (m.do === 'toggle') void toggle();
    else if (m.do === 'status') { void status().then(reply); return true; }
    else if (m.do === 'changed') void load().then(v => engine({ to: 'engine', do: 'update', ...v }));
  }
  return;
});
chrome.commands.onCommand.addListener(c => { if (c === 'toggle') void toggle(); });

// Web pages, even hijacked ones, must not be able to read the spellbook or settings.
void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(console.warn);

/** Page scripts run only on sites the person has allowed. */
async function syncSites() {
  const origins = ((await chrome.permissions.getAll()).origins ?? []).filter(o => /^(https?|\*):\/\//.test(o));
  const have = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT] });
  if (!origins.length) { if (have.length) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT] }); return; }
  const script = { id: SCRIPT, js: ['content.js'], matches: origins, allFrames: true, runAt: 'document_idle' as const, persistAcrossSessions: true };
  await (have.length ? chrome.scripting.updateContentScripts([script]) : chrome.scripting.registerContentScripts([script]));
  // Tabs that are already open get it now rather than after a reload.
  for (const t of await chrome.tabs.query({ url: origins })) if (t.id && !t.discarded) chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, files: ['content.js'] }).catch(() => {});
}
chrome.permissions.onAdded.addListener(() => void inTurn(syncSites));
chrome.permissions.onRemoved.addListener(() => void inTurn(async () => {
  await syncSites(); await focus();
  // Pages that were just disallowed go quiet at once. Allowed ones ask again and come back.
  await everyPage({ to: 'page', do: 'power', on: false }); if ((await status()).state === 'on') for (const t of await chrome.tabs.query({})) if (t.id && await allowed(t.url)) chrome.tabs.sendMessage(t.id, { to: 'page', do: 'power', on: true }).catch(() => {});
}));
chrome.runtime.onInstalled.addListener(d => { void inTurn(syncSites); if (d.reason === 'install') void chrome.tabs.create({ url: 'options.html?welcome' }); });
chrome.runtime.onStartup.addListener(() => void setStatus({ state: 'off' }));
