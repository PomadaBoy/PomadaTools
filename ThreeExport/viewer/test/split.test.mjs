// The cut for Zones and Parts (src/split.js): closed solids split exactly by planes, the cut
// faces closed again, so every piece is a closed solid and the volumes add up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solidOf, splitByPlane, clip, divide, volume, area, isClosed, renderGroups, plane, crosses, cutByWalls, uniqueWalls, pointClear, CRACK, SLIVER } from '../src/split.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

/** A box from lo to hi as a mesh with its own vertices per face, as exports write them (normals per face); foot: its +x side that much further out at the bottom (y0). */
function box(lo, hi, foot = 0) {
  const [x0, y0, z0] = lo, [x1, y1, z1] = hi;
  const faces = [
    [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], // +x
    [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], // -x
    [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], // +y
    [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], // -y
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], // +z
    [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]], // -z
  ];
  const positions = [], index = [];
  for (const f of faces) {
    const b = positions.length / 3;
    for (const p of f) positions.push(p[0] === x1 && p[1] === y0 ? x1 + foot : p[0], p[1], p[2]);
    index.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return { positions: new Float32Array(positions), index: new Uint32Array(index) };
}

/** A polygon in (x, z), anticlockwise, pulled along y from y0 to y1; its ends fanned from the first point. */
function prism(poly, y0, y1) {
  const positions = [], index = [];
  const add = (pts) => { const n = positions.length / 3; for (const q of pts) positions.push(...q); return n; };
  const k = poly.length;
  const front = add(poly.map(([x, z]) => [x, y0, z]));
  const back = add(poly.map(([x, z]) => [x, y1, z]));
  for (let i = 1; i < k - 1; i++) index.push(front, front + i, front + i + 1, back, back + i + 1, back + i);
  for (let i = 0; i < k; i++) {
    const [a, b] = [poly[i], poly[(i + 1) % k]];
    const n = add([[a[0], y1, a[1]], [b[0], y1, b[1]], [b[0], y0, b[1]], [a[0], y0, a[1]]]);
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  return { positions: new Float32Array(positions), index: new Uint32Array(index) };
}

/** A ring (a square tube along z): an outer square minus an inner one, from z0 to z1. */
function ring(r0, r1, z0, z1) {
  const sq = (r) => [[-r, -r], [r, -r], [r, r], [-r, r]];
  const o = sq(r1), i = sq(r0), positions = [], index = [];
  const quad = (a, b, c, d) => { const n = positions.length / 3; positions.push(...a, ...b, ...c, ...d); index.push(n, n + 1, n + 2, n, n + 2, n + 3); };
  for (let k = 0; k < 4; k++) {
    const [a, b] = [o[k], o[(k + 1) % 4]], [c, d] = [i[k], i[(k + 1) % 4]];
    quad([...a, z0], [...b, z0], [...b, z1], [...a, z1]);              // outside wall, facing out
    quad([...d, z0], [...c, z0], [...c, z1], [...d, z1]);              // inside wall, facing the hole
    quad([...a, z1], [...b, z1], [...d, z1], [...c, z1]);              // top
    quad([...b, z0], [...a, z0], [...c, z0], [...d, z0]);              // bottom
  }
  return { positions: new Float32Array(positions), index: new Uint32Array(index) };
}

/** A cylinder about z with n sides, smooth normals as a curved face would have. */
function cylinder(r, z0, z1, n = 48) {
  const positions = [], normals = [], index = [];
  const at = (k) => [r * Math.cos((2 * Math.PI * k) / n), r * Math.sin((2 * Math.PI * k) / n)];
  for (let k = 0; k < n; k++) {
    const [a, b] = [at(k), at(k + 1)], v = positions.length / 3;
    positions.push(...a, z0, ...b, z0, ...b, z1, ...a, z1);
    normals.push(a[0] / r, a[1] / r, 0, b[0] / r, b[1] / r, 0, b[0] / r, b[1] / r, 0, a[0] / r, a[1] / r, 0);
    index.push(v, v + 1, v + 2, v, v + 2, v + 3);
    const t = positions.length / 3;
    positions.push(0, 0, z1, ...a, z1, ...b, z1, 0, 0, z0, ...b, z0, ...a, z0);
    normals.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1);
    index.push(t, t + 1, t + 2, t + 3, t + 4, t + 5);
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), index: new Uint32Array(index) };
}

