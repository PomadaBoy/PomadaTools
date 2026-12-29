// B-spline curves and surfaces, as acis.js reads them (its readBs): points and first derivatives,
// and the point of a surface nearest a given point. Control points are [x, y, z, w] (w 1 when not
// rational); a surface's run with u fastest. After Piegl and Tiller, The NURBS Book (A2.1, A2.2).
// Pure: testable in Node.

/** The knot span of t: the index s with knots[s] <= t < knots[s + 1], kept inside the curve. */
export function findSpan(knots, degree, n, t) {
  if (t >= knots[n]) return n - 1;
  if (t <= knots[degree]) return degree;
  let lo = degree, hi = n;
  let mid = (lo + hi) >> 1;
  while (t < knots[mid] || t >= knots[mid + 1]) {
    if (t < knots[mid]) hi = mid; else lo = mid;
    mid = (lo + hi) >> 1;
  }
  return mid;
}

/**
 * The degree p basis functions at t in span s (N, p + 1 of them) and their derivatives (dN).
 * left, right, low: scratch arrays of p + 1.
 */
function basis(knots, p, s, t, N, dN, left, right, low) {
  N[0] = 1;
  for (let j = 1; j <= p; j++) {
    if (j === p) for (let r = 0; r < p; r++) low[r] = N[r]; // degree p - 1, for the derivatives
    left[j] = t - knots[s + 1 - j];
    right[j] = knots[s + j] - t;
    let saved = 0;
    for (let r = 0; r < j; r++) {
      const d = right[r + 1] + left[j - r];
      const temp = d === 0 ? 0 : N[r] / d;
      N[r] = saved + right[r + 1] * temp;
      saved = left[j - r] * temp;
    }
    N[j] = saved;
  }
  if (!dN) return;
  if (p === 0) { dN[0] = 0; return; }
  for (let r = 0; r <= p; r++) {
    const i = s - p + r;
    let d = 0;
    if (r >= 1) { const den = knots[i + p] - knots[i]; if (den !== 0) d += low[r - 1] / den; }
    if (r <= p - 1) { const den = knots[i + p + 1] - knots[i + 1]; if (den !== 0) d -= low[r] / den; }
    dN[r] = p * d;
  }
}

const scratch = (p) => ({ N: new Float64Array(p + 1), dN: new Float64Array(p + 1), l: new Float64Array(p + 1), r: new Float64Array(p + 1), low: new Float64Array(p + 1) });

/** The curve's parameter range. */
export const curveRange = (bs) => [bs.knots[bs.degree], bs.knots[bs.n]];

/** The point of a B-spline curve at t: [x, y, z]. */
export function curvePoint(bs, t, out = [0, 0, 0]) {
  const { degree: p, knots, ctrl, n } = bs;
  const k = (bs._k ??= scratch(p));
  const s = findSpan(knots, p, n, t);
  basis(knots, p, s, t, k.N, null, k.l, k.r, k.low);
  let x = 0, y = 0, z = 0, w = 0;
  for (let r = 0; r <= p; r++) {
    const c = (s - p + r) * 4, wt = ctrl[c + 3], b = k.N[r] * wt;
    x += b * ctrl[c]; y += b * ctrl[c + 1]; z += b * ctrl[c + 2]; w += b;
  }
  out[0] = x / w; out[1] = y / w; out[2] = z / w;
  return out;
}

/**
 * The parameters inside a curve where it has a corner: a knot as many times there as its degree, the
 * control point there with the next ones not in line on either side. (An arc's quarters are such knots too, with none.)
 */
export function curveCorners({ degree: p, knots, ctrl, n }) {
  const out = [];
  for (let i = p + 1; i < n; i++) {
    let k = i;
    while (k + 1 < n && knots[k + 1] === knots[i]) k++;
    if (k - i + 1 >= p) {
      const at = (j) => [0, 1, 2].map((m) => ctrl[4 * (i - 1 + j) + m] - ctrl[4 * (i - 1) + m]), a = at(-1), b = at(1);
      const l = Math.hypot(...a) * Math.hypot(...b);
      if (l > 0 && dot(a, b) > -(1 - 1e-8) * l) out.push(knots[i]);
    }
    i = k;
  }
  return out;
}

