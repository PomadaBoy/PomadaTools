// A full face in place of its parts, in Node: the card itself (src/areapanel.js) with a stand-in for the page (areas-card.mjs), on a slab's
// top of 10 x 10 m with walls across it. It takes only the m² it marks itself: what others have beside that stays, with
// its values; what the Areas show adds up to the same before and after, and Undo gives all of it back: the cases that
// went wrong once, and some hundred made up at random.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Areas } from '../src/areas.js';
import { isOnFace } from '../src/facecut.js';
import { to2 } from '../src/sketch.js';
import { BY, HALF, SPLIT, keeps, near, scene, slab, wall, zone } from './areas-card.mjs';
import { box, prism } from './rooms-sample.mjs';

test('60 and 40 kg on two parts: 100 on the full face, in the details and with a click', async () => {
  const o = await scene([slab, wall(3), wall(6)]);
  o.click(1, 5, BY);
  o.click(8, 5, BY);
  o.set({ 'slab#a1': 60, 'slab#a2': 40 });
  assert.deepEqual(keeps(o, () => assert.equal(o.full('a1'), 'A1 is the full face; A2, a piece of it, removed.')), [['a1', 100, 100]]);
  assert.deepEqual(keeps(o, () => assert.match(o.click(4.5, 5), /^Marked A3, Formwork, instead of A1 and A2/)), [['a3', 100, 100]]);
});

test('an Area on a Part that the full face leaves nothing of: its number goes along, it stays in the list; back with Undo', async () => {
  const o = await scene([slab, wall(5.8)], HALF);
  o.click(2, 2, SPLIT);
  o.click(8, 2, BY);
  o.set({ 'slab~z1#a1': 3.8, 'slab~z1#a2': 15.94 });
  assert.deepEqual(keeps(o, () => { assert.equal(o.full('a1'), 'A1 is the full face.'); assert.deepEqual(o.lost(), ['a2']); }), [['a1 z1', 50, 19.74], ['a1 -', 50, null]]);
});

test('one that keeps its place stays with its number: where a zone was taken off, or an Area before divides the face', async () => {
  const o = await scene([slab, wall(5.8)], HALF);
  o.click(8, 2, SPLIT);
  o.click(8, 8);   // off again in no zone
  o.click(2, 8, BY);
  o.set({ 'slab~z1#a1': 30, 'slab~#a2': 20 });
  assert.deepEqual(keeps(o, () => o.full('a1')), [['a1 z1', 50, 30], ['a2', 29, 20]]);
  const b = await scene([slab, wall(1.5), wall(8)], [zone(-1, 3.3), zone(3.3, 6.6)]);
  b.click(5, 5);
  b.click(2.5, 5, SPLIT);
  b.click(7, 5, BY);
  b.set({ 'slab~z2#a1': 10, 'slab#a2': 60, 'slab~#a3': 40 });
  assert.deepEqual(keeps(b, () => b.full('a2')), [['a1', 33, 10], ['a2 z1', 33, 60], ['a3', 14, 40]]);
});

test('a split Area loses a piece: the number typed on it goes along, what the others show stays', async () => {
  for (const [values, want] of [
    [{ 'slab~z1#a1': 10, 'slab#a2': 60, 'slab~z1#a2': 7.81 }, [17.81, 30]],
    [{ 'slab~z1#a1': 10, 'slab#a2': 60, 'slab~#a2': 45 }, [40, 45]],
    [{ 'slab~z1#a1': 10, 'slab#a2': 60 }, [40, 30]],   // (by m²: each zone has the kg it had)
  ]) {
    const o = await scene([slab, wall(5.8)], HALF);
    o.click(8, 2, BY);
    o.click(2, 2, SPLIT);
    o.set(values);
    assert.deepEqual(keeps(o, () => assert.equal(o.full('a1'), 'A1 is the full face; A2 keeps its piece in (no zone).')).map((x) => x[2]), want);
  }
});

test('three selected at once, one of them on a Part: each number once, and all back with Undo', async () => {
  const o = await scene([slab, wall(3), wall(6)], HALF);
  o.click(8, 8, BY);
  o.click(1.5, 2, SPLIT);
  o.click(4.5, 2, SPLIT);
  o.set({ 'slab~#a1': 5, 'slab~z1#a2': 10, 'slab~#a2': 20, 'slab~z1#a3': 30, 'slab~#a3': 40 });
  keeps(o, () => o.full('a1', 'a2', 'a3'));
});

