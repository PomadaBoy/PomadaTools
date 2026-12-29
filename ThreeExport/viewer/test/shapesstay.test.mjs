// Shapes drawn on a face whose rest was clicked, in Node: the card itself (src/areapanel.js) with a stand-in for the page
// (areas-card.mjs), on a slab's top of 10 x 10 m. One more shape, or one moved, made bigger, smaller or taken away: every
// Area not changed stays, with its m² and its values; who takes m² gets their share of the kg; what was taken off stays
// off; the text before Finish and the note name what changed and nothing else; Undo gives all back. Hundreds at random too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOnFace } from '../src/facecut.js';
import { inRing, to2 } from '../src/sketch.js';
import { HALF, keeps, near, rect, scene, slab, wall, zone } from './areas-card.mjs';
import { box, prism } from './rooms-sample.mjs';

const ALL = { by: null }, ZONED = { by: null, split: true }, ONE = rect(1, 1, 3, 3), TWO = rect(6, 6, 7, 7);   // 4 and 1 m²
const sizes = (list) => list.map((x) => x.slice(0, 2));
/** keeps (areas-card.mjs), sorted, the Areas that came with the change called new. */
function then(o, change) {
  const had = new Set(o.items.marks.map((m) => m.id));
  return keeps(o, change).map(([name, ...x]) => [had.has(name.split(' ')[0]) ? name : name.replace(/^a\d+/, 'new'), ...x]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]));
}
/** A note without the numbers of the Areas from `first` on: those that are new. */
const said = (note, first) => note.replace(/A(\d+)/g, (a, n) => (Number(n) < first ? a : 'NEW'));
/** A shape of 4 m², A1, with 25 kg, and the rest of the face clicked, A2, 96 m² with as many kg (null: none). */
async function begun(kg = 96, solids = [slab], zones = [], how = ALL) {
  const o = await scene(solids, zones);
  o.draw([2, 2], [ONE], how);
  o.click(6, 6, how);
  o.set({ 'slab#a1': 25, ...(kg == null ? {} : { 'slab#a2': kg }) });
  return o;
}

test('one more shape after the rest of the face was clicked: A1 stays with 4 m² and 25 kg, A2 has 95 m², A3 is new with 1 m²; Undo', async () => {
  const o = await begun(null);
  assert.deepEqual(then(o, () => assert.equal(o.draw([6, 6], [TWO], ALL), 'Drew A3, Formwork: 1.00 m²; A2 keeps 95.00 m².')), [['a1', 4, 25], ['a2', 95, null], ['new', 1, null]]);
  assert.equal(o.said, '1 shape: 1.00 m². It becomes an area. A2 keeps 95.00 m².');
  // begun with a click on the shape there, or with Edit the shape on either
  assert.deepEqual(then(o, () => o.draw([2, 2], [TWO], ALL)), [['a1', 4, 25], ['a2', 95, null], ['new', 1, null]]);
  for (const id of ['a1', 'a2']) assert.deepEqual(then(o, () => assert.equal(said(o.lines(id, [ONE, TWO]), 3), 'Drew NEW, Formwork: 1.00 m²; A2 keeps 95.00 m².')), [['a1', 4, 25], ['a2', 95, null], ['new', 1, null]]);
  // the rest has a number too: the new shape gets the share of the m² it takes
  const p = await begun();
  assert.deepEqual(then(p, () => p.draw([6, 6], [TWO], ALL)), [['a1', 4, 25], ['a2', 95, 95], ['new', 1, 1]]);
});

test('Edit the shape on A1 and on A2: moved it keeps its kg, bigger and smaller the m² that change hands take their share along; taken away the rest has all of it', async () => {
  const o = await begun();
  for (const id of ['a1', 'a2']) {
    assert.deepEqual(then(o, () => assert.equal(o.lines(id, [rect(5, 5, 7, 7)]), 'Drew A1 again: 4.00 m².')), [['a1', 4, 25], ['a2', 96, 96]], 'moved');
    assert.equal(o.said, 'A1 again: 4.00 m².');
    assert.deepEqual(then(o, () => assert.equal(o.lines(id, [rect(1, 1, 4, 4)]), 'Drew A1 again: 9.00 m²; A2 keeps 91.00 m².')), [['a1', 9, 30], ['a2', 91, 91]], 'bigger');
    assert.equal(o.said, 'A1 again: 9.00 m². A2 keeps 91.00 m².');
    assert.deepEqual(then(o, () => assert.equal(o.lines(id, [rect(1, 1, 3, 2)]), 'Drew A1 again: 2.00 m²; A2 has 98.00 m² now.')), [['a1', 2, 12.5], ['a2', 98, 108.5]], 'smaller');
    assert.equal(o.said, 'A1 again: 2.00 m². A2 has 98.00 m².');
  }
  // so small that most of the rest was the shape's: the rest is A2 still
  const big = await scene([slab]);
  big.draw([2, 2], [rect(0, 0, 9, 9)], ALL);
  big.click(9.5, 5, ALL);
  big.set({ 'slab#a1': 81, 'slab#a2': 19 });
  assert.deepEqual(then(big, () => big.lines('a1', [ONE])), [['a1', 4, 4], ['a2', 96, 96]]);
  // two shapes, one taken away: its m² and its kg are the rest's
  o.draw([6, 6], [TWO], ALL);
  assert.deepEqual(o.now(), [['a1', 4, 25], ['a2', 95, 95], ['a3', 1, 1]]);
  assert.deepEqual(then(o, () => assert.equal(o.lines('a3', [TWO]), 'Removed A1, Formwork; A2 has 99.00 m² now.')), [['a2', 99, 120], ['a3', 1, 1]]);
  assert.equal(o.said, 'A1 is removed. A2 has 99.00 m².');
  assert.deepEqual(then(o, () => assert.equal(o.lines('a2', []), 'A2 is the whole face again: 100.00 m²; A1 and A3 removed.')), [['a2', 100, 121]], 'both taken away');
});

