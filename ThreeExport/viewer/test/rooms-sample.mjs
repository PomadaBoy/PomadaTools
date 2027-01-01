// A small model for the Areas' tests: walls with windows, and elements standing against a wall,
// crossing one or just beside it. Metres, y up, as the page has it; written as a .glb.
import { triangles } from '../src/sketch.js';
import { writeGlb } from '../src/ifc/glbwrite.js';

export const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** An outline in x-y (anticlockwise) with holes, pulled out from z0 to z1: { positions, normals, indices }. */
export function prism(outline, holes, z0, z1) {
  const pos = [], nor = [], back = holes.map((h) => [...h].reverse());
  const push = (n, ...pts) => { for (const p of pts) { pos.push(...p); nor.push(...n); } };
  const { all, tris } = triangles(outline, back);
  for (const [a, b, c] of tris) {
    push([0, 0, 1], [...all[a], z1], [...all[b], z1], [...all[c], z1]);
    push([0, 0, -1], [...all[a], z0], [...all[c], z0], [...all[b], z0]);
  }
  for (const r of [outline, ...back]) r.forEach((a, i) => {
    const b = r[(i + 1) % r.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l, 0];
    push(n, [...a, z0], [...b, z0], [...b, z1], [...a, z0], [...b, z1], [...a, z1]);
  });
  return { positions: new Float32Array(pos), normals: new Float32Array(nor), indices: Uint32Array.from(pos.length / 3 ? Array.from({ length: pos.length / 3 }, (_, i) => i) : []) };
}
export const box = (x0, y0, z0, x1, y1, z1) => prism(rect(x0, y0, x1, y1), [], z0, z1);
/** An outline in plan ([[x, z], ...], anticlockwise in x and -z) from y0 up to y1. */
export function plan(outline, y0, y1) {
  const g = prism(outline.map(([x, z]) => [x, -z]), [], y0, y1);
  const lay = (a) => a.map((_, i) => (i % 3 === 0 ? a[i] : i % 3 === 1 ? a[i + 1] : -a[i - 1]));   // (x, y, z) -> (x, z, -y)
  return { positions: lay(g.positions), normals: lay(g.normals), indices: g.indices };
}

/**
 * The long wall's front is at z = 0, 12 x 3 m, with a window of 1.2 and one of 3 m². Against it: a
 * partition (0.2 wide, all its height), a beam's end under its top (0.15 m²), a column 8 mm in
 * front of it, and a pipe through it. Beside it two walls that cross, their tops in one plane.
 */
export const ROOMS = [
  { name: 'Long wall', category: 'Walls', solid: prism(rect(0, 0, 12, 3), [rect(1, 1, 2.2, 2), rect(8, 1, 10, 2.5)], -0.3, 0) },
  { name: 'Partition', category: 'Walls', solid: box(5, 0, 0, 5.2, 3, 4) },
  { name: 'Beam', category: 'Structural Framing', solid: box(2.9, 2.5, 0, 3.2, 3, 4) },
  { name: 'Column', category: 'Structural Columns', solid: box(6.5, 0, 0.008, 6.8, 3, 0.308) },
  { name: 'Pipe', category: 'Pipes', solid: box(11, 1, -1, 11.1, 1.1, 1) },
  { name: 'Wall along', category: 'Walls', solid: box(14, 0, 0, 20, 3, 0.3) },
  { name: 'Wall across', category: 'Walls', solid: box(17, 0, -2, 17.3, 3, 2) },
];

/** The model as a .glb, all of it or the elements given (one of several materials: solids: [[solid, material], ...] in place of solid; matrix: where it is put, 16 numbers); changed: what a newer version has instead, by name. */
export function roomsGlb({ elements = ROOMS, name = 'Rooms', changed = {} } = {}) {
  const list = elements.map((e) => ({ ...e, ...changed[e.name] })).filter((e) => e.solid || e.solids);
  const solidsOf = (e) => e.solids ?? [[e.solid, 'Concrete']], names = [...new Set(['Concrete', ...list.flatMap((e) => solidsOf(e).map(([, m]) => m))])], first = [];
  list.reduce((n, e, i) => { first[i] = n; return n + solidsOf(e).length; }, 0);
  const { glb } = writeGlb({
    name, rootExtras: { document: name, revitOffsetMetres: [0, 0, 0] },
    geometries: list.flatMap((e) => solidsOf(e).map(([s]) => s)), materials: names.map((n) => ({ name: n, rgb: [190, 190, 185], alpha: 1 })),
    elements: list.map((e, i) => ({
      name: e.name, category: e.category, parts: solidsOf(e).map(([, m], k) => ({ geometry: first[i] + k, material: names.indexOf(m), matrix: e.matrix ?? null })),
      extras: { id: e.id ?? 100 + ROOMS.findIndex((x) => x.name === e.name), uniqueId: `rooms-${e.name}`, category: e.category, type: e.type ?? e.name, level: 'L1', materials: [...new Set(solidsOf(e).map(([, m]) => m))], params: e.params ?? {}, paramNumbers: e.numbers ?? {}, ...e.more },
    })),
  });
  return glb;
}
