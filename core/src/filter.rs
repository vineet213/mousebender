//! One Euro filter (Casiez, Roussel, Vogel, CHI 2012): smooth when slow, quick when fast.
use std::f32::consts::PI;

#[derive(Clone, Copy, Debug)]
pub struct OneEuro {
    pub min_cutoff: f32,
    pub beta: f32,
    pub d_cutoff: f32,
    x: f32,
    dx: f32,
    ready: bool,
}

fn alpha(cutoff: f32, dt: f32) -> f32 {
    let tau = 1.0 / (2.0 * PI * cutoff);
    1.0 / (1.0 + tau / dt)
}

impl OneEuro {
    pub const fn new(min_cutoff: f32, beta: f32) -> Self {
        Self { min_cutoff, beta, d_cutoff: 1.0, x: 0.0, dx: 0.0, ready: false }
    }
    pub fn reset(&mut self) {
        self.ready = false;
        self.dx = 0.0;
    }
    /// Smoothed speed, in units per second.
    pub fn velocity(&self) -> f32 {
        self.dx
    }
    /// `dt` is in seconds. Non-finite samples are ignored.
    pub fn next(&mut self, x: f32, dt: f32) -> f32 {
        if !x.is_finite() {
            return self.x;
        }
        if !self.ready {
            self.ready = true;
            self.x = x;
            return x;
        }
        let dt = if dt.is_finite() { dt.clamp(1e-3, 0.25) } else { 1.0 / 30.0 };
        let raw = (x - self.x) / dt;
        self.dx += alpha(self.d_cutoff, dt) * (raw - self.dx);
        let cutoff = self.min_cutoff + self.beta * self.dx.abs();
        self.x += alpha(cutoff, dt) * (x - self.x);
        self.x
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::particles::Rng;

    #[test]
    fn removes_jitter_when_still() {
        let (mut f, mut r) = (OneEuro::new(1.4, 6.0), Rng::new(7));
        let (mut raw, mut out) = (0.0f32, 0.0f32);
        for i in 0..300 {
            let noise = (r.unit() - 0.5) * 0.006;
            let y = f.next(0.5 + noise, 1.0 / 30.0);
            if i > 30 {
                raw += noise.abs();
                out += (y - 0.5).abs();
            }
        }
        assert!(out < raw * 0.6, "raw {raw} out {out}");
    }

    #[test]
    fn keeps_up_when_fast() {
        let mut f = OneEuro::new(1.4, 6.0);
        let (mut x, mut y) = (0.0, 0.0);
        for _ in 0..45 {
            x += 1.5 / 30.0;
            y = f.next(x, 1.0 / 30.0);
        }
        let lag_ms = (x - y) / 1.5 * 1000.0;
        assert!(lag_ms < 25.0, "lag {lag_ms} ms");
    }

    #[test]
    fn survives_bad_input() {
        let mut f = OneEuro::new(1.4, 6.0);
        f.next(0.5, 0.03);
        assert_eq!(f.next(f32::NAN, 0.03), 0.5);
        assert!(f.next(0.6, f32::NAN).is_finite());
        assert!(f.next(0.6, 0.0).is_finite());
    }
}