const one = (m, matrix = null) => solidOf([{ ...m, matrix }]);
const up = (h) => plane([0, 0, 1], [0, 0, h]);

test('a box cut in two: two closed boxes, the volumes add up, the cut faces are marked', () => {
  const s = one(box([0, 0, 0], [2, 3, 4]));
  assert.ok(isClosed(s));
  near(volume(s), 24);
  near(area(s), 2 * (6 + 8 + 12));
  const { below, above } = splitByPlane(s, up(1));
  assert.ok(isClosed(below) && isClosed(above));
  near(volume(below), 6);
  near(volume(above), 18);
  near(area(below, { cut: false }), 6 + 2 * (2 + 3), 1e-9);   // bottom and sides, without the cut face
  near(area(below) - area(below, { cut: false }), 6);           // the cut face
});

test('planes through vertices and along faces: no slivers, nothing cut that only touches', () => {
  const s = one(box([0, 0, 0], [1, 1, 1]));
  for (const h of [0, 1, 1 + 1e-7, -1e-7, 1 - 1e-7, 1e-7]) {
    const r = splitByPlane(s, up(h));
    assert.ok(!r.below || !r.above, `a plane at ${h} only touches`);
  }
  // diagonal through two edges: two closed wedges of half the volume
  const d = splitByPlane(s, plane([1, -1, 0], [0, 0, 0]));
  assert.ok(isClosed(d.below) && isClosed(d.above));
  near(volume(d.below), 0.5);
  near(volume(d.above), 0.5);
  // an L in one mesh: the plane runs along the step; the step face stays with the lower piece,
  // and the cut face is only where there is material on both sides
  const L = one(prism([[1, 1], [1, 2], [0, 2], [0, 0], [2, 0], [2, 1]], 0, 1));
  assert.ok(isClosed(L));
  near(volume(L), 3);
  const l = splitByPlane(L, up(1));
  assert.ok(isClosed(l.below) && isClosed(l.above));
  near(volume(l.below), 2);
  near(volume(l.above), 1);
  near(area(l.below) - area(l.below, { cut: false }), 1);
  near(area(l.above) - area(l.above, { cut: false }), 1);
  // two boxes touching along a face, cut along it: nothing to close
  const two = solidOf([{ ...box([0, 0, 0], [2, 1, 1]) }, { ...box([0, 0, 1], [1, 1, 2]) }]);
  const t = splitByPlane(two, up(1));
  near(volume(t.below), 2);
  near(volume(t.above), 1);
  near(area(t.below), area(t.below, { cut: false }));
});

test('a cut through a hole: the cut face is a ring, with its hole left open', () => {
  const s = one(ring(1, 2, 0, 3));
  near(volume(s), (16 - 4) * 3);
  const { below, above } = splitByPlane(s, up(1));
  assert.ok(isClosed(below) && isClosed(above));
  near(volume(below), 12);
  near(volume(above), 24);
  near(area(below) - area(below, { cut: false }), 12);
});

test('turned and moved meshes, a smooth cylinder: exact, and the normals stay smooth on the curved side', () => {
  const c = cylinder(0.5, 0, 2);
  const m = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 100.25, -7, 3, 1];   // column-major: turned about y, moved
  const s = one(c, m);
  const v = volume(s);
  near(v, 48 / 2 * 0.25 * Math.sin((2 * Math.PI) / 48) * 2, 1e-6);   // the mesh is float32
  const { below, above } = splitByPlane(s, plane([1, 0, 0], [100.25 + 0.7, 0, 0]));
  near(volume(below) + volume(above), v, 1e-9);
  assert.ok(isClosed(below) && isClosed(above));
  const g = renderGroups(above, [100, 0, 0])[0];
  assert.equal(g.positions.length, g.normals.length);
  // every corner on the curved side, the cut points too: its normal points away from the axis
  // (y, z), not along a flat face's
  let side = 0, bad = 0;
  for (let i = 0; i < g.normals.length; i += 3) {
    const [nx, ny, nz] = [g.normals[i], g.normals[i + 1], g.normals[i + 2]];
    if (Math.abs(nx) > 1e-6) continue;   // the ends and the cut face
    const [py, pz] = [g.positions[i + 1] + 7, g.positions[i + 2] - 3];
    side++;
    if (!(Math.abs(ny * pz - nz * py) < 1e-4 * Math.hypot(py, pz) && ny * py + nz * pz > 0)) bad++;
  }
  assert.ok(side > 0);
  assert.equal(bad, 0, 'side normals point out from the axis');
});

