// The table of Areas (issue 86): every kind of Area against every change in a newer version. Right is: each place of the Element that is still there has the
// Area it had before. The slab is 11 x 8 m, the wall a quarter of a round of 5 m, 3 m high. areastable.test.mjs has each cell as a test; to see them all, with
// how much of each is wrong (and * where the card says that an Area is not counted), before and after a change of the code:   node test/areas-table.mjs
import { BY, inBodies, rect, scene, slabOf, wall } from './areas-card.mjs';
import { MANY, curvedWall, shell } from './round-sample.mjs';
import { ALL, goes, put, whoHas } from './areas-tools.mjs';

const L = 11, W = 8, STRIP = Math.PI / 2 / MANY;
/** How the Element stands in the newer version: turned (degrees), moved (m). */
const WAYS = { 'at its place': [0, 0], moved: [0, 3.3], 'turned 20°': [20, 0], 'turned 90°': [90, 0] };
const PART = [{ kind: 'heights', from: 1, to: 9 }], BAND = [{ kind: 'heights', from: 1, to: 2 }];

const slotted = (to) => inBodies(slabOf([0, 0, 6, W]), slabOf([6.5, 0, to, W]));
/** What else changes on the slab: the newer one, and whether a place ([x, z]) is still there. */
const SLAB = {
  'nothing else': [() => slabOf([0, 0, L, W]), () => true],
  'small opening': [() => slabOf([0, 0, L, W], [[6, 3, 7, 4]]), ([x, z]) => !(x > 6 && x < 7 && z > 3 && z < 4)],
  'opening right across': [() => slabOf([0, 0, L, W], [[6, 0.5, 7, 7.5]]), ([x, z]) => !(x > 6 && x < 7 && z > 0.5 && z < 7.5)],
  'slot right through': [() => slotted(L), ([x]) => !(x > 6 && x < 6.5)],
  longer: [() => slabOf([0, 0, L + 2, W]), () => true],
  'longer + opening': [() => slabOf([0, 0, L + 2, W], [[6, 3, 7, 4]]), ([x, z]) => !(x > 6 && x < 7 && z > 3 && z < 4)],
  'longer + slot': [() => slotted(L + 2), ([x]) => !(x > 6 && x < 6.5)],
};
/** Kinds of Areas on the slab: what else stands there, the Zones, how it is marked. */
const ON_SLAB = {
  'whole face': [[], [], (o) => o.click(2.1, 2.2, ALL)],
  'cut by elements': [[wall(9)], [], (o) => o.click(2.1, 2.2, BY)],
  'strip between lines': [[], [], (o) => { o.click(2.1, 2.2, ALL); o.lines('a1', [[[0, 2], [L, 2]], [[0, 6], [L, 6]]]); }],
  'drawn shape': [[], [], (o) => { o.draw([5, 2.6], [rect(4, 2, 8.5, 6)], ALL); o.click(1, 1, ALL); }],
  'on a Part': [[], PART, (o) => o.click(2.1, 2.2, ALL)],
  'split at zones': [[], PART, (o) => o.click(2.1, 2.2, { by: null, split: true })],
  'a side of it': [[], [], (o) => o.clickAt([3, 1, 0], [0, 0, -1], ALL)],
};
/** The places looked at: { q: [x, y, z], in: as the change asks for it }. */
function slabPlaces(kind) {
  const out = [];
  if (kind === 'a side of it') for (let x = 0.31; x < L; x += 0.5) for (const y of [0.4, 1.6]) out.push({ q: [x, y, 0], in: [x, 1] });
  else for (let x = 0.24; x < L; x += 0.37) for (let z = 0.17; z < W; z += 0.39) out.push({ q: [x, 2, z], in: [x, z] });
  return out;
}

