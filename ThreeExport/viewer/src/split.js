// The cut behind Zones and Parts (CONTEXT.md): an Element's shape split by planes, exactly.
// Each piece is closed again by a cut face (as Revit shows a Part's cut), so every piece of a
// closed solid is a closed solid and the pieces' volumes add up to the whole's.
//
// A solid here is one Element's triangles in one frame, in doubles:
//   p    Float64Array, x y z of each vertex; vertices are welded (one id per position), so
//        neighbouring triangles share ids and a closed mesh has every edge twice
//   t    Uint32Array, three vertex ids per triangle, anticlockwise seen from outside
//   n    Float32Array, a normal for each corner of each triangle (9 per triangle), so curved
//        faces stay smooth and cut faces are flat
//   cut  Uint8Array, 1 for a triangle of a cut face
//   src  Uint16Array, which of the meshes the solid was made of each triangle came from
//        (CUT_SRC for a cut face): a Part keeps its Element's materials
//   poly Uint32Array, only while planes are cut one after the other (splitByPlane): triangles in a
//        row with the same number are a fan of one flat convex piece, cut as one
// A plane is { n: unit normal, d }; its "below" side is where n·p < d. A cell (a convex piece of
// space) is a list of planes, inside below all of them. A Zone is { cells }, the cells' union
// (and its walls, when it has them: see cutByWalls).
// Pure: testable in Node.
import { ShapeUtils, Vector2 } from 'three';

/** Points closer to a plane than this (metres) are on it: a plane along a face does not cut. */
export const ON_PLANE = 1e-6;
/** A piece smaller than this share of the whole is no Part of its own: it goes to its neighbour. */
export const TINY_SHARE = 1e-6;
/**
 * A Zone's side less than this (metres) into an Element, or past it, does not cut it: the Element
 * stays whole on the side it is on. A side put onto a face (snapped to it, Align to a face) lands a
 * few micrometres off it, in the model's float32 rounding, and would leave a Part as thin as paper.
 */
export const SHAVE = 0.001;
/** Open edges closer than this (metres) to edges going the other way are cracks, not holes. */
export const CRACK = 0.002;
/** A cut face's triangles come from no mesh of the Element. */
export const CUT_SRC = 0xffff;
const WELD = 1e6;   // positions are welded on a micrometre grid

/** The plane through point with that normal (any length). */
export function plane(normal, point) {
  const l = Math.hypot(normal[0], normal[1], normal[2]);
  const n = [normal[0] / l, normal[1] / l, normal[2] / l];
  return { n, d: n[0] * point[0] + n[1] * point[1] + n[2] * point[2] };
}

// ---------- making a solid ----------
/**
 * One solid from meshes: [{ positions, index (or none: triangles in order), normals (or none:
 * flat), matrix (column-major 4×4 into the solid's frame, or null) }]. Vertices at the same
 * place are welded, across the meshes too.
 */
export function solidOf(meshes) {
  const ids = new Map(), p = [], t = [], n = [], src = [];
  for (const [mi, m] of meshes.entries()) {
    const pos = m.positions, nor = m.normals ?? null, M = m.matrix ?? null;
    const count = pos.length / 3;
    const local = new Int32Array(count);
    const at = new Float64Array(3);
    for (let i = 0; i < count; i++) {
      const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
      if (M) {
        at[0] = M[0] * x + M[4] * y + M[8] * z + M[12];
        at[1] = M[1] * x + M[5] * y + M[9] * z + M[13];
        at[2] = M[2] * x + M[6] * y + M[10] * z + M[14];
      } else { at[0] = x; at[1] = y; at[2] = z; }
      const key = `${Math.round(at[0] * WELD)},${Math.round(at[1] * WELD)},${Math.round(at[2] * WELD)}`;
      let id = ids.get(key);
      if (id === undefined) { id = p.length / 3; ids.set(key, id); p.push(at[0], at[1], at[2]); }
      local[i] = id;
    }
    // normals: by the inverse transpose of the matrix, so a stretched mesh keeps them square
    const N = M ? normalMatrix(M) : null;
    // a mirrored instance (Revit's stand as they are) turns its triangles inside out: turn them back
    const mirrored = M ? M[0] * (M[5] * M[10] - M[9] * M[6]) - M[4] * (M[1] * M[10] - M[9] * M[2]) + M[8] * (M[1] * M[6] - M[5] * M[2]) < 0 : false;
    const flip = mirrored === woundOut(pos, nor, m.index ?? null);
    const index = m.index ?? Uint32Array.from({ length: count }, (_, i) => i);
    for (let k = 0; k + 2 < index.length; k += 3) {
      const corners = flip ? [index[k], index[k + 2], index[k + 1]] : [index[k], index[k + 1], index[k + 2]];
      const a = local[corners[0]], b = local[corners[1]], c = local[corners[2]];
      if (a === b || b === c || a === c) continue;
      t.push(a, b, c);
      src.push(mi);
      if (nor) {
        for (const v of corners) n.push(...unit(turn(N, nor[3 * v], nor[3 * v + 1], nor[3 * v + 2])));
      } else {
        const f = faceNormal(p, a, b, c);
        n.push(...f, ...f, ...f);
      }
    }
  }
  return { p: Float64Array.from(p), t: Uint32Array.from(t), n: Float32Array.from(n), cut: new Uint8Array(t.length / 3), src: Uint16Array.from(src) };
}

/**
 * Whether a mesh's triangles go round the way its normals look: all but an IFC shape used mirrored
 * first (web-ifc has it wound for that, and gives the same one to the instances that are not).
 * Told by some of its triangles; without normals: they do.
 */
export function woundOut(positions, normals, index) {
  if (!normals) return true;
  const count = Math.floor((index ? index.length : positions.length / 3) / 3), step = Math.max(1, Math.floor(count / 200));
  let sum = 0;
  for (let f = 0; f < count; f += step) {
    const [a, b, c] = [0, 1, 2].map((k) => 3 * (index ? index[3 * f + k] : 3 * f + k));
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    sum += (uy * vz - uz * vy) * normals[a] + (uz * vx - ux * vz) * normals[a + 1] + (ux * vy - uy * vx) * normals[a + 2];
  }
  return sum >= 0;
}

