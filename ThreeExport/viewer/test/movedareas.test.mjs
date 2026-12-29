// Areas on an Element that a newer version of its file has somewhere else, in Node: the card itself (src/areapanel.js) with a
// stand-in for the page (areas-card.mjs). Its Areas, shapes and lines go along, and all that is done after that is as if the
// Element had always been there: each case is done twice, on a slab that was moved in between and on one that always stood
// there (twin), and both have the same m², kg and notes. Also longer, up, with Zones, with a wall, on other faces, in a file
// moved by hand, two versions one after the other, Undo, saved and opened again; turned in a newer version; and at random.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOnFace } from '../src/facecut.js';
import { goingAlong } from '../src/areascene.js';
import { to2, to3 } from '../src/sketch.js';
import { HALF, V, moved, near, rect, scene, slab, slabOf, wall, zone } from './areas-card.mjs';
import { box, plan, prism } from './rooms-sample.mjs';

const ALL = { by: null }, BY = { by: 'elements' }, ZONED = { by: null, split: true }, ONE = rect(1, 1, 3, 3), TWO = rect(6, 6, 7, 7);   // 4 and 1 m²
const FAR = [[0.5, 0], [1.5, 0], [2.5, 0], [20, 0], [-2.5, 4]];   // how far the slab goes: x, z
const sizes = (list) => list.map((x) => x.slice(0, 2)), by = (a, b) => (a[0] < b[0] ? -1 : 1);
/** A slab from x0 to x1, this high. */
const long = (x0, x1, y1 = 2) => [{ ...slab, solid: box(x0, 0, 0, x1, y1, 10) }];

/** The card with every point given in the slab's own way, whose corner is at [dx, dz] now. */
function on(o, [dx, dz]) {
  const p = ([x, z]) => [x + dx, z + dz], ps = (list) => list.map(p);
  return {
    click: (x, z, how) => o.click(...p([x, z]), how), draw: (at, shapes, how) => o.draw(p(at), shapes.map(ps), how), lines: (id, list) => o.lines(id, list.map(ps)),
    full: o.full, by: o.by, whole: o.whole, split: o.split, set: o.set, undo: o.undo,
  };
}
/** Zones at a slab that is at [dx, dz]. */
const zonesAt = (zones, [dx, dz]) => zones.map((z) => ({ ...z, min: [z.min[0] + dx, z.min[1], z.min[2] + dz], max: [z.max[0] + dx, z.max[1], z.max[2] + dz] }));
/** What there is to see: the Areas with their m² and kg, those not counted, every own value. */
const state = (o) => ({ now: o.now().sort(by), lost: o.lost(), kept: JSON.parse(o.kept()) });
/** Two of these the same: the m² by a hundredth, as they are written, the own values by a tenth of a gram. */
function alike(a, b, what) {
  const same = (x, y, by) => (Array.isArray(x) && Array.isArray(y) ? x.length === y.length && x.every((v, i) => same(v, y[i], by)) : typeof x === 'number' && typeof y === 'number' ? Math.abs(x - y) < by : x === y);
  if (!same(a.now, b.now, 0.0101) || !same(a.lost, b.lost) || !same(a.kept, b.kept, 1e-4)) assert.deepEqual(a, b, what);
}

/**
 * before(card), a newer version with all of it at `to`, then these steps after it, one after the other: the same as where it
 * always stood there. Undo of each, and of Replace, gives back what was there. Returns what there is after each step.
 */
async function twin(before, steps, { solids = [slab], zones = [], to = [2.5, 0] } = {}) {
  const o = await scene(solids, zones), always = await scene(moved(solids, to[0], 0, to[1]), zonesAt(zones, to)), seen = [];
  before(on(o, [0, 0]));
  before(on(always, to));
  const first = state(o);
  await o.replace(moved(solids, to[0], 0, to[1]), zonesAt(zones, to));
  alike(state(o), state(always), `after Replace, ${to}`);
  const was = [state(o)];
  for (const step of steps) {
    const notes = [on(o, to), on(always, to)].map(step);
    assert.equal(notes[0], notes[1], `the note, ${to}`);
    alike(state(o), state(always), `${step}, ${to}`);
    seen.push(o.now());
    was.push(state(o));
  }
  for (let k = steps.length; k > 0; k--) { o.undo(); alike(state(o), was[k - 1], `Undo of ${steps[k - 1]}, ${to}`); }
  await o.replace(solids, zones);
  alike(state(o), first, `Undo of Replace, ${to}`);
  return seen;
}

test('the rest of a face clicked after a newer version moved the slab: A1 keeps its 4 m² and 25 kg, A2 has 96 m²; one more shape: A2 has less; Undo', async () => {
  for (const to of FAR) {
    const seen = await twin((c) => { c.draw([2, 2], [ONE], ALL); c.set({ 'slab#a1': 25 }); }, [(c) => c.click(8, 8, ALL), (c) => c.draw([6, 6], [TWO], ALL)], { to });
    assert.deepEqual(seen, [[['a1', 4, 25], ['a2', 96, null]], [['a1', 4, 25], ['a2', 95, null], ['a3', 1, null]]], String(to));
  }
});

test('a shape and the rest marked before: 4 and 96 m² right after Replace, nothing twice; Edit the shape on either; taken off and clicked again', async () => {
  const both = (c) => { c.draw([2, 2], [ONE], ALL); c.click(6, 6, ALL); c.set({ 'slab#a1': 25, 'slab#a2': 96 }); };
  for (const to of FAR) {
    for (const id of ['a1', 'a2']) assert.deepEqual(await twin(both, [(c) => c.lines(id, [rect(1, 1, 4, 4)]), (c) => c.lines(id, [ONE, TWO])], { to }).then((x) => x[0]), [['a1', 9, 30], ['a2', 91, 91]]);
    await twin(both, [(c) => c.click(2, 2, ALL), (c) => c.click(2, 2, ALL), (c) => c.click(6, 6, ALL), (c) => c.click(7, 7, ALL), (c) => c.lines('a4', [])], { to });
  }
});

test('a piece cut with lines, taken off and clicked again; Edit the lines, Cut with lines, Full face', async () => {
  const cut = (c) => { c.click(5, 5, ALL); c.set({ 'slab#a1': 100 }); c.lines('a1', [[[0, 4], [10, 4]]]); };
  for (const to of FAR) {
    const off = await twin((c) => { cut(c); c.click(5, 2, ALL); }, [(c) => c.click(5, 2, ALL), (c) => c.lines('a1', [[[0, 3], [10, 3]]]), (c) => c.lines('a1', [])], { to });
    assert.deepEqual(off.map(sizes), [[['a1', 60], ['a3', 40]], [['a1', 70], ['a3', 30]], [['a1', 100]]]);
    await twin((c) => { cut(c); c.click(5, 2, ALL); }, [(c) => c.lines('a1', [[[0, 4], [10, 4]], [[5, 0], [5, 10]]]), (c) => c.click(2, 2, ALL)], { to });
    await twin((c) => c.click(5, 5, ALL), [(c) => c.lines('a1', [[[0, 4], [10, 4]]]), (c) => c.click(5, 2, ALL), (c) => c.click(5, 2, ALL)], { to });
  }
});

test('with a wall that moves along: both parts beside it stay, Full face, Cut by elements, lines and shapes on what it leaves', async () => {
  const solids = [slab, wall(5.8)], parts = (c) => { c.click(5, 5, BY); c.click(7, 5, BY); c.set({ 'slab#a1': 58, 'slab#a2': 40 }); };
  for (const to of FAR) {
    assert.deepEqual((await twin(parts, [(c) => c.full('a1'), (c) => c.by('a1'), (c) => c.click(8, 8, BY)], { solids, to })).map(sizes), [[['a1', 100]], [['a1', 58]], [['a1', 58], ['a3', 40]]]);
    await twin(parts, [(c) => c.lines('a1', [[[0, 4], [5.8, 4]]]), (c) => c.click(2, 2, BY), (c) => c.click(2, 2, BY), (c) => c.full('a1')], { solids, to });
    await twin((c) => { parts(c); c.draw([2, 2], [ONE], BY); }, [(c) => c.click(8, 8, BY), (c) => c.click(8, 8, BY), (c) => c.draw([8, 8], [rect(4, 7, 9, 9)], BY)], { solids, to });
  }
});

test('Zones that move along: split at them, a piece off and put back with a click, whole again; on a Part', async () => {
  for (const to of FAR) {
    const how = { zones: HALF, to };
    await twin((c) => { c.draw([2, 2], [rect(1, 4, 3, 6)], ZONED); c.click(8, 8, ZONED); c.set({ 'slab#a1': 25, 'slab#a2': 96 }); c.click(8, 2, ZONED); }, [(c) => c.click(8, 2, ZONED), (c) => c.click(8, 2, ZONED), (c) => c.whole('a2'), (c) => c.split('a2')], how);
    await twin((c) => { c.click(2, 2, ALL); c.click(2, 8, ALL); }, [(c) => c.draw([2, 2], [ONE], ALL), (c) => c.click(8, 8, ALL), (c) => c.click(8, 8, ALL)], how);
  }
});

test('Zones that stay where they are: every m² of the face counts once, the pieces follow; Undo of Replace', async () => {
  const WIDE = [zone(-50, 50, -1, 5)];
  for (const [dx] of FAR) {
    const o = await scene([slab], WIDE);
    o.draw([2, 2], [rect(1, 4, 3, 6)], ZONED);
    o.click(8, 8, ZONED);
    const was = state(o);
    await o.replace(moved([slab], dx));
    assert.deepEqual(sizes(o.now()), [['a1 z1', 2], ['a1 -', 2], ['a2 z1', 48], ['a2 -', 48]], String(dx));
    await o.replace(moved([slab], dx, 0, 2));   // two metres out of the zone
    assert.deepEqual(sizes(o.now()), [['a1 -', 4], ['a2 z1', 30], ['a2 -', 66]], String(dx));
    await o.replace([slab]);
    alike(state(o), was);
    // on a Part: that Zone's, wherever the slab is in it
    const p = await scene([slab], WIDE);
    p.click(9, 2, ALL);
    p.click(9, 8, ALL);
    await p.replace(moved([slab], dx, 0, 2));
    assert.deepEqual(sizes(p.now()).map((x) => x[1]), [30, 70], String(dx));
  }
});

test('the slab up or down, thicker, longer at either end: the shape stays where it is on it, the rest is the rest', async () => {
  for (const [name, solids, rest] of [['up', moved([slab], 0, 0.3)], ['3 m up', moved([slab], 0, 3)], ['down', moved([slab], 0, -3)], ['thicker', long(0, 10, 2.4)], ['longer', long(0, 14), 136],
    ['longer at its start', long(-4, 10), 136], ['at both ends', long(-1, 13), 136], ['longer, and 20 m further', long(20, 32), 116], ['a little further, and longer', long(2.5, 14.5), 116]]) {
    const o = await scene([slab]);
    o.draw([2, 2], [ONE], ALL);
    o.click(6, 6, ALL);
    const was = state(o);
    await o.replace(solids);
    assert.deepEqual(sizes(o.now()), [['a1', 4], ['a2', rest ?? 96]], name);
    const x0 = Math.max(0, Math.min(...solids[0].solid.positions.filter((_, i) => i % 3 === 0)));   // (longer at its start: the shape stays)
    o.click(x0 + 6, 6, ALL);
    assert.deepEqual(sizes(o.now()), [['a1', 4]], name);
    o.click(x0 + 8, 8, ALL);
    assert.deepEqual(sizes(o.now()), [['a1', 4], ['a3', rest ?? 96]], name);
    o.undo();
    o.undo();
    await o.replace([slab]);
    alike(state(o), was, `${name}: Undo of Replace`);
  }
});

test('two newer versions, one after the other, with something done in between; back one by one', async () => {
  for (const [dx, dz] of FAR) {
    const o = await scene([slab]), at = (k) => moved([slab], k * dx, 0, k * dz), was = [];
    o.draw([2, 2], [ONE], ALL);
    o.set({ 'slab#a1': 25 });
    was.push(state(o));
    await o.replace(at(1));
    on(o, [dx, dz]).click(8, 8, ALL);
    on(o, [dx, dz]).lines('a1', [rect(1, 1, 4, 4)]);
    was.push(state(o));
    assert.deepEqual(sizes(o.now()), [['a1', 9], ['a2', 91]]);
    await o.replace(at(2));
    alike(state(o), was[1], String([dx, dz]));
    on(o, [2 * dx, 2 * dz]).draw([6, 6], [TWO], ALL);
    assert.deepEqual(sizes(o.now()), [['a1', 9], ['a2', 90], ['a3', 1]]);
    o.undo();
    await o.replace(at(1));
    alike(state(o), was[1]);
    o.undo();
    o.undo();
    await o.replace([slab]);
    alike(state(o), was[0]);
  }
});

test('one more shape drawn in the version in between, and back to the first over two steps: it is there, at its place', async () => {
  for (const [second, third] of [[long(-1, 12), long(-1, 15)], [moved([slab], 5), moved([slab], 9, 1)], [long(3, 15), long(20, 35)]]) {
    const o = await scene([slab]);
    o.draw([2, 2], [ONE], ALL);
    o.click(8, 4, ALL);
    await o.replace(second);
    const x = Math.min(...o.areas.get('a1').cut[0].points.map((q) => q[0])) - 1;   // (how far it went)
    o.draw([x + 5, 5], [rect(x + 6, 6, x + 7, 7)], ALL);
    await o.replace(third);
    await o.replace([slab]);
    assert.deepEqual([sizes(o.now()).sort(by), o.lost()], [[['a1', 4], ['a2', 95], ['a3', 1]], []]);
    assert.deepEqual(o.areas.get('a3').cut.map((l) => l.points[0].slice(0, 2)), [[1, -1], [6, -6]]);
  }
});

