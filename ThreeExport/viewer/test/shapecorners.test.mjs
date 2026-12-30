// Shapes on a slab's top that meet at a corner, or up to a strip, and a newer version that is longer there (issue 88), in Node: the card itself with a
// stand-in for the page (areas-card.mjs). What they kept apart stays apart: no Area gets m² no one marked. Each m² worked out by hand, on a slab of 10 x 10 m.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOnFace } from '../src/facecut.js';
import { to2 } from '../src/sketch.js';
import { near, rect, scene, slab, slabOf, zone } from './areas-card.mjs';
import { box, plan } from './rooms-sample.mjs';
import { ALL, dice, plate, put, same, state } from './areas-tools.mjs';

const at = (o, [x, z]) => o.items.all.filter((a) => isOnFace(a.face, to2(a.face.flat.plane, [x - a._c.x, 2 - a._c.y, z - a._c.z])));
const all = (o) => o.now().reduce((t, x) => t + x[1], 0);
/** Each place with the m² of the one Area there, 0: none. */
const isRight = (o, want, said) => {
  let sum = 0;
  for (const [q, m2] of want) { const its = at(o, q); assert.equal(its.length, m2 ? 1 : 0, `${said}: at ${q}`); if (m2) near(its[0].m.net, m2, `${said}: at ${q}`); sum += m2; }
  near(all(o), sum, `${said}: all`);
};
/** Drawn (each in its first point's corner), then the clicks; before; each newer version, opened again, back with Undo and as a version. */
async function go(name, { zones = [], first = null, draw, off = [], before, then, how = ALL }) {
  const o = await scene([slab], zones);
  if (first) o.click(...first, how);
  for (const s of draw) o.draw([Math.max(0, s[0][0]) + 0.11, Math.max(0, s[0][1]) + 0.12], [s], how);
  for (const q of off) o.click(...q, how);
  const kg = {}; for (const a of o.items.marks) kg[a.items[0].key.replace('m1/', '')] = 10;
  o.set(kg);
  isRight(o, before, `${name}, before`);
  const was = state(o), sum = o.kg();
  for (const [ends, want] of then) {
    const said = `${name}, ${ends}`, solids = [slabOf(ends)];
    await o.replace(solids, zones);
    isRight(o, want, said); near(o.kg(), sum, `${said}: kg`);
    const again = await scene(solids, zones, o.saved());
    assert.ok(same(state(again).slice(0, 3), state(o).slice(0, 3), 0.011), `${said}: opened again`);
    await o.replace([slab], zones);
    assert.ok(same(state(o), was), `${said}: back`);
  }
}

const L = [rect(0, 6, 4, 7), rect(4, 6, 5, 10)], RING = [[0, 6], [5, 6], [5, 10], [4, 10], [4, 7], [0, 7]], REST = [8, 2], CORNER = [1.5, 8.5], ARM = [1, 6.5], LEG = [4.5, 8];

test('two shapes in the form of an L cut off a corner that is taken off: longer at the one, the other, or both, it stays off, and each has its m²; in the other order too', async () => {
  for (const [name, draw] of [['an L', L], ['an L, the other first', [L[1], L[0]]]]) await go(name, { first: REST, draw, off: [CORNER], before: [[REST, 80], [ARM, 4], [LEG, 4], [CORNER, 0]], then: [
    [[0, 0, 10, 12], [[REST, 90], [ARM, 4], [LEG, 6], [CORNER, 0], [[1, 11.5], 0]]],
    [[-2, 0, 10, 10], [[REST, 92], [ARM, 6], [LEG, 4], [CORNER, 0], [[-1, 9], 0]]],
    [[-2, 0, 10, 12], [[REST, 102], [ARM, 6], [LEG, 6], [CORNER, 0], [[-1, 11], 0]]],
  ] });
});

test('one shape in the form of an L gives the same', async () => {
  await go('one shape', { first: REST, draw: [RING], off: [CORNER], before: [[REST, 80], [ARM, 8], [CORNER, 0]], then: [
    [[0, 0, 10, 12], [[REST, 90], [ARM, 10], [CORNER, 0]]], [[-2, 0, 10, 10], [[REST, 92], [ARM, 10], [CORNER, 0]]], [[-2, 0, 10, 12], [[REST, 102], [ARM, 12], [CORNER, 0]]],
  ] });
});