function normalMatrix(M) {
  // the inverse transpose of the 3×3 part, row-major as [r0, r1, r2]: its cofactors, turned round when it mirrors
  const a = M[0], b = M[4], c = M[8], d = M[1], e = M[5], f = M[9], g = M[2], h = M[6], i = M[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const D = -(b * i - c * h), E = a * i - c * g, F = -(a * h - b * g);
  const G = b * f - c * e, H = -(a * f - c * d), I = a * e - b * d;
  const way = a * A + b * B + c * C < 0 ? -1 : 1;
  return [A, B, C, D, E, F, G, H, I].map((x) => way * x);
}
const turn = (N, x, y, z) => (N ? [N[0] * x + N[1] * y + N[2] * z, N[3] * x + N[4] * y + N[5] * z, N[6] * x + N[7] * y + N[8] * z] : [x, y, z]);
function unit(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
function faceNormal(p, a, b, c) {
  const ux = p[3 * b] - p[3 * a], uy = p[3 * b + 1] - p[3 * a + 1], uz = p[3 * b + 2] - p[3 * a + 2];
  const vx = p[3 * c] - p[3 * a], vy = p[3 * c + 1] - p[3 * a + 1], vz = p[3 * c + 2] - p[3 * a + 2];
  return unit([uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]);
}

// ---------- measuring ----------
/**
 * The volume, m³ (for a closed solid; anything for an open one), measured from point `from`
 * (default: its first vertex, for small numbers and little rounding). A solid with cracks gives
 * a hair different volumes from different points: pieces measured from the same point as their
 * whole add up to it exactly.
 */
export function volume(s, from = null) {
  const { p, t } = s;
  if (!t.length) return 0;
  const [cx, cy, cz] = from ?? [p[0], p[1], p[2]];
  let v = 0;
  for (let k = 0; k < t.length; k += 3) {
    const a = 3 * t[k], b = 3 * t[k + 1], c = 3 * t[k + 2];
    const ax = p[a] - cx, ay = p[a + 1] - cy, az = p[a + 2] - cz;
    const bx = p[b] - cx, by = p[b + 1] - cy, bz = p[b + 2] - cz;
    const qx = p[c] - cx, qy = p[c + 1] - cy, qz = p[c + 2] - cz;
    v += ax * (by * qz - bz * qy) - ay * (bx * qz - bz * qx) + az * (bx * qy - by * qx);
  }
  return v / 6;
}

/** The surface area, m²; cut: false leaves out the cut faces. */
export function area(s, { cut = true } = {}) {
  const { p, t } = s;
  let A = 0;
  for (let k = 0, f = 0; k < t.length; k += 3, f++) {
    if (!cut && s.cut[f]) continue;
    const a = 3 * t[k], b = 3 * t[k + 1], c = 3 * t[k + 2];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    A += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  return A / 2;
}

/** The edges with no neighbour going the other way: [[a, b], ...], once for each one missing. */
function openEdges(p, t) {
  const N = p.length / 3, count = new Map();
  for (let k = 0; k < t.length; k += 3) {
    for (let j = 0; j < 3; j++) {
      const key = t[k + j] * N + t[k + (j + 1) % 3];
      count.set(key, (count.get(key) ?? 0) + 1);
    }
  }
  const open = [];
  for (const [key, c] of count) {
    const a = Math.floor(key / N), b = key - a * N;
    for (let i = (count.get(b * N + a) ?? 0); i < c; i++) open.push([a, b]);
  }
  return open;
}

/**
 * Whether the surface is closed: every edge has a neighbour going the other way, or open edges
 * run along each other closer than tol. Revit's triangles leave such cracks (faces off by a
 * fraction of a millimetre) and T-junctions (a face's corner on the middle of its neighbour's
 * edge) in shapes that are solid all the same.
 */
export function isClosed(s, tol = CRACK) {
  const open = openEdges(s.p, s.t);
  if (!open.length) return true;
  if (!(tol > 0)) return false;
  return openLeft(s.p, open, tol) <= tol;
}

const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Open edges over their cracks: { pts, of: vertex -> which of pts (their ends, those within tol
 * of each other one), runs: each edge as the pts along it, [from, ..., to], from: which of open each of them is }.
 */
export function runsAlong(p, open, tol) {
  const P = (i) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
  // the ends, gathered into points within tol of each other
  const pts = [], near = new Map(), of = new Map();
  const cellKey = (x, y, z) => `${x},${y},${z}`;
  for (const v of new Set(open.flat())) {
    const q = P(v), c = q.map((x) => Math.floor(x / tol));
    let found = -1;
    for (let dx = -1; dx <= 1 && found < 0; dx++) for (let dy = -1; dy <= 1 && found < 0; dy++) for (let dz = -1; dz <= 1 && found < 0; dz++) {
      for (const k of near.get(cellKey(c[0] + dx, c[1] + dy, c[2] + dz)) ?? []) if (apart(pts[k], q) <= tol) { found = k; break; }
    }
    if (found < 0) {
      found = pts.length;
      pts.push(q);
      const key = cellKey(...c);
      if (!near.has(key)) near.set(key, []);
      near.get(key).push(found);
    }
    of.set(v, found);
  }
  // the edges cut at the points lying along them
  // (cells as big as a part of the longest edge: along one of 300 m there are thousands of small ones)
  const G = open.reduce((l, [v, w]) => Math.max(l, apart(P(v), P(w)) / 20), 0.5), coarse = new Map(), runs = [], from = [];
  pts.forEach((q, k) => {
    const key = cellKey(...q.map((x) => Math.floor(x / G)));
    if (!coarse.has(key)) coarse.set(key, []);
    coarse.get(key).push(k);
  });
  for (const [i, [v, w]] of open.entries()) {
    const A = of.get(v), B = of.get(w);
    if (A === B) continue;
    const pa = pts[A], pb = pts[B], ab = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
    const L2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
    const lo = [0, 1, 2].map((j) => Math.floor((Math.min(pa[j], pb[j]) - tol) / G));
    const hi = [0, 1, 2].map((j) => Math.floor((Math.max(pa[j], pb[j]) + tol) / G));
    const along = [];
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      for (const k of coarse.get(cellKey(x, y, z)) ?? []) {
        if (k === A || k === B) continue;
        const q = pts[k];
        const f = (ab[0] * (q[0] - pa[0]) + ab[1] * (q[1] - pa[1]) + ab[2] * (q[2] - pa[2])) / L2;
        if (f <= 0 || f >= 1) continue;
        if (apart(q, [pa[0] + f * ab[0], pa[1] + f * ab[1], pa[2] + f * ab[2]]) <= tol) along.push([f, k]);
      }
    }
    along.sort((x, y) => x[0] - y[0]);
    runs.push([A, ...along.map(([, k]) => k), B]);
    from.push(i);
  }
  return { pts, of, runs, from };
}

/** How long the open edges are once those running along each other within tol cancel out. */
function openLeft(p, open, tol) {
  const { pts, runs } = runsAlong(p, open, tol), left = new Map(), M = pts.length;
  for (const run of runs) for (let i = 1; i < run.length; i++) {
    const a = run[i - 1], b = run[i], back = b * M + a;
    if (a === b) continue;
    if (left.get(back) > 0) left.set(back, left.get(back) - 1);
    else left.set(a * M + b, (left.get(a * M + b) ?? 0) + 1);
  }
  let length = 0;
  for (const [key, c] of left) {
    if (c <= 0) continue;
    const a = Math.floor(key / M);
    length += c * apart(pts[a], pts[key - a * M]);
  }
  return length;
}

// ---------- separate bits, and which way they face ----------
/** Of a solid the triangles f (their numbers), as a solid of its own. */
function pick(s, list) {
  const side = { t: [], n: [], cut: [], src: [] };
  for (const f of list) {
    for (let j = 0; j < 3; j++) side.t.push(s.t[3 * f + j]);
    for (let j = 0; j < 9; j++) side.n.push(s.n[9 * f + j]);
    side.cut.push(s.cut[f]);
    side.src.push(s.src[f]);
  }
  return compact(s.p, side);
}

/** The triangles that hang together, over cracks and T-junctions (CRACK, as isClosed) too: [[f, ...], ...]. */
function lotsOf(s) {
  const { p, t } = s, up = Uint32Array.from({ length: p.length / 3 }, (_, i) => i);
  const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const join = (a, b) => { up[find(a)] = find(b); };
  for (let k = 0; k < t.length; k += 3) { join(t[k], t[k + 1]); join(t[k], t[k + 2]); }
  const isOne = () => { const r = find(t[0]); for (let k = 3; k < t.length; k += 3) if (find(t[k]) !== r) return false; return true; };
  if (t.length && !isOne()) {
    const open = openEdges(p, t);
    if (open.length) {
      const { of, runs } = runsAlong(p, open, CRACK), first = [];
      for (const [v, k] of of) { first[k] ??= v; join(v, first[k]); }
      for (const run of runs) for (const k of run) join(first[k], first[run[0]]);
    }
  }
  const lots = new Map();
  for (let f = 0; f < t.length / 3; f++) {
    const r = find(t[3 * f]);
    if (!lots.has(r)) lots.set(r, []);
    lots.get(r).push(f);
  }
  return [...lots.values()];
}

/** Whether point q is inside a closed solid: how much of all round it its triangles take up. */
function holds(s, q) {
  const { p, t } = s;
  let turns = 0;
  for (let k = 0; k < t.length; k += 3) {
    const [a, b, c] = [t[k], t[k + 1], t[k + 2]].map((i) => [p[3 * i] - q[0], p[3 * i + 1] - q[1], p[3 * i + 2] - q[2]]);
    const [A, B, C] = [a, b, c].map((v) => Math.hypot(...v)), dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    const det = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    turns += Math.atan2(det, A * B * C + dot(a, b) * C + dot(b, c) * A + dot(c, a) * B);
  }
  return Math.abs(turns) > Math.PI;   // 2π all round it, 0 from outside
}

/** Which of the solids (whose volumes are more than nothing) solid x lies in: the smallest there is, or -1. */
function around(x, solids, volumes) {
  const q = [x.p[0], x.p[1], x.p[2]];
  let best = -1;
  solids.forEach((s, i) => {
    if (!(volumes[i] > 0) || (best >= 0 && volumes[i] >= volumes[best])) return;
    const { min, max } = boxOf(s);
    if (q.every((v, j) => v > min[j] && v < max[j]) && holds(s, q)) best = i;
  });
  return best;
}

/**
 * The separate bits of a solid, each a solid: what hangs together is one, and a hollow goes with
 * the bit it is in. Only one: [s] itself.
 */
export function bitsOf(s) {
  const lots = withHollows(s, lotsOf(s));
  return lots.length < 2 ? [s] : lots.map((l) => merge(l.map((x) => pick(s, x))));
}

/** Lots of a solid's triangles, [[f, ...], ...], each with the hollows in it: [[lot, hollow, ...], ...]. */
function withHollows(s, lots) {
  if (lots.length < 2) return lots.map((l) => [l]);
  const solids = lots.map((l) => pick(s, l)), volumes = solids.map((x) => volume(x)), hollows = lots.map(() => []);
  const own = lots.filter((l, i) => {
    const k = volumes[i] < 0 ? around(solids[i], solids, volumes) : -1;
    if (k >= 0) hollows[k].push(l);
    return k < 0;
  });
  return own.map((l) => [l, ...hollows[lots.indexOf(l)]]);
}

/**
 * The bodies a solid was put together from, as lists of its triangles: [[f, ...], ...]. As bitsOf has the bits, but two that touch are two bodies also where they
 * share corners and edges (a column as wide as its footing): welded, those hang together.
 */
export function bodiesOf(s) {
  const { closed, open } = shellsOf(s), rest = open.flat();
  // (what is not closed by itself: as bitsOf has it)
  return withHollows(s, [...closed, ...(open.length < 2 ? open : lotsOf(pick(s, rest)).map((l) => l.map((i) => rest[i])))]).map((l) => l.flat());
}

/** A solid's triangles parted also where they share only a corner, or more than two meet in an edge: { closed: the shells closed by themselves, open: the others }, [[f, ...], ...] each. */
function shellsOf(s) {
  const { p, t } = s, N = p.length / 3, up = Uint32Array.from({ length: t.length / 3 }, (_, i) => i), find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, join = (a, b) => { up[find(a)] = find(b); };
  /** Edges by their two ends, the lower first: the triangles that go along each, and back. */
  const gathered = (M, list) => {
    const edges = new Map();
    for (const [a, b, i] of list) {
      const key = Math.min(a, b) * M + Math.max(a, b);
      if (!edges.has(key)) edges.set(key, [[], []]);
      edges.get(key)[a < b ? 0 : 1].push(i);
    }
    return edges;
  };
  /** Joins the neighbours at those edges. Where more than two meet, two of one shell are neighbours; else the two that wedgeAt says. Returns what has no neighbour: [[key, [those along it, those back]], ...]. */
  const pairUp = (edges, wedgeAt) => {
    const alone = [];
    for (const [to, back] of edges.values()) if (to.length === 1 && back.length === 1) join(to[0], back[0]);
    for (let many = [...edges]; many.length;) {
      const more = [];
      let isNew = true;
      for (const [key, [to, back]] of many) {
        const b = [...back], a = to.filter((i) => { const k = b.findIndex((j) => find(j) === find(i)); if (k >= 0) b.splice(k, 1); return k < 0; });
        if (a.length === 1 && b.length === 1) { join(a[0], b[0]); isNew = false; } else if (a.length && b.length) more.push([key, [a, b]]); else if (a.length || b.length) alone.push([key, [a, b]]);
      }
      if (isNew && more.length) join(...wedgeAt(more[0]));   // (the others of it the next time round)
      many = more;
    }
    return alone;
  };
  const alone = pairUp(gathered(N, Array.from(t, (a, k) => [a, t[k % 3 === 2 ? k - 2 : k + 1], Math.floor(k / 3)])), (x) => wedge(s, x)), gap = new Map();   // gap: how long the edges of a shell are that have no neighbour
  if (alone.length) {   // over cracks and T-junctions, as isClosed does
    const open = alone.flatMap(([key, [to, back]]) => { const a = Math.floor(key / N), b = key - a * N; return [...to.map((i) => [a, b, i]), ...back.map((i) => [b, a, i])]; }), { pts, runs, from } = runsAlong(p, open.map(([a, b]) => [a, b]), CRACK);
    const left = pairUp(gathered(pts.length, runs.flatMap((run, k) => run.slice(1).flatMap((b, i) => (b === run[i] ? [] : [[run[i], b, open[from[k]][2]]])))), ([, [to, back]]) => [to[0], back[0]]);
    for (const [key, sides] of left) { const a = Math.floor(key / pts.length), long = apart(pts[a], pts[key - a * pts.length]); for (const i of sides.flat()) gap.set(find(i), (gap.get(find(i)) ?? 0) + long); }
  }
  const shells = new Map(), out = { closed: [], open: [] };
  for (let f = 0; f < up.length; f++) { const r = find(f); if (shells.has(r)) shells.get(r).push(f); else shells.set(r, [f]); }
  for (const [r, l] of shells) out[(gap.get(r) ?? 0) > CRACK ? 'open' : 'closed'].push(l);
  return out;
}

/** Of the triangles round an edge ([key, [those along it, those back]], their numbers) two with a body between them: the narrowest. */
function wedge({ p, t }, [key, [to, back]]) {
  const N = p.length / 3, a = Math.floor(key / N), b = key - a * N, P = (i) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]], o = P(a), d = unit(P(b).map((v, k) => v - o[k])), cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const x = unit(cross(d, Math.abs(d[0]) < 0.6 ? [1, 0, 0] : [0, 1, 0])), y = cross(d, x);
  const angle = (i) => { const c = [0, 1, 2].map((j) => t[3 * i + j]).find((v) => v !== a && v !== b), w = P(c).map((v, k) => v - o[k]); return Math.atan2(dot(w, y), dot(w, x)); };
  let best = null, least = Infinity;
  // (the body is on the far side of one that goes back along the edge, and on the near side of one that goes along it)
  for (const i of to) for (const j of back) {
    const turn = (angle(i) - angle(j) + 4 * Math.PI) % (2 * Math.PI), wide = turn < 1e-6 ? turn + 2 * Math.PI : turn;
    if (wide < least) { least = wide; best = [i, j]; }
  }
  return best;
}

