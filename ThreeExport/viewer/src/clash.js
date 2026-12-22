// The measuring behind a clash check (CONTEXT.md: Clash): which Elements of two sides may meet,
// and what two of them do: go into each other, come too close, or leave too little height.
//
// How deep a Clash is: how far one Element goes into the other. That is the point of the first
// that is deepest in the second (how far it is from the second's surface), or the other way
// round, whichever is more. A beam's end 20 mm in a wall: 20 mm. A pipe of 100 mm through a wall
// of 200: 100 mm (the pipe is that deep in the wall's middle). Two faces on each other: nothing.
// A point found is always in both (or a corner of one, in the other), so a depth given is really
// there; the search may miss a deeper spot, never make one up.
//
// Something thin is never deep: a pipe right through a web of 8 mm is 4 mm in its middle. So two
// that are nowhere as deep as the limit still are a Clash where one would have to be moved
// further than the limit to be free of the other, whichever way, or where all of the thinner one's
// thickness is in the other (a board of 6 mm twice). It says `through`, and its value is the
// thickness gone through. What only bites 6 mm into a plate's edge is none: 6 mm frees it.
//
// A surface with no inside (a terrain, a sheet: body.js solid) can go into a solid, not the other
// way round. Two such that cross have no depth: only that they cross is known.
// Pure: testable in Node, and used in the check's workers (clashworker.js).
import { apart, crossings, extent, facing, found, furthest, heightBetween, inside, leaves, nearest, PAST, ray } from './body.js';

/** What is measured: 'overlap' (more than the limit into each other), 'distance' (nearer than it), 'height' (less height than it between them). */
export const KINDS = ['overlap', 'distance', 'height'];

/** 10 mm drawn is 10 mm, give or take the numbers' rounding (metres). */
const ROUNDING = 1e-5;
/** The lines where two surfaces cross that are looked at, at most, and how many still are once a Clash is sure. */
const LOOKED = 40, SURE = 16;
/** The lines found, at most: enough to take those looked at from all over. */
const LINES = 6000;
/** Pieces of an Element that may be inside the other and are looked at, at most. */
const PIECES = 200;
/** All of a thickness in the other: this share of it, for two drawn a hair apart. */
const WHOLE = 0.95;
/** No thing is thinner than twice this (metres): less is two faces on each other. */
const THINNEST = 0.0002;
/** Places looked at for something thin gone through, at most, and ways out of each. */
const PLACES = 24, WAYS = 40;

// ---------- which may meet ----------
/** Whether two boxes ([x0, y0, z0, x1, y1, z1]) can be a Clash of that kind and limit. */
export function boxesMeet(a, b, kind, limit) {
  if (kind === 'overlap') {
    // moved out of each other along one axis: less than the limit is none, but for one all in the other that way
    for (let k = 0; k < 3; k++) {
      const out = Math.min(a[k + 3] - b[k], b[k + 3] - a[k]);
      if (!(out >= Math.min(limit, WHOLE * (a[k + 3] - a[k]), WHOLE * (b[k + 3] - b[k])) - ROUNDING)) return false;
    }
    return true;
  }
  if (kind === 'height') return a[3] > b[0] && b[3] > a[0] && a[5] > b[2] && b[5] > a[2] && a[1] - b[4] < limit && b[1] - a[4] < limit;
  let d = 0;
  for (let k = 0; k < 3; k++) { const e = Math.max(b[k] - a[k + 3], a[k] - b[k + 3], 0); d += e * e; }
  return d < limit * limit;
}

/**
 * The pairs that may be a Clash: side A's and side B's numbers in `boxes`, each pair once, also
 * of Elements on both sides, and none with itself. Returns a Uint32Array: two numbers a pair, A's first.
 */
