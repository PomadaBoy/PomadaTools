// A gentle face: a top or an underside that is only slightly curved, a bridge deck, a road, a ramp
// (CONTEXT.md: Area). It is laid straight down (or up) onto a level plane, so all that cuts a flat
// face (lines, shapes, Elements, Zones) cuts it as it cuts any; what it is besides that, how high it
// is over that plane at each point and how big its pieces really are, is here.
// Pure: testable in Node.
import { inRing, normalOf, pieceArea, to2, to3, triangles } from './sketch.js';
import { parted } from './regions.js';

/** What is drawn or measured on a gentle face follows it within this (metres). */
const NEAR = 2e-4;
/** A point this near beside a triangle is on it (metres). */
const HAIR = 1e-6;
const HALVES = 14;   // times a side is halved at most to follow the face

const cross2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
/** What of a convex ring is in a triangle (anticlockwise, both). */
function clipped(ring, tri) {
  for (let k = 0; k < 3 && ring.length >= 3; k++) { const a = tri[k], b = tri[(k + 1) % 3]; [, ring] = parted(ring, (p) => cross2(a, b, p)); }
  return ring;
}
const sizeOf = (ring) => { let a = 0; for (let i = 1; i + 1 < ring.length; i++) a += cross2(ring[0], ring[i], ring[i + 1]) / 2; return a; };