/** The solid turned inside out: its triangles and their normals look the other way. */
export function turned(s) {
  const t = s.t.slice(), n = s.n.map((x) => -x);
  for (let k = 0; k < t.length; k += 3) {
    [t[k + 1], t[k + 2]] = [t[k + 2], t[k + 1]];
    for (let j = 0; j < 3; j++) [n[3 * k + 3 + j], n[3 * k + 6 + j]] = [n[3 * k + 6 + j], n[3 * k + 3 + j]];
  }
  return { ...s, t, n, poly: undefined };   // (its fans are none now)
}

/**
 * The solid with its faces looking out, as the cut needs them (some files' look in: a cut face is
 * then not found, and its volume is less than nothing): { s, turned: whether all of it was
 * turned round }. Of several closed bits one that looks in is turned by itself, a hollow is not.
 */
export function facingOut(s) {
  const lots = lotsOf(s);
  const all = lots.length < 2 ? [s] : lots.map((l) => pick(s, l));
  let volumes = all.map((x) => volume(x));
  if (!volumes.some((v) => v < 0)) return { s, turned: false };
  volumes = volumes.map((v, i) => (isClosed(all[i]) ? v : 0));   // an open one has no in and out
  const back = volumes.reduce((a, b) => a + b, 0) < 0;
  if (back) { volumes = volumes.map((v) => -v); if (lots.length < 2) return { s: turned(s), turned: true }; }
  if (!volumes.some((v) => v < 0)) return { s: back ? turned(s) : s, turned: back };
  const solids = back ? all.map(turned) : all;
  return { s: merge(solids.map((x, i) => (volumes[i] < 0 && around(x, solids, volumes) < 0 ? turned(x) : x))), turned: back };
}

// ---------- cutting ----------
/**
 * Whether a flat shape's corners, by how far each is from a plane (0: on it, to eps), go over to the other side
 * once and back once, each time past one corner on it at most. One a hair off the plane can have two in a row there, or
 * one between two of the same side: its two parts would not have the same cut between them.
 */
