// Prints which sigils get mistaken for which. Run after changing the recogniser or the defaults.
import { loadCore, rng, sloppy, teachAll } from '../test/helpers.mjs';
const core = await loadCore(), book = teachAll(core), r = rng(11), N = 400; let tot = 0; const S = [], M = [], wrongS=[], wrongM=[];
for (const [i, s] of book.entries()) {
  const c = {};
  for (let k = 0; k < N; k++) { const f = core.find(sloppy(s.samples[0], r)); const id = book[f.cls]?.id; c[id] = (c[id] ?? 0) + 1; if (f.cls === i) { tot++; S.push(f.score); M.push(f.margin); } else { wrongS.push(f.score); wrongM.push(f.margin); } }
  console.log(s.id.padEnd(10), Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${(v / N * 100).toFixed(1)}%`).join(' '));
}
const q = (a, p) => a.sort((x, y) => x - y)[Math.floor(a.length * p)]?.toFixed(3);
console.log('accuracy', (tot / N / book.length * 100).toFixed(2), 'right score p2/p50', q(S, .02), q(S, .5), 'margin p2/p10/p50', q(M, .02), q(M,.1), q(M, .5), '| wrong score p50', q(wrongS, .5), 'margin p50/p90', q(wrongM, .5), q(wrongM,.9));

// Harder: very sloppy drawing, and random scribbles that should be refused.
const { CAST } = await import('../dist/test/spells.js');
const takes = f => f.cls >= 0 && f.score >= CAST.score && f.margin >= CAST.margin;
for (const k of [1.5, 2]) {
  let right = 0, wrong = 0, none = 0; const w = {};
  for (const [i, s] of book.entries()) for (let j = 0; j < N; j++) { const f = core.find(sloppy(s.samples[0], r, k)); if (!takes(f)) none++; else if (f.cls === i) right++; else { wrong++; const key = `${s.id}>${book[f.cls].id}`; w[key] = (w[key] ?? 0) + 1; } }
  const T = N * book.length; console.log(`sloppiness ${k}: right ${(right / T * 100).toFixed(1)}% refused ${(none / T * 100).toFixed(1)}% wrong ${(wrong / T * 100).toFixed(2)}%`, w);
}
let fired = 0; const hit = {};
for (let j = 0; j < 3000; j++) { let x = 0, y = 0, a = r() * 6.28; const p = []; let turn = (r() - .5) * .5; for (let i = 0; i < 60; i++) { if (r() < .12) turn = (r() - .5) * .9; a += turn; x += Math.cos(a) * .03; y += Math.sin(a) * .03; p.push({ x, y }); } const f = core.find(p); if (takes(f)) { fired++; const id = book[f.cls].id; hit[id] = (hit[id] ?? 0) + 1; } }
console.log(`random scribbles that fired: ${(fired / 30).toFixed(1)}%`, hit);
