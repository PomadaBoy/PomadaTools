// Areas cut by the other bodies of their own Element (issue 104): a pier on its footing, a wall through a slab, in one Element as in two. In Node, on the card with a
// stand-in for the page (areas-card.mjs), on made-up solids. The numbers are worked out by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Matrix4 } from 'three';
import { box, prism } from './rooms-sample.mjs';
import { bodiesOf, solidOf } from '../src/split.js';
import { BY, inBodies, moved, scene, slabOf, SPLIT, zone } from './areas-card.mjs';
import { dice } from './areas-tools.mjs';
import { arch, crossfall, deck as curved, even } from './gentle-sample.mjs';

const body = (...at) => ({ name: 'slab', category: 'Floors', solid: box(...at) });
/** One Element of these bodies, or each an Element of its own (the first is clicked). */
const asOne = (...bodies) => [inBodies(...bodies)], asMany = (...bodies) => bodies.map((b, i) => (i ? { ...b, name: `other ${i}` } : b));
/** A box whose top is in two halves, the sides not: a corner of each half lies on the middle of a side's edge. */
function cracked(...at) {
  const { positions: p, normals: n } = box(...at), [x0, , z0, x1, y1, z1] = at, x = (x0 + x1) / 2, keep = Array.from({ length: n.length / 9 }, (_, f) => f).filter((f) => n[9 * f + 1] < 0.5), all = (list) => keep.flatMap((f) => [...list.subarray(9 * f, 9 * f + 9)]);
  const top = [[x0, x], [x, x1]].flatMap(([a, b]) => [[a, z0], [b, z1], [b, z0], [a, z0], [a, z1], [b, z1]]).flatMap(([u, v]) => [u, y1, v]), positions = new Float32Array([...all(p), ...top]);
  return { name: 'slab', category: 'Floors', solid: { positions, normals: new Float32Array([...all(n), ...top.map((_, i) => +(i % 3 === 1))]), indices: Uint32Array.from({ length: positions.length / 3 }, (_, i) => i) } };
}
const UP = [0, 1, 0], DOWN = [0, -1, 0], OUT = [0, 0, 1];
const m2 = (o) => o.now().map((x) => x[1]);
/** What a click gives with Cut by elements: m² of what it marked, null for nothing; spots covered and openings in it. */
async function clicked(solids, at, n, { put = null, on = 'slab' } = {}) {
  const o = await scene(solids);
  if (put) await o.place(...put);
  o.clickAt(at, n, { ...BY, on });
  return m2(o)[0] ?? null;
}

const footing = body(0, 0, 0, 6, 1, 5), column = body(2, 1, 1.75, 4, 6, 3.25);
const wall = body(1, 0, 1, 5, 5, 1.5), deck = body(0, 1, 0, 6, 1.6, 3);

test('a column on its footing, a wall through a slab: what the other body covers is not marked', async () => {
  for (const put of [null, [[120, 3, -40], 0], [[5, 0, 7], 33]]) {   // also in a File moved, and turned
    assert.equal(await clicked(asOne(footing, column), [0.5, 1, 0.5], UP, { put }), 27, 'the footing’s top');
    assert.equal(await clicked(asOne(footing, column), [3, 1, 2], DOWN, { put }), null, 'the column’s underside');
    assert.equal(await clicked(asOne(footing, column), [3, 3, 3.25], OUT, { put }), 7.5 + 2.5, 'a side of the column: all of it');
    assert.equal(await clicked(asOne(wall, deck), [3, 4, 1.5], OUT, { put }), 13.6, 'the wall above the slab');
    assert.equal(await clicked(asOne(wall, deck), [3, 0.5, 1.5], OUT, { put }), 4, 'and below it');
    assert.equal(await clicked(asOne(deck, wall), [0.5, 1.6, 0.5], UP, { put }), 16, 'the slab’s top');
  }
});

