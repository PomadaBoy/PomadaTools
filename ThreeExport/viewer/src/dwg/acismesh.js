// Meshes a body acis.js read: triangles for its faces, closed where the solid is closed, so its
// volume can be taken. Each edge is sampled once, and the faces on either side of it share
// those points. A face is triangulated in its surface's own parameters (u, v), where its loops
// are polygons, then split until every triangle is near its surface. Flat faces, cylinders and
// cones, spheres and tori are meshed, and spline faces by their B-spline: one that is only near its
// face (a loft's) when the face's own edges lie on it; one that is the face itself without them too,
// but then the solid has no volume. Faces that can't be are counted. Pure.
import { Earcut } from 'three/src/extras/Earcut.js';
import { curvePoint, curveRange, surfaceEval, surfaceRange, nearestUV, evalOut } from './nurbs.js';

const TAU = Math.PI * 2;
// A chord may stray from its curve by sag, and by this much of its length (about 15° of arc).
const BEND = Math.tan(Math.PI / 48) / 2;
const MAX_FACE_VERTICES = 40000;
// Three points as good as on a line: what they are off it, by the lengths between them. Far more than what a number is rounded by, far less than a real triangle (bent).
const FLAT = 1e-6;
// A B-spline near a face bends out of it to one side between the points it goes through, on average by
// 8/15 of the most. What that may add up to, of a solid's volume, for the volume still to be told.
const MEAN_FIT = 8 / 15, MOST_DOUBT = 0.001;
// How much of a solid's volume its exact spline faces that were not split to the end may lack, for them to stay as they are.
const SMALL_REST = 1e-4;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A direction square to n. */
function anyPerp(n) {
  const a = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  return unit(cross(n, a));
}

/**
 * Whether a chord from a to b strays too far from the curve point m between them: more than sag,
 * or more than about 15° of arc (not below sag / 16: curves between curved faces are fitted, a
 * little off their surfaces, and that would split forever).
 */
function tooFar(a, b, m, sag) {
  const d = Math.hypot(m[0] - (a[0] + b[0]) / 2, m[1] - (a[1] + b[1]) / 2, m[2] - (a[2] + b[2]) / 2);
  return d > sag || (d > BEND * dist(a, b) && d > sag / 16);
}

/**
 * An edge as points (flat xyz) from its start vertex to its end: its curve sampled so no chord
 * strays more than sag. Returns { pts, read: false } when its curve is not known (a chord then).
 * more: a B-spline's halved so many times more, for what it does between those points. isWaving: looked at
 * between a chord's ends and its middle too: one that waves to both sides of it is near it in the middle.
 */
export function edgePoints(edge, sag, more = 0, isWaving = false) {
  const { curve, start, end } = edge;
  const s = edge.reversed ? -1 : 1;
  const out = [...start];
  const finish = (read = true) => { out.push(...end); return { pts: out, read }; };
  if (!curve || curve.kind === 'unknown') return finish(false);
  if (curve.kind === 'straight') return finish();
  // its range on the curve; none in ACIS before 5: worked out from its ends
  let [ta, tb] = edge.t0 == null || edge.t1 == null ? rangeOf(edge) : [s * edge.t0, s * edge.t1];
  if (!(Number.isFinite(ta) && Number.isFinite(tb))) return finish(false);
  if (curve.kind === 'ellipse') {
    const M = curve.major, n = unit(curve.normal), m = cross(n, M).map((x) => x * curve.ratio);
    const r = Math.max(len(M), len(m)) || 1;
    const step = Math.min(TAU / 24, sag < r ? 2 * Math.acos(1 - sag / r) : TAU / 24);
    const k = Math.max(1, Math.ceil(Math.abs(tb - ta) / step - 1e-9));
    for (let i = 1; i < k; i++) {
      const t = ta + ((tb - ta) * i) / k, c = Math.cos(t), si = Math.sin(t);
      out.push(curve.center[0] + c * M[0] + si * m[0], curve.center[1] + c * M[1] + si * m[1], curve.center[2] + c * M[2] + si * m[2]);
    }
    return finish();
  }
  // a B-spline (an intcurve): split each knot span in two, then halve where a chord strays
  const bs = curve.bs;
  const cs = curve.reversed ? -1 : 1;
  const [k0, k1] = curveRange(bs);
  const clamp = (t) => Math.min(k1, Math.max(k0, t));
  const at = (t) => curvePoint(bs, clamp(cs * t), [0, 0, 0]);
  const cuts = [ta, tb];
  for (const k of new Set(bs.knots)) {
    const t = cs * k;
    if ((t - ta) * (t - tb) < 0) cuts.push(t);
  }
  cuts.sort((x, y) => (tb > ta ? x - y : y - x));
  const steps = [];
  for (let i = 0; i + 1 < cuts.length; i++) steps.push(cuts[i], (cuts[i] + cuts[i + 1]) / 2);
  steps.push(tb);
  const waves = (t0, p0, t1, p1) => [0.25, 0.75].some((s) => { const c = p0.map((x, k) => x + s * (p1[k] - x)), off = dist(at(t0 + s * (t1 - t0)), c); return off > sag || (off > BEND * dist(p0, p1) && off > sag / 16); });
  const deeper = (t0, p0, t1, p1, depth, left) => {
    const tm = (t0 + t1) / 2, pm = at(tm), isFar = depth < 14 && (tooFar(p0, p1, pm, sag) || (isWaving && waves(t0, p0, t1, p1))), rest = isFar ? left : left - 1;
    if (isFar || left > 0) {
      deeper(t0, p0, tm, pm, depth + 1, rest);
      out.push(...pm);
      deeper(tm, pm, t1, p1, depth + 1, rest);
    }
  };
  let tp = steps[0], pp = start;
  for (let i = 1; i < steps.length; i++) {
    const t = steps[i], p = i === steps.length - 1 ? end : at(t);
    deeper(tp, pp, t, p, 0, more);
    if (i < steps.length - 1) out.push(...p);
    tp = t; pp = p;
  }
  return finish();
}

/**
 * Where an edge starts and ends on its ellipse or B-spline, [ta, tb], from its end points: on
 * from the first to the second the way the edge runs, all the way round when they are one point.
 */
function rangeOf({ curve, start, end, reversed }) {
  const back = !!reversed;
  if (curve.kind === 'ellipse') {
    const M = curve.major, m = cross(unit(curve.normal), M).map((x) => x * curve.ratio);
    const angle = (p) => { const d = sub(p, curve.center); return Math.atan2(dot(d, m) / dot(m, m), dot(d, M) / dot(M, M)); };
    const ta = angle(start);
    let tb = angle(end);
    if (!back && tb < ta + 1e-9) tb += TAU;
    if (back && tb > ta - 1e-9) tb -= TAU;
    return [ta, tb];
  }
  const cs = curve.reversed ? -1 : 1;
  const [k0, k1] = curveRange(curve.bs);
  const lo = Math.min(cs * k0, cs * k1), hi = Math.max(cs * k0, cs * k1);
  // the nearest of a row of points, then nearer between its neighbours
  const near = (p) => {
    const n = 32 * Math.max(4, curve.bs.n), off = (t) => dist(curvePoint(curve.bs, cs * t, [0, 0, 0]), p);
    let best = lo, bd = Infinity;
    for (let i = 0; i <= n; i++) { const t = lo + ((hi - lo) * i) / n, d = off(t); if (d < bd) { bd = d; best = t; } }
    let a = Math.max(lo, best - (hi - lo) / n), b = Math.min(hi, best + (hi - lo) / n);
    for (let k = 0; k < 60; k++) { const x = a + (b - a) / 3, y = b - (b - a) / 3; if (off(x) <= off(y)) b = y; else a = x; }
    return off((a + b) / 2) < bd ? (a + b) / 2 : best;
  };
  let ta = near(start), tb = near(end);
  // a closed curve's start is its end too
  const tiny = 1e-6 * (hi - lo);
  if (!back && tb <= ta + tiny) { if (hi - ta < tiny) ta = lo; else tb = hi; }
  if (back && tb >= ta - tiny) { if (ta - lo < tiny) ta = hi; else tb = lo; }
  return [ta, tb];
}

/** An edge that is one point: a cone's tip, kept as an edge with no curve. */
const isTip = (edge) => !edge.curve && dist(edge.start, edge.end) === 0;

/**
 * A surface's own parameters: uv(p) → [u, v] (or null at a pole, where u has no value), at(u, v)
 * → point, the period of u and of v (0: not periodic), the v of its poles, and flat for a plane.
 * out: 1 when the surface's normal, as ACIS has it, is that of (u, v) (∂u × ∂v), -1 when it is
 * the other one (a cone or a ball turned inside out). whole: the ranges of u and v of a surface
 * closed in itself, [u0, u1, v0, v1]. fit: how near its face a B-spline is that may go all the way round,
 * end in a point (pointed: that point is then a pole of it, on a side of v; none: it can't be told which side), or have the face's edges a little beside its border; null: taken as it is. far: how far from it a point is no more one of it.
 */
