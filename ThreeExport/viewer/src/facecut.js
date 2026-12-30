// An Area's flat face (faces.js wholeFace) cut by lines drawn on it, as a Sketch's lines cut a
// face for Zones (sketch.js sketchPieces): each piece as a face of its own, measured without the
// openings in it, and what becomes of the Areas on the face when its lines change.
// Pure: testable in Node.
import { allOf, ringArea, sketchPieces, triangles, labelPoint, pieceArea, pieceOverlap, inFace, inRing, nearestOn, rayHit, segmentsOf } from './sketch.js';
import { CRACK } from './split.js';
import { kindOf } from './faces.js';
import { borderOn, sizeOn } from './gentle.js';
import { Regions, sides } from './regions.js';

/** Whether q ([x, y]) is in a piece ({ outline, holes, also: more of it apart from that, when there is }). */
export const inPiece = (piece, q) => (inRing(q, piece.outline) && !piece.holes.some((h) => inRing(q, h))) || !!piece.also?.some((x) => inPiece(x, q));

/** Whether q is in an opening of a flat face (one of its gaps: a ring, with holes). */
export const inGap = (gap, q) => inPiece({ outline: gap, holes: gap.holes ?? [] }, q);

/** Whether q is in what is between edges ([[a, b], ...]), even-odd. */
export const isBetween = (edges, q) => edges.reduce((is, [a, b]) => ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0] ? !is : is), false);

const borderOf = (face) => face.flat.edges.map((e) => [[e[0], e[1]], [e[2], e[3]]]);
/** The edges of a flat face, or of the piece of one it is: [[a, b], ...] on its plane. */
export const edgesOf = (face) => (face.piece ? allOf(face.piece).flatMap((x) => [x.outline, ...x.holes]).flatMap(sides) : borderOf(face));
/** Whether q is on it. */
export const isOnFace = (face, q) => (face.piece ? inPiece(face.piece, q) : inFace(face.flat, q));

/** Whether q is inside a closed shape among the lines. */
export const inShape = (lines, q) => lines.some((l) => l.closed && inRing(q, l.points));

/** Which of the pieces (cutFace) q is in, or, on a line between two, nearest to within `near` (m); -1 for none. */
export function pieceAt(pieces, q, near = 0.005) {
  const at = pieces.findIndex((x) => inPiece(x.piece, q));
  if (at >= 0) return at;
  let best = -1, d = near;
  pieces.forEach((x, i) => {
    for (const [a, b] of edgesOf(x)) {
      const n = nearestOn(q, a, b).d;
      if (n < d) { d = n; best = i; }
    }
  });
  return best;
}

/** [x0, y0, x1, y1] around points. */
export function boxOf(points) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
}
/** The same around a piece. */
export const boxOfPiece = (piece) => boxOf(allOf(piece).flatMap((x) => x.outline));
/** Whether two boxes are apart, by more than gap. */
export const apart = (a, b, gap = CRACK) => a[0] > b[2] + gap || b[0] > a[2] + gap || a[1] > b[3] + gap || b[1] > a[3] + gap;