test('a mirrored Element, its shape wound as it was: the same m²', async () => {
  const matrix = new Matrix4().makeScale(-1, 1, 1), flipped = (bodies) => bodies.map((b) => ({ ...b, matrix }));
  for (const put of [null, [[5, 0, 7], 33]]) {
    assert.equal(await clicked(flipped(asOne(footing, column)), [-0.5, 1, 0.5], UP, { put }), 27, 'the footing’s top');
    assert.equal(await clicked(flipped(asOne(footing, column)), [-3, 1, 2], DOWN, { put }), null, 'the column’s underside');
    assert.equal(await clicked(flipped(asOne(wall, deck)), [-3, 4, 1.5], OUT, { put }), 13.6, 'the wall above the slab');
    assert.equal(await clicked(flipped(asOne(deck, wall)), [-0.5, 1.6, 0.5], UP, { put }), 16, 'the slab’s top');
  }
});

test('Full face has all of it, and a place that is covered says by what', async () => {
  const o = await scene(asOne(footing, column));
  o.clickAt([3, 1, 2], DOWN, BY);
  assert.deepEqual(m2(o), []);
  o.clickAt([0.5, 1, 0.5], UP);
  assert.deepEqual(m2(o), [30]);
  o.by('a1');
  assert.deepEqual(m2(o), [27]);
  assert.deepEqual([o.items.all[0].m.covered, o.items.all[0].m.openings].map((x) => Math.round(100 * x) / 100), [3, 0], 'covered by elements, no opening');
  o.undo();
  assert.deepEqual(m2(o), [30]);
});

test('bodies that only touch, or go into each other by 1 mm, by 1 m: as two Elements', async () => {
  const footing = body(0, -1, 0, 6, 1, 5);
  for (const deep of [0, 0.001, 0.4, 1]) {
    const high = body(2, 1 - deep, 1.75, 4, 6, 3.25), said = `${deep} m deep`;
    for (const as of [asOne, asMany]) assert.equal(await clicked(as(footing, high), [0.5, 1, 0.5], UP), 27, said);
    assert.equal(await clicked(asOne(high, footing), [3, 1 - deep, 2], DOWN), null, `${said}, the underside`);
  }
});

test('bodies that share corners and edges, three over each other, one inside another', async () => {
  const block = body(0, 0, 0, 2, 1, 1.5), same = body(0, 1, 0, 2, 6, 1.5), corner = body(0, 1, 0, 1, 3, 1);
  assert.equal(await clicked(asOne(block, same), [1, 1, 1], UP), null, 'as wide as what it stands on');
  assert.equal(await clicked(asOne(block, same), [1, 1, 1], DOWN), null);
  assert.equal(await clicked(asOne(block, same), [1, 0.5, 1.5], OUT), 12, 'their sides in one plane: one face, all of it');
  assert.equal(await clicked(asOne(block, corner), [1.5, 1, 1.2], UP), 2, 'in its corner');
  const a = body(0, 0, 0, 6, 1, 5), b = body(1, 0.5, 1, 5, 3, 4), c = body(2, 0.2, 1.5, 4, 5, 3.5);
  for (const as of [asOne, asMany]) assert.deepEqual([await clicked(as(a, b, c), [0.5, 1, 0.5], UP), await clicked(as(b, a, c), [1.5, 3, 1.2], UP)], [18, 8]);
  for (const [first, y] of [[b, 0.5], [c, 0.2]]) assert.equal(await clicked(asOne(first, ...[a, b, c].filter((x) => x !== first)), [3, y, 2], DOWN), null);
  const inner = body(2, 0.3, 2, 3, 0.7, 3);
  assert.equal(await clicked(asOne(footing, inner), [0.5, 1, 0.5], UP), 30, 'nothing of the outer one is covered');
  for (const [at, n] of [[[2.5, 0.7, 2.5], UP], [[2.5, 0.3, 2.5], DOWN], [[2.5, 0.5, 3], OUT]]) assert.equal(await clicked(asOne(inner, footing), at, n), null, 'all of the inner one is');
});

