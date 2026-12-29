// What the table of Areas (areas-table.mjs), the random tests of them (areas-random.mjs) and arearules.test.mjs share: numbers thrown from a seed, solids moved and turned
// in a newer version, which Area has a place. On the card itself with a stand-in for the page (areas-card.mjs); made-up solids only.
import { isOnFace } from '../src/facecut.js';
import { onTriangle } from '../src/faces.js';
import { to2 } from '../src/sketch.js';
import { slab } from './areas-card.mjs';
import { prism } from './rooms-sample.mjs';

export const ALL = { by: null };
export const round1 = (x) => Math.round(x * 10) / 10, round2 = (x) => Math.round(x * 100) / 100;

/** Numbers that look random and are the same each time for one seed: rnd() from 0 to 1, pick(list), int(a, b) with both ends, tenth(a, b) to 0.1. */
export function dice(seed) {
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 5; i++) rnd();   // (the first ones of seeds near each other are near each other too)
  return { rnd, pick: (list) => list[Math.floor(rnd() * list.length)], int: (a, b) => a + Math.floor(rnd() * (b - a + 1)), tenth: (a, b) => round1(a + rnd() * (b - a)) };
}

/** Where a point ([x, y, z]) goes that is turned about the origin (degrees) and then moved along x. */
export function goes(deg, dx = 0) {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return ([x, y, z]) => [c * x - s * z + dx, y, s * x + c * z];
}
/** A solid turned and moved so. */
export function put(x, deg, dx = 0) {
  const each = (list, f) => { const out = Float32Array.from(list); for (let i = 0; i < out.length; i += 3) out.set(f([list[i], list[i + 1], list[i + 2]]), i); return out; };
  return { ...x, solid: { ...x.solid, positions: each(x.solid.positions, goes(deg, dx)), normals: each(x.solid.normals, goes(deg)) } };
}

/** An upright body on rectangles ([x0, z0, x1, z1]) of a plan, each corner put elsewhere by at ([u, v]) => [x, z]: a slab with openings, or a wall, standing turned from the start. */
export function plate(at, ends, openings = [], { y0 = 0, y1 = 2, name = slab.name, category = slab.category } = {}) {
  const ring = ([a, b, c, d]) => [[a, d], [c, d], [c, b], [a, b]].map(at).map(([x, z]) => [x, -z]), g = prism(ring(ends), openings.map(ring), y0, y1);
  const lay = (list) => list.map((_, i) => (i % 3 === 0 ? list[i] : i % 3 === 1 ? list[i + 1] : -list[i - 1]));
  return { name, category, solid: { positions: lay(g.positions), normals: lay(g.normals), indices: g.indices } };
}

/** The ids of the Areas that have a point ([x, y, z]) of an Element's side. */
export function whoHas(o, q) {
  const tol = 2e-3;
  return o.items.all.filter((a) => {
    const p = [q[0] - a._c.x, q[1] - a._c.y, q[2] - a._c.z];
    if (!a.face.flat) { const s = solidOf(a); return a.face.ids.some((f) => onTriangle(s, f, p, null, tol)); }
    const { plane } = a.face.flat, off = p.reduce((t, v, i) => t + (v - plane.origin[i]) * a.face.normal[i], 0);
    return Math.abs(off) < tol && isOnFace(a.face, to2(plane, p));
  }).map((a) => a.id).sort();
}
/** The solid the triangles of an Area's curved face are of. */
export const solidOf = (a) => a.mark.pieces?.find((z) => z.face === a.face)?.s ?? a._s;

/** Places ([x, z]) all over the slab's top, so far apart; none on a line drawn at a whole 0.1 m. */
export function places(dx, dz, [x0, z0, x1, z1] = [0, 0, 10, 10]) {
  const out = [];
  for (let x = x0 + 0.1213; x < x1; x += dx) for (let z = z0 + 0.1117; z < z1; z += dz) out.push([x, z]);
  return out;
}
/** Which Areas have each place of the slab's top, 2 m up: a list of ids each. at: where the place is now. */
export const having = (o, list, at = (q) => q) => { const tops = o.items.all.filter((a) => a.of.d.type === 'slab' && a.face.normal[1] > 0.9); return list.map((q) => { const [x, z] = at(q); return tops.filter((a) => isOnFace(a.face, to2(a.face.flat.plane, [x - a._c.x, 2 - a._c.y, z - a._c.z]))).map((a) => a.id); }); };

const byId = (a, b) => (a[0] < b[0] ? -1 : 1);
/** All there is to know of the Areas: what each has (m², kg), those not counted, every value kept, and of each its type, whether it is a shape, cut by elements, split. */
export const state = (o) => [o.now().sort(byId), o.lost(), JSON.parse(o.kept()), o.areas.list.map((a) => [a.id, a.type, !!a.shape, a.by ?? '', !!a.split]).sort(byId)];
/** Whether two such are the same, numbers to within by. */
export const same = (x, y, by = 0.011) => (Array.isArray(x) && Array.isArray(y) ? x.length === y.length && x.every((v, i) => same(v, y[i], by)) : typeof x === 'number' && typeof y === 'number' ? Math.abs(x - y) < by : x === y);
