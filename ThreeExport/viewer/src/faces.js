// The whole face of an Element under a click (CONTEXT.md: Area), and what it measures: its area,
// the openings in it, which way it faces. A flat face is every triangle of the Element in that
// plane joined to the one clicked (sketch.js faceOf). A curved one (a round column, a curved
// wall) is all of its curve: Revit's say so by their normals, which turn along the face; a File
// without such normals (IFC) draws it as a row of flat strips, all about as wide, each turned a
// little from the one before. A gentle one (gentle.js: a deck, a road, a ramp) is a flat one here:
// laid on a level plane, with its heights.
// Pure: testable in Node.
import { faceOf, faceOn, inRing, normalOf, ringArea, sketchPlane, to2, to3 } from './sketch.js';
import { CRACK, runsAlong } from './split.js';
import { borderOn, Gentle, sizeOn } from './gentle.js';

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

// ---------- faces that are nearly flat ----------
// A bridge deck, a road or a ramp may turn so little from triangle to triangle that none of the above sees a curve in it. The triangles in the plane of
// the one clicked are only a piece of it then, and from another triangle it is another piece, which may lie partly on the first. So on a top or an
// underside all that goes on with hardly a turn is one face, whichever triangle is clicked; on a side the bigger piece has what both do.

/** Two triangles that turn no more than this at the edge they share go on into each other; drawn smooth, their normals there. (A little more than where stripsOf's strips begin: with nothing between the two, whatever is rounded.) */
const HARDLY = Math.cos(0.105 * DEG);
/** Triangles that turn more than this from the one clicked are never in its plane (sketch.js faceOf), */
const IN_PLANE = Math.cos(1 * DEG);
/** nor those farther from it than this (metres). */
const OFF_PLANE = 1e-3;
/** A face looks up or down, all of it, within this: it can be laid on a level plane (18 %; decks and ramps have less). */
const LEVEL = Math.cos(10 * DEG);

/** The normal a triangle is drawn with at q, a point on it. */
function normalAt(s, m, f, q) {
  const [a, b, c] = [0, 1, 2].map((k) => m.P(s.t[3 * f + k])), n = m.normal[f], part = (u, v) => dot(cross(sub(u, q), sub(v, q)), n), w = [part(b, c), part(c, a), part(a, b)];
  const out = [0, 1, 2].map((i) => w[0] * s.n[9 * f + i] + w[1] * s.n[9 * f + 3 + i] + w[2] * s.n[9 * f + 6 + i]), l = len(out);
  return l > 0 ? out.map((x) => x / l) : n;
}
/** Whether one of two triangles is in the plane of the other, as faceOf has it: then a click on that takes both. */
function isInPlaneOf(s, m, f, g) {
  if (dot(m.normal[f], m.normal[g]) < IN_PLANE) return false;
  const lies = (x, y) => { const a = m.P(s.t[3 * y]); return [0, 1, 2].every((k) => Math.abs(dot(sub(m.P(s.t[3 * x + k]), a), m.normal[y])) <= OFF_PLANE); };
  return lies(f, g) || lies(g, f);
}
/** Which way some triangles look on the whole, and whether all of them do within 10 degrees: { n, isOneWay }. */
function lookOf(m, ids) {
  const n = [0, 0, 0];
  for (const f of ids) for (let k = 0; k < 3; k++) n[k] += m.area[f] * m.normal[f][k];
  const l = len(n) || 1, way = n.map((x) => x / l);
  return { n: way, isOneWay: ids.every((f) => dot(m.normal[f], way) > LEVEL || m.area[f] < 1e-6) };
}
/** The same of a lot, with the box around it ([lo, hi]) and whether it lies in one plane. */
function lotLook(s, m, ids) {
  const { n, isOneWay } = lookOf(m, ids), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const f of ids) for (let k = 0; k < 3; k++) for (let i = 0, v = 3 * s.t[3 * f + k]; i < 3; i++) { const x = s.p[v + i]; if (x < lo[i]) lo[i] = x; if (x > hi[i]) hi[i] = x; }
  return { n, isOneWay, lo, hi, isFlat: isOneWay && isPlane(s, m, ids, n) };
}
/** Whether some triangles lie in one plane, as faceOf has one. */
function isPlane(s, m, ids, n = lookOf(m, ids).n) {
  let lo = Infinity, hi = -Infinity;
  for (const f of ids) {
    if (m.area[f] > TINY && dot(m.normal[f], n) < IN_PLANE) return false;
    for (let k = 0; k < 3; k++) { const v = 3 * s.t[3 * f + k], d = s.p[v] * n[0] + s.p[v + 1] * n[1] + s.p[v + 2] * n[2]; if (d < lo) lo = d; if (d > hi) hi = d; }
  }
  return hi - lo <= OFF_PLANE;
}

