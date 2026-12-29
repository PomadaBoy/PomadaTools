// A slot in a newer version that goes right through a round column or a curved wall (issue 78), in Node: the card itself with a stand-in for the
// page (areas-card.mjs). The column: radius 0.5 m, 4 m high, its middle at x 2, z 3. The wall: a quarter of a round, 5 m to its outside, 0.3 m thick, 3 m high.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { near, scene } from './areas-card.mjs';
import { box } from './rooms-sample.mjs';
import { MANY, N, column, curvedWall, element, round, shell } from './round-sample.mjs';

const ALL = { by: null };
/** How long a round of n strips is, m: by hand, the chords of it. */
const roundOf = (R, n = N, of = N) => n * 2 * R * Math.sin(Math.PI / of), quarter = (R, n = MANY) => n * 2 * R * Math.sin(Math.PI / 4 / MANY);
const P = roundOf(0.5);   // 3.139 m: with a true round 3.142 m, so 12.57 m² is 12.56 here

/** A click on the column's side at a height, strip k. */
const onColumn = (o, y, how = ALL, k = 1.3, { x = 2, z = 3, R = 0.5 } = {}) => { const t = (2 * Math.PI * k) / N, mid = (2 * Math.PI * (Math.floor(k) + 0.5)) / N, d = (R * Math.cos(Math.PI / N)) / Math.cos(t - mid); return o.clickAt([x + d * Math.cos(t), y, z + d * Math.sin(t)], [Math.cos(mid), 0, Math.sin(mid)], { on: 'column', ...how }); };
/** One on the wall's outside, or its inside, strip k. */
const onWall = (o, k, y, inside = false, how = ALL) => { const w = Math.PI / 2 / MANY, t = w * k, mid = w * (Math.floor(k) + 0.5), d = ((inside ? 4.7 : 5) * Math.cos(w / 2)) / Math.cos(t - mid), s = inside ? -1 : 1; return o.clickAt([d * Math.cos(t), y, d * Math.sin(t)], [s * Math.cos(mid), 0, s * Math.sin(mid)], { on: 'curved', ...how }); };
const net = (o, id = null) => o.items.all.filter((a) => id == null || a.id === id).reduce((n, a) => n + a.m.net, 0);
const state = (o) => ({ now: o.now().sort((a, b) => (a[0] < b[0] ? -1 : 1)), lost: o.lost(), kept: o.kept() });
const GAP = [[0, 1.9], [2.1, 4]];

test('a slot right through a round column: its side one Area with both halves and all of its kg; wider in one more version; back, Undo, saved and opened again', async () => {
  for (const smooth of [true, false]) for (const y of [0.7, 2, 3.5]) {
    const o = await scene([column([[0, 4]], { smooth })]), said = `${smooth ? 'smooth' : 'strips'}, clicked at ${y} m`;
    onColumn(o, y);
    o.set({ 'column#a1': 9 });
    near(net(o), P * 4, `${said}: before`);
    const was = state(o), is = (x, m2, what) => { near(net(x), m2, `${said}: ${what}`); near(x.kg(), 9, `${said}: ${what}: kg`); assert.deepEqual([x.items.marks.map((a) => a.id), x.lost(), x.items.all[0].m.openings], [['a1'], [], 0], `${said}: ${what}`); };
    await o.replace([column(GAP, { smooth })]); is(o, P * 3.8, 'after Replace');
    const again = await scene([column(GAP, { smooth })], [], o.saved()); is(again, P * 3.8, 'opened again');
    assert.deepEqual(state(again), state(o));
    await again.replace([column([[0, 1.8], [2.2, 4]], { smooth })]); is(again, P * 3.6, 'opened again, wider');
    await again.replace([column([[0, 4]], { smooth })]); assert.deepEqual(state(again), was, `${said}: opened again, and without the slot`);
    await o.replace([column([[0, 1.5], [2.5, 4]], { smooth })]); is(o, P * 3, 'wider');
    await o.replace([column(GAP, { smooth })]); is(o, P * 3.8, 'as before');
    await o.replace([column([[0, 4]], { smooth })]); assert.deepEqual(state(o), was, `${said}: Undo of Replace`);
  }
});

