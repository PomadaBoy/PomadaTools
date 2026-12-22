// 3D solids (src/dwg/acis.js, acismesh.js): ACIS data read in its text and binary forms, and
// meshed closed, so the volume comes out right, on solids made in acis-sample.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAcis, isBinaryAcis } from '../src/dwg/acis.js';
import { meshAcis, volume6, edgePoints } from '../src/dwg/acismesh.js';
import {
  boxSat, cylinderSat, coneSat, halfConeSat, hemisphereSat, holedBlockSat, halfTorusSat, splineTopSat, ballBlockSat, pitBlockSat, ballSat,
  ringSat, hollowBlockSat, olderSat, toSab,
} from './acis-sample.mjs';

const enc = (s) => new TextEncoder().encode(s);

/** Each triangle side used once each way round, points matched exactly: closed, outward. */
function sidesPaired(tri) {
  const key = (i) => `${tri[i]},${tri[i + 1]},${tri[i + 2]}`;
  const sides = new Map();
  for (let i = 0; i < tri.length; i += 9) {
    const p = [key(i), key(i + 3), key(i + 6)];
    if (p[0] === p[1] || p[1] === p[2] || p[2] === p[0]) continue; // a sliver at a pole
    for (let k = 0; k < 3; k++) {
      const s = `${p[k]}|${p[(k + 1) % 3]}`;
      sides.set(s, (sides.get(s) ?? 0) + 1);
    }
  }
  let unpaired = 0;
  for (const [s, n] of sides) {
    const [a, b] = s.split('|');
    if (n !== 1 || sides.get(`${b}|${a}`) !== 1) unpaired++;
  }
  return unpaired;
}

const CUBIC = [[1, 1.5, 0.5, 1], [1.2, 2, 2.5, 1], [0.8, 1, 3, 1.5], [1, 1.2, 1, 1]];
const mean = (z) => z.flat().reduce((s, x) => s + x, 0) / z.flat().length;

const SOLIDS = [
  ['box', boxSat(2, 3, 4), 24, 1e-12],
  ['cylinder', cylinderSat(1, 2), Math.PI * 2, 3e-3],
  ['cone, its tip up', coneSat(1, 2, -1), (Math.PI * 2) / 3, 3e-3],
  ['cone, the sine the other way', coneSat(1, 2, 1), (Math.PI * 2) / 3, 3e-3],
  ['hemisphere', hemisphereSat(1), (Math.PI * 2) / 3, 3e-3],
  ['cone, its tip a loop of its own', coneSat(1, 2, -1, true), (Math.PI * 2) / 3, 3e-3],
  ['half cone, its tip an edge of no length', halfConeSat(1, 2), Math.PI / 3, 3e-3],
  ['block with a round hole', holedBlockSat(2, 1, 1), 16 - Math.PI, 3e-3],
  ['block with half a ball on it', ballBlockSat(2, 2, 1, false), 32 + (Math.PI * 2) / 3, 3e-3],
  ['block with half a ball sunk into it', ballBlockSat(2, 2, 1, true), 32 - (Math.PI * 2) / 3, 3e-3],
  ['block with a conical pit', pitBlockSat(2, 2, 1, 1.5, 1), 32 - Math.PI / 2, 3e-3],
  ['block with a conical pit, the sine the other way', pitBlockSat(2, 2, 1, 1.5, -1), 32 - Math.PI / 2, 3e-3],
  ['whole ball', ballSat(1), (Math.PI * 4) / 3, 3e-3],
  ['whole ring', ringSat(3, 1), Math.PI ** 2 * 6, 3e-3],
  ['block with a ball left empty inside', hollowBlockSat(2, 4, 1), 64 - (Math.PI * 4) / 3, 3e-3],
  ['half torus', halfTorusSat(3, 1), Math.PI ** 2 * 3, 3e-3],
  ['block with a spline top (bicubic)', splineTopSat(4, 3, CUBIC), 12 * mean(CUBIC), 1e-3],
  ['block with a spline top (bilinear, twisted)', splineTopSat(4, 3, [[1, 2], [3, 0.5]]), 12 * mean([[1, 2], [3, 0.5]]), 1e-3],
];

