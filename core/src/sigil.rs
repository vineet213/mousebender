//! Few-shot stroke recognition.
//!
//! Each stroke is resampled to evenly spaced points and compared with every saved example.
//! The comparison is dynamic time warping (DTW) over drawing directions, as in Jackknife
//! (Taranta et al., CHI 2017), blended with where the points sit in the shape's own box.
//! One example is enough to teach a sigil; three make it sturdier.

pub const M: usize = 40;
const BAND: usize = 7;
pub const MAX_TEMPLATES: usize = 400;
/// People tilt their hands, so each example is also remembered leaning both ways.
const LEAN: [f32; 3] = [0.0, 0.2, -0.2];
/// Tried when both strokes are closed loops, so a circle may start anywhere.
const SHIFTS: usize = 10;

#[derive(Clone)]
struct Shape {
    pos: [[f32; 2]; M],
    dir: [[f32; 2]; M],
    /// End gap as a share of path length: 0 is a closed loop.
    gap: f32,
    /// Total turning in full turns. Tells a spiral from a circle.
    turns: f32,
    /// width / (width + height)
    aspect: f32,
}

pub struct Template {
    pub class: u32,
    /// Every lean, forwards and backwards.
    shapes: Vec<Shape>,
}

#[derive(Default)]
pub struct Book {
    pub items: Vec<Template>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Match {
    pub class: i32,
    /// 0..1, higher is better
    pub score: f32,
    /// Lead over the closest different sigil
    pub margin: f32,
}

fn resample(path: &[[f32; 2]]) -> Option<[[f32; 2]; M]> {
    if path.len() < 2 || path.iter().any(|p| !p[0].is_finite() || !p[1].is_finite()) {
        return None;
    }
    let seg = |w: &[[f32; 2]]| (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]);
    let total: f32 = path.windows(2).map(seg).sum();
    if !(total > 1e-4) || !total.is_finite() {
        return None;
    }
    let mut out = [[0.0; 2]; M];
    let step = total / (M - 1) as f32;
    let (mut i, mut acc) = (0, 0.0);
    for (k, o) in out.iter_mut().enumerate() {
        let want = step * k as f32;
        while i + 2 < path.len() && acc + seg(&path[i..i + 2]) < want {
            acc += seg(&path[i..i + 2]);
            i += 1;
        }
        let l = seg(&path[i..i + 2]);
        let t = if l > 0.0 { ((want - acc) / l).clamp(0.0, 1.0) } else { 0.0 };
        *o = [path[i][0] + (path[i + 1][0] - path[i][0]) * t, path[i][1] + (path[i + 1][1] - path[i][1]) * t];
    }
    Some(out)
}

fn shape(raw: [[f32; 2]; M]) -> Shape {
    // Light smoothing takes out hand tremor before directions are measured.
    let mut p = raw;
    for i in 1..M - 1 {
        for a in 0..2 {
            p[i][a] = raw[i - 1][a] * 0.25 + raw[i][a] * 0.5 + raw[i + 1][a] * 0.25;
        }
    }
    let (mut lo, mut hi) = ([f32::MAX; 2], [f32::MIN; 2]);
    for q in &p {
        for a in 0..2 {
            lo[a] = lo[a].min(q[a]);
            hi[a] = hi[a].max(q[a]);
        }
    }
    let (w, h) = (hi[0] - lo[0], hi[1] - lo[1]);
    let size = w.max(h).max(1e-6);
    // Scale evenly for thin shapes, and mostly per-axis for chunky ones, so an oval still
    // reads as a circle but a line never swells into a box.
    let mix = ((w.min(h) / size - 0.25) / 0.35).clamp(0.0, 1.0);
    let sx = size + (w.max(1e-6) - size) * mix;
    let sy = size + (h.max(1e-6) - size) * mix;
    let mut pos = [[0.0; 2]; M];
    for i in 0..M {
        pos[i] = [(p[i][0] - (lo[0] + hi[0]) * 0.5) / sx, (p[i][1] - (lo[1] + hi[1]) * 0.5) / sy];
    }
    let mut dir = [[0.0; 2]; M];
    let (mut turns, mut path) = (0.0, 0.0);
    for i in 0..M {
        let (a, b) = (i.saturating_sub(1), (i + 1).min(M - 1));
        let d = [pos[b][0] - pos[a][0], pos[b][1] - pos[a][1]];
        let l = d[0].hypot(d[1]).max(1e-6);
        dir[i] = [d[0] / l, d[1] / l];
        if i > 0 {
            let (c, s) = (dir[i - 1][0] * dir[i][0] + dir[i - 1][1] * dir[i][1], dir[i - 1][0] * dir[i][1] - dir[i - 1][1] * dir[i][0]);
            turns += s.atan2(c);
            path += (pos[i][0] - pos[i - 1][0]).hypot(pos[i][1] - pos[i - 1][1]);
        }
    }
    let gap = (pos[M - 1][0] - pos[0][0]).hypot(pos[M - 1][1] - pos[0][1]) / path.max(1e-6);
    Shape { pos, dir, gap, turns: turns / std::f32::consts::TAU, aspect: w / (w + h).max(1e-6) }
}