/**
 * The points (flat xyz) to draw a curve through: at n of its parameters evenly apart, at its corners, and between
 * two of those as many more, evenly, as keep every piece within sag of the curve; where it strays between two of them with
 * several knots there (a short bend in a long curve), at those knots too. { flat, corners: which of them are corners, length: the curve's own
 * (by the pieces, and their halves where they are not much finer than sag), more: how many pieces beyond the usual,
 * coarse: true when that takes more than most pieces, or more than left beyond the usual: then it has most of them, or no more than usual }.
 */
export function curvePoints(bs, n, sag, most, left = Infinity) {
  const [a, b] = curveRange(bs), steps = [], corners = curveCorners(bs);
  for (let i = 0; i < n; i++) steps.push(a + ((b - a) * i) / (n - 1));
  for (const t of corners) { const i = steps.findIndex((x) => Math.abs(x - t) <= 1e-9 * (b - a)); if (i < 0) steps.push(t); else steps[i] = t; }
  if (corners.length) steps.sort((x, y) => x - y);
  const p = [0, 0, 0], q = [0, 0, 0], m = [0, 0, 0], asked = steps.length - 1, bends = shortBends(bs, steps, sag);
  if (bends.length && bends.length <= left) { steps.push(...bends); steps.sort((x, y) => x - y); }
  const usual = steps.length - 1, base = new Float64Array(3 * steps.length);
  for (let i = 0; i <= usual; i++) { curvePoint(bs, steps[i], p); base[3 * i] = p[0]; base[3 * i + 1] = p[1]; base[3 * i + 2] = p[2]; }
  /** How far the curve goes off the straight at a usual point, about: that point from the middle of its neighbours, squared. */
  const bend = (i) => (i < 1 || i >= usual ? 0 : far(base[3 * i - 3] - 2 * base[3 * i] + base[3 * i + 3], base[3 * i - 2] - 2 * base[3 * i + 1] + base[3 * i + 4], base[3 * i - 1] - 2 * base[3 * i + 2] + base[3 * i + 5]));
  // with several points to each stretch between two knots, pieces that stray under half of sag by that need no look between them
  const fine = n > 2 * bs.n && !bends.length ? (4 * sag) ** 2 : -1;
  let length = 0;
  /** The usual stretch s in k even pieces: how far the curve lies beside them at most (looked at in three places of each), and its length. */
  const strays = (s, k) => {
    const t0 = steps[s], h = (steps[s + 1] - t0) / k;
    let worst = 0;
    length = 0;
    for (let c = 0; c < 3; c++) p[c] = base[3 * s + c];
    for (let i = 0; i < k; i++) {
      const u0 = t0 + h * i;
      if (i < k - 1) curvePoint(bs, u0 + h, q); else for (let c = 0; c < 3; c++) q[c] = base[3 * s + 3 + c];
      worst = Math.max(worst, fromSegment(curvePoint(bs, u0 + h / 4, m), p, q), fromSegment(curvePoint(bs, u0 + (3 * h) / 4, m), p, q), fromSegment(curvePoint(bs, u0 + h / 2, m), p, q));
      const whole = Math.sqrt(far(q[0] - p[0], q[1] - p[1], q[2] - p[2])), halves = Math.sqrt(far(m[0] - p[0], m[1] - p[1], m[2] - p[2])) + Math.sqrt(far(q[0] - m[0], q[1] - m[1], q[2] - m[2]));
      length += (4 * halves - whole) / 3;
      p[0] = q[0]; p[1] = q[1]; p[2] = q[2];
    }
    return Math.sqrt(worst);
  };
  const pieces = new Uint32Array(usual).fill(1);
  let total = 0, all = 0, coarse = bends.length > left;
  for (let i = 0; i < usual && !coarse; i++) {
    if (Math.max(bend(i), bend(i + 1)) < fine) {
      all += Math.sqrt(far(base[3 * i + 3] - base[3 * i], base[3 * i + 4] - base[3 * i + 1], base[3 * i + 5] - base[3 * i + 2]));
      total++;
      continue;
    }
    let k = 1, off = strays(i, 1);
    while (off > sag && !coarse) {   // (a piece half as long strays a quarter as far)
      k = Math.max(k + 1, Math.min(most, Math.ceil(k * Math.sqrt(off / sag))));
      if (total + k > most || total + k - i - 1 + usual - asked > left) coarse = true; else off = strays(i, k);
    }
    pieces[i] = k;
    total += k;
    all += length;
  }
  if (coarse) {
    pieces.fill(most - usual > left ? 1 : Math.max(1, Math.floor(most / usual)));
    all = 0;
    for (let i = 0; i < usual; i++) { strays(i, pieces[i]); all += length; }
  }
  const flat = [], sharp = [];
  for (let i = 0; i < usual; i++) {
    if (corners.length && corners.includes(steps[i])) sharp.push(flat.length / 3);
    flat.push(base[3 * i], base[3 * i + 1], base[3 * i + 2]);
    for (let j = 1; j < pieces[i]; j++) { curvePoint(bs, steps[i] + ((steps[i + 1] - steps[i]) * j) / pieces[i], p); flat.push(p[0], p[1], p[2]); }
  }
  flat.push(base[3 * usual], base[3 * usual + 1], base[3 * usual + 2]);
  return { flat, corners: sharp, length: all, coarse, more: flat.length / 3 - 1 - asked };
}

