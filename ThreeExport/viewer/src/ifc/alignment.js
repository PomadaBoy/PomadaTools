// IFC 4.3 alignments: the axis as a 3D polyline from the alignment's design parameters
// (IfcAlignmentHorizontalSegment, IfcAlignmentVerticalSegment), with each point's distance
// along the horizontal; and stations. Pure: testable in Node.
//
// Horizontal segments are curves of known curvature along their length: lines, circular arcs
// and transitions (clothoid, Bloss, cosine, sine, Helmert; other kinds are drawn as a
// clothoid). Each starts at its own StartPoint and StartDirection, so errors never add up
// along the alignment. Curvature: 1 / radius, positive turning left (counter-clockwise), a
// radius of 0 is straight. Vertical segments give the height at a distance along: constant
// gradient, parabolic arc, circular arc (a vertical clothoid is drawn as a parabola).

/** How far the heading has turned, as a fraction of the segment length times the curvatures, at t = d / L. */
const TURN = {
  // ∫0..t k(u) du / L with k = k0 + Δ·f(u): returns ∫0..t f(u) du
  CLOTHOID: (t) => (t * t) / 2,
  BLOSSCURVE: (t) => t ** 3 - t ** 4 / 2,
  COSINECURVE: (t) => (t - Math.sin(Math.PI * t) / Math.PI) / 2,
  SINECURVE: (t) => (t * t) / 2 + (Math.cos(2 * Math.PI * t) - 1) / (4 * Math.PI * Math.PI),
  HELMERTCURVE: (t) => (t < 0.5 ? (2 * t ** 3) / 3 : t - 0.5 + (2 / 3) * (1 - t) ** 3),
};

const curvature = (r) => (r && Number.isFinite(r) ? 1 / r : 0);

/**
 * A horizontal segment, from its design parameters in metres and radians:
 * { x, y, dir, r0, r1, length, type }. Returns at(d) -> [x, y, heading] for 0 <= d <= length.
 */
export function horizontalSegment({ x, y, dir, r0, r1, length, type }) {
  const k0 = curvature(r0), k1 = curvature(r1), L = length;
  const kind = String(type ?? 'LINE').toUpperCase();
  if (kind === 'LINE' || (k0 === 0 && k1 === 0)) {
    const c = Math.cos(dir), s = Math.sin(dir);
    return { straight: true, at: (d) => [x + c * d, y + s * d, dir] };
  }
  if (kind === 'CIRCULARARC' || k0 === k1) {
    const k = kind === 'CIRCULARARC' ? k0 || k1 : k0;
    return {
      straight: false,
      at: (d) => [x + (Math.sin(dir + k * d) - Math.sin(dir)) / k, y - (Math.cos(dir + k * d) - Math.cos(dir)) / k, dir + k * d],
    };
  }
  const f = TURN[kind] ?? TURN.CLOTHOID;
  const heading = (d) => dir + k0 * d + (k1 - k0) * L * f(d / L);
  // positions by Simpson's rule on steps of at most 0.25 m, kept as we go: at(d) is asked in order
  const step = Math.min(0.25, L / 8) || L;
  let done = 0, px = x, py = y;
  const advance = (to) => {
    while (done < to - 1e-12) {
      const h = Math.min(step, to - done), a = heading(done), m = heading(done + h / 2), b = heading(done + h);
      px += (h / 6) * (Math.cos(a) + 4 * Math.cos(m) + Math.cos(b));
      py += (h / 6) * (Math.sin(a) + 4 * Math.sin(m) + Math.sin(b));
      done += h;
    }
  };
  return {
    straight: false,
    at: (d) => {
      if (d < done - 1e-9) { done = 0; px = x; py = y; }
      advance(d);
      return [px, py, heading(d)];
    },
  };
}

/** Height at distance along s, from vertical segments { start, length, height, g0, g1, type } (metres). */
export function heightAt(vertical, s) {
  if (!vertical.length) return 0;
  let seg = vertical[0];
  for (const v of vertical) if (s >= v.start - 1e-9) seg = v;
  const d = s - seg.start;   // before the first or past the last: carried on along its gradient
  if (d <= 0) return seg.height + seg.g0 * d;
  if (d >= seg.length) return segmentHeight(seg, seg.length) + seg.g1 * (d - seg.length);
  return segmentHeight(seg, d);
}

