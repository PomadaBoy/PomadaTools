// For tests of Areas in Node: the card itself (src/areapanel.js) with a stand-in for the page, on made-up solids: faces
// clicked, the buttons in the details, lines and shapes drawn, Zones, a number in kg on them, newer versions of the file.
// fullface.test.mjs, areaover.test.mjs, shapesstay.test.mjs, movedareas.test.mjs and slot.test.mjs, on a slab's top of 10 x 10 m with walls
// across it; roundslot.test.mjs, on a round column and a curved wall (round-sample.mjs).
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Frames } from '../src/frames.js';
import { OwnParams, valueText } from '../src/ownparams.js';
import { Parts } from '../src/partscene.js';
import { Zones, ownShare, zoneCells } from '../src/zones.js';
import { to2, to3 } from '../src/sketch.js';
import { box, prism } from './rooms-sample.mjs';

export const V = (...a) => new THREE.Vector3(...a);
const UP = V(0, 1, 0), heard = {};
/** An element of the page that takes anything and does nothing; one asked for by a selector keeps what listens to it (heard). */
const nothing = (s = '') => new Proxy(function () {}, {
  get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'addEventListener' && s ? (what, f) => { heard[`${s} ${what}`] = f; } : k in t ? t[k] : k === 'length' ? 0 : nothing()),
  set: (t, k, v) => { t[k] = v; return true; }, apply: () => nothing(),
});
globalThis.document ??= { querySelector: nothing, querySelectorAll: () => [], createElement: () => nothing(), activeElement: null };
globalThis.CSS ??= { escape: (x) => x };
const { areaPanel } = await import('../src/areapanel.js');

export const slab = { name: 'slab', category: 'Floors', solid: box(0, 0, 0, 10, 2, 10) };
/** The slab from [x0, z0] to [x1, z1], with openings ([x0, z0, x1, z1] each) right through it. */
export function slabOf([x0, z0, x1, z1], openings = []) {
  const ring = ([a, b, c, d]) => [[a, -d], [c, -d], [c, -b], [a, -b]], g = prism(ring([x0, z0, x1, z1]), openings.map(ring), 0, 2), lay = (list) => list.map((_, i) => (i % 3 === 0 ? list[i] : i % 3 === 1 ? list[i + 1] : -list[i - 1]));
  return { ...slab, solid: { positions: lay(g.positions), normals: lay(g.normals), indices: g.indices } };
}
/** One Element of several bodies: the slab in halves, a slot between them. */
export function inBodies(...solids) {
  const all = solids.map((x) => x.solid), join = (k) => Float32Array.from(all.flatMap((g) => [...g[k]]));
  let from = 0;
  return { ...solids[0], solid: { positions: join('positions'), normals: join('normals'), indices: all.flatMap((g) => { const at = from; from += g.positions.length / 3; return Array.from(g.indices, (i) => i + at); }) } };
}
export const wall = (x) => ({ name: `wall ${x}`, category: 'Walls', solid: box(x, 2, 0, x + 0.2, 2.3, 10) });
/** The same solids somewhere else in a newer version: so far along x, up, and along z. */
export const moved = (solids, dx, dy = 0, dz = 0) => solids.map((x) => ({ ...x, solid: { ...x.solid, positions: x.solid.positions.map((v, i) => v + [dx, dy, dz][i % 3]) } }));
/** A Zone over the slab from x0 to x1 and z0 to z1. */
export const zone = (x0, x1, z0 = -1, z1 = 11) => ({ kind: 'box', min: [x0, -1, z0], max: [x1, 5, z1], angle: 0 });
export const HALF = [zone(-1, 11, -1, 5)];   // z1: z up to 5; the rest in none

