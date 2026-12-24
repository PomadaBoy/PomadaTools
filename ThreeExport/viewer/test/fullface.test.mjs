// Own numbers when a full face takes the place of its parts, in Node: the card itself (src/areapanel.js) with a stand-in
// for the page, on a slab's top of 10 x 10 m with walls across it. What the Areas show adds up to the same before and
// after, and Undo gives every value back: the cases that went wrong once, and some hundred made up at random.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Frames } from '../src/frames.js';
import { OwnParams, valueText } from '../src/ownparams.js';
import { Parts } from '../src/partscene.js';
import { Zones, ownShare, zoneCells } from '../src/zones.js';
import { box } from './rooms-sample.mjs';

const V = (...a) => new THREE.Vector3(...a), UP = V(0, 1, 0);
/** An element of the page that takes anything and does nothing. */
const nothing = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k in t ? t[k] : k === 'length' ? 0 : nothing()), set: (t, k, v) => { t[k] = v; return true; }, apply: () => nothing() });
globalThis.document ??= { querySelector: nothing, querySelectorAll: () => [], createElement: nothing, activeElement: null };
globalThis.CSS ??= { escape: (x) => x };
const { areaPanel } = await import('../src/areapanel.js');

const slab = { name: 'slab', category: 'Floors', solid: box(0, 0, 0, 10, 2, 10) };
const wall = (x) => ({ name: `wall ${x}`, category: 'Walls', solid: box(x, 2, 0, x + 0.2, 2.3, 10) });
/** A Zone over the slab from x0 to x1 and z0 to z1. */
const zone = (x0, x1, z0 = -1, z1 = 11) => ({ kind: 'box', min: [x0, -1, z0], max: [x1, 5, z1], angle: 0 });
const HALF = [zone(-1, 11, -1, 5)];   // z1: z up to 5; the rest in none

