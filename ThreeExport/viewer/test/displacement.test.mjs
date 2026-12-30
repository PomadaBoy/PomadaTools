// How an Element went in a newer Version (src/displacement.js), in Node: from points alone, no scene and no three.js. All of it worked out by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Displacements } from '../src/displacement.js';

const NONE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], X = [1, 0, 0], Y = [0, 1, 0], UP = [0, 0, 1], round = (p, by = 1e4) => p.map((v) => Math.round(v * by) / by + 0);
/** A body made of points ([x, y, z] each, in its File's own coordinates). of: the Element, another one or the same in each Version. */
const body = (points, { key = 'slab', of = {}, matrix = NONE, toOwn = (x, y, z) => [x, y, z] } = {}) => { const parts = [{ pos: Float64Array.from(points.flat()), matrix }]; return { key, of, made: parts, parts: () => parts, toOwn }; };
/** The corners of a box. */
const box = ([x0, y0, z0], [x1, y1, z1]) => [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].map((z) => [x, y, z])));
const turned = (points, deg, [cx, cy] = [0, 0]) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return points.map(([x, y, z]) => [cx + c * (x - cx) - s * (y - cy), cy + s * (x - cx) + c * (y - cy), z]); };
/** What stood in the first Version on a face (n: the way it faces), and how that went, in each of the next ones. */
function went(versions, n = UP, directions = [n, ...[X, Y, UP].filter((w) => w.join() !== n.map(Math.abs).join()).slice(0, 2)]) {
  const d = new Displacements(), [first, ...next] = versions.map((p) => body(p)), v = d.standing(first), stood = { v, face: d.lying(first, directions) };
  return next.map((b) => { d.standing(b); return { ...d.since(stood, b, n), v: d.standing(b), d, was: v }; });
}

test('how far what is on a face goes along: with both ends, with the one that went less, not where one stayed or they went apart; the face on an end with that end', () => {
  const go = (min, max, n = UP, q = [2, 3, 2]) => { const [g] = went([box([0, 0, 0], [10, 10, 2]), box(min, max)], n); assert.equal(g.sure, true); assert.deepEqual(g.way(n), n); return [round(g.line(q)), round(g.point(q))]; };
  assert.deepEqual(go([5, 0, 0], [15, 10, 2]), [[7, 3, 2], [7, 3, 2]]);
  assert.deepEqual(go([5, 0, 0], [17, 10, 2]), [[7, 3, 2], [7, 3, 2]]);
  assert.deepEqual(go([0, -1, 0], [12, 12, 2.5]), [[2, 3, 2], [2, 3, 2.5]]);
  assert.deepEqual(go([-7, 0, 0], [5, 10, 2]), [[-3, 3, 2], [-3, 3, 2]]);
  assert.deepEqual(go([0, 0, 0], [12, 10, 2], X, [10, 3, 1]), [[10, 3, 1], [12, 3, 1]]);
});

test('one at 45 degrees, wider to its own side: along its own directions, not along those of the File', () => {
  const r = Math.SQRT1_2, along = [r, r, 0], side = [-r, r, 0], at = (points) => points.map(([a, b, z]) => [100 + a * along[0] + b * side[0], 50 + a * along[1] + b * side[1], z]);
  // all of it 2 m to its side, and 2 m more there; 1.4142 = 2 / √2
  const [g] = went([at(box([-1, -5, 0], [1, 5, 2])), at(box([-1, -3, 0], [1, 9, 2]))], UP, [UP, along, side]);
  assert.deepEqual(round(g.line([100, 50, 2])), [98.5858, 51.4142, 2]);
  assert.deepEqual(round(g.way(UP)), UP);
});

test('turned: its points, its lines and the way it faces turn with it; a square by 90 degrees too, by the order of its points', () => {
  const slab = box([0, 0, 0], [10, 4, 1]), square = box([0, 0, 0], [10, 10, 1]);
  const [a] = went([slab, turned(slab, 30)], X);
  assert.deepEqual([round(a.point([10, 1, 0.5])), round(a.line([10, 1, 0.5])), round(a.way(X)), a.sure], [round(turned([[10, 1, 0.5]], 30)[0]), round(turned([[10, 1, 0.5]], 30)[0]), [0.866, 0.5, 0], true]);
  const [b] = went([square, turned(square, 90, [5, 5])]);
  assert.deepEqual([round(b.point([1, 2, 1])), round(b.way(X))], [[8, 1, 1], Y]);
  // moved too, and in one step after the other
  const [, c] = went([slab, turned(slab, 30), turned(slab, 90).map(([x, y, z]) => [x + 20, y, z + 3])], X);
  assert.deepEqual([round(c.point([10, 1, 0.5])), round(c.way(X))], [[19, 10, 3.5], Y]);
});