export function candidates(boxes, sideA, sideB, kind, limit) {
  // side B in columns of a grid (plan), each A looked up in it
  const inA = new Set(sideA), inB = new Set(sideB), grow = kind === 'overlap' || kind === 'height' ? 0 : limit;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const i of sideB) { const b = boxes[i]; x0 = Math.min(x0, b[0]); z0 = Math.min(z0, b[2]); x1 = Math.max(x1, b[3]); z1 = Math.max(z1, b[5]); }
  const n = Math.max(1, Math.min(256, Math.ceil(Math.sqrt(sideB.length / 2)))), w = (x1 - x0) / n || 1, h = (z1 - z0) / n || 1;
  const at = (v, from, step) => Math.max(0, Math.min(n - 1, Math.floor((v - from) / step)));
  const cells = Array.from({ length: n * n }, () => []), wide = [];
  for (const i of sideB) {
    const b = boxes[i], u0 = at(b[0], x0, w), u1 = at(b[3], x0, w), v0 = at(b[2], z0, h), v1 = at(b[5], z0, h);
    if ((u1 - u0 + 1) * (v1 - v0 + 1) > 400) { wide.push(i); continue; }
    for (let u = u0; u <= u1; u++) for (let v = v0; v <= v1; v++) cells[u * n + v].push(i);
  }
  const out = [], seen = new Int32Array(boxes.length).fill(-1);
  const look = (i, list) => {
    for (const j of list) {
      if (seen[j] === i || j === i) continue;
      seen[j] = i;
      if (j < i && inA.has(j) && inB.has(i)) continue;   // both on both sides: once
      if (boxesMeet(boxes[i], boxes[j], kind, limit)) out.push(i, j);
    }
  };
  for (const i of sideA) {
    const a = boxes[i];
    if (a[3] + grow < x0 || a[0] - grow > x1 || a[5] + grow < z0 || a[2] - grow > z1) continue;
    look(i, wide);
    for (let u = at(a[0] - grow, x0, w), u1 = at(a[3] + grow, x0, w); u <= u1; u++) {
      for (let v = at(a[2] - grow, z0, h), v1 = at(a[5] + grow, z0, h); v <= v1; v++) look(i, cells[u * n + v]);
    }
  }
  return Uint32Array.from(out);
}

// ---------- two Elements ----------
/**
 * One pair measured. Returns null when it is no Clash, else { value, at, ... }:
 *   overlap   value: how deep, metres (null: two open surfaces that cross); at: the deepest point;
 *             through: true for something thin, value: its thickness
 *   distance  value: how far apart (0: they touch; below 0: how deep they go into each other;
 *             0 with crosses: true: two open surfaces that cross);
 *             from, to: the two nearest points, at between them
 *   height    value: the height between them (0: they cross); from, to: one straight above the other
 */
export function measure(a, b, kind, limit) {
  if (!boxesMeet(a.box, b.box, kind, limit)) return null;
  if (kind === 'overlap') return overlap(a, b, limit);
  // in each other: more than the rounding of two faces on each other
  const deep = boxesMeet(a.box, b.box, 'overlap', 0.001) ? overlap(a, b, 0.001) : null;
  if (deep) return { value: deep.value == null || kind === 'height' ? 0 : -deep.value, at: deep.at, ...(deep.value == null && kind === 'distance' ? { crosses: true } : {}) };
  if (kind === 'height') {
    const r = heightBetween(a, b, limit);
    return r && { value: r.d, at: middleOf(r.a, r.b), from: r.a, to: r.b };
  }
  const r = apart(a, b, limit);
  return r && { value: r.d, at: middleOf(r.a, r.b), from: r.a, to: r.b };
}
const middleOf = (p, q) => p.map((x, k) => (x + q[k]) / 2);