test('a column flush with the slab’s top, whose Area is under the full face then: its number goes along', async () => {
  const o = await scene([slab, wall(5.8), { name: 'column', category: 'Structural Columns', solid: box(8, -3, 4, 9, 2, 5) }]);
  o.click(2, 2, BY);
  o.click(8.5, 4.5, { ...BY, on: 'column' });
  o.set({ 'slab#a1': 60, 'column#a2': 5 });
  assert.deepEqual(keeps(o, () => o.full('a1')), [['a1', 100, 65]]);
});

test('Cut by elements and back without taking anything in: a number in a zone it did not reach is there again', async () => {
  const o = await scene([slab, wall(5.8)], [zone(6, 11)]);
  o.click(2, 2, { split: true });
  o.set({ 'slab~z1#a1': 30, 'slab~#a1': 60 });
  assert.equal(o.by('a1'), 'A1 cut by elements.');
  assert.deepEqual(o.now(), [['a1 -', 58, 60]]);
  o.full('a1');
  assert.deepEqual(o.now(), [['a1 z1', 40, 30], ['a1 -', 60, 60]]);
});

test('while the Elements are being cut: the numbers go on when that is done, not when it was taken back meanwhile', async () => {
  const o = await scene([slab, wall(3), wall(6)]), was = [['a1', 30, 60], ['a2', 38, 40]];
  o.click(1, 5, BY);
  o.click(8, 5, BY);
  o.set({ 'slab#a1': 60, 'slab#a2': 40 });
  o.cutting(() => o.click(4.5, 5));
  assert.deepEqual(o.now(), [['a3', 100, 100]]);
  o.undo();
  assert.deepEqual(o.now(), was);
  o.cutting(() => { o.full('a1'); o.undo(); });
  assert.deepEqual(o.now(), was);
  // two faces, one after the other, and one that has nothing left
  const p = await scene([slab, wall(5.8), { ...slab, name: 'slab 2', solid: box(20, 0, 0, 30, 2, 10) }, wall(25)], HALF);
  p.click(2, 2, SPLIT);
  p.click(8, 2, BY);
  p.click(22, 2, { ...BY, on: 'slab 2' });
  p.click(28, 2, { ...BY, on: 'slab 2' });
  p.set({ 'slab~z1#a1': 3.8, 'slab~z1#a2': 15.94, 'slab 2#a3': 1, 'slab 2#a4': 2 });
  const kg = p.kg(), kept = p.kept();
  p.cutting(() => { p.full('a1'); p.full('a3'); });
  assert.deepEqual(p.now(), [['a1 z1', 50, 19.74], ['a1 -', 50, null], ['a3', 100, 3]]);
  near(p.kg(), kg, 'after the cutting');
  p.undo();
  p.undo();
  assert.equal(p.kept(), kept);
});

test('the note’s Undo: what was typed since on a number the full face did not change stays', async () => {
  const o = await scene([slab, wall(5.8)], HALF);
  o.click(8, 2, BY);
  o.click(2, 2, SPLIT);
  o.set({ 'slab~z1#a1': 10, 'slab~z1#a2': 7, 'slab~#a2': 2 });
  o.full('a1');
  assert.deepEqual(o.now().map((x) => x[2]), [17, 2]);
  o.set({ 'slab~#a2': 99 });
  o.noteUndo();
  assert.deepEqual(o.now().map((x) => x[2]), [10, 7, 99]);
});

test('a new Area’s texts are the biggest part’s; Undo leaves none behind, so the parameter can be taken back too', async () => {
  const o = await scene([slab, wall(3), wall(6)]);
  o.click(1, 5, BY);
  o.click(8, 5, BY);
  const { step } = o.own.define({ name: 'Status', kind: 'text' });
  o.set({ 'slab#a1': 'small', 'slab#a2': 'big' }, 'Status');
  o.click(4.5, 5);
  assert.deepEqual(o.now('Status'), [['a3', 100, 'big']]);
  o.undo();
  o.set({ 'slab#a1': null, 'slab#a2': null }, 'Status');
  o.own.undo(step);
  assert.deepEqual(o.own.defs.map((d) => d.name), ['Paint']);
});

