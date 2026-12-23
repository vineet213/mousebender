//! A fixed pool of particles pushed around by forces and drawn as points on the GPU.

pub const MAX: usize = 24_000;
/// x, y, size, heat, alpha, hue
pub const STRIDE: usize = 6;
pub const MAX_FORCES: usize = 8;

/// xorshift32, plenty for sparks. Not for secrets.
pub struct Rng(u32);
impl Rng {
    pub const fn new(seed: u32) -> Self {
        Self(if seed == 0 { 1 } else { seed })
    }
    pub fn unit(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        (self.0 >> 8) as f32 / 16_777_216.0
    }
}

#[derive(Clone, Copy, Default)]
struct P {
    x: f32,
    y: f32,
    vx: f32,
    vy: f32,
    tx: f32,
    ty: f32,
    life: f32,
    ttl: f32,
    size: f32,
    hue: f32,
    homing: f32,
}

/// A radial force. Positive `pull` attracts, negative repels, `spin` swirls.
#[derive(Clone, Copy, Default)]
pub struct Force {
    pub x: f32,
    pub y: f32,
    pub radius: f32,
    pub pull: f32,
    pub spin: f32,
}

pub struct Field {
    p: Vec<P>,
    pub out: Vec<f32>,
    pub forces: [Force; MAX_FORCES],
    pub nforces: usize,
    next: usize,
    rng: Rng,
}

impl Default for Field {
    fn default() -> Self {
        Self::new()
    }
}

impl Field {
    pub fn new() -> Self {
        Self {
            p: vec![P::default(); MAX],
            out: vec![0.0; MAX * STRIDE],
            forces: [Force::default(); MAX_FORCES],
            nforces: 0,
            next: 0,
            rng: Rng::new(0x9E37_79B9),
        }
    }
    fn put(&mut self, p: P) {
        self.p[self.next] = p;
        self.next = (self.next + 1) % MAX;
    }

    /// Throw `n` sparks from a point.
    #[allow(clippy::too_many_arguments)]
    pub fn burst(&mut self, n: usize, x: f32, y: f32, vx: f32, vy: f32, speed: f32, hue: f32, ttl: f32) {
        for _ in 0..n.min(MAX) {
            let a = self.rng.unit() * std::f32::consts::TAU;
            let r = self.rng.unit();
            let s = speed * (0.15 + r * r);
            let (sin, cos) = a.sin_cos();
            let life = ttl * (0.4 + 0.6 * self.rng.unit());
            let size = 1.2 + 3.4 * self.rng.unit() * self.rng.unit();
            let hue = hue + (self.rng.unit() - 0.5) * 0.12;
            self.put(P { x, y, vx: vx + cos * s, vy: vy + sin * s, life, ttl: life, size, hue, ..P::default() });
        }
    }

