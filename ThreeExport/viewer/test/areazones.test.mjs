// Areas split at the Zones, in Node: the store's switch and steps (src/areas.js), and the pieces in
// the scene (src/areascene.js, src/zonecut.js) on the Parts the Zones make (src/partscene.js): they
// add up to the face, openings and all, and follow the Zones. Walls: test/rooms-sample.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Areas, areaKey, pieceKey } from '../src/areas.js';
import { AreaItems } from '../src/areascene.js';
import { Frames } from '../src/frames.js';
import { Parts, asBuiltSolid } from '../src/partscene.js';
import { Zones, zoneCells } from '../src/zones.js';
import { gapsIn, ringShares, splitFlat } from '../src/zonecut.js';
import { faceOf, sketchPieces, sketchPlane, to2, to3, triangles } from '../src/sketch.js';
import * as card from './areas-card.mjs';
import { ROOMS, box, prism } from './rooms-sample.mjs';

const V = (...a) => new THREE.Vector3(...a);
const FRONT = V(0, 0, 1), round = (x) => +x.toFixed(3);
const click = (more = {}) => ({ on: 'm1/wall', p: [1, 2, 3], n: [0, 0, 1], c: [0, 0, 0], ...more });
const heights = (from, to, more = {}) => ({ kind: 'heights', from, to, ...more });
const boxZone = (min, max) => ({ kind: 'box', min, max, angle: 0 });

test('the store: which a click marks, one split or whole; a piece taken off and put back; steps, Undo, saved', () => {
  const s = new Areas();
  assert.deepEqual([s.splitBy(true), s.splitBy(true), s.split], [true, false, true]);
  assert.deepEqual([s.save().split, new Areas(s.save()).split], [true, true], 'kept in the file');
  const a = s.add(click({ split: true })).area, b = s.add(click()).area, c = s.add(click({ part: 'z1', split: true })).area;
  assert.deepEqual([a.split, b.split, c.split], [true, undefined, undefined], 'one on a Part is in one Zone already');
  assert.deepEqual([areaKey(a), pieceKey(a, 'z2'), pieceKey(a, '')], ['m1/wall#a1', 'm1/wall~z2#a1', 'm1/wall~#a1']);
  const both = s.setSplit(['a1', 'a2', 'a3'], true);
  assert.equal(both.step.text, 'A2 split at the zones');
  assert.equal(s.setSplit(['a3'], true).step, null);
  // one piece, then the last two of it
  const one = s.takeOff([{ id: 'a1', zone: 'z1', name: 'North', all: ['z1', 'z2', ''] }]);
  assert.equal(one.step.text, 'Removed A1 in North, Formwork');
  assert.deepEqual(s.get('a1').not, ['z1']);
  assert.equal(s.takeOff([{ id: 'a1', zone: '', name: '(no zone)', all: ['z2', ''] }]).step.text, 'Removed A1 in (no zone), Formwork');
  assert.deepEqual(new Areas(JSON.parse(JSON.stringify(s.save()))).list, s.list);
  assert.deepEqual([s.save(null, ['z2']).areas[0].not, s.save(null, ['z1', 'z2']).areas[0].not], [[''], ['z1', '']], 'a Zone that is gone is forgotten: a new one may get its id');
  const last = s.takeOff([{ id: 'a1', zone: 'z2', name: 'South', all: ['z2'] }]);
  assert.equal(last.step.text, 'Removed A1, Formwork');
  s.undo(last.step);
  assert.equal(s.putBack('a1', 'z1', 'North').step.text, 'Marked A1 in North again, Formwork');
  assert.deepEqual(s.get('a1').not, ['']);
  assert.equal(s.putBack('a1', 'z1').step, null);
  // several at once: pieces, a whole one
  const more = s.takeOff([{ id: 'a1', zone: 'z1', all: ['z1', 'z2'] }, { id: 'a2', zone: 'z1', all: ['z1'] }, { id: 'a3', zone: null }]);
  assert.equal(more.step.text, 'Removed 3 areas');
  assert.deepEqual(s.list.map((x) => [x.id, x.not]), [['a1', ['', 'z1']]]);
  const whole = s.setSplit(['a1'], false);
  assert.equal(whole.step.text, 'A1 is whole again');
  assert.deepEqual([s.get('a1').split, s.get('a1').not], [undefined, undefined]);
  s.undo(whole.step);
  s.undo(more.step);
  assert.deepEqual(s.list.map((x) => x.id), ['a1', 'a2', 'a3']);
  assert.equal(new Areas({ areas: [{ ...click(), id: 'a1', type: 't1', split: true, not: ['z1', 7, 'x', '', 'z1'] }] }).list[0].not.join(), 'z1,');
});

