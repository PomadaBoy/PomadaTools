// The whole face under a click (src/faces.js), in Node: its area, the openings in it, which way
// it faces; curved faces drawn smooth (Revit) and as flat strips (IFC).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wholeFace, doorRings } from '../src/faces.js';
import { ringArea, triangles } from '../src/sketch.js';
import { solidOf } from '../src/split.js';

const near = (a, b, tol = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not ${b}`);

/** A profile [[x, y], ...] anticlockwise (holes clockwise) in the x–y plane, pulled out along z from 0 to depth: closed, facing out. */
function prism(outline, holes, depth) {
  const { all, tris } = triangles(outline, holes);
  const pos = [];
  for (const [a, b, c] of tris) {
    pos.push(...all[a], depth, ...all[b], depth, ...all[c], depth);
    pos.push(...all[a], 0, ...all[c], 0, ...all[b], 0);
  }
  for (const r of [outline, ...holes]) r.forEach((a, i) => {
    const b = r[(i + 1) % r.length];
    pos.push(...a, 0, ...b, 0, ...b, depth, ...a, 0, ...b, depth, ...a, depth);
  });
  return Float32Array.from(pos);
}
const solid = (positions, normals = null) => solidOf([{ positions, normals, index: null, matrix: null }]);

/** A round column of n strips, radius r, height h along y; smooth: normals turning along it (Revit's), the ends flat. */
function column(n, r, h, smooth, from = 0, to = 2 * Math.PI) {
  const pos = [], nor = [];
  const at = (i) => from + ((to - from) * i) / n;
  const P = (a, y) => [r * Math.sin(a), y, r * Math.cos(a)], N = (a) => [Math.sin(a), 0, Math.cos(a)];
  for (let i = 0; i < n; i++) {
    const a = at(i), b = at(i + 1), m = N((a + b) / 2);
    pos.push(...P(a, 0), ...P(b, 0), ...P(b, h), ...P(a, 0), ...P(b, h), ...P(a, h));
    for (const x of [a, b, b, a, b, a]) nor.push(...(smooth ? N(x) : m));
    pos.push(0, h, 0, ...P(a, h), ...P(b, h), 0, 0, 0, ...P(b, 0), ...P(a, 0));
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0);
  }
  return solid(Float32Array.from(pos), Float32Array.from(nor));
}

const WINDOW = [[1, 1], [1, 2], [2.5, 2], [2.5, 1]];              // clockwise: a hole, 1.5 m²
const DOORED = [[0, 0], [4, 0], [4, 2.1], [4.9, 2.1], [4.9, 0], [6, 0], [6, 3], [0, 3]];   // a door 0.9 × 2.1

test('a wall with a window and a door: the area without them, the openings, the way it faces', () => {
  const s = solid(prism(DOORED, [WINDOW], 0.2));
  const f = wholeFace(s, [0.5, 0.5, 0.2], [0, 0, 1]);
  near(f.area, 18 - 1.5 - 0.9 * 2.1);
  near(f.openings, 1.5 + 0.9 * 2.1);
  assert.deepEqual(f.opens.map((o) => [+o.area.toFixed(5), +o.of.toFixed(5)]).sort(), [[1.5, 1.5], [1.89, 1.89]], 'each of them');
  assert.equal(f.facing, 'Side');
  assert.equal(f.curved, false);
  near(f.normal[2], 1);
  // the same face wherever it is clicked; the other side is another
  assert.equal(wholeFace(s, [5.5, 2.5, 0.2], [0, 0, 1]).id, f.id);
  const back = wholeFace(s, [0.5, 0.5, 0], [0, 0, -1]);
  assert.notEqual(back.id, f.id);
  near(back.area, f.area);
  near(back.openings, f.openings);
  // its triangles add up to it, and its border goes round the wall, the window and the door
  near(f.border.reduce((n, [a, b]) => n + Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), 0), 18 + 2 * 2.1 + 5);
  // the end, the top, the soffit of the window
  assert.equal(wholeFace(s, [0, 1, 0.1], [-1, 0, 0]).facing, 'Side');
  const top = wholeFace(s, [3, 3, 0.1], [0, 1, 0]);
  assert.equal(top.facing, 'Up');
  near(top.area, 1.2);
  near(top.openings, 0);
  assert.equal(wholeFace(s, [2, 2, 0.1], [0, -1, 0]).facing, 'Down');
  assert.equal(wholeFace(s, [3, 3.4, 0.1], [0, 1, 0]), null, 'no face there');
});

/** The doors in a wall's face, m² together. */
const doorsIn = (ring, up) => doorRings(ring, up).reduce((t, r) => t + Math.abs(ringArea(r)), 0);

test('doors: bites out of the bottom edge only, one with a step in its head once', () => {
  const up = [0, 1];
  near(doorsIn(DOORED, up), 0.9 * 2.1);
  near(doorsIn([[0, 0], [6, 0], [6, 3], [0, 3]], up), 0);
  // the floor steps down past x = 3: no door there
  near(doorsIn([[0, 0], [3, 0], [3, -1], [6, -1], [6, 3], [0, 3]], up), 0);
  // a notch in the top is none
  near(doorsIn([[0, 0], [6, 0], [6, 3], [4, 3], [4, 2], [2, 2], [2, 3], [0, 3]], up), 0);
  // two doors, and one with a side light lower than it
  near(doorsIn([[0, 0], [1, 0], [1, 2], [2, 2], [2, 0], [4, 0], [4, 2], [5, 2], [5, 0], [6, 0], [6, 3], [0, 3]], up), 4);
  near(doorsIn([[0, 0], [1, 0], [1, 2], [2, 2], [2, 1], [3, 1], [3, 0], [6, 0], [6, 3], [0, 3]], up), 3);
});

test('a floor: its holes are openings, a notch in its edge is none', () => {
  // the profile lies in x–y; "up" is z here
  const s = solid(prism(DOORED, [WINDOW], 0.2));
  const f = wholeFace(s, [0.5, 0.5, 0.2], [0, 0, 1], { up: [0, 0, 1] });
  assert.equal(f.facing, 'Up');
  near(f.openings, 1.5);
  near(f.area, 18 - 1.5 - 0.9 * 2.1);
});

test('a round column is one face, drawn smooth or as strips; its ends are others', () => {
  for (const [n, smooth] of [[24, true], [8, true], [24, false], [12, false]]) {
    const s = column(n, 0.5, 4, smooth);
    const a = Math.PI / n, d = 0.5 * Math.cos(a);   // the middle of a strip
    const f = wholeFace(s, [d * Math.sin(a), 2, d * Math.cos(a)], [Math.sin(a), 0, Math.cos(a)]);
    const strips = n * 2 * 0.5 * Math.sin(Math.PI / n) * 4;
    assert.equal(f.curved, true, `${n} ${smooth}`);
    near(f.area, strips, 1e-5, `${n} ${smooth}`);
    near(f.openings, 0);
    assert.equal(f.facing, 'Side');
    assert.equal(f.ids.length, 2 * n);
    near(Math.hypot(...f.normal), 0, 1e-9, 'it faces every way');
    const top = wholeFace(s, [0.1, 4, 0.1], [0, 1, 0]);
    assert.equal(top.curved, false);
    near(top.area, (n / 2) * 0.25 * Math.sin((2 * Math.PI) / n), 1e-5);
  }
});

test('a quarter-round wall: one side at a click, the flat ends others', () => {
  const s = column(9, 3, 2.5, false, 0, Math.PI / 2);
  const mid = Math.PI / 4, r = 3 * Math.cos(Math.PI / 36);
  const f = wholeFace(s, [r * Math.sin(mid), 1, r * Math.cos(mid)], [Math.sin(mid), 0, Math.cos(mid)]);
  assert.equal(f.curved, true);
  near(f.area, 9 * 6 * Math.sin(Math.PI / 36) * 2.5, 1e-5);
  near(Math.hypot(...f.normal), 1);
  near(f.normal[0], f.normal[2], 1e-6);
});

test('a box, a chamfer, a crowned deck, an octagon: every flat face its own', () => {
  const oct = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);
  const o = solid(prism(oct, [], 1));
  const a = Math.PI / 8, r = Math.cos(a);
  near(wholeFace(o, [r * Math.cos(a), r * Math.sin(a), 0.5], [Math.cos(a), Math.sin(a), 0]).area, 2 * Math.sin(a), 1e-6);
  // a deck 10 m wide falling 2.5% both ways from its middle
  const deck = solid(prism([[-5, 0], [5, 0], [5, 0.5], [0, 0.625], [-5, 0.5]], [], 20));
  const f = wholeFace(deck, [2, 0.575, 10], [0, 1, 0]);
  assert.equal(f.curved, false);
  near(f.area, 20 * Math.hypot(5, 0.125), 1e-4);
  assert.equal(f.facing, 'Up');
  // a pier cap's chamfers, 20 mm wide, join nothing to them
  const c = solid(prism([[0.02, 0], [0.98, 0], [1, 0.02], [1, 1], [0, 1], [0, 0.02]], [], 3));
  near(wholeFace(c, [1, 0.5, 1], [1, 0, 0]).area, 0.98 * 3, 1e-5);
});

test('a hole in a curved wall is an opening', () => {
  // a smooth quarter-round wall of 9 × 5 squares, one square out
  const pos = [], nor = [];
  const P = (i, j) => { const a = (i * Math.PI) / 18; return [3 * Math.sin(a), j * 0.5, 3 * Math.cos(a)]; };
  const N = (i) => { const a = (i * Math.PI) / 18; return [Math.sin(a), 0, Math.cos(a)]; };
  for (let i = 0; i < 9; i++) for (let j = 0; j < 5; j++) {
    if (i === 4 && j === 2) continue;
    for (const [x, y] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]]) { pos.push(...P(x, y)); nor.push(...N(x)); }
  }
  const s = solid(Float32Array.from(pos), Float32Array.from(nor));
  const q = P(0.5, 0.5), k = Math.cos(Math.PI / 36);
  const f = wholeFace(s, [q[0] * k, 0.25, q[2] * k], N(0.5));
  const one = 6 * Math.sin(Math.PI / 36) * 0.5;
  near(f.area, 44 * one, 1e-5);
  near(f.openings, one, 1e-5);
  assert.equal(f.opens.length, 1);
});

test('a face that moved a little in a newer version is found straight in front of or behind it', () => {
  const s = solid(prism(DOORED, [WINDOW], 0.25));   // 50 mm thicker
  assert.equal(wholeFace(s, [0.5, 0.5, 0.2], [0, 0, 1]), null);
  near(wholeFace(s, [0.5, 0.5, 0.2], [0, 0, 1], { reach: 0.5 }).area, 18 - 1.5 - 0.9 * 2.1);
  // where the click was is a window now: nothing there
  assert.equal(wholeFace(s, [1.5, 1.5, 0.2], [0, 0, 1], { reach: 0.5 }), null);
});

test('a pipe that lies: its round ends are no openings, also where it is a little wider or narrower there; a window in its side is one', () => {
  // about the x axis, 2 m long, radius 0.5 m in the middle, up to 5 mm more or less at the ends; strips 0 to 3 open between 0.5 and 1.5 m
  for (const [smooth, flare] of [[true, 0], [false, 0], [true, 0.01], [true, -0.01]]) for (const open of [false, true]) {
    const n = 32, at = (i) => (2 * Math.PI * i) / n, R = (x) => 0.5 + flare * Math.max(0, Math.abs(x - 1) - 0.5), P = (t, x) => [x, R(x) * Math.cos(t % (2 * Math.PI)), R(x) * Math.sin(t % (2 * Math.PI))], W = (t) => [0, Math.cos(t), Math.sin(t)], pos = [], nor = [];
    for (let i = 0; i < n; i++) for (const [a, b] of [[0, 0.5], [0.5, 1.5], [1.5, 2]]) {
      if (open && i < 4 && a === 0.5) continue;
      const [t, u] = [at(i), at(i + 1)], m = W((t + u) / 2), [p, q] = smooth ? [W(t), W(u)] : [m, m];
      pos.push(...P(t, a), ...P(u, b), ...P(t, b), ...P(t, a), ...P(u, a), ...P(u, b));
      nor.push(...p, ...q, ...p, ...p, ...q, ...q);
    }
    for (let k = 0; k < pos.length; k += 9) {   // each triangle facing out
      const [a, b, c] = [0, 3, 6].map((j) => pos.slice(k + j, k + j + 3)), u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]), f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      if (f[1] * a[1] + f[2] * a[2] < 0) for (const list of [pos, nor]) list.splice(k + 3, 6, ...list.slice(k + 6, k + 9), ...list.slice(k + 3, k + 6));
    }
    const s = solid(Float32Array.from(pos), Float32Array.from(nor)), t = (at(10) + at(11)) / 2, d = 0.5 * Math.cos((at(11) - at(10)) / 2), f = wholeFace(s, [1.01, d * Math.cos(t), d * Math.sin(t)], W(t)), said = `${smooth ? 'smooth' : 'strips'}, ${flare}, ${open ? 'with a window' : 'without'}`;
    near(f.area, 2 * 0.5 * Math.sin(Math.PI / n) * (2 * n - (open ? 4 : 0)), 0.02, said);
    assert.equal(f.opens.length, open ? 1 : 0, said);
    if (open) near(f.openings, 2 * 0.5 * Math.sin((at(4) - at(0)) / 2), 0.002, said);   // as seen straight on: 1 m by its chord
  }
});