/**
 * A solid's triangles in lots that go on into each other over the edges they share, worked out once: { of: triangle -> its lot, all: [[triangle, ...], ...],
 * isBent: triangle -> whether it is drawn curved }. A lot is drawn curved, all of it, or not at all.
 */
function lotsIn(s, m) {
  if (m.lots) return m.lots;
  const up = Int32Array.from({ length: m.count }, (_, f) => f), find = (f) => { while (up[f] !== f) f = up[f] = up[up[f]]; return f; };
  const isBent = Uint8Array.from({ length: m.count }, (_, f) => (m.area[f] > 0 && curvedAt(s, m, f) ? 1 : 0));
  const isSmooth = (f, g, a, b, cos) => [a, b].every((v) => dot(cornerNormal(s, f, v), cornerNormal(s, g, v)) > cos);
  const goesOn = (f, g, a, b) => (isBent[f] ? dot(m.normal[f], m.normal[g]) > 0 && isSmooth(f, g, a, b, Math.cos(SMOOTH_EDGE)) : (dot(m.normal[f], m.normal[g]) > IN_PLANE && isSmooth(f, g, a, b, HARDLY)) || isInPlaneOf(s, m, f, g));
  for (const [key, list] of edgesOf(s, m)) {
    if (list.length < 2) continue;
    const [a, b] = key.split(',').map(Number);
    for (let i = 1; i < list.length; i++) for (let j = 0; j < i; j++) {
      const f = list[i], g = list[j];
      if (isBent[f] === isBent[g] && find(f) !== find(g) && goesOn(f, g, a, b)) up[find(f)] = find(g);
    }
  }
  const at = new Map(), of = new Int32Array(m.count).fill(-1), all = [];
  for (let f = 0; f < m.count; f++) if (m.area[f] > 0) { const r = find(f); if (!at.has(r)) { at.set(r, all.length); all.push([]); } of[f] = at.get(r); all[of[f]].push(f); }
  /** The edges that are a lot's on one side only: [a, b, f], the triangle on their left. */
  const rims = all.map((ids) => ids.flatMap((f) => [0, 1, 2].flatMap((k) => { const a = s.t[3 * f + k], b = s.t[3 * f + ((k + 1) % 3)]; return edgesOf(s, m).get(a < b ? `${a},${b}` : `${b},${a}`).some((g) => g !== f && of[g] === of[f]) ? [] : [[a, b, f]]; })));
  return (m.lots = { of, all, isBent, rims, looks: new Map(), faces: new Map(), curves: new Map(), cells: null });
}

/** The lots that may touch the box of one (lotLook's), by cells of a grid over the solid. */
function lotsNear(lots, lookAt, { lo, hi }) {
  if (!lots.cells) {
    const from = [Infinity, Infinity, Infinity], to = [-Infinity, -Infinity, -Infinity], boxes = lots.all.map((_, i) => lookAt(i)), n = Math.max(1, Math.min(24, Math.ceil(Math.cbrt(boxes.length))));
    for (const x of boxes) for (let i = 0; i < 3; i++) { from[i] = Math.min(from[i], x.lo[i]); to[i] = Math.max(to[i], x.hi[i]); }
    lots.cells = { from, n, w: from.map((x, i) => Math.max((to[i] - x) / n, 1e-9)), at: Array.from({ length: n ** 3 }, () => []) };
    boxes.forEach((x, i) => { for (const c of cellsOf(lots.cells, x)) lots.cells.at[c].push(i); });
  }
  const out = new Set();
  for (const c of cellsOf(lots.cells, { lo, hi })) for (const i of lots.cells.at[c]) out.add(i);
  return out;
}
function cellsOf({ from, n, w }, { lo, hi }) {
  const at = (x, i) => Math.max(0, Math.min(n - 1, Math.floor((x - from[i]) / w[i]))), a = lo.map((x, i) => at(x - CRACK, i)), b = hi.map((x, i) => at(x + CRACK, i)), out = [];
  for (let x = a[0]; x <= b[0]; x++) for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) out.push((x * n + y) * n + z);
  return out;
}

