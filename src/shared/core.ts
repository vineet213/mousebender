/** Typed wrapper around the Rust core. The only file that touches raw WASM memory. */
import { POSES, type Hand, type Pose, type XY } from './types';

interface Exports {
  memory: WebAssembly.Memory;
  raw_ptr(): number; out_ptr(): number; path_ptr(): number; result_ptr(): number; particles_ptr(): number;
  hand_update(slot: number, dt: number): void; hand_reset(slot: number): void;
  book_clear(): void; book_add(cls: number, n: number): number; book_find(n: number): void;
  particles_burst(n: number, x: number, y: number, vx: number, vy: number, speed: number, hue: number, ttl: number): void;
  particles_form(n: number, len: number, fx: number, fy: number, hue: number, ttl: number): void;
  particles_loosen(): void;
  particles_morph(len: number, hue: number, ttl: number): number;
  particles_force(i: number, x: number, y: number, r: number, pull: number, spin: number): void;
  particles_calm(): void; particles_clear(): void; particles_step(dt: number, gravity: number): number;
}
export const MAX_PATH = 1024, MAX_CLOUD = 4096;
export const STRIDE = 6;
export interface Found { cls: number; score: number; margin: number }

export class Core {
  private constructor(private x: Exports) {}
  static async load(bytes: BufferSource): Promise<Core> {
    const { instance } = await WebAssembly.instantiate(bytes, {});
    return new Core(instance.exports as unknown as Exports);
  }
  // Memory can grow and detach old views, so views are made fresh on every use.
  private f32(ptr: number, n: number) { return new Float32Array(this.x.memory.buffer, ptr, n); }

  hand(slot: number, lm: ArrayLike<number>, aspect: number, dt: number): Hand {
    const raw = this.f32(this.x.raw_ptr(), 63);
    for (let i = 0; i < 21; i++) {
      raw[i * 3] = lm[i * 3]! * aspect;
      raw[i * 3 + 1] = lm[i * 3 + 1]!;
      raw[i * 3 + 2] = lm[i * 3 + 2]! * aspect;
    }
    this.x.hand_update(slot, dt);
    const o = this.f32(this.x.out_ptr(), 54);
    const at = (i: number): XY => ({ x: o[i]! / aspect, y: o[i + 1]! });
    return {
      slot, pts: Array.from({ length: 21 }, (_, i) => at(i * 2)),
      pose: POSES[o[42]!] as Pose ?? 'none', pinching: o[43]! > 0, pinch: o[44]!, scale: o[45]!,
      cursor: at(46), velocity: at(48), palm: at(50), index: at(52),
    };
  }
  resetHand(slot: number) { this.x.hand_reset(slot); }

  private setPath(p: readonly XY[], max = MAX_PATH) {
    // Long strokes are thinned evenly, never cut off.
    const n = Math.min(p.length, max), v = this.f32(this.x.path_ptr(), n * 2);
    for (let i = 0; i < n; i++) {
      const q = p[n < 2 ? 0 : Math.round((i * (p.length - 1)) / (n - 1))]!;
      v[i * 2] = q.x; v[i * 2 + 1] = q.y;
    }
    return n;
  }
  clearBook() { this.x.book_clear(); }
  teach(cls: number, path: readonly XY[]) { return this.x.book_add(cls, this.setPath(path)) === 1; }
  find(path: readonly XY[]): Found {
    this.x.book_find(this.setPath(path));
    const r = this.f32(this.x.result_ptr(), 3);
    return { cls: r[0]!, score: r[1]!, margin: r[2]! };
  }

  burst(n: number, p: XY, v: XY, speed: number, hue: number, ttl: number) { this.x.particles_burst(n, p.x, p.y, v.x, v.y, speed, hue, ttl); }
  form(n: number, path: readonly XY[], from: XY, hue: number, ttl: number) { this.x.particles_form(n, this.setPath(path), from.x, from.y, hue, ttl); }
  /** Particles holding a shape stream to fill a cloud of points instead. */
  morph(points: readonly XY[], hue: number, ttl: number) { return this.x.particles_morph(this.setPath(points, MAX_CLOUD), hue, ttl); }
  loosen() { this.x.particles_loosen(); }
  force(i: number, p: XY, radius: number, pull: number, spin: number) { this.x.particles_force(i, p.x, p.y, radius, pull, spin); }
  calm() { this.x.particles_calm(); }
  clearParticles() { this.x.particles_clear(); }
  /** Advances the field. The returned view is only valid until the next call into the core. */
  step(dt: number, gravity: number): Float32Array {
    const n = this.x.particles_step(dt, gravity);
    return this.f32(this.x.particles_ptr(), n * STRIDE);
  }
}
