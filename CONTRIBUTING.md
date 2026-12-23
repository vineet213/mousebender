# Contributing

You need Node 22 or newer. You only need Rust if you change `core/`.

```sh
npm install
npm run build        # dist/web and dist/extension
npm run dev          # http://localhost:47217
npm test             # logic and privacy tests
npm run test:core    # Rust tests
npm run test:e2e     # real browser tests, needs Playwright and ffmpeg
```

After changing Rust: `rustup target add wasm32-unknown-unknown`, then `npm run core`. Commit the new `static/core.wasm`.

Good first contributions: a new default sigil (check it with `node scripts/confusion.mjs`), support for another slide tool in `content.ts`, or a fix for a gesture that misfires. For misfires, say which camera, browser and light you had.
