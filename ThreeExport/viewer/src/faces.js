// The whole face of an Element under a click (CONTEXT.md: Area), and what it measures: its area,
// the openings in it, which way it faces. A flat face is every triangle of the Element in that
// plane joined to the one clicked (sketch.js faceOf). A curved one (a round column, a curved
// wall) is all of its curve: Revit's say so by their normals, which turn along the face; a File
// without such normals (IFC) draws it as a row of flat strips, all about as wide, each turned a
// little from the one before.
// Pure: testable in Node.
import { faceOf, inRing, normalOf, ringArea, sketchPlane, to2, to3 } from './sketch.js';
import { CRACK, runsAlong } from './split.js';

const DEG = Math.PI / 180;
/** Two triangles' normals this near at the edge they share (radians): one curve, drawn smooth. */
const SMOOTH_EDGE = 2 * DEG;
/** A strip of a curve turns less than this from the one before (an IFC circle has 60, or 32: 6 or 11°; in a page saved before 2026-12-28 it has 11, 33° each, and each strip is a face of its own). */
const STRIP_TURN = 31 * DEG;
/** Strips are about as wide as each other: at most this many times. */
const STRIP_WIDTHS = 3;
/** Fewer strips than this are no curve: a deck with a crown, a wall with a bend. */
const STRIPS = 4;
/** A face that moved up to this far along its normal (metres) in a newer Version is still found. */
export const REACH = 0.5;
/** The edge on both sides of a door, or of a spot that something covers in it (covered.js), is on one line within this (metres). */
export const IN_LINE = 0.005;
/** Round an opening a curved face looks one way at least so much (1: all of it, 0: as round a pipe's end). */
const ONE_WAY = 0.2;
/** Two edges of a curved face this near to each other (metres) lie along each other, whatever points they end at: finer than its strips are. */
const ALONG = 1e-4;
/** A hole or a door smaller than this (m²) is none; nor is what is left of a face, or a spot covered in it (covered.js), or what of it is in a Zone (zonecut.js). */
export const TINY = 1e-4;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);

/** The solid's triangles, their normals and areas, and which share an edge: worked out once for each solid. */
const cache = new WeakMap();
function meshOf(s) {
  let m = cache.get(s);
  if (m) return m;
  const { p, t } = s, count = t.length / 3;
  const P = (i) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
  const normal = new Array(count), area = new Float64Array(count);
  for (let f = 0; f < count; f++) {
    const a = P(t[3 * f]), n = cross(sub(P(t[3 * f + 1]), a), sub(P(t[3 * f + 2]), a)), l = len(n);
    area[f] = l / 2;
    normal[f] = l > 0 ? [n[0] / l, n[1] / l, n[2] / l] : [0, 0, 0];
  }
  m = { P, count, normal, area, edges: null };
  cache.set(s, m);
  return m;
}
/** Which triangles have the edge between two vertices: "a,b" (a < b) -> [triangle, ...]. */
function edgesOf(s, m) {
  if (m.edges) return m.edges;
  m.edges = new Map();
  for (let f = 0; f < m.count; f++) {
    if (!(m.area[f] > 0)) continue;
    for (let k = 0; k < 3; k++) {
      const a = s.t[3 * f + k], b = s.t[3 * f + ((k + 1) % 3)], key = a < b ? `${a},${b}` : `${b},${a}`;
      const list = m.edges.get(key);
      if (list) list.push(f); else m.edges.set(key, [f]);
    }
  }
  return m.edges;
}

/** Whether triangle f is drawn curved: a corner's normal is not the triangle's own. */
function curvedAt(s, m, f) {
  for (let k = 0; k < 3; k++) {
    const i = 9 * f + 3 * k;
    if (dot([s.n[i], s.n[i + 1], s.n[i + 2]], m.normal[f]) < Math.cos(0.3 * DEG)) return true;
  }
  return false;
}
const cornerNormal = (s, f, v) => {
  for (let k = 0; k < 3; k++) if (s.t[3 * f + k] === v) return [s.n[9 * f + 3 * k], s.n[9 * f + 3 * k + 1], s.n[9 * f + 3 * k + 2]];
  return null;
};