/** How long the edges of ring run along sides ({ e: [c, d], box: boxOf(e) }; m). */
export function sharedEdge(ring, list) {
  let sum = 0;
  const box = boxOf(ring), others = list.filter((x) => !apart(x.box, box)).map((x) => x.e);
  for (const [a, b] of sides(ring)) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
    if (!(l > CRACK)) continue;
    const at = (q) => [((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l, Math.abs((q[0] - a[0]) * dy - (q[1] - a[1]) * dx) / l];
    for (const [c, d] of others) {
      const [s, off] = at(c), [t, off2] = at(d);
      if (off > CRACK || off2 > CRACK) continue;
      sum += Math.max(0, Math.min(l, Math.max(s, t)) - Math.max(0, Math.min(s, t)));
    }
  }
  return sum;
}

/** For each of some pieces of a face, { outline, holes }, a number: the same for those that only openings divide (gaps: their rings, as far as nothing covers them). */
export function cellsOf(pieces, gaps) {
  let cells = pieces.map((_, i) => i);
  if (pieces.length < 2 || !gaps.length) return cells;
  const edges = pieces.map((x) => [x.outline, ...x.holes].flatMap(sides).map((e) => ({ e, box: boxOf(e) })));
  for (const g of gaps) {
    const by = new Set(cells.filter((_, i) => sharedEdge(g, edges[i]) > CRACK)), [first] = by;
    if (by.size > 1) cells = cells.map((x) => (by.has(x) ? first : x));
  }
  return cells;
}

/**
 * What is between the lots of a flat face that was one until a slot went right through its Element (areascene.js _inLots): rings, each beside two
 * of them: from the corners of each lot straight across to the nearest other one. It is no opening of the face, but as there no line divides what
 * is on both sides of it. lots: [{ outline, holes }, ...].
 */
export function slotsBetween(lots) {
  const edges = lots.map((x) => [x.outline, ...x.holes].flatMap(sides)), across = [];
  lots.forEach((x, i) => {
    for (const q of [x.outline, ...x.holes].flat()) {
      let to = null, d = Infinity;
      edges.forEach((list, j) => { if (j !== i) for (const [a, b] of list) { const n = nearestOn(q, a, b); if (n.d < d) { d = n.d; to = n.at; } } });
      if (d > CRACK && d < Infinity && !lots.some((y) => inPiece(y, [(q[0] + to[0]) / 2, (q[1] + to[1]) / 2]))) across.push([q, to]);
    }
  });
  const all = new Regions([...edges.flat(), ...across]), of = all.list.map((r) => lots.findIndex((x) => inPiece(x, r.mid))), sets = lots.map((_, i) => new Set(of.flatMap((k, r) => (k === i ? [r] : []))));
  return of.flatMap((k, r) => (k < 0 && sets.filter((s) => all.shared(new Set([r]), s) > CRACK).length > 1 ? all.join((_, i) => i === r).map((x) => Object.assign(x.outline, { holes: x.holes })) : []));
}

/** Lines with the open ones' ends a hair longer: one that stops at an opening's edge reaches into it, and is carried on across it. */
function intoGaps(lines) {
  const on = (q, from) => { const d = [q[0] - from[0], q[1] - from[1]], l = Math.hypot(...d); return l > 0 ? [[q[0] + (0.01 * d[0]) / l, q[1] + (0.01 * d[1]) / l]] : []; };
  return lines.map((l) => (l.closed || l.points.length < 2 ? l : { closed: false, points: [...on(l.points[0], l.points[1]), ...l.points, ...on(l.points.at(-1), l.points.at(-2))] }));
}

/**
 * The openings each piece has (faces.js opens, each with its outline: ring, holes): one the lines cross or stop at is divided by them too, each part going
 * to the piece it borders most. Returns { opens: for each piece its own, cells: for each a number, the same for those that only openings divide, no line }.
 */
function openingsOf(face, pieces, lines) {
  const out = pieces.map(() => []), { plane } = face.flat;
  let cells = pieces.map((_, i) => i);
  const edges = pieces.map((x) => [x.outline, ...x.holes, ...x.own].flatMap(sides).map((e) => ({ e, box: boxOf(e) }))), boxes = pieces.map((x) => boxOf(x.outline));
  const cuts = intoGaps(lines).map((l) => ({ l, box: boxOf(l.points) }));
  const drawn = lines.flatMap(segmentsOf).map((e) => ({ e, box: boxOf(e) }));
  const isAlong = ({ e, box }, some) => some.some((x) => !apart(x.box, box) && e.every((q) => nearestOn(q, ...x.e).d <= CRACK));
  for (const gap of [...(face.gaps ?? []), ...(face.slots ?? [])]) {
    const box = boxOf(gap), over = cuts.filter((x) => !apart(x.box, box)).map((x) => x.l);
    // a part of a face (covered.js) may have only a part of an opening: of says how big all of it is; and one with holes
    const rings = [gap, ...(gap.holes ?? [])], area = pieceArea(gap, gap.holes), of = gap.of ?? area;
    let parts = [{ outline: gap, holes: gap.holes ?? [], own: [], area }];
    if (over.length) {
      const { all, tris } = triangles(gap, gap.holes);
      parts = sketchPieces({ plane, tris: tris.map((t) => t.flatMap((i) => all[i])), edges: rings.flatMap(sides).map(([a, b]) => [...a, ...b]) }, over, { within: true }).pieces;
    }
    for (const part of parts) {
      let best = 0, most = -1;
      const by = [], at = boxOf(part.outline);
      edges.forEach((r, i) => { const n = apart(boxes[i], at) ? 0 : sharedEdge(part.outline, r); if (n > CRACK) by.push(i); if (n > most) { most = n; best = i; } });
      // (one beside a line that runs along the opening's edge is on the other side of that line)
      const close = by.length > 1 ? drawn.filter((x) => !apart(x.box, at)) : [], its = by.length > 1 ? new Set(by.filter((i) => sharedEdge(part.outline, edges[i].filter((x) => !apart(x.box, at) && !isAlong(x, close))) > CRACK).map((i) => cells[i])) : null;
      if (its?.size > 1) { const [first] = its; cells = cells.map((x) => (its.has(x) ? first : x)); }
      if (!face.slots?.includes(gap)) out[best].push({ area: face.flat.gentle ? sizeOn(face.flat, part.outline, [...part.holes, ...part.own]) : part.area, of, ring: part.outline, holes: [...part.holes, ...part.own], ...kindOf(gap) });
    }
  }
  return { opens: out, cells };
}

/** A point well inside a piece and on the face: where its Area is found again. */
export function middle(face, x) {
  const holes = [...x.holes, ...x.own], q = labelPoint(x.outline, holes);
  if (q && inPiece({ outline: x.outline, holes }, q) && inFace(face.flat, q)) return q;
  const { all, tris } = triangles(x.outline, holes);
  let best = x.outline[0], most = 0;
  for (const [a, b, c] of tris) {
    const [A, B, C] = [all[a], all[b], all[c]], s = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    if (s > most) { most = s; best = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3]; }
  }
  return best;
}

/**
 * A flat face cut by lines ({ points: [[x, y], ...], closed }, on flat's plane), as sketchPieces
 * cuts it (an end inside the face is carried on; a closed shape cuts out what of it is on the
 * face). Returns { pieces, lines, extensions }; each piece, smallest first, a face like the whole
 * one, with its own area, openings and border, and
 *   piece  { outline, holes } on the plane, the openings inside it among the holes
 *   at     a point in it, [x, y]
 *   whole  the face it is of
 *   inside whether it is in a closed shape drawn
 *   cell   a number, the same for pieces that no line divides, only an opening
 * One piece: the lines cut nothing.
 */
