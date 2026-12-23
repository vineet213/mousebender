// Zips the shipped extension for a release. Run after `npm run build`.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, cpSync, rmSync } from 'node:fs';
if (!existsSync('dist/extension/manifest.json')) throw new Error('Run npm run build first');
rmSync('dist/release', { recursive: true, force: true }); mkdirSync('dist/release');
cpSync('dist/extension', 'dist/release/mousebender-extension', { recursive: true });
if (process.platform === 'win32') execFileSync('powershell', ['-NoProfile', '-Command', 'Compress-Archive -Path dist/release/mousebender-extension -DestinationPath dist/release/mousebender-extension.zip'], { stdio: 'inherit' });
else execFileSync('zip', ['-qr', 'mousebender-extension.zip', 'mousebender-extension'], { cwd: 'dist/release', stdio: 'inherit' });
console.log('dist/release/mousebender-extension.zip');