/**
 * The knots between two steps next to each other that have several there, where the curve strays more than sag from the
 * straight between those steps: a few places evenly apart may all miss that. (Steps close enough have none between them, or one.)
 */
function shortBends({ degree, knots, n, ctrl }, steps, sag) {
  const bs = { degree, knots, n, ctrl }, out = [], p = [0, 0, 0], q = [0, 0, 0], m = [0, 0, 0];
  for (let s = 0, i = degree + 1; s + 1 < steps.length && i < n; s++) {
    const inside = [], t0 = steps[s], t1 = steps[s + 1], tiny = 1e-9 * (t1 - t0);
    while (i < n && knots[i] < t1 - tiny) { if (knots[i] > (inside.at(-1) ?? t0) + tiny) inside.push(knots[i]); i++; }
    if (inside.length < 2) continue;
    curvePoint(bs, t0, p);
    curvePoint(bs, t1, q);
    const at = [t0, ...inside, t1];
    let off = 0;
    for (let k = 1; k < at.length && off <= sag * sag; k++) for (const f of [0.25, 0.5, 0.75, 1]) off = Math.max(off, fromSegment(curvePoint(bs, at[k - 1] + f * (at[k] - at[k - 1]), m), p, q));
    if (off > sag * sag) out.push(...inside);
  }
  return out;
}

const far = (x, y, z) => x * x + y * y + z * z;

/** How far q is from the straight line between a and b, squared. */
function fromSegment(q, a, b) {
  const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], u = q[0] - a[0], v = q[1] - a[1], w = q[2] - a[2];
  const l = x * x + y * y + z * z, f = l > 0 ? Math.max(0, Math.min(1, (u * x + v * y + w * z) / l)) : 0;
  return (u - f * x) ** 2 + (v - f * y) ** 2 + (w - f * z) ** 2;
}

/**
 * The smooth curve through points (flat xyz), as CAD programs draw a spline kept by its fit points: cubic pieces that go
 * on alike in direction and bend, each as long in the parameter as step(its chord); from the directions start and end, as fast as the chord there,
 * ([x, y, z], or null: it ends without a bend); closed: round, its first point after its last. As a B-spline; null: fewer than two points.
 */