export function surfaceMap(s, fit = s.fit ?? null) {
  switch (s.kind) {
    case 'plane': {
      const o = s.root, n = unit(s.normal), X = anyPerp(n), Y = cross(n, X);
      return {
        flat: true, periodU: 0, periodV: 0, poles: [], out: 1,
        uv: (p) => { const d = sub(p, o); return [dot(d, X), dot(d, Y)]; },
        at: (u, v) => [o[0] + u * X[0] + v * Y[0], o[1] + u * X[1] + v * Y[1], o[2] + u * X[2] + v * Y[2]],
      };
    }
    case 'cone': {
      // the base ellipse (major, ratio) around center, scaled along the axis: by 1 + h·k
      const C = s.center, A = unit(s.normal), a = len(s.major), b = a * Math.abs(s.ratio || 1);
      if (!(a > 0)) return null;
      const X = unit(s.major), Y = cross(A, X);
      let k = Math.abs(s.sin) > 1e-12 ? s.sin / (s.cos * a) : 0;
      const scale = (h) => 1 + h * k;
      const map = {
        flat: false, periodU: TAU, periodV: 0, poles: k ? [-1 / k] : [], out: s.cos < 0 ? -1 : 1,
        // which way it narrows, from the face's own edge points (they lie on it)
        fit: (pts) => {
          if (!k) return;
          let e1 = 0, e2 = 0;
          for (let i = 0; i < pts.length; i += 3) {
            const d = sub([pts[i], pts[i + 1], pts[i + 2]], C), h = dot(d, A), r = Math.hypot(dot(d, X) / a, dot(d, Y) / b);
            e1 += (r - (1 + h * k)) ** 2; e2 += (r - (1 - h * k)) ** 2;
          }
          if (e2 < e1) map.turn();
        },
        turn: () => { k = -k; map.poles = [-1 / k]; },
        // the tip on that side of v; edges all on its base circle leave open which way it narrows
        poleOn: (side, v) => {
          if (k && Math.sign(map.poles[0] - v) !== side && Math.abs(v * k) < 1e-6) map.turn();
          return map.poles[0];
        },
        uv: (p) => {
          const d = sub(p, C), h = dot(d, A), x = dot(d, X) / a, y = dot(d, Y) / b;
          if (Math.hypot(x, y) < 1e-9) return [null, h];
          return [Math.atan2(y, x), h];
        },
        at: (u, h) => {
          const f = scale(h), c = Math.cos(u) * a * f, si = Math.sin(u) * b * f;
          return [C[0] + h * A[0] + c * X[0] + si * Y[0], C[1] + h * A[1] + c * X[1] + si * Y[1], C[2] + h * A[2] + c * X[2] + si * Y[2]];
        },
      };
      return map;
    }
    case 'sphere': {
      const C = s.center, R = Math.abs(s.radius), Z = unit(s.pole);
      if (!(R > 0)) return null;
      const X0 = sub(s.origin, Z.map((z) => z * dot(s.origin, Z)));
      const X = len(X0) > 1e-9 ? unit(X0) : anyPerp(Z), Y = cross(Z, X);
      return {
        flat: false, periodU: TAU, periodV: 0, poles: [Math.PI / 2, -Math.PI / 2], out: s.radius < 0 ? -1 : 1,
        whole: [-Math.PI, Math.PI, -Math.PI / 2, Math.PI / 2],
        poleOn: (side) => (side * Math.PI) / 2,
        uv: (p) => {
          const d = sub(p, C), z = dot(d, Z) / R, lat = Math.asin(Math.max(-1, Math.min(1, z)));
          const x = dot(d, X), y = dot(d, Y);
          if (Math.hypot(x, y) < 1e-9 * R) return [null, lat];
          return [Math.atan2(y, x), lat];
        },
        at: (u, v) => {
          const cl = Math.cos(v), x = cl * Math.cos(u) * R, y = cl * Math.sin(u) * R, z = Math.sin(v) * R;
          return [C[0] + x * X[0] + y * Y[0] + z * Z[0], C[1] + x * X[1] + y * Y[1] + z * Z[1], C[2] + x * X[2] + y * Y[2] + z * Z[2]];
        },
      };
    }
    case 'torus': {
      const C = s.center, A = unit(s.normal), R = s.R, r = Math.abs(s.r);
      if (!(r > 0)) return null;
      const X0 = sub(s.origin, A.map((z) => z * dot(s.origin, A)));
      const X = len(X0) > 1e-9 ? unit(X0) : anyPerp(A), Y = cross(A, X);
      return {
        flat: false, periodU: TAU, periodV: TAU, poles: [], out: s.r < 0 ? -1 : 1,
        whole: R > r ? [-Math.PI, Math.PI, -Math.PI, Math.PI] : null, // (else it runs through itself)
        uv: (p) => {
          const d = sub(p, C), x = dot(d, X), y = dot(d, Y);
          const u = Math.atan2(y, x), rr = Math.hypot(x, y) - R, z = dot(d, A);
          return [u, Math.atan2(z, rr)];
        },
        at: (u, v) => {
          const ru = R + r * Math.cos(v), c = Math.cos(u) * ru, si = Math.sin(u) * ru, z = r * Math.sin(v);
          return [C[0] + c * X[0] + si * Y[0] + z * A[0], C[1] + c * X[1] + si * Y[1] + z * A[1], C[2] + c * X[2] + si * Y[2] + z * A[2]];
        },
      };
    }
    case 'spline': {
      const sf = s.bs;
      if (!sf) return null;
      const [ua, ub, va, vb] = surfaceRange(sf);
      if (!(ub > ua && vb > va)) return null;
      const e = evalOut();
      let last = null;
      // a loop's points come in order: each found from the one before, unless that lands far off
      // (more than 1% of the surface's size, or than a fitted one may be off: another hollow of it), then
      // from a grid over it
      let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < sf.ctrl.length; i += 4) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], sf.ctrl[i + k]); hi[k] = Math.max(hi[k], sf.ctrl[i + k]); }
      const size = dist(lo, hi), near = fit != null, far = near ? fit : 0.01 * size;
      const at = (u, v) => { surfaceEval(sf, Math.min(ub, Math.max(ua, u)), Math.min(vb, Math.max(va, v)), e, false); return [e.p[0], e.p[1], e.p[2]]; };
      // a loft may go all the way round and meet itself, with no edge there: u or v then goes round too
      const meets = (one, other) => near && [0, 0.23, 0.5, 0.77, 1].every((t) => dist(one(t), other(t)) <= 1e-6 * size);
      const periodU = meets((t) => at(ua, va + t * (vb - va)), (t) => at(ub, va + t * (vb - va))) ? ub - ua : 0;
      const periodV = meets((t) => at(ua + t * (ub - ua), va), (t) => at(ua + t * (ub - ua), vb)) ? vb - va : 0;
      // … or end in a point: one side of it is no longer than what is known of it, and where on that side a point lies can't be told.
      // That side is a pole then, as a cone's tip is
      const small = Math.max(1e-6 * size, 2 * fit);
      const [u0, u1, v0, v1] = [(t) => at(ua, va + t * (vb - va)), (t) => at(ub, va + t * (vb - va)), (t) => at(ua + t * (ub - ua), va), (t) => at(ua + t * (ub - ua), vb)]
        .map((side) => near && [0.25, 0.5, 0.75, 1].every((t) => dist(side(0), side(t)) <= small) && side(0.5));
      const pointed = !!(u0 || u1 || v0 || v1), isAcross = !!(u0 || u1), tips = isAcross && (v0 || v1) ? [] : [[ua, u0], [ub, u1], [va, v0], [vb, v1]].filter(([, p]) => p);
      const into = (x, a, period) => (period ? a + ((((x - a) % period) + period) % period) : x);
      const ends = tips.map(([v]) => [isAcross ? 0 : 1, v]);
      const map = {
        flat: false, periodU, periodV, poles: tips.map(([v]) => v), out: s.reversed ? -1 : 1, near, pointed, far,
        poleOn: (side) => tips.find(([v]) => v === (side > 0 ? (isAcross ? ub : vb) : (isAcross ? ua : va)))?.[0],
        uv: (p) => {
          const tip = tips.find(([, q]) => dist(p, q) <= small);
          if (tip) return isAcross ? [tip[0], null] : [null, tip[0]];
          let r = last && nearestUV(sf, p, last[0], last[1], ends);
          if (!r || !(r[2] <= far)) { const g = nearestUV(sf, p, null, null, ends); if (!r || !(r[2] <= g[2])) r = g; }
          // where it meets itself the search stops: on from the other side
          if (r[2] > far) for (const from of [periodU && [ua, r[1]], periodU && [ub, r[1]], periodV && [r[0], va], periodV && [r[0], vb]]) {
            const g = from && nearestUV(sf, p, from[0], from[1], ends);
            if (g && g[2] < r[2]) r = g;
          }
          last = r;
          if (!near) return [r[0], r[1]];
          // on the surface's own border when it is no farther from it than the face is known: a border
          // that wobbles by a millionth would make triangles as thin
          let [u, v] = r;
          const on = at(u, v), edge = (x, y) => dist(at(x, y), on) <= fit;
          // (near a tip both borders are that near: then the nearer one)
          const border = (x, a, b, is) => (is(a) && !(tips.length && b - x < x - a && is(b)) ? a : is(b) ? b : x);
          if (!periodU) u = border(u, ua, ub, (x) => edge(x, v));
          if (!periodV) v = border(v, va, vb, (x) => edge(u, x));
          return [u, v];
        },
        at: periodU || periodV ? (u, v) => at(into(u, ua, periodU), into(v, va, periodV)) : at,
      };
      // a tip on a side of u: u and v change places, so it is one of v as a cone's is
      return isAcross ? { ...map, periodU: periodV, periodV: periodU, out: -map.out, uv: (p) => { const [u, v] = map.uv(p); return [v, u]; }, at: (u, v) => map.at(v, u) } : map;
    }
    default: return null;
  }
}

/** The (u, v) of a loop's points: periodic parameters kept continuous, poles marked null. */
function loopUV(map, pts) {
  const n = pts.length / 3, uv = [];
  let pu = null, pv = null;
  for (let i = 0; i < n; i++) {
    const p = [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]];
    let [u, v] = map.uv(p);
    if (map.periodV && pv != null) v += map.periodV * Math.round((pv - v) / map.periodV);
    if (u != null && map.periodU && pu != null) u += map.periodU * Math.round((pu - u) / map.periodU);
    if (u != null) pu = u;
    pv = v;
    uv.push([u, v]);
  }
  return uv;
}

/** How many times a loop goes round a periodic parameter (closing it back to its start). */
function windings(map, uv) {
  const w = [0, 0];
  for (const [d, period] of [[0, map.periodU], [1, map.periodV]]) {
    if (!period) continue;
    const vals = uv.map((q) => q[d]).filter((x) => x != null);
    if (vals.length < 2) continue;
    const first = vals[0], last = vals[vals.length - 1];
    const back = first + period * Math.round((last - first) / period);
    w[d] = Math.round((back - first) / period);
  }
  return w;
}

