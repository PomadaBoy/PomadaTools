// The geometry helpers for drawings (src/dwg/geom.js): transforms, an entity's plane, arcs and
// bulges, and the parts an item collects its geometry in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  IDENTITY, mul, translation, scaling, rotationZ, pushPoint, ocs, arcSegments, arcPoints, bulgePoints,
  circleThrough, arc3d, Parts, hex,
} from '../src/dwg/geom.js';

function near(a, b, eps = 1e-9) {
  assert.equal(a.length, b.length, `${a} vs ${b}`);
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= eps, `${a} vs ${b}`));
}
const apply = (m, x, y, z) => { const out = []; pushPoint(out, m, x, y, z); return out; };

test('transforms: the right-hand one applies first', () => {
  near(apply(rotationZ(Math.PI / 2), 1, 0, 0), [0, 1, 0]);
  near(apply(mul(translation(10, 0, 0), rotationZ(Math.PI / 2)), 1, 0, 0), [10, 1, 0]);
  near(apply(mul(scaling(2, 3, 4), translation(1, 1, 1)), 0, 0, 0), [2, 3, 4]);
});

test("an entity's plane (OCS) by the arbitrary axis algorithm", () => {
  assert.equal(ocs({ x: 0, y: 0, z: 1 }), IDENTITY);
  assert.equal(ocs(undefined), IDENTITY);
  near(apply(ocs({ x: 0, y: 0, z: -1 }), 1, 2, 3), [-1, 2, -3]);
  const side = ocs({ x: 1, y: 0, z: 0 });
  near(apply(side, 1, 0, 0), [0, 1, 0]);
  near(apply(side, 0, 1, 0), [0, 0, 1]);
  near(apply(side, 0, 0, 1), [1, 0, 0]);
});

test('arcs: 64 segments a full circle, the ends exact', () => {
  assert.equal(arcSegments(Math.PI * 2), 64);
  assert.ok(arcSegments(1e-6) >= 2);
  const p = arcPoints(0, 0, 1, 0, Math.PI / 2);
  near(p.slice(0, 2), [1, 0]);
  near(p.slice(-2), [0, 1]);
  for (let i = 0; i < p.length; i += 2) assert.ok(Math.abs(Math.hypot(p[i], p[i + 1]) - 1) < 1e-12);
});

test('bulges: straight, and a half circle anticlockwise', () => {
  assert.deepEqual(bulgePoints(0, 0, 2, 0, 0), [2, 0]);
  const p = bulgePoints(0, 0, 2, 0, 1);
  assert.deepEqual(p.slice(-2), [2, 0]);
  for (let i = 0; i < p.length; i += 2) assert.ok(Math.abs(Math.hypot(p[i] - 1, p[i + 1]) - 1) < 1e-9);
  const mid = p.length / 2 - (p.length / 2) % 2;
  assert.ok(p[mid + 1] < 0, 'anticlockwise from (0,0) to (2,0) goes below');
  const q = bulgePoints(0, 0, 2, 0, -1);
  assert.ok(q[mid + 1] > 0, 'clockwise goes above');
});

test('the circle through three points', () => {
  const c = circleThrough({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: -1, y: 0, z: 0 });
  near(c.centre, [0, 0, 0]);
  near(c.normal, [0, 0, 1]);
  assert.ok(Math.abs(c.radius - 1) < 1e-12);
  assert.ok(Math.abs(c.sweep - Math.PI) < 1e-12);
  assert.equal(circleThrough({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 }, { x: 2, y: 2, z: 2 }), null);
  const a = arc3d([0, 0, 0], [0, 0, 1], 2, [1, 0, 0], Math.PI);
  near(a.slice(0, 3), [2, 0, 0]);
  near(a.slice(-3), [-2, 0, 0]);
  for (let i = 0; i < a.length; i += 3) assert.ok(Math.abs(Math.hypot(a[i], a[i + 1], a[i + 2]) - 2) < 1e-12);
});

test('parts: by colour, the foreground on its own', () => {
  const red = { rgb: [255, 0, 0], fg: false }, fg = { rgb: [255, 255, 255], fg: true };
  const parts = new Parts();
  assert.equal(parts.polyline(red, [0, 0, 0, 3, 0, 0, 3, 4, 0]), 7);
  assert.equal(parts.polyline(red, [0, 0, 0, 3, 0, 0, 3, 4, 0], true), 12);
  assert.equal(parts.part(red.rgb).seg.length, 30);
  parts.polygon(fg, [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]);
  assert.equal(parts.part(fg.rgb, true).tri.length, 18);
  parts.point({ rgb: [0, 0, 255], fg: false }, 1, 2, 3);
  parts.part([9, 9, 9]);
  const list = parts.list();
  assert.equal(list.length, 3, 'the empty part is left out');
  assert.deepEqual(list.map((p) => p.fg), [false, true, false]);
});

test('handles as AutoCAD shows them', () => {
  assert.equal(hex(255), 'FF');
  assert.equal(hex(10n), 'A');
  assert.equal(hex(null), '');
});