const LEVELS = [0, 0.5, 1, 1.5, 2, 2.5, 3], inSmall = (i, y) => i >= 10 && i < 13 && y > 1 && y < 1.5, inAcross = (i, y) => i >= 10 && i < 13 && y > 0.5 && y < 2.5;
/** The same for the wall: the one before, the newer one, whether a place ([strip, height]) is still there. */
const whole = () => shell(LEVELS, () => true), WALL = {
  'nothing else': [whole, whole, () => true],
  'small opening': [whole, () => shell(LEVELS, (i, y) => !inSmall(i, y)), ([i, y]) => !inSmall(i, y)],
  'opening right across': [whole, () => shell(LEVELS, (i, y) => !inAcross(i, y)), ([i, y]) => !inAcross(i, y)],
  'slot right through': [curvedWall, () => curvedWall([[0, 10, 0, 3], [11, MANY, 0, 3]]), ([i]) => i !== 10],
  longer: [curvedWall, () => curvedWall([[0, MANY + 6, 0, 3]]), () => true],
  'longer + slot': [curvedWall, () => curvedWall([[0, 10, 0, 3], [11, MANY + 6, 0, 3]]), ([i]) => i !== 10],
};
const ON_WALL = { 'whole side': [[], false, false], 'on a Part': [BAND, false, false], 'split at zones': [BAND, true, false], 'inside of it': [[], false, true] };   // Zones, split, inside
function wallPlaces(inside) {
  const out = [], d = (inside ? 4.7 : 5) * Math.cos(STRIP / 2);
  for (let i = 0; i < MANY; i++) for (let y = 0.23; y < 3; y += 0.25) { const t = STRIP * (i + 0.5); out.push({ q: [d * Math.cos(t), y, d * Math.sin(t)], in: [i, y] }); }
  return out;
}

/** One cell: how much of what is still there has not the Area it had, 0 to 1, and whether the card says that an Area is not counted. */
async function cell(o, all, solids, isThere, way) {
  const was = all.map(({ q }) => whoHas(o, q).join());
  if (!was.some(Boolean)) throw new Error('nothing is marked');
  await o.replace(solids.map((x) => put(x, ...way)));
  const go = goes(...way), still = all.flatMap((p, i) => (isThere(p.in) ? [i] : []));
  return { wrong: still.filter((i) => whoHas(o, go(all[i].q)).join() !== was[i]).length / still.length, told: o.lost().length > 0 };
}

/** All of the table: { face, kind, way, change, name, run } each. */
export const CELLS = [
  ...Object.entries(ON_SLAB).flatMap(([kind, [stands, zones, mark]]) => Object.entries(WAYS).flatMap(([way, by]) => Object.entries(SLAB).map(([change, [solid, isThere]]) => ({ face: 'flat', kind, way, change, async run() {
    const o = await scene([slabOf([0, 0, L, W]), ...stands], zones);
    mark(o);
    return cell(o, slabPlaces(kind), [solid(), ...stands], isThere, by);
  } })))),
  ...Object.entries(ON_WALL).flatMap(([kind, [zones, split, inside]]) => Object.entries(WAYS).flatMap(([way, by]) => Object.entries(WALL).map(([change, [before, solid, isThere]]) => ({ face: 'curved', kind, way, change, async run() {
    const o = await scene([before()], zones), t = STRIP * 3.4, m = STRIP * 3.5, d = inside ? 4.7 : 5, s = inside ? -1 : 1;
    o.clickAt([d * Math.cos(t), 1.3, d * Math.sin(t)], [s * Math.cos(m), 0, s * Math.sin(m)], { by: null, on: 'curved', split });
    return cell(o, wallPlaces(inside), [solid()], isThere, by);
  } })))),
].map((c) => ({ ...c, name: `${c.face}, ${c.kind}, ${c.way}: ${c.change}` }));

if (import.meta.main) {
  for (const face of ['flat', 'curved']) {
    const rows = {};
    for (const c of CELLS.filter((x) => x.face === face)) { const { wrong, told } = await c.run(); (rows[`${c.kind}, ${c.way}`] ??= {})[c.change] = wrong ? `${Math.max(1, Math.round(100 * wrong))}%${told ? ' *' : ''}` : 'right'; }
    console.log(face);
    console.table(rows);
  }
}
