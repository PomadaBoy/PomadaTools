// An Area's flat face (faces.js wholeFace) cut by lines drawn on it, as a Sketch's lines cut a
// face for Zones (sketch.js sketchPieces): each piece as a face of its own, measured without the
// openings in it, and what becomes of the Areas on the face when its lines change.
// Pure: testable in Node.
import { sketchPieces, triangles, labelPoint, ringArea, pieceOverlap, inFace, nearestOn, to3 } from './sketch.js';
import { CRACK } from './split.js';

/** Whether q is inside the ring (even-odd). */
function inRing(q, ring) {
  let r = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) r = !r;
  }
  return r;
}
const sides = (ring) => ring.map((a, i) => [a, ring[(i + 1) % ring.length]]);
/** Whether q ([x, y]) is in a piece ({ outline, holes }). */
export const inPiece = (piece, q) => inRing(q, piece.outline) && !piece.holes.some((h) => inRing(q, h));

/** Which of the pieces (cutFace) q is in, or, on a line between two, nearest to within `near` (m); -1 for none. */
export function pieceAt(pieces, q, near = 0.005) {
  const at = pieces.findIndex((x) => inPiece(x.piece, q));
  if (at >= 0) return at;
  let best = -1, d = near;
  pieces.forEach((x, i) => {
    for (const ring of [x.piece.outline, ...x.piece.holes]) for (const [a, b] of sides(ring)) {
      const n = nearestOn(q, a, b).d;
      if (n < d) { d = n; best = i; }
    }
  });
  return best;
}

/** [x0, y0, x1, y1] around points. */
function boxOf(points) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
}
const apart = (a, b, gap = CRACK) => a[0] > b[2] + gap || b[0] > a[2] + gap || a[1] > b[3] + gap || b[1] > a[3] + gap;

/** How long the edges of ring run along sides ({ e: [c, d], box }; m). */
function sharedEdge(ring, list) {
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

/** Lines with the open ones' ends a hair longer: one that stops at an opening's edge reaches into it, and is carried on across it. */
function intoGaps(lines) {
  const on = (q, from) => { const d = [q[0] - from[0], q[1] - from[1]], l = Math.hypot(...d); return l > 0 ? [[q[0] + (0.01 * d[0]) / l, q[1] + (0.01 * d[1]) / l]] : []; };
  return lines.map((l) => (l.closed || l.points.length < 2 ? l : { closed: false, points: [...on(l.points[0], l.points[1]), ...l.points, ...on(l.points.at(-1), l.points.at(-2))] }));
}

/** The openings each piece has (faces.js opens): one the lines cross or stop at is divided by them too, each part going to the piece it borders most. */
function openingsOf(face, pieces, lines) {
  const out = pieces.map(() => []), plane = face.flat.plane;
  const edges = pieces.map((x) => [x.outline, ...x.holes, ...x.own].flatMap(sides).map((e) => ({ e, box: boxOf(e) })));
  const cuts = intoGaps(lines).map((l) => ({ l, box: boxOf(l.points) }));
  for (const gap of face.gaps ?? []) {
    const box = boxOf(gap), over = cuts.filter((x) => !apart(x.box, box)).map((x) => x.l);
    const of = Math.abs(ringArea(gap));
    let parts = [{ outline: gap, area: of }];
    if (over.length) {
      const { all, tris } = triangles(gap);
      parts = sketchPieces({ plane, tris: tris.map((t) => t.flatMap((i) => all[i])), edges: sides(gap).map(([a, b]) => [...a, ...b]) }, over, { within: true }).pieces;
    }
    for (const part of parts) {
      let best = 0, most = -1;
      edges.forEach((r, i) => { const n = sharedEdge(part.outline, r); if (n > most) { most = n; best = i; } });
      out[best].push({ area: part.area, of });
    }
  }
  return out;
}

/** A point well inside a piece and on the face: where its Area is found again. */
function middle(face, x) {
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
 * One piece: the lines cut nothing.
 */
export function cutFace(face, lines) {
  const r = sketchPieces(face.flat, lines, { within: true });
  const carried = [...r.lines, ...r.extensions.map((points) => ({ points, closed: false }))];
  const opens = openingsOf(face, r.pieces, carried), plane = face.flat.plane;
  const pieces = r.pieces.map((x, i) => {
    const holes = [...x.holes, ...x.own];
    return {
      ...face, area: x.area, openings: opens[i].reduce((t, o) => t + o.area, 0), opens: opens[i], whole: face, at: middle(face, x), piece: { outline: x.outline, holes },
      border: [x.outline, ...holes].flatMap(sides).map(([a, b]) => [to3(plane, a), to3(plane, b)]),
    };
  });
  return { pieces, lines: r.lines, extensions: r.extensions };
}

/**
 * What becomes of the Areas on a face when it is cut anew. was: those there, [{ id, piece }]
 * (piece null: the whole face); now: the new pieces, [{ piece, area }]. For each new piece
 * { from, keep }: from, the id of the Area most of it was, or null when at most half of it was
 * any (it was not marked, so it is not now); keep: whether that Area goes on as this piece: the
 * one that is most of it.
 */
export function matchPieces(was, now) {
  const box = ({ outline }) => {
    const xs = outline.map((q) => q[0]), ys = outline.map((q) => q[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const boxes = was.map((w) => w.piece && box(w.piece));
  const out = now.map((x) => {
    const [x0, y0, x1, y1] = box(x.piece);
    let from = null, most = 0, sum = 0;
    was.forEach((w, i) => {
      const b = boxes[i];
      const o = !b ? x.area : b[0] >= x1 || b[2] <= x0 || b[1] >= y1 || b[3] <= y0 ? 0 : pieceOverlap(x.piece, w.piece);
      sum += o;
      if (o > most) { most = o; from = w.id; }
    });
    return sum > x.area / 2 ? { from, most, keep: false } : { from: null, most: 0, keep: false };
  });
  for (const w of was) {
    const mine = out.filter((x) => x.from === w.id);
    if (mine.length) mine.reduce((a, b) => (b.most > a.most ? b : a)).keep = true;
  }
  return out.map(({ from, keep }) => ({ from, keep }));
}
