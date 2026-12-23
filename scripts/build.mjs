// Bundles the web app and the extension into dist/.
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const MP = 'vendor/mediapipe';
/**
 * MediaPipe 1.x reports usage to a Google logging server. Mousebender promises that nothing
 * leaves the device, so the sender is removed here. If a future version changes shape, the
 * build stops instead of quietly shipping it. The page's security policy blocks it as well.
 */
export function removeTelemetry(code) {
  const swap = (what, pattern, to) => {
    const hits = [...code.matchAll(pattern)];
    if (hits.length !== 1) throw new Error(`MediaPipe changed: expected one ${what}, found ${hits.length}. Review the new version before shipping it.`);
    code = code.replace(pattern, to);
  };
  swap('log address', /https:\/\/odml\.pa\.googleapis\.com\/v1\/log/g, '');
  swap('sender', /async send\((\w),(\w),(\w)\)\{/g, 'async send($1,$2,$3){return;');
  swap('log timer', /this\.h=setInterval\(\(\)=>\{this\.flush\(\)\},6e4\)/g, 'this.h=void 0');
  swap('log queue', /\.error\|\|\w\.\w\.push\(e\)\}/g, '.error}');
  // type.googleapis.com/... is a protobuf type name, not an address that gets contacted.
  if (/googleapis|google-analytics|sendBeacon/.test(code.replaceAll('type.googleapis.com/', ''))) throw new Error('MediaPipe still contains a remote endpoint');
  return code;
}
const telemetry = {
  name: 'no-telemetry',
  setup(b) {
    b.onLoad({ filter: /vision_bundle\.mjs$/ }, a => ({ contents: removeTelemetry(readFileSync(a.path, 'utf8')), loader: 'js' }));
  },
};
const base = { bundle: true, minify: true, format: 'iife', target: ['chrome116', 'firefox115', 'safari17'], legalComments: 'none', plugins: [telemetry], logLevel: 'warning', loader: { '.glsl': 'text' } };

function shared(out) {
  mkdirSync(`${out}/engine`, { recursive: true });
  for (const f of ['hand_landmarker.task', 'vision_wasm_internal.js', 'vision_wasm_internal.wasm']) cpSync(`${MP}/${f}`, `${out}/engine/${f}`);
  cpSync('static/core.wasm', `${out}/engine/core.wasm`);
  mkdirSync(`${out}/fonts`, { recursive: true });
  cpSync('node_modules/@fontsource/dela-gothic-one/files/dela-gothic-one-latin-400-normal.woff2', `${out}/fonts/dela.woff2`);
  cpSync('node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2', `${out}/fonts/instrument.woff2`);
  mkdirSync(`${out}/licenses`, { recursive: true });
  for (const [from, to] of [['LICENSE', 'Mousebender.txt'], ['THIRD_PARTY.md', 'THIRD_PARTY.md'], [`${MP}/LICENSE`, 'Apache-2.0.txt'], [`${MP}/NOTICE`, 'MediaPipe-NOTICE.txt'], ['node_modules/@fontsource/dela-gothic-one/LICENSE', 'Dela-Gothic-One.txt'], ['node_modules/@fontsource-variable/instrument-sans/LICENSE', 'Instrument-Sans.txt']]) cpSync(from, `${out}/licenses/${to}`);
}

function pdfFiles(out) {
  const pdf = 'node_modules/pdfjs-dist';
  mkdirSync(`${out}/pdf`, { recursive: true });
  cpSync(`${pdf}/build/pdf.min.mjs`, `${out}/pdf/pdf.mjs`); cpSync(`${pdf}/build/pdf.worker.min.mjs`, `${out}/pdf/pdf.worker.mjs`);
  for (const [a, b] of [['cmaps', 'cmaps'], ['standard_fonts', 'fonts'], ['wasm', 'wasm']]) cpSync(`${pdf}/${a}`, `${out}/pdf/${b}`, { recursive: true });
}
async function web(out, test) {
  shared(out); cpSync('static/web', out, { recursive: true }); pdfFiles(out);
  await build({ ...base, define: { __TEST__: String(test) }, entryPoints: { app: 'src/web/main.ts', 'engine/tracker.worker': 'src/shared/tracker.worker.ts' }, outdir: out });
}
async function extension(out, test) {
  shared(out); cpSync('static/extension', out, { recursive: true }); cpSync('static/web/style.css', `${out}/base.css`); pdfFiles(out);
  // The whole playground, offline. The extension's own security policy replaces the page's.
  cpSync('static/web/style.css', `${out}/style.css`); cpSync('static/web/icon.svg', `${out}/icon.svg`);
  writeFileSync(`${out}/app.html`, readFileSync('static/web/index.html', 'utf8').replace(/<!-- Nothing on this page[^>]*-->\s*<meta http-equiv[^>]*>\s*/, ''));
  if (test) { // tests can't click the browser's own permission prompt
    const m = JSON.parse(readFileSync(`${out}/manifest.json`, 'utf8')); m.host_permissions = m.optional_host_permissions; delete m.optional_host_permissions; writeFileSync(`${out}/manifest.json`, JSON.stringify(m));
  }
  const parts = ['background', 'offscreen', 'content', 'popup', 'options'];
  await build({ ...base, define: { __TEST__: String(test) }, entryPoints: { app: 'src/web/main.ts', ...Object.fromEntries(parts.map(p => [p, `src/extension/${p}.ts`])), 'engine/tracker.worker': 'src/shared/tracker.worker.ts' }, outdir: out });
}
/** The Windows app lives on its own branch for now. */
const DESKTOP = existsSync('src/desktop');
async function desktop(out, test) {
  shared(out); cpSync('static/desktop', out, { recursive: true }); cpSync('static/web/style.css', `${out}/base.css`);
  await build({ ...base, define: { __TEST__: String(test) }, entryPoints: { panel: 'src/desktop/panel.ts', overlay: 'src/desktop/overlay.ts', 'engine/tracker.worker': 'src/shared/tracker.worker.ts' }, outdir: out });
}
if (process.argv[1]?.endsWith('build.mjs')) {
  rmSync('dist', { recursive: true, force: true });
  await web('dist/web', false); await extension('dist/extension', false); if (DESKTOP) await desktop('dist/desktop', process.argv.includes('--desktop-test'));
  // Pure logic for the unit tests, and builds with test hooks for the browser tests. Never shipped.
  await build({ ...base, minify: false, format: 'esm', entryPoints: ['src/shared/spells.ts', 'src/shared/gestures.ts', 'src/shared/core.ts', 'src/shared/sketch.ts', 'src/web/coach.ts', 'src/shared/wake.ts', ...(DESKTOP ? ['src/desktop/mouse.ts', 'src/desktop/commands.ts'] : [])], outdir: 'dist/test', outbase: undefined, entryNames: '[name]' });
  if (process.argv.includes('--test')) { await web('dist/test/web', true); await extension('dist/test/extension', true); }
  console.log('Built dist/');
}
