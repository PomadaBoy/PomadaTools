// Sketches (src/sketch.js): the clicked face of an Element, lines drawn on it carried on to its
// edges, the pieces they make, and those pieces as endless prisms that cut the Element exactly;
// the aids for drawing: the face's axes, its grid, a direction snapped, a rectangle, an edge
// picked whole and moved into the face; a stretch moved square to itself, and its distance to
// the nearest parallel edge or line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sketchPlane, normalOf, to2, to3, faceOf, inFace, sketchPieces, convexParts, prismCells, prismWalls, ringArea, pieceArea, triangles,
  faceAxes, inAxes, fromAxes, gridSnap, gridLines, angleIn, snapDirection, nearestOn, lineHit, rayOut, rectangle,
  edgeChain, offsetLine, trimToFace, stretchOf, parallelGap, moveStretch, deleteStretch, labelPoint, pieceOverlap,
  faceEdges, pieceLength, planeFace, chainsOf, reachesFace, isSliver, joinSlivers,
  alongArc, arcStretches, cornersBy,
} from '../src/sketch.js';
import { solidOf, divide, volume, isClosed, SLIVER } from '../src/split.js';
import { arcPoints } from '../src/dwg/geom.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const nearPt = (a, b, tol = 1e-9) => assert.ok(a.every((x, i) => Math.abs(x - b[i]) <= tol), `${a} is not ${b}`);

/** A box from lo to hi, its own vertices per face, as exports write them; foot: its +x side that much further out at the bottom. */
function box(lo, hi, foot = 0) {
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
    for (const p of f) positions.push(p[0] === x1 && p[1] === y0 ? x1 + foot : p[0], p[1], p[2]);
    index.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return solidOf([{ positions: new Float32Array(positions), index: new Uint32Array(index) }]);
}