test('a slot right through a curved wall, level or upright: its outside and its inside each one Area with both halves', async () => {
  const cases = [   // what, the pieces, how much of the round and of the height is left on each
    ['level', [[0, MANY, 0, 1.4], [0, MANY, 1.6, 3]], (R) => quarter(R) * 2.8],
    ['upright', [[0, 10, 0, 3], [11, MANY, 0, 3]], (R) => quarter(R, MANY - 1) * 3],
    ['both', [[0, 10, 0, 1.4], [0, 10, 1.6, 3], [11, MANY, 0, 1.4], [11, MANY, 1.6, 3]], (R) => quarter(R, MANY - 1) * 2.8],
  ];
  for (const [what, pieces, m2] of cases) for (const smooth of [true, false]) {
    const o = await scene([curvedWall(undefined, { smooth })]), said = `${what}, ${smooth ? 'smooth' : 'strips'}`;
    onWall(o, 3.4, 1); onWall(o, 20.6, 2.2, true);
    o.set({ 'curved#a1': 5, 'curved#a2': 7 });
    const was = state(o);
    near(net(o, 'a1'), quarter(5) * 3, `${said}: outside before`); near(net(o, 'a2'), quarter(4.7) * 3, `${said}: inside before`);
    await o.replace([curvedWall(pieces, { smooth })]);
    for (const x of [o, await scene([curvedWall(pieces, { smooth })], [], o.saved())]) { near(net(x, 'a1'), m2(5), `${said}: outside`); near(net(x, 'a2'), m2(4.7), `${said}: inside`); assert.deepEqual([x.now().map(([id, , kg]) => [id, kg]), x.lost()], [[['a1', 5], ['a2', 7]], []], said); }
    await o.replace([curvedWall(undefined, { smooth })]); assert.deepEqual(state(o), was, `${said}: Undo of Replace`);
  }
});