/** The card on these solids, cut by these Zones, with Paint in kg (saved: { areas: Save file's, paint: { key: kg } } of one opened again): click(x, z, how), clickAt([x, y, z], [the way it faces], how), draw([x, z], shapes, how), lines(id, list), said: what the drawing's form said before Finish, full(...ids) and by(...ids): the buttons in the details, whole(...ids) and split(...ids): Split at zones there off and on, undo(), noteUndo(): the button in the note, divide(specs): other Zones, replace(solids, zones): a newer version of the file (and other Zones), or with those before the version before again, place(move, rotate): the file moved (m) and turned (degrees) by hand (clicks and drawings stay in its own coordinates), saved(): what Save file keeps, for scene(), cutting(run): what is done while the Elements are being cut, set({ key: kg }), now(), kg(), lost(). */
export async function scene(solids, zoneSpecs = [], saved = null) {
  const frames = new Frames({});
  let rec, els = [], byKey = new Map(), version = 0;
  const load = (list, { move = [0, 0, 0], rotate = 0 } = rec ?? {}) => {
    rec = { key: 'm1', name: 'R', info: {}, move, rotate, pivot: [0, 0], root: new THREE.Group() };
    version++;
    frames.place(rec);
    els = list.map(({ name, category, solid, height, matrix }) => {
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(solid.positions, 3)).setAttribute('normal', new THREE.BufferAttribute(solid.normals, 3)).setIndex([...solid.indices]);
      const obj = new THREE.Group(), mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: 'Concrete' }));
      if (matrix) mesh.applyMatrix4(matrix);
      obj.add(mesh);
      rec.root.add(obj);
      rec.root.updateMatrixWorld(true);
      return { key: `m1/${name}`, d: { id: 7, category, type: name, level: 'L1', file: 'R' }, obj, meshes: [mesh], offset: V(), model: rec, box0: new THREE.Box3().setFromObject(obj, true), height, top: solid.positions.reduce((t, v, i) => (i % 3 === 1 ? Math.max(t, v) : t), -Infinity) };
    });
    byKey = new Map(els.map((e) => [e.key, e]));
  };
  load(solids);
  const zones = new Zones(), own = new OwnParams(), steps = [], notes = [], waiting = [], panel = { on: {}, addEventListener(k, f) { this.on[k] = f; } };
  let hit = null, selected = [], items = null, areas = null, busy = false, noted = null, form = null;
  const update = ({ placed } = {}) => {   // as viewer.js updateAreas and placeAreas do it
    if (placed) waiting.push(placed);
    if (busy || (!areas.list.length && (items.isIdle ?? !items.size))) return;
    items.update(areas, { element: (k) => byKey.get(k), toScene: (m, p, n) => frames.fromOwn(m, p, n), toOwn: (m, p, n) => frames.toOwn(m, p, n), zoneName: (id) => zones.get(id)?.name ?? '' });
    for (const run of waiting.splice(0)) run();
  };
  const card = areaPanel({
    esc: String, noteIn: (_, text, button) => { if (text) notes.push(text); noted = button; }, look: { of: () => 'shown', refreshThese() {} }, selection: { get all() { return selected; }, set: () => false, get current() { return selected.at(-1) ?? null; } }, selectionChanged() {}, frames,
    clickModes: { is: () => false, start() {}, end: () => false }, zones, ownParams: own, overlay: { add() {}, remove() {} }, viewport: nothing(), panel, invalidate() {}, nameOf: (e) => e.d?.type, select() {}, swatchLabel: () => '',
    itemAt: () => null, element: (k) => byKey.get(k), faceHit: () => hit, pressed: () => false, tip() {}, card: { open: () => true, close() {} }, changed() {}, update,
    step: (s) => steps.push(s), dropStep: (s) => { const i = steps.indexOf(s); return i < 0 ? [] : steps.splice(i).slice(1); }, picker: { type: () => null }, quantities: {}, whenPlaced: (run) => waiting.push(run),
    sketch: {
      form: () => form, begin(more) { form = { lines: [], at: [], ...more }; }, changed() { form.result = form.goal.cut(form, form.lines); }, render() {},
      end() { const f = form; form = null; f?.goal.ended?.(); },
    },
  }, saved?.areas ?? null);
  ({ items, areas } = card);
  items.around = { list: () => els, now: () => String(version) };
  items.zonesOf = (e, c) => zones.list.map((z) => ({ id: z.id, cells: zoneCells(z).map((cell) => cell.map(({ n, d }) => ({ n, d: d - n[0] * c.x - n[1] * c.y - n[2] * c.z }))) }));
  const parts = new Parts(), cut = (specs) => { Object.assign(zones, new Zones()); if (specs.length) zones.add(specs); return parts.update(zones.list, els); };
  await cut(zoneSpecs);
  card.setup();
  const drawShape = heard['#a-draw click'];
  own.define({ name: 'Paint', kind: 'number', unit: 'kg' });
  for (const [key, n] of Object.entries(saved?.paint ?? {})) own.set([`m1/${key}`], 'Paint', n);
  if (saved) update();
  const shown = (a, name = 'Paint') => {   // as viewer.js takes() has it
    const def = own.def(name), mine = own.get(a.key, name), whole = a.split && mine == null ? own.get(`${a.of.key}#${a.id}`, name) : null;
    return whole == null ? mine : ownShare(name, valueText(def, whole), whole, a.m.net / a.mark.items.reduce((n, x) => n + x.m.net, 0))?.value ?? whole;
  };
  let clicks = 0;
  /** A point of an Element's top, in the file's own coordinates, where that is in the scene; and the way it faces there. */
  const top = (x, z, e = els.find((y) => y.d.type === 'slab')) => V(x, e.height?.(x, z) ?? e.top, z).applyMatrix4(rec.root.matrix);
  /** The way it faces there: up, but on a slightly curved top (gentle-sample.mjs: height). */
  const upward = (x, z, { height: h } = {}) => (h ? V((h(x - 1e-3, z) - h(x + 1e-3, z)) / 2e-3, 1, (h(x, z - 1e-3) - h(x, z + 1e-3)) / 2e-3).normalize() : UP.clone()).transformDirection(rec.root.matrix);
  /** Points of the slab's top, [[x, z], ...], on the plane drawn on. */
  const laid = (points) => points.map(([x, z]) => to2(form.face.plane, top(x, z).toArray()));
  /** Finish, with these lines ([{ points: [[x, z], ...], closed }]) in place of those there; what the card says of the pieces before it: o.said. */
  const finish = (lines) => { form.lines = lines.map((l) => ({ points: laid(l.points), closed: !!l.closed })); form.goal.keep(form); change(); o.said = form.goal.text(form); form.goal.finish(form); return notes.at(-1); };
  const change = () => { form.result = form.goal.cut(form, form.lines); };
  const hitAt = (x, z, on) => {
    const e = els.find((y) => y.d.type === on), p = top(x, z, e), part = e.parts?.find(({ box0: b }) => p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z);
    hit = { e: part ?? e, at: p, normal: upward(x, z, e) };
  };
  /** A click at a point of an Element (on), the way that faces (n); [x, y, z] each, in the file's own coordinates; the Part there, when it is cut. */
  const clickAt = (p, n, { by = null, split = false, on = 'slab' } = {}) => {
    areas.cutBy(by); areas.splitBy(split);
    const e = els.find((y) => y.d.type === on), at = V(...p).applyMatrix4(rec.root.matrix), part = e.parts?.find((x) => x.box0.clone().expandByScalar(1e-6).containsPoint(at));
    hit = { e: part ?? e, at, normal: V(...n).transformDirection(rec.root.matrix) };
    card.mode.click({ clientX: (clicks += 50), clientY: 0, pointerType: 'touch' });
    return notes.at(-1);
  };
  const press = (act) => (...ids) => { selected = items.all.filter((a) => ids.includes(a.id)); panel.on.click({ target: { closest: () => ({ dataset: { areaAct: act } }) } }); return notes.at(-1); };
  const o = {
    areas, items, own,
    click(x, z, { by = null, split = false, on = 'slab' } = {}) {
      areas.cutBy(by); areas.splitBy(split);
      hitAt(x, z, on);
      card.mode.click({ clientX: (clicks += 50), clientY: 0, pointerType: 'touch' });
      return notes.at(-1);
    },
    clickAt,
    /** Shapes drawn, each a ring of [x, z] (rect), begun with a click at [x, z]; where that is covered, on the full face. */
    draw([x, z], shapes, { by = 'elements', split = false } = {}) {
      areas.cutBy(by); areas.splitBy(split);
      drawShape();
      hitAt(x, z, 'slab');
      form.goal.pick({ clientX: 0, clientY: 0 });
      if (form.area.draw && noted) noted.run();
      if (!form.face) { form = null; return notes.at(-1); }
      const there = form.lines.map((l) => ({ points: l.points.map((q) => { const p = V(...to3(form.face.plane, q)).applyMatrix4(rec.root.matrix.clone().invert()); return [p.x, p.z]; }), closed: l.closed }));
      return finish([...there, ...shapes.map((points) => ({ points, closed: true }))]);
    },
    /** Lines across an Area (its id, or its piece's) in place of those there: [[[x, z], [x, z]], ...], a ring of more points for a shape. */
    lines(id, list) {
      selected = items.all.filter((a) => a.id === id).slice(0, 1);
      panel.on.click({ target: { closest: () => ({ dataset: { areaAct: 'cut' } }) } });
      return finish(list.map((points) => ({ points, closed: points.length > 2 })));
    },
    full: press('full'), by: press('by'), update,
    whole(...ids) { selected = items.all.filter((a) => ids.includes(a.id)); panel.on.change({ target: { id: 'a-split-these', checked: false } }); return notes.at(-1); },
    split(...ids) { selected = items.all.filter((a) => ids.includes(a.id)); panel.on.change({ target: { id: 'a-split-these', checked: true } }); return notes.at(-1); },
    async divide(specs) { await cut(specs); update(); },
    async replace(list, specs = null) { load(list); if (specs) await cut(specs); else await parts.update(zones.list, els); update(); },
    async place(move, rotate = 0) {
      Object.assign(rec, { move, rotate });
      version++;
      frames.place(rec);
      rec.root.updateMatrixWorld(true);
      for (const e of els) e.box0.setFromObject(e.obj, true);
      await parts.update(zones.list, els);
      update();
    },
    saved: () => ({ areas: JSON.parse(JSON.stringify(areas.save(null, zones.list.map((z) => z.id)))), paint: Object.fromEntries([...own._values].filter(([, m]) => m.get('Paint') != null).map(([k]) => [k.replace(/^m1\//, ''), own.get(k, 'Paint')])) }),
    undo: () => card.undo(steps.pop()),
    noteUndo: () => noted.run(),
    cutting(run) { busy = true; run(); busy = false; update(); },
    set(values, name = 'Paint') { for (const [k, v] of Object.entries(values)) own.set([`m1/${k}`], name, v); },
    now: (name) => items.all.map((a) => [`${a.id}${a.split ? ` ${a.zoneId || '-'}` : ''}`, Math.round(100 * a.m.net) / 100, shown(a, name)]),
    kg: () => items.all.reduce((n, a) => n + (shown(a) ?? 0), 0),
    lost: () => items.lost.map((a) => a.id),
    /** Every value kept, to compare. */
    kept: () => JSON.stringify([...own._values].filter(([, m]) => m.size).map(([k, m]) => [k, [...m].sort()]).sort()),
  };
  return o;
}
export const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-5 * Math.max(1, b), `${what}: ${b} kg became ${a}`);
export const rect = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
export const BY = { by: 'elements' }, SPLIT = { by: 'elements', split: true };
/** Runs a change: the kg the same after it, and after Undo everything as it was. Returns what there was in between. */
export function keeps(o, change) {
  const kg = o.kg(), now = o.now(), kept = o.kept();
  change();
  const then = o.now();
  near(o.kg(), kg, 'after');
  o.undo();
  assert.deepEqual([o.now(), o.kept()], [now, kept], 'after Undo');
  return then;
}
