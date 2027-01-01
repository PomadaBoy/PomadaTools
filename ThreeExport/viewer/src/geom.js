// Geometry helpers for cuts, measuring and opening files, testable in Node: numbers in, numbers
// out, but for preciseBox, which reads a three.js object. Coordinates: frames.js.
import { Vector3 } from 'three';

// what three.js divides a normalized integer by (MathUtils.denormalize)
const SCALES = new Map([[Uint32Array, 4294967295], [Uint16Array, 65535], [Uint8Array, 255], [Uint8ClampedArray, 255],
  [Int32Array, 2147483647], [Int16Array, 32767], [Int8Array, 127]]);

/**
 * The world box of an object and its children from every vertex: the same numbers as
 * three.js Box3.setFromObject(object, true), read straight from the position arrays, which is
 * several times faster on models of millions of vertices (opening a file, rotating one).
 * Anything that one cannot read (morph targets, instances, an odd array type) goes the
 * three.js way. `box` is set and returned.
 */
export function preciseBox(object, box) {
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let plain = true;
  object.traverse((o) => {
    o.updateWorldMatrix(false, false);
    const g = o.geometry;
    if (!plain || !g) return;
    const pos = g.getAttribute?.('position');
    if (!pos || o.isInstancedMesh || o.isBatchedMesh || (g.morphAttributes?.position && o.morphTargetInfluences)) { plain = false; return; }
    const inter = !!pos.isInterleavedBufferAttribute;
    const arr = inter ? pos.data.array : pos.array, stride = inter ? pos.data.stride : pos.itemSize, off = inter ? pos.offset : 0;
    const scale = pos.normalized && arr.constructor !== Float32Array ? SCALES.get(arr.constructor) : 0;
    if (scale === undefined || pos.itemSize < 3) { plain = false; return; }
    const e = o.matrixWorld.elements;
    for (let i = 0, k = off, n = pos.count; i < n; i++, k += stride) {
      let x = arr[k], y = arr[k + 1], z = arr[k + 2];
      if (scale) { x = Math.max(x / scale, -1); y = Math.max(y / scale, -1); z = Math.max(z / scale, -1); }
      // as Vector3.applyMatrix4, so the numbers are the same to the last bit
      const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
      const px = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
      const py = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
      const pz = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (pz < minZ) minZ = pz;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
      if (pz > maxZ) maxZ = pz;
    }
  });
  if (!plain) return box.setFromObject(object, true);
  box.makeEmpty();
  if (minX <= maxX) { box.min.set(minX, minY, minZ); box.max.set(maxX, maxY, maxZ); }
  return box;
}

/**
 * Parameter t of the point origin + t·dir (dir a unit vector) that is closest to the
 * ray (rayOrigin, unit rayDir): how far along a handle's axis the pointer is.
 * null when the axis points along the ray, where there is no useful answer.
 */
export function axisParam(origin, dir, rayOrigin, rayDir) {
  const w = new Vector3().subVectors(origin, rayOrigin);
  const b = dir.dot(rayDir);
  const denom = 1 - b * b;
  if (denom < 1e-6) return null;
  const d = dir.dot(w), e = rayDir.dot(w);
  return (b * e - d) / denom;
}

/** A face normal within `deg` degrees of an axis becomes that axis: less than a millimetre in 50 m, so a face's rounding, never its slope. */
export function snapNormal(n, deg = 0.001) {
  const out = n.clone().normalize();
  const c = Math.cos((deg * Math.PI) / 180);
  for (const k of ['x', 'y', 'z']) {
    if (Math.abs(out[k]) >= c) {
      const s = Math.sign(out[k]);
      out.set(0, 0, 0);
      out[k] = s;
      return out;
    }
  }
  return out;
}

/** Index of the screen point nearest to `at` within `px` pixels, or -1. points: [[x, y] | null]. */
export function nearestWithin(points, at, px) {
  let best = -1, bestD = px;
  points.forEach((p, i) => {
    if (!p) return;
    const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
    if (d <= bestD) { best = i; bestD = d; }
  });
  return best;
}

// ---------- the face under the laser ----------
/** Neighbours that turn less than this from each other are one face: a top rounded in height, a crown. */
const BEND = Math.cos((12 * Math.PI) / 180);
/** What of a face turns less than this from the clicked spot is a little rounded; a face that goes on past it (a pipe, a dome) is not. */
const ROUNDED = Math.cos((20 * Math.PI) / 180);
/** A face goes on past ROUNDED when more than this share of it does: a gutter at a road's side is less. */
const REALLY_ROUND = 0.1;
/** Neighbours that turn more than BEND are of one face too when they lie off each other by less than this (metres): a sliver on a rounded top. A step is more. */
const OFF = 0.01;
/** Points this near (metres) are one: over cracks, and where an edge runs past a corner. */
const GAP = 0.002;
/** The least turn between two edges that is a corner, not a curve drawn with chords (25°, so a column with 16 sides is round). */
const CORNER = (25 * Math.PI) / 180;
/** A corner is rounded, no side of its own, when its radius is less than this share of the way round the face. */
const TIGHT = 1 / 25;
/** Or, turning about the face, less than this share of how wide the face is: a round end is half as wide, a curved road's outer side is wider. */
const CAP = 0.9;
/** A turn from this on (60°) is no piece of a rounded corner. */
const SHARP = Math.PI / 3;
/** A side shorter than this share of others is small beside them: a notch, a chamfer. */
const SMALL = 0.2;

/**
 * The whole face of a mesh at a clicked point, for the laser: the triangles joined to the clicked
 * one with only a small turn from each to the next, so a top that is a little rounded is all of
 * it. Of one that is really round (a pipe, a dome): those of them in the clicked plane. (Not as an
 * Area takes a face, faces.js: there the flat pieces of a top with a crown are faces of their own.)
 *   mesh    { at(i) -> Vector3: the i-th triangle corner in world space, 3 per triangle; count: how
 *           many; index, vertices: which vertex each corner is and how many there are, when known }
 *   n, p    the clicked spot's unit normal, out of the face, and the point
 * Returns { n, p, u, v, tris, round, flat, outline, on }, or null when no triangle is there: tris, 9
 * numbers for each (its corners as x, y in the clicked plane along u, v from p, and h off it); flat:
 * all in the clicked plane; outline: its edges that no other of its triangles has, [[a, b], ...]
 * with a, b [x, y, h] and the face on the left; round: it is of a really round one; on(at, high): the mesh's face at another point
 * (past a joint), the one nearest to it and less than `high` metres above or under it, as this one
 * but without an outline and with its p there, or null: the mesh is read once for all of them.
 */
