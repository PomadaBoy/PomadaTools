// Sketches (CONTEXT.md: Zone): lines drawn on a face of an Element, as Revit's Divide Parts
// draws them. The face is the clicked one: the Element's triangles in the clicked plane, joined
// to the one clicked. The lines divide it into pieces; each piece becomes a Zone that cuts
// straight through, square to the face: an endless prism, as convex cells (zones.js).
//
// A plane is { origin: [x, y, z], u, v }: u and v unit and square to each other, n = u × v out of
// the face. A point on it is [x, y], at origin + x·u + y·v. u is level when it can be: on a wall
// x runs along it and y up; on a floor x is Scene x and y north (Scene −z).
// Pure: testable in Node.
import { ShapeUtils, Vector2 } from 'three';
import { CRACK } from './split.js';

/** Triangles facing the clicked one's way within this (radians) and this near its plane (metres) are the face. */
const ANGLE = Math.PI / 180;
const NEAR = 0.001;
/** Points closer than this (metres) are one point where lines meet. */
const SAME = 1e-6;
/** A piece smaller than this (m²) is no piece: a sliver where a line passes a hair from a corner. */
const TINY = 1e-6;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };
const cross2 = (ax, ay, bx, by) => ax * by - ay * bx;
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ---------- the plane ----------
/** The plane through point, facing along normal, u level when it can be. */
export function sketchPlane(point, normal) {
  const n = unit(normal);
  let u = cross([0, 1, 0], n);
  u = Math.hypot(u[0], u[1], u[2]) < 1e-6 ? [1, 0, 0] : unit(u);
  return { origin: [point[0], point[1], point[2]], u, v: cross(n, u) };
}

/** The plane's normal, out of the face. */
export const normalOf = (pl) => unit(cross(pl.u, pl.v));
/** A point in space ([x, y, z]) on the plane: [x, y]. */
export const to2 = (pl, p) => { const d = sub(p, pl.origin); return [dot(d, pl.u), dot(d, pl.v)]; };
/** A point on the plane in space. */
export const to3 = (pl, [x, y]) => [0, 1, 2].map((i) => pl.origin[i] + x * pl.u[i] + y * pl.v[i]);

/** The area of a ring [[x, y], ...]: positive when it goes anticlockwise. */
export function ringArea(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += cross2(ring[j][0], ring[j][1], ring[i][0], ring[i][1]);
  return a / 2;
}

/** A piece's area: its outline less its holes. */
export const pieceArea = (outline, holes = []) => Math.abs(ringArea(outline)) - holes.reduce((n, h) => n + Math.abs(ringArea(h)), 0);

// ---------- the face ----------
/** How far q is from the triangle a b c (all [x, y, z]). */
function toTriangle(q, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(q, a);
  const at = (o, x, s, y = null, r = 0) => Math.hypot(...[0, 1, 2].map((i) => q[i] - (o[i] + s * x[i] + (y ? r * y[i] : 0))));
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return Math.hypot(...ap);
  const bp = sub(q, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return Math.hypot(...bp);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(a, ab, d1 / (d1 - d3));
  const cp = sub(q, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return Math.hypot(...cp);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(a, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return at(b, sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6)));
  const k = 1 / (va + vb + vc);
  return at(a, ab, vb * k, ac, vc * k);
}

/** Of directed edges ("a,b" -> how many), those with none going the other way: [[a, b], ...]. */
function unpaired(count) {
  const out = [];
  for (const [k, c] of count) {
    const [a, b] = k.split(',').map(Number);
    for (let i = count.get(`${b},${a}`) ?? 0; i < c; i++) out.push([a, b]);
  }
  return out;
}

/** The edges only one of the triangles ([a, b, c]: corners in reps) has, cut where others' corners lie along them: [[a, b, a corner of its triangle], ...]. */
function openEdges(tris, reps) {
  const count = new Map();
  for (const [a, b, c] of tris) for (const k of [`${a},${b}`, `${b},${c}`, `${c},${a}`]) count.set(k, (count.get(k) ?? 0) + 1);
  const first = unpaired(count), out = [];
  const ends = [...new Set(first.flat())].sort((a, b) => reps[a][0] - reps[b][0]);   // from left to right
  for (const [a, b] of first) {
    const A = reps[a], B = reps[b], ex = B[0] - A[0], ey = B[1] - A[1], L2 = ex * ex + ey * ey;
    const x0 = Math.min(A[0], B[0]) - CRACK, x1 = Math.max(A[0], B[0]) + CRACK, y0 = Math.min(A[1], B[1]) - CRACK, y1 = Math.max(A[1], B[1]) + CRACK, along = [];
    let lo = 0, hi = ends.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (reps[ends[m]][0] < x0) lo = m + 1; else hi = m; }
    for (; lo < ends.length && reps[ends[lo]][0] <= x1; lo++) {
      const k = ends[lo], q = reps[k];
      if (k === a || k === b || q[1] < y0 || q[1] > y1) continue;
      const f = (ex * (q[0] - A[0]) + ey * (q[1] - A[1])) / L2;
      if (f > 0 && f < 1 && Math.abs(cross2(ex, ey, q[0] - A[0], q[1] - A[1])) / Math.sqrt(L2) <= CRACK) along.push([f, k]);
    }
    along.sort((x, y) => x[0] - y[0]);
    let prev = a;
    for (const [, k] of [...along, [1, b]]) { out.push([prev, k, a]); prev = k; }
  }
  return out;
}

/**
 * The face of solid s (split.js) clicked at point, whose triangle faces along normal (roughly:
 * the clicked triangle's own normal is used). null when no triangle there faces that way.
 * Returns { plane, tris, ids, edges, area }: tris, its triangles on the plane ([ax, ay, bx, by, cx,
 * cy], anticlockwise); ids, which of the solid's triangles they are; edges, its outline ([x1, y1, x2, y2], the face on the left). The face is
 * every triangle in the clicked one's plane joined to it; Revit's cracks and T-junctions do not
 * break it: corners within CRACK are one, and an edge running past a corner is cut there.
 * among: only these triangles are looked at.
 */
export function faceOf(s, point, normal, among = null) {
  const { p, t } = s;
  const P = (i) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
  const normalAt = (f) => cross(sub(P(t[3 * f + 1]), P(t[3 * f])), sub(P(t[3 * f + 2]), P(t[3 * f])));
  const N = unit(normal), cos5 = Math.cos(5 * ANGLE), count = among ? among.length : t.length / 3;
  let seed = -1, best = CRACK;
  for (let i = 0; i < count; i++) {
    const f = among ? among[i] : i;
    const fn = normalAt(f), l = Math.hypot(...fn);
    if (!(l > 0) || dot(fn, N) < cos5 * l) continue;
    const d = toTriangle(point, P(t[3 * f]), P(t[3 * f + 1]), P(t[3 * f + 2]));
    if (d <= best) { best = d; seed = f; }
  }
  if (seed < 0) return null;
  const n0 = unit(normalAt(seed)), a0 = P(t[3 * seed]);
  const off = dot(sub(point, a0), n0);
  const plane = sketchPlane(sub(point, [off * n0[0], off * n0[1], off * n0[2]]), n0);
  const n = normalOf(plane), cosA = Math.cos(ANGLE), inPlane = [];
  for (let i = 0; i < count; i++) {
    const f = among ? among[i] : i;
    const fn = normalAt(f), l = Math.hypot(...fn);
    if (l > 0 && dot(fn, n) >= cosA * l && [0, 1, 2].every((k) => Math.abs(dot(sub(P(t[3 * f + k]), plane.origin), n)) <= NEAR)) inPlane.push(f);
  }
  const { reps, tris, clusterOf } = laidOn(s, plane, inPlane);
  if (!inPlane.includes(seed)) return null;
  const seedCluster = clusterOf(t[3 * seed]);
  // joined to the clicked one: at a corner, or along a part of an edge
  const up = reps.map((_, i) => i);
  const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (const [a, b, c] of tris) { up[find(b)] = find(a); up[find(c)] = find(a); }
  if (tris.some(([a]) => find(a) !== find(seedCluster))) {
    const bits = openEdges(tris, reps), there = new Set(bits.map(([a, b]) => `${a},${b}`));
    for (const [a, b, of] of bits) if (there.has(`${b},${a}`)) { up[find(a)] = find(of); up[find(b)] = find(of); }
  }
  const root = find(seedCluster);
  return faceFrom(plane, reps, tris.filter(([a]) => find(a) === root));
}

/** Some triangles (ids) of solid s laid straight onto a plane, as faceOf has a face, whatever way and however far in front of it they are. */
export function faceOn(s, plane, ids) { const { reps, tris } = laidOn(s, plane, ids); return faceFrom(plane, reps, tris); }

/** Triangles (ids) laid on a plane, their corners on it gathered within CRACK: { reps: those points, tris: [[a, b, c, which it is], ...], clusterOf(a corner): its point }. */
function laidOn({ p, t }, plane, ids) {
  const reps = [], grid = new Map(), cluster = new Map(), tris = [];
  const cellKey = (x, y) => `${x},${y}`;
  const clusterOf = (id) => {
    if (cluster.has(id)) return cluster.get(id);
    const q = to2(plane, [p[3 * id], p[3 * id + 1], p[3 * id + 2]]), cx = Math.floor(q[0] / CRACK), cy = Math.floor(q[1] / CRACK);
    let found = -1;
    for (let dx = -1; dx <= 1 && found < 0; dx++) for (let dy = -1; dy <= 1 && found < 0; dy++) {
      for (const k of grid.get(cellKey(cx + dx, cy + dy)) ?? []) if (dist2(reps[k], q) <= CRACK) { found = k; break; }
    }
    if (found < 0) {
      found = reps.length;
      reps.push(q);
      const key = cellKey(cx, cy);
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(found);
    }
    cluster.set(id, found);
    return found;
  };
  for (const f of ids) {
    const [a, b, c] = [t[3 * f], t[3 * f + 1], t[3 * f + 2]].map(clusterOf), A = reps[a], B = reps[b], C = reps[c];
    if (cross2(B[0] - A[0], B[1] - A[1], C[0] - A[0], C[1] - A[1]) > 1e-12) tris.push([a, b, c, f]);   // (none: a sliver gone to nothing)
  }
  return { reps, tris, clusterOf };
}