/** A slab: the outline (anticlockwise in x, z) from y0 up to y1. */
function slab(outline, y0, y1) {
  const positions = [], index = [];
  const tri = (a, b, c, out) => {
    const u = b.map((x, i) => x - a[i]), v = c.map((x, i) => x - a[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const k = positions.length / 3;
    positions.push(...a, ...(n[0] * out[0] + n[1] * out[1] + n[2] * out[2] >= 0 ? [...b, ...c] : [...c, ...b]));
    index.push(k, k + 1, k + 2);
  };
  const { all, tris } = triangles(outline);
  for (const [a, b, c] of tris) {
    tri([all[a][0], y1, all[a][1]], [all[b][0], y1, all[b][1]], [all[c][0], y1, all[c][1]], [0, 1, 0]);
    tri([all[a][0], y0, all[a][1]], [all[b][0], y0, all[b][1]], [all[c][0], y0, all[c][1]], [0, -1, 0]);
  }
  for (let i = 0; i < outline.length; i++) {
    const [ax, az] = outline[i], [bx, bz] = outline[(i + 1) % outline.length];
    const out = [bz - az, 0, -(bx - ax)];
    tri([ax, y0, az], [bx, y0, bz], [bx, y1, bz], out);
    tri([ax, y0, az], [bx, y1, bz], [ax, y1, az], out);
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

test('a closed shape is a piece as drawn, also past the face; the face outside it a piece when the shape cut into it', () => {
  const f = faceFrom(square(0, 0, 2, 2));
  // over the face's corner: the whole rectangle (the face's edges inside it divide nothing), and the face less that corner
  const r = sketchPieces(f, [{ points: square(1, 1, 4, 3), closed: true }]);
  assert.deepEqual(areas(r), [3, 6]);
  assert.deepEqual(r.pieces.map((p) => p.shape), [false, true]);
  const onRect = (q) => q[0] >= 1 && q[0] <= 4 && q[1] >= 1 && q[1] <= 3 && (q[0] === 1 || q[0] === 4 || q[1] === 1 || q[1] === 3);
  assert.ok(r.pieces[1].outline.every(onRect) && r.pieces[1].holes.length === 0, 'the rectangle as drawn: all of it, nothing cut out');
  // beside the face: the shape only (the face, all of it left, is none); round all of it: the shape only
  const b = sketchPieces(f, [{ points: square(3, 0, 5, 1), closed: true }]);
  assert.deepEqual(areas(b), [2]);
  assert.equal(b.pieces[0].shape, true);
  assert.deepEqual(areas(sketchPieces(f, [{ points: square(-1, -1, 3, 3), closed: true }])), [16]);
  // inside the face, as before: the shape and the face with a hole there
  assert.deepEqual(areas(sketchPieces(f, [{ points: square(0.5, 0.5, 1, 1), closed: true }])), [0.25, 3.75]);
  // beside it, and a line across the face: the face's two pieces and the shape
  assert.deepEqual(areas(sketchPieces(f, [{ points: square(3, 0, 5, 1), closed: true }, { points: [[1, -1], [1, 3]] }])), [2, 2, 2]);
  // along the face's edge: that stretch both the face's and the shape's, kept
  const e = sketchPieces(f, [{ points: square(1, 0, 3, 1), closed: true }]);
  assert.deepEqual(areas(e), [2, 3]);
  assert.deepEqual(e.pieces.map((p) => p.shape), [true, false]);
  // over the face's own hole: the shape takes it in, whole
  const h = faceFrom(square(0, 0, 3, 3), [square(1, 2, 2, 1)]);
  const w = sketchPieces(h, [{ points: square(0.5, 0.5, 2.5, 2.5), closed: true }]);
  assert.deepEqual(areas(w), [4, 5]);
  assert.deepEqual(w.pieces.map((p) => [p.shape, p.holes.length]), [[true, 0], [false, 1]]);
});

test('a line across a shape past the face divides it; one short of its edges is carried on to them; one off every shape and the face divides nothing', () => {
  const f = faceFrom(square(0, 0, 2, 2));
  const r = sketchPieces(f, [{ points: square(3, 0, 7, 2), closed: true }, { points: [[5, 0.5], [5, 1.5]] }]);
  assert.deepEqual(areas(r), [4, 4]);
  assert.equal(r.extensions.length, 2);
  nearPt(r.extensions[0][1], [5, 0]);
  nearPt(r.extensions[1][1], [5, 2]);
  assert.deepEqual(areas(sketchPieces(f, [{ points: square(3, 0, 7, 2), closed: true }, { points: [[8, 0.5], [8, 1.5]] }])), [8]);
  // a line from the face into a shape over its corner: carried on to the face's edge, not to one inside the shape
  const c = sketchPieces(f, [{ points: square(1, 1, 4, 3), closed: true }, { points: [[0.5, 1.5], [2.5, 1.5]] }]);
  assert.deepEqual(areas(c), [0.5, 1.5, 2.5, 4.5], 'the shape 1.5 under it and 4.5 over; the face outside it 2.5 under and 0.5 over');
  // one in the shape off the face, short of it: carried on past the face's edge inside the shape, to the shape's own
  const o = sketchPieces(f, [{ points: square(1, 1, 4, 3), closed: true }, { points: [[3.5, 1.5], [2.5, 1.5]] }]);
  assert.deepEqual(areas(o), [1.5, 3, 4.5]);
  nearPt(o.extensions.find((x) => x[0][0] === 2.5)[1], [1, 1.5]);
});

test('on a plane with no face: only the shapes drawn are pieces, lines across them divide them; its axes the plane\'s, its grid round the pointer', () => {
  const f = planeFace({ origin: [0, 5, 0], u: [1, 0, 0], v: [0, 0, -1] });
  assert.deepEqual(areas(sketchPieces(f, [])), []);
  assert.deepEqual(areas(sketchPieces(f, [{ points: [[0, 0], [4, 0]] }])), []);
  const r = sketchPieces(f, [{ points: square(0, 0, 4, 2), closed: true }, { points: [[1, -1], [1, 3]] }, { points: square(10, 10, 11, 11), closed: true }]);
  assert.deepEqual(areas(r), [1, 2, 6]);
  assert.ok(r.pieces.every((p) => p.shape));
  const n = sketchPieces(f, [{ points: square(0, 0, 4, 4), closed: true }, { points: square(1, 1, 2, 2), closed: true }]);
  assert.deepEqual(areas(n), [1, 15]);
  assert.equal(n.pieces[1].holes.length, 1, 'a shape in a shape: a hole in the one round it');
  const ax = faceAxes(f);
  assert.deepEqual([ax.angle, ax.origin], [0, [0, 0]]);
  const g = gridLines(f, ax, 1, { around: [10.2, 0.4], reach: 3 });
  assert.equal(g.minor.length + g.major.length, 12, 'x 8 to 13, y -2 to 3');
  assert.equal(g.major.length, 2, 'x = 10 and y = 0');
  for (const [a, b] of [...g.minor, ...g.major]) near(Math.hypot(b[0] - a[0], b[1] - a[1]), 6, 1e-9);
  assert.deepEqual(gridLines(f, ax, 1), { minor: [], major: [] }, 'no pointer: none');
});

test('a shape over the corner of a slab with a foot: its Zone takes the corner whole, the rest of the slab with its foot goes with the face\'s piece', () => {
  const foot = 0.2, t = box([0, 0, 0], [4, 0.3, 3], foot);
  const g = faceOf(t, [1, 0.3, 1], [0, 1, 0]);
  const Q = (x, z) => to2(g.plane, [x, 0.3, z]);
  // a rectangle from x 3 to 6 and z 1 to 5 (on the face from x 3 to 4, z 1 to 3)
  const lines = [{ points: [Q(3, 1), Q(6, 1), Q(6, 5), Q(3, 5)], closed: true }];
  const k = sketchPieces(g, lines);
  assert.deepEqual(k.pieces.map((p) => [+p.area.toFixed(9), p.shape]), [[10, false], [12, true]]);
  const zs = k.pieces.map((p) => ({ cells: prismCells(g.plane, p.outline, p.holes), walls: prismWalls(g.plane, p.outline, p.holes, faceEdges(p.outline, lines)) }));
  assert.ok(zs[1].walls.every((x) => !x.edge), 'the shape\'s walls all cut');
  const d = divide(t, zs);
  assert.ok(d.parts.every((x) => isClosed(x.solid)));
  const by = new Map(d.parts.map((x) => [x.zone, x.volume]));
  near(by.get(0) + by.get(1), volume(t), 1e-9);
  // the corner: 1 × 2 × 0.3, and the foot's wedge under it (1 m of the 3 m side ... z 1 to 3: 2 m)
  near(by.get(1), 1 * 2 * 0.3 + foot * 0.3 / 2 * 2, 1e-6);
  assert.ok(!by.has(-1), 'no rest');
});

test('a drawing\'s stretches joined into lines: a polyline in any order, a ring closed, one drawn twice once, three meeting stop it, ends within a hair one', () => {
  const s = (pts, closed = false) => { const out = []; for (let i = 0; i + 1 < pts.length; i++) out.push([pts[i], pts[i + 1]]); if (closed) out.push([pts.at(-1), pts[0]]); return out; };
  // a polyline's stretches out of order and some backwards
  const [a] = chainsOf([[[2, 0], [2, 1]], [[1, 0], [0, 0]], [[1, 0], [2, 0]]]);
  assert.equal(a.closed, false);
  assert.ok(JSON.stringify(a.points) === '[[0,0],[1,0],[2,0],[2,1]]' || JSON.stringify(a.points) === '[[2,1],[2,0],[1,0],[0,0]]', JSON.stringify(a.points));
  // a rectangle: closed, its four corners once; a stretch drawn twice and one with no length make no difference
  const r = chainsOf([...s([[0, 0], [4, 0], [4, 2], [0, 2]], true), [[4, 0], [4, 2]], [[1, 1], [1, 1]]]);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].closed, r[0].points.length], [true, 4]);
  near(Math.abs(ringArea(r[0].points)), 8);
  // a circle in 64 chords, its last point a hair off its first: one ring
  const c = [...Array(64)].map((_, i) => [Math.cos((i * Math.PI) / 32), Math.sin((i * Math.PI) / 32)]);
  const ring = chainsOf(s([...c, [c[0][0] + 2e-7, c[0][1]]]));
  assert.deepEqual([ring.length, ring[0].closed, ring[0].points.length], [1, true, 64]);
  // a T: three lines from where they meet; two rings and a line apart
  assert.equal(chainsOf([[[0, 0], [2, 0]], [[2, 0], [4, 0]], [[2, 0], [2, 3]]]).length, 3);
  const two = chainsOf([...s([[0, 0], [1, 0], [1, 1]], true), ...s([[5, 5], [6, 5], [6, 6]], true), [[9, 9], [10, 9]]]);
  assert.deepEqual(two.map((x) => [x.closed, x.points.length]).sort(), [[false, 2], [true, 3], [true, 3]]);
  assert.deepEqual(chainsOf([]), []);
  // ends a hair apart on either side of a step of tol (as a drawing's float coordinates come): one point
  const t = 1e-4, x = 37.5 * t;   // a rounding step of the old grid lay between them
  const hair = chainsOf([[[0, 0], [x - 1e-7, 0]], [[x + 1e-7, 0], [1, 0]], [[1, 0], [1, 1]]], t);
  assert.deepEqual([hair.length, hair[0].points.length], [1, 4]);
  // ends further apart than tol stay apart
  assert.equal(chainsOf([[[0, 0], [1, 0]], [[1 + 2 * t, 0], [2, 0]]], t).length, 2);
});

test('slivers: a piece under 0.5 m wide on average and ten times as long, between two lines drawn nearly on each other, joined to the piece it shares its longest side with; a small square drawn is none', () => {
  const f = faceFrom(square(0, 0, 10, 10));
  // across at x = 4; at x = 6 twice, the second leaning off it: 0.1 m apart at the bottom, 0.2 m at the top
  const lines = [{ points: [[4, -1], [4, 11]] }, { points: [[6, -1], [6, 11]] }, { points: [[6.1, 0], [6.2, 10]] }, { points: square(1, 1, 1.3, 1.3), closed: true }];
  const r = sketchPieces(f, lines);
  const areas = (ps) => ps.map((x) => +x.area.toFixed(6));
  assert.deepEqual(areas(r.pieces), [0.09, 1.5, 20, 38.5, 39.91]);
  assert.deepEqual(r.pieces.map((x) => isSliver(x)), [false, true, false, false, false], 'the strip a sliver; the 0.3 m square drawn is no sliver, small as it is');
  const j = joinSlivers(r.pieces);
  assert.equal(j.joined, 1);
  assert.deepEqual(areas(j.pieces), [0.09, 20, 39.91, 40]);
  // joined to the piece past it (the leaning side, a hair longer than the straight one): one ring, as big as both
  const big = j.pieces.find((x) => Math.abs(x.area - 40) < 1e-6);
  near(ringArea(big.outline), 40, 1e-9);
  assert.deepEqual(big.holes, []);
  assert.ok(big.outline.some((q) => q[0] === 6 && q[1] === 0) && big.outline.some((q) => q[0] === 6 && q[1] === 10), 'out to the straight line');
  // nothing to join: as it was
  const none = joinSlivers(sketchPieces(f, [lines[0]]).pieces);
  assert.deepEqual([none.joined, areas(none.pieces)], [0, [40, 60]]);
  // a strip cut off a closed shape drawn is one too: it joins the piece around the shape, three of its sides on it
  const inShape = sketchPieces(f, [{ points: square(1, 1, 3, 3), closed: true }, { points: [[1.1, 1], [1.1, 3]] }]).pieces;
  assert.deepEqual([areas(inShape), inShape.map((x) => isSliver(x))], [[0.2, 3.8, 96], [true, false, false]]);
  const j2 = joinSlivers(inShape);
  assert.deepEqual([j2.joined, areas(j2.pieces), j2.pieces.map((x) => x.shape)], [1, [3.8, 96.2], [true, false]]);
});

test('a drawing\'s line comes onto the face: a point on it, a stretch across its edge, or all of it inside a closed one; not one in a hole or beside it', () => {
  const f = faceFrom(square(0, 0, 10, 10), [square(4, 4, 6, 6)]);
  const line = (points, closed = false) => ({ points, closed });
  assert.equal(reachesFace(f, line([[2, 2], [3, 3]])), true, 'on the face');
  assert.equal(reachesFace(f, line([[-5, 5], [15, 5]])), true, 'across it, both ends off it');
  assert.equal(reachesFace(f, line([[-5, 12], [5, 12], [5, 10]])), true, 'ends on its edge');
  assert.equal(reachesFace(f, line([[-5, -5], [-1, -1]])), false, 'beside it');
  assert.equal(reachesFace(f, line([[-5, 11], [15, 11]])), false, 'past it, along its side');
  assert.equal(reachesFace(f, line(square(4.5, 4.5, 5.5, 5.5), true)), false, 'in its hole');
  assert.equal(reachesFace(f, line(square(-1, -1, 11, 11), true)), true, 'all of it inside the closed line');
  assert.equal(reachesFace(f, line(square(-1, -1, 11, 11))), false, 'not closed: around it, never on it');
  assert.equal(reachesFace(planeFace(f.plane), line([[100, 100], [101, 100]])), true, 'no face: every line');
  assert.equal(reachesFace(f, line([])), false);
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

/** The pieces as Zones that cut by their edges (as the page cuts them). */
const walled = (plane, pieces) => pieces.map((p) => ({ cells: prismCells(plane, p.outline, p.holes), walls: prismWalls(plane, p.outline, p.holes) }));

test('a piece\'s walls: one for each edge of its outline and holes, square to the face, facing out, as long as the edge', () => {
  const f = faceOf(box([0, 0, 0], [4, 0.3, 3]), [1, 0.3, 1], [0, 1, 0]);
  const walls = prismWalls(f.plane, square(1, -2, 3, -1), [square(1.5, -1.8, 2, -1.2).reverse()]);
  assert.equal(walls.length, 8);
  for (const w of walls) {
    near(Math.hypot(...w.n), 1);
    near(w.n[1], 0);
    near(w.w[0] * w.n[0] + w.w[1] * w.n[1] + w.w[2] * w.n[2], 0);
  }
  // the first edge: from (1, -2) to (3, -2) on the plane (its origin the click, x 1 z 1; v north),
  // so x 2 to 4 at z 3; outside is z > 3
  nearPt(walls[0].n, [0, 0, 1]);
  near(walls[0].d, 3);
  nearPt(walls[0].w, [1, 0, 0]);
  nearPt([walls[0].ta, walls[0].tb], [2, 4]);
});

test('cut by the pieces\' walls: the same Parts as cell by cell; a slab a little wider at its foot is not shaved, a much wider one keeps what is past the face apart (its face\'s edges not known)', () => {
  const s = box([0, 0, 0], [4, 0.3, 3]);
  const f = faceOf(s, [1, 0.3, 1], [0, 1, 0]);
  const P = (x, z) => to2(f.plane, [x, 0.3, z]);
  const r = sketchPieces(f, [
    { points: [P(2, -1), P(2, 4)] },
    { points: [P(0.5, 0.5), P(1.5, 0.5), P(1.5, 1.5), P(0.5, 1.5)], closed: true },
  ]);
  const a = divide(s, r.pieces.map((p) => ({ cells: prismCells(f.plane, p.outline, p.holes) })));
  const b = divide(s, walled(f.plane, r.pieces));
  assert.deepEqual(b.parts.map((x) => x.zone), a.parts.map((x) => x.zone));
  b.parts.forEach((x, i) => { near(x.volume, a.parts[i].volume, 1e-9); assert.ok(isClosed(x.solid)); });

  // the +x side leans out: 1 cm further at the foot. The face is the top, so its edge is 1 cm in.
  for (const [foot, past] of [[0.01, 0], [0.2, 0.2 * 0.3 / 2 * 3]]) {
    const t = box([0, 0, 0], [4, 0.3, 3], foot);
    const g = faceOf(t, [1, 0.3, 1], [0, 1, 0]);
    const Q = (x, z) => to2(g.plane, [x, 0.3, z]);
    const k = sketchPieces(g, [{ points: [Q(2, -1), Q(2, 4)] }]);
    const d = divide(t, walled(g.plane, k.pieces));
    assert.ok(d.parts.every((x) => isClosed(x.solid)));
    near(d.parts.reduce((n, x) => n + x.volume, 0), volume(t), 1e-9);
    if (past) {
      assert.deepEqual(d.parts.map((x) => x.zone), [0, 1, -1], 'what is past the face is in no piece');
      near(d.parts[2].volume, past, 1e-6);
    } else {
      assert.deepEqual(d.parts.map((x) => x.zone), [0, 1], `a wedge under ${SLIVER} m goes with its piece`);
      const v = d.parts.map((x) => x.volume).sort((x, y) => x - y);
      near(v[0], 2 * 3 * 0.3, 1e-6);   // the mesh is in floats
      near(v[1], 2 * 3 * 0.3 + foot * 0.3 / 2 * 3, 1e-6);
    }
  }
});

test('the face\'s own edges: on none of the lines drawn nor where one is carried on; they do not cut, so what is past the face goes with its piece', () => {
  // a line across (carried on to both edges) and one stopping short (carried on along its last stretch)
  const out = [[0, 0], [4, 0], [4, 3], [0, 3]];
  assert.deepEqual(faceEdges([[0, 1], [4, 1], [4, 3], [0, 3]], [{ points: [[0, 1], [4, 1]] }]), [false, true, true, true], 'the line along y = 1; the sides and the top');
  assert.deepEqual(faceEdges([[2, 1], [4, 1], [4, 3], [2, 3]], [{ points: [[0.5, 1], [3, 1]] }, { points: [[2, 2.5], [2, 1]] }]),
    [false, true, true, false], 'y = 1 carried on to x = 4; x = 2 carried on to the top');
  assert.deepEqual(faceEdges(out, [{ points: [[1, 1], [2, 1], [2, 2], [1, 2]], closed: true }]), [true, true, true, true]);
  assert.deepEqual(faceEdges([[1, 1], [2, 1], [2, 2], [1, 2]], [{ points: [[1, 1], [2, 1], [2, 2], [1, 2]], closed: true }]), [false, false, false, false]);
  assert.deepEqual(faceEdges(out, [{ points: [[0, 0.001], [4, 0.001]] }]), [false, true, true, true], 'a line drawn along an edge (within 2 mm) counts as drawn');
  assert.deepEqual(faceEdges(out, []), [true, true, true, true]);
  const w = prismWalls({ origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] }, out, [], [true, false, true, true]);
  assert.deepEqual(w.map((x) => !!x.edge), [true, false, true, true]);
  const h = prismWalls({ origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] }, out, [[[1, 1], [1, 2], [2, 2], [2, 1]]], [true, true, true, true]);
  assert.deepEqual(h.map((x) => !!x.edge), [true, true, true, true, false, false, false, false], 'a hole\'s edges are drawn: a shape drawn inside');

  // the slab of the test above, its +x side leaning out 20 cm at the foot: with its face's edges
  // known, the Parts are the whole slab, the one by that side with the wedge
  const foot = 0.2, t = box([0, 0, 0], [4, 0.3, 3], foot);
  const g = faceOf(t, [1, 0.3, 1], [0, 1, 0]);
  const Q = (x, z) => to2(g.plane, [x, 0.3, z]);
  const lines = [{ points: [Q(2, -1), Q(2, 4)] }];
  const k = sketchPieces(g, lines);
  const zs = k.pieces.map((p) => ({ cells: prismCells(g.plane, p.outline, p.holes), walls: prismWalls(g.plane, p.outline, p.holes, faceEdges(p.outline, lines)) }));
  assert.ok(zs.every((z) => z.walls.filter((x) => !x.edge).length === 1), 'one wall each that cuts: the line');
  const d = divide(t, zs);
  assert.deepEqual(d.parts.map((x) => x.zone), [0, 1]);
  assert.ok(d.parts.every((x) => isClosed(x.solid)));
  near(d.parts[0].volume + d.parts[1].volume, volume(t), 1e-9);
  const v = d.parts.map((x) => x.volume).sort((x, y) => x - y);
  near(v[0], 2 * 3 * 0.3, 1e-6);
  near(v[1], 2 * 3 * 0.3 + foot * 0.3 / 2 * 3, 1e-6);

  // a piece in no Zone (its Zone removed) keeps the rest apart all the same
  const one = divide(t, [zs.find((z, i) => k.pieces[i].outline.some((q) => to3(g.plane, q)[0] > 3))]);
  assert.deepEqual(one.parts.map((x) => x.zone), [0, -1]);
  near(one.parts[0].volume, 2 * 3 * 0.3 + foot * 0.3 / 2 * 3, 1e-6);
});

test('a piece\'s length: on a wall along it, level; else the longer side of the smallest rectangle around it', () => {
  const wall = { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] }, floor = { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 0, -1] };
  near(pieceLength(wall, [[0, 0], [4, 0], [4, 6], [0, 6]]), 4, 1e-12);
  near(pieceLength(wall, [[0, 0], [4, 0], [5, 6], [-1, 6]]), 6, 1e-12);
  near(pieceLength(floor, [[0, 0], [4, 0], [4, 6], [0, 6]]), 6, 1e-12);
  // a rectangle 10 × 2 turned 30°: 10, not its width in x
  const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
  const turned = [[0, 0], [10, 0], [10, 2], [0, 2]].map(([x, y]) => [x * c - y * s, x * s + y * c]);
  near(pieceLength(floor, turned), 10, 1e-9);
  near(pieceLength(floor, [[0, 0], [3, 0], [0, 4]]), 4, 1e-12);   // a 3-4-5 triangle: 3 × 4 along its legs (5 × 2.4 along the long side is no smaller)
  assert.equal(pieceLength(floor, [[0, 0]]), 0);
});

