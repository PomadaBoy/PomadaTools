// Zones where the quantities came out wrong (a review, December 22, 2026), each on a shape made for
// it, cut as the page cuts it (src/partscene.js): an Element cut into separate bits, each in the
// Zone it is in; a sketch's outer edges on the Elements it was not drawn on; solids that face in;
// how long a Zone is and how much of the faces is in it, for its label (src/zonesize.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Parts } from '../src/partscene.js';
import { faceOf, sketchPieces, to2 } from '../src/sketch.js';
import { solidOf, volume, isClosed, bitsOf, facingOut } from '../src/split.js';
import { zoneLength, faceArea } from '../src/zonesize.js';
import { splitStations, axisPlan } from '../src/stations.js';
import { prism, rect } from './rooms-sample.mjs';

const near = (a, b, tol = 1e-4) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
/** The same shape with its triangles and normals looking the other way. */
const insideOut = (g) => ({ positions: g.positions, normals: g.normals.map((x) => -x), indices: Uint32Array.from(g.indices, (_, i) => g.indices[i % 3 === 0 ? i : i % 3 === 1 ? i + 1 : i - 1]) });
/** Shapes ({ positions, normals, indices }) as one solid. */
const solid = (...shapes) => solidOf(shapes.map((g) => ({ positions: g.positions, normals: g.normals, index: g.indices })));

/** An Element of these shapes, a mesh each, as the page keeps it. */
function element(key, ...shapes) {
  const obj = new THREE.Group();
  const meshes = shapes.map((g) => {
    const b = new THREE.BufferGeometry();
    b.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
    b.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(g.normals), 3));
    b.setIndex(new THREE.BufferAttribute(g.indices, 1));
    return new THREE.Mesh(b, new THREE.MeshStandardMaterial());
  });
  obj.add(...meshes);
  obj.updateMatrixWorld(true);
  return { key, d: { id: key, category: 'Floors' }, obj, meshes, box0: new THREE.Box3().setFromObject(obj, true), offset: new THREE.Vector3(), model: null };
}

/**
 * The Zones of lines ({ pts: [[x, y], ...], closed }) drawn on the face of e at point at ([x, y]) of its front
 * (z = 0), as Finish makes them; only: the keys they cut (null: All).
 */
function sketchOn(e, lines, { at = [0.5, 0.5], only = [e.key] } = {}) {
  const s = solidOf(e.meshes.map((m) => ({ positions: m.geometry.getAttribute('position').array, normals: m.geometry.getAttribute('normal').array, index: m.geometry.index.array })));
  const face = faceOf(s, [...at, 0], [0, 0, 1]);
  const drawn = lines.map(({ pts, closed = false }) => ({ points: pts.map(([x, y]) => to2(face.plane, [x, y, 0])), closed }));
  return sketchPieces(face, drawn).pieces.map((x, i) => ({
    id: `z${i + 1}`, name: `Zone ${i + 1}`, kind: 'sketch', plane: face.plane, outline: x.outline, holes: x.holes, area: x.area, lines: drawn, on: e.key, only,
  }));
}

/** What each Zone gets of an Element, m³ (its thickness 1 m: m² too): { z1: …, none: … }; one not cut: all of it where it is. */
async function cut(zones, e, others = []) {
  const parts = new Parts();
  await parts.update(zones, [e, ...others]);
  const of = (x) => (x.parts?.length ? Object.fromEntries(x.parts.map((p) => [p.zone ?? 'none', +p.d.volume_m3.toFixed(4)])) : { [x.zone ?? 'none']: 'whole' });
  return [e, ...others].map(of);
}
const slab = (outline, holes = []) => prism(outline, holes, -1, 0);
/** The m² of the pieces drawn, by Zone. */
const drawn = (zones) => Object.fromEntries(zones.map((z) => [z.id, +z.area.toFixed(4)]));

// ---------- separate bits ----------
const U = [[0, 0], [20, 0], [20, 12], [15, 12], [15, 4], [5, 4], [5, 12], [0, 12]];

test('a line across one leg of a U: the other leg, cut along the same plane, stays with the rest', async () => {
  const e = element('a', slab(U)), zs = sketchOn(e, [{ pts: [[-1, 8], [6, 8]] }]);
  assert.deepEqual(Object.values(drawn(zs)).sort((a, b) => a - b), [20, 140]);
  assert.deepEqual((await cut(zs, e))[0], drawn(zs));
});

test('a joint that steps at a shaft: each Zone gets what is drawn', async () => {
  const e = element('a', slab(rect(0, 0, 20, 12), [rect(5, 3, 9, 8)]));
  for (const y of [7, 5.5]) {
    const zs = sketchOn(e, [{ pts: [[-1, 5], [6, 5]] }, { pts: [[8, y], [21, y]] }]);
    assert.equal(zs.length, 2);
    assert.deepEqual((await cut(zs, e))[0], drawn(zs));
  }
});

