// Parts in the scene (src/partscene.js), in Node: an Element's meshes cut by the Zones, as the
// page cuts them (its solid moved to its own frame first, the Zones with it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Parts } from '../src/partscene.js';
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
