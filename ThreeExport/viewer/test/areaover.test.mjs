// One Area that comes over a part of another, in Node: the card itself (src/areapanel.js) with a stand-in for the page
// (areas-card.mjs), on a slab's top of 10 x 10 m with walls across it. A piece cut by lines made the full face, a shape
// drawn on the full face, Split at zones switched off, a click at the foot of a hidden wall: the one that comes has the m²
// it marks, the others keep the rest, on all sides, with their values; every m² counts once, the kg stay what they were,
// Undo gives all back. Each case that went wrong once, and hundreds made up at random.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOnFace } from '../src/facecut.js';
import { to2 } from '../src/sketch.js';
import { BY, HALF, SPLIT, keeps, near, rect, scene, slab, wall, zone } from './areas-card.mjs';
import { box, prism } from './rooms-sample.mjs';

const across = (z) => ({ name: `wall across ${z}`, category: 'Walls', solid: box(0, 2, z, 10, 2.3, z + 0.2) });
const m2 = (o) => Math.round(100 * o.items.all.reduce((n, a) => n + a.m.net, 0)) / 100;
const sizes = (list) => list.map((x) => x.slice(0, 2));
/** The slab with a wall at 5.8 m, both sides marked, 58 and 40 m² with as many kg, the left one cut by a line at z. */
async function cutAt(z, zones = [], how = BY) {
  const o = await scene([slab, wall(5.8)], zones);
  o.click(2, 5.5, how);
  o.click(8, 5.5, how);
  o.set({ 'slab#a1': 58, 'slab#a2': 40 });
  o.lines('a1', [[[0, z], [5.8, z]]]);
  return o;
}

// ---------- 1: full face for a piece cut by lines ----------
test('Full face for a piece cut by lines: what its lines give it on all of the face, the Area behind the wall keeps what is left, the kg by m²', async () => {
  const o = await cutAt(4);
  assert.deepEqual(o.now(), [['a1', 34.8, 34.8], ['a3', 23.2, 23.2], ['a2', 40, 40]]);
  assert.deepEqual(keeps(o, () => assert.equal(o.full('a3'), 'A3 not cut by elements any more; A2 keeps 24.00 m².')), [['a1', 34.8, 34.8], ['a3', 40, 39.2], ['a2', 24, 24]]);
  const p = await cutAt(5);
  assert.deepEqual(keeps(p, () => p.full('a3')), [['a1', 29, 29], ['a3', 50, 49], ['a2', 20, 20]]);
});

// ---------- 2: a shape drawn on the full face ----------
test('Draw on the full face: the shape has all that is drawn, the Areas on both sides of the wall the rest, the kg by m²', async () => {
  const o = await scene([slab, wall(5.8)]);
  o.click(2, 5, BY);
  o.set({ 'slab#a1': 58 });
  assert.deepEqual(keeps(o, () => assert.equal(o.draw([5.9, 5], [rect(4, 4, 7, 6)]), 'Drew A2, Formwork: 6.00 m²; A1 keeps 54.40 m².')), [['a1', 54.4, 54.4], ['a2', 6, 3.6]]);
  assert.equal(o.said, '1 shape: 6.00 m². It becomes an area.');
  o.click(8, 5, BY);
  o.set({ 'slab#a3': 40 });
  assert.deepEqual(keeps(o, () => assert.equal(o.draw([5.9, 5], [rect(4, 4, 7, 6)]), 'Drew A4, Formwork: 6.00 m²; A1 keeps 54.40 m² and A3 38.00 m².')), [['a1', 54.4, 54.4], ['a3', 38, 38], ['a4', 6, 5.6]]);
});

test('two shapes at once as the very first Areas; and as the first ones after all were taken off', async () => {
  const o = await scene([slab, wall(5.8)]), two = [rect(1, 1, 3, 2), rect(4, 4, 7, 6)];
  assert.equal(o.draw([5.9, 5], two), 'Drew A1 and A2, Formwork: 2.00 m², 6.00 m².');
  assert.deepEqual(sizes(o.now()), [['a1', 2], ['a2', 6]]);
  o.undo();
  assert.deepEqual(o.now(), []);
  o.draw([5.9, 5], two);
  assert.deepEqual(o.now().map((x) => x[1]), [2, 6]);
});