test('the step of an Area from before Replace taken back after it: what was there then, where the slab is now', async () => {
  for (const [dx, dz] of FAR) {
    const o = await scene([slab]);
    o.draw([2, 2], [ONE], ALL);
    o.lines('a1', [rect(1, 1, 4, 4)]);
    await o.replace(moved([slab], dx, 0, dz));
    o.undo();
    assert.deepEqual(sizes(o.now()), [['a1', 4]]);
    on(o, [dx, dz]).click(8, 8, ALL);
    assert.deepEqual(sizes(o.now()), [['a1', 4], ['a2', 96]]);
  }
});

test('the file moved and turned by hand, before and after the newer version; saved and opened again', async () => {
  for (const [dx, dz] of FAR) {
    const o = await scene([slab]), c = on(o, [dx, dz]);
    o.draw([2, 2], [ONE], ALL);
    o.set({ 'slab#a1': 25 });
    await o.place([30, 0, 12], 25);
    assert.deepEqual(o.now(), [['a1', 4, 25]]);
    await o.replace(moved([slab], dx, 0, dz));
    c.click(8, 8, ALL);
    assert.deepEqual(o.now(), [['a1', 4, 25], ['a2', 96, null]]);
    await o.place([0, 5, 0], -70);
    c.draw([6, 6], [TWO], ALL);
    assert.deepEqual(o.now(), [['a1', 4, 25], ['a2', 95, null], ['a3', 1, null]]);
    // opened again, and one more newer version then
    const again = await scene(moved([slab], dx, 0, dz), [], o.saved());
    alike(state(again), state(o));
    await again.replace(moved([slab], 3 * dx, 0, 3 * dz));
    alike(state(again), state(o));
    on(again, [3 * dx, 3 * dz]).lines('a1', [ONE]);
    assert.deepEqual(sizes(again.now()), [['a1', 4], ['a2', 96]]);
  }
});

test('a newer version in which nothing moved, or only the wall: the records stay the same', async () => {
  const o = await scene([slab, wall(5.8)]);
  o.click(5, 5, BY);
  o.click(7, 5, BY);
  const list = o.areas.list;
  await o.replace([slab, wall(5.8)]);
  assert.equal(o.areas.list, list);
  await o.replace([slab, wall(6.8)]);
  assert.equal(o.areas.list, list);
  assert.deepEqual(sizes(o.now()), [['a1', 68], ['a2', 30]]);
});

test('how far what is on a face goes along: with both ends, with the one that went less, not where one stayed or they went apart; the face on an end with that end', () => {
  const ways = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], from = { ways, c: [0, 0, 0], min: [0, 0, 0], max: [10, 10, 2] }, up = [0, 0, 1], go = (min, max, n = up, q = [2, 3, 2]) => { const g = goingAlong(from, { min, max }, n); return [g.line(q), g.point(q)]; };
  assert.deepEqual(go([5, 0, 0], [15, 10, 2]), [[7, 3, 2], [7, 3, 2]]);
  assert.deepEqual(go([5, 0, 0], [17, 10, 2]), [[7, 3, 2], [7, 3, 2]]);
  assert.deepEqual(go([0, -1, 0], [12, 12, 2.5]), [[2, 3, 2], [2, 3, 2.5]]);
  assert.deepEqual(go([-7, 0, 0], [5, 10, 2]), [[-3, 3, 2], [-3, 3, 2]]);
  assert.deepEqual(go([0, 0, 0], [12, 10, 2], [1, 0, 0], [10, 3, 1]), [[10, 3, 1], [12, 3, 1]]);
  // seen along other directions, from another point: a slab at 45 degrees, 2 m square to itself and longer
  const r = Math.SQRT1_2, g = goingAlong({ ways: [up, [r, r, 0], [-r, r, 0]], c: [100, 50, 1], min: [-1, -5, -3], max: [1, 5, 3] }, { min: [-1, -5, -1], max: [1, 9, 5] }, up);
  assert.deepEqual(g.line([100, 50, 2]).map((v) => Math.round(v * 1e4) / 1e4), [98.5858, 51.4142, 2]);
});

test('on the slab\'s end, on its side, on a round column: they go along with that face, as far as it went', async () => {
  const round = (() => { const n = 24, at = (k, y) => [2 + 0.5 * Math.cos((2 * Math.PI * k) / n), y, 2 - 0.5 * Math.sin((2 * Math.PI * k) / n)], positions = [], normals = [], indices = [];
    for (let k = 0; k < n; k++) for (const [j, y] of [[k, 0], [k + 1, 0], [k + 1, 3], [k, 0], [k + 1, 3], [k, 3]]) { indices.push(positions.length / 3); positions.push(...at(j, y)); normals.push(Math.cos((2 * Math.PI * j) / n), 0, -Math.sin((2 * Math.PI * j) / n)); }
    return { name: 'column', category: 'Structural Columns', solid: { positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices } }; })();
  for (const [name, solids, net] of [['as it was', [slab, round]], ['longer by 2 m', [...long(0, 12), round], [20, 24]], ['longer at its start', [...long(-3, 10), round], [20, 26]], ['longer, higher and elsewhere', [...long(20, 33, 2.5), ...moved([round], -4, 0.3, 7)], [25, 32.5]], ['all of it 20 m further', moved([slab, round], 20, 1, -3)]]) {
    const o = await scene([slab, round]), c = [5, -5, 1];
    // (points and directions in the file's own coordinates: x, -z, y)
    o.areas.draw([{ on: 'm1/slab', part: null, p: [10, -4, 1.2], n: [1, 0, 0], c }, { on: 'm1/slab', part: null, p: [3, 0, 1.2], n: [0, 1, 0], c }, { on: 'm1/column', part: null, p: [2.5 - 1e-4, -2, 1], n: [1, 0, 0], c: [2, -2, 1.5] }]);
    o.update();
    const was = state(o), side = was.now[2][1];
    assert.deepEqual(sizes(was.now).map((x) => x[1]), [20, 20, side], name);
    near(side, 9.4, `${name}: the column`);
    await o.replace(solids);
    assert.deepEqual([sizes(o.now()).map((x) => x[1]), o.lost()], [[...(net ?? [20, 20]), side], []], name);
    await o.replace([slab, round]);
    alike(state(o), was, `${name}: back`);
  }
});

test('Undo of a step on another element, made before Replace: an Area found by another point of its face since stays so', async () => {
  // the newer version has an opening of 2 x 2 m where A1 was clicked
  const lay = (a) => a.map((_, i) => (i % 3 === 0 ? a[i] : i % 3 === 1 ? a[i + 1] : -a[i - 1])), hole = (dx) => { const g = prism([[dx, -10], [dx + 10, -10], [dx + 10, 0], [dx, 0]], [[[dx + 4, -6], [dx + 6, -6], [dx + 6, -4], [dx + 4, -4]]], 0, 2); return { ...slab, solid: { positions: lay(g.positions), normals: lay(g.normals), indices: g.indices } }; };
  const other = { ...moved([slab], 60)[0], name: 'other' };
  for (const further of [false, true]) {
    const o = await scene([slab, other]);
    o.click(5, 5, ALL);
    o.click(65, 5, { by: null, on: 'other' });
    o.set({ 'slab#a1': 50 });
    await o.replace([hole(2.5), other]);
    if (further) await o.replace([hole(20), other]);
    assert.deepEqual(o.now(), [['a1', 96, 50], ['a2', 100, null]]);
    o.undo();
    assert.deepEqual([o.now(), o.lost()], [[['a1', 96, 50]], []]);
    await o.replace([slab, other]);
    assert.deepEqual(o.now(), [['a1', 100, 50]]);
  }
  // back, and that place again, now with the opening: found by the points it has there
  const r = await scene([slab]);
  r.click(5, 5, ALL);
  for (const solids of [moved([slab], 2.5), [slab], [hole(2.5)], [slab], moved([slab], 2.5)]) await r.replace(solids);
  assert.deepEqual(sizes(r.now()), [['a1', 100]]);
  await r.replace([hole(2.5)]);
  assert.deepEqual(sizes(r.now()), [['a1', 96]]);
  // a wall over its point; a Zone that stays, its Part smaller
  const w = (x) => ({ ...wall(5.8), solid: wall(x).solid }), p = await scene([slab, w(5.8)]);
  p.click(5, 5, BY);
  p.click(8, 5, BY);
  await p.replace([...moved([slab], 2.5), w(7.4)]);
  const then = sizes(p.now());
  p.undo();
  assert.deepEqual([sizes(p.now()), p.lost()], [then.slice(0, 1), []]);
  const q = await scene([slab], [zone(-50, 50, -50, 5)]);
  q.click(2, 7.5, ALL);
  q.click(2, 2, ALL);
  await q.replace(moved([slab], 0, 0, -3));
  q.undo();
  assert.deepEqual(sizes(q.now()), [['a1', 20]]);
});

test('a slab and a wall at an angle, moved and longer: the shape stays as far from the end that went least, the rest is the rest', async () => {
  for (const deg of [30, 45, 70, -20]) {
    const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180), at = ([dx, dz], [u, v]) => [dx + u * c + v * s, dz - u * s + v * c];
    const turned = (d, u0, u1, v1, y1 = 2) => ({ ...slab, solid: plan([[u0, v1], [u1, v1], [u1, 0], [u0, 0]].map((q) => at(d, q)), 0, y1) }), sq = (d, k) => ONE.map(([u, v]) => at(d, [u, v + k]));
    for (const [name, d, u0, u1, v1, y1] of [['moved', [5, 3], 0, 10, 6], ['moved and longer', [5, 3], 0, 14, 6], ['longer at its start', [0, 0], -4, 10, 6], ['wider and thicker', [-12, 5], 0, 10, 8, 2.4], ['square to itself, longer', [2 * s, 2 * c], 0, 12, 6]]) {
      const o = await scene([turned([0, 0], 0, 10, 6)]), what = `${name}, ${deg} degrees`;
      o.draw(at([0, 0], [2, 2]), [sq([0, 0], 0)], ALL);
      o.click(...at([0, 0], [6, 5]), ALL);
      const was = state(o);
      await o.replace([turned(d, u0, u1, v1, y1)]);
      assert.deepEqual(sizes(o.now()), [['a1', 4], ['a2', Math.round(100 * ((u1 - u0) * v1 - 4)) / 100]], what);
      const { cut } = o.areas.get('a1'), from = cut[0].points.map(([x, y]) => [x, -y]), far = Math.min(...from.map(([x, z]) => (x - d[0]) * c - (z - d[1]) * s));
      // (along the slab: with the end that went less; not at all where the ends went apart)
      const start = d[0] * c - d[1] * s + u0, end = start - u0 + u1 - 10, step = start * end > 0 ? (Math.abs(start) < Math.abs(end) ? start : end) : 0;
      assert.ok(Math.abs(far - (1 + step - (start - u0))) < 1e-3, `${what}: ${far} m from its corner`);
      await o.replace([turned([0, 0], 0, 10, 6)]);
      alike(state(o), was, `${what}: back`);
    }
  }
});

test('an Area that was not in the list, or not in the scene, when the versions came: it is where it would be had it been there', async () => {
  const c = Math.cos(Math.PI / 6), at = ([dx, dz], [u, v]) => [dx + u * c + v / 2, dz - u / 2 + v * c], turned = (d, u0, u1) => ({ ...slab, solid: plan([[u0, 6], [u1, 6], [u1, 0], [u0, 0]].map((q) => at(d, q)), 0, 2) });
  const ways = [['straight', long, [[0, 14], [-6, 8]], (q) => q], ['straight, twice', long, [[1, 15], [20, 34], [19, 36]], (q) => q], ['at 30 degrees', (x0, x1) => [turned([x0 / 2, x0 / 3], 0, x1 - x0)], [[10, 24]], (q) => at([0, 0], q)], ['at 30 degrees, twice', (x0, x1) => [turned([x0 / 2, x0 / 3], 0, x1 - x0)], [[10, 24], [4, 22]], (q) => at([0, 0], q)]];
  for (const [name, make, versions, p] of ways) {
    const first = make(0, 10), ring = (r) => r.map(p), begin = async () => { const o = await scene(first); o.draw(p([2, 2]), [ring(ONE)], ALL); o.click(...p([7, 4]), ALL); o.set({ 'slab#a1': 25, 'slab#a2': 9 }); return o; };
    const there = async (o) => { for (const [a, b] of versions) await o.replace(make(a, b)); }, still = await begin(), was = state(still);
    await there(still);
    // taken off before, and Undo; drawn again before, and Undo; both of them taken off
    for (const [what, step, back] of [['taken off', (o) => o.click(...p([2, 2]), ALL), 1], ['drawn again', (o) => o.lines('a1', [ring(rect(1, 1, 4, 4))]), 1], ['both taken off', (o) => { o.click(...p([2, 2]), ALL); o.click(...p([7, 4]), ALL); }, 2]]) {
      const o = await begin();
      step(o);
      await there(o);
      for (let k = 0; k < back; k++) o.undo();
      alike(state(o), state(still), `${name}, ${what}`);
      assert.deepEqual(o.areas.list.map((a) => a.cut), still.areas.list.map((a) => a.cut), `${name}, ${what}: the same lines`);
      await o.replace(first);
      alike(state(o), was, `${name}, ${what}: back`);
    }
    // the slab missing in one version
    const o = await begin();
    await o.replace([{ ...slab, name: 'other' }]);
    assert.deepEqual(o.now(), []);
    for (const [a, b] of versions) await o.replace(make(a, b));
    alike(state(o), state(still), `${name}, missing in between`);
  }
});