test('a big face with a curved edge bent in and lines across it: cut in moments, every Part closed, each its piece × the thickness', { timeout: 20000 }, () => {
  // hundreds of convex cells along the bent-in edge; cut cell by cell this took minutes
  const r = Math.hypot(20, 20), arc = [];
  for (let k = 0; k <= 200; k++) { const x = 40 - (40 * k) / 200; arc.push([x, 50 - Math.sqrt(r * r - (x - 20) ** 2)]); }
  const s = slab([[0, 0], [40, 0], ...arc], 0, 0.5);
  const f = faceOf(s, [5, 0.5, 5], [0, 1, 0]);
  const P = (x, z) => to2(f.plane, [x, 0.5, z]);
  const k = sketchPieces(f, [
    { points: [P(10, -1), P(10, 31)] }, { points: [P(-1, 10), P(41, 10)] }, { points: [P(25, -1), P(28, 31)] },
    { points: [P(-1, 18), P(41, 20)] }, { points: [P(15, 5), P(35, 15)] },
  ]);
  assert.equal(k.pieces.length, 12);
  assert.ok(k.pieces.reduce((n, p) => n + prismCells(f.plane, p.outline, p.holes).length, 0) > 200);
  const t0 = performance.now();
  const d = divide(s, walled(f.plane, k.pieces));
  assert.ok(performance.now() - t0 < 5000, `${performance.now() - t0} ms`);
  assert.equal(d.parts.length, 12);
  for (const x of d.parts) {
    assert.ok(isClosed(x.solid));
    near(x.volume, k.pieces[x.zone].area * 0.5, 1e-9);
  }
  near(d.parts.reduce((n, x) => n + x.volume, 0), volume(s), 1e-9);
});