test('a rectangle that ends in a shaft, and a level line from a wall\'s end to its door, cut too', async () => {
  const e = element('a', slab(rect(0, 0, 20, 12), [rect(5, 3, 9, 8)]));
  const zs = sketchOn(e, [{ pts: [[1, 4], [7, 4], [7, 6], [1, 6]], closed: true }]);
  const small = zs.find((z) => z.area < 20).id, big = zs.find((z) => z.area > 20).id;
  assert.deepEqual((await cut(zs, e))[0], { [small]: 8, [big]: 212 }, 'the shape as drawn is 12 m², 8 of it on the slab');

  const w = element('w', slab([[0, 0], [4, 0], [4, 2.1], [5, 2.1], [5, 0], [12, 0], [12, 3], [0, 3]]));
  const line = sketchOn(w, [{ pts: [[-1, 1], [4.5, 1]] }]);
  assert.deepEqual(Object.values(drawn(line)).sort((a, b) => a - b), [4, 29.9]);
  assert.deepEqual((await cut(line, w))[0], drawn(line));
});

test('an Element of several solids: a station in the joint between two, a rectangle round one of them', async () => {
  // along x: solids to 9.975 and from 10.025, the station at 10
  const e = element('a', prism(rect(0, 0, 9.975, 1), [], -5, 5), prism(rect(10.025, 0, 30, 1), [], -5, 5));
  const band = (id, from, to, a, b) => ({ id, name: id, kind: 'stations', axis: 'A', from, to, path: [[a, 0, 0], [b, 0, 0]], width: [6, 6], only: null });
  const [got] = await cut([band('z1', null, 10, -1, 10), band('z2', 10, null, 10, 31)], e);
  near(got.z1, 99.75);
  near(got.z2, 199.75);

  const pads = element('p', slab(rect(0, 0, 4, 4)), slab(rect(6, 0, 16, 4)));
  const zs = sketchOn(pads, [{ pts: [[-1, -1], [5, -1], [5, 5], [-1, 5]], closed: true }]);
  assert.deepEqual((await cut(zs, pads))[0], { z1: 16, none: 40 }, 'the other is outside every Zone');
});

test('bits: what hangs together is one, over cracks and T-junctions too; a hollow is of the solid around it', () => {
  const a = prism(rect(0, 0, 4, 4), [], 0, 4), b = prism(rect(6, 0, 8, 4), [], 0, 4), hollow = insideOut(prism(rect(1, 1, 2, 2), [], 1, 2));
  const s = solid(a, b, hollow);
  near(volume(s), 64 + 32 - 1);
  assert.deepEqual(bitsOf(s).map((x) => +volume(x).toFixed(4)).sort((x, y) => x - y), [32, 63]);
  assert.ok(bitsOf(s).every((x) => isClosed(x)));
  const only = solid(a);
  assert.equal(bitsOf(only)[0], only, 'one bit: itself');
  // the +z face 0.3 mm off the others, its corners no one's: still one
  const off = { ...a, positions: a.positions.map((x, i) => (i % 3 === 1 && a.normals[i + 1] === 1 ? x + 0.0003 : x)) };
  assert.equal(isClosed(solid(off), 0), false);
  assert.equal(bitsOf(solid(off)).length, 1);
  assert.equal(bitsOf(solid(off, b)).length, 2);
});

test('a solid beside the face drawn on (a kerb) goes with the pieces along it, cut where the line runs; a Zone removed leaves its side in none', async () => {
  // a deck 10 × 6 with a kerb 0.4 wide along its far edge, 5 mm off it and standing higher
  const e = element('a', slab(rect(0, 0, 10, 6)), prism(rect(0, 6.005, 10, 6.405), [], -1, 1));
  const zs = sketchOn(e, [{ pts: [[4, -1], [4, 7]] }]), left = zs.find((z) => z.area < 30).id, right = zs.find((z) => z.area > 30).id;
  assert.deepEqual((await cut(zs, e))[0], { [left]: 24 + 4 * 0.4 * 2, [right]: 36 + 6 * 0.4 * 2 });
  assert.deepEqual((await cut(zs.filter((z) => z.id === left), e))[0], { [left]: 24 + 4 * 0.4 * 2, none: 36 + 6 * 0.4 * 2 });
  // of the U, only the left leg's Zone is left: the other leg is not in it, though its edge is the nearest there is
  const u = element('u', slab(U)), one = sketchOn(u, [{ pts: [[-1, 8], [6, 8]] }]).filter((z) => z.area < 30);
  assert.deepEqual((await cut(one, u))[0], { [one[0].id]: 20, none: 140 });
});

