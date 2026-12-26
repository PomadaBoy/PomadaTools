// An Area's face cut by lines (src/facecut.js): the pieces add up to the face, openings go with
// the piece they are in, and the Areas there before go on as the pieces they were.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { triangles, to3, sketchPlane, ringArea } from '../src/sketch.js';
import { cutFace, hadBefore, matchPieces, matchShapes, pieceAt, inPiece } from '../src/facecut.js';

const near = (a, b, tol = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not ${b}`);
const line = (...points) => ({ points, closed: false });
const shape = (...points) => ({ points, closed: true });
const plane = sketchPlane([0, 0, 0], [0, 0, 1]);

/** A flat face as faces.js wholeFace has it: outline anticlockwise, windows anticlockwise, doors: bites the outline has already. */
function face(outline, windows = [], doors = []) {
  const holes = windows.map((w) => [...w].reverse());
  const { all, tris } = triangles(outline, holes);
  const edges = [outline, ...holes].flatMap((r) => r.map((a, i) => [...a, ...r[(i + 1) % r.length]]));
  const area = ringArea(outline) - windows.reduce((n, w) => n + ringArea(w), 0), gaps = [...windows, ...doors];
  return {
    ids: [0], id: 0, curved: false, normal: [0, 0, 1], facing: 'Side', area, gaps, openings: gaps.reduce((n, g) => n + ringArea(g), 0),
    opens: gaps.map((g) => ({ area: ringArea(g), of: ringArea(g) })),
    flat: { plane, area, edges, tris: tris.map((t) => t.flatMap((i) => all[i])) },
    border: edges.map((e) => [to3(plane, [e[0], e[1]]), to3(plane, [e[2], e[3]])]),
  };
}
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const sizes = (r) => r.pieces.map((x) => +x.area.toFixed(6));
const sum = (r, k) => r.pieces.reduce((n, x) => n + x[k], 0);
const perimeter = (x) => x.border.reduce((n, [a, b]) => n + Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), 0);

test('a wall cut across: two pieces that add up; a line short of the edge is carried on; none: one piece', () => {
  const w = face(rect(0, 0, 6, 3));
  const r = cutFace(w, [line([2, 0], [2, 3])]);
  assert.deepEqual(sizes(r), [6, 12]);
  near(perimeter(r.pieces[0]), 10);
  assert.ok(r.pieces.every((x) => x.whole === w && x.flat === w.flat && x.facing === 'Side'));
  assert.deepEqual(sizes(cutFace(w, [line([2, 0.5], [2, 2])])), [6, 12]);
  assert.deepEqual(sizes(cutFace(w, [])), [18]);
  const q = r.pieces.map((x) => x.at);
  assert.deepEqual(q.map((p) => pieceAt(r.pieces, p)), [0, 1]);
  assert.equal(pieceAt(r.pieces, [2.001, 1]) >= 0 && pieceAt(r.pieces, [2, 1]) >= 0, true, 'on the line: one of them');
  assert.equal(pieceAt(r.pieces, [7, 1]), -1);
});

test('a closed shape: what of it is on the face, and the rest around it', () => {
  const w = face(rect(0, 0, 6, 3));
  const inside = cutFace(w, [shape(...rect(1, 1, 3, 2))]);
  assert.deepEqual(sizes(inside), [2, 16]);
  assert.equal(inside.pieces[1].piece.holes.length, 1);
  assert.equal(inPiece(inside.pieces[1].piece, [2, 1.5]), false);
  assert.deepEqual(sizes(cutFace(w, [shape(...rect(5, 1, 9, 2))])), [1, 17], 'past the face: only what is on it');
});

test('openings: a window whole in a piece is its own, one cut by the line is shared, a door too', () => {
  const window = rect(1, 1, 2, 2), whole = cutFace(face(rect(0, 0, 6, 3), [window]), [line([3, 0], [3, 3])]);
  assert.deepEqual(whole.pieces.map((x) => [+x.area.toFixed(6), +x.openings.toFixed(6)]), [[8, 1], [9, 0]]);
  assert.equal(whole.pieces[0].piece.holes.length, 1, 'left out of what is drawn');
  const w = face(rect(0, 0, 6, 3), [window]);
  const through = cutFace(w, [line([1.25, 0], [1.25, 3])]);
  assert.deepEqual(through.pieces.map((x) => [+x.area.toFixed(6), +x.openings.toFixed(6)]), [[3.5, 0.25], [13.5, 0.75]]);
  near(sum(through, 'area'), w.area);
  near(sum(through, 'openings'), w.openings);
  assert.deepEqual(through.pieces.map((x) => x.opens.map((o) => [+o.area.toFixed(6), +o.of.toFixed(6)])), [[[0.25, 1]], [[0.75, 1]]], 'each part knows how big the whole window is');
  // a door 1 × 2 from 3 to 4 in the bottom edge
  const d = face([[0, 0], [3, 0], [3, 2], [4, 2], [4, 0], [6, 0], [6, 3], [0, 3]], [], [rect(3, 0, 4, 2)]);
  const at = cutFace(d, [line([2, 0], [2, 3])]);
  assert.deepEqual(at.pieces.map((x) => [+x.area.toFixed(6), +x.openings.toFixed(6)]), [[6, 0], [10, 2]]);
  // a line that stops at the door's head divides the door too, as if it went on
  for (const from of [[3.5, 2], [3.5, 2.4]]) {
    const mid = cutFace(d, [line(from, [3.5, 3])]);
    assert.deepEqual(mid.pieces.map((x) => [+x.area.toFixed(6), +x.openings.toFixed(6)]), [[6.5, 1], [9.5, 1]]);
  }
});

test('pieces that only an opening divides, no line, are in one cell; an opening the lines cross is in the cells on both sides of them', () => {
  const plane = { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 0, -1] }, hole = [[4, 2], [6, 2], [6, 8], [4, 8]], ring = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const { all, tris } = triangles(ring, [hole]), edge = (r) => r.map((a, i) => [...a, ...r[(i + 1) % r.length]]);
  const face = { flat: { plane, tris: tris.map((t) => t.flatMap((i) => all[i])), edges: [...edge(ring), ...edge(hole)], area: 88 }, area: 88, gaps: [Object.assign(hole, { of: 12 })] };
  const cut = (...lines) => cutFace(face, lines.map((points) => ({ points, closed: points.length > 2 }))).pieces, cells = (pieces) => pieces.map((x) => [Math.round(x.area), pieces.findIndex((y) => y.cell === x.cell)]);
  assert.deepEqual(cells(cut([[0, 3], [10, 3]], [[0, 7], [10, 7]])).sort(), [[16, 0], [16, 0], [28, 2], [28, 3]]);
  assert.deepEqual(cells(cut([[3, 3], [7, 3], [7, 7], [3, 7]])), [[4, 0], [4, 0], [80, 2]]);
  assert.deepEqual(cells(cut([[0, 4], [10, 4]])).map((x) => x[1]), [0, 1]);   // (a line along the opening's edge)
  assert.deepEqual(cells(cut([[0, 3], [10, 3]], [[0, 7], [10, 7]], [[5, 0], [5, 10]])).map((x) => x[1]), [0, 1, 2, 3, 4, 5]);   // (a line through the opening, between the two)
});

test('the point kept for a piece is in it and on the face, whatever its shape', () => {
  const ring = cutFace(face(rect(0, 0, 6, 6)), [shape(...rect(1, 1, 5, 5))]);
  const l = cutFace(face([[0, 0], [6, 0], [6, 1], [1, 1], [1, 6], [0, 6]]), [line([3, 0], [3, 1])]);
  const w = cutFace(face(rect(0, 0, 4, 3), [rect(0.5, 0.5, 3.5, 2.5)]), [line([2, 0], [2, 3])]);
  for (const r of [ring, l, w]) for (const x of r.pieces) assert.ok(inPiece(x.piece, x.at), JSON.stringify(x.at));
  assert.equal(w.pieces.length, 2);
});

test('cut anew: a piece most of which was an Area goes on as it, the rest of it as new ones; unmarked stays so', () => {
  const w = face(rect(0, 0, 6, 3)), cut = (...lines) => cutFace(w, lines).pieces;
  // the whole face cut in two: the bigger piece is the Area, the other new from it
  assert.deepEqual(matchPieces([{ id: 'a1', piece: null }], cut(line([2, 0], [2, 3]))), [{ from: 'a1', keep: false }, { from: 'a1', keep: true }]);
  // the line moved: each its own; the left one taken off before: still not marked
  const [left, right] = cut(line([2, 0], [2, 3])), moved = cut(line([2.5, 0], [2.5, 3]));
  assert.deepEqual(matchPieces([{ id: 'a1', piece: right.piece }, { id: 'a2', piece: left.piece }], moved), [{ from: 'a2', keep: true }, { from: 'a1', keep: true }]);
  assert.deepEqual(matchPieces([{ id: 'a1', piece: right.piece }], moved), [{ from: null, keep: false }, { from: 'a1', keep: true }]);
  // the lines gone: one Area again, the bigger one's
  assert.deepEqual(matchPieces([{ id: 'a1', piece: right.piece }, { id: 'a2', piece: left.piece }], cut()), [{ from: 'a1', keep: true }]);
  // one of two cut once more
  const three = cut(line([2, 0], [2, 3]), line([2, 1], [6, 1]));
  const got = matchPieces([{ id: 'a1', piece: right.piece }, { id: 'a2', piece: left.piece }], three);
  assert.deepEqual(three.map((x, i) => [+x.area.toFixed(3), got[i].from, got[i].keep]), [[4, 'a1', false], [6, 'a2', true], [8, 'a1', true]]);
});

test('shapes drawn: what is inside is marked and nothing else; drawn anew each goes on as its Area', () => {
  const w = face(rect(0, 0, 12, 3)), cut = (...lines) => cutFace(w, lines).pieces;
  const one = shape(...rect(1, 1, 3, 2)), two = shape(...rect(5, 0.5, 7, 2.5));
  const says = (was, now) => matchShapes(was, now).map((x) => x.from ?? (x.fresh ? 'new' : '-'));
  /** The pieces with the ids of their Areas, as the page has them for the next drawing. */
  const marked = (pieces, ids) => pieces.map((x, i) => ({ ...x, id: ids[i] }));
  const first = cut(one, two);   // 2 and 4 m², and 30 around them
  assert.deepEqual(first.map((x) => [+x.area.toFixed(6), x.inside]), [[2, true], [4, true], [30, false]]);
  assert.deepEqual(says([], first), ['new', 'new', '-']);
  assert.deepEqual(says([], cut(line([2, 0], [2, 3]))), ['-', '-'], 'a line closes nothing');
  assert.deepEqual(says([], cut(one, line([2, 0], [2, 3]))), ['new', 'new', '-', '-'], 'and divides a shape');
  assert.deepEqual(says([], cut(shape(...rect(-1, -1, 13, 4)))), ['new'], 'past the face all round: all of it');
  const was = marked(first, ['a1', 'a2', null]);
  assert.deepEqual(says(was, first), ['a1', 'a2', '-']);
  // bigger, smaller, moved away: the same Areas; one more is new; one gone is gone
  assert.deepEqual(says(was, cut(shape(...rect(0.5, 0, 3.5, 3)), shape(...rect(5, 0.5, 5.5, 1)))), ['a2', '-', 'a1', '-']);
  const moved = matchShapes(was, cut(shape(...rect(9, 1, 11, 2)), two));
  assert.deepEqual(moved.map((x) => [x.from, x.keep, x.fresh]), [['a1', true, false], ['a2', true, false], [null, false, false]]);
  assert.deepEqual(says(was, cut(one, two, shape(...rect(9, 1, 9.5, 2)))), ['new', 'a1', 'a2', '-']);
  assert.deepEqual(says(was, cut(two)), ['a2', '-']);
  // divided by a line: the bigger part goes on, the other is part of it
  const parted = matchShapes(was, cut(one, two, line([1.5, 1], [1.5, 2])));
  assert.deepEqual(parted.slice(0, 2).map((x) => [x.from, x.keep]), [['a1', false], ['a1', true]]);
  // one taken off stays off; the face around, marked too, stays marked however much of it a shape takes
  assert.deepEqual(says(marked(first, [null, 'a2', null]), cut(shape(...rect(1, 1, 3.5, 2)), two)), ['-', 'a2', '-']);
  assert.deepEqual(says(marked(first, ['a1', 'a2', 'a3']), cut(one, shape(...rect(4, 0, 11, 3)))), ['a1', 'a3', 'a3', 'a2']);
  assert.deepEqual(says(marked(first, [null, 'a2', null]), cut(shape(...rect(0.5, 0.25, 4.5, 2.75)), two)), ['a2', '-', '-'], 'made much bigger too');
  // two drawn new for one that is gone: the nearer goes on as it
  assert.deepEqual(says(was, cut(two, shape(...rect(3.5, 1, 4.5, 2)), shape(...rect(9, 1, 10.5, 2)))), ['a1', 'new', 'a2', '-']);
  assert.deepEqual(says(was, cut(two, shape(...rect(3.5, 1, 5, 2)), shape(...rect(9, 1, 10, 2)))), ['new', 'a1', 'a2', '-']);
  // the face around two shapes across it, a part of it marked: less than half of what is around the next
  const across = marked(cut(shape(...rect(5, 0, 5.5, 3)), shape(...rect(8.5, 0, 9, 3))), [null, null, null, null, 'a1']);
  assert.deepEqual(across.map((x) => +x.area.toFixed(6)), [1.5, 1.5, 9, 9, 15]);
  assert.deepEqual(says(across, cut(shape(...rect(6, 1, 7, 2)))), ['a1', '-']);
  // a big shape made small: the face it leaves is not marked
  const big = marked(cut(shape(...rect(0, 0, 10, 3))), [null, 'a1']);
  assert.deepEqual(big.map((x) => x.inside), [false, true]);
  assert.deepEqual(says(big, cut(shape(...rect(0, 0, 3, 3)))), ['a1', '-']);
  // but where it was marked, it stays marked: that Area has what the shape leaves
  assert.deepEqual(says(big.map((x) => ({ ...x, id: x.id ?? 'a2' })), cut(shape(...rect(0, 0, 3, 3)))), ['a1', 'a2']);
  // what is the very piece it was, less, more, moved
  const how = (was, now) => matchShapes(was, now).map((x) => ['same', 'less', 'more', 'moved', 'fresh'].filter((k) => x[k]).join());
  const all = marked(first, ['a1', 'a2', 'a3']);
  assert.deepEqual(how(all, first), ['same', 'same', 'same']);
  assert.deepEqual(how(all, cut(one, two, shape(...rect(9, 1, 9.5, 2)))), ['fresh', 'same', 'same', 'less']);
  assert.deepEqual(how(all, cut(shape(...rect(1, 1, 2, 2)), two)), ['less', 'same', 'more']);
  assert.deepEqual(how(all, cut(shape(...rect(9, 1, 11, 2)), two)), ['moved', 'same', '']);
  // two moved: a shape goes before what was beside it, a big one before a small one
  const bits = marked(cut(shape(...rect(1, 1, 3, 3)), shape(...rect(5, 0, 5.2, 3))), ['a1', 'a2', 'a3', 'a4']);
  assert.deepEqual(bits.map((x) => +x.area.toFixed(6)), [0.6, 4, 11, 20.4]);
  assert.deepEqual(says(bits, cut(shape(...rect(8, 0.5, 10, 2.5)))), ['a2', 'a4']);
});

test('how much of each new piece was which Area: all of one, some of two, none of what was not marked, not a hair of the one beside it', () => {
  const w = face(rect(0, 0, 6, 3)), cut = (...lines) => cutFace(w, lines).pieces, sorted = (l) => l.map((x) => x.map((h) => [h.id, +h.part.toFixed(6)]));
  const [left, right] = cut(line([2, 0], [2, 3])), was = [{ id: 'a1', piece: right.piece }, { id: 'a2', piece: left.piece }];   // 12 and 6 m²
  assert.deepEqual(sorted(hadBefore([{ id: 'a1', piece: null }], [left, right])), [[['a1', 1]], [['a1', 1]]]);
  assert.deepEqual(sorted(hadBefore(was, [left, right])), [[['a2', 1]], [['a1', 1]]]);
  // the line moved from 2 to 3 m: the left piece has 6 of its 9 m² from a2 and 3 from a1
  assert.deepEqual(sorted(hadBefore(was, cut(line([3, 0], [3, 3]))).map((x) => [...x].sort((p, q) => q.part - p.part))).sort((p, q) => q.length - p.length), [[['a2', 0.666667], ['a1', 0.333333]], [['a1', 1]]]);
  assert.deepEqual(sorted(hadBefore([{ id: null, piece: left.piece }, was[0]], cut())), [[['a1', 0.666667]]]);
});
