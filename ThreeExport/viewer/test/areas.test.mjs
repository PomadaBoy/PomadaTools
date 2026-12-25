// Areas in Node: the list, its types, Undo and saving (src/areas.js), what an Area carries, and
// their faces found again on the Elements (src/areascene.js), moved, changed or gone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Areas, areaKey, areaData, measured, AREA_COLOURS } from '../src/areas.js';
import { AreaItems } from '../src/areascene.js';
import { Frames } from '../src/frames.js';
import { Parts } from '../src/partscene.js';
import { triangles } from '../src/sketch.js';

const near = (a, b, tol = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not ${b}`);
const click = (on = 'm1/wall', more = {}) => ({ on, p: [1, 2, 3], n: [0, 0, 1], c: [0, 0, 0], ...more });

test('marking, types, Undo', () => {
  const s = new Areas();
  assert.deepEqual(s.types.map((t) => [t.name, t.colour]), [['Formwork', AREA_COLOURS[0]], ['Paint', AREA_COLOURS[1]]]);
  assert.equal(s.active, 't1');
  assert.equal(s.save(), null, 'nothing to keep yet');
  const a = s.add(click());
  assert.equal(a.step.text, 'Marked A1, Formwork');
  assert.equal(areaKey(a.area), 'm1/wall#a1');
  assert.equal(areaKey({ ...a.area, part: 'z2' }), 'm1/wall~z2#a1');
  assert.equal(areaKey({ ...a.area, part: '' }), 'm1/wall~#a1', 'the rest of a cut one');
  assert.equal(s.use('t2'), true);
  const b = s.add(click());
  assert.equal(b.area.type, 't2');
  const t = s.addType();
  assert.equal(t.type.name, 'Type 3');
  assert.equal(s.active, t.type.id);
  assert.match(s.addType('PAINT').error, /called that/);
  assert.match(s.editType('t1', { name: ' ' }).error, /name/);
  assert.match(s.editType('t1', { name: 'paint' }).error, /called that/);
  assert.equal(s.editType('t1', { name: 'Formwork' }).step, null);
  const re = s.editType('t1', { name: 'Shuttering' });
  const moved = s.setType(['a1'], 't2');
  assert.equal(moved.step.text, 'A1 now Paint');
  const gone = s.removeType('t2');
  assert.equal(gone.step.text, 'Removed Paint and its 2 areas');
  assert.deepEqual([s.list.length, s.types.length], [0, 2]);
  s.show('t1', false);
  s.undo(gone.step);
  assert.deepEqual(s.list.map((x) => x.type), ['t2', 't2']);
  assert.equal(s.type('t1').off, true, 'shown or not is no step: it stays');
  s.undo(moved.step);
  assert.deepEqual(s.list.map((x) => x.type), ['t1', 't2']);
  s.undo(re.step);
  assert.equal(s.type('t1').name, 'Formwork');
  s.undo(t.step);
  assert.equal(s.types.length, 2);
  assert.ok(s.type(s.active), 'clicks mark a type that is there');
  s.undo(b.step);
  assert.deepEqual(s.list.map((x) => x.id), ['a1']);
  assert.equal(s.add(click()).area.id, 'a3', 'a number is not given twice');
  assert.equal(s.add({ on: 'nowhere', p: [0, 0, 0], n: [0, 0, 1] }).step, null);
  assert.equal(s.removeType('t2').step !== null, true);
  assert.match(s.removeType('t1').error, /has to stay/);
});

test('saved and read back; damaged entries left out; only the Files in the page', () => {
  const s = new Areas();
  s.add(click());
  s.add(click('m2/slab', { part: 'z1' }));
  s.show('t2', false);
  const saved = JSON.parse(JSON.stringify(s.save()));
  const r = new Areas(saved);
  assert.deepEqual(r.save(), saved);
  assert.equal(r.add(click()).area.id, 'a3');
  assert.deepEqual(new Areas(s.save(new Set(['m1']))).list.map((a) => a.on), ['m1/wall']);
  const bad = new Areas({ types: [{ id: 't4', name: 'Tiles', colour: 'red' }, { id: 't4', name: 'Again' }, null], areas: [{ on: 'm1/x', p: [1, 2], n: [0, 0, 1] }, { ...click(), type: 't9', id: 'a7' }, { ...click(), id: 'a7' }] });
  assert.deepEqual(bad.types.map((t) => [t.name, t.colour]), [['Tiles', AREA_COLOURS[0]]]);
  assert.deepEqual(bad.list.map((a) => [a.id, a.type]), [['a7', 't4'], ['a8', 't4']]);
  assert.equal(new Areas({ types: 'no', areas: 5 }).types.length, 2);
});

test('a type’s transparency: with its colour or alone, a step each; while it is picked, none; saved', () => {
  const s = new Areas();
  assert.equal(s.paint('t1', { colour: '#123456' }), true);
  s.paint('t1', { transparency: 60 });
  assert.deepEqual([s.type('t1').colour, s.type('t1').transparency], ['#123456', 60], 'one keeps the other');
  assert.equal(s.paint('t9', { transparency: 60 }), false);
  s.paint('t1', { colour: AREA_COLOURS[0], transparency: 0 });
  assert.equal(s.save(), null, 'as it was');
  const see = s.editType('t1', { transparency: 40 }), both = s.editType('t1', { colour: '#abcdef', transparency: 55 }), solid = s.editType('t1', { transparency: 0 });
  assert.deepEqual([see, both, solid].map((r) => r.step.text), ['Formwork 40 % transparent', 'Another colour for Formwork, 55 % transparent', 'Formwork solid']);
  assert.equal(s.editType('t1', { transparency: 0, colour: '#abcdef' }).step, null);
  s.undo(solid.step);
  assert.deepEqual(new Areas(JSON.parse(JSON.stringify(s.save()))).types, s.types);
  assert.equal(s.type('t1').transparency, 55);
  s.undo(both.step);
  s.undo(see.step);
  assert.equal(s.save(), null);
  assert.deepEqual(new Areas({ types: [['x', 200], ['y', -1], ['z', 'none']].map(([name, transparency], i) => ({ id: `t${i + 1}`, name, transparency })) }).types.map((t) => t.transparency), [90, undefined, undefined]);
});

test('openings smaller than a type’s limit are not deducted: each by its own whole size', () => {
  const face = { area: 15.5, openings: 5.5, opens: [{ area: 1.5, of: 1.5 }, { area: 3, of: 3 }, { area: 1, of: 2 }] };
  assert.deepEqual(measured(face), { net: 15.5, openings: 5.5, kept: 0, covered: 0, coveredKept: 0, gross: 21 });
  assert.deepEqual(measured(face, { min: 2.5 }), { net: 18, openings: 3, kept: 2.5, covered: 0, coveredKept: 0, gross: 21 });
  assert.deepEqual(measured(face, { min: 2 }), { net: 17, openings: 4, kept: 1.5, covered: 0, coveredKept: 0, gross: 21 }, 'the half of one of 2 m² counts as one of 2: not smaller');
  assert.equal(measured({ area: 1, openings: 2.4999999, opens: [{ area: 2.4999999, of: 2.4999999 }] }, { min: 2.5 }).kept, 0, 'exactly the limit, as a file’s numbers have it: deducted');

  const s = new Areas();
  s.add(click());
  const set = s.editType('t1', { min: 2.5 });
  assert.match(set.step.text, /^Formwork: openings under 2[.,]5 m² not deducted$/);
  assert.equal(s.editType('t1', { min: 2.5 }).step, null);
  s.show('t1', false);
  s.show('t1', true);
  assert.deepEqual(s.types.map((t) => t.min), [2.5, undefined], 'shown or not, it stays');
  assert.deepEqual(new Areas(JSON.parse(JSON.stringify(s.save()))).types, s.types);
  assert.equal(s.editType('t1', { min: null }).step.text, 'Formwork: every opening deducted');
  assert.equal('min' in s.type('t1'), false);
  s.undo(set.step);
  assert.equal(s.type('t1').min, undefined);
  s.remove(['a1']);
  assert.equal(s.save(), null);
  s.editType('t2', { min: 0.5 });
  assert.equal(s.save().types[1].min, 0.5, 'kept without any Area');
  for (const min of [0, -1, NaN, '2']) assert.equal(new Areas({ types: [{ id: 't1', name: 'X', min }] }).types[0].min, undefined);
});

test('cut into pieces: one goes on as the Area, the others new beside it; cut again; whole again; Undo; saved', () => {
  const s = new Areas();
  s.add(click());
  s.add(click('m1/slab'));
  const cut = [{ points: [[2, 0, 0], [2, 0, 3]], closed: false }];
  const r = s.cut(['a1'], [{ from: 'a1', keep: false, p: [1, 0, 1] }, { from: 'a1', keep: true, p: [3, 0, 1] }, { from: null, keep: false, p: [9, 9, 9] }], cut);
  assert.equal(r.step.text, 'Cut A1 into A1 and A3');
  assert.deepEqual(s.list.map((a) => [a.id, a.on, a.p]), [['a1', 'm1/wall', [3, 0, 1]], ['a3', 'm1/wall', [1, 0, 1]], ['a2', 'm1/slab', [1, 2, 3]]]);
  assert.deepEqual(r.added.map((x) => [x.area.id, x.from.id]), [['a3', 'a1']]);
  assert.deepEqual(s.list.map((a) => a.cut?.length ?? 0), [1, 1, 0]);
  assert.equal(s.list[0].cut, s.list[1].cut, 'the same lines');
  const back = new Areas(JSON.parse(JSON.stringify(s.save())));
  assert.deepEqual(back.save(), s.save());
  assert.deepEqual(back.get('a3').cut, cut);
  assert.equal(new Areas({ areas: [{ ...click(), cut: [{ points: [[1, 2]] }, null, { points: [[0, 0, 0]] }] }] }).list[0].cut, undefined, 'damaged lines left out');
  const again = s.cut(['a1', 'a3'], [{ from: 'a1', keep: true, p: [3, 0, 1] }], null);
  assert.equal(again.step.text, 'A1 is the whole face again');
  assert.deepEqual(s.list.map((a) => [a.id, a.cut]), [['a1', undefined], ['a2', undefined]]);
  s.undo(again.step);
  assert.deepEqual(s.list.map((a) => a.id), ['a1', 'a3', 'a2']);
  s.undo(r.step);
  assert.deepEqual(s.list.map((a) => [a.id, a.p, a.cut]), [['a1', [1, 2, 3], undefined], ['a2', [1, 2, 3], undefined]]);
  assert.equal(s.cut(['a9'], [{ from: 'a9', keep: true, p: [0, 0, 0] }], cut).step, null);
});

// ---------- in the scene ----------
const WALL = [[0, 0], [4, 0], [4, 3], [0, 3]];
const WINDOW = [[1, 1], [1, 2], [2.5, 2], [2.5, 1]];

/** An Element as the page keeps it: outline in x–y (y up), pulled out along z; its node at `at`, under its File. */
function element(rec, key, outline, holes, depth, at = [0, 0, 0]) {
  const { all, tris } = triangles(outline, holes), pos = [];
  for (const [a, b, c] of tris) pos.push(...all[a], depth, ...all[b], depth, ...all[c], depth, ...all[a], 0, ...all[c], 0, ...all[b], 0);
  for (const r of [outline, ...holes]) r.forEach((a, i) => {
    const b = r[(i + 1) % r.length];
    pos.push(...a, 0, ...b, 0, ...b, depth, ...a, 0, ...b, depth, ...a, depth);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const obj = new THREE.Group();
  obj.position.set(...at);
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: 'Concrete' }));
  obj.add(mesh);
  rec.root.add(obj);
  rec.root.updateMatrixWorld(true);
  const e = { key, d: { id: 843064, category: 'Walls', type: 'Basic 200', level: 'L1', file: rec.name }, obj, orig: obj.position.clone(), meshes: [mesh], offset: new THREE.Vector3(), model: rec };
  e.box0 = new THREE.Box3().setFromObject(obj, true);
  e.center0 = e.box0.getCenter(new THREE.Vector3());
  return e;
}
const file = (info = {}) => ({ key: 'm1', name: 'House', info, move: [0, 0, 0], rotate: 0, pivot: null, root: new THREE.Group() });
const V = (...a) => new THREE.Vector3(...a);
/** Areas by id: comparing the records themselves would print the whole scene when they differ. */
const ids = (list) => list.map((a) => a?.id ?? null);

/** The page's way: the face at a point of e marked, stored in the File's own coordinates. */
function mark(items, store, frames, e, p, n) {
  const f = items.faceAt(e, p, n);
  const c = e.box0.getCenter(V());
  const host = e.part ? e.of : e;
  return store.add({ on: host.key, part: e.part ? e.zone ?? '' : null, ...frames.toOwn(e.model, p, n), c: frames.toOwn(e.model, host.box0.getCenter(V()), n).p, face: f, _: c });
}
const update = (items, store, frames, elements) => items.update(store, {
  element: (k) => elements.find((e) => e.key === k), toScene: (m, p, n) => frames.fromOwn(m, p, n), toOwn: (m, p, n) => frames.toOwn(m, p, n), zoneName: (id) => `Zone ${id}`,
});

test('shapes drawn on a face: each an Area, in one step; drawn again with one more; saved', () => {
  const s = new Areas(), square = (x) => ({ points: [[x, 0, 0], [x + 1, 0, 0], [x + 1, 1, 0], [x, 1, 0]], closed: true });
  s.add(click());
  const cut = [square(0), square(3)], r = s.draw([click('m1/wall', { p: [0.5, 0.5, 0], cut, shape: true }), click('m1/wall', { p: [3.5, 0.5, 0], cut, shape: true, by: 'elements' })]);
  assert.equal(r.step.text, 'Drew A2 and A3, Formwork');
  assert.deepEqual(r.areas.map((a) => [a.id, a.type, a.shape, a.by ?? null, a.cut.length]), [['a2', 't1', true, null, 2], ['a3', 't1', true, 'elements', 2]]);
  assert.equal(s.draw([]).step, null);
  // again: a2 goes on, a3's shape is gone, one is new; its own values are not a2's
  const again = s.cut(['a2', 'a3'], [{ from: 'a2', keep: true, p: [0.4, 0.5, 0] }, { from: null, like: 'a2', p: [7.5, 0.5, 0] }], [square(0), square(7)]);
  assert.equal(again.step.text, 'Drew A4, Formwork');
  const { fresh, again: moved, parted, gone } = again.shapes, ids = (l) => l.map((a) => a.id);
  assert.deepEqual([ids(fresh), ids(moved), parted, ids(gone)], [['a4'], [], [], ['a3']], 'what the note says of the others');
  // the words for each: moved, moved with a new one, in two, taken away, a line that changes no shape
  const one = { from: 'a2', keep: true, again: true, p: [0.4, 0.5, 0] }, other = { from: 'a4', keep: true, p: [7.5, 0.5, 0] }, text = (...pieces) => { const x = s.cut(['a2', 'a4'], pieces, [square(0), square(7)]); s.undo(x.step); return x.step.text; };
  assert.equal(text(one, other), 'Drew A2 again');
  assert.equal(text(one, other, { from: null, like: 'a4', p: [9, 0.5, 0] }), 'Drew A5, Formwork, and A2 again');
  assert.equal(text(one, { ...one, keep: false, p: [0.6, 0.5, 0] }, other), 'Drew A2 again: now A2 and A6');
  assert.equal(text(other), 'Removed A2, Formwork');
  assert.equal(text({ ...one, again: false }, other), 'Drew the shapes again');
  assert.deepEqual(again.added.map((x) => [x.area.id, x.from]), [['a4', null]]);
  assert.deepEqual(s.list.map((a) => [a.id, !!a.shape, a.p[0]]), [['a1', false, 1], ['a2', true, 0.4], ['a4', true, 7.5]]);
  assert.deepEqual(new Areas(JSON.parse(JSON.stringify(s.save()))).list, s.list);
  s.undo(again.step);
  assert.deepEqual(s.list.map((a) => a.id), ['a1', 'a2', 'a3']);
  s.undo(r.step);
  assert.deepEqual(s.list.map((a) => a.id), ['a1']);
  assert.equal(new Areas({ areas: [{ ...click(), id: 'a1', type: 't1', shape: true }] }).list[0].shape, undefined, 'no shape without its lines');
});

test('own coordinates and back, in a File moved and turned', () => {
  const info = { revitOffsetMetres: [5000, -300, 12] }, frames = new Frames(info), rec = file(info);
  Object.assign(rec, { move: [3, 4, 5], rotate: 30, pivot: [5000, -300] });
  frames.place(rec);
  const p = V(1.5, 2.5, -3.5), n = V(1, 2, 3).normalize();
  const own = frames.toOwn(rec, p, n), back = frames.fromOwn(rec, own.p, own.n);
  near(back.p.distanceTo(p), 0, 1e-8);
  near(back.n.distanceTo(n), 0, 1e-12);
  assert.ok(own.p[0] > 4900, 'in the File’s own numbers');
});

test('a face marked: its numbers, its sheet 2 mm in front, one per type; again after the File moved', () => {
  const info = { revitOffsetMetres: [100, 200, 0] }, frames = new Frames(info), rec = file(info);
  frames.place(rec);
  const e = element(rec, 'm1/wall', WALL, [WINDOW], 0.2, [10, 0, -5]);
  const store = new Areas(), items = new AreaItems();
  mark(items, store, frames, e, V(10.5, 0.5, -4.8), V(0, 0, 1));
  const r = update(items, store, frames, [e]);
  assert.equal(r.made.length, 1);
  const a = items.all[0];
  assert.deepEqual(e.areas, [a]);
  assert.equal(a.key, 'm1/wall#a1');
  assert.deepEqual(a.d.params, {
    'Net area': '10.50 m²', Openings: '1.50 m²', 'Gross area': '12.00 m²', Perimeter: '19.000 m', Facing: 'Side', 'Host ID': '843064', 'Host category': 'Walls', 'Host type': 'Basic 200',
  });
  near(a.d.paramNumbers['Net area'], 10.5, 1e-5);
  assert.deepEqual([a.d.id, a.d.category, a.d.type, a.d.level, a.d.file, a.d.materials], ['A1', 'Areas', 'Formwork', 'L1', 'House', ['Concrete']]);
  const box = new THREE.Box3().setFromObject(a.obj, true);
  near(box.min.z, -4.8 + 0.002, 1e-5);
  near(box.min.x, 10, 1e-5);
  near(a.box0.max.x, 14, 1e-5);
  // where on the face the pointer is does not matter; the other side is another face
  assert.equal(items.target(items.faceAt(e, V(13.5, 2.9, -4.8), V(0, 0, 1)), 't1', V(13.5, 2.9, -4.8)).mark, a);
  assert.equal(items.target(items.faceAt(e, V(13.5, 2.9, -4.8), V(0, 0, 1)), 't2', V(13.5, 2.9, -4.8)).mark, null);
  assert.equal(items.target(items.faceAt(e, V(10.5, 0.5, -5), V(0, 0, -1)), 't1', V(10.5, 0.5, -5)).mark, null);
  assert.equal(items.faceAt(e, V(20, 0.5, -4.8), V(0, 0, 1)), null);
  // nothing changed: nothing drawn again
  assert.deepEqual(update(items, store, frames, [e]).made, []);
  // a limit for openings: counted anew, not drawn anew
  const limit = store.editType('t1', { min: 2.5 });
  assert.deepEqual(update(items, store, frames, [e]).made, []);
  assert.deepEqual(['Net area', 'Openings', 'Openings not deducted', 'Gross area'].map((k) => a.d.params[k]), ['12.00 m²', '0.00 m²', '1.50 m²', '12.00 m²']);
  near(a.m.net, 12, 1e-5);
  store.undo(limit.step);
  update(items, store, frames, [e]);
  assert.equal(a.d.params['Openings not deducted'], undefined);
  // exploded: it follows, and is measured as built
  e.offset.set(0, 0, 7);
  items.place(a);
  near(new THREE.Box3().setFromObject(a.obj, true).min.z, 2.2 + 0.002, 1e-5);
  e.offset.set(0, 0, 0);
  // the File moved and turned
  Object.assign(rec, { move: [50, 0, 3], rotate: 90, pivot: [110, 205] });
  frames.place(rec);
  rec.root.updateMatrixWorld(true);
  e.box0.setFromObject(e.obj, true);
  const m = update(items, store, frames, [e]);
  assert.equal(m.made[0], a, 'the same Area');
  near(a.d.paramNumbers['Net area'], 10.5, 1e-5);
  assert.ok(e.box0.clone().expandByScalar(0.01).containsBox(a.box0));
  // another colour: the same one in it, nothing measured or made again; not shown: absent
  store.editType('t1', { colour: '#112233' });
  store.show('t1', false);
  assert.equal(update(items, store, frames, [e]).made.length, 0);
  assert.equal(items.all[0].meshes[0].material.color.getHexString(), '112233');
  assert.equal(a.absent, true);
});

test('a big element is not worked out for a pointer passing over, until it was clicked', () => {
  const rec = file(), small = element(rec, 'm1/wall', WALL, [WINDOW], 0.2), items = new AreaItems();
  new Frames({}).place(rec);
  assert.equal(items.isHeavy(small), false);
  const big = element(rec, 'm1/big', WALL, [], 0.2, [10, 0, 0]);
  const g = big.meshes[0].geometry.toNonIndexed().getAttribute('position').array, many = new Float32Array(g.length * 4000);
  for (let i = 0; i < 4000; i++) many.set(g, i * g.length);
  big.meshes[0].geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(many, 3));
  big.meshes[0].geometry.computeVertexNormals();
  assert.equal(items.isHeavy(big), true);
  items._solid(big);
  assert.equal(items.isHeavy(big), false, 'its solid is kept');
});

test('a newer version: the wall thicker, moved, or gone; Undo', () => {
  const frames = new Frames({}), rec = file();
  frames.place(rec);
  const e = element(rec, 'm1/wall', WALL, [], 0.2);
  const store = new Areas(), items = new AreaItems();
  mark(items, store, frames, e, V(0.5, 0.5, 0.2), V(0, 0, 1));
  update(items, store, frames, [e]);
  const thick = element(file(), 'm1/wall', [[0, 0], [5, 0], [5, 3], [0, 3]], [], 0.3);
  frames.place(thick.model);
  let r = update(items, store, frames, [thick]);
  near(items.all[0].d.paramNumbers['Net area'], 15, 1e-5);
  assert.equal(items.all[0].on, thick);
  assert.deepEqual([r.made.length, r.gone.length], [1, 0]);
  const far = element(file(), 'm1/wall', WALL, [], 0.2, [30, 0, 12]);
  frames.place(far.model);
  update(items, store, frames, [far]);
  near(items.all[0].box0.min.x, 30, 1e-5);
  near(items.all[0].box0.min.z, 12.202, 1e-5);
  // the wall is gone: the Area is kept, said to be lost, and comes back with it
  r = update(items, store, frames, []);
  assert.deepEqual([r.gone.length, items.size, items.lost.map((a) => a.id)], [1, 0, ['a1']]);
  update(items, store, frames, [e]);
  assert.deepEqual([items.size, items.lost.length], [1, 0]);
  // its File taken out: not lost
  items.update(store, { element: () => undefined, toScene: null, fileHere: () => false });
  assert.deepEqual([items.size, items.lost.length], [0, 0]);
});

test('on the Part of a cut Element, and the Zone it is in', async () => {
  const frames = new Frames({}), rec = file();
  frames.place(rec);
  const e = element(rec, 'm1/wall', WALL, [], 0.2);
  const zones = [{ id: 'z1', name: 'North', kind: 'heights', from: 0, to: 1, only: null }];
  const parts = new Parts();
  await parts.update(zones, [e]);
  const low = parts.all.find((p) => p.zone === 'z1'), high = parts.all.find((p) => p.zone === null);
  const store = new Areas(), items = new AreaItems();
  mark(items, store, frames, low, V(0.5, 0.5, 0.2), V(0, 0, 1));
  mark(items, store, frames, high, V(0.5, 2, 0.2), V(0, 0, 1));
  mark(items, store, frames, e, V(0.5, 2, 0.2), V(0, 0, 1));
  update(items, store, frames, [e]);
  assert.deepEqual(items.all.map((a) => [a.key, a.d.zone ?? '', +a.d.paramNumbers['Net area'].toFixed(4)]),
    [['m1/wall~z1#a1', 'North', 4], ['m1/wall~#a2', '', 8]]);
  assert.deepEqual(items.lost.map((a) => a.id), ['a3'], 'all of the wall is marked already, on its Parts');
  // the zone taken away: the Areas of its Parts have no Part
  await parts.update([], [e]);
  update(items, store, frames, [e]);
  assert.deepEqual([items.all.map((a) => a.id), items.lost.map((a) => a.id)], [['a3'], ['a1', 'a2']]);
});

test('cut by lines: each Area its piece, clicked, drawn and measured apart; on a longer wall again; pieces come to one: counted once', () => {
  const info = { revitOffsetMetres: [100, 200, 0] }, frames = new Frames(info), rec = file(info);
  frames.place(rec);
  const e = element(rec, 'm1/wall', WALL, [WINDOW], 0.2, [10, 0, -5]);
  const store = new Areas(), items = new AreaItems(), up = V(0, 0, 1), P = (x, y) => V(x, y, -4.8);
  mark(items, store, frames, e, P(10.5, 0.5), up);
  update(items, store, frames, [e]);
  assert.deepEqual(ids(items.together(items.all[0])), ['a1']);
  // upright at 1.75 along it: through the middle of the window
  const own = (x, y) => frames.toOwn(rec, P(x, y), up).p;
  store.cut(['a1'], [{ from: 'a1', keep: true, p: own(13, 1) }, { from: 'a1', keep: false, p: own(10.2, 1) }], [{ points: [own(11.75, 0), own(11.75, 3)], closed: false }]);
  update(items, store, frames, [e]);
  const [a, b] = items.all, num = (x) => ['Net area', 'Openings'].map((k) => +x.d.paramNumbers[k].toFixed(4));
  assert.deepEqual([num(a), num(b)], [[6, 0.75], [4.5, 0.75]]);
  assert.deepEqual(ids(items.together(a)), ['a1', 'a2']);
  near(a.box0.min.x, 11.75, 1e-5);
  near(b.box0.max.x, 11.75, 1e-5);
  near(new THREE.Box3().setFromObject(a.obj, true).max.z, -4.8 + 0.002, 1e-5);
  const tris = a.meshes[0].geometry.getAttribute('position');
  let drawn = 0;
  for (let i = 0; i < tris.count; i += 3) {
    const [p, q, r] = [0, 1, 2].map((k) => V().fromBufferAttribute(tris, i + k));
    const n = q.sub(p).cross(r.sub(p));
    assert.ok(n.z > 0, 'its triangles look out of the wall');
    drawn += n.z / 2;
  }
  near(drawn, 6, 1e-4, 'the window left out of what is drawn');
  assert.equal(a.outline.length, 1);
  // what a click there does: the piece under it; one taken off is marked again as it was cut
  const at = (x, y, type = 't1') => items.target(items.faceAt(e, P(x, y), up), type, P(x, y));
  assert.deepEqual(ids([at(13, 2.9).mark, at(10.1, 2.9).mark, at(10.1, 2.9, 't2').mark]), ['a1', 'a2', null]);
  assert.equal(at(10.1, 2.9, 't2').face.piece, undefined, 'the other type: the whole face');
  store.remove(['a2']);
  update(items, store, frames, [e]);
  const free = at(10.1, 2.9);
  assert.equal(free.mark, null);
  near(free.face.area, 4.5, 1e-6);
  assert.equal(free.cut, store.get('a1').cut);
  store.add({ on: 'm1/wall', p: own(10.1, 2.9), n: frames.toOwn(rec, P(10, 1), up).n, c: store.get('a1').c, cut: free.cut });
  assert.equal(update(items, store, frames, [e]).made.length, 1, 'the other is not made again');
  assert.deepEqual(items.all.map(num), [[6, 0.75], [4.5, 0.75]]);
  // the File moved and turned: the same pieces
  Object.assign(rec, { move: [5, 0, 3], rotate: 90, pivot: [110, 205] });
  frames.place(rec);
  rec.root.updateMatrixWorld(true);
  e.box0.setFromObject(e.obj, true);
  update(items, store, frames, [e]);
  assert.deepEqual(items.all.map(num), [[6, 0.75], [4.5, 0.75]]);
  // a longer wall in a newer version: cut at the same place
  const rec2 = file(info);
  frames.place(rec2);
  const long = element(rec2, 'm1/wall', [[0, 0], [6, 0], [6, 3], [0, 3]], [WINDOW], 0.2, [10, 0, -5]);
  update(items, store, frames, [long]);
  assert.deepEqual(items.all.map(num), [[12, 0.75], [4.5, 0.75]]);
  // a short one the line does not reach: one piece, counted once
  const short = element(file(info), 'm1/wall', [[0, 0], [1.5, 0], [1.5, 3], [0, 3]], [], 0.2, [10, 0, -5]);
  frames.place(short.model);
  store.cut(['a1', 'a3'], [{ from: 'a1', keep: true, p: own2(short, 10.4) }, { from: 'a3', keep: true, p: own2(short, 10.2) }], store.get('a1').cut);
  update(items, store, frames, [short]);
  assert.deepEqual([items.all.map(num), items.lost.map((x) => x.id)], [[[4.5, 0]], ['a3']]);
  function own2(x, at) { return frames.toOwn(x.model, V(at, 1, -4.8), up).p; }
});