test('what was taken off stays off: a shape, and the rest', async () => {
  const o = await begun();
  assert.match(o.click(2, 2, ALL), /^Removed A1/);
  assert.deepEqual(then(o, () => assert.equal(o.draw([6, 6], [TWO], ALL), 'Drew A3, Formwork: 1.00 m²; A2 keeps 95.00 m².')), [['a2', 95, 95], ['new', 1, 1]]);
  assert.equal(o.said, '1 shape: 1.00 m². It becomes an area. A2 keeps 95.00 m². Grey: not marked, it stays so.');
  // clicked again it is an Area again, and stays one
  assert.match(o.click(2, 2, ALL), /^Marked A4, Formwork: 4\.00 m²/);
  assert.deepEqual(sizes(then(o, () => o.draw([6, 6], [TWO], ALL))), [['a2', 95], ['a4', 4], ['new', 1]]);
  const p = await begun();
  p.click(6, 6, ALL);
  assert.deepEqual(sizes(then(p, () => assert.equal(p.draw([6, 6], [TWO], ALL), 'Drew A3, Formwork: 1.00 m².'))), [['a1', 4], ['new', 1]]);
});

test('three shapes and more, the rest clicked off and on in between; the rest in two pieces, each clicked', async () => {
  const o = await scene([slab]);
  o.draw([2, 2], [ONE], ALL);
  o.click(6, 6, ALL);
  o.click(6, 6, ALL);
  o.click(8, 8, ALL);
  assert.deepEqual(sizes(o.now()), [['a1', 4], ['a3', 96]]);
  o.draw([6, 6], [TWO], ALL);
  o.click(2, 2, ALL);   // off, and on again
  o.click(2, 2, ALL);
  o.set({ 'slab#a5': 25, 'slab#a3': 95, 'slab#a4': 7 });
  assert.deepEqual(then(o, () => assert.equal(o.draw([9, 9], [rect(8, 1, 9, 3), rect(1, 8, 2, 9)], ALL), 'Drew A6 and A7, Formwork: 1.00 m², 2.00 m²; A3 keeps 92.00 m².')), [['a3', 92, 92], ['a4', 1, 7], ['a5', 4, 25], ['new', 1, 1], ['new', 2, 2]]);
  // a band across the face: what is on each side of it is an Area of its own
  const p = await scene([slab]);
  p.draw([5.5, 5], [rect(5, 0, 7, 10)], ALL);
  p.click(2, 5, ALL);
  p.click(8, 5, ALL);
  p.set({ 'slab#a1': 20, 'slab#a2': 50, 'slab#a3': 60 });
  assert.deepEqual(then(p, () => assert.equal(p.draw([2, 5], [rect(1, 1, 2, 2)], ALL), 'Drew A4, Formwork: 1.00 m²; A2 keeps 49.00 m².')), [['a1', 20, 20], ['a2', 49, 49], ['a3', 30, 60], ['new', 1, 1]]);
  // the band made a small shape: one rest, with the kg of both
  assert.deepEqual(then(p, () => assert.equal(p.lines('a1', [rect(5, 4, 7, 5)]), 'Drew A1 again: 2.00 m²; A3 removed; A2 has 98.00 m² now.')), [['a1', 2, 2], ['a2', 98, 128]]);
});