/** An Element of the page, of a solid. */
function element(rec, name, category, solid) {
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(solid.positions, 3)).setAttribute('normal', new THREE.BufferAttribute(solid.normals, 3)).setIndex([...solid.indices]);
  const obj = new THREE.Group(), mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: 'Concrete' }));
  obj.add(mesh);
  rec.root.add(obj);
  rec.root.updateMatrixWorld(true);
  const e = { key: `m1/${name}`, d: { id: 7, category, type: name, level: 'L1', file: 'Rooms' }, obj, meshes: [mesh], offset: V(), model: rec };
  e.box0 = new THREE.Box3().setFromObject(obj, true);
  return e;
}
/** The rooms (and more) with Zones over them: cut(specs) puts other Zones there; click and at as the page does them. */
async function scene(specs, extra = []) {
  const frames = new Frames({}), rec = { key: 'm1', name: 'Rooms', info: {}, move: [0, 0, 0], rotate: 0, pivot: null, root: new THREE.Group() };
  frames.place(rec);
  const els = [...ROOMS, ...extra].map((x) => element(rec, x.name, x.category, x.solid));
  const store = new Areas(), items = new AreaItems(), parts = new Parts(), o = { store, items, parts, els };
  items.around = { list: () => els, now: () => '' };
  items.zonesOf = (e, c) => o.zones.list.filter((z) => !z.only || z.only.includes(e.key)).map((z) => ({ id: z.id, cells: zoneCells(z).map((cell) => cell.map(({ n, d }) => ({ n, d: d - n[0] * c.x - n[1] * c.y - n[2] * c.z }))) }));
  o.of = (name) => els.find((e) => e.d.type === name);
  o.part = (name, zone) => o.of(name).parts.find((p) => (p.zone ?? '') === zone);
  o.update = () => items.update(store, { element: (k) => els.find((e) => e.key === k), toScene: (m, p, n) => frames.fromOwn(m, p, n), toOwn: (m, p, n) => frames.toOwn(m, p, n), zoneName: (id) => o.zones.get(id)?.name ?? '' });
  o.cut = async (list) => { o.zones = new Zones(); o.zones.add(list); await parts.update(o.zones.list, els); return o.update(); };
  o.at = (x, p, n = FRONT, host = store.split) => { const f = items.faceAt(x, p, n); return items.target(host ? items.hostFace(f, p, n) : f, store.active, p, store); };
  o.click = (x, p, n = FRONT, more = {}) => {
    const t = o.at(x, p, n), of = t.x.of ?? t.x;
    const r = store.add({ on: of.key, part: t.x.part ? t.x.zone ?? '' : null, ...frames.toOwn(rec, p, n), c: frames.toOwn(rec, of.box0.getCenter(V()), n).p, cut: t.cut, by: t.by, split: store.split, ...more }, t.instead);
    o.update();
    return r.area;
  };
  /** [the Area, its Zone's name, net, openings, not deducted] of each piece. */
  o.now = () => items.all.map((a) => [a.id, a.d.zone ?? '', round(a.m.net), round(a.m.openings), round(a.m.kept)]);
  o.own = (x, y, z = 0) => frames.toOwn(rec, V(x, y, z), FRONT).p;
  await o.cut(specs);
  return o;
}
const wall = 'Long wall';   // its front 12 x 3 m, windows (1, 1)-(2.2, 2) and (8, 1)-(10, 2.5)
/** How much the triangles drawn have (m²), and that they look out along n. */
function drawn(a, n = FRONT) {
  const p = a.meshes[0].geometry.getAttribute('position');
  let sum = 0;
  for (let i = 0; i < p.count; i += 3) {
    const [u, v, w] = [0, 1, 2].map((k) => V().fromBufferAttribute(p, i + k)), c = v.sub(u).cross(w.sub(u));
    if (n) assert.ok(c.dot(n) > 0, 'its triangles look out of the face');
    sum += c.length() / 2;
  }
  return sum;
}