export function faceUnder(mesh, n, p, planeTol = 1e-3) {
  const u = new Vector3(Math.abs(n.x) < 0.9 ? 1 : 0, Math.abs(n.x) < 0.9 ? 0 : 1, 0).cross(n).normalize(), v = new Vector3().crossVectors(n, u);
  const { id, q, first, list } = placesOf(mesh, n, p, u, v), t = mesh.count / 3 | 0, to = (i) => (i % 3 === 2 ? i - 2 : i + 1);
  // the one clicked: p in it, or a hair outside; of two that meet there the one that faces as n does
  let seed = -1, best = 0.9, wound = 1;
  for (let f = 0; f < t; f++) {
    const a = 3 * id[3 * f], b = 3 * id[3 * f + 1], c = 3 * id[3 * f + 2];
    if ((q[a + 2] > planeTol && q[b + 2] > planeTol && q[c + 2] > planeTol) || (q[a + 2] < -planeTol && q[b + 2] < -planeTol && q[c + 2] < -planeTol)) continue;
    const X = (q[b + 1] - q[a + 1]) * (q[c + 2] - q[a + 2]) - (q[b + 2] - q[a + 2]) * (q[c + 1] - q[a + 1]);
    const Y = (q[b + 2] - q[a + 2]) * (q[c] - q[a]) - (q[b] - q[a]) * (q[c + 2] - q[a + 2]);
    const H = (q[b] - q[a]) * (q[c + 1] - q[a + 1]) - (q[b + 1] - q[a + 1]) * (q[c] - q[a]), l = Math.sqrt(X * X + Y * Y + H * H), s = H < 0 ? -1 : 1;
    if (!(s * H > best * l) || l < 1e-12 || Math.abs(X * q[a] + Y * q[a + 1] + H * q[a + 2]) > planeTol * l) continue;
    if ([[a, b], [b, c], [c, a]].some(([d, e]) => { const ex = q[e] - q[d], ey = q[e + 1] - q[d + 1]; return s * (ey * q[d] - ex * q[d + 1]) < -planeTol * Math.sqrt(ex * ex + ey * ey); })) continue;
    seed = f; best = (s * H) / l; wound = s;
  }
  if (seed < 0) return null;

  // each triangle as it is first asked for: its normal towards the viewer, how it is wound seen from there (0: it does not
  // face about the clicked way), its area twice and its least height
  const near = Math.cos(Math.acos(ROUNDED) + Math.acos(BEND)), known = new Uint8Array(t), side = new Int8Array(t), N = new Float64Array(3 * t), big = new Float64Array(t), thin = new Float64Array(t);
  const facing = (f) => {
    if (known[f]) return side[f];
    known[f] = 1;
    const a = 3 * id[3 * f], b = 3 * id[3 * f + 1], c = 3 * id[3 * f + 2];
    const ax = q[b] - q[a], ay = q[b + 1] - q[a + 1], ah = q[b + 2] - q[a + 2], bx = q[c] - q[a], by = q[c + 1] - q[a + 1], bh = q[c + 2] - q[a + 2], cx = bx - ax, cy = by - ay, ch = bh - ah;
    const X = ay * bh - ah * by, Y = ah * bx - ax * bh, H = ax * by - ay * bx, l = Math.sqrt(X * X + Y * Y + H * H);
    if (l < 1e-12) return 0;
    big[f] = l;
    thin[f] = l / Math.sqrt(Math.max(ax * ax + ay * ay + ah * ah, bx * bx + by * by + bh * bh, cx * cx + cy * cy + ch * ch));
    const s = Math.abs(H) >= near * l ? Math.sign(H) : thin[f] <= OFF ? wound : 0;   // a steep sliver: as the clicked one is wound
    N[3 * f] = (s * X) / l; N[3 * f + 1] = (s * Y) / l; N[3 * f + 2] = (s * H) / l;
    return (side[f] = s);
  };
  /** The triangle that has the edge from corner i to the next too, the other way round seen from the viewer: fn(g), when there is one. True when any other has that edge at all. */
  const across = (i, fn) => {
    const f = i / 3 | 0, a = id[i], b = id[to(i)];
    let any = false, same = -1, other = -1;
    for (let k = first[a]; k < first[a + 1]; k++) {
      const j = list[k], g = j / 3 | 0, on = id[to(j)] === b;
      if (g === f || (!on && id[to(to(j))] !== b)) continue;
      any = true;
      // of two sheets in one place, the one wound as this
      if (facing(g) && (on ? -1 : 1) * side[g] === side[f]) { if (side[g] === side[f]) same = g; else other = g; }
    }
    if (same >= 0 || other >= 0) fn(same >= 0 ? same : other);
    return any;
  };
  // edges no other triangle has: pieces of others may lie along them (cracks, an edge past a corner). Looked for once, when there is one
  let along = null;
  const steep = (f) => N[3 * f + 2] < near;   // (once facing(f) was asked)
  const beside = (i) => (along ??= alongside(t, facing, steep, id, q, to, (e) => across(e, () => {}))).get(i) ?? [];
  const grow = (from, joins) => {
    const got = new Uint8Array(t), ids = [from];
    got[from] = 1;
    for (let k = 0; k < ids.length; k++) {
      const f = ids[k], reach = (g) => { if (!got[g] && joins(f, g)) { got[g] = 1; ids.push(g); } };
      for (let i = 3 * f; i < 3 * f + 3; i++) if (!across(i, reach)) for (const x of beside(i)) reach(x.edge / 3 | 0);
    }
    // a steep sliver is of the face only where the face goes on past it, not as the side of a thin plate
    const open = (i) => { let on = false; const has = (g) => { if (got[g]) on = true; }; if (!across(i, has)) for (const x of beside(i)) has(x.edge / 3 | 0); return !on; };
    for (let was = -1, left = ids.filter(steep); left.length !== was;) {
      was = left.length;
      left = left.filter((f) => { if (![0, 1, 2].some((k) => id[3 * f + k] !== id[to(3 * f + k)] && open(3 * f + k))) return true; got[f] = 0; return false; });
    }
    return { ids: ids.filter((f) => got[f]), got };
  };
  const plane = (f) => N[3 * f + 2] >= 0.9995 && [0, 1, 2].every((k) => Math.abs(q[3 * id[3 * f + k] + 2]) <= planeTol);
  /** The face from triangle `from` on, seen from the point [x, y, h] on it; null for another than the one clicked that is really round. */
  const faceFrom = (from, [x0, y0, h0] = [0, 0, 0], clicked = true) => {
    let face = (facing(from), grow(from, joined)), all = 0, past = 0, round = false;
    for (const f of face.ids) { all += big[f]; if (N[3 * f + 2] < ROUNDED) past += big[f]; }
    if (past > REALLY_ROUND * all) { if (!clicked) return null; round = true; face = grow(from, (f, g) => plane(g)); }
    else if (past) face = grow(from, (f, g) => joined(f, g) && (N[3 * g + 2] >= ROUNDED || thin[g] <= OFF));
    const tris = new Float64Array(9 * face.ids.length), off = [x0, y0, h0];
    face.ids.forEach((f, m) => { for (let k = 0; k < 9; k++) tris[9 * m + k] = q[3 * id[3 * f + (k / 3 | 0)] + (k % 3)] - off[k % 3]; });
    return { n, p: clicked ? p : p.clone().addScaledVector(u, x0).addScaledVector(v, y0).addScaledVector(n, h0), u, v, tris, round, flat: clicked && face.ids.every(plane), ...(clicked ? { outline: outlineOf(face) } : {}), on };
  };
  const on = (at, high) => {
    const d = at.clone().sub(p), x = d.dot(u), y = d.dot(v), h = d.dot(n);
    let there = -1, near = high, z = 0;
    for (let f = 0; f < t; f++) {
      const a = 3 * id[3 * f], b = 3 * id[3 * f + 1], c = 3 * id[3 * f + 2], ax = q[a] - x, bx = q[b] - x, cx = q[c] - x;
      if ((ax > 0 && bx > 0 && cx > 0) || (ax < 0 && bx < 0 && cx < 0)) continue;
      const ay = q[a + 1] - y, by = q[b + 1] - y, cy = q[c + 1] - y, A = bx * cy - by * cx, B = cx * ay - cy * ax, C = ax * by - ay * bx, sum = A + B + C;
      if (sum === 0 || A * sum < 0 || B * sum < 0 || C * sum < 0 || !facing(f) || steep(f)) continue;
      const k = (A * q[a + 2] + B * q[b + 2] + C * q[c + 2]) / sum;
      if (Math.abs(k - h) < near) { near = Math.abs(k - h); z = k; there = f; }
    }
    return there < 0 ? null : faceFrom(there, [x, y, z], false);
  };
  const joined = (f, g) => {
    const c = N[3 * f] * N[3 * g] + N[3 * f + 1] * N[3 * g + 1] + N[3 * f + 2] * N[3 * g + 2];
    return c >= BEND || Math.min(thin[f], thin[g]) * Math.sqrt(Math.max(0, 1 - c * c)) <= OFF;
  };
  const outlineOf = (face) => {
    const outline = [];
    for (const f of face.ids) for (let i = 3 * f; i < 3 * f + 3; i++) {
      let shared = id[i] === id[to(i)], from = 0;
      if (shared) continue;
      const alone = !across(i, (g) => { if (face.got[g]) shared = true; });
      if (shared) continue;
      const A = 3 * id[i], B = 3 * id[to(i)], P = (s) => [0, 1, 2].map((k) => q[A + k] + s * (q[B + k] - q[A + k])), put = (s, e) => { if (e > s) outline.push(side[f] > 0 ? [P(s), P(e)] : [P(e), P(s)]); };
      if (alone) for (const x of beside(i).filter((o) => face.got[o.edge / 3 | 0]).sort((c, d) => c.from - d.from)) { put(from, x.from); from = Math.max(from, x.to); }
      put(from, 1);
    }
    return outline;
  };
  return faceFrom(seed);
}