/** How far two Bodies go into each other, when that is `limit` or more: { value, at } or null; through: true where they go right through something thinner. */
export function overlap(a, b, limit) {
  limit -= ROUNDING;
  const lines = crossings(a, b, LINES), { n, tri, at } = lines;
  if (!a.solid && !b.solid) return sheets(lines, limit);
  const best = { value: 0, at: null, spots: [] };   // spots: the deepest points found, one or two from each line looked at
  const step = strideOf(n);
  for (let o = 0, left = Math.min(n, LOOKED); left > 0; left--, o = (o + step) % n) {
    const i = tri[2 * o], j = tri[2 * o + 1], p = 6 * o;
    const x = (at[p] + at[p + 3]) / 2, y = (at[p + 1] + at[p + 4]) / 2, z = (at[p + 2] + at[p + 5]) / 2;
    if (a.solid && b.solid) between(a, i, b, j, x, y, z, best);
    else if (a.solid) along(b, j, a, i, x, y, z, best);
    else along(a, i, b, j, x, y, z, best);
    if (best.value >= limit) left = Math.min(left, SURE);
  }
  // a piece that crosses nothing is all in the other, or all out of it
  if (best.value < limit && b.solid) within(a, b, lines, 0, limit, best);
  if (best.value < limit && a.solid) within(b, a, lines, 1, limit, best);
  if (!(best.value >= limit)) return through(a, b, best.spots, limit);
  best.spots = null;
  wander(a, b, best);
  corners(a, b, best);
  return { value: Math.round(best.value * 1e5) / 1e5, at: best.at };
}

// ---------- something thin ----------
/** Two that are nowhere as deep as the limit: where one still goes right through the other, or lies all in it; the deepest such place. */
function through(a, b, spots, limit) {
  const looked = [];
  spots.sort((p, q) => q.d - p.d);
  for (const s of spots) {
    if (looked.length === PLACES) break;
    // (near one looked at before: the same place)
    if (looked.some((o) => Math.hypot(o.x - s.x, o.y - s.y, o.z - s.z) < 2 * o.d)) continue;
    looked.push(s);
    if (!held(a, b, s, limit)) continue;
    // how thick the plate of the two is there (a rod through it), the thicker of two; with none, its middle is as deep as half of it is thick
    const t = Math.max(plate(a, s, limit), plate(b, s, limit)) || 2 * s.d;
    return { value: Math.round(1e5 * t) / 1e5, at: [s.x, s.y, s.z], through: true };
  }
  return null;
}
/**
 * How thick a Body is at a point in it, when it is a plate there (its faces near look one way and
 * the other); else 0. Twice the limit or thicker is none: its middle would be as deep as the
 * limit (a sheet just under a slab's top: the sheet is the thin one, not the slab).
 */
function plate(b, { x, y, z }, limit) {
  const faces = b.solid ? facing(b, x, y, z, limit, WAYS) : [];
  if (!faces.length) return 0;
  const [[dx, dy, dz]] = faces;
  if (faces.some((n) => Math.abs(n[0] * dx + n[1] * dy + n[2] * dz) < 0.7)) return 0;
  const t = leaves(b, x, y, z, dx, dy, dz) + leaves(b, x, y, z, -dx, -dy, -dz);
  return t < 2 * limit ? t : 0;
}

/**
 * Whether two are held in each other at a point in both: whichever way out one of them is moved,
 * that is for more than the limit, or all of one's thickness is in the other that way (a nut
 * whose thread is a hair in its bolt's all round is not: what they share is a part of both). The
 * ways out are square to the faces near the point: through one of b's, or until one of a's is past.
 */
