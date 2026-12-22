// Areas where the m² used to come out wrong, in Node, on a wall made for each: found again when
// the point they are kept by is covered or cut out; nothing of an Element's face counted twice;
// openings framed by what stands against the face; doors in curved walls. What a click and a shape
// drawn do is done as the page does it (src/viewer.js areaClick, drawOnFace, finishAreaCut).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Areas } from '../src/areas.js';
import { AreaItems } from '../src/areascene.js';
import { cutFace } from '../src/facecut.js';
import { Frames } from '../src/frames.js';
import { Parts } from '../src/partscene.js';
import { to2, to3 } from '../src/sketch.js';
import { Zones, zoneCells } from '../src/zones.js';
import { box, prism, rect } from './rooms-sample.mjs';

const V = (...a) => new THREE.Vector3(...a), FRONT = V(0, 0, 1), UP = V(0, 1, 0);
const round = (x) => +x.toFixed(3);
const boxZone = (min, max) => ({ kind: 'box', min, max, angle: 0 }), heights = (from, to) => ({ kind: 'heights', from, to });

/** A wall 10 m long and h high, its front at z = 0, with holes; or of another outline. */
const wall = (holes = [], outline = rect(0, 0, 10, 3), name = 'Wall') => ({ name, category: 'Walls', solid: prism(outline, holes, -0.3, 0) });
const column = (x0, x1, y1 = 2, z = 0, y0 = 0) => ({ name: `Column ${x0}`, category: 'Structural Columns', solid: box(x0, y0, z, x1, y1, z + 0.4) });

function scene(list) {
  const store = new Areas(), items = new AreaItems(), frames = new Frames({}), o = { store, items, n: 0, zones: new Zones() };
  o.load = async (solids) => {
    o.rec = { key: 'm1', name: 'Walls', info: {}, move: [0, 0, 0], rotate: 0, pivot: null, root: new THREE.Group() };
    frames.place(o.rec);
    o.els = solids.map((x) => {
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(x.solid.positions, 3)).setAttribute('normal', new THREE.BufferAttribute(x.solid.normals, 3)).setIndex([...x.solid.indices]);
      const obj = new THREE.Group(), mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: 'Concrete' }));
      obj.add(mesh);
      if (x.at) obj.applyMatrix4(x.at);
      o.rec.root.add(obj);
      o.rec.root.updateMatrixWorld(true);
      const e = { key: `m1/${x.name}`, d: { id: 1, category: x.category, type: x.name, level: 'L1', file: 'Walls' }, obj, meshes: [mesh], offset: V(), model: o.rec };
      e.box0 = new THREE.Box3().setFromObject(obj, true);
      return e;
    });
    o.parts = new Parts();
    if (o.zones.list.length) await o.parts.update(o.zones.list, o.els);
    o.n++;
    return o.update();
  };
  items.around = { list: () => o.els, now: () => String(o.n) };
  items.zonesOf = (e, c) => o.zones.list.map((z) => ({ id: z.id, cells: zoneCells(z).map((cell) => cell.map(({ n, d }) => ({ n, d: d - n[0] * c.x - n[1] * c.y - n[2] * c.z }))) }));
  o.update = () => items.update(store, {
    element: (k) => o.els.find((e) => e.key === k), toScene: (m, p, n) => frames.fromOwn(m, p, n), toOwn: (m, p, n) => frames.toOwn(m, p, n), zoneName: (id) => o.zones.get(id)?.name ?? '',
  });
  o.divide = async (...specs) => { o.zones = new Zones(); if (specs.length) o.zones.add(specs); await o.parts.update(o.zones.list, o.els); return o.update(); };
  o.of = (name) => o.els.find((e) => e.d.type === name);
  o.part = (name, zone) => o.of(name).parts.find((p) => (p.zone ?? '') === zone);
  const at = (x, p, n, draw) => { const e = typeof x === 'string' ? o.of(x) : x, f = items.faceAt(e, p, n); return items.target(store.split || draw ? items.hostFace(f, p, n) : f, store.active, p, { by: store.by, near: store.near, toDraw: draw }); };
  const spec = (x, p, n) => { const host = x.of ?? x; return { on: host.key, part: x.part ? x.zone ?? '' : null, ...frames.toOwn(o.rec, p, n), c: frames.toOwn(o.rec, host.box0.getCenter(V()), n).p }; };
  o.at = (x, p, n = FRONT) => at(x, p, n, false);
  o.click = (x, p, n = FRONT) => {
    const t = at(x, p, n, false);
    if (t.mark) store.takeOff([{ id: t.mark.id, zone: t.mark.split ? t.mark.zoneId : null, all: t.mark.split ? t.mark.mark.items.map((y) => y.zoneId) : [] }]);
    else if (t.back) store.putBack(t.back.id, t.back.zone);
    else if (t.face) {
      const inside = !t.cut && t.face.at ? V(...to3(t.face.flat.plane, t.face.at)).add(t.c) : p;
      store.add({ ...spec(t.x, inside, n), cut: t.cut, shape: !!t.like?.shape, by: t.by, split: store.split }, t.instead);
    }
    o.update();
    return t;
  };
  /** Shapes ([x0, y0, x1, y1]) drawn on the front of a wall, begun with a click at p. */
  o.draw = (x, p, ...rects) => {
    const t = at(x, p, FRONT, true), { plane } = t.face.flat, on = (q) => to2(plane, [q[0] - t.c.x, q[1] - t.c.y, -t.c.z]);
    const own = (q) => frames.toOwn(o.rec, V(...to3(plane, q)).add(t.c), FRONT).p;
    const lines = rects.map((r) => ({ points: rect(...r).map(on), closed: true })), cut = lines.map((l) => ({ points: l.points.map(own), closed: true }));
    store.draw(cutFace(t.face, lines).pieces.filter((x) => x.inside).map((x) => ({ ...spec(t.x, p, FRONT), by: t.by, p: own(x.at), cut, shape: true, split: store.split })));
    return o.update();
  };
  o.now = () => items.all.map((a) => [a.id, round(a.m.net)]);
  o.sizes = (i = 0) => { const { net, openings, kept, covered, coveredKept, gross } = items.all[i].m; return [net, openings, kept, covered, coveredKept, gross].map(round); };
  o.total = () => round(items.all.reduce((t, a) => t + a.m.net, 0));
  o.lost = () => items.lost.map((a) => a.id);
  o.told = () => [...items.changed].map(([id, x]) => [id, round(x.was), round(x.now)]);
  return o.load(list).then(() => o);
}

