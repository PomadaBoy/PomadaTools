// An Area's face cut by lines (src/facecut.js): the pieces add up to the face, openings go with
// the piece they are in, and the Areas there before go on as the pieces they were.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { triangles, to3, sketchPlane, ringArea } from '../src/sketch.js';
import { cutFace, matchPieces, pieceAt, inPiece } from '../src/facecut.js';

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