// ---------- only the m² it marks itself ----------
const m2 = (o) => Math.round(100 * o.items.all.reduce((n, a) => n + a.m.net, 0)) / 100;
/** The strip between the walls at 3 and 6 split at the Zones, and the part right of them on the Zone's Part: 28 and 19 m². */
async function strip() {
  const o = await scene([slab, wall(3), wall(6)], HALF);
  o.click(4.5, 5, SPLIT);
  o.click(8, 2, BY);
  o.set({ 'slab#a1': 28, 'slab~z1#a2': 19 });
  return o;
}

test('a click with Full face where another Area divides the face: only that side is marked, the Area on the other side stays', async () => {
  const o = await strip();
  assert.equal(m2(o), 47);
  assert.deepEqual(keeps(o, () => assert.equal(o.click(1, 2), 'Marked A3, Formwork: 16.00 m².')), [['a1 z1', 14, 14], ['a1 -', 14, 14], ['a2', 19, 19], ['a3', 16, null]]);
  o.click(1, 2);
  assert.equal(m2(o), 63);
  // on that side: instead of the one there, and the first full face stays
  assert.match(o.click(6.1, 2), /^Marked A\d, Formwork, instead of A2: 20\.00 m²/);
  assert.deepEqual([o.now(), m2(o)], [[['a1 z1', 14, 14], ['a1 -', 14, 14], ['a4', 16, null], ['a5', 20, 19]], 64]);
});

test('“Mark the full face” in the note, under a wall: the same as a click with Full face', async () => {
  const o = await strip();
  assert.equal(o.click(3.1, 2, BY), 'wall 3 covers the face there.');
  assert.deepEqual(keeps(o, () => o.noteUndo()), [['a1 z1', 14, 14], ['a1 -', 14, 14], ['a2', 19, 19], ['a3', 16, null]]);
});

test('Full face in the details where an Area on a Part divides the face: the part on the other side stays', async () => {
  const o = await scene([slab, wall(1.5), wall(8)], [zone(-1, 3.3), zone(3.3, 6.6)]);
  o.click(5, 5);                  // the strip of the second Zone, on its Part
  o.click(2.5, 5, SPLIT);
  o.click(7.5, 5, SPLIT);
  o.click(9, 5, SPLIT);
  o.set({ 'slab#a2': 16, 'slab#a3': 14, 'slab#a4': 18 });
  assert.deepEqual(keeps(o, () => assert.equal(o.full('a3'), 'A3 is the full face; A4, a piece of it, removed.')), [['a1', 33, null], ['a2 z1', 16, 16], ['a3 -', 34, 32]]);
});

/** Two parts split at the Zones, 15 + 15 and 19 + 19 m², the first with its piece in no Zone taken off. */
async function off(values = {}, { split = true } = {}) {
  const o = await scene([slab, wall(3), wall(6)], HALF);
  o.click(1, 2, SPLIT);
  o.click(8, 2, SPLIT);
  if (!split) o.whole('a2');
  o.click(1, 8, SPLIT);
  o.set(values);
  return o;
}

test('Full face for one with its piece in a Zone taken off: that stays off, and the other Area keeps its piece there', async () => {
  const o = await off({ 'slab#a1': 15, 'slab#a2': 38 });
  assert.equal(m2(o), 53);
  assert.deepEqual(keeps(o, () => assert.equal(o.full('a1'), 'A1 is the full face; A2 keeps its piece in (no zone).')), [['a1 z1', 50, 34], ['a2 -', 19, 19]]);
  o.full('a1');
  assert.equal(m2(o), 69);
  // the other one as the full face then: what the first left, and that one stays
  assert.deepEqual(keeps(o, () => assert.equal(o.full('a2'), 'A2 is the full face.')), [['a1 z1', 50, 34], ['a2 -', 50, 19]]);
  // cut by elements again: each in its room
  o.by('a1');
  assert.deepEqual(o.now(), [['a1 z1', 15, 34], ['a2 -', 19, 19]]);
});

