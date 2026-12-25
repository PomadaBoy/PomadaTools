// Areas cut by the Elements that stand against their face, in Node: the store's choice, distance
// and steps (src/areas.js), and the parts in the scene (src/areascene.js), on test/rooms-sample.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { Areas, NEAR, notCut } from '../src/areas.js';
import { AreaItems } from '../src/areascene.js';
import { Frames } from '../src/frames.js';
import { ROOMS, box, prism } from './rooms-sample.mjs';

const V = (...a) => new THREE.Vector3(...a);
const UP = V(0, 1, 0), FRONT = V(0, 0, 1);
const round = (x) => +x.toFixed(3);
/** Whether the meshes have a spatial index, as the page makes them one after loading: each scene test runs without and with it. */
let indexed = false;
const both = (name, run) => { for (const on of [false, true]) test(on ? `${name} (with the spatial index)` : name, () => { indexed = on; run(); }); };

/** The rooms as the page keeps them, in a File; extra: more Elements, changed: other solids, by name (null: left out). */
function scene({ extra = [], changed = {} } = {}) {
  const frames = new Frames({}), rec = { key: 'm1', name: 'Rooms', info: {}, move: [0, 0, 0], rotate: 0, pivot: null, root: new THREE.Group() };
  frames.place(rec);
  const els = [...ROOMS, ...extra].map((x) => (x.name in changed ? { ...x, solid: changed[x.name] } : x)).filter((x) => x.solid).map((x) => {
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(x.solid.positions, 3)).setAttribute('normal', new THREE.BufferAttribute(x.solid.normals, 3)).setIndex([...x.solid.indices]);
    if (indexed) g.boundsTree = new MeshBVH(g, { indirect: true });
    // one of two meshes, only one with an index, as small ones are left without
    const more = x.more && new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(x.more.positions, 3)).setAttribute('normal', new THREE.BufferAttribute(x.more.normals, 3)).setIndex([...x.more.indices]);
    const obj = new THREE.Group(), mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: 'Concrete' }));
    obj.add(mesh);
    const second = more && new THREE.Mesh(more, mesh.material);
    if (second) obj.add(second);
    if (x.at) obj.applyMatrix4(x.at);
    rec.root.add(obj);
    const e = { key: `m1/${x.name}`, d: { id: 1, category: x.category, type: x.name, level: 'L1', file: 'Rooms' }, obj, meshes: [mesh, ...(second ? [second] : [])], offset: V(), model: rec };
    rec.root.updateMatrixWorld(true);
    e.box0 = new THREE.Box3().setFromObject(obj, true);
    return e;
  });
  return { frames, rec, els };
}
/** A store and its Areas on a scene: click(name, point, normal) as the page does it, now() what there is. */
function setup(first = scene()) {
  const store = new Areas(), items = new AreaItems();
  const o = { store, items, s: first, n: 0 };
  items.around = { list: () => o.s.els, now: () => String(o.n) };
  o.update = () => items.update(store, { element: (k) => o.s.els.find((e) => e.key === k), toScene: (m, p, n) => o.s.frames.fromOwn(m, p, n), toOwn: (m, p, n) => o.s.frames.toOwn(m, p, n) });
  o.swap = (s) => { o.s = s; o.n++; return o.update(); };
  o.found = (name, at, n) => { const e = o.s.els.find((x) => x.d.type === name); return items.target(items.faceAt(e, at, n), store.active, at, store); };
  o.click = (name, at, n) => {
    const t = o.found(name, at, n), { e } = { e: t.x };
    if (t.mark) { store.remove([t.mark.id]); o.update(); return t; }
    if (!t.face) return t;
    store.add({ on: e.key, ...o.s.frames.toOwn(e.model, at, n), c: o.s.frames.toOwn(e.model, e.box0.getCenter(V()), n).p, cut: t.cut, by: t.by });
    o.update();
    return t;
  };
  o.now = () => items.all.map((a) => [a.id, round(a.m.net), round(a.m.openings)]);
  o.lost = () => items.lost.map((a) => a.id);
  return o;
}

