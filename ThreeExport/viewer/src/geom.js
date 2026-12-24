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

/**
 * The direction of the clicked face's edge nearest to p: the laser measures along and square
 * to it, so it follows the element, not the project grid.
 *   corners(i) -> Vector3   the i-th triangle corner of the mesh, in world space
 *   count                   number of corners (3 per triangle)
 *   n, p                    the face's unit normal and the clicked point
 * The face is every triangle of the mesh in the clicked plane; its edges are the triangle
 * edges used once (shared ones are diagonals inside the face). Edges that go on from each other
 * with a small turn (a curve drawn with chords) count as one. One shorter than a fifth of the
 * longest is skipped, so a small notch or chamfer doesn't decide. null when none is found.
 */
export function faceEdgeDirection(corners, count, n, p, planeTol = 1e-3) {
  const key = (v) => `${Math.round(v.x * 1e4)},${Math.round(v.y * 1e4)},${Math.round(v.z * 1e4)}`;
  const edges = new Map();
  const e1 = new Vector3(), e2 = new Vector3(), tn = new Vector3();
  for (let i = 0; i + 2 < count; i += 3) {
    const a = corners(i), b = corners(i + 1), c = corners(i + 2);
    tn.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
    const len = tn.length();
    if (len < 1e-12) continue;
    if (Math.abs(tn.dot(n)) / len < 0.9995) continue;                  // not parallel to the face
    if (Math.abs(n.dot(e1.subVectors(a, p))) > planeTol) continue;     // another plane
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const ku = key(u), kv = key(v);
      const k = ku < kv ? `${ku}|${kv}` : `${kv}|${ku}`;
      const edge = edges.get(k);
      if (edge) edge.count++; else edges.set(k, { count: 1, u: u.clone(), v: v.clone() });
    }
  }
  const outline = [...edges.values()].filter((e) => e.count === 1);
  if (!outline.length) return null;
  const lengths = curveLengths(outline, key), longest = Math.max(...lengths);
  let best = null, bestD = Infinity;
  const q = new Vector3(), d = new Vector3();
  for (const [i, e] of outline.entries()) {
    if (lengths[i] < longest * 0.2) continue;
    // distance from p to the segment
    d.subVectors(e.v, e.u);
    const t = Math.max(0, Math.min(1, q.subVectors(p, e.u).dot(d) / d.lengthSq()));
    const dist = q.copy(e.u).addScaledVector(d, t).distanceTo(p);
    if (dist < bestD) { bestD = dist; best = e; }
  }
  const dir = new Vector3().subVectors(best.v, best.u);
  dir.addScaledVector(n, -dir.dot(n));                                 // in the face plane
  return dir.lengthSq() > 1e-12 ? dir.normalize() : null;
}

/** The least turn between two edges that is a corner, not a curve drawn with chords: its cosine (25°, so a column with 16 sides is round). */
const CORNER = Math.cos((25 * Math.PI) / 180);
/** For every edge ({ u, v }) of an outline: how long the curve is that it is a chord of; its own length when it is straight on its own. key(point): the same for points at one place. */
function curveLengths(edges, key) {
  const ends = new Map(), of = edges.map((_, i) => i), root = (i) => { while (of[i] !== i) i = of[i] = of[of[i]]; return i; };
  edges.forEach((e, i) => { for (const p of [e.u, e.v]) { const k = key(p), at = ends.get(k); if (at) at.push(i); else ends.set(k, [i]); } });
  const away = (e, k) => (key(e.u) === k ? new Vector3().subVectors(e.v, e.u) : new Vector3().subVectors(e.u, e.v)).normalize();
  for (const [k, at] of ends) if (at.length === 2 && -away(edges[at[0]], k).dot(away(edges[at[1]], k)) > CORNER) of[root(at[0])] = root(at[1]);
  const sums = new Map();
  edges.forEach((e, i) => { const r = root(i); sums.set(r, (sums.get(r) ?? 0) + e.u.distanceTo(e.v)); });
  return edges.map((_, i) => sums.get(root(i)));
}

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