test('the same with a number typed on the piece in that Zone: it stays there, the other goes along', async () => {
  const o = await off({ 'slab~z1#a1': 3, 'slab~z1#a2': 7, 'slab~#a2': 5 });
  assert.deepEqual(keeps(o, () => o.full('a1')), [['a1 z1', 50, 10], ['a2 -', 19, 5]]);
  const p = await off({ 'slab#a2': 38, 'slab~#a2': 5 });   // on all of it, and on that piece: that one counts there
  assert.deepEqual(keeps(p, () => p.full('a1')), [['a1 z1', 50, 19], ['a2 -', 19, 5]]);
});

test('the same where the other Area is not split: it is then, with what it keeps; its texts stay, none of an earlier split comes back', async () => {
  const o = await off({ 'slab#a1': 15, 'slab#a2': 38 }, { split: false });
  o.own.define({ name: 'Status', kind: 'text' });
  o.set({ 'slab#a2': 'open', 'slab~#a2': 'old' }, 'Status');
  o.set({ 'slab~#a2': 1000 });
  assert.deepEqual(o.now(), [['a1 z1', 15, 15], ['a2', 38, 38]]);
  assert.deepEqual(keeps(o, () => assert.equal(o.full('a1'), 'A1 is the full face; A2 keeps its piece in (no zone).')), [['a1 z1', 50, 34], ['a2 -', 19, 19]]);
  o.full('a1');
  assert.deepEqual([o.own.get('m1/slab#a2', 'Status'), o.own.get('m1/slab~#a2', 'Status')], ['open', null]);
});

test('several Areas in the same Zone: each that has something in the one taken off keeps that, the others go', async () => {
  const o = await scene([slab, wall(3), wall(6)], HALF);
  for (const x of [1, 4.5, 8]) o.click(x, 2, SPLIT);
  o.click(1, 8, SPLIT);   // off
  o.click(8, 8, SPLIT);   // off: a3 has only its piece in the Zone
  o.set({ 'slab#a1': 1, 'slab#a2': 28, 'slab#a3': 4 });
  assert.deepEqual(keeps(o, () => assert.equal(o.full('a1'), 'A1 is the full face; A3, a piece of it, removed; A2 keeps its piece in (no zone).')), [['a1 z1', 50, 19], ['a2 -', 14, 14]]);
  const p = await scene([slab, wall(3), wall(6)], HALF);
  for (const x of [1, 4.5, 8]) p.click(x, 2, SPLIT);
  p.click(1, 8, SPLIT);
  assert.equal(p.full('a1'), 'A1 is the full face; A2 and A3 keep their pieces in (no zone).');
  assert.deepEqual(p.now().map((x) => x.slice(0, 2)), [['a1 z1', 50], ['a2 -', 14], ['a3 -', 19]]);
});

test('two pieces taken off: the other Area keeps both, also with the full face between them, and its number by m²', async () => {
  const THREE = [zone(-1, 3), zone(3, 6)];   // the third part in none
  for (const split of [true, false]) {
    const o = await scene([slab, across(5.8)], THREE);
    o.click(1, 2, SPLIT);
    o.click(1, 8, SPLIT);
    if (!split) o.whole('a2');
    o.click(1, 2, SPLIT);
    o.click(8, 2, SPLIT);
    o.set({ 'slab#a1': 5, 'slab#a2': 40 });
    assert.deepEqual(o.now().map((x) => x.slice(0, 2)), split ? [['a1 z2', 17.4], ['a2 z1', 12], ['a2 z2', 12], ['a2 -', 16]] : [['a1 z2', 17.4], ['a2', 40]]);
    assert.deepEqual(keeps(o, () => assert.equal(o.full('a1'), 'A1 is the full face; A2 keeps its pieces in Zone 1 and (no zone).')), [['a1 z2', 30, 17], ['a2 z1', 12, 12], ['a2 -', 16, 16]]);
  }
});

test('the piece put back on the full face: it takes in what the other Area has there; made whole again too', async () => {
  const o = await off({ 'slab#a1': 15, 'slab#a2': 38 });
  o.full('a1');
  assert.deepEqual(keeps(o, () => assert.match(o.click(1, 8, SPLIT), /^Marked A1 in \(no zone\) again, Formwork; A2, a piece of it, removed/)), [['a1 z1', 50, 26.5], ['a1 -', 50, 26.5]]);
  const kg = o.kg();
  assert.match(o.whole('a1'), /^A1 is whole again; A2, a piece of it, removed/);
  assert.deepEqual([o.now(), o.kg(), o.lost()], [[['a1', 100, 53]], kg, []]);
  o.undo();
  assert.match(o.click(8, 8, SPLIT), /^Removed A2/, 'a click on the other one’s piece: that one off, not the full face’s back');
  assert.equal(m2(o), 50);
});

