/** Finds hands in camera frames, off the main thread. Runs on this device only. */
import { FilesetResolver, HandLandmarker } from '../../vendor/mediapipe/vision_bundle.mjs';
import type { RawFrame } from './types';

declare const self: Window & { postMessage(m: unknown): void };
let finder: HandLandmarker | null = null;
let last = 0;

let make: (d: 'GPU' | 'CPU') => Promise<HandLandmarker>;
let delegate: 'GPU' | 'CPU' = 'GPU';
let slow = 0, seen = 0, switching = false;

/** A graphics card that is really the processor in disguise is far slower than using the processor directly. */
function realGpu(): boolean {
  try {
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
    if (!gl) return false;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return !/swiftshader|llvmpipe|softpipe|basic render|software/i.test(name);
  } catch { return false; }
}

async function start(base: string, model: ArrayBuffer) {
  const files = await FilesetResolver.forVisionTasks(base);
  make = d => HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: new Uint8Array(model.slice(0)), delegate: d },
    runningMode: 'VIDEO', numHands: 2,
    minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.55,
  });
  delegate = realGpu() ? 'GPU' : 'CPU';
  try { finder = await make(delegate); } catch (e) { if (delegate === 'CPU') throw e; delegate = 'CPU'; finder = await make('CPU'); }
  self.postMessage({ type: 'ready', delegate });
}

/** Falls back to the processor if the graphics path keeps failing or crawling. */
async function watch(ms: number, failed: boolean) {
  if (delegate === 'CPU' || switching || (++seen < 4 && !failed)) return; // the first frames include warm-up
  slow = failed || ms > 130 ? slow + 1 : Math.max(0, slow - 1);
  if (slow < 6) return;
  switching = true;
  try { const next = await make('CPU'); finder?.close(); finder = next; delegate = 'CPU'; self.postMessage({ type: 'ready', delegate }); }
  catch { slow = -1e9; /* keep what we have */ } finally { switching = false; }
}

self.onmessage = async ({ data }: MessageEvent) => {
  if (data.type === 'start') {
    try { await start(data.base, data.model); }
    catch (e) { self.postMessage({ type: 'error', message: String((e as Error)?.message ?? e).slice(0, 300) }); }
    return;
  }
  if (data.type !== 'frame') return;
  const image = data.image as ImageBitmap | VideoFrame;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = image instanceof ImageBitmap ? image : await createImageBitmap(image);
    if (!finder) return void self.postMessage({ type: 'frame', frame: null });
    const begin = performance.now();
    last = Math.max(last + 1, Math.round(data.t)); // timestamps must always rise
    const r = finder.detectForVideo(bitmap, last);
    const hands = r.landmarks.map((lm, i) => ({
      side: r.handedness[i]?.[0]?.categoryName ?? '?',
      lm: lm.flatMap(p => [p.x, p.y, p.z]),
    }));
    const frame: RawFrame = { t: data.t, aspect: bitmap.width / bitmap.height, hands, ms: performance.now() - begin };
    await watch(frame.ms, false);
    self.postMessage({ type: 'frame', frame });
  } catch (e) {
    await watch(0, true);
    self.postMessage({ type: 'frame', frame: null, message: String(e).slice(0, 300) });
  } finally { bitmap?.close(); if (image !== bitmap) image.close(); }
};