test('the store: which a click marks, how near, one or all of a face; steps, Undo, saved', () => {
  const s = new Areas();
  assert.deepEqual([s.by, s.near, s.save()], [null, NEAR, null]);
  assert.deepEqual([s.cutBy('elements'), s.cutBy('elements')], [true, false]);
  assert.deepEqual([s.save().by, s.save().near], ['elements', undefined], 'the choice is kept without any Area');
  const at = { on: 'm1/wall', p: [1, 2, 3], n: [0, 0, 1], c: [0, 0, 0] };
  s.add({ ...at, by: 'elements' });
  s.add({ ...at, by: 'elements', p: [4, 2, 3] });
  s.add({ ...at, by: 'something' });
  assert.deepEqual(s.list.map((a) => a.by), ['elements', 'elements', undefined]);
  const near = s.setNear(0.05);
  assert.match(near.step.text, /^Elements up to 0[.,]05 m away cut a face$/);
  assert.equal(s.setNear(0.05).step, null);
  for (const bad of [-1, 5.1, NaN, null]) assert.match(s.setNear(bad).error, /^Type a distance up to 5 m$/);
  assert.deepEqual(new Areas(JSON.parse(JSON.stringify(s.save()))).save(), s.save());
  assert.equal(new Areas({ ...s.save(), near: 40, by: 'x' }).near, NEAR);
  s.undo(near.step);
  assert.equal(s.near, NEAR);
  const cut = s.setBy(['a3'], 'elements', { at: { a3: [9, 9, 9] } });
  assert.equal(cut.step.text, 'A3 cut by elements');
  assert.deepEqual(s.get('a3').p, [9, 9, 9]);
  const whole = s.setBy(['a1', 'a2'], null, { drop: ['a2', 'a3'] });
  assert.equal(whole.step.text, 'A1 is the full face; A2 and A3, pieces of it, removed');
  assert.deepEqual(s.list.map((a) => [a.id, a.by]), [['a1', undefined]]);
  s.undo(whole.step);
  assert.deepEqual(s.list.map((a) => a.id), ['a1', 'a2', 'a3']);
  assert.equal(s.add(at, ['a1', 'a2']).step.text, 'Marked A4, Formwork, instead of A1 and A2');
  assert.deepEqual(s.list.map((a) => a.id), ['a3', 'a4']);
  assert.equal(s.setBy(['a9'], null).step, null);
});