test('an element turned in the newer version: none is lost, also of what comes back with Undo; a full face that comes back with Undo on a shorter one', async () => {
  const at = (deg, [dx, dz]) => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return ([u, v]) => [dx + u * c + v * s, dz - u * s + v * c]; };
  const turned = (deg, d, u1 = 10) => ({ ...slab, solid: plan([[0, 8], [u1, 8], [u1, 0], [0, 0]].map(at(deg, d)), 0, 2) }), begin = async () => { const o = await scene([turned(0, [0, 0])]); o.draw([4, 4], [rect(3, 3, 5, 5)], ALL); o.click(8, 6, ALL); return o; };
  for (const steps of [[[90, [3, 12]]], [[20, [9, 7]]], [[10, [1, 2]], [25, [-4, 5]]], [[180, [20, 20]], [90, [0, 0]]]]) {
    const o = await begin(), was = state(o);
    for (const [deg, d] of steps) await o.replace([turned(deg, d)]);
    assert.deepEqual([sizes(o.now()), o.lost()], [[['a1', 4], ['a2', 76]], []], JSON.stringify(steps));
    const p = await begin();   // the shape taken off before, and Undo
    p.click(4, 4, ALL);
    for (const [deg, d] of steps) await p.replace([turned(deg, d)]);
    p.undo();
    alike(state(p), state(o), JSON.stringify(steps));
    await o.replace([turned(0, [0, 0])]);
    alike(state(o), was);
  }
  const o = await scene([slab]);
  o.click(9, 5, ALL);
  o.set({ 'slab#a1': 50 });
  o.click(9, 5, ALL);
  await o.replace(long(0, 8));
  o.undo();
  assert.deepEqual([o.now(), o.lost()], [[['a1', 80, 50]], []]);
});

/** What an element turned by deg about the vertical, its corner at [dx, dz] then, has of a place in its own way: [u, v] -> [x, z]. */
const turnedTo = (deg, [dx, dz]) => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return ([u, v]) => [dx + u * c + v * s, dz - u * s + v * c]; };
/** A slab of w x h turned so. */
const slabAt = (deg, d, [w, h] = [10, 8]) => ({ ...slab, solid: plan([[0, h], [w, h], [w, 0], [0, 0]].map(turnedTo(deg, d)), 0, 2) });
/** The Areas at places of such a slab's top, in its own way: their ids, '' for none, all of them where there are several. */
const idsAt = (o, deg, d, places, y = 2) => places.map((q) => { const [x, z] = turnedTo(deg, d)(q); return o.items.all.filter((a) => a.face.flat && Math.abs(to3(a.face.flat.plane, [0, 0])[1] + a._c.y - y) < 0.01 && isOnFace(a.face, to2(a.face.flat.plane, [x - a._c.x, y - a._c.y, z - a._c.z]))).map((a) => a.id).join(); });
const TURNS = [[5, [0, 0]], [20, [9, 7]], [45, [3, -6]], [90, [3, 12]], [180, [20, 20]], [-30, [-4, 1]], [120, [0, 0]]];

test('an element turned in the newer version: its shapes, lines and strips turn with it, to the same place of it; saved, Undo, back, and two versions one after the other', async () => {
  const places = [[1.1, 1.1], [2.9, 2.9], [1.1, 2.9], [0.9, 0.9], [3.1, 1.1], [5, 5], [9.8, 7.8], [0.2, 7.8], [9.8, 0.2]];
  const cases = {
    'a shape and the rest': (o) => { o.draw([2, 2], [rect(1, 1, 3, 3)], ALL); o.click(8, 6, ALL); return [4, 76]; },
    'a line across': (o) => { o.click(5, 4, ALL); o.lines('a1', [[[2, 0], [7, 8]]]); return [36, 44]; },
    'a strip from edge to edge, one side of it taken off': (o) => { o.click(5, 7, ALL); o.draw([5, 3], [rect(0, 2, 10, 3.5)], ALL); o.click(5, 0.5, ALL); return [45, 15]; },
    'all of it': (o) => { o.click(5, 4, ALL); return [80]; },
  };
  for (const [what, mark] of Object.entries(cases)) for (const [deg, d] of TURNS) {
    const o = await scene([slabAt(0, [0, 0])]), m2 = mark(o), sorted = (list) => sizes(list).map((x) => x[1]).sort((a, b) => a - b), name = `${what}, ${deg}`;
    assert.deepEqual(sorted(o.now()), [...m2].sort((a, b) => a - b), what);
    o.set({ [`slab#${o.areas.list[0].id}`]: 12 });
    const was = state(o), then = idsAt(o, 0, [0, 0], places), isRight = (o, deg, d, more) => { alike(state(o), was, `${name}${more}`); assert.deepEqual(idsAt(o, deg, d, places), then, `${name}${more}`); };
    await o.replace([slabAt(deg, d)]);
    isRight(o, deg, d, '');
    isRight(await scene([slabAt(deg, d)], [], o.saved()), deg, d, ', opened again');
    const p = await scene([slabAt(0, [0, 0])]); mark(p); p.set({ [`slab#${p.areas.list[0].id}`]: 12 });
    for (const [more, e] of [[33, [1, 2]], [deg + 90, [-7, 5]], [deg, d]]) { await p.replace([slabAt(more, e)]); isRight(p, more, e, `, over ${more}`); }
    await p.replace([slabAt(0, [0, 0])]); isRight(p, 0, [0, 0], ', back');
  }
});

test('turned in place: a square slab by 90 degrees, one of 10 x 8 m by 180: by the order of its points in the file; where that says nothing, by the smallest turn there is', async () => {
  const mark = (o) => { o.draw([2, 2], [rect(1, 1, 3, 2)], ALL); o.click(8, 6, ALL); }, places = [[1.1, 1.1], [2.9, 1.9], [1.1, 2.1], [8.9, 1.1], [1.1, 6.9], [8.9, 6.9]];
  for (const [size, deg, d] of [[[8, 8], 90, [0, 8]], [[8, 8], -90, [8, 0]], [[8, 8], 180, [8, 8]], [[10, 8], 180, [10, 8]]]) {
    const o = await scene([slabAt(0, [0, 0], size)]); mark(o);
    const was = state(o), then = idsAt(o, 0, [0, 0], places);
    await o.replace([slabAt(deg, d, size)]);
    alike(state(o), was, `${size}, ${deg}`); assert.deepEqual(idsAt(o, deg, d, places), then, `${size}, ${deg}`);
    await o.replace([slabAt(0, [0, 0], size)]);
    alike(state(o), was, 'back'); assert.deepEqual(idsAt(o, 0, [0, 0], places), then, 'back');
  }
  // its points in another order in the newer file: [size, the turn it was made with, the turn that is taken for it, which of its corners is the first one then]
  const otherOrder = (x) => { const { positions: p, normals: n, indices } = x.solid, m = p.length / 3, back = (a) => a.map((_, i) => a[3 * (m - 1 - Math.floor(i / 3)) + (i % 3)]); return { ...x, solid: { positions: back(p), normals: back(n), indices: indices.map((i) => m - 1 - i) } }; };
  for (const [size, deg, taken, corner] of [[[8, 8], 30, 30, [0, 0]], [[8, 8], 60, -30, [8, 0]], [[10, 8], 30, 30, [0, 0]], [[10, 8], 100, -80, [10, 8]], [[10, 8], 0, 0, [0, 0]], [[8, 8], 0, 0, [0, 0]]]) {
    const o = await scene([slabAt(0, [0, 0], size)]), name = `${size}, ${deg}, in another order`; mark(o);
    const was = state(o), then = idsAt(o, 0, [0, 0], places);
    await o.replace([otherOrder(slabAt(deg, [2, 3], size))]);
    alike(state(o), was, name); assert.deepEqual(idsAt(o, taken, turnedTo(deg, [2, 3])(corner), places), then, name);
    await o.replace([slabAt(0, [0, 0], size)]); alike(state(o), was, `${name}, back`); assert.deepEqual(idsAt(o, 0, [0, 0], places), then, `${name}, back`);
  }
});

test('turned after an opening came, and in place; a wall that turns with it, Cut by elements; tilted; an Area back with Undo has the same lines as the others', async () => {
  const S = [8, 8], hole = [[1, 2.2], [2.2, 2.2], [2.2, 3.4], [1, 3.4]], places = [[0.9, 1.3], [2.4, 2.6], [5.9, 1.3], [1.3, 5.9], [6.4, 6.4], [2.4, 5.2]];
  const flip = (a) => a.map((_, i) => (i % 3 === 0 ? a[i] : i % 3 === 1 ? a[i + 1] : -a[i - 1])), open = (deg, d, holes = [hole]) => { const at = turnedTo(deg, d), g = prism([[0, 8], [8, 8], [8, 0], [0, 0]].map(at).map(([x, z]) => [x, -z]), holes.map((h) => [...h].reverse().map(at).map(([x, z]) => [x, -z])), 0, 2); return { ...slab, solid: { positions: flip(g.positions), normals: flip(g.normals), indices: g.indices } }; };
  const wallAt = (deg, d) => ({ ...wall(4), solid: plan([[4, 8], [4.2, 8], [4.2, 0], [4, 0]].map(turnedTo(deg, d)), 2, 2.3) });
  for (const how of [ALL, BY]) for (const [first, second] of [[[90, [0, 8]], [270, [8, 0]]], [[180, [8, 8]], [0, [0, 0]]], [[30, [1, 2]], [75, [-3, 4]]]]) {
    const o = await scene([slabAt(0, [0, 0], S), wallAt(0, [0, 0])]);
    o.click(6, 6, how); o.click(1, 5, how); if (how === ALL) o.click(6, 6, ALL);
    o.draw([2, 3], [rect(0.8, 1.2, 2.8, 3.8)], how);
    await o.replace([open(0, [0, 0]), wallAt(0, [0, 0])]);
    const was = state(o), then = idsAt(o, 0, [0, 0], places);
    await o.replace([slabAt(first[0], first[1], S), wallAt(...first)]);
    await o.replace([open(...first), wallAt(...first)]);
    alike(state(o), was, `${first}`); assert.deepEqual(idsAt(o, ...first, places), then, `${first}`);
    await o.replace([open(...second), wallAt(...second)]);
    alike(state(o), was, `${second}`); assert.deepEqual(idsAt(o, ...second, places), then, `${second}`);
    alike(state(await scene([open(...second), wallAt(...second)], [], o.saved())), was, `${second}, opened again`);
    await o.replace([open(0, [0, 0]), wallAt(0, [0, 0])]);
    alike(state(o), was, 'back'); assert.deepEqual(idsAt(o, 0, [0, 0], places), then, 'back');
  }
  // tilted by 25 degrees along its length, then turned as well
  const tilt = (x, deg, d = [0, 0]) => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180), at = turnedTo(...(Array.isArray(d[0]) ? [d[1], d[0]] : [0, d])), one = (a, move) => a.map((_, i) => { const k = i - (i % 3), [p, q] = [a[k] * c - a[k + 1] * s, a[k] * s + a[k + 1] * c], [m, n] = move ? at([p, a[k + 2]]) : turnedTo(Array.isArray(d[0]) ? d[1] : 0, [0, 0])([p, a[k + 2]]); return [m, q, n][i % 3]; }); return { ...x, solid: { positions: one(x.solid.positions, true), normals: one(x.solid.normals, false), indices: x.solid.indices } }; };
  const t = await scene([slabAt(0, [0, 0])]); t.draw([2, 2], [rect(1, 1, 3, 3)], ALL); t.click(8, 6, ALL);
  const was = state(t);
  for (const [deg, d] of [[25, [0, 0]], [25, [[4, 2], 40]], [0, [0, 0]]]) {
    const now = tilt(slabAt(0, [0, 0]), deg, d);
    await t.replace([now]); alike(state(t), was, `tilted ${deg}`);
    alike(state(await scene([now], [], t.saved())), was, `tilted ${deg}, opened again`);
  }
  assert.deepEqual(idsAt(t, 0, [0, 0], [[1.1, 1.1], [3.1, 3.1]]), ['a1', 'a2']);
  // turned twice and back, one Area marked at the place in between: the pieces have the same lines still
  const b = await scene([slabAt(-33, [1, 2])]), p33 = turnedTo(-33, [1, 2]), p20 = turnedTo(20, [-6, 5]);
  b.click(...p33([1, 1]), ALL); b.draw(p33([2, 2]), [rect(1, 1, 4, 4).map(p33)], ALL); b.draw(p33([5, 3.5]), [rect(3, 3, 6, 5).map(p33)], ALL); b.click(...p33([0.5, 0.5]), ALL);
  await b.replace([slabAt(20, [-6, 5])]); b.click(...p20([0.5, 0.5]), ALL);
  const both = state(b); await b.replace([slabAt(-33, [1, 2])]); alike(state(b), both, 'back at the first place');
  assert.equal(new Set(b.areas.list.map((a) => JSON.stringify(a.cut))).size, 1, 'the same lines');
  // longer, then turned, with a piece taken off before both and there again with Undo: a shape drawn then cuts it as well
  const seen = [];
  for (const deg of [0, 75]) {
    const L = [12, 5], from = deg ? [7.3, -9.6] : [0, 0], at = turnedTo(deg, from), u = await scene([slabAt(0, [0, 0], L)]);
    u.draw([1, 2], [rect(0, 1, 12, 2.2)], ALL); u.draw([1, 0.7], [rect(0, 0.4, 12, 1.6)], ALL); u.click(9, 1.9, ALL);
    await u.replace([slabAt(0, [0, 0], [14, 5])]);
    await u.replace([slabAt(deg, from, [14, 5])]);
    u.undo();
    u.draw(at([1, 1.2]), [rect(0, 0.7, 14, 1.9).map(at)], ALL);
    assert.equal(new Set(u.areas.list.map((a) => JSON.stringify(a.cut))).size, 1, 'the same lines');
    seen.push(state(u));
  }
  alike(...seen);
});