function inTwo(d) {
  const n = d.length;
  let turns = 0;
  for (let j = 0; j < n; j++) {
    if (d[j] === 0) continue;
    let k = 1;
    while (d[(j + k) % n] === 0) k++;
    const same = d[j] > 0 === d[(j + k) % n] > 0;
    if ((same && k > 1) || k > 2) return false;
    turns += !same;
  }
  return turns === 2;
}

/**
 * The solid split by a plane: { below, above }, each closed by its cut face, or null when
 * nothing of the solid is on that side. A solid that only touches the plane is not cut; with
 * shave > 0, nor one that reaches less than that past it either way: it is whole on its side.
 * What is left of a triangle is one flat convex shape however often it is cut: its triangles are a fan,
 * one after the other with the same number in poly, and are cut as one (each alone, they would be
 * half as many again with every cut). open: true when a part of the cut face could not be closed.
 */
export function splitByPlane(s, pl, eps = ON_PLANE, shave = 0) {
  const { p, t } = s;
  const nv = p.length / 3, [nx, ny, nz] = pl.n;
  const dist = new Float64Array(nv);
  let below = false, above = false;
  for (let i = 0; i < nv; i++) {
    let v = nx * p[3 * i] + ny * p[3 * i + 1] + nz * p[3 * i + 2] - pl.d;
    if (Math.abs(v) <= eps) v = 0;
    dist[i] = v;
    if (v < 0) below = true; else if (v > 0) above = true;
  }
  if (!above) return { below: s, above: null };
  if (!below) return { below: null, above: s };
  if (shave > 0) {
    let lo = 0, hi = 0;
    for (let i = 0; i < nv; i++) { if (dist[i] < lo) lo = dist[i]; else if (dist[i] > hi) hi = dist[i]; }
    if (hi < shave) return { below: s, above: null };   // only grazes the plane from below
    if (-lo < shave) return { below: null, above: s };
  }

  const P = Array.from(p);                 // grows by the points where edges cross the plane
  const on = new Uint8Array(nv);           // vertices on the plane (the crossing points are too)
  for (let i = 0; i < nv; i++) if (dist[i] === 0) on[i] = 1;
  const onNew = [];
  const crossing = new Map();
  const cross = (u, w) => {
    const key = u < w ? u * nv + w : w * nv + u;
    let id = crossing.get(key);
    if (id === undefined) {
      const a = u < w ? u : w, b = u < w ? w : u;
      const f = dist[a] / (dist[a] - dist[b]);
      id = P.length / 3;
      P.push(p[3 * a] + f * (p[3 * b] - p[3 * a]), p[3 * a + 1] + f * (p[3 * b + 1] - p[3 * a + 1]), p[3 * a + 2] + f * (p[3 * b + 2] - p[3 * a + 2]));
      onNew.push(id);
      crossing.set(key, id);
    }
    return id;
  };
  const sides = [{ t: [], n: [], cut: [], src: [], poly: [] }, { t: [], n: [], cut: [], src: [], poly: [] }];   // below, above
  const put = (side, ids, nrm, f) => {
    // a convex polygon (3 or 4 corners) as a fan
    for (let j = 1; j + 1 < ids.length; j++) {
      side.t.push(ids[0], ids[j], ids[j + 1]);
      side.n.push(...nrm[0], ...nrm[j], ...nrm[j + 1]);
      side.cut.push(s.cut[f]);
      side.src.push(s.src[f]);
      side.poly.push(f);
    }
  };
  /** The triangles f to next - 1 as they are, all on one side. */
  const keep = (side, f, next) => {
    for (let k = 3 * f; k < 3 * next; k++) side.t.push(t[k]);
    for (let k = 9 * f; k < 9 * next; k++) side.n.push(s.n[k]);
    for (let k = f; k < next; k++) { side.cut.push(s.cut[k]); side.src.push(s.src[k]); side.poly.push(f); }
  };
  const cornerN = (f, j) => [s.n[9 * f + 3 * j], s.n[9 * f + 3 * j + 1], s.n[9 * f + 3 * j + 2]];
  /** A convex shape of triangle f clipped into its part below and its part above. */
  const clipOne = (v, corners, f) => {
    const d = v.map((i) => dist[i]), lo = [], loN = [], hi = [], hiN = [];
    for (let j = 0; j < v.length; j++) {
      const j2 = (j + 1) % v.length;
      if (d[j] <= 0) { lo.push(v[j]); loN.push(corners[j]); }
      if (d[j] >= 0) { hi.push(v[j]); hiN.push(corners[j]); }
      if ((d[j] < 0 && d[j2] > 0) || (d[j] > 0 && d[j2] < 0)) {
        const x = cross(v[j], v[j2]);
        const w = d[j] / (d[j] - d[j2]);
        const nn = unit([0, 1, 2].map((c) => corners[j][c] + w * (corners[j2][c] - corners[j][c])));
        lo.push(x); loN.push(nn);
        hi.push(x); hiN.push(nn);
      }
    }
    if (d.some((x) => x < 0)) put(sides[0], lo, loN, f);
    if (d.some((x) => x > 0) || !d.some((x) => x < 0)) put(sides[1], hi, hiN, f);
  };
  const count = t.length / 3;
  for (let f = 0, next = 1; f < count; f = next, next++) {
    while (s.poly && next < count && s.poly[next] === s.poly[f]) next++;
    let neg = false, pos = false;
    for (let k = 3 * f; k < 3 * next; k++) { const x = dist[t[k]]; if (x < 0) neg = true; else if (x > 0) pos = true; }
    if (!neg || !pos) {
      // on one side; a triangle lying in the plane goes to the side its face is on top of
      let side = neg ? 0 : 1;
      if (!neg && !pos) {
        let up = 0;
        for (let k = 3 * f; k < 3 * next; k += 3) { const fn = faceNormal(P, t[k], t[k + 1], t[k + 2]); up += fn[0] * nx + fn[1] * ny + fn[2] * nz; }
        side = up > 0 ? 0 : 1;
      }
      keep(sides[side], f, next);
      continue;
    }
    const v = [t[3 * f], t[3 * f + 1], t[3 * f + 2]], corners = [cornerN(f, 0), cornerN(f, 1), cornerN(f, 2)];
    for (let k = f + 1; k < next; k++) { v.push(t[3 * k + 2]); corners.push(cornerN(k, 2)); }
    if (inTwo(v.map((i) => dist[i]))) clipOne(v, corners, f);
    else for (let k = f; k < next; k++) clipOne([t[3 * k], t[3 * k + 1], t[3 * k + 2]], [cornerN(k, 0), cornerN(k, 1), cornerN(k, 2)], k);
  }
  const onAll = new Uint8Array(P.length / 3);
  onAll.set(on);
  for (const id of onNew) onAll[id] = 1;
  // one cut face for both pieces, turned over for the one above: they cannot differ, so the
  // pieces add up even where cracks in the shape had to be bridged
  let own = count;
  const face = cutFace(P, sides[0], onAll, [nx, ny, nz]);
  for (const [a, b, c] of face.tris) {
    sides[0].poly.push(own);
    sides[1].poly.push(own++);
    sides[0].t.push(a, b, c);
    sides[0].n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    sides[0].cut.push(1);
    sides[0].src.push(CUT_SRC);
    sides[1].t.push(a, c, b);
    sides[1].n.push(-nx, -ny, -nz, -nx, -ny, -nz, -nx, -ny, -nz);
    sides[1].cut.push(1);
    sides[1].src.push(CUT_SRC);
  }
  return { below: compact(P, sides[0]), above: compact(P, sides[1]), open: face.open };
}

/**
 * The cut face of a piece, { tris: [[a, b, c], ...], open }: its edges left without a neighbour on
 * the plane form loops, which are filled (with holes where loops lie inside others); open: some
 * form none. facing: the cut face's normal, out of the piece.
 */
