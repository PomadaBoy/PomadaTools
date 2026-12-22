// A Body: one Element's triangles, ready to be measured against another's (clash.js). It is in
// Scene coordinates, metres, y up, in doubles, with a tree of boxes over its triangles, so a
// question about it looks at a few of them only:
//   crossings(a, b)   where the surfaces of two Bodies go through each other
//   ray(b, o, d)      how far along a line the surface is first met
//   nearest(b, q)     the nearest point of the surface
//   inside(b, q)      whether a point is in it
//   leaves(b, o, d)   how far along a line from a point in it it is left for good
//   furthest(b, box, d)   its corners in a box that lie furthest one way
//   facing(b, q, r)   which ways the surface faces near a point
//   apart(a, b), heightBetween(a, b)   how far two Bodies are from each other
// Pure: testable in Node, and used in the clash check's workers (clashworker.js).

const LEAF = 4;
/** Vertices this near a triangle's plane (metres) are on it: a face on a face does not go through it. */
const ON = 1e-7;
/**
 * A surface whose sides do not add up to nothing, by more than this share of its area, is open: a
 * terrain, a sheet. (A closed one's add up to nothing exactly; a pipe without its two end faces
 * nearly, and it is taken as the solid it stands for.)
 */
const OPEN_SHARE = 0.02;

/**
 * A Body from an Element's meshes: [{ positions, index (or none: triangles in order), matrix
 * (column-major 4×4 into the scene) }]. null when it has no triangles.
 *   T      nine numbers for each triangle, in the tree's order
 *   box    [x0, y0, z0, x1, y1, z1]
 *   solid  whether it has an inside; if so its triangles are anticlockwise seen from outside
 *   volume its volume, m³ (of a solid)
 */
export function makeBody(meshes) {
  let count = 0;
  for (const m of meshes) count += Math.floor((m.index ? m.index.length : m.positions.length / 3) / 3);
  const T = new Float64Array(9 * count);
  let n = 0;
  for (const { positions: P, index, matrix: M } of meshes) {
    const len = Math.floor((index ? index.length : P.length / 3) / 3);
    // a mirrored instance turns its triangles inside out: turn them back
    const flip = M && M[0] * (M[5] * M[10] - M[9] * M[6]) - M[4] * (M[1] * M[10] - M[9] * M[2]) + M[8] * (M[1] * M[6] - M[5] * M[2]) < 0;
    for (let k = 0; k < len; k++) {
      const o = 9 * n;
      for (let c = 0; c < 3; c++) {
        const at = 3 * k + (flip && c ? 3 - c : c), v = 3 * (index ? index[at] : at), x = P[v], y = P[v + 1], z = P[v + 2], w = o + 3 * c;
        if (M) {
          T[w] = M[0] * x + M[4] * y + M[8] * z + M[12];
          T[w + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
          T[w + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
        } else { T[w] = x; T[w + 1] = y; T[w + 2] = z; }
      }
      const ux = T[o + 3] - T[o], uy = T[o + 4] - T[o + 1], uz = T[o + 5] - T[o + 2], vx = T[o + 6] - T[o], vy = T[o + 7] - T[o + 1], vz = T[o + 8] - T[o + 2];
      if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) > 1e-14) n++;   // (else a line: written over)
    }
  }
  return n ? new Body(T.subarray(0, 9 * n), n) : null;
}

class Body {
  constructor(T, n) {
    this.count = n;
    this._tree(T, n);
    this.box = Array.from(this.bounds.subarray(0, 6));
    this._sides();
  }