test('a mirrored instance (as Revit exports stand): its triangles turned back, so it is a solid like any other', () => {
  const mirrored = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1];   // x -> -x, moved
  const s = one(box([0, 0, 0], [2, 1, 1]), mirrored);
  assert.ok(isClosed(s));
  near(volume(s), 2);
  const { below, above } = splitByPlane(s, plane([1, 0, 0], [4, 0, 0]));
  near(volume(below), 1);
  near(volume(above), 1);
  // its normals still point out: the +x face of the box now faces -x
  const g = renderGroups(s)[0];
  let out = 0;
  for (let i = 0; i < g.normals.length; i += 3) if (g.normals[i] < -0.5 && g.positions[i] < 3.5) out++;
  assert.equal(out, 6, 'the face at x = 3 faces -x');
});

test('a mesh wound the other way than its normals look (an IFC shape first met mirrored): the solid faces out, plain and mirrored', () => {
  const { positions, normals, index } = renderGroups(one(box([0, 0, 0], [2, 1, 1])))[0], other = Uint32Array.from({ length: positions.length / 3 }, (_, i) => (index ?? Array.from({ length: positions.length / 3 }, (_x, k) => k))[i - (i % 3) + [0, 2, 1][i % 3]]);
  const mirrored = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1], plain = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const ids of [index ?? null, other]) for (const matrix of [plain, mirrored]) {
    const s = solidOf([{ positions, normals, index: ids, matrix }]);
    near(volume(s), 2);
    for (let f = 0; f < s.t.length / 3; f++) {
      const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((i) => s.p[3 * s.t[3 * f + k] + i])), u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      assert.ok(n[0] * s.n[9 * f] + n[1] * s.n[9 * f + 1] + n[2] * s.n[9 * f + 2] > 0.9 * Math.hypot(...n), 'its normals look the same way');
    }
  }
});

test('each triangle remembers the mesh it came from (a layered wall keeps its colours); the cut face joins the biggest', () => {
  const b = box([0, 0, 0], [1, 1, 1]);
  // the same box as two meshes: four sides in one, top and bottom in the other
  const sides = { positions: b.positions, index: b.index.slice(0, 24) };
  const caps = { positions: b.positions, index: b.index.slice(24) };
  const s = solidOf([caps, sides]);
  assert.ok(isClosed(s));
  const { above } = splitByPlane(s, plane([1, 0, 0], [0.5, 0, 0]));
  const groups = renderGroups(above, [0, 0, 0]);
  assert.deepEqual(groups.map((g) => g.src), [0, 1]);
  const tris = groups.map((g) => g.positions.length / 9);
  // mesh 0 (top and bottom): 3 triangles of each face's half; mesh 1: the +x face whole, 3 of each side's half, and the cut face
  assert.equal(tris[0], 4 * 1.5);
  assert.ok(tris[1] >= 2 + 2 * 3 + 2, String(tris[1]));
  assert.equal(tris.reduce((n, x) => n + x, 0), above.t.length / 3);
});

test('clip by a box: the inside, and the outside as closed pieces; all of it adds up', () => {
  const s = one(box([0, 0, 0], [10, 1, 1]));
  const cell = [plane([1, 0, 0], [6, 0, 0]), plane([-1, 0, 0], [2, 0, 0]), plane([0, 0, 1], [0, 0, 5])];
  const { inside, outside } = clip(s, cell);
  near(volume(inside), 4);
  near(outside.reduce((n, p) => n + volume(p), 0), 6);
  assert.ok(isClosed(inside) && outside.every(isClosed));
});