export function cutFace(face, lines) {
  const r = sketchPieces(face.flat, lines, { within: true });
  const carried = [...r.lines, ...r.extensions.map((points) => ({ points, closed: false }))];
  const { opens, cells } = openingsOf(face, r.pieces, carried);
  const pieces = r.pieces.map((x, i) => {
    const holes = [...x.holes, ...x.own], at = middle(face, x);
    return {
      ...face, area: face.flat.gentle ? sizeOn(face.flat, x.outline, holes) : x.area, openings: opens[i].reduce((t, o) => t + o.area, 0), opens: opens[i].map((o) => ({ area: o.area, of: o.of, ...kindOf(o) })),
      gaps: opens[i].map((o) => Object.assign([...o.ring], { of: o.of, holes: o.holes, ...kindOf(o) })), whole: face, at, ats: null, inside: inShape(r.lines, at), cell: cells[i], piece: { outline: x.outline, holes },
      border: borderOn(face.flat, [x.outline, ...holes].flatMap(sides)),
    };
  });
  return { pieces, lines: r.lines, extensions: r.extensions };
}

/** An open line's two ends: [{ q: it, d: the way the line goes on there, own: which of its stretches ends there }, ...]. */
const endsOf = ({ points: p }) => [[p[0], p[1], 0], [p.at(-1), p.at(-2), p.length - 2]].map(([q, from, own]) => { const d = [q[0] - from[0], q[1] - from[1]], l = Math.hypot(...d) || 1; return { q, d: [d[0] / l, d[1] / l], own }; });
const isNear = (q, segs) => segs.some(([a, b]) => nearestOn(q, a, b).d <= CRACK);

/** A hair past q. */
const past = (q, d) => [q[0] + 2 * CRACK * d[0], q[1] + 2 * CRACK * d[1]];
/** (or in what is between its lots) */
const isInOpening = (face, q) => (face.gaps ?? []).some((g) => inGap(g, q)) || !!face.slots?.some((g) => inGap(g, q));

const isOut = (face, q) => !inFace(face.flat, q) && !isInOpening(face, q);

/** How far outside a side of a shape is looked whether there is some of the face (metres): one along the edge is on it by a hair, or beside it. */
const BESIDE = 0.01;
/** How much alike a side and the edge it goes over must run for it to be an end there (the cosine between them: up to some 40 degrees). */
const ALIKE = 0.766;
/** A closed shape's sides: [{ a, b, l: its length, d: the way from a to b, n: the way out of the shape }, ...]. */
function sidesOf({ points }) {
  const way = ringArea(points) < 0 ? -1 : 1;
  return sides(points).map(([a, b]) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; return { a, b, l, d, n: [way * d[1], -way * d[0]] }; });
}
const beside = ({ a, d, n }, t, by = BESIDE) => [a[0] + t * d[0] + by * n[0], a[1] + t * d[1] + by * n[1]];
const borders = new WeakMap();
/** The edges of a flat face (faces.js wholeFace, or a part of one: covered.js), kept with it: { all, outer: those round it, not round a hole }, each [{ e: [a, b], box }, ...]. */
function bordersOf(face) {
  if (!borders.has(face)) {
    const key = (a, b) => `${a}\n${b}`, all = borderOf(face).map((e) => ({ e, box: boxOf(e) })), has = new Set(all.map(({ e }) => key(...e)));
    // (a door is no hole: where it is open the face has no edge)
    const its = new Set((face.gaps ?? []).flatMap((g) => [sides(g).map(([a, b]) => key(b, a)), sides(g).map((e) => key(...e))]).filter((g) => g.every((k) => has.has(k))).flat());
    // (nor is one along a slot between its lots)
    const isAtSlot = ([a, b]) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, q = [(a[0] + b[0]) / 2 + (2 * CRACK * (b[1] - a[1])) / l, (a[1] + b[1]) / 2 - (2 * CRACK * (b[0] - a[0])) / l]; return face.slots.some((g) => inGap(g, q)); };
    borders.set(face, { all, outer: all.filter(({ e }) => !its.has(key(...e)) && !(face.slots && isAtSlot(e))) });
  }
  return borders.get(face);
}
/**
 * Which sides of a closed shape lie on the edge of a face, or past it (0; partly past it: how far the rest is from it, m; null: not that one), and after them which of its corners do, where no such side
 * ends (a strip with a pointed end). null for one that does not divide the face from edge to edge: those are at one edge only, or at two that meet in the corner it is in, or there are none; or all sides
 * are: it is beside the face, or all over it. Of a list of shapes (for each its own) those that do not by themselves, but together with others, have those that are across from an edge the others are at (end
 * to end), and those between two parts of the face that nothing else keeps apart there (round a corner, up to a strip, to a line: open, [[a, b], ...], or to what ends the part cut: base).
 */
