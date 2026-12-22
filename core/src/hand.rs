//! Turns 21 raw landmarks into a smoothed skeleton, a pinch and a pose.
use crate::filter::OneEuro;

pub const N: usize = 21;
/// Floats written per hand: 42 smoothed coordinates followed by the fields of [`State`].
pub const OUT: usize = 42 + 12;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[repr(u8)]
pub enum Pose {
    None = 0,
    Open = 1,
    Fist = 2,
    Point = 3,
    Peace = 4,
    Crossed = 5,
    Horns = 6,
    Thumb = 7,
}

#[derive(Clone, Copy, Debug)]
pub struct State {
    pub pose: Pose,
    pub pinching: bool,
    /// 0 = fingers apart, 1 = touching
    pub pinch: f32,
    pub scale: f32,
    pub cursor: [f32; 2],
    pub velocity: [f32; 2],
    pub palm: [f32; 2],
    pub index: [f32; 2],
}

pub struct Hand {
    fx: [OneEuro; N],
    fy: [OneEuro; N],
    pub pts: [[f32; 2]; N],
    pinching: bool,
    pose: Pose,
    candidate: Pose,
    votes: u8,
}

type P3 = [f32; 3];
fn sub(a: P3, b: P3) -> P3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn dot(a: P3, b: P3) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn len(a: P3) -> f32 {
    dot(a, a).sqrt()
}
fn dist(a: P3, b: P3) -> f32 {
    len(sub(a, b))
}

/// 1 = straight finger, negative = folded back on itself.
fn straightness(p: &[P3; N], mcp: usize) -> f32 {
    let a = sub(p[mcp + 1], p[mcp]);
    let b = sub(p[mcp + 3], p[mcp + 1]);
    dot(a, b) / (len(a) * len(b)).max(1e-6)
}

pub fn palm_scale(p: &[P3; N]) -> f32 {
    // Width and length shrink on different rotations, so take whichever survived.
    dist(p[0], p[9]).max(dist(p[5], p[17]) * 1.35).max(1e-4)
}

/// Pose from a single frame, before temporal voting.
pub fn classify(p: &[P3; N]) -> Pose {
    let s = palm_scale(p);
    let reach = |tip: usize| dist(p[tip], p[0]) / s;
    let up = |mcp: usize| straightness(p, mcp) > 0.55 && reach(mcp + 3) > 1.35;
    let down = |mcp: usize| straightness(p, mcp) < 0.35 || reach(mcp + 3) < 1.15;
    let (i, m, r, k) = (up(5), up(9), up(13), up(17));
    let (ri, rm, rr, rk) = (down(5), down(9), down(13), down(17));
    if i && m && r && k {
        return Pose::Open;
    }
    if i && m && rr && rk {
        // Crossed fingers: the tips swap sides compared with their knuckles.
        let base = sub(p[9], p[5]);
        let tips = sub(p[12], p[8]);
        let side = (base[0] * tips[0] + base[1] * tips[1]) / (base[0] * base[0] + base[1] * base[1]).max(1e-8);
        return if side < -0.12 { Pose::Crossed } else { Pose::Peace };
    }
    if i && k && rm && rr {
        return Pose::Horns;
    }
    if i && rm && rr && rk {
        return Pose::Point;
    }
    if ri && rm && rr && rk {
        // Thumbs up means the thumb clears every knuckle. In a plain fist it rests beside them.
        let top = p[5..].iter().map(|q| q[1]).fold(f32::MAX, f32::min);
        let straight = straightness(p, 1) > 0.6;
        return if straight && (top - p[4][1]) / s > 0.3 { Pose::Thumb } else { Pose::Fist };
    }
    Pose::None
}

impl Default for Hand {
    fn default() -> Self {
        Self::new()
    }
}

impl Hand {
    pub const fn new() -> Self {
        let f = OneEuro::new(1.4, 6.0);
        Self {
            fx: [f; N],
            fy: [f; N],
            pts: [[0.0; 2]; N],
            pinching: false,
            pose: Pose::None,
            candidate: Pose::None,
            votes: 0,
        }
    }
    pub fn reset(&mut self) {
        *self = Self::new();
    }

    /// `raw` holds x, y, z per landmark, with x already scaled by the camera's aspect ratio.
    pub fn update(&mut self, raw: &[f32; N * 3], dt: f32) -> State {
        let mut p = [[0.0f32; 3]; N];
        for i in 0..N {
            p[i] = [raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2]];
            self.pts[i] = [self.fx[i].next(p[i][0], dt), self.fy[i].next(p[i][1], dt)];
        }
        let s = palm_scale(&p);
        let gap = dist(p[4], p[8]) / s;
        // Hysteresis: easy to hold, hard to trigger by accident. A fist also brings the
        // thumb near the index finger, but its fingertip is tucked close to the wrist.
        let tucked = dist(p[8], p[0]) / s < 0.95;
        self.pinching = if self.pinching { gap < 0.46 } else { gap < 0.27 } && !tucked;

