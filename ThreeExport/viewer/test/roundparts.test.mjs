// A Part of a round column whose halves have other points on the line between them (issue 83), and of a curved wall with a window as high as the Zone in a newer
// version (issue 84), in Node: the card itself with a stand-in for the page (areas-card.mjs). All m² and m by hand, from the chords of the strips.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { near, scene } from './areas-card.mjs';
import { MANY, column, halved, shell } from './round-sample.mjs';
import { state } from './areas-tools.mjs';
import { prism } from './rooms-sample.mjs';

const N = 48, R = 0.5, AROUND = 2 * N * R * Math.sin(Math.PI / N), STRIP = Math.PI / 2 / MANY;   // 3.139 m round the column
const band = (from, to) => ({ kind: 'heights', from, to }), Z = [band(2, 3)];
/** The column of the issue: one half with a point at 1 m on the line between them, the other at 1 and 2.5 m. */
const COLUMN = [[0, 1, 4], [0, 1, 2.5, 4]];
/** An upright body on a plan ([x, z], ..., from x to z), flat faces, between two heights. */
const plan = (ring, y0, y1) => { const g = prism([...ring].reverse().map(([x, z]) => [x, -z]), [], y0, y1), lay = (list) => list.map((_, i) => (i % 3 === 0 ? list[i] : i % 3 === 1 ? list[i + 1] : -list[i - 1])); return { positions: lay(g.positions), normals: lay(g.normals), indices: g.indices }; };
const net = (o, id = null) => o.items.all.filter((a) => id == null || a.id === id).reduce((n, a) => n + a.m.net, 0), around = (o, id = 'a1') => o.items.all.find((a) => a.id === id).d.paramNumbers.Perimeter;
/** A click on the column's side at a height, in the middle of a strip. */
const onColumn = (o, y, strip = 1, how = {}) => { const t = (2 * Math.PI * (strip + 0.5)) / N, d = R * Math.cos(Math.PI / N); return o.clickAt([d * Math.cos(t), y, d * Math.sin(t)], [Math.cos(t), 0, Math.sin(t)], { on: 'column', ...how }); };
const onWall = (o, strip, y, isIn = false, how = {}) => { const t = STRIP * (strip + 0.5), d = (isIn ? 4.7 : 5) * Math.cos(STRIP / 2), s = isIn ? -1 : 1; return o.clickAt([d * Math.cos(t), y, d * Math.sin(t)], [s * Math.cos(t), 0, s * Math.sin(t)], { on: 'curved', ...how }); };
/** The kg of each Area on a Part, by its id. */
const setKg = (o, kg) => o.set(Object.fromEntries(o.items.all.map((a) => [a.key.replace(/^m1\//, ''), kg[a.id]])));
const ids = (o) => o.items.marks.map((a) => a.id).sort();
/** An Area as a file saved before the repair has it, one more on the Part of the first: found by the middle of another strip. */
function oneMore(saved, id, strip, y, { type = null, kg = null } = {}) {
  const was = saved.areas.areas[0], t = (2 * Math.PI * (strip + 0.5)) / N, d = R * Math.cos(Math.PI / N), [key] = Object.keys(saved.paint);   // (a file has z up)
  return { areas: { ...saved.areas, areas: [...saved.areas.areas, { ...was, id, p: [d * Math.cos(t), -d * Math.sin(t), y], n: [Math.cos(t), -Math.sin(t), 0], ...(type ? { type } : {}) }] }, paint: { ...saved.paint, ...(kg == null ? {} : { [key.replace(/a1$/, id)]: kg }) } };
}

test('a round column whose halves have other points between them: one click marks all of the Part\'s side, wherever it is; the line between them is no edge', async () => {
  for (const smooth of [true, false]) for (const [what, zones, h] of [['the whole side', [], 4], ['the Part from 2 to 3 m', Z, 1], ['the Part from 1.2 to 2.2 m', [band(1.2, 2.2)], 1]]) for (const strip of [1, 30]) {
    const o = await scene([halved(COLUMN, { smooth })], zones), said = `${what}, ${smooth ? 'smooth' : 'strips'}, strip ${strip}`;
    onColumn(o, 2.1, strip);
    near(net(o), AROUND * h, said); near(around(o), 2 * AROUND, `${said}: Perimeter`);
    assert.deepEqual([ids(o), o.lost()], [['a1'], []], said);
    onColumn(o, 2.15, 40); assert.deepEqual(o.now(), [], `${said}: a click anywhere on it takes it off`); o.undo();
  }
  const o = await scene([halved(COLUMN)], Z);
  onColumn(o, 2.1, 1, { split: true });
  near(net(o), AROUND * 4, 'split at the Zones');
  for (const a of o.items.all) if (a.zoneId) { near(a.m.net, AROUND, 'its piece in the Zone'); near(a.d.paramNumbers.Perimeter, 2 * AROUND, 'its Perimeter'); }
});

test('what the pointer shows before the click is what the click marks: all of the Part\'s side', async () => {
  const o = await scene([halved(COLUMN)], Z);
  onColumn(o, 2.1, 1); const a = o.items.all[0], q = a._c.clone().set(R * Math.cos(Math.PI / N) * Math.cos(1.5 * 2 * Math.PI / N), 2.1, R * Math.cos(Math.PI / N) * Math.sin(1.5 * 2 * Math.PI / N)), n = q.clone().setY(0).normalize();
  o.areas.addType('Other');
  const type = o.areas.types.at(-1).id, t = o.items.target(o.items.faceAt(a.on, q, n), type, q);
  near(t.face.area, AROUND, 'shown'); assert.equal(t.mark, null);
});

test('a Part of a round column: a newer version, a slot in it, Undo of Replace, saved and opened again: the same m² and kg', async () => {
  for (const smooth of [true, false]) {
    const o = await scene([halved(COLUMN, { smooth })], Z);
    onColumn(o, 2.1); setKg(o, { a1: 5 });
    const was = state(o), is = (x, h, what) => { near(net(x), AROUND * h, what); near(x.kg(), 5, `${what}: kg`); assert.deepEqual([ids(x), x.lost()], [['a1'], []], what); };
    is(await scene([halved(COLUMN, { smooth })], Z, o.saved()), 1, 'opened again');
    assert.deepEqual((await scene([halved(COLUMN, { smooth })], Z, o.saved())).saved(), o.saved());
    for (const [what, make] of [['other points', halved([[0, 1, 2.7, 4], [0, 1, 4]], { smooth })], ['the points alike', halved([[0, 1, 4], [0, 1, 4]], { smooth })], ['in one', column([[0, 4]], { smooth, x: 0, z: 0 })]]) {
      await o.replace([make]); is(o, 1, what); is(await scene([make], Z, o.saved()), 1, `${what}, opened again`);
      await o.replace([halved(COLUMN, { smooth })]); assert.deepEqual(state(o), was, `${what}: Undo of Replace`);
    }
    const slot = [halved(COLUMN, { smooth, gap: [2.4, 2.6] })];
    await o.replace(slot); is(o, 0.8, 'a slot'); is(await scene(slot, Z, o.saved()), 0.8, 'a slot, opened again');
    await o.replace([halved(COLUMN, { smooth })]); assert.deepEqual(state(o), was, 'a slot: Undo of Replace');
  }
});

test('a file saved with an Area on each half, 5 kg each: opened, each keeps its half and its kg; one taken off, the other has all of the side', async () => {
  for (const smooth of [true, false]) {
    const solids = [halved(COLUMN, { smooth })], first = await scene(solids, Z);
    onColumn(first, 2.1); setKg(first, { a1: 5 });
    const saved = oneMore(first.saved(), 'a2', 30, 2.1, { kg: 5 }), o = await scene(solids, Z, saved), was = state(o);
    near(net(o, 'a1'), AROUND / 2, 'a1'); near(net(o, 'a2'), AROUND / 2, 'a2'); near(o.kg(), 10, 'kg'); assert.deepEqual(o.lost(), []);
    assert.deepEqual(state(await scene(solids, Z, o.saved())), was, 'opened again');
    const next = [halved([[0, 1, 2.7, 4], [0, 1, 4]], { smooth })];
    await o.replace(next); near(net(o), AROUND, 'a newer version'); near(o.kg(), 10, 'kg'); assert.deepEqual(o.lost(), []);
    await o.replace(solids); assert.deepEqual(state(o), was, 'Undo of Replace');
    onColumn(o, 2.2, 31); near(net(o, 'a1'), AROUND, 'a2 taken off'); assert.deepEqual(ids(o), ['a1']);
    o.undo(); assert.deepEqual(state(o), was, 'Undo');
  }
});

test('a file saved with the halves of a side in two types, or one of three pieces marked by two: nothing twice for a type, no kg lost', async () => {
  const solids = [halved(COLUMN)], first = await scene(solids, Z);
  onColumn(first, 2.1); setKg(first, { a1: 5 }); first.areas.addType('Other');
  const other = first.areas.types.at(-1).id, o = await scene(solids, Z, oneMore(first.saved(), 'a2', 30, 2.1, { type: other, kg: 7 }));
  near(net(o, 'a1'), AROUND, 'all of the side for the one type'); near(net(o, 'a2'), AROUND, 'and for the other'); near(o.kg(), 12, 'kg'); assert.deepEqual(o.lost(), []);

  const three = [halved([[0, 1, 4], [0, 1, 2.5, 4], [0, 1, 2.7, 4]])], x = await scene(three, Z);
  onColumn(x, 2.1); setKg(x, { a1: 5 }); near(net(x), AROUND, 'three pieces, one click');
  const y = await scene(three, Z, oneMore(x.saved(), 'a2', 20, 2.1, { kg: 5 })), was = state(y);
  near(net(y, 'a1'), (2 * AROUND) / 3, 'the first has the piece that neither had'); near(net(y, 'a2'), AROUND / 3, 'the other its own'); near(y.kg(), 10, 'kg'); assert.deepEqual(y.lost(), []);
  assert.deepEqual(state(await scene(three, Z, y.saved())), was, 'opened again');
});

const LEVELS = [0, 0.5, 1, 1.5, 2, 2.5, 3], wide = (isIn) => 2 * (isIn ? 4.7 : 5) * Math.sin(STRIP / 2);
/** The curved wall with a window: strips from, to, and between which heights. */
const wall = (windows, smooth) => [shell(LEVELS, (k, y) => !windows.some(([a, b, c, d]) => k >= a && k < b && y > c && y < d), smooth)];

test('a window as high as the Zone in a newer version: the Area on the Part has both sides of it, also a thin one; its kg; Undo, opened again', async () => {
  for (const smooth of [true, false]) for (const isIn of [false, true]) for (const [what, zone, h, w, click, y] of [
    ['a window of an eighth', band(1, 2), 1, [10, 13, 0.5, 2.5], 3, 1.2], ['the same, clicked at the other side', band(1, 2), 1, [10, 13, 0.5, 2.5], 20, 1.7], ['where it was clicked', band(1, 2), 1, [10, 13, 0.5, 2.5], 11, 1.2],
    ['three strips beside it', band(1.5, 2), 0.5, [17, 21, 1.5, 3], 22, 1.7], ['one strip beside it', band(1.5, 2), 0.5, [19, 23, 1.5, 3], 23, 1.7],
  ]) {
    const o = await scene(wall([], smooth), [zone]), said = `${what}, ${isIn ? 'inside' : 'outside'}, ${smooth ? 'smooth' : 'strips'}`, right = (MANY - (w[1] - w[0])) * wide(isIn) * h;
    onWall(o, click, y, isIn); setKg(o, { a1: 9 });
    near(net(o), MANY * wide(isIn) * h, `${said}: before`);
    const was = state(o), is = (x, how) => { near(net(x), right, `${said}: ${how}`); near(x.kg(), 9, `${said}: ${how}: kg`); assert.deepEqual([ids(x), x.lost()], [['a1'], []], `${said}: ${how}`); };
    await o.replace(wall([w], smooth)); is(o, 'after Replace');
    const then = state(o), again = await scene(wall([w], smooth), [zone], o.saved());
    is(again, 'opened again'); assert.deepEqual(state(again), then, said); assert.deepEqual(again.saved(), o.saved(), said);
    await o.replace(wall([w], smooth)); assert.deepEqual(state(o), then, `${said}: the same file again`);
    for (const x of [o, again]) { await x.replace(wall([], smooth)); assert.deepEqual(state(x), was, `${said}: Undo of Replace`); await x.replace(wall([w], smooth)); is(x, 'and that version once more'); }
  }
});

test('the other side of such a window clicked after Replace, as a file saved before has it: each side stays an Area with its kg', async () => {
  const w = [10, 13, 0.5, 2.5], zones = [band(1, 2)];
  for (const smooth of [true, false]) {
    const o = await scene(wall([w], smooth), zones);
    onWall(o, 3, 1.2); onWall(o, 20, 1.2); setKg(o, { a1: 5, a2: 7 });
    near(net(o, 'a1'), 10 * wide(false), 'one side'); near(net(o, 'a2'), 11 * wide(false), 'the other');
    const was = state(o), again = await scene(wall([w], smooth), zones, o.saved());
    assert.deepEqual(state(again), was, 'opened again');
    // and a second window comes
    const two = wall([w, [16, 18, 0.5, 2.5]], smooth);
    for (const x of [o, again]) { await x.replace(two); near(net(x, 'a1'), 10 * wide(false), 'one side'); near(net(x, 'a2'), 9 * wide(false), 'the other, with both sides of the second window'); near(x.kg(), 12, 'kg'); await x.replace(wall([w], smooth)); assert.deepEqual(state(x), was); }
  }
});

test('a window that was there from the start: a click marks one side of it, all of its strips; in a newer version still that one; closed: all of the Part', async () => {
  const zones = [band(1, 2)];
  for (const smooth of [true, false]) for (const [w, click, strips] of [[[10, 13, 0.5, 2.5], 3, 10], [[17, 21, 0.5, 2.5], 22, 3]]) for (const first of [null, 1]) {
    const o = await scene(wall([w], smooth), zones);
    if (first != null) { onWall(o, first, 1.2); onWall(o, first, 1.2); }   // (marked and taken off: what was asked for before changes nothing)
    onWall(o, click, 1.2);
    const was = state(o); near(net(o), strips * wide(false), 'one side');
    await o.replace(wall([], smooth)); near(net(o), MANY * wide(false), 'closed');
    await o.replace(wall([w], smooth)); assert.deepEqual(state(o), was, 'Undo of Replace');
    near(net(await scene(wall([w], smooth), zones, o.saved())), strips * wide(false), 'opened again');
  }
});

/** The wall with windows, and lines at some strips where the pieces beside them have other points in the Zone from 1 to 2 m. */
const seamed = (windows, seams, smooth) => [shell(LEVELS, (k, y) => !windows.some(([a, b, c, d]) => k >= a && k < b && y > c && y < d), smooth, seams.map((k) => [k, 1, 2]))];

test('a curved wall with such a line in the Zone, and a window that comes: what lies along each other is one side', async () => {
  const zones = [band(1, 2)], w = wide(false);
  for (const smooth of [true, false]) {
    const o = await scene(seamed([], [8], smooth), zones);
    onWall(o, 3, 1.2); near(net(o), MANY * w, 'over the line'); near(around(o), 2 * MANY * w + 2, 'Perimeter');
    const was = state(o), v = seamed([[10, 14, 0.5, 2.5]], [8], smooth);
    await o.replace(v); near(net(o), 20 * w, 'with a window'); near(net(await scene(v, zones, o.saved())), 20 * w, 'opened again');
    await o.replace(seamed([], [8], smooth)); assert.deepEqual(state(o), was, 'Undo of Replace');
  }
});

test('a window from the start at another place: a side that was more no one\'s than the Area\'s is not its, though a piece of it was', async () => {
  // the window over strips 6 and 7, the Area right of it; then over 10 to 13: left of that 6 strips were no one's, 2 were open, and 2, with other points, the Area's
  const zones = [band(1, 2)], w = wide(false);
  for (const smooth of [true, false]) {
    const o = await scene(seamed([[6, 8, 0.5, 2.5]], [8], smooth), zones), v = seamed([[10, 14, 0.5, 2.5]], [8], smooth);
    onWall(o, 20, 1.2); near(net(o), 16 * w, 'before');
    await o.replace(v); near(net(o), 10 * w, 'right of the window'); near(net(await scene(v, zones, o.saved())), 10 * w, 'opened again');
  }
});

test('two Areas on one side in a file from before, then a window through the one: each has what is left of its own, opened again too', async () => {
  // lines at strips 12 and 14: the first Area has strips 0 to 11, the second 12 to 23 (two pieces); the window over 16 to 18
  const zones = [band(1, 2)], w = wide(false);
  for (const smooth of [true, false]) {
    const v1 = seamed([], [12], smooth), first = await scene(v1, zones), v2 = seamed([[16, 19, 0.5, 2.5]], [12, 14], smooth);
    onWall(first, 3, 1.2); setKg(first, { a1: 5 });
    const saved = first.saved(), t = STRIP * 20.5, d = 5 * Math.cos(STRIP / 2), [a] = saved.areas.areas, [key] = Object.keys(saved.paint);
    saved.areas.areas.push({ ...a, id: 'a2', p: [d * Math.cos(t), -d * Math.sin(t), 1.2], n: [Math.cos(t), -Math.sin(t), 0] }); saved.paint[key.replace(/a1$/, 'a2')] = 5;
    const o = await scene(v1, zones, saved), was = state(o);
    near(net(o, 'a1'), 12 * w, 'a1'); near(net(o, 'a2'), 12 * w, 'a2'); near(o.kg(), 10, 'kg');
    await o.replace(v2);
    for (const [x, what] of [[o, 'with a window'], [await scene(v2, zones, o.saved()), 'opened again']]) { near(net(x, 'a1'), 12 * w, `a1, ${what}`); near(net(x, 'a2'), 9 * w, `a2, ${what}`); near(x.kg(), 10, `kg, ${what}`); assert.deepEqual(x.lost(), []); }
    await o.replace(v1); assert.deepEqual(state(o), was, 'Undo of Replace');
  }
});

test('a Zone that grows over an opening, no slot: what is new on the other side of that is no one\'s', async () => {
  // an opening from the start of the wall to strip 20, from 1.4 to 1.6 m; the Zones end before that strip, so in them it divides the wall
  const levels = [0, 0.5, 1, 1.4, 1.6, 2, 3], v = (smooth) => [shell(levels, (k, y) => k >= 20 || y < 1.4 || y > 1.6, smooth)], box = (y) => [{ kind: 'box', min: [-1, -1, -1], max: [6, y, 3], angle: 0 }];
  // the outside up to z = 3, by its chords
  let long = 0; for (let k = 0; k < MANY; k++) { const [a, b] = [k, k + 1].map((j) => 5 * Math.sin(STRIP * j)); long += wide(false) * Math.max(0, Math.min(1, (3 - a) / (b - a))); }
  for (const smooth of [true, false]) {
    const o = await scene(v(smooth), box(1.2));
    onWall(o, 2, 0.7); near(net(o), long * 1.2, 'under the opening');
    await o.divide(box(2.5)); near(net(o), long * 1.4, 'the Zone over it');
    near(net(await scene(v(smooth), box(2.5), o.saved())), long * 1.4, 'opened again');
  }
});

test('that version again after Undo of Replace, which puts the Areas back as they were before it: both sides of the window', async () => {
  const zones = [band(1, 2)], v = (smooth) => wall([[10, 13, 0.5, 2.5]], smooth);
  for (const smooth of [true, false]) {
    const o = await scene(wall([], smooth), zones);
    onWall(o, 3, 1.2);
    const { list } = o.areas;
    for (let k = 0; k < 2; k++) {
      await o.replace(v(smooth)); near(net(o), 21 * wide(false), `time ${k + 1}`);
      o.areas.list = list;
      await o.replace(wall([], smooth)); near(net(o), MANY * wide(false), 'back');
    }
  }
});

test('a Part whose face goes on past the curve of its Element, a straight end cut short by the Zone: a click marks all of it, as it did', async () => {
  // a quarter of a round in flat strips, then 3 m straight on: too wide a strip for that curve; the Zone leaves 0.15 m of it
  const at = (r) => Array.from({ length: MANY + 1 }, (_, k) => [r * Math.cos(STRIP * k), r * Math.sin(STRIP * k)]), ends = [[-3, 5], [-3, 4.7]], back = at(4.7).reverse();
  const w = wide(false);
  // (from z = 0.25 on the first strip is a sliver, that no curve goes on in: not marked before either)
  for (const ring of [[...at(5), ...ends, ...back], [...ends, ...back, ...at(5)]]) for (const [z, strips] of [[-1, MANY], [0.25, MANY - 1]]) {   // (whichever triangle is the first)
    const o = await scene([{ name: 'curved', category: 'Walls', solid: plan(ring, 0, 3) }], [{ kind: 'box', min: [-0.15, 1, z], max: [6, 2, 6], angle: 0 }]);
    onWall(o, 3, 1.2);
    near(net(o), strips * w + 0.15, `the curve and the end, from ${z}`);
  }
});

test('a newer version that draws the side in halves with no edge in common at all, on the whole column: the same m² and kg, opened again too', async () => {
  for (const smooth of [true, false]) for (const [zones, h] of [[Z, 1], [[band(1.1, 3)], 1.9], [[], 4]]) {
    const o = await scene([halved(COLUMN, { smooth })], zones), v = [halved([[0, 1, 4], [0, 1.2, 2.5, 4]], { smooth })];
    onColumn(o, 2.1); setKg(o, { a1: 5 });
    const was = state(o), is = (x, what) => { near(net(x), AROUND * h, what); near(x.kg(), 5, `${what}: kg`); assert.deepEqual(x.lost(), [], what); };
    await o.replace(v); is(o, 'the newer version');
    const again = await scene(v, zones, o.saved()); is(again, 'opened again');
    assert.deepEqual(state(await scene(v, zones, again.saved())), state(again), 'and again');
    for (const x of [o, again]) { await x.replace([halved(COLUMN, { smooth })]); assert.deepEqual(state(x), was, 'Undo of Replace'); }
  }
});

test('a window from the start, one side of it marked; other windows, none, and back again: still that one side', async () => {
  const zones = [band(1, 2)], w = wide(false), A = [10, 13, 0.5, 2.5];
  for (const smooth of [true, false]) for (const [what, own, m2] of [['a small one over the point that was clicked', [3, 4, 1, 1.5], 9.5], ['one that divides the marked side', [2, 4, 0.5, 2.5], 8]]) {
    const o = await scene(wall([A], smooth), zones);
    onWall(o, 3, 1.2); setKg(o, { a1: 5 });
    const first = state(o);
    await o.replace(wall([A, own], smooth)); near(net(o), m2 * w, what);
    const then = state(o);
    await o.replace(wall([], smooth)); near(net(o), MANY * w, 'none');
    await o.replace(wall([A, own], smooth)); assert.deepEqual(state(o), then, `${what}, again`);
    await o.replace(wall([], smooth));
    await o.replace(wall([A], smooth)); assert.deepEqual(state(o), first, `${what}: as at the start`);
    onWall(o, 20, 1.2); near(net(o, 'a2'), 11 * w, 'a click on the other side marks that');
  }
});

test('both sides of a window that came; one that takes the side the Area stands on; none; and that window again: both sides', async () => {
  const zones = [band(1, 2)], w = wide(false), one = [[10, 13, 0.5, 2.5]];
  for (const smooth of [true, false]) {
    const o = await scene(wall([], smooth), zones);
    onWall(o, 3, 1.2); setKg(o, { a1: 5 });
    await o.replace(wall(one, smooth)); near(net(o), 21 * w, 'both sides');
    const then = state(o);
    await o.replace(wall([[0, 9, 0.5, 2.5]], smooth)); near(net(o), 15 * w, 'what the big window leaves');
    await o.replace(wall([], smooth)); near(net(o), MANY * w, 'none');
    await o.replace(wall(one, smooth)); assert.deepEqual(state(o), then, 'both sides again'); near(o.kg(), 5, 'kg');
  }
});

test('the last strip of a curve and a straight end in one plane, one face only in the Zone, a window beside them: a click marks both, as it did', async () => {
  const at = (r, a, b) => Array.from({ length: b - a + 1 }, (_, k) => [r * Math.cos(STRIP * (a + k)), r * Math.sin(STRIP * (a + k))]), part = (a, b, y0, y1) => plan([...at(5, a, b), ...at(4.7, a, b).reverse()], y0, y1);
  const [p, q] = at(5, MANY - 1, MANY), [i] = at(4.7, MANY, MANY), w = wide(false), go = (x) => x.map((v, k) => v + (2 * (q[k] - p[k])) / w), end = [q, go(q), go(i), i];   // (2 m on, the way the last strip goes)
  // on the whole they have no edge in common: a line across the end at 1.5 m, none across the strips
  const bodies = [part(0, MANY, 0, 1), part(0, 10, 1, 2), part(MANY - 3, MANY, 1, 2), part(0, MANY, 2, 3), plan(end, 0, 1.5), plan(end, 1.5, 3)], solid = { positions: [], normals: [], indices: [] };
  for (const b of bodies) { const n = solid.positions.length / 3; solid.positions.push(...b.positions); solid.normals.push(...b.normals); solid.indices.push(...[...b.indices].map((k) => k + n)); }
  const wallOf = () => [{ name: 'curved', category: 'Walls', solid: { positions: new Float32Array(solid.positions), normals: new Float32Array(solid.normals), indices: new Uint32Array(solid.indices) } }];
  const o = await scene(wallOf(), [band(1.5, 2)]);
  onWall(o, MANY - 1, 1.7); near(net(o), (w + 2) * 0.5, 'the strip and the end');
  await o.replace(wallOf()); near(net(o), (w + 2) * 0.5, 'the same in a newer version');
  near(net(await scene(wallOf(), [band(1.5, 2)], o.saved())), (w + 2) * 0.5, 'opened again');
});