  /** The tree: bounds has six numbers a node; next: its second child (the first follows it), or -1 - its first triangle; size: a leaf's triangles. */
  _tree(T, n) {
    const lo = new Float64Array(3 * n), hi = new Float64Array(3 * n), order = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      order[i] = i;
      for (let k = 0; k < 3; k++) {
        const a = T[9 * i + k], b = T[9 * i + 3 + k], c = T[9 * i + 6 + k];
        lo[3 * i + k] = Math.min(a, b, c);
        hi[3 * i + k] = Math.max(a, b, c);
      }
    }
    const bounds = new Float64Array(12 * n), next = new Int32Array(2 * n), size = new Uint32Array(2 * n);
    let used = 0;
    const make = (from, to, deep) => {
      const at = used++, o = 6 * at;
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      let a0 = Infinity, b0 = Infinity, c0 = Infinity, a1 = -Infinity, b1 = -Infinity, c1 = -Infinity;
      for (let j = from; j < to; j++) {
        const i = 3 * order[j], lx = lo[i], ly = lo[i + 1], lz = lo[i + 2], hx = hi[i], hy = hi[i + 1], hz = hi[i + 2];
        if (lx < x0) x0 = lx; if (ly < y0) y0 = ly; if (lz < z0) z0 = lz;
        if (hx > x1) x1 = hx; if (hy > y1) y1 = hy; if (hz > z1) z1 = hz;
        const mx = lx + hx, my = ly + hy, mz = lz + hz;
        if (mx < a0) a0 = mx; if (my < b0) b0 = my; if (mz < c0) c0 = mz;
        if (mx > a1) a1 = mx; if (my > b1) b1 = my; if (mz > c1) c1 = mz;
      }
      bounds[o] = x0; bounds[o + 1] = y0; bounds[o + 2] = z0; bounds[o + 3] = x1; bounds[o + 4] = y1; bounds[o + 5] = z1;
      if (to - from <= LEAF) { next[at] = -1 - from; size[at] = to - from; return; }
      const dx = a1 - a0, dy = b1 - b0, dz = c1 - c0, k = dx >= dy && dx >= dz ? 0 : dy >= dz ? 1 : 2;
      const half = [a0 + a1, b0 + b1, c0 + c1][k] / 2;
      let i = from, j = to - 1;
      while (i <= j) {
        const t = 3 * order[i] + k;
        if (lo[t] + hi[t] < half) i++;
        else { const s = order[i]; order[i] = order[j]; order[j--] = s; }
      }
      if (i === from || i === to || deep > 40) {   // all at one place, or far from even: half and half
        order.subarray(from, to).sort((p, q) => lo[3 * p + k] + hi[3 * p + k] - lo[3 * q + k] - hi[3 * q + k]);
        i = (from + to) >> 1;
      }
      make(from, i, deep + 1);
      next[at] = used;
      make(i, to, deep + 1);
    };
    make(0, n, 0);
    const sorted = new Float64Array(9 * n);
    for (let i = 0; i < n; i++) sorted.set(T.subarray(9 * order[i], 9 * order[i] + 9), 9 * i);
    this.T = sorted;
    this.bounds = bounds.slice(0, 6 * used);
    this.next = next.slice(0, used);
    this.size = size.slice(0, used);
  }

  /** Each triangle's normal N (unit) and area; whether there is an inside, and which way out is. */
  _sides() {
    const { T, count: n } = this, N = new Float64Array(3 * n), area = new Float64Array(n), [cx, cy, cz] = T;
    let sx = 0, sy = 0, sz = 0, all = 0, vol = 0;
    for (let i = 0; i < n; i++) {
      const o = 9 * i;
      const ux = T[o + 3] - T[o], uy = T[o + 4] - T[o + 1], uz = T[o + 5] - T[o + 2], vx = T[o + 6] - T[o], vy = T[o + 7] - T[o + 1], vz = T[o + 8] - T[o + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z);
      N[3 * i] = x / l; N[3 * i + 1] = y / l; N[3 * i + 2] = z / l;
      area[i] = l / 2;
      sx += x / 2; sy += y / 2; sz += z / 2; all += l / 2;
      vol += (x * (T[o] - cx) + y * (T[o + 1] - cy) + z * (T[o + 2] - cz)) / 6;
    }
    this.N = N;
    this.area = area;
    this.solid = Math.hypot(sx, sy, sz) <= OPEN_SHARE * all && Math.abs(vol) > 1e-9;
    this.volume = this.solid ? Math.abs(vol) : 0;
    this._pieces = null;
    if (this.solid && vol < 0) {   // drawn inside out
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < 3; k++) { const a = 9 * i + 3 + k, b = a + 3, s = T[a]; T[a] = T[b]; T[b] = s; N[3 * i + k] = -N[3 * i + k]; }
      }
    }
  }

  /**
   * The pieces its surface is in, joined by their corners (a set of bars, a bolt of an assembly):
   * { of: each triangle's piece, big: each one's biggest triangle }.
   */
  get pieces() {
    if (this._pieces) return this._pieces;
    const { T, count: n } = this, up = new Int32Array(n), at = new Map();
    const root = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
    for (let i = 0; i < n; i++) up[i] = i;
    for (let i = 0; i < n; i++) {
      for (let o = 9 * i; o < 9 * i + 9; o += 3) {
        const key = `${Math.round(T[o] * 1e5)},${Math.round(T[o + 1] * 1e5)},${Math.round(T[o + 2] * 1e5)}`, was = at.get(key);
        if (was === undefined) at.set(key, i); else up[root(i)] = root(was);
      }
    }
    const of = new Int32Array(n), ids = new Map(), big = [];
    for (let i = 0; i < n; i++) {
      const r = root(i);
      let id = ids.get(r);
      if (id === undefined) { id = big.length; ids.set(r, id); big.push(i); }
      of[i] = id;
      if (this.area[i] > this.area[big[id]]) big[id] = i;
    }
    return (this._pieces = { of, big });
  }
}

