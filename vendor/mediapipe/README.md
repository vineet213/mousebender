# MediaPipe (vendored)

| File | From |
|---|---|
| `vision_bundle.mjs`, `vision_wasm_internal.js`, `vision_wasm_internal.wasm` | [`@mediapipe/tasks-vision` 1.3.0](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/1.3.0) |
| `hand_landmarker.task` | Google's Hand Landmarker model, float16, version 1 |

Copyright The MediaPipe Authors, [Apache License 2.0](LICENSE). The files here are unmodified. `scripts/build.mjs` removes the usage logging from `vision_bundle.mjs` when it is bundled, so **the shipped copy is modified**.

`vision_bundle.d.mts` is ours: a minimal type description.

To check these files, run `npm pack @mediapipe/tasks-vision@1.3.0`, unpack it and compare against `SHA256SUMS`.
