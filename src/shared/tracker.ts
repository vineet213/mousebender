/** Camera in, smoothed hands out. Keeps only the newest frame so lag never builds up. */
import type { Core } from './core';
import type { Frame, RawFrame } from './types';

export interface TrackerOptions {
  /** Folder holding the worker, model and MediaPipe files, ending in a slash. */
  base: string;
  core: Core;
  onFrame(f: Frame): void;
  onProgress?(share: number): void;
  onError?(message: string): void;
}
export interface Stats { fps: number; ms: number; lag: number; delegate: string }

const IDLE_AFTER = 2500, IDLE_FPS = 6;

export async function fetchBytes(url: string, onProgress?: (bytes: number) => void): Promise<ArrayBuffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${url.split('/').pop()} (${r.status})`);
  if (!r.body || !onProgress) return r.arrayBuffer();
  const reader = r.body.getReader(), parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length; onProgress(got);
  }
  return new Blob(parts as BlobPart[]).arrayBuffer();
}

/**
 * A page's security policy does not reach workers loaded by address, but does reach workers made
 * from a blob. So on the web the worker starts from a one-line blob, and is just as unable to
 * contact other servers as the page. Extensions already apply their policy to workers.
 */
export function privateWorker(url: string, module = false): Worker {
  const type = module ? 'module' : 'classic';
  if (location.protocol === 'chrome-extension:') return new Worker(url, { type });
  const blob = URL.createObjectURL(new Blob([module ? `import ${JSON.stringify(url)};` : `importScripts(${JSON.stringify(url)});`], { type: 'text/javascript' }));
  const w = new Worker(blob, { type }); setTimeout(() => URL.revokeObjectURL(blob), 60_000); return w;
}

export class Tracker {
  readonly stats: Stats = { fps: 0, ms: 0, lag: 0, delegate: '' };
  stream: MediaStream | null = null;
  private worker: Worker | null = null;
  private video: HTMLVideoElement | null = null;
  /** Goes up on every start and stop, so a slow start can tell it has been overtaken. */
  private run = 0; private watchdog = 0;
  private failures = 0; private busy = false; private stopped = false;
  private lastHand = 0; private lastSent = 0; private lastDone = 0;
  private slots: ({ t: number; x: number; y: number } | null)[] = [null, null];
  constructor(private o: TrackerOptions) {}

  async start(): Promise<MediaStream> {
    const run = ++this.run; this.stopped = false;
    // Camera first: the prompt should follow the click directly.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60, min: 15 }, facingMode: 'user' },
    }).catch(e => (e?.name === 'OverconstrainedError' ? navigator.mediaDevices.getUserMedia({ video: true }) : Promise.reject(e)));
    // Turned off, or started again, while the permission prompt was open: this camera must not stay on.
    if (run !== this.run) { stream.getTracks().forEach(t => t.stop()); throw new Error('stopped'); }
    this.stream = stream;
    try {
      const model = await fetchBytes(`${this.o.base}hand_landmarker.task`, n => this.o.onProgress?.(Math.min(0.9, n / 7_819_105)));
      if (run !== this.run) throw new Error('stopped');
      await this.boot(model);
      if (run !== this.run) throw new Error('stopped');
      stream.getVideoTracks()[0]?.addEventListener('ended', () => { if (!this.stopped) this.o.onError?.('The camera was disconnected.'); });
      this.lastHand = performance.now();
      this.pump(stream);
      this.o.onProgress?.(1);
      return stream;
    } catch (e) { if (run !== this.run) { stream.getTracks().forEach(t => t.stop()); throw new Error('stopped'); } this.stop(); throw e; }
  }

  stop() {
    this.stopped = true; this.run++; clearInterval(this.watchdog);
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.worker?.terminate(); this.worker = null;
    if (this.video) { this.video.srcObject = null; this.video = null; }
    this.busy = false; this.failures = 0; this.slots = [null, null];
    this.o.core.resetHand(0); this.o.core.resetHand(1);
  }

  private boot(model: ArrayBuffer) {
    return new Promise<void>((ok, fail) => {
      const w = this.worker = privateWorker(`${this.o.base}tracker.worker.js`);
      const timer = setTimeout(() => fail(new Error('Hand tracking took too long to start.')), 45_000); let ready = false;
      const lost = () => { if (this.worker === w) this.o.onError?.('Hand tracking stopped working. Try starting the camera again.'); };
      w.onerror = e => { clearTimeout(timer); if (ready) lost(); else fail(new Error(e.message || 'Hand tracking could not start.')); };
      w.onmessage = ({ data }) => {
        if (data.type === 'ready') {
          this.stats.delegate = data.delegate; clearTimeout(timer); if (ready) return; ready = true;
          // If a frame never comes back, say so and release the camera instead of watching silently.
          this.watchdog = setInterval(() => { if (this.busy && performance.now() - this.lastSent > 20_000) lost(); }, 4000) as unknown as number;
          ok();
        }
        else if (data.type === 'error') { clearTimeout(timer); fail(new Error(data.message)); }
        else if (data.type === 'frame') { this.busy = false; if (data.frame) { this.failures = 0; this.receive(data.frame); } else if (++this.failures === 45) this.o.onError?.('Hand tracking stopped working. Try starting the camera again.'); }
      };
      w.postMessage({ type: 'start', base: this.o.base.replace(/\/$/, ''), model }, [model]);
    });
  }

  private wants(now: number) {
    if (this.busy || this.stopped || !this.worker) return false;
    return now - this.lastHand < IDLE_AFTER || now - this.lastSent > 1000 / IDLE_FPS;
  }
  private send(image: ImageBitmap | VideoFrame, t: number) {
    if (!this.worker) return image.close();
    this.busy = true; this.lastSent = t;
    this.worker.postMessage({ type: 'frame', image, t }, [image]);
  }

  private pump(stream: MediaStream) {
    const track = stream.getVideoTracks()[0]!;
    // Reading the track as a stream keeps working in hidden pages, where timers are slowed down.
    const Processor = (globalThis as { MediaStreamTrackProcessor?: new (o: object) => { readable: ReadableStream<VideoFrame> } }).MediaStreamTrackProcessor;
    if (Processor) {
      const reader = new Processor({ track, maxBufferSize: 1 }).readable.getReader();
      const loop = async () => {
        for (;;) {
          const { done, value } = await reader.read();
          if (done || !value) return;
          const now = performance.now();
          if (this.stopped) { value.close(); void reader.cancel(); return; }
          if (this.wants(now)) this.send(value, now); else value.close();
        }
      };
      loop().catch(() => { if (!this.stopped) this.o.onError?.('The camera stopped sending video.'); });
      return;
    }
    const v = this.video = document.createElement('video');
    v.muted = true; v.playsInline = true; v.srcObject = stream;
    const tick = async () => {
      if (this.stopped) return;
      const now = performance.now();
      if (this.wants(now) && v.readyState >= 2) {
        this.busy = true;
        try { this.send(await createImageBitmap(v), now); } catch { this.busy = false; }
      }
      next();
    };
    const next = () => ('requestVideoFrameCallback' in v ? v.requestVideoFrameCallback(() => void tick()) : setTimeout(tick, 33));
    v.play().then(next, () => this.o.onError?.('The camera could not start.'));
  }

  private receive(raw: RawFrame) {
    if (this.stopped) return;
    const now = performance.now(), s = this.stats, mix = (a: number, b: number) => (a ? a + (b - a) * 0.1 : b);
    if (this.lastDone) s.fps = mix(s.fps, 1000 / Math.max(1, now - this.lastDone));
    s.ms = mix(s.ms, raw.ms); s.lag = mix(s.lag, now - raw.t); this.lastDone = now;
    if (raw.hands.length) this.lastHand = now;
    this.o.onFrame({ t: raw.t, aspect: raw.aspect, hands: this.assign(raw) });
  }

  /** Keeps each hand in its own slot by position; left/right labels can flicker. */
  private assign(raw: RawFrame) {
    for (let i = 0; i < 2; i++) if (this.slots[i] && raw.t - this.slots[i]!.t > 250) { this.slots[i] = null; this.o.core.resetHand(i); }
    const free = new Set([0, 1]);
    const hands = raw.hands.slice(0, 2).map(h => ({ h, x: h.lm[27]!, y: h.lm[28]! }));
    // Two detections on top of each other are one hand seen twice.
    if (hands.length === 2 && Math.hypot(hands[0]!.x - hands[1]!.x, hands[0]!.y - hands[1]!.y) < 0.06) hands.pop();
    const pairs = hands.flatMap((q, i) => [0, 1].filter(s => this.slots[s]).map(s => ({ i, s, d: Math.hypot(q.x - this.slots[s]!.x, q.y - this.slots[s]!.y) }))).sort((a, b) => a.d - b.d);
    const got = new Map<number, number>();
    for (const p of pairs) if (p.d < 0.35 && !got.has(p.i) && free.has(p.s)) { got.set(p.i, p.s); free.delete(p.s); }
    return hands.map((q, i) => {
      let s = got.get(i);
      if (s === undefined) { s = [...free][0]!; free.delete(s); this.o.core.resetHand(s); this.slots[s] = null; }
      const dt = this.slots[s] ? (raw.t - this.slots[s]!.t) / 1000 : 1 / 30;
      this.slots[s] = { t: raw.t, x: q.x, y: q.y };
      return this.o.core.hand(s, q.h.lm, raw.aspect, dt);
    });
  }
}
