import test from 'node:test';
import assert from 'node:assert/strict';
import { Wake } from '../dist/test/wake.js';
const f = (t, pose) => ({ t, aspect: 1, hands: pose ? [{ pose }] : [] });
test('asleep until an open hand is shown, then dozes off', () => {
  const w = new Wake(); assert.equal(w.awake(0), false); w.frame(f(1, 'fist')); w.frame(f(500, 'fist')); assert.equal(w.awake(500), false);
  w.frame(f(1000, 'open')); assert.equal(w.frame(f(1100, 'open')), false); assert.equal(w.frame(f(1260, 'open')), true); assert.equal(w.frame(f(1300, 'open')), false, 'says it once');
  assert.ok(w.awake(9000)); w.used(9000); assert.ok(w.awake(18_000)); assert.equal(w.awake(19_500), false);
});
test('a flash of an open hand is not enough', () => { const w = new Wake(); w.frame(f(1, 'open')); w.frame(f(50, 'fist')); w.frame(f(300, 'open')); assert.equal(w.awake(300), false); });
test('can be turned off', () => { const w = new Wake(); w.on = false; assert.ok(w.awake(0)); });
