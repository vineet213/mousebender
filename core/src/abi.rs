//! C ABI for JavaScript. All buffers are fixed-size and owned by this module; every index
//! and length from JS is clamped here, so a bad call cannot reach outside them.
use crate::{hand, particles, sigil};
use std::cell::UnsafeCell;

const PATH: usize = 4096;
const HANDS: usize = 2;

struct World {
    raw: [f32; hand::N * 3],
    out: [f32; hand::OUT],
    path: [f32; PATH * 2],
    result: [f32; 3],
    hands: [hand::Hand; HANDS],
    book: sigil::Book,
    field: Option<particles::Field>,
}

struct Cell(UnsafeCell<Option<Box<World>>>);
// SAFETY: wasm32-unknown-unknown without the atomics feature has exactly one thread.
unsafe impl Sync for Cell {}
static WORLD: Cell = Cell(UnsafeCell::new(None));

fn world() -> &'static mut World {
    // SAFETY: single thread, and no export calls another export, so borrows never overlap.
    unsafe { &mut *WORLD.0.get() }.get_or_insert_with(|| {
        Box::new(World {
            raw: [0.0; hand::N * 3],
            out: [0.0; hand::OUT],
            path: [0.0; PATH * 2],
            result: [0.0; 3],
            hands: [hand::Hand::new(), hand::Hand::new()],
            book: sigil::Book::default(),
            field: None,
        })
    })
}
fn path(w: &World, n: usize) -> Vec<[f32; 2]> {
    w.path[..n.min(PATH) * 2].chunks_exact(2).map(|c| [c[0], c[1]]).collect()
}
fn field(w: &mut World) -> &mut particles::Field {
    w.field.get_or_insert_with(particles::Field::new)
}

#[no_mangle]
pub extern "C" fn raw_ptr() -> *const f32 {
    world().raw.as_ptr()
}
#[no_mangle]
pub extern "C" fn out_ptr() -> *const f32 {
    world().out.as_ptr()
}
#[no_mangle]
pub extern "C" fn path_ptr() -> *const f32 {
    world().path.as_ptr()
}
#[no_mangle]
pub extern "C" fn result_ptr() -> *const f32 {
    world().result.as_ptr()
}
#[no_mangle]
pub extern "C" fn particles_ptr() -> *const f32 {
    field(world()).out.as_ptr()
}

#[no_mangle]
pub extern "C" fn hand_update(slot: u32, dt: f32) {
    let w = world();
    let h = &mut w.hands[slot as usize % HANDS];
    let s = h.update(&w.raw, dt);
    h.write(&s, &mut w.out);
}
#[no_mangle]
pub extern "C" fn hand_reset(slot: u32) {
    world().hands[slot as usize % HANDS].reset();
}

#[no_mangle]
pub extern "C" fn book_clear() {
    world().book.clear();
}
#[no_mangle]
pub extern "C" fn book_add(class: u32, n: u32) -> u32 {
    let w = world();
    let p = path(w, n as usize);
    w.book.add(class, &p) as u32
}
#[no_mangle]
pub extern "C" fn book_find(n: u32) {
    let w = world();
    let m = w.book.find(&path(w, n as usize));
    w.result = [m.class as f32, m.score, m.margin];
}

#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn particles_burst(n: u32, x: f32, y: f32, vx: f32, vy: f32, speed: f32, hue: f32, ttl: f32) {
    field(world()).burst(n as usize, x, y, vx, vy, speed, hue, ttl);
}
#[no_mangle]
pub extern "C" fn particles_form(n: u32, len: u32, fx: f32, fy: f32, hue: f32, ttl: f32) {
    let w = world();
    let p = w.path;
    field(w).form(n as usize, &p[..(len as usize).min(PATH) * 2], [fx, fy], hue, ttl);
}
#[no_mangle]
pub extern "C" fn particles_loosen() {
    field(world()).loosen();
}
#[no_mangle]
pub extern "C" fn particles_morph(len: u32, hue: f32, ttl: f32) -> u32 {
    let w = world();
    let p = w.path;
    field(w).morph(&p[..(len as usize).min(PATH) * 2], hue, ttl) as u32
}
#[no_mangle]
pub extern "C" fn particles_force(i: u32, x: f32, y: f32, radius: f32, pull: f32, spin: f32) {
    let f = field(world());
    let i = i as usize;
    if i < particles::MAX_FORCES {
        f.forces[i] = particles::Force { x, y, radius, pull, spin };
        f.nforces = i + 1;
    }
}
#[no_mangle]
pub extern "C" fn particles_calm() {
    field(world()).nforces = 0;
}
#[no_mangle]
pub extern "C" fn particles_clear() {
    field(world()).clear();
}
#[no_mangle]
pub extern "C" fn particles_step(dt: f32, gravity: f32) -> u32 {
    field(world()).step(dt, gravity) as u32
}
