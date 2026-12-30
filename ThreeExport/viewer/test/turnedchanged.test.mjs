// A newer version that turns or moves an Element and changes it too (issue 85), in Node: the card itself with a stand-in for the page (areas-card.mjs). The
// wall: a quarter of a round of 5 m, 0.3 m thick, 3 m high. The slab: 10 x 6 m, 2 m thick, with a shape of 2 x 2 m on its top, 1 m from two edges.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inBodies, near, rect, scene, slabOf } from './areas-card.mjs';
import { box, prism } from './rooms-sample.mjs';
import { MANY, curvedWall, element, round } from './round-sample.mjs';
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

test('a wall made some millimetres thicker, on one side or on both: the Areas stay on their side and at their end, and there is nothing to look at', async () => {
  // 8 m long, 0.2 m thick, 3 m high; two partitions at its front, 2 and 4 m along: the piece before the first is 2 x 3 m
  const upright = (x0, z0, x1, z1, name) => ({ name, category: 'Walls', solid: box(x0, 0, z0, x1, 3, z1) }), parts = [upright(2, -2, 2.2, 0, 'part 1'), upright(4, -2, 4.2, 0, 'part 2')];
  for (const [front, back] of [[0, 0.001], [0, 0.002], [0, 0.01], [0, 0.05], [0.001, 0.001], [0.005, 0.005]]) {
    const o = await scene([upright(0, 0, 8, 0.2, 'slab'), ...parts]), said = `${front} and ${back} m`;
    o.clickAt([1, 1, 0], [0, 0, -1], { by: 'elements' }); o.clickAt([0, 1, 0.1], [-1, 0, 0], ALL);
    near(net(o, 'a1'), 6, 'before');
    await o.replace([upright(0, -front, 8, 0.2 + back, 'slab'), ...parts.map((x, i) => upright(2 + 2 * i, -2, 2.2 + 2 * i, -front, x.name))]);
    assert.ok(Math.abs(net(o, 'a1') - 6) < 1e-3 && Math.abs(net(o, 'a2') - 3 * (0.2 + front + back)) < 1e-3, `${said}: ${JSON.stringify(o.now())}`);
    assert.deepEqual([o.items.toLook.size, o.lost(), o.areas.list.map((a) => a.n.map((v) => Math.round(v) + 0))], [0, [], [[0, 1, 0], [-1, 0, 0]]], said);
  }
});

test('an opening moved by a centimetre is not a turn: a shape over the whole width stays on both edges, and the rest on its side', async () => {
  for (const by of [0.01, 0.02, 0.03]) for (const to of [10, 12]) {
    const slab = (x, z) => slabOf([0, 0, x, 1], [[8, 0.3 + z, 9, 0.7 + z]]), o = await scene([slab(10, 0)]);
    o.draw([6, 0.5], [rect(5, 0, 7.5, 1)], ALL); o.click(2, 0.5, ALL);
    await o.replace([slab(to, by)]);
    assert.deepEqual([o.now().map(([id, m2]) => [id, m2]), o.items.toLook.size], [[['a1', 2.5], ['a2', 5]], 0], `by ${by}, to ${to}`);
  }
});

test('turned, and openings closed: the long and the short side are what they were', async () => {
  const holes = [[1, 1, 2, 2], [4, 3, 5, 5], [7, 1, 8, 3]];
  for (const deg of [30, 45, 90]) for (const before of [2, 3]) for (const after of [0, 1]) {
    const o = await scene([slabOf([0, 0, 10, 6], holes.slice(0, before))]);
    o.clickAt([4, 1, 0], [0, 0, -1], ALL); o.clickAt([0, 1, 3], [-1, 0, 0], ALL);
    await o.replace([put(slabOf([0, 0, 10, 6], holes.slice(0, after)), deg)]);
    assert.deepEqual([o.now().map(([id, m2]) => [id, m2]), o.lost()], [[['a1', 20], ['a2', 12]], []], `${deg} degrees, ${before} to ${after}`);
  }
});