/**
 * The places a mesh's corners are at, those within a tenth of a millimetre one: { id: which place each
 * corner is at, q: x, y, h of each, first and list: the corners at place k are list[first[k]] up to
 * list[first[k + 1]] }.
 */
function placesOf({ at, count, index = null, vertices = count }, n, p, u, v) {
  let size = 16;
  while (size < 2 * vertices) size *= 2;
  const table = new Int32Array(size).fill(-1), id = new Int32Array(count), seen = index && new Int32Array(vertices).fill(-1), K = new Int32Array(3 * vertices), q = new Float64Array(3 * vertices);
  let places = 0;
  for (let i = 0; i < count; i++) {
    if (index && seen[index[i]] >= 0) { id[i] = seen[index[i]]; continue; }
    const c = at(i), dx = c.x - p.x, dy = c.y - p.y, dz = c.z - p.z;
    const x = dx * u.x + dy * u.y + dz * u.z, y = dx * v.x + dy * v.y + dz * v.z, h = dx * n.x + dy * n.y + dz * n.z;
    const a = Math.round(x * 1e4) | 0, b = Math.round(y * 1e4) | 0, d = Math.round(h * 1e4) | 0;
    let k = Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(d, 83492791);
    k = (k ^ (k >>> 15)) & (size - 1);
    let o = table[k];
    while (o >= 0 && (K[3 * o] !== a || K[3 * o + 1] !== b || K[3 * o + 2] !== d)) { k = (k + 1) & (size - 1); o = table[k]; }
    if (o < 0) { o = table[k] = places++; K[3 * o] = a; K[3 * o + 1] = b; K[3 * o + 2] = d; q[3 * o] = x; q[3 * o + 1] = y; q[3 * o + 2] = h; }
    id[i] = o;
    if (index) seen[index[i]] = o;
  }
  const first = new Int32Array(places + 1), list = new Int32Array(count);
  for (let i = 0; i < count; i++) first[id[i]]++;
  for (let k = 0, sum = 0; k <= places; k++) { sum += first[k]; first[k] = sum; }
  for (let i = count - 1; i >= 0; i--) list[--first[id[i]]] = i;
  return { id, q, first, list };
}

/**
 * Of a mesh's triangles that face the viewer (t of them all; see faceUnder), the edges no other
 * triangle has, and what lies along each: edge -> [{ edge, from, to: as shares of it }]. Two of a
 * top may be drawn with other chords, so differ a little in height; the side of a thin plate is
 * not taken for its top's or its underside's that way.
 */
function alongside(t, facing, steep, id, q, to, shared) {
  const alone = [], along = new Map();
  for (let f = 0; f < t; f++) {
    if (!facing(f)) continue;
    for (let i = 3 * f; i < 3 * f + 3; i++) if (id[i] !== id[to(i)] && !shared(i)) alone.push({ i, a: facing(f) > 0 ? 3 * id[i] : 3 * id[to(i)], b: facing(f) > 0 ? 3 * id[to(i)] : 3 * id[i], turned: facing(f) < 0 });
  }
  const put = (e, o) => {
    const f = e.i / 3 | 0, g = o.i / 3 | 0, level = !steep(f) && !steep(g), same = facing(f) === facing(g);
    const s = (level || same) && overlap(q, e.a, e.b, o.a, o.b, level && same ? OFF : GAP);
    if (!s) return;
    const x = e.turned ? { edge: o.i, from: 1 - s[1], to: 1 - s[0] } : { edge: o.i, from: s[0], to: s[1] }, l = along.get(e.i);   // (as the edge itself runs, corner to corner)
    if (l) l.push(x); else along.set(e.i, [x]);
  };
  touching(alone, q, (e, o) => { put(e, o); put(o, e); });
  return along;
}
/**
 * Of edges ({ a, b }: places in q), those with an end of one within GAP of the other in plan: fn(e, o),
 * once for each two. Only two like that can run along each other. The plan is halved both ways, over and
 * over, but only where ends are: long strips beside each other are together in few squares then,
 * whichever way they lie.
 */