// ---------- the outer edges on other Elements ----------
test('a sketch cutting other Elements too: they are cut where the Zones end; the one drawn on keeps what is past its face', async () => {
  // the slab drawn on, its foot 0.2 out along x = 10
  const top = rect(0, 0, 10, 10), foot = prism(top, [], -0.3, 0);
  for (let i = 0; i < foot.positions.length; i += 3) if (foot.positions[i] === 10 && foot.positions[i + 2] < 0) foot.positions[i] = 10.2;
  const e = element('a', foot);
  const under = element('b', prism(rect(0, 0, 20, 10), [], -5, -4.7));
  const girder = element('c', prism(rect(-20, 4, 30, 4.5), [], -1.5, -0.5));
  const flush = element('d', prism(rect(0, 0, 10.02, 10), [], -7, -6));
  const beside = element('f', prism(rect(12, 0, 14, 2), [], -1, 0));
  const zs = sketchOn(e, [{ pts: [[5, -1], [5, 11]] }], { only: null });
  const left = zs.find((z) => Math.min(...z.outline.map((q) => q[0])) < -0.4).id, right = zs.find((z) => z.id !== left).id;
  const [a, b, c, d, f] = await cut(zs, e, [under, girder, flush, beside]);
  assert.deepEqual(Object.keys(a).sort(), [left, right].sort(), 'its foot goes with its piece');
  near(a[left], 15);
  near(a[right], 15 + 0.2 * 0.3 / 2 * 10);
  assert.deepEqual(b, { [left]: 15, [right]: 15, none: 30 });
  assert.deepEqual(c, { [left]: 2.5, [right]: 2.5, none: 20 });
  assert.deepEqual(d, { [left]: 50, [right]: 50.2 }, 'less than 3 cm past an edge is not cut off');
  assert.deepEqual(f, { none: 'whole' });
});

test('a round face over a wider slab: cut along its many edges in moments', { timeout: 20000 }, async () => {
  const circle = Array.from({ length: 300 }, (_, i) => [10 + 10 * Math.cos((2 * Math.PI * i) / 300), 10 + 10 * Math.sin((2 * Math.PI * i) / 300)]);
  const e = element('a', slab(circle)), under = element('b', prism(rect(-5, -5, 25, 25), [], -3, -2));
  const zs = sketchOn(e, [{ pts: [[10, -1], [10, 21]] }], { at: [5, 10], only: null });
  const t0 = performance.now(), [a, b] = await cut(zs, e, [under]);
  assert.ok(performance.now() - t0 < 5000, `${Math.round(performance.now() - t0)} ms`);
  // the slab under it: what is less than 3 cm past an edge (here 4 mm, where two others meet over it) is not cut off
  for (const z of zs) { near(a[z.id], z.area, 1e-3); near(b[z.id], z.area, 0.2); }
  near(b.none + b.z1 + b.z2, 900, 1e-3);
});

// ---------- solids that face in ----------
test('a solid whose faces look inwards keeps its quantities: its Parts add up, closed, looking the way it does', async () => {
  const plain = slab(rect(0, 0, 4, 2), [rect(1, 0.5, 2, 1)]), zone = { id: 'z1', name: 'z1', kind: 'box', min: [-1, -1, -9], max: [1.5, 9, 9], angle: 0, only: null };
  const want = (await cut([zone], element('a', plain)))[0];
  assert.deepEqual(want, { z1: 2.75, none: 4.75 });
  const e = element('b', insideOut(plain));
  assert.deepEqual((await cut([zone], e))[0], want);
  near(e.parts[0].d.share, 2.75 / 7.5);
  // its Parts are drawn as it is: their triangles and normals looking in
  for (const p of e.parts) {
    const s = solidOf(p.meshes.map((m) => ({ positions: m.geometry.getAttribute('position').array })));
    assert.ok(isClosed(s) && volume(s) < 0);
    const [m] = p.meshes, at = m.geometry.getAttribute('position').array, n = m.geometry.getAttribute('normal').array;
    let out = 0;
    for (let i = 0; i < at.length; i += 9) {
      const u = [0, 1, 2].map((k) => at[i + 3 + k] - at[i + k]), v = [0, 1, 2].map((k) => at[i + 6 + k] - at[i + k]);
      out += (u[1] * v[2] - u[2] * v[1]) * n[i] + (u[2] * v[0] - u[0] * v[2]) * n[i + 1] + (u[0] * v[1] - u[1] * v[0]) * n[i + 2];
    }
    assert.ok(out > 0, 'normals as the triangles');
  }
});

