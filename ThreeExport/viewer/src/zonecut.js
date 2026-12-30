// An Area's face divided by the Zones (CONTEXT.md: Area, Zone, Part): what of it is on each Part of
// its Element, each a face of its own as faces.js wholeFace has one, one for each Zone however many
// pieces of the face are in it. The faces of the Parts say where it is divided, so the pieces are
// just what is seen on the Parts, and add up to the face; the openings have no Part, so the Zones
// themselves divide those. A curved face is divided too.
//
// A Zone here is { id, cells }: zones.js zoneCells about the solid's middle, as the face is; the
// first one wins where two overlap. '' is the id of what is in none.
// Pure: testable in Node.
import { allOf, inRing, ringArea, triangles } from './sketch.js';
import { CRACK, SLIVER } from './split.js';
import { kindOf, TINY } from './faces.js';
import { Regions, parted, sides } from './regions.js';
import { boxOf, edgesOf, inGap, inPiece, isOnFace, middle, sharedEdge } from './facecut.js';
import { Cells, snapped } from './covered.js';
import { borderOn, sizedOn } from './gentle.js';

/** A side of a Zone is along a face's plane when it turns less than this from it (radians): a roof's slope is more. */
const LEVEL = 1e-3;
/** Faces that share less than this (m²) share nothing. */
export const LEAST = 1e-3;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** [x0, y0, x1, y1] a metre around points. */
const boxAround = (pts) => { const [x0, y0, x1, y1] = boxOf(pts); return [x0 - 1, y0 - 1, x1 + 1, y1 + 1]; };

/** What of a plane is in a Zone, within box ([x0, y0, x1, y1]): its convex pieces, [ring, ...]. A side of the Zone along the plane takes what lies on it, or a little past it (split.js SLIVER). */
function onPlane(cells, plane, [x0, y0, x1, y1]) {
  const out = [];
  for (const cell of cells) {
    let ring = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    for (const { n, d } of cell) {
      const a = dot(n, plane.u), b = dot(n, plane.v), e = d - dot(n, plane.origin);
      if (Math.hypot(a, b) > LEVEL) [ring] = parted(ring, (p) => a * p[0] + b * p[1] - e);
      else if (a * (x0 + x1) / 2 + b * (y0 + y1) / 2 > e + SLIVER) ring = [];
      if (ring.length < 3) break;
    }
    if (ring.length >= 3) out.push(ring);
  }
  return out;
}

/**
 * The openings of a flat face (its gaps) in the Zones: [{ gap: which, id: the Zone's, area, ring:
 * its outline as one of a face's gaps: with holes, of: the size of the whole opening, and what
 * else it is (faces.js kindOf) }].
 */
export function gapsIn(face, zones) {
  const gaps = face.gaps ?? [];
  if (!gaps.length) return [];
  const box = boxAround(gaps.flat()), covers = zones.map((z) => onPlane(z.cells, face.flat.plane, box));
  const all = sizedOn(face.flat, new Regions([...gaps.flatMap((g) => [g, ...(g.holes ?? [])]).flatMap(sides), ...covers.flat().flatMap(sides)]));
  for (const r of all.list) {
    r.gap = gaps.findIndex((g) => inGap(g, r.mid));
    r.zone = r.gap < 0 ? -1 : covers.findIndex((c) => c.some((ring) => inRing(r.mid, ring)));
  }
  return gaps.flatMap((g, k) => {
    const of = g.of ?? Math.abs(ringArea(g)), mine = [];
    for (let z = -1; z < zones.length; z++) {
      for (const x of all.join((r) => r.gap === k && r.zone === z)) mine.push({ gap: k, id: zones[z]?.id ?? '', area: x.area, ring: Object.assign(x.outline, { of, holes: x.holes, ...kindOf(g) }) });
    }
    if (!mine.length) return [];
    const big = mine.reduce((a, b) => (b.area > a.area ? b : a)), kept = mine.filter((x) => x === big || x.area > TINY);
    for (const x of mine) if (!kept.includes(x)) big.area += x.area;
    return kept;
  });
}

/** Openings as a face has them: { openings, opens, gaps }. */
const openingsOf = (list) => ({ openings: list.reduce((t, x) => t + x.area, 0), opens: list.map((x) => ({ area: x.area, of: x.ring.of, ...kindOf(x.ring) })), gaps: list.map((x) => x.ring) });

/**
 * A flat face divided among its Element's Parts. parts: [{ id: its Zone's, lines: the edges of its
 * faces in the face's plane, [[a, b], ...], has(q): whether one of them is at q }]. Returns
 * [{ id, face }], in the order of parts, those that have some of it; the face itself when one has it
 * all. zones: gapsIn's. Each face as the one divided, with area, openings, opens, gaps, border of its own and piece:
 * { outline, holes, also: the others when it is in several pieces, mesh: all of them as sketch.js
 * triangles() }.
 */