        let now = if self.pinching { Pose::None } else { classify(&p) };
        if now == self.candidate {
            self.votes = self.votes.saturating_add(1);
        } else {
            self.candidate = now;
            self.votes = 1;
        }
        if self.votes >= 3 || self.pinching {
            self.pose = self.candidate;
        }

        let mid = |a: usize, b: usize| {
            [(self.pts[a][0] + self.pts[b][0]) * 0.5, (self.pts[a][1] + self.pts[b][1]) * 0.5]
        };
        let mut palm = [0.0; 2];
        for i in [0, 5, 9, 13, 17] {
            palm[0] += self.pts[i][0] / 5.0;
            palm[1] += self.pts[i][1] / 5.0;
        }
        State {
            pose: self.pose,
            pinching: self.pinching,
            pinch: (1.0 - (gap - 0.2) / 0.6).clamp(0.0, 1.0),
            scale: s,
            cursor: mid(4, 8),
            velocity: [
                (self.fx[4].velocity() + self.fx[8].velocity()) * 0.5,
                (self.fy[4].velocity() + self.fy[8].velocity()) * 0.5,
            ],
            palm,
            index: self.pts[8],
        }
    }

    pub fn write(&self, s: &State, out: &mut [f32; OUT]) {
        for i in 0..N {
            out[i * 2] = self.pts[i][0];
            out[i * 2 + 1] = self.pts[i][1];
        }
        let f = [
            s.pose as u8 as f32,
            s.pinching as u8 as f32,
            s.pinch,
            s.scale,
            s.cursor[0],
            s.cursor[1],
            s.velocity[0],
            s.velocity[1],
            s.palm[0],
            s.palm[1],
            s.index[0],
            s.index[1],
        ];
        out[42..].copy_from_slice(&f);
    }
}

/// Synthetic hands, shared by the unit tests.
#[cfg(test)]
pub mod synth {
    use super::*;
    // Measured from the photos in test/fixtures, not made up.
    pub const REAL_POINT: [f32; 63] = [
        0.5589, 0.7928, 0.0, 0.6644, 0.7258, -0.1353, 0.7429, 0.619, -0.1644,
        0.781, 0.516, -0.1596, 0.7482, 0.4465, -0.1377, 0.5012, 0.4992, -0.1321,
        0.5262, 0.311, -0.1794, 0.5383, 0.201, -0.2087, 0.5279, 0.108, -0.2238,
        0.5025, 0.5083, -0.0681, 0.6654, 0.417, -0.1368, 0.6908, 0.5016, -0.1562,
        0.6393, 0.5605, -0.1517, 0.5207, 0.5095, -0.0134, 0.6671, 0.4256, -0.0883,
        0.6804, 0.5174, -0.0992, 0.6287, 0.5551, -0.0847, 0.541, 0.5091, 0.0331,
        0.6513, 0.4539, -0.015, 0.6683, 0.5094, -0.0208, 0.6373, 0.5484, -0.0097,
    ];
    pub const REAL_FIST: [f32; 63] = [
        0.6327, 0.9058, -0.0, 0.7298, 0.8617, -0.1233, 0.8012, 0.7425, -0.165,
        0.8325, 0.6089, -0.1743, 0.791, 0.525, -0.1638, 0.5563, 0.6407, -0.1472,
        0.6981, 0.5031, -0.1875, 0.7511, 0.5938, -0.187, 0.7209, 0.6609, -0.1793,
        0.5332, 0.6192, -0.0897, 0.6982, 0.5125, -0.1361, 0.7446, 0.6126, -0.1354,
        0.7065, 0.6653, -0.1261, 0.5387, 0.6118, -0.0387, 0.6992, 0.5227, -0.0864,
        0.7326, 0.6119, -0.0785, 0.6865, 0.6544, -0.0635, 0.5492, 0.6139, 0.0058,
        0.6765, 0.5419, -0.0262, 0.7001, 0.6069, -0.0259, 0.662, 0.6473, -0.0181,
    ];
    /// `up` lists which of index, middle, ring and pinky are straight.
    pub fn hand(up: [bool; 4]) -> [P3; N] {
        let mut p = [[0.0; 3]; N];
        p[0] = [0.5, 0.8, 0.0];
        for (j, (x, y)) in [(0.44, 0.76), (0.40, 0.71), (0.37, 0.67), (0.345, 0.63)].iter().enumerate() {
            p[1 + j] = [*x, *y, 0.0];
        }
        for f in 0..4 {
            let b = 5 + f * 4;
            let x = 0.44 + 0.04 * f as f32;
            p[b] = [x, 0.6, 0.0];
            p[b + 1] = [x, 0.53, 0.0];
            if up[f] {
                p[b + 2] = [x, 0.48, 0.0];
                p[b + 3] = [x, 0.44, 0.0];
            } else {
                p[b + 2] = [x, 0.58, -0.02];
                p[b + 3] = [x, 0.63, -0.01];
            }
        }
        p
    }
    pub fn flat(p: &[P3; N]) -> [f32; N * 3] {
        let mut o = [0.0; N * 3];
        for i in 0..N {
            o[i * 3..i * 3 + 3].copy_from_slice(&p[i]);
        }
        o
    }
}