test('Undo of what was taken off, in the longer slab: the corner has its m² and those of the new edge', async () => {
  const o = await scene([slab]); o.click(...REST, ALL); for (const [k, s] of L.entries()) o.draw([ARM, LEG][k], [s], ALL);
  o.click(...CORNER, ALL);
  await o.replace([slabOf([0, 0, 10, 12])]);
  o.undo();
  isRight(o, [[REST, 90], [ARM, 4], [LEG, 6], [CORNER, 20]], 'Undo');
});

test('a shape from the edge up to a strip (a T): the part beside it that is taken off stays off; one in a corner, two over each other there, or beside a strip keep their size', async () => {
  await go('a T', { first: [5, 8], draw: [rect(0, 4, 10, 5), rect(5, 0, 6, 4)], off: [[8, 2]], before: [[[5, 8], 50], [[1, 4.5], 10], [[2, 2], 20], [[5.5, 2], 4], [[8, 2], 0]], then: [
    [[0, -2, 10, 10], [[[5, 8], 50], [[1, 4.5], 10], [[2, 2], 30], [[5.5, 2], 6], [[8, 2], 0]]], [[0, 0, 12, 10], [[[5, 8], 60], [[1, 4.5], 12], [[2, 2], 20], [[5.5, 2], 4], [[8, 2], 0]]],
  ] });
  await go('in a corner', { first: [2, 8], draw: [rect(8, 0, 10, 3), rect(6, 0, 10.3, 2)], before: [[[2, 8], 90], [[7, 1], 4], [[9, 1], 4], [[9, 2.5], 2]], then: [
    [[0, -2, 10, 10], [[[2, 8], 110], [[7, 1], 4], [[9, 1], 4], [[9, 2.5], 2]]],
  ] });
  await go('over the end of a strip', { first: [8, 2], draw: [rect(3, 0, 4, 10), rect(2, 7, 4.5, 10)], off: [[1, 2]], before: [[[8, 2], 58.5], [[3.5, 2], 7], [[4.2, 8], 1.5], [[3.5, 8], 3], [[2.5, 8], 3], [[1, 2], 0]], then: [
    [[0, 0, 10, 12], [[[8, 2], 70.5], [[3.5, 2], 7], [[4.2, 8], 1.5], [[3.5, 8], 3], [[2.5, 8], 3], [[1, 2], 0], [[1, 11], 0]]],
  ] });
});

test('a shape over the end of a strip, and the Area beside them on the Part in a Zone: it does not go round the end; back, and longer again', async () => {
  const zones = [zone(-1, 5, -4, 14)], o = await scene([slab], zones), left = (o) => at(o, [1, 2])[0].m.net;
  o.draw([3.5, 5], [rect(3, 0, 4, 10)], ALL); o.draw([2.5, 8], [rect(2, 7, 4.5, 10)], ALL); o.click(1, 2, ALL);
  o.set({ 'slab~z1#a5': 9 });
  const was = state(o).slice(0, 3);
  near(left(o), 27, 'before');
  for (const [z, want] of [[12, 33], [11, 30], [13, 36]]) {
    const solids = [slabOf([0, 0, 10, z])];
    await o.replace(solids, zones);
    near(left(o), want, `edge at ${z}`); assert.equal(at(o, [4.8, 2]).length, 0, 'past the strip'); near(o.kg(), 9, 'kg');
    near(left(await scene(solids, zones, o.saved())), want, `edge at ${z}, opened again`);
  }
  await o.replace([slab], zones);
  assert.ok(same(state(o).slice(0, 3), was), JSON.stringify(state(o)));
  // as one step: Undo takes back the version with it
  await o.replace([slabOf([0, 0, 10, 12])], zones);
  o.undo();
  assert.equal(o.areas.list.length, 4, 'the last thing done was the click');
});

test('a strip of which only 10 cm are on the Part in a Zone goes on to the edge there too', async () => {
  const zones = [zone(-1, 5, -4, 14)], o = await scene([slab], zones);
  o.click(1.5, 4.6, ALL); o.draw([4.95, 5], [rect(4.9, 0, 7.1, 10)], ALL);
  near(at(o, [1.5, 4.6])[0].m.net, 49, 'before');
  await o.replace([slabOf([0, -2, 10, 10])], zones);
  near(at(o, [1.5, 4.6])[0].m.net, 58.8, 'beside it'); near(all(o), at(o, [1.5, 4.6])[0].m.net + at(o, [4.95, 5])[0].m.net, 'all');
  assert.notEqual(at(o, [4.95, -1])[0]?.id, at(o, [1.5, 4.6])[0].id);
});

