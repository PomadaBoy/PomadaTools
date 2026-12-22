// Unit tests for the clash check's measuring (src/body.js, src/clash.js): how deep two Elements
// go into each other, how far apart they are, the height between them, and which pairs are looked at.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apart, crossings, inside, leaves, makeBody, nearest, ray } from '../src/body.js';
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

/** A prism's mesh along z, moved by f. */
const solid = (outline, holes, z0, z1, f = (p) => p) => { const m = prism(outline, holes, z0, z1), p = [...m.positions]; return { positions: Float64Array.from(p.flatMap((_, i) => (i % 3 ? [] : f(p.slice(i, i + 3))))), index: m.indices }; };
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const round = (r, n = 24) => Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]);
/** An I section, h x b, its web and flanges t and f thick. */
const section = (h, b, t, f) => [[-b / 2, -h / 2], [b / 2, -h / 2], [b / 2, f - h / 2], [t / 2, f - h / 2], [t / 2, h / 2 - f], [b / 2, h / 2 - f], [b / 2, h / 2], [-b / 2, h / 2], [-b / 2, h / 2 - f], [-t / 2, h / 2 - f], [-t / 2, f - h / 2], [-b / 2, f - h / 2]];

test('something thin gone right through counts whatever the limit, and says how thick it is; a bite in it, or a snug fit, does not', () => {
  for (const turn of [0, 0.4]) {
    const all = (p) => turnY(turn, p), then = (f) => (p) => all(f(p)), made = (...m) => makeBody(m), about = (a) => (p) => turnY(a, p);
    const said = (a, b, limit = 0.01) => {
      const [r, back] = [overlap(a, b, limit), overlap(b, a, limit)];
      assert.equal(!!r, !!back, 'either order');
      if (r) assert.ok(inside(a, ...r.at) && (!b.solid || inside(b, ...r.at)), 'the point is in both');
      return r ? `${r.through ? 'through ' : ''}${Math.round(r.value * 1000)}` : null;
    };
    const beam = section(0.3, 0.15, 0.0071, 0.0107), one = made(solid(beam, [], -2, 2, all)), tube = [round(0.05), [round(0.046)]];
    const plate = (t, z = 0) => made(solid(rect(-1, -1, 1, 1), [], z, z + t, all));
    assert.equal(said(one, made(solid(beam, [], -2, 2, then(about(Math.PI / 2))))), 'through 11', `two beams that cross, turned ${turn}`);
    assert.equal(said(one, made(solid(beam, [], -2, 2, then(about(0.5))))), 'through 11', 'askew');
    assert.equal(said(one, made(solid(beam, [], -2, 2, all))), 'through 11', 'the same beam twice');
    assert.equal(said(one, made(solid(...tube, -1, 1, then(about(Math.PI / 2))))), 'through 7', 'a pipe through its web');
    assert.equal(said(one, made(solid(...tube, -1, 1, then(about(0.8))))), 'through 7');
    for (const a of [0, 1.05, 1.4]) assert.equal(said(plate(0.008), made(solid(round(0.004), [], -0.3, 0.3, then(about(a))))), 'through 8', `a rod through a plate, ${a} aslant`);
    assert.equal(said(plate(0.008), made(solid(round(0.007), [], -0.3, 0.3, all))), 'through 8', 'a rod thicker than the plate: the plate is what is gone through');
    assert.equal(said(plate(0.0125), plate(0.0125)), 'through 13', 'the same board twice');
    assert.equal(said(plate(0.012), made(solid(rect(-0.1, -0.1, 0.1, 0.1), [], 0.003, 0.009, all))), 'through 12', 'a plate all in another');
    assert.equal(said(plate(0.06), made(solid(round(0.02), [], -1, 1, all)), 0.05), 'through 60', 'a wall is thin too, for a limit of 50 mm');
    // an open surface: a sheet through a plate, a few mm into it, all in it
    const sheet = (...p) => makeBody([{ positions: Float64Array.from(p.flatMap(all)), index: [0, 1, 2, 0, 2, 3] }]);
    assert.equal(said(plate(0.008), sheet([0, -0.5, -1], [0, 0.5, -1], [0, 0.5, 1], [0, -0.5, 1])), 'through 8');
    assert.equal(said(plate(0.008), sheet([0, -0.5, 0.005], [0, 0.5, 0.005], [0, 0.5, 1], [0, -0.5, 1])), null);
    assert.equal(said(plate(0.008), sheet([-0.5, -0.5, 0.003], [0.5, -0.5, 0.003], [0.5, 0.5, 0.003], [-0.5, 0.5, 0.003])), null);
    // less than the limit frees them
    assert.equal(said(plate(0.008), plate(0.008, 0.007)), null, 'face to face, 1 mm in each other');
    assert.equal(said(plate(0.01), made(solid(rect(0.994, -0.5, 1.5, 0.5), [], -1, 1, all))), null, '6 mm into its edge');
    assert.equal(said(plate(0.01), made(solid(rect(0.988, -0.5, 1.5, 0.5), [], -1, 1, all))), '12', '12 mm');
    assert.equal(said(one, made(solid(rect(0.0005, -0.05, 0.2, 0.05), [], -0.05, -0.04, all))), null, 'a plate 3 mm into the web');
    assert.equal(said(one, made(solid(beam, [], -2, 2, then(([x, y, z]) => turnY(Math.PI / 2, [x, y + 0.292, z]))))), null, 'a beam on a beam, 8 mm into each other: all of neither');
    const light = section(0.3, 0.15, 0.0071, 0.008);
    assert.equal(said(made(solid(light, [], -2, 2, all)), made(solid(light, [], -2, 2, then(([x, y, z]) => turnY(Math.PI / 2, [x, y + 0.292, z]))))), null, 'all of a flange in the other: 8 mm up and it is out');
    // thick ones a few mm into each other on a slope, the lower one higher at its end: the line at the upper one's corner cuts that off, a hair thick
    for (const [deep, slope, along, across, at, half, long] of [[0.007, 0.005, 0.007, 0.001, 0.688, 0.074, 2], [0.005, 0.037, 0.013, 0.018, 0.697, 0.431, 2.2], [0.003, 0.029, 0.008, -0.009, 0.136, 0.257, 0.37], [0.006, -0.006, -0.019, -0.016, 0.739, 0.345, 0.33]]) {
      const wall = [[-4, -0.75], [4, -0.75], [4, 0], [-3, 0], [-3, 0.5], [-4, 0.5]], kerb = [[0, -deep], [long, slope * long - deep], [long, 0.3], [0, 0.3]];
      const leans = ([x, y, z]) => [x, y > -0.1 && y < 0.2 ? y + across * z + along * x : y, z], on = (p) => { const [x, y, z] = turnY(at, p); return [x, y + across * z + along * x, z]; };
      assert.equal(said(made(solid(wall, [], -4, 4, then(leans))), made(solid(kerb, [], -half, half, then(on)))), null, `${deep * 1000} mm into its top`);
    }
    // a sheet just under a thick slab's top: the sheet is the thin one
    assert.equal(said(made(solid(rect(-1, -0.75, 1, 0), [], -1, 1, all)), made(solid(rect(-0.4, -0.0085, 0.4, -0.0025), [], -0.4, 0.4, all))), 'through 6');
    // a nut a hair tighter than its bolt: stuck, but nowhere through
    assert.equal(said(made(solid(round(0.01), [], -0.2, 0.2, all)), made(solid(round(0.016, 6), [round(0.0094, 24)], 0, 0.02, all))), null);
  }
});

