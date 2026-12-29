// A newer version that turns or moves an Element and changes it too (issue 85), in Node: the card itself with a stand-in for the page (areas-card.mjs). The
// wall: a quarter of a round of 5 m, 0.3 m thick, 3 m high. The slab: 10 x 6 m, 2 m thick, with a shape of 2 x 2 m on its top, 1 m from two edges.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inBodies, near, rect, scene, slabOf } from './areas-card.mjs';
import { MANY, curvedWall } from './round-sample.mjs';
import { ALL, goes, put, state, whoHas } from './areas-tools.mjs';

const net = (o, id) => o.items.all.filter((a) => a.id === id).reduce((n, a) => n + a.m.net, 0), kgOf = (o) => Object.fromEntries(o.now().map(([id, , kg]) => [id, kg]));
/** The scene after the newer version, then saved and opened again: is(o) each time, the same state; and back to how it was. */
async function then(o, first, next, is) {
  const was = state(o);
  await o.replace(next);
  is(o);
  const again = await scene(next, [], o.saved());
  is(again);
  assert.deepEqual(state(again), state(o), 'opened again');
  await o.replace(first);
  assert.deepEqual(state(o), was, 'Undo of Replace');
}

const quarter = (R, n = MANY) => n * 2 * R * Math.sin(Math.PI / 4 / MANY), STRIP = Math.PI / 2 / MANY;   // the chords of it: 7.85 m outside, 7.38 m inside
const onWall = (o, k, y, inside = false) => { const mid = STRIP * (Math.floor(k) + 0.5), d = (inside ? 4.7 : 5) * Math.cos(STRIP / 2), s = inside ? -1 : 1; return o.clickAt([d * Math.cos(mid), y, d * Math.sin(mid)], [s * Math.cos(mid), 0, s * Math.sin(mid)], { on: 'curved', ...ALL }); };

test('a curved wall turned and slotted in one version, or moved and longer: its outside and its inside each one Area with all of it, and its kg', async () => {
  const level = [[0, MANY, 0, 1.4], [0, MANY, 1.6, 3]], longer = [[0, MANY + 6, 0, 3]], both = [[0, MANY + 6, 0, 1.4], [0, MANY + 6, 1.6, 3]];
  for (const smooth of [true, false]) for (const [deg, dx, pieces, m2] of [...[10, 30, 90, -90, 170].map((d) => [d, 0, level, (R) => quarter(R) * 2.8]), [0, 1.5, longer, (R) => quarter(R, MANY + 6) * 3], [30, 0, longer, (R) => quarter(R, MANY + 6) * 3], [0, 1.5, both, (R) => quarter(R, MANY + 6) * 2.8], [30, 1.5, both, (R) => quarter(R, MANY + 6) * 2.8]]) {
    const first = [curvedWall(undefined, { smooth })], o = await scene(first), said = `${smooth ? 'smooth' : 'strips'}, ${pieces.length} pieces, turned ${deg}, moved ${dx}`;
    onWall(o, 3.4, 1); onWall(o, 20.6, 2.2, true);
    o.set({ 'curved#a1': 5, 'curved#a2': 7 });
    near(net(o, 'a1'), quarter(5) * 3, `${said}: before`);
    await then(o, first, [put(curvedWall(pieces, { smooth }), deg, dx)], (x) => {
      near(net(x, 'a1'), m2(5), `${said}: outside`); near(net(x, 'a2'), m2(4.7), `${said}: inside`);
      assert.deepEqual([kgOf(x), x.lost(), x.items.marks.length, x.items.toLook.size], [{ a1: 5, a2: 7 }, [], 2, 0], said);
    });
  }
});

const SLAB = () => slabOf([0, 0, 10, 6]), HOLE = [6, 3, 7, 4], CHANGED = {   // what is left of the top, of its long side
  'an opening': [() => slabOf([0, 0, 10, 6], [HOLE]), 59, 20], 'a slot': [() => inBodies(slabOf([0, 0, 6, 6]), slabOf([6.5, 0, 10, 6])), 57, 19], longer: [() => slabOf([0, 0, 12, 6]), 72, 24], 'longer, an opening': [() => slabOf([0, 0, 12, 6], [HOLE]), 71, 24],
};
/** The shape (a1), the rest of the top (a2), the long side (a3), with 4, 5, 6 kg. */
async function marked(first) {
  const o = await scene([first]);
  o.draw([1.5, 1.6], [rect(1, 1, 3, 3)], ALL); o.click(8, 5, ALL); o.clickAt([4, 1, 0], [0, 0, -1], ALL);
  o.set({ 'slab#a1': 4, 'slab#a2': 5, 'slab#a3': 6 });
  return o;
}
test('a slab turned, or moved, and changed in one version: the shape at its place, the rest of the top and the long side with all of theirs, and the kg', async () => {
  for (const [what, [make, top, side]] of Object.entries(CHANGED)) for (const [deg, dx] of [[10, 0], [30, 0], [-30, 2], [90, 0], [-90, 0], [0, 2.5]]) {
    const o = await marked(SLAB()), said = `${what}, turned ${deg}, moved ${dx}`, there = goes(deg, dx);
    assert.deepEqual(o.now().map(([id, m2]) => [id, m2]), [['a1', 4], ['a2', 56], ['a3', 20]]);
    await then(o, [SLAB()], [put(make(), deg, dx)], (x) => {
      near(net(x, 'a1'), 4, `${said}: the shape`); near(net(x, 'a2'), top - 4, `${said}: the rest`); near(net(x, 'a3'), side, `${said}: the long side`);
      assert.deepEqual([kgOf(x), x.lost()], [{ a1: 4, a2: 5, a3: 6 }, []], said);
      for (const [q, id] of [[[1.1, 1.1], 'a1'], [[2.9, 2.9], 'a1'], [[1.1, 2.9], 'a1'], [[0.9, 2], 'a2'], [[3.1, 2], 'a2'], [[2, 3.1], 'a2'], [[9.7, 5.7], 'a2']]) assert.equal(String(whoHas(x, there([q[0], 2, q[1]]))), id, `${said}: at ${q}`);
    });
  }
});