test('a new shape over A1 and A2, round A1, inside A1, over all of the face', async () => {
  const o = await begun();
  // 1 m² of A1 and 8 of A2: A1 is in two, with its 25 kg by m²
  assert.deepEqual(then(o, () => assert.equal(o.draw([6, 6], [rect(2, 2, 5, 5)], ALL), 'Drew A4, Formwork: 8.00 m²; A1 is now A1 and A3, 3.00 m² and 1.00 m²; A2 keeps 88.00 m².')), [['a1', 3, 18.75], ['a2', 88, 88], ['new', 1, 6.25], ['new', 8, 8]]);
  assert.equal(o.said, '1 shape: 8.00 m². It becomes an area. A1 becomes 2 areas: 3.00 m² and 1.00 m². A2 keeps 88.00 m².');
  assert.deepEqual(then(o, () => o.draw([6, 6], [rect(0, 0, 4, 4)], ALL)), [['a1', 4, 25], ['a2', 84, 84], ['new', 12, 12]]);
  assert.deepEqual(then(o, () => o.draw([2, 2], [rect(1.5, 1.5, 2.5, 2.5)], ALL)), [['a1', 3, 18.75], ['a2', 96, 96], ['new', 1, 6.25]]);
  // all of the rest: it goes on as that shape
  assert.deepEqual(then(o, () => o.draw([6, 6], [rect(0, 0, 10, 10)], ALL)), [['a1', 4, 25], ['a2', 96, 96]]);
  // a shape inside another, moved out of it
  const p = await scene([slab]);
  p.draw([2, 2], [ONE, rect(1.5, 1.5, 2.5, 2.5)], ALL);
  p.click(6, 6, ALL);
  assert.deepEqual(sizes(p.now()).sort(), [['a1', 1], ['a2', 3], ['a3', 96]]);
  assert.deepEqual(sizes(then(p, () => p.lines('a3', [ONE, rect(6, 6, 7, 7)]))), [['a1', 1], ['a2', 4], ['a3', 95]]);
});

test('a shape another one has cut in two, moved: the kg of both its pieces go along; one far from it, taken away in the same drawing, takes its own with it', async () => {
  const o = await scene([slab]), CROSS = rect(1.5, 0, 6, 5), far = rect(8, 8, 9, 9);
  o.draw([2, 2], [ONE, CROSS], ALL);   // 3 m² where they cross, 1 and 19.5 beside it
  assert.deepEqual(sizes(o.now()), [['a1', 1], ['a2', 3], ['a3', 19.5]]);
  o.set({ 'slab#a1': 10, 'slab#a2': 30, 'slab#a3': 195 });
  assert.deepEqual(keeps(o, () => assert.equal(o.lines('a2', [rect(7, 1, 9, 3), CROSS]), 'Drew A2 again: 4.00 m²; A1 removed; A3 has 22.50 m² now.')), [['a2', 4, 40], ['a3', 22.5, 195]]);
  const p = await scene([slab]);
  p.draw([2, 2], [ONE, far], ALL);
  p.set({ 'slab#a1': 10, 'slab#a2': 25 });   // a1: the small one
  assert.equal(p.lines('a2', [rect(5, 1, 7, 3)]), 'Drew A2 again: 4.00 m²; A1 removed.');
  assert.deepEqual(p.now(), [['a2', 4, 25]]);
});

test('a shape taken away in its drawing where the rest was marked on a zone\'s part: that has the m² and the kg', async () => {
  const o = await scene([slab], [zone(2, 8, 2, 8)]);
  o.draw([9, 9], [rect(8.5, 1, 9.5, 2), rect(1, 8.5, 2, 9.5)], ALL);
  o.click(5, 0.5, ALL);   // on the Part outside the zone
  assert.deepEqual(sizes(o.now()), [['a1', 1], ['a2', 1], ['a3', 62]]);
  o.set({ 'slab#a1': 7, 'slab#a2': 5, 'slab~#a3': 62 });
  assert.deepEqual(keeps(o, () => assert.match(o.lines('a1', [rect(8.5, 1, 9.5, 2)]), /^Removed A\d, Formwork; A3 has 63\.00 m² now\.$/)).map((x) => x[1]).sort(), [1, 63]);
});

test('texts: a new shape has those of the Area it has most of, all others theirs', async () => {
  const o = await begun();
  o.own.define({ name: 'Status', kind: 'text' });
  o.set({ 'slab#a1': 'first', 'slab#a2': 'rest' }, 'Status');
  o.draw([6, 6], [TWO], ALL);
  assert.deepEqual(o.now('Status').map((x) => [x[0], x[2]]), [['a1', 'first'], ['a2', 'rest'], ['a3', 'rest']]);
  o.undo();
  o.click(6, 6, ALL);
  o.draw([6, 6], [TWO], ALL);
  assert.deepEqual(o.now('Status').map((x) => [x[0], x[2]]), [['a1', 'first'], ['a4', null]], 'none where nothing was marked');
});

/** The slab with an opening of 1 x 1 m at [8, 8]. */
const holed = () => {
  const g = prism([[0, -10], [10, -10], [10, 0], [0, 0]], [[[8, -8], [9, -8], [9, -9], [8, -9]]], 0, 2), lay = (v) => { const o = new Float32Array(v.length); for (let i = 0; i < v.length; i += 3) { o[i] = v[i]; o[i + 1] = v[i + 2]; o[i + 2] = -v[i + 1]; } return o; };
  return { ...slab, solid: { positions: lay(g.positions), normals: lay(g.normals), indices: g.indices } };
};