function touching(edges, q, fn) {
  const near = 1.01 * GAP, n = edges.length, X = new Float64Array(2 * n), Y = new Float64Array(2 * n);   // the ends: edge k's are 2 k and 2 k + 1
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < 2 * n; i++) {
    const at = i & 1 ? edges[i >> 1].b : edges[i >> 1].a, x = X[i] = q[at], y = Y[i] = q[at + 1];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  /** Whether edge k comes into the square about x, y, half as wide as h. */
  const into = (k, x, y, h) => {
    const ax = X[2 * k] - x, ay = Y[2 * k] - y, bx = X[2 * k + 1] - x, by = Y[2 * k + 1] - y;
    if ((ax > h && bx > h) || (ax < -h && bx < -h) || (ay > h && by > h) || (ay < -h && by < -h)) return false;
    return Math.abs(ax * by - ay * bx) <= h * (Math.abs(bx - ax) + Math.abs(by - ay)) * (1 + 1e-9);
  };
  const by = (i, k) => into(k, X[i], Y[i], near);
  const square = (ends, those, x, y, h) => {
    if (ends.length * those.length <= 400 || h < near) {
      for (const i of ends) for (const k of those) {
        const o = i >> 1;
        // told by the first of their four ends that is by the other
        if (k !== o && by(i, k) && !(i & 1 && by(i - 1, k)) && !(k < o && (by(2 * k, o) || by(2 * k + 1, o)))) fn(edges[o], edges[k]);
      }
      return;
    }
    const half = h / 2, parts = [[], [], [], []];
    for (const i of ends) parts[(X[i] >= x ? 1 : 0) + (Y[i] >= y ? 2 : 0)].push(i);
    for (let c = 0; c < 4; c++) {
      if (!parts[c].length) continue;
      const cx = x + (c & 1 ? half : -half), cy = y + (c & 2 ? half : -half), here = [];
      for (const k of those) if (into(k, cx, cy, half + near)) here.push(k);
      square(parts[c], here, cx, cy, half);
    }
  };
  if (n) square(Array.from({ length: 2 * n }, (_, i) => i), Array.from({ length: n }, (_, k) => k), (x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, y1 - y0) / 2);
}
/** The piece of edge a-b (places in q) that edge c-d runs along the other way, within GAP in plan and `high` in height: [from, to] as shares of a-b, or null. */
function overlap(q, a, b, c, d, high) {
  const ex = q[b] - q[a], ey = q[b + 1] - q[a + 1], eh = q[b + 2] - q[a + 2], L2 = ex * ex + ey * ey + eh * eh, L = Math.sqrt(L2);
  const share = (i) => (ex * (q[i] - q[a]) + ey * (q[i + 1] - q[a + 1]) + eh * (q[i + 2] - q[a + 2])) / L2;
  const tc = share(c), td = share(d), from = Math.max(0, td), to = Math.min(1, tc);
  if (!((to - from) * L > GAP)) return null;
  for (const s of [from, to]) {
    const r = (tc - s) / (tc - td), off = (k) => q[c + k] + r * (q[d + k] - q[c + k]) - q[a + k] - s * (q[b + k] - q[a + k]);
    if (Math.hypot(off(0), off(1)) > GAP || Math.abs(off(2)) > high) return null;
  }
  return [from * L < GAP ? 0 : from, (1 - to) * L < GAP ? 1 : to];
}

/**
 * The outline of a face (faceUnder) as its sides, ring by ring: edges that go on from each other with
 * a small turn (a curve drawn with chords, a straight side with corners along it) are one. Each
 * { edges: [[a, b], ...], length, prev, next: the sides it meets (itself, when it goes all the way
 * round), round: whether it is no side but a corner or an end rounded off }.
 */
function sidesOf(outline) {
  const cell = (x) => Math.round(x / (2 * GAP)), starts = new Map(), out = [];
  const put = (e) => { const k = `${cell(e[0][0])},${cell(e[0][1])}`, l = starts.get(k); if (l) l.push(e); else starts.set(k, [e]); };
  const turn = (e, f) => { const a = wayOf(e), b = wayOf(f); return a[0] * b[0] + a[1] * b[1]; };
  const edges = outline.filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-6);
  for (const e of edges) put(e);
  // how wide the face is, about: its area over half the way round
  const sums = edges.reduce((s, [a, b]) => [s[0] + (a[0] * b[1] - b[0] * a[1]) / 2, s[1] + Math.hypot(b[0] - a[0], b[1] - a[1]) / 2], [0, 0]), wide = sums[0] / sums[1];
  const used = new Set();
  /** The edge that goes on where e ends: the nearest, and of several there the straightest. */
  const after = (e) => {
    const cx = cell(e[1][0]), cy = cell(e[1][1]);
    let best = null, least = Infinity;
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) for (const f of starts.get(`${i},${j}`) ?? []) {
      const d = Math.hypot(f[0][0] - e[1][0], f[0][1] - e[1][1]);
      if (used.has(f) || d > 1.5 * GAP) continue;
      const cost = Math.round(d / 1e-4) + (1 - turn(e, f)) / 2;
      if (cost < least) { least = cost; best = f; }
    }
    return best;
  };
  for (const start of edges) {
    if (used.has(start)) continue;
    const ring = [];
    for (let e = start; e; e = after(e)) { used.add(e); ring.push(e); }
    // corners: where two edges turn, and at both ends of a corner that is rounded with short ones
    const n = ring.length, long = ring.map((e) => Math.hypot(e[1][0] - e[0][0], e[1][1] - e[0][1])), tight = long.reduce((a, b) => a + b, 0) * TIGHT;
    const turns = ring.map((e, i) => { const [ax, ay] = wayOf(ring[(i + n - 1) % n]), [bx, by] = wayOf(e); return Math.atan2(ax * by - ay * bx, ax * bx + ay * by); });
    const corner = turns.map((t) => Math.abs(t) > CORNER), round = new Set();
    const tiny = long.map((l, i) => { const a = turns[i], b = turns[(i + 1) % n], most = Math.max(Math.abs(a), Math.abs(b)); return most < SHARP && l < (a + b > 0 ? Math.max(tight, CAP * wide) : tight) * most; });
    for (let i = 0; i < n; i++) {
      if (!tiny[i] || tiny[(i + n - 1) % n]) continue;
      let j = i, sum = turns[i];
      for (; j < i + n && tiny[j % n]; j++) sum += turns[(j + 1) % n];
      if (Math.abs(sum) <= CORNER) continue;
      corner[i] = corner[j % n] = true;
      for (let k = i; k < j; k++) round.add(k % n);
    }
    // from a corner on, side by side
    const from = Math.max(0, corner.indexOf(true)), sides = [];
    for (let i = 0; i < n; i++) {
      const j = (from + i) % n;
      if (!sides.length || corner[j]) sides.push({ edges: [], length: 0, round: round.has(j) });
      const s = sides.at(-1);
      s.edges.push(ring[j]);
      s.length += long[j];
    }
    sides.forEach((s, i) => { s.prev = sides[(i + sides.length - 1) % sides.length]; s.next = sides[(i + 1) % sides.length]; });
    out.push(...sides);
  }
  return out;
}

/**
 * The direction the laser goes along: that of the clicked face's long side nearest to p, so it
 * follows the element, not the project grid, and measures along it and straight across. face: the
 * one clicked (faceUnder), or null.
 * No side for this are: an end, shorter than the two it meets (each with what goes on in its line
 * past a notch, and past a small chamfer or a rounded corner between them), so a slanted end is
 * measured up to, not along; one of a pointed end, shorter than the two long sides that end comes
 * between; and what is small, less than a fifth of the longest side (a notch, a
 * manhole), unless it is the long side of a wing, beside its end. null when there is no face.
 */