test('Zones changed, or an Area taken off, after it: no part of the face counts twice', async () => {
  const o = await off();
  o.full('a1');
  await o.divide([zone(-1, 11, -1, 5), zone(-1, 5, 5, 11)]);   // one more, in what was in none
  assert.deepEqual(o.now().map((x) => x.slice(0, 2)), [['a1 z1', 50], ['a1 z2', 25], ['a2 -', 19]]);
  await o.divide([]);
  assert.deepEqual([o.now().map((x) => x.slice(0, 2)), o.lost()], [[['a1', 100]], ['a2']]);
  const p = await strip();
  p.click(1, 2);
  p.areas.remove(['a1']);
  p.update();
  assert.deepEqual([p.now().map((x) => x.slice(0, 2)), p.lost()], [[['a3', 50]], ['a2']]);
});

test('saved and opened again: the pieces kept are there, in their Zones', async () => {
  const o = await off({ 'slab#a1': 15, 'slab#a2': 38 }), p = await strip();
  o.full('a1');
  p.click(1, 2);
  for (const x of [o, p]) {
    const was = x.now();
    x.areas.list = new Areas(JSON.parse(JSON.stringify(x.areas.save(null, ['z1'])))).list;
    x.items._marks.clear();
    x.items.byKey.clear();
    x.update();
    assert.deepEqual(x.now(), was);
  }
});

const across = (z) => ({ name: `wall across ${z}`, category: 'Walls', solid: box(0, 2, z, 10, 2.3, z + 0.2) });

test('a full face on a Zone’s Part, between the two sides of an Area marked after it: that one keeps both sides', async () => {
  for (const split of [true, false]) {
    const o = await scene([slab, across(5.8)], [zone(3, 7)]);
    o.click(5, 2, BY);
    o.click(1, 8, SPLIT);
    if (!split) o.whole('a2');
    o.set({ 'slab~z1#a1': 5, 'slab#a2': 40 });
    assert.deepEqual(keeps(o, () => assert.equal(o.full('a1'), 'A1 is the full face; A2 keeps its piece in (no zone).')), [['a2 -', 24, 24], ['a1', 40, 21]]);
  }
  // the other one a full face too, its piece in that Zone off
  const o = await scene([slab, across(5.8)], [zone(3, 7)]);
  o.click(5, 2, BY);
  o.click(1, 8, SPLIT);
  o.click(5, 8, SPLIT);
  o.full('a2');
  assert.deepEqual(o.now().map((x) => x.slice(0, 2)), [['a1', 23.2], ['a2 -', 60]]);
  assert.deepEqual(keeps(o, () => assert.equal(o.full('a1'), 'A1 is the full face.')), [['a2 -', 60, null], ['a1', 40, null]]);
});

test('a click with Full face instead of an Area another gave way to: that other one does not come into its place', async () => {
  const o = await scene([slab, wall(3), wall(6)], HALF);
  o.click(8, 2, BY);
  o.click(8, 8, SPLIT);
  o.set({ 'slab~z1#a1': 7, 'slab#a2': 9 });
  assert.deepEqual(o.now(), [['a1', 19, 7], ['a2 -', 19, 9]]);
  assert.deepEqual(keeps(o, () => assert.equal(o.click(1, 2), 'Marked A3, Formwork, instead of A1: 50.00 m².')), [['a3', 50, 7], ['a2 -', 19, 9]]);
});