export class Gentle {
  /** s, ids: the solid (split.js) and which of its triangles the face is; plane: the level plane it is laid on (sketch.js). */
  constructor(s, ids, plane) {
    Object.assign(this, { s, ids, plane });
    const n = normalOf(plane), at = (v) => { const p = [s.p[3 * v], s.p[3 * v + 1], s.p[3 * v + 2]]; return [...to2(plane, p), p.reduce((t, x, i) => t + (x - plane.origin[i]) * n[i], 0)]; };
    /** Its triangles laid on the plane: { at: corners [x, y, how high], f: which, more: how much bigger it is than there }. */
    this.tris = [];
    let flat = 0, real = 0;
    for (const f of ids) {
      const T = [0, 1, 2].map((k) => at(s.t[3 * f + k])), size = sizeOf(T), [a, b, c] = T;
      if (!(size > 1e-12)) continue;
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], whole = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
      this.tris.push({ at: T, f, more: whole / size });
      flat += size;
      real += whole;
    }
    this.area = real;
    /** How much bigger it is than laid flat, on the whole; and in each of its openings (setGaps), where it is not. */
    this.more = flat > 0 ? real / flat : 1;
    this.gaps = [];
    this.low = Infinity;
    this.high = -Infinity;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const { at: T } of this.tris) for (const [x, y, h] of T) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); this.low = Math.min(this.low, h); this.high = Math.max(this.high, h); }
    // its triangles by where they are
    const m = Math.max(1, Math.min(120, Math.ceil(Math.sqrt(this.tris.length))));
    this._grid = { x0, y0, x1, y1, m, w: Math.max((x1 - x0) / m, 1e-9), h: Math.max((y1 - y0) / m, 1e-9), cells: Array.from({ length: m * m }, () => []) };
    this.tris.forEach((t, i) => this._each(this._boxOf(t.at), (list) => list.push(i)));
  }

  _boxOf(ring) { let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]; for (const [x, y] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return [x0, y0, x1, y1]; }
  /** The cells a box is in. */
  _each([x0, y0, x1, y1], what) {
    const g = this._grid, cell = (v, o, w) => Math.max(0, Math.min(g.m - 1, Math.floor((v - o) / w)));
    if (x0 > g.x1 + HAIR || y0 > g.y1 + HAIR || x1 < g.x0 - HAIR || y1 < g.y0 - HAIR) return;
    for (let i = cell(x0 - HAIR, g.x0, g.w); i <= cell(x1 + HAIR, g.x0, g.w); i++) for (let j = cell(y0 - HAIR, g.y0, g.h); j <= cell(y1 + HAIR, g.y0, g.h); j++) what(g.cells[i * g.m + j]);
  }
  /** Its triangles that a box may touch. */
  _near(box) {
    const its = new Set();
    this._each(box, (list) => { for (const i of list) its.add(i); });
    return [...its].map((i) => this.tris[i]);
  }

  /** The triangle of it that q ([x, y]) is on, or undefined. */
  under(q) { return this._near([q[0], q[1], q[0], q[1]]).find(({ at: [a, b, c] }) => [[a, b], [b, c], [c, a]].every(([u, v]) => cross2(u, v, q) >= -HAIR * Math.hypot(v[0] - u[0], v[1] - u[1]))); }
  /** Whether any two of its triangles lie over each other (a ramp that winds round): then it can't be laid on a plane. */
  isDouble() {
    return this.tris.some((t) => { const [a, b, c] = t.at, q = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3]; return this._near([...q, ...q]).some((o) => o !== t && o.at.every((u, k) => cross2(u, o.at[(k + 1) % 3], q) > 1e-4 * Math.sqrt(sizeOf(o.at)) * Math.hypot(o.at[(k + 1) % 3][0] - u[0], o.at[(k + 1) % 3][1] - u[1]))); });
  }

  /** How high it is over its plane at q ([x, y]), metres; in an opening, or past its edge, as high as its nearest edge. */
  rise(q) {
    const t = this.under(q);
    if (t) { const [a, b, c] = t.at, size = cross2(a, b, c), u = cross2(q, b, c) / size, v = cross2(q, c, a) / size; return u * a[2] + v * b[2] + (1 - u - v) * c[2]; }
    let best = 0, near = Infinity;
    for (const [a, b] of this._rim) {
      const x = b[0] - a[0], y = b[1] - a[1], l = x * x + y * y, f = l > 0 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * x + (q[1] - a[1]) * y) / l)) : 0, d = Math.hypot(q[0] - a[0] - f * x, q[1] - a[1] - f * y);
      if (d < near) { near = d; best = a[2] + f * (b[2] - a[2]); }
    }
    return best;
  }
  /** The sides that only one of its triangles has: [[[x, y, how high], ...], ...]. */
  get _rim() {
    const open = new Map(), key = (q) => `${Math.round(q[0] * 1e4)},${Math.round(q[1] * 1e4)}`;
    for (const { at: T } of this.tris) T.forEach((a, k) => { const b = T[(k + 1) % 3], [i, j] = [key(a), key(b)]; if (open.has(`${j}|${i}`)) open.delete(`${j}|${i}`); else open.set(`${i}|${j}`, [a, b]); });
    const value = [...open.values()];
    Object.defineProperty(this, '_rim', { value });
    return value;
  }
  /** Its openings (rings on the plane): each is as big as its edge goes round on the face (as one of a curved face is: faces.js curvedFace). */
  setGaps(rings) {
    this.gaps = rings.map((ring) => {
      const p = ring.map((q) => [...q, this.rise(q)]), v = [0, 0, 0], sub = (a) => a.map((x, i) => x - p[0][i]);
      for (let i = 1; i + 1 < p.length; i++) { const [a, b] = [sub(p[i]), sub(p[i + 1])]; v[0] += a[1] * b[2] - a[2] * b[1]; v[1] += a[2] * b[0] - a[0] * b[2]; v[2] += a[0] * b[1] - a[1] * b[0]; }
      return { ring, more: Math.hypot(...v) / Math.max(Math.abs(v[2]), 1e-12) };
    });
  }
  /** How big what is in a ring with holes really is, m²: on the face as it slopes there, in its openings as those do, beside it as it does on the whole. */
  measure(outline, holes = []) {
    const { all, tris } = triangles(outline, holes), part = pieceArea(outline, holes);
    let real = 0, laid = 0;
    for (const t of tris) {
      const ring = turned(t.map((i) => all[i]));
      let off = sizeOf(ring);
      laid += off;
      for (const x of this._near(this._boxOf(ring))) { const a = sizeOf(clipped(ring, x.at)); if (a > 0) { off -= a; real += a * x.more; } }
      if (Math.abs(off) < 1e-12) continue;
      const mid = [0, 1].map((k) => (ring[0][k] + ring[1][k] + ring[2][k]) / 3);
      real += off * (this.under(mid) ? this.more : this.gaps.find((g) => inRing(mid, g.ring))?.more ?? this.more);
    }
    return real + (part - laid) * this.more;
  }

  /** Whether the face leaves the straight line between two points of it ([x, y, how high]) by more than most (metres). */
  _leaves(a, b, rise = (q) => this.rise(q), most = NEAR) { return [0.25, 0.5, 0.75].some((f) => Math.abs(rise([a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])]) - a[2] - f * (b[2] - a[2])) > most); }

  /** Sides ([[a, b], ...]) as they run over the face, in space, in as many stretches as that takes. plane: the same one, maybe about another middle; most: how far beside the face they may be (metres). */
  border(edges, plane = this.plane, most = NEAR) {
    const out = [], n = normalOf(plane), up = (q) => to3(plane, q).map((x, i) => x + q[2] * n[i]);
    const go = (a, b, k) => {
      if (k >= HALVES || !this._leaves(a, b, undefined, most)) { out.push([up(a), up(b)]); return; }
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], h = [...m, this.rise(m)];
      go(a, h, k + 1);
      go(h, b, k + 1);
    };
    for (const [a, b] of edges) go([a[0], a[1], this.rise(a)], [b[0], b[1], this.rise(b)], 0);
    return out;
  }

  /** A piece of it (sketch.js triangles: all, tris) as triangles right on it: [{ at: three points in space, f: the triangle of the solid each is on }]. plane: as border's. */
  sheet({ all, tris }, plane = this.plane) {
    const n = normalOf(plane), out = [];
    for (const t of tris) {
      const ring = turned(t.map((i) => all[i]));
      for (const { at: T, f } of this._near(this._boxOf(ring))) {
        const its = clipped(ring, T);
        if (!(sizeOf(its) > 1e-9)) continue;
        const [a, b, c] = T, size = cross2(a, b, c), up = its.map((q) => { const u = cross2(q, b, c) / size, v = cross2(q, c, a) / size, h = u * a[2] + v * b[2] + (1 - u - v) * c[2]; return to3(plane, q).map((x, i) => x + h * n[i]); });
        for (let i = 1; i + 1 < up.length; i++) out.push({ at: [up[0], up[i], up[i + 1]], f });
      }
    }
    return out;
  }

  /**
   * Triangles in front of its plane (nine numbers each: x, y, how far, three times) as they are in front of the face itself: cut finer where they go
   * along with it, so that they do within NEAR; those farther from it than most, or beside it, stay as big as they are. side: -1 seen from its back.
   */
  over(list, most, side = 1) {
    const out = [], key = (a, b) => (a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? [a, b] : [b, a]), kept = new Map(), { x0, y0, x1, y1 } = this._grid;
    const rise = (q) => { const k = `${q[0]},${q[1]}`; if (!kept.has(k)) kept.set(k, side * this.rise(q)); return kept.get(k); };
    const mid = (p, q) => { const [a, b] = key(p, q); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]; };
    /** Whether a side is to be halved: by its two ends alone, so the triangle on its other side is too. */
    const isHalved = (p, q, k) => {
      const [a, b] = key(p, q), long = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (k >= HALVES || long < 0.01 || Math.max(a[0], b[0]) < x0 || Math.min(a[0], b[0]) > x1 || Math.max(a[1], b[1]) < y0 || Math.min(a[1], b[1]) > y1) return false;
      const [ha, hb] = [rise(a), rise(b)];
      if (Math.min(a[2] - ha, b[2] - hb) > most + (this.high - this.low) || Math.max(a[2] - ha, b[2] - hb) < -most - (this.high - this.low)) return false;
      return this._leaves([a[0], a[1], ha], [b[0], b[1], hb], rise);
    };
    const go = (a, b, c, k) => {
      const [x, y, z] = [isHalved(a, b, k), isHalved(b, c, k), isHalved(c, a, k)];
      if (!x && !y && !z) { for (const q of [a, b, c]) out.push(q[0], q[1], q[2] - rise(q)); return; }
      const [p, q, r] = [x && mid(a, b), y && mid(b, c), z && mid(c, a)];
      if (x && y && z) { go(a, p, r, k + 1); go(p, b, q, k + 1); go(r, q, c, k + 1); go(p, q, r, k + 1); return; }
      if (!x) { if (y && z) { go(a, b, q, k + 1); go(a, q, r, k + 1); go(r, q, c, k + 1); } else if (y) { go(a, b, q, k + 1); go(a, q, c, k + 1); } else { go(a, b, r, k + 1); go(r, b, c, k + 1); } return; }
      if (y) { go(p, b, q, k + 1); go(a, p, q, k + 1); go(a, q, c, k + 1); } else if (z) { go(a, p, r, k + 1); go(p, b, c, k + 1); go(p, c, r, k + 1); } else { go(a, p, c, k + 1); go(p, b, c, k + 1); }
    };
    for (let i = 0; i < list.length; i += 9) go([list[i], list[i + 1], list[i + 2]], [list[i + 3], list[i + 4], list[i + 5]], [list[i + 6], list[i + 7], list[i + 8]], 0);
    return out;
  }
}
const turned = (ring) => (sizeOf(ring) < 0 ? [...ring].reverse() : ring);