function held(a, b, { x, y, z }, limit) {
  if (!a.solid || !b.solid) return a.solid ? cutBy(b, a, x, y, z, limit) : cutBy(a, b, x, y, z, limit);
  const ways = facing(b, x, y, z, limit, WAYS);
  for (const n of facing(a, x, y, z, limit, WAYS)) ways.push([-n[0], -n[1], -n[2]]);
  return ways.every((w) => stuck(a, b, x, y, z, w, limit));
}
/** One way out, d: a, moved that way from where it goes through the point, is still in b after the limit, or lies all in b (or b in it) along that line. */
function stuck(a, b, x, y, z, [dx, dy, dz], limit) {
  for (let n = 0; n < 4; n++) {
    const b2 = exit(b, x, y, z, dx, dy, dz), j = 3 * found.tri, a1 = exit(a, x, y, z, -dx, -dy, -dz), i = 3 * found.tri;
    if (a1 + b2 >= limit) return true;
    const a2 = exit(a, x, y, z, dx, dy, dz), k = 3 * found.tri, b1 = exit(b, x, y, z, -dx, -dy, -dz), l = 3 * found.tri, least = Math.min(a1 + a2, b1 + b2);
    if (b2 + a1 >= WHOLE * least) {
      // at an edge of something thick the line only cuts its corner off: on from where it is as thick as it is
      const [thin, other, ...ends] = a1 + a2 < b1 + b2 ? [a, b, k, i] : [b, a, j, l];
      const q = n < 3 ? inward([x, y, z], [dx, dy, dz], thin.N, ends, 1.1 * limit - least, 2 * limit) : null;
      if (q && inside(thin, ...q) && leaves(thin, ...q, dx, dy, dz) + leaves(thin, ...q, -dx, -dy, -dz) >= limit) {
        if (!inside(other, ...q)) return false;
        [x, y, z] = q;
        continue;
      }
      // all in each other here; the two as a whole: a beam's flange in another's is out again when it is moved by its thickness
      const [p0, p1] = extent(a, dx, dy, dz), [q0, q1] = extent(b, dx, dy, dz);
      return q1 - p0 >= Math.min(limit, WHOLE * (p1 - p0), WHOLE * (q1 - q0)) - ROUNDING;
    }
    // a line beside this one goes through more of both, where the faces it ends at are askew (a rod aslant through a plate)
    const A = a.N, B = b.N, s = A[i] * dx + A[i + 1] * dy + A[i + 2] * dz, t = B[j] * dx + B[j + 1] * dy + B[j + 2] * dz;
    if (!(s < -0.01 && t > 0.01)) return false;
    const gx = A[i] / s - B[j] / t, gy = A[i + 1] / s - B[j + 1] / t, gz = A[i + 2] / s - B[j + 2] / t, g = gx * gx + gy * gy + gz * gz;
    const go = (1.02 * least - b2 - a1) / g;
    if (!(g > 0.0025 && go * Math.sqrt(g) < 10 * limit)) return false;
    x += gx * go; y += gy * go; z += gz * go;
    if (!inside(a, x, y, z) || !inside(b, x, y, z)) return false;
  }
  return false;
}
/** How far a line from a point in a solid goes until it leaves it, and by which face (found); one that never does starts on its surface, a hair outside. */
function exit(b, x, y, z, dx, dy, dz) {
  const t = leaves(b, x, y, z, dx, dy, dz);
  if (t < Infinity) return t;
  nearest(b, x, y, z);
  return 0;
}
/**
 * From p, on a line along d that ends at two faces of a Body (e where it leaves, f where it comes
 * in: places in its normals N): sideways to where the line is `more` longer in it, if the faces go
 * on. Null when the two lie about square to the line (as long beside it), or that is further than `most`.
 */
function inward(p, d, N, [e, f], more, most) {
  const along = (i) => N[i] * d[0] + N[i + 1] * d[1] + N[i + 2] * d[2], s = along(e), t = along(f);
  if (!(s > 1e-6 && t < -1e-6)) return null;
  const g = [0, 1, 2].map((c) => N[f + c] / t - N[e + c] / s), size = Math.hypot(...g), go = more / size;
  return size > 0.5 && go > 0 && go < most ? p.map((v, c) => v + (g[c] / size) * go) : null;
}
/** The same of an open surface s in a solid b: whichever way out of b, s goes on in it for the limit. */
function cutBy(s, b, x, y, z, limit) {
  nearest(s, x, y, z);
  const o = 3 * found.tri, nx = s.N[o], ny = s.N[o + 1], nz = s.N[o + 2];
  return [...facing(b, x, y, z, limit, WAYS), [nx, ny, nz], [-nx, -ny, -nz]].every(([dx, dy, dz]) => {
    if (leaves(b, x, y, z, dx, dy, dz) >= limit) return true;
    // the other way along it
    const c = dx * nx + dy * ny + dz * nz, wx = c * nx - dx, wy = c * ny - dy, wz = c * nz - dz, go = limit / (wx * wx + wy * wy + wz * wz);
    return go < 10 * limit && nearest(s, x + wx * go, y + wy * go, z + wz * go) < 0.1 * go;
  });
}
/** Kept for through(): a point in both, d deep in one of them. */
function keep(best, into, x, y, z, d) { if (best.spots && d >= THINNEST && d < Infinity) best.spots.push({ into, x, y, z, d }); }