for (const [name, sat, volume, tol] of SOLIDS) {
  test(`3D solid: a ${name}, meshed closed, its volume right (text and binary forms)`, () => {
    for (const data of [enc(sat), toSab(sat)]) {
      const body = readAcis(data);
      const { tri, closed, skipped, bulge6 } = meshAcis(body, { sag: 0.001 });
      assert.deepEqual(skipped, {});
      assert.equal(closed, true);
      assert.equal(sidesPaired(tri), 0, 'every triangle side meets one other, the other way round');
      const v = volume6(tri) / 6;
      assert.ok(Math.abs(v - volume) <= volume * tol, `the triangles hold ${v} for ${volume}`);
      // with what the surfaces bulge out of the triangles: far nearer
      const exact = (volume6(tri) + bulge6) / 6;
      assert.ok(Math.abs(exact - volume) <= volume * 1e-4, `${exact} for ${volume}`);
    }
  });
}

test('3D solid: the text of ACIS before 7 (no ids, no ranges on the edges) reads the same', () => {
  for (const [name, sat, volume] of SOLIDS) {
    const older = olderSat(sat);
    assert.match(older, /^400 /);
    assert.doesNotMatch(older, /^\S+ \$-1 -1 \$-1 /m);
    const { tri, closed, skipped, bulge6 } = meshAcis(readAcis(enc(older)), { sag: 0.001 });
    assert.deepEqual(skipped, {}, name);
    assert.equal(closed, true, name);
    const v = (volume6(tri) + bulge6) / 6;
    assert.ok(Math.abs(v - volume) <= volume * 1e-4, `${name}: ${v} for ${volume}`);
  }
});

test('3D solid: the binary form is told from the text form', () => {
  assert.equal(isBinaryAcis(toSab(boxSat())), true);
  assert.equal(isBinaryAcis(enc(boxSat())), false);
  const a = readAcis(enc(cylinderSat())), b = readAcis(toSab(cylinderSat()));
  assert.equal(a.faces.length, 3);
  assert.deepEqual(b.faces.map((f) => f.surface.kind), a.faces.map((f) => f.surface.kind));
  assert.deepEqual(a.faces.map((f) => f.loops.length), [1, 1, 2]);
});

test('3D solid: an edge is sampled from its start to its end, a circle finely enough', () => {
  const { faces } = readAcis(enc(cylinderSat(1, 2)));
  const circle = faces[0].loops[0][0].edge;
  const { pts, read } = edgePoints(circle, 0.001);
  assert.equal(read, true);
  assert.deepEqual(pts.slice(0, 3), [1, 0, 0]);
  assert.deepEqual(pts.slice(-3), [1, 0, 0]);
  // no chord more than 1 mm inside the circle
  for (let i = 0; i + 5 < pts.length; i += 3) {
    const mx = (pts[i] + pts[i + 3]) / 2, my = (pts[i + 1] + pts[i + 4]) / 2;
    assert.ok(1 - Math.hypot(mx, my) <= 0.001 + 1e-12);
  }
  const box = readAcis(enc(boxSat()));
  assert.equal(edgePoints(box.faces[0].loops[0][0].edge, 0.001).pts.length, 6, 'a straight edge: its two ends');
});

test('3D solid: a face that cannot be meshed is counted, and the solid is not closed', () => {
  const sat = cylinderSat().replace(/cone-surface \$-1 -1 \$-1 [^#]*#/, 'law-surface $-1 -1 $-1 #');
  const { closed, skipped, tri } = meshAcis(readAcis(enc(sat)), { sag: 0.001 });
  assert.equal(closed, false);
  assert.deepEqual(skipped, { '3D solid face, not drawn': 1 });
  assert.ok(tri.length > 0, 'the two flat faces are still drawn');
});
