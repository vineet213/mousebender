import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { removeTelemetry } from '../scripts/build.mjs';

const files = ['dist/web', 'dist/extension', 'dist/desktop'].filter(existsSync).flatMap(d => readdirSync(d, { recursive: true }).filter(f => /\.(js|mjs|html|css|json)$/.test(f)).map(f => `${d}/${f}`));
test('shipped code has no logging or tracking endpoints', () => {
  assert.ok(files.length > 0);
  for (const f of files.filter(f => f.endsWith('.js'))) assert.doesNotMatch(readFileSync(f, 'utf8'), /__mb\b/, `${f} contains test hooks`);
  for (const f of files) assert.doesNotMatch(readFileSync(f, 'utf8'), /odml\.pa|(?<!type\.)googleapis\.com|google-analytics|googletagmanager|sendBeacon\(/, f);
});
test('the build stops if MediaPipe changes and the patch no longer fits', () => {
  assert.throws(() => removeTelemetry('fetch("https://play.googleapis.com/log")'), /MediaPipe changed/);
});