function cutFace(P, side, onAll, facing) {
  const nv = P.length / 3, count = new Map();
  const { t } = side;
  for (let k = 0; k < t.length; k += 3) {
    for (let j = 0; j < 3; j++) {
      const a = t[k + j], b = t[k + (j + 1) % 3];
      if (onAll[a] && onAll[b]) count.set(a * nv + b, (count.get(a * nv + b) ?? 0) + 1);
    }
  }
  // the cut face runs along those edges the other way round
  const out = new Map();   // vertex -> [vertices the cut face goes on to]
  const extra = new Map(); // vertex -> how many more edges leave it than come in
  let edges = 0;
  for (const [key, c] of count) {
    const a = Math.floor(key / nv), b = key - a * nv;
    let open = c - (count.get(b * nv + a) ?? 0);
    if (open <= 0) continue;
    while (open-- > 0) {
      if (!out.has(b)) out.set(b, []);
      out.get(b).push(a);
      extra.set(b, (extra.get(b) ?? 0) + 1);
      extra.set(a, (extra.get(a) ?? 0) - 1);
      edges++;
    }
  }
  if (!edges) return { tris: [], open: false };
  // a frame on the plane: u, v with u × v = facing, so the face's outer loops go anticlockwise
  const [fx, fy, fz] = facing;
  const u = unit(Math.abs(fx) < 0.9 ? [0, -fz, fy] : [-fy, fx, 0]);
  const v = [fy * u[2] - fz * u[1], fz * u[0] - fx * u[2], fx * u[1] - fy * u[0]];
  const uv = (i) => [P[3 * i] * u[0] + P[3 * i + 1] * u[1] + P[3 * i + 2] * u[2], P[3 * i] * v[0] + P[3 * i + 1] * v[1] + P[3 * i + 2] * v[2]];
  /** Follows edges from start until it comes back (a loop) or cannot go on (a chain). */
  const walk = (start) => {
    const ids = [start];
    let prev = null, at = start;
    for (let guard = 0; guard <= edges; guard++) {
      const next = out.get(at);
      if (!next?.length) return { ids, closed: false };
      let pick = 0;
      if (next.length > 1 && prev !== null) {
        // where several go on (two loops touching at a point), take the sharpest left turn
        const [ax, ay] = uv(prev), [bx, by] = uv(at);
        const dx = bx - ax, dy = by - ay;
        let best = -Infinity;
        next.forEach((w, i) => {
          const [cx, cy] = uv(w);
          const ex = cx - bx, ey = cy - by;
          const ang = Math.atan2(dx * ey - dy * ex, dx * ex + dy * ey);
          if (ang > best) { best = ang; pick = i; }
        });
      }
      const w = next.splice(pick, 1)[0];
      prev = at;
      at = w;
      if (at === start) return { ids, closed: true };
      ids.push(at);
    }
    return { ids, closed: false };
  };
  const loops = [], chains = [];
  const keep = (r) => (r.closed ? loops : chains).push(r.ids);
  // chains first: they start where more edges leave than come in (a crack breaks the outline)
  for (const [start, n] of extra) for (let i = 0; i < n; i++) if (out.get(start)?.length) keep(walk(start));
  for (const start of [...out.keys()]) while (out.get(start)?.length) keep(walk(start));
  // a chain's end is joined to the nearest chain start within CRACK: over cracks and T-junctions
  const at3 = (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
  const gap = (a, b) => { const x = at3(a), y = at3(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
  let open = false;
  while (chains.length) {
    const c = chains.pop();
    const end = c[c.length - 1];
    let best = -1, bestGap = CRACK;
    if (gap(end, c[0]) <= bestGap) { best = chains.length; bestGap = gap(end, c[0]); }
    chains.forEach((d, i) => { const g = gap(end, d[0]); if (g < bestGap) { best = i; bestGap = g; } });
    if (best < 0) { open = true; continue; }      // a real hole: this part of the cut face stays open
    if (best === chains.length) { if (c.length >= 3) loops.push(c); continue; }
    const d = chains.splice(best, 1)[0];
    chains.push(gap(end, d[0]) === 0 ? [...c, ...d.slice(1)] : [...c, ...d]);
  }
  // outer loops go anticlockwise, holes clockwise; each hole belongs to the smallest outer loop around it
  const shapes = loops.map((ring) => unspike(ring, uv)).filter((ids) => ids.length >= 3).map((ids) => {
    const pts = ids.map((i) => new Vector2(...uv(i)));
    return { ids, pts, area: ShapeUtils.area(pts) };
  });
  const outers = shapes.filter((s) => s.area > 0).sort((a, b) => a.area - b.area);
  const holes = new Map(outers.map((o) => [o, []]));
  for (const h of shapes.filter((s) => s.area < 0)) {
    const o = outers.find((x) => inside(h.pts[0], x.pts));
    if (o) holes.get(o).push(h);
  }
  const face = [];
  for (const o of outers) {
    const hs = holes.get(o);
    const ids = [...o.ids, ...hs.flatMap((h) => h.ids)];
    const pts = [...o.pts, ...hs.flatMap((h) => h.pts)];
    const tris = ShapeUtils.triangulateShape(o.pts.map((q) => q.clone()), hs.map((h) => h.pts.map((q) => q.clone())));
    // the fill turns one way throughout; its triangles of no area (along points in a row) are
    // kept, as they join edges, so the piece stays closed
    const s2 = ([a, b, c]) => (pts[b].x - pts[a].x) * (pts[c].y - pts[a].y) - (pts[b].y - pts[a].y) * (pts[c].x - pts[a].x);
    const flip = tris.reduce((n, tri) => n + s2(tri), 0) < 0;
    for (const tri of tris) {
      let [a, b, c] = tri;
      if (flip) [b, c] = [c, b];
      face.push([ids[a], ids[b], ids[c]]);
    }
  }
  return { tris: [...face, ...unfilled(loops, face)], open };
}

/**
 * Triangles for the sides of a cut face's loops that its fill left out: a needle, or an outline that crosses
 * itself, as one does where the shape is a hair off the plane. They have next to no area, but without
 * them the piece had a slit there, as long as the needle, and a cut across that one left it open for good.
 */
function unfilled(loops, face) {
  const left = new Map();   // vertex -> [vertices an unfilled side goes on to]
  const go = (a, b) => {
    const back = left.get(b), i = back ? back.indexOf(a) : -1;
    if (i >= 0) back.splice(i, 1); else if (a !== b) { if (!left.has(a)) left.set(a, []); left.get(a).push(b); }
  };
  for (const ring of loops) ring.forEach((a, i) => go(a, ring[(i + 1) % ring.length]));
  for (const [a, b, c] of face) { go(b, a); go(c, b); go(a, c); }
  const out = [];
  for (const [start, next] of left) while (next.length) {
    // round to where it began (as many sides come to a vertex as leave it), as a fan
    let last = next.pop();
    while (last !== start) {
      const to = left.get(last).pop();
      if (to !== start) out.push([start, last, to]);
      last = to;
    }
  }
  return out;
}

/**
 * A loop without points in the same place as the one before, and without needles: where a crack
 * is bridged, the outline can run a fraction of a millimetre along a line and straight back,
 * which the fill would get wrong.
 */
function unspike(ids, uv) {
  const out = [...ids];
  let changed = true;
  while (changed && out.length >= 3) {
    changed = false;
    for (let i = 0; i < out.length && out.length >= 3; i++) {
      const [ax, ay] = uv(out[(i + out.length - 1) % out.length]), [bx, by] = uv(out[i]), [cx, cy] = uv(out[(i + 1) % out.length]);
      const ux = bx - ax, uy = by - ay, wx = cx - bx, wy = cy - by;
      const lu = Math.hypot(ux, uy), lw = Math.hypot(wx, wy);
      const same = lu <= 1e-12;
      // turning straight back: going on would retrace the line just drawn
      const back = !same && lw > 1e-12 && ux * wx + uy * wy < 0 && Math.abs(ux * wy - uy * wx) <= 1e-9 * Math.max(lu, lw);
      if (same || back) { out.splice(i, 1); changed = true; i--; }
    }
  }
  return out;
}

/** Whether q is inside the polygon pts (even-odd). */
function inside(q, pts) {
  let r = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) r = !r;
  }
  return r;
}

/** A side's triangles as a solid of its own, with only the vertices it uses. */
function compact(P, side) {
  const now = new Int32Array(P.length / 3).fill(-1), p = [];   // each point's new number
  const t = new Uint32Array(side.t.length);
  for (let k = 0; k < t.length; k++) {
    const id = side.t[k];
    if (now[id] < 0) { now[id] = p.length / 3; p.push(P[3 * id], P[3 * id + 1], P[3 * id + 2]); }
    t[k] = now[id];
  }
  return { p: Float64Array.from(p), t, n: Float32Array.from(side.n), cut: Uint8Array.from(side.cut), src: Uint16Array.from(side.src), poly: side.poly && Uint32Array.from(side.poly) };
}

/** Solids side by side as one (each stays closed, so the whole does). */
export function merge(solids) {
  if (solids.length === 1) return solids[0];
  let np = 0, nt = 0;
  for (const s of solids) { np += s.p.length; nt += s.t.length; }
  const p = new Float64Array(np), t = new Uint32Array(nt), n = new Float32Array(nt * 3), cut = new Uint8Array(nt / 3), src = new Uint16Array(nt / 3);
  let op = 0, ot = 0;
  for (const s of solids) {
    p.set(s.p, op);
    for (let k = 0; k < s.t.length; k++) t[ot + k] = s.t[k] + op / 3;
    n.set(s.n, ot * 3);
    cut.set(s.cut, ot / 3);
    src.set(s.src, ot / 3);
    op += s.p.length;
    ot += s.t.length;
  }
  return { p, t, n, cut, src };
}

/** The solid inside a cell (below all its planes), and what is outside as closed pieces; shave: splitByPlane's. */
export function clip(s, cell, eps = ON_PLANE, shave = 0) {
  let inside = s;
  const outside = [];
  for (const pl of cell) {
    if (!inside) break;
    const r = splitByPlane(inside, pl, eps, shave);
    if (r.above) outside.push(r.above);
    inside = r.below;
  }
  return { inside, outside };
}

// ---------- cutting by walls ----------
// A wall is a plane { n, d } kept to a stretch of it: ta < w·p < tb along w (a unit vector in
// the plane), endless the third way. A sketch's piece is bounded by walls, one for each edge of
// its outline. Cutting a solid only where a wall crosses it keeps the pieces few: a piece's
// convex cells, clipped one by one, slice what is left of the solid along every cell's planes,
// and on a big face with hundreds of cells the pieces multiply past what a page can hold.
// A wall with no w ({ n, d }) is endless both ways.

/**
 * Whether the solid lies on both sides of the wall where the wall is: then it must be cut there.
 * With sliver > 0, only when it reaches more than that past the wall both ways: a wall along the
 * Element's own side (a sketch drawn to the face's edge) meets it a few millimetres off where
 * Revit drew the edge's curve with other chords on the side than on the face, and would shave
 * thin wedges off it. The triangles at the wall may end before that at a cross-section of the
 * solid (a corridor's, a loft's): then it counts how far the solid goes on behind them (goesOn);
 * atWall: only the triangles at the wall count.
 */
export function crosses(s, wall, eps = ON_PLANE, sliver = 0, atWall = false) {
  const { p, t } = s;
  const nv = p.length / 3, [nx, ny, nz] = wall.n, w = wall.w ?? null;
  const dist = new Float64Array(nv);
  let below = false, above = false;
  for (let i = 0; i < nv; i++) {
    let v = nx * p[3 * i] + ny * p[3 * i + 1] + nz * p[3 * i + 2] - wall.d;
    if (Math.abs(v) <= eps) v = 0;
    dist[i] = v;
    if (v < 0) below = true; else if (v > 0) above = true;
  }
  if (!below || !above) return false;
  if (!w && !(sliver > 0)) return true;
  // where the solid's section by the plane is along w: the stretches of the triangles crossing it
  const lo = w ? wall.ta + eps : -Infinity, hi = w ? wall.tb - eps : Infinity;
  const along = w ? (i) => w[0] * p[3 * i] + w[1] * p[3 * i + 1] + w[2] * p[3 * i + 2] : () => 0;
  // A triangle that only touches the plane counts too, on its side: a line drawn from corner to
  // corner runs along the edges of the face's triangles where they meet it there, and no
  // triangle crosses it, yet the solid is on both sides of it.
  let neg = 0, pos = 0;
  for (let k = 0; k < t.length; k += 3) {
    const a = t[k], b = t[k + 1], c = t[k + 2];
    const da = dist[a], db = dist[b], dc = dist[c];
    const least = Math.min(da, db, dc), most = Math.max(da, db, dc);
    if (least > 0 || most < 0 || (least === 0 && most === 0)) continue;   // clear of the plane, or in it
    let min = Infinity, max = -Infinity;
    const at = (x) => { if (x < min) min = x; if (x > max) max = x; };
    for (const [u, du, v, dv] of [[a, da, b, db], [b, db, c, dc], [c, dc, a, da]]) {
      if (du === 0) at(along(u));
      else if ((du < 0 && dv > 0) || (du > 0 && dv < 0)) { const f = du / (du - dv); at(along(u) + f * (along(v) - along(u))); }
    }
    if (!(max > lo && min < hi)) continue;
    neg = Math.min(neg, da, db, dc);
    pos = Math.max(pos, da, db, dc);
    if (-neg > sliver && pos > sliver) return true;
  }
  if (atWall || neg === 0 || pos === 0) return false;
  return (-neg > sliver || goesOn(s, wall, dist, -1, sliver)) && (pos > sliver || goesOn(s, wall, dist, 1, sliver));
}

/**
 * Whether the solid goes on from the wall to more than sliver past it on one side (way: 1 above, -1
 * below; dist: each vertex's from the plane, 0 on it): its surface followed from triangle to triangle,
 * over cracks and T-junctions too, only where the wall is. A sliver of the wall at either end (of a short
 * wall all but its middle) does not count: there the solid beside it may begin, where a side of the
 * Element drawn on ends at another.
 */
function goesOn(s, { n, d, w = null, ta, tb }, dist, way, sliver) {
  const { p, t } = s, N = p.length / 3;
  const less = w ? Math.min(sliver, 0.49 * (tb - ta)) : 0, lo = w ? ta + less : -Infinity, hi = w ? tb - less : Infinity;
  const along = w ? (i) => w[0] * p[3 * i] + w[1] * p[3 * i + 1] + w[2] * p[3 * i + 2] : () => 0;
  // the triangles with a part past the wall where it is, those that come from it (starts) and those that go far enough
  const up = [], starts = [], far = [], edges = new Map();
  for (let k = 0; k < t.length; k += 3) {
    const a = t[k], b = t[k + 1], c = t[k + 2], da = way * dist[a], db = way * dist[b], dc = way * dist[c], least = Math.min(da, db, dc);
    if (least > sliver || Math.max(da, db, dc) <= 0) continue;
    const wa = along(a), wb = along(b), wc = along(c);
    if (Math.max(wa, wb, wc) < lo || Math.min(wa, wb, wc) > hi) continue;
    let part = [[da, wa], [db, wb], [dc, wc]];
    for (const past of [([x]) => x, ([, x]) => x - lo, ([, x]) => hi - x]) if (part.some((x) => past(x) < 0)) part = keptOf(part, past);
    if (!part.length) continue;
    const x = up.length;
    up.push(x);
    if (least <= 0 && part.some(([y]) => y <= 1e-12)) starts.push(x);
    if (part.some(([y]) => y > sliver)) far.push(x);
    for (const [i, j] of [[a, b], [b, c], [c, a]]) {
      const key = Math.min(i, j) * N + Math.max(i, j), own = edges.get(key);
      if (own) own.push(x); else edges.set(key, [x]);
    }
  }
  if (!starts.length || !far.length) return false;
  const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const joined = () => { const from = new Set(starts.map(find)); return far.some((x) => from.has(find(x))); };
  /** Whether a line from one point to another ([how far past the plane, along it]) is past the wall where it is, for a part of it. */
  const isPast = (a, b) => {
    let from = 0, to = 1;
    for (const [u, v] of [[a[0], b[0]], [a[1] - lo, b[1] - lo], [hi - a[1], hi - b[1]]]) {
      if (u < 0 && v < 0) return false;
      if (u < 0) from = Math.max(from, u / (u - v));
      else if (v < 0) to = Math.min(to, u / (u - v));
    }
    return from <= to;
  };
  const at = (i) => [way * dist[i], along(i)], open = [], owner = [];
  for (const [key, own] of edges) {
    const a = Math.floor(key / N), b = key - a * N;
    if (!isPast(at(a), at(b))) continue;
    if (own.length > 1) for (const x of own) up[find(x)] = find(own[0]);
    else { open.push([a, b]); owner.push(own[0]); }
  }
  if (joined()) return true;
  if (!open.length) return false;
  // edges beside each other over a crack, or in pieces along a longer one
  const { pts, runs, from } = runsAlong(p, open, CRACK), beside = new Map();
  const place = pts.map((q) => [way * (n[0] * q[0] + n[1] * q[1] + n[2] * q[2] - d), w ? w[0] * q[0] + w[1] * q[1] + w[2] * q[2] : 0]);
  runs.forEach((run, r) => {
    for (let i = 1; i < run.length; i++) {
      const [a, b] = [run[i - 1], run[i]], key = Math.min(a, b) * pts.length + Math.max(a, b);
      if (!isPast(place[a], place[b])) continue;
      const x = owner[from[r]];
      if (beside.has(key)) up[find(x)] = find(beside.get(key)); else beside.set(key, x);
    }
  });
  return joined();
}

/** What of a convex shape (its corners) lies where past(corner) is 0 or more; past must be linear. */
function keptOf(shape, past) {
  const out = [];
  shape.forEach((a, i) => {
    const b = shape[(i + 1) % shape.length], u = past(a), v = past(b);
    if (u >= 0) out.push(a);
    if ((u > 0 && v < 0) || (u < 0 && v > 0)) { const f = u / (u - v); out.push(a.map((x, j) => x + f * (b[j] - x))); }
  });
  return out;
}

/**
 * Which of an arc's walls (arc: true) the solid is to be cut at however thin the wedge: those it really crosses,
 * by more than sliver both ways, and those next to them along the arc, one after the other, as far as it meets
 * them. An arc it meets by less all along runs along the Element's own side, drawn with other chords: none.
 * (Where its triangles end at a cross-section close by, all of an arc is not cut for one wall: cutByWalls looks at each.)
 */
function arcsCrossed(s, walls, eps, sliver) {
  const box = boxOf(s), met = walls.filter((wall) => wall.arc && nearBox(box, wall, eps) && crosses(s, wall, eps)), ends = new Map();
  // where a wall ends: in cells of a millimetre, of eight grids each half a cell beside another, so ends a hair apart share one
  const endsOf = ({ n, d, w, ta, tb }) => [ta, tb].map((t) => [0, 1, 2].map((j) => n[j] * d + w[j] * t));
  const cells = (q) => [0, 1, 2, 3, 4, 5, 6, 7].map((m) => q.map((x, j) => Math.floor(x * 1000 + (m >> j & 1 ? 0.5 : 0))).join(',') + `|${m}`);
  for (const wall of met) for (const q of endsOf(wall)) for (const c of cells(q)) ends.set(c, [...(ends.get(c) ?? []), wall]);
  const out = new Set(met.filter((wall) => crosses(s, wall, eps, sliver, true)));
  for (const wall of out) for (const q of endsOf(wall)) for (const c of cells(q)) for (const next of ends.get(c)) out.add(next);   // (a Set gives those added meanwhile too)
  return out;
}

/** Whether a box ({ min, max }) could be crossed by the wall: false when it lies wholly to one side of it or past its ends. */
function nearBox(box, wall, eps) {
  const ext = (v, d) => {
    let lo = -d, hi = -d;
    for (let i = 0; i < 3; i++) { const a = v[i] * box.min[i], b = v[i] * box.max[i]; lo += Math.min(a, b); hi += Math.max(a, b); }
    return [lo, hi];
  };
  const [lo, hi] = ext(wall.n, wall.d);
  if (lo >= -eps || hi <= eps) return false;
  if (!wall.w) return true;
  const [a, b] = ext(wall.w, 0);
  return b > wall.ta + eps && a < wall.tb - eps;
}

function boxOf(s) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const { p } = s;
  for (let i = 0; i < p.length; i += 3) for (let j = 0; j < 3; j++) { if (p[i + j] < min[j]) min[j] = p[i + j]; if (p[i + j] > max[j]) max[j] = p[i + j]; }
  return { min, max };
}

