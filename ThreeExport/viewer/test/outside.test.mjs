// The outside of an Element's shape (src/outside.js): shapes whose surface is known by hand;
// solids of one Element against each other, near each other and apart; thin plates; the Parts of a
// cut shape adding up to it; against every pair of triangles looked at one by one; big ones, in time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outsideArea } from '../src/outside.js';
import { solidOf, divide } from '../src/split.js';
import { box, prism } from './rooms-sample.mjs';

/** Solids as one shape, not welded, a turn (radians, about x + y + z) and a move away from the axes first. */
function shape(list, turn = 0, by = [0, 0, 0]) {
  const p = [], t = [], c = Math.cos(turn), s = Math.sin(turn) / Math.sqrt(3), k = (1 - c) / 3;
  for (const x of list) {
    const first = p.length / 3, q = x.positions;
    for (let i = 0; i < q.length; i += 3) {
      const [a, b, d] = [q[i], q[i + 1], q[i + 2]], m = k * (a + b + d);
      p.push(c * a + s * (d - b) + m + by[0], c * b + s * (a - d) + m + by[1], c * d + s * (b - a) + m + by[2]);
    }
    for (const i of x.indices) t.push(i + first);
  }
  return { p, t };
}
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not ${b}`);
const ring = (r, n) => Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]);

test('the faces of one solid, all of them, and of several without those against each other, turned any way', () => {
  const A = box(0, 0, 0, 2, 3, 4);
  for (const [turn, by] of [[0, [0, 0, 0]], [0.7, [3, -2, 5]], [2.1, [-40, 8, 1]]]) {
    const at = (list) => outsideArea(shape(list, turn, by));
    near(at([A]), 52, 1e-4, 'a box');
    near(at([A, box(2, 0, 0, 5, 3, 4)]), 94, 1e-4, 'a box beside it, face to face');
    near(at([A, box(2, 1, 1, 5, 2, 2)]), 52 + 14 - 2, 1e-4, 'a small one against it: what it covers goes, on both');
    near(at([A, box(2, -1, -1, 5, 1, 1)]), 52 + 32 - 2, 1e-4, 'one past its corner');
    near(at([A, box(2.0005, 0, 0, 5, 3, 4)]), 94, 0.01, 'half a millimetre apart: against it');
    near(at([A, box(2.005, 0, 0, 5, 3, 4)]), 118, 0.1, '5 mm apart: not');
    near(at([box(0, 0, 0, 2, 3, 0.0005)]), 12.005, 1e-3, 'a plate half a millimetre thick has both its sides');
  }
});

test('segments, layers round a pipe; a sheet with two sides; nothing', () => {
  near(outsideArea(shape(Array.from({ length: 50 }, (_, i) => box(i, 0, 0, i + 1, 1, 10)))), 2 * (50 + 500 + 10), 1e-3, 'fifty segments of a deck');
  const pipe = shape([prism(ring(1, 200), [], 0, 3), prism(ring(1.5, 200), [ring(1, 200)], 0, 3), prism(ring(2, 200), [ring(1.5, 200)], 0, 3)]);
  near(outsideArea(pipe), 2 * Math.PI * 4 + 4 * Math.PI * 3, 0.02, 'three layers: the outermost and the ends');
  const sheet = { p: [0, 0, 0, 2, 0, 0, 2, 3, 0, 0, 3, 0], t: [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2] };
  assert.equal(outsideArea(sheet), 12);
  assert.equal(outsideArea({ p: [], t: [] }), 0);
});

test('a cut shape: its Parts without their cut faces add up to it', () => {
  const { p, t } = shape(Array.from({ length: 20 }, (_, i) => box(i, 0, 0, i + 1, 1, 10)));
  const deck = solidOf([{ positions: p, index: t }]), n = [Math.SQRT1_2, 0, Math.SQRT1_2];
  const { parts } = divide(deck, [{ cells: [[{ n, d: 9.3 }]] }]);
  assert.equal(parts.length, 2);
  const each = parts.map((x) => outsideArea(x.solid));
  near(outsideArea(deck), 460, 1e-6, 'whole');
  near(each[0] + each[1], 460, 1e-6, 'its Parts');
  assert.ok(each.every((a) => a > 100));
});

test('thousands of boxes in one plane do not hold the page up', () => {
  const tiles = [];
  for (let i = 0; i < 60; i++) for (let j = 0; j < 60; j++) tiles.push(box(i, 0, j, i + 1, 1, j + 1), box(i, 1, j, i + 1, 2, j + 1));
  const s = shape(tiles), t0 = performance.now();
  near(outsideArea(s), 2 * 3600 + 4 * 120, 1e-3, 'two layers of 3600');
  assert.ok(performance.now() - t0 < 2500, `${Math.round(performance.now() - t0)} ms`);
  console.log(`# ${Math.round(performance.now() - t0)} ms`);
});

