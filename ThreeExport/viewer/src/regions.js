// The regions a tangle of line segments divides a plane into, and regions joined again by what
// they are: for a face cut by what stands against it (covered.js). Lines may cross, end on each
// other, lie on each other or come twice; loose ends divide nothing.
// Pure: testable in Node.
import { inRing, ringArea } from './sketch.js';

/** Points closer than this (metres) are one: two Files' numbers for one corner differ by less. */
const SAME = 2e-5;
/** A ring smaller than this (m²) is none. */
const NOTHING = 1e-7;

const cross2 = (ax, ay, bx, by) => ax * by - ay * bx;

/** A ring's sides: [[a, b], ...]. */
export const sides = (ring) => ring.map((a, i) => [a, ring[(i + 1) % ring.length]]);

/** A ring cut where at(point) goes through 0 (a number that grows evenly along a side): [what is below, what is above], a point right on it in both. */
export function parted(ring, at) {
  const below = [], above = [], h = ring.map(at);
  ring.forEach((p, i) => {
    const j = (i + 1) % ring.length;
    if (h[i] <= 0) below.push(p);
    if (h[i] >= 0) above.push(p);
    if ((h[i] < 0 && h[j] > 0) || (h[i] > 0 && h[j] < 0)) { const f = h[i] / (h[i] - h[j]), m = p.map((x, k) => x + f * (ring[j][k] - x)); below.push(m); above.push(m); }
  });
  return [below, above];
}

/** The outer edges of polygons side by side, all going round the same way: a side that two of them share, there and back, goes. */
export class OuterEdges {
  constructor() { this._open = new Map(); }
  /** A polygon's sides: [[x, y], ...], more numbers in a point left out. */
  add(ring) {
    const key = (q) => `${Math.round(q[0] * 1e5)},${Math.round(q[1] * 1e5)}`;
    for (const [p, q] of sides(ring)) {
      const a = key(p), b = key(q);
      if (a === b) continue;
      if (this._open.has(`${b}|${a}`)) this._open.delete(`${b}|${a}`); else this._open.set(`${a}|${b}`, [[p[0], p[1]], [q[0], q[1]]]);
    }
  }
  /** [[a, b], ...]. */
  get list() { return [...this._open.values()]; }
}

const CELL = 8 * SAME;
/** A number for a cell; two may have the same: what is in it is measured anyway. */
const cellOf = (i, j) => (Math.imul(i, 73856093) ^ Math.imul(j, 19349663));
/** Points within SAME of each other as one. */
class Points {
  constructor() { this.at = []; this.grid = new Map(); }
  id(q) {
    const i0 = Math.floor((q[0] - SAME) / CELL), i1 = Math.floor((q[0] + SAME) / CELL), j0 = Math.floor((q[1] - SAME) / CELL), j1 = Math.floor((q[1] + SAME) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      for (const k of this.grid.get(cellOf(i, j)) ?? NONE) if (Math.hypot(this.at[k][0] - q[0], this.at[k][1] - q[1]) <= SAME) return k;
    }
    const k = this.at.length, key = cellOf(Math.floor(q[0] / CELL), Math.floor(q[1] / CELL));
    this.at.push([q[0], q[1]]);
    if (this.grid.has(key)) this.grid.get(key).push(k); else this.grid.set(key, [k]);
    return k;
  }
}
const NONE = [];

/** A point well inside a ring with holes: in the widest gap between its sides on one of a few level lines; null when there is none. */
function inside(rings) {
  let y0 = Infinity, y1 = -Infinity, best = null, most = 0;
  for (const [, y] of rings[0]) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
  for (const f of [0.31, 0.53, 0.74, 0.12, 0.91]) {
    // (between the corners next below and above it: on the level of one it may be on a side)
    let y = y0 + f * (y1 - y0), low = y0, high = y1;
    for (const r of rings) for (const q of r) { if (q[1] <= y) { if (q[1] > low) low = q[1]; } else if (q[1] < high) high = q[1]; }
    y = low + 0.47 * (high - low);
    const xs = [];
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const a = r[i], b = r[j];
      if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((a, b) => a - b);
    // not the very middle: that may lie on a line of what the point is tried against
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > most) { most = xs[i + 1] - xs[i]; best = [xs[i] + 0.47 * most, y]; }
  }
  return best;
}

/**
 * Without the corners that turn nothing: each side goes on while every corner passed lies on it. (Not
 * corner by corner: round a finely drawn circle none turns enough by itself, and all would go.)
 */