export function faceEdgeDirection(face) {
  const sides = face ? sidesOf(face.outline) : [];
  if (!sides.length) return null;
  const longest = sides.reduce((most, s) => Math.max(most, s.length), 0), wide = new Map();
  const full = (s) => { if (!wide.has(s)) wide.set(s, inLine(s)); return wide.get(s); };
  /** The side that s meets at one of its ends ('prev', 'next'), past what is small beside both. */
  const meets = (s, k) => { let o = s[k]; while (o !== s && (o.round || o.length < SMALL * Math.min(s.length, o[k].length))) o = o[k]; return o; };
  const turn = (s, o) => { const [ax, ay] = wayOf(s.edges.at(-1)), [bx, by] = wayOf(o.edges[0]); return { left: ax * by - ay * bx, on: ax * bx + ay * by }; };
  /** Whether s is of an end that comes between two longer sides, one back about the way the other came, turning about the face all along. */
  const ofTip = (s) => {
    const ends = ['prev', 'next'].map((k) => { let o = s[k]; for (let i = 0; i < 8 && o !== s && (o.round || full(o) <= full(s) + 1e-3); i++) o = o[k]; return o; }), [a, b] = ends;
    if (a === b || ends.some((o) => o === s || o.round || full(o) <= full(s) + 1e-3) || turn(a, b).on > -0.85) return false;
    for (let o = a; o !== b; o = o.next) if (turn(o, o.next).left < -0.01) return false;
    return true;
  };
  const isEnd = (s) => { const a = meets(s, 'prev'), b = meets(s, 'next'); return (a !== b && a !== s && b !== s && full(s) < Math.min(full(a), full(b)) - 1e-3) || ofTip(s); };
  /** Whether s is a long side of a wing: past the end it meets, another goes back about the way s came. */
  const ofWing = (s) => ['prev', 'next'].some((k) => {
    const e = meets(s, k), o = e === s ? s : meets(e, k);
    if (o === s) return false;
    const [a, b, c] = k === 'next' ? [s.edges.at(-1), e.edges[0], o.edges[0]] : [o.edges.at(-1), e.edges[0], s.edges[0]], [ax, ay] = wayOf(a), [bx, by] = wayOf(b), [cx, cy] = wayOf(c);
    return ax * by - ay * bx > 0 && ax * cx + ay * cy < -0.85 && isEnd(e);   // (within some 30°; a slot cut into the face turns the other way)
  });
  // the nearest first; at a corner between two the longer
  const near = sides.map((s) => ({ s, ...nearestEdge(s) })).sort((a, b) => a.d - b.d);
  for (let i = 1; i < near.length; i++) if (near[i].d - near[i - 1].d < 1e-3 && near[i].s.length > near[i - 1].s.length) [near[i - 1], near[i]] = [near[i], near[i - 1]];
  const { edge } = near.find(({ s }) => !s.round && (s.length >= SMALL * longest || ofWing(s)) && !isEnd(s)) ?? near[0];
  const [x, y] = wayOf(edge);
  return new Vector3().addScaledVector(face.u, x).addScaledVector(face.v, y).normalize();
}