function sidesAtEdge(face, shapes, base = face, open = []) {
  const ends = shapes.map((s) => atEdge(face, s)), is = shapes.map((s, i) => !!ends[i] && isAcross(endsAt(s, ends[i]))), out = ends.map((x, i) => (is[i] ? x : null)), hangs = togetherIn(shapes, null);
  // end to end (a side that only crosses the edge at an angle is no end where there is a whole one)
  const alone = shapes.filter((s, i) => !is[i]), seen = new Set(), of = new Map(shapes.map((s, i) => [s, i])), at = new Map();
  for (const s of alone) {
    const i = of.get(s);
    if (!ends[i]?.some((x) => x != null)) continue;
    if (!seen.has(s)) { const its = hangs(s, alone), all = its.length > 1 ? alongEdge(face, its).loops.flat() : []; for (const x of its) { seen.add(x); at.set(x, all); } }
    const list = endsAt(s, ends[i]), whole = list.filter((x) => ends[i][x.i] <= BESIDE);
    for (const x of whole.length ? whole : list) if (at.get(s).some((e) => e.has.length && dot2(x.n, e.n) < -0.5)) (out[i] ??= ends[i].map(() => null))[x.i] = ends[i][x.i];
  }
  return betweenParts(base, shapes, ends, out, open, base !== face && ((q) => isOut(face, q)));
}
/**
 * The same (out) with what goes on because it keeps two parts of a face (base) apart: past the old edge only what goes on there does that, so the sides of shapes between two of them that would meet there go on too, but for
 * where a line ends (open). ends: atEdge's of each shape; isPast(q): whether a point is off the face those are of, false when that is base. Only sides that are on the edge, or past it, all along: with a corner, or a side that crosses the edge, the shape would be drawn out of its form.
 */
function betweenParts(base, shapes, ends, out, open, isPast) {
  const of = new Map(shapes.map((s, i) => [s, i])), all = shapes.map((s, i) => (ends[i] ? endsAt(s, ends[i]) : [])), go = out.map((x) => x && [...x]), left = new Set(shapes), hangs = togetherIn(shapes, base.gaps ?? []);
  const goesAt = (x, e) => { const k = of.get(x); return !!go[k] && all[k].some((y) => go[k][y.i] != null && isUnder(x, y, e)); }, canGo = (x) => { const k = of.get(x); return all[k].filter((y) => y.i < sidesOf(x).length && go[k]?.[y.i] == null && ends[k][y.i] <= BESIDE); };
  for (const shape of shapes) {
    if (!left.has(shape) || !canGo(shape).length) continue;
    const its = hangs(shape, left);
    for (const s of its) left.delete(s);
    if (its.length < 2 && !open.length && !isPast && new Set(all[of.get(shape)].map((y) => y.run)).size < 2) continue;   // (one at one place of the edge: the same part is on both its sides)
    const { loops, partAt } = alongEdge(base, its, open, isPast || undefined);
    for (let isMore = true; isMore;) {
      isMore = false;
      for (const loop of loops) {
        const list = loop.map((e) => ({ e, on: e.has.filter((x) => goesAt(x, e)) })), first = list.findIndex(({ e, on }) => on.length === e.has.length);
        if (first < 0) continue;
        let last = null, run = [];
        for (const { e, on } of loop.isOpen ? list : [...list.slice(first), ...list.slice(0, first + 1)]) {
          const key = on.map((x) => its.indexOf(x)).join();
          if (key !== last?.key) { last = null; run = []; }
          if (on.length < e.has.length) { if (last) run.push(e); continue; }
          if (run.length && !run.some((x) => x.isHeld) && isApart(partAt(last.e.q), partAt(e.q))) for (const x of its) {
            const k = of.get(x);
            for (const y of canGo(x)) if (run.some((z) => z.has.includes(x) && isUnder(x, y, z))) { (go[k] ??= ends[k].map(() => null))[y.i] = ends[k][y.i]; isMore = true; }
          }
          last = { key, e }; run = [];
        }
      }
    }
  }
  return go;
}
const isApart = (a, b) => !!a && !!b && a !== b;
const dot2 = (a, b) => a[0] * b[0] + a[1] * b[1];
/** Whether an end of a shape (x: of its endsAt) is at a stretch of the face's edge (alongEdge's) it covers, also one at an angle. */
function isUnder(shape, { i, n }, { q, n: out }) {
  const all = sidesOf(shape), s = all[i % all.length], t = dot2([q[0] - s.a[0], q[1] - s.a[1]], s.d);
  return i < all.length ? dot2(n, out) > 0.2 && t > -BESIDE && t < s.l + BESIDE : dot2(n, out) > 0.3 && Math.abs(t) < 1;
}
/**
 * What closed shapes have along the edge of a face: { loops: for each way round it its stretches one after the other, [{ q: a point of the face a hair in from its middle, n: the way out of the face, has: the
 * shapes there, isHeld: whether one of the lines (open) ends in it, or goes out over the edge (isPast) there: it goes on by itself }, ...] (isOpen: it does not come back to where it began), partAt: (q) -> which of the pieces
 * they and those lines cut the face into (as cutFace does) that is in, null: none }.
 */