export function curveThrough(points, { step = (d) => d, start = null, end = null, closed = false } = {}) {
  let P = [];
  for (let i = 0; i + 2 < points.length; i += 3) {
    const q = points.slice(i, i + 3), l = P.at(-1);
    if (!l || Math.hypot(q[0] - l[0], q[1] - l[1], q[2] - l[2]) > 0) P.push(q);
  }
  if (closed && P.length > 2 && P[0].every((x, i) => x === P.at(-1)[i])) P.pop();
  if (P.length < 2) return null;
  // round: some of it again before and after, so far that its ends no longer matter
  const N = P.length, over = closed && N > 2 ? 30 : 0;
  if (over) P = Array.from({ length: N + 1 + 2 * over }, (_, i) => P[(((i - over) % N) + N) % N]);
  const n = P.length, h = Array.from({ length: n - 1 }, (_, i) => step(Math.hypot(...[0, 1, 2].map((c) => P[i + 1][c] - P[i][c]))));
  // the direction at each point: a[i] D[i-1] + b[i] D[i] + c[i] D[i+1] = r[i]
  const a = [], b = [], c = [], r = [], ways = (i) => [0, 1, 2].map((k) => (P[i + 1][k] - P[i][k]) / h[i]);
  const along = (v, i) => { const l = v && Math.hypot(...v), fast = Math.hypot(...ways(i)); return l > 0 ? v.map((x) => (x * fast) / l) : null; };
  for (let i = 0; i < n; i++) {
    const given = !over && (i === 0 ? along(start, 0) : i === n - 1 ? along(end, n - 2) : null);
    if (given) { a.push(0); b.push(1); c.push(0); r.push(given); }
    else if (i === 0) { a.push(0); b.push(2); c.push(1); r.push(ways(0).map((x) => 3 * x)); }
    else if (i === n - 1) { a.push(1); b.push(2); c.push(0); r.push(ways(n - 2).map((x) => 3 * x)); }
    else { const w0 = ways(i - 1), w1 = ways(i); a.push(h[i]); b.push(2 * (h[i - 1] + h[i])); c.push(h[i - 1]); r.push(w0.map((x, k) => 3 * (h[i] * x + h[i - 1] * w1[k]))); }
  }
  for (let i = 1; i < n; i++) { const f = a[i] / b[i - 1]; b[i] -= f * c[i - 1]; r[i] = r[i].map((x, k) => x - f * r[i - 1][k]); }
  for (let i = n - 1; i >= 0; i--) r[i] = r[i].map((x, k) => (x - (i < n - 1 ? c[i] * r[i + 1][k] : 0)) / b[i]);
  const ctrl = [], knots = [];
  let t = 0;
  for (let i = over; i < n - over; i++) {
    const put = (f) => ctrl.push(...P[i].map((x, k) => x + (f * r[i][k]) / 3), 1);
    if (i > over) { put(-h[i - 1]); t += h[i - 1]; }
    knots.push(t, t, t);
    if (i === over || i === n - over - 1) knots.push(t);
    put(0);
    if (i < n - over - 1) put(h[i]);
  }
  return { degree: 3, knots, n: ctrl.length / 4, ctrl };
}

/** The surface's parameter ranges: [u0, u1, v0, v1]. */
export const surfaceRange = (sf) => [sf.knotsU[sf.du], sf.knotsU[sf.nu], sf.knotsV[sf.dv], sf.knotsV[sf.nv]];

/**
 * The point of a B-spline surface at (u, v) and its first derivatives: out = { p, du, dv }, each
 * [x, y, z]. Without derivatives (ders false) only p is filled.
 */