// ---------- a line, a point ----------
const stack = new Int32Array(256);
/** The triangle the last ray() or nearest() found, and nearest()'s point. */
export const found = { tri: -1, x: 0, y: 0, z: 0 };

/** Whether a line from o (1 / its direction: i) comes through node `at`'s box between t0 and t1. */
function through(B, at, ox, oy, oz, ix, iy, iz, t0, t1) {
  const o = 6 * at;
  let p = (B[o] - ox) * ix, q = (B[o + 3] - ox) * ix;
  if (p > q) { const s = p; p = q; q = s; }
  if (p > t0) t0 = p; if (q < t1) t1 = q;
  p = (B[o + 1] - oy) * iy; q = (B[o + 4] - oy) * iy;
  if (p > q) { const s = p; p = q; q = s; }
  if (p > t0) t0 = p; if (q < t1) t1 = q;
  p = (B[o + 2] - oz) * iz; q = (B[o + 5] - oz) * iz;
  if (p > q) { const s = p; p = q; q = s; }
  if (p > t0) t0 = p; if (q < t1) t1 = q;
  return t0 <= t1 + 1e-9;
}
let turned = 0;   // what meets() found: > 0 where the line goes in, < 0 where it comes out
/** Where a line meets the triangle at T[w] (Möller-Trumbore), or -1. edge: how far past its edges still counts, as a share of it. */
function meets(T, w, ox, oy, oz, dx, dy, dz, edge = 0) {
  const ax = T[w], ay = T[w + 1], az = T[w + 2];
  const e1x = T[w + 3] - ax, e1y = T[w + 4] - ay, e1z = T[w + 5] - az, e2x = T[w + 6] - ax, e2y = T[w + 7] - ay, e2z = T[w + 8] - az;
  const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
  if (det > -1e-15 && det < 1e-15) return -1;
  const inv = 1 / det, sx = ox - ax, sy = oy - ay, sz = oz - az, u = (sx * px + sy * py + sz * pz) * inv;
  if (u < -edge || u > 1 + edge) return -1;
  const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < -edge || u + v > 1 + edge) return -1;
  turned = det;
  return (e2x * qx + e2y * qy + e2z * qz) * inv;
}
const over = (d) => (d ? 1 / d : 1e30);
/** A line right along the edge of two triangles meets one of them, not neither, whatever the rounding. */
const EDGE = 1e-9;

/** How far along direction d from o the surface is first met, further than `from` and nearer than `most`; Infinity: not. found.tri: the triangle. */
export function ray(b, ox, oy, oz, dx, dy, dz, from = 1e-6, most = Infinity) {
  const { bounds: B, next, size, T } = b, ix = over(dx), iy = over(dy), iz = over(dz);
  let best = most, tri = -1, top = 0;
  stack[top++] = 0;
  while (top) {
    const at = stack[--top];
    if (!through(B, at, ox, oy, oz, ix, iy, iz, from, best)) continue;
    if (next[at] > 0) { stack[top++] = next[at]; stack[top++] = at + 1; continue; }
    for (let i = -1 - next[at], end = i + size[at]; i < end; i++) {
      const t = meets(T, 9 * i, ox, oy, oz, dx, dy, dz, EDGE);
      if (t > from && t < best) { best = t; tri = i; }
    }
  }
  found.tri = tri;
  return tri < 0 ? Infinity : best;
}

const hits = [];
/** How far along d from a point in a solid it is left for good: sides inside it, where bodies of one Element overlap, are passed. found.tri: the triangle. */
export function leaves(b, ox, oy, oz, dx, dy, dz) {
  const { bounds: B, next, size, T } = b, ix = over(dx), iy = over(dy), iz = over(dz);
  let top = 0, deep = 0;
  hits.length = 0;
  stack[top++] = 0;
  while (top) {
    const at = stack[--top];
    if (!through(B, at, ox, oy, oz, ix, iy, iz, 0, Infinity)) continue;
    if (next[at] > 0) { stack[top++] = next[at]; stack[top++] = at + 1; continue; }
    for (let i = -1 - next[at], end = i + size[at]; i < end; i++) {
      const t = meets(T, 9 * i, ox, oy, oz, dx, dy, dz, EDGE);
      if (t > 0) { hits.push([t, turned > 0 ? 1 : -1, i]); deep -= turned > 0 ? 1 : -1; }
    }
  }
  hits.sort((p, q) => p[0] - q[0]);
  for (const [t, by, i] of hits) { deep += by; if (deep <= 0) { found.tri = i; return t; } }
  found.tri = -1;
  return Infinity;
}