/** Which way an edge of an outline goes, in the clicked plane: [x, y], unit. */
const wayOf = ([a, b]) => { const x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
/** A side's edge nearest to the clicked point: { edge, d }. */
function nearestEdge({ edges }) {
  let edge = null, d = Infinity;
  for (const e of edges) {
    const [[ax, ay, ah], [bx, by, bh]] = e, x = bx - ax, y = by - ay, h = bh - ah;
    const t = Math.max(0, Math.min(1, -(ax * x + ay * y + ah * h) / (x * x + y * y + h * h)));
    const at = Math.hypot(ax + t * x, ay + t * y, ah + t * h);
    if (at < d) { d = at; edge = e; }
  }
  return { edge, d };
}
/** How long a side is with the others of its ring that go on in its line, past a notch or a small jog. */
function inLine(s) {
  const span = (o) => [o.edges[0][0], o.edges.at(-1)[1]], [a, b] = span(s), [x, y] = wayOf([a, b]);
  let sum = s.length;
  for (let o = s.next; o !== s; o = o.next) {
    const [c, d] = span(o), [ox, oy] = wayOf([c, d]);
    if (x * ox + y * oy < 0.999) continue;
    const off = Math.abs(x * ((c[1] + d[1]) / 2 - a[1]) - y * ((c[0] + d[0]) / 2 - a[0]));
    if (off <= 0.05 * (s.length + o.length)) sum += o.length;
  }
  return sum;
}

/**
 * How a rounded face goes on from the clicked point along dir (in its plane) until it ends:
 * straight pieces on it, each within a millimetre of it, [{ from, dir, d }, ...] in world space,
 * and their length together. Along the face, not off it at a tangent, so a top rounded in
 * height is as long wherever it is clicked.
 */
export function alongFace(face, dir) {
  const { n, p, u, v, tris } = face, c = dir.dot(u), s = dir.dot(v), cuts = [];
  for (let i = 0; i < tris.length; i += 9) {
    // where the upright plane along dir goes through it: [x, h] from .. to
    let x0 = Infinity, x1 = -Infinity, h0 = 0, h1 = 0;
    const put = (x, h) => { if (x < x0) { x0 = x; h0 = h; } if (x > x1) { x1 = x; h1 = h; } };
    for (let k = 0; k < 3; k++) {
      const a = i + 3 * k, b = i + 3 * ((k + 1) % 3), ya = c * tris[a + 1] - s * tris[a], yb = c * tris[b + 1] - s * tris[b];
      if (ya === 0) put(c * tris[a] + s * tris[a + 1], tris[a + 2]);
      if (ya * yb < 0) {
        const t = ya / (ya - yb), x = (j) => c * tris[j] + s * tris[j + 1];
        put(x(a) + t * (x(b) - x(a)), tris[a + 2] + t * (tris[b + 2] - tris[a + 2]));
      }
    }
    if (x1 > 0 && x1 - x0 > 1e-9) cuts.push([x0, h0, x1, h1]);
  }
  cuts.sort((a, b) => a[0] - b[0]);
  const on = [[0, 0]];
  for (const [x0, h0, x1, h1] of cuts) {
    const [x, h] = on.at(-1);
    if (x0 > x + GAP) break;
    if (x1 <= x || Math.abs(h0 + ((x - x0) / (x1 - x0)) * (h1 - h0) - h) > 1.2 * OFF) continue;   // (another floor of a ramp that winds up over itself)
    on.push([x1, h1]);
  }
  // as few straight pieces as stay on it
  const pieces = [], at = ([x, h]) => p.clone().addScaledVector(dir, x).addScaledVector(n, h);
  let from = 0, lo = -Infinity, hi = Infinity, length = 0;
  for (let i = 1; i < on.length; i++) {
    const [x, h] = on[from], run = on[i][0] - x;
    lo = Math.max(lo, (on[i][1] - 1e-3 - h) / run); hi = Math.min(hi, (on[i][1] + 1e-3 - h) / run);
    const next = on[i + 1], slope = next && (next[1] - h) / (next[0] - x);
    if (next && slope >= lo && slope <= hi) continue;
    const a = at(on[from]), way = at(on[i]).sub(a), d = way.length();
    pieces.push({ from: a, dir: way.divideScalar(d), d });
    length += d; from = i; lo = -Infinity; hi = Infinity;
  }
  return { pieces, length };
}

/**
 * A mesh (as faceUnder's) cut by the plane through p along n and dir: its pieces [ax, ay, bx, by, ...], x along dir from p and y out along n.
 * (A tenth of a millimetre beside p, as the edges of triangles often lie just in that plane.)
 * turns: gets for each piece which side of it the solid is on, 1 or -1 (for unite).
 */
export function sectionOf({ at, count }, n, p, dir, turns = null) {
  const across = new Vector3().crossVectors(n, dir), out = [], X = [0, 0, 0], Y = [0, 0, 0], Z = [0, 0, 0];
  for (let i = 0; i + 2 < count; i += 3) {
    for (let k = 0; k < 3; k++) {
      const c = at(i + k), dx = c.x - p.x, dy = c.y - p.y, dz = c.z - p.z;
      X[k] = dx * dir.x + dy * dir.y + dz * dir.z; Y[k] = dx * n.x + dy * n.y + dz * n.z; Z[k] = dx * across.x + dy * across.y + dz * across.z - 1.3e-4;
    }
    if ((Z[0] > 0 && Z[1] > 0 && Z[2] > 0) || (Z[0] <= 0 && Z[1] <= 0 && Z[2] <= 0)) continue;
    const ends = [];
    for (let k = 0; k < 3; k++) {
      const j = (k + 1) % 3;
      if (Z[k] > 0 === Z[j] > 0) continue;
      const t = Z[k] / (Z[k] - Z[j]);
      ends.push(X[k] + t * (X[j] - X[k]), Y[k] + t * (Y[j] - Y[k]));
    }
    if (!(Math.hypot(ends[2] - ends[0], ends[3] - ends[1]) > 1e-6)) continue;
    out.push(...ends);
    if (!turns) continue;
    const ax = X[1] - X[0], ay = Y[1] - Y[0], az = Z[1] - Z[0], bx = X[2] - X[0], by = Y[2] - Y[0], bz = Z[2] - Z[0];
    turns.push((ends[2] - ends[0]) * (az * bx - ax * bz) > (ends[3] - ends[1]) * (ay * bz - az * by) ? 1 : -1);
  }
  return out;
}

/** How near (metres) to a piece of a section unite asks what is beside it. */
const BESIDE = 1e-4;
/**
 * The section of an element of several bodies (sectionOf, and its turns) as if they were joined to one: without the pieces where bodies touch
 * (GAP apart at most) or that are inside another. The same list when there are none.
 */
export function unite(section, turns) {
  // asked along the way in which fewer of its pieces lie beside each other (bars in rows, plates over each other)
  const share = (k) => { let low = Infinity, high = -Infinity, sum = 0; for (let i = k; i < section.length; i += 4) { low = Math.min(low, section[i], section[i + 2]); high = Math.max(high, section[i], section[i + 2]); sum += Math.abs(section[i + 2] - section[i]); } return sum / (high - low || 1); };
  const swap = (list) => list.map((_, i) => list[i ^ 1]);
  if (share(0) <= share(1)) return united(section, turns) ?? section;
  const out = united(swap(section), turns);
  return out ? swap(out) : section;
}
/** Of sections with more pairs of pieces beside each other than this the bodies are not joined: a click would take seconds. */
const MANY = 1e8;
/** What unite does, along x; null when there is nothing to leave out. */
function united(section, turns) {
  const count = section.length / 4;
  let x0 = Infinity, x1 = -Infinity;
  for (let i = 0; i < section.length; i += 2) { x0 = Math.min(x0, section[i]); x1 = Math.max(x1, section[i]); }
  // the pieces by where they are along x
  let over = 0;
  for (let i = 0; i < section.length; i += 4) over += Math.abs(section[i + 2] - section[i]);
  const size = Math.max(1, Math.min(32768, count >> 1, Math.ceil((8 * count * (x1 - x0)) / (over || 1)))), wide = (x1 - x0) / size || 1, lots = Array.from({ length: size }, () => []), lot = (x) => Math.max(0, Math.min(size - 1, Math.floor((x - x0) / wide)));
  for (let i = 0; i < count; i++) for (let k = lot(Math.min(section[4 * i], section[4 * i + 2]) - GAP), to = lot(Math.max(section[4 * i], section[4 * i + 2]) + GAP); k <= to; k++) lots[k].push(i);
  if (lots.reduce((sum, l) => sum + l.length * l.length, 0) > MANY) return null;
  /** Whether a point is in any body: what goes round it, counted straight up. */
  const isIn = (x, y) => {
    let sum = 0;
    for (const i of lots[lot(x)]) {
      const ax = section[4 * i], bx = section[4 * i + 2];
      if (ax > x === bx > x) continue;
      const ay = section[4 * i + 1];
      if (ay + ((x - ax) / (bx - ax)) * (section[4 * i + 3] - ay) > y) sum += bx > ax ? turns[i] : -turns[i];
    }
    if (sum > 1 || sum < -1) twice = true;
    return x >= x0 && x <= x1 && sum !== 0;
  };
  const asked = new Int32Array(count).fill(-1), out = [];
  let less = false, twice = false;
  for (let i = 0; i < count; i++) {
    const ax = section[4 * i], ay = section[4 * i + 1], bx = section[4 * i + 2], by = section[4 * i + 3], ex = bx - ax, ey = by - ay, l = Math.hypot(ex, ey), low = Math.min(ay, by) - GAP, high = Math.max(ay, by) + GAP;
    // where others cross it, or end at it
    const cuts = [], cut = (d) => { if (d > GAP / 4 && d < l - GAP / 4) cuts.push(d); };
    for (let k = lot(Math.min(ax, bx)), to = lot(Math.max(ax, bx)); k <= to; k++) for (const j of lots[k]) {
      if (asked[j] === i || j === i) continue;
      asked[j] = i;
      const cx = section[4 * j], cy = section[4 * j + 1], dx = section[4 * j + 2], dy = section[4 * j + 3];
      if (Math.max(cy, dy) < low || Math.min(cy, dy) > high) continue;
      const c = ((cy - ay) * ex - (cx - ax) * ey) / l, d = ((dy - ay) * ex - (dx - ax) * ey) / l;   // how far off it
      if (Math.abs(c) < GAP) cut(((cx - ax) * ex + (cy - ay) * ey) / l);
      if (Math.abs(d) < GAP) cut(((dx - ax) * ex + (dy - ay) * ey) / l);
      if (c > 0 !== d > 0) { const t = c / (c - d); cut(((cx + t * (dx - cx) - ax) * ex + (cy + t * (dy - cy) - ay) * ey) / l); }
    }
    cuts.sort((a, b) => a - b);
    const px = -ey / l, py = ex / l;
    for (let k = 0, from = 0; k <= cuts.length; k++) {
      const to = cuts[k] ?? l;
      if (k < cuts.length && to - from < GAP / 4) continue;
      // (not in its middle: that may be just over where two other pieces meet)
      const at = from + 0.4377 * (to - from), mx = ax + (ex * at) / l, my = ay + (ey * at) / l, off = (d) => isIn(mx + d * px, my + d * py), left = off(BESIDE), right = off(-BESIDE);
      if (left && right) less = true;
      else if (left !== right && off(left ? -GAP : GAP)) less = true;
      else if (from === 0 && to === l) out.push(ax, ay, bx, by);
      else out.push(ax + (ex * from) / l, ay + (ey * from) / l, ax + (ex * to) / l, ay + (ey * to) / l);
      from = to;
    }
  }
  return less || twice ? once(out) : null;
}
/** The pieces of a section, of two in one place (bodies that end in one plane) only one. */
function once(pieces) {
  const known = new Map(), out = [], near = (a, b, c, d) => Math.hypot(a - c, b - d) < GAP / 2;
  for (let p = 0; p < pieces.length; p += 4) {
    const [ax, ay, bx, by] = [pieces[p], pieces[p + 1], pieces[p + 2], pieces[p + 3]], i = Math.round((ax + bx) / GAP), j = Math.round((ay + by) / GAP);
    let isNew = true;
    for (let k = i - 1; k <= i + 1 && isNew; k++) for (let l = j - 1; l <= j + 1 && isNew; l++) for (const o of known.get(cellKey(k, l)) ?? []) {
      const [cx, cy, dx, dy] = [out[o], out[o + 1], out[o + 2], out[o + 3]];
      if ((near(ax, ay, cx, cy) && near(bx, by, dx, dy)) || (near(ax, ay, dx, dy) && near(bx, by, cx, cy))) { isNew = false; break; }
    }
    if (!isNew) continue;
    const key = cellKey(i, j), l = known.get(key);
    if (l) l.push(out.length); else known.set(key, [out.length]);
    out.push(ax, ay, bx, by);
  }
  return out;
}
/** Two whole numbers as one, for a Map. */
const cellKey = (i, j) => (i + 2 ** 25) * 2 ** 26 + j + 2 ** 25;
/** The ends of a section's pieces by where they are (outlineFrom asks for both ways). */
const endsOf = new WeakMap();

/**
 * The outline of a section (sectionOf) from the clicked point on, the way x grows (way 1) or falls (-1): its
 * corners [x, y] one after the other, x growing that way, as far as pieces join; null when none is at the point.
 */
export function outlineFrom(section, way) {
  const cell = (v) => Math.round(v / (2 * GAP)), known = endsOf.get(section), ends = known ?? new Map(), used = new Uint8Array(section.length / 4);
  let first = -1, least = GAP;
  for (let i = 0; i < section.length; i += 4) {
    const [ax, ay, bx, by] = [section[i], section[i + 1], section[i + 2], section[i + 3]];
    if (!known) for (const e of [i, i + 2]) { const k = cellKey(cell(section[e]), cell(section[e + 1])), l = ends.get(k); if (l) l.push(e); else ends.set(k, [e]); }
    if (ax * bx > 0 || ax === bx) continue;
    const y = Math.abs(ay + (ax / (ax - bx)) * (by - ay));
    if (y < least) { least = y; first = i; }
  }
  endsOf.set(section, ends);
  if (first < 0) return null;
  const out = [[0, 0]];
  for (let e = way * (section[first + 2] - section[first]) > 0 ? first + 2 : first; ;) {
    used[e >> 2] = 1;
    const x = section[e], y = section[e + 1], cx = cell(x), cy = cell(y);
    out.push([way * x, y]);
    let next = -1, near = GAP;
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) for (const o of ends.get(cellKey(i, j)) ?? []) {
      const d = Math.hypot(section[o] - x, section[o + 1] - y);
      if (!used[o >> 2] && d < near) { near = d; next = o; }
    }
    if (next < 0) return out;
    e = next ^ 2;   // its other end
  }
}

