import test from 'node:test';
import assert from 'node:assert/strict';
import { Gestures, toScreen } from '../dist/test/gestures.js';

const hand = o => ({ slot: 0, pts: [], pose: 'none', pinching: false, pinch: 0, scale: 0.2, cursor: { x: 0.5, y: 0.5 }, velocity: { x: 0, y: 0 }, palm: { x: 0.5, y: 0.5 }, index: { x: 0.5, y: 0.5 }, ...o });
function run(frames) {
  const log = []; const say = n => (...a) => log.push([n, ...a]);
  const g = new Gestures(Object.fromEntries(['strokeStart', 'strokeMove', 'strokeEnd', 'point', 'scroll', 'dial', 'swipe', 'hold'].map(n => [n, say(n)])));
  frames.forEach((h, i) => g.frame({ t: 1000 + i * 33, aspect: 4 / 3, hands: h ? [].concat(h).map(hand) : [] }));
  return log;
}
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const names = log => log.map(l => l[0]);

test('pinching draws and letting go finishes', () => {
  const log = run([...many(5, () => ({ pose: 'none' })), ...many(20, i => ({ pinching: true, cursor: { x: 0.6 - i * 0.01, y: 0.5 } })), ...many(5, () => ({ pose: 'open' }))]);
  assert.equal(names(log).filter(n => n === 'strokeStart').length, 1);
  const end = log.find(l => l[0] === 'strokeEnd');
  assert.equal(end[2], true);
  assert.ok(end[1].length >= 16 && end[1].length < 20, 'the opening twitch is trimmed');
  assert.ok(end[1].at(-1).x > end[1][0].x, 'mirrored: moving camera-left goes screen-right');
});
test('losing the hand never casts', () => {
  const log = run([...many(20, i => ({ pinching: true, cursor: { x: 0.6 - i * 0.01, y: 0.5 } })), ...many(12, () => null)]);
  assert.equal(log.find(l => l[0] === 'strokeEnd')[2], false);
});
test('a dropped frame or two does not break a stroke', () => {
  const p = i => ({ pinching: true, cursor: { x: 0.6 - i * 0.01, y: 0.5 } });
  const log = run([...many(10, p), null, null, ...many(10, i => p(i + 12)), { pose: 'open' }]);
  assert.equal(names(log).filter(n => n === 'strokeStart').length, 1);
});
test('a still open palm fires once; a moving one does not', () => {
  assert.equal(run(many(60, () => ({ pose: 'open' }))).filter(l => l[0] === 'hold').length, 1);
  assert.equal(run(many(60, i => ({ pose: 'open', palm: { x: 0.5, y: 0.2 + 0.1 * (i % 6) } }))).filter(l => l[0] === 'hold').length, 0);
});
test('a swipe fires once, in the right direction, and ignores the way back', () => {
  const go = many(8, i => ({ pose: 'open', palm: { x: 0.7 - i * 0.055, y: 0.5 } }));
  const log = run([...go, ...[...go].reverse()]).filter(l => l[0] === 'swipe');
  assert.deepEqual(log, [['swipe', 'right']]);
});
test('one missed frame does not cut a stroke in two', () => {
  const p = i => ({ pinching: true, cursor: { x: 0.6 - i * 0.005, y: 0.5 } });
  const log = run([...many(15, p), { pose: 'none' }, ...many(15, i => p(i + 16)), ...many(5, () => ({ pose: 'open' }))]);
  assert.deepEqual(names(log).filter(n => /Start|End/.test(n)), ['strokeStart', 'strokeEnd']);
});
test('a resting fist that sways does not scroll', () => assert.equal(run(many(60, i => ({ pose: 'fist', palm: { x: 0.5, y: 0.5 + 0.01 * Math.sin(i / 5) } }))).length, 0));
test('a palm resting after a swipe is not a hold', () => {
  const log = run([...many(8, i => ({ pose: 'open', palm: { x: 0.7 - i * 0.055, y: 0.5 } })), ...many(90, () => ({ pose: 'open', palm: { x: 0.315, y: 0.5 } }))]);
  assert.deepEqual(names(log).filter(n => n === 'swipe' || n === 'hold'), ['swipe']);
});
test('a pose that flickers does not fire twice', () => {
  const log = run([...many(40, () => ({ pose: 'crossed' })), ...many(3, () => ({ pose: 'none' })), ...many(60, () => ({ pose: 'crossed' }))]);
  assert.equal(names(log).filter(n => n === 'hold').length, 1);
});
test('hold rings always go away', () => {
  for (const after of [many(3, () => ({ pinching: true })), many(12, () => null), many(3, () => ({ pose: 'fist' }))]) {
    const rings = []; const g = new Gestures({ holding: (_p, a) => rings.push(a) });
    [...many(10, () => ({ pose: 'open' })), ...after].forEach((h, i) => g.frame({ t: 1000 + i * 33, aspect: 4 / 3, hands: h ? [hand(h)] : [] }));
    assert.ok(Math.max(...rings) > 0.2); assert.equal(rings.at(-1), 0);
  }
});
test('letting go of strokes keeps a held sign from firing again', () => {
  let n = 0; const g = new Gestures({ hold: () => { n++; g.release(); } });
  for (let i = 0; i < 120; i++) g.frame({ t: 1000 + i * 33, aspect: 4 / 3, hands: [hand({ pose: 'crossed' })] });
  assert.equal(n, 1);
});
test('a fist scrolls and nothing else', () => {
  const log = run(many(20, i => ({ pose: 'fist', palm: { x: 0.5, y: 0.3 + i * 0.01 } })));
  assert.ok(log.length > 5 && log.every(l => l[0] === 'scroll' && l[1] > 0));
});
test('pointing starts and stops cleanly', () => {
  const log = run([...many(5, () => ({ pose: 'point' })), ...many(3, () => ({ pose: 'fist' }))]).filter(l => l[0] === 'point');
  assert.equal(log.at(-1)[1], null);
  assert.equal(log.filter(l => l[1] === null).length, 1);
});
test('right after a cast, other gestures wait', () => {
  const log = run([...many(10, i => ({ pinching: true, cursor: { x: 0.5 - i * 0.01, y: 0.5 } })), ...many(12, () => ({ pose: 'open' }))]);
  assert.ok(!names(log).includes('hold'));
});
test('reset closes any open stroke', () => {
  let ended = null; const g = new Gestures({ strokeEnd: (_p, ok) => { ended = ok; } });
  g.frame({ t: 1, aspect: 1, hands: [hand({ pinching: true })] }); g.reset();
  assert.equal(ended, false);
});
test('screen mapping stays in bounds', () => {
  for (const p of [{ x: -5, y: 9 }, { x: 5, y: -9 }]) { const s = toScreen(p); assert.ok(s.x >= 0 && s.x <= 1 && s.y >= 0 && s.y <= 1); }
});