test('an Area on a Zone’s Part that would come into the place of one that goes: the full face leaves that Zone to it, and no m² are lost', async () => {
  const o = await scene([slab, across(4.2)], [zone(-1, 3.3), zone(3.3, 6.6)]);
  o.click(8, 7, SPLIT);
  o.click(4, 1);
  o.click(1, 1, SPLIT);
  o.set({ 'slab#a1': 56, 'slab~z2#a2': 14, 'slab#a3': 13 });
  assert.equal(m2(o), 84.38);
  const then = keeps(o, () => assert.equal(o.full('a3'), 'A3 is the full face; A1 keeps its piece in Zone 2.'));
  assert.deepEqual(then.map((x) => x.slice(0, 2)), [['a1 z2', 18.48], ['a2', 14.52], ['a3 z1', 33], ['a3 -', 34]]);
  near(then[0][2], 18.48, 'A1 by its m²');
  const p = await scene([slab, wall(5.8)], [zone(-1, 7, 4, 11)]);
  p.click(8, 9, SPLIT);
  p.click(4.5, 1);
  p.click(2.7, 8.4, SPLIT);
  p.set({ 'slab#a1': 40, 'slab~#a2': 24, 'slab#a3': 35 });
  assert.deepEqual(keeps(p, () => assert.equal(p.full('a3'), 'A3 is the full face; A1 keeps its piece in (no zone).')), [['a1 -', 34, 34], ['a2', 24, 24], ['a3 z1', 42, 41]]);
});

test('two full faces at once, on a Part and on all of the Element, where one has the other’s point: it goes on in what is left', async () => {
  const o = await scene([slab, wall(3), wall(6)], [zone(-1, 7, 4, 11)]);
  o.click(5, 2, BY);
  o.click(8, 8, SPLIT);
  o.whole('a2');
  assert.deepEqual(keeps(o, () => o.full('a1', 'a2')), [['a1', 58, null], ['a2', 42, null]]);
});

test('Undo after a full face had to move aside: cut by elements again it is in its own room', async () => {
  const o = await scene([slab, wall(3), wall(6)], [zone(2, 8, 2, 8)]);
  o.click(4.6, 9, BY);
  o.click(8, 5, SPLIT);
  keeps(o, () => { o.full('a2'); keeps(o, () => o.full('a1')); });
});

test('a slab with openings, one on the Zone’s border: each side has its share, deducted or not', async () => {
  // (prism's are upright: laid flat)
  const lay = (v) => Float32Array.from(v, (_, i) => (i % 3 === 0 ? v[i] : i % 3 === 1 ? v[i + 1] : -v[i - 1]));
  const g = prism([[0, -10], [10, -10], [10, 0], [0, 0]], [[[7, -6], [8.2, -6], [8.2, -4], [7, -4]], [[1, -8], [2, -8], [2, -7], [1, -7]]], 0, 2);
  const o = await scene([{ ...slab, solid: { positions: lay(g.positions), normals: lay(g.normals), indices: g.indices } }, wall(3), wall(6)], HALF);
  o.click(1, 2, SPLIT);
  o.click(9, 2, SPLIT);
  o.click(0.5, 8, SPLIT);
  assert.deepEqual(o.now().map((x) => x.slice(0, 2)), [['a1 z1', 15], ['a2 z1', 17.8], ['a2 -', 17.8]]);
  assert.deepEqual(keeps(o, () => o.full('a1')).map((x) => x.slice(0, 2)), [['a1 z1', 48.8], ['a2 -', 17.8]]);
  o.areas.editType('t1', { min: 2.5 });   // the opening is 2.4 m²
  o.update();
  assert.deepEqual(keeps(o, () => o.full('a1')).map((x) => x.slice(0, 2)), [['a1 z1', 50], ['a2 -', 19]]);
});

