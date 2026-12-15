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
 * of a grid of samples when they are not given). Returns [u, v, distance].
 */
export function nearestUV(sf, q, u0 = null, v0 = null) {
  const [ua, ub, va, vb] = surfaceRange(sf);
  const e = (sf._e ??= evalOut());
  const dist2 = (u, v) => { surfaceEval(sf, u, v, e, false); return (e.p[0] - q[0]) ** 2 + (e.p[1] - q[1]) ** 2 + (e.p[2] - q[2]) ** 2; };
  if (u0 == null) {
    const nu = Math.min(48, Math.max(8, 3 * (sf.nu - sf.du + 1))), nv = Math.min(48, Math.max(8, 3 * (sf.nv - sf.dv + 1)));
    let best = Infinity;
    for (let i = 0; i <= nu; i++) {
      for (let j = 0; j <= nv; j++) {
        const u = ua + ((ub - ua) * i) / nu, v = va + ((vb - va) * j) / nv, d = dist2(u, v);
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
    const nu1 = Math.min(ub, Math.max(ua, u + su)), nv1 = Math.min(vb, Math.max(va, v + sv));
    su = nu1 - u; sv = nv1 - v;
    u = nu1; v = nv1;
    if (Math.abs(su) <= 1e-12 * (ub - ua + 1) && Math.abs(sv) <= 1e-12 * (vb - va + 1)) break;
  }
  return [u, v, Math.sqrt(dist2(u, v))];
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
