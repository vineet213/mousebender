// Runs the real app on a real Windows desktop. Photos of a hand go in through a fake webcam, and
// the real Windows pointer has to move. Needs the --desktop-test build.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');

// The same path as in windows-conf.mjs.
const clip = 'C:/mb/hand.y4m'; mkdirSync('C:/mb', { recursive: true });
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=0xcfc4b4:s=640x480:r=20:d=8', '-loop', '1', '-t', '8', '-i', 'test/fixtures/point.jpg', '-filter_complex', "[0][1]overlay=x='140+110*cos(t*1.57)':y='20+60*sin(t*1.57)',format=yuv420p", '-t', '8', clip]);
const ps = c => execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; ${c}`], { encoding: 'utf8' }).trim();
const cursor = () => ps('$p=[System.Windows.Forms.Cursor]::Position; "$($p.X),$($p.Y)"').split(',').map(Number);
const person = (x, y) => ps(`[System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${x},${y})`);
let shots = 0; const shot = name => { try { ps(`$b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.X,$b.Y,0,0,$i.Size); $i.Save('${resolve(`shot-${++shots}-${name}.png`)}')`); } catch (e) { console.log('no screenshot:', e.message.slice(0, 80)); } };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, f, ms = 30_000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await f(); if (v) return v; await wait(150); } throw new Error(`Timed out waiting for ${what} (last: ${JSON.stringify(v)})`); };

const exe = readdirSync('desktop/target/release').find(f => /^mousebender.*\.exe$/i.test(f));
const app = spawn(join('desktop/target/release', exe), { stdio: 'inherit' }); app.on('exit', c => console.log(`The app exited with code ${c}`)); app.on('error', e => console.log(`The app could not start: ${e.message}`));
let failed = 0; const check = async (name, f) => { try { await f(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${String(e.message).split('\n').slice(0, 5).join('\n     ')}`); shot('failed'); } };
try {
  let why = ''; const browser = await until('the app', () => chromium.connectOverCDP('http://127.0.0.1:9222').catch(e => { why = e.message; return null; }), 60_000).catch(e => {
    shot('no-window'); console.log(why.slice(0, 600)); console.log(ps("Get-CimInstance Win32_Process | Where-Object Name -match 'mousebender|webview2' | Select-Object -First 4 | ForEach-Object { $_.Name + ' ' + $_.CommandLine }").slice(0, 3000)); throw e; });
  const find = n => browser.contexts().flatMap(c => c.pages()).find(p => new URL(p.url()).pathname.replace(/^\/$/, '/index.html') === n);
  const panel = await until('the panel', () => find('/index.html')), overlay = await until('the overlay', () => find('/overlay.html'));
  panel.on('pageerror', e => console.log('panel:', e.message)); overlay.on('pageerror', e => console.log('overlay:', e.message));
  const text = () => panel.textContent('#state'), size = () => overlay.evaluate(() => [innerWidth, innerHeight]);
  await panel.waitForSelector('.spells li'); shot('panel');

  await check('off means off', async () => { assert.match(await text(), /^Off/); assert.deepEqual(await overlay.evaluate(() => __mb.tracker()), null); assert.ok((await size())[0] < 200, 'the overlay takes no space'); const a = cursor(); await overlay.evaluate(() => __mb.act({ k: 'move', dx: 0.2, dy: 0 })); assert.deepEqual(cursor(), a); });
  await check('the panel may not touch the mouse', async () => { const r = await panel.evaluate(() => window.__TAURI_INTERNALS__.invoke('act', { command: { k: 'click' } }).then(() => 'allowed', e => String(e))); assert.match(r, /not allowed/i); });
  await check('it turns on, and a real hand moves the real pointer', async () => {
    await panel.uncheck('#wake'); person(500, 400); await panel.click('#power'); await until('on', async () => /^On, in Mouse/.test(await text()), 90_000); assert.ok((await size())[0] > 600); const seen = new Set(); await until('the pointer to travel', () => { seen.add(cursor().join()); return seen.size > 5; }, 60_000); shot('on');
  });
  // From here the frames are made up, so the outcome is exact. The camera keeps running but is ignored.
  const hush = () => overlay.evaluate(() => { const t = __mb.tracker(); if (t) t.o.onFrame = () => {}; }); await hush(); await wait(400);
  const feed = list => overlay.evaluate(async list => { window.T ??= 1e7; for (const o of list) { const p = { x: o.x ?? .5, y: o.y ?? .5 }; __mb.frame({ t: (T += 33), aspect: 4 / 3, hands: [{ slot: 0, pts: [], pose: 'none', pinching: false, pinch: 0, scale: .2, velocity: { x: 0, y: 0 }, cursor: p, index: p, palm: p, ...o }] }); await new Promise(r => setTimeout(r, 20)); } }, list);
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)), release = many(8, () => ({ pose: 'open' }));
  await panel.evaluate(() => { window.got = []; for (const t of ['pointerdown', 'pointerup', 'click', 'contextmenu', 'wheel']) addEventListener(t, e => { if (e.isTrusted) got.push(t); e.preventDefault(); }, { capture: true, passive: false }); });
  const got = async () => { await wait(300); return panel.evaluate(() => got.splice(0)); };
  const aim = async () => { const [x, y] = await panel.evaluate(() => { scrollTo(0, 0); const r = document.querySelector('.lead h1').getBoundingClientRect(); return [(screenX + (outerWidth - innerWidth) / 2 + r.x + 60) * devicePixelRatio, (screenY + outerHeight - innerHeight + r.y + 40) * devicePixelRatio]; }); person(Math.round(x), Math.round(y)); await wait(1500); await got(); };

  await check('a pinch is a real click', async () => { await aim(); await feed([...many(5, () => ({ pinching: true })), ...release]); const g = await got(); assert.deepEqual(g, ['pointerdown', 'pointerup', 'click']); });
  await check('pinch and hold is a right-click', async () => { await aim(); await feed([...many(32, () => ({ pinching: true })), ...release]); assert.ok((await got()).includes('contextmenu')); });
  await check('a fist scrolls', async () => { await aim(); await feed(many(20, i => ({ pose: 'fist', y: .4 + i * .01 }))); assert.ok((await got()).includes('wheel')); });
  await check('pointing moves it, and your real mouse takes over at once', async () => { await aim(); const a = cursor(); await feed(many(15, i => ({ pose: 'point', x: .6 - i * .008 }))); const b = cursor(); assert.ok(b[0] > a[0] + 20, `${a} ${b}`); person(300, 300); await feed(many(10, i => ({ pose: 'point', x: .6 - i * .01 }))); assert.deepEqual(cursor(), [300, 300]); });
  await check('a drag is let go if the overlay goes quiet', async () => { await aim(); await overlay.evaluate(() => __mb.act({ k: 'down' })); assert.deepEqual(await got(), ['pointerdown']); await wait(1600); assert.ok((await got()).includes('pointerup')); });
  await check('thumbs up switches to Magic', async () => { await feed(many(30, () => ({ pose: 'thumb' }))); await until('Magic', async () => /Magic/.test(await text())); await feed(many(60, i => ({ pinching: true, x: .55 - i * .003, y: .4 + .05 * Math.sin(i / 6) }))); shot('magic'); assert.ok(await overlay.evaluate(() => { const c = document.getElementById('trail'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return true; return false; })); await feed(release); });
  await check('asleep, a pinch does nothing until an open palm is shown', async () => {
    await feed(many(30, () => ({ pose: 'thumb' }))); await until('Mouse', async () => /Mouse/.test(await text())); await panel.evaluate(() => { const w = document.getElementById('wake'); w.checked = true; w.dispatchEvent(new Event('change')); }); /* this test blocks ordinary clicks on the panel */ await wait(300); await aim();
    await feed([...many(5, () => ({ pinching: true })), ...release.map(() => ({ pose: 'fist' }))]); assert.deepEqual(await got(), []);
    await feed([...many(12, () => ({ pose: 'open' })), ...many(5, () => ({ pinching: true })), ...release]); assert.ok((await got()).includes('click'));
  });
  await check('turning off stops the camera', async () => { await panel.click('#power'); await until('off', async () => /^Off/.test(await text())); await until('camera released', () => overlay.evaluate(() => __mb.tracker() === null)); assert.ok((await size())[0] < 200); shot('off'); });
  await browser.close();
} finally { app.kill(); }
console.log(failed ? `\n${failed} failed` : '\nAll Windows checks passed'); process.exit(failed ? 1 : 0);