test('a U turned and longer in one version: the inner side at the end that went is found as without the turn', async () => {
  // arms of 8 m, 0.2 m wide, 1 m high, the piece between them at the far end
  const u = (to) => inBodies(...[[0, 0, to, 0.2], [0, 3.8, to, 4], [to - 0.2, 0.2, to, 3.8]].map(([x0, z0, x1, z1]) => ({ name: 'slab', category: 'Floors', solid: box(x0, 0, z0, x1, 1, z1) })));
  for (const deg of [0, 30, 90, -90]) {
    const o = await scene([u(8)]);
    o.clickAt([7.8, 0.5, 2], [-1, 0, 0], ALL); o.clickAt([8, 0.5, 2], [1, 0, 0], ALL);
    const was = o.now().map(([id, m2]) => [id, m2]);
    near(was[0][1], 3.6, 'the inner side');
    await o.replace([put(u(10), deg)]);
    assert.deepEqual([o.now().map(([id, m2]) => [id, m2]), o.lost()], [was, []], `${deg} degrees`);
  }
});

test('only longer at both ends, and an opening went with one of them: a shape stays where it is, as ever', async () => {
  const o = await scene([slabOf([0, 0, 10, 6], [[7, 2, 8, 3]])]);
  o.draw([1.5, 1.6], [rect(1, 1, 3, 3)], ALL);
  await o.replace([slabOf([-1, 0, 12, 6], [[9, 2, 10, 3]])]);
  assert.deepEqual([[1.1, 2.9, 3.1].map((x) => String(whoHas(o, [x, 2, 2]))), o.items.toLook.size], [['a1', 'a1', ''], 0]);
});

test('turned, and its one square opening moved: the slab says how it was turned, not the opening, which looks the same turned by a right angle more; to be looked at when it is not clear', async () => {
  for (const deg of [30, 45, 60]) for (const [from, to] of [[[2, 2, 4, 4], [2.5, 2, 4.5, 4]], [[2, 2, 4, 4], [6, 3, 8, 5]], [[2, 2, 4, 3], [2.5, 2, 4.5, 3]]]) {
    const o = await scene([slabOf([0, 0, 10, 6], [from])]);
    o.clickAt([4, 1, 0], [0, 0, -1], ALL); o.clickAt([0, 1, 3], [-1, 0, 0], ALL);
    await o.replace([put(slabOf([0, 0, 10, 6], [to]), deg)]);
    assert.deepEqual([o.now().map(([id, m2]) => [id, m2]), o.lost()], [[['a1', 20], ['a2', 12]], []], `${deg} degrees, to ${to}`);
  }
});

test('a curved wall of many strips, turned and slotted: as one of few; with more corners than are looked at (3,200) its Area is to be looked at', async () => {
  for (const n of [360, 720]) {
    const wall = (pieces) => element('curved', 'Walls', pieces.map(([y0, y1]) => round({ a: 0, b: Math.PI / 2, n, R: 5, r: 4.7, y0, y1 }))), o = await scene([wall([[0, 3]])]), mid = Math.PI / 4 / n, d = 5 * Math.cos(mid);
    o.clickAt([d * Math.cos(mid), 1, d * Math.sin(mid)], [Math.cos(mid), 0, Math.sin(mid)], { on: 'curved', ...ALL });
    await o.replace([put(wall([[0, 1.4], [1.6, 3]]), 30)]);
    if (n === 360) { near(net(o, 'a1'), n * 2 * 5 * Math.sin(mid) * 2.8, 'the outside'); assert.equal(o.items.toLook.size, 0); } else assert.deepEqual([...o.items.toLook], ['a1']);
  }
});

/** A slab with an outline of any shape, and openings, [x, y] in plan, turned by deg about 0: its solid, and a point on one of its sides with the way that faces. */
const plate = (outline, openings, high, deg) => {
  const a = (deg * Math.PI) / 180, turned = ([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)], lay = (l) => l.map((_, i) => (i % 3 === 0 ? l[i] : i % 3 === 1 ? l[i + 1] : -l[i - 1])), g = prism(outline.map(turned), openings.map((h) => h.map(turned)), 0, high);
  const side = (k) => { const [p, q] = [k, (k + 1) % outline.length].map((i) => turned(outline[i])), l = Math.hypot(q[0] - p[0], q[1] - p[1]); return { at: [p[0] * 0.55 + q[0] * 0.45, high / 2, -(p[1] * 0.55 + q[1] * 0.45)], n: [(q[1] - p[1]) / l, 0, (q[0] - p[0]) / l] }; };
  return { solid: { name: 'slab', category: 'Floors', solid: { positions: lay(g.positions), normals: lay(g.normals), indices: g.indices } }, side };
};
const equalSides = (n, r) => Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]), hole = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