test('one face in two Zones: a piece in each, windows divided with it; the limit by the size of the whole window', async () => {
  const o = await scene([heights(0, 1.5)]);
  o.store.splitBy(true);
  o.click(o.part(wall, 'z1'), V(0.5, 0.5, 0));
  assert.deepEqual(o.now(), [['a1', 'Zone 1', 16.4, 1.6, 0], ['a1', '', 15.4, 2.6, 0]]);
  const [low, high] = o.items.all;
  assert.deepEqual([low.key, high.key], ['m1/Long wall~z1#a1', 'm1/Long wall~#a1']);
  assert.deepEqual([low.on, high.on].map((p) => p.key), ['m1/Long wall~z1', 'm1/Long wall~'], 'each on its Part: hidden and isolated with it');
  assert.deepEqual([low.of.key, low.split, low.zoneId, high.zoneId, low.d.id, low.d.item, high.d.item], ['m1/Long wall', true, 'z1', '', 'A1', 'A1 · Zone 1', 'A1 · (no zone)']);
  assert.ok(Math.abs(drawn(low) - 16.4) < 1e-4 && Math.abs(drawn(high) - 15.4) < 1e-4);
  assert.deepEqual([low, high].map((a) => [round(a.box0.min.y), round(a.box0.max.y), a.outline.length]), [[0, 1.5, 1], [1.5, 3, 1]]);
  assert.equal(o.items.marks.length, 1);
  assert.deepEqual(o.of(wall).areas.map((a) => a.key), [low.key, high.key]);
  // openings under 1.5 m² stay in: the small window's halves, 0.6 each, by its 1.2; the big one's halves do not, though 1.0 is less
  o.store.editType('t1', { min: 1.5 });
  assert.equal(o.update().made.length, 0);
  assert.deepEqual(o.now(), [['a1', 'Zone 1', 17, 1, 0.6], ['a1', '', 16, 2, 0.6]]);
  // clicked on a Part, not split: the same numbers
  o.store.splitBy(false);
  o.store.remove(['a1']);
  o.update();
  o.click(o.part(wall, 'z1'), V(0.5, 0.5, 0));
  o.click(o.part(wall, ''), V(0.5, 2.5, 0));
  assert.deepEqual(o.now(), [['a2', 'Zone 1', 17, 1, 0.6], ['a3', '', 16, 2, 0.6]]);
});

test('a Zone in the middle of a face is no opening of the rest; one in two places of it is one piece', async () => {
  const o = await scene([boxZone([4, 1, -1], [7, 2, 1])]);
  o.store.splitBy(true);
  o.click(o.part(wall, ''), V(0.5, 0.5, 0));
  assert.deepEqual(o.now(), [['a1', 'Zone 1', 3, 0, 0], ['a1', '', 28.8, 4.2, 0]]);
  o.store.splitBy(false);
  o.store.remove(['a1']);
  o.update();
  o.click(o.part(wall, ''), V(0.5, 0.5, 0));
  assert.deepEqual(o.now(), [['a2', '', 28.8, 4.2, 0]]);
  // drawn in plan: two legs across the wall, joined in front of it
  const legs = [[1, -0.5], [2, -0.5], [2, 1], [4, 1], [4, -0.5], [5, -0.5], [5, 2], [1, 2]];
  o.store.remove(['a2']);
  o.store.splitBy(true);
  await o.cut([{ kind: 'sketch', plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1] }, outline: legs, holes: [], sketch: 'Sketch 1' }]);
  o.click(o.part(wall, 'z1'), V(4.5, 0.5, 0));
  assert.deepEqual(o.now(), [['a3', 'Zone 1', 5, 1, 0], ['a3', '', 26.8, 3.2, 0]]);
  const [a] = o.items.all;
  assert.ok(Math.abs(drawn(a) - 5) < 1e-4);
  assert.deepEqual([1.5, 4.5, 3].map((x) => o.at(o.of(wall), V(x, 0.5, 0)).mark?.zoneId), ['z1', 'z1', ''], 'found on both');
  // one leg clicked, not split; over and under the window, as wide as the other: it counts once
  o.store.splitBy(false);
  o.store.remove(['a3']);
  o.update();
  o.click(o.part(wall, 'z1'), V(4.5, 0.5, 0));
  o.click(o.part(wall, 'z1'), V(1.5, 0.5, 0));
  o.click(o.part(wall, 'z1'), V(1.5, 2.5, 0));
  assert.deepEqual(o.now().map((x) => x[2]), [3, 1, 1]);
  assert.deepEqual(o.now().map((x) => x[3]).sort(), [0, 0, 1]);
  o.store.editType('t1', { min: 1.3 });
  o.update();
  assert.equal(o.now().reduce((t, x) => t + x[2], 0), 6);
  o.store.editType('t1', { min: null });
});