test('at random, spot by spot: a full face takes nothing it does not mark, nothing is marked twice, Undo gives all back', async () => {
  let seed = 0, took = 0, kept = 0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, pick = (l) => l[Math.floor(rnd() * l.length)];
  const at = () => Math.floor(rnd() * 100) / 10 + 0.05, spots = [];   // (never on a wall's edge)
  for (let x = 0.07; x < 10; x += 0.43) for (let z = 0.11; z < 10; z += 0.51) spots.push([x, z]);
  /** Who is at each spot: the Areas' ids. */
  const who = (o) => spots.map(([x, z]) => o.items.all.filter((a) => isOnFace(a.face, to2(a.face.flat.plane, [x - a._c.x, 2 - a._c.y, z - a._c.z]))).map((a) => a.id));
  for (let i = 0; i < 400; i++) {
    seed = 1000 + i * 7919;
    const zones = pick([HALF, [zone(-1, 3.3), zone(3.3, 6.6)], [zone(-1, 7, 4, 11)], [zone(3, 7)], [zone(-1, 11, -1, 3), zone(-1, 5, 3, 11)], [zone(2, 8, 2, 8)]]);
    const o = await scene([slab, ...pick([[wall(5.8)], [wall(1.5), wall(8)], [wall(3), wall(6)], [across(4.2)], [wall(4), across(6)]])], zones), split = () => rnd() < 0.65, log = [];
    for (let k = 2 + Math.floor(rnd() * 5); k; k--) log.push(o.click(at(), at(), { by: rnd() < 0.75 ? 'elements' : null, split: split() }));
    for (const a of o.items.all) if (rnd() < 0.6) o.own.set([a.key], 'Paint', 1 + Math.floor(rnd() * 50));
    const start = [o.now(), o.kept()];
    let steps = 0;
    for (let k = 0; k < 3; k++) {
      const was = who(o), before = o.now(), kg = o.kg(), list = o.areas.list, parts = [...new Set(o.items.all.filter((a) => a.by).map((a) => a.id))];
      let told = rnd() < 0.6 && parts.length ? o.full(...(rnd() < 0.7 ? [pick(parts)] : parts)) : o.click(at(), at(), { split: split() });
      if (/covers the face/.test(told)) { o.noteUndo(); told += ' Marked'; }
      if (o.areas.list !== list) steps++;
      const now = who(o), full = new Set(o.items.marks.filter((m) => !m.by).map((m) => m.id)), what = `${i}: ${[...log, JSON.stringify(before), told, JSON.stringify(o.now())].join('\n')}`;
      log.push(told);
      assert.ok(now.every((x) => x.length < 2), `twice: ${what}`);
      if (/^Removed/.test(told)) continue;
      assert.ok(was.every((x, j) => !x.length || now[j].length), `gone: ${what}`);
      if (!/ again/.test(told)) near(o.kg(), kg, what);
      if (/instead|removed|keep/.test(told)) took++;
      if (/keep/.test(told)) kept++;
      if (/^Marked .* instead/.test(told)) assert.ok(o.items.marks.some((m) => told.startsWith(`Marked ${m.id.toUpperCase()},`)), `it is not there: ${what}`);
      assert.ok(/ again/.test(told) || was.every((x, j) => !x.length || x[0] === now[j][0] || full.has(now[j][0])), `another has it: ${what}`);
    }
    while (steps--) o.undo();
    assert.deepEqual([o.now(), o.kept()], start, `Undo: ${i}: ${log.join('\n')}`);
  }
  assert.ok(took > 100 && kept > 20, `${took} took others in, ${kept} left them something`);
});

test('at random: walls, zones, clicks and numbers, then a full face: the kg stay, Undo gives all back', async () => {
  let seed = 0, took = 0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, pick = (l) => l[Math.floor(rnd() * l.length)], spot = () => Math.round((rnd() * 9.8 + 0.1) * 100) / 100;
  for (let i = 0; i < 500; i++) {
    seed = 1000 + i * 7919;
    const zones = pick([[], [zone(-1, 11, -1, 3)], [zone(-1, 3.3), zone(3.3, 6.6)], [zone(-1, 7, 4, 11)]]), log = [];
    const o = await scene([slab, ...pick([[wall(5.8)], [wall(1.5), wall(8)], [wall(3), wall(6)]])], zones), split = () => zones.length > 0 && rnd() < 0.5;
    for (let k = 2 + Math.floor(rnd() * 4); k; k--) log.push(o.click(spot(), spot(), { by: rnd() < 0.7 ? 'elements' : null, split: split() }));
    for (const a of o.items.all) if (rnd() < 0.7) o.own.set([a.key], 'Paint', 1 + Math.floor(rnd() * 50));
    const before = o.now(), kept = o.kept(), kg = o.kg(), parts = o.items.all.filter((a) => a.by);
    const told = rnd() < 0.6 ? parts.length && o.full(...(rnd() < 0.7 ? [pick(parts).id] : parts.map((a) => a.id))) : o.click(spot(), spot(), { split: split() });
    if (!told || !/instead of|full face|any more/.test(told)) continue;
    const what = `${i}: ${[...log, JSON.stringify(before), told, JSON.stringify(o.now())].join('\n')}`;
    if (/instead|removed/.test(told)) took++;
    near(o.kg(), kg, what);
    o.undo();
    assert.deepEqual([o.now(), o.kept()], [before, kept], what);
  }
  assert.ok(took > 50, `${took} took others in`);
});
