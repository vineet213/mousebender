import test from 'node:test';
import assert from 'node:assert/strict';
import { CAST, LIMITS, cleanBook, cleanSpell, defaults, exportPack, importPack, safeUrl, toSample } from '../dist/test/spells.js';
import { loadCore, rng, sloppy, teachAll } from './helpers.mjs';

const core = await loadCore();
const takes = f => f.cls >= 0 && f.score >= CAST.score && f.margin >= CAST.margin;

test('every built-in sigil is recognised from messy drawing', () => {
  const book = teachAll(core), r = rng(99);
  for (const [i, s] of book.entries()) {
    let ok = 0, wrong = 0;
    for (let k = 0; k < 150; k++) { const f = core.find(sloppy(s.samples[0], r)); if (takes(f)) f.cls === i ? ok++ : wrong++; }
    assert.ok(ok / 150 >= 0.97, `${s.id}: ${ok}/150`);
    assert.equal(wrong, 0, `${s.id} was mistaken for another sigil`);
  }
});
test('random scribbles rarely do anything', () => {
  teachAll(core); const r = rng(3); let fired = 0;
  for (let j = 0; j < 1500; j++) {
    let x = 0, y = 0, a = r() * 6.28, u = 0; const p = [];
    for (let i = 0; i < 60; i++) { if (r() < 0.12) u = (r() - 0.5) * 0.9; a += u; x += Math.cos(a); y += Math.sin(a); p.push({ x, y }); }
    if (takes(core.find(p))) fired++;
  }
  assert.ok(fired / 1500 < 0.03, `${fired}/1500`);
});
test('a new sigil works after three examples', () => {
  const r = rng(8), bolt = [0.6, 0, 0.2, 0.55, 0.7, 0.5, 0.3, 1.1];
  const mine = { id: 'bolt', name: 'Bolt', action: 'mute', hue: 0.2, samples: [0, 1, 2].map(() => toSample(sloppy(bolt, r, 0.7))) };
  const book = teachAll(core, [...defaults(), mine]);
  let ok = 0; for (let k = 0; k < 200; k++) { const f = core.find(sloppy(bolt, r)); if (takes(f) && book[f.cls].id === 'bolt') ok++; }
  assert.ok(ok >= 190, `${ok}/200`);
});
test('links: only plain web addresses', () => {
  assert.equal(safeUrl('github.com'), 'https://github.com/');
  assert.equal(safeUrl('localhost:3000/x'), 'https://localhost:3000/x');
  for (const bad of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'chrome://settings', 'https://google.com@evil.com', 'https://', '', null, 7, 'https://a.com/' + 'x'.repeat(3000)])
    assert.equal(safeUrl(bad), null, String(bad));
});
test('damaged or hostile spell data is refused', () => {
  const good = defaults()[0];
  assert.ok(cleanSpell(good));
  for (const patch of [{ id: '<img>' }, { id: '__proto__' }, { action: 'constructor' }, { action: 'format-disk' }, { name: '' }, { name: '\u202E\u200B' }, { samples: [] }, { samples: [[1, 2, 3]] }, { samples: [[NaN, 1, 2, 3]] }, { samples: [Array(5000).fill(1)] }, { action: 'open' }, { action: 'open', url: 'javascript:1' }])
    assert.equal(cleanSpell({ ...good, ...patch }), null, JSON.stringify(patch).slice(0, 60));
  assert.equal(cleanBook([good, good]), null, 'duplicate ids');
  assert.equal(cleanBook(Array(LIMITS.spells + 1).fill(good)), null);
  assert.ok(!('evil' in cleanSpell({ ...good, evil: 1 })));
});
test('packs survive a round trip and fail safely', () => {
  const back = importPack(exportPack(defaults()));
  assert.equal(back.length, defaults().filter(s => !s.hidden).length);
  assert.ok(back.every(s => !s.builtin && !s.hidden));
  for (const t of ['', 'null', '{}', '[]', '{"mousebender":1,"spells":[{"id":"a"}]}', 'x'.repeat(LIMITS.file + 1)]) assert.throws(() => importPack(t));
});