test('cut by lines, a shape, the part Elements leave: each split after that; Zones that overlap: the first', async () => {
  const o = await scene([heights(0, 1.5), heights(1, 2)]);
  o.store.splitBy(true);
  const ring = [[0, 0], [3, 0], [3, 2.5], [0, 2.5]].map((q) => o.own(...q)), cut = [{ points: ring, closed: true }];
  o.click(o.of(wall), V(0.5, 0.5, 0), FRONT, { cut, shape: true });
  // 3 x 2.5 less the window: up to 1.5 m, to 2 m, above
  assert.deepEqual(o.now(), [['a1', 'Zone 1', 3.9, 0.6, 0], ['a1', 'Zone 2', 0.9, 0.6, 0], ['a1', '', 1.5, 0, 0]]);
  assert.ok(o.items.all.every((a) => a.shape && a.lined));
  o.store.use('t2');
  o.store.cutBy('elements');
  // the part left of the partition, less the beam's end above 2.5
  o.click(o.of(wall), V(0.5, 0.5, 0));
  assert.deepEqual(o.now().slice(3), [['a2', 'Zone 1', 6.9, 0.6, 0], ['a2', 'Zone 2', 1.9, 0.6, 0], ['a2', '', 4.85, 0, 0]]);
  assert.deepEqual(o.items.all.slice(3).map((a) => round(a.m.covered)), [0, 0, 0.15]);
  // whole again, and the marks are what drawing and cutting go on with
  o.store.setSplit(['a1', 'a2'], false);
  o.update();
  assert.deepEqual(o.now(), [['a1', '', 6.3, 1.2, 0], ['a2', '', 13.65, 1.2, 0]]);
  assert.deepEqual(o.items.all.map((a) => [a.key, a.split, !!a.mark.pieces]), [['m1/Long wall#a1', false, false], ['m1/Long wall#a2', false, false]]);
});

test('the Zones changed: cut again, only what changed drawn again; gone: whole; moved, hidden pieces stay off', async () => {
  const o = await scene([heights(0, 1.5)]);
  o.store.splitBy(true);
  o.click(o.of(wall), V(0.5, 0.5, 0));
  assert.equal(o.update().made.length, 0, 'nothing changed: nothing drawn again');
  o.zones.rename('z1', 'Pour 1');
  o.parts.rename(o.zones.list);
  assert.deepEqual([o.update().made.length, o.items.all[0].d.zone], [0, 'Pour 1']);
  let r = await o.cut([heights(0, 1.5), heights(1.5, 2.5)]);
  assert.deepEqual(o.now(), [['a1', 'Zone 1', 16.4, 1.6, 0], ['a1', 'Zone 2', 9.4, 2.6, 0], ['a1', '', 6, 0, 0]]);
  r = await o.cut([]);
  assert.deepEqual([o.now(), r.gone.length, o.items.all[0].key], [[['a1', '', 31.8, 4.2, 0]], 3, 'm1/Long wall#a1']);
  await o.cut([heights(-1, 9)]);
  assert.deepEqual(o.now(), [['a1', 'Zone 1', 31.8, 4.2, 0]], 'all of it in one');
  // other Zones and other Files at once: the Area as a whole is as big as it was
  o.items.around.now = () => 'more files';
  await o.cut([heights(0, 1), heights(1, 9)]);
  assert.equal(o.items.changed.size, 0);
  o.store.takeOff([{ id: 'a1', zone: 'z1', all: ['z1', 'z2'] }]);
  o.update();
  assert.deepEqual(o.now(), [['a1', 'Zone 2', 19.8, 4.2, 0]]);
  const t = o.at(o.of(wall), V(0.5, 0.5, 0));
  assert.deepEqual([t.mark?.key ?? null, t.back, round(t.face.area)], [null, { id: 'a1', zone: 'z1' }, 12], 'a click there puts it back');
  await o.cut([heights(0, 1), heights(1, 2)]);
  assert.deepEqual(o.now().map((x) => x[1]), ['Zone 2', '']);
  o.store.putBack('a1', 'z1');
  o.update();
  assert.equal(round(o.items.all.reduce((s, a) => s + a.m.net, 0)), 31.8);
  // a piece taken off and nothing else left there: said, not lost silently
  o.store.takeOff([{ id: 'a1', zone: 'z1', all: ['z1', 'z2', ''] }]);
  await o.cut([heights(-1, 9)]);
  assert.deepEqual([o.now(), o.items.lost.map((a) => a.id)], [[], ['a1']]);
});