/** The same by hand, slowly: every triangle against every other one that looks at it in its plane, clipped in that plane. */
function slowly({ p, t }) {
  const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const tris = Array.from({ length: t.length / 3 }, (_, f) => {
    const q = [0, 1, 2].map((k) => [...p.slice(3 * t[3 * f + k], 3 * t[3 * f + k] + 3)]), c = cross(sub(q[1], q[0]), sub(q[2], q[0])), l = Math.hypot(...c);
    return { q, area: l / 2, n: c.map((x) => x / l) };
  });
  let out = 0;
  for (const a of tris) {
    out += a.area;
    for (const b of tris) {
      if (dot(a.n, b.n) > -0.99999 || !b.q.every((x) => Math.abs(dot(a.n, sub(x, a.q[0]))) < 1e-5)) continue;
      let poly = a.q;
      for (let i = 0; i < 3; i++) {
        const inward = cross(b.n, sub(b.q[(i + 1) % 3], b.q[i])), side = (x) => dot(inward, sub(x, b.q[i]));
        poly = poly.flatMap((x, k) => {
          const y = poly[(k + 1) % poly.length], s = side(x), e = side(y);
          return [...(s >= 0 ? [x] : []), ...((s > 0 && e < 0) || (s < 0 && e > 0) ? [x.map((v, j) => v + (s / (s - e)) * (y[j] - v))] : [])];
        });
      }
      for (let k = 1; k + 1 < poly.length; k++) out -= dot(a.n, cross(sub(poly[k], poly[0]), sub(poly[k + 1], poly[0]))) / 2;
    }
  }
  return out;
}

test('the same as every pair of triangles looked at one by one: tubes, tiles and blocks piled up, turned any way', () => {
  let seed = 7;
  const r = (a, b) => { seed = (seed * 16807) % 2147483647; return a + ((b - a) * seed) / 2147483647; };
  for (let n = 0; n < 24; n++) {
    const list = [];
    // blocks on one another, each somewhere over the one below; a round post through none of them, on the last
    let z = 0;
    for (let i = 0; i < 6; i++) { const x = r(-1, 1), y = r(-1, 1), h = r(0.01, 0.6); list.push(box(x, y, z, x + r(0.5, 3), y + r(0.5, 3), z + h)); z += h; }
    list.push(prism(ring(0.4, 24), [], z, z + 2), prism(ring(0.7, 24), [ring(0.4, 24)], z, z + r(0.5, 2)));
    // tiles beside each other under it all
    for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) list.push(box(i - 2, j - 2, -0.1, i - 1, j - 1, 0));
    const s = shape(list, n % 4 === 0 ? 0 : n % 4 === 1 ? Math.PI / 4 : r(0, 6), [r(-20, 20), r(-20, 20), r(-20, 20)]), want = slowly(s);
    near(outsideArea(s), want, 1e-6 * want, `pile ${n}`);
  }
});

test('a small shape after a very big one, and in arrays of either kind: the same', () => {
  const small = shape([box(0, 0, 0, 2, 3, 4), box(2, 0, 0, 5, 3, 4)], 0.7), was = outsideArea(small);
  const big = shape(Array.from({ length: 11000 }, (_, i) => box(3 * (i % 100), 3 * Math.floor(i / 100), 0, 3 * (i % 100) + 1, 3 * Math.floor(i / 100) + 1, 1)));
  near(outsideArea(big), 6 * 11000, 1e-3, '132,000 triangles, no two against each other');
  assert.equal(outsideArea(small), was);
  assert.equal(outsideArea({ p: Float64Array.from(small.p), t: Uint32Array.from(small.t) }), was);
});