function alongEdge(face, shapes, open = [], isPast = (q) => isOut(face, q)) {
  const border = bordersOf(face).outer.map((x) => x.e), from = new Map(border.map((e) => [`${e[0]}`, e])), to = new Map(border.map((e) => [`${e[1]}`, e])), left = new Set(border), its = shapes.map((s) => ({ s, box: boxOf(s.points), sides: sides(s.points) })), loops = [];
  const stretches = ([a, b]) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [d[1], -d[0]], at = (t) => [a[0] + t * d[0] - BESIDE * n[0], a[1] + t * d[1] - BESIDE * n[1]], o = at(0), near = its.filter((x) => !apart(x.box, boxOf([a, b]), 2 * BESIDE)), cuts = [0, l], next = [to.get(`${a}`), from.get(`${b}`)].filter(Boolean);
    if (!(l > CRACK)) return [];
    for (const list of [...near.map((x) => x.sides), open, next]) for (const [p, q] of list) {
      const [u, v] = [p, q].map((x) => dot2([x[0] - o[0], x[1] - o[1]], n)), t = u === v || u * v > 0 ? null : dot2([p[0] + (u / (u - v)) * (q[0] - p[0]) - o[0], p[1] + (u / (u - v)) * (q[1] - p[1]) - o[1]], d);
      if (t > 0 && t < l) cuts.push(t);
    }
    cuts.sort((x, y) => x - y);
    const ends = open.flatMap(([p, q]) => {   // where the lines end at it, or go out over it
      const [[r, u], [s, v]] = [p, q].map((x) => [d, n].map((w) => dot2([x[0] - a[0], x[1] - a[1]], w)));
      return Math.min(Math.abs(u), Math.abs(v)) <= BESIDE ? [[r, u], [s, v]].flatMap(([x, y]) => (Math.abs(y) <= BESIDE ? [x] : [])) : u * v < 0 ? [r + (u / (u - v)) * (s - r)].filter((x) => isPast([a[0] + x * d[0] + BESIDE * n[0], a[1] + x * d[1] + BESIDE * n[1]])) : [];
    });
    return cuts.slice(1).flatMap((t, k) => { const q = at((t + cuts[k]) / 2); return t - cuts[k] > CRACK && !isOut(face, q) ? [{ q, n, has: near.filter((x) => inRing(q, x.s.points)).map((x) => x.s), isHeld: ends.some((x) => x > cuts[k] - CRACK && x < t + CRACK) }] : []; });
  };
  const first = border.filter((e) => !border.some((x) => `${x[1]}` === `${e[0]}`));   // (where one along a slot was left out)
  for (const start of [...first, ...border]) {
    const loop = [];
    let e = start;
    for (; e && left.has(e); e = from.get(`${e[1]}`)) { left.delete(e); loop.push(...stretches(e)); }
    if (loop.length) loops.push(Object.assign(loop, { isOpen: e !== start }));
  }
  let parts = null;
  const partAt = (q) => { parts ??= sketchPieces(face.flat, [...shapes, ...open.map((points) => ({ points, closed: false }))], { within: true }).pieces; return parts.find((x) => inPiece(x, q)) ?? null; };
  return { loops, partAt };
}
/** (shape, some) -> those of some closed shapes (of all) that a shape hangs together with: that share a side with it, or lie over it, or do so with one that does; with gaps (the openings of the face, [] too) also those that only touch it in a point, or that both touch one of those. */
function togetherIn(all, gaps) {
  const holes = new Set((gaps ?? []).map((points) => ({ points }))), box = new Map([...all, ...holes].map((s) => [s, boxOf(s.points)])), ends = (a, b) => a.points.some((q) => sides(b.points).some(([c, d]) => nearestOn(q, c, d).d <= CRACK));
  const meets = (a, b) => !apart(box.get(a), box.get(b)) && ((gaps ? ends(a, b) || ends(b, a) : sharedEdge(a.points, sides(b.points).map((e) => ({ e, box: boxOf(e) }))) > CRACK) || pieceOverlap({ outline: a.points, holes: [] }, { outline: b.points, holes: [] }) > 0);
  return (shape, some) => {
    const its = new Set([shape]), left = new Set([...some, ...holes]);
    for (const a of its) { left.delete(a); for (const b of left) if (!(holes.has(a) && holes.has(b)) && meets(a, b)) { its.add(b); left.delete(b); } }
    return [...its].filter((x) => !holes.has(x));
  };
}
/** The way a corner of a closed shape points, out of it; null for one that goes into it. */
function wayOf(all, k) {
  const { d: from, n: out } = all[(k + all.length - 1) % all.length], { d: on, n } = all[k], d = [from[0] - on[0], from[1] - on[1]], l = Math.hypot(...d);
  return l > 1e-3 && d[0] * (out[0] + n[0]) + d[1] * (out[1] + n[1]) > 0 ? [d[0] / l, d[1] / l] : null;
}
/** What of a shape is at the edge of a face, as sidesAtEdge has it, also where that does not divide the face; null: nothing, or all. */
function atEdge(face, shape) {
  const { all: border, outer } = bordersOf(face), box = boxOf(shape.points);
  if (outer.every((x) => apart(x.box, box, 2 * BESIDE))) return null;   // (nowhere near it: most are)
  const round = outer.map((x) => x.e), all = sidesOf(shape);
  /** Whether a side is off the face all along (not looked at right in its corners: there another edge of the face may begin). */
  const isBeside = (s) => {
    const in_ = Math.min(2 * BESIDE, s.l / 4), from = beside(s, in_), to = beside(s, s.l - in_), its = boxOf([from, to]);
    if (isBetween(round, from) || !isOut(face, from)) return false;
    const hit = rayHit(from, s.d, border.flatMap((x) => (apart(x.box, its) ? [] : [x.e])));
    return !hit || Math.hypot(hit[0] - from[0], hit[1] - from[1]) > s.l - 2 * in_;
  };
  /** Whether a side goes over the edge where that runs nearly as it does: the end of a strip at an angle, partly past it. */
  const isOver = (s) => {
    const its = boxOf([s.a, s.b]);
    return outer.some(({ e: [a, b], box }) => {
      if (apart(box, its)) return false;
      const d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...d) || 1, off = (q) => ((q[0] - a[0]) * d[1] - (q[1] - a[1]) * d[0]) / l, hit = rayHit(s.a, s.d, [[a, b]]);
      return (s.n[0] * d[1] - s.n[1] * d[0]) / l > ALIKE && off(s.a) * off(s.b) < 0 && Math.min(Math.abs(off(s.a)), Math.abs(off(s.b))) > CRACK && !!hit;
    });
  };
  const at = all.map((s) => (isBeside(s) || isOver(s) ? farOf(face, s) : null));   // (0 for one all along the edge, but on a post of a few cm: as it will be measured then, so nothing goes on where nothing changed)
  if (!at.includes(null)) return null;
  return [...at, ...all.map((s, k) => { const d = at[k] == null && at[(k + all.length - 1) % all.length] == null ? wayOf(all, k) : null; return d && isOut(face, past(s.a, d)) ? 0 : null; })];
}
/** Whether some ends (endsAt's) say that a shape goes from edge to edge: two of them across from each other, or it is between them. */
const isAcross = (list) => list.some((s) => list.some((o) => { const turn = s.n[0] * o.n[0] + s.n[1] * o.n[1]; return turn < -0.5 || (turn < 0.9 && s.run !== o.run); }));
/** What of a shape is at the edge of a face (atEdge's): [{ i: which, n: the way it faces, run: the same for sides one after the other }, ...]. */
function endsAt(shape, ends) {
  const all = sidesOf(shape), at = ends.slice(0, all.length), tips = all.flatMap((_, k) => (ends[all.length + k] == null ? [] : [{ i: all.length + k, n: wayOf(all, k), run: -2 - k }]));
  const run = at.map((x, i) => (x == null ? -1 : at.slice(0, i).filter((y) => y == null).length)), last = run.at(-1), first = run[0];
  const runOf = (i) => (last >= 0 && first >= 0 && run[i] === last ? first : run[i]);
  return [...all.flatMap((s, i) => (at[i] == null ? [] : [{ i, n: s.n, run: runOf(i) }])), ...tips];
}
/** How far a side of a shape is from the edge of a face, where it is farthest from it (m; 0: all of it is off the face, or on its edge). */
const farOf = (face, s, edgeFrom = toEdgeOf(face)) => Math.max(0, ...looksAlong(face, s).map((t) => {
  const q = beside(s, t), to = isOut(face, q) ? null : edgeFrom(q, s.n);
  return to ? Math.hypot(to[0] - q[0], to[1] - q[1]) + BESIDE : 0;
}));
/** The way from a point of a face to its edge, over openings: (q, d: the way) -> where that is, or null. */
const toEdgeOf = (face, border = borderOf(face)) => (q, d) => { for (let to = rayHit(q, d, border); to; to = rayHit(past(to, d), d, border)) if (isOut(face, past(to, d))) return to; return null; };
const LOOKS = 9;   // places along such a side the edge is looked for from
/** Those places, along the side: evenly; where the shape has the face at none of them, over what of it is on that (only a little, of a Part in a Zone). */
function looksAlong(face, s) {
  const evenly = (from, to) => Array.from({ length: LOOKS }, (_, k) => from + ((k + 0.5) / LOOKS) * (to - from)), isOn = (t) => !isOut(face, beside(s, t, -BESIDE)), all = evenly(0, s.l);
  if (all.some(isOn)) return all;
  const a = beside(s, 0, -BESIDE), its = boxOf([a, beside(s, s.l, -BESIDE)]), cuts = bordersOf(face).all.flatMap(({ e: [p, q], box }) => {
    if (apart(box, its)) return [];
    const [u, v] = [p, q].map((x) => dot2([x[0] - a[0], x[1] - a[1]], s.n)), k = u / (u - v), t = u * v < 0 ? dot2([p[0] + k * (q[0] - p[0]) - a[0], p[1] + k * (q[1] - p[1]) - a[1]], s.d) : 0;
    return t > 0 && t < s.l ? [t] : [];
  });
  const at = [0, ...cuts.sort((x, y) => x - y), s.l], some = at.slice(1).flatMap((t, k) => (t - at[k] > CRACK && isOn((t + at[k]) / 2) ? evenly(at[k], t) : []));
  return some.length ? some : all;
}
/** Where a closed shape has its corners once those sides (at: sidesAtEdge's) are on the edge of a face that is farther away: [{ end: which side, put: [[which corner, the point], ...] }, ...], each as far as it is anywhere along it; a corner by itself the way it points. */
function sidesToEdge(face, shape, at) {
  const edgeFrom = toEdgeOf(face), all = sidesOf(shape), n = all.length, far = all.map((s, i) => { const to = at[i] == null ? 0 : farOf(face, s, edgeFrom); return to > at[i] + CRACK ? to : 0; });
  /** Corner k, where the lines of the two sides that meet there do then. */
  const corner = (k) => {
    const j = (k + n - 1) % n, p = beside(all[j], all[j].l, far[j]), q = beside(all[k], 0, far[k]), [d, e] = [all[j].d, all[k].d], turn = d[0] * e[1] - d[1] * e[0];
    if (Math.abs(turn) < 0.05) return far[j] > far[k] ? p : q;   // (as good as one line)
    const t = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / turn;
    return [p[0] + t * d[0], p[1] + t * d[1]];
  };
  const tips = all.flatMap((s, k) => {
    const way = at[n + k] == null ? null : wayOf(all, k), d = way && !isOut(face, past(s.a, way)) ? way : null, to = d && edgeFrom(s.a, d);
    return to ? [{ end: n + k, put: [[k, [to[0] + BESIDE * d[0], to[1] + BESIDE * d[1]]]] }] : [];
  });
  return [...all.flatMap((_, i) => (far[i] ? [{ end: i, put: [i, (i + 1) % n].map((k) => [k, corner(k)]) }] : [])), ...tips];
}