test('marked on all of the Element or on its Parts: never twice', async () => {
  const o = await scene([heights(0, 1.5)]), low = o.part(wall, 'z1'), high = o.part(wall, ''), p = V(0.5, 0.5, 0), q = V(0.5, 2.5, 0);
  o.click(low, p);
  assert.deepEqual([o.at(low, p).mark?.id, o.at(high, q).mark?.id, o.at(o.of(wall), p).mark?.id], ['a1', undefined, 'a1']);
  // all of it, split or not, takes the place of those on its Parts; not the ones behind
  o.click(low, V(0.5, 0.5, -0.3), V(0, 0, -1));
  assert.deepEqual(o.at(o.of(wall), q).instead, ['a1']);
  assert.deepEqual(o.at(high, q, FRONT, true).instead, ['a1'], 'a Part clicked with split on: its Element');
  o.store.splitBy(true);
  o.click(high, q);
  assert.deepEqual(o.now().map((x) => x.slice(0, 2)), [['a2', 'Zone 1'], ['a3', 'Zone 1'], ['a3', '']]);
  // split off again: the Parts of it are marked already, by all of it
  o.store.splitBy(false);
  assert.deepEqual([o.at(low, p).mark?.key, o.at(high, q).mark?.key], ['m1/Long wall~z1#a3', 'm1/Long wall~#a3']);
  o.store.setSplit(['a3'], false);
  o.update();
  assert.deepEqual([o.at(low, p).mark?.key, o.at(high, q).mark?.key], ['m1/Long wall#a3', 'm1/Long wall#a3']);
  // where the wall was cut the Part has a face its Element has not: it stays the Part's
  const up = V(0, 1, 0), top = V(0.5, 1.5, -0.15), f = o.items.faceAt(low, top, up);
  assert.ok(o.items.hostFace(f, top, up) === f);
  assert.equal(round(f.face.area), 0.3, 'up to the window');
});

/** A round column of n strips, radius r, height h, its ends flat; hole: strips [from, to) open between two heights. */
function column(n, r, h, hole = null) {
  const pos = [], nor = [], at = (i, y) => [r * Math.cos((2 * Math.PI * i) / n), y, -r * Math.sin((2 * Math.PI * i) / n)];
  const quad = (i, y0, y1) => {
    const a = at(i, y0), b = at(i + 1, y0), c = at(i + 1, y1), d = at(i, y1), m = (2 * Math.PI * (i + 0.5)) / n;
    for (const p of [a, b, c, a, c, d]) { pos.push(...p); nor.push(Math.cos(m), 0, -Math.sin(m)); }
  };
  for (let i = 0; i < n; i++) {
    if (hole && i >= hole.from && i < hole.to) { quad(i, 0, hole.y0); quad(i, hole.y1, h); } else if (hole) { quad(i, 0, hole.y0); quad(i, hole.y0, hole.y1); quad(i, hole.y1, h); } else quad(i, 0, h);
    pos.push(0, h, 0, ...at(i, h), ...at(i + 1, h), 0, 0, 0, ...at(i + 1, 0), ...at(i, 0));
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0);
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(nor), indices: Uint32Array.from({ length: pos.length / 3 }, (_, i) => i) };
}
const strip = (n, r) => 2 * r * Math.sin(Math.PI / n);

/** The slab with its top of these triangles, corners [x, z] in any order, all else as it is. */
function topped(tris) {
  const { positions: p, normals: n } = card.slab.solid, pos = [], nor = [];
  for (let i = 0; i < p.length; i += 9) if (n[i + 1] < 0.5) { pos.push(...p.slice(i, i + 9)); nor.push(...n.slice(i, i + 9)); }
  for (const [a, b, c] of tris) for (const [x, z] of (b[0] - a[0]) * (c[1] - a[1]) < (b[1] - a[1]) * (c[0] - a[0]) ? [a, b, c] : [a, c, b]) { pos.push(x, 2, z); nor.push(0, 1, 0); }
  return { ...card.slab, solid: { positions: Float32Array.from(pos), normals: Float32Array.from(nor), indices: Uint32Array.from(Array.from({ length: pos.length / 3 }, (_, i) => i)) } };
}