test('an element turned in the newer version under a Zone: on its Part is what of the face is in that Zone then; back again', async () => {
  const o = await scene([slabAt(0, [0, 0])], [zone(-1, 5, -1, 11)]);
  o.click(2, 4, ALL); o.set({ 'slab~z1#a1': 10 });
  const m2 = o.now()[0][1], was = state(o);
  assert.equal(m2, 40);
  await o.replace([slabAt(180, [10, 8])]);   // in place: the Zone has the other half of it now, as big
  assert.deepEqual([o.now().reduce((n, x) => n + x[1], 0), o.lost()], [40, []]);
  await o.replace([slabAt(0, [0, 0])]); alike(state(o), was, 'back');
  await o.replace([slabAt(20, [0, 1])]);
  assert.equal(o.lost().length, 0); assert.ok(o.now().reduce((n, x) => n + x[1], 0) > 20);
  await o.replace([slabAt(0, [0, 0])]); alike(state(o), was, 'back again');
});

test('an Area on a side, on the end and below of a wall turned in the newer version, with a shape on its long side: each on its own side still; saved, back', async () => {
  const wallAt = (deg, d) => ({ ...slab, solid: plan([[0, 0.3], [10, 0.3], [10, 0], [0, 0]].map(turnedTo(deg, d)), 0, 3) }), c = [5, -0.15, 1.5];
  // (places and ways in the wall's own way, x along it, z across it, then in the file's own coordinates: x, -z, y)
  const long = [[4, 1.5, 0.3], [0, 0, 1]], end = [[10, 2, 0.15], [1, 0, 0]], below = [[7, 0, 0.1], [0, -1, 0]], own = ([x, y, z]) => [x, -z, y], ring = [[1, 0.5], [3, 0.5], [3, 1.5], [1, 1.5]].map(([x, y]) => [x, -0.3, y]), cut = [{ points: ring, closed: true }];
  const spec = ([p, n], more = {}) => ({ on: 'm1/slab', part: null, p: own(p), n: own(n), c, ...more });
  for (const [deg, d] of TURNS) {
    const o = await scene([wallAt(0, [0, 0])]);
    o.areas.draw([spec(long, { cut }), spec([[2, 1, 0.3], [0, 0, 1]], { cut, shape: true }), spec(end), spec(below)]);
    o.update();
    const was = state(o), at = ([x, y, z]) => { const [a, b] = turnedTo(deg, d)([x, z]); return V(a, y, b); }, way = ([x, y, z]) => { const [a, b] = turnedTo(deg, [0, 0])([x, z]); return V(a, y, b).toArray(); };
    assert.deepEqual(sizes(o.now()).map((x) => x[1]).sort((p, q) => p - q), [0.9, 2, 3, 28], `${deg}`);
    await o.replace([wallAt(deg, d)]);
    alike(state(o), was, `${deg}`);
    const who = (p, n) => o.items.marks.filter((m) => o.items._holds(m, at(p), way(n))).map((m) => m.id).join();
    const [low, inShape, far] = [[1.1, 0.3], [1.1, 0.7], [8.9, 0.6]].map(([x, y]) => who([x, y, 0.3], [0, 0, 1]));
    assert.ok(low && low === far && inShape && inShape !== low, `${deg}: ${[low, inShape, far]}`);
    assert.deepEqual([who(...end), who(...below)].map(Boolean), [true, true], `${deg}`);
    assert.equal(who([1.1, 0.6, 0], [0, 0, -1]), '');
    alike(state(await scene([wallAt(deg, d)], [], o.saved())), was, `${deg}, opened again`);
    await o.replace([wallAt(0, [0, 0])]); alike(state(o), was, `${deg}, back`);
  }
});

test('on the Part of a Zone that stays: what of the face is in that Zone, wherever the slab goes; cut with a line too; back again', async () => {
  const o = await scene([slab], [zone(-1, 5)]);
  o.click(8, 2, ALL);
  o.set({ 'slab~#a1': 50 });
  for (const [x, m2] of [[3, 80], [-8, 70], [0, 50], [-8, 70], [3, 80]]) {
    await o.replace(moved([slab], x));
    assert.deepEqual([o.now(), o.lost()], [[['a1', m2, 50]], []], `at ${x}`);
    const again = await scene(moved([slab], x), [zone(-1, 5)], o.saved());
    assert.deepEqual(again.now(), o.now());
  }
  const p = await scene([slab], [zone(-50, 50, -1, 5)]);
  p.click(2, 2, ALL);
  p.lines('a1', [[[5, 0], [5, 10]]]);
  for (const [z, m2] of [[-5.5, 27.5], [-7, 20], [0, 25]]) {
    await p.replace(moved([slab], 0, 0, z));
    assert.deepEqual([sizes(p.now()).sort(by), p.lost()], [[['a1', m2], ['a2', m2]], []], `at ${z}`);
  }
  // the piece on this side of the line taken off: the one on the other side has what of its own is in the Zone, and no more
  for (const [z, m2] of [[1, 15], [2, 5], [3, 0], [-3, 55]]) {
    const o = await scene([slab], [zone(-50, 50, -50, 5)]);
    o.click(5, 1, ALL);
    o.lines('a1', [[[0, 2.5], [10, 2.5]]]);
    o.click(5, 1, ALL);
    const was = state(o);
    await o.replace(moved([slab], 0, 0, z));
    assert.deepEqual(o.now().map((x) => x[1]), m2 ? [m2] : [], `the slab ${z} m on`);
    await o.replace([slab]);
    alike(state(o), was);
  }
  // a piece in a closed line that is not in the Zone any more is not counted, and does not become all of what is; the piece beside it does
  for (const off of ['a1', 'a2']) {
    const q = await scene([slab], [zone(-50, 50, -1, 5)]);
    q.click(4, 4, ALL);
    q.draw([2, 2], [ONE], ALL);
    assert.deepEqual(sizes(q.now()), [['a1', 46], ['a2', 4]]);
    q.click(...(off === 'a1' ? [4, 4] : [2, 2]), ALL);
    const was = state(q);
    await q.replace(moved([slab], 0, 0, 4.5));
    assert.deepEqual([sizes(q.now()), q.lost()], off === 'a1' ? [[], ['a2']] : [[['a1', 5]], []]);
    await q.replace([slab]);
    alike(state(q), was);
  }
});

test('an opening that comes in the middle of a drawn shape: the shape has what is left of it, the rest of the face stays the rest; the slab moved too; Undo of Replace; saved and opened again', async () => {
  const W = [wall(5)], S = [10, 10], cases = [   // the walls, the shape, the opening, what is left of it, of the face beside it (the part up to the wall)
    [[], rect(4, 3, 6, 7), [4.5, 4, 5.5, 6], 6, 92], [[], rect(3, 3, 7, 7), [4.5, 4.5, 5.5, 5.5], 15, 84], [W, rect(0.5, 3, 4.5, 7), [2, 4.5, 3, 5.5], 15, 34], [W, rect(1, 3, 4, 7), [1.5, 3.75, 3.5, 6.25], 7, 38],
    // nearly all of it; past one of its sides; all of it, and then some
    [[], rect(4, 3, 6, 7), [4.05, 3.05, 5.95, 6.95], 0.59, 92], [W, rect(1, 3, 4, 7), [1.05, 3.05, 3.95, 6.95], 0.69, 38], [[], rect(4, 3, 6, 7), [4.5, 2, 5.5, 6], 5, 91], [W, rect(1, 3, 4, 7), [1.5, 2, 3.5, 6], 6, 36],
    [[], rect(4, 3, 6, 7), [3.5, 2.5, 6.5, 7.5], 0, 85], [W, rect(1, 3, 4, 7), [0.5, 2.5, 4.5, 7.5], 0, 30],
  ];
  for (const [walls, shape, opening, left, rest] of cases) for (const [dx, dz] of [[0, 0], ...FAR]) for (const marked of [false, true, 'first']) {
    const how = walls.length ? BY : ALL, o = await scene([slab, ...walls]), what = `${JSON.stringify([shape, opening])} moved ${[dx, dz]}, the rest ${marked}`;
    if (marked === 'first') o.click(3, 5, how);   // (its own point in the shape drawn over it then, and in the opening)
    o.draw([shape[0][0] + 0.5, 5], [shape], how);
    if (marked === true) o.click(0.3, 9.5, how);
    const id = marked === 'first' ? 'a2' : 'a1', other = marked === 'first' ? 'a1' : 'a2', was = state(o);
    await o.replace([slabOf([dx, dz, S[0] + dx, S[1] + dz], [[opening[0] + dx, opening[1] + dz, opening[2] + dx, opening[3] + dz]]), ...moved(walls, dx, 0, dz)]);
    const then = [...(left ? [[id, left]] : []), ...(marked ? [[other, rest]] : [])].sort(by);
    assert.deepEqual([sizes(o.now()).sort(by), o.lost()], [then, left ? [] : [id]], what);
    const again = await scene([slabOf([dx, dz, S[0] + dx, S[1] + dz], [[opening[0] + dx, opening[1] + dz, opening[2] + dx, opening[3] + dz]]), ...moved(walls, dx, 0, dz)], [], o.saved());
    alike(state(again), state(o), `${what}: opened again`);
    await o.replace([slab, ...walls]);
    alike(state(o), was, `${what}: back`);
  }
});

test('an opening that cuts a drawn shape or a strip in two: one Area with both pieces and all of its kg; the slab moved too; without the opening again; Undo; saved and opened again', async () => {
  const S = [0, 0, 10, 10], at = (r, [dx, dz]) => [r[0] + dx, r[1] + dz, r[2] + dx, r[3] + dz], total = (o) => o.now().reduce((n, x) => n + x[1], 0);
  const shape = (o, how) => o.draw([5, 3.5], [rect(4, 3, 6, 7)], how), rest = (o, how) => o.click(1, 1, how), strip = (o, how) => { o.click(5, 5, how); o.lines('a1', [[[0, 3], [10, 3]], [[0, 7], [10, 7]]]); };
  const cases = [   // what is drawn, a point in the Area cut in two, the opening, its m² before and after it, all of them after it
    ['a shape', [shape, rest], [5, 3.5], [3, 4.5, 7, 5.5], 8, 6, 96], ['a shape, its other side bigger', [shape, rest], [5, 3.5], [3, 3.5, 7, 4.5], 8, 6, 96], ['a shape, the rest marked first', [rest, shape], [5, 3.5], [3, 4.5, 7, 5.5], 8, 6, 96],
    ['a shape alone', [shape], [5, 3.5], [3, 4.5, 7, 5.5], 8, 6, 6], ['a strip', [strip], [1, 5], [4, 2.5, 6, 7.5], 40, 32, 90], ['a strip, its point in the opening', [strip], [1, 5], [4.5, 2, 5.5, 8], 40, 36, 94],
  ];
  for (const [what, steps, spot, opening, before, after, all] of cases) for (const d of [[0, 0], ...FAR]) for (const split of [false, true]) {
    const zones = split ? [zone(-1, 5.2)] : [], here = (z) => zonesAt(z, d), said = `${what}, moved ${d}${split ? ', split' : ''}`, cut = [slabOf(at(S, d), [at(opening, d)])], plain = [slabOf(at(S, d))];
    const o = await scene([slab], zones);
    for (const step of steps) step(o, split ? ZONED : ALL);
    const m2Of = (id) => o.now().filter((x) => x[0].split(' ')[0] === id).reduce((n, x) => n + x[1], 0), its = o.items.all.find((a) => isOnFace(a.face, to2(a.face.flat.plane, [spot[0] - a._c.x, 2 - a._c.y, spot[1] - a._c.z]))).id;
    const list = o.areas.list.map((a) => a.id);
    o.set({ [`slab#${its}`]: 9 });
    const was = state(o), sum = total(o);
    near(m2Of(its), before, said);
    const isRight = () => { near(m2Of(its), after, said); near(total(o), all, said); near(o.kg(), 9, said); assert.deepEqual([o.areas.list.map((a) => a.id), o.lost()], [list, []], said); };
    await o.replace(cut, here(zones));
    isRight();
    const then = state(o), again = await scene(cut, here(zones), o.saved());
    alike(state(again), then, `${said}: opened again`);
    await again.replace(plain, here(zones));   // (nothing known of it but what the file has)
    alike(state(again), was, `${said}: opened again, and then without the opening`);
    await o.replace(plain, here(zones));
    alike(state(o), was, `${said}: without the opening again`);
    assert.ok(!o.areas.list.some((a) => 'also' in a), said);
    await o.replace(cut, here(zones));
    isRight();
    await o.replace([slab], zones);
    alike(state(o), was, `${said}: Undo of Replace`);
    near(total(o), sum, said);
  }
});