test('divide: Zones in order, the first one wins where they overlap, the rest is one piece, tiny pieces go to their neighbour', () => {
  const s = one(box([0, 0, 0], [10, 1, 1]));
  const band = (a, b) => [[plane([-1, 0, 0], [a, 0, 0]), plane([1, 0, 0], [b, 0, 0])]];
  const r = divide(s, [{ cells: band(0, 4) }, { cells: band(3, 7) }, { cells: band(20, 30) }]);
  assert.deepEqual(r.parts.map((p) => p.zone), [0, 1, -1]);
  near(r.parts[0].volume, 4);
  near(r.parts[1].volume, 3);
  near(r.parts[2].volume, 3);
  near(r.parts.reduce((n, p) => n + p.volume, 0), 10);
  assert.ok(r.parts.every((p) => isClosed(p.solid)));
  // wholly inside one Zone: not cut, it counts for that Zone
  assert.deepEqual(divide(s, [{ cells: band(20, 30) }, { cells: band(-1, 11) }]), { whole: 1 });
  // crossed by no Zone
  assert.deepEqual(divide(s, [{ cells: band(20, 30) }]), { whole: -1 });
  // a Zone that only grazes it, 5 µm deep: no Part of its own
  const g = divide(s, [{ cells: [[plane([-1, 0, 0], [9.999995, 0, 0])]] }]);
  assert.deepEqual(g, { whole: -1 });
});

// ---------- walls ----------
/** A wall square to x at x, from z = ta to tb, endless in y. */
const wallX = (x, ta, tb) => ({ n: [1, 0, 0], d: x, w: [0, 0, 1], ta, tb });

test('a wall crosses a solid only where it is: not past its ends, not along its side; endless, anywhere', () => {
  const s = one(box([0, 0, 0], [4, 1, 2]));
  assert.equal(crosses(s, wallX(2, 0.5, 1.5)), true);
  assert.equal(crosses(s, wallX(2, -3, 0.1)), true, 'a little way in');
  assert.equal(crosses(s, wallX(2, 3, 5)), false, 'past its end');
  assert.equal(crosses(s, wallX(2, -3, 0)), false, 'up to its end');
  assert.equal(crosses(s, wallX(4, 0, 2)), false, 'along its side');
  assert.equal(crosses(s, wallX(5, 0, 2)), false, 'beside it');
  assert.equal(crosses(s, { n: [1, 0, 0], d: 2 }), true, 'endless');
  assert.equal(crosses(s, { n: [1, 0, 0], d: 4 }), false);
});

test('a wall from corner to corner crosses, also where the face\'s triangles meet along it (none crosses it then)', () => {
  // a 4 × 2 slab 0.5 thick, in x and z; its top and bottom two triangles each, split along one diagonal or the other
  const slab = (along) => {
    const P = [[0, 0, 0], [4, 0, 0], [4, 0, 2], [0, 0, 2], [0, 0.5, 0], [4, 0.5, 0], [4, 0.5, 2], [0, 0.5, 2]];
    const quad = (a, b, c, d, other) => (other ? [a, b, d, b, c, d] : [a, b, c, a, c, d]);
    const index = [
      ...quad(0, 1, 2, 3, !along), ...quad(4, 7, 6, 5, !along),
      ...quad(0, 4, 5, 1), ...quad(1, 5, 6, 2), ...quad(2, 6, 7, 3), ...quad(3, 7, 4, 0),
    ];
    // each triangle facing out
    for (let k = 0; k < index.length; k += 3) {
      const [a, b, c] = [P[index[k]], P[index[k + 1]], P[index[k + 2]]];
      const u = [0, 1, 2].map((i) => b[i] - a[i]), v = [0, 1, 2].map((i) => c[i] - a[i]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const m = [0, 1, 2].map((i) => (a[i] + b[i] + c[i]) / 3 - [2, 0.25, 1][i]);
      if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0) [index[k + 1], index[k + 2]] = [index[k + 2], index[k + 1]];
    }
    return one({ positions: new Float32Array(P.flat()), index: new Uint32Array(index) });
  };
  // square to the top, along its diagonal from (0, 0) to (4, 2)
  const L = Math.hypot(4, 2), w = [4 / L, 0, 2 / L], n = [-2 / L, 0, 4 / L];
  const diagonal = { n, d: 0, w, ta: 0, tb: L };
  for (const along of [true, false]) {
    const s = slab(along);
    assert.equal(crosses(s, diagonal, CRACK, SLIVER), true, along ? 'the triangles meet along it' : 'the triangles cross it');
    const pieces = cutByWalls(s, [diagonal], CRACK, SLIVER);
    assert.equal(pieces.length, 2);
    pieces.forEach((x) => { assert.ok(isClosed(x)); near(volume(x), 2, 1e-6); });
  }
  // touching it from one side only is no crossing: the wall along the slab's side, or through a corner from outside
  assert.equal(crosses(slab(true), { n: [0, 0, 1], d: 2, w: [1, 0, 0], ta: 0, tb: 4 }, CRACK, SLIVER), false);
  assert.equal(crosses(slab(true), { n: [1 / Math.SQRT2, 0, 1 / Math.SQRT2], d: 6 / Math.SQRT2, w: [-1 / Math.SQRT2, 0, 1 / Math.SQRT2], ta: -10, tb: 10 }, CRACK, SLIVER), false);
});