/** What faceOf returns, of triangles laid on a plane (laidOn). */
function faceFrom(plane, reps, mine) {
  // the outline: edges with none going the other way
  const count = new Map();
  for (const [a, b] of openEdges(mine, reps)) count.set(`${a},${b}`, (count.get(`${a},${b}`) ?? 0) + 1);
  const edges = unpaired(count).map(([a, b]) => [...reps[a], ...reps[b]]);
  const flat = mine.map(([a, b, c]) => [...reps[a], ...reps[b], ...reps[c]]);
  const area = flat.reduce((x, q) => x + cross2(q[2] - q[0], q[3] - q[1], q[4] - q[0], q[5] - q[1]) / 2, 0);
  return { plane, tris: flat, ids: mine.map((x) => x[3]), edges, area };
}

/** Whether q ([x, y]) is on the face: in one of its triangles, or within tol of one. */
export function inFace(face, q, tol = SAME) {
  for (const tr of face.tris) {
    // (in its box too: one with no area would hold all of the line it lies on)
    if (q[0] < Math.min(tr[0], tr[2], tr[4]) - tol || q[0] > Math.max(tr[0], tr[2], tr[4]) + tol || q[1] < Math.min(tr[1], tr[3], tr[5]) - tol || q[1] > Math.max(tr[1], tr[3], tr[5]) + tol) continue;
    let ok = true;
    for (let j = 0; j < 3 && ok; j++) {
      const x1 = tr[2 * j], y1 = tr[2 * j + 1], x2 = tr[(2 * j + 2) % 6], y2 = tr[(2 * j + 3) % 6];
      const ex = x2 - x1, ey = y2 - y1;
      if (cross2(ex, ey, q[0] - x1, q[1] - y1) < -tol * Math.hypot(ex, ey)) ok = false;
    }
    if (ok) return true;
  }
  return false;
}

/** How far a point in space is off the face, on its plane (however far in front of it or behind): 0 on it. */
export function offFace(face, p) {
  const q = to2(face.plane, p);
  return inFace(face, q) ? 0 : face.edges.reduce((d, [x0, y0, x1, y1]) => Math.min(d, toSegment(q, [x0, y0], [x1, y1]).d), Infinity);
}

// ---------- the pieces ----------
/** How far q is from the segment a b, and where along it (0..1) the nearest point is. */
function toSegment(q, a, b) {
  const ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey;
  const f = L2 > 0 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * ex + (q[1] - a[1]) * ey) / L2)) : 0;
  const x = a[0] + f * ex, y = a[1] + f * ey;
  return { d: Math.hypot(q[0] - x, q[1] - y), f, at: [x, y] };
}

/** Points within SAME of each other are one: an index of points. */
class PointIndex {
  constructor() { this.pts = []; this.grid = new Map(); }
  id(q) {
    const cx = Math.floor(q[0] / SAME), cy = Math.floor(q[1] / SAME);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const k of this.grid.get(`${cx + dx},${cy + dy}`) ?? []) if (dist2(this.pts[k], q) <= SAME) return k;
    }
    const k = this.pts.length;
    this.pts.push([q[0], q[1]]);
    const key = `${cx},${cy}`;
    if (!this.grid.has(key)) this.grid.set(key, []);
    this.grid.get(key).push(k);
    return k;
  }
}

/** Whether two lines that meet are within this (metres) of each other: CRACK, and what rounding adds to it. */
const MEET = CRACK + SAME;
/** How far (metres) from a point that two lines run through by a hair they may cross as drawn, at a sharp angle too. */
const BESIDE = 10 * CRACK;

/** The lines in an order of their own, by where they are: whichever was drawn first, the same lines give the same pieces. [which, ...]. */
function inOrder(lines) {
  const keys = lines.map((l) => {
    const q = (l.points ?? []).flat(), back = [...(l.points ?? [])].reverse().flat(), k = q.findIndex((x, i) => x !== back[i]), isBack = k >= 0 && back[k] < q[k];
    return [l.closed ? 1 : 0, ...(isBack ? back : q), isBack ? 1 : 0];   // (the same drawn from its other end beside it)
  });
  return keys.map((_, i) => i).sort((i, j) => {
    const a = keys[i], b = keys[j], k = a.findIndex((x, n) => x !== b[n]);
    return k < 0 ? a.length - b.length : k >= b.length ? 1 : a[k] - b[k];
  });
}

/**
 * Lines as drawn ({ points: [[x, y], ...], closed }), made to meet the face's outline and each
 * other: a point within CRACK of an outline corner, another line's point, the outline or another
 * line goes there; a point the same as the one before is dropped. Returns { outline, lines: as they
 * were given, sorted: the same lines, inOrder }.
 */
function settle(face, lines) {
  const outline = face.edges.map((e) => [[e[0], e[1]], [e[2], e[3]]]);
  const corners = outline.map((s) => s[0]);
  const done = [];   // inOrder: { points: [{ q, free: whether it met nothing yet }, ...], closed, i: which it was }
  const stretches = ({ points: p, closed }) => segmentsOf({ points: p.map((x) => x.q), closed });
  const nearest = (q, near, segs) => {
    let r = null, best = MEET;
    for (const c of near) { const d = dist2(c, q); if (d <= best) { best = d; r = c; } }
    if (!r) for (const [a, b] of segs) { const s = toSegment(q, a, b); if (s.d <= best) { best = s.d; r = s.at; } }
    return r && [r[0], r[1]];
  };
  for (const i of inOrder(lines)) {
    const segs = [...outline, ...done.flatMap(stretches)], near = [...corners, ...done.flatMap((l) => l.points.map((x) => x.q))];
    done.push({ i, closed: !!lines[i].closed, points: (lines[i].points ?? []).map((q) => { const r = nearest(q, near, segs); return { q: r ?? [q[0], q[1]], free: !r }; }) });
  }
  // a point that met none of the lines before its own may meet one after it: what lies on the point goes along
  for (const l of done) for (const x of l.points) {
    if (!x.free) continue;
    const r = nearest(x.q, [], done.flatMap((o) => (o === l ? [] : stretches(o))));
    if (!r) continue;
    const was = x.q;
    for (const o of done) for (const y of o.points) if (dist2(y.q, was) <= SAME) Object.assign(y, { q: r, free: false });
  }
  const sorted = done.map(({ i, closed, points }) => {
    const pts = [];
    for (const { q } of points) if (!pts.length || dist2(q, pts.at(-1)) > SAME) pts.push([q[0], q[1]]);
    if (closed && pts.length > 1 && dist2(pts[0], pts.at(-1)) <= SAME) pts.pop();
    return { i, line: { points: pts, closed: closed && pts.length >= 3 } };
  }).filter((x) => x.line.points.length >= 2);
  return { outline, lines: [...sorted].sort((a, b) => a.i - b.i).map((x) => x.line), sorted: sorted.map((x) => x.line) };
}

/** A line's stretches, [[a, b], ...]. */
export function segmentsOf(line) {
  const out = [];
  const q = line.points;
  for (let i = 0; i + 1 < q.length; i++) out.push([q[i], q[i + 1]]);
  if (line.closed) out.push([q.at(-1), q[0]]);
  return out;
}

/** Where the ray from q along dir first meets one of segs, beyond SAME: [x, y], or null. */
export function rayHit(q, dir, segs) {
  let best = Infinity;
  for (const [a, b] of segs) {
    const sx = b[0] - a[0], sy = b[1] - a[1];
    const den = cross2(dir[0], dir[1], sx, sy);
    if (Math.abs(den) <= 1e-12 * Math.hypot(sx, sy)) continue;
    const wx = a[0] - q[0], wy = a[1] - q[1];
    const t = cross2(wx, wy, sx, sy) / den, f = cross2(wx, wy, dir[0], dir[1]) / den;
    if (t > SAME && t < best && f >= -1e-9 && f <= 1 + 1e-9) best = t;
  }
  return best < Infinity ? [q[0] + best * dir[0], q[1] + best * dir[1]] : null;
}

/** The holes in a face, each the ring round it, [[x, y], ...] clockwise: its outline followed with what is off the face kept on the right (tracedRings keeps to what is on the left). */
function holesOf(face) {
  const key = (x, y) => `${x},${y}`, from = new Map();
  for (const e of face.edges) { const k = key(e[0], e[1]); if (from.has(k)) from.get(k).push(e); else from.set(k, [e]); }
  const used = new Set(), out = [];
  for (const first of face.edges) {
    const ring = [];
    for (let e = first; e && !used.has(e);) {
      used.add(e);
      ring.push([e[0], e[1]]);
      // where two edges go on (holes that touch at a corner): the one that stays round the same hole
      const back = Math.atan2(e[1] - e[3], e[0] - e[2]), turn = (x) => (Math.atan2(x[3] - x[1], x[2] - x[0]) - back + 4 * Math.PI) % (2 * Math.PI) || 2 * Math.PI;
      const next = (from.get(key(e[2], e[3])) ?? []).filter((x) => !used.has(x));
      e = next.length ? next.reduce((a, b) => (turn(b) < turn(a) ? b : a)) : null;
    }
    if (ring.length >= 3 && ringArea(ring) < 0) out.push(ring);
  }
  return out;
}

/**
 * Where the open lines' ends are carried on: along their last stretch to the first edge or line
 * they meet, the one with the least to go first (a later one stops at it). An end inside the face
 * or inside a closed shape is (not to an edge of the face inside a shape: the shape is whole); so
 * is one at a hole of the face (holes: holesOf) or in it, its own or where it was carried on to,
 * across the hole: to the end of a line that comes to it from the other side in line with it, else to
 * the first line. inShape(q): whether q is inside a closed shape. { extensions: [[from, to], ...],
 * of: for each which of the lines }.
 */