test('a slab with equal sides, turned a little and thicker: each side is where it was, not one further round', async () => {
  for (const n of [5, 6, 8]) for (const deg of [10, -10]) {
    const was = plate(equalSides(n, 3), [], 0.5, 0), now = plate(equalSides(n, 3), [], 0.6, deg), o = await scene([was.solid]);
    for (const k of [0, 2]) o.clickAt(was.side(k).at, was.side(k).n, ALL);
    await o.replace([now.solid]);
    const m2 = 2 * 3 * Math.sin(Math.PI / n) * 0.6;
    [0, 2].forEach((k, i) => { assert.deepEqual(whoHas(o, now.side(k).at), [`a${i + 1}`], `${n} sides, turned ${deg}`); near(net(o, `a${i + 1}`), m2, `${n} sides, turned ${deg}`); });
  }
});

test('a slab with equal sides, turned a little and with other openings: each side is where it was, or the card names it', async () => {
  const square = [[0, 0], [6, 0], [6, 6], [0, 6]], some = [[[], [hole(1, 1, 1, 0.6)]], [[hole(1, 1, 1, 0.6)], []], [[hole(1, 1, 1, 1)], [hole(1.5, 1, 1, 1)]], [[hole(1, 1, 1, 1), hole(4, 3, 0.5, 0.3)], [hole(1, 1.1, 1, 1), hole(4, 3, 0.5, 0.3)]], [[hole(4, 1, 0.5, 0.5)], [hole(4, 1, 0.5, 0.5), hole(1, 4, 1, 0.6)]]];
  for (const outline of [square, equalSides(5, 3), equalSides(6, 3)]) for (const [before, after] of some) for (const wider of [1, 1.3]) for (const deg of [10, -10, 30]) {
    const move = (list) => (outline === square ? list : list.map((h) => h.map(([x, y]) => [(x - 3) / 2, (y - 3) / 2]))), was = plate(outline, move(before), 0.5, 0), now = plate(outline.map(([x, y]) => [x > 1 ? x + (wider - 1) * 6 : x, y]), move(after), 0.5, deg), o = await scene([was.solid]);
    for (const k of [0, 2]) o.clickAt(was.side(k).at, was.side(k).n, ALL);
    await o.replace([now.solid]);
    [0, 2].forEach((k, i) => { const id = `a${i + 1}`; assert.ok(whoHas(o, now.side(k).at).includes(id) || o.items.toLook.has(id) || o.items.changed.has(id) || o.lost().includes(id), `${outline.length} corners, turned ${deg}, ${before.length} to ${after.length} openings, wider ${wider}: ${id} is on another side, and nothing says so`); });
  }
});

/** A stair of n steps of 0.3 x 0.17 m in plan, as an outline: longer by some from step at on. */
const steps = (n, at = n, by = 0) => { const x = (i) => i * 0.3 + (i > at ? by : 0), out = [[0, 0], [x(n), 0]]; for (let i = n; i > 0; i--) out.push([x(i), i * 0.17], [x(i - 1), i * 0.17]); return out; };

test('a stair turned and longer in its middle: a side of each of its steps stays on that step, on both sides of where it is longer', async () => {
  for (const by of [0.6, 0.3]) for (const at of [4, 8]) for (const deg of [10, 40]) {
    const was = plate(steps(12), [], 1, 0), now = plate(steps(12, at, by), [], 1, deg), first = [was.solid], o = await scene(first), sides = [3, 7, 11, 15, 19, 23];   // (3, 5 ...: along the stair)
    for (const k of sides) o.clickAt(was.side(k).at, was.side(k).n, ALL);
    await then(o, first, [now.solid], (x) => {
      if (x !== o) return;
      sides.forEach((k, i) => { const id = `a${i + 1}`; assert.ok(whoHas(x, now.side(k).at).includes(id) || x.items.toLook.has(id), `${by} m longer from step ${at} on, turned ${deg}: side ${k}`); });
    });
  }
});

test('the side of a slab in a File whose slab stands elsewhere, and was never seen where it was: it goes along, without an error', async () => {
  const was = plate([[0, 0], [6, 0], [6, 4], [0, 4]], [], 0.5, 0), o = await scene([was.solid]);
  o.clickAt(was.side(0).at, was.side(0).n, ALL);
  const again = await scene([put(was.solid, 0, 20)], [], o.saved());
  assert.deepEqual([again.now().map(([id, m2]) => [id, m2]), again.lost()], [[['a1', 3]], []]);
});