test('a face with an opening, and a wall against it (Cut by elements)', async () => {
  const o = await begun(95, [holed()]);
  assert.deepEqual(sizes(o.now()), [['a1', 4], ['a2', 95]]);
  assert.deepEqual(then(o, () => o.draw([6, 6], [rect(7, 7, 10, 10)], ALL)), [['a1', 4, 25], ['a2', 87, 87], ['new', 8, 8]]);
  o.areas.editType('t1', { min: 2 });   // the opening is not deducted: it goes with the shape round it
  o.update();
  assert.deepEqual(sizes(then(o, () => o.draw([6, 6], [rect(7, 7, 10, 10)], ALL))), [['a1', 4], ['a2', 87], ['new', 9]]);
  const BY = { by: 'elements' }, p = await scene([slab, wall(5.8)]);
  p.draw([2, 2], [ONE], BY);
  p.click(4, 6, BY);
  p.click(8, 6, BY);
  p.set({ 'slab#a1': 25, 'slab#a2': 54, 'slab#a3': 40 });
  assert.deepEqual(sizes(p.now()), [['a1', 4], ['a2', 54], ['a3', 40]]);
  assert.deepEqual(then(p, () => assert.equal(p.draw([4, 6], [rect(4, 6, 5, 7)], BY), 'Drew A4, Formwork: 1.00 m²; A2 keeps 53.00 m².')), [['a1', 4, 25], ['a2', 53, 53], ['a3', 40, 40], ['new', 1, 1]]);
  for (const id of ['a1', 'a2']) assert.deepEqual(then(p, () => p.lines(id, [rect(3, 4, 5, 6)])), [['a1', 4, 25], ['a2', 54, 54], ['a3', 40, 40]]);
});

test('split at the zones: each piece has its own; a piece taken off stays off, and a new shape has all that is drawn', async () => {
  const o = await begun(96, [slab], HALF, ZONED);
  assert.deepEqual(sizes(o.now()), [['a1 z1', 4], ['a2 z1', 46], ['a2 -', 50]]);
  assert.deepEqual(then(o, () => o.draw([6, 6], [rect(6, 4, 7, 6)], ZONED)), [['a1 z1', 4, 25], ['a2 -', 49, 49], ['a2 z1', 45, 45], ['new -', 1, 1], ['new z1', 1, 1]]);
  // numbers typed on the pieces: those of the piece the shape is in
  o.set({ 'slab#a2': null, 'slab~z1#a2': 46, 'slab~#a2': 100 });
  assert.deepEqual(then(o, () => o.draw([6, 6], [rect(6, 6, 7, 7)], ZONED)), [['a1 z1', 4, 25], ['a2 -', 49, 98], ['a2 z1', 46, 46], ['new -', 1, 2]]);
  // a number typed on the piece of a shape goes along when the shape is moved to another zone
  o.set({ 'slab#a1': null, 'slab~z1#a1': 25 });
  assert.deepEqual(then(o, () => o.lines('a1', [rect(1, 6, 3, 8)])).filter((x) => x[0].startsWith('a1')), [['a1 -', 4, 25]]);
  // A1 across the border, its piece in the zone taken off: A3, new, has both of its own
  const p = await scene([slab], HALF);
  p.draw([2, 5], [rect(1, 4, 3, 6)], ZONED);
  assert.match(p.click(2, 4.5, ZONED), /^Removed A1 in Zone 1/);
  p.click(8, 8, ZONED);
  assert.deepEqual(sizes(p.now()), [['a1 -', 2], ['a2 z1', 48], ['a2 -', 48]]);
  assert.deepEqual(sizes(then(p, () => p.draw([8, 8], [rect(6, 4, 7, 6)], ZONED))), [['a1 -', 2], ['a2 -', 47], ['a2 z1', 47], ['new -', 1], ['new z1', 1]]);
});