function straight(ring) {
  const n = ring.length;
  let first = 0;   // the leftmost: a corner for sure
  ring.forEach((q, i) => { if (q[0] < ring[first][0] || (q[0] === ring[first][0] && q[1] < ring[first][1])) first = i; });
  const at = (i) => ring[(first + i) % n], out = [at(0)];
  for (let from = 0, i = 1; i < n; i++) {
    const a = at(from), c = at(i + 1), dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy);
    let on = l > 0;
    for (let k = from + 1; k <= i && on; k++) {
      const q = at(k), along = (q[0] - a[0]) * dx + (q[1] - a[1]) * dy;
      on = Math.abs(cross2(dx, dy, q[0] - a[0], q[1] - a[1])) / l <= SAME / 2 && along >= 0 && along <= l * l;
    }
    if (!on) { out.push(at(i)); from = i; }
  }
  return out.length >= 3 ? out : ring;
}

export class Regions {
  /** segments: [[[x, y], [x, y]], ...]. list: [{ ring (anticlockwise), holes: [ring clockwise, ...], area, mid: a point in it }]. */
  constructor(segments) {
    const points = new Points(), segs = [], seen = new Set();
    for (const [a, b] of segments) {
      const i = points.id(a), j = points.id(b), key = i < j ? `${i},${j}` : `${j},${i}`;
      if (i === j || seen.has(key)) continue;
      seen.add(key);
      const A = points.at[i], B = points.at[j];
      segs.push({ i, j, x0: Math.min(A[0], B[0]), x1: Math.max(A[0], B[0]), y0: Math.min(A[1], B[1]), y1: Math.max(A[1], B[1]), cuts: [[0, i], [1, j]] });
    }
    // each cut where another crosses it or ends on it; from left to right, so only those side by side meet
    segs.sort((a, b) => a.x0 - b.x0);
    let near = [];
    for (const s of segs) {
      near = near.filter((r) => r.x1 >= s.x0 - SAME);
      for (const r of near) if (r.y0 <= s.y1 + SAME && s.y0 <= r.y1 + SAME) this._meet(points, r, s);
      near.push(s);
    }
    this._P = points.at;
    const around = new Map();
    const link = (a, b) => { if (around.has(a)) around.get(a).add(b); else around.set(a, new Set([b])); };
    for (const s of segs) {
      s.cuts.sort((x, y) => x[0] - y[0]);
      for (let k = 0; k + 1 < s.cuts.length; k++) {
        const a = s.cuts[k][1], b = s.cuts[k + 1][1];
        if (a !== b) { link(a, b); link(b, a); }
      }
    }
    // loose ends go
    const loose = [...around.keys()].filter((v) => around.get(v).size <= 1);
    while (loose.length) {
      const v = loose.pop();
      for (const w of around.get(v) ?? []) {
        around.get(w).delete(v);
        if (around.get(w).size === 1) loose.push(w);
      }
      around.delete(v);
    }
    const P = this._P;
    /** Each point's neighbours, anticlockwise about it. */
    this._around = new Map([...around].filter(([, ws]) => ws.size).map(([v, ws]) =>
      [v, [...ws].sort((x, y) => Math.atan2(P[x][1] - P[v][1], P[x][0] - P[v][0]) - Math.atan2(P[y][1] - P[v][1], P[y][0] - P[v][0]))]));
    this._n = P.length;
    this._left = new Map();   // a side from point a to b (a * n + b) -> the region on its left (-1: none)
    this._trace();
  }