// directions along no edge or face a building has
const WAYS = [[0.5377, 0.6821, 0.4956], [-0.7213, 0.3391, 0.6039], [0.2917, -0.7643, -0.5752]];
/** Whether a point is in a solid: it is left once more than it is entered. Two of three directions decide. */
export function inside(b, x, y, z) {
  const { box: c, bounds: B, next, size, T } = b;
  if (!b.solid || x < c[0] || y < c[1] || z < c[2] || x > c[3] || y > c[4] || z > c[5]) return false;
  let yes = 0;
  for (let k = 0; k < 3; k++) {
    const [dx, dy, dz] = WAYS[k], ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    let n = 0, top = 0;
    stack[top++] = 0;
    while (top) {
      const at = stack[--top];
      if (!through(B, at, x, y, z, ix, iy, iz, 0, Infinity)) continue;
      if (next[at] > 0) { stack[top++] = next[at]; stack[top++] = at + 1; continue; }
      for (let i = -1 - next[at], end = i + size[at]; i < end; i++) if (meets(T, 9 * i, x, y, z, dx, dy, dz) > 0) n += turned < 0 ? 1 : -1;
    }
    if (n > 0) yes++;
    if (yes === 2 || k - yes === 1) break;
  }
  return yes === 2;
}

/** How far the surface is from a point, when nearer than `most`; else Infinity. found: the point of it. */
export function nearest(b, x, y, z, most = Infinity) {
  const { bounds: B, next, size, T } = b;
  let best = most * most, tri = -1, top = 0;
  const away = (at) => {
    const o = 6 * at;
    const dx = x < B[o] ? B[o] - x : x > B[o + 3] ? x - B[o + 3] : 0, dy = y < B[o + 1] ? B[o + 1] - y : y > B[o + 4] ? y - B[o + 4] : 0, dz = z < B[o + 2] ? B[o + 2] - z : z > B[o + 5] ? z - B[o + 5] : 0;
    return dx * dx + dy * dy + dz * dz;
  };
  stack[top++] = 0;
  while (top) {
    const at = stack[--top];
    if (away(at) >= best) continue;
    if (next[at] > 0) {
      const p = at + 1, q = next[at];
      if (away(p) < away(q)) { stack[top++] = q; stack[top++] = p; } else { stack[top++] = p; stack[top++] = q; }
      continue;
    }
    for (let i = -1 - next[at], end = i + size[at]; i < end; i++) {
      onTriangle(T, 9 * i, x, y, z);
      const d = (P[0] - x) ** 2 + (P[1] - y) ** 2 + (P[2] - z) ** 2;
      if (d < best) { best = d; tri = i; found.x = P[0]; found.y = P[1]; found.z = P[2]; }
    }
  }
  found.tri = tri;
  return tri < 0 ? Infinity : Math.sqrt(best);
}

const P = new Float64Array(3);
/** The point of a triangle nearest to a point, into P (Ericson, Real-Time Collision Detection, 5.1.5). */
function onTriangle(T, w, x, y, z) {
  const ax = T[w], ay = T[w + 1], az = T[w + 2], bx = T[w + 3], by = T[w + 4], bz = T[w + 5], cx = T[w + 6], cy = T[w + 7], cz = T[w + 8];
  const abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = x - ax, apy = y - ay, apz = z - az, d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) { P[0] = ax; P[1] = ay; P[2] = az; return; }
  const bpx = x - bx, bpy = y - by, bpz = z - bz, d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) { P[0] = bx; P[1] = by; P[2] = bz; return; }
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); P[0] = ax + v * abx; P[1] = ay + v * aby; P[2] = az + v * abz; return; }
  const cpx = x - cx, cpy = y - cy, cpz = z - cz, d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) { P[0] = cx; P[1] = cy; P[2] = cz; return; }
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const v = d2 / (d2 - d6); P[0] = ax + v * acx; P[1] = ay + v * acy; P[2] = az + v * acz; return; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const v = (d4 - d3) / (d4 - d3 + (d5 - d6)); P[0] = bx + v * (cx - bx); P[1] = by + v * (cy - by); P[2] = bz + v * (cz - bz); return; }
  const k = 1 / (va + vb + vc), v = vb * k, u = vc * k;
  P[0] = ax + abx * v + acx * u; P[1] = ay + aby * v + acy * u; P[2] = az + abz * v + acz * u;
}