// ---------- drawing aids ----------
/** A face's outline only (the drawing aids read its edges): rings of [x, y]. */
function ringFace(outline, holes = []) {
  const edges = [];
  for (const r of [outline, ...holes]) for (let i = 0; i < r.length; i++) edges.push([...r[i], ...r[(i + 1) % r.length]]);
  return { plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] }, tris: [], edges, area: pieceArea(outline, holes) };
}
/** q turned by deg about the origin. */
const turn = (q, deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [q[0] * c - q[1] * s, q[0] * s + q[1] * c]; };
const lengthOf = (segs) => segs.reduce((n, [a, b]) => n + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);

test('the face\'s axes: the way its straight edges run most, square ones together; the grid from the corner of its box', () => {
  let ax = faceAxes(ringFace(square(2, 1, 12, 7)));
  assert.equal(ax.angle, 0);
  assert.deepEqual(ax.x, [1, 0]);
  nearPt(ax.origin, [2, 1]);
  // a slab turned 30°, one long edge in pieces (T-junctions), its corners somewhere else
  const turned = [[0, 0], [4, 0], [7, 0], [10, 0], [10, 6], [0, 6]].map((q) => turn(q, 30)).map(([x, y]) => [x + 100, y + 50]);
  ax = faceAxes(ringFace(turned));
  near(ax.angle, Math.PI / 6, 1e-12);
  nearPt(ax.origin, [100, 50], 1e-9);
  nearPt(inAxes(ax, turned[4]), [10, 6], 1e-9);
  nearPt(fromAxes(ax, [10, 6]), turned[4], 1e-9);
  // a curved edge in many short chords does not win over two straight ones at 30° and 120°
  const arc = [];
  for (let i = 0; i <= 40; i++) { const a = (Math.PI / 2) * (i / 40); arc.push([20 + 8 * Math.cos(a), 8 * Math.sin(a)]); }
  ax = faceAxes(ringFace([[0, 0], ...arc.map((q) => [q[0] - 8, q[1]]).slice(0, -1), [0, 8]].map((q) => turn(q, 30))));
  near(ax.angle, Math.PI / 6, 1e-9);
  // most of the edge at 10°, a short one level: 10°
  ax = faceAxes(ringFace([[0, 0], turn([10, 0], 10), turn([10, 5], 10), [0.5, 5.5], [0, 5.5]]));
  near((ax.angle * 180) / Math.PI, 10, 1e-9);
  // a shorter edge a hair off comes first: the longest one's way, exactly
  ax = faceAxes(ringFace([[0, 0], turn([12, 0.02], 10), turn([12, 6], 10), turn([-8, 6], 10), turn([-8, 0], 10)]));
  near((ax.angle * 180) / Math.PI, 10, 1e-12);
});