    /// Particles rush from `from` to settle along a polyline: a sigil written in light.
    pub fn form(&mut self, n: usize, path: &[f32], from: [f32; 2], hue: f32, ttl: f32) {
        let pts: Vec<[f32; 2]> = path.chunks_exact(2).map(|c| [c[0], c[1]]).collect();
        let total: f32 = pts.windows(2).map(|w| (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1])).sum();
        if pts.len() < 2 || !(total > 0.0) || !total.is_finite() {
            return;
        }
        for i in 0..n.min(MAX) {
            let mut d = total * i as f32 / n as f32;
            let mut at = pts[0];
            for w in pts.windows(2) {
                let l = (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]);
                if d <= l && l > 0.0 {
                    let t = d / l;
                    at = [w[0][0] + (w[1][0] - w[0][0]) * t, w[0][1] + (w[1][1] - w[0][1]) * t];
                    break;
                }
                d -= l;
                at = w[1];
            }
            let mut j = || (self.rng.unit() + self.rng.unit() - 1.0) * 5.0;
            let (jx, jy) = (j(), j());
            let a = self.rng.unit() * std::f32::consts::TAU;
            let s = 250.0 + 700.0 * self.rng.unit();
            let life = ttl * (0.75 + 0.5 * self.rng.unit());
            let size = 1.4 + 2.6 * self.rng.unit();
            let hue = hue + (self.rng.unit() - 0.5) * 0.1;
            self.put(P {
                x: from[0],
                y: from[1],
                vx: a.cos() * s,
                vy: a.sin() * s,
                tx: at[0] + jx,
                ty: at[1] + jy,
                life,
                ttl: life,
                size,
                hue,
                homing: 1.0,
            });
        }
    }

    /// Every particle that holds a shape streams to a new one: a sigil turning into a word.
    /// `points` is a cloud of places to fill. Returns how many particles moved.
    pub fn morph(&mut self, points: &[f32], hue: f32, ttl: f32) -> usize {
        let n = points.len() / 2;
        if n == 0 || points.iter().any(|v| !v.is_finite()) {
            return 0;
        }
        let mut moved = 0;
        for i in 0..MAX {
            if self.p[i].homing <= 0.0 || self.p[i].life <= 0.0 {
                continue;
            }
            // Stepping by a large odd number fills the word evenly in any order.
            let k = (moved * 7919) % n;
            let (jx, jy) = (self.rng.unit() * 2.0 - 1.0, self.rng.unit() * 2.0 - 1.0);
            let a = self.rng.unit() * std::f32::consts::TAU;
            let kick = 120.0 + 420.0 * self.rng.unit();
            let life = ttl * (0.8 + 0.4 * self.rng.unit());
            let size = 1.3 + 1.4 * self.rng.unit();
            let p = &mut self.p[i];
            p.tx = points[k * 2] + jx * 0.8;
            p.ty = points[k * 2 + 1] + jy * 0.8;
            p.vx += a.cos() * kick;
            p.vy += a.sin() * kick;
            p.life = life;
            p.ttl = life;
            p.size = size;
            p.hue = hue + (jx + jy) * 0.03;
            moved += 1;
        }
        moved
    }

    /// Shapes let go and drift apart, making room for the next one.
    pub fn loosen(&mut self) {
        for p in self.p.iter_mut().filter(|p| p.homing > 0.0 && p.life > 0.0) {
            p.homing = 0.0;
            p.life = p.life.min(0.7);
            p.ttl = 0.7;
            p.vx += (self.rng.unit() - 0.5) * 420.0;
            p.vy += (self.rng.unit() - 0.5) * 420.0;
        }
    }

    pub fn clear(&mut self) {
        self.p.fill(P::default());
    }

    /// Advance and write the draw buffer. Returns how many particles are alive.
    pub fn step(&mut self, dt: f32, gravity: f32) -> usize {
        let dt = if dt.is_finite() { dt.clamp(0.0, 0.05) } else { 0.0 };
        let drag = (-1.7 * dt).exp();
        let forces = &self.forces[..self.nforces.min(MAX_FORCES)];
        let mut n = 0;
        for p in self.p.iter_mut() {
            if p.life <= 0.0 {
                continue;
            }
            p.life -= dt;
            let age = 1.0 - (p.life / p.ttl).clamp(0.0, 1.0);
            if p.homing > 0.0 && age < 0.72 {
                // Critically damped spring towards its place in the sigil.
                let k = 70.0;
                p.vx += ((p.tx - p.x) * k - p.vx * 15.0) * dt;
                p.vy += ((p.ty - p.y) * k - p.vy * 15.0) * dt;
            } else {
                p.vx *= drag;
                p.vy = p.vy * drag + gravity * dt;
            }
            for f in forces {
                let (dx, dy) = (f.x - p.x, f.y - p.y);
                let d = (dx * dx + dy * dy).sqrt().max(6.0);
                if d < f.radius {
                    let fall = 1.0 - d / f.radius;
                    let g = f.pull * fall / d;
                    let s = f.spin * fall / d;
                    p.vx += (dx * g - dy * s) * dt;
                    p.vy += (dy * g + dx * s) * dt;
                }
            }
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            if !(p.x.is_finite() && p.y.is_finite()) {
                p.life = 0.0;
                continue;
            }
            let heat = ((p.vx * p.vx + p.vy * p.vy).sqrt() / 900.0).min(1.0);
            let fade = (p.life / p.ttl * 2.2).min(1.0);
            let o = &mut self.out[n * STRIDE..(n + 1) * STRIDE];
            o.copy_from_slice(&[p.x, p.y, p.size, heat, fade, p.hue]);
            n += 1;
        }
        n
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sigil_settles_then_dies() {
        let mut f = Field::new();
        f.form(500, &[100.0, 100.0, 300.0, 100.0], [900.0, 900.0], 0.1, 3.0);
        for _ in 0..90 {
            f.step(1.0 / 60.0, 0.0);
        }
        let n = f.step(1.0 / 60.0, 0.0);
        assert!(n > 400);
        let near = f.out[..n * STRIDE].chunks(STRIDE).filter(|p| (p[1] - 100.0).abs() < 12.0 && p[0] > 85.0 && p[0] < 315.0).count();
        assert!(near as f32 > n as f32 * 0.95, "{near}/{n}");
        for _ in 0..400 {
            f.step(1.0 / 60.0, 0.0);
        }
        assert_eq!(f.step(0.016, 0.0), 0);
    }

    #[test]
    fn a_sigil_becomes_a_word() {
        let mut f = Field::new();
        f.form(600, &[100.0, 100.0, 300.0, 100.0], [200.0, 200.0], 0.1, 3.0);
        f.burst(50, 0.0, 0.0, 0.0, 0.0, 10.0, 0.0, 9.0); // loose sparks stay loose
        f.step(0.016, 0.0);
        let cloud: Vec<f32> = (0..200).flat_map(|i| [500.0 + i as f32, 400.0]).collect();
        assert_eq!(f.morph(&cloud, 0.5, 3.0), 600);
        for _ in 0..80 {
            f.step(1.0 / 60.0, 0.0);
        }
        let n = f.step(1.0 / 60.0, 0.0);
        let there = f.out[..n * STRIDE].chunks(STRIDE).filter(|p| (p[1] - 400.0).abs() < 8.0 && p[0] > 490.0 && p[0] < 710.0).count();
        assert!(there > 560, "{there}");
        assert_eq!(f.morph(&[], 0.0, 1.0), 0);
        assert_eq!(f.morph(&[f32::NAN, 1.0], 0.0, 1.0), 0);
    }

    #[test]
    fn forces_pull_and_push() {
        for (pull, closer) in [(90_000.0, true), (-90_000.0, false)] {
            let mut f = Field::new();
            f.burst(1, 100.0, 0.0, 0.0, 0.0, 0.0, 0.0, 9.0);
            f.forces[0] = Force { x: 0.0, y: 0.0, radius: 500.0, pull, spin: 0.0 };
            f.nforces = 1;
            for _ in 0..4 {
                f.step(1.0 / 60.0, 0.0);
            }
            assert_eq!(f.out[0] < 100.0, closer);
        }
    }

    #[test]
    fn never_overflows_the_pool() {
        let mut f = Field::new();
        f.burst(MAX * 3, 0.0, 0.0, f32::MAX, 0.0, 10.0, 0.0, 1.0);
        f.form(10, &[1.0], [0.0, 0.0], 0.0, 1.0);
        f.form(10, &[f32::NAN, 0.0, 1.0, 1.0], [0.0, 0.0], 0.0, 1.0);
        assert!(f.step(0.016, 0.0) <= MAX);
    }
}