test('cut by walls: along the whole plane of each wall that crosses, until none does; every piece closed', () => {
  const s = one(box([0, 0, 0], [4, 1, 2]));
  // x = 2 cuts it through, past its stretch; x = 4 runs along its side, x = 1 past its end; x = 3 cuts the half beyond x = 2
  const pieces = cutByWalls(s, [wallX(2, 0.5, 1.5), wallX(4, 0, 2), wallX(1, 5, 6), wallX(3, -1, 0.2)]);
  assert.deepEqual(pieces.map((x) => volume(x)).map((v) => +v.toFixed(9)).sort(), [2, 2, 4]);
  assert.ok(pieces.every((x) => isClosed(x)));
  assert.equal(cutByWalls(s, []).length, 1);
});

test('a wedge thinner than SLIVER past a wall is not cut off; a thicker one is', () => {
  for (const [foot, cut] of [[0.01, false], [0.1, true]]) {
    const s = one(box([0, 0, 0], [4, 1, 2], foot));
    const w = wallX(4, 0, 2);
    assert.equal(crosses(s, w, CRACK), true, `${foot} m: past the wall`);
    assert.equal(crosses(s, w, CRACK, SLIVER), cut, `${foot} m`);
    const pieces = cutByWalls(s, [w], CRACK, SLIVER);
    assert.equal(pieces.length, cut ? 2 : 1);
    assert.ok(pieces.every((x) => isClosed(x)));
  }
});

test('walls once each, the longest first: an edge two pieces share is one wall', () => {
  const a = wallX(2, 0, 1), b = { n: [-1, 0, 0], d: -2, w: [0, 0, -1], ta: -1, tb: 0 };   // the same edge, from the other piece
  const u = uniqueWalls([wallX(1, 0, 0.5), a, b, { n: [0, 1, 0], d: 3 }]);
  assert.equal(u.length, 3);
  assert.deepEqual(u[0], { n: [0, 1, 0], d: 3 });
  assert.equal(u[1].tb - u[1].ta, 1);
});