test('random thin boxes, turned any way: the same as moving one out of the other along every axis that may free it', () => {
  let seed = 4;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, limit = 0.01;
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const unit = (v) => { const l = Math.hypot(...v); return l < 1e-9 ? null : v.map((x) => x / l); };
  const any = (at) => {   // 2 to 600 mm a side
    const half = [0, 1, 2].map(() => 0.001 * 300 ** rnd()), u = unit([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]), v = unit(cross(u, [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5])), axes = rnd() < 0.3 ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : [u, v, cross(u, v)];
    const go = (p) => [0, 1, 2].map((k) => at[k] + p[0] * axes[0][k] + p[1] * axes[1][k] + p[2] * axes[2][k]);
    const along = (d) => { const c = dot(at, d), r = half.reduce((s, h, k) => s + h * Math.abs(dot(axes[k], d)), 0); return [c - r, c + r]; };
    return { body: box([...half.map((h) => -h), ...half], go), axes, along };
  };
  const n = { clash: 0, none: 0, missed: 0, extra: 0 };
  for (let k = 0; k < 6000; k++) {
    const a = any([0, 0, 0]), b = any([0, 0, 0].map(() => 0.25 * (rnd() - 0.5) * rnd()));
    let slack = Infinity;
    for (const d of [...a.axes, ...b.axes, ...a.axes.flatMap((p) => b.axes.map((q) => unit(cross(p, q)))).filter(Boolean)]) {
      const [p0, p1] = a.along(d), [q0, q1] = b.along(d), need = Math.min(limit, 0.95 * (p1 - p0), 0.95 * (q1 - q0));
      slack = Math.min(slack, (Math.min(p1 - q0, q1 - p0) - need) / need);
    }
    if (Math.abs(slack) < 0.1) continue;   // just about: either is right
    const got = overlap(a.body, b.body, limit);
    n[slack > 0 ? 'clash' : 'none']++;
    if (slack > 0 && !got) n.missed++;
    if (slack < 0 && got) n.extra++;
    if (slack > 0) assert.ok(boxesMeet(a.body.box, b.body.box, 'overlap', limit), 'never left out by its box');
  }
  assert.ok(n.clash > 800 && n.none > 800, JSON.stringify(n));
  // (ends that stick out by a little less than the limit, and edges against edges)
  assert.ok(n.missed <= 0.03 * n.clash && n.extra <= 0.014 * n.none, JSON.stringify(n));
});

