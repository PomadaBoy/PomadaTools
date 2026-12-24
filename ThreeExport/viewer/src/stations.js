// The split along an alignment axis (CONTEXT.md: Zone; zones.js kind 'stations'): Zones between
// stations of an IFC 4.3 alignment, cut by vertical planes square to the axis in plan, so that
// on a curve each one is a curved band.
//
// An axis here is in plan, in Scene coordinates (x, z; metres): { path: [[x, z, heading], ...],
// stations: [...] }, heading the way it runs there (radians from +x towards +z; a growing heading
// turns right seen from above). Files keep only the axis's points (axes.js), so the headings
// come from them: along a chord longer than AXIS_STEP (and a centimetre) it is the chord's way (a straight,
// alignment.js), elsewhere the tangent of the circle through the point and its neighbours, exact
// on a circular arc. Between two points the heading turns evenly.
//
// A Zone keeps its own stretch of the axis, from where it starts to where it ends: { path,
// width: [left, right] }, a band reaching that far each side of it. The first and the last Zone
// of a split are open: they start and end past the Elements it divides (and past the axis's
// ends, straight on, when the Elements are). Pure: testable in Node.
import { stationText, AXIS_STEP } from './ifc/alignment.js';
import { typedSeveral, whyNot, readMetres } from './units.js';

/** How far (metres) the Zones reach past the Elements they divide: along the axis at the open ends, and each side. */
export const MARGIN = 1;
/** Bands are kept this much narrower than where their sides would cross on a curve. */
const SAFE = 0.9;

const TAU = 2 * Math.PI;
const wrap = (a) => a - TAU * Math.round(a / TAU);
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const atan = (v) => Math.atan2(v[1], v[0]);

/** The tangent's heading at P (one of A, B, C) of the circle through A, B, C, going from A to C; the line A C when they are in line. */
function circleTangent(A, B, C, P) {
  const bx = B[0] - A[0], bz = B[1] - A[1], cx = C[0] - A[0], cz = C[1] - A[1];
  const b2 = bx * bx + bz * bz, c2 = cx * cx + cz * cz;
  const D = 2 * (bx * cz - bz * cx);
  if (Math.abs(D) <= 1e-12 * (b2 + c2)) return atan([cx, cz]);
  const ox = (cz * b2 - bz * c2) / D, oz = (bx * c2 - cx * b2) / D;   // the centre, from A
  const rx = P[0] - A[0] - ox, rz = P[1] - A[1] - oz;
  return rx * cz - rz * cx > 0 ? atan([-rz, rx]) : atan([rz, -rx]);
}

/**
 * An axis in plan from its points [[x, z], ...] (Scene coordinates) and their stations, with
 * the heading at each point. step: the longest chord along anything curved.
 */
export function axisPlan(points, stations, step = AXIS_STEP) {
  const n = points.length;
  const chord = (i) => [points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]];
  const straight = (i) => i >= 0 && i < n - 1 && Math.hypot(...chord(i)) > step + 0.01;   // files round points to 0.1 mm
  const path = points.map((p, i) => {
    const before = straight(i - 1), after = straight(i);
    let h;
    if (before && after) { const a = atan(chord(i - 1)); h = a + wrap(atan(chord(i)) - a) / 2; }   // a kink
    else if (before) h = atan(chord(i - 1));
    else if (after) h = atan(chord(i));
    else if (n < 3) h = atan(chord(0));
    else {
      const k = Math.min(Math.max(i, 1), n - 2);
      h = circleTangent(points[k - 1], points[k], points[k + 1], p);
    }
    return [p[0], p[1], h];
  });
  return { path, stations: [...stations] };
}

/** The point [x, z, heading] at station s; before the start or past the end, straight on. */
export function pointAt({ path, stations }, s) {
  const n = path.length;
  const out = (p, d) => [p[0] + d * Math.cos(p[2]), p[1] + d * Math.sin(p[2]), p[2]];
  if (s <= stations[0]) return out(path[0], s - stations[0]);
  if (s >= stations[n - 1]) return out(path[n - 1], s - stations[n - 1]);
  let i = 1;
  while (stations[i] < s) i++;
  const a = path[i - 1], b = path[i];
  const t = (s - stations[i - 1]) / (stations[i] - stations[i - 1] || 1);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + wrap(b[2] - a[2]) * t];
}

/**
 * A point's station and offset (metres, left of the axis positive) from the nearest point of the
 * axis in plan; before the start or past the end, along its first or last chord carried on.
 */
