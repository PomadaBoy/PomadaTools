// Unit tests for the clash check's measuring (src/body.js, src/clash.js): how deep two Elements
// go into each other, how far apart they are, the height between them, and which pairs are looked at.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apart, crossings, inside, makeBody, nearest, ray } from '../src/body.js';
import { prism } from './rooms-sample.mjs';
import { boxesMeet, candidates, crossLines, measure, overlap } from '../src/clash.js';

const FACES = [[0, 2, 1, 0, 3, 2], [4, 5, 6, 4, 6, 7], [0, 1, 5, 0, 5, 4], [1, 2, 6, 1, 6, 5], [2, 3, 7, 2, 7, 6], [3, 0, 4, 3, 4, 7]].flat();
const turnY = (a, [x, y, z]) => [Math.cos(a) * x - Math.sin(a) * z, y, Math.sin(a) * x + Math.cos(a) * z];
const corners = (x0, y0, z0, x1, y1, z1) => [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
/** A box's mesh, turned about the vertical (or by any turn). */
const mesh = (b, turn = 0) => ({ positions: Float64Array.from(corners(...b).flatMap((p) => (typeof turn === 'function' ? turn(p) : turnY(turn, p)))), index: Uint32Array.from(FACES) });
const box = (b, turn) => makeBody([mesh(b, turn)]);
/** A round bar along x. */
function bar(x, y, z, r, l, n = 24) {
  const p = [], t = [];
  for (const e of [0, 1]) for (let i = 0; i < n; i++) p.push(x + e * l, y + r * Math.cos((2 * Math.PI * i) / n), z + r * Math.sin((2 * Math.PI * i) / n));
  p.push(x, y, z, x + l, y, z);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; t.push(i, j, n + i, j, n + j, n + i, 2 * n, j, i, 2 * n + 1, n + i, n + j); }
  return makeBody([{ positions: Float64Array.from(p), index: Uint32Array.from(t) }]);
}
/** An open surface: a terrain of 1 m squares, 20 x 20 m about 0, 0, height(x, z). */
function terrain(height) {
  const n = 20, p = [], t = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) p.push(i - 10, height(i - 10, j - 10), j - 10);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j; t.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1); }
  return makeBody([{ positions: Float64Array.from(p), index: Uint32Array.from(t) }]);
}
/** Millimetres, to 0.1; null: no Clash. */
const mm = (r) => (r ? (r.value == null ? 'cross' : Math.round(r.value * 1e4) / 10) : null);

