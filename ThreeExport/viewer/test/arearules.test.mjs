// The rules that say which halves of a curved face, and which pieces of a flat one, are an Area's after a newer version (src/areascene.js; issue 86): an
// example for each that no other test had, wrong without that rule. test/areas-rules.mjs breaks the rules one by one to see that the tests notice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inBodies, scene, slab, slabOf, zone } from './areas-card.mjs';
import { MANY, N, column, element, round, shell } from './round-sample.mjs';
import { ALL } from './areas-tools.mjs';

const AROUND = N * 2 * 0.5 * Math.sin(Math.PI / N), WIDE = 2 * 5 * Math.sin(Math.PI / 4 / MANY);   // m by hand, the chords: round the column (3.139), a strip of the wall's outside (0.327)
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-5 * Math.max(1, b), `${what}: ${a} m², right ${b}`);
const band = (from, to) => ({ kind: 'heights', from, to }), net = (o, id) => o.items.all.filter((a) => a.id === id).reduce((n, a) => n + a.m.net, 0);
const onColumn = (o, y) => { const t = (3 * Math.PI) / N, d = 0.5 * Math.cos(Math.PI / N); return o.clickAt([2 + d * Math.cos(t), y, 3 + d * Math.sin(t)], [Math.cos(t), 0, Math.sin(t)], { on: 'column' }); };
const onWall = (o, strip, y) => { const w = Math.PI / 2 / MANY, t = w * (strip + 0.5), d = 5 * Math.cos(w / 2); return o.clickAt([d * Math.cos(t), y, d * Math.sin(t)], [Math.cos(t), 0, Math.sin(t)], { on: 'curved' }); };
/** Each Area has its m² ({ id: m² }), none more is there; the same opened again. */
async function has(o, solids, zones, m2, what) {
  for (const [x, how] of [[o, what], [await scene(solids, zones, o.saved()), `${what}, opened again`]]) {
    assert.deepEqual([x.items.marks.map((a) => a.id).sort(), x.lost()], [Object.keys(m2), []], how);
    for (const [id, by] of Object.entries(m2)) near(net(x, id), by, `${how}: ${id}`);
  }
}

test('curved: a half bulges the same way: the inside of a layer that lies on the column\'s side is none', async () => {
  // a core of 0.5 m, a layer of 12 mm round it: its inside is where the core's side is, but hollow
  const make = (heights, smooth) => [element('column', 'Structural Columns', heights.flatMap(([y0, y1]) => [[0, 0.5], [0.5, 0.512]].map(([r, R]) => round({ x: 2, z: 3, a: 0, b: 2 * Math.PI, n: N, R, r, y0, y1, smooth }))))];
  for (const smooth of [true, false]) {
    const o = await scene(make([[0, 4]], smooth));
    onColumn(o, 1);
    for (const [heights, h] of [[[[0, 4]], 4], [[[0, 1.9], [2.1, 4]], 3.8]]) { const v = make(heights, smooth); await o.replace(v); await has(o, v, [], { a1: AROUND * h }, `${heights}, ${smooth ? 'smooth' : 'strips'}`); }
  }
});

test('curved: not a half that another Area has: two pieces, each marked, made one, then a slot at another height', async () => {
  for (const smooth of [true, false]) {
    const o = await scene([column([[0, 1.9], [2.1, 4]], { smooth })]), v = [column([[0, 2.9], [3.1, 4]], { smooth })];
    onColumn(o, 1); onColumn(o, 3.5);
    await o.replace([column([[0, 4]], { smooth })]);
    await o.replace(v);
    near(net(o, 'a1'), AROUND * 2.9, 'the lower one'); near(net(o, 'a2'), AROUND * 0.9, 'the upper one');
    assert.deepEqual(o.lost(), []);
  }
});

test('curved, on a Part: of the lots over the slot only the nearest is the Area\'s too', async () => {
  // a wall with a window (strips 10 to 13, from 0.5 to 2.8 m); beside it, over the slot, the Area; then the Zone goes down over the slot
  const LEVELS = [0, 0.5, 1, 1.4, 1.6, 2, 2.6, 2.8, 3], isWall = (i, y) => !(i >= 10 && i < 13 && y > 0.5 && y < 2.8), isLeft = (i, y) => isWall(i, y) && !(y > 1.4 && y < 1.6);
  for (const smooth of [true, false]) {
    const o = await scene([shell(LEVELS, isWall, smooth)], [band(2, 2.6)]), v = [shell(LEVELS, isLeft, smooth)], Z = [band(1, 2.6)];
    onWall(o, 2, 2.3);
    near(net(o, 'a1'), 10 * WIDE * 0.6, 'before');
    await o.replace(v, Z); await has(o, v, Z, { a1: 10 * WIDE * 1.4 }, 'left of the window, on both sides of the slot');
  }
});

test('curved, on a Part: not what is past another Zone', async () => {
  // a Zone from 1.8 to 2.2 m, which wins, round the slot; the Area's own goes up over both
  for (const smooth of [true, false]) {
    const o = await scene([column([[0, 4]], { smooth })], [band(1.8, 2.2), band(0.5, 1.5)]), v = [column([[0, 1.9], [2.1, 4]], { smooth })], Z = [band(1.8, 2.2), band(0.5, 3)];
    onColumn(o, 1);
    near(net(o, 'a1'), AROUND, 'before');
    await o.replace(v, Z); await has(o, v, Z, { a1: AROUND * 1.3 }, 'up to the other Zone');
  }
});

test('flat: a half lies mostly in what the Area was: a slab slotted and more than twice as long', async () => {
  // the other half from 8.5 to 18 m: only 1.5 m of its 9.5 were the slab's; from 8.5 to 11 m: 1.5 of 2.5
  for (const [to, m2] of [[18, 80], [11, 105]]) {
    const o = await scene([slab]), v = [inBodies(slabOf([0, 0, 8, 10]), slabOf([8.5, 0, to, 10]))];
    o.click(1, 1, ALL);
    await o.replace(v); await has(o, v, [], { a1: m2 }, `the slab up to ${to} m`);
  }
});

test('flat: a piece that was more no one\'s than the Area\'s is not its: an opening as wide as the Zone, at another place', async () => {
  // the Zone 6 m wide, the opening from 5 to 6 m, the Area on its left; then the opening from 2 to 3 m: of the 7 m right of it 2 were the Area's; from 4 to 4.5 m: 0.5 of 5.5
  const Z = [zone(-1, 11, 2, 8)], open = (a, b) => [slabOf([0, 0, 10, 10], [[a, 1, b, 9]])];
  for (const [a, b] of [[2, 3], [4, 4.5]]) {
    const o = await scene(open(5, 6), Z);
    o.click(1, 5, ALL);
    near(net(o, 'a1'), 30, 'before');
    await o.replace(open(a, b)); await has(o, open(a, b), Z, { a1: 6 * a }, `the opening from ${a} to ${b} m`);
  }
});