export function splitFlat(face, parts, zones) {
  const outline = edgesOf(face), cells = new Cells(outline, CRACK), { plane } = face.flat, ids = parts.map((p) => p.id);
  // where the Zones end too: triangles thin as a hair may leave the edges of a Part open, and those divide nothing
  const ends = zones.filter((z) => ids.includes(z.id)).flatMap((z) => onPlane(z.cells, plane, boxAround(outline.flat()))).flatMap(sides);
  const all = sizedOn(face.flat, new Regions([...outline, ...snapped([...parts.flatMap((p) => p.lines), ...ends], outline, cells)])), { list } = all;
  const on = list.map((r) => isOnFace(face, r.mid)), of = list.map((r, i) => (on[i] ? parts.findIndex((p) => p.has(r.mid)) : -1));
  const total = (k) => list.reduce((t, r, i) => (on[i] && of[i] === k ? t + r.area : t), 0);
  const set = (k) => new Set(of.flatMap((x, i) => (on[i] && x === k ? [i] : [])));
  const sizes = parts.map((_, k) => total(k)), big = sizes.indexOf(Math.max(...sizes));
  // a hair no Part has, or as good as nothing of one: with what it borders most
  const stay = new Set(parts.map((_, k) => k).filter((k) => sizes[k] > TINY || k === big)), sets = new Map([...stay].map((k) => [k, set(k)]));
  list.forEach((r, i) => {
    if (!on[i] || stay.has(of[i])) return;
    let most = 0;
    of[i] = big;
    for (const [k, s] of sets) { const l = all.shared(new Set([i]), s); if (l > most) { most = l; of[i] = k; } }
  });
  const left = [...stay].sort((a, b) => a - b);
  if (left.length === 1) return [{ id: ids[left[0]], face }];
  const here = zones.filter((z) => left.some((k) => ids[k] === z.id)), gaps = gapsIn(face, here), slots = face.slots && gapsIn({ flat: face.flat, gaps: face.slots }, here);
  return addUp(left.map((k) => {
    // an opening in none of them (as a rule there is what is in no Zone): with the biggest
    const its = (g) => g.id === ids[k] || (k === big && !left.some((j) => ids[j] === g.id)), openings = openingsOf(gaps.filter(its));
    return { id: ids[k], face: { ...face, ...joined(all, (r, i) => on[i] && of[i] === k, face.flat), ...openings, ...(slots ? { slots: slots.filter(its).map((x) => x.ring) } : {}) } };
  }), face);
}

/** The regions (Regions) wanted, as one face has them on its plane, in however many pieces: { area, piece, at, border }. */
function joined(all, wants, flat) {
  const mine = all.join(wants).sort((a, b) => b.area - a.area), rings = mine.flatMap((x) => [x.outline, ...x.holes]).flatMap(sides), { list } = all;
  const [first, ...also] = mine.map(({ outline, holes }) => ({ outline, holes }));
  return {
    area: mine.reduce((t, x) => t + x.area, 0), piece: Object.assign(first, also.length ? { also } : {}, { mesh: meshOf(mine) }),
    at: list[mine[0].regions.reduce((a, b) => (list[b].area > list[a].area ? b : a))].mid, border: borderOn(flat, rings),
  };
}

/** Pieces of one face (facecut.js cutFace's) as one that is all of them, about the first; ats: a point in each of the others. The piece itself when it is the only one. */
export function asOne(pieces) {
  const [first, ...more] = pieces;
  if (!more.length) return first;
  const all = (k) => pieces.flatMap((x) => x[k]), sum = (k) => pieces.reduce((t, x) => t + x[k], 0), lots = pieces.map((x) => ({ outline: x.piece.outline, holes: x.piece.holes }));
  return { ...first, area: sum('area'), openings: sum('openings'), opens: all('opens'), gaps: all('gaps'), border: all('border'), piece: { ...lots[0], also: lots.slice(1), mesh: meshOf(lots) }, ats: more.map((x) => x.at) };
}

/** Parts of a flat face, each with a flat of its own (covered.js cutByCovers), as one that lines can cut as they cut any. */
export function joinedParts(parts) {
  const one = asOne(parts), { plane, gentle } = parts[0].flat, all = (k) => parts.flatMap((x) => x.flat[k]);
  return parts.length < 2 ? one : { ...one, flat: { plane, area: one.area, edges: all('edges'), tris: all('tris'), gentle } };
}

/**
 * What of a flat face (or of a part or a piece of one) others in its plane do not have. covers: theirs (covered.js
 * coverOfFaces). The face itself when they have nothing of it or its openings, null when they have all; else one as splitFlat's, in however
 * many pieces, with what of its openings is in none of theirs.
 */