// ---------- the deepest point ----------
/** A step that goes through n places each once, far apart one after the other: any first few are from all over. */
function strideOf(n) {
  const common = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
  let s = Math.max(1, Math.round(n * 0.618));
  while (common(s, n) > 1) s++;
  return s;
}

/** Two open surfaces: a Clash when the line they cross along is longer than the limit; no depth. */
function sheets({ n, at }, limit) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < at.length; k++) { lo[k % 3] = Math.min(lo[k % 3], at[k]); hi[k % 3] = Math.max(hi[k % 3], at[k]); }
  if (!n || Math.hypot(...hi.map((v, k) => v - lo[k])) < limit) return null;
  const o = 6 * (n >> 1);
  return { value: null, at: [0, 1, 2].map((k) => (at[o + k] + at[o + k + 3]) / 2) };
}

/** From a point both surfaces go through: into both, half-way to where one is left, and on from there. */
function between(a, i, b, j, x, y, z, best) {
  const A = a.N, B = b.N;
  let dx = -A[3 * i] - B[3 * j], dy = -A[3 * i + 1] - B[3 * j + 1], dz = -A[3 * i + 2] - B[3 * j + 2];
  const l = Math.hypot(dx, dy, dz);
  if (l < 1e-3) return;   // face against face
  dx /= l; dy /= l; dz /= l;
  const most = Math.min(ray(a, x, y, z, dx, dy, dz, PAST), ray(b, x, y, z, dx, dy, dz, PAST));
  if (!(most < Infinity && most > 2 * best.value * 1e-3)) return;
  const s = most / 2;
  climb(a, b, x + dx * s, y + dy * s, z + dz * s, best);
}

/** An open surface s that goes into a solid b at a point: along it into the solid, half-way through, and on. */
function along(s, i, b, j, x, y, z, best) {
  const n = 3 * i, m = 3 * j, nx = s.N[n], ny = s.N[n + 1], nz = s.N[n + 2], bx = b.N[m], by = b.N[m + 1], bz = b.N[m + 2];
  const c = nx * bx + ny * by + nz * bz;
  let dx = c * nx - bx, dy = c * ny - by, dz = c * nz - bz;
  const l = Math.hypot(dx, dy, dz);
  if (l < 1e-3) return;
  dx /= l; dy /= l; dz /= l;
  const most = ray(b, x, y, z, dx, dy, dz, PAST);
  if (!(most < Infinity)) return;
  // the middle, and nearer to where it goes in: the surface may end or bend before
  for (const f of [0.5, 0.15]) {
    nearest(s, x + dx * most * f, y + dy * most * f, z + dz * most * f);
    if (sink(s, b, found.x, found.y, found.z, best)) return;
  }
}

/** From a point of an open surface s: along it to where it is deepest in the solid b. Whether that is deeper than best, which takes it. */
function sink(s, b, x, y, z, best) {
  let [px, py, pz] = [x, y, z], d = nearest(b, px, py, pz);
  if (!inside(b, px, py, pz)) return false;
  for (let n = 0; n < 5 && d > 1e-6; n++) {
    nearest(b, px, py, pz);
    const dx = (px - found.x) / d, dy = (py - found.y) / d, dz = (pz - found.z) / d, k = (ray(b, px, py, pz, dx, dy, dz, 0) - d) / 2;
    if (!(k > 1e-6 && k < Infinity)) break;
    nearest(s, px + dx * k, py + dy * k, pz + dz * k);
    const [qx, qy, qz] = [found.x, found.y, found.z], e = nearest(b, qx, qy, qz);
    if (e < d * 1.005 || !inside(b, qx, qy, qz)) break;
    [px, py, pz] = [qx, qy, qz];
    d = e;
  }
  keep(best, b, px, py, pz, d);
  if (d <= best.value) return false;
  best.value = d;
  best.at = [px, py, pz];
  return true;
}