test('a slab with a slanted edge, and a shape across that edge at an angle: its end goes on along it, its long side stays where it is', async () => {
  const plate = (...ring) => [{ ...slab, solid: plan([...ring].reverse(), 0, 2) }], o = await scene(plate([0, 0], [12, 0], [12, 10], [3.6, 10]));   // the edge: x = 0.36 z
  o.click(10, 2, ALL); o.draw([2.9, 4.3], [rect(2, 4, 3, 9)], ALL); o.draw([8, 4.5], [rect(3, 4, 12.2, 5)], ALL); o.click(10, 8, ALL);
  const below = (12 - 2) * 4 + 2 * 4 - 0.18 * 16, beside = 2 * (2 / 0.36) - 0.18 * (2 / 0.36) ** 2 - (2 * 4 - 0.18 * 16);   // left of the shape too: up to where the edge comes to it
  isRight(o, [[[10, 2], below + beside], [[2.9, 4.3], 2.5 / 0.36 - 4], [[8, 4.5], 9], [[10, 8], 0]], 'before');
  await o.replace(plate([-1, 0], [12, 0], [12, 10], [2.6, 10]));   // x = 0.36 z - 1
  isRight(o, [[[10, 2], 12 * 4 + 4 - 0.18 * 16 + (3 * (3 / 0.36) - 0.18 * (3 / 0.36) ** 2 - (3 * 4 - 0.18 * 16))], [[2.9, 4.3], 5.5], [[8, 4.5], 9], [[10, 8], 0]], 'longer');
});

test('an element that goes and comes back as it was: no shape on it, however small, is another then', async () => {
  const { rnd } = dice(5);
  for (let i = 0; i < 200; i++) {
    const L = 0.05 + 0.1 * rnd(), ring = Array.from({ length: 8 }, (_, j) => [L * Math.cos((Math.PI * (j + 0.5)) / 4), L * Math.sin((Math.PI * (j + 0.5)) / 4)]), post = [{ ...slab, solid: plan(ring.reverse(), 0, 2) }];
    const [u, v, w, h] = [-L + 1.4 * L * rnd(), -L + 1.4 * L * rnd(), L * (0.1 + 0.3 * rnd()), L * (0.1 + 0.3 * rnd())], o = await scene(post);
    o.draw([Math.max(-0.4 * L, u + w / 2), v + h / 2], [rect(u, v, 1.1 * L, v + h)], ALL); o.draw([u + w / 2, Math.min(0, v)], [rect(u, -1.1 * L, u + w, v)], ALL);
    const was = o.areas.list.map((a) => a.cut);
    await o.replace([]); await o.replace(post);
    assert.deepEqual(o.areas.list.map((a) => a.cut), was, `post ${i}`);
  }
});

test('a band along the edge and a shape over it, which cuts it in two: its parts stay two, and what was taken off one gives the other nothing', async () => {
  for (const isOff of [false, true]) {
    const o = await scene([slab]);
    o.click(5, 5, ALL); o.draw([0.5, 5], [rect(0, 0, 1, 10)], ALL); o.draw([0.5, 5], [rect(0, 4, 2, 6)], ALL); if (isOff) o.click(0.5, 8, ALL);
    isRight(o, [[[5, 5], 88], [[0.5, 2], 4], [[0.5, 5], 2], [[1.5, 5], 2], [[0.5, 8], isOff ? 0 : 4]], 'before');
    await o.replace([slabOf([-2, 0, 10, 10])]);
    isRight(o, [[[5, 5], 88], [[0.5, 2], 12], [[0.5, 5], 6], [[1.5, 5], 2], [[0.5, 8], isOff ? 0 : 12]], 'longer');
    assert.equal(o.lost().length, 0);
  }
});

test('a line, or a wall that ends the part cut, and a shape from it to the edge: what is on both sides of the shape stays apart', async () => {
  const wall = { name: 'wall', category: 'Walls', solid: box(-4, 2, 5, 14, 2.3, 5.2) };
  for (const walls of [[], [wall]]) {
    const o = await scene([slab, ...walls]), how = walls.length ? { by: 'elements' } : ALL;
    o.click(2, 2, how); if (!walls.length) o.lines('a1', [[[0, 5], [10, 5]]]);
    o.draw([5.5, 2], [rect(5, 0, 6, 5)], how); o.click(8, 2, how);
    isRight(o, [[[2, 2], 25], [[5.5, 2], 5], [[8, 2], 0], [[8, 8], walls.length ? 0 : 50]], 'before');
    await o.replace([slabOf([0, -2, 10, 10]), ...walls]);
    isRight(o, [[[2, 2], 35], [[5.5, 2], 7], [[8, 2], 0], [[8, 8], walls.length ? 0 : 50]], 'longer');
  }
});