const PARTITION = { name: 'Partition', category: 'Walls', solid: box(6, 0, 0, 6.2, 3, 4) };

test('an Area by elements whose middle is covered now goes on as what is left round it, and says so; saved so too', async () => {
  const o = await scene([wall(), PARTITION]);
  o.store.cutBy('elements');
  o.click('Wall', V(1, 1, 0));
  assert.deepEqual(o.now(), [['a1', 18]]);
  // a column in the middle of it: a spot, the wall going on at both sides over it
  await o.load([wall(), PARTITION, column(2.8, 3.2)]);
  assert.deepEqual([o.now(), o.lost(), o.told()], [[['a1', 17.2]], [], [['a1', 18, 17.2]]]);
  // opened again with that model, all there is of it is in the file
  const again = await scene([wall(), PARTITION, column(2.8, 3.2)]);
  again.store.list = JSON.parse(JSON.stringify(o.store.save())).areas;
  again.update();
  assert.deepEqual(again.now(), [['a1', 17.2]]);
  // all the way up: divided, it goes on as one side of it; and whole again without the column
  await o.load([wall(), PARTITION, column(2.7, 3.2, 3)]);
  assert.deepEqual([o.now(), o.lost()], [[['a1', 8.1]], []], 'the side its point is in');
  await o.load([wall(), PARTITION]);
  assert.deepEqual(o.now(), [['a1', 18]]);
  // over all of it: nothing is left, and the other room's part was never marked
  await o.load([wall(), { ...PARTITION, solid: box(0, 0, 0, 6.2, 3, 4) }]);
  assert.deepEqual([o.now(), o.lost()], [[], ['a1']]);
  await o.load([wall(), PARTITION]);
  assert.deepEqual([o.now(), o.lost()], [[['a1', 18]], []]);
});