/** A flat face (sketch.js faceOf's, or a part of one) with all of the parts there: how big a ring with holes on its plane really is, m². */
export const sizeOn = (flat, outline, holes = []) => (flat.gentle ? flat.gentle.measure(outline, holes) : pieceArea(outline, holes));
/** A point of its plane where the face is, in space. */
export function pointOn(flat, q) { const p = to3(flat.plane, q); if (!flat.gentle) return p; const n = normalOf(flat.plane), h = flat.gentle.rise(q); return p.map((x, i) => x + h * n[i]); }
/** Sides on its plane as they run on the face, in space. */
export const borderOn = (flat, edges, most = NEAR) => (flat.gentle ? flat.gentle.border(edges, flat.plane, most) : edges.map(([a, b]) => [to3(flat.plane, a), to3(flat.plane, b)]));
/** Regions (regions.js) of its plane as big as they are on it. */
export const sizedOn = (flat, all) => { if (flat.gentle) for (const r of all.list) { r.laid = r.area; r.area = flat.gentle.measure(r.ring, r.holes); } return all; };
/** How big a ring laid on its plane is there, in the numbers sizedOn's regions have as laid. */
export const laidArea = (r) => r.laid ?? r.area;
/** Triangles on its plane (sketch.js triangles: all, tris) on the face itself: their points in space, three for each. */
export const sheetOn = (flat, mesh) => (flat.gentle ? flat.gentle.sheet(mesh, flat.plane).flatMap((x) => x.at) : mesh.tris.flat().map((k) => to3(flat.plane, mesh.all[k])));
/** Where a ray (o, d: about the same middle) meets the face, or what goes on level past its edge: how far along it, or null. */
export function rayOn(flat, o, d) {
  const { plane, gentle } = flat, n = normalOf(plane), den = d.reduce((t, x, i) => t + x * n[i], 0), t0 = plane.origin.reduce((t, x, i) => t + (x - o[i]) * n[i], 0) / den;
  if (Math.abs(den) < 1e-9) return null;
  if (!gentle) return t0 < 0 ? null : t0;
  // (between where it is as high as the highest of the face and as the lowest: halved)
  let [a, b] = [gentle.low, gentle.high].map((h) => t0 + h / den).sort((x, y) => x - y);
  if (b < 0) return null;
  a = Math.max(0, a);
  const off = (t) => offOn(flat, o.map((x, i) => x + t * d[i])), s = Math.sign(off(a)) || 1;
  for (let k = 0; k < 40 && b - a > 1e-7; k++) { const m = (a + b) / 2; if (s * off(m) > 0) a = m; else b = m; }
  return (a + b) / 2;
}
/** How far a point in space (about the same middle) is in front of the face, metres. */
export const offOn = (flat, p) => { const { origin } = flat.plane, n = normalOf(flat.plane); return p.reduce((t, x, i) => t + (x - origin[i]) * n[i], 0) - (flat.gentle ? flat.gentle.rise(to2(flat.plane, p)) : 0); };
