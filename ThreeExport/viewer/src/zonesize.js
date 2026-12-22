// What a Zone's label and its row say about its size (viewer.js): how far what is in it reaches
// along it, and how much of the faces on the plane a sketch was drawn on is in it. Measured on the
// shapes themselves, as built: the boxes around them reach further when they stand askew.
//
// items: the Parts and the whole Elements in the Zone (records with meshes, lines, offset, box0).
// Testable in Node.
import * as THREE from 'three';
import { asBuiltSolid, numbers } from './partscene.js';
import { normalOf, pieceLength } from './sketch.js';
import { stationOf } from './stations.js';

/** A triangle this near a sketch's plane (metres), facing its way within this (the cosine of 1°), is on it. */
const ON_FACE = 0.005, FACING = Math.cos(Math.PI / 180);
/** A way this near square to x or z runs along the other: the boxes tell as much. */
const ALONG = 1e-9;

const kept = new WeakMap();   // an item's meshes -> Map: what was asked -> { at: where it was, value }
/** What `make` says of the item, worked out once while its meshes and where it is stay the same. */
function once(item, what, make) {
  let all = kept.get(item.meshes);
  if (!all) kept.set(item.meshes, all = new Map());
  const at = `${item.box0.min.toArray()} ${item.box0.max.toArray()}`, had = all.get(what);
  if (had?.at === at) return had.value;
  const value = make();
  all.set(what, { at, value });
  return value;
}

/** How far the item reaches along f(x, y, z), at its own corners: [from, to]. */
function span(item, f) {
  const p = new THREE.Vector3();
  let lo = Infinity, hi = -Infinity;
  for (const m of [...item.meshes, ...(item.lines ?? [])]) {
    const a = numbers(m.geometry.getAttribute('position')) ?? [];
    for (let i = 0; i + 2 < a.length; i += 3) {
      p.set(a[i], a[i + 1], a[i + 2]).applyMatrix4(m.matrixWorld).sub(item.offset);
      const t = f(p.x, p.y, p.z);
      if (t < lo) lo = t;
      if (t > hi) hi = t;
    }
  }
  return [lo, hi];
}
/** The same at the corners of its box, for a way along the axes. */
function boxSpan({ box0: { min, max } }, f) {
  const at = [min.x, max.x].flatMap((x) => [min.y, max.y].flatMap((y) => [min.z, max.z].map((z) => f(x, y, z))));
  return [Math.min(...at), Math.max(...at)];
}

/** How far the items reach along f, kept between the Zone's ends (null: open); null for nothing. */
function reach(items, spanOf, lo, hi) {
  let a = Infinity, b = -Infinity;
  for (const item of items) { const [from, to] = spanOf(item); a = Math.min(a, from); b = Math.max(b, to); }
  const l = Math.min(hi ?? Infinity, b) - Math.max(lo ?? -Infinity, a);
  return Number.isFinite(l) && l > 0 ? l : null;
}
/** Along a level way (ux, uz). */
function reachAlong(items, [ux, uz], lo, hi) {
  const f = (x, y, z) => ux * x + uz * z;
  const square = Math.abs(ux) < ALONG || Math.abs(uz) < ALONG;
  return reach(items, square ? (i) => boxSpan(i, f) : (i) => once(i, `${ux},${uz}`, () => span(i, f)), lo, hi);
}

/**
 * How long a Zone is (metres): a sketched piece's own length (sketch.js pieceLength); else how
 * far the items reach within it: along its line or its axis, the longer way in a box's plan, or
 * up between two heights. null when nothing tells it.
 */
export function zoneLength(z, items) {
  if (z.kind === 'sketch') return pieceLength(z.plane, z.outline);
  if (z.kind === 'heights') return reach(items, (i) => [i.box0.min.y, i.box0.max.y], z.from, z.to);
  if (z.kind === 'segment') {
    const at = z.dir[0] * z.origin[0] + z.dir[1] * z.origin[1];
    return reachAlong(items, z.dir, z.from == null ? null : at + z.from, z.to == null ? null : at + z.to);
  }
  if (z.kind === 'stations') {
    const stations = [0];
    for (let i = 1; i < z.path.length; i++) stations.push(stations[i - 1] + Math.hypot(z.path[i][0] - z.path[i - 1][0], z.path[i][1] - z.path[i - 1][1]));
    const axis = { path: z.path, stations };
    return reach(items, (i) => once(i, z.path, () => span(i, (x, y, w) => stationOf(axis, [x, w])?.station ?? NaN)), 0, stations.at(-1));
  }
  if (z.kind === 'box') {
    // in the box's own frame: world = R(angle) * local, turned about +Y as three.js turns (zones.js)
    const c = Math.cos(z.angle ?? 0), s = Math.sin(z.angle ?? 0);
    return Math.max(reachAlong(items, [c, -s], z.min[0], z.max[0]) ?? 0, reachAlong(items, [s, c], z.min[2], z.max[2]) ?? 0) || null;
  }
  return null;
}

/**
 * How much of the faces on the plane a sketched Zone was drawn on is in it, m²: a shape drawn past
 * the face counts only where there is one, on every Element it divides. 0 when none is.
 */
export function faceArea(z, items) {
  const n = normalOf(z.plane), d = n[0] * z.plane.origin[0] + n[1] * z.plane.origin[1] + n[2] * z.plane.origin[2];
  const off = (x, y, w) => n[0] * x + n[1] * y + n[2] * w - d;
  let sum = 0;
  for (const item of items) {
    const [lo, hi] = boxSpan(item, off);
    if (lo > ON_FACE || hi < -ON_FACE || !item.meshes.length) continue;   // clear of the plane
    sum += once(item, `face ${n} ${d}`, () => {
      const { s: { p, t }, c } = asBuiltSolid(item), P = (i) => [p[3 * i] + c.x, p[3 * i + 1] + c.y, p[3 * i + 2] + c.z];
      let area = 0;
      for (let k = 0; k < t.length; k += 3) {
        const [a, b, e] = [P(t[k]), P(t[k + 1]), P(t[k + 2])];
        if ([a, b, e].some((q) => Math.abs(off(...q)) > ON_FACE)) continue;
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [e[0] - a[0], e[1] - a[1], e[2] - a[2]];
        const x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...x);
        if (x[0] * n[0] + x[1] * n[1] + x[2] * n[2] >= FACING * l) area += l / 2;
      }
      return area;
    });
  }
  return sum;
}
