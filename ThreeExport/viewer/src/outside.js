// The outside of an Element's shape, m² (CONTEXT.md, Surface): all of its faces, but not those with
// which its own solids lie against each other (the segments of a deck, the layers of a wall), nor
// a Part's cut faces: so the Parts' surfaces add up to their Element's. Pure: testable in Node.
//
// It is asked for every Element of a model at once (a Zone round it, a Surface column), so it makes
// no arrays or objects for each triangle: what it needs is in typed arrays, kept from shape to shape.

const GAP = 0.001;        // m: two of its solids less than this apart lie against each other
const OVER = 0.0001;      // or this far into each other, by rounding
const FACING = -0.99999;  // the cosine between two faces that look at each other (a quarter of a degree)
const STEP_N = 0.02, TOL_N = 0.005, STEP_D = 0.02, TOL_D = 0.004;   // the pigeonholes of planes, and how near an edge of one the next is looked in too
const SLACK = 2 * GAP;    // two triangles that share something have their boxes within this of each other
const FEW = 12;           // so few triangles in a hole are looked at one by one, more by where they begin
const KEPT = 2 ** 17;     // room for more triangles than this is not kept for the next shape

// ---------- the arrays, made larger for a shape with more triangles than any before ----------
let room = 0;                // triangles there is room for (and as many holes)
let normals, offs;           // of each triangle: its normal, x y z, and its plane's distance from the origin
let lows, highs;             // its reach along x, y and z
let next;                    // the next triangle in its hole, -1 for none
let first, sizes, cells;     // of each hole: its first triangle, how many it has, its place in the grid (four numbers)
let least, most;             // the smallest and the largest nx, ny, nz and distance of its triangles
let boxLow, boxHigh;         // the box round them
let begins, along;           // where its sorted list begins in `order` (-1: not sorted yet), and the axis it is sorted along
let order, reach, used;      // the sorted lists one after another, the furthest any triangle of a list so far reaches, how much is used
let table;                   // a place in the grid -> hole + 1 (0: none), open addressing

function makeRoom(count) {
  if (count <= room) return;
  room = Math.max(1024, 2 ** Math.ceil(Math.log2(count)));
  const real = (n) => new Float64Array(n * room), whole = (n) => new Int32Array(n * room);
  normals = real(3); offs = real(1); lows = real(3); highs = real(3);
  least = real(4); most = real(4); boxLow = real(3); boxHigh = real(3); reach = real(1);
  next = whole(1); first = whole(1); sizes = whole(1); cells = whole(4); begins = whole(1); along = whole(1); order = whole(1);
  table = whole(4);
}
function dropRoom() {
  room = 0;
  normals = offs = lows = highs = least = most = boxLow = boxHigh = reach = next = first = sizes = cells = begins = along = order = table = null;
}

/** Where a place in the grid is in the table, or would go. */
function slot(a, b, c, d, mask) {
  let x = Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791) ^ Math.imul(d, 1540483477);
  x = Math.imul(x ^ (x >>> 15), 2246822519);
  for (let i = (x ^ (x >>> 13)) & mask; ; i = (i + 1) & mask) {
    const at = 4 * (table[i] - 1);
    if (at < 0 || (cells[at] === a && cells[at + 1] === b && cells[at + 2] === c && cells[at + 3] === d)) return i;
  }
}

/**
 * shape: { p: x y z of each point, t: three points for each triangle, anticlockwise seen from
 * outside, cut: 1 for a triangle of a cut face (or none) }, as split.js has a solid; points need
 * not be welded, and are best near the origin. A sheet with two sides counts both.
 */