test('a line right along the edge two triangles share meets one of them: a rod in a block is not missed', () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, block = box([-1, -1, -1, 1, 1, 1]);
  for (let k = 0; k < 300; k++) {
    const [p, q] = [6 * rnd(), 6 * rnd()], go = (v) => { const [x, y, z] = turnY(p, v); return [Math.cos(q) * x - Math.sin(q) * y, Math.sin(q) * x + Math.cos(q) * y, z]; };
    const rod = box([0, 0, 0, 0.003, 0.0045, 0.03], go), { T, N } = rod;
    for (let i = 0; i < rod.count; i++) {   // from the middle of each triangle, across: on the other side's diagonal
      const c = [0, 1, 2].map((m) => (T[9 * i + m] + T[9 * i + 3 + m] + T[9 * i + 6 + m]) / 3);
      const into = [-N[3 * i], -N[3 * i + 1], -N[3 * i + 2]];
      assert.ok(ray(rod, ...c, ...into) < 0.031, `${k}, side ${i}`);
      assert.ok(leaves(rod, ...c.map((v, m) => v + 0.001 * into[m]), ...into) < 0.03, `${k}, side ${i}, from in it`);
    }
    assert.ok(overlap(rod, block, 0.01)?.value > 0.9);
  }
  // sides inside an Element, where two bodies of it overlap, are passed
  const two = makeBody([mesh([0, 0, 0, 1, 1, 1]), mesh([0.6, 0, 0, 2, 1, 1])]);
  assert.deepEqual([[1, 0, 0], [-1, 0, 0]].map((d) => leaves(two, 0.5, 0.4, 0.3, ...d)), [1.5, 0.5]);
  assert.equal(leaves(two, 0.8, 0.4, 0.3, 1, 0, 0).toFixed(6), '1.200000');
});

test('open surfaces: a terrain goes into a pier; over it and under it is none; two terrains that cross have no depth', () => {
  const flat = terrain(() => 0), pier = box([0.2, -2, 0.2, 1.2, 3, 1.2]);
  assert.equal(mm(overlap(pier, flat, 0.01)), 500, 'in the middle of the pier');
  assert.equal(mm(overlap(flat, pier, 0.01)), 500);
  assert.equal(overlap(box([-3, 2, -1, 3, 3, 1]), flat, 0.01), null);
  assert.equal(overlap(box([-3, -2, -1, 3, -1, 1]), flat, 0.01), null);
  const askew = terrain((x) => 0.3 * x);
  assert.equal(mm(overlap(askew, flat, 0.01)), 'cross');
  // for a distance: 0, and that they cross; not so when they only touch, or one is solid
  const near = (a, b) => { const r = measure(a, b, 'distance', 0.05); return [r.value === 0 ? 0 : Math.round(r.value * 1000), r.crosses ?? false]; };
  assert.deepEqual([near(askew, flat), near(box([-3, 0, -1, 3, 1, 1]), flat), near(pier, flat)], [[0, true], [0, false], [-500, false]]);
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