/** All that goes on with hardly a turn from the lot of a triangle: the lots over edges, strips of one curve, and lots that lie along each other with other points on the line between them. The same from any of its triangles. */
function goingOn(s, m, seed, up, few) {
  const lots = lotsIn(s, m), { of, all, isBent, rims, looks } = lots, its = new Set([of[seed]]), done = new Set();
  const lookAt = (i) => looks.get(i) ?? looks.set(i, lotLook(s, m, all[i])).get(i);
  /** Of a triangle drawn curved and one that is not, at a point both have: whether they go on into each other. Only of a top or an underside: of a wall what is curved stays a face, and what is flat; and so does a flat top beside a round edge. */
  const isMixed = (f, g, at) => {
    const [bent, flat] = isBent[f] ? [f, g] : [g, f], C = lookAt(of[bent]), P = lookAt(of[flat]);
    return C.isOneWay && P.isOneWay && Math.abs(dot(C.n, up)) > LEVEL && dot(C.n, P.n) > LEVEL && dot(m.normal[f], m.normal[g]) > IN_PLANE && at.every((q) => dot(normalAt(s, m, f, q), normalAt(s, m, g, q)) > HARDLY) && (!P.isFlat || isInPlaneOf(s, m, f, g));
  };
  for (const i of its) {
    // a curve drawn as strips
    if (!isBent[all[i][0]]) for (const f of all[i]) {
      if (done.has(f)) continue;
      const curve = curveWith(s, m, f, few);
      for (const g of curve ?? [f]) { done.add(g); if (of[g] >= 0) its.add(of[g]); }
    }
    const here = lookAt(i);
    if (!here.isOneWay) continue;
    for (const [a, b, f] of rims[i]) for (const g of edgesOf(s, m).get(a < b ? `${a},${b}` : `${b},${a}`)) if (!its.has(of[g]) && isBent[f] !== isBent[g] && isMixed(f, g, [m.P(a), m.P(b)])) its.add(of[g]);
    // those along its rim
    const near = [...lotsNear(lots, lookAt, here)].filter((j) => { const x = lookAt(j); return !its.has(j) && x.isOneWay && dot(x.n, here.n) > LEVEL && [0, 1, 2].every((k) => x.lo[k] <= here.hi[k] + CRACK && x.hi[k] >= here.lo[k] - CRACK); });
    if (!near.length) continue;
    const rim = [...rims[i], ...near.flatMap((j) => rims[j])], { runs, of: points } = runsAlong(s.p, rim.map(([a, b]) => [a, b]), CRACK), bits = new Map(), at = new Map();
    for (const [v, k] of points) if (!at.has(k)) at.set(k, m.P(v));
    let k = 0;
    for (const [a, b, f] of rim) {
      if (points.get(a) === points.get(b)) continue;   // (runsAlong has none for it)
      const run = runs[k++];
      for (let j = 1; j < run.length; j++) {
        const [u, v] = [run[j - 1], run[j]], mid = at.get(u).map((x, n) => (x + at.get(v)[n]) / 2);
        for (const g of bits.get(`${v},${u}`) ?? []) {
          if ((of[f] === i) === (of[g] === i)) continue;
          const other = of[f] === i ? of[g] : of[f];
          if (its.has(other)) continue;
          if (isBent[f] !== isBent[g] ? isMixed(f, g, [mid]) : (dot(m.normal[f], m.normal[g]) > IN_PLANE && dot(normalAt(s, m, f, mid), normalAt(s, m, g, mid)) > HARDLY) || (!isBent[f] && isInPlaneOf(s, m, f, g))) its.add(other);
        }
        const key = `${u},${v}`;
        if (bits.has(key)) bits.get(key).push(f); else bits.set(key, [f]);
      }
    }
  }
  return [...its].flatMap((i) => all[i]);
}

