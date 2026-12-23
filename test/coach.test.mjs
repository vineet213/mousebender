import test from 'node:test';
import assert from 'node:assert/strict';
import { advice } from '../dist/test/coach.js';
const hand = o => ({ hands: [{ scale: 0.2, pinching: false, pts: [{ x: 0.5, y: 0.5 }], ...o }] });
test('the coach says the most useful thing first', () => {
  assert.match(advice(null, 2000, false), /Can't see/); assert.match(advice(null, 100, false), /Looking/);
  assert.match(advice(hand({ scale: 0.5 }), 0, false), /Too close/); assert.match(advice(hand({ pts: [{ x: 0.99, y: 0.5 }] }), 0, false), /leaving/);
  assert.match(advice(hand({ pinching: true }), 0, false), /Drawing/); assert.match(advice(hand({}), 0, false), /Ready/); assert.equal(advice(hand({}), 0, true), 'Paused');
});