test('its points in another order: a square that looks as it did stands as it did, a slab goes by the smallest turn that has its look', () => {
  const square = box([0, 0, 0], [10, 10, 1]), slab = box([0, 0, 0], [10, 4, 1]), mixed = (points) => [3, 6, 0, 5, 1, 7, 4, 2].map((k) => points[k]);
  const [a] = went([square, mixed(turned(square, 90, [5, 5]))]);
  assert.equal(a.v, a.was);
  assert.deepEqual(a.point([1, 2, 1]), [1, 2, 1]);
  const [b] = went([slab, mixed(turned(slab, 30))], X);
  assert.deepEqual([round(b.point([10, 1, 0.5])), b.sure], [round(turned([[10, 1, 0.5]], 30)[0]), true]);
});

test('turned and nothing tells how: it says that it is not sure, and all goes as far as its middle', () => {
  // the same corners seen in a mirror, 20 m further: as many points as far from each other, but no turn does it
  const shape = [[0, 0, 0], [10, 0, 0], [0, 4, 0], [0, 0, 1], [6, 1, 0.5]], mirrored = shape.map(([x, y, z]) => [20 + y, x, z]);
  const [g] = went([shape, mirrored]);
  assert.equal(g.sure, false);
  assert.deepEqual(round(g.line([5, 2, 1])), [22, 5, 1]);   // the middle of its box: 5, 2 -> 22, 5
  assert.deepEqual(g.way(UP), UP);
});

test('turned and changed in one version: what is on it turns with it; longer as well, it stays with the end that moved least', () => {
  const slab = box([0, 0, 0], [10, 4, 1]), hole = box([6, 1, 0], [7, 2, 1]), slotted = [...box([0, 0, 0], [6, 4, 1]), ...box([6.5, 0, 0], [10, 4, 1])], q = [2, 3, 1], at = (p, deg, by = [0, 0, 0]) => round(turned([p], deg)[0].map((v, i) => v + by[i]));
  for (const [changed, deg, by] of [[[...slab, ...hole], 20, [0, 0, 0]], [slotted, 20, [3, 0, 0]], [[...slab, ...hole], 90, [0, 0, 0]], [slotted, -90, [3, 1, 2]], [box([0, 0, 0], [12, 4, 1]), 20, [0, 0, 0]], [box([0, 0, 0], [12, 4, 1]), 90, [5, 0, 0]]]) {
    const [g] = went([slab, turned(changed, deg).map((p) => p.map((v, i) => v + by[i]))]);
    assert.deepEqual([round(g.line(q)), round(g.point(q)), round(g.way(X))], [at(q, deg, by), at(q, deg, by), round(turned([X], deg)[0])], `${deg}`);
  }
  // longer at the other end: that went from 0, 2 to 3, -2, which is 5 m, and the far one from 10, 2 to 3, 10, which is 10.6 m: what was 2 m from the near one still is
  const [f] = went([slab, turned(box([-2, 0, 0], [10, 4, 1]), 90).map(([x, y, z]) => [x + 5, y, z])]);
  assert.deepEqual(round(f.line(q)), [2, 0, 1]);
  // both of its ends were moved, one more than the other: 1 and 3 m along it, and 20 degrees
  const [g] = went([slab, turned(box([1, 0, 0], [13, 4, 1]), 20)]);
  assert.deepEqual(round(g.line(q)), at([3, 3, 1], 20));
  // and only moved and longer: as ever, not by the corners that happen to fit
  const [h] = went([slab, box([1, 0, 0], [13, 4, 1])]);
  assert.deepEqual([round(h.line(q)), h.isDoubtful], [[3, 3, 1], false]);
});

test('changed, and two turns do it: none at all, if that is one of them; else by the order of its points where that is clear, else the smallest; to be looked at where the order says nothing', () => {
  const square = box([0, 0, 0], [8, 8, 1]), slab = box([0, 0, 0], [10, 4, 1]), hole = box([5, 3, 0], [6, 4, 1]), q = [2, 3, 1], move = (points, [x, y]) => points.map((p) => [p[0] + x, p[1] + y, p[2]]);
  const go = (was, now) => { const [g] = went([was, now]); return [round(g.point(q)), g.isDoubtful]; }, by = (deg) => round(turned([q], deg)[0]), mixed = (points) => [3, 14, 6, 9, 0, 12, 5, 11, 1, 15, 7, 10, 4, 13, 2, 8].map((k) => points[k]);
  // a slab turned by 160 degrees looks as by -20: its points in the same order, and in one that says nothing
  assert.deepEqual(go(slab, turned([...slab, ...hole], 160)), [by(160), false]);
  assert.deepEqual(go(slab, turned([...slab, ...hole], -20)), [by(-20), false]);
  assert.deepEqual(go(slab, mixed(turned([...slab, ...hole], 160, [5, 2]))), [round(turned([q], -20, [5, 2])[0]), true]);
  // a square moved by 8 looks as one turned by 90 degrees about its corner
  assert.deepEqual(go(square, turned([...square, ...hole], 90)), [[-6, 3, 1], true]);
  assert.deepEqual(go(square, move([...square, ...hole], [-8, 0])), [[-6, 3, 1], false]);
  // where it was, only longer, or longer and wider: 6 x 4 to 8 x 6 has the corners of 4 x 6 made longer
  assert.deepEqual(go(square, box([0, 0, 0], [10, 8, 1])), [q, false]);
  assert.deepEqual(go(box([0, 0, 0], [6, 4, 1]), box([0, 0, 0], [8, 6, 1])), [q, false]);
  // moved too, by 3 m: to be looked at. But turned by 90 degrees and 2 m longer it is 4 x 8: 2, 3 -> -3, 2
  assert.deepEqual(go(box([0, 0, 0], [6, 4, 1]), box([3, 0, 0], [11, 6, 1])), [[5, 3, 1], true]);
  assert.deepEqual(go(box([0, 0, 0], [6, 4, 1]), turned(box([0, 0, 0], [8, 4, 1]), 90)), [[-3, 2, 1], false]);
  // turned and moved back: as it was, nothing to look at
  const back = went([slab, turned([...slab, ...hole], 20), slab]).at(-1);
  assert.deepEqual([round(back.point(q), 1e9), back.sure], [q, true]);
});