test('round measures: a point taken in a piece is on no edge of it; an Area beside the one that comes stays, and each Zone has its own m²', async () => {
  const o = await scene([slab, wall(4), across(6)]);
  o.click(9, 5, BY);
  o.draw([9, 3], [rect(6.04, 0.54, 10, 7.27)]);   // over the wall across too
  assert.deepEqual(sizes(o.now()), [['a1', 21.62], ['a2', 13.18]]);
  assert.deepEqual(sizes(keeps(o, () => assert.equal(o.full('a1'), 'A1 not cut by elements any more.'))), [['a1', 26.65], ['a2', 13.18]]);
  const p = await scene([slab], [zone(2, 8, 2, 8)]);
  p.click(7.6137, 7.3637, { split: true });
  p.draw([9.2, 4.3], [rect(6.5, 2.27, 10, 8.42)], { split: true });
  await p.divide([zone(2, 8, 2, 8), zone(5, 9, 5, 9)]);
  assert.deepEqual(sizes(p.now()), [['a1 z1', 27.4], ['a1 z2', 2.95], ['a1 -', 48.12], ['a2 z1', 8.6], ['a2 z2', 4.05], ['a2 -', 8.88]]);
});

// ---------- 3: Split at zones switched off ----------
/** A strip between two walls split at the Zones, its piece in the Zone (6 x 6 m) taken off, and that Zone's Part marked in full: 11.2 and 36 m². */
async function strip() {
  const o = await scene([slab, wall(1.8), wall(4.8)], [zone(-1, 6, 4, 11)]);
  o.click(3.5, 2, SPLIT);
  o.click(3.5, 7, SPLIT);   // off
  o.click(5.5, 7);
  return o;
}
test('Split at zones switched off for an Area with a piece taken off: it has its piece again, the one there keeps both sides of it', async () => {
  const o = await strip();
  o.set({ 'slab~#a1': 11.2, 'slab~z1#a2': 36 });
  assert.deepEqual(o.now(), [['a1 -', 11.2, 11.2], ['a2', 36, 36]]);
  assert.deepEqual(keeps(o, () => assert.equal(o.whole('a1'), 'A1 is whole again; A2 keeps 19.20 m².')), [['a1', 28, 28], ['a2', 19.2, 19.2]]);
});

// ---------- 4: a click at the foot of a hidden wall ----------
test('a click at the very foot of a hidden wall: the room counts once, also with an Area on a Zone’s Part marked in between', async () => {
  for (const between of [false, true]) {
    const o = await scene([slab, wall(3), wall(6)], HALF);
    o.click(1.5, 2, SPLIT);
    if (between) o.click(8, 2, BY);
    const was = o.now(), said = o.click(3.003, 2, SPLIT);
    assert.deepEqual([o.now(), o.lost()], [was, [between ? 'a3' : 'a2']], `between: ${between}`);
    assert.match(said, /^Marked A\d, Formwork: 30\.00 m²/);
  }
});

// ---------- the same in other places ----------
test('the same with Zones: a piece split at them comes over the other in each, also one marked on a Zone’s Part; the kg by m²', async () => {
  const o = await cutAt(4, HALF, SPLIT);
  assert.deepEqual(sizes(o.now()), [['a1 z1', 5.8], ['a1 -', 29], ['a3 z1', 23.2], ['a2 z1', 20], ['a2 -', 20]]);
  const then = keeps(o, () => assert.equal(o.full('a3'), 'A3 not cut by elements any more; A2 keeps 24.00 m².'));
  assert.deepEqual(sizes(then), [['a1 z1', 5.8], ['a1 -', 29], ['a3 z1', 40], ['a2 z1', 4], ['a2 -', 20]]);
  assert.deepEqual([then[2][2], then[3][2] + then[4][2]], [39.2, 24]);
  // the other one marked on the Zone's Part, after it and before it
  for (const first of [false, true]) {
    const p = await scene([slab, wall(5.8)], HALF), mark = [() => p.click(2, 2, SPLIT), () => p.click(8, 2, BY)];
    for (const run of first ? mark.reverse() : mark) run();
    const [a, b] = first ? ['a2', 'a1'] : ['a1', 'a2'];
    p.set({ [`slab#${a}`]: 58, [`slab~z1#${b}`]: 20 });
    p.lines(a, [[[0, 4], [5.8, 4]]]);
    const low = p.now().find((x) => x[1] === 23.2)[0].split(' ')[0], now = keeps(p, () => p.full(low));
    assert.deepEqual([now.find((x) => x[0].startsWith(low)).slice(1), now.find((x) => x[0] === b).slice(1), m2(p)], [[40, 39.2], [4, 4], 78], `marked first: ${first}`);
  }
});