/**
 * The solid cut where the walls cross it, until none does: its pieces, each wholly on one side
 * of every wall where the wall is. A wall that crosses a piece cuts it along its whole plane.
 * divide cuts with eps = CRACK and sliver = SLIVER: a cut through a wedge thinner than a
 * crack could not close it again. Where the solid crosses an arc (arcsCrossed) its walls cut a wedge under
 * sliver too, or the walls after one, a hair off its plane, would all be passed over.
 * With corners within eps on the plane the outline of the cut may come apart (where faces meet in a joint and one
 * has a corner that near, the other its next one metres on): then it is cut exactly.
 */
export function cutByWalls(s, walls, eps = ON_PLANE, sliver = 0) {
  const out = [], todo = [[s, walls]], arcs = sliver > 0 && walls.some((wall) => wall.arc) ? arcsCrossed(s, walls, eps, sliver) : null;
  while (todo.length) {
    const [x, list] = todo.pop();
    const box = boxOf(x);
    const left = list.filter((wall) => nearBox(box, wall, eps));
    const k = left.findIndex((wall) => crosses(x, wall, eps, sliver) || (arcs?.has(wall) && crosses(x, wall, eps)));
    if (k < 0) { out.push(x); continue; }
    // the walls before it do not cross this piece, so they cross neither half of it
    const rest = left.slice(k + 1);
    let cut = splitByPlane(x, left[k], eps);
    if (cut.open && eps > ON_PLANE) { const exact = splitByPlane(x, left[k]); if (!exact.open) cut = exact; }
    const { below, above } = cut;
    if (below) todo.push([below, rest]);
    if (above) todo.push([above, rest]);
  }
  return out;
}

