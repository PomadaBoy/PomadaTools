// Geometry helpers for reading drawings: transforms, an entity's own plane (its OCS), arcs and
// polyline bulges as points, and the parts an item collects its geometry in. All in the
// drawing's world coordinates (WCS), in doubles, in the drawing's units. Pure: testable in Node.

/** A 4×4 transform, row-major: x' = m[0]·x + m[1]·y + m[2]·z + m[3], and so on. */
export const IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/** a · b (b applied first). */
export function mul(a, b) {
  const m = new Array(16);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      m[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + a[r * 4 + 3] * b[12 + c];
    }
  }
  return m;
}

export const translation = (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
export const scaling = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
export function rotationZ(a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

/** Pushes m · (x, y, z) onto out. */
export function pushPoint(out, m, x, y, z) {
  out.push(m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]);
}

/** A handle as AutoCAD shows it: hexadecimal, capitals. */
export const hex = (h) => (h === undefined || h === null ? '' : BigInt(h).toString(16).toUpperCase());

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function unit(v) {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l > 0 ? [v[0] / l, v[1] / l, v[2] / l] : null;
}
const vec = (p) => (p ? [p.x ?? 0, p.y ?? 0, p.z ?? 0] : [0, 0, 1]);

/**
 * The entity's own coordinate system (OCS) to world, from its normal (extrusion direction), by
 * AutoCAD's arbitrary axis algorithm. Identity for the usual normal (0, 0, 1).
 */
export function ocs(normal) {
  const n = unit(vec(normal));
  if (!n || (Math.abs(n[0]) < 1e-12 && Math.abs(n[1]) < 1e-12 && n[2] > 0)) return IDENTITY;
  const ax = unit(Math.abs(n[0]) < 1 / 64 && Math.abs(n[1]) < 1 / 64 ? cross([0, 1, 0], n) : cross([0, 0, 1], n));
  const ay = unit(cross(n, ax));
  return [ax[0], ay[0], n[0], 0, ax[1], ay[1], n[1], 0, ax[2], ay[2], n[2], 0, 0, 0, 0, 1];
}

/** The most segments one arc gets, for a damaged or huge radius: 1 mm all round at a radius of 3.4 km, or along 36 km at one of 10 km. */
export const ARC_MOST = 4096;

/**
 * How many segments an arc of this sweep gets: 64 for a full circle, at least 2; more when those
 * would stray more than sag from it at this radius, to ARC_MOST.
 */
export function arcSegments(sweep, r = 0, sag = Infinity) {
  const n = Math.max(2, Math.min(256, Math.ceil(Math.abs(sweep) / (Math.PI / 32))));
  // a segment over the angle h strays by r (1 - cos(h / 2)), 2 r sin²(h / 4)
  const h = r > sag ? 4 * Math.asin(Math.sqrt(sag / (2 * r))) : Infinity;
  return Math.max(n, Math.min(ARC_MOST, Math.ceil(Math.abs(sweep) / h - 1e-9)));
}

/** A direction (or a half diameter) through m, without its shift. */
export const turned = (m, [x, y, z]) => [m[0] * x + m[1] * y + m[2] * z, m[4] * x + m[5] * y + m[6] * z, m[8] * x + m[9] * y + m[10] * z];

/** The longest half diameter of the ellipse cos t · a + sin t · b (a circle's radius; of a transform's x and y, how much it lengthens at most). */
export function reachOf(a, b) {
  const aa = a[0] * a[0] + a[1] * a[1] + a[2] * a[2], bb = b[0] * b[0] + b[1] * b[1] + b[2] * b[2], ab = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return Math.sqrt((aa + bb + Math.hypot(aa - bb, 2 * ab)) / 2);
}

/** The length of cos t · a + sin t · b from t = start over sweep: the curve's own, not its segments'. */
export function arcLength(a, b, start, sweep) {
  const speed = (t) => { const c = Math.cos(t), s = Math.sin(t); return Math.hypot(c * b[0] - s * a[0], c * b[1] - s * a[1], c * b[2] - s * a[2]); };
  const la = speed(-Math.PI / 2), lb = speed(0), r = Math.max(la, lb);
  if (Math.abs(la - lb) <= 1e-12 * r && Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) <= 1e-12 * r * r) return Math.abs(sweep) * r;
  const n = 256, h = sweep / n;   // Simpson's rule
  let sum = speed(start) + speed(start + sweep);
  for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * speed(start + i * h);
  return (Math.abs(h) * sum) / 3;
}

/** Points (x, y pairs) of an arc in its plane: centre, radius, start angle, signed sweep; no segment more than sag beside it. */
export function arcPoints(cx, cy, r, start, sweep, sag) {
  const n = arcSegments(sweep, r, sag);
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = start + (sweep * i) / n;
    out.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  return out;
}

/**
 * The arc of a polyline segment from (x0, y0) to (x1, y1) with a bulge (the tangent of a quarter of
 * the arc's angle, positive anticlockwise): { cx, cy, r, start, sweep }; null: straight.
 */
export function bulgeArc(x0, y0, x1, y1, bulge) {
  if (!bulge || Math.abs(bulge) < 1e-10 || (x0 === x1 && y0 === y1)) return null;
  const dx = x1 - x0, dy = y1 - y0;
  const h = (1 - bulge * bulge) / (4 * bulge);
  const cx = (x0 + x1) / 2 - dy * h, cy = (y0 + y1) / 2 + dx * h;
  return { cx, cy, r: Math.hypot(x0 - cx, y0 - cy), start: Math.atan2(y0 - cy, x0 - cx), sweep: 4 * Math.atan(bulge) };
}