test('the rest with its piece in a zone taken off, in two by a new shape: what it still has stays that Area; a shape moved to where its piece was taken off is marked there', async () => {
  const o = await begun(96, [slab], HALF, ZONED);
  assert.match(o.click(8, 8, ZONED), /^Removed A2 in \(no zone\)/);
  o.set({ 'slab#a2': null, 'slab~z1#a2': 46 });
  assert.deepEqual(sizes(o.now()), [['a1 z1', 4], ['a2 z1', 46]]);
  // across the face: 32 m² above it, and 40 below it, where it is taken off
  assert.deepEqual(then(o, () => assert.equal(o.draw([5, 2], [rect(0, 4, 10, 6)], ZONED), 'Drew A3, Formwork: 20.00 m², by zone: Zone 1 10.00 m², (no zone) 10.00 m²; A2 keeps 36.00 m².')), [['a1 z1', 4, 25], ['a2 z1', 36, 36], ['new -', 10, null], ['new z1', 10, 10]]);
  assert.deepEqual([o.said, o.lost()], ['1 shape: 20.00 m². It becomes an area. A2 changes.', []]);
  const p = await scene([slab], HALF);
  p.draw([2, 5], [rect(1, 4, 3, 6)], ZONED);
  p.click(2, 4.5, ZONED);
  p.set({ 'slab#a1': 8 });
  // a new shape over the part that is taken off (0.5 m² of it: that stays off): what the Area still has is not changed, so it is not named
  assert.deepEqual(then(p, () => assert.equal(p.draw([8, 8], [rect(2, 3, 5, 4.5)], ZONED), 'Drew A2, Formwork: 4.00 m².')), [['a1 -', 2, 8], ['new z1', 4, null]]);
  assert.deepEqual(keeps(p, () => { assert.equal(p.lines('a1', [rect(5, 1, 7, 3)]), 'Drew A1 again: 4.00 m².'); assert.deepEqual(p.lost(), []); }), [['a1 z1', 4, 8]]);
});

test('Save file opened again: the same Areas, and one more shape after it; Undo one after the other', async () => {
  const o = await begun(), saved = JSON.parse(JSON.stringify(o.areas.save()));
  const p = await scene([slab], [], { areas: saved, paint: { 'slab#a1': 25, 'slab#a2': 96 } });
  assert.deepEqual(p.now(), o.now());
  assert.deepEqual(then(p, () => p.draw([6, 6], [TWO], ALL)), [['a1', 4, 25], ['a2', 95, 95], ['new', 1, 1]]);
  const was = [];
  for (const change of [() => o.draw([6, 6], [TWO], ALL), () => o.lines('a2', [rect(1, 1, 4, 4), TWO]), () => o.click(2, 2, ALL), () => o.click(2, 2, ALL), () => o.draw([9, 9], [rect(8, 8, 9, 9)], ALL)]) { was.push([o.now(), o.kept()]); change(); }
  while (was.length) { o.undo(); assert.deepEqual([o.now(), o.kept()], was.pop()); }
});

test('an Area on each side of a shape, marked on a zone\'s part: the shape moved, made short or taken off, the two are one piece: one Area with the numbers of both', async () => {
  const o = await scene([slab], HALF);
  o.draw([5, 2], [rect(4, 0, 6, 5), rect(1, 8, 2, 9)], ALL);   // a1: the small one, a2: 10 m² across the Part
  o.click(1, 1, ALL);
  o.click(9, 1, ALL);
  assert.deepEqual(sizes(o.now()), [['a1', 1], ['a2', 10], ['a3', 20], ['a4', 20]]);
  o.set({ 'slab#a1': 1, 'slab#a2': 10, 'slab~z1#a3': 21, 'slab~z1#a4': 20 });
  const all = (change, note) => { const x = then(o, () => { assert.match(change(), note); assert.deepEqual(o.lost(), []); }); return sizes(x); };
  assert.deepEqual(all(() => o.lines('a2', [rect(4, 6, 6, 9), rect(1, 8, 2, 9)]), /^Drew A2 again: 6\.00 m²; A[34] is part of A[34] now; A[34] has 50\.00 m² now\.$/).map((x) => x[1]), [1, 6, 50]);
  assert.deepEqual(all(() => o.lines('a2', [rect(4, 0, 6, 3), rect(1, 8, 2, 9)]), /^Drew A2 again: 6\.00 m²; A[34] is part of A[34] now; A[34] has 44\.00 m² now\.$/).map((x) => x[1]), [1, 6, 44], 'the shape itself stays');
  assert.deepEqual(all(() => o.lines('a2', [rect(1, 8, 2, 9)]), /^Removed A2, Formwork; A[34] is part of A[34] now; A[34] has 50\.00 m² now\.$/).map((x) => x[1]), [1, 50]);
  // taken off with a click it goes with its kg, as every Area does; the two others keep theirs
  assert.match(o.click(5, 2, ALL), /^Removed A2, Formwork; A[34] is part of A[34] now\.$/);
  assert.deepEqual([o.now().map((x) => x.slice(1)), o.lost()], [[[1, 1], [50, 41]], []]);
});