function carryOn(face, outline, lines, inShape, holes) {
  outline = outline.filter(([a, b]) => !inShape([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]));
  const all = lines.flatMap((line, li) => segmentsOf(line).map((s, i) => ({ s, li, i }))), out = [];
  /** Whether q is on a segment: a hair beside it only between its ends. */
  const isOn = (q, [a, b]) => { const s = toSegment(q, a, b); return s.d <= SAME || (s.d <= MEET && s.f > 0 && s.f < 1); };
  const ends = lines.flatMap((line, li) => {
    const q = line.points;
    return line.closed ? [] : [[q[0], q[1], 0], [q.at(-1), q.at(-2), q.length - 2]].map(([end, before, own]) => { const l = dist2(end, before); return { end, li, own, d: [(end[0] - before[0]) / l, (end[1] - before[1]) / l] }; });
  });
  /** Where the end goes on to: the first of segs, or a corner of the face or a line's point it passes within a hair of. */
  const meets = ({ end, d, li, own }, segs) => {
    let to = rayHit(end, d, segs), t = (to ? dist2(end, to) : Infinity) + 2 * CRACK;
    const tried = (p) => {
      const x = p[0] - end[0], y = p[1] - end[1], along = x * d[0] + y * d[1];
      if (along > MEET && along < t && Math.abs(cross2(d[0], d[1], x, y)) <= MEET) { t = along; to = p; }
    };
    for (const [a] of outline) tried(a);
    for (const { s: [a, b], li: k, i } of all) if (k !== li || i !== own) { tried(a); tried(b); }
    return to;
  };
  /** Carries on those of list that isOpen(x, the stretches of the lines but its own) says are open. */
  const carry = (list, isOpen, joins = false) => {
    const mine = [], open = [];
    for (const x of list) {
      const others = all.filter(({ li, i }) => li !== x.li || i !== x.own);
      if (!isOpen(x, others)) continue;
      const to = meets(x, [...outline, ...others.map((o) => o.s)]);
      if (to) open.push({ x, to, far: dist2(x.end, to) });
    }
    // two that face each other across a hole, in line: one line, whatever others cross there
    if (joins) for (const { x } of open) {
      const y = open.find(({ x: o }) => {
        const v = [o.end[0] - x.end[0], o.end[1] - x.end[1]], along = v[0] * x.d[0] + v[1] * x.d[1], edge = rayHit(x.end, x.d, outline);
        return along > MEET && Math.abs(cross2(x.d[0], x.d[1], ...v)) <= MEET && Math.abs(cross2(o.d[0], o.d[1], ...v)) <= MEET && x.d[0] * o.d[0] + x.d[1] * o.d[1] < 0
          && (!edge || dist2(x.end, edge) > along - 2 * CRACK);
      })?.x;
      if (!y || mine.some((s) => s[0] === y.end)) continue;
      mine.push([x.end, y.end]);
      out.push({ s: mine.at(-1), li: x.li, d: x.d });
    }
    open.sort((a, b) => a.far - b.far);
    for (const { x, to, far } of open) {
      if (mine.some((s) => s[0] === x.end || s[1] === x.end)) continue;
      if (mine.some((s) => isOn(x.end, s) && dist2(s[0], x.end) > SAME)) continue;   // another came to it
      const hit = rayHit(x.end, x.d, mine), s = [x.end, hit && dist2(x.end, hit) < far ? hit : to];
      mine.push(s);
      out.push({ s, li: x.li, d: x.d });
    }
  };
  carry(ends, ({ end }, others) => (inFace(face, end) || inShape(end)) && !outline.some(([a, b]) => toSegment(end, a, b).d <= SAME) && !others.some((o) => isOn(end, o.s)));
  if (holes.length) {
    const isInto = ({ end, d }) => { const q = [end[0] + MEET * d[0], end[1] + MEET * d[1]]; return !inShape(q) && holes.some((h) => inRing(q, h)); };
    const isEnd = (q, li) => !lines[li].closed && [lines[li].points[0], lines[li].points.at(-1)].some((p) => dist2(p, q) <= SAME);
    // (two lines that end at one point of the hole's edge both go on; one that ends on another there does not)
    carry([...ends, ...out.map(({ s, li, d }) => ({ end: s[1], li, own: -1, d }))].filter(isInto), ({ end }, others) => !others.some((o) => isOn(end, o.s) && !isEnd(end, o.li)), true);
  }
  return { extensions: out.map((x) => x.s), of: out.map((x) => x.li) };
}

/** Whether q is inside the ring (even-odd). */
export function inRing(q, ring) {
  let r = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) r = !r;
  }
  return r;
}

/** A piece ({ outline, holes, also }) and what there is of it apart from that (also), one by one. */
export const allOf = (piece) => [piece, ...(piece.also ?? [])];

/** A ring with holes as triangles: { all: its points, tris: [[i, j, k], ...] into all, anticlockwise, none of no area }. */
export function triangles(outline, holes = []) {
  const all = [...outline, ...holes.flat()];
  const idx = ShapeUtils.triangulateShape(outline.map((q) => new Vector2(q[0], q[1])), holes.map((h) => h.map((q) => new Vector2(q[0], q[1]))));
  const out = [];
  for (const [a, b, c] of idx) {
    const A = all[a], B = all[b], C = all[c];
    const s = cross2(B[0] - A[0], B[1] - A[1], C[0] - A[0], C[1] - A[1]);
    if (Math.abs(s) <= 1e-14) continue;
    out.push(s > 0 ? [a, b, c] : [a, c, b]);
  }
  return { all, tris: out };
}

/**
 * The face divided by lines ({ points: [[x, y], ...], closed }, on the face's plane). An open
 * line's end inside the face (or inside a closed shape) is carried on along its last stretch to
 * the first edge or line it meets. The order of the lines makes no difference. A closed shape is
 * a piece as drawn, also where it goes past the face (the face's edges inside it divide nothing); lines across it divide it. The face
 * outside the shapes gives pieces too, unless nothing cut into it: then it is none (a shape
 * drawn beside the face, or on a plane with no face: planeFace). Returns { pieces, lines,
 * extensions }:
 *   pieces      [{ outline: [[x, y], ...] anticlockwise, holes: [ring, ...] clockwise (shapes
 *               drawn inside it, pieces of their own; a hole in the face itself stays in the
 *               piece, and one on the border of several is divided among them by the lines, carried
 *               on across it), area (on the face; a shape's, all of it), shape: whether it is inside
 *               a closed shape drawn, faceSides: how long its sides are on the face, when it has
 *               some of a hole }], smallest first
 *   lines       the lines as they were used (met to the outline and each other)
 *   extensions  [[from, to], ...]: the ends carried on
 * within (an Area's face cut, facecut.js): a closed shape divides the face as its other lines do.
 * Nothing past the face is a piece, what is left of it around the shape is one, and each piece
 * has own: the face's own holes in it, which `holes` leaves out ([ring, ...] clockwise).
 */
