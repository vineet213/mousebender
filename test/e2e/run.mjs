// Drives the real page and the real extension in Chromium, with photos of a real hand as the camera.
// Needs: npm i -D playwright (or a global one), and ffmpeg.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { serve } from '../../scripts/dev.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const tmp = mkdtempSync(join(tmpdir(), 'mb-')), clip = join(tmp, 'hand.y4m');
// 0-6 s: a pointing hand circles. 6-12 s: a fist moves up and down. 12-14 s: nobody.
execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=0xcfc4b4:s=640x480:r=30:d=14', '-loop', '1', '-t', '14', '-i', 'test/fixtures/point.jpg', '-loop', '1', '-t', '14', '-i', 'test/fixtures/fist.jpg', '-filter_complex',
  "[0][1]overlay=x='140+110*cos(t*1.6)':y='20+60*sin(t*1.6)':enable='lt(t,6)'[a];[a][2]overlay=x=140:y='20+90*sin(t*1.8)':enable='between(t,6,12)',format=yuv420p", '-t', '14', clip]);
const gl = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], cam = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${clip}`];
const only = process.argv[2]; let failed = 0, ran = 0;
/** Cleaned up after every check, so one failure can't slow down the rest. */
let tidy = async () => {};
async function check(name, f) { if (only && !name.includes(only)) return; ran++; const t = Date.now(); try { await f(); console.log(`ok   ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${String(e.message).split('\n').slice(0, 6).join('\n     ')}`); } finally { await tidy().catch(() => {}); } }
const until = async (what, f, ms = 25_000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await f(); if (v) return v; await new Promise(r => setTimeout(r, 150)); } throw new Error(`Timed out waiting for ${what} (last: ${JSON.stringify(v)})`); };
const SHAPES = { star: [[.2, 1], [.5, 0], [.8, 1], [0, .38], [1, .38], [.2, 1]], triangle: [[.5, 0], [1, .9], [0, .9], [.5, 0]], y: [[0, 0], [.45, .5], [.95, 0], [.45, .62], [.1, 1.25]], square: [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]], n: [[0, 1], [.02, 0], [.98, 1], [1, 0]] };
SHAPES.loop = Array.from({ length: 41 }, (_, i) => { const t = i / 40 * Math.PI * 2; return [.5 + Math.sin(t) * .5, .5 + Math.sin(2 * t) * .21]; });

// ---------- The page
const site = await serve('dist/test/web', 0), url = `http://localhost:${site.port}/`;
{
  const browser = await chromium.launch({ args: [...gl, ...cam] });
  tidy = async () => { for (const c of browser.contexts()) await c.close(); };
  const open = async (hash = '', view = { width: 1000, height: 640 }, extra = {}) => {
    const c = await browser.newContext({ viewport: view, ...extra }), p = await c.newPage(); p.problems = []; p.outside = [];
    p.on('pageerror', e => p.problems.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/XNNPACK/.test(m.text())) p.problems.push(m.text()); });
    p.on('request', r => { if (!/^(http:\/\/localhost|blob:|data:)/.test(r.url())) p.outside.push(r.url()); });
    await p.goto(url + hash); await until('start', () => p.evaluate(() => !!window.__mb));
    await p.evaluate(() => { __mb.fx.adapt = () => {}; __mb.fx.quality = 0.4; __mb.fx.w = 0; __mb.fx.resize(); }); return p;
  };
  const close = async p => { assert.deepEqual(p.problems, []); assert.deepEqual(p.outside, [], 'contacted another server'); await p.context().close(); };
  const draw = async (p, shape, at = [340, 170], size = 280) => { const q = SHAPES[shape].map(([x, y]) => [at[0] + x * size, at[1] + y * size]); await p.mouse.move(...q[0]); await p.mouse.down(); for (const k of q.slice(1)) await p.mouse.move(...k, { steps: q.length > 20 ? 1 : 9 }); await p.mouse.up(); };

  await check('page: casting with the mouse', async () => { const p = await open(); await draw(p, 'star'); await until('card', () => p.evaluate(() => /Star/.test(document.getElementById('card').textContent))); await draw(p, 'y'); await until('link', () => p.evaluate(() => document.querySelector('#card a')?.href === 'https://www.youtube.com/')); await close(p); });
  await check('page: secret opens with a loop, Escape leaves', async () => { const p = await open(); await draw(p, 'loop', [300, 150], 380); await until('boundless', () => p.evaluate(() => __mb.secrets.active)); await p.keyboard.press('3'); await p.waitForTimeout(500); await p.keyboard.press('Escape'); assert.equal(await p.evaluate(() => __mb.secrets.active), false); for (const k of 'boundless') await p.keyboard.press(k); assert.equal(await p.evaluate(() => __mb.secrets.active), true); await close(p); });
  await check('page: drawing, tidy shapes, undo, eraser, saving', async () => {
    const p = await open('#draw'), n = () => p.evaluate(() => { const c = document.getElementById('board'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) k++; return k; });
    assert.equal(await n(), 0); await draw(p, 'square', [250, 150], 250); await until('ink', async () => (await n()) > 500); const a = await n(); await p.keyboard.press('Control+z'); await until('undo', async () => (await n()) === 0); await p.click('#d-redo'); await until('redo', async () => (await n()) === a);
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#d-save')]); assert.match(dl.suggestedFilename(), /^mousebender-\d{4}-\d\d-\d\d\.png$/);
    await p.click('#d-rub'); await p.mouse.move(200, 200); await p.mouse.down(); await p.mouse.move(300, 200, { steps: 8 }); await p.mouse.up(); await until('erased', async () => (await n()) === 0); await close(p);
  });
  await check('page: presenting a PDF, with marks', async () => {
    const p = await open('#present'), pdf = join(tmp, 't.pdf'), q = await p.context().newPage(); await q.setContent('<h1>One</h1><p style="break-after:page"></p><h1>Two</h1><p style="break-after:page"></p><h1>Three</h1>'); await q.pdf({ path: pdf }); await q.close();
    await p.setInputFiles('#p-file', pdf); await until('open', () => p.evaluate(() => document.getElementById('p-count').textContent === '1 / 3')); await p.keyboard.press('ArrowRight'); await until('next', () => p.evaluate(() => document.getElementById('p-count').textContent === '2 / 3'));
    await p.evaluate(() => { const o = { slot: 0, pts: Array.from({ length: 21 }, () => ({ x: .5, y: .5 })), pose: 'open', pinching: false, pinch: 0, scale: .2, velocity: { x: 0, y: 0 }, cursor: { x: .5, y: .5 }, index: { x: .5, y: .5 } }; for (let i = 0; i < 9; i++) __mb.frame({ t: performance.now() + i * 33, aspect: 4 / 3, hands: [{ ...o, palm: { x: .3 + i * .05, y: .5 } }] }); }); await until('swipe', () => p.evaluate(() => document.getElementById('p-count').textContent === '3 / 3'));
    await p.setInputFiles('#p-file', { name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') }); await p.waitForTimeout(800); assert.equal(await p.evaluate(() => document.getElementById('p-count').textContent), '3 / 3', 'a broken file must not lose the open one');
    await p.setInputFiles('#p-file', { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('nope') }); await p.waitForTimeout(500); assert.equal(await p.evaluate(() => document.getElementById('p-count').textContent), '3 / 3');
    for (let k = 0; k < 2; k++) { await p.setInputFiles('#p-file', pdf); await until('replaced', () => p.evaluate(() => document.getElementById('p-count').textContent === '1 / 3')); await p.click('#p-close'); assert.ok(await p.evaluate(() => document.getElementById('slide').hidden && !document.getElementById('p-open').hidden)); }
    await close(p);
  });
  await check('page: hand cursor over paper, undo keeps edits, nothing sticks', async () => {
    const p = await open('#draw'), hands = (o, n = 1) => p.evaluate(([o, n]) => { const c = { x: .5, y: .5 }; for (let i = 0; i < n; i++) __mb.frame({ t: performance.now() + i * 33, aspect: 4 / 3, hands: o ? [{ slot: 0, pts: Array.from({ length: 21 }, () => c), pose: 'none', pinching: false, pinch: 0, scale: .2, velocity: { x: 0, y: 0 }, cursor: c, index: c, palm: c, ...o }] : [] }); }, [o, n]);
    await p.selectOption('#d-paper', 'white'); await until('cursor', async () => { await hands({}); await p.waitForTimeout(60); return p.locator('#cursors b:not([hidden])').count(); }); assert.ok(await p.evaluate(() => document.body.classList.contains('paper-white')));
    await p.click('nav a[href="#cast"]'); await until('left', () => p.evaluate(() => !document.body.classList.contains('paper-white')));
    await p.mouse.move(400, 200); await p.mouse.down(); await p.mouse.move(500, 300, { steps: 5 }); await p.evaluate(() => __mb.secrets.enter({ x: 9, y: 9 })); await p.mouse.up(); await p.keyboard.press('Escape'); await p.waitForTimeout(300); const lines = await p.evaluate(() => new Promise(r => { const f = __mb.fx, o = f.trail; let n = 0; f.trail = (...a) => { n++; o.apply(f, a); }; setTimeout(() => { f.trail = o; r(n); }, 700); })); assert.equal(lines, 0, 'a stroke was left behind');
    await p.click('nav a[href="#spellbook"]'); await p.click('[aria-label="Remove Circle"]'); await p.selectOption('#act-square', 'mute'); await p.click('[aria-label="Remove Star"]'); await p.selectOption('#act-triangle', 'mute').catch(() => {}); assert.deepEqual(await p.evaluate(() => __mb.app.book.filter(s => ['square', 'triangle'].includes(s.id)).map(s => s.action)), ['mute', 'mute'].reverse());
    await p.click('[aria-label="Remove Z"]'); await p.click('.note .link'); assert.ok(await p.evaluate(() => __mb.app.book.some(s => s.id === 'z') && __mb.app.book.find(s => s.id === 'square').action === 'mute')); await close(p);
  });
  await check('page: teaching a sigil and keeping it', async () => {
    const p = await open('#spellbook'); await p.click('text=Teach a new sigil'); const b = await p.locator('.pad').boundingBox(), bolt = [[.6, 0], [.2, .55], [.7, .5], [.3, 1.1]];
    for (let k = 0; k < 3; k++) { const q = bolt.map(([x, y]) => [b.x + b.width / 2 - 60 + x * (140 + k * 8), b.y + 30 + y * (150 + k * 6)]); await p.mouse.move(...q[0]); await p.mouse.down(); for (const s of q.slice(1)) await p.mouse.move(...s, { steps: 8 }); await p.mouse.up(); }
    await p.fill('#new-name', '<img src=x onerror=alert(1)>'); await p.fill('#new-url', 'javascript:alert(1)'); await p.click('text=Save sigil'); assert.match(await p.textContent('.say'), /web address/); await p.fill('#new-url', 'example.com'); await p.click('text=Save sigil');
    await p.reload(); await until('saved', () => p.evaluate(() => window.__mb?.app.book[0].url === 'https://example.com/')); assert.equal(await p.locator('.spells img').count(), 0, 'names are text, not markup'); await p.click('nav a[href="#cast"]'); await draw(p, 'star'); await close(p);
  });
  await check('page: a duel can be won and lost', async () => {
    const p = await open('#duel', { width: 640, height: 480 }); await p.click('#u-go'); await p.waitForTimeout(800); await until('a score', async () => { for (const s of ['y', 'triangle', 'square', 'star']) await draw(p, s, [210, 150], 200); return p.evaluate(() => +document.getElementById('u-score').textContent > 0); }, 40_000); await until('the end', () => p.evaluate(() => !document.getElementById('u-menu').hidden), 180_000); await close(p);
  });
  await check('page: a real hand moves the pointer and is private', async () => {
    const p = await open('', { width: 700, height: 460 }); await p.evaluate(() => { __mb.fx.render = () => {}; window.seen = {}; const f = __mb.gestures.frame.bind(__mb.gestures); __mb.gestures.frame = x => { for (const h of x.hands) seen[h.pose] = (seen[h.pose] ?? 0) + 1; f(x); }; });
    await p.click('#hero-cam'); await until('a pointing hand and a fist', () => p.evaluate(() => seen.point > 2 && seen.fist > 2), 90_000); assert.ok(!(await p.evaluate(() => seen.thumb)), 'fist mistaken for thumbs up');
    await p.click('#cam'); assert.equal(await p.evaluate(() => __mb.tracker.stream), null, 'camera released'); await close(p);
  });
  await check('page: frantic camera clicking never leaves a camera on', async () => {
    const p = await open(); await p.evaluate(() => { const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); window.tracks = []; navigator.mediaDevices.getUserMedia = async c => { await new Promise(r => setTimeout(r, 400)); const s = await g(c); tracks.push(...s.getTracks()); return s; }; const b = document.getElementById('cam'); b.click(); b.click(); b.click(); });
    await until('one camera', () => p.evaluate(() => document.getElementById('cam').textContent === 'Stop camera'), 90_000); assert.equal(await p.evaluate(() => tracks.filter(t => t.readyState === 'live').length), 1); await p.click('#cam'); assert.equal(await p.evaluate(() => tracks.filter(t => t.readyState === 'live').length), 0); await close(p);
  });
  await check('page: its worker cannot reach other servers either', async () => {
    const other = createServer((_q, r) => { r.setHeader('access-control-allow-origin', '*'); r.end('x'); }); await new Promise(r => other.listen(0, '127.0.0.1', r)); const p = await open();
    const reached = await p.evaluate(async u => { let w; const W = window.Worker; window.Worker = class extends W { constructor(...a) { super(...a); w ??= String(a[0]); } }; document.getElementById('cam').click(); while (!w) await new Promise(r => setTimeout(r, 50)); const src = URL.createObjectURL(new Blob([`fetch(${JSON.stringify(u)}).then(()=>postMessage(true),()=>postMessage(false))`])); return new Promise(r => { new W(src).onmessage = e => r({ blob: e.data, tracker: w }); }); }, `http://127.0.0.1:${other.address().port}/`);
    assert.equal(reached.blob, false); assert.match(reached.tracker, /^blob:/, 'the tracker must start from a blob to inherit the policy'); other.close(); p.problems.length = 0; p.outside.length = 0; await close(p);
  });
  await check('page: coaching, practice, pause and quiet talks', async () => {
    const p = await open(); const feed = (o, n = 1, dt = 33) => p.evaluate(([o, n, dt]) => { const c = { x: .5, y: .5 }; window.T ??= 1e6; for (let i = 0; i < n; i++) __mb.frame({ t: (T += dt), aspect: 4 / 3, hands: o ? [{ slot: 0, pts: Array.from({ length: 21 }, () => c), pose: 'none', pinching: false, pinch: 0, scale: .2, velocity: { x: 0, y: 0 }, cursor: c, index: c, palm: c, ...o }] : [] }); }, [o, n, dt]);
    await feed({ pose: 'crossed' }, 45); assert.equal(await p.evaluate(() => __mb.secrets.active), true); await p.keyboard.press('Escape');
    await p.click('nav a[href="#present"]'); await feed(null, 20); await feed({ pose: 'crossed' }, 60); assert.equal(await p.evaluate(() => __mb.secrets.active), false, 'secrets stay out of presentations'); assert.equal(await p.locator('#cursors i').count(), 0);
    await p.click('nav a[href="#cast"]'); await p.click('#set'); await p.check('#s-calm'); assert.equal(await p.evaluate(() => __mb.fx.calm), true); await p.keyboard.press('Escape'); assert.ok(await p.evaluate(() => document.getElementById('settings').hidden));
    await p.click('#cam:visible, #hero-cam:visible'); await until('practice', () => p.evaluate(() => !document.getElementById('practice').hidden), 45_000); await until('coach', () => p.evaluate(() => document.getElementById('stats').textContent.length > 4));
    await p.keyboard.press('p'); assert.ok(await p.evaluate(() => !document.getElementById('paused').hidden)); await until('says paused', () => p.evaluate(() => document.getElementById('stats').textContent === 'Paused')); await p.keyboard.press('p'); await p.click('#practice button'); await p.click('#cam'); assert.ok(await p.evaluate(() => document.getElementById('practice').hidden && document.getElementById('paused').hidden)); await close(p);
  });
  await check('page: nothing overlaps at any size', async () => {
    for (const [w, h, big] of [[1440, 900], [1280, 600], [768, 1024], [390, 844], [360, 640], [360, 740, true]]) { const p = await open('', { width: w, height: h }); if (big) await p.addStyleTag({ content: 'header :is(a,button){font-size:20px!important}' }); // a reader with large text
      for (const m of ['cast', 'draw', 'present', 'duel', 'spellbook']) { await p.evaluate(m => { location.hash = m; }, m); await p.waitForTimeout(500);
        await p.evaluate(m => { document.getElementById('view').hidden = false; document.body.classList.toggle('touched', m === 'cast'); }, m); await p.waitForTimeout(550);
        const bad = await p.evaluate(m => { document.getElementById('view').hidden = false; document.body.classList.toggle('touched', m === 'cast'); document.getElementById('stats').textContent = "Can't see your hand. Raise it to chest height and face a light."; const box = q => { const e = document.querySelector(q), r = e?.getBoundingClientRect(); return e && getComputedStyle(e).visibility !== 'hidden' && r.width && r.height ? r : null; }, hits = [], names = { cast: ['header', '.hero h1', '.hero button', '#strip'], draw: ['header', '.dock'], present: ['header', '#p-open h2', '#p-open label'], duel: ['header', '#u-menu h2', '#u-go'], spellbook: ['header', '.page h2'] }[m]; names.push('#view'); const r = names.map(n => [n, box(n)]).filter(x => x[1]); for (let i = 0; i < r.length; i++) { for (let j = i + 1; j < r.length; j++) { const [a, b] = [r[i][1], r[j][1]]; if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) hits.push(`${r[i][0]} x ${r[j][0]}`); } const q = r[i][1]; if (q.left < -1 || q.right > innerWidth + 1 || q.top < -1 || q.bottom > innerHeight + 1) hits.push(`${r[i][0]} off screen`); } document.getElementById('view').hidden = true; return hits; }, m);
        assert.deepEqual(bad, [], `${w}x${h}${big ? ' large text' : ''} ${m}`); } await close(p); }
  });
  await check('page: small screens, no sideways scrolling, reduced motion', async () => { for (const hash of ['', '#draw', '#present', '#duel', '#spellbook']) { const p = await open(hash, { width: 380, height: 760 }, { reducedMotion: 'reduce', hasTouch: true }); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth), hash); await close(p); } });
  tidy = async () => {}; await browser.close();
}
site.close();