test('facing out: one solid of several that looks in is turned, a hollow stays one; a sheet with two sides is shared by its area', async () => {
  const a = prism(rect(0, 0, 4, 4), [], 0, 4), b = prism(rect(6, 0, 8, 4), [], 0, 4), hole = prism(rect(1, 1, 2, 2), [], 1, 2);
  near(volume(facingOut(solid(a, insideOut(b))).s), 96);
  near(volume(facingOut(solid(insideOut(a), b)).s), 96);
  near(volume(facingOut(solid(a, insideOut(hole))).s), 63);
  near(volume(facingOut(solid(insideOut(a), hole)).s), 63);
  assert.equal(facingOut(solid(a)).turned, false);
  assert.equal(facingOut(solid(insideOut(a))).turned, true);

  const front = { positions: new Float32Array([0, 0, 0, 4, 0, 0, 4, 2, 0, 0, 2, 0]), normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) };
  const e = element('s', front, insideOut(front));
  const parts = new Parts();
  await parts.update([{ id: 'z1', name: 'z1', kind: 'box', min: [-1, -1, -9], max: [1, 9, 9], angle: 0, only: null }], [e]);
  assert.deepEqual(e.parts.map((p) => +p.d.share.toFixed(6)), [0.25, 0.75]);
});

// ---------- a Zone's length and area, for its label ----------
test('Length: how far what is in the Zone reaches, at its own corners: along a line askew, an axis, a turned box, up; moved, measured again', () => {
  const turn = (a) => new THREE.Matrix4().makeRotationY(a);
  /** A strip from x0 to x1, 4 wide about z = 0, turned about the vertical by a. */
  const strip = (x0, x1, a) => {
    const e = element('s', prism(rect(x0, 0, x1, 0.5), [], -2, 2));
    e.obj.applyMatrix4(turn(a));
    e.obj.updateMatrixWorld(true);
    e.box0.setFromObject(e.obj, true);
    return e;
  };
  for (const a of [0, Math.PI / 6, 1]) {
    const e = strip(0, 20, a), dir = [Math.cos(a), -Math.sin(a)];
    const seg = (from, to) => zoneLength({ kind: 'segment', origin: [0, 0], dir, from, to }, [e]);
    near(seg(null, 12), 12);
    near(seg(5, 12), 7);
    near(seg(12, null), 8);
    near(zoneLength({ kind: 'box', min: [1, 0, -9], max: [99, 1, 9], angle: a }, [e]), 19);
    near(zoneLength({ kind: 'heights', from: -9, to: 0.2 }, [e]), 0.2);
    assert.equal(seg(30, 40), null, 'nothing of it there');
    // moved with its File: not as it was measured before
    e.obj.position.addScaledVector(new THREE.Vector3(dir[0], 0, dir[1]), 3);
    e.obj.updateMatrixWorld(true);
    e.box0.setFromObject(e.obj, true);
    near(seg(null, 12), 9);
  }
  // an axis along x with stations every metre: a deck from 12 to 38, cut at 20 and 30
  const pts = Array.from({ length: 101 }, (_, i) => [i, 0]), axis = { name: 'A', ...axisPlan(pts, pts.map((q) => q[0])) }, deck = strip(12, 38, 0);
  const zs = splitStations(axis, { from: 12, to: 38, left: 2, right: 2 }, { at: [20, 30] });
  assert.deepEqual(zs.map((z) => +zoneLength(z, [deck]).toFixed(4)), [8, 10, 8], 'not the metre past its ends');
  const wide = splitStations(axis, { from: 12, to: 38, left: 2, right: 2 }, { at: [0, 50] })[1];
  near(zoneLength(wide, [deck]), 26);
});

test('Area: of the faces on the plane drawn on, on every Element in the Zone; not of what stands on it or lies lower', async () => {
  const deck = element('a', slab(rect(0, 0, 10, 8))), beside = element('b', slab(rect(12, 0, 20, 8))), lower = element('c', prism(rect(10, 0, 12, 8), [], -2, -0.5)), post = element('d', prism(rect(8, 3, 9, 4), [], 0, 3));
  const [z] = sketchOn(deck, [{ pts: [[7, 2], [15, 2], [15, 7], [7, 7]], closed: true }], { only: null });
  near(z.area, 40);
  const parts = new Parts(), all = [deck, beside, lower, post];
  await parts.update([z], all);
  const into = (e) => (e.parts?.length ? e.parts.filter((p) => p.zone === z.id) : e.zone === z.id ? [e] : []);
  near(faceArea(z, into(deck)), 15);
  near(faceArea(z, all.flatMap(into)), 30);
  assert.equal(faceArea(z, [...into(lower), ...into(post)]), 0);
});