test('shapes end to end with a line that ends in both: the shapes go on to the edge, and the line in them', async () => {
  const o = await scene([slab]);
  o.click(2, 2, ALL); o.lines('a1', [[[5, 0], [5, 10]]]); o.draw([4.5, 2], [rect(4, 0, 6, 5)], ALL); o.draw([4.5, 8], [rect(4, 5, 6, 10)], ALL);
  isRight(o, [[[2, 2], 40], [[8, 2], 40], [[4.5, 2], 5], [[5.5, 2], 5], [[4.5, 8], 5], [[5.5, 8], 5]], 'before');
  await o.replace([slabOf([0, -2, 10, 10])]);
  isRight(o, [[[2, 2], 48], [[8, 2], 48], [[4.5, 2], 7], [[5.5, 2], 7], [[4.5, 8], 5], [[5.5, 8], 5]], 'longer');
});

test('a shape that ends at a strip another Area on the Part has: the Part goes on under that, so the shape keeps its size', async () => {
  const zones = [zone(-1, 5, -4, 14)], o = await scene([slab], zones);
  o.click(4.7, 2.7, ALL); o.draw([0.09, 0.087], [rect(0, 0, 0.7, 10)], ALL); o.click(7.9, 1.3, ALL); o.click(0.6, 8.3, ALL);   // the strip taken off
  o.draw([0.09, 9.287], [rect(0, 9.2, 10, 10)], ALL); o.draw([0.09, 3.287], [rect(0, 3.2, 2.4, 7.2)], ALL);
  isRight(o, [[[4.7, 2.7], 43], [[7.9, 1.3], 50], [[0.3, 9.6], 0.56], [[0.3, 5], 2.8]], 'before');
  await o.replace([slabOf([-0.9, -2.2, 10, 10])], zones);
  isRight(o, [[[4.7, 2.7], 4.3 * 12.2], [[7.9, 1.3], 61], [[0.3, 9.6], 1.6 * 0.8], [[0.3, 5], 2.8]], 'longer');
});

test('shapes that meet in one point only, or with a hair between them: they cut the corner off together', async () => {
  for (const [second, m2] of [[rect(4, 7, 5, 10), 81], [rect(4.0005, 6, 5, 10), 80]]) {
    const o = await scene([slab]), is = (m2) => { assert.equal(Math.round(100 * at(o, [8, 1])[0].m.net) / 100, m2); assert.equal(at(o, [1, 8.5]).length, 0); };
    o.click(8, 1, ALL); o.draw([1, 6.5], [rect(0, 6, 4, 7)], ALL); o.draw([4.5, 8.1], [second], ALL); o.click(1, 8.5, ALL);
    is(m2);
    await o.replace([slabOf([0, 0, 10, 12])]);
    is(m2 + 10);
  }
});

test('two strips from an opening to the edge: what is between them stays apart', async () => {
  const its = (x1) => [slabOf([0, 0, x1, 10], [[6, 4, 8, 6]])];
  for (const [first, off, before, longer] of [[[1, 1], [9, 5], [92, 0], [108, 0]], [[1, 1], [1, 1], [0, 2], [0, 4]]]) {
    const o = await scene(its(10));
    o.click(...first, ALL); o.draw([9, 4.2], [rect(8, 4, 10, 4.5)], ALL); o.draw([9, 5.8], [rect(8, 5.5, 10, 6)], ALL); o.click(...off, ALL);
    isRight(o, [[[1, 1], before[0]], [[9, 5], before[1]], [[9, 4.2], 1], [[9, 5.8], 1]], 'before');
    await o.replace(its(12));
    isRight(o, [[[1, 1], longer[0]], [[9, 5], longer[1]], [[9, 4.2], 2], [[9, 5.8], 2]], 'longer');
  }
});

test('a strip on all of the slab that ends in it, but goes across a Part: what is beside it on the Part stays apart there too', async () => {
  for (const x1 of [5, 7]) for (const isFirst of [false, true]) {
    const zones = [zone(-20, 5, -20, 40)], o = await scene([slab], zones), strip = () => o.draw([1, 4.5], [rect(0, 4, x1, 5)], ALL);
    strip(); o.click(1, 1, ALL);
    isRight(o, [[[1, 1], 20], [[1, 4.5], x1], [[1, 8], 0]], 'before');
    if (isFirst) { await o.replace([]); await o.replace([slab], zones); }
    const again = await scene([slab], zones, o.saved());
    for (const it of [o, again]) { await it.replace([slabOf([-2, 0, 10, 10])], zones); isRight(it, [[[1, 1], 28], [[1, 4.5], x1 + 2], [[1, 8], 0]], 'longer'); }
  }
});

