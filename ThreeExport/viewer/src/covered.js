// What stands against an Area's flat face, and the face cut by it (CONTEXT.md: Area): a wall's
// part in one room, a slab's soffit between the beams. What of the face another Element covers is
// no part of it; what is left falls into parts, each a face of its own as faces.js wholeFace has
// one, so it is measured, drawn and cut by lines (facecut.js) like any.
//
// A cover says what it covers: { lines: [[[x, y], [x, y]], ...] on the face's plane, among them
// all its edges, has(q): whether it covers q }.
// Pure: testable in Node.
import { inFace, inRing, nearestOn, ringArea, triangles } from './sketch.js';
import { CRACK } from './split.js';
import { IN_LINE, kindOf, TINY } from './faces.js';
import { OuterEdges, Regions, parted, sides } from './regions.js';
import { edgesOf, cellsOf, inGap, isOnFace, middle } from './facecut.js';
import { borderOn, laidArea, sizedOn } from './gentle.js';

/** What is in front of a face starts here (metres): what lies nearer to its plane is in it. */
export const FRONT = 0.001;
/** A side of a body stands near a face when it looks at it, within 45°: the slanted side of a beam at an angle only leads away from it. */
const LOOKS = Math.SQRT1_2;
/** A File's numbers are as good as this (metres): an Element exactly as far away as was typed still cuts. */
const EVEN = 1e-4;
/** How far in front of a face what is within near of it may begin. */
export const reachOf = (near) => Math.max(near, FRONT) + EVEN;
/** A slit left between two covers, or a cover and an edge (a partition not quite up to its slab), is closed up to near, and to this at most (metres). */
const SLIT = 0.02;

// ---------- categories ----------
// Revit's, IFC's and, in a drawing, layers' (A-DOOR, P-PIPE): what stands in an opening or is fixed on a face, and what has no body of its own
const NOT = [
  /^(curtain (panels|wall mullions|systems)|doors|windows|furniture( systems)?|casework|railings|handrails|top rails|supports|terminations|balusters|planting|entourage|signage|parking|topography|toposolid|site|mass|rooms|spaces|areas)$/i,
  /(equipment|fixtures?|devices|sprinklers|air terminals|ducts?\b|duct |pipes?\b|pipe |conduits?|cable trays?|wires|rebar|reinforcement|connections|stiffeners|fasteners|insulations?|linings?)/i,
  /^ifc(door|window|curtainwall|furni|systemfurni|railing|flow|distribution|pipe|duct|cable|energy|sanitary|lightfixture|lamp|airterminal|valve|pump|fan|outlet|switchingdevice|sensor|actuator|alarm|controller|reinforcing|tendon|fastener|mechanicalfastener|discreteaccessory|space|opening|virtual|grid|annotation|site|geographic|transport|zone|spatialzone)/i,
  /(^|[-_$|])(doors?|glaz|wind|furn|case|eqpm|hral|rail|fixt|pfix|sanr|pipe|ducts?|hvac|lite|powr|cabl|rbar|plnt|topo)([-_$|]|$)/i,
];
/** Whether Elements of a category cut the faces they stand against: walls, slabs, beams do; doors, furniture, pipes do not. */
export const coversFaces = (category) => !NOT.some((x) => x.test(String(category ?? '').trim()));

