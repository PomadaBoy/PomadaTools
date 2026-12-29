// A slot in a newer version that goes right through a whole Element, so that two halves are left (issue 77), in Node: the card
// itself with a stand-in for the page (areas-card.mjs). A slab of 10 x 10 m, a slot 2 m wide from edge to edge, z from 4 to 6.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOnFace } from '../src/facecut.js';
import { to2 } from '../src/sketch.js';
import { inBodies, moved, near, rect, scene, slab, slabOf, wall, zone } from './areas-card.mjs';
import { plan } from './rooms-sample.mjs';

const ALL = { by: null }, BY = { by: 'elements' }, WALLS = [wall(3), wall(7)];
/** The slab in halves, a slot from z0 to z1 between them. */
const halves = (z0 = 4, z1 = 6) => inBodies(slabOf([0, 0, 10, z0]), slabOf([0, z1, 10, 10]));
const state = (o) => ({ now: o.now().sort((a, b) => (a[0] < b[0] ? -1 : 1)), lost: o.lost(), kept: o.kept() });
/** Which Areas have each of many spots of the top; the slab moved by [dx, dz]. */
function spotsOf(o, [dx, dz] = [0, 0]) {
  const out = {};
  for (let x = 0.0713; x < 10; x += 0.47) for (let z = 0.1117; z < 10; z += 0.49) {
    const has = o.items.all.filter((a) => a.of.d.type === 'slab' && isOnFace(a.face, to2(a.face.flat.plane, [x + dx - a._c.x, 2 - a._c.y, z + dz - a._c.z])));
    if (has.length) out[`${x.toFixed(2)},${z.toFixed(2)}`] = has.map((a) => a.id).join();
  }
  return out;
}
const without = (spots, z0, z1) => Object.fromEntries(Object.entries(spots).filter(([k]) => { const z = Number(k.split(',')[1]); return z < z0 || z > z1; }));