export function surfaceEval(sf, u, v, out, ders = true) {
  const { du: pu, dv: pv, knotsU, knotsV, nu, nv, ctrl } = sf;
  const ku = (sf._ku ??= scratch(pu)), kv = (sf._kv ??= scratch(pv));
  const su = findSpan(knotsU, pu, nu, u), sv = findSpan(knotsV, pv, nv, v);
  basis(knotsU, pu, su, u, ku.N, ders ? ku.dN : null, ku.l, ku.r, ku.low);
  basis(knotsV, pv, sv, v, kv.N, ders ? kv.dN : null, kv.l, kv.r, kv.low);
  let x = 0, y = 0, z = 0, w = 0;
  let xu = 0, yu = 0, zu = 0, wu = 0, xv = 0, yv = 0, zv = 0, wv = 0;
  for (let b = 0; b <= pv; b++) {
    const row = (sv - pv + b) * nu;
    const nV = kv.N[b], dV = ders ? kv.dN[b] : 0;
    for (let a = 0; a <= pu; a++) {
      const c = (row + su - pu + a) * 4, wt = ctrl[c + 3];
      const px = ctrl[c] * wt, py = ctrl[c + 1] * wt, pz = ctrl[c + 2] * wt;
      const nU = ku.N[a];
      const f = nU * nV;
      x += f * px; y += f * py; z += f * pz; w += f * wt;
      if (ders) {
        const fu = ku.dN[a] * nV, fv = nU * dV;
        xu += fu * px; yu += fu * py; zu += fu * pz; wu += fu * wt;
        xv += fv * px; yv += fv * py; zv += fv * pz; wv += fv * wt;
      }
    }
  }
  const P = out.p;
  P[0] = x / w; P[1] = y / w; P[2] = z / w;
  if (ders) {
    out.du[0] = (xu - wu * P[0]) / w; out.du[1] = (yu - wu * P[1]) / w; out.du[2] = (zu - wu * P[2]) / w;
    out.dv[0] = (xv - wv * P[0]) / w; out.dv[1] = (yv - wv * P[1]) / w; out.dv[2] = (zv - wv * P[2]) / w;
  }
  return out;
}

export const evalOut = () => ({ p: [0, 0, 0], du: [0, 0, 0], dv: [0, 0, 0] });

/**
 * The (u, v) of the surface point nearest q, by Newton's method from (u0, v0) (or from the nearest
 * of a grid of samples when they are not given). Returns [u, v, distance]. tips: [which of u and v (0, 1), its value] where the
 * surface ends in a point: the search goes near it, never onto it, as from there it knows no way on.
 */
export function nearestUV(sf, q, u0 = null, v0 = null, tips = []) {
  const [ua, ub, va, vb] = surfaceRange(sf);
  const e = (sf._e ??= evalOut());
  const dist2 = (u, v) => { surfaceEval(sf, u, v, e, false); return (e.p[0] - q[0]) ** 2 + (e.p[1] - q[1]) ** 2 + (e.p[2] - q[2]) ** 2; };
  if (u0 == null) {
    const nu = Math.min(48, Math.max(8, 3 * (sf.nu - sf.du + 1))), nv = Math.min(48, Math.max(8, 3 * (sf.nv - sf.dv + 1)));
    let best = Infinity;
    for (let i = 0; i <= nu; i++) {
      for (let j = 0; j <= nv; j++) {
        const u = ua + ((ub - ua) * i) / nu, v = va + ((vb - va) * j) / nv;
        if (tips.some(([k, x]) => (k ? v : u) === x)) continue;
        const d = dist2(u, v);
        if (d < best) { best = d; u0 = u; v0 = v; }
      }
    }
  }
  let u = u0, v = v0;
  for (let it = 0; it < 30; it++) {
    surfaceEval(sf, u, v, e, true);
    const r = [e.p[0] - q[0], e.p[1] - q[1], e.p[2] - q[2]];
    const a = dot(e.du, e.du), b = dot(e.du, e.dv), c = dot(e.dv, e.dv);
    const gu = dot(r, e.du), gv = dot(r, e.dv);
    const det = a * c - b * b;
    if (!(Math.abs(det) > 1e-300)) break;
    let su = -(c * gu - b * gv) / det, sv = -(a * gv - b * gu) / det;
    let nu1 = Math.min(ub, Math.max(ua, u + su)), nv1 = Math.min(vb, Math.max(va, v + sv));
    for (const [k, x] of tips) if (k) { if (Math.abs(nv1 - x) < 0.1 * Math.abs(v - x)) nv1 = x + 0.1 * (v - x); } else if (Math.abs(nu1 - x) < 0.1 * Math.abs(u - x)) nu1 = x + 0.1 * (u - x);
    su = nu1 - u; sv = nv1 - v;
    u = nu1; v = nv1;
    if (Math.abs(su) <= 1e-12 * (ub - ua + 1) && Math.abs(sv) <= 1e-12 * (vb - va + 1)) break;
  }
  return [u, v, Math.sqrt(dist2(u, v))];
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