/** Lines ([[a, b], ...]) by where they are: near(q): the numbers of those that may come within gap of q. */
export class Cells {
  constructor(lines, gap) {
    const xs = lines.flatMap((l) => [l[0][0], l[1][0]]), ys = lines.flatMap((l) => [l[0][1], l[1][1]]), least = (v) => v.reduce((a, b) => Math.min(a, b), Infinity), most = (v) => v.reduce((a, b) => Math.max(a, b), -Infinity);
    this.x0 = least(xs) - gap;
    this.y0 = least(ys) - gap;
    this.n = Math.max(1, Math.min(200, Math.ceil(Math.sqrt(lines.length))));
    this.w = Math.max((most(xs) + gap - this.x0) / this.n, 1e-9);
    this.h = Math.max((most(ys) + gap - this.y0) / this.n, 1e-9);
    this.cells = new Map();
    lines.forEach(([a, b], i) => {
      const [i0, i1] = [Math.min(a[0], b[0]) - gap, Math.max(a[0], b[0]) + gap].map((x) => Math.floor((x - this.x0) / this.w));
      const [j0, j1] = [Math.min(a[1], b[1]) - gap, Math.max(a[1], b[1]) + gap].map((y) => Math.floor((y - this.y0) / this.h));
      for (let u = i0; u <= i1; u++) for (let v = j0; v <= j1; v++) {
        const at = this.cells.get(u * 1000 + v);
        if (at) at.push(i); else this.cells.set(u * 1000 + v, [i]);
      }
    });
  }
  near(q) { return this.cells.get(Math.floor((q[0] - this.x0) / this.w) * 1000 + Math.floor((q[1] - this.y0) / this.h)) ?? []; }
}

// ---------- an Element's cover ----------
/**
 * What an Element in front of a face covers of it. tris: its triangles on the face's plane, nine
 * numbers each: x, y and how far in front of the face (metres), three times, those behind and far
 * in front too. near: how far from the face it may stand. Covered is where its body goes through
 * the face's plane, or a side of it looks at the face from within near. null when it covers nothing.
 * column(q): of a big one, tris have only those near the face, first (up to number `from`), and
 * this tells what of the rest is straight in front of and behind q: { over, under: how many of its
 * triangles, above, below: how far the nearest are, leaves, enters: whether the nearest in front
 * looks away from the face, and the nearest behind at it }. box: [x0, y0, x1, y1] on the plane
 * with all of the Element in it: what is outside is not asked about. (Its lines are no such box:
 * of one bigger than the face only those near it are there.) isDeep: one without a line over the
 * face counts too: all of the face may be inside it.
 */
export function coverOf(tris, near, { column = null, from = 0, box = null, isDeep = false } = {}) {
  const far = reachOf(near), lines = [], fronts = new OuterEdges(), list = [];
  for (let i = 0; i < tris.length; i += 9) {
    const [ax, ay, at, bx, by, bt, cx, cy, ct] = tris.subarray(i, i + 9);
    const T = [[ax, ay, at], [bx, by, bt], [cx, cy, ct]], size = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    // where it goes through the plane just in front of the face
    const cut = [];
    for (let k = 0; k < 3; k++) {
      const p = T[k], q = T[(k + 1) % 3];
      if ((p[2] > FRONT) !== (q[2] > FRONT)) { const f = (FRONT - p[2]) / (q[2] - p[2]); cut.push([p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])]); }
    }
    if (cut.length === 2) lines.push(cut);
    if (Math.abs(size) <= 1e-12) continue;   // square to the face
    const faces = size < 0;                  // the body begins there, going away from the face
    const looks = faces && -size > LOOKS * Math.hypot(size, (by - ay) * (ct - at) - (bt - at) * (cy - ay), (bt - at) * (cx - ax) - (bx - ax) * (ct - at));
    list.push({ T, size, faces, looks, told: i < from, x0: Math.min(ax, bx, cx), x1: Math.max(ax, bx, cx), y0: Math.min(ay, by, cy), y1: Math.max(ay, by, cy) });
    if (!looks || Math.max(at, bt, ct) < -FRONT || Math.min(at, bt, ct) > far) continue;
    // its part between the face and near, as laid on the face
    const [, front] = parted(T, (p) => p[2] + FRONT), [ring] = parted(front, (p) => p[2] - far);
    if (ring.length >= 3) fronts.add(ring);
  }
  lines.push(...fronts.list);
  if (!lines.length && !isDeep) return null;
  return {
    lines,
    has(q) {
      if (box && (q[0] < box[0] || q[0] > box[2] || q[1] < box[1] || q[1] > box[3])) return false;
      let { over, under, above, below, leaves, enters } = column?.(q) ?? { over: 0, under: 0, above: Infinity, below: -Infinity, leaves: false, enters: false };
      for (const { T: [a, b, c], size, faces, looks, told, x0, x1, y0, y1 } of list) {
        if (q[0] < x0 || q[0] > x1 || q[1] < y0 || q[1] > y1) continue;
        const u = ((b[0] - q[0]) * (c[1] - q[1]) - (b[1] - q[1]) * (c[0] - q[0])) / size, v = ((c[0] - q[0]) * (a[1] - q[1]) - (c[1] - q[1]) * (a[0] - q[0])) / size;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const t = u * a[2] + v * b[2] + (1 - u - v) * c[2];
        if (looks && t >= -FRONT && t <= far) return true;
        if (told) continue;
        if (t > FRONT) { over++; if (t < above) { above = t; leaves = !faces; } } else { under++; if (t > below) { below = t; enters = faces; } }
      }
      // inside its body there: between where it is entered and left, or by the count (a body in a body); an open sheet has no inside
      return (leaves && enters) || (over % 2 === 1 && under % 2 === 1);
    },
  };
}

