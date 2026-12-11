// Sketches (src/sketch.js): the clicked face of an Element, lines drawn on it carried on to its
// edges, the pieces they make, and those pieces as endless prisms that cut the Element exactly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sketchPlane, normalOf, to2, to3, faceOf, inFace, sketchPieces, convexParts, prismCells, ringArea, pieceArea } from '../src/sketch.js';
import { solidOf, divide, volume } from '../src/split.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const nearPt = (a, b, tol = 1e-9) => assert.ok(a.every((x, i) => Math.abs(x - b[i]) <= tol), `${a} is not ${b}`);

/** A box from lo to hi, its own vertices per face, as exports write them. */
function box(lo, hi) {
  const [x0, y0, z0] = lo, [x1, y1, z1] = hi;
  const faces = [
    [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]],
    [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]],
    [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]],
    [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
    [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]],
  ];
  const positions = [], index = [];
  for (const f of faces) {
    const b = positions.length / 3;
    for (const p of f) positions.push(...p);
    index.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return solidOf([{ positions: new Float32Array(positions), index: new Uint32Array(index) }]);
}

/** Triangles ([[x, z] ×3]) at height y, each its own vertices, turned to face up. */
function flat(tris, y) {
  const positions = [];
  for (let [a, b, c] of tris) {
    if ((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) < 0) [b, c] = [c, b];
    for (const q of [a, b, c]) positions.push(q[0], y, q[1]);
  }
  return solidOf([{ positions: new Float32Array(positions) }]);
}

/** A face on the plane z = 0 seen from +z: the ring outline with holes, as faceOf gives it. */
function faceFrom(outline, holes = []) {
  const plane = { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] };
  const edges = [];
  for (const r of [outline, ...holes]) for (let i = 0; i < r.length; i++) edges.push([...r[i], ...r[(i + 1) % r.length]]);
  const tris = [];
  // the tests' faces are squares with square holes: fill them by small squares
  const xs = [...new Set([outline, ...holes].flat().map((q) => q[0]))].sort((a, b) => a - b);
  const ys = [...new Set([outline, ...holes].flat().map((q) => q[1]))].sort((a, b) => a - b);
  const inRing = (q, r) => { let x = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) x = !x; } return x; };
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ys.length; j++) {
    const mid = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2];
    if (!inRing(mid, outline) || holes.some((h) => inRing(mid, h))) continue;
    tris.push([xs[i], ys[j], xs[i + 1], ys[j], xs[i + 1], ys[j + 1]], [xs[i], ys[j], xs[i + 1], ys[j + 1], xs[i], ys[j + 1]]);
  }
  return { plane, tris, edges, area: pieceArea(outline, holes) };
}
const square = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const areas = (r) => r.pieces.map((p) => +p.area.toFixed(9));
const outlineLength = (f) => f.edges.reduce((n, e) => n + Math.hypot(e[2] - e[0], e[3] - e[1]), 0);

test('the plane: u level when it can be, so a wall reads along and up, a floor x and north', () => {
  const wall = sketchPlane([5, 1, 2], [1, 0, 0]);
  nearPt(wall.u, [0, 0, -1]);
  nearPt(wall.v, [0, 1, 0]);
  nearPt(normalOf(wall), [1, 0, 0]);
  const floor = sketchPlane([0, 0.3, 0], [0, 1, 0]);
  nearPt(floor.u, [1, 0, 0]);
  nearPt(floor.v, [0, 0, -1]);
  const slope = sketchPlane([0, 0, 0], [0, 1, 1]);
  near(slope.u[1], 0);
  near(Math.hypot(...slope.v), 1);
  nearPt(to3(wall, to2(wall, [5, 3, -4])), [5, 3, -4]);
  nearPt(to2(floor, [2, 0.3, -1]), [2, 1]);
});