test('an Area an opening cut in two: a step from before the newer version taken back, one more opening, other pieces not marked, its lines and another shape drawn again, taken off', async () => {
  const open = [slabOf([0, 0, 10, 10], [[4, 2.5, 6, 7.5]])], strip = async (off = null) => { const o = await scene([slab]); o.click(5, 5, ALL); o.lines('a1', [[[0, 3], [10, 3]], [[0, 7], [10, 7]]]); if (off) o.click(...off, ALL); return o; }, m2 = (o) => o.now().map((x) => x[1]).sort((a, b) => a - b);
  // the strip taken off before it, and there again after it; the side taken off: that stays off
  const o = await strip([5, 5]);
  await o.replace(open);
  assert.deepEqual(m2(o), [29, 29]);
  o.undo();
  assert.deepEqual([m2(o), o.lost()], [[29, 29, 32], []]);
  alike(state(await scene(open, [], o.saved())), state(o));
  const side = await strip([5, 1]);
  await side.replace(open);
  assert.deepEqual(m2(side), [29, 32]);
  // one more opening across one of its pieces, one over all of the other
  const more = await strip();
  await more.replace(open);
  await more.replace([slabOf([0, 0, 10, 10], [[4, 2.5, 6, 7.5], [7, 2.5, 8, 7.5]])]);
  assert.deepEqual(m2(more), [28, 28.5, 28.5]);
  await more.replace([slabOf([0, 0, 10, 10], [[0.5, 2.5, 6, 7.5]])]);
  assert.deepEqual(m2(more), [18, 27.25, 27.25]);
  // two Areas on both sides of an opening there was from the start stay two, also with one of them taken off
  for (const off of [false, true]) {
    const two = await scene(open);
    two.click(1, 5, ALL);
    two.lines('a1', [[[0, 3], [10, 3]], [[0, 7], [10, 7]]]);
    assert.deepEqual(m2(two), [16, 16, 29, 29]);
    if (off) two.click(9, 5, ALL);
    const was = state(two);
    await two.replace([slabOf([0, 0, 10, 10], [[4, 2.5, 6, 7.5], [1, 2.5, 2, 7.5]])]);
    assert.deepEqual(m2(two), [12, ...(off ? [] : [16]), 28.5, 28.5]);
    await two.replace(open);
    alike(state(two), was);
  }
  // drawn again: the Area stays one, and another shape beside it changes nothing of it
  const q = await scene([slab]);
  q.draw([5, 3.5], [rect(4, 3, 6, 7)], ALL);
  q.set({ 'slab#a1': 9 });
  await q.replace([slabOf([0, 0, 10, 10], [[3, 4.5, 7, 5.5]])]);
  assert.deepEqual(q.now(), [['a1', 6, 9]]);
  q.draw([1, 1], [rect(0.5, 0.5, 1.5, 1.5)], ALL);
  assert.deepEqual(q.now().sort(by), [['a1', 6, 9], ['a2', 1, null]]);
  alike(state(await scene([slabOf([0, 0, 10, 10], [[3, 4.5, 7, 5.5]])], [], q.saved())), state(q));
  q.undo();
  q.lines('a1', [rect(4, 3, 7, 7)]);
  assert.deepEqual(q.now(), [['a1', 9, 9]]);
  q.undo();
  assert.deepEqual(q.now(), [['a1', 6, 9]]);
  await q.replace([slab]);
  assert.deepEqual(q.now(), [['a1', 8, 9]]);
  // a click on either of its pieces takes it off; Undo
  for (const at of [[5, 3.5], [5, 6.5]]) {
    await q.replace([slabOf([0, 0, 10, 10], [[3, 4.5, 7, 5.5]])]);
    q.click(...at, ALL);
    assert.deepEqual(q.now(), []);
    q.undo();
    assert.deepEqual(q.now(), [['a1', 6, 9]]);
  }
  // cut with one more line: what that divides is two Areas, together its m² and kg
  const cut = await strip();
  cut.set({ 'slab#a2': 9 });
  await cut.replace(open);
  const id = cut.now().find((x) => x[1] === 32)[0], kg = cut.kg();
  cut.lines(id, [[[0, 3], [10, 3]], [[0, 7], [10, 7]], [[2, 3], [2, 7]]]);
  assert.deepEqual(m2(cut), [8, 24, 29, 29]);
  near(cut.kg(), kg, 'cut once more');
});

test('an opening in the middle of a shape, and a step from before the newer version taken back after it: as if it had not been done; the same split at Zones, and on a Part', async () => {
  const holed = ([dx, dz], [a, b, c, d]) => slabOf([dx, dz, 10 + dx, 10 + dz], [[a + dx, b + dz, c + dx, d + dz]]);
  for (const to of [[0, 0], ...FAR]) {
    // a shape beside a wall taken off, the rest clicked, the shape made the full face
    const W = [wall(5)], shape = rect(1, 3, 4, 7), next = [holed(to, [1.05, 3.05, 3.95, 6.95]), ...moved(W, to[0], 0, to[1])];
    for (const [step, left] of [[(o) => o.click(2.5, 5, BY), 0.69], [(o) => o.click(0.3, 9.5, BY), 0.69], [(o) => o.full('a1'), 0.69]]) {
      const o = await scene([slab, ...W]);
      o.draw([2.5, 5], [shape], BY);
      step(o);
      await o.replace(next);
      o.undo();
      assert.deepEqual([sizes(o.now()), o.lost()], [[['a1', left]], []], `${step}, ${to}`);
    }
    // over a Zone's end: each piece has what is left of it; and drawn on the Part of that Zone
    const zones = [zone(-1, 5)], o = await scene([slab], zones), p = await scene([slab], zones), hole = holed(to, [3.1, 3.1, 6.9, 6.9]);
    o.draw([4, 5], [rect(3, 3, 7, 7)], ZONED);
    p.click(2, 2, ALL);
    p.draw([2, 5], [rect(1, 3, 4, 7)], ALL);
    assert.deepEqual([sizes(o.now()), sizes(p.now()).sort(by)], [[['a1 z1', 8], ['a1 -', 8]], [['a1', 38], ['a2', 12]]]);
    const was = [state(o), state(p)];
    for (const [c, solid, then] of [[o, hole, [['a1 -', 0.78], ['a1 z1', 0.78]]], [p, holed(to, [1.05, 3.05, 3.95, 6.95]), [['a1', 38], ['a2', 0.69]]]]) {
      await c.replace([solid], zonesAt(zones, to));
      assert.deepEqual([sizes(c.now()).sort(by), c.lost()], [then, []], String(to));
      const again = await scene([solid], zonesAt(zones, to), c.saved());
      alike(state(again), state(c));
      await c.replace([slab], zones);
    }
    alike(state(o), was[0]);
    alike(state(p), was[1]);
  }
});

test('a step taken back two versions after it: the Areas it did not touch are what they are in the version there is, not in the one of that step', async () => {
  const w = (x) => ({ ...wall(3), solid: box(x, 2, 0, x + 0.2, 2.3, 10) }), last = [slabOf([-4, 0, 6, 10]), w(-1)];
  const o = await scene([slab, w(3)]);
  o.click(4, 9, BY);
  o.click(2, 9, BY);
  assert.deepEqual(sizes(o.now()), [['a1', 68], ['a2', 30]]);
  await o.replace([slabOf([-0.5, 0, 10, 10])]);   // no wall: A1 has it all
  o.draw([5.7, 1.2], [rect(5.5, 1, 7.5, 2)], BY);
  await o.replace([slabOf([-3, 0, 10, 10]), w(3)]);
  await o.replace(last);
  assert.deepEqual([sizes(o.now()).find(([id]) => id === 'a2'), o.lost()], [['a2', 30], []]);
  o.undo();
  assert.deepEqual([sizes(o.now()).sort(by), o.lost()], [[['a1', 68], ['a2', 30]], []]);
  assert.deepEqual(state(await scene(last, [], o.saved())).now, state(o).now, 'saved and opened again');
});

test('a line that ends in a shape at the edge, and the slab longer there: it goes on to the edge, so the half that was taken off stays off; two lines in one shape; back, saved and opened again', async () => {
  const plate = (...ring) => [{ ...slab, solid: plan([...ring].reverse(), 0, 2) }], to = (...xz) => [slabOf(xz)], across = (z, x0 = 0, x1 = 10) => [[x0, z], [x1, z]];
  // from: the slab, long: longer, more: longer still, corner: where its corner is then; lines, a click on what is taken off, shapes; the m² of what stays: before, longer, longer still; all: how many m² more all Areas have, where others get some too
  const cases = {
    'as in the issue': { long: to(0, 0, 11, 10), more: to(0, 0, 12, 10), m2: [48, 53, 58] },
    'an opening in what is new, on the line': { long: [slabOf([0, 0, 12, 10], [[10.5, 4.5, 11, 5.5]])], more: [slabOf([0, 0, 13, 10], [[10.2, 4.5, 11, 5.5], [11.5, 4.5, 12, 5.5]])], m2: [48, 57.75, 62.35] },
    'an opening over its old end': { long: [slabOf([0, 0, 11, 10], [[9.5, 4.5, 10.5, 5.5]])], more: [slabOf([0, 0, 12, 10], [[10, 4.5, 10.5, 5.5]])], shapes: [], m2: [50, 54.5, 59.75] },
    'the other end': { long: to(-1, 0, 10, 10), more: to(-2, 0, 10, 10), shapes: [[[1, 4.5], rect(0, 4, 2, 6)]], m2: [48, 53, 58] },
    'both ends': { long: to(-1, 0, 11, 10), more: to(-1.5, 0, 12, 10), shapes: [[[1, 4.5], rect(0, 4, 2, 6)], [[9, 4.5], rect(8, 4, 10, 6)]], m2: [46, 56, 63.5] },
    'moved too': { corner: [2.5, -4], long: to(2.5, -4, 13.5, 6), more: to(2.5, -4, 14.5, 6), m2: [48, 53, 58] },
    'a line drawn short of the edge': { long: to(0, 0, 11, 10), more: to(0, 0, 12, 10), lines: [across(5, 0, 9.7)], m2: [48, 53, 58] },
    'a line, and the shape, drawn past the edge': { long: to(0, 0, 11, 10), more: to(0, 0, 12, 10), lines: [across(5, -0.3, 10.3)], shapes: [[[9, 4.5], rect(8, 4, 10.3, 6)]], m2: [48, 52.7, 57.7], all: [5, 10] },
    'a slanted edge': { from: plate([0, 0], [10, 0], [8, 10], [0, 10]), long: plate([0, 0], [11, 0], [9, 10], [0, 10]), more: plate([0, 0], [12, 0], [10, 10], [0, 10]), shapes: [[[8, 4.5], [[7, 4], [9.2, 4], [8.8, 6], [7, 6]]]], m2: [45.4, 50.4, 55.4] },
    'the short leg of an L': { from: plate([0, 0], [10, 0], [10, 4], [6, 4], [6, 10], [0, 10]), long: plate([0, 0], [10, 0], [10, 4], [7, 4], [7, 10], [0, 10]), more: plate([0, 0], [10, 0], [10, 4], [8, 4], [8, 10], [0, 10]), lines: [across(7, 0, 6)], off: [3, 9], shapes: [[[5, 6.5], rect(4, 6, 6, 8)]], m2: [56, 59, 62] },
    'two lines in one shape': { long: to(0, 0, 11, 10), more: to(0, 0, 12, 10), lines: [across(3), across(7)], off: [5, 5], shapes: [[[9, 2.5], rect(8, 2, 10, 8)]], m2: [28, 31, 34], all: [6, 12] },
    'two lines that meet at the edge': { long: to(0, 0, 11, 10), more: to(0, 0, 12, 10), lines: [[[0, 3], [10, 5]], [[0, 7], [10, 5]]], off: [1, 5], shapes: [], m2: [40, 45.1, 50.4], all: [10, 20] },
  };
  for (const [what, { from = [slab], long: longer, more, lines = [across(5)], off = [5, 8], shapes = [[[9, 4.5], rect(8, 4, 10, 6)]], m2, corner = [0, 0], all }] of Object.entries(cases)) {
    const o = await scene(from), a1 = () => o.now().find((x) => x[0] === id)?.[1], sum = () => o.now().reduce((n, x) => n + x[1], 0), rest = () => sizes(o.now()).filter((x) => x[0] !== id);
    o.click(3, 1, ALL);
    o.lines('a1', lines);
    o.click(...off, ALL);
    const id = o.now().map((x) => x[0]).sort((x, y) => o.areas.get(y).p[1] - o.areas.get(x).p[1])[0];   // the one with the least z
    for (const [at, shape] of shapes) o.draw(at, [shape], ALL);
    o.set({ [`slab#${id}`]: 10 });
    const first = state(o), others = rest(), before = sum();
    near(a1(), m2[0], what);
    for (const [solids, size, k] of [[longer, m2[1], 0], [more, m2[2], 1], [longer, m2[1], 0]]) {
      await o.replace(solids);
      near(a1(), size, `${what}, ${size} m²`);
      if (!all) assert.deepEqual(rest(), others, what);
      near(sum() - before, all?.[k] ?? size - m2[0], `${what}, all of them`);
      assert.deepEqual(o.lost(), [], what);
      const again = await scene(solids, [], o.saved());
      alike(state(again), state(o), what);
      // what was taken off is still there to click, and nothing of the rest is in it
      const mark = on(again, solids === from ? [0, 0] : corner).click(...off, ALL);
      assert.match(mark, /^Marked /, what);
      assert.ok(again.now().find((x) => x[0] === id)[1] === a1() && again.now().reduce((n, x) => n + x[1], 0) > sum() + 5, `${what}: ${mark}`);
    }
    await o.replace(from);
    alike(state(o), first, what);
    alike(state(await scene(from, [], o.saved())), first, what);
  }
});