/** A pole point (u unknown) takes its neighbours' u: once from the one before, once after. */
function fillPoles(uv, pts) {
  const n = uv.length;
  const known = uv.map((q) => q[0] != null);
  if (!known.some(Boolean)) return null;
  const outUV = [], outP = [];
  for (let i = 0; i < n; i++) {
    const p = pts.slice(i * 3, i * 3 + 3);
    if (known[i]) { outUV.push(uv[i]); outP.push(p); continue; }
    let a = i, b = i;
    do a = (a - 1 + n) % n; while (!known[a]);
    do b = (b + 1) % n; while (!known[b]);
    outUV.push([uv[a][0], uv[i][1]], [uv[b][0], uv[i][1]]);
    outP.push(p, p);
  }
  return { uv: outUV, pts: outP };
}

const area2 = (uv) => {
  let s = 0;
  for (let i = 0, n = uv.length; i < n; i++) { const a = uv[i], b = uv[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; }
  return s;
};
const centre = (uv, d) => uv.reduce((s, q) => s + q[d], 0) / uv.length;

/**
 * The polygons of a face in (u, v): rings of { uv, p (its point) }, the outer one first. Loops
 * that go round a periodic parameter become one ring: two going round in opposite senses are
 * joined by a seam (a band: a cylinder's side), one alone is closed at a pole (a cone's tip, a
 * sphere's cap): the one on its left, seen from outside. A face with no loops is its whole
 * surface (a ball, a ring). facing: 1 when the solid's outside is where ∂u × ∂v points, else -1.
 */
function faceRings(map, loops, sag, facing) {
  if (!loops.length) return map.whole ? [wholeRing(map, sag, facing)] : null;
  const plain = [], round = [];
  for (const l of loops) {
    let uv = loopUV(map, l.pts);
    let pts;
    if (uv.some((q) => q[0] == null)) {
      if (map.near && uv.some((q, i) => q[0] == null && uv[(i + 1) % uv.length][0] == null)) return null;   // (an edge across the tip: it is none, or not only one)
      const f = fillPoles(uv, l.pts);
      if (!f) return null;
      uv = f.uv; pts = f.pts;
    } else {
      pts = [];
      for (let i = 0; i < l.pts.length; i += 3) pts.push([l.pts[i], l.pts[i + 1], l.pts[i + 2]]);
    }
    const w = windings(map, uv);
    const ring = uv.map((q, i) => ({ uv: q, p: pts[i] }));
    if (w[0] || w[1]) round.push({ ring, w, pts: l.pts }); else plain.push(ring);
  }
  let outer, holes = plain;
  if (!round.length) {
    if (!plain.length) return null;
    plain.sort((x, y) => Math.abs(area2(y.map((q) => q.uv))) - Math.abs(area2(x.map((q) => q.uv))));
    outer = plain[0];
    holes = plain.slice(1);
  } else {
    const d = round[0].w[0] ? 0 : 1, period = d === 0 ? map.periodU : map.periodV;
    if (round.some((r) => r.w[1 - d] || Math.abs(r.w[d]) !== 1)) return null;
    if (round.length === 2 && round[0].w[d] === -round[1].w[d]) outer = band(map, round[0].ring, round[1].ring, d, period, round[0].w[d], sag);
    else if (round.length === 1 && d === 0 && map.poles.length) outer = cap(map, round[0], sag, facing);
    else return null;
    if (!outer) return null;
  }
  // holes into the outer ring's stretch of a periodic parameter
  for (const h of holes) {
    for (const [d, period] of [[0, map.periodU], [1, map.periodV]]) {
      if (!period) continue;
      const shift = period * Math.round((centre(outer.map((q) => q.uv), d) - centre(h.map((q) => q.uv), d)) / period);
      if (shift) for (const q of h) q.uv = d === 0 ? [q.uv[0] + shift, q.uv[1]] : [q.uv[0], q.uv[1] + shift];
    }
  }
  return [outer, ...holes];
}

const withD = (uv, d, x) => (d === 0 ? [x, uv[1]] : [uv[0], x]);

/**
 * A band between loops a and b, which go round parameter d (period) in opposite senses (a's: w):
 * one ring, a round to its start again, along a seam to b, round b, back along the seam. The
 * seam's points are made once and serve both of its copies.
 */
function band(map, a, b, d, period, w, sag) {
  const aEnd = a[0].uv[d] + period * w;
  // b from its point nearest a's end, shifted beside it, its values running on round the band
  let j = 0, best = Infinity;
  b.forEach((q, i) => {
    const g = Math.abs(q.uv[d] - aEnd - period * Math.round((q.uv[d] - aEnd) / period));
    if (g < best) { best = g; j = i; }
  });
  const bRing = [];
  for (let k = 0; k < b.length; k++) {
    const q = b[(j + k) % b.length];
    const ref = k === 0 ? aEnd : bRing[k - 1].uv[d];
    bRing.push({ uv: withD(q.uv, d, q.uv[d] + period * Math.round((ref - q.uv[d]) / period)), p: q.p });
  }
  const aClose = { uv: withD(a[0].uv, d, aEnd), p: a[0].p };
  const bClose = { uv: withD(bRing[0].uv, d, bRing[0].uv[d] - period * w), p: bRing[0].p };
  // the seam from aClose to b's start; the way back, from bClose to a's start, is the same line
  const from = aClose.uv, to = bRing[0].uv;
  const steps = seamSteps(map, from, to, sag);
  const seam = [];
  for (let k = 1; k < steps; k++) {
    const t = k / steps, q = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
    seam.push({ q, p: map.at(q[0], q[1]) });
  }
  const ring = a.map((q) => ({ uv: q.uv, p: q.p }));
  ring.push(aClose);
  for (const s of seam) ring.push({ uv: s.q, p: s.p });
  for (const q of bRing) ring.push(q);
  ring.push(bClose);
  for (let k = seam.length - 1; k >= 0; k--) ring.push({ uv: withD(seam[k].q, d, seam[k].q[d] - period * w), p: seam[k].p });
  return ring;
}

/** How many pieces a seam from one (u, v) to another needs, to stay near the surface. */
function seamSteps(map, from, to, sag) {
  const at = (t) => map.at(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t);
  let steps = 1;
  for (let k = 0; k < 12; k++) {
    let ok = true;
    for (let i = 0; i < steps && ok; i++) if (tooFar(at(i / steps), at((i + 1) / steps), at((i + 0.5) / steps), sag)) ok = false;
    if (ok) return steps;
    steps *= 2;
  }
  return steps;
}

/**
 * A loop round parameter u closed at a pole: the one on its left where the outside is up. A dome
 * and a hollow have the same loop: only the way the face faces tells one from the other.
 */
function cap(map, { ring, w }, sag, facing) {
  const u0 = ring[0].uv[0], uEnd = u0 + map.periodU * w[0], v0 = ring[0].uv[1];
  const pole = map.poleOn(w[0] * facing, v0);
  if (pole == null) return null;
  const P = map.at(u0, pole);
  // the seam from the loop's start to the pole, sampled once for both of its copies
  const steps = seamSteps(map, [u0, v0], [u0, pole], sag);
  const seam = [];
  for (let k = 1; k < steps; k++) { const v = v0 + ((pole - v0) * k) / steps; seam.push({ v, p: map.at(u0, v) }); }
  const out = ring.map((q) => ({ uv: q.uv, p: q.p }));
  out.push({ uv: [uEnd, v0], p: ring[0].p });
  for (const s of seam) out.push({ uv: [uEnd, s.v], p: s.p });
  out.push({ uv: [uEnd, pole], p: P }, { uv: [u0, pole], p: P });
  for (let k = seam.length - 1; k >= 0; k--) out.push({ uv: [u0, seam[k].v], p: seam[k].p });
  return out;
}

/**
 * The ring of a whole surface closed in itself: the rectangle of its u and v, cut open along its
 * seams, whose points are made once and serve both sides (at a ball's poles a side is one point).
 */
function wholeRing(map, sag, facing) {
  const [u0, u1, v0, v1] = map.whole;
  const along = (from, to) => {
    const n = seamSteps(map, from, to, sag), out = [];
    for (let k = 0; k < n; k++) { const q = [from[0] + ((to[0] - from[0]) * k) / n, from[1] + ((to[1] - from[1]) * k) / n]; out.push({ q, p: map.at(q[0], q[1]) }); }
    return out;
  };
  const poles = map.poles.length > 0;
  const south = { q: [u0, v0], p: map.at(u0, v0) }, north = poles ? { q: [u0, v1], p: map.at(u0, v1) } : south;
  const round = poles ? [] : along([u0, v0], [u1, v0]).slice(1), up = along([u0, v0], [u0, v1]).slice(1);
  const at = (s, u, v) => ({ uv: [u ?? s.q[0], v ?? s.q[1]], p: s.p });
  const ring = [
    at(south, u0, v0), ...round.map((s) => at(s, null, v0)), at(south, u1, v0), ...up.map((s) => at(s, u1, null)),
    at(north, u1, v1), ...round.map((s) => at(s, null, v1)).reverse(), at(north, u0, v1), ...up.map((s) => at(s, u0, null)).reverse(),
  ];
  return facing > 0 ? ring : ring.reverse();
}

/**
 * Triangles of a face from its rings in (u, v): earcut, the winding of the outer ring (the face
 * lies left of its edges, seen from outside), then Delaunay flips and splits until near the
 * surface; twisted: see stepsOf; byBend: see bent. Returns { tri (flat xyz), bulge6, done and lacking (refine's), isFull: whether as many triangles as such rings
 * have were there, none lost as flat }, or null when it could not be done.
 */
function triangulate(map, rings, sag, { twisted = false, byBend = false, most = MAX_FACE_VERTICES } = {}) {
  const U = [], V = [], P = [], starts = [];
  const fixed = new Set();
  rings.forEach((r) => {
    const base = U.length;
    starts.push(base);
    for (let i = 0; i < r.length; i++) {
      U.push(r[i].uv[0]); V.push(r[i].uv[1]); P.push(r[i].p ?? map.at(r[i].uv[0], r[i].uv[1]));
      const a = base + i, b = base + ((i + 1) % r.length);
      fixed.add(a < b ? a * 2097152 + b : b * 2097152 + a);
    }
  });
  // earcut gets each ring without the points in a straight line between their neighbours (a
  // circle on a cylinder is a line in u, v): there it would make flat triangles. They go back
  // in after, into the triangle whose side passes them.
  const kept = [], coords = [], holeIndex = [];
  rings.forEach((r, ri) => {
    const s0 = starts[ri];
    const keep = r.map((_, i) => s0 + i);
    for (let changed = true; changed && keep.length > 3;) {
      changed = false;
      for (let k = 0; k < keep.length && keep.length > 3; k++) {
        const a = keep[(k - 1 + keep.length) % keep.length], b = keep[k], c = keep[(k + 1) % keep.length];
        const ux = U[b] - U[a], vx = V[b] - V[a], uy = U[c] - U[b], vy = V[c] - V[b];
        const l = Math.hypot(ux, vx) * Math.hypot(uy, vy);
        if (l === 0 || (ux * uy + vx * vy > 0 && Math.abs(ux * vy - vx * uy) <= 1e-9 * l)) { keep.splice(k, 1); k--; changed = true; }
      }
    }
    if (ri > 0) holeIndex.push(coords.length / 2);
    for (const i of keep) { kept.push(i); coords.push(U[i], V[i]); }
  });
  const idx = Earcut.triangulate(coords, holeIndex, 2).map((i) => kept[i]);
  if (!idx.length) return null;
  const want = Math.sign(area2(rings[0].map((q) => q.uv))) || 1;
  let bulge6 = 0, done = true, lacking = null;
  const used = new Uint8Array(U.length);
  for (const i of idx) used[i] = 1;
  const ringOf = [];
  rings.forEach((r, ri) => { for (let i = 0; i < r.length; i++) ringOf.push(ri); });
  const between = (x, y) => {
    const r = ringOf[x];
    if (r !== ringOf[y]) return [];
    const s0 = starts[r], n = rings[r].length, px = x - s0, py = y - s0;
    for (const dir of [1, -1]) {
      const out = [];
      let k = (px + dir + n) % n, ok = true;
      for (; k !== py; k = (k + dir + n) % n) { if (used[s0 + k]) { ok = false; break; } out.push(s0 + k); }
      if (ok) return out;
    }
    return [];
  };
  let T = [];
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
    const sides = [[a, b, between(a, b)], [b, c, between(b, c)], [c, a, between(c, a)]];
    const extra = sides.filter((x) => x[2].length);
    if (!extra.length) { T.push([a, b, c]); continue; }
    if (extra.length === 1) {
      const [x, y, mid] = extra[0], z = a + b + c - x - y;
      const run = [x, ...mid, y];
      for (let i = 0; i + 1 < run.length; i++) T.push([z, run[i], run[i + 1]]);
      continue;
    }
    // more than one side: a fan from a new point at its middle
    const poly = sides.flatMap(([x, , mid]) => [x, ...mid]);
    const m = U.length;
    U.push((U[a] + U[b] + U[c]) / 3); V.push((V[a] + V[b] + V[c]) / 3); P.push(map.at(U[m], V[m]));
    for (let i = 0; i < poly.length; i++) T.push([m, poly[i], poly[(i + 1) % poly.length]]);
  }
  const spread = ([a, b, c]) => (U[b] - U[a]) * (V[c] - V[a]) - (V[b] - V[a]) * (U[c] - U[a]);
  // a loft's edge wobbles by a millionth in (u, v), so three of its points on a line may make a triangle that is flat there
  // or turned over, though not on the surface: all stay, turned as most are, and so still meet side to side. So may an exact one's far from the
  // origin, by what its numbers are rounded by (byBend: only the second time, as all that is right stays as it is)
  const turn = map.near || byBend ? Math.sign(T.reduce((sum, t) => sum + spread(t), 0)) || want : 0;
  if (!turn) T = unflatten(T, U, V);
  const tris = [];
  for (const [a, b, c] of T) {
    const s = turn || spread([a, b, c]);
    if (s === 0) continue;
    if (Math.sign(s) !== want) tris.push(a, c, b); else tris.push(a, b, c);
  }
  const isFull = tris.length / 3 === ringOf.length + 2 * (rings.length - 2) + 2 * (U.length - ringOf.length);
  if (!map.flat) {
    const M = metricOf(map, U, V);
    if (M) {
      // shaped by how far apart the surface's bend lets points be each way, where it bends
      const steps = stepsOf(map, U, V, sag, twisted);
      const A = steps ? (byBend ? bent(U, V, steps) : stretched(U, V, M, steps)) : M;
      const topo = topology(tris);
      flip(tris, topo, A, fixed, [...topo.edges.keys()]);
      if (steps) seed(map, U, V, P, tris, fixed, rings, topo, A, want, steps);
    }
    ({ bulge6, done, lacking } = refine(map, U, V, P, tris, fixed, sag, most));
  }
  const out = [];
  for (let t = 0; t < tris.length; t += 3) {
    if (tris[t] < 0) continue;
    for (let k = 0; k < 3; k++) out.push(...P[tris[t + k]]);
  }
  return { tri: out, bulge6, done, lacking, isFull };
}