/** The ways the surface faces within r of a point: its normals there, each once: [[x, y, z], ...], at most `most`. */
export function facing(b, x, y, z, r, most) {
  const { bounds: B, next, size, T, N } = b, out = [], rr = r * r;
  let top = 0;
  stack[top++] = 0;
  while (top && out.length < most) {
    const at = stack[--top], o = 6 * at;
    if (x < B[o] - r || y < B[o + 1] - r || z < B[o + 2] - r || x > B[o + 3] + r || y > B[o + 4] + r || z > B[o + 5] + r) continue;
    if (next[at] > 0) { stack[top++] = next[at]; stack[top++] = at + 1; continue; }
    for (let i = -1 - next[at], end = i + size[at]; i < end && out.length < most; i++) {
      const nx = N[3 * i], ny = N[3 * i + 1], nz = N[3 * i + 2];
      if (out.some((n) => n[0] * nx + n[1] * ny + n[2] * nz > 0.9999)) continue;
      onTriangle(T, 9 * i, x, y, z);
      if ((P[0] - x) ** 2 + (P[1] - y) ** 2 + (P[2] - z) ** 2 < rr) out.push([nx, ny, nz]);
    }
  }
  return out;
}

/** How far a Body lies along d: [the least, the most]. */
export function extent({ T }, dx, dy, dz) {
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < T.length; k += 3) { const s = T[k] * dx + T[k + 1] * dy + T[k + 2] * dz; if (s < lo) lo = s; if (s > hi) hi = s; }
  return [lo, hi];
}

/**
 * The corners of a Body's triangles in a box that lie furthest along d, at most `most` of them,
 * the furthest first: [[x, y, z], ...].
 */
export function furthest(b, box, dx, dy, dz, most) {
  const { bounds: B, next, size, T } = b, out = [];
  let top = 0;
  stack[top++] = 0;
  while (top) {
    const at = stack[--top], o = 6 * at;
    if (B[o] > box[3] || B[o + 1] > box[4] || B[o + 2] > box[5] || B[o + 3] < box[0] || B[o + 4] < box[1] || B[o + 5] < box[2]) continue;
    if (out.length === most && Math.max(B[o] * dx, B[o + 3] * dx) + Math.max(B[o + 1] * dy, B[o + 4] * dy) + Math.max(B[o + 2] * dz, B[o + 5] * dz) <= out[most - 1].s) continue;
    if (next[at] > 0) { stack[top++] = next[at]; stack[top++] = at + 1; continue; }
    for (let w = 9 * (-1 - next[at]), end = w + 9 * size[at]; w < end; w += 3) {
      const x = T[w], y = T[w + 1], z = T[w + 2];
      if (x < box[0] || y < box[1] || z < box[2] || x > box[3] || y > box[4] || z > box[5]) continue;
      const s = x * dx + y * dy + z * dz;
      if (out.length === most && s <= out[most - 1].s) continue;
      if (out.some((p) => Math.abs(p.s - s) < 1e-6 && Math.abs(p.x - x) + Math.abs(p.y - y) + Math.abs(p.z - z) < 1e-5)) continue;   // the same corner of the next triangle
      out.push({ s, x, y, z });
      out.sort((p, q) => q.s - p.s);
      out.length = Math.min(out.length, most);
    }
  }
  return out.map((p) => [p.x, p.y, p.z]);
}

// ---------- two Bodies ----------
/**
 * Pairs of triangles of a and b whose boxes come within `reach` (a number, or a function that
 * says how near they still have to be: it may shrink on the way). take(i, j): one pair; true ends it.
 * flat: only side by side in plan (x and z) counts, whatever the height between them.
 */
export function pairs(a, b, reach, take, { flat = false } = {}) {
  const A = a.bounds, B = b.bounds, now = typeof reach === 'function' ? reach : () => reach;
  const gap = (i, j) => {
    const p = 6 * i, q = 6 * j;
    let d = 0;
    for (let k = 0; k < 3; k++) {
      const e = Math.max(B[q + k] - A[p + 3 + k], A[p + k] - B[q + 3 + k]);
      if (flat) { if (k === 1) d += e > 0 ? e : 0; else if (e > 0) return Infinity; } else if (e > 0) d = Math.hypot(d, e);
    }
    return d;
  };
  const todo = [0, 0, gap(0, 0)];
  while (todo.length) {
    const d = todo.pop(), j = todo.pop(), i = todo.pop();
    if (d > now()) continue;
    const ni = a.next[i], nj = b.next[j];
    if (ni <= 0 && nj <= 0) {
      for (let s = -1 - ni, se = s + a.size[i]; s < se; s++) for (let t = -1 - nj, te = t + b.size[j]; t < te; t++) if (take(s, t)) return;
      continue;
    }
    // the bigger box is opened, its nearer half looked at first
    const open = nj <= 0 || (ni > 0 && girth(A, 6 * i) >= girth(B, 6 * j));
    const [i1, j1, i2, j2] = open ? [i + 1, j, ni, j] : [i, j + 1, i, nj], d1 = gap(i1, j1), d2 = gap(i2, j2);
    if (d1 < d2) todo.push(i2, j2, d2, i1, j1, d1); else todo.push(i1, j1, d1, i2, j2, d2);
  }
}