fn dtw(a: &Shape, b: &Shape, shift: usize, limit: f32) -> f32 {
    let mut prev = [f32::INFINITY; M + 1];
    prev[0] = 0.0;
    for i in 0..M {
        let mut cur = [f32::INFINITY; M + 1];
        let mut row = f32::INFINITY;
        for j in i.saturating_sub(BAND)..(i + BAND + 1).min(M) {
            let q = (j + shift) % M;
            let turn = 1.0 - (a.dir[i][0] * b.dir[q][0] + a.dir[i][1] * b.dir[q][1]);
            let away = (a.pos[i][0] - b.pos[q][0]).hypot(a.pos[i][1] - b.pos[q][1]);
            let c = turn * 0.45 + away * 1.25;
            let best = prev[j].min(prev[j + 1]).min(cur[j]);
            cur[j + 1] = best + c;
            row = row.min(cur[j + 1]);
        }
        if row > limit {
            return f32::INFINITY;
        }
        prev = cur;
    }
    prev[M]
}

fn distance(a: &Shape, b: &Shape, limit: f32) -> f32 {
    let extra = (a.gap - b.gap).abs() * 9.0
        + ((a.turns.abs() - b.turns.abs()).abs() - 0.3).max(0.0) * 7.0
        + ((a.aspect - b.aspect).abs() - 0.12).max(0.0) * 22.0;
    let mut best = dtw(a, b, 0, limit);
    if a.gap < 0.12 && b.gap < 0.12 {
        for k in 1..SHIFTS {
            best = best.min(dtw(a, b, k * M / SHIFTS, limit.min(best)));
        }
    }
    best + extra
}