test('the same when a longer distance lets something cut it, and back with Undo; never the part another Area has', async () => {
  const o = await scene([wall(), PARTITION, column(2.7, 3.2, 3, 0.03)]);
  o.store.cutBy('elements');
  o.click('Wall', V(1, 1, 0));
  const near = o.store.setNear(0.05);
  o.update();
  assert.deepEqual([o.now(), o.lost()], [[['a1', 8.4]], []]);
  o.store.undo(near.step);
  o.update();
  assert.deepEqual(o.now(), [['a1', 18]]);
  // both sides marked, each by its own point; then the partition moves over the point of one
  const two = await scene([wall(), PARTITION]);
  two.store.cutBy('elements');
  two.click('Wall', V(1, 1, 0));
  two.click('Wall', V(9, 1, 0));
  assert.deepEqual(two.now(), [['a1', 18], ['a2', 11.4]]);
  await two.load([wall(), { ...PARTITION, solid: box(2.9, 0, 0, 3.1, 3, 4) }]);
  assert.deepEqual([two.now(), two.lost()], [[['a1', 8.7], ['a2', 20.7]], []]);
});

test('a window where an Area was clicked: the rest of the face, whole, cut by elements, or curved; cut by lines too', async () => {
  const o = await scene([wall()]);
  o.click('Wall', V(3, 1.5, 0));
  await o.load([wall([rect(2.5, 1, 3.5, 2)])]);
  assert.deepEqual([o.now(), o.lost(), o.told()], [[['a1', 29]], [], [['a1', 30, 29]]]);
  const by = await scene([wall(), PARTITION]);
  by.store.cutBy('elements');
  by.click('Wall', V(1, 1, 0));
  await by.load([wall([rect(2.5, 1, 3.5, 2)]), PARTITION]);
  assert.deepEqual([by.now(), by.sizes()], [[['a1', 17]], [17, 1, 0, 0, 0, 18]]);
  // one of two pieces, the window in the middle of it
  const cut = await scene([wall()]);
  cut.draw('Wall', V(1, 1, 0), [0, 0, 4, 3], [5, 0, 10, 3]);
  assert.deepEqual(cut.now(), [['a1', 12], ['a2', 15]]);
  await cut.load([wall([rect(1.5, 1, 2.5, 2)])]);
  assert.deepEqual([cut.now(), cut.lost()], [[['a1', 11], ['a2', 15]], []]);
  const round_ = await scene([curved([])]), p = onCurve(6, 1.3);
  round_.click('Curved', p.at, p.n);
  const all = round_.total();
  await round_.load([curved([[5, 7, 1, 2]])]);
  assert.deepEqual([round_.lost(), round(all - round_.total())], [[], round(2 * STRIP)]);
});

test('no part of an Element’s face counts twice for a type: Areas on its Parts beside shapes, pieces and parts on all of it', async () => {
  const o = await scene([wall()]);
  await o.divide(boxZone([0, -1, -1], [4, 4, 1]));
  // a Part's face, then a shape from the other Part over both
  o.click(o.part('Wall', 'z1'), V(1, 1, 0));
  o.draw(o.part('Wall', ''), V(6, 1, 0), [2, 0, 8, 3]);
  assert.deepEqual([o.now(), o.total()], [[['a1', 12], ['a2', 12]], 24]);
  // the first one gone, the shape has all of what it was drawn round
  o.store.remove(['a1']);
  o.update();
  assert.deepEqual(o.now(), [['a2', 18]]);
  // now the Part's face: what the shape leaves of it; its label before the click says so
  assert.equal(round(o.at(o.part('Wall', 'z1'), V(1, 1, 0)).face.area), 6);
  o.click(o.part('Wall', 'z1'), V(1, 1, 0));
  assert.deepEqual([o.now(), o.total()], [[['a2', 18], ['a3', 6]], 24]);
  // of another type: all of it
  o.store.use('t2');
  o.click(o.part('Wall', 'z1'), V(1, 1, 0));
  assert.deepEqual(o.now().at(-1), ['a4', 12]);
  // beside a part by elements, marked before the Zones were there
  const by = await scene([wall(), { ...PARTITION, solid: box(5, 0, 0, 5.2, 3, 3) }]);
  by.store.cutBy('elements');
  by.click('Wall', V(1, 1, 0));
  await by.divide(boxZone([3, -1, -1], [8, 4, 1]));
  by.store.cutBy(null);
  by.click(by.part('Wall', 'z1'), V(7, 1, 0));
  assert.deepEqual([by.now(), by.total()], [[['a1', 15], ['a2', 9]], 24]);
  // a shape round a Part marked in the middle of it: that is no opening of it, nor covered
  const ring = await scene([wall([rect(4.5, 1, 5.5, 2)])]);
  await ring.divide(boxZone([4, 0.5, -1], [6, 2.5, 1]));
  ring.click(ring.part('Wall', 'z1'), V(4.2, 0.7, 0));
  ring.draw(ring.part('Wall', ''), V(1, 1, 0), [2, 0, 8, 3]);
  ring.store.editType('t1', { min: 5 });
  ring.update();
  assert.deepEqual([ring.sizes(0), ring.sizes(1)], [[4, 0, 1, 0, 0, 4], [14, 0, 0, 0, 0, 14]]);
});