test('two Areas behind the wall: one gone, its kg along, the other keeps the rest; both pieces made full at once share them by m²', async () => {
  const o = await scene([slab, wall(5.8), { name: 'half', category: 'Walls', solid: box(6, 2, 2, 10, 2.3, 2.2) }]);
  for (const [x, z] of [[2, 6], [8, 1], [8, 6]]) o.click(x, z, BY);
  o.set({ 'slab#a1': 58, 'slab#a2': 80, 'slab#a3': 31.2 });
  o.lines('a1', [[[0, 4], [5.8, 4]]]);
  assert.deepEqual(sizes(o.now()), [['a1', 34.8], ['a4', 23.2], ['a2', 8], ['a3', 31.2]]);
  assert.deepEqual(keeps(o, () => assert.equal(o.full('a4'), 'A4 not cut by elements any more; A2, a piece of it, removed; A3 keeps 24.00 m².')), [['a1', 34.8, 34.8], ['a4', 40, 110.4], ['a3', 24, 24]]);
  const p = await cutAt(4);
  assert.deepEqual(keeps(p, () => assert.equal(p.full('a1', 'a3'), 'A1 and A3 not cut by elements any more; A2, a piece of them, removed.')), [['a1', 60, 58.8], ['a3', 40, 39.2]]);
});

test('a face with openings: each keeps the part of one that is on its side, deducted or, under the limit, not', async () => {
  const lay = (v) => Float32Array.from(v, (_, i) => (i % 3 === 0 ? v[i] : i % 3 === 1 ? v[i + 1] : -v[i - 1]));   // (prism's are upright: laid flat)
  const g = prism([[0, -10], [10, -10], [10, 0], [0, 0]], [[[7, -5], [8.2, -5], [8.2, -3], [7, -3]]], 0, 2), holed = { ...slab, solid: { positions: lay(g.positions), normals: lay(g.normals), indices: g.indices } };
  const o = await scene([holed, wall(5.8)]);
  o.click(2, 5.5, BY);
  o.click(9, 5.5, BY);
  o.lines('a1', [[[0, 4], [10, 4]]]);
  assert.deepEqual(sizes(o.now()), [['a1', 34.8], ['a3', 23.2], ['a2', 37.6]]);
  assert.deepEqual(sizes(keeps(o, () => o.full('a3'))), [['a1', 34.8], ['a3', 38.8], ['a2', 22.8]]);
  assert.deepEqual(sizes(keeps(o, () => assert.equal(o.draw([5.9, 9], [rect(5, 4, 7.6, 6)]), 'Drew A4, Formwork: 4.60 m²; A1 keeps 33.20 m² and A2 35.00 m².'))), [['a1', 33.2], ['a3', 23.2], ['a2', 35], ['a4', 4.6]]);
  o.areas.editType('t1', { min: 2.5 });   // the opening is 2.4 m²
  o.update();
  assert.deepEqual(sizes(keeps(o, () => o.full('a3'))), [['a1', 34.8], ['a3', 40], ['a2', 24]]);
  assert.deepEqual(sizes(keeps(o, () => o.draw([5.9, 9], [rect(5, 4, 7.6, 6)]))), [['a1', 33.2], ['a3', 23.2], ['a2', 36.8], ['a5', 5.2]]);
});

test('a shape over two walls cuts the Areas of three rooms, and those a Zone has on its Part', async () => {
  for (const zones of [[], HALF]) {
    const o = await scene([slab, wall(3), wall(6)], zones);
    for (const x of [1, 4.5]) o.click(x, 2, SPLIT);
    o.click(8, 2, BY);   // with the Zone: on its Part
    const kg = { 'slab#a1': 30, 'slab#a2': 28, [zones.length ? 'slab~z1#a3' : 'slab#a3']: 38 };
    o.set(kg);
    const then = keeps(o, () => o.draw([3.1, 5], [rect(2, 3, 7, 5)], { split: false })), of = (id) => then.filter((x) => x[0].startsWith(id)).reduce((n, x) => [n[0] + x[1], n[1] + x[2]], [0, 0]).map((x) => Math.round(1000 * x) / 1000);
    assert.deepEqual(['a1', 'a2', 'a3', 'a4'].map(of), zones.length ? [[28, 28], [22.4, 22.4], [17.4, 34.8], [10, 10.8]] : [[28, 28], [22.4, 22.4], [36.4, 36.4], [10, 9.2]]);
  }
});