export function outsideArea({ p, t, cut = null }) {
  const count = Math.floor(t.length / 3);
  if (!count) return 0;
  makeRoom(count);
  const mask = 2 ** Math.ceil(Math.log2(2 * count + 2)) - 1;   // (at least half of the table stays empty)
  table.fill(0, 0, mask + 1);
  used = 0;
  let total = 0, holes = 0;
  for (let f = 0; f < count; f++) {
    if (cut?.[f]) continue;
    const a = 3 * t[3 * f], b = 3 * t[3 * f + 1], c = 3 * t[3 * f + 2], f3 = 3 * f;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!(l > 1e-12)) continue;
    total += l / 2;
    normals[f3] = nx / l; normals[f3 + 1] = ny / l; normals[f3 + 2] = nz / l;
    offs[f] = (nx * p[a] + ny * p[a + 1] + nz * p[a + 2]) / l;
    for (let k = 0; k < 3; k++) { lows[f3 + k] = Math.min(p[a + k], p[b + k], p[c + k]); highs[f3 + k] = Math.max(p[a + k], p[b + k], p[c + k]); }
    // into its hole
    const ca = Math.floor(normals[f3] / STEP_N), cb = Math.floor(normals[f3 + 1] / STEP_N), cc = Math.floor(normals[f3 + 2] / STEP_N), cd = Math.floor(offs[f] / STEP_D);
    const at = slot(ca, cb, cc, cd, mask);
    let h = table[at] - 1;
    if (h < 0) {
      h = holes++;
      table[at] = h + 1;
      cells[4 * h] = ca; cells[4 * h + 1] = cb; cells[4 * h + 2] = cc; cells[4 * h + 3] = cd;
      first[h] = begins[h] = -1;
      sizes[h] = 0;
      for (let k = 0; k < 4; k++) { least[4 * h + k] = Infinity; most[4 * h + k] = -Infinity; }
      for (let k = 0; k < 3; k++) { boxLow[3 * h + k] = Infinity; boxHigh[3 * h + k] = -Infinity; }
    }
    for (let k = 0; k < 4; k++) {
      const v = k < 3 ? normals[f3 + k] : offs[f];
      if (v < least[4 * h + k]) least[4 * h + k] = v;
      if (v > most[4 * h + k]) most[4 * h + k] = v;
    }
    for (let k = 0; k < 3; k++) {
      if (lows[f3 + k] < boxLow[3 * h + k]) boxLow[3 * h + k] = lows[f3 + k];
      if (highs[f3 + k] > boxHigh[3 * h + k]) boxHigh[3 * h + k] = highs[f3 + k];
    }
    next[f] = first[h];
    first[h] = f;
    sizes[h]++;
  }
  let against = 0;
  for (let h = 0; h < holes; h++) {
    // the holes with faces that look the other way in the plane of one of its own
    const h4 = 4 * h, a1 = lastHole(least[h4], TOL_N, STEP_N), b1 = lastHole(least[h4 + 1], TOL_N, STEP_N), c1 = lastHole(least[h4 + 2], TOL_N, STEP_N), d1 = lastHole(least[h4 + 3], TOL_D, STEP_D);
    for (let a = firstHole(most[h4], TOL_N, STEP_N); a <= a1; a++) for (let b = firstHole(most[h4 + 1], TOL_N, STEP_N); b <= b1; b++) {
      for (let c = firstHole(most[h4 + 2], TOL_N, STEP_N); c <= c1; c++) for (let d = firstHole(most[h4 + 3], TOL_D, STEP_D); d <= d1; d++) {
        const k = table[slot(a, b, c, d, mask)] - 1;
        if (k >= 0 && boxesMeet(h, k)) against += covered(h, k, p, t);
      }
    }
  }
  if (room > KEPT) dropRoom();
  const out = total - against;
  return out > 1e-6 * total ? out : total;
}
/** Along one side of the grid, the first and the last hole that -v is in, or nearly in. */
const firstHole = (v, tol, step) => Math.floor((-v - tol) / step), lastHole = (v, tol, step) => Math.floor((-v + tol) / step);

function boxesMeet(h, k) {
  for (let i = 0; i < 3; i++) if (boxLow[3 * h + i] > boxHigh[3 * k + i] + SLACK || boxLow[3 * k + i] > boxHigh[3 * h + i] + SLACK) return false;
  return true;
}

/** How much of the triangles of hole h those of hole k cover, looking at them: m². */
function covered(h, k, p, t) {
  const k3 = 3 * k, k4 = 4 * k, many = sizes[k] > FEW;
  const against = (v, i, tol, step) => cells[k4 + i] >= firstHole(v, tol, step) && cells[k4 + i] <= lastHole(v, tol, step);
  let sum = 0;
  for (let f = first[h]; f >= 0; f = next[f]) {
    const f3 = 3 * f, nx = normals[f3], ny = normals[f3 + 1], nz = normals[f3 + 2], off = offs[f];
    if (lows[f3] > boxHigh[k3] + SLACK || highs[f3] < boxLow[k3] - SLACK || lows[f3 + 1] > boxHigh[k3 + 1] + SLACK || highs[f3 + 1] < boxLow[k3 + 1] - SLACK ||
      lows[f3 + 2] > boxHigh[k3 + 2] + SLACK || highs[f3 + 2] < boxLow[k3 + 2] - SLACK) continue;
    if (!against(nx, 0, TOL_N, STEP_N) || !against(ny, 1, TOL_N, STEP_N) || !against(nz, 2, TOL_N, STEP_N) || !against(off, 3, TOL_D, STEP_D)) continue;
    // looked at along `up`, the axis it is most square to; u and v are the two others, u the one k is sorted along
    const x = Math.abs(nx), y = Math.abs(ny), z = Math.abs(nz), up = x >= y && x >= z ? 0 : y >= z ? 1 : 2;
    let u = up === 0 ? 1 : 0, v = up === 2 ? 1 : 2;
    if (many) {
      if (begins[k] < 0) sort(k, u, v);
      if (along[k] === v) { v = u; u = along[k]; }
    }
    const lu = lows[f3 + u], hu = highs[f3 + u], lv = lows[f3 + v], hv = highs[f3 + v];
    // of a sorted hole: back from the last that begins before f ends, until none before reaches f
    const sorted = many && along[k] === u, start = begins[k];
    let i = sorted ? lastBefore(hu, k, u) : 0, g = sorted ? -1 : first[k], ready = false;
    for (;;) {
      if (sorted) { if (i < start || !(reach[i] > lu)) break; g = order[i--]; } else if (g < 0) break;
      const o = g, o3 = 3 * o;
      if (!sorted) g = next[g];
      if (!lies(t[o3], p, nx, ny, nz, off)) continue;   // (most go here: the other side of a plate)
      if (lows[o3 + u] >= hu || highs[o3 + u] <= lu || lows[o3 + v] >= hv || highs[o3 + v] <= lv) continue;
      if (nx * normals[o3] + ny * normals[o3 + 1] + nz * normals[o3 + 2] > FACING) continue;
      if (!lies(t[o3 + 1], p, nx, ny, nz, off) || !lies(t[o3 + 2], p, nx, ny, nz, off)) continue;
      if (!ready) { ready = true; flat(mine, f, p, t, up); }
      flat(other, o, p, t, up);
      sum += overlap() / Math.abs(normals[f3 + up]);
    }
  }
  return sum;
}
/** Whether a point is in front of a plane by the gap, or behind it by rounding: the other side of a thin plate is further behind. */
function lies(i, p, nx, ny, nz, off) {
  const h = nx * p[3 * i] + ny * p[3 * i + 1] + nz * p[3 * i + 2] - off;
  return h < GAP && h > -OVER;
}