/**
 * The pieces of a that cross b nowhere: one that is in b makes a Clash (a bar in a beam, an
 * Element twice, a bit larger the second time). lines: crossings() of the two; side: a's place in them.
 */
function within(a, b, { tri }, side, limit, best) {
  const { of, big } = a.pieces, cross = new Set(), B = b.box;
  if (big.length > 1) for (let k = side; k < tri.length; k += 2) cross.add(of[tri[k]]);
  else if (tri.length) return;
  let left = PIECES;
  for (let id = 0; id < big.length; id++) {
    if (cross.has(id)) continue;
    const i = big[id], o = 9 * i, T = a.T, N = a.N, nx = N[3 * i], ny = N[3 * i + 1], nz = N[3 * i + 2];
    // (not its very middle: that lies on the line between the two triangles of a box's face across)
    let [x, y, z] = [0, 1, 2].map((k) => 0.42 * T[o + k] + 0.33 * T[o + 3 + k] + 0.25 * T[o + 6 + k]);
    if (x < B[0] || y < B[1] || z < B[2] || x > B[3] || y > B[4] || z > B[5]) continue;
    if (!left--) return;
    if (!a.solid) sink(a, b, x, y, z, best);
    else {   // from inside a, under its biggest face
      const deep = ray(a, x, y, z, -nx, -ny, -nz);
      if (!(deep < Infinity)) continue;
      x -= (nx * deep) / 2; y -= (ny * deep) / 2; z -= (nz * deep) / 2;
      if (inside(b, x, y, z)) climb(a, b, x, y, z, best);
    }
    if (best.value >= limit) return;
  }
}

/** The deepest point found, moved about while that leads deeper: a slab's middle is as deep all over but for where a wall under it makes it thicker. */
function wander(a, b, best) {
  for (let n = 0; n < 6; n++) {
    const [x, y, z] = best.at, r = best.value, was = r;
    for (const [dx, dy, dz] of ROUND) {
      const [px, py, pz] = [x + r * dx, y + r * dy, z + r * dz];
      // (deeper there than here by some, in one of them; climb makes sure of the other)
      if (Math.max(nearest(a, px, py, pz), nearest(b, px, py, pz)) < best.value * 1.02) continue;
      if (a.solid && b.solid) { if (inside(a, px, py, pz) && inside(b, px, py, pz)) climb(a, b, px, py, pz, best); } else {
        const [s, solid] = a.solid ? [b, a] : [a, b];
        nearest(s, px, py, pz);
        sink(s, solid, found.x, found.y, found.z, best);
      }
    }
    if (best.value < was * 1.01) return;
  }
}

/**
 * The corners of each that lie deepest in the other, the way the point found lies in it: a bent
 * plate or a hooked bar cast in a slab goes deeper round its bends, where no straight way leads.
 */
function corners(a, b, best) {
  for (const [into, from] of [[b, a], [a, b]]) {
    if (!into.solid) continue;
    for (let n = 0; n < 3; n++) {
      const [x, y, z] = best.at, d = nearest(into, x, y, z), was = best.value, least = was * 1.02;
      if (!(d > 1e-6 && d < Infinity)) break;
      const box = into.box.map((v, k) => (k < 3 ? v + least : v - least));
      for (const [px, py, pz] of furthest(from, box, (x - found.x) / d, (y - found.y) / d, (z - found.z) / d, 4)) {
        const e = nearest(into, px, py, pz);
        if (e > Math.max(least, best.value) && inside(into, px, py, pz)) { best.value = e; best.at = [px, py, pz]; }
      }
      if (best.value === was) break;
    }
  }
}
const ROUND = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].flatMap((v) => [v, v.map((c) => 2.5 * c)]);