/**
 * The face a triangle is on: { ids, isCurve: whether it is a curve, as it is drawn or by its strips, isGentle: whether it is one to be laid on a level
 * plane }, or { by: the triangle whose plane it is, null: its own (main: the same of the biggest there), among: the only ones looked at, or null: any, all: those that go on into it }.
 */
function faceWith(s, m, seed, up, few) {
  const { faces } = lotsIn(s, m), key = `${up}|${few}`;
  if (!faces.has(key)) faces.set(key, new Map());
  const known = faces.get(key);
  if (known.has(seed)) return known.get(seed);
  const all = goingOn(s, m, seed, up, few), sizes = all.reduce((t, f) => t + m.area[f], 0), isLevel = (ids) => { const c = dot(m.normal[ids[0]], up) > 0 ? 1 : -1; return ids.every((f) => c * dot(m.normal[f], up) > LEVEL || m.area[f] < 1e-6); };
  const asCurve = (ids) => { const { n } = lookOf(m, ids), its = { ids, isCurve: true, isGentle: isLevel(ids) && !new Gentle(s, ids, sketchPlane(m.P(s.t[3 * ids[0]]), up.map((x) => (dot(n, up) > 0 ? x : -x)))).isDouble() }; for (const f of ids) known.set(f, its); return its; };
  const curveAt = (f) => curveWith(s, m, f, few);
  const own = curveAt(seed), sizeOf = (ids) => ids.reduce((t, f) => t + m.area[f], 0);
  if (own?.length >= all.length) return asCurve(own);
  // (what is drawn curved is a face of its own on a side, and none of a plane beside it)
  const flats = all.filter((f) => !curveAt(f)), of = new Map(), pieces = [], list = [...all].sort((a, b) => m.area[b] - m.area[a] || a - b), first = flats.length === all.length ? planeOf(s, m, list[0], all) : null;
  if (first && isAsGoodAs(sizes - sizeOf(first), sizes)) {   // all of it is in one plane, but for crumbs: as it always was, and the crumbs go with it
    const has = new Set(first), is = isPlane(s, m, all), main = { by: list[0], all }, own = { by: null, all, main };
    for (const f of all) known.set(f, has.has(f) && is ? own : main);
    return known.get(seed);
  }
  if (isLevel(all)) return asCurve(all);
  // of a side each piece has what no bigger one has: what is curved of a wall stays as big as it is. By how much there is in the very plane of each, the most first
  const at = new Map(), m2 = new Map();
  for (const f of all) { const n = m.normal[f], k = [...n.map((x) => Math.round(x * 1e4)), Math.round(dot(n, midOf(s, m, f)) * 1e4)].join(); at.set(f, k); m2.set(k, (m2.get(k) ?? 0) + m.area[f]); }
  let free = Int32Array.from(flats);
  for (const f of all.sort((a, b) => m2.get(at.get(b)) - m2.get(at.get(a)) || m.area[b] - m.area[a] || a - b)) {
    if (of.has(f)) continue;
    const curve = curveAt(f), among = curve ? null : nearPlane(s, m, f, free), piece = curve ? { ids: curve, isCurve: true } : { by: f, among };
    of.set(f, piece);
    for (const g of curve ?? planeOf(s, m, f, among)) if (!of.has(g)) of.set(g, piece);
    if (!curve) free = free.filter((g) => !of.has(g));
    pieces.push(piece);
  }
  for (const x of pieces) if (x.isCurve) asCurve(x.ids);
  for (const [f, x] of of) if (!x.isCurve) known.set(f, x);
  return known.get(seed);
}
/** Of some triangles those that may be in the plane of f: near enough all three corners (planeOf asks the rest). */
function nearPlane({ p, t }, m, f, some) {
  const [x, y, z] = m.normal[f], a = 3 * t[3 * f], d = x * p[a] + y * p[a + 1] + z * p[a + 2], is = (v) => Math.abs(x * p[3 * v] + y * p[3 * v + 1] + z * p[3 * v + 2] - d) < 3 * OFF_PLANE;
  return Array.from(some.filter((g) => is(t[3 * g]) && is(t[3 * g + 1]) && is(t[3 * g + 2])));
}
/** Whether so little (m²) is missing of so much that it is only crumbs: triangles thin as a hair that look another way. */
const isAsGoodAs = (less, whole) => less <= Math.max(Math.min(0.01, 0.01 * whole), 1e-5 * whole);
/** The curve a triangle is on by itself, as it is drawn or by its strips; or null. Kept for all of its triangles. */
function curveWith(s, m, f, few) {
  const { curves } = lotsIn(s, m), kept = curves.get(few) ?? curves.set(few, new Map()).get(few);
  if (!kept.has(f)) {
    const bent = curvedAt(s, m, f), strips = bent ? [] : stripsOf(s, m, f), ids = bent ? smoothCurve(s, m, f) : strips.flatMap((x) => x.ids), curve = ids.length > 1 && (bent || strips.length >= (few ? 2 : STRIPS)) ? ids : null;
    for (const g of curve || !bent ? ids : [f]) if (!kept.has(g)) kept.set(g, curve);
    kept.set(f, curve);
  }
  return kept.get(f);
}
/** The flat face that a triangle ({ f, q }: its point asked for) is on; its: faceWith's. */
function planeFace(s, m, { f, q }, its, up, few) {
  const [at, n] = its.by == null ? [q, m.normal[f]] : [midOf(s, m, its.by), m.normal[its.by]], face = faceOf(s, at, n, its.among ?? null);
  if (!face || its.among) return face;
  // (from a narrow strip less than all may be in its plane: then the big ones say it; and past what goes on with it only what is in the very same plane)
  const own = new Set(its.all), size = (ids) => ids.reduce((t, g) => t + m.area[g], 0), whole = size(its.all);
  if (its.main && !isAsGoodAs(whole - size(face.ids.filter((g) => own.has(g))), whole)) return planeFace(s, m, { f, q }, its.main, up, few);
  const others = new Map(face.ids.flatMap((g) => { const x = own.has(g) ? null : faceWith(s, m, g, up, few); return x ? [[g, x]] : []; })), isIn = new Map(), isSide = others.size > 0 && Math.abs(dot(m.normal[f], up)) < Math.SQRT1_2 && isPlane(s, m, face.ids);   // (the same from there: both as a whole; on a side as it always was)
  for (const x of others.values()) if (!isIn.has(x)) isIn.set(x, !!x.all && (isSide || (x.by == null && its.by == null && isPlane(s, m, [...its.all, ...x.all]) && [[its, x], [x, its]].every(([y, z]) => planeOf(s, m, y.main.by).includes(z.main.by)))));
  return [...others.values()].every((x) => isIn.get(x)) ? face : faceOf(s, at, n, face.ids.filter((g) => !others.has(g) || isIn.get(others.get(g)))) ?? face;
}
/** The middle of a triangle. */
const midOf = (s, m, f) => [0, 1, 2].map((i) => [0, 1, 2].reduce((t, k) => t + m.P(s.t[3 * f + k])[i], 0) / 3);
/** The triangles in the plane of one, joined to it (sketch.js faceOf). */
const planeOf = (s, m, f, among = null) => faceOf(s, midOf(s, m, f), m.normal[f], among)?.ids ?? [f];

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
function stripCurve(s, m, seed, strips) { const got = stripsOf(s, m, seed); return got.length >= strips ? got.flatMap((x) => x.ids) : null; }
/** The flat strip that triangle `seed` is on, and those beside it that may be of one curve: [{ ids, n }, ...]. */
function stripsOf(s, m, seed) {
  const edges = edgesOf(s, m), flat = Math.cos(0.1 * DEG), turn = Math.cos(STRIP_TURN);
  const stripAt = new Map();   // triangle -> its strip { ids, n }
  const strip = (f) => {
    if (stripAt.has(f)) return stripAt.get(f);
    const x = { ids: grow(s, m, f, (a, b) => dot(m.normal[a], m.normal[b]) > flat && !curvedAt(s, m, b)), n: m.normal[f] };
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
  return [...got];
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
export function wholeFace(s, point, normal, { up = [0, 1, 0], reach = 0, few = false, apart = false } = {}) {
  const m = meshOf(s), l = len(normal);
  if (!(l > 0)) return null;
  const N = [normal[0] / l, normal[1] / l, normal[2] / l];
  const seed = seedAt(s, m, point, N, Math.max(reach, 2 * CRACK));
  if (!seed) return null;
  const curve = apart ? curveWith(s, m, seed.f, few) : null, its = !apart ? faceWith(s, m, seed.f, up, few) : curve ? { ids: curve, isCurve: true } : null;
  if (its?.isGentle) return gentleFace(s, its.ids, up);
  const face = !its ? faceOf(s, seed.q, m.normal[seed.f]) : its.isCurve ? null : planeFace(s, m, seed, its, up, few);
  if (!its?.isCurve && !face?.ids.length) return null;
  const ids = (face ? face.ids : [...its.ids]).sort((a, b) => a - b);
  if (!face) return curvedFace(s, ids, up);
  return flatFace(s, m, face, ids, up);
}

/** Triangles (ids) of a solid that look up, or down, all of them, as one flat face on a level plane, with its heights (gentle.js): what wholeFace returns, flat.gentle: those. */
export function gentleFace(s, some, up = [0, 1, 0]) {
  const m = meshOf(s), ids = [...some].sort((a, b) => a - b), big = ids.reduce((a, b) => (m.area[b] > m.area[a] ? b : a)), plane = sketchPlane(midOf(s, m, big), up.map((x) => (dot(m.normal[big], up) > 0 ? x : -x)));
  const flat = faceOn(s, plane, ids), gentle = new Gentle(s, ids, plane);
  return flatFace(s, m, Object.assign(flat, { ids, area: gentle.area, gentle }), ids, up);
}

/** A flat face (sketch.js faceOf's, or a gentle one) as wholeFace has it. */
function flatFace(s, m, face, ids, up) {
  const out = { ids, id: ids[0], curved: false, flat: face, facing: waysOf(m, ids, up).facing }, opens = [];
  out.normal = normalOf(face.plane);
  out.border = borderOn(face, face.edges.map((e) => [[e[0], e[1]], [e[2], e[3]]]));
  const rings = ringsOf(face.edges.map((e) => [[e[0], e[1]], [e[2], e[3]]]), (q) => `${q[0]},${q[1]}`);
  const wall = Math.abs(dot(out.normal, up)) < 0.1;
  const o = face.plane.origin, top = wall ? to2(face.plane, [o[0] + up[0], o[1] + up[1], o[2] + up[2]]) : null;
  out.gaps = [];
  for (const r of rings) {
    const a = ringArea(r);
    if (a < -TINY) out.gaps.push([...r].reverse());
    else if (a > 0 && wall) out.gaps.push(...doorRings(r, top).map((d) => (ringArea(d) < 0 ? [...d].reverse() : d)));
  }
  face.gentle?.setGaps(out.gaps);
  for (const g of out.gaps) { opens.push(sizeOn(face, g)); if (face.gentle) g.of = opens.at(-1); }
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
    out.push({ ids: got, lot: lotAt.get(f), side: sideOf(lotAt.get(f)), isCurve });
  }
  for (const x of out) { const its = out.filter((y) => y.side === x.side), ways = its.map((y) => m.normal[y.ids[0]]); x.curved = its.some((y) => y.isCurve) || ways.filter((n, i) => !ways.slice(0, i).some((o) => dot(n, o) > Math.cos(0.1 * DEG))).length >= STRIPS; }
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
