// Compiles the Rust core. The result is committed, so only people changing Rust need Rust.
import { execFileSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
execFileSync('cargo', ['build', '--release', '--locked', '--target', 'wasm32-unknown-unknown', '--manifest-path', 'core/Cargo.toml'], { stdio: 'inherit' });
copyFileSync('core/target/wasm32-unknown-unknown/release/mousebender_core.wasm', 'static/core.wasm');