test('both rooms cut at one height and all pieces made full at once: two pieces of the face, the others gone, their kg along', async () => {
  const o = await cutAt(4);
  o.lines('a2', [[[5.8, 4], [10, 4]]]);
  assert.deepEqual(sizes(o.now()), [['a1', 34.8], ['a3', 23.2], ['a2', 24], ['a4', 16]]);
  assert.deepEqual(keeps(o, () => { assert.equal(o.full('a3', 'a4'), 'A3 not cut by elements any more; A4, a piece of it, removed.'); assert.deepEqual(o.lost(), []); }), [['a1', 34.8, 34.8], ['a3', 40, 39.2], ['a2', 24, 24]]);
  assert.deepEqual(keeps(o, () => { assert.equal(o.full('a1', 'a2', 'a3', 'a4'), 'A1 and A3 not cut by elements any more; A2 and A4, pieces of them, removed.'); assert.deepEqual(o.areas.list.length, 2); }), [['a1', 60, 58.8], ['a3', 40, 39.2]]);
});

test('another shape in the same drawing has all that is drawn too, where a piece of the full face is, and with one drawn a hair past a wall', async () => {
  const o = await scene([slab, wall(5.8)]);
  o.click(2, 5.5, BY);
  o.click(8, 5.5, BY);
  o.draw([5.9, 9], [rect(7, 3, 8, 5)]);
  o.lines('a1', [[[0, 4], [5.8, 4]]]);
  o.full('a4');
  assert.deepEqual(sizes(o.now()), [['a1', 34.8], ['a4', 40], ['a2', 23], ['a3', 1]]);
  assert.match(o.draw([5.9, 9], [rect(1, 1, 3, 3)]), /^Drew A5, Formwork: 4\.00 m²; A4 keeps 36\.00 m²\.$/);
  assert.deepEqual([sizes(o.now()), m2(o)], [[['a1', 34.8], ['a4', 36], ['a2', 23], ['a3', 1], ['a5', 4]], 98.8]);
  for (const past of [0.0006, 0.001, 0.002]) {
    const p = await scene([slab, wall(5.8)]);
    p.click(2, 5, BY);
    p.click(8, 5, BY);
    p.draw([5.9, 5], [rect(4, 4, 6 + past, 6)]);
    p.draw([5.9, 9], [rect(7, 7, 9, 9)]);
    assert.deepEqual(sizes(p.now()), [['a1', 54.4], ['a2', 36], ['a3', 4], ['a4', 4]], `${past} m past the wall`);
  }
});

// ---------- after it ----------
test('the lines and the shape moved after it: they take and give back m², the kg stay what they were', async () => {
  const o = await cutAt(4);
  o.full('a3');
  assert.deepEqual(keeps(o, () => assert.match(o.lines('a3', [[[0, 5], [10, 5]]]), /^Cut A3 again: now A3; A1 keeps 29\.00 m² and A2 20\.00 m²\./)).map((x) => x.slice(0, 2)), [['a1', 29], ['a3', 50], ['a2', 20]]);
  // (what the others have again of it comes with its share)
  const back = keeps(o, () => o.lines('a3', [[[0, 3], [10, 3]]]));
  assert.deepEqual([sizes(back), back.map((x) => Math.round(100 * x[2]) / 100)], [[['a1', 34.8], ['a3', 30], ['a2', 28]], [34.8, 35.28, 27.92]]);
  // all lines taken away: it is the full face, and the others go
  const all = await cutAt(6);
  all.full('a1');
  assert.deepEqual(keeps(all, () => assert.match(all.lines('a1', []), /^A1 is the whole face again; A3 and A2, pieces of it, removed\./)), [['a1', 100, 98]]);
  const p = await scene([slab, wall(5.8)]);
  p.click(2, 5, BY);
  p.click(8, 5, BY);
  p.set({ 'slab#a1': 58, 'slab#a2': 40 });
  p.draw([5.9, 5], [rect(4, 4, 7, 6)]);
  assert.deepEqual(sizes(keeps(p, () => p.lines('a3', [rect(1, 1, 4, 3)]))), [['a1', 52], ['a2', 40], ['a3', 6]]);
  // and lines drawn on an Area under the shape: its pieces, and their m² before Finish, are without it
  assert.deepEqual(keeps(p, () => p.lines('a1', [[[0, 5], [5.8, 5]]])), [['a1', 27.2, 27.2], ['a4', 27.2, 27.2], ['a2', 38, 38], ['a3', 6, 5.6]]);
  assert.equal(p.said, '2 pieces: 27.20 m² and 27.20 m². Each becomes an area of its own.');
});