const near3 = new Float64Array(6);
/**
 * Where triangle i of a goes through triangle j of b, b moved by s: the ends of that line into
 * `out` (six numbers), true; false when they do not, or only touch.
 */
export function crossing(a, i, b, j, out, sx = 0, sy = 0, sz = 0) {
  const A = a.T, B = b.T, p = 9 * i, q = 9 * j, N = a.N, M = b.N;
  const mx = M[3 * j], my = M[3 * j + 1], mz = M[3 * j + 2], nx = N[3 * i], ny = N[3 * i + 1], nz = N[3 * i + 2];
  // the ends of A's cut by b's plane, then of B's by a's
  if (!cutBy(A, p, mx, my, mz, B[q] + sx, B[q + 1] + sy, B[q + 2] + sz)) return false;
  const x1 = near3[0], y1 = near3[1], z1 = near3[2], x2 = near3[3], y2 = near3[4], z2 = near3[5];
  if (!cutBy(B, q, nx, ny, nz, A[p] - sx, A[p + 1] - sy, A[p + 2] - sz)) return false;
  near3[0] += sx; near3[1] += sy; near3[2] += sz; near3[3] += sx; near3[4] += sy; near3[5] += sz;
  const dx = ny * mz - nz * my, dy = nz * mx - nx * mz, dz = nx * my - ny * mx;
  const s = (k) => near3[k] * dx + near3[k + 1] * dy + near3[k + 2] * dz;
  let p1 = x1 * dx + y1 * dy + z1 * dz, p2 = x2 * dx + y2 * dy + z2 * dz, q1 = s(0), q2 = s(3);
  const pf = p1 > p2, qf = q1 > q2;
  if (pf) { const k = p1; p1 = p2; p2 = k; }
  if (qf) { const k = q1; q1 = q2; q2 = k; }
  if (Math.min(p2, q2) - Math.max(p1, q1) <= 1e-9 * Math.hypot(dx, dy, dz)) return false;
  const from = (own, first) => { if (own) { out[0] = first ? x1 : x2; out[1] = first ? y1 : y2; out[2] = first ? z1 : z2; } else { const k = first ? 0 : 3; out[0] = near3[k]; out[1] = near3[k + 1]; out[2] = near3[k + 2]; } };
  if (p2 < q2) from(true, pf); else from(false, qf);
  out[3] = out[0]; out[4] = out[1]; out[5] = out[2];
  if (p1 > q1) from(true, !pf); else from(false, !qf);
  return true;
}
/** Where the plane through o square to n cuts a triangle: both ends into near3; false when it does not go through it. */
function cutBy(T, w, nx, ny, nz, ox, oy, oz) {
  let n = 0, up = false, down = false;
  const d0 = (T[w] - ox) * nx + (T[w + 1] - oy) * ny + (T[w + 2] - oz) * nz;
  const d1 = (T[w + 3] - ox) * nx + (T[w + 4] - oy) * ny + (T[w + 5] - oz) * nz;
  const d2 = (T[w + 6] - ox) * nx + (T[w + 7] - oy) * ny + (T[w + 8] - oz) * nz;
  if (d0 > ON || d1 > ON || d2 > ON) up = true;
  if (d0 < -ON || d1 < -ON || d2 < -ON) down = true;
  if (!up || !down) return false;
  for (let k = 0; k < 3; k++) {
    const a = k === 0 ? d0 : k === 1 ? d1 : d2, b = k === 0 ? d1 : k === 1 ? d2 : d0, p = w + 3 * k, q = w + 3 * ((k + 1) % 3);
    if (n < 2 && a >= -ON && a <= ON) { near3[3 * n] = T[p]; near3[3 * n + 1] = T[p + 1]; near3[3 * n + 2] = T[p + 2]; n++; }
    if (n < 2 && ((a > ON && b < -ON) || (a < -ON && b > ON))) {
      const f = a / (a - b);
      near3[3 * n] = T[p] + f * (T[q] - T[p]); near3[3 * n + 1] = T[p + 1] + f * (T[q + 1] - T[p + 1]); near3[3 * n + 2] = T[p + 2] + f * (T[q + 2] - T[p + 2]);
      n++;
    }
  }
  return n === 2;
}

/**
 * Two faces on each other, or a corner on a face, neither cross nor stay apart. So crossings()
 * looks at b moved by this much (metres, along no line a building has): what is in both by more
 * than that shows, and what only touches gives lines that lead nowhere.
 */
export const SHIFT = [0.000113, 0.000071, -0.000097];
/** No side of either is met nearer than this from a point of crossings(): it is the one the point is on. */
export const PAST = 0.0004;

/**
 * Where two Bodies' surfaces go through each other, b moved by SHIFT; at most `most` lines (they
 * come place by place, so evenly taken ones are spread over it all): { n, tri: two numbers a
 * line, the triangles, a's first; at: six numbers a line, its ends }.
 */