/**
 * earcut may give a flat triangle, three ring points in a straight line (a circle on a cylinder
 * is one, in u, v). Each goes, and the triangle across its long side is split at its middle
 * point instead, so the triangles still meet side to side.
 */
function unflatten(T, U, V) {
  let span = 0;
  for (const [a, b, c] of T) for (const [x, y] of [[a, b], [b, c]]) span = Math.max(span, Math.abs(U[x] - U[y]) + Math.abs(V[x] - V[y]));
  const flatBy = 1e-12 * span * span;
  const SH = 2097152;
  const key = (a, b) => (a < b ? a * SH + b : b * SH + a);
  const area = (a, b, c) => (U[b] - U[a]) * (V[c] - V[a]) - (V[b] - V[a]) * (U[c] - U[a]);
  const d2 = (a, b) => (U[a] - U[b]) ** 2 + (V[a] - V[b]) ** 2;
  for (let pass = 0; pass < 16; pass++) {
    const splitAt = new Map(), keep = [];
    for (const t of T) {
      const [a, b, c] = t;
      if (a === b || b === c || c === a) continue;
      if (Math.abs(area(a, b, c)) > flatBy) { keep.push(t); continue; }
      // its long side, and the point between
      const sides = [[a, b, c], [b, c, a], [c, a, b]].sort((p, q) => d2(q[0], q[1]) - d2(p[0], p[1]));
      const [x, y, z] = sides[0];
      splitAt.set(key(x, y), z);
    }
    if (!splitAt.size) return keep;
    T = [];
    for (const t of keep) {
      const [a, b, c] = t;
      let done = false;
      for (const [x, y] of [[a, b], [b, c], [c, a]]) {
        const z = splitAt.get(key(x, y));
        if (z == null) continue;
        const w = a + b + c - x - y;
        T.push([x, z, w], [z, y, w]);
        done = true;
        break;
      }
      if (!done) T.push(t);
    }
  }
  return T.filter(([a, b, c]) => Math.abs(area(a, b, c)) > flatBy);
}

/** Which triangles (their starts in tris) have each side, kept as they change (link, unlink). */
function topology(tris) {
  const SH = 2097152;
  const key = (a, b) => (a < b ? a * SH + b : b * SH + a);
  const edges = new Map();
  const link = (t) => {
    for (let k = 0; k < 3; k++) {
      const e = key(tris[t + k], tris[t + (k + 1) % 3]), l = edges.get(e);
      if (l) l.push(t); else edges.set(e, [t]);
    }
  };
  const unlink = (t) => {
    for (let k = 0; k < 3; k++) {
      const e = key(tris[t + k], tris[t + (k + 1) % 3]), l = edges.get(e);
      if (!l) continue;
      const i = l.indexOf(t);
      if (i >= 0) l.splice(i, 1);
      if (!l.length) edges.delete(e);
    }
  };
  for (let t = 0; t < tris.length; t += 3) link(t);
  return { SH, key, edges, link, unlink };
}

/** How far a face's vertices go in u and in v: [least u, most u, least v, most v]. */
function extentOf(U, V) {
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < U.length; i++) { u0 = Math.min(u0, U[i]); u1 = Math.max(u1, U[i]); v0 = Math.min(v0, V[i]); v1 = Math.max(v1, V[i]); }
  return [u0, u1, v0, v1];
}

/**
 * The surface's metric at the middle of the face (from its derivatives there), as coordinates
 * X, Y of a vertex in which lengths are near the surface's own. null where it degenerates.
 */
function metricOf(map, U, V) {
  const n = U.length;
  let um = 0, vm = 0;
  for (let i = 0; i < n; i++) { um += U[i]; vm += V[i]; }
  um /= n; vm /= n;
  const [u0, u1, v0, v1] = extentOf(U, V);
  const h = 1e-6 * (u1 - u0 + v1 - v0 || 1);
  const p0 = map.at(um, vm), su = sub(map.at(um + h, vm), p0).map((x) => x / h), sv = sub(map.at(um, vm + h), p0).map((x) => x / h);
  const E = dot(su, su), F = dot(su, sv), G = dot(sv, sv);
  if (!(E > 0 && E * G - F * F > 0)) return null;
  const e1 = Math.sqrt(E), f1 = F / e1, g1 = Math.sqrt(G - f1 * f1);
  return { X: (i) => e1 * U[i] + f1 * V[i], Y: (i) => g1 * V[i], of: (q) => [e1 * q[0] + f1 * q[1], g1 * q[1]] };
}

/**
 * The steps in u and in v (su, sv) at which a chord stays near the surface, the smallest over a
 * grid of places on the face; with the face's extent (u0, v0, eu, ev). null for a face of no
 * extent. twisted: at which a chord across both stays near it too.
 */
