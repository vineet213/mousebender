// Test builds only: lets the test look inside the app and use a recorded hand as the webcam.
import { readFileSync, writeFileSync } from 'node:fs';
const { app: { windows } } = JSON.parse(readFileSync('tauri.conf.json', 'utf8'));
// The first flag is what Tauri passes by default; setting any replaces it.
const additionalBrowserArgs = '--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port=9222 --use-fake-device-for-media-stream --use-file-for-fake-video-capture=C:/mb/hand.y4m';
writeFileSync('test.conf.json', JSON.stringify({ app: { windows: windows.map(w => ({ ...w, additionalBrowserArgs })) } }));