test('a shape in an L beside a slab in an L, one in a sharp corner, and one at the edge with a corner only: as they were', async () => {
  const plate = (...ring) => [{ ...slab, solid: plan([...ring].reverse(), 0, 2) }];
  let o = await scene(plate([0, 0], [10, 0], [10, 3.7], [4.7, 3.7], [4.7, 10], [0, 10]));
  o.draw([3, 9], [[[10, 10], [0, 10], [0, 7.5], [6, 7.5], [6, 3.7], [10, 3.7]]], ALL); near(all(o), 11.75, 'L beside an L');
  await o.replace(plate([-2.5, 0], [10, 0], [10, 3.7], [4.7, 3.7], [4.7, 10], [-2.5, 10])); near(all(o), 18, 'L beside an L, longer');
  const slanted = (z) => plate([0, 0], [6, 0], [10, 10], [10, z], [0, z]);
  o = await scene(plate([0, 0], [6, 0], [10, 10], [0, 10]));
  o.draw([8.9, 9], [rect(7, 6, 10, 10)], ALL); o.draw([6.5, 8.5], [rect(6, 8, 7, 9)], ALL);
  const was = at(o, [8.9, 9])[0].m.net;
  await o.replace(slanted(11.5)); near(at(o, [8.9, 9])[0].m.net, was, 'in a sharp corner');
  o = await scene([slab]);
  o.draw([1, 5.5], [rect(0, 5, 10, 6)], ALL); o.draw([5, 3], [[[5, 0], [8, 3], [5, 6], [2, 3]]], ALL);
  const before = o.now(); await o.replace([slabOf([0, -4, 10, 10])]); assert.deepEqual(o.now(), before, 'with a corner at the edge');
});

test('Cut by elements, in a Zone: what another Area has there is nothing a shape ends at, so a file opened again does the same as before', async () => {
  const wall = { name: 'wall', category: 'Walls', solid: box(1.2, 2, -6, 1.4, 2.3, 16) }, zones = [zone(-20, 5, -20, 40)], how = { by: 'elements' }, o = await scene([slab, wall], zones);
  o.click(3.9, 8.4, how); o.draw([8.6, 1.5], [rect(3, 0, 10, 4.5)], how); o.draw([3.8, 4.8], [rect(0, 4.5, 6.5, 6.2)], how); o.click(2.6, 2, how);
  const again = await scene([slab, wall], zones, o.saved());
  for (const it of [o, again]) { await it.replace([slabOf([0, 0, 11, 10]), wall], zones); near(at(it, [8.6, 1.5])[0].m.net, 31.5, 'longer'); }
});

test('a version that comes again: a shape at a slanted edge is no farther than the first time', async () => {
  const o = await scene([slab]), turned = () => [put(slabOf([-2.4, -2.3, 10, 10.6]), 30, 3)];
  o.draw([5, 5], [rect(0, 0, 10, 5.8)], ALL);
  await o.replace(turned());
  const first = all(o);
  for (let k = 0; k < 2; k++) { await o.replace([slab]); near(all(o), 58, 'back'); await o.replace(turned()); near(all(o), first, 'again'); }
});

test('a slab with a slanted side: a shape over its sharp corner, strips and an opening up to that cut off a part that is taken off', async () => {
  const its = (by) => [plate(([x, z]) => [x === 10 ? 6 + by + 0.4 * z : x, z], [0, 0, 10, 10], [[3, 6.5, 5, 7.5]])], o = await scene(its(0));   // 6 + 0.4 z wide
  o.click(2, 2, ALL); o.draw([1, 7], [rect(0, 6.5, 3, 7.5)], ALL); o.draw([6, 7], [rect(5, 6.5, 7, 7.5)], ALL); o.draw([8.5, 9], [rect(7, 6, 10.2, 10)], ALL); o.click(3, 9, ALL);
  isRight(o, [[[2, 2], 46.7], [[1, 7], 3], [[6, 7], 2], [[8.5, 9], 8.8], [[3, 9], 0]], 'before');
  await o.replace(its(2));
  near(at(o, [2, 2])[0].m.net, 58.7, 'longer'); assert.equal(at(o, [3, 9]).length, 0);
});