function stepsOf(map, U, V, sag, twisted) {
  const [u0, u1, v0, v1] = extentOf(U, V);
  const eu = u1 - u0, ev = v1 - v0;
  if (!(eu > 0 && ev > 0)) return null;
  const G = 7, samples = [];
  for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) samples.push([u0 + ((i + 0.5) / G) * eu, v0 + ((j + 0.5) / G) * ev]);
  const fits = (d, u, v, D) => {
    const pa = d === 0 ? map.at(u - D / 2, v) : map.at(u, v - D / 2), pb = d === 0 ? map.at(u + D / 2, v) : map.at(u, v + D / 2);
    const dev = across(map, map.at(u, v), [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2], u, v);
    return dev <= sag * 0.7 && (dev <= BEND * dist(pa, pb) || dev <= sag / 16);
  };
  // halved until it fits, then the largest that fits between that and twice it
  const stepOf = (d) => {
    let best = d === 0 ? eu : ev;
    for (const [u, v] of samples) {
      if (fits(d, u, v, best)) continue;
      let D = best / 2;
      for (let k = 0; k < 40 && !fits(d, u, v, D); k++) D /= 2;
      let hi = 2 * D;
      for (let k = 0; k < 4; k++) { const m = (D + hi) / 2; if (fits(d, u, v, m)) D = m; else hi = m; }
      best = Math.min(best, D);
    }
    return best;
  };
  let su = stepOf(0), sv = stepOf(1);
  // a twisted face is straight each way, and yet bent across: then chords across must fit too
  const across2 = (u, v, dv) => across(map, map.at(u, v), middle(map.at(u - su / 2, v - dv / 2), map.at(u + su / 2, v + dv / 2)), u, v) <= sag;
  if (twisted) for (let k = 0; k < 16 && !samples.every(([u, v]) => across2(u, v, sv) && across2(u, v, -sv)); k++) if (sv / ev >= su / eu) sv /= 2; else su /= 2;
  return { u0, v0, eu, ev, su, sv };
}

/**
 * Coordinates in which those steps are one long each way: Delaunay there makes triangles long
 * where the surface is straight and short across where it bends (a narrow curved strip: across
 * it, not from one side to the other). Kept within 1000 : 1 of the surface's own proportions.
 */
function stretched(U, V, M, { su, sv }) {
  const a = M.of([su, 0]), b = M.of([0, sv]);
  const lu = Math.hypot(a[0], a[1]), lv = Math.hypot(b[0], b[1]);
  if (!(lu > 0 && lv > 0)) return M;
  // the surface's metric with v scaled so its step is as long as u's
  const r = Math.min(1000, Math.max(1e-3, lu / lv));
  return { X: M.X, Y: (i) => M.Y(i) * r, of: (q) => { const m = M.of(q); return [m[0], m[1] * r]; } };
}

/**
 * Coordinates in which those steps are one long each way, and nothing else counts: in stretched's the triangles
 * lean as the surface does at its middle, and on one that goes straight from a bow to another
 * they then lie across it, which no splitting mends. flat: flip makes no triangle of three points on a line, to
 * within that: an edge's points are off it by what a number is rounded by, and one of them would be split for ever.
 */
const bent = (U, V, { su, sv }) => ({ X: (i) => U[i] / su, Y: (i) => V[i] / sv, of: (q) => [q[0] / su, q[1] / sv], flat: FLAT });

/**
 * Flips inner edges (from queue: edge keys) until the triangles are Delaunay in the metric M:
 * earcut joins far points across a curve, a cylinder's two arcs, say; after this its triangles
 * zig-zag between near ones. The face's own edges stay.
 */
function flip(tris, topo, M, fixed, queue) {
  const { SH, key, edges, link, unlink } = topo;
  const { X, Y } = M;
  const orient = (a, b, c) => (X(b) - X(a)) * (Y(c) - Y(a)) - (Y(b) - Y(a)) * (X(c) - X(a));
  const far = (a, b) => Math.hypot(X(a) - X(b), Y(a) - Y(b));
  const put = (t, x, y, z) => { tris[t] = x; tris[t + 1] = y; tris[t + 2] = z; };
  // d inside the circle through a, b, c (counter-clockwise)
  const inCircle = (a, b, c, d) => {
    const ax = X(a) - X(d), ay = Y(a) - Y(d), bx = X(b) - X(d), by = Y(b) - Y(d), cx = X(c) - X(d), cy = Y(c) - Y(d);
    return (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) + (cx * cx + cy * cy) * (ax * by - bx * ay);
  };
  let flips = 0;
  const limit = 50 * tris.length + 1000;
  while (queue.length && flips < limit) {
    const e = queue.pop();
    if (fixed.has(e)) continue;
    const on = edges.get(e);
    if (!on || on.length !== 2) continue;
    const a = Math.floor(e / SH), b = e % SH;
    const [t1, t2] = on;
    const c = tris[t1] + tris[t1 + 1] + tris[t1 + 2] - a - b, d = tris[t2] + tris[t2 + 1] + tris[t2 + 2] - a - b;
    const [p, q] = orient(a, b, c) > 0 ? [a, b] : [b, a];
    if (!(inCircle(p, q, c, d) > 0)) continue;
    // the quad must be convex: a and b on either side of c–d
    const oa = orient(c, d, a), ob = orient(c, d, b);
    if (oa * ob >= 0) continue;
    if (M.flat && (Math.abs(oa) <= M.flat * far(c, a) * far(d, a) || Math.abs(ob) <= M.flat * far(c, b) * far(d, b))) continue;
    // two triangles on c–d, each with the winding the face has: told by the way t1 goes along a–b, not by its area, as along an
    // edge of very many points one may be flat, or turned over by a hair
    const ahead = [0, 1, 2].some((k) => tris[t1 + k] === a && tris[t1 + (k + 1) % 3] === b);
    unlink(t1); unlink(t2);
    if (ahead) { put(t1, c, a, d); put(t2, d, b, c); } else { put(t1, c, d, a); put(t2, d, c, b); }
    link(t1); link(t2);
    flips++;
    queue.push(key(a, c), key(c, b), key(b, d), key(d, a));
  }
}

/**
 * How far a chord's middle c is from the surface point m at (u, v), across the surface: a
 * sideways drift, from the parameters' own curving, is no fault of the chord.
 */
function across(map, m, c, u, v) {
  const h = 1e-7 * (1 + Math.abs(u)), k = 1e-7 * (1 + Math.abs(v));
  const n = cross(sub(map.at(u + h, v), map.at(u - h, v)), sub(map.at(u, v + k), map.at(u, v - k)));
  const d = sub(m, c), l = len(n);
  return l > 0 ? Math.abs(dot(d, n)) / l : len(d);
}

const MAX_SEEDS = 20000;

/**
 * Points inside a curved face, on rows as far apart as the surface's bend allows and along each
 * row as far apart on the surface, each put into the triangle it falls in, which is then flipped
 * back to Delaunay: the face is then mostly meshed before any splitting. None for a face that
 * bends one way only (a cylinder: its triangles already span it).
 */
function seed(map, U, V, P, tris, fixed, rings, topo, M, want, { u0, v0, eu, ev, su, sv }) {
  if (eu / su < 1.5 || ev / sv < 1.5) return;
  // rows of v; along each, points as far apart on the surface as su is where u runs fastest
  // (fewer near a sphere's pole). Too many: a coarser grid, the splitting after does the rest.
  const speedU = (u, v) => { const h = 1e-6 * (eu || 1); return dist(map.at(u + h, v), map.at(u - h, v)) / (2 * h); };
  let fastest = 0;
  for (let j = 0; j <= 8; j++) fastest = Math.max(fastest, speedU(u0 + eu / 2, v0 + (ev * j) / 8));
  if (!(fastest > 0)) return;
  const grid = (k) => {
    const rows = Math.ceil(ev / (sv * k)), out = [];
    for (let j = 0; j < rows && out.length <= MAX_SEEDS; j++) {
      const v = v0 + (ev * (j + 0.5)) / rows;
      const cols = Math.ceil((eu * speedU(u0 + eu / 2, v)) / (su * k * fastest));
      for (let i = 0; i < cols; i++) out.push([u0 + (eu * (i + 0.5)) / cols, v]);
    }
    return out;
  };
  let pts = grid(1);
  for (let k = 1.25; pts.length > MAX_SEEDS && k < 64; k *= 1.25) pts = grid(k);
  if (pts.length > MAX_SEEDS) return;
  // inside the rings, and not near them (a sliver), measured in the metric
  const segs = [];
  rings.forEach((r) => { for (let i = 0; i < r.length; i++) segs.push([r[i].uv, r[(i + 1) % r.length].uv]); });
  const mx = M.of;
  const cell = (q) => Math.hypot(...mx(q));
  const gap = 0.4 * Math.min(cell([su, 0]), cell([0, sv]));
  // the sides by rows of v, each in all it comes near to: a point asks those of its own row only
  const ROWS = 1024, rowOf = (y) => Math.max(0, Math.min(ROWS - 1, Math.floor(((y - low) / (high - low)) * ROWS))), low = mx([u0, v0])[1], high = mx([u0, v0 + ev])[1];
  const rows = Array.from({ length: ROWS }, () => []);
  for (const seg of segs) { const [y0, y1] = seg.map((q) => mx(q)[1]); for (let k = rowOf(Math.min(y0, y1) - gap), to = rowOf(Math.max(y0, y1) + gap); k <= to; k++) rows[k].push(seg); }
  const inside = (q) => {
    let c = false, near = Infinity;
    const [qx, qy] = mx(q);
    for (const [a, b] of rows[rowOf(qy)]) {
      if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < a[0] + ((q[1] - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) c = !c;
      const [ax, ay] = mx(a), [bx, by] = mx(b);
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((qx - ax) * dx + (qy - ay) * dy) / l2)) : 0;
      near = Math.min(near, Math.hypot(qx - ax - t * dx, qy - ay - t * dy));
    }
    return c && near > gap;
  };
  const { key, edges, link, unlink } = topo;
  const area = (a, b, c) => ((U[b] - U[a]) * (V[c] - V[a]) - (V[b] - V[a]) * (U[c] - U[a])) * want;
  let last = 0, scans = 0;
  for (const q of pts) {
    if (!inside(q)) continue;
    // walk to the triangle holding q
    const m = U.length;
    U.push(q[0]); V.push(q[1]);
    let t = last, found = -1;
    for (let step = 0; step < 4 * Math.sqrt(tris.length) + 100 && t >= 0; step++) {
      let moved = false;
      for (let k = 0; k < 3; k++) {
        const a = tris[t + k], b = tris[t + (k + 1) % 3];
        if (area(a, b, m) < 0) {
          const on = edges.get(key(a, b));
          const nb = on?.find((x) => x !== t);
          t = nb ?? -1;
          moved = true;
          break;
        }
      }
      if (!moved) { found = t; break; }
    }
    // a walk stops at a hole or a bay of the face: then a search, a few times only
    if (found < 0 && scans++ < 64) {
      for (let x = 0; x < tris.length; x += 3) {
        if (area(tris[x], tris[x + 1], m) >= 0 && area(tris[x + 1], tris[x + 2], m) >= 0 && area(tris[x + 2], tris[x], m) >= 0) { found = x; break; }
      }
    }
    const [a, b, c] = found >= 0 ? [tris[found], tris[found + 1], tris[found + 2]] : [];
    const whole = found >= 0 ? area(a, b, c) : 0;
    if (found < 0 || !(area(a, b, m) > 1e-9 * whole && area(b, c, m) > 1e-9 * whole && area(c, a, m) > 1e-9 * whole)) {
      U.pop(); V.pop();
      continue;
    }
    P.push(map.at(q[0], q[1]));
    unlink(found);
    tris[found] = a; tris[found + 1] = b; tris[found + 2] = m;
    link(found);
    const t2 = tris.length, t3 = t2 + 3;
    tris.push(b, c, m, c, a, m);
    link(t2); link(t3);
    last = found;
    flip(tris, topo, M, fixed, [key(a, b), key(b, c), key(c, a)]);
  }
}