test('the new Area taken off again: the others have their m² back, each once; one drawn over a room not marked yet', async () => {
  const o = await scene([slab, wall(5.8)]);
  o.click(2, 5, BY);
  o.draw([5.9, 5], [rect(4, 4, 7, 6)]);
  assert.equal(o.click(8, 8, BY), 'Marked A3, Formwork: 38.00 m² (full face 94.00 m²).');   // the room without the shape
  assert.deepEqual(sizes(o.now()), [['a1', 54.4], ['a2', 6], ['a3', 38]]);
  o.click(4.5, 5, BY);
  assert.deepEqual(sizes(o.now()), [['a1', 58], ['a3', 40]]);
  const p = await cutAt(4);
  p.full('a3');
  p.click(5, 1);
  assert.deepEqual(sizes(p.now()), [['a1', 34.8], ['a2', 40]]);
});

test('a piece made full, then “Cut by elements” again: each in its own room; the kg stay', async () => {
  const o = await cutAt(4);
  o.full('a3');
  // 16 of its 40 m² go back to the other room, and their share of the kg; however often, no kg wander off
  assert.deepEqual(keeps(o, () => o.by('a3')), [['a1', 34.8, 34.8], ['a3', 23.2, 23.52], ['a2', 40, 39.68]]);
  for (let k = 0; k < 6; k++) { o.by('a3'); o.full('a3'); }
  o.by('a3');
  assert.deepEqual(sizes(o.now()), [['a1', 34.8], ['a3', 23.2], ['a2', 40]]);
  near(o.kg(), 98, 'after all that');
  assert.ok(Math.abs(o.now()[2][2] - 40) < 1.5, `${o.now()[2][2]} kg in the other room`);
});

/** A scene saved and opened again; change(saved): what the file had, when it was saved before. */
async function again(o, solids, zones, change = (x) => x) {
  const paint = Object.fromEntries([...o.own._values].filter(([, m]) => m.has('Paint')).map(([k, m]) => [k.slice(3), m.get('Paint')]));
  return scene(solids, zones, { areas: change(JSON.parse(JSON.stringify(o.areas.save(null, zones.map((_, i) => `z${i + 1}`))))), paint });
}

test('Save file opened again: the same m² and kg, and who came over whom', async () => {
  const o = await cutAt(4), solids = [slab, wall(5.8)];
  o.full('a3');
  const p = await again(o, solids, []);
  assert.deepEqual([p.now(), p.lost()], [o.now(), []]);
  const kept = (x) => JSON.parse(JSON.stringify(x.areas.save()));
  assert.deepEqual(kept(p), kept(o));
  const s = await strip();
  s.set({ 'slab~#a1': 11.2, 'slab~z1#a2': 36 });
  s.whole('a1');
  assert.deepEqual((await again(s, [slab, wall(1.8), wall(4.8)], [zone(-1, 6, 4, 11)])).now(), [['a1', 28, 28], ['a2', 19.2, 19.2]]);
  // one that is gone is forgotten: a new one may get its number
  o.areas.remove(['a3']);
  assert.ok(!JSON.stringify(o.areas.save()).includes('a3'));
});

// ---------- a file saved before ----------
/** As it was saved then: without who came over whom. */
const before = (saved) => ({ ...saved, version: 1, areas: saved.areas.map(({ under, ...a }) => a) });