// ---------- The extension
{
  const test = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(q.url === '/slides' ? '<title>s</title><div class="reveal"><div class="slides"></div></div><script>n=1;addEventListener("keydown",e=>{if(e.keyCode===39)n++;if(e.keyCode===37)n--})</script>' : '<title>t</title><body style="margin:0;height:9000px;background:linear-gradient(#fff,#888)"><h1>Test</h1><video id="v" muted loop width="480" height="270"></video><script>c=document.createElement("canvas");c.width=480;c.height=270;x=c.getContext("2d");setInterval(()=>x.fillRect(Math.random()*400,0,9,9),50);v.srcObject=c.captureStream(20)</script>'); });
  await new Promise(r => test.listen(0, '127.0.0.1', r)); const T = `http://localhost:${test.address().port}`;
  const path = resolve('dist/test/extension'), ctx = await chromium.launchPersistentContext(join(tmp, 'profile'), { channel: 'chromium', headless: true, viewport: { width: 1000, height: 640 }, args: [...gl, ...cam, `--disable-extensions-except=${path}`, `--load-extension=${path}`] });
  const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker'), id = new URL(sw.url()).host;
  await until('welcome', () => ctx.pages().some(p => p.url().includes('options.html'))); const opts = ctx.pages().find(p => p.url().includes('options.html')); await opts.waitForLoadState();
  const errors = []; opts.on('pageerror', e => errors.push(e.message)); const state = () => sw.evaluate(async () => (await chrome.storage.session.get('status')).status?.state);
  let page, engine;
  await check('extension: settings page works', async () => { await until('spellbook', () => opts.locator('.spells li').count()); assert.equal(await opts.locator('#toggles label').count(), 8); });
  // Most checks feed exact gestures, so waking is tested on its own below.
  await opts.evaluate(() => chrome.storage.local.set({ settings: { wake: false } }));
  await check('extension: turns on, and a real fist scrolls the page', async () => {
    page = await ctx.newPage(); await page.goto(T); await opts.evaluate(() => chrome.runtime.sendMessage({ to: 'bg', do: 'toggle' })); await page.bringToFront(); await until('on', async () => (await state()) === 'on', 45_000); await until('overlay', () => page.locator('mouse-bender').count(), 30_000); await until('scroll', () => page.evaluate(() => scrollY > 40), 60_000);
  });
  await check('extension: a pinched Y opens YouTube, once', async () => {
    const urls = () => sw.evaluate(async () => (await chrome.tabs.query({})).map(t => t.pendingUrl || t.url || '')), count = async () => (await urls()).filter(u => u.includes('youtube.com')).length;
    await page.context().route('**://www.youtube.com/**', r => r.fulfill({ contentType: 'text/html', body: 'stub' }));
    const stroke = (shape, t0) => { const pts = []; for (let i = 1; i < shape.length; i++) for (let k = 0; k < 10; k++) pts.push([shape[i - 1][0] + (shape[i][0] - shape[i - 1][0]) * k / 10, shape[i - 1][1] + (shape[i][1] - shape[i - 1][1]) * k / 10]);
      const hand = (x, y, pinching) => ({ slot: 1, pts: [], pose: 'none', pinching, pinch: 1, scale: .2, velocity: { x: 0, y: 0 }, palm: { x: .5, y: .5 }, index: { x: .5, y: .5 }, cursor: { x: .6 - x * .15, y: .35 + y * .25 } });
      return [...pts.map(([x, y], i) => ({ t: t0 + i * 33, aspect: 4 / 3, hands: [hand(x, y, true)] })), ...[0, 1, 2, 3].map(j => ({ t: t0 + (pts.length + j) * 33, aspect: 4 / 3, hands: [hand(.1, 1.25, false)] }))]; };
    for (let k = 0; k < 2; k++) await opts.evaluate(f => chrome.runtime.sendMessage({ to: 'test', frames: f }), stroke(SHAPES.y, 1e7 + k * 3000));
    await until('YouTube', async () => (await count()) > 0); await page.waitForTimeout(600); assert.equal(await count(), 1, 'casting twice at once must open one tab');
    await sw.evaluate(async () => { for (const t of await chrome.tabs.query({})) if ((t.pendingUrl || t.url || '').includes('youtube.com')) await chrome.tabs.remove(t.id); }); await page.bringToFront();
  });
  await check('extension: a sleeping hand does nothing until it is shown', async () => {
    const send = f => opts.evaluate(f => chrome.runtime.sendMessage({ to: 'test', frames: f }), f), set = v => opts.evaluate(async v => { await chrome.storage.local.set({ settings: { wake: v } }); await chrome.runtime.sendMessage({ to: 'bg', do: 'changed' }); }, v);
    const h = (pose, y, t) => ({ t, aspect: 4 / 3, hands: [{ slot: 1, pts: [], pose, pinching: false, pinch: 0, scale: .2, velocity: { x: 0, y: 0 }, palm: { x: .5, y }, index: { x: .5, y }, cursor: { x: .5, y } }] }), fist = t => Array.from({ length: 25 }, (_, i) => h('fist', .7 - i * .012, t + i * 33));
    await set(true); await page.waitForTimeout(300); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(700); const top = await page.evaluate(() => scrollY); await send(fist(3e7)); await page.waitForTimeout(900); assert.equal(await page.evaluate(() => scrollY), top, 'it scrolled while asleep');
    await send([...Array.from({ length: 10 }, (_, i) => h('open', .5, 3.1e7 + i * 33)), ...fist(3.1e7 + 400)]); await until('scroll after waking', () => page.evaluate(() => scrollY > 40)); await set(false);
  });
  await check('extension: a page cannot command it', async () => { const before = ctx.pages().length; await page.evaluate(i => { try { chrome.runtime.sendMessage(i, { to: 'bg', do: 'act', action: 'newtab' }); } catch { /* not reachable, as it should be */ } window.postMessage({ to: 'bg', do: 'act', action: 'newtab' }, '*'); document.querySelector('mouse-bender')?.dispatchEvent(new CustomEvent('act')); }, id); await page.waitForTimeout(500); assert.equal(ctx.pages().length, before); assert.equal(await page.evaluate(() => document.querySelector('mouse-bender').shadowRoot), null, 'overlay is closed to the page'); });
  await check('extension: a background tab is never told about the hand', async () => {
    const spy = await ctx.newPage(); await spy.goto(`${T}/slides`); await until('script', () => sw.evaluate(async u => { const t = (await chrome.tabs.query({})).find(t => t.url === u); return chrome.tabs.sendMessage(t.id, { to: 'page', do: 'context' }).catch(() => 0); }, `${T}/slides`)); await page.bringToFront(); await page.waitForTimeout(500);
    await sw.evaluate(async u => { const t = (await chrome.tabs.query({})).find(t => t.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => { globalThis.got = 0; chrome.runtime.connect({ name: 'page' }).onMessage.addListener(() => { globalThis.got++; }); } }); }, `${T}/slides`);
    const h = i => ({ t: 2e7 + i * 33, aspect: 1.33, hands: [{ slot: 1, pts: [], pose: 'none', pinching: i < 20, pinch: 1, scale: .2, velocity: { x: 0, y: 0 }, palm: { x: .5, y: .5 }, index: { x: .5, y: .5 }, cursor: { x: .5 + i * .01, y: .5 } }] });
    await opts.evaluate(f => chrome.runtime.sendMessage({ to: 'test', frames: f }), Array.from({ length: 24 }, (_, i) => h(i))); await page.waitForTimeout(500);
    assert.equal(await sw.evaluate(async u => { const t = (await chrome.tabs.query({})).find(t => t.url === u); return (await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => globalThis.got }))[0].result; }, `${T}/slides`), 0); await spy.close();
  });
  await check('extension: actions reach videos, slides and tabs', async () => {
    const send = (p, what) => sw.evaluate(async ([u, w]) => { const t = (await chrome.tabs.query({})).find(t => t.url?.startsWith(u)); return chrome.tabs.sendMessage(t.id, { to: 'page', do: w }, { frameId: 0 }); }, [p, what]);
    assert.equal((await send(T, 'play')).done, true); await until('playing', () => page.evaluate(() => !v.paused)); assert.equal((await send(T, 'context')).video, true); await send(T, 'play'); assert.equal(await page.evaluate(() => v.paused), true); await send(T, 'top'); await until('top', () => page.evaluate(() => scrollY < 400));
    const s = await ctx.newPage(); await s.goto(`${T}/slides`); await until('ready', async () => (await send(`${T}/slides`, 'context').catch(() => null))?.slides); await send(`${T}/slides`, 'nextslide'); await send(`${T}/slides`, 'nextslide'); await send(`${T}/slides`, 'prevslide'); assert.equal(await s.evaluate(() => n), 2); await s.close();
  });
  await check('extension: page scripts cannot read the spellbook', async () => { const r = await sw.evaluate(async u => { const t = (await chrome.tabs.query({})).find(t => t.url?.startsWith(u)); return (await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => chrome.storage.local.get().then(() => 'readable', () => 'blocked') }))[0].result; }, T); assert.equal(r, 'blocked'); });
  await check('extension: the playground runs offline and shares the spellbook', async () => {
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message)); await p.goto(`chrome-extension://${id}/app.html`); await until('start', () => p.evaluate(() => !!window.__mb)); await p.evaluate(() => { __mb.fx.adapt = () => {}; __mb.fx.quality = 0.4; __mb.fx.w = 0; __mb.fx.resize(); __mb.app.setBook(__mb.defaults().filter(s => s.id !== 'm')); });
    await until('shared', () => sw.evaluate(async () => (await chrome.storage.local.get('book')).book?.length === 13)); const pdf = join(tmp, 'e.pdf'), q = await ctx.newPage(); await q.setContent('<h1>Hi</h1>'); await q.pdf({ path: pdf }); await q.close(); await p.goto(`chrome-extension://${id}/app.html#present`); await until('start', () => p.evaluate(() => !!window.__mb)); await p.setInputFiles('#p-file', pdf); await until('pdf', () => p.evaluate(() => document.getElementById('p-count').textContent === '1 / 1')); await p.close();
  });
  await check('extension: turns off and releases the camera', async () => { await opts.evaluate(() => chrome.runtime.sendMessage({ to: 'bg', do: 'toggle' })); await until('off', async () => (await state()) === 'off'); assert.equal(await sw.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length), 0); await until('overlay gone', async () => !(await page.locator('mouse-bender').count())); assert.deepEqual(errors, []); });
  await ctx.close(); test.close();
}
rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} of ${ran} failed` : `\nAll ${ran} browser checks passed`); process.exit(failed ? 1 : 0);
