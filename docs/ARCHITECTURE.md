# How Mousebender works

```mermaid
flowchart LR
  cam[Camera] -->|newest frame only| worker[Worker: MediaPipe]
  worker -->|21 points per hand| core[Rust: smooth, pose, pinch]
  core --> gestures[Gestures: intent]
  gestures -->|stroke| dtw[Rust: match sigil]
  gestures -->|scroll, swipe, hold| action[Action]
  dtw --> action
  action --> page[Page or browser tab]
```

## Keeping it quick

- **Off the main thread.** Hand finding runs in a worker, so drawing never waits for it.
- **Newest frame wins.** While a frame is being read, later ones are dropped. A queue would add lag that never goes away.
- **Rests when idle.** With no hand in view for 2.5 seconds, it checks 6 times a second.
- **Falls back.** Software-only graphics are far slower than the processor for this, so it picks the processor, and switches mid-session if the graphics path crawls.
- **Hides the last bit of delay.** The drawn hand leans up to 18 ms ahead along its own motion.
- **Adapts.** If the page can't hold about 38 frames a second, the ink simulation drops resolution in two steps.

## Keeping it steady

- **One Euro filter** on all 42 coordinates: heavy smoothing when still, almost none when fast. The tests hold it under 25 ms of added lag in fast motion.
- **Hysteresis.** A pinch closes at 27% of palm size and opens at 46%, so it doesn't flicker.
- **Three-frame vote** before a pose changes.
- **Trimmed endings.** The last 55 ms of a stroke are the fingers opening, so they're cut.

## Recognising sigils

Each stroke becomes 40 even points. It is compared with every example using dynamic time warping over direction and position, forwards, backwards and leaning about 11° either way. Closed shapes may start anywhere. Loop count, openness and proportions add penalties, which is what separates a spiral from a circle.

A cast needs a score of 0.68 and a lead of 0.035 over the runner-up. Run `node scripts/confusion.mjs` after changing anything here. On simulated drawings with the current settings:

| Input | Recognised | Refused | Wrong sigil |
|---|---|---|---|
| Messy | 100.0% | 0.0% | 0.00% |
| Very messy | 98.4% | 1.6% | 0.00% |
| Barely legible | 88.7% | 11.1% | 0.21% |

These are computer-made scrawls, not a study with people. Real accuracy depends on your camera and light.

## The extension

| Part | Job | Sees the camera? |
|---|---|---|
| `offscreen.ts` | Hidden page: camera, tracking, recognition | Yes |
| `background.ts` | On/off, permissions, tab actions | No |
| `content.ts` | Trail, laser, scrolling, players, slides | Only finished positions |
| `popup.ts`, `options.ts` | Controls and spellbook | No (settings asks for permission) |
| `app.html` | The same playground as the website, offline | Yes, when you start it there |

Tab actions are accepted only from the hidden camera page. Web pages can ask one thing: whether the extension is on.