test('a file saved with m² that count twice: they count once, and all kg are there', async () => {
  const solids = [slab, wall(5.8)];
  // 1: a piece of the full face over the room behind the wall: 114.8 m²
  const o = await cutAt(4);
  o.full('a3');
  o.set({ 'slab#a3': 23.2, 'slab#a2': 40 });   // (nothing had been handed on)
  assert.deepEqual((await again(o, solids, [], before)).now(), [['a1', 34.8, 34.8], ['a3', 40, 23.2], ['a2', 24, 40]]);
  // 2: a shape beside the wall: 64 m²; and what was then a click beside it, all the rest of the face: 158
  const p = await scene(solids);
  p.click(2, 5, BY);
  p.draw([5.9, 5], [rect(4, 4, 7, 6)]);
  p.set({ 'slab#a1': 58, 'slab#a2': 1 });
  assert.deepEqual((await again(p, solids, [], before)).now(), [['a1', 54.4, 58], ['a2', 6, 1]]);
  const all = (saved) => { const s = before(saved), shape = s.areas[1]; return { ...s, areas: [...s.areas, { ...shape, id: 'a3', p: [9, -9, 2] }] }; };
  p.set({ 'slab#a3': 7 });
  const q = await again(p, solids, [], all);
  assert.deepEqual([q.now(), q.lost()], [[['a2', 6, 4.6], ['a3', 94, 61.4]], ['a1']], 'one with nothing left: its kg are with those that have its m²');
  // 4: a room marked twice: 30 m² twice
  const rooms = [slab, wall(3), wall(6)], r = await scene(rooms, HALF);
  r.click(1.5, 2, SPLIT);
  r.click(8, 2, BY);
  r.click(3.003, 2, SPLIT);
  r.set({ 'slab#a1': 10, 'slab~z1#a2': 3, 'slab~z1#a3': 4, 'slab~#a3': 1 });
  const s = await again(r, rooms, HALF, before);
  assert.deepEqual([s.now().map((x) => x[0]), m2(s), s.kg(), s.lost()], [['a1 z1', 'a1 -', 'a2'], 49, 18, ['a3']]);
  // opened, saved and opened again: nothing is handed on a second time
  assert.equal((await again(s, rooms, HALF)).kg(), 18);
});

// ---------- values ----------
test('a new shape takes the texts of the Area it has most of; Split at zones off sums what was typed on the pieces, and on again shares it', async () => {
  const o = await scene([slab, wall(5.8)]);
  o.click(2, 5, BY);
  o.click(8, 5, BY);
  o.own.define({ name: 'Status', kind: 'text' });
  o.set({ 'slab#a1': 'left', 'slab#a2': 'right' }, 'Status');
  o.draw([5.9, 5], [rect(5, 4, 8, 6)]);
  assert.deepEqual(o.now('Status').map((x) => x[2]), ['left', 'right', 'right']);
  const p = await scene([slab, wall(5.8)], HALF);
  p.click(2, 2, SPLIT);
  p.set({ 'slab#a1': 58, 'slab~z1#a1': 10 });
  assert.deepEqual(keeps(p, () => p.whole('a1')), [['a1', 58, 39]]);
  p.whole('a1');
  assert.deepEqual(keeps(p, () => p.split('a1')), [['a1 z1', 29, 10], ['a1 -', 29, 29]], 'what was typed on a piece is there again');
  p.set({ 'slab#a1': 60 });
  assert.deepEqual(keeps(p, () => p.split('a1')), [['a1 z1', 29, 30], ['a1 -', 29, 30]], 'but not when another number was typed since');
  // a piece taken off and put back moves no kg of the others
  const q = await scene([slab, across(4.2)], [zone(3, 7)]);
  q.click(5, 7, SPLIT);
  q.click(1, 1);
  q.set({ 'slab#a1': 56, 'slab~#a2': 50 });
  const was = q.now();
  assert.match(q.click(8, 7, SPLIT), /^Removed A1 in \(no zone\)/);
  assert.match(q.click(8, 7, SPLIT), /^Marked A1 in \(no zone\) again, Formwork; A2 keeps 13\.20 m²/);
  assert.deepEqual(q.now(), was);
});