test('Areas on a zone\'s part, a shape across it: a new one over the point one is found by leaves each what it has beside it; the shape moved into one leaves it both sides', async () => {
  const o = await scene([slab], [zone(-1, 3.3), zone(3.3, 6.6)]), band = rect(0, 1.28, 10, 3.47);
  o.draw([1, 2], [band], ALL);
  o.click(8.26, 7.26, ALL);   // in no zone: 3.4 m wide
  o.lines('a2', [rect(7.63, 3.49, 10, 7.5)]);
  const m2s = (list) => list.map((x) => x[1]).sort((x, y) => x - y);
  assert.deepEqual(m2s(o.now()), [9.5, 12.7, 21.9]);
  assert.deepEqual(m2s(then(o, () => o.draw([1, 2], [rect(7.62, 6.15, 10, 10)], ALL))), [6.3, 6.73, 9.16, 21.9]);
  const p = await scene([slab], [zone(-1, 3.3), zone(3.3, 6.6)]);
  p.draw([1, 5], [rect(0, 4, 10, 6)], ALL);
  p.click(5, 8, ALL);
  p.set({ 'slab#a1': 20, 'slab~z2#a2': 13.2 });
  assert.deepEqual(sizes(p.now()), [['a1', 20], ['a2', 13.2]]);
  const has = (o, x, z) => o.items.all.some((a) => a.id === 'a2' && isOnFace(a.face, to2(a.face.flat.plane, [x - a._c.x, 2 - a._c.y, z - a._c.z])));
  keeps(p, () => { p.lines('a1', [rect(0, 7, 10, 9)]); assert.deepEqual([has(p, 5, 6.5), has(p, 5, 8), has(p, 5, 9.5)], [true, false, true]); });
});

test('the m² that change hands take their share along also to an Area on a zone\'s part; the note says first what was drawn, then what went', async () => {
  const o = await scene([slab], HALF);
  o.draw([2, 2], [ONE], ALL);
  o.click(8, 1, ALL);
  o.set({ 'slab#a1': 25, 'slab~z1#a2': 46 });
  assert.deepEqual(keeps(o, () => assert.equal(o.lines('a1', [rect(1, 1, 3, 2)]), 'Drew A1 again: 2.00 m²; A2 has 48.00 m² now.')), [['a1', 2, 12.5], ['a2', 48, 58.5]]);
  assert.deepEqual(keeps(o, () => assert.equal(o.lines('a1', [rect(0, 0, 10, 5)]), 'Drew A1 again: 50.00 m²; A2, a piece of it, removed.')), [['a1', 50, 71]]);
});

test('numbers on all of an Area split at the zones stay there: beside a shape with one on its piece they do not become numbers of the pieces', async () => {
  const o = await scene([slab], HALF);
  o.draw([5, 5], [rect(4, 4, 6, 6)], ZONED);
  o.click(1, 1, ZONED);
  o.set({ 'slab#a1': 10, 'slab~z1#a1': 4, 'slab#a2': 96 });
  o.draw([1, 1], [ONE], ZONED);
  assert.deepEqual(['slab#a1', 'slab~z1#a1', 'slab#a2', 'slab~z1#a2', 'slab#a3'].map((k) => o.own.get(`m1/${k}`, 'Paint')), [10, 4, 92, null, 4]);
  await o.divide([]);
  near(o.kg(), 106, 'without the zones');
});

test('a shape moved into another goes on as itself, a small one and one that is most of the other', async () => {
  const o = await scene([slab]);
  o.draw([2, 2], [rect(0, 0, 4, 4), rect(6, 6, 8, 8)], ALL);
  o.set({ 'slab#a1': 40, 'slab#a2': 16 });   // a1: the small one, 4 m²
  assert.deepEqual(keeps(o, () => assert.equal(o.lines('a1', [rect(0, 0, 4, 4), rect(1, 1, 3, 3)]), 'Drew A1 again: 4.00 m²; A2 keeps 12.00 m².')), [['a1', 4, 44], ['a2', 12, 12]]);
  const p = await scene([slab]);
  p.draw([2, 2], [rect(0, 0, 4, 4), rect(6, 5, 9, 9)], ALL);
  p.set({ 'slab#a1': 12, 'slab#a2': 16 });
  assert.deepEqual(keeps(p, () => p.lines('a1', [rect(0, 0, 4, 4), rect(0, 0, 3, 4)])).sort(), [['a1', 12, 24], ['a2', 4, 4]]);
});

test('Edit the shape on the rest that is the full face now, beside a shape cut by elements: that one is not grey, and goes on where it is moved', async () => {
  const BY = { by: 'elements' }, o = await scene([slab, wall(5.8)]);
  o.draw([2, 2], [ONE], BY);
  o.click(4, 6, BY);
  o.set({ 'slab#a1': 25, 'slab#a2': 54 });
  o.full('a2');
  assert.deepEqual(sizes(o.now()), [['a1', 4], ['a2', 96]]);
  assert.deepEqual(then(o, () => o.lines('a2', [ONE, TWO])).map((x) => x.slice(0, 2)), [['a1', 4], ['a2', 95], ['new', 1]]);
  assert.equal(o.said, '1 shape: 1.00 m². It becomes an area. A2 keeps 95.00 m².');
  assert.deepEqual(keeps(o, () => assert.equal(o.lines('a2', [rect(2, 5, 4, 7)]), 'Drew A1 again: 4.00 m².')), [['a1', 4, 25], ['a2', 96, 54]]);
});