test('a hollow, a niche, a groove and a slot of one body are not covered by it, however far Elements cut', async () => {
  const far = body(20, 0, 0, 21, 1, 1), nearBy = async (solids, at, n) => { const o = await scene(solids); o.areas.setNear(0.05); o.clickAt(at, n, BY); return m2(o)[0] ?? null; };
  // a slab with a groove of 8 mm in its top, 0.5 m deep, one of 20 mm at a slant, and a slot right through
  const comb = { ...footing, solid: prism([[0, 0], [6, 0], [6, 1], [4.1, 1], [3.6, 0.5], [3.58, 0.5], [4.08, 1], [2.008, 1], [2.008, 0.5], [2, 0.5], [2, 1], [0, 1]], [], 0, 5) };
  for (const others of [[], [far]]) {
    assert.equal(await nearBy(asOne(comb, ...others), [2, 0.75, 2], [1, 0, 0]), 2.5, 'a side of the groove');
    assert.equal(await nearBy(asOne(comb, ...others), [1, 1, 2], UP), 10, 'the top beside it');
    assert.equal(await nearBy(asOne(comb, ...others), [5, 1, 2], UP), 9.5, 'the top beside the slanted one');
    const slot = slabOf([0, 0, 10, 10], [[3, 3, 3.01, 6]]);
    assert.equal(await nearBy(asOne(slot, ...others), [3, 1, 4], [1, 0, 0]), 6, 'a side of the slot');
  }
  // a hollow in a block (a box girder), and a body standing in it
  const hole = { ...footing, solid: (({ positions, normals, indices }) => ({ positions, normals: normals.map((x) => -x), indices: indices.map((_, i) => indices[i - (i % 3) + [0, 2, 1][i % 3]]) }))(box(1, 0.2, 1, 5, 0.9, 4)) };
  for (const others of [[], [far]]) assert.equal(await nearBy(asOne(footing, hole, ...others), [3, 0.2, 2], UP), 12, 'the floor of the hollow');
  assert.equal(await nearBy(asOne(footing, hole, body(2, 0.2, 2, 3, 0.6, 3)), [1.5, 0.2, 1.5], UP), 11, 'and with a body on it');
});

test('two bodies with a gap cover each other from as near as Elements do', async () => {
  for (const as of [asOne, asMany]) for (const [gap, m] of [[0.008, 27], [0.02, 30]]) assert.equal(await clicked(as(footing, body(2, 1 + gap, 1.75, 4, 6, 3.25)), [0.5, 1, 0.5], UP), m, `${gap} m`);
});

test('a hole through both, and slightly curved tops with a body on them: as two Elements', async () => {
  const holed = slabOf([0, 0, 6, 5], [[2, 2, 3, 3]]), plate = { ...slabOf([1, 1, 5, 5], [[2, 2, 3, 3]]) };
  for (const as of [asOne, asMany]) assert.equal(await clicked(as(holed, ...moved([plate], 0, 2)), [0.5, 2, 0.5], UP), 14);
  for (const h of [arch(2000), crossfall(-0.02, 0.02)]) {
    const top = curved(even(40, 40), even(10, 10), h, { deep: 1 }), post = body(18, 0.3, 4.5, 20, 5, 6), o = await scene(asOne(top, post)), p = await scene(asMany(top, post));
    for (const x of [o, p]) x.clickAt([10, h(10, 2), 2], UP, BY);
    assert.ok(Math.abs(m2(o)[0] - 397) < 0.1, `${m2(o)}`);
    assert.deepEqual(m2(o), m2(p));
    const under = await scene(asOne(post, top));
    under.clickAt([19, 0.3, 5], DOWN, BY);
    assert.deepEqual(m2(under), [], 'the post’s foot, in the deck');
  }
});