both('a click marks the part of the wall it is in, or all of it; both m² known before; again: off', () => {
  const o = setup(), wall = (x, y = 0.5) => ['Long wall', V(x, y, 0), FRONT];
  let t = o.found(...wall(0.5));
  assert.deepEqual([round(t.face.area), t.by, round(t.other.area)], [31.8, null, 13.65], 'all of it, and what would be left');
  o.store.cutBy('elements');
  t = o.found(...wall(0.5));
  assert.deepEqual([round(t.face.area), t.by, round(t.other.area)], [13.65, 'elements', 31.8]);
  o.click(...wall(0.5));
  // the partition to the column 8 mm in front of it: 1.3 x 3; past the column 5.2 x 3 less the window (the pipe cuts nothing)
  o.click(...wall(6));
  o.click(...wall(7.5));
  assert.deepEqual(o.now(), [['a1', 13.65, 1.2], ['a2', 3.9, 0], ['a3', 12.6, 3]]);
  // the beam's end is no opening of the wall: a number of its own, off by the same limit
  const beam = () => { const { covered, coveredKept, kept, gross, net, openings } = o.items.all[0].m; assert.equal(round(net + openings + covered), round(gross)); return [covered, coveredKept, kept, gross].map(round); }, p = () => o.items.all[0].d.paramNumbers;
  assert.deepEqual(beam(), [0.15, 0, 0, 15]);
  assert.deepEqual([round(p()['Covered by elements']), p()['Covered not deducted'], round(p().Openings)], [0.15, undefined, 1.2]);
  const step = o.store.editType(o.store.active, { min: 0.5 });
  o.update();
  assert.deepEqual([beam(), round(o.items.all[0].m.net), round(p()['Covered not deducted'])], [[0, 0.15, 0, 15], 13.8, 0.15]);
  o.store.undo(step.step);
  o.update();
  // cut by a line through the beam's end, it is shared and still none of the openings
  const across = (x) => o.s.frames.toOwn(o.items.all[0].model, V(x, 0, 0), FRONT).p, over = (x) => o.s.frames.toOwn(o.items.all[0].model, V(x, 3, 0), FRONT).p, was = o.store.get('a1');
  const lines = o.store.cut(['a1'], [{ from: 'a1', keep: true, p: was.p }, { from: 'a1', keep: false, p: o.s.frames.toOwn(o.items.all[0].model, V(4, 0.5, 0), FRONT).p }], [{ points: [across(3), over(3)], closed: false }]);
  o.update();
  assert.deepEqual(o.items.all.filter((a) => a.whole.id === o.items.all[0].whole.id && a.lined).map((a) => [round(a.m.openings), round(a.m.covered)]), [[1.2, 0.05], [0, 0.1]]);
  o.store.undo(lines.step);
  o.update();
  assert.deepEqual(o.items.all.map((a) => [a.by, a.lined, !!a.outline]), Array(3).fill(['elements', false, true]));
  assert.equal(new Set(o.items.all.map((a) => a.whole)).size, 1, 'one face for all of its parts: cut once');
  o.store.editType('t1', { min: 2.5 });
  o.update();
  assert.deepEqual(o.now().map((x) => x[1]), [15, 3.9, 12.6], 'the small window and the beam’s end not deducted');
  // that part again: off; with the switch back all of the face, which takes the place of the parts there
  assert.equal(o.click(...wall(4.9)).mark.id, 'a1');
  o.store.cutBy(null);
  assert.deepEqual([round(o.found(...wall(0.5)).face.area), o.found(...wall(0.5)).instead], [31.8, ['a2', 'a3']]);
  o.store.use('t2');
  assert.equal(round(o.found(...wall(0.5)).face.area), 31.8, 'the other type: as chosen');
  // on the strip behind the partition (it is hidden): nothing to mark, and what covers it
  o.store.cutBy('elements');
  t = o.click(...wall(5.1));
  assert.deepEqual([t.face, t.covered.e.d.type, round(t.other.area)], [null, 'Partition', 31.8]);
  // nothing meets the other side but the pipe
  assert.equal(o.found('Long wall', V(1, 0.5, -0.3), V(0, 0, -1)).other, null);
});

both('one much bigger than the face, only an edge of it on it; one over all of it', () => {
  // across the end of the wall along (x = 20, 3 x 0.3 m): a block from 1.2 up, past it on every other side
  const o = setup(scene({ extra: [{ name: 'Block', category: 'Walls', solid: box(20, 1.2, -5, 30, 9, 5) }] }));
  o.store.cutBy('elements');
  assert.equal(round(o.found('Wall along', V(20, 0.5, 0.1), V(1, 0, 0)).face.area), 0.36);
  o.swap(scene({ extra: [{ name: 'Block', category: 'Walls', solid: box(20, -5, -5, 30, 9, 5) }] }));
  assert.equal(o.found('Wall along', V(20, 0.5, 0.1), V(1, 0, 0)).covered.e.d.type, 'Block');
});