// ---------- the face cut ----------
/** A property worked out when it is first asked for: many a part is only looked at in passing. */
const lazy = (o, name, make) => Object.defineProperty(o, name, { enumerable: true, configurable: true, get() {
  const value = make();
  Object.defineProperty(o, name, { value, enumerable: true, configurable: true, writable: true });
  return value;
} });

/** Points of covers within CRACK of the face's corners and edges (outline, and cells: Cells of it) put on them. */
export function snapped(lines, outline, cells) {
  const put = (q) => {
    const at = cells.near(q);
    let best = null, d = CRACK;
    for (const i of at) for (const c of outline[i]) { const l = Math.hypot(c[0] - q[0], c[1] - q[1]); if (l <= d) { d = l; best = c; } }
    if (best) return best;
    for (const i of at) { const n = nearestOn(q, ...outline[i]); if (n.d <= d) { d = n.d; best = n.at; } }
    return best ?? q;
  };
  return lines.map(([a, b]) => [put(a), put(b)]);
}

/** Lines across the slits, up to tol wide, from the corners of each group of lines ([[a, b], ...]) to the nearest line of another. */
function across(groups, tol) {
  const out = [], lines = groups.flat(), of = groups.flatMap((g, i) => g.map(() => i)), cells = new Cells(lines, tol);
  groups.forEach((g, i) => {
    const seen = new Set();
    for (const q of g.flat()) {
      const key = `${Math.round(q[0] * 1e5)},${Math.round(q[1] * 1e5)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const best = new Map();   // the nearest of each other group
      for (const k of cells.near(q)) {
        if (of[k] === i) continue;
        const n = nearestOn(q, ...lines[k]);
        if (n.d <= tol && !(best.get(of[k])?.d < n.d)) best.set(of[k], n);
      }
      for (const n of best.values()) if (n.d > 1e-5) out.push([q, n.at]);
    }
  });
  return out;
}

/**
 * Bites into a ring (anticlockwise): where its edge goes into it and comes back to go on in the
 * same line, as a beam's end under a ceiling leaves in a wall. Each as a ring, anticlockwise.
 */
function bitesOf(ring) {
  const n = ring.length, at = (i) => ring[i % n], out = [];
  for (let i = 0; i < n; i++) {
    const a = at(i), from = at(i + 1), l = Math.hypot(from[0] - a[0], from[1] - a[1]);
    if (!(l > CRACK)) continue;
    const d = [(from[0] - a[0]) / l, (from[1] - a[1]) / l];
    const along = (q) => (q[0] - from[0]) * d[0] + (q[1] - from[1]) * d[1], into = (q) => (q[1] - from[1]) * d[0] - (q[0] - from[0]) * d[1];
    const pts = [from];
    for (let j = i + 2; j < i + n; j++) {
      const q = at(j), next = at(j + 1);
      if (into(q) < -IN_LINE) break;   // out of it, past the line
      pts.push(q);
      if (into(q) > IN_LINE || along(q) <= 0) continue;
      const go = along(next) - along(q);
      if (go > CRACK && Math.abs(into(next) - into(q)) <= 0.02 * go) { out.push([...pts].reverse()); break; }
    }
  }
  return out.filter((r) => ringArea(r) > TINY);
}

/**
 * A flat face (faces.js wholeFace) cut by covers, near: how near they were asked for. Of a cover
 * held says that it is an Area marked before, own that this one is on the same Element: what it
 * has is no spot in a part, just not the part's. Returns { parts, coverAt(q): which cover hides q
 * (its place in covers), -1 for none }; each part, the biggest first, a face like the whole one,
 * with a flat, area, openings, opens, gaps and border of its own, and
 *   piece  { outline, holes, mesh: them as sketch.js triangles() } on the plane
 *   at     a point in it, [x, y]
 *   whole  the face it is of
 *   cell   a number, the same for parts that only an opening divides, nothing that covers
 * Openings are the face's, and (kindOf in opens, and on their ring in gaps) the spots covered
 * inside a part or in its edge, the part going on at both sides of it (a beam's end); a strip along
 * a whole edge, or one that divides the face, is none. An opening with covered spots all round it
 * (a door in its frame) is the part's they are in. When nothing is covered, the one part is the
 * face itself.
 */
export function cutByCovers(face, covers, near = 0) {
  const { flat, gaps, slots = [] } = face, plane = flat.plane;
  const coverAt = (q) => covers.findIndex((c) => c.has(q));
  const outline = [...flat.edges.map((e) => [[e[0], e[1]], [e[2], e[3]]]), ...gaps.flatMap(sides)];
  // slits are closed on a face much wider than they are: a steel plate's edge is no slit
  const around = flat.edges.reduce((t, e) => t + Math.hypot(e[0] - e[2], e[1] - e[3]), 0), wide = Math.min(Math.max(near, CRACK), SLIT);
  const slit = [wide, CRACK].find((w) => (2 * flat.area) / around > 5 * w) ?? 0;
  const cells = new Cells(outline, CRACK), lines = covers.map((c) => snapped(c.lines, outline, cells)), rims = snapped(covers.flatMap((c) => c.rims ?? []), outline, cells);
  const all = sizedOn(flat, new Regions([...outline, ...slots.flatMap(sides), ...lines.flat(), ...rims, ...(slit ? across([outline, ...lines], slit) : [])])), { list } = all;
  let cut = false;
  for (const r of list) {
    r.gap = gaps.findIndex((g) => inRing(r.mid, g));
    r.on = r.gap < 0 && inFace(flat, r.mid);
    r.by = r.on || r.gap >= 0 ? coverAt(r.mid) : -1;
    if (r.gap >= 0 && r.by < 0) r.by = covers.findIndex((c) => c.opens?.(r.mid));   // (of an opening what an Area before has)
    if (r.on && r.by >= 0) cut = true;
    if (r.on && r.by < 0 && r.width < slit && covers.length) r.by = 0;   // a slit
    r.left = r.on && r.by < 0;
  }
  if (!cut) return { parts: [face], coverAt };
  const parts = all.join((r) => r.left).filter((x) => x.area > TINY).sort((a, b) => b.area - a.area);
  const opens = parts.map(() => []);
  // the openings of the face, as far as nothing covers them: to the part each borders most
  const sets = parts.map((x) => new Set(x.regions)), mine = parts.map(() => new Set());
  const taken = (held) => new Set(list.flatMap((r, i) => (r.by >= 0 && !!covers[r.by].held === held ? [i] : []))), byElements = taken(false), byAreas = taken(true);
  const framed = new Set();
  const bare = [];   // what of the openings nothing covers
  gaps.forEach((_, k) => {
    for (const x of all.join((r) => r.gap === k && r.by < 0)) {
      const own = new Set(x.regions);
      let best = -1, most = 0;
      bare.push(x.outline);
      sets.forEach((s, i) => { const l = all.shared(own, s); if (l > most) { most = l; best = i; } });
      if (best >= 0) for (const r of x.regions) mine[best].add(list[r]);
      else if (all.shared(own, byElements) > all.shared(own, byAreas)) for (const r of x.regions) framed.add(list[r]);
    }
  });
  // (and of what is between its lots: facecut.js slotsBetween)
  slots.forEach((g) => { for (const x of all.join((r) => !r.on && r.gap < 0 && inGap(g, r.mid) && coverAt(r.mid) < 0)) bare.push(x.outline); });
  // the spots covered in a part, and in its edges, with the openings they frame; the small parts first: one may stand in a hole of a big one
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i], inside = (ring) => list.filter((r) => inRing(r.mid, ring));
    const spots = new Set(), take = (r) => { if (r.by >= 0 && !covers[r.by].own) spots.add(r); else if (framed.delete(r)) mine[i].add(r); };
    for (const h of part.holes) inside(h).forEach(take);
    for (const b of bitesOf(part.outline)) {
      const in_ = inside(b);
      // all of it known: nothing past the face's own edge
      if (Math.abs(in_.reduce((t, r) => t + (r.on || r.gap >= 0 ? laidArea(r) : 0), 0) - ringArea(b)) > Math.max(TINY, 1e-3 * ringArea(b))) continue;
      in_.forEach(take);
    }
    // what stands in an opening is in it, not a spot beside it
    for (const r of spots) if (r.gap >= 0) mine[i].add(r);
    for (const k of new Set([...mine[i]].map((r) => r.gap))) {
      for (const x of all.join((r) => r.gap === k && mine[i].has(r))) opens[i].push({ area: x.area, of: flat.gentle ? gaps[k].of : Math.abs(ringArea(gaps[k])), ring: x.outline, holes: x.holes });
    }
    for (const held of [false, true]) for (const x of all.join((r) => spots.has(r) && r.gap < 0 && !!covers[r.by].held === held)) {
      if (x.area > TINY) opens[i].push({ area: x.area, of: x.area, ring: x.outline, holes: x.holes, covered: true, held });
    }
  }
  const divided = cellsOf(parts, bare);
  return {
    coverAt,
    parts: parts.map((x, i) => {
      const { outline: ring, holes, area } = x, edges = [ring, ...holes].flatMap(sides);
      const piece = lazy({ outline: ring, holes }, 'mesh', () => triangles(ring, holes));
      const own = lazy({ plane, area, edges: edges.map(([a, b]) => [...a, ...b]), gentle: flat.gentle }, 'tris', () => piece.mesh.tris.map((t) => t.flatMap((k) => piece.mesh.all[k])));
      return lazy({
        ...face, flat: own, area, whole: face, piece, cell: divided[i],
        opens: opens[i].map((o) => ({ area: o.area, of: o.of, ...kindOf(o) })), openings: opens[i].reduce((t, o) => t + o.area, 0),
        // (with holes: walls standing in a ring, a room inside)
        gaps: opens[i].map((o) => Object.assign([...o.ring], { of: o.of, holes: o.holes, ...kindOf(o) })),
        border: borderOn(flat, edges),
      }, 'at', () => middle({ flat: own }, { outline: ring, holes, own: [] }));
    }),
  };
}

/** What faces marked already (one's, or the pieces of a split one there are) cover of another in their plane: at(q): a point on this plane, on theirs; back(q) the other way. rims: the outlines of their openings, opens(q): whether q is in one. */
export const coverOfFaces = (faces, at, back) => ({
  held: true,
  lines: faces.flatMap(edgesOf).map(([a, b]) => [back(a), back(b)]),
  has: (q) => { const p = at(q); return faces.some((f) => isOnFace(f, p)); },
  rims: faces.flatMap((f) => (f.gaps ?? []).flatMap((g) => [g, ...(g.holes ?? [])])).flatMap(sides).map(([a, b]) => [back(a), back(b)]),
  opens: (q) => { const p = at(q); return faces.some((f) => f.gaps?.some((g) => inGap(g, p))); },
});

/** How much of a flat face (m²) a cover has. */
export const coveredArea = (face, cover) => sizedOn(face.flat, new Regions([...edgesOf(face), ...cover.lines])).list.reduce((t, r) => (isOnFace(face, r.mid) && cover.has(r.mid) ? t + r.area : t), 0);