test('the grid: lines step apart along the axes from their origin, kept to the face, none on its edge, every tenth major; snapping to it', () => {
  // an L: a line where both arms are runs the whole way, one in a single arm stops at its end
  const L = ringFace([[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]]);
  const ax = faceAxes(L);
  const g = gridLines(L, ax, 1);
  assert.equal(g.minor.length + g.major.length, 18, '9 each way, none on the edges');
  const at = (x, y) => [...g.minor, ...g.major].filter(([a, b]) => (x != null ? Math.abs(a[0] - x) + Math.abs(b[0] - x) < 1e-9 : Math.abs(a[1] - y) + Math.abs(b[1] - y) < 1e-9));
  near(lengthOf(at(2, null)), 10);
  near(lengthOf(at(6, null)), 4);
  near(lengthOf(at(null, 6)), 4);
  // a hole splits a line; a line through the hole's edge as well
  const holed = ringFace(square(0, 0, 10, 10), [[[3, 3], [3, 7], [7, 7], [7, 3]]]);
  const h = gridLines(holed, faceAxes(holed), 1);
  const five = [...h.minor, ...h.major].filter(([a, b]) => Math.abs(a[0] - 5) < 1e-9 && Math.abs(b[0] - 5) < 1e-9);
  assert.equal(five.length, 2);
  near(lengthOf(five), 6);
  // turned: the lines run along the face's own axes
  const turned = ringFace(square(0, 0, 25, 3).map((q) => turn(q, 30)));
  const t = gridLines(turned, faceAxes(turned), 1);
  assert.equal(t.major.length, 2, 'at 10 and 20 m');
  for (const [a, b] of [...t.minor, ...t.major]) {
    const d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...d);
    const ang = (Math.atan2(d[1], d[0]) * 180) / Math.PI;
    assert.ok([30, -150, 120, -60].some((x) => Math.abs(ang - x) < 1e-6), `${ang}`);
    assert.ok(l === 3 || Math.abs(l - 25) < 1e-9 || Math.abs(l - 3) < 1e-9, `${l}`);
  }
  // too many lines: null; only near a point
  assert.equal(gridLines(turned, faceAxes(turned), 0.001), null);
  const near5 = gridLines(L, ax, 1, { around: [2, 2], reach: 1.5 });
  assert.equal(near5.minor.length + near5.major.length, 6, 'x 1, 2, 3 and y 1, 2, 3');
  for (const [a, b] of near5.minor) for (const q of [a, b]) assert.ok(q.every((x) => x >= 0.5 - 1e-9 && x <= 3.5 + 1e-9));
  // snapping: the nearest grid point, in the turned axes
  const tax = faceAxes(turned);
  nearPt(gridSnap(tax, fromAxes(tax, [2.4, 1.6]), 1), fromAxes(tax, [2, 2]), 1e-9);
  nearPt(gridSnap(tax, fromAxes(tax, [2.44, 1.66]), 0.1), fromAxes(tax, [2.4, 1.7]), 1e-9);
  near(angleIn(tax, turn([0, 1], 30)), 90, 1e-9);
  near(angleIn(tax, turn([0, -1], 30)), 270, 1e-9);
});

test('a grid at a spacing typed, X and Y apart: lines across x every X, across y every Y; snapping to its points', () => {
  const face = ringFace(square(0, 0, 10, 6));
  const ax = faceAxes(face);
  const g = gridLines(face, ax, [2.5, 2]);
  const all = [...g.minor, ...g.major];
  const across = (k) => all.filter(([a, b]) => Math.abs(a[k] - b[k]) < 1e-9).map(([a]) => Number(a[k].toFixed(9))).sort((x, y) => x - y);
  assert.deepEqual(across(0), [2.5, 5, 7.5], 'every 2.5 m along x, none on the edges');
  assert.deepEqual(across(1), [2, 4], 'every 2 m along y');
  for (const [a, b] of all) near(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.abs(a[0] - b[0]) < 1e-9 ? 6 : 10);
  assert.deepEqual(gridLines(face, ax, [2, 2]), gridLines(face, ax, 2), 'the same both ways: as one step');
  assert.deepEqual(gridLines(face, ax, [0, 2]), { minor: [], major: [] }, 'no spacing one way: none');
  assert.deepEqual(gridLines(face, ax, [2, 0]), { minor: [], major: [] }, 'nor the other');
  nearPt(gridSnap(ax, [3.6, 3.1], [2.5, 2]), [2.5, 4], 1e-9);
  nearPt(gridSnap(ax, [3.9, 0.9], [2.5, 2]), [5, 0], 1e-9);
  // turned: X along the face's own x
  const turned = ringFace(square(0, 0, 10, 6).map((q) => turn(q, 30)));
  const tax = faceAxes(turned);
  nearPt(gridSnap(tax, fromAxes(tax, [3.6, 3.1]), [2.5, 2]), fromAxes(tax, [2.5, 4]), 1e-9);
});