/** Walls once each (a wall between two pieces is both pieces' edge), longest first. */
export function uniqueWalls(walls) {
  const seen = new Map();
  const r9 = (x) => Math.round(x * 1e9);
  for (const wall of walls) {
    let { n, d, w = null, ta = -Infinity, tb = Infinity, arc } = wall;
    const k = Math.abs(n[0]) > 1e-12 ? 0 : Math.abs(n[1]) > 1e-12 ? 1 : 2;
    if (n[k] < 0) {
      n = n.map((x) => -x); d = -d;
      if (w) { w = w.map((x) => -x); [ta, tb] = [-tb, -ta]; }
    }
    const key = [...n, d, ...(w ?? []), ta, tb].map((x) => (Number.isFinite(x) ? r9(x) : x)).join(',');
    if (!seen.has(key)) seen.set(key, w ? { n, d, w, ta, tb, ...(arc && { arc }) } : { n, d });
  }
  const length = (x) => (x.w ? x.tb - x.ta : Infinity);
  return [...seen.values()].sort((a, b) => length(b) - length(a));
}

/** How far q is from the nearest of the walls, where they are; once within near of one, no other is looked at. */
function fromWalls(q, walls, near = -1) {
  let least = Infinity;
  for (const { n, d, w, ta, tb } of walls) {
    const off = Math.abs(n[0] * q[0] + n[1] * q[1] + n[2] * q[2] - d);
    const at = w ? w[0] * q[0] + w[1] * q[1] + w[2] * q[2] : 0;
    const past = w ? Math.max(ta - at, at - tb, 0) : 0;
    least = Math.min(least, Math.hypot(off, past));
    if (least <= near) break;
  }
  return least;
}

/**
 * A point of the solid's surface clear of every wall by more than margin (where the wall is): the
 * middle of its biggest triangle that has one, else of the one furthest from them. The solid
 * crosses no wall (by more than a sliver), so where that point is, the solid is. want(q), when
 * given: such a point that it takes first, where there is one (where a Zone is: a piece that
 * reaches past the face's edge is known by where it is on the face).
 */