test('on the Part in a Zone, and split at the Zones: both halves, on a round column and a curved wall', async () => {
  const Z = [{ kind: 'heights', from: 1, to: 3 }], here = (o) => Object.fromEntries(o.items.all.map((a) => [a.zoneId ?? 'all', a.m.net]));
  for (const smooth of [true, false]) {
    const o = await scene([column([[0, 4]], { smooth }), curvedWall(undefined, { smooth })], Z);
    onColumn(o, 1.5); onWall(o, 3.4, 1.2); onWall(o, 3.4, 1.2, true);
    o.set({ [o.items.all[0].key.replace(/^m1\//, '')]: 4 });
    const was = state(o), v2 = [column(GAP, { smooth }), curvedWall([[0, MANY, 0, 1.4], [0, MANY, 1.6, 3]], { smooth })];
    near(net(o, 'a1'), P * 2, 'the Part'); near(net(o, 'a2'), quarter(5) * 2, 'the Part of the wall');
    await o.replace(v2, Z);
    for (const x of [o, await scene(v2, Z, o.saved())]) { near(net(x, 'a1'), P * 1.8, 'the Part, slotted'); near(net(x, 'a2'), quarter(5) * 1.8, 'outside'); near(net(x, 'a3'), quarter(4.7) * 1.8, 'inside'); near(x.kg(), 4, 'kg'); assert.deepEqual(x.lost(), []); }
    // the Zone up to the top, down to over the slot, and as it was
    await o.divide([{ kind: 'heights', from: 1, to: 5 }]); near(net(o, 'a1'), P * 2.8, 'a higher Zone');
    await o.divide([{ kind: 'heights', from: 2.5, to: 5 }]); near(net(o, 'a1'), P * 1.5, 'a Zone over the slot');
    await o.divide(Z); near(net(o, 'a1'), P * 1.8, 'the Zone as before');
    await o.replace([column([[0, 4]], { smooth }), curvedWall(undefined, { smooth })], Z); assert.deepEqual(state(o), was, 'Undo of Replace');

    const s = await scene([column([[0, 4]], { smooth })], Z);
    onColumn(s, 1.5, { by: null, split: true });
    s.set({ 'column#a1': 9 });
    const then = state(s);
    await s.replace([column(GAP, { smooth })], Z);
    for (const x of [s, await scene([column(GAP, { smooth })], Z, s.saved())]) { near(here(x).z1, P * 1.8, 'in the Zone'); near(here(x)[''], P * 2, 'in none'); near(x.kg(), 9, 'kg'); }
    await s.replace([column([[0, 4]], { smooth })], Z); assert.deepEqual(state(s), then);
  }
});

test('a column that was two pieces from the start: a click marks one of them, in a newer version it is still that one; closed and opened again too', async () => {
  for (const smooth of [true, false]) {
    const o = await scene([column(GAP, { smooth })]);
    onColumn(o, 1); near(net(o), P * 1.9, 'one piece');
    const one = state(o);
    await o.replace([column([[0, 1.5], [2.5, 4]], { smooth })]); near(net(o), P * 1.5, 'still that one');
    await o.replace([column(GAP, { smooth })]); assert.deepEqual(state(o), one);
    // the slot closed: the face is one; and Undo of that
    await o.replace([column([[0, 4]], { smooth })]); near(net(o), P * 4, 'closed');
    await o.replace([column(GAP, { smooth })]); assert.deepEqual(state(o), one, 'Undo of Replace');
    onColumn(o, 3); near(net(o, 'a1'), P * 1.9, 'a1'); near(net(o, 'a2'), P * 1.9, 'a2');
    const two = state(o);
    // every m² counts once: closed, with that slot again, with another one
    await o.replace([column([[0, 4]], { smooth })]); near(net(o), P * 4, 'closed, with two');
    await o.replace([column(GAP, { smooth })]); assert.deepEqual(state(o), two);
    await o.replace([column([[0, 4]], { smooth })]);
    await o.replace([column([[0, 2.9], [3.1, 4]], { smooth })]); near(net(o), P * 3.8, 'a slot at another place');
  }
});

test('two halves from the start, closed, and an Area of another type on all of it: Undo of Replace leaves the first one on its half', async () => {
  const o = await scene([column(GAP)]);
  onColumn(o, 1);
  const type = o.areas.addType('Other').type ?? o.areas.types.at(-1);
  await o.replace([column()]);
  onColumn(o, 1); assert.deepEqual(o.items.marks.map((a) => a.type), ['t1', type.id]);
  near(net(o, 'a1'), P * 4, 'a1 closed'); near(net(o, 'a2'), P * 4, 'a2 closed');
  await o.replace([column(GAP)]);
  near(net(o, 'a1'), P * 1.9, 'a1 its half'); near(net(o, 'a2'), P * 3.8, 'a2 both');
});

test('after the slot: a click on the other half is a click on the same Area, one of another type marks one half; Undo', async () => {
  const o = await scene([column()]);
  onColumn(o, 1); o.set({ 'column#a1': 10 });
  await o.replace([column(GAP)]);
  const was = state(o);
  onColumn(o, 3); assert.deepEqual(o.now(), []); o.undo(); assert.deepEqual(state(o), was);
  o.areas.addType('Other');
  onColumn(o, 3); near(net(o, 'a2'), P * 1.9, 'one half'); assert.deepEqual(state(o).now[0], was.now[0]);
  onColumn(o, 1); near(net(o, 'a3'), P * 1.9, 'the other');
  await o.replace([column([[0, 1.5], [2.5, 4]])]); near(net(o, 'a1'), P * 3, 'a1'); near(net(o, 'a2'), P * 1.5, 'a2'); near(net(o, 'a3'), P * 1.5, 'a3');
});

test('two slots, three pieces; found again also where every point it was kept by is cut out', async () => {
  for (const smooth of [true, false]) for (const cuts of [[[0, 1], [1.2, 2.4], [2.6, 4]], [[0, 1.2], [1.5, 2.5], [2.8, 4]], [[0, 0.4], [3.6, 4]]]) for (const zones of [[], [{ kind: 'heights', from: 0.2, to: 3.8 }]]) {
    const o = await scene([column([[0, 4]], { smooth })], zones), h = (list) => list.reduce((n, [a, b]) => n + (zones.length ? Math.min(b, 3.8) - Math.max(a, 0.2) : b - a), 0);
    onColumn(o, 1.1);
    const was = state(o);
    await o.replace([column(cuts, { smooth })], zones); near(net(o), P * h(cuts), `${cuts}`); assert.deepEqual(o.lost(), []);
    near(net(await scene([column(cuts, { smooth })], zones, o.saved())), P * h(cuts), 'opened again');
    await o.replace([column([[0, 4]], { smooth })], zones); assert.deepEqual(state(o), was);
  }
});

test('a slot that is not level: what is left of the side, by hand the round times the height left in the middle', async () => {
  // the slot 0.2 m high everywhere, half a metre higher at one side than at the other
  const low = (p) => 1.9 + 0.5 * p[0], high = (p) => 2.1 + 0.5 * p[0];
  for (const smooth of [true, false]) {
    const o = await scene([column([[0, 4]], { smooth })]);
    onColumn(o, 1);
    await o.replace([column([[0, low], [high, 4]], { smooth })]); near(net(o), P * 3.8, 'sloped'); assert.deepEqual(o.lost(), []);
    const w = await scene([curvedWall(undefined, { smooth })]);
    onWall(w, 3.4, 1); onWall(w, 3.4, 1, true);
    const [a, b] = [(p) => 0.5 + 0.2 * p[0], (p) => 0.8 + 0.2 * p[0]], cut = [round({ a: 0, b: Math.PI / 2, n: MANY, R: 5, r: 4.7, y0: 0, y1: a, smooth }), round({ a: 0, b: Math.PI / 2, n: MANY, R: 5, r: 4.7, y0: b, y1: 3, smooth })];
    await w.replace([element('curved', 'Walls', cut)]); near(net(w, 'a1'), quarter(5) * 2.7, 'the wall outside'); near(net(w, 'a2'), quarter(4.7) * 2.7, 'and inside');
  }
});

test('the column moved, turned, or thicker, in the same version as the slot or in another', async () => {
  const at = (more, heights) => [column(heights, more)];
  for (const [what, more, r] of [['moved', { x: 5, z: -1 }, 0.5], ['turned about itself', { a: 0.3, b: 0.3 + 2 * Math.PI }, 0.5], ['thicker', { R: 0.6 }, 0.6], ['thinner', { R: 0.4 }, 0.4], ['moved a little', { x: 2.2 }, 0.5]]) for (const smooth of [true, false]) {
    const o = await scene([column([[0, 4]], { smooth })]), all = roundOf(r);
    onColumn(o, 1); o.set({ 'column#a1': 3 });
    const was = state(o);
    await o.replace(at({ ...more, smooth }, GAP)); near(net(o), all * 3.8, `${what}, with the slot`); near(o.kg(), 3, 'kg');
    await o.replace([column([[0, 4]], { smooth })]); assert.deepEqual(state(o), was, `${what}: back`);
    await o.replace(at({ ...more, smooth })); near(net(o), all * 4, what);
    await o.replace(at({ ...more, smooth }, GAP)); near(net(o), all * 3.8, `${what}, then the slot`);
    await o.replace([column(GAP, { smooth })]); near(net(o), P * 3.8, `${what}, then as it was`);
  }
});

const between = (v, a, b) => v > a && v < b;

test('openings of a curved wall with a slot: a window beside it, one with a piece left in it, a door with one; each by its size, once, with the limit too', async () => {
  const LEVELS = [0, 0.5, 1, 1.5, 2, 2.2, 2.4, 2.5, 3], w = (R) => 2 * R * Math.sin(Math.PI / 4 / MANY);
  const window = (i, y) => between(i + 0.5, 6, 10) && between(y, 0.5, 1.5), slot = (y) => between(y, 2.2, 2.4), cases = [   // before; after; then m² of 24 strips by 3 m, in strips: left, and open
    ['a window, the slot over it', (i, y) => !window(i, y), (i, y) => !window(i, y) && !slot(y), 72 - 4 * 0.2 * 6 - 4, 4],
    ['a slot all round a piece', () => true, (i, y) => !(between(i + 0.5, 8, 16) && between(y, 0.5, 2.5)) || (between(i + 0.5, 10, 14) && between(y, 1, 2)), 72 - 16 + 4, 12],
    ['one up from the foot, over a piece and down', () => true, (i, y) => !(between(i + 0.5, 8, 16) && y < 2.5) || (between(i + 0.5, 10, 14) && y < 2), 72 - 20 + 8, 12],
  ];
  for (const [what, before, after, left, open] of cases) for (const smooth of [true, false]) {
    const v1 = shell(LEVELS, before, smooth), v2 = shell(LEVELS, after, smooth), o = await scene([v1]);
    onWall(o, 1.4, 1.2); onWall(o, 1.4, 1.2, true);
    const was = state(o);
    await o.replace([v2]);
    for (const x of [o, await scene([v2], [], o.saved())]) for (const [id, R] of [['a1', 5], ['a2', 4.7]]) {
      const { m } = x.items.all.find((a) => a.id === id), said = `${what}, ${R}, ${smooth}`;
      near(m.net, left * w(R), said); near(m.openings, open * w(R), `${said}: open`);
      x.areas.editType('t1', { min: 50 }); x.update(); near(net(x, id), (left + open) * w(R), `${said}: none deducted`); x.areas.editType('t1', { min: null }); x.update();
    }
    await o.replace([v1]); assert.deepEqual(state(o), was);
  }
});

test('on a Part with a window as high as the Zone: each side of it stays an Area of its own, with both of its halves', async () => {
  const LEVELS = [0, 0.5, 1, 1.4, 1.6, 2, 2.5, 3], w = 2 * 5 * Math.sin(Math.PI / 4 / MANY), Z = [{ kind: 'heights', from: 1, to: 2 }], wall = (i, y) => !(between(i + 0.5, 10, 13) && between(y, 0.5, 2.5));
  for (const smooth of [true, false]) {
    const v1 = shell(LEVELS, wall, smooth), v2 = shell(LEVELS, (i, y) => wall(i, y) && !between(y, 1.4, 1.6), smooth), o = await scene([v1], Z);
    onWall(o, 2.4, 1.2); near(net(o, 'a1'), 10 * w, 'one side');
    onWall(o, 20.4, 1.2); near(net(o, 'a2'), 11 * w, 'the other');
    const was = state(o);
    await o.replace([v2], Z);
    for (const x of [o, await scene([v2], Z, o.saved())]) { near(net(x, 'a1'), 8 * w, 'one side, slotted'); near(net(x, 'a2'), 8.8 * w, 'the other, slotted'); }
    await o.replace([v1], Z); assert.deepEqual(state(o), was);
  }
});

test('the wall thicker in the same version as the slot; a column that is square in the newer version stays marked on one side', async () => {
  for (const smooth of [true, false]) {
    const o = await scene([curvedWall(undefined, { smooth })]);
    onWall(o, 3.4, 1); onWall(o, 3.4, 1, true);
    await o.replace([curvedWall([[0, MANY, 0, 1.4], [0, MANY, 1.6, 3]], { smooth, R: 5.05, r: 4.65 })]);
    near(net(o, 'a1'), quarter(5.05) * 2.8, 'outside'); near(net(o, 'a2'), quarter(4.65) * 2.8, 'inside');
    for (const heights of [[[0, 4]], GAP]) {
      const c = await scene([column([[0, 4]], { smooth })]);
      onColumn(c, 1);
      await c.replace([element('column', 'Structural Columns', heights.map(([y0, y1]) => box(1.5, y0, 2.5, 2.5, y1, 3.5)))]);
      near(net(c), heights[0][1], 'one side of 1 m, of one piece');
    }
  }
});

test('in layers: a thin one round a wall, or a pipe with a thin wall, is no half of the face it lies in front of; taller, with a slot, the same file again, opened again', async () => {
  const quarterWall = (heights, d, smooth) => element('curved', 'Walls', heights.flatMap(([y0, y1]) => [[4.7, 5], [5, 5 + d]].map(([r, R]) => round({ a: 0, b: Math.PI / 2, n: MANY, R, r, y0, y1, smooth }))));
  const pipe = (heights, d, smooth) => element('column', 'Structural Columns', heights.map(([y0, y1]) => round({ a: 0, b: 2 * Math.PI, n: N, R: 0.5, r: 0.5 - d, x: 2, z: 3, y0, y1, smooth })));
  for (const smooth of [true, false]) for (const d of [0.001, 0.005, 0.05]) for (const [what, make, click, len, on] of [
    ['a wall', quarterWall, (o) => onWall(o, 3.4, 1, true), quarter(4.7), 'inside'], ['a pipe', pipe, (o) => onColumn(o, 1), P, 'outside'],
    ['a layer', quarterWall, (o) => { const w = Math.PI / 2 / MANY, r = (5 + d) * Math.cos(w / 2); o.clickAt([r * Math.cos(3.5 * w), 1, r * Math.sin(3.5 * w)], [Math.cos(3.5 * w), 0, Math.sin(3.5 * w)], { on: 'curved', ...ALL }); }, quarter(5 + d), 'outside'],
  ]) {
    const o = await scene([make([[0, 3]], d, smooth)]), said = `${what}, ${d} m, ${smooth}, ${on}`;
    click(o); near(net(o), len * 3, said);
    const was = state(o);
    for (const [heights, m] of [[[[0, 3.5]], 3.5], [[[0, 1.4], [1.6, 3]], 2.8], [[[0, 1.4], [1.6, 3]], 2.8]]) {
      const v = [make(heights, d, smooth)];
      await o.replace(v); near(net(o), len * m, `${said}: ${heights}`);
      near(net(await scene(v, [], o.saved())), len * m, `${said}: ${heights}, opened again`);
    }
    await o.replace([make([[0, 3]], d, smooth)]); assert.deepEqual(state(o), was, `${said}: Undo`);
  }
});

test('a half of a millimetre does not take the end of the column; one that is mostly where the side was is its half; other strips; a step without a slot is none', async () => {
  for (const smooth of [true, false]) {
    for (const [what, heights, m, more] of [['a thin half', [[0, 3], [3.999, 4]], 3.001, {}], ['58 % of it', [[0, 2], [2.2, 5.3]], 5.1, {}], ['less than half of it', [[0, 2], [2.2, 8]], 2, {}], ['wider strips', GAP, 3.8, { n: 16 }]]) {
      const o = await scene([column([[0, 4]], { smooth })]), v = [column(heights, { smooth, ...more })];
      onColumn(o, 1);
      const was = state(o);
      await o.replace(v); near(net(o), roundOf(0.5, more.n ?? N, more.n ?? N) * m, what);
      near(net(await scene(v, [], o.saved())), net(o), `${what}, opened again`);
      await o.replace([column([[0, 4]], { smooth })]); assert.deepEqual(state(o), was, what);
    }
    for (const n of [24, 96]) {   // on the Part in a Zone, drawn with other strips
      const Z = [{ kind: 'heights', from: 1, to: 3 }], v = [column(GAP, { smooth, n })], o = await scene([column([[0, 4]], { smooth })], Z);
      onColumn(o, 1.5);
      await o.replace(v, Z); near(net(o), roundOf(0.5, n, n) * 1.8, `the Part, ${n} strips`); near(net(await scene(v, Z, o.saved())), net(o), 'opened again');
    }
    const o = await scene([column([[0, 4]], { smooth })]);
    onColumn(o, 1);
    await o.replace([element('column', 'Structural Columns', [[0.5, 0, 2], [0.512, 2, 4]].map(([R, y0, y1]) => round({ a: 0, b: 2 * Math.PI, n: N, R, x: 2, z: 3, y0, y1, smooth })))]); near(net(o), P * 2, 'a step');
  }
});