test('a direction snapped: along a ref or square to it within 3°, Shift to the nearest whatever the angle; the first ref wins a tie', () => {
  const axis = { d: [1, 0], kind: 'axis' };
  let s = snapDirection([1, 1], [6, 1.2], [axis]);
  nearPt(s.q, [6, 1]);
  assert.equal(s.mark, '∥');
  near(s.length, 5);
  s = snapDirection([1, 1], [0.8, -4], [axis]);
  nearPt(s.q, [1, -4]);
  nearPt(s.dir, [0, -1]);
  assert.equal(s.mark, '⊥');
  assert.equal(snapDirection([1, 1], [6, 2], [axis]), null, '11° off');
  s = snapDirection([1, 1], [6, 2], [axis], undefined, true);
  nearPt(s.q, [6, 1]);
  assert.equal(snapDirection([1, 1], [1, 1], [axis], undefined, true), null);
  // an edge at 30°: square to it
  const edge = { d: turn([1, 0], 30), kind: 'edge' };
  s = snapDirection([0, 0], turn([0.1, 4], 30), [axis, edge]);
  assert.equal(s.ref, edge);
  assert.equal(s.mark, '⊥');
  nearPt(s.q, turn([0, 4], 30), 1e-9);
  // the same way twice: the first
  const line = { d: [-1, 0], kind: 'line' };
  assert.equal(snapDirection([0, 0], [3, 0.05], [line, axis]).ref, line);
});

test('where a guide meets a segment or leaves the face; a rectangle along given axes, anticlockwise whichever corner is dragged to', () => {
  nearPt(lineHit([0, 1], [1, 0], [5, -2], [5, 8]), [5, 1]);
  assert.equal(lineHit([0, 1], [1, 0], [5, 2], [5, 8]), null, 'past its end');
  assert.equal(lineHit([0, 1], [1, 0], [0, 3], [9, 3]), null, 'parallel');
  nearPt(lineHit([0, 1], [1, 0], [-5, -2], [-5, 8]), [-5, 1], 1e-12);
  const f = ringFace(square(0, 0, 10, 6));
  nearPt(rayOut(f, [2, 3], [1, 0]), [10, 3]);
  nearPt(rayOut(f, [0, 3], [0, 1]), [0, 6], 1e-12);
  const n = nearestOn([3, 4], [0, 0], [10, 0]);
  near(n.d, 4);
  nearPt(n.at, [3, 0]);

  for (const b of [[3, 2], [-3, 2], [-3, -2], [3, -2]]) {
    const r = rectangle([1, 1], [1 + b[0], 1 + b[1]], [1, 0]);
    assert.equal(r.length, 4);
    near(ringArea(r), 6);
    nearPt(r[0], [1, 1]);
    assert.ok(r.some((q) => Math.abs(q[0] - 1 - b[0]) + Math.abs(q[1] - 1 - b[1]) < 1e-12), 'the corner across');
  }
  // along an edge at 30°: its sides along it and square to it
  const x = turn([1, 0], 30);
  const r = rectangle([0, 0], turn([4, 1.5], 30), x);
  near(ringArea(r), 6, 1e-9);
  nearPt(r[1], turn([4, 0], 30), 1e-9);
  // a rectangle drawn inside a face is a piece of it, with the rest around
  const out = sketchPieces(faceFrom(square(0, 0, 10, 6)), [{ points: rectangle([2, 2], [5, 4], [1, 0]), closed: true }]);
  assert.deepEqual(areas(out), [6, 54]);
});

test('an edge picked whole: a curve\'s chords joined end to end, stopped at a corner; a round hole all the way round', () => {
  const R = 10, arc = [];
  for (let i = 0; i <= 40; i++) { const a = (Math.PI / 2) * (i / 40); arc.push([R * Math.cos(a), R * Math.sin(a)]); }
  const f = ringFace([[0, 0], ...arc]);   // (0, 0), (10, 0), the arc round to (0, 10)
  let c = edgeChain(f, 0);
  assert.deepEqual(c, { points: [[0, 0], [10, 0]], closed: false }, 'a straight edge alone');
  c = edgeChain(f, 17);
  assert.equal(c.closed, false);
  assert.equal(c.points.length, 41, 'the whole arc');
  nearPt(c.points[0], [10, 0], 1e-12);
  nearPt(c.points.at(-1), [0, 10], 1e-12);
  // a round hole (its edges clockwise, the face on their left)
  const hole = [];
  for (let i = 0; i < 24; i++) { const a = -(2 * Math.PI * i) / 24; hole.push([20 + 2 * Math.cos(a), 5 + 2 * Math.sin(a)]); }
  const g = ringFace(square(0, 0, 40, 10), [hole]);
  c = edgeChain(g, 4 + 7);
  assert.equal(c.closed, true);
  assert.equal(c.points.length, 24);
  // a bend of 30° is a corner
  const bent = ringFace([[0, 0], [10, 0], turn([10, 0], 30).map((x, i) => x + [10, 0][i]), [0, 10]]);
  assert.equal(edgeChain(bent, 0).points.length, 2);
});

test('a line moved square to itself: left for more than 0, right for less, each corner where its stretches meet', () => {
  assert.deepEqual(offsetLine([[0, 0], [10, 0]], 2), [[0, 2], [10, 2]]);
  const L = offsetLine([[0, 0], [10, 0], [10, 10]], 1);
  [[0, 1], [9, 1], [9, 10]].forEach((q, i) => nearPt(L[i], q, 1e-12));
  const R = offsetLine([[0, 0], [10, 0], [10, 10]], -1);
  [[0, -1], [11, -1], [11, 10]].forEach((q, i) => nearPt(R[i], q, 1e-12));
  const sq = offsetLine(square(0, 0, 10, 10), 1, true);
  [[1, 1], [9, 1], [9, 9], [1, 9]].forEach((q, i) => nearPt(sq[i], q, 1e-12));
  // an arc's chords moved 2 in: every chord 2 from its own, the corners on a circle 2 / cos(half a turn) in
  const arc = [];
  for (let i = 0; i <= 20; i++) { const a = (Math.PI / 2) * (i / 20); arc.push([10 * Math.cos(a), 10 * Math.sin(a)]); }
  const inner = offsetLine(arc, 2);
  const half = Math.PI / 80;
  for (const q of inner.slice(1, -1)) near(Math.hypot(...q), 10 - 2 / Math.cos(half), 1e-9);
});

test('a line kept to the face: its ends off the face taken back to the edge; one off the face is none', () => {
  const f = faceFrom(square(0, 0, 10, 6));
  assert.deepEqual(trimToFace(f, [[-2, 3], [12, 3]]), [[0, 3], [10, 3]]);
  assert.deepEqual(trimToFace(f, [[2, 3], [12, 3]]), [[2, 3], [10, 3]]);
  assert.deepEqual(trimToFace(f, [[2, 3], [5, 3]]), [[2, 3], [5, 3]]);
  const bent = trimToFace(f, [[-2, 1], [2, 1], [2, 9]]);
  [[0, 1], [2, 1], [2, 6]].forEach((q, i) => nearPt(bent[i], q, 1e-12));
  assert.equal(trimToFace(f, [[-5, -5], [-1, -1]]), null);
});