test('with Zones: covered by a Part in the same one and in the next; split at them', async () => {
  const all = asOne(footing, column), half = [zone(-1, 11, -1, 2.5)], low = [{ kind: 'box', min: [-1, -1, -1], max: [7, 1, 6], angle: 0 }];
  let o = await scene(all, half);
  o.clickAt([0.5, 1, 0.5], UP, BY);
  assert.deepEqual(m2(o), [15 - 1.5], 'the Part with half of the column on it');
  o.clickAt([0.5, 1, 4.5], UP, BY);
  assert.deepEqual(m2(o), [13.5, 13.5]);
  o = await scene(all, half);
  o.clickAt([0.5, 1, 0.5], UP, SPLIT);
  assert.equal(m2(o).reduce((a, b) => a + b, 0), 27);
  o = await scene(all, low);
  o.clickAt([0.5, 1, 0.5], UP, BY);
  assert.deepEqual(m2(o), [27], 'the column is in the next one');
  // what the Zone cut is no face of a body: nothing covers it
  o = await scene(asOne(footing, body(2, 0, 2.4, 4, 1, 2.45)), half);
  const full = await scene(asOne(footing, body(2, 0, 2.4, 4, 1, 2.45)), half);
  o.clickAt([0.5, 0.5, 2.5], OUT, BY); full.clickAt([0.5, 0.5, 2.5], OUT);
  assert.deepEqual(m2(o), m2(full));
});

test('a newer version, Save file and opened again, Undo: the same m²', async () => {
  const all = asOne(footing, column), o = await scene(all);
  o.clickAt([0.5, 1, 0.5], UP, BY);
  o.set({ '#a1': 54 });
  const now = o.now();
  await o.replace(moved(all, 3, 0.5, -2));
  assert.deepEqual(m2(o), [27], 'moved');
  await o.replace(asOne(footing, body(2, 1, 1.75, 4, 6, 4.25)));
  assert.deepEqual(m2(o), [25], 'the column is wider');
  await o.replace([footing]);
  assert.deepEqual(m2(o), [30], 'and gone');
  await o.replace(all);
  assert.deepEqual(m2(o), [27]);
  const again = await scene(all, [], o.saved());
  assert.deepEqual([again.now(), again.items.asOne.size, again.items.ownBodies.size], [o.now(), 0, 0]);
  o.full('a1');
  assert.deepEqual(m2(o), [30]);
  o.undo();
  assert.deepEqual(o.now(), now);
});

test('a file from before: an Area cut by Elements gets the right m², and the card is told which changed; a Full face, and one with nothing of its own on it, stay', async () => {
  const other = { ...body(4.5, 1, 0, 5, 2, 5), name: 'wall' }, o = await scene([...asOne(footing, column), other]), lone = [1, 0, 2.5];
  o.clickAt([0.5, 1, 0.5], UP, BY);
  o.clickAt(lone, DOWN, BY);
  o.areas.use('t2');
  o.clickAt([0.5, 1, 0.5], UP);
  const saved = o.saved(), then = (v, change = (a) => a) => ({ ...saved, areas: { ...saved.areas, version: v, areas: saved.areas.areas.map(change) } });
  assert.deepEqual([saved.areas.version, m2(o)], [4, [19.5, 30, 30]]);
  for (const v of [2, 3]) {
    const x = await scene([...asOne(footing, column), other], [], then(v));
    assert.deepEqual([m2(x), [...x.items.ownBodies]].map((l) => JSON.stringify(l)), [[19.5, 30, 30], [['a1', { was: 22.5, now: 19.5 }]]].map((l) => JSON.stringify(l)), `version ${v}`);
    assert.equal(x.items.asOne.size + x.items.changed.size, 0);
  }
  // found by a point that is covered now: what is left of its face has it; one covered all over is not counted, and told
  const x = await scene([...asOne(footing, column), other], [], then(3, (a) => (a.id === 'a1' ? { ...a, p: [3, -2.5, 1] } : a)));
  assert.deepEqual([m2(x), x.lost()], [[19.5, 30, 30], []]);
  const under = await scene(asOne(footing, column));
  under.clickAt([3, 1, 2], DOWN);
  const old = under.saved();
  Object.assign(old.areas, { version: 3 }).areas[0].by = 'elements';
  const y = await scene(asOne(footing, column), [], old);
  assert.deepEqual([m2(y), y.lost(), [...y.items.ownBodies.values()]], [[], ['a1'], [{ was: 3, now: 0 }]]);
});

