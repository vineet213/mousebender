// A tiny local server for dist/web. Listens on this computer only.
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.png': 'image/png' };
export function serve(dir = 'dist/web', port = Number(process.env.PORT) || 47217) {
  const root = resolve(dir);
  const s = createServer((q, r) => {
    try {
      const path = resolve(join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)));
      if (path !== root && !path.startsWith(root + sep)) throw 0;
      const file = statSync(path).isDirectory() ? join(path, 'index.html') : path; statSync(file);
      r.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      createReadStream(file).pipe(r);
    } catch { r.writeHead(404); r.end('Not found'); }
  });
  return new Promise(ok => s.listen(port, '127.0.0.1', () => ok({ port: s.address().port, close: () => s.close() })));
}
if (process.argv[1]?.endsWith('dev.mjs')) { const { port } = await serve(); console.log(`Mousebender is running at http://localhost:${port}`); }