/**
 * Splits triangles that stray from the surface, each across its longest edge (one inside the
 * face: the face's own edges stay as they are, shared with the faces beside it), after splitting
 * the triangle beyond that edge until it is its longest too (Rivara's bisection), so triangles
 * keep their shape. Length here is how far a chord strays from the surface. A triangle strays
 * when an inner edge's chord or its centre does. Returns the volume between the triangles and
 * the surface, six times over (bulge6), done: false when it gave up with too many (most vertices), and lacking().
 */
function refine(map, U, V, P, tris, fixed, sag, most) {
  const { key, edges, link, unlink } = topology(tris);
  // judged on the surface: an edge's points (fitted curves between curved faces) may be a
  // little off it, and that is no reason to split
  const Q = U.map((u, i) => map.at(u, V[i]));
  // at a pole (a cone's tip, a sphere's pole) u has no meaning: an edge to it takes the u of its
  // other end, along a meridian
  const atPole = (v) => map.poles.some((p) => Math.abs(v - p) <= 1e-9 * (1 + Math.abs(p)));
  const pole = V.map(atPole);
  const mid = (a, b) => {
    if (pole[a] && !pole[b]) return [U[b], (V[a] + V[b]) / 2];
    if (pole[b] && !pole[a]) return [U[a], (V[a] + V[b]) / 2];
    return [(U[a] + U[b]) / 2, (V[a] + V[b]) / 2];
  };
  // an edge's length, measured by how far its chord strays from the surface (then by its
  // length): a cylinder is split round its curve, never along its straight lines
  const bow = (a, b) => {
    const [u, v] = mid(a, b), x = Q[a], y = Q[b];
    return across(map, map.at(u, v), [(x[0] + y[0]) / 2, (x[1] + y[1]) / 2, (x[2] + y[2]) / 2], u, v);
  };
  /** The triangle's longest edge it may split, as [a, b], or null. */
  const longest = (t) => {
    let best = null, bl = -1, bd = -1;
    for (let k = 0; k < 3; k++) {
      const a = tris[t + k], b = tris[t + (k + 1) % 3];
      if (fixed.has(key(a, b))) continue;
      const l = bow(a, b), d = dist(Q[a], Q[b]);
      if (l > bl * (1 + 1e-9) + 1e-15 || (Math.abs(l - bl) <= 1e-15 + bl * 1e-9 && d > bd)) { bl = l; bd = d; best = [a, b]; }
    }
    return best;
  };
  const strays = (t) => {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    for (const [x, y] of [[a, b], [b, c], [c, a]]) {
      if (fixed.has(key(x, y))) continue;
      const d = bow(x, y);
      if (d > sag || (d > BEND * dist(Q[x], Q[y]) && d > sag / 16)) return true;
    }
    const off = [a, b, c].filter((x) => !pole[x]);
    if (!off.length) return false;
    const u = off.reduce((sum, x) => sum + U[x], 0) / off.length, v = (V[a] + V[b] + V[c]) / 3;
    const centre = [0, 1, 2].map((k) => (Q[a][k] + Q[b][k] + Q[c][k]) / 3);
    return across(map, map.at(u, v), centre, u, v) > sag;
  };
  const queue = [];
  for (let t = 0; t < tris.length; t += 3) queue.push(t);
  /** Splits edge (a, b) at its middle in (u, v), and the triangles on it. */
  const split = (a, b) => {
    const e = key(a, b), on = edges.get(e);
    if (!on) return;
    const m = U.length;
    const [mu, mv] = mid(a, b);
    U.push(mu); V.push(mv);
    const pm = map.at(mu, mv);
    P.push(pm); Q.push(pm); pole.push(false);
    for (const t of [...on]) {
      let i = 0;
      while (i < 3 && !((tris[t + i] === a && tris[t + (i + 1) % 3] === b) || (tris[t + i] === b && tris[t + (i + 1) % 3] === a))) i++;
      if (i === 3) continue;
      const x = tris[t + i], y = tris[t + (i + 1) % 3], c = tris[t + (i + 2) % 3];
      unlink(t);
      tris[t] = x; tris[t + 1] = m; tris[t + 2] = c;
      link(t);
      const t2 = tris.length;
      tris.push(m, y, c);
      link(t2);
      queue.push(t, t2);
    }
  };
  const sameEdge = (e, f) => f && ((e[0] === f[0] && e[1] === f[1]) || (e[0] === f[1] && e[1] === f[0]));
  // the triangle beyond the edge is split first while that edge is not its longest; measured by
  // bulge rather than length that need not end, so only a few times over
  const refineTri = (t, depth) => {
    const e = longest(t);
    if (!e) return;
    for (let guard = 0; guard < 3 && depth < 4; guard++) {
      const on = edges.get(key(e[0], e[1]));
      if (!on) return;
      const n = on.find((x) => x !== t);
      if (n == null) break;
      const ne = longest(n);
      if (!ne || sameEdge(e, ne)) break;
      refineTri(n, depth + 1);
    }
    split(e[0], e[1]);
  };
  while (queue.length && U.length < most) {
    const t = queue.pop();
    if (strays(t)) refineTri(t, 0);
  }
  const done = !queue.length;
  // six times the volume between the triangles and the surface: each triangle's area times the
  // mean of how far the surface stands out of it, from its sides' middles and its centre (a rule
  // exact to the third degree; a fan round a cone's tip, not a polynomial, to about 1%): the
  // solid's volume to well under the sag, the triangles left as they are
  const out = new Map();
  const standsOut = (a, b) => {
    const k = key(a, b);
    let m = out.get(k);
    if (!m) { const [u, v] = mid(a, b); out.set(k, (m = map.at(u, v))); }
    return m;
  };
  let bulge6 = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]];
    const off = [a, b, c].filter((x) => !pole[x]);
    const cu = off.reduce((sum, x) => sum + U[x], 0) / (off.length || 1), cv = (V[a] + V[b] + V[c]) / 3;
    bulge6 += bulgeOf(P[a], P[b], P[c], standsOut(a, b), standsOut(b, c), standsOut(c, a), map.at(cu, cv));
  }
  /**
   * What the triangles no longer looked at still lack, six times over: each split in four again and again, for its volume only, until that
   * adds less than its share of small6: { more6: what that adds, rest6: how much may be missing after it, at most }. Has no poles.
   */
  const lacking = (small6, deep) => {
    const left = new Set(queue), small = small6 / left.size, at = (...q) => { const [u, v] = [0, 1].map((k) => q.reduce((sum, x) => sum + x[k], 0) / q.length); return [u, v, map.at(u, v)]; };
    const total = { more6: 0, rest6: 0 };
    const whole = (a, b, c, [ab, bc, ca]) => bulgeOf(a[2], b[2], c[2], ab[2], bc[2], ca[2], at(a, b, c)[2]);
    const look = (a, b, c, sides, its, depth) => {
      const [ab, bc, ca] = sides, from = (x) => sub(x[2], a[2]), solid = (x, y, z) => dot(from(x), cross(from(y), from(z)));
      const four = [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]].map(([x, y, z]) => { const its = [at(x, y), at(y, z), at(z, x)]; return [x, y, z, its, whole(x, y, z, its)]; });
      const more = four.reduce((sum, [x, y, z, , bulge]) => sum + solid(x, y, z) + bulge, 0) + solid(b, c, bc) - its;
      total.more6 += more;
      if (Math.abs(more) > small && depth < deep) for (const [x, y, z, own, bulge] of four) look(x, y, z, own, bulge, depth + 1);
      else total.rest6 += Math.abs(more);
    };
    for (const t of left) { const [a, b, c] = [0, 1, 2].map((k) => [U[tris[t + k]], V[tris[t + k]], P[tris[t + k]]]), sides = [at(a, b), at(b, c), at(c, a)]; look(a, b, c, sides, whole(a, b, c, sides), 1); }
    return total;
  };
  return { bulge6, done, lacking };
}

