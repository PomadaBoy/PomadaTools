// The geometry helpers for drawings (src/dwg/geom.js): transforms, an entity's plane, arcs and
// bulges, and the parts an item collects its geometry in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  IDENTITY, mul, translation, scaling, rotationZ, pushPoint, ocs, ARC_MOST, arcSegments, arcPoints, arcLength, reachOf,
  bulgePoints, circleThrough, arc3d, Parts, hex,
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

test('arcs: more segments where 64 a circle strays more than the sag, never fewer', () => {
  // how far the middle of a segment is beside the arc: r (1 - cos(half its angle))
  const beside = (r, sweep, n) => 2 * r * Math.sin(sweep / n / 4) ** 2;
  for (const [r, sweep] of [[0.05, 2 * Math.PI], [0.8, 2 * Math.PI], [0.9, 2 * Math.PI], [20, 2 * Math.PI], [20, 1], [100, 1], [300, 1 / 3], [300, 2 / 3], [1000, 0.3], [1000, 1e-6], [50000, 0.02]]) {
    const n = arcSegments(sweep, r, 0.001), was = arcSegments(sweep);
    assert.ok(n >= was, `radius ${r}: ${n}, not fewer than ${was}`);
    assert.ok(beside(r, sweep, n) <= 0.001 + 1e-12, `radius ${r}: ${beside(r, sweep, n)} m beside`);
    assert.ok(n === was || beside(r, sweep, n - 1) > 0.001, `radius ${r}: no more than it takes`);
  }
  assert.equal(arcSegments(2 * Math.PI, 0.8, 0.001), 64, 'a small circle as before');
});

test(`arcs: a damaged or huge radius gets ${ARC_MOST} segments at most`, () => {
  assert.equal(ARC_MOST, 4096);
  for (const r of [1e7, 1e30, Infinity]) assert.equal(arcSegments(2 * Math.PI, r, 0.001), ARC_MOST);
  assert.equal(arcSegments(1e12, 1e12, 0.001), ARC_MOST, 'a damaged angle too');
  assert.equal(arcSegments(2 * Math.PI, NaN, 0.001), 64);
  assert.equal(arcSegments(2 * Math.PI, 5, 0), ARC_MOST);
});

test('the length of an arc, a turned and stretched one too', () => {
  assert.ok(Math.abs(arcLength([300, 0, 0], [0, 300, 0], 1, 1 / 3) - 100) < 1e-9);
  assert.ok(Math.abs(arcLength([0, 0, 20], [0, -20, 0], 0, -2 * Math.PI) - 40 * Math.PI) < 1e-9);
  // an ellipse of half axes 50 and 30 m: 4 a E(e), e = 0.8
  assert.ok(Math.abs(arcLength([50, 0, 0], [0, 30, 0], 0, 2 * Math.PI) - 4 * 50 * 1.2763499431699064) < 1e-6);
  // the same one given by two other half diameters, square to nothing
  const c = Math.SQRT1_2;
  assert.ok(Math.abs(arcLength([50 * c, 30 * c, 0], [-50 * c, 30 * c, 0], 0, 2 * Math.PI) - 4 * 50 * 1.2763499431699064) < 1e-6);
  assert.ok(Math.abs(reachOf([50 * c, 30 * c, 0], [-50 * c, 30 * c, 0]) - 50) < 1e-9, 'its longest half diameter');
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