impl Book {
    pub fn clear(&mut self) {
        self.items.clear();
    }
    /// Save an example. Returns false if the stroke is unusable or the book is full.
    pub fn add(&mut self, class: u32, path: &[[f32; 2]]) -> bool {
        let Some(p) = resample(path) else { return false };
        if self.items.len() >= MAX_TEMPLATES {
            return false;
        }
        let mut shapes = Vec::with_capacity(LEAN.len() * 2);
        for a in LEAN {
            let (s, c) = a.sin_cos();
            let mut q = p.map(|v| [v[0] * c - v[1] * s, v[0] * s + v[1] * c]);
            shapes.push(shape(q));
            q.reverse();
            shapes.push(shape(q));
        }
        self.items.push(Template { class, shapes });
        true
    }
    pub fn find(&self, path: &[[f32; 2]]) -> Match {
        let none = Match { class: -1, score: 0.0, margin: 0.0 };
        let Some(p) = resample(path) else { return none };
        let s = shape(p);
        let mut best: Vec<(u32, f32)> = Vec::new();
        for t in &self.items {
            let mut d = f32::INFINITY;
            for q in &t.shapes {
                d = d.min(distance(&s, q, d.min(60.0)));
            }
            match best.iter_mut().find(|b| b.0 == t.class) {
                Some(b) => b.1 = b.1.min(d),
                None => best.push((t.class, d)),
            }
        }
        best.sort_by(|a, b| a.1.total_cmp(&b.1));
        let score = |d: f32| (1.0 - d / 30.0).clamp(0.0, 1.0);
        match best.first() {
            None => none,
            Some(&(class, d)) => {
                let second = best.get(1).map_or(0.0, |b| score(b.1));
                Match { class: class as i32, score: score(d), margin: score(d) - second }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::particles::Rng;

    fn poly(p: &[(f32, f32)]) -> Vec<[f32; 2]> {
        p.iter().map(|q| [q.0, q.1]).collect()
    }
    fn curve(n: usize, f: impl Fn(f32) -> (f32, f32)) -> Vec<[f32; 2]> {
        (0..=n).map(|i| f(i as f32 / n as f32)).map(|q| [q.0, q.1]).collect()
    }
    /// A sloppy human copy: rotated, stretched, bent and shaky.
    pub fn sloppy(p: &[[f32; 2]], r: &mut Rng, amount: f32) -> Vec<[f32; 2]> {
        let mut n = || r.unit() - 0.5;
        let (s, c) = (n() * 0.5 * amount).sin_cos();
        let (sx, sy) = (1.0 + n() * 0.5 * amount, 1.0 + n() * 0.5 * amount);
        let (kx, ky, ph) = (n() * 0.16 * amount, n() * 0.16 * amount, n() * 6.0);
        let dense = resample(p).unwrap();
        dense
            .iter()
            .enumerate()
            .map(|(i, q)| {
                let t = i as f32 / M as f32 * 5.0 + ph;
                let (x, y) = (q[0] * sx + kx * t.sin(), q[1] * sy + ky * t.cos());
                [x * c - y * s + n() * 0.03 * amount, x * s + y * c + n() * 0.03 * amount]
            })
            .collect()
    }
    fn set() -> Vec<Vec<[f32; 2]>> {
        use std::f32::consts::TAU;
        vec![
            curve(40, |t| ((t * TAU).sin() * 0.5, -(t * TAU).cos() * 0.5)),
            poly(&[(0.5, 0.0), (1.0, 0.9), (0.0, 0.9), (0.5, 0.0)]),
            poly(&[(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0), (0.0, 0.0)]),
            poly(&[(0.0, 0.0), (1.0, 0.0), (0.0, 1.0), (1.0, 1.0)]),
            poly(&[(0.0, 1.0), (0.5, 0.0), (1.0, 1.0)]),
            poly(&[(0.0, 1.0), (0.15, 0.0), (0.5, 0.7), (0.85, 0.0), (1.0, 1.0)]),
            curve(60, |t| ((t * TAU * 2.5).cos() * t * 0.5, (t * TAU * 2.5).sin() * t * 0.5)),
        ]
    }

    #[test]
    fn learns_from_one_example() {
        let (shapes, mut book, mut r) = (set(), Book::default(), Rng::new(42));
        for (i, s) in shapes.iter().enumerate() {
            assert!(book.add(i as u32, s));
        }
        let (mut ok, mut all) = (0, 0);
        for (i, s) in shapes.iter().enumerate() {
            for _ in 0..200 {
                let m = book.find(&sloppy(s, &mut r, 1.0));
                all += 1;
                ok += (m.class == i as i32) as u32;
            }
        }
        let acc = ok as f32 / all as f32;
        assert!(acc > 0.97, "accuracy {acc}");
    }

    #[test]
    fn circles_may_start_anywhere_and_run_backwards() {
        let mut b = Book::default();
        for (i, s) in set().iter().enumerate() {
            b.add(i as u32, s);
        }
        for k in 0..12 {
            for dir in [1.0, -1.0] {
                let c = curve(50, |t| {
                    let a = k as f32 * 0.52 + dir * t * std::f32::consts::TAU;
                    (a.cos(), a.sin() * 0.8)
                });
                let m = b.find(&c);
                assert_eq!(m.class, 0, "start {k} dir {dir} {m:?}");
                assert!(m.score > 0.6);
            }
        }
    }

    #[test]
    fn rejects_junk() {
        let mut b = Book::default();
        for (i, s) in set().iter().enumerate() {
            b.add(i as u32, s);
        }
        assert_eq!(b.find(&[]).class, -1);
        assert_eq!(b.find(&[[0.3, 0.3]; 20]).class, -1);
        assert_eq!(b.find(&[[f32::NAN, 0.0]; 20]).class, -1);
        let line = curve(20, |t| (t, 0.02 * t));
        assert!(b.find(&line).score < 0.5, "{:?}", b.find(&line));
        assert_eq!(Book::default().find(&line).class, -1);
    }

    #[test]
    fn book_is_bounded() {
        let mut b = Book::default();
        let s = &set()[1];
        for _ in 0..MAX_TEMPLATES {
            assert!(b.add(1, s));
        }
        assert!(!b.add(1, s));
    }
}