test('Cut with lines and Edit the lines after a piece was taken off and clicked again: all stay, the kg by m²', async () => {
  const o = await scene([slab]);
  o.click(2, 2, ALL);
  o.set({ 'slab#a1': 100 });
  o.lines('a1', [[[4, 0], [4, 10]]]);
  assert.deepEqual(o.now(), [['a1', 60, 60], ['a2', 40, 40]]);
  o.click(2, 2, ALL);
  assert.match(o.click(2, 2, ALL), /^Marked A3, Formwork: 40\.00 m²/);
  o.set({ 'slab#a3': 40 });
  for (const id of ['a1', 'a3']) assert.deepEqual(then(o, () => o.lines(id, [[[4, 0], [4, 10]], [[0, 5], [4, 5]]])), [['a1', 60, 60], ['a3', 20, 20], ['new', 20, 20]]);
  assert.deepEqual(then(o, () => o.lines('a3', [[[5, 0], [5, 10]]])), [['a1', 50, 50], ['a3', 50, 50]]);
});

// ---------- at random ----------
test('a shape drawn from the rest across the wall that cuts another: the piece it takes out of that keeps its m² and its share of the kg, wherever its middle is; Undo, saved', async () => {
  const tee = { ...wall(0), name: 'wall t', solid: box(2, 2, 4.4, 8, 2.3, 4.6) }, m2 = (o, id) => o.now().filter((x) => id === undefined || x[0] === id).reduce((n, x) => n + x[1], 0);
  const cases = [   // what stands on the slab, the shape cut by it, the one drawn over it; its m², those of its new piece, and all it had
    ['its middle in the wall', wall(5.8), rect(1, 4.5, 8, 8.3), rect(5.1, 6.8, 6.7, 9.3), 17.19, 1.05, 18.24], ['its middle past the wall', wall(5.8), rect(1, 4.5, 8, 8.3), rect(5.1, 6.8, 7.7, 9.3), 17.19, 1.05, 18.24],
    ['only past the wall', wall(5.8), rect(1, 4.5, 8, 8.3), rect(6.2, 6.8, 7, 9.3), 18.24, 0, 18.24], ['right across it', wall(5.8), rect(1, 4.5, 8, 8.3), rect(0.5, 6, 6.6, 7), 13.44, 4.8, 18.24],
    ['round both sides of a short wall', tee, rect(4.3, 1.1, 7, 6.8), rect(5.8, 1, 7.9, 3.1), 12.45, 2.4, 14.85], ['the piece on both sides of it', tee, rect(4.3, 1.1, 7, 6.8), rect(5, 3, 9, 6), 9.25, 5.6, 14.85],
  ];
  for (const [what, on, first, over, keeps, piece, all] of cases) {
    const o = await scene([slab, on]), [x, z] = [first[0][0] + 0.2, first[0][1] + 0.2];
    o.draw([x, z], [first], ALL); o.click(0.3, 0.3, ALL); o.by('a1'); o.set({ 'slab#a1': 20 });
    near(m2(o, 'a1'), all, what);
    const was = o.now(), kept = o.kept(), sum = m2(o);
    o.draw([0.3, 0.3], [over], ALL);
    const its = o.areas.list.filter((a) => a.by).map((a) => a.id);
    assert.equal(its.length, piece ? 2 : 1, what);
    near(m2(o, 'a1'), keeps, what); if (piece) near(m2(o, its[1]), piece, what);
    near(o.kg(), 20, `${what}: kg`); near(m2(o), sum, `${what}: all of them`);
    for (const id of its) near(o.now().find((y) => y[0] === id)[2], (20 * m2(o, id)) / all, `${what}: the share of ${id}`);
    assert.deepEqual(o.lost(), [], what);
    const again = await scene([slab, on], [], o.saved());
    assert.deepEqual([again.now(), again.lost()], [o.now(), []], `${what}: opened again`);
    o.undo();
    assert.deepEqual([o.now(), o.kept()], [was, kept], `${what}: Undo`);
  }
});