test('turned and longer at the end that has more corners: a shape stays with the end that moved least', async () => {
  for (const deg of [10, -20, 35]) {
    const teeth = (by) => [[0, 0], [8 + by, 0], [8 + by, 1], [7 + by, 1], [7 + by, 2], [8 + by, 2], [8 + by, 3], [7 + by, 3], [7 + by, 4], [0, 4]], first = [plate(teeth(0), [], 0.5, 0).solid], o = await scene(first), a = (deg * Math.PI) / 180;
    o.draw([1.5, -1.5], [rect(1, -2, 2, -1)], ALL);
    await then(o, first, [plate(teeth(2), [], 0.5, deg).solid], (x) => {
      const at = ([u, v]) => [u * Math.cos(a) - v * Math.sin(a), 0.5, -(u * Math.sin(a) + v * Math.cos(a))];
      assert.deepEqual([[1.1, 1.1], [1.9, 1.9], [2.1, 1.5], [3.5, 1.5]].map((q) => whoHas(x, at(q)).join()), ['a1', 'a1', '', ''], `turned ${deg}`);
      near(net(x, 'a1'), 1, `turned ${deg}`);
    });
  }
});

test('turned, and one corner moved by 6 cm: a shape is where the turn puts it, not 6 cm beside', async () => {
  for (const deg of [10, -10, 25]) for (const k of [0, 1, 2, 3]) for (const by of [[0.06, 0], [-0.06, 0], [0, 0.06], [0, -0.06]]) {
    const corners = [[0, 0], [8, 0], [8, 4], [0, 4]], o = await scene([plate(corners, [], 0.5, 0).solid]), a = (deg * Math.PI) / 180, at = ([u, v]) => [u * Math.cos(a) - v * Math.sin(a), 0.5, -(u * Math.sin(a) + v * Math.cos(a))];
    o.draw([1.5, -1.5], [rect(1, -2, 2, -1)], ALL);
    await o.replace([plate(corners.map(([x, y], i) => (i === k ? [x + by[0], y + by[1]] : [x, y])), [], 0.5, deg).solid]);
    assert.deepEqual([[1.02, 1.5], [1.98, 1.5], [1.5, 1.02], [1.5, 1.98]].map((q) => whoHas(o, at(q)).join()), ['a1', 'a1', 'a1', 'a1'], `turned ${deg}, corner ${k} by ${by}`);
  }
});

// [what, was, its openings, then, its openings, turned by, the sides that are looked at]
const SLABS = [
  ['a stair of four steps, longer in its middle, turned back to front', steps(4), [], steps(4).map(([x, y]) => [x < 0.7 ? x - 2.6 : x, y]), [], 180, [0, 1, 3, 5, 7, 9]],
  ['an L with both arms longer, and an opening', [[0, 0], [7, 0], [7, 1], [1, 1], [1, 7], [0, 7]], [hole(0.3, 0.1, 0.5, 0.3)], [[0, 0], [10, 0], [10, 1], [1, 1], [1, 10], [0, 10]], [hole(0.3, 0.1, 0.5, 0.3)], -90, [0, 1, 2, 3, 4, 5]],
  ['five equal sides, one corner a little further', equalSides(5, 4), [], equalSides(5, 4).map(([x, y], i) => (i === 1 ? [x + 0.05, y + 0.02] : [x, y])), [], 180, [0, 1, 2, 3, 4]],
  ['a U longer on both sides of its middle', [[0, 0], [11, 0], [11, 4], [9, 4], [9, 2], [2, 2], [2, 4], [0, 4]], [hole(0.3, 3, 0.5, 0.5)], [[0, 0], [17, 0], [17, 4], [14, 4], [14, 2], [6.5, 2], [6.5, 4], [0, 4]], [hole(4.8, 3, 0.5, 0.5)], 30, [0, 1, 2, 3, 4, 6, 7]],
  ['its square opening one centimetre further', [[0, 0], [8, 0], [8, 6], [0, 6]], [hole(3.7, 0.5, 1.5, 1.5)], [[0, 0], [8, 0], [8, 6], [0, 6]], [hole(3.7, 0.51, 1.5, 1.5)], -90, [0, 1, 2, 3]],
];
test('slabs of many shapes, turned and changed in one version: each side stays that side, with its m², and nothing is to be looked at', async () => {
  for (const [what, was, before, then, after, deg, sides] of SLABS) {
    const a = plate(was, before, 0.5, 0), b = plate(then, after, 0.5, deg);
    for (const k of sides) {
      const o = await scene([a.solid]), [p, q] = [then[k], then[(k + 1) % then.length]];
      o.clickAt(a.side(k).at, a.side(k).n, ALL);
      await o.replace([b.solid]);
      assert.deepEqual([o.lost(), whoHas(o, b.side(k).at), o.items.toLook.size], [[], ['a1'], 0], `${what}, side ${k}`);
      near(net(o, 'a1'), Math.hypot(q[0] - p[0], q[1] - p[1]) * 0.5, `${what}, side ${k}`);
    }
  }
});