test('a point asked for right on the line between two triangles is on their Part, whatever the order of their corners: a click, a shape drawn, a Zone moved, saved and opened again', async () => {
  const SPLIT = { by: null, split: true }, from = (t, k) => t.map((_, i) => t[(i + k) % 3]), sizes = (o) => o.now().map((x) => x.slice(0, 2)), over = [card.zone(-1, 7, 4, 11)];
  const tops = [0, 1, 2].flatMap((i) => [0, 1, 2].map((k) => [from([[10, 0], [0, 0], [0, 10]], i), from([[0, 10], [10, 10], [10, 0]], k)]));
  for (const tris of tops) {
    const what = JSON.stringify(tris), o = await card.scene([topped(tris)], over);
    o.click(5, 5, SPLIT);
    assert.deepEqual(sizes(o), [['a1 z1', 42], ['a1 -', 58]], what);
    o.draw([7, 2], [card.rect(6.8, 0.9, 8.3, 3.1)], SPLIT);
    const then = [['a1 z1', 42], ['a1 -', 54.7], ['a2 -', 3.3]], again = await card.scene([topped(tris)], over, o.saved());
    assert.deepEqual([sizes(o), sizes(again)], [then, then], what);
    for (const c of [o, again]) {
      await c.divide([card.zone(-1, 6, 4, 11)]);
      assert.deepEqual(sizes(c), [['a1 z1', 36], ['a1 -', 60.7], ['a2 -', 3.3]], what);
      await c.divide(over);
      assert.deepEqual(sizes(c), then, what);
    }
  }
});

test('how far beside its triangles a point is still on a Part: a hundredth of a millimetre, for a small one and a big one alike', () => {
  const plane = { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] };
  for (const size of [0.02, 1, 500]) {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, size, 0, 0, 0, size, 0]), 3))), { has } = new AreaItems()._lying({ meshes: [mesh], offset: V(), zone: 'z1' }, plane, V());
    const beside = (d) => [[size / 3, -d], [-d, size / 3], [size / 2 + d * Math.SQRT1_2, size / 2 + d * Math.SQRT1_2]].map(has);
    assert.deepEqual([beside(0), beside(9e-6), beside(1.2e-5)], [[true, true, true], [true, true, true], [false, false, false]], `${size} m`);
  }
});

test('a curved face: a round column in three pours; a hole in it divided too', async () => {
  const o = await scene([heights(0, 1), heights(1, 2.5)], [{ name: 'Round', category: 'Structural Columns', solid: column(24, 0.5, 4) }]), e = o.of('Round'), round1 = 24 * strip(24, 0.5);
  const m = Math.PI / 24, n = V(Math.cos(m), 0, -Math.sin(m)), on = (y) => n.clone().multiplyScalar(0.5 * Math.cos(m)).setY(y);
  o.store.splitBy(true);
  o.click(e, on(3), n);
  assert.deepEqual(o.now(), [['a1', 'Zone 1', round(round1), 0, 0], ['a1', 'Zone 2', round(1.5 * round1), 0, 0], ['a1', '', round(1.5 * round1), 0, 0]]);
  assert.ok(o.items.all.every((a) => a.face.curved && a.outline.length === 1 && a.d.params.Facing === 'Side'));
  for (const a of o.items.all) assert.ok(Math.abs(drawn(a, null) - a.m.net) < 1e-4);
  assert.deepEqual(o.items.all.map((a) => [round(a.box0.min.y), round(a.box0.max.y)]), [[0, 1], [1, 2.5], [2.5, 4]]);
  assert.deepEqual([0.5, 2, 3.5].map((y) => o.at(e, on(y), n).mark?.zoneId), ['z1', 'z2', '']);
  // a click on one of its Parts, split off: there already
  o.store.splitBy(false);
  assert.equal(o.at(o.part('Round', 'z2'), on(2), n).mark?.zoneId, 'z2');
  // one marked on a Part goes when all of the column is
  o.store.remove(['a1']);
  o.update();
  o.click(o.part('Round', 'z2'), on(2), n);
  assert.deepEqual(o.at(e, on(3), n).instead, ['a2']);

  // four strips open from 0.5 to 2 m: a third of that in the first pour
  const w = await scene([heights(0, 1)], [{ name: 'Round', category: 'Structural Columns', solid: column(24, 0.5, 4, { from: 6, to: 10, y0: 0.5, y1: 2 }) }]);
  w.store.splitBy(true);
  w.click(w.of('Round'), on(3), n);
  // a hole in a curve is as big as the curve there would be: with it the face has all of its round
  const s = strip(24, 0.5), across = 4 * s;
  assert.deepEqual(w.now(), [['a1', 'Zone 1', round(24 * s - 4 * s * 0.5), round(across * 0.5), 0], ['a1', '', round(3 * 24 * s - 4 * s), round(across), 0]]);
  w.store.editType('t1', { min: 0.8 });   // the whole hole is 0.78 m²
  w.update();
  assert.deepEqual(w.now().map((x) => x[4]), [round(across * 0.5), round(across)]);
  w.store.editType('t1', { min: 0.7 });
  w.update();
  assert.deepEqual(w.now().map((x) => x[4]), [0, 0]);
});