#[cfg(test)]
mod tests {
    use super::synth::*;
    use super::*;

    #[test]
    fn poses() {
        assert_eq!(classify(&hand([true; 4])), Pose::Open);
        assert_eq!(classify(&hand([true, false, false, false])), Pose::Point);
        assert_eq!(classify(&hand([true, true, false, false])), Pose::Peace);
        assert_eq!(classify(&hand([true, false, false, true])), Pose::Horns);
        let mut fist = hand([false; 4]);
        fist[4] = [0.47, 0.62, -0.03];
        assert_eq!(classify(&fist), Pose::Fist);
        let mut x = hand([true, true, false, false]);
        x[8][0] = 0.485;
        x[12][0] = 0.45;
        assert_eq!(classify(&x), Pose::Crossed);
    }

    #[test]
    fn real_hands() {
        let un = |f: &[f32; 63]| {
            let mut p = [[0.0; 3]; N];
            for i in 0..N {
                p[i].copy_from_slice(&f[i * 3..i * 3 + 3]);
            }
            p
        };
        assert_eq!(classify(&un(&REAL_POINT)), Pose::Point);
        assert_eq!(classify(&un(&REAL_FIST)), Pose::Fist);
        for raw in [&REAL_POINT, &REAL_FIST] {
            assert!(!Hand::new().update(raw, 0.033).pinching);
        }
    }

    #[test]
    fn thumbs_up() {
        // A fist seen side-on, thumb standing well clear of the knuckles.
        let mut p = hand([false; 4]);
        for (i, y) in [(1, 0.70), (2, 0.60), (3, 0.50), (4, 0.42)] {
            p[i] = [0.42, y, 0.0];
        }
        assert_eq!(classify(&p), Pose::Thumb);
    }

    #[test]
    fn poses_hold_when_rotated_and_far_away() {
        for deg in [-35.0f32, -15.0, 20.0, 40.0] {
            for size in [0.4f32, 1.0, 1.6] {
                let (s, c) = deg.to_radians().sin_cos();
                let mut p = hand([true, true, false, false]);
                for q in p.iter_mut() {
                    let (x, y) = (q[0] - 0.5, q[1] - 0.6);
                    *q = [(x * c - y * s) * size + 0.5, (x * s + y * c) * size + 0.5, q[2] * size];
                }
                assert_eq!(classify(&p), Pose::Peace, "deg {deg} size {size}");
            }
        }
    }

    #[test]
    fn pinch_has_hysteresis_and_ignores_fists() {
        let mut h = Hand::new();
        let mut p = hand([true, true, true, true]);
        let step = |h: &mut Hand, p: &[P3; N]| h.update(&flat(p), 1.0 / 30.0);
        assert!(!step(&mut h, &p).pinching);
        p[4] = [0.44, 0.46, 0.0];
        assert!(step(&mut h, &p).pinching);
        p[4] = [0.44, 0.51, 0.0]; // drifts apart a little, stays held
        assert!(step(&mut h, &p).pinching);
        p[4] = [0.44, 0.56, 0.0];
        assert!(!step(&mut h, &p).pinching);
        let mut fist = hand([false; 4]);
        fist[4] = fist[8];
        assert!(!step(&mut Hand::new(), &fist).pinching);
    }

    #[test]
    fn pose_needs_three_frames() {
        let mut h = Hand::new();
        let p = flat(&hand([true; 4]));
        assert_eq!(h.update(&p, 0.033).pose, Pose::None);
        assert_eq!(h.update(&p, 0.033).pose, Pose::None);
        assert_eq!(h.update(&p, 0.033).pose, Pose::Open);
    }
}
