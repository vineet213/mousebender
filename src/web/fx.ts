/** Real-time ink: a small fluid simulation, particles, light trails and shockwaves in WebGL2. */
import type { Core } from '../shared/core';
import { STRIDE } from '../shared/core';
import type { XY } from '../shared/types';
import { ink, type RGB } from './palette';
import * as G from './shaders';

type Uniforms = Record<string, WebGLUniformLocation | null>;
interface Program { p: WebGLProgram; u: Uniforms }
interface Target { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }
interface Pair { a: Target; b: Target }
export interface Lens { at: XY; size: number; power: number }

const LINE_FLOATS = 9, MAX_LINES = 6000;

export class FX {
  /** 1 is full quality; drops by itself on slow machines. */
  quality = 1;
  /** 0..1, how far the hidden place has opened, and from where. */
  deep = 0; heart: XY = { x: 0.5, y: 0.5 };
  /** How much of the liquid headline shows, 0..1. */
  words = 0; private wordsTex: WebGLTexture;
  flash = 0; gravity = 0; calm: boolean; timeScale = 1;
  lenses: (Lens | null)[] = [null, null, null];
  w = 1; h = 1;
  private gl: WebGL2RenderingContext;
  private prog: Record<string, Program> = {};
  private vel!: Pair; private dye!: Pair; private prs!: Pair; private crl!: Target; private dvg!: Target; private blooms: Target[] = [];
  private quad: WebGLVertexArrayObject; private dots: WebGLVertexArrayObject; private lineVao: WebGLVertexArrayObject;
  private dotBuf: WebGLBuffer; private lineBuf: WebGLBuffer;
  private lines = new Float32Array(MAX_LINES * LINE_FLOATS); private nlines = 0;
  private shocks: { at: XY; r: number; k: number }[] = [];
  private dpr = 1; private time = 0; private slow = 0; private frames = 0;
  lost = false;