test('an Area given a type its face has already: which ones can be, and which not', async () => {
  const o = await scene([wall()]);
  o.click('Wall', V(1, 1, 0));
  o.store.use('t2');
  o.click('Wall', V(1, 1, 0));
  o.draw('Wall', V(1, 1, 0));
  const mark = (id) => o.items.marks.find((m) => m.id === id);
  assert.deepEqual(o.items.freeFor([mark('a2')], 't1'), { free: [], taken: [{ m: mark('a2'), by: mark('a1') }] });
  // on another face: free; two of one face at once: the first
  o.click('Wall', V(1, 3, -0.1), UP);
  assert.deepEqual(o.items.freeFor([mark('a3')], 't1').free, ['a3']);
  const t3 = o.store.addType('Tiles').type.id;
  assert.deepEqual(o.items.freeFor([mark('a1'), mark('a2'), mark('a3')], t3).free, ['a1', 'a3']);
  // a file from before, with two on one face: the first is counted
  o.store.setType(['a2'], 't1');
  o.update();
  assert.deepEqual([o.now(), o.lost()], [[['a1', 30], ['a3', 3]], ['a2']]);
});

test('an opening framed by what stands against the face is still an opening: a door in a portal, a window in its surround', async () => {
  const door = [[0, 0], [3, 0], [3, 2.1], [3.9, 2.1], [3.9, 0], [10, 0], [10, 4], [0, 4]];
  const portal = [column(2.7, 3, 2.4), column(3.9, 4.2, 2.4), { name: 'Head', category: 'Structural Framing', solid: box(3, 2.1, 0, 3.9, 2.4, 0.4) }];
  const o = await scene([wall([], door), ...portal]);
  o.store.cutBy('elements');
  o.click('Wall', V(1, 1, 0));
  assert.deepEqual(o.sizes(), [36.4, 1.89, 0, 1.71, 0, 40]);
  o.store.editType('t1', { min: 2.5 });
  o.update();
  assert.deepEqual(o.sizes(), [40, 0, 1.89, 0, 1.71, 40]);
  const frame = { name: 'Surround', category: 'Generic Models', solid: prism(rect(4, 0.8, 6.4, 2.2), [rect(4.2, 1, 6.2, 2)], 0, 0.1) };
  const w = await scene([wall([rect(4.2, 1, 6.2, 2)]), frame]);
  w.store.cutBy('elements');
  w.click('Wall', V(1, 1, 0));
  assert.deepEqual(w.sizes(), [26.64, 2, 0, 1.36, 0, 30]);
});

test('two walls that cross, the first split at the Zones: the second gets the corner back when only the piece with it is taken off', async () => {
  const along = { name: 'Along', category: 'Walls', solid: box(0, 0, 0, 10, 3, 0.3) }, across = { name: 'Across', category: 'Walls', solid: box(5, 0, -3, 5.3, 3, 3) };
  const o = await scene([along, across]);
  await o.divide(boxZone([4, -1, -4], [6, 4, 4]));
  o.store.cutBy('elements');
  o.store.splitBy(true);
  o.click('Along', V(1, 3, 0.1), UP);
  o.store.splitBy(false);
  o.click('Across', V(5.1, 3, 2), UP);
  assert.equal(o.now().at(-1)[1], 0.81);
  o.click('Along', V(4.5, 3, 0.1), UP);   // (split off: the same click takes the piece there)
  assert.deepEqual(o.now(), [['a1', 2.4], ['a2', 1.8]]);
  assert.equal(o.at('Across', V(5.1, 3, 0.1), UP).mark.id, 'a2');
});