/** Steeper than this against the clicked face (as ROUNDED), a piece of an outline is a side, not the face going on. */
const STEEP = Math.tan((20.5 * Math.PI) / 180);
/** A piece of the face between two sides is a step when it is longer than this (metres). */
const SHELF = 0.02;
/**
 * The sides that come out of a face along its outline (outlineFrom), one after the other: [{ x, y: where it starts, d: how far along the
 * face that is, down: how far out it goes, over the face's level at its start and at the clicked point; web(thick): what hangs there (webOf) }].
 * Steps one after another are sides of their own. Up to where the outline turns back: the element's edge.
 */
export function sidesOut(outline) {
  const out = [];
  let d = 0, side = null, flat = 0;
  for (let i = 1; i < outline.length; i++) {
    const [ax, ay] = outline[i - 1], [bx, by] = outline[i], dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy);
    if (Math.abs(dy) <= STEEP * Math.abs(dx)) {
      if (dx < 0 && l > GAP) break;
      d += l; flat += l;
      if (flat > SHELF) side = null;
      continue;
    }
    if (!side || (dy < 0 && side.down <= 0)) side = { x: ax, y: ay, d, down: 0, from: Math.max(ay, 0), start: i - 1 };
    flat = 0;
    if (by - side.from > side.down) side.down = by - side.from;
    if (side.down > GAP && out.at(-1) !== side) out.push(side);
  }
  for (const s of out) s.web = (thick) => webOf(outline, s.start, s.from, thick);
  return out;
}

/**
 * What comes out of a face at an outline's corner `start`, by more than `thick` over the level `from`: { wide: there, deep: in all, behind: how
 * long the face, or another beside it, is past it }. By the outline alone: a duct in it, or an outer side that leans, is no end of it.
 */
function webOf(outline, start, from, thick) {
  const y = from + thick, cross = (i) => { const [ax, ay] = outline[i - 1], [bx, by] = outline[i]; return ax + ((y - ay) / (by - ay)) * (bx - ax); };
  let i = start + 1, deep = 0, behind = 0;
  while (i < outline.length && outline[i][1] < y) i++;
  if (i >= outline.length) return { wide: 0, deep, behind };
  const near = cross(i);
  for (; i < outline.length && outline[i][1] >= y; i++) deep = Math.max(deep, outline[i][1] - from);
  if (i >= outline.length) return { wide: Infinity, deep, behind };
  const wide = cross(i) - near;
  for (i++; i < outline.length; i++) {
    const dx = outline[i][0] - outline[i - 1][0], dy = outline[i][1] - outline[i - 1][1];
    if (Math.abs(dy) > STEEP * Math.abs(dx)) continue;
    if (dx < -GAP) break;   // back over it: that was the element's edge
    behind += Math.max(0, dx);
  }
  return { wide, deep, behind };
}

/** A wall stands on a face at this angle (40°) or more; what slopes less is no wall. */
const UPRIGHT = Math.tan((40 * Math.PI) / 180);
/** Two pieces that turn less than this from each other (35°, so a pipe of 12 sides is round) may be a curve drawn with chords. */
const GRADUAL = (35 * Math.PI) / 180;
/** What rounds off a wall's foot is no longer than this along the outline (metres); what curves up more slowly is the face itself (the inside of a tank). */
const FILLET = 0.1;
/** A face gone on with past something on it or cut into it is at about the level it had (metres). */
const SAME = 0.1;
/** Just as high or wide as a limit is not more (metres). */
const EVEN = 1e-3;
/**
 * The first wall that stands on a face along its outline (outlineFrom): higher than `low` over where it stands, and not at the element's edge
 * with no more than `edge` of height and width and `nose` of the element past it (a parapet). { x, d: how far along the face its foot is, y:
 * the face's level there }, or null. What is lower (a step, a kerb) is gone past. Its foot may be a haunch, no longer than `edge`. Up to where
 * the outline turns back; none on a round face (a pipe, a column).
 */