test('a hole’s share of each Zone adds up to it, the first where they overlap; whatever its shape', () => {
  const cell = (...planes) => planes.map(([n, d]) => ({ n, d })), upTo = (y) => cell([[0, 1, 0], y]), from = (y) => [[0, -1, 0], -y];
  const l = [[0, 0, 0], [3, 0, 0], [3, 1, 0], [1, 1, 0], [1, 3, 0], [0, 3, 0]];   // 5 m²
  const share = (...zones) => ringShares(l, zones.map((cells, i) => ({ id: `z${i + 1}`, cells }))).map((x) => [x.id, round(x.area)]);
  assert.deepEqual(share([upTo(0.5)]), [['z1', 1.5], ['', 3.5]]);
  assert.deepEqual(share([upTo(0.5)], [upTo(2)]), [['z1', 1.5], ['z2', 2.5], ['', 1]]);
  assert.deepEqual(share([cell([[1, 0, 0], 2]), cell([[-1, 0, 0], -2])]), [['z1', 5]], 'two cells side by side are one Zone');
  assert.deepEqual(share([cell([[0, 1, 0], 2], from(1), [[1, 0, 0], 9])]), [['z1', 1], ['', 4]]);
  assert.deepEqual(share([upTo(-1)]), [['', 5]]);
  // a Zone that ends just in the hole's plane takes it
  assert.deepEqual(share([cell([[0, 0, 1], 0])]), [['z1', 5]]);
  assert.deepEqual(share([cell([[0, 0, 1], -0.5])]), [['', 5]]);
  // a hair off that plane it is another matter: 3 in 100 is a roof's slope, and no level one
  const roof = l.map(([x, y]) => [x, 0.03 * y, -y]);
  assert.deepEqual(ringShares(roof, [{ id: 'z1', cells: [upTo(0.03)] }]).map((x) => [x.id, round(x.area)]), [['z1', 3.001], ['', 2.001]]);
});

// ---------- a flat face, straight ----------
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const sidesOf = (r) => r.map((a, i) => [a, r[(i + 1) % r.length]]);
/** A face as faces.js has it, its outline a ring, with openings; area: as its triangles have it. */
function flat(ring, gaps = [], { plane = sketchPlane([0, 0, 0], [0, 0, 1]), area = null } = {}) {
  const holes = gaps.map((g) => [...g].reverse()), { all, tris } = triangles(ring, holes), size = (r) => sidesOf(r).reduce((t, [a, b]) => t + (a[0] * b[1] - b[0] * a[1]) / 2, 0);
  const own = area ?? size(ring) - gaps.reduce((t, g) => t + size(g), 0);
  return { id: 0, area: own, gaps, openings: gaps.reduce((t, g) => t + size(g), 0), flat: { plane, area: own, edges: [ring, ...holes].flatMap(sidesOf).map(([a, b]) => [...a, ...b]), tris: tris.map((t) => t.flatMap((i) => all[i])) } };
}
/** What a Part has there: rectangles; open: how many of its edges are missing. */
const part = (id, rects, open = 0) => ({ id, lines: rects.flatMap(sidesOf).slice(open), has: (q) => rects.some(([[x0, y0], , [x1, y1]]) => q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1) });
const zone = (id, ...planes) => ({ id, cells: [planes.map(([n, d]) => ({ n, d }))] });
const parted = (face, parts, zones) => splitFlat(face, parts, zones).map((r) => [r.id, round(r.face.area), round(r.face.openings ?? 0)]);

test('a face divided: what no Part has goes with what it borders most, next to nothing with what is beside it; it adds up', () => {
  const wide = flat(rect(0, 0, 10, 1)), right = zone('z1', [[-1, 0, 0], -8]);
  assert.deepEqual(parted(wide, [part('z1', [rect(8, 0, 10, 1)]), part('', [rect(0, 0, 8, 1)])], [right]), [['z1', 2, 0], ['', 8, 0]]);
  // a strip nobody has, beside the small one
  assert.deepEqual(parted(wide, [part('z1', [rect(8, 0, 9, 1)]), part('', [rect(0, 0, 8, 1)])], [right]), [['z1', 2, 0], ['', 8, 0]]);
  // half a square centimetre in a Zone: the face is not divided for that
  const [only, ...rest] = splitFlat(wide, [part('z1', [rect(9.99995, 0, 10, 1)]), part('', [rect(0, 0, 9.99995, 1)])], [zone('z1', [[-1, 0, 0], -9.99995])]);
  assert.ok(only.face === wide && !rest.length && only.id === '');
  // its triangles have a little more than its outline: the pieces share that
  const more = splitFlat(flat(rect(0, 0, 10, 1), [], { area: 10.02 }), [part('z1', [rect(8, 0, 10, 1)]), part('', [rect(0, 0, 8, 1)])], [right]);
  assert.ok(Math.abs(more[0].face.area + more[1].face.area - 10.02) < 1e-9);
  // the edges of the Parts not closed (triangles thin as a hair): the Zone's own divide it
  assert.deepEqual(parted(wide, [part('z1', [rect(8, 0, 10, 1)], 1), part('', [rect(0, 0, 8, 1)], 4)].map((p) => ({ ...p, lines: p.lines.filter(([a, b]) => a[0] !== b[0]) })), [right]), [['z1', 2, 0], ['', 8, 0]]);
});