test('moved and longer in one version: a shape stays with the end that moved least', async () => {
  // from 0 - 10 m to 1 - 13 m: 1 m from the left end, as before; and to -3 - 9 m: 7 m from the right one
  for (const [x0, x1, at] of [[1, 13, 2], [-3, 9, 0]]) {
    const o = await marked(SLAB());
    await then(o, [SLAB()], [slabOf([x0, 0, x1, 6])], (x) => {
      near(net(x, 'a1'), 4, 'the shape'); near(net(x, 'a2'), 68, 'the rest');
      for (const [q, id] of [[at + 0.1, 'a1'], [at + 1.9, 'a1'], [at - 0.1, 'a2'], [at + 2.1, 'a2']]) assert.equal(String(whoHas(x, [q, 2, 2])), id, `at ${q}`);
      assert.equal(x.items.toLook.size, 0);
    });
  }
});

test('nothing says for sure how it was turned: its Areas are counted, by the smallest turn that does it, and the card says to look at them, until OK or till it is as it was', async () => {
  // a square of 8 m, moved to its side with an opening more: as good as one turned by 90 degrees about its corner. The whole of a top is that however it was turned
  const square = slabOf([0, 0, 8, 8]), o = await scene([square]);
  o.draw([1.5, 1.6], [rect(1, 1, 3, 2)], ALL); o.click(6, 6, ALL);
  o.set({ 'slab#a1': 4 });
  const next = [put(slabOf([0, 0, 8, 8], [HOLE]), 90)], was = state(o);
  await o.replace(next);
  near(net(o, 'a1'), 2, 'the shape'); near(net(o, 'a2'), 61, 'the rest');
  assert.deepEqual([[-7, 'a1'], [-5.1, 'a1'], [-4.9, 'a2']].map(([x]) => String(whoHas(o, [x + 0.05, 2, 1.5]))), ['a1', 'a1', 'a2']);
  assert.deepEqual([[...o.items.toLook].sort(), o.lost(), o.kg()], [['a1', 'a2'], [], 4]);
  await o.replace([square]);
  assert.deepEqual([state(o), o.items.toLook.size], [was, 0]);
  const whole = await scene([square]);
  whole.click(6, 6, ALL);
  await whole.replace(next);
  near(net(whole, 'a1'), 63, 'the whole top');
  assert.equal(whole.items.toLook.size, 0);
});

test('a square slab turned by 90 degrees where it stands, with an opening more: counted as not turned, and to be looked at; one that only got the opening is not', async () => {
  const square = (openings) => slabOf([-4, -4, 4, 4], openings), make = async () => { const o = await scene([square()]); o.draw([-2.5, -2.4], [rect(-3, -3, -1, -2)], ALL); o.click(2, 2, ALL); return o; }, hole = [[2, -1, 3, 0]];
  const o = await make(), was = state(o);
  await o.replace([put(square(hole), 90)]);
  assert.deepEqual([o.now().map(([id, m2]) => [id, m2]), o.lost(), [...o.items.toLook].sort()], [[['a1', 2], ['a2', 61]], [], ['a1', 'a2']]);
  assert.equal(String(whoHas(o, [-2.9, 2, -2.9])), 'a1');
  // one more version in which nothing changed says it no more once it was seen; as it was before: nothing to look at
  o.items.toLook.clear();
  await o.replace([put(square(hole), 90)]);
  assert.equal(o.items.toLook.size, 0);
  await o.replace([square()]);
  assert.deepEqual([state(o), o.items.toLook.size], [was, 0]);
  await o.replace([put(square(hole), 90)]);
  await o.replace([square()]);
  assert.equal(o.items.toLook.size, 0, 'back before it was seen');
  await o.replace([square(hole)]);
  assert.deepEqual([o.now().map(([id, m2]) => [id, m2]), o.items.toLook.size], [[['a1', 2], ['a2', 61]], 0]);
  // marked only after it: nothing to look at
  const later = await scene([square()]);
  await later.replace([put(square(hole), 90)]);
  later.draw([-2.5, -2.4], [rect(-3, -3, -1, -2)], ALL);
  await later.replace([put(square(hole), 90)]);
  assert.equal(later.items.toLook.size, 0);
});