export function restOf(face, covers) {
  const outline = edgesOf(face), gaps = face.gaps ?? [];
  const all = sizedOn(face.flat, new Regions([...outline, ...gaps.flatMap((g) => [g, ...(g.holes ?? [])]).flatMap(sides), ...snapped(covers.flatMap((c) => [...c.lines, ...c.rims]), outline, new Cells(outline, CRACK))])), { list } = all;
  const on = list.map((r) => isOnFace(face, r.mid)), has = list.map((r) => covers.some((c) => c.has(r.mid)));
  const size = (is) => list.reduce((t, r, i) => (on[i] && is(i) ? t + r.area : t), 0), whole = size(() => true), left = size((i) => !has[i]);
  if (whole - left <= LEAST && !list.some((r) => r.area > TINY && gaps.some((g) => inGap(g, r.mid)) && covers.some((c) => c.opens(r.mid)))) return face;
  if (left <= LEAST) return null;
  const { area, ...rest } = joined(all, (r, i) => on[i] && !has[i], face.flat);
  const openings = gaps.flatMap((g) => all.join((r, i) => !has[i] && inGap(g, r.mid) && !covers.some((c) => c.opens(r.mid))).filter((x) => x.area > TINY)
    .map((x) => ({ area: x.area, ring: Object.assign(x.outline, { of: g.of ?? Math.abs(ringArea(g)), holes: x.holes, ...kindOf(g) }) })));
  return { ...face, ...rest, area: (area * face.area) / whole, ...openingsOf(openings) };   // (a face's own area is a hair off that of its outlines: addUp)
}

/**
 * The pieces of a face ([{ face }]) made to add up to it. They do but for a hair: where a File's
 * triangles overlap or gape a little, a face's own area is theirs, a flat piece's that of its outline.
 */
export function addUp(list, whole) {
  const k = whole.area / list.reduce((t, x) => t + x.face.area, 0);
  if (Math.abs(k - 1) < 0.05) for (const x of list) x.face.area *= k;
  return list;
}

/** Rings with holes as one lot of triangles. */
function meshOf(list) {
  const all = [], tris = [];
  for (const x of list) {
    const m = triangles(x.outline, x.holes), from = all.length;
    all.push(...m.all);
    tris.push(...m.tris.map((t) => t.map((i) => i + from)));
  }
  return { all, tris };
}

/**
 * The openings of a face divided (splitFlat) that belong to the one of its pieces apart from each
 * other that q is in: { openings, opens, gaps }. One between two of them (a window as wide as the
 * Zone) goes to the one it borders most, so they never count it twice.
 */
export function openingsAt(face, q) {
  const own = face.gaps.map((g, i) => ({ area: face.opens[i].area, ring: Object.assign([...g], { of: face.opens[i].of, holes: g.holes ?? [], ...kindOf(face.opens[i]) }) }));
  const lots = face.piece ? allOf(face.piece).map(({ outline, holes }) => ({ outline, holes })) : [];
  if (lots.length < 2) return openingsOf(own);
  const at = lots.findIndex((l) => inPiece(l, q)), edges = lots.map((l) => [l.outline, ...l.holes].flatMap(sides).map((e) => ({ e, box: boxOf(e) })));
  return openingsOf(own.filter((g) => { const long = edges.map((e) => sharedEdge(g.ring, e)); return long.indexOf(Math.max(...long)) === at; }));
}

// ---------- in space ----------
/** A ring's area as a vector, square to it. */
function vectorOf(ring) {
  const v = [0, 0, 0], o = ring[0];
  for (let i = 1; i + 1 < ring.length; i++) {
    const a = ring[i].map((x, k) => x - o[k]), b = ring[i + 1].map((x, k) => x - o[k]);
    v[0] += (a[1] * b[2] - a[2] * b[1]) / 2; v[1] += (a[2] * b[0] - a[0] * b[2]) / 2; v[2] += (a[0] * b[1] - a[1] * b[0]) / 2;
  }
  return v;
}

/** How much of a hole in a curved face (its outline, [[x, y, z], ...]) is in each Zone: [{ id, area }], m²; together the size of the hole. */
export function ringShares(ring, zones) {
  const whole = vectorOf(ring), size = Math.hypot(...whole), out = [];
  if (!(size > 0)) return out;
  const way = whole.map((x) => x / size), area = (r) => (r.length < 3 ? 0 : dot(vectorOf(r), way));
  let rest = [ring];
  for (const z of zones) {
    let got = 0;
    for (const cell of z.cells) {
      const next = [];
      for (const r of rest) {
        let inside = r;
        for (const pl of cell) {
          const past = Math.hypot(...cross(pl.n, way)) > LEVEL ? 0 : SLIVER, [below, above] = parted(inside, (p) => dot(pl.n, p) - pl.d - past);
          if (Math.abs(area(above)) > 1e-9) next.push(above);
          inside = below;
          if (!(Math.abs(area(inside)) > 1e-9)) { inside = null; break; }
        }
        if (inside) got += area(inside);
      }
      rest = next;
    }
    if (got > TINY) out.push({ id: z.id, area: got });
  }
  const left = size - out.reduce((t, x) => t + x.area, 0);
  if (left > TINY || !out.length) out.push({ id: '', area: left });
  else out[0].area += left;
  return out;
}