test('a face is found once, wherever the pointer is on it: its own object; a curved one too; another in its plane is another', () => {
  const round_ = prism(Array.from({ length: 48 }, (_, i) => [30 + Math.cos((i * Math.PI) / 24), 1.5 + Math.sin((i * Math.PI) / 24)]), [], 0, 2);
  // a comb: two teeth whose ends lie in one plane
  const comb = prism([[40, 0], [45, 0], [45, 3], [44, 3], [44, 1], [41, 1], [41, 3], [40, 3]], [], 0, 0.3);
  const o = setup(scene({ extra: [{ name: 'Drum', category: 'Walls', solid: round_ }, { name: 'Comb', category: 'Walls', solid: comb }] }));
  const at = (name, p, n) => o.items.faceAt(o.s.els.find((e) => e.d.type === name), p, n);
  let made = 0;
  const find = o.items._find;
  o.items._find = function (...a) { made++; return find.apply(this, a); };
  const wall = [[0.5, 0.5, 0], [11.9, 0.1, -1e-9], [6, 2.9, 1e-7], [3, 0.2, 4e-6], [7, 1, -6e-6]].map(([x, y, z]) => at('Long wall', V(x, y, z), FRONT));
  assert.deepEqual([new Set(wall).size, made], [1, 1], 'a rounding apart: the same face');
  const drum = Array.from({ length: 48 }, (_, i) => { const a = ((i + 0.5) * Math.PI) / 24, r = Math.cos(Math.PI / 48); return at('Drum', V(30 + r * Math.cos(a), 1.5 + r * Math.sin(a), 0.7), V(Math.cos(a), Math.sin(a), 0)); });
  assert.deepEqual([drum[0].face.curved, new Set(drum).size, made], [true, 1, 2]);
  const [left, right] = [at('Comb', V(40.5, 3, 0.1), UP), at('Comb', V(44.5, 3, 0.1), UP)];
  assert.notEqual(left.face.id, right.face.id);
  assert.equal(at('Comb', V(40.2, 3, 0.2), UP), left);
  assert.equal(at('Comb', V(42, 1, 0.2), UP) === left, false);
  assert.equal(at('Long wall', V(0.5, 0.5, -0.3), V(0, 0, -1)) === wall[0], false, 'its other side');
});

both('two walls that cross: the first keeps the corner, and gives it back when it goes; two full faces both have it', () => {
  const o = setup(), along = ['Wall along', V(15, 3, 0.1), UP], north = ['Wall across', V(17.1, 3, -1), UP], south = ['Wall across', V(17.1, 3, 1), UP];
  o.click(...along);
  o.click(...south);
  assert.deepEqual(o.now(), [['a1', 1.8, 0], ['a2', 1.2, 0]], 'full faces');
  o.store.remove(['a2']);
  o.store.cutBy('elements');
  o.update();
  o.click(...south);
  o.click(...north);
  assert.deepEqual(o.now(), [['a1', 1.8, 0], ['a3', 0.51, 0], ['a4', 0.6, 0]]);
  assert.equal(o.found('Wall across', V(17.1, 3, 0.1), UP).covered.a.id, 'a1');
  // one marked on another level is not in the way
  const low = scene({ extra: [{ name: 'Slab', category: 'Floors', solid: box(13, -0.2, -3, 21, 0, 3) }] }), p = setup(low);
  p.click('Slab', V(13.5, 0, 2), UP);
  p.store.cutBy('elements');
  assert.equal(round(p.found('Wall along', V(15, 3, 0.1), UP).face.area), 1.8);
  // another type has a corner of its own
  o.store.use('t2');
  assert.equal(round(o.found(...south).face.area), 1.2);
  const gone = o.store.remove(['a1']);
  o.update();
  assert.deepEqual([o.now(), o.lost()], [[['a3', 1.2, 0]], ['a4']], 'all of it one again: counted once');
  o.store.undo(gone.step);
  o.update();
  assert.deepEqual([o.now().length, o.lost()], [3, []]);
});

both('lines on a part: only it is cut; the lines and what stands against it both kept', () => {
  const o = setup();
  o.store.cutBy('elements');
  o.click('Long wall', V(6, 0.5, 0), FRONT);
  o.click('Long wall', V(7.5, 0.5, 0), FRONT);
  const own = (x, y) => o.s.frames.toOwn(o.s.rec, V(x, y, 0), FRONT).p;
  o.store.cut(['a1'], [{ from: 'a1', keep: true, p: own(6, 0.3) }, { from: 'a1', keep: false, p: own(6, 2.5) }], [{ points: [own(5.2, 0.8), own(6.5, 0.8)], closed: false }]);
  o.update();
  assert.deepEqual(o.now(), [['a1', 1.04, 0], ['a3', 2.86, 0], ['a2', 12.6, 3]]);
  const [a, b, c] = o.items.all;
  assert.deepEqual([o.items.together(a).map((x) => x.id), o.items.together(c).map((x) => x.id), round(b.base.area), b.lined], [['a1', 'a3'], ['a2'], 3.9, true]);
  // the upper one off, and marked again with a click: that piece
  o.store.remove(['a3']);
  o.update();
  const t = o.found('Long wall', V(6, 2.7, 0), FRONT);
  assert.deepEqual([round(t.face.area), t.by, t.cut === o.store.get('a1').cut], [2.86, 'elements', true]);
  // all of the face: its lines go on across it
  o.store.setBy(['a1'], null, { drop: ['a2'] });
  o.update();
  assert.deepEqual(o.now(), [['a1', 9.6, 0]]);
});