/** Which ends of the lines that cut a face (cutFace's, extensions: from its answer) reach its edge or go past it, drawn so or carried on, not only an opening: for each line [its first, its last]: how far (m) it was carried on, or null; for a closed one that goes from edge to edge of the whole face
 * (whole: what of it is the face, as a rule itself: a wall that ends the part cut is no edge; part: what of that Elements leave, which keep apart what is beside a shape up to one) the same for each of its sides, then of its corners, null for any other. */
export function endsAtEdge(face, lines, extensions, whole = face, part = face) {
  const round = bordersOf(face).outer.map((x) => x.e);   // (one that ends where an opening does is not at the edge)
  const shapes = lines.filter((l) => l.closed), its = sidesAtEdge(whole, shapes, part, [...lines.flatMap((l) => (l.closed ? [] : segmentsOf(l))), ...extensions]);
  return lines.map((l) => (l.closed ? its[shapes.indexOf(l)] : endsOf(l).map(({ q, d }) => {
    const at = extensions.find(([from]) => Math.hypot(from[0] - q[0], from[1] - q[1]) <= CRACK)?.[1] ?? q;
    return (isNear(at, round) || isOut(face, at)) && !isInOpening(face, past(at, d)) ? Math.hypot(at[0] - q[0], at[1] - q[1]) : null;
  })));
}

