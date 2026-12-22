/** Every sound is made on the spot with Web Audio, so there are no files to download. */
const SCALE = [0, 3, 5, 7, 10, 12, 15];
const hz = (semi: number) => 220 * 2 ** (semi / 12);

export class Sound {
  on = true;
  private c: AudioContext | null = null; private out!: GainNode; private echo!: ConvolverNode;
  private hum: { o: OscillatorNode; g: GainNode; f: BiquadFilterNode } | null = null;
  private place: { stop(): void } | null = null;

  /** Browsers only allow sound after a click, tap or key. */
  wake() {
    if (this.c) { if (this.c.state === 'suspended') void this.c.resume(); return; }
    try {
      const c = this.c = new AudioContext(), limit = c.createDynamicsCompressor();
      this.out = c.createGain(); this.out.gain.value = this.on ? 0.5 : 0; this.out.connect(limit).connect(c.destination);
      const len = c.sampleRate * 1.8, b = c.createBuffer(2, len, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3.2; }
      this.echo = c.createConvolver(); this.echo.buffer = b; const wet = c.createGain(); wet.gain.value = 0.32; this.echo.connect(wet).connect(this.out);
    } catch { this.c = null; }
  }
  set(on: boolean) { this.on = on; if (this.c) this.out.gain.setTargetAtTime(on ? 0.5 : 0, this.c.currentTime, 0.03); }

  private note(f: number, at: number, len: number, vol: number, type: OscillatorType = 'sine', slide = 1) {
    const c = this.c; if (!c) return;
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide !== 1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), t + len);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(1e-4, t + len);
    o.connect(g); g.connect(this.out); g.connect(this.echo); o.start(t); o.stop(t + len + 0.05);
  }
  private rush(from: number, to: number, len: number, vol: number, q = 1) {
    const c = this.c; if (!c) return;
    const n = Math.ceil(c.sampleRate * len), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime; s.buffer = b; f.type = 'bandpass'; f.Q.value = q;
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + len); g.gain.setValueAtTime(1e-4, t); g.gain.exponentialRampToValueAtTime(vol, t + len * 0.25); g.gain.exponentialRampToValueAtTime(1e-4, t + len);
    s.connect(f).connect(g); g.connect(this.out); g.connect(this.echo); s.start();
  }

  /** A soft tone that follows the hand while drawing. */
  draw(speed: number | null) {
    const c = this.c; if (!c) return;
    if (speed === null) { const h = this.hum; if (h) { h.g.gain.setTargetAtTime(0, c.currentTime, 0.05); h.o.stop(c.currentTime + 0.4); this.hum = null; } return; }
    if (!this.hum) { const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(); o.type = 'triangle'; f.type = 'lowpass'; f.frequency.value = 600; g.gain.value = 0; o.connect(f).connect(g); g.connect(this.out); g.connect(this.echo); o.start(); this.hum = { o, g, f }; }
    const s = Math.min(1, speed / 2200), t = c.currentTime;
    this.hum.o.frequency.setTargetAtTime(hz(SCALE[Math.round(s * 5)]! - 12), t, 0.06); this.hum.f.frequency.setTargetAtTime(400 + s * 2200, t, 0.05); this.hum.g.gain.setTargetAtTime(0.03 + s * 0.09, t, 0.05);
  }
  cast(hue: number) { const r = Math.floor(hue * 5); [0, 2, 4, 6].forEach((k, i) => this.note(hz(SCALE[(r + k) % 7]! + (k > 3 ? 12 : 0)), i * 0.045, 1.1 - i * 0.12, 0.17, i ? 'sine' : 'triangle')); this.rush(500, 5200, 0.42, 0.10); this.note(82, 0, 0.35, 0.4, 'sine', 0.5); }
  miss() { this.note(196, 0, 0.22, 0.13, 'triangle', 0.72); this.note(147, 0.09, 0.28, 0.12, 'triangle', 0.72); }
  tick() { this.note(1250, 0, 0.05, 0.05); }
  good(streak: number) { this.note(hz(12 + SCALE[streak % 7]!), 0, 0.3, 0.13); }
  over() { [7, 3, 0, -5].forEach((s, i) => this.note(hz(s), i * 0.14, 0.6, 0.15, 'triangle')); }
  pull() { this.note(150, 0, 0.9, 0.35, 'sine', 0.35); this.rush(2600, 180, 0.8, 0.16, 2); }
  push() { this.note(70, 0, 0.7, 0.55, 'sine', 0.5); this.rush(140, 4200, 0.6, 0.24, 0.8); }
  collapse() { this.note(38, 0, 2.6, 0.75, 'sine', 0.7); this.note(57, 0, 2.2, 0.3, 'sawtooth', 0.4); this.rush(90, 7000, 1.9, 0.38, 0.6); }
  thunder() { this.rush(4200, 60, 1.6, 0.5, 0.4); [0, 7, 12].forEach(s => this.note(hz(s - 24), 0.02, 1.7, 0.16, 'sawtooth')); }
  /** The hush of the hidden place. */
  hush(on: boolean) {
    const c = this.c; if (!c) return;
    this.place?.stop(); this.place = null; if (!on) return;
    this.note(34, 0, 3.5, 0.8, 'sine', 1.02); this.rush(8000, 70, 2.4, 0.26, 0.7);
    const g = c.createGain(); g.gain.setValueAtTime(0, c.currentTime); g.gain.linearRampToValueAtTime(0.085, c.currentTime + 4); g.connect(this.out); g.connect(this.echo);
    const os = [55, 82.5, 110.4, 165.3].map((f, i) => { const o = c.createOscillator(); o.type = i % 2 ? 'sine' : 'triangle'; o.frequency.value = f; o.detune.value = i * 4; o.connect(g); o.start(); return o; });
    this.place = { stop() { g.gain.setTargetAtTime(0, c.currentTime, 0.35); os.forEach(o => o.stop(c.currentTime + 2)); } };
  }
}