/** The points (x, y pairs) after (x0, y0) up to and with (x1, y1) of a polyline segment with a bulge; straight: just the end. sag: arcPoints'. */
export function bulgePoints(x0, y0, x1, y1, bulge, sag) {
  const a = bulgeArc(x0, y0, x1, y1, bulge);
  if (!a) return [x1, y1];
  const pts = arcPoints(a.cx, a.cy, a.r, a.start, a.sweep, sag);
  pts.splice(0, 2);
  pts[pts.length - 2] = x1;
  pts[pts.length - 1] = y1;
  return pts;
}

/**
 * The circle through three points (world), as { centre, normal, radius, start (unit vector to
 * the first point), sweep (to the third, through the second) }; null when they are in a line.
 */
export function circleThrough(p1, p2, p3) {
  const a = vec(p1), b = vec(p2), c = vec(p3);
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = cross(ab, ac);
  const nn = n[0] * n[0] + n[1] * n[1] + n[2] * n[2];
  if (nn < 1e-20) return null;
  const ab2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2], ac2 = ac[0] * ac[0] + ac[1] * ac[1] + ac[2] * ac[2];
  const t1 = cross(n, ab), t2 = cross(ac, n);
  const off = [0, 1, 2].map((k) => (ac2 * t1[k] + ab2 * t2[k]) / (2 * nn));
  const centre = [a[0] + off[0], a[1] + off[1], a[2] + off[2]];
  const normal = unit(n);
  const angle = (p) => {
    const d = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]];
    const u = unit([a[0] - centre[0], a[1] - centre[1], a[2] - centre[2]]);
    const v = cross(normal, u);
    const ang = Math.atan2(d[0] * v[0] + d[1] * v[1] + d[2] * v[2], d[0] * u[0] + d[1] * u[1] + d[2] * u[2]);
    return ang < 0 ? ang + 2 * Math.PI : ang;
  };
  return { centre, normal, radius: Math.hypot(...off), start: unit([a[0] - centre[0], a[1] - centre[1], a[2] - centre[2]]), sweep: angle(c) };
}

/** The two directions an arc in the plane of normal is worked out in: that of its start, and the one square to it. */
export function arcAxes(normal, start) {
  const u = unit(start) ?? [1, 0, 0];
  return [u, cross(unit(normal) ?? [0, 0, 1], u)];
}

/** World points (flat xyz) of an arc about centre in the plane of normal, from the unit vector start; no segment more than sag beside it. */
export function arc3d(centre, normal, radius, start, sweep, sag) {
  const [u, v] = arcAxes(normal, start);
  const out = [];
  const k = arcSegments(sweep, radius, sag);
  for (let i = 0; i <= k; i++) {
    const a = (sweep * i) / k, c = Math.cos(a) * radius, s = Math.sin(a) * radius;
    out.push(centre[0] + u[0] * c + v[0] * s, centre[1] + u[1] * c + v[1] * s, centre[2] + u[2] * c + v[2] * s);
  }
  return out;
}

/**
 * What an item collects: its geometry by colour. Each part: rgb (0..255), fg (the drawing's
 * "foreground" colour 7, which has no fixed colour: black on white paper, white on a dark
 * screen), tri (flat xyz, three points a triangle), seg (flat xyz, two points a line segment),
 * pts (flat xyz, one point each) and, with a spline in it, curves: the runs of segments that draw
 * a curve between two ends or corners (flat: the first segment, how many).
 */
export class Parts {
  constructor() { this.byColour = new Map(); }

  part(rgb, fg) {
    const key = fg ? 'fg' : rgb.join(',');
    let p = this.byColour.get(key);
    if (!p) this.byColour.set(key, (p = { rgb, fg: !!fg, tri: [], seg: [], pts: [] }));
    return p;
  }

  /** A polyline through flat world points (xyz), as segments; closed adds the last one back. corners: the points only draw a curve, but for its ends and these ones (which points they are). */
  polyline(colour, flat, closed = false, corners = null) {
    if (flat.length < 6) return 0;
    const p = this.part(colour.rgb, colour.fg), s = p.seg;
    if (corners) {
      const from = [0, ...corners], to = [...corners, flat.length / 3 - 1];
      from.forEach((k, i) => (p.curves ??= []).push(s.length / 6 + k, to[i] - k));
    }
    let length = 0;
    const n = flat.length / 3;
    for (let i = 0; i < n - 1 + (closed ? 1 : 0); i++) {
      const a = i * 3, b = ((i + 1) % n) * 3;
      s.push(flat[a], flat[a + 1], flat[a + 2], flat[b], flat[b + 1], flat[b + 2]);
      length += Math.hypot(flat[b] - flat[a], flat[b + 1] - flat[a + 1], flat[b + 2] - flat[a + 2]);
    }
    return length;
  }

  /** A polygon (flat world points) as triangles, fanned from its first point. */
  polygon(colour, flat) {
    const t = this.part(colour.rgb, colour.fg).tri;
    for (let i = 3; i + 5 < flat.length; i += 3) {
      t.push(flat[0], flat[1], flat[2], flat[i], flat[i + 1], flat[i + 2], flat[i + 3], flat[i + 4], flat[i + 5]);
    }
  }

  point(colour, x, y, z) { this.part(colour.rgb, colour.fg).pts.push(x, y, z); }

  /** The parts that have anything. */
  list() { return [...this.byColour.values()].filter((p) => p.tri.length || p.seg.length || p.pts.length); }
}