test('a thin post turned and higher, or wider: each side stays that side, however few centimetres its corners went', async () => {
  const L = [[0, 0], [0.1, 0], [0.1, 0.03], [0.03, 0.03], [0.03, 0.1], [0, 0.1]], oblong = [[0, 0], [0.12, 0], [0.12, 0.06], [0, 0.06]], wider = oblong.map(([x, y]) => [x > 0.1 ? x + 0.3 : x, y]);
  for (const [what, was, now, high] of [['square', [[0, 0], [0.08, 0], [0.08, 0.08], [0, 0.08]], null, 1.3], ['oblong', oblong, null, 1.3], ['oblong and wider', oblong, wider, 1], ['six sides', equalSides(6, 0.05), null, 1.3], ['eight sides', equalSides(8, 0.05), null, 1.3], ['L', L, null, 1.3]]) for (const deg of [20, -20, 35]) {
    const a = plate(was, [], 1, 0), b = plate(now ?? was, [], high, deg);
    for (const k of was.keys()) {
      const o = await scene([a.solid]);
      o.clickAt(a.side(k).at, a.side(k).n, ALL);
      await o.replace([b.solid]);
      assert.deepEqual([o.lost(), whoHas(o, b.side(k).at)], [[], ['a1']], `${what}, turned ${deg}, side ${k}`);
    }
  }
});

test('six equal sides, one corner far out and the opening moved, turned by 45 degrees: a turn of 15 the other way does it as well, so the card names them', async () => {
  const was = equalSides(6, 1.2), a = plate(was, [hole(-0.72, -0.34, 1, 0.6)], 0.2, 0), b = plate(was.map(([x, y], i) => [i === 0 ? 2.6 : x, y]), [hole(-0.72, -0.31, 1, 0.6)], 0.2, 45), o = await scene([a.solid]);
  for (const k of [2, 3]) o.clickAt(a.side(k).at, a.side(k).n, ALL);
  await o.replace([b.solid]);
  assert.deepEqual([...o.items.toLook].sort(), ['a1', 'a2']);
});

test('turned, and neither of its ends is as it was: nothing tells where a shape on it belongs, so the card names it, and not the sides; an end as it was: no word', async () => {
  const outline = (from, to, end) => [[from, 0], [to, 0], [to, end], [7, 6], [7, 5], [6, 5], [6, 4], [3, 4], [3, 6], [from, end]];
  for (const [from, to, end, named] of [[-1.5, 13, 5.5, ['a1']], [-1.5, 13, 6, []], [0, 13, 6, []]]) {
    const a = plate(outline(0, 10, 6), [], 0.3, 0), b = plate(outline(from, to, end), [], 0.3, 30), o = await scene([a.solid]);
    o.draw([4.5, -1.5], [rect(4, -2, 5, -1)], ALL); o.clickAt(a.side(0).at, a.side(0).n, ALL);
    await o.replace([b.solid]);
    near(net(o, 'a1'), 1, 'the shape'); near(net(o, 'a2'), (to - from) * 0.3, 'the long side');
    assert.deepEqual([o.lost(), [...o.items.toLook]], [[], named], `from ${from} to ${to}, ends of ${end}`);
  }
});

test('a plain slab turned by less than a right angle, with a new opening: nobody turns it back to front instead, so no word; a square turned by 90 degrees: the card names it', async () => {
  for (const [long, deg, named] of [[11, 20, []], [11, -35, []], [11, 70, []], [8, 90, ['a1', 'a2']]]) {
    const was = [[0, 0], [long, 0], [long, 8], [0, 8]], a = plate(was, [], 2, 0), b = plate(was, [hole(5, 4, 1, 1)], 2, deg), o = await scene([a.solid]);
    o.draw([1.5, -1.5], [rect(1, -2, 2, -1)], ALL); o.clickAt([3, 2, -3], [0, 1, 0], ALL);
    await o.replace([b.solid]);
    near(net(o, 'a1'), 1, 'the shape'); near(net(o, 'a2'), 8 * long - 2, 'the rest');
    assert.deepEqual([o.lost(), [...o.items.toLook].sort()], [[], named], `${long} m long, turned ${deg}`);
  }
});