test('a stretch\'s distance to the nearest parallel edge or line beside it: signed by its side, the middle of where they overlap', () => {
  const others = [
    { a: [0, 0], b: [10, 0], kind: 'edge' },
    { a: [0, 6], b: [10, 6], kind: 'edge' },
    { a: [20, 3.5], b: [30, 3.5], kind: 'line' },      // parallel but not beside it
    { a: [2, 2], b: [2, 5], kind: 'line' },           // square to it
  ];
  let g = parallelGap([1, 4], [9, 4], others);
  assert.equal(g.kind, 'edge');
  near(g.d, -2, 1e-12);
  nearPt(g.at, [5, 4], 1e-12);
  nearPt(g.to, [5, 6], 1e-12);
  g = parallelGap([1, 1.5], [9, 1.5], others);
  near(g.d, 1.5, 1e-12);
  nearPt(g.to, [5, 0], 1e-12);
  // reversed: the other side
  g = parallelGap([9, 1.5], [1, 1.5], others);
  near(g.d, -1.5, 1e-12);
  // a hair off parallel still counts; 2° does not
  assert.ok(parallelGap([1, 4], [9, 4.05], others));
  assert.equal(parallelGap([1, 4], [9, 4.3], [others[1]]), null);
  // none beside it
  assert.equal(parallelGap([12, 4], [18, 4], others.slice(0, 2)), null);
  // one on its own line is no distance: the next one is
  near(parallelGap([1, 4], [9, 4], [...others, { a: [0, 4], b: [3, 4], kind: 'line' }]).d, -2, 1e-12);
  assert.deepEqual(stretchOf({ points: square(0, 0, 2, 2), closed: true }, 3), [[0, 2], [0, 0]]);
});

test('a stretch moved square to itself: its ends slide along the stretches next to it, an open end moves square', () => {
  // a rectangle's top moved up 1: the sides lengthen
  const rect = { points: square(0, 0, 4, 2), closed: true };
  let m = moveStretch(rect, 2, -1);   // the top runs right to left: its left is down, so -1 is up
  assert.deepEqual(m.points, [[0, 0], [4, 0], [4, 3], [0, 3]]);
  assert.equal(m.closed, true);
  near(ringArea(m.points), 12);
  // a straight open line moved: both ends square
  m = moveStretch({ points: [[0, 0], [10, 0]], closed: false }, 0, 2);
  assert.deepEqual(m.points, [[0, 2], [10, 2]]);
  // the middle stretch of a bent line: its ends slide along the stretches before and after
  m = moveStretch({ points: [[0, 0], [5, 0], [5, 5], [10, 5]], closed: false }, 1, 1);   // up the middle; its left is -x
  [[0, 0], [4, 0], [4, 5], [10, 5]].forEach((q, i) => nearPt(m.points[i], q, 1e-9));
  // a closed shape's first stretch: its first end slides along the last stretch
  m = moveStretch({ points: [[0, 0], [4, 0], [2, 4]], closed: true }, 0, 1);
  [[0.5, 1], [3.5, 1], [2, 4]].forEach((q, i) => nearPt(m.points[i], q, 1e-9));
  // a slanted neighbour: the end slides along it, keeping its way
  m = moveStretch({ points: [[0, 0], [10, 0], [12, 4]], closed: false }, 0, -1);   // down 1
  nearPt(m.points[0], [0, -1], 1e-9);
  nearPt(m.points[1], [9.5, -1], 1e-9);
  nearPt(m.points[2], [12, 4], 1e-12);
});

test('a stretch deleted: an open line falls into the parts before and after it, a closed one opens there', () => {
  const open = { points: [[0, 0], [1, 0], [2, 0], [3, 0]], closed: false };
  assert.deepEqual(deleteStretch(open, 1), [{ points: [[0, 0], [1, 0]], closed: false }, { points: [[2, 0], [3, 0]], closed: false }]);
  assert.deepEqual(deleteStretch(open, 0), [{ points: [[1, 0], [2, 0], [3, 0]], closed: false }]);
  assert.deepEqual(deleteStretch({ points: [[0, 0], [1, 0]], closed: false }, 0), []);
  const rect = { points: square(0, 0, 4, 2), closed: true };
  assert.deepEqual(deleteStretch(rect, 3), [{ points: square(0, 0, 4, 2), closed: false }], 'the left side gone: open from its first corner');
  assert.deepEqual(deleteStretch(rect, 0), [{ points: [[4, 0], [4, 2], [0, 2], [0, 0]], closed: false }]);
});

test('a piece\'s label goes inside it: a rectangle\'s middle, in an L\'s larger arm, in a ring not its hole', () => {
  const inRing = (q, ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > q[1]) !== (yj > q[1]) && q[0] < ((xj - xi) * (q[1] - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  nearPt(labelPoint(square(0, 0, 4, 2)), [2, 1], 1e-12);
  nearPt(labelPoint(square(0, 0, 4, 2).reverse()), [2, 1], 1e-12, 'clockwise too');
  // an L: 10 long one way, 2 the other; its middle by area lies outside it, the label not
  const L = [[0, 0], [10, 0], [10, 2], [2, 2], [2, 6], [0, 6]];
  const q = labelPoint(L);
  assert.ok(inRing(q, L), `inside the L: ${q}`);
  assert.ok(q[1] < 2, 'in the long arm');
  // turned the other way, the long arm up: in it whichever comes first
  const L2 = [[0, 0], [6, 0], [6, 2], [2, 2], [2, 10], [0, 10]];
  const q2 = labelPoint(L2);
  assert.ok(inRing(q2, L2) && q2[0] < 2, `in the long arm: ${q2}`);
  const q3 = labelPoint([...L].reverse());
  assert.ok(inRing(q3, L) && q3[1] < 2, `clockwise, in the long arm: ${q3}`);
  // a ring: in the band, not the hole
  const hole = square(3, 3, 7, 7).reverse();
  const r = labelPoint(square(0, 0, 10, 10), [hole]);
  assert.ok(inRing(r, square(0, 0, 10, 10)) && !inRing(r, square(3, 3, 7, 7)), `in the band: ${r}`);
  assert.equal(labelPoint([]), null);
});

test('how much of one piece lies in another: rectangles crossing, either way round, holes left out, apart none', () => {
  near(pieceOverlap({ outline: square(0, 0, 4, 2) }, { outline: square(1, 1, 6, 5) }), 3, 1e-12);
  near(pieceOverlap({ outline: square(0, 0, 4, 2).reverse() }, { outline: square(1, 1, 6, 5) }), 3, 1e-12, 'clockwise too');
  near(pieceOverlap({ outline: square(0, 0, 4, 2) }, { outline: square(0, 0, 4, 2) }), 8, 1e-12, 'the same');
  // a ring against the square in its hole and across it
  const ring = { outline: square(0, 0, 10, 10), holes: [square(3, 3, 7, 7).reverse()] };
  near(pieceOverlap(ring, { outline: square(4, 4, 6, 6) }), 0, 1e-12, 'in the hole');
  near(pieceOverlap(ring, { outline: square(2, 4, 8, 6) }), 4, 1e-9, 'across the hole: its two ends');
  near(pieceOverlap({ outline: square(4, 4, 6, 6) }, ring), 0, 1e-12, 'either way round');
  // an L against the bar along its foot
  const L = { outline: [[0, 0], [10, 0], [10, 2], [2, 2], [2, 6], [0, 6]] };
  near(pieceOverlap(L, { outline: square(-1, -1, 11, 1) }), 10, 1e-9);
  assert.equal(pieceOverlap({ outline: square(0, 0, 1, 1) }, { outline: square(2, 2, 3, 3) }), 0, 'apart');
});

test('a face whose triangles meet along a part of an edge only is one; one that only touches it is another', () => {
  // rectangles in the plane z = 0, two triangles each, that share no corner
  const quads = [[0, 0, 4, 1], [1, 1, 2, 2], [0.5, 2, 1.5, 3], [6, 0, 7, 1]], pos = [];
  for (const [x0, y0, x1, y1] of quads) pos.push(x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y0, 0, x1, y1, 0, x0, y1, 0);
  pos.push(3, 1, 0, 3.5, 2, 0, 2.5, 2, 0);   // stands on the first with its tip
  const s = solidOf([{ positions: new Float32Array(pos) }]);
  const f = faceOf(s, [3.5, 0.5, 0], [0, 0, 1]);
  near(f.area, 6);
  near(f.edges.reduce((t, e) => t + Math.hypot(e[2] - e[0], e[3] - e[1]), 0), 10 + 2 + 3);   // along the outside, once
  near(faceOf(s, [1, 2.5, 0], [0, 0, 1]).area, 6);
  near(faceOf(s, [6.5, 0.5, 0], [0, 0, 1]).area, 1);
  near(faceOf(s, [3, 1.8, 0], [0, 0, 1]).area, 0.5);
});

/** An arc as a drawing's is drawn (1 mm), as it is kept in the .glb: to 0.01 mm, in float32. */
const arc = (cx, cy, r, start, sweep) => { const p = [...new Float32Array(arcPoints(cx, cy, r, start, sweep, 0.001).map((v) => Math.round(v * 1e5) / 1e5))]; return Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]); };