test('a bigger slab, two of whose corners happen to be as far from each other as two of the old one: not turned', () => {
  // 10 x 10 to 10.7 x 10.8, with an opening: from its corner at 3, 0.8 to that of the slab at 10.7, 7.1803 it is 10 m
  const x = 10.7, y = 0.8 + Math.sqrt(100 - 7.7 ** 2), [g] = went([box([0, 0, 0], [10, 10, 2]), [...box([0, 0, 0], [x, 10.8, 2]), ...box([3, 0.8, 0], [3.5, 4.4, 2]), [x, y, 0], [x, y, 2]]]);
  assert.deepEqual([round(g.line([2, 3, 2])), round(g.way(X)), g.isDoubtful], [[2, 3, 2], X, false]);
});

test('a Version that is back: it stands as it did, and all is where it was, to the last digit; after a turn too', () => {
  const slab = box([0, 0, 0], [10, 4, 1]), moved = slab.map(([x, y, z]) => [x + 5, y, z]), longer = box([5, 0, 0], [17, 4, 1]), q = [2, 3, 1];
  for (const list of [[slab, moved, slab], [slab, moved, longer, slab], [slab, turned(slab, 30), slab], [slab, moved, turned(moved, 30), turned(moved, 30).map(([x, y, z]) => [x, y + 7, z]), slab]]) {
    const { d, v, was, point, line, way, sure } = went(list).at(-1);
    assert.ok(d.isSame(v, was));
    assert.deepEqual([round(point(q), 1e9), line(q), round(way(UP), 1e9), sure], [q, q, UP, true]);
  }
  const [there, back] = went([slab, moved, slab]);
  assert.ok(!back.d.isSame(there.v, back.v));
  // the very same answer while nothing changed, also when its shape was made anew, or has an opening more
  const d = new Displacements(), of = {}, v = d.standing(body(slab, { of }));
  assert.equal(d.standing(body(slab, { of })), v);
  assert.equal(d.standing(body([...slab, [3, 3, 0], [3, 3, 1]], { of })), v);
  assert.equal(d.last('slab'), v);
  assert.equal(d.last('another'), undefined);
  assert.deepEqual([d.size, [...d.keys()]], [1, ['slab']]);
});

test('as far along it as a point was: for one that is longer; none for one that was turned', () => {
  const slab = box([0, 0, 0], [10, 4, 1]);
  assert.deepEqual(went([slab, box([20, 0, 0], [40, 4, 2])])[0].asFar([5, 1, 1]), [30, 1, 2]);
  assert.equal(went([slab, turned(slab, 30)])[0].asFar([5, 1, 1]), null);
});

test('only the middle known of where it was: as far as that went, or not at all; and whether it is there still', () => {
  const d = new Displacements(), b = body(box([20, 0, 0], [30, 4, 1])), go = d.sinceAt([5, 2, 0.5], b, UP, false), stays = d.sinceAt([5, 2, 0.5], b, UP, true), v = d.standing(b);
  assert.deepEqual([go.point([1, 1, 1]), go.line([1, 1, 1]), go.sure, go.asFar([1, 1, 1])], [[21, 1, 1], [21, 1, 1], true, null]);
  assert.deepEqual(stays.point([1, 1, 1]), [1, 1, 1]);
  assert.deepEqual([d.isAt(v, [25, 2, 0.5]), d.isAt(v, [25.00005, 2, 0.5]), d.isAt(v, [25.001, 2, 0.5])], [true, true, false]);
  assert.deepEqual([d.middle(b), d.middleOf(v)], [[25, 2, 0.5], [25, 2, 0.5]]);
});

test('in the File\'s own coordinates: one stands as it did wherever its File is, and whatever its shape is kept in', () => {
  const slab = box([0, 0, 0], [10, 4, 1]), d = new Displacements(), v = d.standing(body(slab));
  // kept 100 m to the side and with y up, laid 100 m back by its matrix, and z up by toOwn
  const other = body(slab.map(([x, y, z]) => [x + 100, z, -y]), { matrix: [...NONE.slice(0, 12), -100, 0, 0, 1], toOwn: (x, y, z) => [x, -z, y] });
  assert.equal(d.standing(other), v);
});