/** Six times the volume between a triangle and the surface over it, from where that is at the middles of its sides and at its centre (refine). */
function bulgeOf(pa, pb, pc, ab, bc, ca, centre) {
  const n = cross(sub(pb, pa), sub(pc, pa));
  // six times the area (|n| / 2) times the mean: 8/60 of each side's, 27/60 of the centre's
  // (the corners, on the surface, add nothing), each one's height over the triangle · n / |n|
  let sides = 0;
  for (const [s, p, q] of [[ab, pa, pb], [bc, pb, pc], [ca, pc, pa]]) sides += (s[0] - (p[0] + q[0]) / 2) * n[0] + (s[1] - (p[1] + q[1]) / 2) * n[1] + (s[2] - (p[2] + q[2]) / 2) * n[2];
  return 0.4 * sides + 1.35 * ((centre[0] - (pa[0] + pb[0] + pc[0]) / 3) * n[0] + (centre[1] - (pa[1] + pb[1] + pc[1]) / 3) * n[1] + (centre[2] - (pa[2] + pb[2] + pc[2]) / 3) * n[2]);
}

const OTHER_SPLINE = '3D solid face, spline of another kind';

/**
 * Meshes a body (acis.js readAcis). opts: { sag, most }: in the body's units, how far a triangle may
 * stray from its surface, and how many points a face may take for that. Returns { tri (flat xyz), closed, skipped: { kind: count }, bulge6, sure }:
 * closed when every face was meshed and every edge lies between two of them; bulge6 six times
 * the volume between the triangles and the faces, so a closed solid's volume is
 * (volume6(tri) + bulge6) / 6, nearer than its triangles'; sure: false when that can't be relied on for
 * its spline faces: it may be more than 0.1% off, by how near their B-splines are (a thin solid) and by what
 * is lost where triangles don't meet, or one of them could not be meshed finely enough, or for certain.
 * A solid with an exact spline face that could not be split finely enough, for which that matters, is meshed a second time (isFiner).
 */
export function meshAcis(body, { sag = 0.001, most = MAX_FACE_VERTICES } = {}) {
  const m = meshBody(body, sag, { most }), { lacking, ...first } = m;
  if (!lacking.length) return first;
  const size6 = Math.abs(volume6(m.tri) + m.bulge6), offBy = (x, small6, deep) => x.lacking.map((f) => f(small6 / x.lacking.length, deep)).reduce((a, b) => ({ more6: a.more6 + b.more6, rest6: a.rest6 + b.rest6 }), { more6: 0, rest6: 0 });
  const gapsIn = (x) => (x.closed ? 6 * gapsOf(x.tri) : 0), its = gapsIn(m);
  if (its <= SMALL_REST * size6 && offBy(m, 0, 1).rest6 <= SMALL_REST * size6) return first;
  // the second time it stays out when it reads less of the solid, or its triangles meet less well
  const { lacking: still, ...finer } = meshBody(body, sag, { most: most / 2, isFiner: true }), other = gapsIn(finer);
  const isBetter = finer.closed >= m.closed && finer.sure >= m.sure && finer.tri.length > 0 && Object.keys(finer.skipped).length <= Object.keys(m.skipped).length && other <= Math.max(its, SMALL_REST * size6);
  const { more6, rest6 } = offBy(isBetter ? { lacking: still } : m, SMALL_REST * size6, 6), best = isBetter ? finer : first;
  return { ...best, bulge6: best.bulge6 + more6, sure: best.sure && rest6 + (isBetter ? other : its) <= (MOST_DOUBT / 2) * size6 };
}

/** meshAcis's; isFiner: once more, where the triangles of an exact spline face did not come near it: its edges looked at between their points too, and its triangles laid by how it bends. */
function meshBody(body, sag, { most, isFiner = false }) {
  let made = [];   // each face's: { tri, bulge6, doubt, … } (meshOn, meshNear)
  const skipped = {};
  const skip = (kind) => { skipped[kind] = (skipped[kind] ?? 0) + 1; };
  const edgeCache = new Map();
  const used = new Map(); // edge → coedges of meshed faces
  let all = true;
  for (const face of body.faces) {
    const s = face.surface;
    const map = s ? surfaceMap(s) : null;
    if (!map) {
      all = false;
      skip(s?.kind === 'spline' && !s.bs ? OTHER_SPLINE : '3D solid face, not drawn');
      continue;
    }
    const loops = face.loops.filter((loop) => !loop.every(({ edge }) => isTip(edge))).map((loop) => {
      const pts = [];
      for (const { edge, reversed } of loop) {
        if (isTip(edge)) continue; // the next edge starts there
        let e = edgeCache.get(edge);
        if (!e) edgeCache.set(edge, (e = edgePoints(edge, sag, 0, isFiner)));
        const p = e.pts, n = p.length / 3;
        // each coedge adds its points but the last: the next one starts there
        if (!reversed) for (let i = 0; i < n - 1; i++) pts.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
        else for (let i = n - 1; i > 0; i--) pts.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      }
      return { pts };
    });
    const facing = face.reversed ? -1 : 1, between = s.kind === 'spline' && s.fit == null ? edgesBetween(face, sag, isFiner) : null;
    // one that is a B-spline itself, its edges not along it or its triangles not up to them: it may go round, or end in a point, too
    const again = () => {
      const round = surfaceMap(s, sag), r = meshNear(round, loops, facing, sag, sag, between);
      if (r || round.periodU || round.periodV || round.pointed) return r;
      const drawn = meshOn(surfaceMap(s), loops, facing, sag);   // (drawn as it is, without a volume)
      return drawn && { ...drawn, doubt: Infinity };
    };
    const m = s.fit != null ? meshNear(map, loops, facing, sag, s.fit, null, looseOf(face, edgeCache, sag)) : meshOn(map, loops, facing, sag, between, { most, isFiner }) ?? (between ? again() : null);
    if (!m) { all = false; skip(s.fit != null ? OTHER_SPLINE : '3D solid face, not drawn'); continue; }
    made.push(m.isOpen ? { ...m, again } : m);
    for (const loop of face.loops) for (const { edge } of loop) if (!isTip(edge)) used.set(edge, (used.get(edge) ?? 0) + 1);
    if (face.double) all = false;
  }
  const trisOf = (list) => { const tri = []; for (const m of list) for (const v of m.tri) tri.push(v); return tri; }, sum = (list, of) => list.reduce((t, m) => t + of(m), 0);
  let tri = trisOf(made), closed = all && tri.length > 0;
  if (closed) for (const n of used.values()) if (n !== 2) { closed = false; break; }
  // along a border that wobbles flat triangles get lost, and some volume with them: such faces stay as they are only where that makes no difference
  if (closed && made.some((m) => m.isOpen)) {
    const v = volume6(tri) + sum(made, (m) => m.bulge6), isWatched = made.some((m) => m.isWatched);
    if (isWatched || 6 * sum(made, (m) => (m.isOpen ? lostOf(m, tri.slice(0, 3)) : 0)) > (MOST_DOUBT / 2) * Math.abs(v)) {
      const other = made.map((m) => { const r = m.isOpen && m.again(); return r && r.doubt < Infinity ? r : m.isOpen ? { ...m, isWatched: true } : m; }), its = trisOf(other), w = volume6(its) + sum(other, (m) => m.bulge6);
      if (isWatched || Math.abs(w - v) > (MOST_DOUBT / 2) * Math.abs(w)) { made = other; tri = its; }
    }
  }
  const bulge6 = sum(made, (m) => m.bulge6), doubt = sum(made, (m) => m.doubt);
  const sure = !(doubt || made.some((m) => m.isWatched)) || doubt + (closed ? gapsOf(tri) : 0) <= (MOST_DOUBT * Math.abs(volume6(tri) + bulge6)) / 6;
  return { tri, closed, skipped, bulge6, sure, lacking: made.flatMap((m) => m.lacking ?? []) };
}

/** A ring's points farthest from where they are on the surface. */
const offOf = (map, rings) => Math.max(...rings.map((ring) => ring.reduce((most, q) => Math.max(most, dist(map.at(...q.uv), q.p)), 0)));

/** What a face's edges do between two of their points that follow each other (edgePoints'): (p, q) → the points there, or [] where there are none. Worked out when it is first asked for. */
function edgesBetween(face, sag, isFiner = false) {
  let its = null;
  const key = (p, q) => `${p.join()}|${q.join()}`;
  const read = () => {
    its = new Map();
    for (const edge of new Set(face.loops.flat().map((x) => x.edge))) {
      const of = (more) => { const { pts } = edgePoints(edge, sag, more, isFiner), out = []; for (let i = 0; i < pts.length; i += 3) out.push([pts[i], pts[i + 1], pts[i + 2]]); return out; };
      const all = of(3);
      let k = 0;
      of(0).reduce((p, q) => { const from = k; do k++; while (k < all.length - 1 && all[k].some((x, i) => x !== q[i])); const mid = all.slice(from + 1, k); its.set(key(p, q), mid); its.set(key(q, p), mid.toReversed()); return q; });
    }
  };
  return (p, q) => { if (!its) read(); return its.get(key(p, q)) ?? []; };
}

/**
 * How far a point of a face's edges may be from where the face is, for its edge's own sake: an edge
 * where two surfaces cross is approximated itself, and says how near it is (its curve's fit), taken at
 * its word up to sag. 0 for the points of an exact one, a corner it shares with such an edge too.
 */
function looseOf(face, edgeCache, sag) {
  const by = new Map();
  for (const { edge } of face.loops.flat()) {
    const fit = Math.min(edge.curve?.fit ?? 0, sag), pts = edgeCache.get(edge)?.pts ?? [];
    for (let i = 0; i < pts.length; i += 3) { const k = `${pts[i]},${pts[i + 1]},${pts[i + 2]}`; by.set(k, Math.min(by.get(k) ?? fit, fit)); }
  }
  return (p) => by.get(`${p[0]},${p[1]},${p[2]}`) ?? 0;
}