test('a line up to the edge, and the slab longer there: a shape drawn over its old end divides nothing else; a line up to a wall that is farther away: on to it, and as drawn when it is back', async () => {
  const cut = async (solids, how, end) => {
    const o = await scene(solids);
    o.click(2, 2, how);
    o.lines('a1', [[[0, 5], [end, 5]]]);
    o.click(2, 8, how);   // the other half taken off
    return o;
  }, lines = (o) => JSON.stringify(o.saved().areas.areas.map((a) => a.cut));
  const o = await cut([slab], ALL, 10);
  await o.replace([slabOf([0, 0, 12, 10])]);
  near(o.now()[0][1], 60);
  o.draw([9, 4.5], [rect(8, 4, 11, 6)], ALL);
  assert.deepEqual(o.now().map((x) => x[1]).sort((a, b) => a - b), [3, 57]);
  await o.replace([slab]);
  assert.deepEqual(o.now().map((x) => x[1]).sort((a, b) => a - b), [2, 48]);
  // nothing moved: a line drawn short of the edge ends where it was drawn; the slab longer and back: too, and with an opening between it and the edge it divides the face all the same
  const s = await cut([slab], ALL, 9), drawn = lines(s);
  for (const [solids, m2, isDrawn] of [[[slab], 50, true], [[slabOf([0, 0, 11, 10])], 55, false], [[slabOf([0, 0, 11, 10])], 55, false], [[slabOf([0, 0, 9.5, 10])], 47.5, true], [[slab], 50, true], [[slabOf([0, 0, 10, 10], [[9.3, 4.5, 9.7, 5.5]])], 49.8, false], [[slab], 50, true]]) {
    await s.replace(solids);
    near(s.now()[0][1], m2);
    assert.equal(lines(s) === drawn, isDrawn, `${m2} m²`);
  }
  // cut by elements: the wall at 5 m, then at 7 m, then none
  const at = (x) => [slab, { ...wall(x), name: 'wall' }], w = await cut(at(5), BY, 5);
  w.draw([4, 4.5], [rect(3, 4, 5, 6)], BY);
  const first = [state(w), lines(w)], sorted = () => w.now().map((x) => x[1]).sort((a, b) => a - b);
  assert.deepEqual(sorted(), [2, 23]);
  for (const [solids, m2] of [[at(7), 33], [[slab], 48], [at(7), 33]]) {
    await w.replace(solids);
    assert.deepEqual(sorted(), [2, m2]);
    alike(state(await scene(solids, [], w.saved())), state(w));
  }
  w.click(2, 8, BY);
  assert.deepEqual(sorted(), [2, 33, 33]);
  w.undo();
  await w.replace(at(5));
  alike(state(w), first[0]);
  assert.equal(lines(w), first[1]);
});

test('a shape from edge to edge, and the slab longer there: it goes on to the edge, as a line does, so the part that was taken off stays off; one that touches one edge, or none, keeps its size; with an opening across it too; back, Undo, saved and opened again', async () => {
  const plate = (...ring) => [{ ...slab, solid: plan([...ring].reverse(), 0, 2) }], to = (at, ...holes) => [slabOf(at, holes)], S = [0, 0, 10, 10], strip = rect(0, 4, 10, 6), walled = (x, x1 = 10) => [slabOf([0, 0, x1, 10]), wall(x)];
  // from: the slab; shape, off: a click on what is taken off, null: nothing; then, one after the other, the slab with the m² of A1 (what is beside the shape) and of the shape on it
  const cases = {
    'as in the issue': { m2: [40, 20], then: [[to([0, 0, 11, 10]), 44, 22], [to([0, 0, 13, 10]), 52, 26], [to([0, 0, 11, 10]), 44, 22]] },
    'the other edge': { m2: [40, 20], then: [[to([-1, 0, 10, 10]), 44, 22], [to([-2.5, 0, 10, 10]), 50, 25]] },
    'both edges': { m2: [40, 20], then: [[to([-1, 0, 11, 10]), 48, 24], [to([-1, 0, 10, 10]), 44, 22], [to([-1, 0, 12, 10]), 52, 26]] },
    'moved too': { m2: [40, 20], then: [[to([2.5, -4, 13.5, 6]), 44, 22], [to([5, 5, 17, 15]), 48, 24]] },
    'wider, not longer': { m2: [40, 20], then: [[to([0, 0, 10, 12]), 40, 20], [to([0, 0, 11, 12]), 44, 22]] },
    'drawn past the edges': { shape: rect(-0.3, 4, 10.3, 6), m2: [40, 20], then: [[to([0, 0, 11, 10]), 44, 22], [to([-1, 0, 11, 10]), 48, 24]] },
    'an opening right across it': { m2: [40, 20], then: [[to([0, 0, 11, 10], [7, 3.5, 8, 6.5]), 43.5, 20], [to([0, 0, 12, 10], [7, 3.5, 8, 6.5], [10.5, 3.5, 11, 6.5]), 47.25, 21]] },
    'an opening over its old end': { m2: [40, 20], then: [[to([0, 0, 12, 10], [9.5, 3.5, 10.5, 6.5]), 47.5, 22]] },
    'an opening past its old end': { m2: [40, 20], then: [[to([0, 0, 13, 10], [10.5, 3.5, 11.5, 6.5]), 51.5, 24]] },
    'a slanted edge': { from: plate([0, 0], [10, 0], [8, 10], [0, 10]), shape: [[0, 4], [9.2, 4], [8.8, 6], [0, 6]], m2: [38.4, 18], then: [[plate([0, 0], [11, 0], [9, 10], [0, 10]), 42.4, 20], [plate([0, 0], [11, 0], [11, 10], [0, 10]), 44, 22]] },
    'all of the end of the slab': { shape: rect(6, 0, 10, 10), off: null, m2: [60, 40], then: [[to([0, 0, 10, 11]), 66, 44], [to([0, 0, 11, 11]), 66, 55], [to([0, 0, 11, 10]), 60, 50]] },
    'across a corner of the slab': { shape: [[6, 0], [8, 0], [10, 2], [10, 4]], off: [9.7, 0.3], m2: [92, 6], then: [[to([0, 0, 11, 10]), 97.5, 8]] },
    'over a wall, cut by elements': { from: walled(5), how: BY, m2: [20, 10], then: [[walled(5, 11), 20, 10], [walled(6, 11), 24, 12]] },
    // these keep their size
    'in a corner of the slab': { shape: rect(7, 0, 10, 3), off: null, m2: [91, 9], then: [[to([0, 0, 11, 10]), 101, 9], [to([0, -1, 11, 10]), 112, 9]] },
    'at one edge and up to a wall': { from: walled(5), shape: rect(0, 7, 5.1, 10), off: null, how: BY, m2: [35, 15], then: [[[slabOf([-1, 0, 10, 10]), wall(5)], 45, 15]] },
    'at one edge': { shape: rect(8, 4, 10, 6), off: null, m2: [96, 4], then: [[to([0, 0, 11, 10]), 106, 4], [to([-1, 0, 11, 10]), 116, 4]] },
    'past one edge': { shape: rect(8, 4, 10.3, 6), off: null, m2: [96, 4], then: [[to([0, 0, 11, 10]), 105.4, 4.6]] },
    'most of it past one edge': { shape: rect(9.9, 4, 12, 6), off: null, m2: [99.8, 0.2], then: [[to([0, 0, 11, 10]), 107.8, 2.2]] },
    'at none': { shape: rect(4, 4, 6, 6), off: null, m2: [96, 4], then: [[to([0, 0, 11, 10]), 106, 4]] },
    'from an edge to an opening': { from: to(S, [6, 3, 8, 7]), shape: rect(0, 4, 6, 6), off: null, m2: [80, 12], then: [[to([-1, 0, 10, 10], [6, 3, 8, 7]), 90, 12]] },
  };
  for (const [what, { from = [slab], shape = strip, off = [3, 8], how = ALL, m2, then }] of Object.entries(cases)) {
    const o = await scene(from), of = (o, id) => o.now().find((x) => x[0] === id)?.[1] ?? 0, isRight = (o, [a, b], more) => { near(of(o, id), a, `${what}, beside it, ${more}`); near(of(o, on), b, `${what}, the shape, ${more}`); near(o.now().reduce((n, x) => n + x[1], 0), a + b, `${what}, all, ${more}`); };
    const spot = [(Math.max(0, shape[0][0]) + Math.min(9.99, shape[1][0])) / 2 + 0.003, shape[0][1] + 0.5], at = ([x, z]) => o.items.marks.find((a) => isOnFace(a.face, to2(a.face.flat.plane, [x - a._c.x, 2 - a._c.y, z - a._c.z])))?.id;
    o.click(3, 1, how);
    o.draw(spot, [shape], how);
    if (off) o.click(...off, how);
    const id = at([3, 1]), on = at(spot);
    o.set({ [`slab#${on}`]: 9 });
    const first = state(o), lines = o.areas.get(on).cut;
    isRight(o, m2, 'before');
    for (const [k, [solids, a, b]] of then.entries()) {
      await o.replace(solids);
      isRight(o, [a, b], k);
      assert.deepEqual([o.lost(), o.now().find((x) => x[0] === on)[2]], [[], 9], what);
      const again = await scene(solids, [], o.saved());
      alike(state(again), state(o), `${what}: opened again`);
      // back there after it: as in the file, on the slab there was
      await again.replace(from);
      if (!['moved too', 'a slanted edge'].includes(what)) isRight(again, m2, 'opened again, and back');
    }
    await o.replace(from);
    alike(state(o), first, `${what}: back`);
    assert.deepEqual(o.areas.get(on).cut, lines, `${what}: as drawn`);
    if (!off) continue;
    // what was taken off, back with Undo in the longer one
    await o.replace(then[0][0]);
    o.undo();
    assert.equal(o.now().length, 3, what);
    if (what === 'as in the issue') assert.deepEqual(sizes(o.now()).sort(by), [['a1', 44], ['a2', 22], ['a3', 44]]);
  }
});

test('a slab longer in one version, and in the next an opening that ends where its edge was, or 3 mm past it: the lines, and a shape, still go on to the edge there is now', async () => {
  for (const [isShape, past] of [[false, 0], [true, 0], [false, 0.003], [true, 0.003]]) {
    const o = await scene([slab]), what = isShape ? 'a shape' : 'lines', is = (rest, strip) => { near(o.now().find((x) => x[0] === on)[1], strip, `${what}: the strip`); near(o.now().reduce((n, x) => n + x[1], 0), rest + strip, `${what}: all`); };
    o.click(5, 1, ALL);
    if (isShape) o.draw([5, 5.5], [rect(0, 5, 10, 6)], ALL); else o.lines('a1', [[[0, 5], [10, 5]], [[0, 6], [10, 6]]]);
    const on = o.items.marks.find((a) => isOnFace(a.face, to2(a.face.flat.plane, [5 - a._c.x, 2 - a._c.y, 5.5 - a._c.z]))).id;
    o.click(5, 9, ALL);   // the far side taken off
    is(50, 10);
    await o.replace([slabOf([0, 0, 12, 10])]);
    is(60, 12);
    await o.replace([slabOf([0, 0, 12, 10], [[9 + past, 4, 10 + past, 7]])]);
    is(59, 11);
    await o.replace([slab]);
    is(50, 10);
  }
});

test('a strip across a leg of an L-shaped slab, right at the inner corner, and one at an angle whose end is only partly past the edge: they go on to the edge too', async () => {
  const plate = (ring) => { const g = prism(ring.map(([x, z]) => [x, -z]).reverse(), [], 0, 2), lay = (l) => l.map((_, i) => (i % 3 === 0 ? l[i] : i % 3 === 1 ? l[i + 1] : -l[i - 1])); return { ...slab, solid: { positions: lay(g.positions), normals: lay(g.normals), indices: g.indices } }; };
  const leg = (w) => [plate([[0, 0], [10, 0], [10, 4], [w, 4], [w, 10], [0, 10]])], turned = rect(-5.35, -1, 5.35, 1).map(([x, z]) => [5 + 0.94 * x - 0.342 * z, 5 + 0.342 * x + 0.94 * z]);
  const m2 = (o, id) => o.now().find((x) => x[0] === id)?.[1] ?? 0, first = (o) => JSON.stringify(o.now().map((x) => [x[0], x[1].toFixed(2)]));
  const o = await scene(leg(4));
  o.click(1, 1, ALL); o.draw([2, 5], [rect(0, 4, 4, 6)], ALL); o.click(2, 9, ALL);
  const was = first(o);
  await o.replace(leg(5));
  near(m2(o, 'a1'), 40, 'beside it'); near(m2(o, 'a2'), 10, 'the strip');
  await o.replace(leg(4));
  assert.equal(first(o), was);
  const t = await scene([slab]);
  t.click(3, 0.5, ALL); t.draw([5, 5], [turned], ALL); t.click(3, 9.5, ALL);
  const drawn = first(t);
  await t.replace([slabOf([0, 0, 10, 10], [[1, 0.5, 2, 1.5]])]);   // (not longer: no more of it than was drawn)
  near(m2(t, 'a2'), +JSON.parse(drawn).find((x) => x[0] === 'a2')[1], 'the same slab');
  await t.replace([slabOf([0, 0, 12, 10])]);
  assert.ok(!t.items.marks.some((a) => isOnFace(a.face, to2(a.face.flat.plane, [3 - a._c.x, 2 - a._c.y, 9.5 - a._c.z]))), 'what was taken off stays off');
  assert.ok(m2(t, 'a1') < 60 && m2(t, 'a2') < 28, JSON.stringify(t.now()));
  await t.replace([slab]);
  assert.equal(first(t), drawn);
});

