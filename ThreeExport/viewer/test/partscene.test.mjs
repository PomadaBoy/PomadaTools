// Parts in the scene (src/partscene.js), in Node: an Element's meshes cut by the Zones, as the
// page cuts them (its solid moved to its own frame first, the Zones with it); and the outside of an
// Element's meshes, worked out once for a shape that many have.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Parts, surfaceOf } from '../src/partscene.js';
import { faceOf, sketchPieces, to2 } from '../src/sketch.js';
import { solidOf, volume } from '../src/split.js';

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

/** A plan polygon (x, z), clockwise seen from above (x right, z towards you), pulled up from y0 to y1: one closed mesh, facing out. */
function prismGeometry(poly, y0, y1) {
  const pos = [];
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  const k = poly.length;
  for (let i = 1; i < k - 1; i++) {
    tri([poly[0][0], y1, poly[0][1]], [poly[i + 1][0], y1, poly[i + 1][1]], [poly[i][0], y1, poly[i][1]]);   // top, facing up
    tri([poly[0][0], y0, poly[0][1]], [poly[i][0], y0, poly[i][1]], [poly[i + 1][0], y0, poly[i + 1][1]]);   // bottom
  }
  for (let i = 0; i < k; i++) {
    const a = poly[i], b = poly[(i + 1) % k];
    tri([a[0], y0, a[1]], [b[0], y1, b[1]], [b[0], y0, b[1]]);
    tri([a[0], y0, a[1]], [a[0], y1, a[1]], [b[0], y1, b[1]]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** An Element as the page keeps it: its node in the scene, its meshes, where it is as built. */
function element(geometry, at = [0, 0, 0]) {
  const obj = new THREE.Group();
  obj.position.set(...at);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
  obj.add(mesh);
  obj.updateMatrixWorld(true);
  const box0 = new THREE.Box3().setFromObject(obj, true);
  return { key: 'm1/1', d: { id: '1', category: 'Walls' }, obj, meshes: [mesh], box0, offset: new THREE.Vector3(), model: null };
}

test('a wall with skewed ends, a sketch on its face: the Parts are the whole wall, each end with its piece', async () => {
  // 10 m along x on its front (z = 1), 11 m at its back (z = 0): each end leans out 0.5 m; 3 m high; away from the origin
  const plan = [[-0.5, 0], [10.5, 0], [10, 1], [0, 1]];
  const at = [100, 5, -40];
  const e = element(prismGeometry(plan, 0, 3), at);
  const whole = volume(solidOf([{ positions: e.meshes[0].geometry.getAttribute('position').array, matrix: e.meshes[0].matrixWorld.elements }]));
  near(whole, 10.5 * 3);
  // the front face, as + Sketch finds it; a line up it at x = 4
  const s = solidOf([{ positions: e.meshes[0].geometry.getAttribute('position').array, matrix: e.meshes[0].matrixWorld.elements }]);
  const face = faceOf(s, [at[0] + 2, at[1] + 1, at[2] + 1], [0, 0, 1]);
  const P = (x, y) => to2(face.plane, [at[0] + x, at[1] + y, at[2] + 1]);
  const lines = [{ points: [P(4, -1), P(4, 4)], closed: false }];
  const pieces = sketchPieces(face, lines).pieces;
  assert.equal(pieces.length, 2);
  const zone = (id, x) => ({ id, name: id, kind: 'sketch', plane: face.plane, outline: x.outline, holes: x.holes, area: x.area, lines, on: e.key, only: [e.key] });
  const list = pieces.map((x, i) => zone(`z${i + 1}`, x));
  const parts = new Parts();
  await parts.update(list, [e]);
  const got = parts.all.map((p) => [p.zone, +p.d.volume_m3.toFixed(6)]).sort();
  assert.deepEqual(got.map(([z]) => z), ['z1', 'z2'], 'no rest: the ends past the face go with their pieces');
  // the left piece: 4 m of the front and the 0.5 m that end leans out (half of 0.5 × 1 × 3)
  const byX = parts.all.sort((a, b) => a.box0.min.x - b.box0.min.x).map((p) => p.d.volume_m3);
  near(byX[0], 4 * 3 + 0.75);
  near(byX[1], 6 * 3 + 0.75);
  near(byX[0] + byX[1], whole);

  // a Zone taken away and put back (Undo): its Parts are the ones they were, so what was hidden on them holds
  const was = parts.all.find((p) => p.zone === 'z2');
  const r = await parts.update(list.slice(0, 1), [e]);
  assert.ok(r.gone.includes(was) && was.gone && !was.meshes.length);
  await parts.update(list, [e]);
  assert.equal(parts.all.find((p) => p.zone === 'z2'), was);
  assert.ok(!was.gone && was.meshes.length === 1 && was.obj.parent === e.obj);

  // saved before sketches kept their lines: every edge cuts, as before, the ends apart
  const old = new Parts();
  await old.update(list.map(({ lines: _, on: __, ...z }) => z), [e]);
  assert.deepEqual(old.all.map((p) => p.zone).sort((a, b) => String(a).localeCompare(String(b))), [null, 'z1', 'z2']);
});

test('the outside of an Element of several meshes, in cm, turned and mirrored; one that many have, turned the same way, is worked out once', () => {
  const block = (x0, x1, y1) => prismGeometry([[x0, 0], [x1, 0], [x1, 100], [x0, 100]], 0, y1);
  const [a, b] = [block(0, 200, 300), block(200, 500, 300)];   // side by side in cm: 2 and 3 m long, 1 m wide, 3 m high
  let read = 0;
  for (const g of [a, b]) { const get = g.getAttribute; g.getAttribute = function (name) { read += name === 'position'; return get.call(this, name); }; }
  const of = (place, second = new THREE.Matrix4()) => {
    const obj = new THREE.Group(), material = new THREE.MeshStandardMaterial(), meshes = [new THREE.Mesh(a, material), new THREE.Mesh(b, material)];
    obj.add(...meshes);
    place.decompose(obj.position, obj.quaternion, obj.scale);
    second.decompose(meshes[1].position, meshes[1].quaternion, meshes[1].scale);
    obj.updateMatrixWorld(true);
    return { key: 'x', d: {}, obj, meshes, box0: new THREE.Box3().setFromObject(obj, true), offset: new THREE.Vector3() };
  };
  const at = (x, turn, scale = [0.01, 0.01, 0.01]) => new THREE.Matrix4().compose(new THREE.Vector3(x, 5, -40), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 2, 3).normalize(), turn), new THREE.Vector3(...scale));
  const measured = (e) => { const was = read; read = 0; const v = surfaceOf(e), n = read; read = was; return [v, n > 0]; };
  const one = of(at(0, 0)), [first, worked] = measured(one);
  near(first, 2 * (5 * 3 + 5 * 1 + 3 * 1), 1e-5);   // one block of 5 m: not the 3 m² between the two, on both
  assert.ok(worked);
  assert.deepEqual(measured(of(at(700, 0))), [first, false], 'placed elsewhere: known');
  for (const m of [at(700, 1.1), at(12, 2, [-0.01, 0.01, 0.01])]) { const [v, again] = measured(of(m)); near(v, first, 1e-5); assert.ok(again, 'turned, mirrored: worked out'); }
  // the second one 10 cm away: nothing between them; twice the size; stretched one way
  near(surfaceOf(of(at(0, 0.3), new THREE.Matrix4().makeTranslation(10, 0, 0))), 2 * (5 * 3 + 5 * 1 + 2 * 3), 1e-5);
  near(surfaceOf(of(at(0, 0.3, [0.02, 0.02, 0.02]))), 4 * 46, 1e-4);
  near(surfaceOf(of(at(0, 0.3, [0.02, 0.01, 0.005]))), 2 * (10 * 3 + 10 * 0.5 + 3 * 0.5), 1e-4);
  near(surfaceOf(of(at(9, 1, [0.02, 0.01, 0.005]))), 73, 1e-4);
  assert.equal(surfaceOf({ ...one, meshes: [] }), undefined);
});