test('a slot right through the slab: one Area with both halves and all of its kg, also moved; wider in one more version; back, Undo, saved and opened again', async () => {
  const cases = [   // what, what stands on it, Zones, what is marked, m² before, after it, and with a slot 3 m wide
    ['the whole top', [], [], (o) => o.click(5, 1, ALL), 100, 80, 70],
    ['the whole top, its point in the slot', [], [], (o) => o.click(5, 5, ALL), 100, 80, 70],
    ['on the Part in a Zone', [], [zone(2, 8, 2, 8)], (o) => o.click(5, 3, ALL), 36, 24, 18],
    ['cut by elements', WALLS, [], (o) => o.click(5, 1, BY), 38, 30.4, 26.6],
    ['a shape', [], [], (o) => o.draw([5, 3], [rect(4, 2, 6, 8)], ALL), 12, 8, 6],
    ['a shape cut by elements', WALLS, [], (o) => o.draw([5, 3], [rect(4, 2, 6, 8)], BY), 12, 8, 6],
    ['a strip between two lines', [], [], (o) => { o.click(5, 1, ALL); o.lines('a1', [[[4, -1], [4, 11]], [[6, -1], [6, 11]]]); for (const a of [...o.items.marks]) if (Math.abs(a.items[0].m.net - 20) > 0.01) o.areas.remove([a.id]); o.update(); }, 20, 16, 14],
    ['split at the Zones', [], [zone(2, 8, 2, 8)], (o) => o.click(5, 1, { by: null, split: true }), 100, 80, 70],
  ];
  for (const [what, stands, zones, mark, before, after, wide] of cases) for (const d of [[0, 0], [2.5, 0]]) {
    const said = `${what}, moved ${d}`, here = zones.map((z) => ({ ...z, min: [z.min[0] + d[0], z.min[1], z.min[2] + d[1]], max: [z.max[0] + d[0], z.max[1], z.max[2] + d[1]] })), on = (x) => [...moved([x], d[0], 0, d[1]), ...moved(stands, d[0], 0, d[1])];
    const o = await scene([slab, ...stands], zones);
    mark(o);
    const id = o.items.marks[0].id;
    o.set({ [o.items.all[0].key.replace(/^m1\//, '')]: 9 });
    const was = state(o), spots = spotsOf(o), is = (m2, z0, z1, x = o, m = '') => {
      near(x.now().reduce((n, y) => n + y[1], 0), m2, `${said}${m}`); near(x.kg(), 9, `${said}${m}: kg`);
      assert.deepEqual([x.items.marks.map((y) => y.id), x.lost()], [[id], []], `${said}${m}`);
      assert.deepEqual(spotsOf(x, d), without(spots, z0, z1), `${said}${m}: spots`);
    };
    near(was.now.reduce((n, y) => n + y[1], 0), before, `${said}: before`);
    await o.replace(on(halves()), here); is(after, 4, 6);
    const again = await scene(on(halves()), here, o.saved()); is(after, 4, 6, again, ', opened again');
    assert.deepEqual(state(again), state(o), `${said}: opened again`);
    await again.replace(on(slab), here); assert.deepEqual(state(again), was, `${said}: opened again, and without the slot`);
    await o.replace(on(halves(3.5, 6.5)), here); is(wide, 3.5, 6.5, o, ', wider');
    await o.replace(on(halves()), here); is(after, 4, 6, o, ', as before');
    await o.replace([slab, ...stands], zones); assert.deepEqual(state(o), was, `${said}: Undo of Replace`);
  }
});

test('a slab that was two halves from the start: a click marks one of them, and in a newer version it is still that one', async () => {
  for (const how of [ALL, BY]) {
    const o = await scene([halves()]);
    o.click(5, 1, how); assert.deepEqual(o.now(), [['a1', 40, null]]);
    await o.replace([halves(3.5, 6.5)]); assert.deepEqual(o.now(), [['a1', 35, null]]);
    await o.replace(moved([halves()], 2.5)); assert.deepEqual(o.now(), [['a1', 40, null]]);
    o.click(7, 9, how); assert.deepEqual(o.now(), [['a1', 40, null], ['a2', 40, null]]);
    // the slot closed: all of the face is one, and counts once; with it again each has its half
    await o.replace([slab]); assert.equal(o.now().reduce((n, x) => n + x[1], 0), 100);
    await o.replace([halves()]); assert.deepEqual([o.now().map((x) => x[1]), o.lost()], [[40, 40], []]);
  }
});

test('two halves from the start, closed in a newer version: Undo of Replace leaves the Area on its own half', async () => {
  for (const [stands, how, one, closed] of [[[], ALL, 40, 100], [WALLS, BY, null, null]]) {
    const o = await scene([halves(), ...stands]);
    o.click(5, 1, how);
    o.set({ 'slab#a1': 7 });
    const was = state(o);
    if (one) near(was.now[0][1], one, 'one half');
    for (let i = 0; i < 2; i++) {
      await o.replace([slab, ...stands]);
      if (closed) near(o.now()[0][1], closed, 'closed');
      await o.replace([halves(), ...stands]);
      assert.deepEqual(state(o), was);
    }
    // a slot somewhere else is one that came with that version: the Area goes on past it
    await o.replace([slab, ...stands]);
    await o.replace([halves(7, 8), ...stands]);
    if (one) near(o.now()[0][1], 90, 'a slot of another place');
  }
});

test('the other half already has an Area of its own: every m² counts once', async () => {
  // marked in the version with the slot, one on each half; the slot closed, and a new one there
  const o = await scene([halves()]);
  o.click(5, 1, ALL); o.click(5, 9, ALL);
  await o.replace([halves(3, 6)]); assert.deepEqual(o.now(), [['a1', 30, null], ['a2', 40, null]]);
  // the full face, with a shape in the other half of another Area; lines right where the slot comes
  const p = await scene([slab]);
  p.click(5, 1, ALL); p.lines('a1', [[[0, 5], [10, 5]]]); assert.deepEqual(p.now().map((x) => x[1]), [50, 50]);
  await p.replace([halves()]); assert.deepEqual(p.now().map((x) => x[1]), [40, 40]);
  await p.replace([slab]); assert.deepEqual(p.now().map((x) => x[1]), [50, 50]);
  const q = await scene([slab]);
  q.click(5, 1, ALL); q.draw([5, 8], [rect(4, 7, 6, 9)], ALL);
  await q.replace([halves()]); assert.deepEqual([q.now().map((x) => x[1]).sort((a, b) => a - b), q.lost()], [[4, 76], []]);
  // a line on one side of the slot only: that piece stays what it is
  const r = await scene([slab]);
  r.click(5, 1, ALL); r.lines('a1', [[[0, 2], [10, 2]]]);
  await r.replace([halves()]); assert.deepEqual(r.now().map((x) => x[1]).sort((a, b) => a - b), [20, 60]);
});

test('after the slot: a click on the other half is a click on the same Area; Cut by elements, lines, Full face and Undo have both halves', async () => {
  const o = await scene([slab]);
  o.click(5, 1, ALL); o.set({ 'slab#a1': 10 });
  await o.replace([halves()]);
  const was = state(o);
  o.click(5, 9, ALL); assert.deepEqual(o.now(), []); o.undo(); assert.deepEqual(state(o), was);
  // a line drawn on along the slot's way: each side has its share of both halves
  o.lines('a1', [[[4, -1], [4, 11]]]); assert.deepEqual(o.now().map((x) => x[1]).sort((a, b) => a - b), [32, 48]); near(o.kg(), 10, 'lines'); o.undo(); assert.deepEqual(state(o), was);
  // a line that stops at an edge of the face before the slot came goes on over it, as over an opening
  const p = await scene([slab]);
  p.click(5, 1, ALL); p.lines('a1', [[[4, 1], [4, 3]]]); assert.deepEqual(p.now().map((x) => x[1]).sort((a, b) => a - b), [40, 60]);
  await p.replace([halves()]); assert.deepEqual(p.now().map((x) => x[1]).sort((a, b) => a - b), [32, 48]);
  // cut by elements: what is between the walls, on both sides; and all of it again
  const q = await scene([slab, ...WALLS]);
  q.click(5, 1, BY); q.set({ 'slab#a1': 10 });
  await q.replace([halves(), ...WALLS]);
  const then = state(q);
  q.full('a1'); assert.deepEqual(q.now(), [['a1', 80, 10]]); q.by('a1'); near(q.now()[0][1], 30.4, 'by elements again'); q.undo(); q.undo(); assert.deepEqual(state(q), then);
  // another type on that slab marks one half, as on any in two halves
  o.click(5, 9, BY); assert.deepEqual(o.now(), []);
});

test('a slot at an angle, one all the way round, two of them and two that cross: all that is left of the face, up to a wall too; opened again and back', async () => {
  const at = (ring) => ({ ...slab, solid: plan(ring, 0, 2) });
  const cases = {
    'at an angle': [inBodies(at([[0, 0], [0, 3], [10, 5], [10, 0]]), at([[0, 5], [0, 10], [10, 10], [10, 7]])), 80, 0, 36],
    'all the way round': [inBodies(slabOf([0, 0, 10, 10], [[3, 3, 7, 7]]), slabOf([4, 4, 6, 6])), 88, 12, 39],   // (an opening of 16 m² with 4 m² in it)
    two: [inBodies(slabOf([0, 0, 10, 2]), slabOf([0, 3, 10, 5]), slabOf([0, 6, 10, 10])), 80, 0, 36],
    'two that cross': [inBodies(slabOf([0, 0, 4, 4]), slabOf([5, 0, 10, 4]), slabOf([0, 5, 4, 10]), slabOf([5, 5, 10, 10])), 81, 0, 36],
  };
  for (const [what, [body, all, open, part]] of Object.entries(cases)) for (const [how, stands, m2] of [[ALL, [], all], [BY, [wall(4.5)], part]]) {
    const o = await scene([slab, ...stands]);
    o.click(1, 1, how);
    const was = state(o);
    await o.replace([body, ...stands]); near(o.now()[0][1], m2, what);
    if (how === ALL) near(o.items.all[0].face.openings, open, `${what}: openings`);
    assert.deepEqual(state(await scene([body, ...stands], [], o.saved())), state(o), what);
    await o.replace([slab, ...stands]); assert.deepEqual(state(o), was, what);
  }
});

test('on a Part the slot goes as far as the Zone: a drawn shape beside it keeps its corners', async () => {
  const Z = [zone(2, 8, 2, 8)], o = await scene([slab], Z);
  o.click(6.153, 9.363, ALL); o.draw([2.903, 8.053], [rect(1.4, 6.1, 4.4, 10)], ALL);
  await o.replace([inBodies(slabOf([0, 0, 10, 5.8]), slabOf([0, 7.6, 10, 10]))], Z);
  near(o.now().find(([id]) => id === 'a2')[1], 3 * 2.4 - 2.4 * 0.4, 'the shape');
});