test('what an Area before has in the middle of a face is always taken off, however small', async () => {
  const head = { name: 'Head', category: 'Structural Columns', solid: box(4, 2.6, -0.2, 4.4, 3, 0) }, slab = { name: 'Slab', category: 'Floors', solid: box(0, 2.7, -3, 10, 3, 3) };
  const o = await scene([slab, head]);
  o.store.editType('t1', { min: 2.5 });
  o.store.cutBy('elements');
  o.click('Head', V(4.1, 3, -0.1), UP);
  o.click('Slab', V(1, 3, 1), UP);
  assert.deepEqual([o.now(), o.total()], [[['a1', 0.08], ['a2', 59.92]], 60]);
});

/** A wall round a quarter of a circle, 5 m to its outside, 18 strips; gaps: [from strip, to strip, from height, to height]. */
const STRIP = 2 * 5 * Math.sin(Math.PI / 72), LEVELS = [0, 1, 1.5, 2, 2.1, 3];
const strip = (i) => (i * Math.PI) / 36;
const onCurve = (i, y) => { const a = strip(i + 0.5), r = 5 * Math.cos(Math.PI / 72); return { at: V(r * Math.sin(a), y, r * Math.cos(a)), n: V(Math.sin(a), 0, Math.cos(a)) }; };
function curved(gaps, turns = 18) {
  const pos = [], nor = [], idx = [];
  for (let i = 0; i < turns; i++) for (let k = 0; k + 1 < LEVELS.length; k++) {
    if (gaps.some(([a, b, lo, hi]) => i >= a && i < b && LEVELS[k] >= lo && LEVELS[k + 1] <= hi)) continue;
    const at = (j, y) => [5 * Math.sin(strip(j)), y, 5 * Math.cos(strip(j))], n = (j) => [Math.sin(strip(j)), 0, Math.cos(strip(j))];
    for (const [j, y] of [[i, k], [i + 1, k], [i + 1, k + 1], [i, k], [i + 1, k + 1], [i, k + 1]]) { idx.push(pos.length / 3); pos.push(...at(j, LEVELS[y])); nor.push(...n(j)); }
  }
  return { name: 'Curved', category: 'Walls', solid: { positions: new Float32Array(pos), normals: new Float32Array(nor), indices: idx } };
}

test('a door in a curved wall is an opening, by its real size, with the limit; a full round’s too', async () => {
  for (const turns of [18, 72]) {
    const o = await scene([curved([[4, 8, 0, 2.1], [12, 14, 1, 2]], turns)]), p = onCurve(1, 1.2), all = turns * STRIP * 3, door = 4 * STRIP * 2.1, window = 2 * STRIP;
    o.click('Curved', p.at, p.n);
    assert.deepEqual(o.sizes(), [all - door - window, door + window, 0, 0, 0, all].map(round), `${turns}`);
    o.store.editType('t1', { min: 3 });
    o.update();
    assert.deepEqual(o.sizes(), [all - door, door, window, 0, 0, all].map(round));
    o.store.editType('t1', { min: 4 });
    o.update();
    assert.equal(o.sizes()[0], round(all));
  }
});

test('openings of a curved wall in Zones: split at them, or each Part clicked: the same, and each once', async () => {
  const o = await scene([curved([[4, 8, 0, 2.1], [12, 14, 1, 2]])]), low = onCurve(1, 1.2), high = onCurve(1, 2.5), all = 18 * STRIP * 1.5, door = 4 * STRIP, window = 2 * STRIP;
  await o.divide(heights(0, 1.5));
  o.store.editType('t1', { min: 3.6 });   // the door (3.66) is deducted, the window is not
  const want = [[all - 1.5 * door, 1.5 * door, 0.5 * window], [all - 0.6 * door, 0.6 * door, 0.5 * window]].map((x) => x.map(round));
  o.store.splitBy(true);
  o.click('Curved', low.at, low.n);
  assert.deepEqual([0, 1].map((i) => o.sizes(i).slice(0, 3)), want);
  // each Part's face: under the lintel the door divides the lower one, and only one side has it
  o.store.remove(['a1']);
  o.store.splitBy(false);
  o.update();
  const right = onCurve(16, 0.5);
  o.click(o.part('Curved', 'z1'), low.at, low.n);
  o.click(o.part('Curved', 'z1'), right.at, right.n);
  o.click(o.part('Curved', ''), high.at, high.n);
  const sum = (k) => round([0, 1].reduce((t, i) => t + o.sizes(i)[k], 0));
  assert.deepEqual([[sum(0), sum(1), sum(2)], o.sizes(2).slice(0, 3)], want);
});