/** From a point in both: on to where it is deepest in b, then to where it is deepest in a. best takes the deeper, once it is sure to be in both. */
function climb(a, b, x, y, z, best) {
  for (const [into, from] of [[b, a], [a, b]]) {
    let [px, py, pz] = [x, y, z], d = nearest(into, px, py, pz);
    for (let n = 0; n < 12 && d > 1e-6; n++) {
      const dx = (px - found.x) / d, dy = (py - found.y) / d, dz = (pz - found.z) / d;
      // away from the nearest side: until the other one ends, or half-way to the side across
      const across = (ray(into, px, py, pz, dx, dy, dz, 0) - d) / 2, end = ray(from, px, py, pz, dx, dy, dz, 0), tri = found.tri;
      const s = Math.max(0, Math.min(end, across) - 1e-6);   // (a hair before a side)
      if (!(s < Infinity)) break;
      let [qx, qy, qz] = [px + dx * s, py + dy * s, pz + dz * s];
      // on the face it ends at, down to its lowest edge: a pipe's underside, a corner
      if (end < across && tri >= 0) {
        const g = slide(from, tri, into, qx, qy, qz, dx, dy, dz);
        if (g && nearest(into, g[0], g[1], g[2]) > d + s && inside(from, g[0], g[1], g[2])) [qx, qy, qz] = g;
      }
      const e = nearest(into, qx, qy, qz);
      if (e < d + 1e-5) break;
      [px, py, pz] = [qx, qy, qz];
      d = e;
    }
    if (!((best.spots || d > best.value) && d < Infinity && inside(into, px, py, pz) && inside(from, px, py, pz))) continue;
    keep(best, into, px, py, pz, d);
    if (d > best.value) { best.value = d; best.at = [px, py, pz]; }
  }
}
/** From a point on triangle i of b along it, the way d leads, to its edge, a hair inside b; half-way to where `into` is left, when that is before. null when d is square to it. */
function slide(b, i, into, x, y, z, dx, dy, dz) {
  const N = b.N, T = b.T, nx = N[3 * i], ny = N[3 * i + 1], nz = N[3 * i + 2], c = dx * nx + dy * ny + dz * nz;
  let tx = dx - c * nx, ty = dy - c * ny, tz = dz - c * nz;
  const l = Math.hypot(tx, ty, tz);
  if (l < 1e-3) return null;
  tx /= l; ty /= l; tz /= l;
  let far = Infinity;
  for (let k = 0; k < 3; k++) {
    const u = 9 * i + 3 * k, v = 9 * i + 3 * ((k + 1) % 3), ex = T[v] - T[u], ey = T[v + 1] - T[u + 1], ez = T[v + 2] - T[u + 2];
    // into the triangle, square to this edge
    const ix = ny * ez - nz * ey, iy = nz * ex - nx * ez, iz = nx * ey - ny * ex;
    const go = tx * ix + ty * iy + tz * iz, at = (x - T[u]) * ix + (y - T[u + 1]) * iy + (z - T[u + 2]) * iz;
    if (go < 0) far = Math.min(far, Math.max(0, at / -go));
  }
  const out = ray(into, x, y, z, tx, ty, tz, 0);
  if (out <= far) far = out / 2;
  if (!(far > 1e-6 && far < Infinity)) return null;
  // (short of the edge, where the next face begins)
  const go = Math.max(0, far - 1e-5);
  return [x + tx * go - nx * 1e-6, y + ty * go - ny * 1e-6, z + tz * go - nz * 1e-6];
}

/** The lines where two Elements go through each other, to draw: six numbers a line. */
export const crossLines = (a, b) => crossings(a, b, LINES).at;
