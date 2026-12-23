# Security and privacy

## What leaves your device

Nothing that Mousebender collects. There is no server, account, analytics or error reporting.

- Video is read in memory and thrown away frame by frame. It is never recorded.
- Drawings, slides and your spellbook stay in your browser.
- MediaPipe, the library that finds hands, reports usage to a Google server by default. The build removes that code and stops if a new version no longer matches the patch. Separately, the security policy blocks the page and its workers from connecting to any other server.
- Opening a site from a sigil visits that site, as a normal link would.

You can check: open the Network tab while the camera is on.

## Extension permissions

| Permission | Why |
|---|---|
| `offscreen` | Keeps the camera page running while you use other tabs |
| `storage` | Saves your spellbook and settings on this device |
| `scripting` | Adds the trail, laser and controls to sites you allow |
| `sessions` | Reopens a closed tab |
| Access to websites (optional) | Needed to scroll and control pages. Tab sigils work without it |

Only the tab in front, on a site you allowed, is told where your hand is. Other tabs get nothing.

## Reporting a problem

Please use **Security → Report a vulnerability** on GitHub rather than a public issue.