export function crossings(a, b, most) {
  const A = a.bounds, B = b.bounds, [sx, sy, sz] = SHIFT, tri = [], at = [], line = new Float64Array(6), todo = [0, 0];
  while (todo.length) {
    const j = todo.pop(), i = todo.pop(), p = 6 * i, q = 6 * j;
    if (A[p] > B[q + 3] + sx || A[p + 3] < B[q] + sx || A[p + 1] > B[q + 4] + sy || A[p + 4] < B[q + 1] + sy || A[p + 2] > B[q + 5] + sz || A[p + 5] < B[q + 2] + sz) continue;
    const ni = a.next[i], nj = b.next[j];
    if (ni <= 0 && nj <= 0) {
      for (let s = -1 - ni, se = s + a.size[i]; s < se; s++) {
        if (!comesIn(a.T, 9 * s, B, q, sx, sy, sz)) continue;
        for (let t = -1 - nj, te = t + b.size[j]; t < te; t++) {
          if (!comesIn(b.T, 9 * t, A, p, -sx, -sy, -sz) || !crossing(a, s, b, t, line, sx, sy, sz)) continue;
          tri.push(s, t);
          at.push(line[0], line[1], line[2], line[3], line[4], line[5]);
          if (tri.length >= 2 * most) return { n: tri.length / 2, tri, at };
        }
      }
    } else if (nj <= 0 || (ni > 0 && girth(A, p) >= girth(B, q))) todo.push(ni, j, i + 1, j);
    else todo.push(i, nj, i, j + 1);
  }
  return { n: tri.length / 2, tri, at };
}
/** Whether a triangle's box meets the box at B[q], moved by s. */
function comesIn(T, w, B, q, sx, sy, sz) {
  const x0 = B[q] + sx, x1 = B[q + 3] + sx, y0 = B[q + 1] + sy, y1 = B[q + 4] + sy, z0 = B[q + 2] + sz, z1 = B[q + 5] + sz;
  if ((T[w] < x0 && T[w + 3] < x0 && T[w + 6] < x0) || (T[w] > x1 && T[w + 3] > x1 && T[w + 6] > x1)) return false;
  if ((T[w + 1] < y0 && T[w + 4] < y0 && T[w + 7] < y0) || (T[w + 1] > y1 && T[w + 4] > y1 && T[w + 7] > y1)) return false;
  return !((T[w + 2] < z0 && T[w + 5] < z0 && T[w + 8] < z0) || (T[w + 2] > z1 && T[w + 5] > z1 && T[w + 8] > z1));
}
const girth = (X, o) => X[o + 3] - X[o] + X[o + 4] - X[o + 1] + X[o + 5] - X[o + 2];

// ---------- how far apart ----------
const S = new Float64Array(6);
/** The nearest points of lines p1-q1 and p2-q2, into S; returns their distance squared (Ericson 5.1.9). */
function lines(T, p1, q1, U, p2, q2) {
  const d1x = T[q1] - T[p1], d1y = T[q1 + 1] - T[p1 + 1], d1z = T[q1 + 2] - T[p1 + 2], d2x = U[q2] - U[p2], d2y = U[q2 + 1] - U[p2 + 1], d2z = U[q2 + 2] - U[p2 + 2];
  const rx = T[p1] - U[p2], ry = T[p1 + 1] - U[p2 + 1], rz = T[p1 + 2] - U[p2 + 2];
  const a = d1x * d1x + d1y * d1y + d1z * d1z, e = d2x * d2x + d2y * d2y + d2z * d2z, f = d2x * rx + d2y * ry + d2z * rz, c = d1x * rx + d1y * ry + d1z * rz, b = d1x * d2x + d1y * d2y + d1z * d2z;
  const den = a * e - b * b, lim = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  let s = den > 1e-12 * a * e ? lim((b * f - c * e) / den) : 0, t = (b * s + f) / e;
  if (t < 0) { t = 0; s = lim(-c / a); } else if (t > 1) { t = 1; s = lim((b - c) / a); }
  S[0] = T[p1] + s * d1x; S[1] = T[p1 + 1] + s * d1y; S[2] = T[p1 + 2] + s * d1z;
  S[3] = U[p2] + t * d2x; S[4] = U[p2 + 1] + t * d2y; S[5] = U[p2 + 2] + t * d2z;
  return (S[0] - S[3]) ** 2 + (S[1] - S[4]) ** 2 + (S[2] - S[5]) ** 2;
}

/**
 * How far apart two Bodies are, when nearer than `most`: { d, a: the point of the first, b: of
 * the second }, each [x, y, z]; d is 0 where they go through each other or touch. null: further apart.
 */