/** endsAtEdge's answer (at) for lines on a whole face, with those sides of shapes that keep two parts of one Part of it apart. part: the face of that, its: the same lines on its plane. */
export function apartOn(part, its, whole, lines, at) {
  const which = lines.flatMap((l, i) => (l.closed ? [i] : [])), [dx, dy] = [0, 1].map((k) => lines[0].points[0][k] - its[0].points[0][k]), go = betweenParts(part, which.map((i) => its[i]), which.map((i) => atEdge(whole, lines[i])), which.map((i) => at[i]), its.flatMap((l) => (l.closed ? [] : segmentsOf(l))), ([x, y]) => isOut(whole, [x + dx, y + dy]));
  return at.map((x, i) => (which.includes(i) ? go[which.indexOf(i)] : x));
}

/**
 * Where the ends of lines that reached the edge of a face (at: endsAtEdge's) go on to now it is farther away: along their last stretch, over closed shapes
 * and openings, to the edge or the open line they meet first: [{ line: which, end: 0: its first or 1: its last, put: [[which of its points, where that is
 * then], ...], isElse: whether cutFace, which stops at a shape or an opening, would not carry it on as far }, ...]. Not those it carries on by itself no
 * farther than before. Of a closed shape from edge to edge end is a side of it, or (counted on after those) a corner, that goes on to the edge (of whole, as above) as a whole.
 */
export function onToEdge(face, lines, at, whole = face) {
  const border = borderOf(face), out = [];
  const edgeFrom = toEdgeOf(face, border);
  const all = lines.flatMap((l, i) => segmentsOf(l).map((s, k) => ({ s, i, k, closed: l.closed })));
  const short = lines.flatMap((l, i) => (at[i] && !l.closed ? endsOf(l).map((e, k) => ({ ...e, i, k })).filter(({ q, d, k }) => at[i][k] != null && !isOut(face, past(q, d))) : []));
  while (short.length) {
    const { q, d, i, k, own } = short.shift(), others = all.filter((x) => x.i !== i || x.k !== own), there = others.filter((x) => isNear(q, [x.s]));
    // (another line is there already; of two that end in one point the first goes on, and the other ends in it)
    if (there.some((x) => !x.closed && !short.some((e) => e.i === x.i && isNear(e.q, [[q, q]])))) continue;
    const away = (p) => (p ? Math.hypot(p[0] - q[0], p[1] - q[1]) : Infinity), segs = (some) => some.map((x) => x.s);
    const [to] = [edgeFrom(q, d), rayHit(q, d, segs(others.filter((x) => !x.closed && !there.includes(x))))].sort((a, b) => away(a) - away(b));
    if (!to) continue;
    const isElse = there.length > 0 || isInOpening(face, q) || isNear(q, border) || Math.abs(away(rayHit(q, d, [...border, ...segs(others)])) - away(to)) > CRACK;
    if (isElse || away(to) > at[i][k] + CRACK) out.push({ line: i, end: k, put: [[k ? lines[i].points.length - 1 : 0, to]], isElse });
    all.push({ s: [q, to], i, k: -1, closed: false });
  }
  lines.forEach((l, i) => { if (l.closed && at[i]) for (const x of sidesToEdge(whole, l, at[i])) out.push({ line: i, ...x, isElse: true }); });
  return out;
}

