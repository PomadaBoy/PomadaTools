// Zones cut near a cross-section of the solid (issue 101). Corridors, lofted decks and curved walls have
// corners all along, and a cut a few millimetres from a row of them goes through all the same:
// every Zone has the m³ of what lies in it. A wedge that really ends there is still not cut off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solidOf, divide, volume, isClosed, merge, cutByWalls, CRACK, SLIVER } from '../src/split.js';
import { zoneCells, zoneWalls } from '../src/zones.js';
import { axisPlan, splitStations } from '../src/stations.js';
import { triangles } from '../src/sketch.js';

const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not ${b}`);

/** A solid through cross-sections (rings of as many corners each, one after the other), its ends closed. apart: each length between two has corners of its own, a hair off, as cracks. */
function loft(rings, apart = 0) {
  const p = [], ix = [], k = rings[0].length;
  const quad = (a, b, c, d) => { const n = p.length / 3; for (const q of [a, b, c, d]) p.push(...q); ix.push(n, n + 1, n + 2, n, n + 2, n + 3); };
  const off = (q, i) => [q[0], q[1] + (i % 2) * apart, q[2]];
  for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < k; j++) quad(off(rings[i][j], i), off(rings[i + 1][j], i), off(rings[i + 1][(j + 1) % k], i), off(rings[i][(j + 1) % k], i));
  const cap = (r, turn) => { const n = p.length / 3; for (const q of r) p.push(...q); for (let j = 1; j + 1 < k; j++) ix.push(n, ...(turn ? [n + j + 1, n + j] : [n + j, n + j + 1])); };
  cap(rings[0], false); cap(rings.at(-1), true);
  const make = () => solidOf([{ positions: Float64Array.from(p), index: Uint32Array.from(ix) }]);
  let s = make();
  if (volume(s) < 0) { for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]]; s = make(); }
  assert.ok(isClosed(s) && volume(s) > 0);
  return s;
}

/** A slab 4 m wide (z 0 to 4) and 0.5 m thick with corners at these places along x. */
const slab = (xs) => loft(xs.map((x) => [[x, 0, 0], [x, 0, 4], [x, 0.5, 4], [x, 0.5, 0]]));

const AXIS = { name: 'Axis', ...axisPlan([[-1, 2], [21, 2]], [-1, 21]) };
const TOP = { origin: [0, 0.5, 0], u: [1, 0, 0], v: [0, 0, -1], n: [0, 1, 0] };
const asZone = (z) => ({ cells: zoneCells(z), walls: zoneWalls(z) });
/** The Zones of cuts square to x: along an axis, or sketched on the top. */
const ZONES = {
  axis: (cuts) => splitStations(AXIS, { from: 0, to: 20, left: 2, right: 2 }, { at: cuts }).map(asZone),
  sketch: (cuts) => [0, ...cuts].map((a, i) => asZone({ kind: 'sketch', plane: TOP, outline: [[a, -4], [cuts[i] ?? 20, -4], [cuts[i] ?? 20, 0], [a, 0]], holes: [] })),
};
/** The m³ in each Zone, and in none at the end. */
function volumes(s, zones) {
  const r = divide(s, zones), out = Array(zones.length + 1).fill(0), at = (z) => (z < 0 ? zones.length : z);
  if (r.parts) for (const x of r.parts) { assert.ok(isClosed(x.solid)); out[at(x.zone)] += x.volume; } else out[at(r.whole)] = volume(s);
  return out;
}

test('a slab with a cross-section 20 mm from a cut: each Zone has what lies in it, along an axis and sketched', () => {
  for (const [kind, zones] of Object.entries(ZONES)) for (const at of [9.96, 9.98, 10, 10.02, 10.04]) {
    const right = [10, (at - 5) * 2, (15 - at) * 2, 10, 0];
    volumes(slab([0, 10, 20]), zones([5, at, 15])).forEach((v, i) => near(v, right[i], 1e-6, `${kind}, cut at ${at}, Zone ${i + 1}:`));
  }
});

// ---------- anywhere ----------
/** Numbers from 0 to 1, always the same ones. */
const random = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/**
 * Solids 4 m wide and 0.5 m thick with cross-sections every `step` m: { s: the solid, near(k, off): a cut that far
 * from cross-section k, before(cut): m³ before it, axis and sketch: the Zones of cuts }. What is right is the section
 * times the length of the line through its middles, for a body with flat sides between any two planes.
 */
const R = 60, SHAPES = {
  straight: (step, n) => along(step, n, () => 0, 0),
  'curved in height': (step, n) => along(step, n, (x) => 6 * Math.sin(x / 9), 0),
  'skew to the cut': (step, n, rnd) => along(step, n, () => 0, rnd() < 0.5 ? 0.02 * rnd() : rnd() / 2),
  cracked: (step, n) => along(step, n, () => 0, 0, 0.0009),
  'curved in plan': (step, n) => {
    const a = step / R, to = (r, at, y) => [r * Math.sin(at), y, R - r * Math.cos(at)];
    const s = loft(Array.from({ length: n + 1 }, (_, i) => [to(R - 2, i * a, 0), to(R + 2, i * a, 0), to(R + 2, i * a, 0.5), to(R - 2, i * a, 0.5)]));
    const pts = Array.from({ length: Math.ceil((n * step + 4) / 0.5) + 1 }, (_, i) => (i * 0.5 - 2) / R);
    const axis = { name: 'Arc', ...axisPlan(pts.map((x) => { const q = to(R, x, 0); return [q[0], q[2]]; }), pts.map((x) => x * R), 0.5) };
    const half = a / 2, section = 4 * Math.cos(half) * 0.5, chord = 2 * R * Math.sin(half);
    return {
      s, near: (k, off) => k * step + off,
      before: (cut) => { const k = Math.min(n - 1, Math.floor(cut / step)); return section * (k * chord + chord / 2 + R * Math.cos(half) * Math.tan(cut / R - (k + 0.5) * a)); },
      axis: (cuts) => splitStations(axis, { from: 0, to: n * step, left: 2, right: 2 }, { at: cuts }).map(asZone),
      sketch: (cuts) => [-1, ...cuts].map((x, i) => {
        const y = cuts[i] ?? n * step + 1, at = (r, c) => { const q = to(r, c / R, 0); return [q[0], -q[2]]; };
        return asZone({ kind: 'sketch', plane: TOP, outline: [at(R + 4, x), at(R + 4, y), at(R - 4, y), at(R - 4, x)], holes: [] });
      }),
    };
  },
};
function along(step, n, height, skew, apart = 0) {
  const ring = (x) => [[0, 0], [4, 0], [4, 0.5], [0, 0.5]].map(([z, y]) => [x + skew * (z - 2), y + height(x), z]), L = n * step;
  const axis = { name: 'Axis', ...axisPlan([[-9, 2], [L + 9, 2]], [-9, L + 9]) };
  return {
    s: loft(Array.from({ length: n + 1 }, (_, i) => ring(i * step)), apart), near: (k, off) => k * step + skew * 2 + off, before: (cut) => 2 * cut,
    axis: (cuts) => splitStations(axis, { from: -2, to: L + 2, left: 2, right: 2 }, { at: cuts }).map(asZone),
    sketch: (cuts) => [-5, ...cuts].map((a, i) => asZone({ kind: 'sketch', plane: TOP, outline: [[a, -5], [cuts[i] ?? L + 5, -5], [cuts[i] ?? L + 5, 1], [a, 1]], holes: [] })),
  };
}

test('cuts 0 to 50 mm from a cross-section, one every 0.1 to 5 m: each Zone has what lies in it', () => {
  const rnd = random(101);
  for (const [name, make] of Object.entries(SHAPES)) for (const step of [0.1, 0.25, 0.5, 1, 2.5, 5]) {
    const n = Math.max(4, Math.round(10 / step)), x = make(step, n, rnd), whole = volume(x.s);
    for (const kind of ['axis', 'sketch']) for (let i = 0; i < 12; i++) {
      // two cuts, well inside the solid
      const third = Math.max(1, Math.floor(n / 3)), off = () => (i < 2 ? 0 : (rnd() < 0.5 ? -1 : 1) * 0.05 * rnd());
      const cuts = [x.near(third, off()), x.near(n - third, off())];
      const v = volumes(x.s, x[kind](cuts)), [a, b] = cuts.map(x.before), what = `${name}, every ${step} m, ${kind}, cut at ${cuts}:`;
      // a cut within 2 mm (CRACK) of the corners goes through them: so much of the section of 2 m²
      const tol = 2 * CRACK * 1.1 + (name === 'cracked' ? 0.004 : 0);
      near(v[0], a, tol, what);
      near(v[1], b - a, 2 * tol, what);
      near(v[2], whole - b, tol, what);
      near(v[0] + v[1] + v[2], whole, 1e-6, what);
    }
  }
});

// ---------- a joint ----------
/** Two halves of a slab (0 to 20, 4 m wide, 0.5 m thick) that meet a little skew to the cut: each has corners of its own along the joint (T-junctions), as Revit's triangles do. */
function jointed(skew, n) {
  const p = [], ix = [], zs = Array.from({ length: n + 1 }, (_, i) => 4 * i / n), joint = (z) => 10 + skew * (z - 2);
  const quad = (...q) => { const k = p.length / 3; p.push(...q.flat()); ix.push(k, k + 1, k + 2, k, k + 2, k + 3); };
  for (const y of [0, 0.5]) {
    const face = (...q) => quad(...(y ? q : q.reverse()));
    face([0, y, 4], [joint(4), y, 4], [joint(0), y, 0], [0, y, 0]);
    for (let i = 0; i < n; i++) face([joint(zs[i + 1]), y, zs[i + 1]], [20, y, zs[i + 1]], [20, y, zs[i]], [joint(zs[i]), y, zs[i]]);
  }
  for (const z of [0, 4]) for (const [a, b] of [[0, joint(z)], [joint(z), 20]]) { const q = [[a, 0, z], [a, 0.5, z], [b, 0.5, z], [b, 0, z]]; quad(...(z ? q.reverse() : q)); }
  quad([0, 0, 0], [0, 0, 4], [0, 0.5, 4], [0, 0.5, 0]);
  for (let i = 0; i < n; i++) quad([20, 0, zs[i]], [20, 0.5, zs[i]], [20, 0.5, zs[i + 1]], [20, 0, zs[i + 1]]);
  return solidOf([{ positions: Float64Array.from(p), index: Uint32Array.from(ix) }]);
}

test('a cut with corners of a joint within 2 mm of it, some of them past that: both pieces closed, each Zone what lies in it', () => {
  for (const [kind, zones] of Object.entries(ZONES)) for (const [skew, off] of [[0.0004, 0.0015], [0.0006, 0.0015], [0.001, 0.0015]]) for (const n of [2, 4, 5]) {
    const s = jointed(skew, n), at = 10 + off;
    assert.ok(isClosed(s)); near(volume(s), 40, 1e-9);
    const v = volumes(s, zones([5, at])), what = `${kind}, ${n} strips, ${skew * 4000} mm skew:`;
    near(v[1], 2 * (at - 5), 2 * CRACK, what); near(v[2], 2 * (20 - at), 2 * CRACK, what);
  }
});

// ---------- a side of its own ----------
/** A slab lying flat, 0.4 m thick, through layers: outlines ([[x, z], ...], each with corners of its own) from the bottom up, joined by how far round they are. */
function layered(layers) {
  const p = [], ix = [], ids = layers.map(({ y, outline }) => outline.map(([x, z]) => p.push(x, y, z) / 3 - 1));
  for (let l = 0; l + 1 < layers.length; l++) {
    const [a, b] = [layers[l], layers[l + 1]], [A, B] = [ids[l], ids[l + 1]];
    let i = 0, j = 0;
    while (i < A.length || j < B.length) {
      const f = i < A.length ? a.at[i + 1] : Infinity, g = j < B.length ? b.at[j + 1] : Infinity;
      if (f <= g) { ix.push(A[i], A[(i + 1) % A.length], B[j % B.length]); i++; } else { ix.push(A[i % A.length], B[(j + 1) % B.length], B[j]); j++; }
    }
  }
  const fill = ({ outline }, id, turn) => { for (const [i, j, k] of triangles(outline).tris) ix.push(...(turn ? [id[i], id[k], id[j]] : [id[i], id[j], id[k]])); };
  fill(layers[0], ids[0], true); fill(layers.at(-1), ids.at(-1), false);
  const make = () => solidOf([{ positions: Float64Array.from(p), index: Uint32Array.from(ix) }]);
  let s = make();
  if (volume(s) < 0) { for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]]; s = make(); }
  assert.ok(isClosed(s) && volume(s) > 0);
  return s;
}
/** An outline from corners [x, z], and where each is on the way round (0 to 1 a side: `at`), the same for every layer. */
const outlineOf = (sides) => ({ outline: sides.flatMap((side) => side.slice(0, -1).map(([q]) => q)), at: [...sides.flatMap((side, k) => side.slice(0, -1).map(([, f]) => k + f)), sides.length] });
const straightSide = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => [[a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n], i / n]);
/** A Zone of the whole of an outline [x, z] drawn, every edge of it a line. */
const drawn = (outline) => asZone({ kind: 'sketch', plane: { ...TOP, origin: [0, 0.4, 0] }, outline: outline.map(([x, z]) => [x, -z]).reverse(), holes: [] });
/** A slab 6 × 4 m whose side at x = 6 is an arc of `n` chords, bulging out (or in) by `rise`, `out` further out. */
const curved = (n, rise, out = 0) => {
  const r = (4 + rise * rise) / (2 * Math.abs(rise)), half = Math.asin(2 / r), way = Math.sign(rise);
  const arc = Array.from({ length: n + 1 }, (_, i) => { const a = -half + 2 * half * i / n; return [[6 + out + way * (r * Math.cos(a) - r * Math.cos(half)), 2 + r * Math.sin(a)], i / n]; });
  return outlineOf([straightSide([0, 0], [6 + out, 0], 1), arc, straightSide([6 + out, 4], [0, 4], 1), straightSide([0, 4], [0, 0], 1)]);
};

/** Drawn to the edge of its face the solid stays whole: no wall of the Zone cuts it. */
function uncut(s, outline, what) {
  const zone = drawn(outline);
  assert.equal(cutByWalls(s, zone.walls, CRACK, SLIVER).length, 1, what);
  assert.deepEqual(divide(s, [zone]), { whole: 0 }, what);
}

test('a sketch drawn to the edge of a face shaves nothing off a side a little further out, with cross-sections on its way too: a straight side, a curved one', () => {
  const straight = (out, n) => outlineOf([straightSide([0, 0], [6 + out, 0], n), straightSide([6 + out, 0], [6 + out, 4], n), straightSide([6 + out, 4], [0, 4], n), straightSide([0, 4], [0, 0], n)]);
  const at = (y, x) => ({ y, ...x });
  for (const out of [0.004, 0.015, 0.028]) for (const n of [1, 3, 8]) {
    const top = straight(0, 1), s = layered([at(0, straight(out, n)), at(0.1, straight(out * 0.6, n)), at(0.25, straight(out * 0.9, n)), at(0.4, top)]);
    uncut(s, top.outline, `straight, ${out} m out, ${n} pieces a side`);
  }
  for (const rise of [0.5, -0.3, -0.5, 1.2]) for (const n of [12, 16, 40]) for (const m of [13, 24, 37]) {
    const top = curved(n, rise), s = layered([at(0, curved(m, rise)), at(0.15, curved(m + 3, rise, 0.002)), at(0.4, top)]);
    uncut(s, top.outline, `${rise} m, ${n} chords on the face, ${m} on the side`);
  }
  // so far out that it is no wedge any more: what is past the face is in no Zone
  const top = straight(0, 1), s = layered([at(0, straight(0.1, 3)), at(0.4, top)]), v = volumes(s, [drawn(top.outline)]);
  near(v[0], 6 * 4 * 0.4, 1e-6); near(v[1], 4 * 0.1 * 0.4 / 2, 1e-6);
});

test('an L drawn along two sides a little further out: the wedge along the one is not cut off for the other that begins at its end', () => {
  const ell = (out, n) => outlineOf([straightSide([0, 0], [4 + out, 0], n), straightSide([4 + out, 0], [4 + out, 2 - out], n), straightSide([4 + out, 2 - out], [8, 2 - out], n), straightSide([8, 2 - out], [8, 5], n), straightSide([8, 5], [0, 5], n), straightSide([0, 5], [0, 0], n)]);
  const top = ell(0, 1);
  for (const m of [1, 2, 4]) uncut(layered([{ y: 0, ...ell(0.004, 5) }, { y: 0.2, ...ell(0.004, m) }, { y: 0.4, ...top }]), top.outline, `${m} pieces a side halfway`);
  // and where one is, the Zone has it back
  for (const out of [0.004, 0.015, 0.028]) for (const n of [1, 2, 5]) assert.deepEqual(divide(layered([{ y: 0, ...ell(out, n) }, { y: 0.4, ...top }]), [drawn(top.outline)]), { whole: 0 }, `${out} m out, ${n} pieces a side`);
});

test('a side along an arc that ends at an inner corner, further out halfway up: not shaved, chord by chord, for the side round the corner', () => {
  // from (-3, -2) along an arc about (0, 0) to (2, 0), then along x: an inner corner there; out: that much further out
  const round = (k, out) => {
    const r = 2 + out, end = Math.acos(out / r), at = (a) => [r * Math.sin(a), -r * Math.cos(a)];
    const arc = Array.from({ length: k + 1 }, (_, i) => [at(end * i / k), i / k]), corner = arc.at(-1)[0];
    return outlineOf([straightSide([-3, -r], [0, -r], 1), arc, straightSide(corner, [6, -out], 1), straightSide([6, -out], [6, 4], 1), straightSide([6, 4], [-3, 4], 1), straightSide([-3, 4], [-3, -r], 1)]);
  };
  for (const out of [0.01, 0.02, 0.028]) for (const k of [24, 48]) {
    const face = round(k, 0), s = layered([{ y: 0, ...face }, { y: 0.13, ...round(k, out * 0.9) }, { y: 0.27, ...round(k, out * 0.8) }, { y: 0.4, ...face }]);
    const ring = face.outline.map(([x, z]) => [x, -z]).reverse(), zone = asZone({ kind: 'sketch', plane: { ...TOP, origin: [0, 0.4, 0] }, outline: ring, holes: [], lines: [{ points: ring, closed: true }] });
    assert.ok(zone.walls.filter((w) => w.arc).length >= k);
    assert.equal(cutByWalls(s, zone.walls, CRACK, SLIVER).length, 1, `${out} m out, ${k} chords`);
    assert.deepEqual(divide(s, [zone]), { whole: 0 });
  }
});

test('a side further out halfway up is not cut off for another bit of the Element close in front of it', () => {
  const block = (x0, x1, z0, z1) => outlineOf([straightSide([x0, z0], [x1, z0], 1), straightSide([x1, z0], [x1, z1], 1), straightSide([x1, z1], [x0, z1], 1), straightSide([x0, z1], [x0, z0], 1)]);
  const face = block(0, 6, 0, 4), ahead = block(6.02, 7, 1, 3);
  const s = merge([layered([{ y: 0, ...face }, { y: 0.2, ...block(0, 6.01, 0, 4) }, { y: 0.4, ...face }]), layered([{ y: 0, ...ahead }, { y: 0.4, ...ahead }])]);
  assert.equal(cutByWalls(s, drawn(face.outline).walls, CRACK, SLIVER).length, 1);
});
