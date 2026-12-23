import test from 'node:test';
import assert from 'node:assert/strict';
import { Mouse } from '../dist/test/mouse.js';
import { cleanOptions } from '../dist/test/commands.js';

const base = { slot: 0, pts: [], pose: 'none', pinching: false, pinch: 0, scale: 0.2, velocity: { x: 0, y: 0 }, palm: { x: 0.5, y: 0.5 } };
const at = (x, y, o) => ({ ...base, index: { x, y }, cursor: { x, y }, ...o });
function run(frames, dt = 33) {
  const log = []; const say = n => (...a) => log.push([n, ...a]);
  const m = new Mouse({ move: say('move'), click: say('click'), right: say('right'), down: say('down'), up: say('up') });
  frames.forEach((h, i) => m.frame({ t: 1000 + i * dt, aspect: 4 / 3, hands: h ? [].concat(h) : [] }));
  return { log, names: log.map(l => l[0]).filter(n => n !== 'move'), x: log.filter(l => l[0] === 'move').reduce((a, l) => a + l[1], 0) };
}
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const point = (x, y = 0.5) => at(x, y, { pose: 'point' }), pinch = (x, y = 0.5) => at(x, y, { pinching: true });

test('pointing moves the pointer, mirrored', () => assert.ok(run(many(20, i => point(0.7 - i * 0.01))).x > 0.2));
test('a small tremble barely moves it', () => { const r = run(many(90, i => point(0.5 + (i % 2) * 0.0006))); assert.ok(Math.max(...r.log.map(l => Math.abs(l[1]))) < 0.001); });
test('fast movement travels further than slow movement over the same distance', () => { const fast = run(many(6, i => point(0.7 - i * 0.05))).x, slow = run(many(101, i => point(0.7 - i * 0.0025))).x; assert.ok(fast > slow * 2, `${fast} ${slow}`); });
test('a pinch clicks once, on release', () => { assert.deepEqual(run([...many(5, () => pinch(0.5)), ...many(5, () => point(0.5))]).names, ['click']); assert.deepEqual(run(many(5, () => pinch(0.5))).names, []); });
test('the click lands where you aimed, not where the pinch pulled you', () => {
  const steady = many(10, () => point(0.5)), nudge = many(3, i => point(0.5 - (i + 1) * 0.01)); const r = run([...steady, ...nudge, ...many(4, () => pinch(0.45)), ...many(5, () => point(0.45))]);
  assert.ok(Math.abs(r.x) < 1e-9, `off by ${r.x}`); assert.deepEqual(r.names, ['click']);
});
test('pinch and move drags, then lets go', () => { const r = run([...many(4, () => pinch(0.6)), ...many(12, i => pinch(0.6 - i * 0.02)), ...many(5, () => point(0.4))]); assert.deepEqual(r.names, ['down', 'up']); assert.ok(r.x > 0.1); });
test('pinch and stay right-clicks, with no left click', () => assert.deepEqual(run([...many(40, () => pinch(0.5)), ...many(5, () => point(0.5))]).names, ['right']));
test('losing the hand releases a drag and never clicks', () => {
  assert.deepEqual(run([...many(14, i => pinch(0.6 - i * 0.02)), ...many(12, () => null)]).names, ['down', 'up']);
  assert.deepEqual(run([...many(4, () => pinch(0.5)), ...many(12, () => null)]).names, []);
});
test('two quick pinches click twice in the same place', () => { const r = run([...many(3, () => pinch(0.5)), ...many(5, i => point(0.5 - i * 0.01)), ...many(3, () => pinch(0.46)), ...many(5, () => point(0.46))]); assert.deepEqual(r.names, ['click', 'click']); assert.equal(r.x, 0); });
test('a second hand cannot take over', () => { const other = { ...pinch(0.2), slot: 1 }; assert.deepEqual(run(many(20, i => [other, point(0.6 - i * 0.01)].slice(i ? 0 : 1))).names, []); });
test('other poses lift the finger, so nothing jumps', () => assert.equal(run([point(0.5), ...many(10, i => at(0.5 + i * 0.03, 0.5, { pose: 'open' })), point(0.8)]).x, 0));
test('saved choices are rebuilt from known actions only', () => {
  const o = cleanOptions({ speed: 99, choices: { y: { action: 'open', url: 'file:///c:/windows/system32/cmd.exe' }, g: { action: 'format' }, m: { action: 'mute' }, evil: { action: 'play' } } });
  assert.equal(o.speed, 1); assert.equal(o.choices.y.url, 'https://www.youtube.com/'); assert.equal(o.choices.g.action, 'open'); assert.equal(o.choices.m.action, 'mute'); assert.ok(!('evil' in o.choices));
});
test('a missed frame does not become a second click or drop a drag', () => {
  assert.deepEqual(run([...many(4, () => pinch(0.5)), point(0.5), ...many(4, () => pinch(0.5)), ...many(5, () => point(0.5))]).names, ['click']);
  assert.deepEqual(run([...many(14, i => pinch(0.7 - i * 0.02)), point(0.42), ...many(6, i => pinch(0.42 - i * 0.02)), ...many(5, () => point(0.3))]).names, ['down', 'up']);
});
test('a long pinch can be called off before the right-click', () => assert.deepEqual(run([...many(19, () => pinch(0.5)), ...many(5, () => point(0.5))]).names, []));