test('a strip with a pointed end, or drawn as two shapes end to end, and the slab longer there: it goes on to the edge, so the part that was taken off beside it stays off; back, saved; one that ends short of the edge keeps its size', async () => {
  const back = (ring) => ring.map(([x, z]) => [10 - x, z]), tip = [[-1, 4], [9, 4], [10, 5], [9, 6], [-1, 6]], past = [[0, 4], [9.5, 4], [10.4, 5], [9.5, 6], [0, 6]], both = [[0, 5], [1, 4], [9, 4], [10, 5], [9, 6], [1, 6]];
  const cases = [   // its shapes; the longer slab; its m² before and after; how far the rest beside it reaches then
    ['a pointed end', [tip], [0, 12], 19, 21], ['one past the edge', [past], [0, 12], 19.72, 21.51], ['pointed at both ends', [both], [0, 12], 18, 20], ['the point at the end that moves the other way', [back(tip)], [-2, 10], 19, 21],
    ['two shapes end to end', [rect(-1, 4, 5, 6), rect(5, 4, 11, 6)], [0, 12], 20, 24], ['three, one a little wider', [rect(0, 4, 3, 6), rect(3, 3.5, 6, 6.5), rect(6, 4, 10, 6)], [0, 12], 23, 27], ['two that lie over each other', [rect(0, 4, 6, 6), rect(5, 4, 10, 6)], [0, 12], 20, 24],
    ['two, the second pointed', [rect(0, 4, 5, 6), [[5, 4], [9, 4], [10, 5], [9, 6], [5, 6]]], [0, 12], 19, 21],
  ];
  for (const [what, shapes, [x0, x1], before, after] of cases) {
    const o = await scene([slab]);
    o.click(5, 1, ALL); o.draw([5, 5], shapes, ALL);
    const other = o.items.all.find((a) => isOnFace(a.face, to2(a.face.flat.plane, [5 - a._c.x, 2 - a._c.y, 9 - a._c.z])));
    o.areas.remove([other.id]); o.update();
    const its = () => o.now().filter((x) => o.areas.get(x[0]).id !== (o.items.all.find((a) => isOnFace(a.face, to2(a.face.flat.plane, [5 - a._c.x, 2 - a._c.y, 1 - a._c.z])))?.id)).reduce((n, x) => n + x[1], 0), was = state(o);
    assert.ok(Math.abs(its() - before) < 0.02, `${what}: ${its()} for ${before}`);
    await o.replace(long(x0, x1));
    assert.ok(Math.abs(its() - after) < 0.06, `${what}, longer: ${its()} for ${after}`);
    for (const x of [x0 + 0.3, 3.3, 5.3, 9.3, x1 - 0.3]) for (const z of [0.4, 2.9, 7.1, 9.6]) assert.equal(o.items.all.some((a) => isOnFace(a.face, to2(a.face.flat.plane, [x - a._c.x, 2 - a._c.y, z - a._c.z]))), z < 5, `${what}: at ${x}, ${z}`);
    const again = await scene(long(x0, x1), [], o.saved()); alike(state(again), state(o), what);
    await o.replace([slab]); alike(state(o), was, `${what}: back`);
  }
  for (const shape of [[[2, 4], [9, 4], [10, 5], [9, 6], [2, 6]], [[0, 4], [8.5, 4], [9.5, 5], [8.5, 6], [0, 6]], [[0, 0], [2, 0], [3, 1.5], [2, 3], [0, 3]]]) {
    const o = await scene([slab]);
    o.draw([5, 5], [shape], ALL); const m2 = o.now()[0][1]; await o.replace(long(0, 12)); near(o.now()[0][1], m2, `keeps its size: ${shape}`);
  }
});

test('a strip an opening cut in two, cut by elements: both pieces stay its when the wall there goes, or is somewhere else; and made so when a wall stands in it', async () => {
  const hole = [[4, 3, 6, 7]], strip = async (from, how) => { const o = await scene(from); o.click(3, 1, how); o.draw([1, 5], [rect(0, 4, 10, 6)], how); o.set({ 'slab#a2': 9 }); return o; };
  const is = (o, m2, what) => { near(o.now().find((x) => x[0] === 'a2')[1], m2, what); near(o.kg(), 9, `${what}: kg`); };
  const o = await strip([slab, wall(7)], BY);
  is(o, 14, 'before');
  await o.replace([slabOf([0, 0, 10, 10], hole), wall(7)]); is(o, 10, 'the opening');
  await o.replace([slabOf([0, 0, 10, 10], hole)]); is(o, 16, 'no wall');
  await o.replace([slab]); is(o, 20, 'no opening');
  const p = await strip([slab, wall(7)], BY);
  await p.replace([slabOf([0, 0, 10, 10], hole), wall(9)]); is(p, 14, 'both in one version');
  const q = await strip([slab, wall(8)], ALL);
  await q.replace([slabOf([0, 0, 10, 10], hole), wall(8)]); is(q, 16, 'not cut by it');
  q.by('a2'); is(q, 12, 'cut by it');
  const again = await scene([slabOf([0, 0, 10, 10], hole), wall(8)], [], q.saved());
  near(again.now().find((x) => x[0] === 'a2')[1], 12, 'opened again');
  q.undo(); is(q, 16, 'Undo');
  // a shape drawn from the rest beside it, that is not cut by elements, over one of the two pieces: the other stays its
  const t = await scene([slab, wall(7)]);
  t.draw([1.2, 4.2], [rect(1, 4, 6.5, 6)], ALL); t.click(0.3, 0.3, ALL);
  await t.replace([slabOf([0, 0, 10, 10], [[4, 3, 5, 7]]), wall(7)]);
  t.by('a1');
  const m2 = () => t.now().reduce((n, x) => n + x[1], 0), all = m2();
  t.draw([3, 7.5], [rect(2, 5, 3, 8)], ALL);
  near(m2(), all, 'none is lost'); near(t.now().find((x) => x[0] === 'a1')[1], 8, 'both of its pieces, without what the new shape has');
});

/** The spots (x, z) of a slab's top, a grid of them, that an Area (its id; none: any) has: [[x, z], ...]; at: where the slab is; two on one spot are said. */
function spotsOf(o, id = null, [dx, dz] = [0, 0], [w, d] = [10, 10]) {
  const out = [];
  for (let x = 0.137; x < w; x += 0.31) for (let z = 0.119; z < d; z += 0.33) {
    const has = o.items.all.filter((a) => a.face.flat && Math.abs(a._c.y + a.face.flat.plane.origin[1] - 2) < 0.01 && isOnFace(a.face, to2(a.face.flat.plane, [x + dx - a._c.x, 2 - a._c.y, z + dz - a._c.z])));
    assert.ok(has.length < 2, `twice at ${x}, ${z}: ${has.map((a) => a.id)}`);
    if (has.length && (id == null || has[0].id === id)) out.push(`${x.toFixed(2)},${z.toFixed(2)}`);
  }
  return out;
}