export function wallOut(outline, { low, edge, nose }) {
  const wayAt = (i) => Math.atan2(outline[i][1] - outline[i - 1][1], outline[i][0] - outline[i - 1][0]), isBend = (t) => Math.abs(t) > 0.14 && Math.abs(t) <= GRADUAL;
  // the clicked piece is one of several that bend the same way, each about as long as the next
  for (let i = 2, d = outline[1]?.[0]; i + 1 < outline.length; i++) {
    const turn = wayAt(i) - wayAt(i - 1), next = wayAt(i + 1) - wayAt(i), l = Math.hypot(outline[i][0] - outline[i - 1][0], outline[i][1] - outline[i - 1][1]);
    if (Math.abs(turn) < 0.01) { d += l; continue; }
    if (isBend(turn) && isBend(next) && turn * next > 0 && d <= 1.5 * l && l > FILLET / 2) return null;
    break;
  }
  let d = 0, off = 0, foot = null, flat = 0, bow = 0;   // off: how far over the face (a kerb) or under it (a groove) the outline is; bow: how long it has been curving up
  for (let i = 1; i < outline.length; i++) {
    const [ax, ay] = outline[i - 1], [bx, by] = outline[i], dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy), turn = i > 1 ? wayAt(i) - wayAt(i - 1) : 0;
    if (!(turn > -0.01 && turn <= GRADUAL)) bow = 0;
    if (Math.abs(dy) <= STEEP * Math.abs(dx)) {
      if (dx < 0 && l > GAP) return null;
      d += dx < 0 ? -l : l; flat += l;
      if (turn > 0.01) bow += l;
      if (flat > SHELF) foot = null;
      if (Math.abs(off) <= SAME) off = 0;
      continue;
    }
    flat = 0;
    if (dy < 0) foot = null;
    else {
      foot ??= { x: ax, d, y: ay - off, from: Math.max(ay, ay - off), start: i - 1, slope: 0 };
      if (Math.abs(dy) < UPRIGHT * Math.abs(dx)) foot.slope += l;
      else foot.curved ??= bow > FILLET;   // (as it first is upright)
      if (foot.curved === false && foot.slope <= edge && Math.max(by - foot.from, heightAt(outline, foot, ax)) > low + EVEN) {
        const { wide, deep, behind } = webOf(outline, foot.start, foot.from, low);
        if (wide < 0 || wide > edge + EVEN || deep > edge + EVEN || behind > nose) return { x: foot.x, d: foot.d, y: foot.y };
      }
    }
    bow += l;
    off += dy;
    d += dx;
  }
  return null;
}
/** How high over the face what stands at a foot goes straight up, a little way in from x: to the outline's next piece over the foot. */
function heightAt(outline, { from, start }, x) {
  const at = x + EVEN;
  let top = Infinity;
  for (let i = start + 1; i < outline.length; i++) {
    const [ax, ay] = outline[i - 1], [bx, by] = outline[i];
    if (ax > at === bx > at) continue;
    const y = ay + ((at - ax) / (bx - ax)) * (by - ay);
    if (y > outline[start][1] + GAP && y < top) top = y;
  }
  return top < Infinity ? top - from : 0;
}

/** How thick the element is over a point [x, y] of its underside, by its outline: hollows in it count; null when the outline doesn't come back over it. */
export function thickOver(outline, x, y) {
  let top = -Infinity;
  for (let i = 1; i < outline.length; i++) {
    const [ax, ay] = outline[i - 1], [bx, by] = outline[i];
    if (ax > x === bx > x) continue;
    const at = ay + ((x - ax) / (bx - ax)) * (by - ay);
    if (at < y - GAP && at > top) top = at;
  }
  return top > -Infinity ? y - top : null;
}

/** Whether a point lies on a face (faceUnder's), or over or under it. */
export function isOnFace({ p, u, v, tris }, point) {
  const d = point.clone().sub(p), x = d.dot(u), y = d.dot(v);
  for (let i = 0; i < tris.length; i += 9) {
    const ax = tris[i] - x, ay = tris[i + 1] - y, bx = tris[i + 3] - x, by = tris[i + 4] - y, cx = tris[i + 6] - x, cy = tris[i + 7] - y;
    const A = ax * by - ay * bx, B = bx * cy - by * cx, C = cx * ay - cy * ax;
    if (A + B + C !== 0 && ((A >= 0 && B >= 0 && C >= 0) || (A <= 0 && B <= 0 && C <= 0))) return true;
  }
  return false;
}

// ---------- boxes and planes ----------
/** Convex hull of plan points (flat [x0, y0, x1, y1, ...]), anticlockwise, as [[x, y], ...]. */
export function convexHull(flat) {
  const pts = [];
  for (let i = 0; i + 1 < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const h = [];
    for (const p of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  return [...half(pts), ...half(pts.reverse())];
}

/**
 * How far to turn a box so that it fits plan points (flat [x, y, ...]) the tightest: the
 * smallest rectangle around them has a side along an edge of their convex hull. Returns
 * { angle } in radians in (-45, 45] degrees (a box turned by 90 degrees is the same box), its
 * area, and the area of the rectangle along the axes.
 */
export function bestTurn(flat) {
  const hull = convexHull(flat);
  const areaAt = (a) => {
    const c = Math.cos(a), s = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of hull) {
      const u = x * c + y * s, v = -x * s + y * c;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    return (u1 - u0) * (v1 - v0);
  };
  const axisArea = hull.length ? areaAt(0) : 0;
  let best = { angle: 0, area: axisArea, axisArea };
  for (let i = 0; i < hull.length; i++) {
    const [x0, y0] = hull[i], [x1, y1] = hull[(i + 1) % hull.length];
    if (x0 === x1 && y0 === y1) continue;
    let a = Math.atan2(y1 - y0, x1 - x0);
    a -= (Math.PI / 2) * Math.round(a / (Math.PI / 2));       // into [-45, 45] degrees
    if (a <= -Math.PI / 4 + 1e-12) a += Math.PI / 2;
    const area = areaAt(a);
    if (area < best.area - 1e-12) best = { angle: a, area, axisArea };
  }
  return best;
}

/** True when every clipping plane keeps the point (three.js clips negative distances). */
export function keptBy(planes, p, eps = 1e-4) {
  for (const pl of planes) if (pl.distanceToPoint(p) < -eps) return false;
  return true;
}

/** What clipping planes keep of a box, as keptBy its points: true, all of it; false, none; null, a plane goes through it (or planes leave it out only together). */
export function boxKeptBy(planes, { min, max }, eps = 1e-4) {
  let all = true;
  for (const { normal: n, constant } of planes) {
    // the box's corners furthest along the normal and furthest back
    if ((n.x > 0 ? max : min).x * n.x + (n.y > 0 ? max : min).y * n.y + (n.z > 0 ? max : min).z * n.z + constant < -eps) return false;
    if ((n.x > 0 ? min : max).x * n.x + (n.y > 0 ? min : max).y * n.y + (n.z > 0 ? min : max).z * n.z + constant < -eps) all = false;
  }
  return all || null;
}