/** Height d metres into a vertical segment (0 <= d <= its length). */
function segmentHeight(seg, d) {
  const L = seg.length;
  const kind = String(seg.type ?? '').toUpperCase();
  if (!(L > 0) || seg.g0 === seg.g1 || kind === 'CONSTANTGRADIENT') return seg.height + seg.g0 * d;
  if (kind === 'CIRCULARARC') {
    const a0 = Math.atan(seg.g0), a1 = Math.atan(seg.g1);
    const R = L / (Math.sin(a1) - Math.sin(a0));
    const sa = Math.sin(a0) + d / R;
    if (Math.abs(sa) < 1) return seg.height + R * (Math.cos(a0) - Math.sqrt(1 - sa * sa));
  }
  return seg.height + seg.g0 * d + ((seg.g1 - seg.g0) * d * d) / (2 * L);
}

/** The axis's points are at most this far apart (metres) along anything curved: a longer chord is straight. */
export const AXIS_STEP = 2;

/**
 * The axis: points [x, y, z] in the alignment's own frame and their distances along, at every
 * segment end and every `step` metres along anything curved (in plan or in height).
 * horizontal: [{ ...design parameters, start (distance along) }] in order.
 */
export function alignmentAxis(horizontal, vertical, step = AXIS_STEP) {
  const points = [], along = [];
  const curvedV = (a, b) => vertical.some((v) => String(v.type).toUpperCase() !== 'CONSTANTGRADIENT' && v.g0 !== v.g1 &&
    v.start < b - 1e-9 && v.start + v.length > a + 1e-9);
  const vBreaks = vertical.flatMap((v) => [v.start, v.start + v.length]);
  for (const h of horizontal) {
    if (!(h.length > 0)) continue;
    const seg = horizontalSegment(h);
    const end = h.start + h.length;
    const cuts = [...new Set([h.start, end, ...vBreaks.filter((b) => b > h.start + 1e-6 && b < end - 1e-6)])].sort((a, b) => a - b);
    const ds = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i], b = cuts[i + 1];
      const n = seg.straight && !curvedV(a, b) ? 1 : Math.max(1, Math.ceil((b - a) / step));
      for (let j = 0; j < n; j++) ds.push(a + ((b - a) * j) / n);
    }
    ds.push(end);
    for (const s of ds) {
      if (along.length && Math.abs(s - along[along.length - 1]) < 1e-6) continue;   // a segment's start is the last one's end
      const [x, y] = seg.at(s - h.start);
      points.push([x, y, heightAt(vertical, s)]);
      along.push(s);
    }
  }
  return { points, along };
}

/** A station as written on drawings: 3+811.25 (kilometres + metres), -0+153.10 before zero. */
export function stationText(st, decimals = 2) {
  const neg = st < 0 ? '-' : '';
  const a = Math.abs(Number(st.toFixed(decimals)));
  const km = Math.floor(a / 1000 + 1e-9);
  const m = (a - km * 1000).toFixed(decimals).padStart(decimals ? 4 + decimals : 3, '0');
  return `${neg}${km}+${m}`;
}

/** Station marks every `interval` metres between the first and the last station (both ends marked too). */
export function stationMarks(start, length, interval) {
  const marks = [{ s: 0, station: start, end: true }];
  const first = Math.ceil((start + 1e-6) / interval) * interval + 0;   // never -0
  for (let st = first; st < start + length - 1e-6; st += interval) marks.push({ s: st - start, station: st, end: false });
  marks.push({ s: length, station: start + length, end: true });
  return marks;
}

/** A station interval that gives some ten to forty marks. */
export function autoInterval(length) {
  for (const i of [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000]) if (length / i <= 40) return i;
  return 10000;
}

/**
 * The point at distance s along a polyline (points [x, y, z] flat or as arrays, distances
 * `along`), and the direction of the line there (a unit vector).
 */
export function pointAlong(points, along, s) {
  const p = (i) => (Array.isArray(points[0]) ? points[i] : [points[3 * i], points[3 * i + 1], points[3 * i + 2]]);
  let i = 1;
  while (i < along.length - 1 && along[i] < s) i++;
  const a = p(i - 1), b = p(i);
  const span = along[i] - along[i - 1] || 1;
  const t = Math.min(1, Math.max(0, (s - along[i - 1]) / span));
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(...d) || 1;
  return { at: a.map((v, k) => v + d[k] * t), dir: d.map((v) => v / len) };
}