test('an opening from wall to wall, or as wide as the Zone: one Area with both sides of it and all of its kg; a shape and a strip there too; one more opening; back, Undo, saved and opened again', async () => {
  const S = [0, 0, 10, 10], walls = [wall(3), wall(7)], at = (r, [dx, dz]) => [r[0] + dx, r[1] + dz, r[2] + dx, r[3] + dz];
  const face = (how) => (o) => o.click(5, 1, how), shape = (how) => (o) => o.draw([5, 3], [rect(4, 3, 6, 7)], how), strip = (how) => (o) => { o.click(5, 1, how); o.lines('a1', [[[4, -1], [4, 11]], [[6, -1], [6, 11]]]); for (const a of [...o.items.marks]) if (!isOnFace(a.face, to2(a.face.flat.plane, [5 - a._c.x, 2 - a._c.y, 1 - a._c.z]))) o.areas.remove([a.id]); o.update(); };
  const cases = [   // what, what stands on it, Zones, what is marked, the opening, m² before and after it, and with one more
    ['cut by elements', walls, [], face(BY), [2.5, 4, 7.5, 6], 38, 30.4, 22.8], ['cut by elements, right up to the walls', walls, [], face(BY), [3.2, 4, 7, 6], 38, 30.4, 22.8],
    ['cut by elements, its point in the opening', walls, [], (o) => o.click(5, 5, BY), [2.5, 4, 7.5, 6], 38, 30.4, 22.8],
    ['a shape cut by elements', walls, [], shape(BY), [2.5, 4, 7.5, 6], 8, 4, 4], ['a strip cut by elements', walls, [], strip(BY), [2.5, 4, 7.5, 6], 20, 16, 12],
    ['on a Part', [], [zone(2, 8)], face(ALL), [1, 4, 9, 6], 60, 48, 36], ['on a Part, as wide as the Zone', [], [zone(2, 8)], face(ALL), [2, 4, 8, 6], 60, 48, 36], ['on a Part in a corner', [], [zone(-1, 6, -1, 6)], (o) => o.click(1, 1, ALL), [-1, 2, 7, 4], 36, 24, 24],
    ['a shape on a Part', [], [zone(2, 8)], shape(ALL), [1, 4, 9, 6], 8, 4, 4], ['a strip on a Part', [], [zone(2, 8)], strip(ALL), [1, 4, 9, 6], 20, 16, 12],
    ['on a Part, cut by elements', walls, [zone(2, 8)], face(BY), [1, 4, 9, 6], 38, 30.4, 22.8],
  ];
  const open = { ...slab, solid: plan([[0, 0], [0, 2], [7, 2], [7, 4], [0, 4], [0, 10], [10, 10], [10, 0]], 0, 2) };   // (that opening goes out to the slab's edge)
  for (const [what, stands, zones, mark, opening, before, after, more] of cases) for (const d of [[0, 0], [2.5, 0], [-2.5, 4]]) {
    const here = zonesAt(zones, d), said = `${what}, moved ${d}`, on = (openings) => [...moved([openings[0]?.[0] < 0 ? open : slabOf(S, openings)], d[0], 0, d[1]), ...moved(stands, d[0], 0, d[1])], isIn = (r, s) => { const [x, z] = s.split(',').map(Number); return x > r[0] && x < r[2] && z > r[1] && z < r[3]; };
    const o = await scene([slab, ...stands], zones);
    mark(o);
    const id = o.items.marks[0].id, key = o.items.all[0].key.replace(/^m1\//, ''), spots = spotsOf(o);
    o.set({ [key]: 9 });
    const was = state(o), is = (m2, openings, x = o) => { near(x.now().reduce((n, y) => n + y[1], 0), m2, said); near(x.kg(), 9, `${said}: kg`); assert.deepEqual([x.items.marks.map((m) => m.id), x.lost()], [[id], []], said); assert.deepEqual(spotsOf(x, null, d), spots.filter((s) => !openings.some((r) => isIn(r, s))), said); };
    near(was.now[0][1], before, `${said}: before`);
    await o.replace(on([opening]), here); is(after, [opening]);
    const again = await scene(on([opening]), here, o.saved()); is(after, [opening], again);
    alike(state(again), state(o), `${said}: opened again`);
    await again.replace(on([]), here); alike(state(again), was, `${said}: opened again, and without the opening`);
    const two = [opening, [opening[0], 7.5, opening[2], 9.5]]; await o.replace(on(two), here); is(more, two);
    await o.replace(on([]), here); alike(state(o), was, `${said}: without them again`);
    await o.replace(on([opening]), here); is(after, [opening]);
    // taken off and back with Undo: it has both sides
    const then = state(o), [x, z] = [5 + d[0] - (what.includes('corner') ? 3 : 0), 1 + d[1] + (/shape/.test(what) ? 2.5 : 0)];
    o.click(x, z, /elements/.test(what) ? BY : ALL); assert.deepEqual(o.now(), [], `${said}: taken off`); o.undo(); alike(state(o), then, `${said}: Undo`);
    await o.replace([slab, ...stands], zones); alike(state(o), was, `${said}: Undo of Replace`);
  }
});

test('a shape an opening cut in two, not cut by elements any more, then Finish with nothing changed: the Area beside it gets nothing that was not marked', async () => {
  const shape = rect(3.2, 2.1, 7, 4.3), o = await scene([slab, wall(3), wall(7)]);
  o.draw([5, 3], [shape], BY);
  await o.replace([slabOf([0, 0, 10, 10], [[3.5, 1.8, 4.8, 4.7]]), wall(3), wall(7)]);
  o.click(5, 8, BY); o.full('a1');
  const was = state(o);
  o.lines('a1', [shape]);
  alike(state(o), was);
  assert.equal(o.items.all.some((a) => isOnFace(a.face, to2(a.face.flat.plane, [5 - a._c.x, 2 - a._c.y, 1 - a._c.z]))), false);
});

test('an Area with both sides of an opening from wall to wall, made the full face and cut by elements again: both sides still, also saved in between, and with the walls gone and back', async () => {
  const S = [slabOf([0, 0, 10, 10], [[2.5, 4, 7.5, 6]]), wall(3), wall(7)], o = await scene([slab, wall(3), wall(7)]);
  o.click(5, 1, BY); o.set({ 'slab#a1': 10 });
  await o.replace(S);
  const was = state(o);
  near(o.now()[0][1], 30.4, 'both sides');
  o.full('a1'); assert.deepEqual(o.now(), [['a1', 90, 10]]);
  const again = await scene(S, [], o.saved());
  for (const x of [o, again]) { x.by('a1'); alike(state(x), was); }
  o.undo(); assert.deepEqual(o.now(), [['a1', 90, 10]]); o.undo(); alike(state(o), was);
  // back to the version before: kept just as it was, on a Zone's Part too
  const p = await scene([slab], [zone(3, 5)]); p.click(4, 1, ALL);
  const kept = JSON.stringify(p.areas.list);
  await p.replace(S.slice(0, 1)); assert.equal(p.now()[0][1], 16); await p.replace([slab]); assert.equal(JSON.stringify(p.areas.list), kept);
  const q = await scene([slab, wall(3), wall(7)]); q.click(5, 1, BY);
  const first = JSON.stringify(q.areas.list);
  await q.replace([slabOf([0, 0, 10, 10], [[2.5, 1, 7.5, 3]]), wall(3), wall(7)]); near(q.now()[0][1], 30.4, 'both sides'); assert.equal(q.areas.list[0].also.length, 1);
  await q.replace([slab, wall(3), wall(7)]); assert.equal(JSON.stringify(q.areas.list), first);
  await o.replace(S.slice(0, 1)); assert.deepEqual(o.now(), [['a1', 90, 10]]);
  await o.replace(S); alike(state(o), was);
});

test('two openings wider than the Zone, between walls, one of them near the edge: the narrow strip there keeps its place in the Area', async () => {
  const o = await scene([slab, wall(2), wall(6.5)], [zone(1.5, 6, -1, 8.3)]);
  o.click(4, 3, { by: 'elements' }); near(o.now()[0][1], 3.8 * 8.3, 'before');
  await o.replace([slabOf([0, 0, 10, 10], [[1.45, 5.2, 6.2, 7.4], [1.45, 0.3, 6.2, 1.2]]), wall(2), wall(6.5)], [zone(1.5, 6, -1, 8.3)]);
  near(o.now()[0][1], 3.8 * 5.2, 'after');
});

test('what is marked on one side of such an opening stays on that side: two Areas, one on each, and one alone', async () => {
  const hole = [[1, 4, 9, 6]], cut = [slabOf([0, 0, 10, 10], hole)], other = [slabOf([0, 0, 10, 10], [[1, 4, 9, 6], [4, 1, 5, 2]])];
  for (const [zones, stands, how] of [[[zone(2, 8)], [], ALL], [[], [wall(3), wall(7)], BY]]) {
    const k = how.by ? 3.8 : 6, o = await scene([...cut, ...stands], zones);
    o.click(5.5, 1, how); assert.deepEqual(sizes(o.now()), [['a1', 4 * k]]);
    await o.replace([...other, ...stands]); assert.deepEqual(sizes(o.now()), [['a1', 4 * k - 1]], 'one alone');
    await o.replace([...cut, ...stands]); o.click(5.5, 9, how); assert.deepEqual(sizes(o.now()), [['a1', 4 * k], ['a2', 4 * k]]);
    await o.replace([...other, ...stands]); assert.deepEqual(sizes(o.now()), [['a1', 4 * k - 1], ['a2', 4 * k]], 'one on each');
    const again = await scene([...other, ...stands], zones, o.saved()); assert.deepEqual(again.now(), o.now());
    // a shape on one side, and its rest
    o.draw([5.5, 8], [rect(5, 7.5, 6, 9)], how); assert.deepEqual(sizes(o.now()).sort(), [['a1', 4 * k - 1], ['a2', 4 * k - 1.5], ['a3', 1.5]]);
  }
});

test('an Area with both sides of such an opening: a shape drawn on it, lines, Full face, Cut by elements', async () => {
  for (const [zones, stands, how, all] of [[[zone(2, 8)], [], ALL, 48], [[], [wall(3), wall(7)], BY, 30.4]]) {
    const cut = [slabOf([0, 0, 10, 10], [[1, 4, 9, 6]]), ...stands], o = await scene([slab, ...stands], zones), m2 = () => o.now().reduce((n, x) => n + x[1], 0);
    o.click(5, 1, how); const key = o.items.all[0].key.replace(/^m1\//, ''); o.set({ [key]: 9 });
    await o.replace(cut);
    const was = state(o);
    o.draw([5, 8], [rect(4, 7, 5, 9)], how); assert.deepEqual(sizes(o.now()).sort(), [['a1', all - 2], ['a2', 2]]); near(o.kg(), 9, 'a shape on it');
    o.undo(); alike(state(o), was, 'Undo');
    o.lines('a1', [[[5, -1], [5, 11]]]); assert.equal(o.items.marks.length, 2); near(m2(), all, 'a line along it'); near(o.kg(), 9, 'a line along it');
    o.lines('a1', []); near(m2(), all, 'whole again'); assert.equal(o.items.marks.length, 1); o.undo(); o.undo();
    o.full('a1'); near(m2(), how.by ? 100 - 16 : all, 'Full face'); if (how.by) o.undo(); alike(state(o), was, 'Undo of Full face');
  }
});

test('a cut-out open to the edge that cuts a shape or a strip in two: one Area with both pieces; another shape drawn after it leaves it so; back, saved', async () => {
  const ring = (w0, w1, to) => [[0, 0], [w0, 0], [w0, to], [w1, to], [w1, 0], [10, 0], [10, 10], [0, 10]], slot = (...r) => [{ ...slab, solid: plan([...ring(...r)].reverse(), 0, 2) }];
  for (const [what, how, after] of [['a shape', (o) => o.draw([5, 5], [rect(4, 4, 8, 6)], ALL), 6], ['a strip', (o) => { o.click(1, 5, ALL); o.lines('a1', [[[0, 4], [10, 4]], [[0, 6], [10, 6]]]); }, 18], ['the rest beside it', (o) => { o.click(1, 1, ALL); o.draw([5, 5], [rect(4, 4, 8, 6)], ALL); }, 6]]) {
    const o = await scene([slab]);
    how(o);
    const its = () => o.items.marks.find((a) => isOnFace(a.face, to2(a.face.flat.plane, [4.5 - a._c.x, 2 - a._c.y, 5 - a._c.z]))), id = its().id, m2 = (x = o) => x.now().find((y) => y[0] === id)[1];
    o.set({ [`slab#${id}`]: 9 });
    const was = state(o), ids = o.areas.list.map((a) => a.id);
    await o.replace(slot(5.5, 6.5, 8));
    near(m2(), after, what); near(o.kg(), 9, what); assert.deepEqual(o.areas.list.map((a) => a.id), ids, what); spotsOf(o);
    const again = await scene(slot(5.5, 6.5, 8), [], o.saved()); assert.deepEqual(again.now(), o.now(), what);
    const then = state(o);
    o.draw([1, 9.5], [rect(1, 9, 2, 9.8)], ALL); near(m2(), after, `${what}: another shape`); assert.ok(o.areas.list.length <= ids.length + 1, what); o.undo(); alike(state(o), then, what);
    await o.replace([slab]); alike(state(o), was, `${what}: back`);
  }
});

test('shapes drawn again where one is not cut by elements: what is cut by them stays on its side of the wall, in one piece or two', async () => {
  // the rest beside a shape next to a wall, the shape made the full face, and drawn again as it is
  for (const hole of [[], [[3.8, 3.8, 4.6, 7.4]]]) {
    const o = await scene([slab, wall(5.8)]);
    o.draw([4.6, 4.2], [rect(3, 4.1, 6.7, 7)], BY); o.click(0.3, 0.3, BY);
    await o.replace([slabOf([0, 0, 10, 10], hole), wall(5.8)]);
    o.full('a1');
    const rest = () => o.now().find((x) => x[0] === 'a2')[1], was = rest();
    o.lines('a1', o.areas.get('a1').cut.map((l) => l.points.map(([a, b]) => [a, -b])));
    near(rest(), was, `the rest, ${hole.length ? 'with an opening' : 'no opening'}`);
  }
  // a shape in two pieces, its middle beyond the wall; a new one drawn far from it, on the full face
  const o = await scene([slab, wall(6)]);
  o.draw([1.2, 4.2], [rect(1, 4, 9, 6)], ALL); o.click(0.3, 0.3, ALL);
  await o.replace([slabOf([0, 0, 10, 10], [[4, 3, 5, 7]]), wall(6)]);
  o.by('a1');
  const its = () => o.now().find((x) => x[0] === 'a1')[1], was = its();
  o.draw([2, 8.5], [rect(1, 8, 3, 9)], ALL);
  near(its(), was, 'the shape');
});

test('600 shapes on one face: a newer version takes about as long as one in which nothing moved', async () => {
  const n = 24, S = 5 * n + 1, big = (dx) => [{ ...slab, solid: box(dx, 0, 0, dx + S, 2, S) }], o = await scene(big(0));
  o.draw([2, 2], Array.from({ length: n * n }, (_, i) => { const x = 1 + 5 * (i % n), z = 1 + 5 * Math.floor(i / n); return rect(x, z, x + 3, z + 3); }), ALL);
  const time = async (dx) => { const t = performance.now(); await o.replace(big(dx)); return performance.now() - t; };
  await time(0);
  const still = Math.min(await time(0), await time(0)), far = Math.min(await time(200), await time(400), await time(0));
  assert.equal(o.items.size, n * n);
  assert.ok(far < 3 * still + 200, `${Math.round(far)} ms, nothing moved: ${Math.round(still)} ms`);
});

test('at random: a dozen things done, newer versions in between, some back to an earlier one, as on a slab that never moved; spot by spot nothing twice', async () => {
  let seed = 0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, pick = (l) => l[Math.floor(rnd() * l.length)], r1 = (x) => Math.round(x * 10) / 10, note = (n) => n?.replace(/\d+\.\d\d/g, (x) => (Number(x) + 1e-6).toFixed(1));
  const piece = () => { const x = r1(rnd() * 8), z = r1(rnd() * 8); return rect(x, z, Math.min(10, r1(x + 0.5 + rnd() * 4)), Math.min(10, r1(z + 0.5 + rnd() * 4))); };
  for (let i = 0; i < 80; i++) {
    seed = 77 + i * 7919;
    for (let k = 0; k < 5; k++) rnd();
    const kind = i % 4, solids = kind === 1 ? [slab, wall(5.8)] : [slab], zones = kind === 2 ? HALF : kind === 3 ? [zone(-1, 4.3), zone(4.3, 7.1)] : [], how = { by: kind === 1 ? 'elements' : null, split: kind === 2 };
    const o = await scene(solids, zones), still = await scene(solids, zones), places = [[0, 0]], log = [`#${i}`];
    let at = [0, 0];
    for (let k = 0; k < 12; k++) {
      if (k && k % 3 === 0) {
        at = rnd() < 0.3 ? pick(places) : [r1(rnd() * 30 - 15), r1(rnd() * 8 - 4)];
        places.push(at);
        await o.replace(moved(solids, at[0], 0, at[1]), zonesAt(zones, at));
        log.push(`a version at ${at}`);
        alike(state(o), state(still), log.join('\n'));
      }
      const ids = [...new Set(o.now().map((x) => x[0].split(' ')[0]))], id = pick(ids), shape = !!id && !!o.areas.get(id).shape, does = pick(['click', 'click', 'draw', 'draw', 'lines', 'full', 'by', 'set']);
      const [q, ring, n] = [[0.31 + r1(rnd() * 9.3), 0.33 + r1(rnd() * 9.3)], piece(), 1 + Math.floor(rnd() * 50)], line = [[0, r1(1 + rnd() * 8)], [10, r1(1 + rnd() * 8)]];
      if ((!id && !['click', 'draw'].includes(does)) || (does === 'by' && kind !== 1)) continue;
      const step = { click: (c) => c.click(...q, how), draw: (c) => c.draw(q, [ring], how), lines: (c) => c.lines(id, [shape ? ring : line]), full: (c) => c.full(id), by: (c) => c.by(id), set: (c) => c.set({ [`slab#${id}`]: n }) }[does];
      const notes = [step(on(o, at)), step(on(still, [0, 0]))];
      log.push(`${does} ${does === 'click' ? q : does === 'draw' || shape ? JSON.stringify(ring) : JSON.stringify(line)} ${id}: ${notes[0]}`);
      assert.equal(note(notes[0]), note(notes[1]), log.join('\n'));
      alike(state(o), state(still), log.join('\n'));
      for (let x = 0.0713; x < 10; x += 0.93) for (let z = 0.1117; z < 10; z += 0.97) {
        const has = o.items.all.filter((a) => isOnFace(a.face, to2(a.face.flat.plane, [x + at[0] - a._c.x, 2 - a._c.y, z + at[1] - a._c.z])));
        assert.ok(has.length < 2, `twice at ${x}, ${z}: ${has.map((a) => a.id)}\n${log.join('\n')}`);
      }
    }
    near(o.kg(), still.kg(), log.join('\n'));
  }
});