/** The card on these solids, cut by these Zones, with Paint in kg: click(x, z, how), full(...ids) and by(...ids): the buttons in the details, undo(), noteUndo(), cutting(run): what is done while the Elements are being cut, set({ key: kg }), now(), kg(), lost(). */
async function scene(solids, zoneSpecs = []) {
  const frames = new Frames({}), rec = { key: 'm1', name: 'R', info: {}, move: [0, 0, 0], rotate: 0, pivot: null, root: new THREE.Group() };
  frames.place(rec);
  const els = solids.map(({ name, category, solid }) => {
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(solid.positions, 3)).setAttribute('normal', new THREE.BufferAttribute(solid.normals, 3)).setIndex([...solid.indices]);
    const obj = new THREE.Group(), mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: 'Concrete' }));
    obj.add(mesh);
    rec.root.add(obj);
    rec.root.updateMatrixWorld(true);
    return { key: `m1/${name}`, d: { id: 7, category, type: name, level: 'L1', file: 'R' }, obj, meshes: [mesh], offset: V(), model: rec, box0: new THREE.Box3().setFromObject(obj, true) };
  });
  const zones = new Zones(), own = new OwnParams(), steps = [], notes = [], waiting = [], panel = { on: {}, addEventListener(k, f) { this.on[k] = f; } };
  let hit = null, selected = [], items = null, areas = null, busy = false, noted = null;
  const update = ({ placed } = {}) => {   // as viewer.js updateAreas and placeAreas do it
    if (placed) waiting.push(placed);
    if (busy) return;
    items.update(areas, { element: (k) => els.find((e) => e.key === k), toScene: (m, p, n) => frames.fromOwn(m, p, n), toOwn: (m, p, n) => frames.toOwn(m, p, n), zoneName: (id) => zones.get(id)?.name ?? '' });
    for (const run of waiting.splice(0)) run();
  };
  const card = areaPanel({
    esc: String, noteIn: (_, text, button) => { if (text) notes.push(text); noted = button; }, look: { of: () => 'shown', refreshThese() {} }, selection: { get all() { return selected; }, set: () => false, current: null }, selectionChanged() {}, frames,
    clickModes: { is: () => false, start() {}, end: () => false }, zones, ownParams: own, overlay: { add() {}, remove() {} }, viewport: nothing(), panel, invalidate() {}, nameOf: (e) => e.d?.type, select() {}, swatchLabel: () => '',
    itemAt: () => null, element: (k) => els.find((e) => e.key === k), faceHit: () => hit, pressed: () => false, tip() {}, card: { open() {}, close() {} }, changed() {}, update,
    step: (s) => steps.push(s), dropStep: (s) => { const i = steps.indexOf(s); return i < 0 ? [] : steps.splice(i).slice(1); }, picker: { type: () => null }, quantities: {}, sketch: { form: () => null, begin() {}, changed() {}, render() {}, end() {} },
  }, null);
  ({ items, areas } = card);
  items.around = { list: () => els, now: () => '' };
  items.zonesOf = (e, c) => zones.list.map((z) => ({ id: z.id, cells: zoneCells(z).map((cell) => cell.map(({ n, d }) => ({ n, d: d - n[0] * c.x - n[1] * c.y - n[2] * c.z }))) }));
  if (zoneSpecs.length) zones.add(zoneSpecs);
  await new Parts().update(zones.list, els);
  card.setup();
  own.define({ name: 'Paint', kind: 'number', unit: 'kg' });
  const shown = (a, name = 'Paint') => {   // as viewer.js takes() has it
    const def = own.def(name), mine = own.get(a.key, name), whole = a.split && mine == null ? own.get(`${a.of.key}#${a.id}`, name) : null;
    return whole == null ? mine : ownShare(name, valueText(def, whole), whole, a.m.net / a.mark.items.reduce((n, x) => n + x.m.net, 0))?.value ?? whole;
  };
  let at = 0;
  const press = (act) => (...ids) => { selected = items.all.filter((a) => ids.includes(a.id)); panel.on.click({ target: { closest: () => ({ dataset: { areaAct: act } }) } }); return notes.at(-1); };
  const o = {
    areas, items, own,
    click(x, z, { by = null, split = false, on = 'slab' } = {}) {
      areas.cutBy(by); areas.splitBy(split);
      const e = els.find((y) => y.d.type === on), part = e.parts?.find(({ box0: b }) => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z);
      hit = { e: part ?? e, at: V(x, 2, z), normal: UP };
      card.mode.click({ clientX: (at += 50), clientY: 0, pointerType: 'touch' });
      return notes.at(-1);
    },
    full: press('full'), by: press('by'),
    undo: () => card.undo(steps.pop()),
    noteUndo: () => noted.run(),
    cutting(run) { busy = true; run(); busy = false; update(); },
    set(values, name = 'Paint') { for (const [k, v] of Object.entries(values)) own.set([`m1/${k}`], name, v); },
    now: (name) => items.all.map((a) => [`${a.id}${a.split ? ` ${a.zoneId || '-'}` : ''}`, Math.round(100 * a.m.net) / 100, shown(a, name)]),
    kg: () => items.all.reduce((n, a) => n + (shown(a) ?? 0), 0),
    lost: () => items.lost.map((a) => a.id),
    /** Every value kept, to compare. */
    kept: () => JSON.stringify([...own._values].filter(([, m]) => m.size).map(([k, m]) => [k, [...m]]).sort()),
  };
  return o;
}
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-5 * Math.max(1, b), `${what}: ${b} kg became ${a}`);
const BY = { by: 'elements' }, SPLIT = { by: 'elements', split: true };
/** Runs a change: the kg the same after it, and after Undo everything as it was. Returns what there was in between. */
function keeps(o, change) {
  const kg = o.kg(), now = o.now(), kept = o.kept();
  change();
  const then = o.now();
  near(o.kg(), kg, 'after');
  o.undo();
  assert.deepEqual([o.now(), o.kept()], [now, kept], 'after Undo');
  return then;
}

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
    [{ 'slab~z1#a1': 10, 'slab#a2': 60 }, [10, 60]],
  ]) {
    const o = await scene([slab, wall(5.8)], HALF);
    o.click(8, 2, BY);
    o.click(2, 2, SPLIT);
    o.set(values);
    assert.deepEqual(keeps(o, () => o.full('a1')).map((x) => x[2]), want);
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
