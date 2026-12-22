//! Mousebender core. Compiled to a small dependency-free WebAssembly module.
//!
//! * [`filter`]: One Euro filter, adaptive smoothing for hand landmarks
//! * [`hand`]: pose and pinch classification from 21 landmarks
//! * [`sigil`]: few-shot stroke recognition with dynamic time warping
//! * [`particles`]: the particle field
//!
//! The JS side talks to the C ABI in [`abi`] through shared buffers.
pub mod filter;
pub mod hand;
pub mod particles;
pub mod sigil;

#[cfg(target_arch = "wasm32")]
pub mod abi;