/** Triangles reached from `seed` over shared edges that `joins(f, g, a, b)` lets through. */
function grow(s, m, seed, joins) {
  const edges = edgesOf(s, m), got = new Set([seed]), todo = [seed];
  while (todo.length) {
    const f = todo.pop();
    for (let k = 0; k < 3; k++) {
      const a = s.t[3 * f + k], b = s.t[3 * f + ((k + 1) % 3)];
      for (const g of edges.get(a < b ? `${a},${b}` : `${b},${a}`) ?? []) {
        if (got.has(g) || !joins(f, g, a, b)) continue;
        got.add(g);
        todo.push(g);
      }
    }
  }
  return [...got];
}

/** The curve drawn smooth that triangle `seed` is on. */
function smoothCurve(s, m, seed) {
  const same = Math.cos(SMOOTH_EDGE);
  return grow(s, m, seed, (f, g, a, b) => curvedAt(s, m, g) &&
    [a, b].every((v) => dot(cornerNormal(s, f, v), cornerNormal(s, g, v)) > same) && dot(m.normal[f], m.normal[g]) > 0);
}

/** The curve drawn as flat strips that triangle `seed` is on, or null when it is none: of fewer than so many. */
function stripCurve(s, m, seed, strips) {
  const edges = edgesOf(s, m), flat = Math.cos(0.1 * DEG), turn = Math.cos(STRIP_TURN);
  const stripAt = new Map();   // triangle -> its strip { ids, n }
  const strip = (f) => {
    if (stripAt.has(f)) return stripAt.get(f);
    const x = { ids: grow(s, m, f, (a, b) => dot(m.normal[a], m.normal[b]) > flat), n: m.normal[f] };
    for (const g of x.ids) stripAt.set(g, x);
    return x;
  };
  /** How wide a strip is, square to an edge it has. */
  const width = (x, a, b) => {
    const d = cross(x.n, sub(b, a)), l = len(d) || 1;
    let lo = Infinity, hi = -Infinity;
    for (const f of x.ids) for (let k = 0; k < 3; k++) {
      const v = dot(m.P(s.t[3 * f + k]), d) / l;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return hi - lo;
  };
  const first = strip(seed), got = new Set([first]), todo = [first];
  while (todo.length) {
    const x = todo.pop();
    for (const f of x.ids) for (let k = 0; k < 3; k++) {
      const a = s.t[3 * f + k], b = s.t[3 * f + ((k + 1) % 3)];
      for (const g of edges.get(a < b ? `${a},${b}` : `${b},${a}`) ?? []) {
        const c = dot(m.normal[f], m.normal[g]);
        if (c > flat || c < turn || curvedAt(s, m, g)) continue;
        const y = strip(g);
        if (got.has(y)) continue;
        const A = m.P(a), B = m.P(b), wx = width(x, A, B), wy = width(y, A, B);
        if (wx > STRIP_WIDTHS * wy || wy > STRIP_WIDTHS * wx) continue;
        got.add(y);
        todo.push(y);
      }
    }
  }
  return got.size >= strips ? [...got].flatMap((x) => x.ids) : null;
}

/**
 * The edges that only one of some triangles (ids) has: { open: [[a, b, f], ...]: vertices, and the triangle f on the left, joins: [[f, g], ...]: triangles that lie along each other there }.
 * Where one runs along another the other way, neither is an edge of the face, also when they end at other points (the halves of a round, each with points of its own on the line between them).
 */
function openOf(s, m, ids) {
  const mine = new Set(ids), edges = edgesOf(s, m), open = [];
  for (const f of ids) for (let k = 0; k < 3; k++) {
    const a = s.t[3 * f + k], b = s.t[3 * f + ((k + 1) % 3)];
    if (!(edges.get(a < b ? `${a},${b}` : `${b},${a}`) ?? []).some((g) => g !== f && mine.has(g))) open.push([a, b, f]);
  }
  const { of, runs } = runsAlong(s.p, open.map(([a, b]) => [a, b]), ALONG), bits = [], waiting = new Map(), joins = [];
  let j = 0;
  for (const [a, b, f] of open) {
    if (of.get(a) === of.get(b)) continue;   // (runsAlong has none for it)
    const run = runs[j++];
    for (let i = 1; i < run.length; i++) {
      const [u, v] = [run[i - 1], run[i]], bit = { u, v, f, isIn: false }, back = waiting.get(`${v},${u}`)?.find((x) => !x.isIn && x.f !== f);
      if (u === v) continue;
      bits.push(bit);
      if (back) { back.isIn = bit.isIn = true; joins.push([f, back.f]); } else { const key = `${u},${v}`; if (waiting.has(key)) waiting.get(key).push(bit); else waiting.set(key, [bit]); }
    }
  }
  if (!joins.length) return { open, joins };
  const at = new Map();   // a vertex for each place
  for (const [v, k] of of) if (!at.has(k)) at.set(k, v);
  return { open: bits.filter((x) => !x.isIn).map(({ u, v, f }) => [at.get(u), at.get(v), f]), joins };
}

/** [from, to] pairs joined end to end into closed rings of what `at` makes of each end. */
function ringsOf(pairs, key) {
  const from = new Map();
  for (const e of pairs) { const k = key(e[0]); if (from.has(k)) from.get(k).push(e); else from.set(k, [e]); }
  const rings = [];
  for (const start of pairs) {
    if (start.used) continue;
    const ring = [];
    let e = start;
    while (e && !e.used) {
      e.used = true;
      ring.push(e[0]);
      e = (from.get(key(e[1])) ?? []).find((x) => !x.used);
    }
    if (ring.length >= 3) rings.push(ring);
  }
  return rings;
}

/**
 * The doors in a wall's face: bites up out of its bottom edge, which goes on in the same line on
 * the other side. ring: the face's outline, anticlockwise; up: the way up on its plane; lap: how
 * far along once round it comes (the bottom edge of a whole round, laid flat). Each as its
 * outline, [[x, y], ...], with at: which of the ring's points those are.
 */
export function doorRings(ring, up, lap = 0) {
  const n = ring.length;
  const side = [up[1], -up[0]];   // along the bottom, the face above it
  const at = (i) => { const q = ring[i % n], l = i < n ? 0 : lap * Math.floor(i / n); return l ? [q[0] + l * side[0], q[1] + l * side[1]] : q; };
  const h = (q) => q[0] * up[0] + q[1] * up[1], x = (q) => q[0] * side[0] + q[1] * side[1];
  const bottom = (i) => { const a = at(i), b = at(i + 1), d = x(b) - x(a); return d > 1e-9 && Math.abs(h(b) - h(a)) <= Math.max(0.02 * d, 1e-6); };
  const bites = [];
  for (let i = 0; i < n; i++) {
    if (!bottom(i)) continue;
    const from = at(i + 1), pts = [from];
    for (let j = i + 1; j < i + n; j++) {
      if (j > i + 1 && bottom(j) && Math.abs(h(at(j)) - h(from)) <= IN_LINE) {
        if (x(at(j)) > x(from)) bites.push({ from: i, to: j, pts: [...pts], area: Math.abs(ringArea(pts)) });
        break;
      }
      const q = at(j + 1);
      if (h(q) < h(from) - IN_LINE) break;   // under the line: the face goes down there, no door
      pts.push(q);
    }
  }
  // one inside another (a step in a door's head) is part of it already
  const inside = (a, b) => a !== b && [0, n].some((k) => a.from + k >= b.from && a.to + k <= b.to) && a.to - a.from < b.to - b.from;
  return bites.filter((a) => a.area > TINY && !bites.some((b) => inside(a, b))).map((a) => Object.assign(a.pts, { at: a.pts.map((_, i) => (a.from + 1 + i) % n) }));
}

/** What an opening is besides its size. covered: a spot that Elements cover in a part of a face (covered.js), no opening of the face itself; held: one that an Area marked before has, taken off whatever its size. */
export const kindOf = ({ covered, held }) => ({ ...(covered ? { covered: true } : {}), ...(held ? { held: true } : {}) });

/** The nearest triangle facing along normal: at point (within CRACK), else the nearest straight in front of or behind it within reach. */
function seedAt(s, m, point, N, reach) {
  if (!(reach > CRACK)) return point;
  let best = null, near = reach;
  const cos = Math.cos(20 * DEG);
  for (let f = 0; f < m.count; f++) {
    const n = m.normal[f];
    if (dot(n, N) < cos) continue;
    const a = m.P(s.t[3 * f]), b = m.P(s.t[3 * f + 1]), c = m.P(s.t[3 * f + 2]);
    const t = dot(sub(a, point), n) / dot(N, n);
    if (Math.abs(t) >= near) continue;
    const q = [point[0] + t * N[0], point[1] + t * N[1], point[2] + t * N[2]];
    // inside it, a hair outside allowed (the click is rounded)
    if ([[a, b], [b, c], [c, a]].some(([u, v]) => dot(cross(sub(v, u), sub(q, u)), n) < -CRACK * len(sub(v, u)))) continue;
    near = Math.abs(t);
    best = { f, q };
  }
  return best;
}

/**
 * The whole face of solid s (split.js) at `point`, facing along `normal`; when no face is right
 * there, the nearest straight in front of or behind it within `reach` (a newer Version, where it
 * moved a little). up: the way up in the solid's frame. few: what a slot left of a curve is one too when it has fewer strips. null when there is none. Returns
 *   { ids      which of the solid's triangles it is
 *     id       the first of them: the same for every click on this face
 *     curved   whether it is a curved one
 *     flat     a flat one as sketch.js has it (faceOf: plane, tris, edges, area); null for a curved one
 *     normal   the way it faces (a curved one: on the whole)
 *     gaps     a flat one's openings, each as its outline on flat's plane (anticlockwise)
 *     border   its outline, holes too: [[a, b], ...] in the solid's frame
 *     area     without the openings, m²
 *     openings the holes in it and, on a wall, the doors (bites out of its bottom edge), m²
 *     opens    each of them: [{ area, of }], of: the size of the whole opening (a piece of the face
 *              has a part of one its edge goes through: facecut.js), and what else it is: kindOf
 *     rings    a curved one's openings, each as its outline in the solid's frame, in the order of opens
 *     facing   'Up', 'Down', 'Side' (within 45° of level), or 'Mixed' }
 */
export function wholeFace(s, point, normal, { up = [0, 1, 0], reach = 0, few = false } = {}) {
  const m = meshOf(s), l = len(normal);
  if (!(l > 0)) return null;
  const N = [normal[0] / l, normal[1] / l, normal[2] / l];
  const seed = seedAt(s, m, point, N, Math.max(reach, 2 * CRACK));
  if (!seed) return null;
  const curve = curvedAt(s, m, seed.f) ? smoothCurve(s, m, seed.f) : stripCurve(s, m, seed.f, few ? 2 : STRIPS);
  const face = curve && curve.length > 1 ? null : faceOf(s, seed.q, m.normal[seed.f]);
  if (!curve && !face?.ids.length) return null;
  const ids = (face ? face.ids : curve).sort((a, b) => a - b);
  if (!face) return curvedFace(s, ids, up);
  const out = { ids, id: ids[0], curved: false, flat: face, facing: waysOf(m, ids, up).facing }, opens = [];
  out.normal = normalOf(face.plane);
  out.border = face.edges.map((e) => [to3(face.plane, [e[0], e[1]]), to3(face.plane, [e[2], e[3]])]);
  const rings = ringsOf(face.edges.map((e) => [[e[0], e[1]], [e[2], e[3]]]), (q) => `${q[0]},${q[1]}`);
  const wall = Math.abs(dot(out.normal, up)) < 0.1;
  const o = face.plane.origin, top = wall ? to2(face.plane, [o[0] + up[0], o[1] + up[1], o[2] + up[2]]) : null;
  out.gaps = [];
  for (const r of rings) {
    const a = ringArea(r);
    if (a < -TINY) out.gaps.push([...r].reverse());
    else if (a > 0 && wall) out.gaps.push(...doorRings(r, top).map((d) => (ringArea(d) < 0 ? [...d].reverse() : d)));
  }
  for (const g of out.gaps) opens.push(ringArea(g));
  return Object.assign(out, { area: face.area }, sizesOf(opens));
}

const sizesOf = (opens) => ({ openings: opens.reduce((t, a) => t + a, 0), opens: opens.map((a) => ({ area: a, of: a })) });

/** Which way triangles face, their area and the sum of their normals: { facing, area, sum }. */
function waysOf(m, ids, up) {
  let area = 0;
  const sum = [0, 0, 0], ways = { Up: 0, Down: 0, Side: 0 };
  for (const f of ids) {
    const n = m.normal[f], c = dot(n, up), a = m.area[f];
    area += a;
    for (let k = 0; k < 3; k++) sum[k] += a * n[k];
    ways[c > Math.SQRT1_2 ? 'Up' : c < -Math.SQRT1_2 ? 'Down' : 'Side'] += a;
  }
  const [way, most] = Object.entries(ways).reduce((a, b) => (b[1] > a[1] ? b : a));
  return { facing: most >= 0.9 * area ? way : 'Mixed', area, sum };
}

/** Triangles of a solid (split.js) as a curved face: what wholeFace returns. */
export function curvedFace(s, ids, up = [0, 1, 0]) {
  const m = meshOf(s), { facing, area, sum } = waysOf(m, ids, up), rings = [], opens = [];
  // its border (openOf), the face on the left of each edge; n: the way it faces there
  const pairs = openOf(s, m, ids).open.map(([a, b, f]) => Object.assign([a, b], { n: m.normal[f] }));
  const L = len(sum), normal = L > 0.2 * area ? [sum[0] / L, sum[1] / L, sum[2] / L] : [0, 0, 0];
  const take = (size, r) => { opens.push(size); rings.push(r); }, borders = ringsOf(pairs, (v) => v);
  // one that stands, as a wall does, is laid flat: along it, and up. Its doors are found so, and every opening has its real size
  const stands = ids.every((f) => Math.abs(dot(m.normal[f], up)) < 0.1), ways = stands && new Map(pairs.map((e) => [`${e[0]},${e[1]}`, e.n]));
  if (stands) for (const r of borders) {
    let along = 0;
    const laid = r.map((v, i) => {
      const w = r[(i + 1) % r.length], t = cross(up, ways.get(`${v},${w}`) ?? up), q = [along, dot(m.P(v), up)];
      along += dot(sub(m.P(w), m.P(v)), t) / (len(t) || 1);
      return q;
    });
    const lap = Math.abs(along) > CRACK ? along : 0, size = lap ? 0 : ringArea(laid);   // lap: an end of a whole round, which goes round no hole
    if (size < -TINY) take(-size, r.map((i) => m.P(i)));
    else for (const d of doorRings(laid, [0, 1], lap)) {
      const p = d.at.map((i) => m.P(r[i])), low = dot(p[0], up);   // back along its foot, which is curved as its head is
      take(Math.abs(ringArea(d)), [...p, ...p.slice(1, -1).reverse().map((q) => { const h = dot(q, up) - low; return q.map((v, k) => v - h * up[k]); })]);
    }
  }
  // of another, a hole goes round the other way, seen from in front of the face there; the round
  // ends of a pipe lie across it and are none: it faces every way there, so all of them together none
  const near = new Map(pairs.map((e) => [e[0], e.n]));
  if (!stands) for (const r of borders) {
    const v = [0, 0, 0], n = [0, 0, 0], a0 = m.P(r[0]);
    let long = 0;
    for (let i = 0; i < r.length; i++) {
      const p = m.P(r[i]), q = m.P(r[(i + 1) % r.length]), c = cross(sub(p, a0), sub(q, a0)), w = near.get(r[i]), l = len(sub(q, p));
      long += l;
      for (let k = 0; k < 3; k++) { v[k] += c[k] / 2; n[k] += l * w[k]; }
    }
    const size = len(v), nl = len(n);
    if (size > TINY && nl > ONE_WAY * long && dot(v, n) < -0.5 * size * nl) take(size, r.map((i) => m.P(i)));
  }
  return { ids, id: ids[0], curved: true, flat: null, facing, normal, border: pairs.map((e) => Object.assign([m.P(e[0]), m.P(e[1])], { n: e.n })), area, ...sizesOf(opens), rings };
}

/**
 * The halves a slot left of a curved face (lots of the solid's triangles, one for each): each as curvedFace has it. One that lies in an opening of another, a
 * slot all round it, is not open there.
 */
export function curvedHalves(s, lots) {
  const m = meshOf(s), halves = lots.map((ids) => curvedFace(s, [...ids].sort((a, b) => a - b)));
  const at = halves.map(({ ids }) => { const f = ids.reduce((a, b) => (m.area[b] > m.area[a] ? b : a)), [a, b, c] = [0, 1, 2].map((k) => m.P(s.t[3 * f + k])); return { q: a.map((v, i) => (v + b[i] + c[i]) / 3), n: m.normal[f] }; });
  for (const y of halves) y.rings.forEach((ring, i) => {
    const o = ring[0], v = [0, 0, 0];
    for (let k = 1; k + 1 < ring.length; k++) { const c = cross(sub(ring[k], o), sub(ring[k + 1], o)); for (const j of [0, 1, 2]) v[j] += c[j]; }
    const way = v.map((x) => x / (len(v) || 1)), plane = sketchPlane(o, way), flat = ring.map((q) => to2(plane, q)), far = ring.map((q) => dot(sub(q, o), way)), lo = Math.min(...far) - IN_LINE, hi = Math.max(...far) + IN_LINE;
    // (seen straight on, and not one on the far side of the round)
    const less = halves.reduce((t, h, k) => { const d = dot(sub(at[k].q, o), way); return h !== y && Math.abs(dot(at[k].n, way)) > 0.1 && d > lo && d < hi && inRing(to2(plane, at[k].q), flat) ? t + h.area + h.openings : t; }, 0);
    if (!less) return;
    y.opens[i] = { area: y.opens[i].area - less, of: y.opens[i].of - less };
    y.openings -= less;
  });
  return halves;
}

/** Halves of a curved face (curvedHalves, all of them or some) as one, with halves: those, and solid: s; each has them too, itself alone. id: the face's. */
export function inHalves(s, halves, id) {
  const all = (k) => halves.flatMap((x) => x[k]), face = { ...curvedFace(s, all('ids').sort((a, b) => a - b)), id, opens: all('opens'), rings: all('rings'), openings: halves.reduce((t, x) => t + x.openings, 0) };
  for (const x of [face, ...halves]) { x.id = id; Object.defineProperties(x, { halves: { value: x === face ? halves : [x], configurable: true }, solid: { value: s, configurable: true } }); }   // (not handed on to what is made of it)
  return face;
}

/** Triangles of a curved face, to ask what lies on it (lyingOn): { tris, sag: how far they are from the curve at most, way: 1 where they bulge the way they face, -1 where they are hollow, 0 where they are flat }. put(q): where a point of its solid is now. */
export function curveOf(s, ids, put = (q) => q) {
  const m = meshOf(s), mine = new Set(ids), edges = edgesOf(s, m);
  let sag = 0, bend = 0;
  const tris = ids.map((f) => {
    for (let k = 0; k < 3; k++) {
      const a = s.t[3 * f + k], b = s.t[3 * f + ((k + 1) % 3)], width = (2 * m.area[f]) / (len(sub(m.P(b), m.P(a))) || Infinity);
      for (const g of edges.get(a < b ? `${a},${b}` : `${b},${a}`) ?? []) if (g !== f && mine.has(g)) {
        sag = Math.max(sag, (width / 2) * Math.tan(Math.acos(Math.max(-1, Math.min(1, dot(m.normal[f], m.normal[g])))) / 4));
        const v = [0, 1, 2].map((i) => s.t[3 * g + i]).find((i) => i !== a && i !== b);
        if (v != null) bend -= dot(sub(m.P(v), m.P(a)), m.normal[f]) * m.area[f];
      }
    }
    const p = [0, 1, 2].map((k) => put(m.P(s.t[3 * f + k]))), c = cross(sub(p[1], p[0]), sub(p[2], p[0])), l = len(c);
    if (!(l > 0)) return null;
    const n = c.map((v) => v / l), sides = p.map((a, k) => { const w = cross(sub(p[(k + 1) % 3], a), n), wl = len(w) || 1; return { w: w.map((v) => v / wl), d: dot(w, a) / wl }; });
    return { n, d: dot(n, p[0]), sides, lo: [0, 1, 2].map((i) => Math.min(p[0][i], p[1][i], p[2][i]) - REACH), hi: [0, 1, 2].map((i) => Math.max(p[0][i], p[1][i], p[2][i]) + REACH) };
  }).filter(Boolean);
  return { tris, sag, way: Math.abs(bend) > 1e-12 ? Math.sign(bend) : 0 };
}

const EACH = 16, ASKED = 1000;   // a triangle is asked for in so many points, of a face with many of them fewer; and how many at most
const STEP_G = 0.7548776662466927, STEP_H = 0.5698402909980532;   // steps that spread points evenly, no two rows of them alike (the R2 sequence)
/**
 * How much of some triangles (ids) of a solid lies on a curved face (curveOf) or straight in front of or behind it within REACH, facing as it does: { area: m²,
 * by the points asked for, off: how far in front of it, as a rule, uneven: how much farther in one place than in another }.
 * slack: how far beside a triangle is on it still.
 */
export function lyingOn(s, ids, { tris, sag }, slack = 1e-3 + sag) {
  const m = meshOf(s), n = Math.max(1, Math.min(EACH, Math.floor(ASKED / ids.length))), every = Math.max(1, Math.ceil(ids.length / ASKED));
  let area = 0, sum = 0, lo = Infinity, hi = -Infinity, at = 0;
  for (let j = 0; j < ids.length; j += every) {
    const f = ids[j], [a, b, c] = [0, 1, 2].map((k) => m.P(s.t[3 * f + k])), N = m.normal[f], size = (every * m.area[f]) / n;
    if (!(size > 0)) continue;
    const lo3 = [0, 1, 2].map((i) => Math.min(a[i], b[i], c[i])), hi3 = [0, 1, 2].map((i) => Math.max(a[i], b[i], c[i]));
    const near = tris.filter((t) => t.n[0] * N[0] + t.n[1] * N[1] + t.n[2] * N[2] > 0.8 && hi3[0] >= t.lo[0] && lo3[0] <= t.hi[0] && hi3[1] >= t.lo[1] && lo3[1] <= t.hi[1] && hi3[2] >= t.lo[2] && lo3[2] <= t.hi[2]);
    if (!near.length) { at += n; continue; }
    for (let k = 0; k < n; k++) {
      at++;
      let g = (at * STEP_G) % 1, h = (at * STEP_H) % 1;
      if (g + h > 1) { g = 1 - g; h = 1 - h; }
      const x = a[0] + g * (b[0] - a[0]) + h * (c[0] - a[0]), y = a[1] + g * (b[1] - a[1]) + h * (c[1] - a[1]), z = a[2] + g * (b[2] - a[2]) + h * (c[2] - a[2]);
      let best = null, least = REACH;
      for (const t of near) {
        const off = t.n[0] * x + t.n[1] * y + t.n[2] * z - t.d, far = Math.abs(off);
        if (far > least || (best != null && far === least)) continue;
        const wide = slack + 0.3 * far;   // (in front of a round its triangles gape)
        if (t.sides.every(({ w, d }) => w[0] * x + w[1] * y + w[2] * z - d <= wide)) { best = off; least = far; }
      }
      if (best != null) { area += size; sum += size * best; lo = Math.min(lo, best); hi = Math.max(hi, best); }
    }
  }
  return { area, off: area ? sum / area : 0, uneven: area ? hi - lo : 0 };
}

/**
 * What a curved face (ids) in a Zone is made of: [{ ids, lot, side, curved }, ...]: each what a point on it finds (wholeFace: a curve, or a strip beside fewer than makes one, or much
 * narrower than the next); lot: a number, the same for those that share edges; side: the same for those that lie along each other, whatever points the line between them has. (Lots
 * that touch at a corner only, or lie one in front of another, are sides of their own.) curved: whether that side is a curve.
 */
export function sidesOf(s, ids) {
  const m = meshOf(s), mine = new Set(ids), lotAt = new Map(), seen = new Set(), out = [], lots = lotsOf(s, ids), up = lots.map((_, i) => i), sideOf = (i) => { while (up[i] !== i) i = up[i]; return i; };
  lots.forEach((lot, i) => { for (const f of lot) lotAt.set(f, i); });
  if (lots.length > 1) for (const [f, g] of openOf(s, m, ids).joins) up[sideOf(lotAt.get(f))] = sideOf(lotAt.get(g));
  for (const f of ids) {
    if (seen.has(f)) continue;
    const curve = curvedAt(s, m, f) ? smoothCurve(s, m, f) : stripCurve(s, m, f, STRIPS), isCurve = curve?.length > 1;
    const got = (isCurve ? curve : grow(s, m, f, (a, b) => dot(m.normal[a], m.normal[b]) > Math.cos(0.1 * DEG))).filter((g) => mine.has(g) && !seen.has(g));
    for (const g of got) seen.add(g);
    out.push({ ids: got, lot: lotAt.get(f), side: sideOf(lotAt.get(f)), curved: isCurve });
  }
  for (const x of out) { const its = out.filter((y) => y.side === x.side), ways = its.map((y) => m.normal[y.ids[0]]); x.curved = its.some((y) => y.curved) || ways.filter((n, i) => !ways.slice(0, i).some((o) => dot(n, o) > Math.cos(0.1 * DEG))).length >= STRIPS; }
  return out;
}

/** The triangles of a face (ids) that hang together, lot by lot: [[f, ...], ...]. */
function lotsOf(s, ids) {
  const m = meshOf(s), mine = new Set(ids), out = [], seen = new Set();
  for (const f of ids) {
    if (seen.has(f)) continue;
    const lot = grow(s, m, f, (_, g) => mine.has(g));
    for (const g of lot) seen.add(g);
    out.push(lot);
  }
  return out;
}

/** Whether q is on triangle f of a solid, within tol of it (m); n: only when that faces along n too (null: whichever way). */
export function onTriangle({ p, t }, f, q, n = null, tol = 1e-3) {
  const a = 3 * t[3 * f], b = 3 * t[3 * f + 1], c = 3 * t[3 * f + 2];
  const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
  const Nx = uy * vz - uz * vy, Ny = uz * vx - ux * vz, Nz = ux * vy - uy * vx, l2 = Nx * Nx + Ny * Ny + Nz * Nz, l = Math.sqrt(l2);
  const wx = q[0] - p[a], wy = q[1] - p[a + 1], wz = q[2] - p[a + 2];
  if (!(l > 0) || (n && Nx * n[0] + Ny * n[1] + Nz * n[2] < 0.99 * l) || Math.abs(wx * Nx + wy * Ny + wz * Nz) > tol * l) return false;
  // its share of each corner
  const g = ((uy * wz - uz * wy) * Nx + (uz * wx - ux * wz) * Ny + (ux * wy - uy * wx) * Nz) / l2;
  const h = ((wy * vz - wz * vy) * Nx + (wz * vx - wx * vz) * Ny + (wx * vy - wy * vx) * Nz) / l2;
  return g >= -1e-6 && h >= -1e-6 && g + h <= 1 + 1e-6;
}

/**
 * Which triangles of solid k lie on the face with triangles ids of solid s, facing as it does; d:
 * from k's frame to s's. Right on it: a cut that grazes a round column is a millimetre inside it.
 */
export function trianglesOn(s, ids, k, d) {
  const box = (S, f, by) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const v = S.p[3 * S.t[3 * f + j] + i] + by[i]; if (v < lo[i]) lo[i] = v; if (v > hi[i]) hi[i] = v; }
    return [lo, hi];
  };
  // the face's triangles by where they are, in cells of a grid
  const boxes = ids.map((f) => box(s, f, [0, 0, 0])), lo = [0, 1, 2].map((i) => boxes.reduce((t, b) => Math.min(t, b[0][i]), Infinity) - 0.002), hi = [0, 1, 2].map((i) => boxes.reduce((t, b) => Math.max(t, b[1][i]), -Infinity) + 0.002);
  const n = Math.max(1, Math.min(40, Math.ceil(Math.sqrt(ids.length)))), w = [0, 1, 2].map((i) => (hi[i] - lo[i]) / n), cell = (x, i) => Math.max(0, Math.min(n - 1, Math.floor((x - lo[i]) / w[i]))), grid = new Map();
  boxes.forEach((b, j) => {
    const [a, c] = [b[0].map((x, i) => cell(x - 0.001, i)), b[1].map((x, i) => cell(x + 0.001, i))];
    for (let x = a[0]; x <= c[0]; x++) for (let y = a[1]; y <= c[1]; y++) for (let z = a[2]; z <= c[2]; z++) {
      const key = (x * n + y) * n + z, list = grid.get(key);
      if (list) list.push(ids[j]); else grid.set(key, [ids[j]]);
    }
  });
  const out = [], { normal, area, count } = meshOf(k);
  for (let f = 0; f < count; f++) {
    if (!(area[f] > 0)) continue;
    const q = [0, 1, 2].map((i) => (k.p[3 * k.t[3 * f] + i] + k.p[3 * k.t[3 * f + 1] + i] + k.p[3 * k.t[3 * f + 2] + i]) / 3 + d[i]);
    if (q.some((x, i) => x < lo[i] || x > hi[i])) continue;
    if ((grid.get((cell(q[0], 0) * n + cell(q[1], 1)) * n + cell(q[2], 2)) ?? []).some((g) => onTriangle(s, g, q, normal[f], 1e-4))) out.push(f);
  }
  return out;
}

/** Only some triangles of a solid, moved by d, as a solid. */
export function pickTriangles(k, ids, d) {
  const at = new Map(), p = [], t = [], n = [], src = [];
  for (const f of ids) {
    for (let j = 0; j < 3; j++) {
      const v = k.t[3 * f + j];
      if (!at.has(v)) { at.set(v, p.length / 3); p.push(k.p[3 * v] + d[0], k.p[3 * v + 1] + d[1], k.p[3 * v + 2] + d[2]); }
      t.push(at.get(v));
      n.push(k.n[9 * f + 3 * j], k.n[9 * f + 3 * j + 1], k.n[9 * f + 3 * j + 2]);
    }
    src.push(k.src[f]);
  }
  return { p: Float64Array.from(p), t: Uint32Array.from(t), n: Float32Array.from(n), src: Uint16Array.from(src), cut: new Uint8Array(ids.length) };
}