export function pointClear(s, walls, margin = CRACK, want = null) {
  const { p, t } = s;
  const order = [];
  for (let k = 0; k < t.length; k += 3) {
    const a = 3 * t[k], b = 3 * t[k + 1], c = 3 * t[k + 2];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    order.push([cx * cx + cy * cy + cz * cz, k]);
  }
  if (!order.length) return [p[0], p[1], p[2]];
  order.sort((x, y) => y[0] - x[0]);
  const middle = (k) => [0, 1, 2].map((j) => (p[3 * t[k] + j] + p[3 * t[k + 1] + j] + p[3 * t[k + 2] + j]) / 3);
  let best = null, most = -1, clear = null;
  for (const [a2, k] of order.slice(0, 256)) {
    if (!(a2 > 0)) break;
    const q = middle(k), c = fromWalls(q, walls, Math.min(margin, most));
    if (c > margin) {
      if (!want || want(q)) return q;
      clear ??= q;
    }
    if (c > most) { most = c; best = q; }
  }
  return clear ?? best ?? middle(order[0][1]);
}

/** A wedge thinner than this (metres) past a wall is not cut off: it goes with the rest of its piece. */
export const SLIVER = 0.03;
/** A closed shape with less than this (m³) is a sheet with two sides: shared by its surface. */
const NO_VOLUME = 1e-9;

const inCells = (cells, q, eps) => cells.some((cell) => cell.every(({ n, d }) => n[0] * q[0] + n[1] * q[1] + n[2] * q[2] <= d + eps));

/**
 * An Element's solid divided by Zones, in their order (the first wins where they overlap):
 *   { whole: i }   not cut: wholly in Zone i, or in none (-1)
 *   { parts: [{ zone (-1: in no Zone), solid, volume, share }] }   in the Zones' order, the rest
 *                  last; volume measured from the Element's first vertex, so the Parts add up to
 *                  volume(s) exactly; null when the Element is not closed, or has none (a sheet
 *                  with two sides); share: of the whole's volume, or else of its surface
 * A piece smaller than TINY_SHARE of the whole goes to the biggest Part. For a solid that is
 * not closed, sizes are compared by surface area. One whose faces look in is cut turned round,
 * and its Parts look in as it does.
 * A Zone is { cells }, or { cells, walls } when its edges are walls (a sketch's piece): it is then
 * cut only where its walls cross the solid, and each bit of it goes to the Zone it is in. Not at
 * walls marked edge: true, the own edges of the face the sketch is drawn on (partscene.js marks
 * them for that Element only): what sticks out past them, a skewed end or a chamfer, goes with the
 * piece it is part of. A bit wholly past them goes with the Zone along that edge, as far as gap
 * tells it is past the face there: gap(q), a Zone's: how far q is off the face (0: on it, where a
 * Zone was removed); none: such a bit is in no Zone.
 */
export function divide(whole, zones, eps = ON_PLANE) {
  const { s, turned: back } = facingOut(whole);
  const closed = isClosed(s) && volume(s) > NO_VOLUME;
  const from = [s.p[0], s.p[1], s.p[2]];
  const size = (x) => (closed ? volume(x, from) : area(x, { cut: false }));
  let rest = [s];
  const got = zones.map(() => []);
  for (let zi = 0; zi < zones.length;) {
    if (!zones[zi].walls) {
      // cells clipped one by one; what is outside goes on to the next
      for (const cell of zones[zi].cells) {
        const next = [];
        for (const piece of rest) {
          const { inside, outside } = clip(piece, cell, eps, SHAVE);   // a side on a face: no paper-thin Part
          if (inside) got[zi].push(inside);
          next.push(...outside);
        }
        rest = next;
      }
      zi++;
      continue;
    }
    // Zones with walls side by side (a sketch's pieces): cut where their walls cross, then each
    // bit to the first of them it lies in. A cut runs along a wall's whole plane, so what is on
    // one side of it need not hang together: a U cut across one leg is cut across both.
    let zj = zi;
    while (zj < zones.length && zones[zj].walls) zj++;
    const walls = uniqueWalls(zones.slice(zi, zj).flatMap((z) => z.walls.filter((wall) => !wall.edge)));
    const zoneAt = (q, by = eps) => { let k = zi; while (k < zj && !inCells(zones[k].cells, q, by)) k++; return k; };
    const edges = zones.slice(zi, zj).map((z) => (z.gap ? z.walls.filter((wall) => wall.edge) : []));
    /** The Zone a bit past the face's own edges goes with: the one whose edge is the nearest bit of the face. */
    const zonePast = (q) => {
      let k = zj, least = Infinity;
      edges.forEach((list, i) => {
        const d = fromWalls(q, list);
        if (d < least && d <= zones[zi + i].gap(q) + 2 * CRACK) { least = d; k = zi + i; }
      });
      return k;
    };
    const next = [];
    for (const piece of rest) {
      for (const x of cutByWalls(piece, walls, Math.max(eps, CRACK), SLIVER).flatMap(bitsOf)) {
        const q = pointClear(x, walls, SLIVER, (at) => zoneAt(at) < zj);
        let k = zoneAt(q);
        if (k === zj && fromWalls(q, walls) <= SLIVER) k = zoneAt(q, SLIVER);   // a wedge past an edge too thin to cut off
        if (k === zj) k = zonePast(q);
        if (k < zj) got[k].push(x); else next.push(x);
      }
    }
    rest = next;
    zi = zj;
  }
  const groups = got.map((pieces, zone) => ({ zone, pieces })).filter((g) => g.pieces.length);
  if (rest.length) groups.push({ zone: -1, pieces: rest });
  for (const g of groups) g.size = g.pieces.reduce((n, x) => n + size(x), 0);
  const total = groups.reduce((n, g) => n + g.size, 0);
  const kept = groups.filter((g) => Math.abs(g.size) >= TINY_SHARE * Math.abs(total));
  if (kept.length <= 1) return { whole: kept.length ? kept[0].zone : groups.reduce((a, b) => (b.size > a.size ? b : a)).zone };
  const biggest = kept.reduce((a, b) => (b.size > a.size ? b : a));
  for (const g of groups) if (!kept.includes(g)) { biggest.pieces.push(...g.pieces); biggest.size += g.size; }
  kept.sort((a, b) => (a.zone < 0) - (b.zone < 0) || a.zone - b.zone);
  return {
    parts: kept.map((g) => {
      const solid = merge(g.pieces);
      return { zone: g.zone, solid: back ? turned(solid) : solid, volume: closed ? volume(solid, from) : null, share: g.size / total };
    }),
  };
}

/**
 * A solid for drawing, by the mesh its triangles came from: [{ src, positions (Float32, from
 * origin), normals }], three per triangle corner, in the order of src. The cut faces join the
 * group with the most triangles.
 */
export function renderGroups(s, origin = [0, 0, 0]) {
  const count = new Map();
  for (const x of s.src) if (x !== CUT_SRC) count.set(x, (count.get(x) ?? 0) + 1);
  const biggest = [...count].reduce((a, b) => (b[1] > a[1] ? b : a), [0, -1])[0];
  const of = (f) => (s.src[f] === CUT_SRC ? biggest : s.src[f]);
  const sizes = new Map();
  for (let f = 0; f < s.src.length; f++) sizes.set(of(f), (sizes.get(of(f)) ?? 0) + 1);
  const groups = new Map([...sizes.keys()].sort((a, b) => a - b).map((k) => [k, { src: k, positions: new Float32Array(sizes.get(k) * 9), normals: new Float32Array(sizes.get(k) * 9), at: 0 }]));
  const { p, t } = s;
  for (let f = 0; f < s.src.length; f++) {
    const g = groups.get(of(f));
    for (let j = 0; j < 3; j++) {
      const i = 3 * t[3 * f + j], o = g.at;
      g.positions[o] = p[i] - origin[0];
      g.positions[o + 1] = p[i + 1] - origin[1];
      g.positions[o + 2] = p[i + 2] - origin[2];
      g.normals[o] = s.n[9 * f + 3 * j];
      g.normals[o + 1] = s.n[9 * f + 3 * j + 1];
      g.normals[o + 2] = s.n[9 * f + 3 * j + 2];
      g.at += 3;
    }
  }
  return [...groups.values()].map(({ src, positions, normals }) => ({ src, positions, normals }));
}