  constructor(readonly canvas: HTMLCanvasElement, private core: Core) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl || !gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('webgl');
    this.gl = gl;
    this.calm = false;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    const make = (n: string, f: string, v = G.QUAD) => (this.prog[n] = this.link(v, f));
    make('splat', G.SPLAT); make('advect', G.ADVECT); make('curl', G.CURL); make('vortex', G.VORTEX); make('diverge', G.DIVERGE);
    make('pressure', G.PRESSURE); make('project', G.PROJECT); make('copy', G.COPY); make('blur', G.BLUR); make('scene', G.SCENE);
    make('dots', G.DOTS_F, G.DOTS_V); make('line', G.LINE_F, G.LINE_V);
    const buf = (data: BufferSource | number) => { const b = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data as BufferSource, gl.DYNAMIC_DRAW); return b; };
    const corners = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    this.quad = gl.createVertexArray()!; gl.bindVertexArray(this.quad); const qb = buf(corners);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.dots = gl.createVertexArray()!; gl.bindVertexArray(this.dots); this.dotBuf = buf(24_000 * STRIDE * 4);
    [2, 1, 1, 1, 1].reduce((off, n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, off * 4); return off + n; }, 0);
    this.lineVao = gl.createVertexArray()!; gl.bindVertexArray(this.lineVao); gl.bindBuffer(gl.ARRAY_BUFFER, qb);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.lineBuf = buf(this.lines.byteLength);
    [4, 4, 1].reduce((off, n, i) => { gl.enableVertexAttribArray(i + 1); gl.vertexAttribPointer(i + 1, n, gl.FLOAT, false, LINE_FLOATS * 4, off * 4); gl.vertexAttribDivisor(i + 1, 1); return off + n; }, 0);
    gl.bindVertexArray(null);
    this.wordsTex = gl.createTexture()!; this.setWords(null);
    this.resize();
  }

  private link(vs: string, fs: string): Program {
    const gl = this.gl, p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`shader: ${gl.getShaderInfoLog(s)}`);
      gl.attachShader(p, s);
    }
    if (vs === G.QUAD) gl.bindAttribLocation(p, 0, 'p');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`link: ${gl.getProgramInfoLog(p)}`);
    const u: Uniforms = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i)!.name.replace('[0]', ''); u[n] = gl.getUniformLocation(p, n); }
    return { p, u };
  }
  private target(w: number, h: number, linear = true): Target {
    const gl = this.gl, tex = gl.createTexture()!, fbo = gl.createFramebuffer()!, f = linear ? gl.LINEAR : gl.NEAREST;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo, w, h };
  }
  /** A white-on-black picture of the headline, the size of the screen, or null for none. */
  setWords(c: HTMLCanvasElement | null) {
    const gl = this.gl; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.wordsTex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    if (c) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, c); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  private free(...ts: (Target | undefined)[]) { for (const t of ts) if (t) { this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fbo); } }

  resize() {
    const w = Math.max(1, this.canvas.clientWidth), h = Math.max(1, this.canvas.clientHeight);
    const dpr = Math.min(devicePixelRatio || 1, 2) * (this.quality < 0.5 ? 0.6 : this.quality < 0.8 ? 0.8 : 1);
    if (w === this.w && h === this.h && dpr === this.dpr && this.vel) return;
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    const fit = (short: number) => (w > h ? [Math.round((short * w) / h), short] : [short, Math.round((short * h) / w)]) as [number, number];
    const old = this.dye;
    this.free(this.vel?.a, this.vel?.b, this.prs?.a, this.prs?.b, this.crl, this.dvg, ...this.blooms);
    const s = fit(this.quality < 0.5 ? 96 : 144), d = fit(this.quality < 0.5 ? 380 : this.quality < 0.8 ? 560 : 820);
    this.vel = { a: this.target(...s), b: this.target(...s) }; this.prs = { a: this.target(...s), b: this.target(...s) };
    this.crl = this.target(...s); this.dvg = this.target(...s);
    this.dye = { a: this.target(...d), b: this.target(...d) };
    if (old) { this.run('copy', this.dye.a, u => { this.bind(0, old.a, u.t); this.gl.uniform1f(u.k!, 1); }); this.free(old.a, old.b); }
    this.blooms = [2, 4, 8, 16].map(k => this.target(Math.max(2, Math.round(d[0] / k)), Math.max(2, Math.round(d[1] / k))));
  }

  private bind(unit: number, t: Target, loc: WebGLUniformLocation | null | undefined) {
    const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.uniform1i(loc!, unit);
  }
  private run(name: string, out: Target | null, set: (u: Uniforms) => void) {
    const gl = this.gl, { p, u } = this.prog[name]!;
    gl.useProgram(p); set(u); gl.bindVertexArray(this.quad);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out?.fbo ?? null);
    gl.viewport(0, 0, out?.w ?? this.canvas.width, out?.h ?? this.canvas.height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // Everything below takes CSS pixels.
  /** Pour ink and push the water. */
  splat(at: XY, v: XY, color: RGB, amount = 1, radius = 1) {
    const gl = this.gl, x = at.x / this.w, y = 1 - at.y / this.h, asp = this.w / this.h;
    const pour = (t: Pair, c: RGB, r: number, cap: number) => {
      this.run('splat', t.b, u => { this.bind(0, t.a, u.t); gl.uniform1f(u.aspect!, asp); gl.uniform2f(u.at!, x, y); gl.uniform1f(u.r!, r); gl.uniform1f(u.cap!, cap); gl.uniform3f(u.c!, ...c); });
      [t.a, t.b] = [t.b, t.a];
    };
    const m = this.calm ? 0.4 : 1;
    pour(this.vel, [v.x * m, -v.y * m, 0], 0.0011 * radius, 0);
    // Pale inks carry more light, so they are poured thinner.
    const k = amount * (1.15 - 0.62 * Math.min(...color));
    if (amount > 0) pour(this.dye, [color[0] * k, color[1] * k, color[2] * k], 0.00042 * radius, 0.62);
  }
  shock(at: XY, power = 1) {
    if (this.calm) return;
    this.shocks.push({ at, r: 0.01, k: power }); if (this.shocks.length > 4) this.shocks.shift();
  }
  line(a: XY, b: XY, width: number, c: RGB, alpha = 1) {
    if (this.nlines >= MAX_LINES) return;
    this.lines.set([a.x, a.y, b.x, b.y, c[0], c[1], c[2], alpha, width], this.nlines++ * LINE_FLOATS);
  }
  /** A light trail through points, thick at the head, with rounded curves. */
  trail(p: readonly XY[], width: number, hue: number, alpha = 1, taper = true) {
    const n = p.length; if (n < 2) return;
    const from = Math.max(0, n - 700); let thick = 1;
    for (let i = from; i < n - 1; i++) {
      const a = p[Math.max(0, i - 1)]!, b = p[i]!, c = p[i + 1]!, d = p[Math.min(n - 1, i + 2)]!, len = Math.hypot(c.x - b.x, c.y - b.y), steps = Math.min(6, Math.max(1, Math.round(len / 9)));
      let prev = b; const f = i / n, col = ink(hue + f * 0.1), slow = taper ? 1.55 - Math.min(1, len / 30) : 1;
      // Like a loaded brush: heavy when slow, fine when quick, easing between the two.
      thick += (slow - thick) * 0.18; const w = width * thick * (taper ? Math.min(1, 0.25 + i / 9) : 1);
      for (let s = 1; s <= steps; s++) {
        const t = s / steps, t2 = t * t, t3 = t2 * t;
        const q = { x: 0.5 * (2 * b.x + (c.x - a.x) * t + (2 * a.x - 5 * b.x + 4 * c.x - d.x) * t2 + (3 * b.x - a.x - 3 * c.x + d.x) * t3), y: 0.5 * (2 * b.y + (c.y - a.y) * t + (2 * a.y - 5 * b.y + 4 * c.y - d.y) * t2 + (3 * b.y - a.y - 3 * c.y + d.y) * t3) };
        this.line(prev, q, w, col, alpha); prev = q;
      }
    }
  }
  wipe(k = 0) { for (const t of [this.dye]) { this.run('copy', t.b, u => { this.bind(0, t.a, u.t); this.gl.uniform1f(u.k!, k); }); [t.a, t.b] = [t.b, t.a]; } }

  render(dt: number, realDt = dt) {
    if (this.lost) return;
    const gl = this.gl; dt = Math.min(dt, 1 / 30) * this.timeScale; this.time += Math.min(realDt, 0.1);
    this.adapt(realDt);
    gl.disable(gl.BLEND);
    const { vel, prs, dye } = this, px = (u: Uniforms) => gl.uniform2f(u.px!, 1 / this.vel.a.w, 1 / this.vel.a.h);
    this.run('curl', this.crl, u => { this.bind(0, vel.a, u.vel); px(u); });
    this.run('vortex', vel.b, u => { this.bind(0, vel.a, u.vel); this.bind(1, this.crl, u.curl); px(u); gl.uniform1f(u.k!, this.calm ? 4 : 24); gl.uniform1f(u.dt!, dt); }); [vel.a, vel.b] = [vel.b, vel.a];
    this.run('diverge', this.dvg, u => { this.bind(0, vel.a, u.vel); px(u); });
    this.run('copy', prs.b, u => { this.bind(0, prs.a, u.t); gl.uniform1f(u.k!, 0.8); }); [prs.a, prs.b] = [prs.b, prs.a];
    for (let i = 0; i < (this.quality < 0.5 ? 10 : 18); i++) { this.run('pressure', prs.b, u => { this.bind(0, prs.a, u.prs); this.bind(1, this.dvg, u.dvg); px(u); }); [prs.a, prs.b] = [prs.b, prs.a]; }
    this.run('project', vel.b, u => { this.bind(0, prs.a, u.prs); this.bind(1, vel.a, u.vel); px(u); }); [vel.a, vel.b] = [vel.b, vel.a];
    this.run('advect', vel.b, u => { this.bind(0, vel.a, u.vel); this.bind(0, vel.a, u.t); px(u); gl.uniform1f(u.dt!, dt); gl.uniform1f(u.fade!, 0.35); }); [vel.a, vel.b] = [vel.b, vel.a];
    this.run('advect', dye.b, u => { this.bind(0, vel.a, u.vel); this.bind(1, dye.a, u.t); px(u); gl.uniform1f(u.dt!, dt); gl.uniform1f(u.fade!, 0.95 + this.deep * 1.1); }); [dye.a, dye.b] = [dye.b, dye.a];

    let src = dye.a;
    this.blooms.forEach((b, i) => { this.run('blur', b, u => { this.bind(0, src, u.t); gl.uniform2f(u.px!, 1 / src.w, 1 / src.h); gl.uniform1f(u.cut!, i ? -1 : 0.25); }); src = b; });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.blooms.length - 2; i >= 0; i--) { const s = this.blooms[i + 1]!; this.run('blur', this.blooms[i]!, u => { this.bind(0, s, u.t); gl.uniform2f(u.px!, 1 / s.w, 1 / s.h); gl.uniform1f(u.cut!, -1); }); }
    gl.disable(gl.BLEND);

    for (const s of this.shocks) { s.r += dt * 1.25; s.k *= Math.exp(-dt * 2.3); }
    this.shocks = this.shocks.filter(s => s.r < 2 && s.k > 0.01);
    this.run('scene', null, u => {
      this.bind(0, dye.a, u.dye); this.bind(1, this.blooms[0]!, u.bloom); this.bind(2, vel.a, u.vel); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.wordsTex); gl.uniform1i(u.words!, 3); gl.uniform1f(u.wordsOn!, this.words);
      gl.uniform2f(u.res!, this.w, this.h); gl.uniform2f(u.px!, 1 / dye.a.w, 1 / dye.a.h); gl.uniform1f(u.time!, this.time % 3600);
      gl.uniform1f(u.deep!, this.deep); gl.uniform2f(u.heart!, this.heart.x, 1 - this.heart.y); gl.uniform1f(u.flash!, this.calm ? 0 : this.flash); gl.uniform1f(u.calm!, this.calm ? 1 : 0);
      const sh = new Float32Array(16), le = new Float32Array(12);
      this.shocks.forEach((s, i) => sh.set([s.at.x / this.w, 1 - s.at.y / this.h, s.r, s.k], i * 4));
      this.lenses.forEach((l, i) => { if (l && l.size > 1) le.set([l.at.x / this.w, 1 - l.at.y / this.h, l.size / this.h, l.power], i * 4); });
      gl.uniform4fv(u.shock!, sh); gl.uniform4fv(u.lens!, le);
    });

    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    const p = this.core.step(dt, this.gravity);
    if (p.length) {
      const g = this.prog.dots!; gl.useProgram(g.p); gl.uniform2f(g.u.res!, this.w, this.h); gl.uniform1f(g.u.dpr!, this.dpr);
      gl.bindVertexArray(this.dots); gl.bindBuffer(gl.ARRAY_BUFFER, this.dotBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, p); gl.drawArrays(gl.POINTS, 0, p.length / STRIDE);
    }
    if (this.nlines) {
      const g = this.prog.line!; gl.useProgram(g.p); gl.uniform2f(g.u.res!, this.w, this.h);
      gl.bindVertexArray(this.lineVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.lines, 0, this.nlines * LINE_FLOATS);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.nlines); this.nlines = 0;
    }
    gl.disable(gl.BLEND); // ink poured before the next frame must not add up twice
    gl.bindVertexArray(null);
  }

  /** Steps quality down if frames stay slow, so a laptop without a real GPU still feels smooth. */
  private adapt(dt: number) {
    if (++this.frames < 40 || dt > 0.4) return;
    this.slow = this.slow * 0.97 + (dt > 1 / 38 ? 1 : 0) * 0.03;
    if (this.slow > 0.72 && this.quality > 0.4) { this.quality = this.quality > 0.8 ? 0.7 : 0.4; this.slow = 0; this.frames = 0; this.resize(); }
  }
}