test('the points along an arc are told from its ends and from points really drawn', () => {
  for (const [r, sweep] of [[0.3, 2], [0.8, -3], [5, 1], [20, 1], [300, 1 / 3], [1000, -0.3], [3000, 0.1]]) {
    const on = alongArc(arc(0, 0, r, 1, sweep));
    assert.deepEqual([on[0], on.at(-1), on.slice(1, -1).every(Boolean)], [false, false, true], `radius ${r}`);
  }
  assert.ok(alongArc(arc(0, 0, 20, 0, 2 * Math.PI).slice(0, -1), true).every(Boolean), 'a circle has no ends');
  // a straight, an arc, a straight: where they meet are points to go to
  const mixed = [[-30, -20], [0, -20], ...arc(0, 0, 20, -Math.PI / 2, Math.PI / 2).slice(1), [20, 30]], on = alongArc(mixed);
  assert.deepEqual(mixed.filter((_, i) => !on[i]).map((q) => q.map(Math.round)), [[-30, -20], [0, -20], [20, 0], [20, 30]]);
  const none = (points, closed, say) => assert.ok(!alongArc(points, closed).some(Boolean), say);
  none(Array.from({ length: 20 }, (_, i) => [300 * Math.cos(i / 60), 300 * Math.sin(i / 60)]), false, 'a point every 5 m of a curve, 1 cm beside it between them');
  none(Array.from({ length: 20 }, (_, i) => [i, 0]), false, 'a point every metre of a straight line');
  none(Array.from({ length: 20 }, (_, i) => [i, i % 2 ? 0.01 : 0]), false, 'a zigzag');
  none(Array.from({ length: 16 }, (_, i) => [0.3 * Math.cos((i * Math.PI) / 8), 0.3 * Math.sin((i * Math.PI) / 8)]), true, 'a column with 16 sides');
  none([[0, 0], [4, 0], [4, 3], [0, 3]], true, 'a rectangle');
});

test("the points along a drawing's spline are kept with its line: told by the drawing, whatever their shape, also after a stretch is moved or deleted", () => {
  // uneven points with straight stretches in between, as a spline that bends both ways has: nothing in their shape says it
  const q = [[0, 0], [1, 0], [2.5, 0.01], [3, 0.02], [4, 0.02], [6, 0], [7, -0.1]], segs = q.slice(1).map((p, i) => [q[i], p, i > 0, i < q.length - 2]);
  assert.ok(!alongArc(q).some(Boolean));
  const [l] = chainsOf(segs);
  assert.deepEqual(l, { points: q, closed: false, along: [1, 2, 3, 4, 5] });
  assert.deepEqual(alongArc(l.points, l.closed, l.along), [false, true, true, true, true, true, false]);
  // another line that ends on one of them, or goes on from its end: that one is a point to go to
  assert.deepEqual(chainsOf([...segs, [q[6], [9, 9]]])[0].along, [1, 2, 3, 4, 5]);
  assert.deepEqual(chainsOf([...segs, [q[3], [3, 5]]]).map((x) => x.along ?? []), [[1, 2], [1, 2], []]);
  assert.equal(chainsOf([[[0, 0], [1, 0]], [[1, 0], [1, 1]]])[0].along, undefined);
  // moved: the two points of that stretch are corners now; deleted: two lines, each with its own
  assert.deepEqual(moveStretch(l, 2, 1).along, [1, 4, 5]);
  assert.deepEqual(deleteStretch(l, 2).map((x) => alongArc(x.points, x.closed, x.along)), [[false, true, false], [false, true, true, false]]);
  const ring = { points: [[0, 0], [4, 0], [4, 4], [0, 4]], closed: true, along: [1, 2, 3] };
  assert.deepEqual(deleteStretch(ring, 0), [{ points: [[4, 0], [4, 4], [0, 4], [0, 0]], closed: false, along: [0, 1, 2] }]);
  assert.deepEqual(arcStretches([l]).length, 6);
  // the ends either way of a stretch of it, in the drawing itself
  const at = (i) => q[(i + 1) >> 1], id = (i) => (i + 1) >> 1;
  assert.deepEqual(cornersBy(id, (i) => q[i], 6, 3, (i) => i > 0 && i < 6), [q[0], q[6]]);
  assert.deepEqual(cornersBy(id, (i) => q[i], 6, 3), [q[3], q[4]]);
  assert.equal(at(1), q[1]);
});

test("a drawing's line: the ends of the arc on either side of a segment of it, the corners of any other", () => {
  const mixed = [[-30, -20], [0, -20], ...arc(0, 0, 20, -Math.PI / 2, Math.PI / 2).slice(1), [20, 30]], apart = [[50, 0], [60, 0]], pts = [...mixed, ...apart];
  // two vertices a segment, those of the next one shared; then a line on its own
  const ids = [...mixed.slice(1).flatMap((_, i) => [i, i + 1]), mixed.length, mixed.length + 1], n = ids.length / 2;
  const by = (k) => cornersBy((i) => ids[i], (i) => pts[i], n, k).map((q) => q.map(Math.round));
  assert.deepEqual(by(0), [[-30, -20], [0, -20]]);
  for (const k of [1, 2, 10, n - 3]) assert.deepEqual(by(k), [[0, -20], [20, 0]], `segment ${k}`);
  assert.deepEqual(by(n - 2), [[20, 0], [20, 30]]);
  assert.deepEqual(by(n - 1), [[50, 0], [60, 0]]);
});
