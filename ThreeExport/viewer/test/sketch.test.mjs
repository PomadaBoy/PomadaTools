// Sketches (src/sketch.js): the clicked face of an Element, lines drawn on it carried on to its
// edges, the pieces they make, and those pieces as endless prisms that cut the Element exactly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sketchPlane, normalOf, to2, to3, faceOf, inFace, sketchPieces, convexParts, prismCells, prismWalls, ringArea, pieceArea, triangles } from '../src/sketch.js';
import { solidOf, divide, volume, isClosed, SLIVER } from '../src/split.js';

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

test('cut by the pieces\' walls: the same Parts as cell by cell; a slab a little wider at its foot is not shaved, a much wider one keeps what is past the face apart', () => {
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