/** A face meshed on its surface: { tri, bulge6, doubt: how much volume it may be off }, or null. between: for a spline's that is it itself, edgesBetween's: null too when its edges don't go along that; isOpen: whether its triangles don't go all the way up to them. */
function meshOn(map, loops, facing, sag, between = null, { most, isFiner = false } = {}) {
  try {
    map.fit?.(loops.flatMap((l) => l.pts));
    const rings = faceRings(map, loops, sag, map.out * facing), off = rings && between ? offOf(map, rings) : 0;
    if (!rings || off > map.far || (between && !rings.every((ring) => follows(map, ring, off + 2 * sag, between)))) return null;
    const isAgain = isFiner && !!between;
    let r = triangulate(map, rings, sag, { most, byBend: isAgain });
    if (isAgain && !r?.done) r = triangulate(map, rings, sag, { most, byBend: true, twisted: true }) ?? r;
    // farther beside its edges than a mesh may be off: which of the two is right can't be told
    const beside = off > sag ? Math.max(...rings.flatMap((ring) => ring.map((q) => across(map, map.at(...q.uv), q.p, ...q.uv)))) : 0;
    return r && { tri: r.tri, bulge6: r.bulge6, doubt: beside > sag ? beside * areaOf(r.tri) : 0, isOpen: !!between && !r.isFull, rings, lacking: between && !r.done ? r.lacking : null };
  } catch { return null; }
}

/** The same for a B-spline that is only near its face, or goes round (map: surfaceMap's with this fit): null when it is not certain that it is this face's. loose: looseOf's. isWatched: what is lost where the solid's triangles don't meet is to be looked at for its volume (gapsOf). */
function meshNear(map, loops, facing, sag, fit, between = null, loose = () => 0) {
  try {
    const rings = faceRings(map, loops, sag, map.out * facing);
    if (!rings || (map.pointed && !map.poles.length)) return null;
    // its own edges, read by themselves, must lie on it, between their points too
    const off = offOf(map, rings);
    const near = off <= fit + sag || rings.every((ring) => ring.every((q) => dist(map.at(...q.uv), q.p) <= fit + sag + loose(q.p)));
    if (!near || !rings.every((ring) => follows(map, ring, fit + 2 * sag, between, loose))) return null;
    let r = triangulate(map, rings, sag);
    if (r && !r.done) r = triangulate(map, rings, sag, { twisted: true }) ?? r;   // (a twisted loft)
    return r && { tri: r.tri, bulge6: r.bulge6, doubt: r.done ? MEAN_FIT * (between ? off : Math.max(fit, off)) * areaOf(r.tri) : Infinity, isWatched: !!between };
  } catch { return null; }
}

/** How far a point is from a line of points. */
const offLine = (q, pts) => Math.min(...pts.slice(1).map((b, i) => { const a = pts[i], d = sub(b, a), l2 = dot(d, d), s = l2 && Math.min(1, Math.max(0, dot(sub(q, a), d) / l2)); return dist(q, [a[0] + s * d[0], a[1] + s * d[1], a[2] + s * d[2]]); }));

/**
 * Whether a ring's sides, straight in (u, v), lie on the surface along the lines between its points, to
 * within `most` (and what both points are loose by, looseOf): else its (u, v) are not the face's. Beside the line, by up to a tenth of it, is fine where the
 * surface is flat from there to the line (a slanted cut through a face that gets wider). between: edgesBetween's:
 * where the edge itself goes there, when it waves to both sides of the line.
 */
function follows(map, ring, most, between = null, loose = () => 0) {
  return ring.every((a, i) => {
    const b = ring[(i + 1) % ring.length], tol = most + Math.min(loose(a.p), loose(b.p)), d = sub(b.p, a.p), l2 = dot(d, d);
    return [0.25, 0.5, 0.75].every((t) => {
      const u = a.uv[0] + t * (b.uv[0] - a.uv[0]), v = a.uv[1] + t * (b.uv[1] - a.uv[1]), q = map.at(u, v), w = sub(q, a.p), s = l2 && Math.min(1, Math.max(0, dot(w, d) / l2));
      const on = [a.p[0] + s * d[0], a.p[1] + s * d[1], a.p[2] + s * d[2]], off = dist(q, on);
      return off <= tol || (off <= 0.1 * Math.sqrt(l2) && across(map, q, on, u, v) <= tol) || (!!between && offLine(q, [a.p, ...between(a.p, b.p), b.p]) <= tol);
    });
  });
}

/**
 * How much volume may be missing where triangles (flat xyz) don't meet side to side, at most: along a line
 * whose points wobble by a millionth in (u, v) flat triangles get lost. What such gaps enclose, each fanned
 * from a point of it, times how far the solid goes. 0 when every side is another's too, the other way round.
 */
function gapsOf(tri) {
  const ids = new Map(), at = [], sides = new Map(), SH = 2097152;
  const id = (i) => { const k = `${tri[i]},${tri[i + 1]},${tri[i + 2]}`; let n = ids.get(k); if (n === undefined) { ids.set(k, (n = at.length)); at.push([tri[i], tri[i + 1], tri[i + 2]]); } return n; };
  for (let i = 0; i < tri.length; i += 9) {
    const c = [id(i), id(i + 3), id(i + 6)];
    if (c[0] === c[1] || c[1] === c[2] || c[2] === c[0]) continue; // no area: at a pole
    for (let k = 0; k < 3; k++) {
      const a = c[k], b = c[(k + 1) % 3], key = a < b ? a * SH + b : b * SH + a;
      sides.set(key, (sides.get(key) ?? 0) + (a < b ? 1 : -1));
    }
  }
  const open = [...sides].filter(([, n]) => n).map(([key, n]) => [Math.floor(key / SH), key % SH, Math.abs(n)]);
  // the open sides that hang together are one gap
  const up = new Map(), root = (x) => { while ((up.get(x) ?? x) !== x) x = up.get(x); return x; };
  for (const [a, b] of open) up.set(root(a), root(b));
  let area = 0;
  for (const [a, b, n] of open) { const o = at[root(a)]; area += (n * len(cross(sub(at[a], o), sub(at[b], o)))) / 2; }
  if (!area) return 0;
  const lo = [0, 1, 2].map((k) => at.reduce((m, p) => Math.min(m, p[k]), Infinity)), hi = [0, 1, 2].map((k) => at.reduce((m, p) => Math.max(m, p[k]), -Infinity));
  return (area * dist(lo, hi)) / 3;
}

/**
 * How much volume a face ({ tri, rings }, meshOn's) may lose, taken about o, where its triangles don't go all the way up to its edges: that of the gaps
 * themselves, and what the triangles beside them bulge there, by how far the gap goes from their side.
 */
function lostOf({ tri, rings }, o) {
  const sides = new Map(), xs = new Set(rings.flatMap((ring) => ring.map((q) => q.p[0]))), key = (p) => `${p[0]},${p[1]},${p[2]}`;
  const side = (a, b, area) => { if (!xs.has(a[0]) && !xs.has(b[0])) return; const back = `${key(b)}|${key(a)}`, l = sides.get(back); if (l?.length) l.pop(); else { const k = `${key(a)}|${key(b)}`; if (sides.has(k)) sides.get(k).push([a, b, area]); else sides.set(k, [[a, b, area]]); } };
  for (let i = 0; i < tri.length; i += 9) {
    if (!xs.has(tri[i]) && !xs.has(tri[i + 3]) && !xs.has(tri[i + 6])) continue;   // (none of its corners at an edge)
    const [a, b, c] = [0, 3, 6].map((k) => [tri[i + k], tri[i + k + 1], tri[i + k + 2]]), area = len(cross(sub(b, a), sub(c, a))) / 2;
    if (key(a) !== key(b) && key(b) !== key(c) && key(c) !== key(a)) { side(a, b, area); side(b, c, area); side(c, a, area); }
  }
  for (const ring of rings) ring.forEach((q, i) => { const { p } = ring[(i + 1) % ring.length]; if (key(q.p) !== key(p)) side(p, q.p, 0); });
  // the open sides that hang together are one gap
  const open = [...sides.values()].flat(), up = new Map(), root = (x) => { while ((up.get(x) ?? x) !== x) x = up.get(x); return x; }, gaps = new Map();
  for (const [a, b] of open) up.set(root(key(a)), root(key(b)));
  for (const s of open) { const r = root(key(s[0])); if (gaps.has(r)) gaps.get(r).push(s); else gaps.set(r, [s]); }
  let own = 0, beside = 0;
  for (const gap of gaps.values()) {
    const f = sub(gap[0][0], o);
    for (const [a, b, area] of gap) {
      own += dot(f, cross(sub(b, o), sub(a, o))) / 6;
      if (area) { const d = unit(sub(b, a)); beside += area * Math.max(...gap.map(([p]) => len(cross(sub(p, a), d)))); }
    }
  }
  return Math.abs(own) + beside;
}

/** The area of triangles (flat xyz). */
function areaOf(tri) {
  let a = 0;
  for (let i = 0; i < tri.length; i += 9) {
    const p = [tri[i], tri[i + 1], tri[i + 2]];
    a += len(cross(sub([tri[i + 3], tri[i + 4], tri[i + 5]], p), sub([tri[i + 6], tri[i + 7], tri[i + 8]], p))) / 2;
  }
  return a;
}

/** Six times the volume a closed mesh (flat xyz triangles) holds, taken about o (its first point). */
export function volume6(tri, o = null) {
  if (tri.length < 9) return 0;
  const [ox, oy, oz] = o ?? [tri[0], tri[1], tri[2]];
  let v = 0;
  for (let i = 0; i + 8 < tri.length; i += 9) {
    const ax = tri[i] - ox, ay = tri[i + 1] - oy, az = tri[i + 2] - oz;
    const bx = tri[i + 3] - ox, by = tri[i + 4] - oy, bz = tri[i + 5] - oz;
    const cx = tri[i + 6] - ox, cy = tri[i + 7] - oy, cz = tri[i + 8] - oz;
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return v;
}