both('how near; the model changed: cut again, what changed is told until seen; nothing changed: nothing made again', () => {
  const o = setup();
  o.store.cutBy('elements');
  o.click('Long wall', V(6, 0.5, 0), FRONT);
  o.click('Wall along', V(15, 3, 0.1), UP);
  assert.deepEqual(o.update().made.length, 0);
  const near = o.store.setNear(0.005);
  o.update();
  assert.deepEqual(o.now()[0], ['a1', 17.4, 3], 'the column is too far: up to the wall’s end');
  assert.equal(o.items.changed.size, 0, 'the reader’s own change is not told');
  o.store.undo(near.step);
  o.update();
  assert.deepEqual(o.now()[0], ['a1', 3.9, 0]);
  // a newer version: the partition a metre nearer
  const r = o.swap(scene({ changed: { Partition: box(4, 0, 0, 4.2, 3, 4) } }));
  assert.equal(r.made.length, 2);
  assert.deepEqual(o.now(), [['a1', 6.9, 0], ['a2', 1.8, 0]]);
  assert.deepEqual([...o.items.changed].map(([id, x]) => [id, round(x.was), round(x.now)]), [['a1', 3.9, 6.9]]);
  // the column gone too
  o.swap(scene({ changed: { Partition: box(4, 0, 0, 4.2, 3, 4), Column: null } }));
  assert.deepEqual([...o.items.changed].map(([id, x]) => [id, round(x.was), round(x.now)]), [['a1', 3.9, 20.4]]);
  o.swap(scene());
  assert.equal(o.items.changed.size, 0, 'as it was');
  // the partition over all of what was marked: not counted
  o.swap(scene({ changed: { Partition: box(5, 0, 0, 7, 3, 4) } }));
  assert.deepEqual([o.now().map((x) => x[0]), o.lost()], [['a2'], ['a1']]);
});

both('what covers a face as it stands in the scene: turned, mirrored, exploded; on a Part its own Element does not', () => {
  // a box 0.4 x 0.4 through the wall along's front at 15..15.4, 1..1.4, made by a mirroring matrix, and one turned by 30°
  const mirrored = new THREE.Matrix4().makeScale(-1, 1, 1).setPosition(15.4, 1, 0), turned = new THREE.Matrix4().makeRotationY(Math.PI / 6).setPosition(19, 1, 0.3);
  const o = setup(scene({ extra: [
    { name: 'Mirrored', category: 'Structural Framing', solid: box(0, 0, 0, 0.4, 0.4, 1), at: mirrored },
    { name: 'Turned', category: 'Structural Framing', solid: box(0, 0, -1, 0.3, 0.4, 1), at: turned },
    { name: 'Two', category: 'Structural Framing', solid: box(15, 2, 0.1, 15.5, 2.5, 1), more: box(15.3, 2, 0.2, 15.8, 2.5, 1.2) },
  ] }));
  o.store.cutBy('elements');
  const spot = 0.4 * (0.3 / Math.cos(Math.PI / 6));
  o.click('Wall along', V(14.5, 0.5, 0.3), FRONT);
  o.click('Wall along', V(17.8, 0.5, 0.3), FRONT);
  assert.deepEqual(o.now(), [['a1', 9 - 0.16 - 0.4, 0], ['a2', round(2.7 * 3 - spot), 0]]);
  // exploded: measured as built
  const e = o.s.els.find((x) => x.d.type === 'Mirrored');
  e.offset.set(0, 5, 0);
  e.obj.position.y += 5;
  e.obj.updateMatrixWorld(true);
  o.n++;
  o.update();
  assert.deepEqual([o.now()[0], round(o.items.all[0].m.covered)], [['a1', 9 - 0.16 - 0.4, 0], 0.56]);
  // a Part of the wall: the rest of the wall is not against it
  const wall = o.s.els.find((x) => x.d.type === 'Wall along');
  const part = { ...wall, key: `${wall.key}~z1`, part: true, of: wall, zone: 'z1' }, at = V(14.5, 0.5, 0.3);
  assert.equal(round(o.items.target(o.items.faceAt(part, at, FRONT), 't2', at, { by: 'elements' }).face.area), 8.44);
  // nor where the Element was cut in two: the end of a pour is a face to put formwork on
  const half = scene({ extra: [{ name: 'Half', category: 'Walls', solid: box(14, 0, 0, 16, 3, 0.3) }] }).els.find((x) => x.d.type === 'Half');
  const end = V(16, 1, 0.1), pour = { ...half, key: `${wall.key}~z2`, part: true, of: wall, zone: 'z2' };
  assert.equal(round(o.items.target(o.items.faceAt(pour, end, V(1, 0, 0)), 't2', end, { by: 'elements' }).face.area), 0.9);
});