export function stationOf({ path, stations }, q) {
  const n = path.length;
  let best = null;
  for (let i = 0; i < n - 1; i++) {
    const a = path[i], b = path[i + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
    if (!(l2 > 0)) continue;
    let t = ((q[0] - a[0]) * dx + (q[1] - a[1]) * dz) / l2;
    if (i > 0) t = Math.max(t, 0);
    if (i < n - 2) t = Math.min(t, 1);
    const ex = q[0] - a[0] - dx * t, ez = q[1] - a[1] - dz * t;
    const d2 = ex * ex + ez * ez;
    if (best && d2 >= best.d2) continue;
    best = { d2, station: stations[i] + t * (stations[i + 1] - stations[i]), offset: (ex * dz - ez * dx) / Math.sqrt(l2) };
  }
  return best ? { station: best.station, offset: best.offset } : null;
}

/**
 * Where boxes ({ min, max }, Scene coordinates) lie along an axis: { from, to } their first and
 * last station, { left, right } how far they reach each side of it (0 when not at all); null
 * for none.
 */
export function extentOf(axis, boxes) {
  let out = null;
  for (const { min, max } of boxes) {
    for (const q of [[min[0], min[2]], [max[0], min[2]], [min[0], max[2]], [max[0], max[2]]]) {
      const r = stationOf(axis, q);
      if (!r) continue;
      out ??= { from: Infinity, to: -Infinity, left: 0, right: 0 };
      out.from = Math.min(out.from, r.station);
      out.to = Math.max(out.to, r.station);
      out.left = Math.max(out.left, r.offset);
      out.right = Math.max(out.right, -r.offset);
    }
  }
  return out;
}

/** The axis from station a to b: its points between them, and the points at a and b. */
function stretch(axis, a, b) {
  const inside = axis.path.filter((_, i) => axis.stations[i] > a + 1e-6 && axis.stations[i] < b - 1e-6);
  return [pointAt(axis, a), ...inside.map((p) => [...p]), pointAt(axis, b)];
}

/** How wide a band along a path can be each side, [left, right], before its sides would cross on a curve. */
export function widthLimits(path) {
  let left = Infinity, right = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), turn = wrap(b[2] - a[2]);
    if (turn > 1e-12) right = Math.min(right, l / turn);
    else if (turn < -1e-12) left = Math.min(left, l / -turn);
  }
  return [left, right];
}

/**
 * A station Zone's outline in plan, [[x, z], ...]: its stretch of the axis, as wide as it reaches
 * each side; forward along the left side and back along the right, which is anticlockwise in (x, z).
 */
export function bandOutline({ path, width }) {
  const [wl, wr] = width;
  const left = path.map(([x, z, h]) => [x + wl * Math.sin(h), z - wl * Math.cos(h)]);
  const right = path.map(([x, z, h]) => [x - wr * Math.sin(h), z + wr * Math.cos(h)]);
  return [...left, ...right.reverse()];
}

/** A station as it is written everywhere, up to 3 decimals: 1+260, 1+287.5. */
export function stationName(s) {
  if (Math.abs(s - Math.round(s)) < 5e-4) return stationText(Math.round(s), 0);
  return stationText(s, 3).replace(/0+$/, '');
}

/** One station typed, "1+287.5" or metres: { si } or { error } (units.js). */
function oneStation(text) {
  const m = /^(-?)(\d+)\+(\d+(?:[.,]\d*)?)$/.exec(text);
  if (m) return { si: (m[1] ? -1 : 1) * (Number(m[2]) * 1000 + readMetres(m[3])) };
  const si = readMetres(text);
  return si == null ? { error: /\d\+/.test(text) ? '' : whyNot('metres', text) } : { si };   // ("1+260 m" is no length)
}
const typedStations = (text) => typedSeveral(text, oneStation);
/** Stations typed: "1+260; 1+287.5", "1260 1287,5" or "1.26 km" -> [1260, 1287.5]; null when one is refused ("1 500": one or two) or is no station. */
export const stationsOf = (text) => typedStations(text).list ?? null;
/** Why they are refused, and how to write them; '' when one is no station at all, or they are right. */
export const whyNotStations = (text) => typedStations(text).error ?? '';

/**
 * Zones along an axis ({ name, path, stations }: axisPlan's, with the axis's name) for Elements
 * lying along it as `extent` says (extentOf; null: the axis's length, nothing to either side):
 * cut at round stations every `every` metres between the Elements' first and last station, or
 * at the stations `at` (on the axis). Returns the Zones in order, as zones.js adds them:
 * { kind: 'stations', name, axis, from, to (null at an open end), path, width }. Throws an
 * Error saying what is wrong.
 */
export function splitStations(axis, extent, { every = null, at = null } = {}) {
  const first = axis.stations[0], last = axis.stations.at(-1);
  const ext = extent ?? { from: first, to: last, left: 0, right: 0 };
  let cuts;
  if (at) {
    cuts = [...new Set(at.filter(finite))].sort((p, q) => p - q);
    const off = cuts.find((s) => s < first - 1e-6 || s > last + 1e-6);
    if (off != null) throw new Error(`${stationName(off)} is not on ${axis.name}: it runs from ${stationName(first)} to ${stationName(last)}`);
    if (!cuts.length) throw new Error('Type the stations to cut at');
  } else {
    if (!(every > 0)) throw new Error('Cut every how many metres?');
    const lo = Math.max(ext.from, first), hi = Math.min(ext.to, last);
    cuts = [];
    for (let k = Math.ceil((lo + 1e-6) / every); k * every < hi - 1e-6 && cuts.length <= 1000; k++) cuts.push(Number((k * every).toFixed(6)) + 0);
    if (!cuts.length) throw new Error(`No station every ${every} m between ${stationName(lo)} and ${stationName(hi)}: cut more often`);
  }
  const lo = Math.min(ext.from, cuts[0]) - MARGIN, hi = Math.max(ext.to, cuts.at(-1)) + MARGIN;
  const [capL, capR] = widthLimits(stretch(axis, lo, hi));
  const width = [Math.min(ext.left + MARGIN, SAFE * capL), Math.min(ext.right + MARGIN, SAFE * capR)];
  const ends = [null, ...cuts, null];
  return ends.slice(0, -1).map((from, i) => {
    const to = ends[i + 1];
    const name = from == null ? `Before ${stationName(to)}` : to == null ? `After ${stationName(from)}` : `${stationName(from)} – ${stationName(to)}`;
    return { kind: 'stations', name, axis: axis.name, from, to, path: stretch(axis, from ?? lo, to ?? hi), width: [...width] };
  });
}