test('openings in the Zones: a slope is no level plane, one just past a Zone is in it, a sliver goes with the rest, one in no piece with the biggest', () => {
  const size = (face, ...zones) => gapsIn(face, zones).map((g) => [g.id, round(g.area)]);
  const w = flat(rect(0, 0, 10, 4), [rect(1, 1, 3, 3)]);
  assert.deepEqual(size(w, zone('z1', [[0, 1, 0], 2])), [['', 2], ['z1', 2]]);
  assert.deepEqual(size(w, zone('z1', [[0, 1, 0], 1.00001])), [['', 4]], 'and all of it');
  assert.ok(Math.abs(gapsIn(w, [zone('z1', [[0, 1, 0], 1.00001])])[0].area - 4) < 1e-9);
  // a roof, 3 in 100: up to half way
  const plane = sketchPlane([0, 0, 0], [0, 1, 0.03]), mid = to3(plane, [2, 2])[1];
  assert.ok(Math.abs(mid) > 0.01);
  const roof = flat(rect(0, 0, 10, 4), [rect(1, 1, 3, 3)], { plane }), upTo = zone('z1', [[0, 1, 0], mid]);
  assert.deepEqual(size(roof, upTo).map((x) => x[1]), [2, 2]);
  assert.deepEqual(to2(plane, to3(plane, [2, 2])).map(round), [2, 2]);
  // level, a centimetre over the top of a Zone; ten are too far
  const slab = flat(rect(0, 0, 10, 4), [rect(1, 1, 3, 3)], { plane: sketchPlane([0, 3, 0], [0, 1, 0]) });
  assert.deepEqual([2.99, 2.9].map((y) => size(slab, zone('z1', [[0, 1, 0], y]))), [[['z1', 4]], [['', 4]]]);
  // all of the face in two Zones, the opening past both of them
  const two = parted(w, [part('z1', [rect(0, 0, 10, 1), rect(3, 1, 10, 4), rect(0, 3, 3, 4)]), part('z2', [rect(0, 1, 1, 3)])], [zone('z1', [[0, 1, 0], -9]), zone('z2', [[1, 0, 0], -9])]);
  assert.deepEqual(two, [['z1', 34, 4], ['z2', 2, 0]]);
});

test('zones drawn with a line over a window: the window divided by it, each piece of the face its own m² and openings', async () => {
  const o = await scene([]), e = o.of(wall), { s, c } = asBuiltSolid(e), face = faceOf(s, [0.5 - c.x, 0.5 - c.y, 0 - c.z], [0, 0, 1]);
  face.plane.origin = face.plane.origin.map((x, i) => x + c.getComponent(i));
  const at = (x, y) => to2(face.plane, [x, y, 0]);
  // up at x = 9, through the middle of the window from 8 to 10; and drawn from both sides to it
  for (const lines of [[[at(9, -1), at(9, 4)]], [[at(9, 0), at(9, 1)], [at(9, 3), at(9, 2.5)]]]) {
    const drawn = lines.map((points) => ({ points, closed: false })), { pieces } = sketchPieces(face, drawn);
    assert.deepEqual(pieces.map((x) => round(x.area)), [7.5, 24.3]);
    await o.cut(pieces.map((x) => ({ kind: 'sketch', plane: face.plane, outline: x.outline, holes: x.holes, area: x.area, lines: drawn, on: e.key, sketch: 'Sketch 1' })));
    o.store.splitBy(true);
    o.click(o.part(wall, 'z1'), V(11, 0.5, 0));
    assert.deepEqual(o.now().map((x) => x.slice(1)), [['Zone 1', 7.5, 1.5, 0], ['Zone 2', 24.3, 2.7, 0]]);
    // together the face and its windows, nothing twice
    assert.equal(o.items.all.reduce((t, a) => t + a.m.net + a.m.openings, 0).toFixed(6), '36.000000');
    o.store.remove(o.store.list.map((a) => a.id));
    o.update();
  }
});