  _meet(points, r, s) {
    const P = points.at, a = P[r.i], b = P[r.j], c = P[s.i], d = P[s.j];
    const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1], lr = Math.hypot(rx, ry), ls = Math.hypot(sx, sy);
    const on = (q, id, o, x, y, l, cuts) => {
      const f = ((q[0] - o[0]) * x + (q[1] - o[1]) * y) / (l * l);
      if (f > 0 && f < 1 && Math.abs(cross2(x, y, q[0] - o[0], q[1] - o[1])) / l <= SAME) { cuts.push([f, id]); return true; }
      return false;
    };
    const touch = [on(c, s.i, a, rx, ry, lr, r.cuts), on(d, s.j, a, rx, ry, lr, r.cuts), on(a, r.i, c, sx, sy, ls, s.cuts), on(b, r.j, c, sx, sy, ls, s.cuts)].some(Boolean);
    if (touch) return;
    const den = cross2(rx, ry, sx, sy);
    if (Math.abs(den) <= 1e-12 * lr * ls) return;
    const wx = c[0] - a[0], wy = c[1] - a[1], t = cross2(wx, wy, sx, sy) / den, f = cross2(wx, wy, rx, ry) / den;
    if (!(t > 0 && t < 1 && f > 0 && f < 1)) return;
    const id = points.id([a[0] + t * rx, a[1] + t * ry]);
    r.cuts.push([t, id]);
    s.cuts.push([f, id]);
  }

  /** The next side after a -> b with the same region on the left; wants(b, c): the sides to go along (the others are passed over). */
  _next(a, b, wants) {
    const list = this._around.get(b), n = list.length, k = list.indexOf(a);
    for (let m = 1; m <= n; m++) { const c = list[(k - m + n) % n]; if (wants(b, c)) return c; }
    return a;
  }

  /** The rings along the sides wanted, from any of sides ([[a, b], ...]): [[point ids], ...], what is wanted on their left. */
  _rings(sides_, wants) {
    const used = new Set(), out = [], n = this._n;
    for (const [v, w] of sides_) {
      if (used.has(v * n + w) || !wants(v, w)) continue;
      const ids = [];
      let a = v, b = w;
      while (!used.has(a * n + b)) {
        used.add(a * n + b);
        ids.push(a);
        [a, b] = [b, this._next(a, b, wants)];
      }
      out.push(ids);
    }
    return out;
  }

  _trace() {
    const P = this._P, up = new Map();
    const find = (i) => { while (up.has(i)) i = up.get(i); return i; };
    for (const [v, ws] of this._around) for (const w of ws) { const x = find(v), y = find(w); if (x !== y) up.set(y, x); }
    const every = [...this._around].flatMap(([v, ws]) => ws.map((w) => [v, w]));
    const rings = this._rings(every, () => true).map((ids) => { const ring = ids.map((i) => P[i]); return { ids, ring, area: ringArea(ring), group: find(ids[0]) }; });
    const inner = rings.filter((r) => r.area > 0), outer = rings.filter((r) => r.area <= 0);
    this.list = inner.map((r) => ({ ring: r.ring, holes: [], area: r.area, mid: null }));
    this._sides = inner.map(() => []);   // of each region, itself on their left: [[a, b], ...]
    const mark = (r, i) => r.ids.forEach((a, k) => {
      const b = r.ids[(k + 1) % r.ids.length];
      this._left.set(a * this._n + b, i);
      if (i >= 0) this._sides[i].push([a, b]);
    });
    inner.forEach(mark);
    // what lies apart inside a region is a hole in it
    for (const h of outer) {
      let home = -1;
      inner.forEach((r, i) => { if (r.group !== h.group && (home < 0 || r.area < inner[home].area) && inRing(h.ring[0], r.ring)) home = i; });
      mark(h, home);
      if (home >= 0) { this.list[home].holes.push(h.ring); this.list[home].area += h.area; }
    }
    for (const r of this.list) {
      r.mid = inside([r.ring, ...r.holes]) ?? r.ring[0];
      r.width = (2 * r.area) / [r.ring, ...r.holes].flatMap(sides).reduce((t, [a, b]) => t + Math.hypot(a[0] - b[0], a[1] - b[1]), 0);
    }
  }

  /**
   * The regions chosen (choose(region, i)), those side by side joined: [{ outline (anticlockwise),
   * holes (clockwise), area, regions: which they are }]. Two that touch at a corner only stay two.
   */
  join(choose) {
    const mine = this.list.map((r, i) => !!choose(r, i)), chosen = mine.flatMap((m, i) => (m ? [i] : [])), P = this._P;
    const up = new Map(chosen.map((i) => [i, i]));
    const find = (i) => { while (up.get(i) !== i) { up.set(i, up.get(up.get(i))); i = up.get(i); } return i; };
    const left = (a, b) => this._left.get(a * this._n + b) ?? -1, has = (i) => i >= 0 && mine[i];
    const border = [];
    for (const i of chosen) for (const s of this._sides[i]) {
      const j = left(s[1], s[0]);
      if (!has(j)) border.push(s); else { const x = find(i), y = find(j); if (x !== y) up.set(y, x); }
    }
    const out = new Map();
    chosen.forEach((i) => {
      const x = out.get(find(i)) ?? { outline: null, holes: [], area: 0, regions: [] };
      x.area += this.list[i].area;
      x.regions.push(i);
      out.set(find(i), x);
    });
    for (const ids of this._rings(border, (a, b) => has(left(a, b)) && !has(left(b, a)))) {
      const x = out.get(find(left(ids[0], ids[1]))), ring = straight(ids.map((i) => P[i]));
      const size = ringArea(ring);
      if (Math.abs(size) < NOTHING) continue;   // two lines nearly on each other
      if (size < 0) x.holes.push(ring); else if (!x.outline || size > ringArea(x.outline)) x.outline = ring;
    }
    return [...out.values()].filter((x) => x.outline);
  }

  /** How long the sides are that regions in a (a Set of which) share with regions in b, metres. */
  shared(a, b) {
    let sum = 0;
    for (const i of a) for (const [v, w] of this._sides[i]) {
      if (b.has(this._left.get(w * this._n + v))) sum += Math.hypot(this._P[v][0] - this._P[w][0], this._P[v][1] - this._P[w][1]);
    }
    return sum;
  }
}