test('the clicked face: the triangles in its plane joined to the one clicked, its outline, the plane through the click', () => {
  const s = box([0, 0, 0], [4, 0.3, 3]);
  const f = faceOf(s, [1, 0.3, 1], [0, 1, 0]);
  near(f.area, 12, 1e-6);
  near(outlineLength(f), 14, 1e-6);
  nearPt(f.plane.origin, [1, 0.3, 1], 1e-6);
  nearPt(normalOf(f.plane), [0, 1, 0], 1e-6);
  assert.ok(inFace(f, to2(f.plane, [3.9, 0.3, 2.9])));
  assert.ok(!inFace(f, to2(f.plane, [4.1, 0.3, 1])));
  // a side: the wall's face, 3 × 0.3
  const side = faceOf(s, [4, 0.1, 1], [1, 0, 0]);
  near(side.area, 0.9, 1e-6);
  // nothing facing that way there
  assert.equal(faceOf(s, [1, 0.3, 1], [1, 0, 0]), null);
});

test('Revit\'s cracks and T-junctions do not break the face: one outline, no lines inside it; another patch in the plane is not it', () => {
  const s = flat([
    // the left half, its right edge 0.3 mm off
    [[0, 0], [1.0003, 0], [1.0003, 2]], [[0, 0], [1.0003, 2], [0, 2]],
    // the right half fanned from (1, 1), the middle of the left half's edge
    [[1, 1], [1, 0], [2, 0]], [[1, 1], [2, 0], [2, 2]], [[1, 1], [2, 2], [1, 2]],
    // a patch apart, in the same plane
    [[5, 0], [6, 0], [6, 1]],
  ], 1);
  const f = faceOf(s, [0.5, 1, 0.5], [0, 1, 0]);
  near(f.area, 4, 2e-3);
  near(outlineLength(f), 8, 2e-3);
  const r = sketchPieces(f, [{ points: [to2(f.plane, [1.5, 1, -1]), to2(f.plane, [1.5, 1, 3])] }]);
  assert.equal(r.pieces.length, 2);
  near(r.pieces[0].area, 1, 2e-3);
  near(r.pieces[1].area, 3, 2e-3);
});

test('a line across: two pieces, nothing carried on', () => {
  const f = faceFrom(square(0, 0, 2, 2));
  const r = sketchPieces(f, [{ points: [[1, -1], [1, 3]] }]);
  assert.deepEqual(areas(r), [2, 2]);
  assert.deepEqual(r.extensions, []);
  for (const p of r.pieces) assert.ok(ringArea(p.outline) > 0, 'anticlockwise');
});

test('a short line: both ends carried on to the edges, dashed where they were', () => {
  const f = faceFrom(square(0, 0, 2, 2));
  const r = sketchPieces(f, [{ points: [[0.5, 1], [1.5, 1]] }]);
  assert.deepEqual(areas(r), [2, 2]);
  assert.equal(r.extensions.length, 2);
  nearPt(r.extensions[0][0], [0.5, 1]); nearPt(r.extensions[0][1], [0, 1]);
  nearPt(r.extensions[1][0], [1.5, 1]); nearPt(r.extensions[1][1], [2, 1]);
  // in from outside and ending inside: carried on the one end
  const s = sketchPieces(f, [{ points: [[1, -1], [1, 0.4]] }]);
  assert.deepEqual(areas(s), [2, 2]);
  assert.equal(s.extensions.length, 1);
  nearPt(s.extensions[0][1], [1, 2]);
});

test('a line short of another is carried on to it; one within 2 mm meets it as it is', () => {
  const f = faceFrom(square(0, 0, 2, 2));
  const r = sketchPieces(f, [{ points: [[1, -1], [1, 3]] }, { points: [[-1, 1], [0.9, 1]] }]);
  assert.deepEqual(areas(r), [1, 1, 2]);
  assert.equal(r.extensions.length, 1);
  nearPt(r.extensions[0][1], [1, 1]);
  const s = sketchPieces(f, [{ points: [[1, -1], [1, 3]] }, { points: [[-1, 1], [0.9995, 1]] }]);
  assert.deepEqual(areas(s), [1, 1, 2]);
  assert.deepEqual(s.extensions, []);
  nearPt(s.lines[1].points[1], [1, 1]);
});