export function sketchPieces(face, lines, { within = false } = {}) {
  const settled = settle(face, lines);
  const shapes = within ? [] : settled.lines.filter((l) => l.closed).map((l) => l.points);
  const inShape = (q) => shapes.some((r) => inRing(q, r));
  const holes = within ? [] : holesOf(face);
  const { extensions, of } = carryOn(face, settled.outline, settled.sorted, inShape, holes);
  const all = [
    ...settled.outline.map((s) => ({ s, mine: false })),
    ...settled.sorted.flatMap((l, li) => segmentsOf(l).map((s) => ({ s, mine: true, li }))), ...extensions.map((s, k) => ({ s, mine: true, li: of[k] })),
  ];

  // every segment cut where another crosses it or ends on it (a line a hair beside another's end or a corner of the face runs through it)
  const index = new PointIndex();
  const cuts = all.map(({ s }) => [[0, index.id(s[0])], [1, index.id(s[1])]]), crossings = [];
  const boxes = all.map(({ s: [a, b] }) => [Math.min(a[0], b[0]) - MEET, Math.min(a[1], b[1]) - MEET, Math.max(a[0], b[0]) + MEET, Math.max(a[1], b[1]) + MEET]);
  for (let i = 0; i < all.length; i++) {
    const box = boxes[i];
    for (let j = i + 1; j < all.length; j++) {
      if (!all[i].mine && !all[j].mine) continue;   // the outline is whole already
      const other = boxes[j];
      if (box[0] > other[2] || other[0] > box[2] || box[1] > other[3] || other[1] > box[3]) continue;
      const [a, b] = all[i].s, [c, d] = all[j].s;
      const lr = dist2(a, b), ls = dist2(c, d);
      if (!(lr > 0) || !(ls > 0)) continue;
      const tol = all[i].li !== all[j].li || Math.min(lr, ls) > BESIDE ? MEET : SAME;   // (the corners of a curve may be as close to each other)
      let met = false;
      for (const [q, onto, k] of [[c, [a, b], i], [d, [a, b], i], [a, [c, d], j], [b, [c, d], j]]) {
        const r = toSegment(q, onto[0], onto[1]);
        if (r.d <= tol && r.f > 0 && r.f < 1) { cuts[k].push([r.f, index.id(q)]); met ||= r.d > SAME; }
      }
      if (met) continue;   // there, not where they cross a hair beside it
      const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
      const den = cross2(rx, ry, sx, sy);
      if (Math.abs(den) <= 1e-12 * lr * ls) continue;
      const wx = c[0] - a[0], wy = c[1] - a[1];
      const t = cross2(wx, wy, sx, sy) / den, f = cross2(wx, wy, rx, ry) / den;
      const ti = SAME / lr, tj = SAME / ls;
      if (t > ti && t < 1 - ti && f > tj && f < 1 - tj) crossings.push({ i, j, t, f, q: [a[0] + t * rx, a[1] + t * ry] });
    }
  }
  // two that both run through a point right beside where they cross meet there, and only there
  const through = cuts.map((c) => c.map((x) => x[1]));
  for (const { i, j, t, f, q } of crossings) {
    if (through[i].some((k) => through[j].includes(k) && dist2(index.pts[k], q) <= BESIDE)) continue;
    const id = index.id(q);
    cuts[i].push([t, id]);
    cuts[j].push([f, id]);
  }
  const P = index.pts;
  const edges = new Map();   // "a,b" (a < b) -> [a, b], drawn: on a line drawn (or carried on)
  cuts.forEach((c, i) => {
    c.sort((x, y) => x[0] - y[0]);
    for (let k = 0; k + 1 < c.length; k++) {
      const a = c[k][1], b = c[k + 1][1];
      if (a === b) continue;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const was = edges.get(key);
      if (!was) edges.set(key, Object.assign(a < b ? [a, b] : [b, a], { drawn: all[i].mine }));
      else if (all[i].mine) was.drawn = true;
    }
  });
  // the face's edges inside a closed shape divide nothing: the shape is whole
  for (const [key, ed] of edges) {
    if (!ed.drawn && inShape([(P[ed[0]][0] + P[ed[1]][0]) / 2, (P[ed[0]][1] + P[ed[1]][1]) / 2])) edges.delete(key);
  }
  // loose ends go: they divide nothing
  const adj = new Map();
  const link = (a, b) => { if (!adj.has(a)) adj.set(a, new Set()); adj.get(a).add(b); };
  for (const [a, b] of edges.values()) { link(a, b); link(b, a); }
  const loose = [...adj.keys()].filter((v) => adj.get(v).size <= 1);
  while (loose.length) {
    const v = loose.pop();
    for (const w of adj.get(v) ?? []) {
      adj.get(w).delete(v);
      if (adj.get(w).size === 1) loose.push(w);
    }
    adj.delete(v);
  }
  // the regions: each edge followed both ways, keeping the region on the left
  const around = new Map();
  for (const [v, ws] of adj) {
    if (!ws.size) continue;
    around.set(v, [...ws].sort((x, y) => Math.atan2(P[x][1] - P[v][1], P[x][0] - P[v][0]) - Math.atan2(P[y][1] - P[v][1], P[y][0] - P[v][0])));
  }
  const used = new Set(), rings = [];
  for (const [v, ws] of around) {
    for (const w of ws) {
      if (used.has(`${v},${w}`)) continue;
      const ring = [];
      let a = v, b = w;
      while (!used.has(`${a},${b}`)) {
        used.add(`${a},${b}`);
        ring.push(a);
        const list = around.get(b), k = list.indexOf(a);
        const c = list[(k - 1 + list.length) % list.length];
        a = b;
        b = c;
      }
      rings.push(ring);
    }
  }
  const up = new Map();
  const find = (i) => { while (up.has(i) && up.get(i) !== i) i = up.get(i); return i; };
  for (const [v, ws] of around) for (const w of ws) { const x = find(v), y = find(w); if (x !== y) up.set(y, x); }
  const regions = rings.map((ids) => {
    const ring = ids.map((i) => P[i]);
    return { ids, ring, area: ringArea(ring), group: find(ids[0]) };
  });
  const bounded = regions.filter((r) => r.area > 1e-12);
  // a group's outer ring (clockwise) sits in the smallest region of another group around it
  for (const h of regions.filter((r) => r.area < -1e-12)) {
    let home = null;
    for (const r of bounded) if (r.group !== h.group && (!home || r.area < home.area) && inRing(h.ring[0], r.ring)) home = r;
    if (home) (home.holes ??= []).push(h);
  }
  // a region is a piece when it lies on the face or in a closed shape: tried at the middle of its biggest triangle that is in it (of
  // a ring that touches itself, as round a hole a line ends at a corner of, some may not be)
  for (const r of bounded) {
    const inner = (r.holes ?? []).map((h) => h.ring), { all: pts, tris } = triangles(r.ring, inner);
    const size = ([a, b, c]) => cross2(pts[b][0] - pts[a][0], pts[b][1] - pts[a][1], pts[c][0] - pts[a][0], pts[c][1] - pts[a][1]);
    const middles = tris.map((x) => [size(x), x]).sort((x, y) => y[0] - x[0]).map(([, [a, b, c]]) => [(pts[a][0] + pts[b][0] + pts[c][0]) / 3, (pts[a][1] + pts[b][1] + pts[c][1]) / 3]);
    const mid = middles.find((q) => inRing(q, r.ring) && !inner.some((h) => inRing(q, h))) ?? middles[0], big = !!mid;
    r.shape = big && inShape(mid);
    r.piece = big && (r.shape || inFace(face, mid));
    r.hole = big && !r.piece && holes.some((h) => inRing(mid, h));
  }
  // holes that are pieces (shapes drawn inside) are left out of the piece around them; holes in
  // the face itself are kept in it, so what lies under a recess goes with it
  const pieceGroups = new Set(bounded.filter((r) => r.piece).map((r) => r.group));
  const shared = shareHoles(bounded, pieceGroups, P, (a, b) => !!edges.get(a < b ? `${a},${b}` : `${b},${a}`)?.drawn);
  const pieces = bounded.filter((r) => r.piece).map((r) => {
    const its = (r.holes ?? []).filter((h) => pieceGroups.has(h.group)).map((h) => h.ring), all = shared.get(r) ?? { outline: r.ring, holes: its };
    const copy = (ring) => ring.map((q) => [q[0], q[1]]);
    // its area on the face: less every hole, the face's own too
    const piece = { outline: copy(all.outline), holes: all.holes.map(copy), area: pieceArea(r.ring, (r.holes ?? []).map((h) => h.ring)), shape: r.shape };
    if (shared.has(r)) piece.faceSides = [r.ring, ...its].reduce((n, x) => n + ringLength(x), 0);
    if (within) piece.own = (r.holes ?? []).filter((h) => !pieceGroups.has(h.group)).map((h) => copy(h.ring));
    return piece;
  }).filter((x) => x.area > TINY);
  // with shapes drawn, the face outside them is no piece when nothing cut into it (all of it is left)
  const rest = pieces.filter((x) => !x.shape);
  if (rest.length === 1 && rest.length < pieces.length && face.area > 0 && Math.abs(rest[0].area - face.area) <= 1e-6 * Math.max(1, face.area)) {
    pieces.splice(pieces.indexOf(rest[0]), 1);
  }
  pieces.sort((x, y) => x.area - y.area);
  return { pieces, lines: settled.lines, extensions };
}

/**
 * The holes of a face that lie on the border of its pieces, given to them: each region the lines
 * divide such a hole into goes to the piece it borders most, where no line is between them (else over
 * a line; one that borders none, to the one of the region beside it). regions: sketchPieces', those with hole: true in a hole;
 * groups: those of the pieces; P: the points; isDrawn(a, b): whether a line runs there. Map piece's region -> { outline, holes }
 * with what it was given.
 */
function shareHoles(regions, groups, P, isDrawn) {
  const cells = regions.filter((r) => r.hole && groups.has(r.group)), out = new Map();
  if (!cells.length) return out;
  const pieces = regions.filter((r) => r.piece && pieceArea(r.ring, (r.holes ?? []).map((h) => h.ring)) > TINY);
  const sidesOf = (r) => [r, ...(r.holes ?? []).filter((h) => groups.has(h.group))].flatMap(({ ids }) => ids.map((a, i) => [a, ids[(i + 1) % ids.length]]));
  const left = new Map();   // "a,b" -> the region on the left of that side
  for (const r of [...pieces, ...cells]) for (const [a, b] of sidesOf(r)) left.set(`${a},${b}`, r);
  const owner = new Map(pieces.map((r) => [r, r]));
  /** The owner a cell borders most, over the sides wanted; null: none. */
  const most = (cell, wants) => {
    const by = new Map();
    for (const [a, b] of sidesOf(cell)) {
      const o = owner.get(left.get(`${b},${a}`));
      if (o && wants(a, b)) by.set(o, (by.get(o) ?? 0) + dist2(P[a], P[b]));
    }
    return [...by].reduce((x, y) => (!x || y[1] > x[1] + SAME || (y[1] > x[1] - SAME && y[0].area > x[0].area) ? y : x), null)?.[0] ?? null;
  };
  for (const wants of [(a, b) => !isDrawn(a, b), () => true]) {
    for (let todo = cells.filter((c) => !owner.has(c)); todo.length;) {
      const got = todo.map((c) => [c, most(c, wants)]).filter((x) => x[1]);   // (all at once: what one gets does not hang on the next)
      if (!got.length) break;
      for (const [c, o] of got) owner.set(c, o);
      todo = todo.filter((c) => !owner.has(c));
    }
  }
  for (const r of new Set(cells.map((c) => owner.get(c)))) {
    if (!r) continue;
    const sides = [r, ...cells.filter((c) => owner.get(c) === r)].flatMap(sidesOf), keys = new Set(sides.map(([a, b]) => `${a},${b}`));
    const rings = tracedRings(sides.filter(([a, b]) => !keys.has(`${b},${a}`)).map(([a, b]) => [P[a], P[b]])), outer = rings?.filter((x) => ringArea(x) > 0);
    if (outer?.length === 1) out.set(r, { outline: outer[0], holes: rings.filter((x) => ringArea(x) < 0) });
  }
  return out;
}

/** A plane with no face on it (drawing in the open, as on the grid's level): no edges, nothing on it; only the shapes drawn make pieces. */
export function planeFace(plane) {
  return { plane, tris: [], edges: [], area: 0, free: true };
}

/**
 * Stretches ([[a, b], ...], points [x, y]) joined end to end into lines, as a drawing's line
 * (a polyline, an arc in chords, a circle) is drawn: [{ points, closed }]. Ends within tol are
 * one point (the first of them); a line stops where three or more stretches meet; a stretch
 * drawn twice counts once; one with no length is none. [a, b, true, true]: a, b only draw a curve
 * of the drawing there; the line then says which of its points do: along, their indexes.
 */