test('a Body: its volume, whether it has an inside, points in and out, the first side met, the nearest point; mirrored and inside-out meshes too', () => {
  const b = box([0, 0, 0, 2, 3, 0.5]);
  assert.equal(b.solid, true);
  assert.ok(Math.abs(b.volume - 3) < 1e-9);
  assert.deepEqual(b.box, [0, 0, 0, 2, 3, 0.5]);
  assert.equal(inside(b, 1, 1, 0.25), true);
  assert.equal(inside(b, 1, 1, 0.75), false);
  assert.equal(ray(b, 1, 1, 0.25, 0, 0, 1), 0.25);
  assert.equal(ray(b, 1, 1, -1, 0, 0, -1), Infinity);
  assert.equal(nearest(b, 1, 1, 0.4).toFixed(9), '0.100000000');
  assert.equal(nearest(b, 3, 4, 0.5).toFixed(9), Math.SQRT2.toFixed(9), 'to a corner line');
  // a mirrored instance, and a mesh drawn inside out
  const mirrored = makeBody([{ ...mesh([0, 0, 0, 2, 3, 0.5]), matrix: [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }]);
  assert.deepEqual([mirrored.solid, inside(mirrored, -1, 1, 0.25), mirrored.box[0]], [true, true, -2]);
  const m = mesh([0, 0, 0, 2, 3, 0.5]), out = makeBody([{ ...m, index: m.index.map((_, i) => m.index[3 * Math.floor(i / 3) + [0, 2, 1][i % 3]]) }]);
  assert.equal(inside(out, 1, 1, 0.25), true);
  // a terrain has no inside; nothing drawn is no Body
  assert.equal(terrain(() => 0).solid, false);
  assert.equal(makeBody([{ positions: new Float32Array(0), index: null }]), null);
  assert.equal(terrain((x, z) => 0.02 * x * x + 0.1 * z).solid, false, 'nor one that has hills');
  // one mesh of two mirrored: both the right way out
  const both = makeBody([mesh([0, 0, 0, 1, 1, 1]), { ...mesh([-3, 0, 0, -2, 1, 1]), matrix: [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }]);
  assert.ok(Math.abs(both.volume - 2) < 1e-9 && inside(both, 0.5, 0.5, 0.5) && inside(both, 2.5, 0.5, 0.5));
  // the pieces of a surface: two bars of a set
  assert.equal(bar(0, 0, 0, 0.05, 1).pieces.big.length, 1);
  assert.equal(makeBody([mesh([0, 0, 0, 1, 1, 1]), mesh([2, 0, 0, 3, 1, 1])]).pieces.big.length, 2);
});

test('how deep: a beam in a wall, walls that cross, a slab’s edge, the same wall twice, one inside the other; straight and turned', () => {
  for (const turn of [0, 0.3, Math.PI / 4]) {
    const wall = box([0, 0, 0, 5, 3, 0.2], turn), of = (b, limit = 0.001) => mm(overlap(box(b, turn), wall, limit));
    assert.equal(of([1, 2, 0.18, 1.3, 2.5, 4]), 20, `a beam's end 20 mm in it, turned ${turn}`);
    assert.equal(of([1, 2, 0.195, 1.3, 2.5, 4], 0.01), null, 'less than the limit');
    assert.equal(of([1, 2, 0.19, 1.3, 2.5, 4], 0.01), 10, 'just the limit');
    assert.equal(of([1, 2, -4, 1.3, 2.5, 0.01], 0.01), 10, 'from the other side too');
    assert.equal(of([-1, 1, -1, 6, 1.25, 3]), 125, 'a slab through it: the middle of the slab');
    assert.equal(of([-1, 1, 0.195, 6, 1.25, 3]), 5, 'a slab beside it, 5 mm in');
    assert.equal(of([0, 0, 0, 5, 3, 0.2]), 100, 'the same wall twice');
    assert.equal(of([4.7, 0, 0, 9, 3, 0.2]), 100, 'in one line, 300 mm in common');
    assert.equal(of([1, 1, 0.05, 1.02, 2, 0.07]), 70, 'a bar inside it: how deep it lies');
    assert.equal(of([1, 1, -1, 1.005, 2, 1]), 100, 'a plate of 5 mm through it');
    assert.equal(of([0.5, 0.5, 0, 3, 2, 0.01]), 10, 'a finish in its face');
    // what only touches is none
    assert.equal(of([1, 2, 0.2, 1.3, 2.5, 4]), null, 'against its face');
    assert.equal(of([-1, -0.3, -1, 6, 0, 3]), null, 'under it');
    assert.equal(of([5, 0, 0, 9, 3, 0.2]), null, 'end to end');
    assert.equal(of([5, 0, 0.2, 9, 3, 0.4]), null, 'edge to edge');
  }
});

test('the point given is in both, that deep in one of them; a round pipe through a wall, half in a slab, grazing it', () => {
  const wall = box([1, 0, -3, 1.2, 3, 3]), pipe = bar(0, 1, 0, 0.05, 3);
  const r = overlap(pipe, wall, 0.01);
  assert.equal(mm(r), 100);
  assert.ok(inside(wall, ...r.at) && inside(pipe, ...r.at));
  assert.ok(Math.abs(nearest(wall, ...r.at) - r.value) < 1e-5);
  // a thin board: the board is as deep in the pipe as the pipe is thick, near its middle
  assert.ok(Math.abs(overlap(pipe, box([1, 0, -3, 1.012, 3, 3]), 0.01).value - 0.05) < 0.001);
  assert.equal(mm(overlap(pipe, box([-1, 0, -1, 5, 1, 1]), 0.01)), 50);
  assert.equal(mm(overlap(bar(0, 1.047, 0, 0.05, 3), box([-1, 0, -1, 5, 1, 1]), 0.001)), 3, 'its lowest line, not a side of it');
  // either order gives the same
  assert.equal(mm(overlap(wall, pipe, 0.01)), 100);
});

test('an Element drawn as bodies in each other: what goes into it is found past the sides inside it', () => {
  // a beam of two bodies, one a hair lower and all along the other; the column under and in it, as wide
  const beam = makeBody([mesh([0, 2, 0, 10, 2.8, 0.8]), mesh([0, 1.9992, 0, 10, 2.0008, 0.8])]), column = box([4, -1, 0, 4.8, 2.8, 0.8]);
  assert.ok(overlap(beam, column, 0.01)?.value >= 0.3);
});

test('the deepest spot, not the first: a plate across a T, its flange long and thin, its stem thick', () => {
  const T = prism([[-6, 0], [6, 0], [6, 0.2], [5.8, 0.2], [5.8, 1.2], [5, 1.2], [5, 0.2], [-6, 0.2]], [], -2, 2);
  const r = overlap(makeBody([{ positions: T.positions, index: T.indices }]), box([-8, -3, -0.05, 8, 3, 0.05]), 0.01);
  assert.ok(r.value >= 0.4 - 1e-3, `${r.value} at ${r.at}`);
  assert.ok(r.at[0] > 5 && r.at[0] < 5.8, 'in the stem');
});

test('round its bends: a hooked bar cast in a slab is as deep as its hook', () => {
  // in by the top at x = 0, along, and down at x = 1: 20 mm thick, all of it in the slab
  const hook = prism([[0, -0.03], [0.98, -0.03], [0.98, -0.25], [1, -0.25], [1, -0.01], [0.02, -0.01], [0.02, 0.1], [0, 0.1]], [], 0, 0.02);
  const r = overlap(makeBody([{ positions: hook.positions, index: hook.indices }]), box([-3, -0.6, -3, 3, 0, 3]), 0.01);
  assert.equal(mm(r), 250);
  assert.ok(r.at[1] < -0.249 && r.at[0] > 0.97);
});

test('open surfaces: a terrain goes into a pier; over it and under it is none; two terrains that cross have no depth', () => {
  const flat = terrain(() => 0), pier = box([0.2, -2, 0.2, 1.2, 3, 1.2]);
  assert.equal(mm(overlap(pier, flat, 0.01)), 500, 'in the middle of the pier');
  assert.equal(mm(overlap(flat, pier, 0.01)), 500);
  assert.equal(overlap(box([-3, 2, -1, 3, 3, 1]), flat, 0.01), null);
  assert.equal(overlap(box([-3, -2, -1, 3, -1, 1]), flat, 0.01), null);
  assert.equal(mm(overlap(terrain((x) => 0.3 * x), flat, 0.01)), 'cross');
});

test('how far apart: faces, corners, touching, in each other; more than the limit is none', () => {
  const a = box([0, 0, 0, 1, 1, 1]), d = (b, limit = 0.05) => mm(measure(a, box(b), 'distance', limit));
  assert.equal(d([1.03, 0, 0.5, 2, 1, 1]), 30);
  assert.equal(d([1.06, 0, 0, 2, 1, 1]), null);
  assert.equal(d([1.03, 1.04, 0, 2, 2, 1], 0.06), 50, 'from edge to edge');
  assert.equal(d([1, 0, 0, 2, 1, 1]), 0, 'touching');
  assert.equal(d([0.9, 0.2, 0.2, 2, 0.8, 0.8]), -100, 'in it');
  const r = measure(a, box([1.03, 0, 0.5, 2, 1, 1]), 'distance', 0.05);
  assert.deepEqual([r.from[0], r.to[0].toFixed(2)], [1, '1.03']);
  // two bars that pass each other askew
  assert.ok(Math.abs(apart(bar(0, 0, 0, 0.05, 2), box([0.9, 0.08, -1, 1.1, 0.2, 1]), 1).d - 0.03) < 1e-9);
});

test('free height: straight up between a deck and a sloped road, wherever it is least; beside each other is none', () => {
  // the road climbs 1 in 10 along x; the deck's soffit is at 5 m
  const road = terrain((x) => 0.1 * x), deck = box([-2, 5, -20, 4, 6, 20]);
  const r = measure(deck, road, 'height', 4.7);
  assert.equal(r.value.toFixed(6), '4.600000');
  assert.deepEqual([r.from[0].toFixed(3), r.from[1], r.to[0].toFixed(3), r.to[1].toFixed(3)], ['4.000', 5, '4.000', '0.400']);
  assert.equal(measure(deck, road, 'height', 4.5), null);
  assert.equal(measure(road, deck, 'height', 4.7).value.toFixed(6), '4.600000', 'either order');
  assert.equal(measure(box([12, 1, 0, 14, 2, 1]), road, 'height', 4.5), null, 'beside the road');
  assert.equal(measure(box([0, -1, 0, 1, 2, 1]), road, 'height', 4.5).value, 0, 'through it');
  for (const turn of [0, 0.3]) assert.equal(measure(box([0, 3, 0, 5, 4, 5], turn), box([5, 0, 0, 9, 1, 5], turn), 'height', 4.5), null, `edge over edge, turned ${turn}`);
  assert.equal(boxesMeet([0, 9, 0, 1, 10, 1], [0, 0, 0, 1, 1, 1], 'height', 4.5) || boxesMeet([0, 0, 0, 1, 1, 1], [0, 9, 0, 1, 10, 1], 'height', 4.5), false, 'too high either way round');
});

test('random boxes, turned any way: the same as a count of points says', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const any = () => {   // a box with a turn of its own; own(p): a point in its frame
    const half = [0.1, 0.1, 0.1].map((v) => v + 0.9 * rnd()), c = [rnd(), rnd(), rnd()].map((v) => 1.6 * v), a = 6 * rnd(), b = 6 * rnd();
    const go = ([x, y, z]) => { const [p, q, r] = turnY(a, [x, y, z]); return [Math.cos(b) * p - Math.sin(b) * q + c[0], Math.sin(b) * p + Math.cos(b) * q + c[1], r + c[2]]; };
    const deep = ([x, y, z]) => { const [p, q, r] = [x - c[0], y - c[1], z - c[2]]; const o = turnY(-a, [Math.cos(b) * p + Math.sin(b) * q, -Math.sin(b) * p + Math.cos(b) * q, r]); return Math.min(...half.map((h, k) => h - Math.abs(o[k]))); };
    return { body: box([...half.map((h) => -h), ...half], go), deep };
  };
  let clashes = 0, low = 0;
  for (let n = 0; n < 300; n++) {
    const [a, b] = [any(), any()], r = overlap(a.body, b.body, 0.01);
    let most = 0;
    const lo = [0, 1, 2].map((k) => Math.max(a.body.box[k], b.body.box[k])), hi = [3, 4, 5].map((k) => Math.min(a.body.box[k], b.body.box[k]));
    if (lo.every((v, k) => v < hi[k])) for (let k = 0; k < 1500; k++) { const p = lo.map((v, i) => v + rnd() * (hi[i] - v)), d = [a.deep(p), b.deep(p)]; if (Math.min(...d) > 0) most = Math.max(most, ...d); }
    if (r) {
      clashes++;
      const d = [a.deep(r.at), b.deep(r.at)];
      assert.ok(Math.min(...d) > -1e-6, `${n}: the point is in both`);
      assert.ok(Math.abs(Math.max(...d) - r.value) < 2e-5, `${n}: that deep`);
      if (r.value < 0.98 * most) low++;
    } else assert.ok(most < 0.0102, `${n}: one ${most} m deep is missed`);
  }
  assert.ok(clashes > 100 && clashes < 290, String(clashes));
  assert.ok(low <= 0.05 * clashes, `${low} of ${clashes} are deeper somewhere else`);
});

test('the pairs looked at: those whose boxes allow it, each once, none with itself', () => {
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const boxes = Array.from({ length: 220 }, (_, i) => { const p = [20 * rnd(), 5 * rnd(), 20 * rnd()], s = i % 40 ? 1.5 : 18; return [...p, ...p.map((v) => v + s * rnd())]; });
  const A = boxes.map((_, i) => i).filter((i) => i % 2 || i < 40), B = boxes.map((_, i) => i).filter((i) => i % 2 === 0);
  for (const [kind, limit] of [['overlap', 0.05], ['distance', 0.4], ['height', 1]]) {
    const got = candidates(boxes, A, B, kind, limit), seen = new Set();
    for (let k = 0; k < got.length; k += 2) { assert.ok(A.includes(got[k]) && B.includes(got[k + 1])); seen.add([got[k], got[k + 1]].sort((x, y) => x - y).join()); }
    const want = new Set();
    for (const i of A) for (const j of B) if (i !== j && boxesMeet(boxes[i], boxes[j], kind, limit)) want.add([i, j].sort((x, y) => x - y).join());
    assert.equal(got.length / 2, want.size, `${kind}: each once`);
    assert.deepEqual([...seen].sort(), [...want].sort());
    assert.ok(want.size > 20);
  }
  // touching boxes cannot be an overlap, but are 0 apart
  assert.equal(boxesMeet([0, 0, 0, 1, 1, 1], [1, 0, 0, 2, 1, 1], 'overlap', 0.001), false);
  assert.equal(boxesMeet([0, 0, 0, 1, 1, 1], [1, 0, 0, 2, 1, 1], 'distance', 0.001), true);
});

test('the lines two Elements cross along, to draw', () => {
  const at = crossLines(box([0, 0, 0, 5, 3, 0.2]), box([1, 2, -1, 1.3, 2.5, 4]));
  assert.ok(at.length % 6 === 0);
  let length = 0;
  for (let k = 0; k < at.length; k += 6) length += Math.hypot(at[k + 3] - at[k], at[k + 4] - at[k + 1], at[k + 5] - at[k + 2]);
  assert.ok(Math.abs(length - 2 * 1.6) < 1e-3, 'around the beam on both faces of the wall');
  assert.equal(crossings(box([0, 0, 0, 1, 1, 1]), box([3, 0, 0, 4, 1, 1]), 100).n, 0);
});