test('a closed shape inside: its piece, and the piece around it with a hole there, the smaller first', () => {
  const f = faceFrom(square(0, 0, 2, 2));
  const r = sketchPieces(f, [{ points: [[0.5, 0.5], [1, 0.5], [1, 1], [0.5, 1]], closed: true }]);
  assert.deepEqual(areas(r), [0.25, 3.75]);
  assert.equal(r.pieces[0].holes.length, 0);
  assert.equal(r.pieces[1].holes.length, 1);
  assert.ok(ringArea(r.pieces[1].holes[0]) < 0, 'holes go clockwise');
  // two crossing lines: four pieces
  const x = sketchPieces(f, [{ points: [[1, -1], [1, 3]] }, { points: [[-1, 1], [3, 1]] }]);
  assert.deepEqual(areas(x), [1, 1, 1, 1]);
});

test('lines that divide nothing: off the face, along its edge, or none', () => {
  const f = faceFrom(square(0, 0, 2, 2));
  assert.deepEqual(areas(sketchPieces(f, [{ points: [[3, -1], [3, 3]] }])), [4]);
  assert.deepEqual(areas(sketchPieces(f, [{ points: [[0, 0], [2, 0]] }])), [4]);
  assert.deepEqual(areas(sketchPieces(f, [])), [4]);
});

test('a face with a hole: the hole is no piece and stays in the piece around it, so what lies under a recess goes with it', () => {
  const f = faceFrom(square(0, 0, 3, 3), [square(1, 2, 2, 1)]);
  assert.ok(!inFace(f, [1.5, 1.5]));
  const r = sketchPieces(f, [{ points: [[0.5, -1], [0.5, 4]] }]);
  assert.deepEqual(areas(r), [1.5, 6.5]);
  assert.equal(r.pieces[1].holes.length, 0, 'the face\'s own hole is not cut out of it');
  near(pieceArea(r.pieces[1].outline, r.pieces[1].holes), 7.5);
});

test('convex parts tile the piece: an L, a square with a hole', () => {
  const L = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]];
  const isConvex = (poly) => poly.every((q, i) => {
    const a = poly[(i + poly.length - 1) % poly.length], b = poly[(i + 1) % poly.length];
    return (q[0] - a[0]) * (b[1] - q[1]) - (q[1] - a[1]) * (b[0] - q[0]) >= -1e-12;
  });
  for (const [outline, holes, whole] of [[L, [], 3], [square(0, 0, 3, 3), [square(1, 2, 2, 1)], 8]]) {
    const parts = convexParts(outline, holes);
    assert.ok(parts.every(isConvex));
    near(parts.reduce((n, p) => n + ringArea(p), 0), whole);
  }
  assert.equal(convexParts(L).length, 2);
  assert.equal(convexParts(square(0, 0, 1, 1)).length, 1);
});

test('the pieces cut a slab straight through, square to its top: the Parts add up, each its piece × the thickness', () => {
  const s = box([0, 0, 0], [4, 0.3, 3]);
  const f = faceOf(s, [1, 0.3, 1], [0, 1, 0]);
  const P = (x, z) => to2(f.plane, [x, 0.3, z]);
  const r = sketchPieces(f, [
    { points: [P(2, -1), P(2, 4)] },
    { points: [P(0.5, 0.5), P(1.5, 0.5), P(1.5, 1.5), P(0.5, 1.5)], closed: true },
  ]);
  assert.deepEqual(areas(r).map((a) => +a.toFixed(6)), [1, 5, 6]);
  const zones = r.pieces.map((p) => ({ cells: prismCells(f.plane, p.outline, p.holes) }));
  const d = divide(s, zones);
  assert.equal(d.parts.length, 3);
  near(d.parts.reduce((n, x) => n + x.volume, 0), volume(s), 1e-9);
  d.parts.forEach((x) => near(x.volume, r.pieces[x.zone].area * 0.3, 1e-6));
  // drawn on the wall's end: cut through its 4 m
  const w = faceOf(s, [4, 0.1, 1], [1, 0, 0]);
  const Q = (y, z) => to2(w.plane, [4, y, z]);
  const k = sketchPieces(w, [{ points: [Q(0.15, -1), Q(0.15, 4)] }]);
  const e = divide(s, k.pieces.map((p) => ({ cells: prismCells(w.plane, p.outline, p.holes) })));
  assert.equal(e.parts.length, 2);
  near(e.parts[0].volume, 4 * 3 * 0.15, 1e-6);
});
