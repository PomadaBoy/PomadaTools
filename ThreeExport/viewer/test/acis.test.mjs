// 3D solids (src/dwg/acis.js, acismesh.js): ACIS data read in its text and binary forms, and
// meshed closed, so the volume comes out right, on solids made in acis-sample.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAcis, isBinaryAcis } from '../src/dwg/acis.js';
import { meshAcis, volume6, edgePoints } from '../src/dwg/acismesh.js';
import {
  boxSat, cylinderSat, coneSat, halfConeSat, hemisphereSat, holedBlockSat, halfTorusSat, splineTopSat, ballBlockSat, pitBlockSat, ballSat,
  ringSat, hollowBlockSat, olderSat, toSab, vaultSat, pierSat, tipSat, spireSat, bulletSat, bulletVolume, sliceSat, sliceVolume, loftVolume, bowsSat, bowsVolume,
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

// a face that is a B-spline itself: nothing says how near it is, nor that it goes round, ends in a point, or has its border along the face's edges
const EXACT = { kind: 'exact_spl_sur', fit: 0 };
// a face kept by how it was made (a loft, "skin"): AutoCAD keeps a B-spline near it as well, and how near
const LOFTS = [['a vault', vaultSat, 0.5], ['a pier, its side one face all the way round', pierSat, 1]];
const meshed = (sat) => [enc(sat), toSab(sat)].map((data) => meshAcis(readAcis(data), { sag: 0.001 }));

test('3D solid: a lofted face is meshed from the B-spline kept with it: closed, the volume to 0.1%', () => {
  const shapes = [{}, { from: [3, 1.2], to: [1, 2], l: 12, fit: 0.0009 }, { from: [1, 1], to: [1, 1], l: 3 }];
  const ofPiers = [...shapes.map((x) => ({ ...x, seam: 2 })), ...[10, 45, -57].map((deg) => ({ from: [2, 1], to: [2.4, 1], l: 6, twist: (deg * Math.PI) / 180 }))], ofVaults = shapes.map((x) => ({ ...x, past: 1.6, arcs: 5 }));
  for (const [name, make, share] of LOFTS) for (const shape of [...shapes, ...shapes.map((x) => ({ ...x, turned: true })), ...(share === 1 ? ofPiers : ofVaults)]) {
    const volume = share * loftVolume(shape);
    for (const { tri, closed, skipped, bulge6, sure } of meshed(make(shape))) {
      assert.deepEqual(skipped, {}, name);
      assert.deepEqual([closed, sure, sidesPaired(tri)], [true, true, 0], name);
      const v = (volume6(tri) + bulge6) / 6;
      assert.ok(Math.abs(v - volume) <= volume * 1e-3, `${name}: ${v} for ${volume}`);
    }
  }
});

test('3D solid: so is a face made another way (a sweep, an offset …) that keeps its B-spline the same way', () => {
  for (const kind of ['sweep_spl_sur', 'off_spl_sur', 'net_spl_sur', 'loft_spl_sur', 'some_new_spl_sur']) for (const m of meshed(vaultSat({ kind }))) {
    assert.deepEqual([m.closed, m.sure, m.skipped], [true, true, {}], kind);
  }
});

test('3D solid: a lofted face that cannot be read for certain is left out and counted, never guessed', () => {
  const cut = (f) => ({ keep: f }), word = (x) => (f) => f.indexOf(x);
  const cases = [
    ['no B-spline kept', cut((f) => f.slice(0, word('nubs')(f)))],
    ['how near it is not said', cut((f) => f.slice(0, -2))],
    ['two of them: which one?', cut((f) => [...f, ...f.slice(word('nubs')(f))])],
    ['a B-spline that is not this face\'s: its edges lie 5 mm beside it', { move: [0, 0, 0.005] }],
    ['a B-spline of another face', { move: [0, 40, 0] }],
    ['a control point missing', cut((f) => f.filter((_, i) => i !== word('nubs')(f) + 9))],
    ['a knot that goes back', cut((f) => f.map((x) => (typeof x === 'string' && x.startsWith('0 3 0.5 3') ? x.replace('0.5', '-0.5').replace('0.25', '-0.25') : x)))],
    ['a count beyond all measure', cut((f) => f.map((x, i) => (i === word('nubs')(f) + 4 ? 4e9 : x)))],
  ];
  for (const [name, make] of LOFTS) for (const [why, how] of cases) {
    if (name !== 'a vault' && /goes back/.test(why)) continue;
    for (const { closed, skipped, tri } of meshed(make(how))) {
      assert.deepEqual([closed, skipped], [false, { '3D solid face, spline of another kind': 1 }], `${name}: ${why}`);
      assert.ok(tri.length > 0, 'the flat faces are still drawn');
    }
  }
});

test('3D solid: a face whose edge lies a little more than 1 mm beside it, but says it is no more exact, is read: its volume and surface right to 0.1%', () => {
  const area = (tri) => { let a = 0; for (let i = 0; i < tri.length; i += 9) { const [u, v] = [3, 6].map((k) => [0, 1, 2].map((j) => tri[i + k + j] - tri[i + j])); a += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; } return a; };
  const big = { from: [4, 4], to: [5, 4.5], l: 12, fit: 0 }, [whole] = meshed(vaultSat({ ...big, rough: { off: 0, fit: 0 } })), volume = loftVolume(big) / 2, left = { '3D solid face, spline of another kind': 1 };
  for (const [off, fit, isRead] of [
    [0.0009, 0, true], [0.00103, 0.0001, true], [0.0014, 0.0005, true],
    [0.00103, 0, false],         // the edge says it is exact: then it is not this face's
    [0.0014, 0.0002, false],     // more beside it than it says
    [0.005, 0.0002, false], [0.005, 0.005, false], [0.05, 1, false], [0.005, 1e9, false],   // clearly not its own, whatever it says of itself
    [0.0014, -1, false],         // a number that makes no sense
  ]) for (const { tri, closed, sure, skipped, bulge6 } of meshed(vaultSat({ ...big, rough: { off, fit } }))) {
    const say = `${off} m beside it, exact to ${fit} m`;
    assert.deepEqual([closed, skipped], isRead ? [true, {}] : [false, left], say);
    if (!isRead) continue;
    const v = (volume6(tri) + bulge6) / 6;
    assert.ok(sure && Math.abs(v - volume) <= volume * 1e-3, `${say}: ${v} m³ for ${volume}`);
    assert.ok(Math.abs(area(tri) - area(whole.tri)) <= 1e-3 * area(whole.tri), `${say}: ${area(tri)} m² for ${area(whole.tri)}`);
  }
  // its straight edges are exact: a face 1.1 mm beside those is not theirs, however rough the round ones are
  for (const { closed, skipped } of meshed(vaultSat({ ...big, move: [0, 0.0011, 0], rough: { off: 0, fit: 0.0005 } }))) assert.deepEqual([closed, skipped], [false, left]);
});

/** The area of a mesh (flat xyz), and by hand that of a cone's side from an ellipse with half axes a and b to a point l off its middle, or half of it. */
const meshArea = (tri) => { let s = 0; for (let i = 0; i < tri.length; i += 9) { const [u, v] = [3, 6].map((k) => [0, 1, 2].map((j) => tri[i + k + j] - tri[i + j])); s += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; } return s; };
const coneSide = (a, b, l, share = 1) => { let s = 0; const N = 20000; for (let i = 0; i < N; i++) { const t = (2 * Math.PI * share * (i + 0.5)) / N; s += Math.hypot(l * b * Math.cos(t), l * a * Math.sin(t), a * b) / 2; } return (s * 2 * Math.PI * share) / N; };

test('3D solid: a face that ends in a point, a loft\'s or a B-spline itself, has its volume, a third of its base times its length, its surface, and no gap', () => {
  const shapes = [{}, { a: 1, b: 1, l: 3 }, { a: 0.4, b: 2, l: 9 }, { a: 3, b: 0.5, l: 2.5 }], hows = [{ fit: 0 }, { fit: 1e-6 }, { fit: 0.0003 }, { fit: 0.0003, tip: 1e-5 }, EXACT, { ...EXACT, tip: 1e-5 }];
  for (const shape of shapes) for (const how of hows) for (const turned of [false, true]) for (const arcs of [2, 4, 5]) for (const [make, share, more] of [[tipSat, 0.5, [{}]], [spireSat, 1, how.tip ? [] : [{}, { vertex: true }, { down: true }]]]) for (const x of more) {
    if (share === 1 && arcs === 2) continue;   // (a half round is no cubic: 2% beside it)
    const { a = 2, b = 1.5, l = 5 } = shape, volume = (share * Math.PI * a * b * l) / 3, surface = share * Math.PI * a * b + coneSide(a, b, l, share) + (share < 1 ? a * l : 0);
    for (const { tri, closed, skipped, bulge6, sure } of meshed(make({ ...shape, ...how, ...x, turned, arcs }))) {
      const say = JSON.stringify({ make: make.name, ...shape, ...how, ...x, turned, arcs });
      assert.deepEqual([closed, sure, skipped, sidesPaired(tri)], [true, true, {}, 0], say);
      const v = (volume6(tri) + bulge6) / 6;
      assert.ok(Math.abs(v - volume) <= volume * 1e-3, `${say}: ${v} for ${volume}`);
      assert.ok(Math.abs(meshArea(tri) - surface) <= surface * 2e-3, `${say}: ${meshArea(tri)} m² for ${surface}`);
    }
  }
});

test('3D solid: a face that ends in a point with edges that curve into it has its volume', () => {
  for (const shape of [{}, { g: 0.7, l: 9 }, { g: 1.5, w: 0.6, k: 3 }, { g: 0.5 }]) for (const exact of [false, true]) for (const turned of [false, true]) for (const { tri, closed, skipped, bulge6, sure } of meshed(bulletSat({ ...shape, exact, turned }))) {
    const say = JSON.stringify({ ...shape, exact, turned }), volume = bulletVolume(shape), v = (volume6(tri) + bulge6) / 6;
    assert.deepEqual([closed, sure, skipped, sidesPaired(tri)], [true, true, {}, 0], say);
    assert.ok(Math.abs(v - volume) <= volume * 1e-3, `${say}: ${v} for ${volume}`);
  }
});

test('3D solid: a slice across a bumpy loft, its edges of very many points, has its volume', () => {
  for (const shape of [
    { near: [2, 2.5, 2.5, 1], far: [1.5, 1, 1, 2] },                                     // 5 × 10 × 1.6875 = 84.375 m³
    { near: [2.5, 1, 3, 2.5, 2], far: [2.5, 1, 2.5, 2.5, 3], points: 500, from: 0.7 },
    { near: [1, 3, 2.5, 2, 2, 1.5], far: [1, 1.5, 1, 3, 1, 1], points: 120 },
    { near: [3, 3, 1, 3, 3, 1.5, 3], far: [1, 1, 3, 2, 3, 1.5, 2], from: 0.3 },
    { near: [2, 2, 2, 2], far: [2, 2, 2, 2] },
  ]) for (const { tri, closed, skipped, bulge6, sure } of meshed(sliceSat(shape))) {
    const say = JSON.stringify(shape), volume = sliceVolume(shape), v = (volume6(tri) + bulge6) / 6;
    assert.deepEqual([closed, sure, skipped], [true, true, {}], say);
    assert.ok(Math.abs(v - volume) <= volume * 1e-4, `${say}: ${v} for ${volume}`);
  }
  assert.ok(Math.abs(sliceVolume({ near: [2, 2.5, 2.5, 1], far: [1.5, 1, 1, 2] }) - 84.375) < 1e-9);
});

test('3D solid: a loft that ends nearly in a point, but not where the solid does, is left out', () => {
  for (const arcs of [2, 4]) for (const turned of [false, true]) for (const fit of [0, 1e-6]) for (const tip of [1e-5, 0.002]) for (const { closed, skipped } of meshed(tipSat({ arcs, turned, fit, tip }))) {
    assert.deepEqual([closed, skipped], [false, { '3D solid face, spline of another kind': 1 }], `${arcs} arcs, fit ${fit}, tip ${tip}`);
  }
  // its point 5 mm, or 40 m, beside the solid's
  for (const [make, how] of [[tipSat, {}], [spireSat, {}], [tipSat, EXACT], [spireSat, EXACT]]) for (const move of [[0.005, 0, 0.005], [0, 40, 0]]) for (const { closed, sure } of meshed(make({ ...how, move }))) assert.ok(!closed || !sure, `${make.name} ${move}`);
});

test('3D solid: an exact spline face that goes all the way round, or whose edges run along its border, has the right volume to 0.1%', () => {
  const piers = [{}, { arcs: 8 }, { arcs: 12 }, { to: [1, 1] }, { seam: 2 }, { turned: true, arcs: 8 }, { from: [2, 1], to: [2.4, 1], l: 6, twist: Math.PI / 4 }, { from: [0.3, 0.2], to: [0.25, 0.4], l: 12, arcs: 6 }];
  const vaults = [
    {}, { arcs: 5, past: 1.6 }, { from: [1.796, 0.508], to: [1.768, 1.336], l: 8.379 },
    { from: [0.515829580812715, 2.2843914839671924], to: [1.7167549411766232, 0.9842787580098957], l: 11.230445611523464, arcs: 4 },   // (found by trying at random: 1.5% too much before)
    { from: [2.3772236216347666, 0.46411285393405705], to: [0.5931825729086995, 2.5445842237444594], l: 11.650415378855541, arcs: 5 },   // (2.3%)
  ];
  for (const [make, share, shapes] of [[pierSat, 1, piers], [vaultSat, 0.5, vaults]]) for (const shape of shapes) {
    const volume = share * loftVolume(shape);
    for (const { tri, closed, skipped, bulge6, sure } of meshed(make({ ...shape, ...EXACT }))) {
      assert.deepEqual([closed, sure, skipped, sidesPaired(tri)], [true, true, {}, 0], JSON.stringify(shape));
      const v = (volume6(tri) + bulge6) / 6;
      assert.ok(Math.abs(v - volume) <= volume * 1e-3, `${JSON.stringify(shape)}: ${v} for ${volume}`);
    }
  }
});

test('3D solid: an exact spline face whose edges wave both ways between two of their points keeps its volume', () => {
  const up = [1, 1, 1.5, 1, 1.5], z = [up, up.toReversed(), up, up.toReversed(), up];
  for (const { tri, closed, bulge6, sure, skipped } of meshed(splineTopSat(6, 6, z))) {
    assert.deepEqual([closed, sure, skipped], [true, true, {}]);
    assert.ok(Math.abs((volume6(tri) + bulge6) / 6 - 43.2) <= 0.0432, `${(volume6(tri) + bulge6) / 6} m³`);
  }
});

const POINT = [0, 0, 0, 0, 0, 0], BOWS = [
  { from: { w: 11.2, y: [0, 0.6, 1.8, 0.5, 0] }, to: { w: 0, x: 4.7, y: POINT.slice(1) }, l: 8.9, share: 0.64 },   // the lower part of a cone (1.5% too little before)
  { from: { w: 11, y: [0, 1.8, 0.3, 1.5, 0.5, 0] }, to: { w: 0, x: 4.6, y: POINT }, l: 8.6, share: 0.5 },          // (0.5% too little)
  { from: { w: 6.1, y: [0, 0.6, 2.9, 0] }, to: { w: 1.4, x: 2.2, y: [0, 1.2, 0.9, 0] }, l: 3.9 },                 // from one bow to another (1.9% too much)
  { from: { w: 1.2, y: [0, 2.1, 1.4, 0.5, 2.1, 0] }, to: { w: 5, x: -2.4, y: [0, 2.6, 1.4, 0.3, 2.1, 0] }, l: 0.5, share: 0.9 },   // edges that wave (3.7% too little)
  { from: { w: 0.7, y: [0, 1.1, 1.8, 1.4, 0.8, 0] }, to: { w: 3.3, x: 4, y: [0, 0.5, 1.2, 1.1, 2.7, 0] }, l: 8.3, share: 0.5 },    // (6.5% too little)
];

test('3D solid: an exact spline face that goes straight from a bow to a point or to another bow has the right volume to 0.1%, and is not split without end', () => {
  // by hand: a cone 8.9 high on 11.2 × (0.6 + 1.8 + 0.5) / 5 = 6.496 m², without the 0.36³ of it above the cut
  assert.ok(Math.abs(bowsVolume(BOWS[0]) - ((6.496 * 8.9) / 3) * (1 - 0.36 ** 3)) < 1e-9);
  for (const shape of BOWS) for (const turned of [false, true]) for (const { tri, closed, skipped, bulge6, sure } of meshed(bowsSat({ ...shape, turned }))) {
    const say = JSON.stringify({ ...shape, turned }), volume = bowsVolume(shape), v = (volume6(tri) + bulge6) / 6;
    assert.deepEqual([closed, sure, skipped, sidesPaired(tri)], [true, true, {}, 0], say);
    assert.ok(Math.abs(v - volume) <= volume * 1e-3, `${say}: ${v} m³ for ${volume}`);
    assert.ok(tri.length / 9 < 5000, `${say}: ${tri.length / 9} triangles`);
  }
});

test('3D solid: an exact spline face at coordinates of over a million, where rounding puts points of a line beside it, has the right volume to 0.1% and no gap', () => {
  const shape = { from: { w: 0.8, y: [0, 0.8, 0] }, to: { w: 2.8, x: -0.7, y: [0, 0.3, 0] }, l: 2, share: 0.6, at: [1234567, 987654, 210], turn: 0.2 }, volume = bowsVolume(shape);   // (0.8% too little before)
  for (const turned of [false, true]) for (const { tri, closed, bulge6, sure } of meshed(bowsSat({ ...shape, turned }))) {
    const v = (volume6(tri) + bulge6) / 6;
    assert.deepEqual([closed, sure, sidesPaired(tri)], [true, true, 0]);
    assert.ok(Math.abs(v - volume) <= volume * 1e-3, `${v} m³ for ${volume}`);
  }
});

test('3D solid: where an exact spline face can\'t be split finely enough, what is missing is worked out: its volume is right to 0.1%, or not told', () => {
  // a hill 40 m high on 6 × 6 m, with hardly any triangles: 0.17% too much by these alone
  const hill = Array.from({ length: 5 }, (_, j) => Array.from({ length: 5 }, (_, i) => (i % 4 && j % 4 ? 40 : 1))), high = 36 * mean(hill);
  for (const most of [5, 20, 300]) {
    const { tri, closed, bulge6, sure } = meshAcis(readAcis(enc(splineTopSat(6, 6, hill))), { sag: 1e-8, most }), v = (volume6(tri) + bulge6) / 6;
    assert.ok(closed && tri.length / 9 < 1000, 'still drawn');
    assert.ok(!sure || Math.abs(v - high) <= high * 1e-3, `${most} points: ${v} m³ for ${high}`);
    assert.ok(sure, `${most} points: it can be worked out`);
  }
  for (const shape of BOWS) for (const most of [10, 100, 1000]) {
    const body = readAcis(enc(bowsSat(shape))), { tri, closed, bulge6, sure } = meshAcis(body, { sag: 0.001, most }), volume = bowsVolume(shape), v = (volume6(tri) + bulge6) / 6;
    assert.ok(closed);
    assert.ok(!sure || Math.abs(v - volume) <= volume * 1e-3, `${JSON.stringify(shape)}, ${most} points: ${v} m³ for ${volume}`);
  }
  // a wide hilly face, 1 km each way: far more triangles than there may be, and its volume right all the same, as before
  const z = Array.from({ length: 6 }, (_, j) => Array.from({ length: 6 }, (_, i) => 20 * (3 + 2 * Math.sin(i * 2.1 + j) + 1.5 * Math.cos(j * 2.7 - i))));
  const { tri, closed, bulge6, sure } = meshAcis(readAcis(enc(splineTopSat(1000, 1000, z))), { sag: 0.001 }), volume = 1e6 * mean(z);
  assert.deepEqual([closed, sure], [true, true]);
  assert.ok(Math.abs((volume6(tri) + bulge6) / 6 - volume) <= volume * 1e-6);
});

test('3D solid: an exact spline face that is not where its edges are has no volume: never guessed', () => {
  for (const [name, make] of LOFTS) for (const move of [[0, 0, 0.005], [0, 0.02, 0], [0, 0, 0.02], [0, 0.3, 0], [0, 40, 0]]) for (const { closed, sure, tri } of meshed(make({ ...EXACT, move }))) {
    assert.ok(!closed || !sure, `${name}, its surface ${move} m beside its edges`);
    assert.ok(tri.length > 0, 'the flat faces are still drawn');
  }
  // no more beside them than a mesh may be off, or just not as long as they are: as before
  for (const move of [[0, 0, 0.0005], [0.002, 0, 0]]) for (const { closed, sure, skipped } of meshed(vaultSat({ to: [1, 1], ...EXACT, move }))) assert.deepEqual([closed, sure, skipped], [true, true, {}], `${move}`);
});

test('3D solid: a loft known to 0.3 mm only is drawn, but a thin solid gets no volume by it', () => {
  // the same 0.3 mm: nothing to a vault 1 m high, too much for one of 10 cm
  for (const [size, sure] of [[1, true], [0.1, false]]) for (const m of meshed(vaultSat({ from: [size, size], to: [size, size], l: 5 }))) {
    assert.deepEqual([m.closed, m.sure, m.skipped], [true, sure, {}], `${size} m`);
  }
  for (const [name, sat] of SOLIDS) for (const m of meshed(sat)) assert.equal(m.sure, true, `${name}: no such face, nothing in doubt`);
});