export function apart(a, b, most) {
  let best = most * most, at = null;
  const line = new Float64Array(6);
  pairs(a, b, () => (at?.d === 0 ? -1 : Math.sqrt(best)), (i, j) => {
    if (crossing(a, i, b, j, line)) {
      const m = [0, 1, 2].map((k) => (line[k] + line[3 + k]) / 2);
      at = { d: 0, a: m, b: m };
      best = 0;
      return true;
    }
    const p = 9 * i, q = 9 * j;
    let d;
    for (let k = 0; k < 9; k++) {
      d = lines(a.T, p + 3 * (k % 3), p + 3 * ((k + 1) % 3), b.T, q + 3 * ((k / 3) | 0), q + 3 * ((((k / 3) | 0) + 1) % 3));
      if (d < best) { best = d; at = { d: Math.sqrt(d), a: [S[0], S[1], S[2]], b: [S[3], S[4], S[5]] }; }
    }
    for (let k = 0; k < 3; k++) {
      const v = p + 3 * k, w = q + 3 * k;
      onTriangle(b.T, q, a.T[v], a.T[v + 1], a.T[v + 2]);
      d = (P[0] - a.T[v]) ** 2 + (P[1] - a.T[v + 1]) ** 2 + (P[2] - a.T[v + 2]) ** 2;
      if (d < best) { best = d; at = { d: Math.sqrt(d), a: [a.T[v], a.T[v + 1], a.T[v + 2]], b: [P[0], P[1], P[2]] }; }
      onTriangle(a.T, p, b.T[w], b.T[w + 1], b.T[w + 2]);
      d = (P[0] - b.T[w]) ** 2 + (P[1] - b.T[w + 1]) ** 2 + (P[2] - b.T[w + 2]) ** 2;
      if (d < best) { best = d; at = { d: Math.sqrt(d), a: [P[0], P[1], P[2]], b: [b.T[w], b.T[w + 1], b.T[w + 2]] }; }
    }
    return false;
  });
  return at;
}

/**
 * The least height between two Bodies where one is over the other in plan, when less than `most`:
 * { d, a, b } as apart(), the two points one straight above the other. null: more, or nowhere over
 * each other. For two that do not go through each other (clash.js looks at that first). Upright
 * faces have no plan: their bodies' other faces tell.
 */
export function heightBetween(a, b, most) {
  let best = most, at = null;
  pairs(a, b, () => best, (i, j) => {
    const na = a.N[3 * i + 1], nb = b.N[3 * j + 1];
    if (Math.abs(na) < 1e-3 || Math.abs(nb) < 1e-3) return false;
    // a's triangle in plan, cut to b's: the height between two flat faces is least at a corner of that
    const A = a.T, B = b.T, p = 9 * i, q = 9 * j;
    let ring = [0, 3, 6].map((k) => [A[p + k], A[p + k + 2]]);
    const side = Math.sign((B[q + 3] - B[q]) * (B[q + 8] - B[q + 2]) - (B[q + 5] - B[q + 2]) * (B[q + 6] - B[q]));
    for (let k = 0; k < 3 && ring.length; k++) {
      const u = q + 3 * k, v = q + 3 * ((k + 1) % 3), ex = B[v] - B[u], ez = B[v + 2] - B[u + 2], l = side / Math.hypot(ex, ez);
      const into = (c) => l * (ex * (c[1] - B[u + 2]) - ez * (c[0] - B[u]));
      const cut = [];
      ring.forEach((c, m) => {
        const d = ring[(m + 1) % ring.length], s = into(c), t = into(d);
        if (s >= 0) cut.push(c);
        if ((s > 0 && t < 0) || (s < 0 && t > 0)) cut.push([c[0] + (s / (s - t)) * (d[0] - c[0]), c[1] + (s / (s - t)) * (d[1] - c[1])]);
      });
      ring = cut;
    }
    if (ring.length < 3) return false;
    // side by side only: their edges on one line
    let size = 0;
    ring.forEach((c, m) => { const d = ring[(m + 1) % ring.length]; size += c[0] * d[1] - d[0] * c[1]; });
    if (Math.abs(size) < 1e-8) return false;
    const y = (X, w, N, k, c) => X[w + 1] - ((c[0] - X[w]) * N[3 * k] + (c[1] - X[w + 2]) * N[3 * k + 2]) / N[3 * k + 1];
    let least = Infinity, where = null;
    for (const c of ring) {
      const ya = y(A, p, a.N, i, c), yb = y(B, q, b.N, j, c), d = ya - yb;
      if (Math.abs(d) < least) { least = Math.abs(d); where = [[c[0], ya, c[1]], [c[0], yb, c[1]]]; }
    }
    if (least < best) { best = least; at = { d: least, a: where[0], b: where[1] }; }
    return least === 0;
  }, { flat: true });
  return at;
}