// ---------- at random ----------
test('at random, spot by spot: lines, shapes, full faces, Split at zones on and off: no m² lost, none twice, no kg lost, Undo gives all back', async () => {
  let seed = 0, less = 0, steps = 0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, pick = (l) => l[Math.floor(rnd() * l.length)], r2 = (x) => Math.round(x * 100) / 100, at = () => r2(rnd() * 9.8 + 0.1) + 0.0037, spots = [];
  for (let x = 0.07131; x < 10; x += 0.43117) for (let z = 0.11173; z < 10; z += 0.51073) spots.push([x, z]);   // (on no line)
  /** Who is at each spot: the Areas' ids. */
  const who = (o) => spots.map(([x, z]) => o.items.all.filter((a) => isOnFace(a.face, to2(a.face.flat.plane, [x - a._c.x, 2 - a._c.y, z - a._c.z]))).map((a) => a.id));
  for (let i = 0; i < 250; i++) {
    seed = 1000 + i * 7919;
    const zones = pick([[], HALF, [zone(-1, 3.3), zone(3.3, 6.6)], [zone(-1, 7, 4, 11)], [zone(2, 8, 2, 8)]]), log = [];
    const o = await scene([slab, ...pick([[wall(5.8)], [wall(1.5), wall(8)], [wall(3), wall(6)], [wall(4), across(6)]])], zones), split = () => zones.length > 0 && rnd() < 0.6;
    for (let k = 0; k < 3; k++) o.click(at(), at(), { by: 'elements', split: split() });
    for (const a of o.items.all) if (rnd() < 0.7) o.own.set([a.key], 'Paint', 1 + Math.floor(rnd() * 50));
    const start = [o.now(), o.kept()];
    let done = 0;
    for (let k = 0; k < 5 && o.items.all.length; k++) {
      const was = who(o), kg = o.kg(), before = o.now(), list = o.areas.list, one = pick(o.items.marks), how = rnd(), mixed = o.items.marks.some((m) => m.pieces && o.own.get(`m1/slab#${m.id}`, 'Paint') != null && m.pieces.some((z) => o.own.get(`m1/slab~${z.zone}#${m.id}`, 'Paint') != null));
      let told, mine = [];
      if (how < 0.35) {
        if (o.items.marks.some((m) => m.shape)) continue;   // (one drawing)
        const x = at(), z = at(), foot = pick([[x, z], [5.9, z], [3.1, z], [1.6, z], [4.1, z]]);
        mine = o.items.all.filter((a) => who(o).length && isOnFace(a.face, to2(a.face.flat.plane, [foot[0] - a._c.x, 2 - a._c.y, foot[1] - a._c.z]))).flatMap((a) => o.items.together(a).map((y) => y.id));
        told = o.draw(foot, [rect(Math.max(0, r2(x - 2)), Math.max(0, r2(z - 1.5)), Math.min(10, r2(x + 1.5)), Math.min(10, r2(z + 2)))], { split: split() });
      } else if (how < 0.6) {
        if (one.shape) continue;
        mine = o.items.together(one).map((y) => y.id);
        const p = r2(0.5 + rnd() * 9);
        told = o.lines(one.id, [rnd() < 0.5 ? [[p, 0], [p, 10]] : [[0, p], [10, p]]]);
      } else if (how < 0.85) told = o.full(one.id);
      else told = rnd() < 0.6 ? o.whole(one.id) : o.split(one.id);
      if (o.areas.list === list) continue;
      done++;
      steps++;
      if (/ keeps? \d/.test(told)) less++;
      const now = who(o), what = `${i}: ${[...log, JSON.stringify(before), told, JSON.stringify(o.now())].join('\n')}`;
      log.push(told);
      assert.ok(now.every((x) => x.length < 2), `twice: ${what}`);
      assert.ok(was.every((x, q) => !x.length || now[q].length || mine.includes(x[0])), `gone: ${what}`);
      if (!mixed && !mine.some((id) => !o.areas.get(id)) && was.every((x, q) => !mine.includes(x[0]) || now[q].length)) near(o.kg(), kg, what);
    }
    while (done--) o.undo();
    const last = o.now();
    assert.deepEqual([last.map((x) => x[0]), o.kept()], [start[0].map((x) => x[0]), start[1]], `Undo: ${i}: ${log.join('\n')}`);
    assert.ok(last.every((x, q) => Math.abs(x[1] - start[0][q][1]) < 0.011), `Undo: ${i}`);
  }
  assert.ok(steps > 400 && less > 40, `${steps} steps, in ${less} of them others kept less`);
});