/** A hole's triangles into `order` by where they begin along the longer side of their box, axis u or v. */
function sort(k, u, v) {
  const axis = boxHigh[3 * k + u] - boxLow[3 * k + u] >= boxHigh[3 * k + v] - boxLow[3 * k + v] ? u : v;
  begins[k] = used;
  along[k] = axis;
  let n = used;
  for (let f = first[k]; f >= 0; f = next[f]) order[n++] = f;
  order.subarray(used, n).sort((f, g) => lows[3 * f + axis] - lows[3 * g + axis]);
  for (let far = -Infinity; used < n; used++) { far = Math.max(far, highs[3 * order[used] + axis]); reach[used] = far; }
}
/** The last in a sorted hole's list that begins before `end`. */
function lastBefore(end, k, axis) {
  let lo = begins[k], hi = lo + sizes[k];
  while (lo < hi) { const mid = (lo + hi) >> 1; if (lows[3 * order[mid] + axis] < end) lo = mid + 1; else hi = mid; }
  return lo - 1;
}

// ---------- what two triangles in one plane share ----------
const mine = new Float64Array(6), other = new Float64Array(6);   // the corners of each, x y, seen along the axis they are most square to, anticlockwise
let poly = new Float64Array(20), clipped = new Float64Array(20);
function flat(into, f, p, t, up) {
  const u = (up + 1) % 3, v = (up + 2) % 3, a = 3 * t[3 * f], b = 3 * t[3 * f + 1], c = 3 * t[3 * f + 2];
  const turned = (p[b + u] - p[a + u]) * (p[c + v] - p[a + v]) - (p[c + u] - p[a + u]) * (p[b + v] - p[a + v]) < 0, s = turned ? c : a, e = turned ? a : c;
  into[0] = p[s + u]; into[1] = p[s + v]; into[2] = p[b + u]; into[3] = p[b + v]; into[4] = p[e + u]; into[5] = p[e + v];
}
/** The area `mine` and `other` share, as seen: one clipped by the other. */
function overlap() {
  let n = 3;
  for (let i = 0; i < 6; i++) poly[i] = mine[i];
  for (let i = 0; i < 3 && n; i++) {
    const j = (i + 1) % 3, px = other[2 * i], py = other[2 * i + 1], ex = other[2 * j] - px, ey = other[2 * j + 1] - py;
    let m = 0, qx = poly[0], qy = poly[1], s = ex * (qy - py) - ey * (qx - px);
    for (let k = 1; k <= n; k++) {
      const at = k === n ? 0 : 2 * k, rx = poly[at], ry = poly[at + 1], e = ex * (ry - py) - ey * (rx - px);
      if (s >= 0) { clipped[m++] = qx; clipped[m++] = qy; }
      if ((s > 0 && e < 0) || (s < 0 && e > 0)) { const r = s / (s - e); clipped[m++] = qx + r * (rx - qx); clipped[m++] = qy + r * (ry - qy); }
      qx = rx; qy = ry; s = e;
    }
    n = m / 2;
    const was = poly; poly = clipped; clipped = was;
  }
  let twice = 0;
  for (let k = 1; k + 1 < n; k++) twice += (poly[2 * k] - poly[0]) * (poly[2 * k + 3] - poly[1]) - (poly[2 * k + 2] - poly[0]) * (poly[2 * k + 1] - poly[1]);
  return twice / 2;
}