test('two bodies with their tops in one plane, one partly in the other: what both have goes to the Area marked first, as with two Elements; with Full face both have it', async () => {
  const a = body(0, 0, 0, 4, 1, 4), b = body(2, 0, 1, 6, 1, 3);
  for (const as of [asOne, asMany]) {
    const on = as === asOne ? 'slab' : 'other 1', o = await scene(as(a, b));
    o.clickAt([1, 1, 0.5], UP, BY);
    o.clickAt([5, 1, 2], UP, { ...BY, on });
    assert.deepEqual(m2(o), [16, 4]);
    o.clickAt([1, 1, 0.5], UP, BY);
    assert.deepEqual(m2(o), [8], 'the first taken off: all of its face');
    o.clickAt([1, 1, 0.5], UP, BY);
    assert.deepEqual(m2(o).sort(), [12, 8]);
    const full = await scene(as(a, b));
    full.clickAt([1, 1, 0.5], UP);
    full.clickAt([5, 1, 2], UP, { on });
    assert.deepEqual(m2(full), [16, 8]);
    const again = await scene(as(a, b), [], o.saved());
    assert.deepEqual(again.now(), o.now());
  }
});

test('a file from before with shapes, two Areas in one shape, a Zone taken off: each is what is left of it, where it was; one with nothing left is not counted', async () => {
  const slab = body(0, 0, 0, 10, 2, 10), on = ([x0, z0, x1, z1]) => body(x0, 2, z0, x1, 3, z1), shape = (...r) => [[[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]], drawn = (...r) => (o) => o.draw([9.7, 9.8], shape(...r));
  const wall_ = ([x0, z0, x1, z1]) => ({ ...on([x0, z0, x1, z1]), name: `wall ${x0} ${z0}` });
  const twice = (o) => { o.clickAt([9.35, 2, 5.6], UP, SPLIT); o.clickAt([1.85, 2, 2.35], UP, SPLIT); };
  const rows = [   // what, the slab's own walls, other Elements, what was marked, m² then, now, lost, Zones, which are told (all of them)
    ['half under a wall', [[1, 4, 4, 5]], [], drawn(0, 4, 3, 5), [3], [1], []],
    ['half under, the face cut in two', [[0, 6, 10, 6.25], [1, 4, 4, 5]], [], drawn(0, 4, 3, 5), [3], [1], []],
    ['a wall across it', [[4, 3, 10, 4]], [], drawn(4, 2, 5, 5), [3], [2], []],
    ['a wall across it and the face: the bigger piece', [[0, 5, 10, 6]], [], drawn(2, 4, 4, 7.5), [7], [3], []],
    ['all of it under a wall', [[3, 4, 4, 10]], [], drawn(3, 4, 4, 7), [3], [], ['a1']],
    ['all of it, and the rest of the face marked too', [[3, 4, 4, 10]], [], (o) => { o.clickAt([9, 2, 9], UP, BY); drawn(3, 4, 4, 7)(o); }, [97, 3], [94], ['a2']],
    ['a wall divides the rest of the face: the side its point is on', [[5, 0, 5.5, 10]], [], (o) => { o.clickAt([9, 2, 9], UP, BY); drawn(3, 4, 4, 7)(o); }, [97, 3], [45, 3], [], [], ['a1']],
    ['two Areas in one shape', [[3, 6, 10, 7], [1, 8, 3, 9]], [[6, 4, 7, 8], [2, 1, 2.5, 10]], drawn(5, 5, 8, 8), [3, 3], [2, 2], []],
    ['a Zone taken off', [[4, 0, 4.5, 4], [3, 4, 10, 5]], [[4, 8, 6, 8.5]], twice, [57.75], [51.63], [], [zone(-1, 11, -1, 4.125)]],
  ];
  for (const [what, own, others, mark, was, now, lost, zones = [], told = null] of rows) {
    // as the viewer before marked them: on the slab without its walls
    const o = await scene([slab, ...others.map(wall_)], zones);
    mark(o);
    assert.deepEqual(m2(o), was, what);
    o.set(Object.fromEntries(o.areas.list.map((a) => [`slab#${a.id}`, 60])));
    const saved = o.saved(), x = await scene([inBodies(slab, ...own.map(on)), ...others.map(wall_)], zones, { ...saved, areas: { ...saved.areas, version: 3 } });
    assert.deepEqual([m2(x), x.lost()], [now, lost], what);
    assert.equal(x.kept(), o.kept(), `${what}: the kg stay`);
    assert.deepEqual([...x.items.ownBodies.keys()].sort(), told ?? o.areas.list.map((a) => a.id).sort(), `${what}: told`);
  }
});

test('a body whose top goes on in the face, and one in the same plane: the part marked is on the face clicked', async () => {
  const foot = { ...footing, solid: prism([[-1, 0.5], [5, 0.5], [5, 1], [1, 1], [1, 3], [-1, 3]], [], -1, 2) };
  assert.equal(await clicked(asOne(body(0, 0, 0, 6, 1, 1), foot), [5.5, 1, 0.5], UP), 5, 'its upstand covers 1 m², its foot nothing');
  const plates = [body(4, 1, 2, 10, 2, 5), body(0, 1, 0, 6, 2, 6)], post = body(7, 2, 3, 8, 3, 4);
  assert.equal(await clicked(asOne(...plates, post), [9.9, 2, 4.9], UP), 17);
  assert.equal(await clicked([...asOne(...plates), { ...post, name: 'post' }], [9.9, 2, 4.9], UP), 17);
});

test('Cut by elements in the details says so when nothing stands against the face', async () => {
  const o = await scene(asOne(footing, column));
  o.clickAt([1, 0, 2.5], DOWN);
  assert.match(o.by('a1'), /Nothing stands against A1: the same m²/);
  o.clickAt([0.5, 1, 0.5], UP);
  assert.doesNotMatch(o.by('a2'), /Nothing/);
});

/** Boxes ([[x0, x1], [y0, y1], [z0, z1]]): what a click at p on the side of the first that faces along i (d: 1 or -1) has to give, m²: the squares between all their corners there that no other box is in front of, those that hang together round p. */
function byHand(boxes, p, i, d) {
  const [u, v] = [0, 1, 2].filter((k) => k !== i), [first, ...others] = boxes, front = p[i] + d * 1e-3, lines = (k) => [...new Set(boxes.flatMap((b) => b[k]))].filter((x) => x >= first[k][0] && x <= first[k][1]).sort((a, b) => a - b), U = lines(u), W = lines(v);
  const isIn = (x, [a, b]) => x > a && x < b, free = (a, b) => { const q = [U[a] + U[a + 1], W[b] + W[b + 1]].map((x) => x / 2); return !others.some((o) => isIn(front, o[i]) && isIn(q[0], o[u]) && isIn(q[1], o[v])); };
  const from = [U.findIndex((x, k) => isIn(p[u], [x, U[k + 1]])), W.findIndex((x, k) => isIn(p[v], [x, W[k + 1]]))], seen = new Set(), todo = free(...from) ? [from] : [];
  let sum = 0;
  while (todo.length) {
    const [a, b] = todo.pop();
    if (a < 0 || b < 0 || a > U.length - 2 || b > W.length - 2 || seen.has(`${a},${b}`) || !free(a, b)) continue;
    seen.add(`${a},${b}`);
    sum += (U[a + 1] - U[a]) * (W[b + 1] - W[b]);
    todo.push([a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]);
  }
  return sum;
}

test('random bodies in one Element: each side has what no other body covers', async () => {
  const { int } = dice(104);
  let some = 0, all = 0;
  for (let k = 0; k < 400; k++) {
    const boxes = Array.from({ length: int(2, 5) }, () => [0, 1, 2].map((i) => { const a = int(0, 4) + (i === 0 ? 0.137 * int(0, 1) : 0); return [a, Math.floor(a) + int(1, 4)]; })), at = [0.313, 0.271, 0.419].map((f, i) => boxes[0][i][0] + f * (boxes[0][i][1] - boxes[0][i][0]));
    const o = await scene(asOne(...boxes.map(([x, y, z]) => body(x[0], y[0], z[0], x[1], y[1], z[1]))));
    for (const i of [0, 1, 2]) for (const [e, d] of [[1, 1], [0, -1]]) {
      const p = at.map((w, j) => (j === i ? boxes[0][i][e] : w)), n = [0, 1, 2].map((j) => (j === i ? d : 0)), full = [0, 1, 2].filter((j) => j !== i).reduce((t, j) => t * (boxes[0][j][1] - boxes[0][j][0]), 1), right = byHand(boxes, p, i, d);
      for (const a of [...o.areas.list]) o.areas.remove([a.id]);
      o.update();
      o.clickAt(p, n, BY);
      if (o.items.all.length && Math.abs(o.items.all[0].whole.area - full) > 1e-5) continue;   // (with one of another body in its plane it is one face)
      const has = o.items.all[0]?.m.net ?? 0;
      assert.ok(Math.abs(has - right) < 1e-3, `${k}, along ${i} (${d}): ${has} m², by hand ${right}: ${JSON.stringify(boxes)}`);
      if (right < full - 1e-3) { some++; all += right === 0; }
    }
  }
  assert.ok(some > 500 && all > 100, `covered: ${some} of them, ${all} all over`);
});

test('the bodies of a solid: those that share corners, edges or a face told apart, a hollow with its own', () => {
  const sizes = (...bodies) => bodiesOf(solidOf([inBodies(...bodies).solid].map(({ positions, normals, indices }) => ({ positions, normals, index: indices })))).map((l) => l.length).sort((a, b) => a - b);
  const one = body(0, 0, 0, 1, 1, 1), at = (...d) => moved([one], ...d)[0];
  assert.deepEqual(sizes(one), [12]);
  for (const d of [[1, 0, 0], [1, 1, 0], [1, 1, 1], [0, 1, 0], [3, 0, 0]]) assert.deepEqual(sizes(one, at(...d)), [12, 12], `${d}`);
  assert.deepEqual(sizes(one, at(1, 0, 0), at(0, 0, 1), at(1, 0, 1)), [12, 12, 12, 12], 'four round one edge');
  assert.deepEqual(sizes(one, body(0, 0, 0, 1, 3, 1)), [12, 12], 'one in the other, from the same foot');
  for (const d of [[1, 0, 0], [0, 1, 0], [1, 1, 1]]) assert.deepEqual(sizes(cracked(0, 0, 0, 1, 1, 1), cracked(0 + d[0], d[1], d[2], 1 + d[0], 1 + d[1], 1 + d[2])), [14, 14], `with T-junctions, ${d}`);
});

test('bodies whose triangles do not share all corners (T-junctions, as road markings have), on a footing that has its own', async () => {
  const strips = [0, 1, 2].map((i) => cracked(i, 1, 0, i + 1, 1.005, 0.5));   // one beside the other, along the footing's edge
  for (const under of [footing, cracked(0, 0, 0, 6, 1, 5)]) {
    assert.equal(await clicked(asOne(under, ...strips), [5, 1, 4], UP), 28.5);
    assert.equal(await clicked(asOne(strips[1], under, strips[0], strips[2]), [1.4, 1, 0.3], DOWN), null);
  }
});
