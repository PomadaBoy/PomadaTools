// The outside of an Element's shape, m² (CONTEXT.md, Surface): all of its faces, but not those with
// which its own solids lie against each other (the segments of a deck, the layers of a wall), nor
// a Part's cut faces: so the Parts' surfaces add up to their Element's. Pure: testable in Node.

const GAP = 0.001;        // m: two of its solids less than this apart lie against each other
const OVER = 0.0001;      // or this far into each other, by rounding
const FACING = -0.99999;  // the cosine between two faces that look at each other (a quarter of a degree)
const STEP_N = 0.02, TOL_N = 0.005, STEP_D = 0.02, TOL_D = 0.004;   // the pigeonholes of planes, and how near an edge of one the next is looked in too

const holeOf = (a, b, c, d) => ((((a + 64) * 128 + b + 64) * 128 + c + 64) * 2 ** 21) + d + 2 ** 20;
/** The holes along one side of the grid a value is in, or nearly in: [first, last]. */
const near = (v, tol, step) => [Math.floor((v - tol) / step), Math.floor((v + tol) / step)];

/**
 * shape: { p: x y z of each point, t: three points for each triangle, anticlockwise seen from
 * outside, cut: 1 for a triangle of a cut face (or none) }, as split.js has a solid; points need
 * not be welded, and are best near the origin. A sheet with two sides counts both.
 */
export function outsideArea({ p, t, cut = null }) {
  const count = t.length / 3, normals = new Float64Array(3 * count), offs = new Float64Array(count), areas = new Float64Array(count);
  let total = 0;
  for (let f = 0; f < count; f++) {
    if (cut?.[f]) continue;
    const a = 3 * t[3 * f], b = 3 * t[3 * f + 1], c = 3 * t[3 * f + 2];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
    if (!(l > 1e-12)) continue;
    normals[3 * f] = nx / l; normals[3 * f + 1] = ny / l; normals[3 * f + 2] = nz / l;
    offs[f] = (nx * p[a] + ny * p[a + 1] + nz * p[a + 2]) / l;
    areas[f] = l / 2;
    total += l / 2;
  }
  const holes = new Map();
  for (let f = 0; f < count; f++) {
    if (!areas[f]) continue;
    const key = holeOf(...[0, 1, 2].map((k) => Math.floor(normals[3 * f + k] / STEP_N)), Math.floor(offs[f] / STEP_D));
    const list = holes.get(key);
    if (list) list.push(f); else holes.set(key, [f]);
  }
  const sorted = new Map();
  let against = 0;
  for (let f = 0; f < count; f++) {
    if (!areas[f]) continue;
    // the faces that look the other way in its plane
    const [a, b, c] = [0, 1, 2].map((k) => near(-normals[3 * f + k], TOL_N, STEP_N)), d = near(-offs[f], TOL_D, STEP_D);
    for (let i = a[0]; i <= a[1]; i++) for (let j = b[0]; j <= b[1]; j++) for (let k = c[0]; k <= c[1]; k++) for (let m = d[0]; m <= d[1]; m++) {
      const key = holeOf(i, j, k, m), list = holes.get(key);
      if (!list) continue;
      if (!sorted.has(key)) sorted.set(key, along(list, p, t, normals));
      against += covered(f, sorted.get(key), p, t, normals, offs);
    }
  }
  const out = total - against;
  return out > 1e-6 * total ? out : total;
}

/** A triangle's reach along an axis. */
const low = (f, axis, p, t) => Math.min(p[3 * t[3 * f] + axis], p[3 * t[3 * f + 1] + axis], p[3 * t[3 * f + 2] + axis]);
const high = (f, axis, p, t) => Math.max(p[3 * t[3 * f] + axis], p[3 * t[3 * f + 1] + axis], p[3 * t[3 * f + 2] + axis]);
/**
 * A hole's triangles by where they begin along `axis`, the one their plane is least square to:
 * { axis, list, from, to: the furthest any of them so far reaches, side: the next such axis, left,
 * right: each one's reach along it }.
 */
function along(list, p, t, normals) {
  const n = [0, 1, 2].map((k) => Math.abs(normals[3 * list[0] + k])), [axis, side] = [0, 1, 2].sort((a, b) => n[a] - n[b]);
  const by = [...list].sort((a, b) => low(a, axis, p, t) - low(b, axis, p, t)), to = new Float64Array(by.length);
  by.forEach((f, i) => { to[i] = Math.max(i ? to[i - 1] : -Infinity, high(f, axis, p, t)); });
  const each = (reach, k) => Float64Array.from(by, (f) => reach(f, k, p, t));
  return { axis, list: by, from: each(low, axis), to, side, left: each(low, side), right: each(high, side) };
}

/** How much of triangle f the triangles of a hole cover, looking at it: m². */
function covered(f, { axis, list, from, to, side, left, right }, p, t, normals, offs) {
  const n = [normals[3 * f], normals[3 * f + 1], normals[3 * f + 2]], mine = corners(f, p, t);
  const begins = low(f, axis, p, t), ends = high(f, axis, p, t), l = low(f, side, p, t), r = high(f, side, p, t);
  let lo = 0, hi = list.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (from[mid] < ends) lo = mid + 1; else hi = mid; }
  let sum = 0;
  for (let i = lo - 1; i >= 0 && to[i] > begins; i--) {
    if (left[i] >= r || right[i] <= l) continue;
    const g = list[i];
    if (n[0] * normals[3 * g] + n[1] * normals[3 * g + 1] + n[2] * normals[3 * g + 2] > FACING) continue;
    const other = corners(g, p, t);
    // in front of it by the gap, or behind by rounding: the other side of a thin plate is further behind
    if (!other.every((q) => { const h = n[0] * q[0] + n[1] * q[1] + n[2] * q[2] - offs[f]; return h < GAP && h > -OVER; })) continue;
    sum += overlap(mine, other, n);
  }
  return sum;
}
const corners = (f, p, t) => [0, 1, 2].map((k) => { const i = 3 * t[3 * f + k]; return [p[i], p[i + 1], p[i + 2]]; });

/** What two triangles in one plane (its normal n) share, m²: one clipped by the other, seen along the axis they are most square to. */
function overlap(a, b, n) {
  const size = n.map(Math.abs), axis = size.indexOf(Math.max(...size)), [u, v] = [[1, 2], [2, 0], [0, 1]][axis];
  const flat = (tri) => { const q = tri.map((x) => [x[u], x[v]]); return twice(q) < 0 ? q.reverse() : q; };
  const by = flat(b);
  let poly = flat(a);
  for (let i = 0; i < 3 && poly.length; i++) {
    const [px, py] = by[i], [qx, qy] = by[(i + 1) % 3], side = (q) => (qx - px) * (q[1] - py) - (qy - py) * (q[0] - px);
    const next = [];
    poly.forEach((q, k) => {
      const r = poly[(k + 1) % poly.length], s = side(q), e = side(r);
      if (s >= 0) next.push(q);
      if ((s > 0 && e < 0) || (s < 0 && e > 0)) { const f = s / (s - e); next.push([q[0] + f * (r[0] - q[0]), q[1] + f * (r[1] - q[1])]); }
    });
    poly = next;
  }
  return poly.length < 3 ? 0 : twice(poly) / 2 / size[axis];
}
/** Twice the area of a polygon in a plane, anticlockwise. */
function twice(q) {
  let s = 0;
  for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; s += (a[0] - q[0][0]) * (b[1] - q[0][1]) - (b[0] - q[0][0]) * (a[1] - q[0][1]); }
  return s;
}