test('an element exactly as far from the face as typed cuts it', async () => {
  for (const near of [0.01, 0.02, 0.03, 0.05, 0.1]) for (const z of [0, 5.3, 12.7]) {
    const o = await scene([{ ...wall(), solid: prism(rect(0, 0, 10, 3), [], z - 0.3, z) }, { ...PARTITION, solid: box(6, 0, z + near, 6.2, 3, z + 4) }]);
    o.store.setNear(near);
    o.store.cutBy('elements');
    assert.equal(round(o.at('Wall', V(1, 1, z)).face.area), 18, `${near} at ${z}`);
    o.store.setNear(near - 0.001);
    assert.equal(round(o.at('Wall', V(1, 1, z)).face.area), 30, `just under ${near} at ${z}`);
  }
});

test('lines across a part with a covered spot: the spot never becomes a piece', async () => {
  const o = await scene([wall([], rect(0, 0, 10, 4)), column(5.2, 5.6, 2.9, 0, 2.7), column(6, 6.4, 3, 0, 1.5)]);
  o.store.cutBy('elements');
  o.click('Wall', V(0.5, 0.5, 0));
  const m = o.items.marks[0], on = (x, y) => to2(m.base.flat.plane, [x - m._c.x, y - m._c.y, -m._c.z]);
  const pieces = cutFace(m.base, [{ closed: false, points: [on(6.8, 0), on(7.3, 4)] }]).pieces;
  assert.deepEqual([pieces.length, round(pieces.reduce((t, x) => t + x.area, 0))], [2, o.now()[0][1]]);
});

test('a shape used both plain and mirrored, wound for either: its flat faces are flat, its doors found, and it cuts what it stands against', async () => {
  // as web-ifc hands them out: one geometry, wound for the copy it met first
  const inside = (s) => ({ ...s, indices: Uint32Array.from(s.indices, (_, i) => s.indices[i - (i % 3) + [0, 2, 1][i % 3]]) });
  const door = [[0, 0], [3, 0], [3, 2.1], [3.9, 2.1], [3.9, 0], [10, 0], [10, 3], [0, 3]], front = 30 - 0.9 * 2.1;
  for (const way of [(s) => s, inside]) for (const x of [1, -1]) {
    const at = new THREE.Matrix4().makeScale(x, 1, 1), told = `${way === inside ? 'wound for the mirrored one' : 'wound as it is'}, ${x < 0 ? 'mirrored' : 'plain'}`;
    const o = await scene([{ ...wall([], door), solid: way(prism(door, [], -0.3, 0)), at }, { ...PARTITION, solid: way(PARTITION.solid), at }]);
    o.click('Wall', V(x, 1, 0));
    assert.deepEqual([o.items.all[0].face.curved, o.sizes()], [false, [front, 1.89, 0, 0, 0, 30].map(round)], told);
    o.store.use('t2');
    o.store.cutBy('elements');
    o.click('Wall', V(9 * x, 1, 0));
    assert.deepEqual(o.now().at(-1), ['a2', 11.4], told);
  }
});

test('Undo of a type removed picks it again, unless another was picked since', () => {
  const s = new Areas(), gone = s.removeType('t1');
  assert.equal(s.active, 't2');
  s.undo(gone.step);
  assert.equal(s.active, 't1');
  const added = s.addType('Tiles');
  s.use('t2');
  s.undo(added.step);
  assert.equal(s.active, 't2');
});

test('with the switch on Full face a click marks all of the face, instead of the parts marked there', async () => {
  const o = await scene([wall(), PARTITION]);
  o.store.cutBy('elements');
  o.click('Wall', V(1, 1, 0));
  o.store.cutBy(null);
  const t = o.at('Wall', V(9, 1, 0));
  assert.deepEqual([round(t.face.area), round(t.other.area), t.instead], [30, 11.4, ['a1']]);
  o.click('Wall', V(9, 1, 0));
  assert.deepEqual(o.now(), [['a2', 30]]);
  // drawing goes on in the part there: a shape beside it would count twice what they share
  const d = await scene([wall(), PARTITION]);
  d.store.cutBy('elements');
  d.click('Wall', V(1, 1, 0));
  d.store.cutBy(null);
  d.draw('Wall', V(9, 1, 0), [4, 0, 8, 3]);
  assert.deepEqual(d.now(), [['a1', 18], ['a2', 5.4]]);
});