/**
 * What becomes of the Areas on a face when it is cut anew. was: those there, [{ id, piece }]
 * (piece null: the whole face); now: the new pieces, [{ piece, area }]. For each new piece
 * { from, keep }: from, the id of the Area most of it was, or null when at most half of it was
 * any (it was not marked, so it is not now); keep: whether that Area goes on as this piece: the
 * one that is most of it.
 */
export function matchPieces(was, now) {
  const over = overlaps(was);
  const out = now.map((x) => {
    let from = null, most = 0, sum = 0;
    over(x).forEach((o, i) => {
      sum += o;
      if (o > most) { most = o; from = was[i].id; }
    });
    return sum > x.area / 2 ? { from, most, keep: false } : { from: null, most: 0, keep: false };
  });
  keepMost(out);
  return out.map(({ from, keep }) => ({ from, keep }));
}

/** How much of each piece in was ([{ piece }], null: the whole face) a new one has: over(x) -> [m², ...]. */
function overlaps(was) {
  const boxes = was.map((w) => w.piece && boxOfPiece(w.piece));
  // (as big as they are on the face)
  const more = (x) => (x.flat?.gentle ? x.area / allOf(x.piece).reduce((t, y) => t + pieceArea(y.outline, y.holes), 0) : 1);
  return (x) => { const b = boxOfPiece(x.piece), k = more(x); return was.map((w, i) => (!boxes[i] ? x.area : apart(boxes[i], b, 0) ? 0 : k * pieceOverlap(x.piece, w.piece))); };
}

const HAIR = 1e-3;   // m²: pieces that have less in common only lie beside each other
export const SEEN = 5e-3;   // m²: what a piece has more or less than before, to be told
/** How much of each new piece was which Area: for each of now ([{ piece, area }]) [{ id, part: 0 to 1 }]; was: as matchPieces and matchShapes take it. */
export function hadBefore(was, now) {
  const over = overlaps(was);
  return now.map((x) => over(x).flatMap((o, i) => (was[i].id != null && (o > HAIR || o > x.area / 2) ? [{ id: was[i].id, part: Math.min(1, o / x.area) }] : [])));
}

/** Of the new pieces of one Area ({ from, most, keep }) the one that is most of it goes on as that Area. */
function keepMost(out) {
  const best = new Map();
  for (const x of out) if (x.from != null && !(best.get(x.from)?.most >= x.most)) best.set(x.from, x);
  for (const x of best.values()) x.keep = true;
}

/**
 * The same for shapes drawn on a face: what is inside a closed shape is marked, the rest of the
 * face only where it was. was: the pieces the old lines made, [{ piece, area, at, inside, id: its
 * Area's, or null when it was not marked }], none for a face with nothing drawn on it yet; now:
 * cutFace's pieces. For each new piece { from, keep } as above, and fresh: a shape new on the face,
 * an Area to be; same: whether it is the very piece it was; less, more: whether it is smaller, or bigger. A shape moved
 * somewhere else (moved), or made another size, goes on as its Area.
 */
export function matchShapes(was, now) {
  const over = overlaps(was);
  const out = now.map((x) => {
    // inside: what it was most of, marked or not; the rest of the face: where more than half of it was marked, a shape's m² too, the Area of what was beside the shapes that has most of it
    let w = null, most = 0, sum = 0;
    over(x).forEach((o, i) => {
      if (was[i].id != null) sum += o;
      if (was[i].inside !== x.inside || (!x.inside && was[i].id == null)) return;
      if (o > most) { most = o; w = was[i]; }
    });
    if (x.inside && !(most > Math.min(x.area, w?.area ?? 0) / 2)) return { from: null, most: 0, keep: false, fresh: true };
    return { from: x.inside || sum > x.area / 2 ? w?.id ?? null : null, most, keep: false, fresh: false, same: !!w && most > Math.max(x.area, w.area) - SEEN, less: !!w && x.area < w.area - SEEN, more: !!w && x.area > w.area + SEEN };
  });
  // a shape moved away from where it was: the nearest of those drawn new (shapes before what was beside them, the big ones first); or, moved
  // into another, the piece of that which has its size
  const far = (i, w) => Math.hypot(now[i].at[0] - w.at[0], now[i].at[1] - w.at[1]);
  for (const w of [...was].sort((a, b) => b.inside - a.inside || b.area - a.area)) {
    if (w.id == null || out.some((x) => x.from === w.id)) continue;
    const free = out.flatMap((x, i) => (x.fresh ? [i] : []));
    const i = free.length ? free.reduce((a, b) => (far(b, w) < far(a, w) ? b : a)) : w.inside ? out.findIndex((x, k) => now[k].inside && x.from != null && Math.abs(now[k].area - w.area) < SEEN && out.some((y) => y !== x && y.from === x.from)) : -1;
    if (i >= 0) out[i] = { from: w.id, most: 0, keep: false, fresh: false, moved: true };
  }
  keepMost(out);
  return out.map(({ from, keep, fresh, same = false, less = false, more = false, moved = false }) => ({ from, keep, fresh, same, less, more, moved }));
}