export function chainsOf(segs, tol = 1e-6) {
  const pts = [], grid = new Map();
  const id = (q) => {
    const cx = Math.floor(q[0] / tol), cy = Math.floor(q[1] / tol);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const k of grid.get(`${cx + dx},${cy + dy}`) ?? []) if (Math.hypot(pts[k][0] - q[0], pts[k][1] - q[1]) <= tol) return k;
    }
    const k = pts.length, key = `${cx},${cy}`;
    pts.push([q[0], q[1]]);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(k);
    return k;
  };
  const edges = [], seen = new Set(), adj = new Map(), own = new Set();
  for (const [a, b, drawsA, drawsB] of segs) {
    const i = id(a), j = id(b);
    if (!drawsA) own.add(i);
    if (!drawsB) own.add(j);
    if (i === j) continue;
    const k = i < j ? `${i},${j}` : `${j},${i}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const e = edges.length;
    edges.push([i, j]);
    for (const v of [i, j]) { if (!adj.has(v)) adj.set(v, []); adj.get(v).push(e); }
  }
  const used = edges.map(() => false), out = [];
  const add = (ids, closed) => out.push({ points: ids.map((i) => pts[i]), closed, ...alongIn(ids.flatMap((i, k) => (own.has(i) || (!closed && (k === 0 || k === ids.length - 1)) ? [] : [k]))) });
  const walk = (start, e0) => {
    const ids = [start];
    let v = start, e = e0;
    while (e != null && !used[e]) {
      used[e] = true;
      const [a, b] = edges[e];
      v = a === v ? b : a;
      ids.push(v);
      const list = adj.get(v);
      e = list.length === 2 ? list.find((x) => !used[x]) ?? null : null;
    }
    return ids;
  };
  // open lines from their ends (and where three or more meet), then the rings left
  for (const [v, list] of adj) {
    if (list.length === 2) continue;
    for (const e of list) if (!used[e]) add(walk(v, e), false);
  }
  for (let e = 0; e < edges.length; e++) {
    if (used[e]) continue;
    const ids = walk(edges[e][0], e);
    ids.pop();   // back where it started
    add(ids, ids.length >= 3);
  }
  return out;
}

/**
 * Whether points a, b, c, d ([x, y] or [x, y, z], metres) follow each other on one arc drawn as pieces
 * (dwg/geom.js arcSegments): pieces as long as each other, each turned as much from the one before,
 * and so little that it is within 1 mm of its curve (2, moved out by an offset). Points really drawn one by one are none.
 */
export function onArc(a, b, c, d) {
  const way = (p, q) => [q[0] - p[0], q[1] - p[1], (q[2] ?? 0) - (p[2] ?? 0)], ways = [way(a, b), way(b, c), way(c, d)], l = ways.map((v) => Math.hypot(...v));
  const least = Math.min(...l), most = Math.max(...l);
  if (!(least > 0) || most - least > 0.05 * most + 1e-4) return false;
  const turn = (v, w) => [v[1] * w[2] - v[2] * w[1], v[2] * w[0] - v[0] * w[2], v[0] * w[1] - v[1] * w[0]];
  const x = turn(ways[0], ways[1]), y = turn(ways[1], ways[2]), t = [Math.hypot(...x) / (l[0] * l[1]), Math.hypot(...y) / (l[1] * l[2])], noise = 1e-4 / least;   // (as stored: float32, to 0.01 mm)
  return Math.min(...t) > 3 * noise && Math.max(...t) < 0.105 && (most * Math.max(...t)) / 8 < 0.002 && Math.abs(t[0] - t[1]) <= 0.05 * t[0] + noise
    && x[0] * y[0] + x[1] * y[1] + x[2] * y[2] > 0 && ways[0][0] * ways[1][0] + ways[0][1] * ways[1][1] + ways[0][2] * ways[1][2] > 0;
}

/** { along: list }, a line's points along a curve of its drawing; {} for none. */
const alongIn = (list) => (list.length ? { along: list } : {});
/** The points along a curve that line l has, as { along }, when its i-th point is the to(i)-th now, or gone or a corner (null). */
const alongMoved = (l, to) => alongIn((l.along ?? []).map(to).filter((i) => i != null));
/** A line of a sketch as one of its own: { points, closed } and along, when it has some. */
export const copyLine = (l) => ({ points: l.points.map((q) => [...q]), closed: !!l.closed, ...alongIn([...(l.along ?? [])]) });
/** The points along a curve read from a file, for a line of n points. */
export const cleanAlong = (list, n) => alongIn((Array.isArray(list) ? list : []).filter((i) => Number.isInteger(i) && i >= 0 && i < n));

/** Which points of a line are along an arc in it (onArc), or a curve its drawing says (along), not its ends or a corner: [true/false for each]. */
export function alongArc(points, closed = false, along = []) {
  const n = points.length, at = (i) => (closed ? points[(i + n) % n] : points[i]);
  const on = (i) => at(i) && at(i + 1) && at(i + 2) && at(i + 3) && onArc(at(i), at(i + 1), at(i + 2), at(i + 3));
  const out = points.map((_, i) => n > 3 && !!(on(i - 1) || on(i - 2)));
  for (const i of along) if (closed || (i > 0 && i < n - 1)) out[i] = true;
  return out;
}

/** The stretches of lines ({ points, closed, along? }) that are pieces of an arc or a curve: [[a, b], ...]. */
export function arcStretches(lines) {
  return lines.flatMap((l) => { const on = alongArc(l.points, l.closed, l.along); return segmentsOf(l).filter((_, k) => on[k] || on[(k + 1) % on.length]); });
}

/**
 * The ends or corners of a drawing's line nearest to its segment k, one each way: past the points along
 * an arc (onArc) or a curve (draws(id)), which are none. id(i): which vertex the i-th end is (two a segment, n segments), at(id): where it is.
 */
export function cornersBy(id, at, n, k, draws = () => false) {
  const joined = (m) => m > 0 && m < n && id(2 * m - 1) === id(2 * m), from = (m) => at(id(2 * m)), to = (m) => at(id(2 * m - 1));   // segment m starts at point m, m - 1 ends there
  const along = (m) => joined(m) && (draws(id(2 * m)) || (joined(m + 1) && onArc(from(m - 1), from(m), to(m + 1), to(m + 2))) || (joined(m - 1) && onArc(from(m - 2), from(m - 1), from(m), to(m + 1))));
  let a = k, b = k + 1;
  while (along(a)) a--;
  while (along(b)) b++;
  return [from(a), to(b)];
}

// ---------- slivers: pieces too thin to be meant ----------
/**
 * A piece narrower than this (m) on average (twice its area over its perimeter), and long for it
 * (its perimeter over 20 times that: a strip ten times as long as wide), is a sliver: what two
 * lines drawn nearly on each other, or meeting at a hair's angle, leave between them.
 */
export const SLIVER_WIDTH = 0.5;

const ringLength = (r) => r.reduce((n, q, i) => { const p = r[(i + 1) % r.length]; return n + Math.hypot(p[0] - q[0], p[1] - q[1]); }, 0);
const edgeKey = (p, q) => `${p[0]},${p[1]};${q[0]},${q[1]}`;
const pieceEdges = (x) => [x.outline, ...(x.holes ?? [])].flatMap((r) => r.map((q, i) => [q, r[(i + 1) % r.length]]));

/** Whether a piece (sketchPieces) is a sliver (SLIVER_WIDTH): a small square drawn is none, small as it is. */
export function isSliver(piece, width = SLIVER_WIDTH) {
  const p = piece.faceSides ?? ringLength(piece.outline) + (piece.holes ?? []).reduce((n, h) => n + ringLength(h), 0);   // (with some of a hole it is as thin as on the face)
  const w = p > 0 ? (2 * Math.max(piece.area, 0)) / p : 0;
  return p > 0 && w < width && p > 20 * w;
}

/** How long a side two pieces of one sketch share (their edges run the same points, opposite ways). */
function sharedLength(a, b) {
  const back = new Set(pieceEdges(b).map(([p, q]) => edgeKey(q, p)));
  return pieceEdges(a).reduce((n, [p, q]) => n + (back.has(edgeKey(p, q)) ? Math.hypot(q[0] - p[0], q[1] - p[1]) : 0), 0);
}

/** Sides ([[p, q], ...], what they go round on the left) joined into rings; null when one does not close. */
function tracedRings(left) {
  const pk = (p) => `${p[0]},${p[1]}`, from = new Map();
  for (const e of left) { const k = pk(e[0]); if (!from.has(k)) from.set(k, []); from.get(k).push(e); }
  const used = new Set(), rings = [];
  for (const e0 of left) {
    if (used.has(e0)) continue;
    const ring = [];
    let e = e0;
    while (e && !used.has(e)) {
      used.add(e);
      ring.push(e[0]);
      const [p, q] = e, next = (from.get(pk(q)) ?? []).filter((y) => !used.has(y) || y === e0);
      // where its sides touch at a point: the first way on clockwise from the way back, as sketchPieces traces
      const back = Math.atan2(p[1] - q[1], p[0] - q[0]);
      let best = null, least = Infinity;
      for (const y of next) {
        const d = (((back - Math.atan2(y[1][1] - q[1], y[1][0] - q[0])) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI;
        if (d < least) { least = d; best = y; }
      }
      e = best;
    }
    if (e !== e0) return null;
    rings.push(ring);
  }
  return rings;
}

/** Two pieces side by side as one (into's flags kept), its sides traced again; null when they do not make one ring. */
function mergePieces(into, x) {
  const all = [...pieceEdges(into), ...pieceEdges(x)];
  const keys = new Set(all.map(([p, q]) => edgeKey(p, q)));
  const rings = tracedRings(all.filter(([p, q]) => !keys.has(edgeKey(q, p))));   // a side they share goes
  const outer = rings?.filter((r) => ringArea(r) > 0);
  if (outer?.length !== 1) return null;
  return { ...into, outline: outer[0], holes: rings.filter((r) => ringArea(r) < 0), area: into.area + x.area, faceSides: undefined };
}

/**
 * The pieces (sketchPieces) with each sliver joined to the piece it shares the longest side
 * with, the smallest first (a sliver sharing no side stays): { pieces: smallest first, joined:
 * how many slivers were joined }.
 */
export function joinSlivers(pieces, width = SLIVER_WIDTH) {
  const list = [...pieces];
  let joined = 0;
  for (;;) {
    const order = list.map((_, i) => i).filter((i) => isSliver(list[i], width)).sort((a, b) => list[a].area - list[b].area);
    let done = false;
    for (const i of order) {
      let best = -1, most = 0;
      list.forEach((y, j) => { if (j !== i) { const l = sharedLength(list[i], y); if (l > most) { most = l; best = j; } } });
      const m = best >= 0 && mergePieces(list[best], list[i]);
      if (!m) continue;
      list[best] = m;
      list.splice(i, 1);
      joined++;
      done = true;
      break;
    }
    if (!done) break;
  }
  list.sort((x, y) => x.area - y.area);
  return { pieces: list, joined };
}

/** Whether the segments a b and c d cross or touch. */
function crosses(a, b, c, d) {
  const side = (p, q, r) => Math.sign(cross2(q[0] - p[0], q[1] - p[1], r[0] - p[0], r[1] - p[1]));
  const s1 = side(a, b, c), s2 = side(a, b, d), s3 = side(c, d, a), s4 = side(c, d, b);
  if (s1 !== s2 && s3 !== s4) return true;
  return [[s1, c, a, b], [s2, d, a, b], [s3, a, c, d], [s4, b, c, d]].some(([s, q, p, r]) => s === 0 && toSegment(q, p, r).d <= SAME);
}

/**
 * Whether a line ({ points, closed }) comes onto the face: a point of it on the face, a stretch
 * across the face's outline, or (closed) all the face inside it. On a plane with no face
 * (planeFace) every line does.
 */
export function reachesFace(face, line) {
  if (face.free) return true;
  const q = line.points ?? [];
  if (!q.length) return false;
  if (q.some((x) => inFace(face, x))) return true;
  const outline = face.edges.map((e) => [[e[0], e[1]], [e[2], e[3]]]);
  if (segmentsOf(line).some(([a, b]) => outline.some(([c, d]) => crosses(a, b, c, d)))) return true;
  const t = face.tris[0];
  return !!line.closed && q.length >= 3 && !!t && inRing([t[0], t[1]], q);
}

// ---------- drawing aids: the face's axes, its grid, snapping a direction ----------
/** Directions of edges this close (radians) count as one when finding the face's axes. */
const AXIS_WINDOW = 0.2 * ANGLE;

/**
 * The face's own axes, as Revit's work plane: x the way its straight edges run most (by
 * length; edges square to each other counted together), turned less than 90° from the plane's
 * u; y square to it; origin the corner of the face's box in those axes where the grid starts.
 * { angle (radians from u), x: [dx, dy], y: [dx, dy], origin: [x, y] }.
 */
export function faceAxes(face) {
  const Q = Math.PI / 2;
  const turns = [];   // [angle mod 90°, length]
  for (const [x1, y1, x2, y2] of face.edges) {
    const L = Math.hypot(x2 - x1, y2 - y1);
    if (!(L > 0)) continue;
    let a = Math.atan2(y2 - y1, x2 - x1) % Q;
    if (a < 0) a += Q;
    if (Q - a < 1e-12) a = 0;
    turns.push([a, L]);
  }
  // the direction with the most edge length within AXIS_WINDOW of it (going round at 90°), taken
  // exactly from the longest edge there
  let angle = 0, most = 0;
  for (const [a] of turns) {
    let sum = 0, longest = 0, at = a;
    for (const [b, L] of turns) {
      let d = b - a;
      if (d > Q / 2) d -= Q;
      if (d < -Q / 2) d += Q;
      if (Math.abs(d) <= AXIS_WINDOW) {
        sum += L;
        if (L > longest) { longest = L; at = b; }
      }
    }
    if (sum > most + 1e-9) { most = sum; angle = at; }
  }
  const c = Math.cos(angle), s = Math.sin(angle);
  const ax = { angle, x: [c, s], y: [-s, c], origin: [0, 0] };
  let lo = [Infinity, Infinity];
  for (const [x1, y1, x2, y2] of face.edges) {
    for (const q of [[x1, y1], [x2, y2]]) {
      const [a, b] = inAxes(ax, q);
      lo = [Math.min(lo[0], a), Math.min(lo[1], b)];
    }
  }
  if (Number.isFinite(lo[0])) ax.origin = fromAxes(ax, lo);
  return ax;
}

/** q ([x, y] on the plane) in the axes: [along x, along y] from their origin. */
export function inAxes(ax, q) {
  const dx = q[0] - ax.origin[0], dy = q[1] - ax.origin[1];
  return [dx * ax.x[0] + dy * ax.x[1], dx * ax.y[0] + dy * ax.y[1]];
}
/** A point given in the axes, on the plane. */
export const fromAxes = (ax, [a, b]) => [ax.origin[0] + a * ax.x[0] + b * ax.y[0], ax.origin[1] + a * ax.x[1] + b * ax.y[1]];

/** A grid's step each way: a number for both, or [along x, along y]. */
const steps = (step) => (Array.isArray(step) ? step : [step, step]);

/** The grid point nearest q: the grid's lines are step apart along the axes (step: [x, y] when they differ), from their origin. */
export function gridSnap(ax, q, step) {
  const [a, b] = inAxes(ax, q), [sx, sy] = steps(step);
  return fromAxes(ax, [Math.round(a / sx) * sx, Math.round(b / sy) * sy]);
}

/**
 * The grid on the face: lines step apart along the axes (step: [x, y] when they differ, x the
 * spacing of the lines across the face's x), from their origin, kept to the inside
 * of the face (none along the face's box, where its edge is drawn). With around ([x, y]) only
 * those within reach of it, each way. Every tenth line from the origin is major. { minor:
 * [[a, b], ...], major: [...] }, or null when one way would take more than max lines.
 */
export function gridLines(face, ax, step, { around = null, reach = Infinity, max = 2000 } = {}) {
  const [sx, sy] = steps(step);
  if (!face.edges.length && around && Number.isFinite(reach) && sx > 0 && sy > 0) {
    // no face (planeFace): the square within reach of around, edge to edge
    const c = inAxes(ax, around);
    return gridLines({ edges: [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]].map(([a, b, x, y]) => [
      ...fromAxes(ax, [c[0] + a * reach, c[1] + b * reach]), ...fromAxes(ax, [c[0] + x * reach, c[1] + y * reach])]) }, ax, step, { max });
  }
  const segs = face.edges.map(([x1, y1, x2, y2]) => [inAxes(ax, [x1, y1]), inAxes(ax, [x2, y2])]);
  if (!segs.length || !(sx > 0) || !(sy > 0)) return { minor: [], major: [] };
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const s of segs) for (const q of s) for (const k of [0, 1]) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); }
  const box = [[...lo], [...hi]];
  if (around) {
    const c = inAxes(ax, around);
    for (const k of [0, 1]) { lo[k] = Math.max(lo[k], c[k] - reach); hi[k] = Math.min(hi[k], c[k] + reach); }
  }
  const out = { minor: [], major: [] };
  for (const k of [0, 1]) {
    const step = k === 0 ? sx : sy;
    const first = Math.ceil(lo[k] / step - 1e-9), last = Math.floor(hi[k] / step + 1e-9);
    if (last - first + 1 > max) return null;
    const o = 1 - k;
    for (let i = first; i <= last; i++) {
      const t = i * step;
      if (t - box[0][k] <= SAME || box[1][k] - t <= SAME) continue;   // on the face's edge: drawn already
      // where the line crosses the outline, in order along it: inside between each pair
      const xs = [];
      for (const [p, q] of segs) {
        if ((p[k] <= t) === (q[k] <= t)) continue;
        xs.push(p[o] + ((t - p[k]) / (q[k] - p[k])) * (q[o] - p[o]));
      }
      xs.sort((a, b) => a - b);
      for (let j = 0; j + 1 < xs.length; j += 2) {
        const a = Math.max(xs[j], lo[o]), b = Math.min(xs[j + 1], hi[o]);
        if (b - a <= SAME) continue;
        const at = (x) => fromAxes(ax, k === 0 ? [t, x] : [x, t]);
        (i % 10 === 0 ? out.major : out.minor).push([at(a), at(b)]);
      }
    }
  }
  return out;
}

/** The angle of direction d from the axes' x, in degrees, 0 to 360. */
export function angleIn(ax, d) {
  const deg = (Math.atan2(d[0] * ax.y[0] + d[1] * ax.y[1], d[0] * ax.x[0] + d[1] * ax.x[1]) * 180) / Math.PI;
  return deg < 0 ? deg + 360 : deg;
}

/**
 * The way from `from` toward q, snapped along one of refs or square to it when within tol
 * (radians); with force, to the nearest of them whatever the angle. refs: [{ d: [dx, dy] unit,
 * kind }], the first winning a tie. Returns { q: q brought onto that way, dir, ref, mark: '∥'
 * along it or '⊥' square to it, length: from `from` }, or null (none near, or q at `from`).
 */
export function snapDirection(from, q, refs, tol = 3 * ANGLE, force = false) {
  const dx = q[0] - from[0], dy = q[1] - from[1], L = Math.hypot(dx, dy);
  if (L <= SAME) return null;
  let best = null, bestA = force ? Infinity : tol;
  for (const ref of refs) {
    const [ux, uy] = ref.d;
    for (const [cx, cy, mark] of [[ux, uy, '∥'], [-ux, -uy, '∥'], [-uy, ux, '⊥'], [uy, -ux, '⊥']]) {
      const a = Math.acos(Math.max(-1, Math.min(1, (dx * cx + dy * cy) / L)));
      if (a < bestA - 1e-12) { bestA = a; best = { dir: [cx, cy], ref, mark }; }
    }
  }
  if (!best) return null;
  const t = dx * best.dir[0] + dy * best.dir[1];
  return { q: [from[0] + t * best.dir[0], from[1] + t * best.dir[1]], dir: best.dir, ref: best.ref, mark: best.mark, length: t };
}

/** How far q is from the segment a b: { d, at: the nearest point on it }. */
export function nearestOn(q, a, b) {
  const { d, at } = toSegment(q, a, b);
  return { d, at };
}

/** Where the line through p along d meets the segment a b: [x, y], or null (parallel, or past its ends). */
export function lineHit(p, d, a, b) {
  const sx = b[0] - a[0], sy = b[1] - a[1];
  const den = cross2(d[0], d[1], sx, sy);
  if (Math.abs(den) <= 1e-12 * Math.hypot(sx, sy)) return null;
  const wx = a[0] - p[0], wy = a[1] - p[1];
  const t = cross2(wx, wy, sx, sy) / den, f = cross2(wx, wy, d[0], d[1]) / den;
  return f >= -1e-9 && f <= 1 + 1e-9 ? [p[0] + t * d[0], p[1] + t * d[1]] : null;
}

/** Where the ray from p along d first leaves through the face's outline: [x, y], or null. */
export function rayOut(face, p, d) {
  return rayHit(p, d, face.edges.map((e) => [[e[0], e[1]], [e[2], e[3]]]));
}

/** A curve's chords turn less than this (radians) at each corner (a circle in 16 turns 22.5°): a sharper turn ends an edge picked whole. */
const SMOOTH = 25 * ANGLE;

/**
 * The face's edge through its edge i, taken whole as Revit's Pick Lines takes a curved edge: the
 * edges joined to it end to end while each turns less than SMOOTH from the one before.
 * { points: [[x, y], ...] in the edges' own way (the face on the left), closed: true when it
 * goes all the way round (a round hole) }.
 */
export function edgeChain(face, i, smooth = SMOOTH) {
  const E = face.edges;
  const at = (k, end) => (end ? [E[k][2], E[k][3]] : [E[k][0], E[k][1]]);
  const way = (k) => Math.atan2(E[k][3] - E[k][1], E[k][2] - E[k][0]);
  const turnOf = (a, b) => { let t = Math.abs(b - a) % (2 * Math.PI); return t > Math.PI ? 2 * Math.PI - t : t; };
  const used = new Set([i]);
  const after = (k) => E.findIndex((_, j) => !used.has(j) && dist2(at(j, false), at(k, true)) <= CRACK && turnOf(way(k), way(j)) < smooth);
  const before = (k) => E.findIndex((_, j) => !used.has(j) && dist2(at(j, true), at(k, false)) <= CRACK && turnOf(way(j), way(k)) < smooth);
  const chain = [i];
  for (let k = after(i); k >= 0; k = after(k)) { used.add(k); chain.push(k); }
  for (let k = before(i); k >= 0; k = before(k)) { used.add(k); chain.unshift(k); }
  const points = [at(chain[0], false), ...chain.map((k) => at(k, true))];
  const closed = chain.length > 2 && dist2(points[0], points.at(-1)) <= CRACK && turnOf(way(chain.at(-1)), way(chain[0])) < smooth;
  if (closed) points.pop();
  return { points, closed };
}

/**
 * A line moved square to itself by d: to its left (as it runs) for d > 0, to its right for d < 0.
 * Each corner goes to where its two stretches, moved, meet (a closed line's first and last too).
 */
export function offsetLine(points, d, closed = false) {
  const n = points.length;
  const normal = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return l > 0 ? [-dy / l, dx / l] : null; };
  const stretches = [];
  for (let k = 0; k + 1 < n || (closed && k < n); k++) stretches.push(normal(points[k], points[(k + 1) % n]));
  const out = [];
  for (let k = 0; k < n; k++) {
    const nb = closed ? stretches[(k - 1 + n) % n] : stretches[k - 1];
    const na = stretches[k] ?? null;
    const m1 = nb ?? na, m2 = na ?? nb;
    if (!m1) { out.push([...points[k]]); continue; }
    // the corner moved along the bisector, so that both stretches move by d (a miter)
    const bx = m1[0] + m2[0], by = m1[1] + m2[1], bl = Math.hypot(bx, by);
    const cos = bl / 2;
    const s = bl > 1e-9 && cos > 0.1 ? d / cos : d;
    const dir = bl > 1e-9 ? [bx / bl, by / bl] : m1;
    out.push([points[k][0] + s * dir[0], points[k][1] + s * dir[1]]);
  }
  return out;
}

/** An open line kept to the face: an end outside it taken back along the line to where it first comes onto the face. null when none of it is on the face. */
export function trimToFace(face, points) {
  const segs = face.edges.map((e) => [[e[0], e[1]], [e[2], e[3]]]);
  const cutEnd = (pts) => {
    // from the first point on: the first crossing of the outline, when the first point is off the face
    if (inFace(face, pts[0], 1e-6)) return pts;
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k], b = pts[k + 1], d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...d);
      if (!(l > 0)) continue;
      let best = Infinity;
      for (const [p, q] of segs) {
        const h = lineHit(a, [d[0] / l, d[1] / l], p, q);
        if (!h) continue;
        const t = ((h[0] - a[0]) * d[0] + (h[1] - a[1]) * d[1]) / (l * l);
        if (t >= -1e-9 && t <= 1 + 1e-9 && t < best) best = t;
      }
      if (best < Infinity) return [[a[0] + best * d[0], a[1] + best * d[1]], ...pts.slice(k + 1)];
    }
    return null;
  };
  const head = cutEnd(points);
  if (!head) return null;
  const both = cutEnd([...head].reverse());
  return both && both.length >= 2 ? both.reverse() : null;
}

// ---------- moving lines before Finish ----------
/** Stretches this near to parallel (radians) count as parallel for the distance between them. */
const PARALLEL = 0.5 * ANGLE;

/** A line's stretch k: [a, b] (a closed line's last runs back to its first point). */
export function stretchOf(line, k) {
  const q = line.points;
  return [q[k], q[(k + 1) % q.length]];
}

/**
 * The nearest edge or stretch parallel to stretch [a, b] that lies beside it (their lengths
 * overlap, seen square to them): { d: the distance from it to [a, b] along [a, b]'s left normal
 * (negative: it lies to [a, b]'s left), at: [x, y] on [a, b], to: [x, y] on it, kind }; null
 * when none does. One on [a, b]'s own line is none. others: [{ a, b, kind }].
 */
export function parallelGap(a, b, others) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  if (!(L > 0)) return null;
  const u = [dx / L, dy / L], n = [-u[1], u[0]];
  let best = null;
  for (const o of others) {
    const ox = o.b[0] - o.a[0], oy = o.b[1] - o.a[1], ol = Math.hypot(ox, oy);
    if (!(ol > 0) || Math.abs(cross2(u[0], u[1], ox / ol, oy / ol)) > Math.sin(PARALLEL)) continue;
    // their lengths along u: where they overlap
    const s0 = (o.a[0] - a[0]) * u[0] + (o.a[1] - a[1]) * u[1], s1 = (o.b[0] - a[0]) * u[0] + (o.b[1] - a[1]) * u[1];
    const lo = Math.max(0, Math.min(s0, s1)), hi = Math.min(L, Math.max(s0, s1));
    if (hi - lo <= SAME) continue;
    const d = (o.a[0] - a[0]) * n[0] + (o.a[1] - a[1]) * n[1];
    if (Math.abs(d) <= SAME) continue;   // on it: no distance to show
    if (!best || Math.abs(d) < Math.abs(best.d)) {
      const s = (lo + hi) / 2;
      const at = [a[0] + s * u[0], a[1] + s * u[1]];
      best = { d: -d, at, to: [at[0] + d * n[0], at[1] + d * n[1]], kind: o.kind };
    }
  }
  return best;
}

/**
 * The line with its stretch k moved square to itself by d (left of its way for d > 0). Its ends
 * slide along the stretches next to it, as in Revit, so those keep their way and only lengthen
 * or shorten; an end with none next to it (an open line's) moves square. A new line.
 */
export function moveStretch(line, k, d) {
  const pts = line.points.map((q) => [...q]);
  const n = pts.length, closed = !!line.closed;
  const [a, b] = stretchOf(line, k);
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  if (!(L > 0)) return { points: pts, closed };
  const u = [dx / L, dy / L], m = [-u[1] * d, u[0] * d];
  const moved = (q) => [q[0] + m[0], q[1] + m[1]];
  // where the moved stretch's line meets the line of the stretch from `from` to `to`
  const slide = (q, from, to) => {
    const ex = to[0] - from[0], ey = to[1] - from[1], el = Math.hypot(ex, ey);
    if (!(el > 0) || Math.abs(cross2(u[0], u[1], ex / el, ey / el)) < 1e-9) return moved(q);
    return lineHit(moved(a), u, [from[0] - ex * 1e6, from[1] - ey * 1e6], [to[0] + ex * 1e6, to[1] + ey * 1e6]) ?? moved(q);
  };
  const i = k, j = (k + 1) % n;
  const prev = closed || i > 0 ? (i - 1 + n) % n : -1;
  const next = closed || j < n - 1 ? (j + 1) % n : -1;
  pts[i] = prev >= 0 && prev !== j ? slide(a, line.points[prev], a) : moved(a);
  pts[j] = next >= 0 && next !== i ? slide(b, b, line.points[next]) : moved(b);
  return { points: pts, closed, ...alongMoved(line, (p) => (p === i || p === j ? null : p)) };
}

/**
 * The line without its stretch k, as Revit deletes one sketch line: an open line falls into the
 * parts before and after it, a closed one opens there. [line, ...]: none, one or two.
 */
export function deleteStretch(line, k) {
  const q = line.points;
  if (line.closed) {
    const pts = [...q.slice(k + 1), ...q.slice(0, k + 1)].map((p) => [...p]);
    return pts.length >= 2 ? [{ points: pts, closed: false, ...alongMoved(line, (i) => (i - k - 1 + q.length) % q.length) }] : [];
  }
  return [[0, k + 1], [k + 1, q.length]].filter(([a, b]) => b - a >= 2)
    .map(([a, b]) => ({ points: q.slice(a, b).map((p) => [...p]), closed: false, ...alongMoved(line, (i) => (i >= a && i < b ? i - a : null)) }));
}

/**
 * Where a piece's label goes: the middle of the largest of its convex parts, so inside it even
 * when it is an L or a ring. [x, y]; null for an empty outline.
 */
export function labelPoint(outline, holes = []) {
  let best = null, bestA = 0;
  for (const poly of convexParts(outline, holes)) {
    // the area's centroid of a convex polygon, from a fan of triangles
    const o = poly[0];
    let a = 0, x = 0, y = 0;
    for (let i = 1; i + 1 < poly.length; i++) {
      const p = poly[i], q = poly[i + 1];
      const t = cross2(p[0] - o[0], p[1] - o[1], q[0] - o[0], q[1] - o[1]) / 2;
      a += t;
      x += t * (o[0] + p[0] + q[0]) / 3;
      y += t * (o[1] + p[1] + q[1]) / 3;
    }
    if (Math.abs(a) > bestA) { bestA = Math.abs(a); best = [x / a, y / a]; }
  }
  return best;
}

/**
 * How much of piece a lies in piece b (m², on the same plane): pieces { outline, holes, also: more of
 * it apart from that, when there is }, each taken as its convex parts, and every pair of those clipped
 * one by the other.
 */
export function pieceOverlap(a, b) {
  const box = (poly) => {
    const xs = poly.map((q) => q[0]), ys = poly.map((q) => q[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const ccw = (poly) => (ringArea(poly) < 0 ? [...poly].reverse() : poly);
  const [pa, pb] = [a, b].map((x) => allOf(x).flatMap((y) => convexParts(y.outline, y.holes ?? [])).map(ccw));
  const ba = pa.map(box), bb = pb.map(box);
  let sum = 0;
  pa.forEach((p, i) => pb.forEach((q, j) => {
    const [x0, y0, x1, y1] = ba[i], [u0, v0, u1, v1] = bb[j];
    if (x1 <= u0 || u1 <= x0 || y1 <= v0 || v1 <= y0) return;
    sum += Math.abs(ringArea(clipConvex(p, q)));
  }));
  return sum;
}

/** Polygon p clipped by the convex polygon c (anticlockwise): Sutherland-Hodgman. */
function clipConvex(p, c) {
  let out = p;
  for (let i = 0; i < c.length && out.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length];
    const side = (q) => cross2(b[0] - a[0], b[1] - a[1], q[0] - a[0], q[1] - a[1]);
    const input = out;
    out = [];
    for (let k = 0; k < input.length; k++) {
      const q = input[k], r = input[(k + 1) % input.length], sq = side(q), sr = side(r);
      if (sq >= 0) out.push(q);
      if ((sq >= 0) !== (sr >= 0)) {
        const t = sq / (sq - sr);
        out.push([q[0] + t * (r[0] - q[0]), q[1] + t * (r[1] - q[1])]);
      }
    }
  }
  return out.length >= 3 ? out : [];
}

/** The rectangle with a corner at a and the one across from it at b, its sides along x ([dx, dy] unit) and square to it: 4 corners, anticlockwise. */
export function rectangle(a, b, x) {
  const y = [-x[1], x[0]];
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const w = dx * x[0] + dy * x[1], h = dx * y[0] + dy * y[1];
  const at = (s, t) => [a[0] + s * x[0] + t * y[0], a[1] + s * x[1] + t * y[1]];
  const ring = [at(0, 0), at(w, 0), at(w, h), at(0, h)];
  return w * h >= 0 ? ring : [ring[0], ring[3], ring[2], ring[1]];
}

// ---------- the cut ----------
/** A piece as convex polygons that tile it ([[x, y], ...] anticlockwise): its triangles merged while they stay convex (Hertel–Mehlhorn). */
export function convexParts(outline, holes = []) {
  const { all, tris } = triangles(outline, holes);
  const polys = tris.map((x) => [...x]);
  const owner = polys.map((_, i) => i);
  const find = (i) => { while (owner[i] !== i) i = owner[i] = owner[owner[i]]; return i; };
  const edgeOf = new Map();
  tris.forEach((x, k) => { for (let j = 0; j < 3; j++) edgeOf.set(`${x[j]},${x[(j + 1) % 3]}`, k); });
  const diagonals = [];
  for (const key of edgeOf.keys()) {
    const [a, b] = key.split(',').map(Number);
    if (a < b && edgeOf.has(`${b},${a}`)) diagonals.push([a, b, dist2(all[a], all[b])]);
  }
  diagonals.sort((x, y) => y[2] - x[2]);
  const turn = (o, a, b) => cross2(all[a][0] - all[o][0], all[a][1] - all[o][1], all[b][0] - all[a][0], all[b][1] - all[a][1]);
  for (const [i, j] of diagonals) {
    const A = find(edgeOf.get(`${i},${j}`)), B = find(edgeOf.get(`${j},${i}`));
    if (A === B) continue;
    const pa = polys[A], pb = polys[B];
    const k = pa.findIndex((v, x) => v === i && pa[(x + 1) % pa.length] === j);
    const m = pb.findIndex((v, x) => v === j && pb[(x + 1) % pb.length] === i);
    if (k < 0 || m < 0) continue;
    const ra = [...pa.slice(k + 1), ...pa.slice(0, k + 1)];          // j ... i
    const rb = [...pb.slice(m + 1), ...pb.slice(0, m + 1)].slice(1, -1);   // after i ... before j
    const merged = [...ra, ...rb];
    const at = (x) => merged[(x + merged.length) % merged.length];
    const iAt = ra.length - 1;
    const scale = 1e-12 * Math.max(1, dist2(all[i], all[j]) ** 2);
    if (turn(at(iAt - 1), i, at(iAt + 1)) < -scale || turn(at(-1), j, at(1)) < -scale) continue;
    polys[A] = merged;
    polys[B] = null;
    owner[B] = A;
  }
  return polys.filter(Boolean).map((poly) => poly.map((v) => [all[v][0], all[v][1]]));
}

/**
 * How long a piece is (metres): on an upright face (a wall: y up the plane) along it, level; on
 * any other face the longer side of the smallest rectangle around it (a footing, a slab).
 */
export function pieceLength(plane, outline) {
  if (outline.length < 2) return 0;
  if (Math.abs(plane.v[1]) > 1 - 1e-6) {
    const xs = outline.map((q) => q[0]);
    return Math.max(...xs) - Math.min(...xs);
  }
  // the smallest rectangle around a convex piece has a side along one of its edges (tried here
  // for any piece: near enough for one drawn with straight lines)
  let best = null;
  for (let k = 0; k < outline.length; k++) {
    const a = outline[k], b = outline[(k + 1) % outline.length];
    const l = dist2(a, b);
    if (!(l > SAME)) continue;
    const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
    let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
    for (const q of outline) {
      const s = q[0] * ux + q[1] * uy, t = -q[0] * uy + q[1] * ux;
      s0 = Math.min(s0, s); s1 = Math.max(s1, s); t0 = Math.min(t0, t); t1 = Math.max(t1, t);
    }
    const w = s1 - s0, h = t1 - t0;
    if (!best || w * h < best.area - 1e-12) best = { area: w * h, long: Math.max(w, h) };
  }
  return best?.long ?? 0;
}

/**
 * Which edges of a piece's outline are the face's own edges: on none of the drawing's lines
 * ({ points, closed }, as drawn) nor where one is carried on (along its last stretch), to within
 * CRACK. [true/false for each edge, edge k from outline[k] to the next]. An edge along a line
 * drawn on the face's edge counts as drawn.
 */
export function faceEdges(outline, lines) {
  const stretches = lines.flatMap(segmentsOf).filter(([a, b]) => dist2(a, b) > SAME);
  const offLine = (q, [a, b]) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    return Math.abs(cross2(dx, dy, q[0] - a[0], q[1] - a[1])) / Math.hypot(dx, dy);
  };
  return outline.map((a, k) => {
    const b = outline[(k + 1) % outline.length];
    return !stretches.some((s) => offLine(a, s) <= CRACK && offLine(b, s) <= CRACK);
  });
}

/**
 * A piece's walls (split.js cutByWalls): one for each edge of its outline and holes, square to
 * the plane, facing out of the piece, kept to the edge's length along it. edges: faceEdges of the
 * outline, or null; a wall on the face's own edge is marked edge: true (it bounds the piece, it
 * divides nothing: split.js divide does not cut there), one on a piece of an arc or a spline arc: true (arcs: arcStretches
 * of the drawing's lines).
 */
export function prismWalls(plane, outline, holes = [], edges = null, arcs = []) {
  const { u, v } = plane;
  const out = [];
  for (const [r, ring] of [outline, ...holes].entries()) {
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k], b = ring[(k + 1) % ring.length];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      if (Math.hypot(dx, dy) <= 1e-9) continue;
      const n = unit([0, 1, 2].map((i) => dy * u[i] - dx * v[i]));
      const w = unit([0, 1, 2].map((i) => dx * u[i] + dy * v[i]));
      const A = to3(plane, a), B = to3(plane, b);
      const wall = { n, d: dot(n, A), w, ta: dot(w, A), tb: dot(w, B) };
      if (r === 0 && edges?.[k]) wall.edge = true;
      if (arcs.some(([p, q]) => toSegment(a, p, q).d <= CRACK && toSegment(b, p, q).d <= CRACK)) wall.arc = true;
      out.push(wall);
    }
  }
  return out;
}

/**
 * A piece's cells (zones.js): over each convex part, an endless prism square to the plane,
 * inside where n·p <= d for its planes.
 */
export function prismCells(plane, outline, holes = []) {
  const { u, v } = plane;
  return convexParts(outline, holes).map((poly) => {
    const cell = [];
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k], b = poly[(k + 1) % poly.length];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      if (Math.hypot(dx, dy) <= 1e-9) continue;
      const nn = unit([0, 1, 2].map((i) => dy * u[i] - dx * v[i]));
      cell.push({ n: nn, d: dot(nn, to3(plane, a)) });
    }
    return cell;
  });
}