both('a shape and Cut by elements: the piece its middle is in, or the biggest where a wall covers that; back: what is in the shape, not the others on the face', () => {
  const o = setup(), e = o.s.els.find((x) => x.d.type === 'Long wall'), own = (x, y) => o.s.frames.toOwn(e.model, V(x, y, 0), FRONT).p;
  const ring = (x0, y0, x1, y1) => ({ points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((q) => own(...q)), closed: true });
  const draw = (at, cut, by) => { const r = o.store.draw([{ on: e.key, p: own(...at), n: o.s.frames.toOwn(e.model, V(0, 0, 0), FRONT).n, c: o.s.frames.toOwn(e.model, e.box0.getCenter(V()), FRONT).p, cut, shape: true, by }]); o.update(); return r.areas[0]; };
  const mark = (id) => o.items.marks.find((m) => m.id === id);
  // over the partition (5 to 5.2 m), its middle under it: 1 x 2 m left of it, 1.2 x 2 right
  const over = [ring(4, 0, 6.4, 2)], cut = o.items;
  draw([5.1, 1], over);
  draw([3.5, 0.5], [ring(3, 0, 3.9, 1)], 'elements');
  assert.deepEqual(o.now(), [['a1', 4.8, 0], ['a2', 0.9, 0]]);
  assert.equal(round(cut.cutOf(mark('a1'), NEAR).area), 2.4);
  // its middle beside it: that piece, though the smaller
  draw([4.5, 1], [ring(4, 0, 6.4, 2.1)]);
  assert.equal(round(cut.cutOf(mark('a3'), NEAR).area), 2.1);
  // on both sides of the partition an Area of one shape, and another shape: full again, the shape's own only
  o.store.remove(['a1', 'a3']);
  draw([4.5, 1], over, 'elements');
  draw([6, 1], over, 'elements');
  assert.deepEqual(o.now().map((x) => x.slice(0, 2)), [['a2', 0.9], ['a4', 2], ['a5', 2.4]]);
  const takes = (id) => cut.fullOf({ id }, o.store.list.map((a) => (a.id === id ? notCut(a) : a))).took.map((m) => m.id);
  assert.deepEqual(['a4', 'a5', 'a2'].map(takes), [['a5'], ['a4'], []]);
  // one with no lines: all there is on the face
  o.store.add({ on: e.key, p: own(0.5, 0.5), n: o.s.frames.toOwn(e.model, V(0, 0, 0), FRONT).n, c: o.s.frames.toOwn(e.model, e.box0.getCenter(V()), FRONT).p, by: 'elements' });
  o.update();
  const all = o.items.marks.at(-1);
  assert.deepEqual(takes(all.id), ['a2', 'a4', 'a5']);
  // nothing left of it
  const under = draw([5.1, 1], [ring(5.02, 0.5, 5.18, 1.5)]);
  assert.equal(cut.cutOf(mark(under.id), NEAR), null);
});