test('at random, spot by spot: draw, click the rest, draw again, edit, take off, click again, Undo: no m² lost, none twice, no kg lost, no Area gone that was not touched', async () => {
  let seed = 0, steps = 0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, pick = (l) => l[Math.floor(rnd() * l.length)], r2 = (x) => Math.round(x * 100) / 100, spots = [];
  for (let x = 0.07131; x < 10; x += 0.43117) for (let z = 0.11173; z < 10; z += 0.51073) spots.push([x, z]);   // (on no line)
  const across = { name: 'across', category: 'Walls', solid: box(0, 2, 4.2, 10, 2.3, 4.4) };
  for (let i = 0; i < 160; i++) {
    seed = 1000 + i * 7919;
    const zones = pick([[], HALF, [zone(-1, 3.3), zone(3.3, 6.6)], [zone(2, 8, 2, 8)]]), walls = pick([[], [], [wall(5.8)], [across]]), log = [], how = { by: walls.length ? 'elements' : null, split: zones.length > 0 };
    const o = await scene([slab, ...walls], zones), who = () => spots.map(([x, z]) => o.items.all.filter((a) => isOnFace(a.face, to2(a.face.flat.plane, [x - a._c.x, 2 - a._c.y, z - a._c.z]))).map((a) => a.id));
    const some = () => { const x = r2(rnd() * 8.5), z = r2(rnd() * 8.5); return [x, z, Math.min(10, r2(x + 0.7 + rnd() * 4)), Math.min(10, r2(z + 0.7 + rnd() * 4))]; }, inR = (r, [x, z]) => !!r && x > r[0] && x < r[2] && z > r[1] && z < r[3];
    o.draw(pick(spots), [rect(...some())], how);
    const free = who();
    o.click(...pick(spots.filter((_, q) => !free[q].length)), how);
    for (const a of o.items.all) if (rnd() < 0.8) o.own.set([a.key], 'Paint', 1 + Math.floor(rnd() * 50));
    const start = [o.now(), o.kept()];
    let done = 0, off = null;
    for (let k = 0; k < 5; k++) {
      const was = who(), kg = o.kg(), before = o.now(), list = o.areas.list, ids = o.items.marks.map((m) => m.id), faces = o.items.all.map(({ id, face, _c: c }) => ({ id, has: (x, z) => isOnFace(face, to2(face.flat.plane, [x - c.x, 2 - c.y, z - c.z])) })), what = rnd(), shapes = o.areas.list.filter((a) => a.shape);
      let told, ring = null, old = null;
      if (what < 0.45 || !shapes.length) { ring = some(); told = o.draw(pick(spots), [rect(...ring)], how); }
      else if (what < 0.75) {
        const a = pick(shapes), now = a.cut.map((l) => l.points.map(([x, y]) => [x, -y])), j = Math.floor(rnd() * now.length), xs = now[j].map((p) => p[0]), zs = now[j].map((p) => p[1]);
        if (!o.items.mark(a.id)?.items.length) continue;
        old = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)].map(r2);
        ring = rnd() < 0.5 ? some() : [old[0], old[1], r2(old[0] + (old[2] - old[0]) * 0.6), old[3]];
        told = o.lines(a.id, now.map((r, n) => (n === j ? rect(...ring) : r)));
      } else if (what < 0.9 || !off) { off = pick(spots); told = o.click(...off, how); } else told = o.click(...off, how);
      if (o.areas.list === list) continue;
      done++;
      steps++;
      const now = who(), text = `${i}: ${[...log, JSON.stringify(before), `${told}  ${JSON.stringify([old, ring])}`, JSON.stringify(o.now())].join('\n')}`;
      log.push(told);
      assert.ok(now.every((x) => x.length < 2), `twice: ${text}`);
      if (!ring) continue;
      const out = (q) => !inR(ring, spots[q]) && !inR(old, spots[q]), names = told.match(/A\d+/g) ?? [], touched = new Set();
      for (const r of [ring, old]) if (r) for (let n = 0; n < 1600; n++) { const x = r[0] + ((r[2] - r[0]) * ((n % 40) + 0.5)) / 40, z = r[1] + ((r[3] - r[1]) * (Math.floor(n / 40) + 0.5)) / 40; for (const f of faces) if (!touched.has(f.id) && f.has(x, z)) touched.add(f.id); }
      const grey = (q) => !was[q].length && list.some((a) => a.shape && a.cut.some((l) => inRing([spots[q][0], -spots[q][1]], l.points)));
      assert.ok(was.every((x, q) => !!x.length === !!now[q].length || !out(q)), `gone, or marked though it was not: ${text}`);
      assert.ok(was.every((x, q) => !x.length || now[q].length || !inR(ring, spots[q])), `gone in the shape: ${text}`);
      if (!old && !walls.length) assert.ok(was.every((x, q) => !grey(q) || !now[q].length), `taken off, and marked again: ${text}`);
      // (two pieces of one shape are one again when the line between them goes)
      const isOne = (id) => old && !o.areas.get(id) && was.every((x, q) => !x.includes(id) || now[q].length);
      for (const id of ids) if (!touched.has(id) && !isOne(id)) assert.ok(was.every((x, q) => (old && !x.includes(id) ? !out(q) || !now[q].includes(id) || x.some((y) => !o.areas.get(y)) : x.includes(id) === now[q].includes(id))), `${id} not touched, and changed: ${text}`);
      for (const id of ids) if (!o.areas.get(id)) assert.ok(names.includes(id.toUpperCase()) || / areas/.test(told), `${id} gone, not named: ${text}`);
      if (!ids.some((id) => !o.areas.get(id)) || was.every((x, q) => !x.length || now[q].length)) near(o.kg(), kg, text);
    }
    while (done--) o.undo();
    assert.deepEqual([sizes(o.now()), o.kept()], [sizes(start[0]), start[1]], `Undo: ${i}: ${log.join('\n')}`);
  }
  assert.ok(steps > 400, `${steps} steps`);
});
