<div align="center">

# Mousebender

**Draw shapes in the air to control your browser.**

Pinch, draw a Y, and YouTube opens. Hold up a palm and the video pauses. Swipe and the slide changes.<br>
It needs a normal webcam, and your video never leaves your computer.

**[Try it in your browser](https://vineet213.github.io/mousebender/)** · [Get the extension](../../releases/latest)

![Drawing a glowing Y and a star, then opening a hidden scene](docs/media/demo.gif)

</div>

## What you can do

| Your hand | In the browser extension |
|---|---|
| ✋ Show an open palm for a moment | Wake it up. It ignores you until then |
| 🤏 Pinch, draw a shape, let go | Cast a sigil: open a site, switch tabs, reload and more |
| ✊ Move a fist up or down | Scroll |
| ✋ Hold a palm still | Play or pause |
| 👋 Swipe an open hand | Change slides, skip in a playing video, or switch tabs |
| ✌️ Raise or lower two fingers | Volume |
| 👍 Hold a thumbs up | Mute |
| ☝️ Point | Laser dot |

**Teach it your own.** Draw any shape three times and give it a job.

### The playground

It comes with the extension, [runs as a website too](https://vineet213.github.io/mousebender/), and works with a mouse or finger if you have no camera.

- **Cast:** practise sigils in live, swirling ink.
- **Draw:** an air whiteboard. Rough circles, boxes, triangles and lines tidy themselves.
- **Present:** open a PDF, swipe between slides, point with a laser and mark things up.
- **Duel:** break falling runes by drawing them before they land.
- Something else. Try crossing your fingers.

## Install the extension

Works in Chrome, Edge, Brave and other Chromium browsers, version 116 or newer.

1. Download `mousebender-extension.zip` from the [latest release](../../releases/latest) and unzip it.
2. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`) and turn on **Developer mode**.
3. Choose **Load unpacked** and pick the unzipped folder.
4. Follow the three steps on the page that opens.

Then press **Alt+Shift+M** to turn it on or off.

## Windows app (early)

A version for all of Windows, not only the browser, is being built on the [`desktop`](../../tree/desktop) branch. It has no release yet.

## Private by design

- Hand tracking runs on your device. There is no server, account or analytics.
- The hand-tracking library, MediaPipe, reports usage to Google by default. **Mousebender removes that**, and its build fails if a new version brings it back.
- The camera turns itself off after ten minutes without a hand.
- Website access is optional, and only the tab in front is told where your hand is.

Details and permissions: [SECURITY.md](SECURITY.md).

## How it works

A worker finds your hand, then a 55 KB Rust module steadies it and matches what you draw using dynamic time warping. WebGL 2 does the ink. No machine learning is trained on you, and one example is enough to recognise a shape.

The full story, with measurements: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Build it

```sh
npm install
npm run build     # makes dist/web and dist/extension
npm run dev       # playground at http://localhost:47217
npm test
```

Needs Node 22 or newer. Rust is only needed to change `core/`. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Good to know

- Good light on your hand helps more than a better camera.
- Extensions can't run on browser settings pages, the web store or the built-in PDF viewer. Tab sigils still work there.
- Browsers don't let a gesture enter full screen, so press that button yourself.

## Licence

[MIT](LICENSE). Uses MediaPipe, PDF.js and two open fonts: see [THIRD_PARTY.md](THIRD_PARTY.md).