test('a point to tell a piece\'s Zone by: on it, clear of every wall; for a sliver, the clearest there is', () => {
  const s = one(box([0, 0, 0], [4, 1, 2]));
  const walls = [wallX(4, 0, 2), wallX(0, 0, 2), { n: [0, 0, 1], d: 2, w: [1, 0, 0], ta: 0, tb: 4 }];
  const q = pointClear(s, walls, 0.03);
  assert.ok(q[0] > 0.03 && q[0] < 3.97 && q[2] < 1.97, `${q}`);
  // on its surface
  assert.ok([q[0] - 0, 4 - q[0], q[1], 1 - q[1], q[2], 2 - q[2]].some((x) => Math.abs(x) < 1e-9));
  // a sliver 1 mm thick between walls 1 mm apart: still a point of it
  const t = one(box([0, 0, 0], [0.001, 1, 2]));
  const r = pointClear(t, [wallX(0, 0, 2), wallX(0.001, 0, 2)], 0.03);
  assert.ok(r[0] >= 0 && r[0] <= 0.001 && r[1] >= 0 && r[1] <= 1);
  // a tall thin block a hair (1 cm) past a wall goes where the rest of it is, though its biggest face is past the wall
  const u = one(box([0, 0, 0], [0.5, 3, 2]));
  assert.deepEqual(divide(u, [{ cells: [[{ n: [1, 0, 0], d: 0.49 }]], walls: [wallX(0.49, -10, 10)] }]), { whole: 0 });
  // past a face's own edge (a wall marked edge: it does not cut): known by the part of it on the
  // face, though its biggest faces are past the edge
  const v = one(box([0, 0, 0], [4, 1, 2]));
  assert.deepEqual(divide(v, [{ cells: [[{ n: [1, 0, 0], d: 1 }]], walls: [{ ...wallX(1, -10, 10), edge: true }] }]), { whole: 0 });
  assert.deepEqual(divide(v, [{ cells: [[{ n: [1, 0, 0], d: -1 }]], walls: [{ ...wallX(-1, -10, 10), edge: true }] }]), { whole: -1 }, 'none of it in the Zone');
});

/** A unit box as Revit writes some: the top face has a corner on the middle of an edge of the
 *  +x face (a T-junction), and the -x face sits 0.3 mm off its neighbours (a crack). */
function cracked() {
  const b = box([0, 0, 0], [1, 1, 1]);
  const positions = Array.from(b.positions.slice(0, 4 * 12)), index = Array.from(b.index.slice(0, 24));
  for (let i = 12; i < 24; i += 3) positions[i + 1] += 0.0003;          // -x face: 0.3 mm along y
  const n = positions.length / 3;
  positions.push(0, 0, 1, 1, 0, 1, 1, 0.5, 1, 1, 1, 1, 0, 1, 1);        // the top, with (1, 0.5, 1) on the +x face's edge
  index.push(n, n + 1, n + 2, n, n + 2, n + 3, n, n + 3, n + 4);
  const bottom = b.positions.slice(60, 72), m = positions.length / 3;
  positions.push(...bottom);
  index.push(m, m + 1, m + 2, m, m + 2, m + 3);
  return { positions: new Float32Array(positions), index: new Uint32Array(index) };
}

test('cracks and T-junctions under 2 mm, as in Revit\'s triangles: closed, cut and closed again', () => {
  const s = one(cracked());
  assert.equal(isClosed(s, 0), false, 'not closed edge for edge');
  assert.ok(isClosed(s), 'closed within 2 mm');
  near(volume(s), 1, 1e-3);
  for (const pl of [up(0.5), plane([0, 1, 0], [0, 0.25, 0]), plane([1, 1, 1], [0.4, 0.4, 0.4])]) {
    const { below, above } = splitByPlane(s, pl);
    assert.ok(isClosed(below) && isClosed(above));
    const at = [0.2, 0.7, 0.1];   // a cracked solid's pieces add up when measured from one point
    near(volume(below, at) + volume(above, at), volume(s, at), 1e-9);
  }
  const d = divide(s, [{ cells: [[up(0.5)]] }, { cells: [[plane([1, 1, 1], [0.4, 0.4, 0.4])]] }]);
  near(d.parts.reduce((n, x) => n + x.volume, 0), volume(s), 1e-9);
  const { below } = splitByPlane(s, up(0.5));
  near(area(below) - area(below, { cut: false }), 1, 1e-3);
  // a real hole is no crack
  const b = box([0, 0, 0], [1, 1, 1]);
  assert.equal(isClosed(one({ positions: b.positions, index: b.index.slice(0, 33) })), false);
});

test('a mesh that is not closed: still cut, its cut face left open, and said so', () => {
  const b = box([0, 0, 0], [1, 1, 1]);
  const open = { positions: b.positions, index: b.index.slice(0, 30) };   // no bottom
  const s = one(open);
  assert.equal(isClosed(s), false);
  const { below, above } = splitByPlane(s, up(0.5));
  assert.ok(below && above);
  assert.equal(isClosed(above), true, 'the top piece closes with its cut face');
  assert.equal(isClosed(below), false);
});
