// View state (viewstate.js): every feature's state saved and taken back, Whole model, the
// summary words, Save file's pruning and a File's share for Remove / Put back / Replace.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { moveMeasures, ViewState, viewFeatures } from '../src/viewstate.js';
import { Look } from '../src/look.js';
import { Cuts } from '../src/cuts.js';
import { FACETS, emptyFilter } from '../src/filter.js';

/** Stands in for measure.js: keeps the anchors as given (a laser's: origin, then the beam ends). */
class FakeMeasure {
  constructor() { this.items = []; }
  addDistance(a, b) { this.items.push({ kind: 'distance', anchors: [a, b] }); }
  addPoint(a) { this.items.push({ kind: 'point', anchors: [a] }); }
  addLaser(origin, beams, info) {
    const ends = [];
    for (const b of beams) for (const end of [b.from, b.to]) if (end !== origin) ends.push(end);
    this.items.push({ kind: 'laser', anchors: [origin, ...ends], beams, info });
  }
  clear() { this.items = []; }
}

/** A scene of two Files (m1, m2), three Elements each, an axis on m2, and every feature live. */
function scene() {
  const models = [{ key: 'm1', hidden: false }, { key: 'm2', hidden: false }];
  const elements = [];
  for (const rec of models) for (let n = 0; n < 3; n++) elements.push({ key: `${rec.key}/e${n}`, model: rec, meshes: [], match: true });
  elements.forEach((e, i) => { e.i = i; });
  const byKey = new Map(elements.map((e) => [e.key, e]));
  const look = new Look(elements);
  const camera = new THREE.PerspectiveCamera();
  const controls = { target: new THREE.Vector3() };
  const live = {
    models, elements, byKey, look, camera, controls,
    explode: { mode: 'centre', f: 0 },
    filter: emptyFilter(), mode: 'isolate',
    colour: { field: '', kind: 'auto' }, picked: {}, see: {},
    cuts: new Cuts(new THREE.Group(), () => {}),
    measureObj: new FakeMeasure(), measuresShown: 0,
    qto: { spec: { groupBy: ['category'], columns: [{ name: 'Volume', agg: 'sum' }, { name: 'Count', count: true }], itemize: false, sort: { by: 'c0', dir: 1 } }, scope: 'visible' }, qtoOpen: false,
    axes: { items: [{ key: 'm2:Road', rec: models[1], on: true }] },
    selected: [], fitted: 0, flown: 0, draws: [], order: [], grid: true, clash: null, clashShown: 0,
  };
  const features = viewFeatures({
    camera, controls, explode: live.explode, filter: live.filter, facets: FACETS, look, colour: live.colour,
    cuts: live.cuts, qto: live.qto, models, axes: live.axes, byKey,
    measure: () => live.measureObj, measuresShown: () => { live.measuresShown++; },
    resultMode: { get: () => live.mode, set: (m) => { live.mode = m; } },
    pickedColours: { get: () => live.picked, set: (c) => { live.picked = { ...(c ?? {}) }; } },
    pickedTransparency: { get: () => live.see, set: (t) => { live.see = { ...(t ?? {}) }; } },
    qtoOpen: { get: () => live.qtoOpen, set: (open) => { live.qtoOpen = open; } },
    grid: { get: () => live.grid, set: (on) => { live.grid = on; } },
    clash: { get: () => live.clash, set: (c) => { const other = !!c || !!live.clash; live.clash = c; return other; }, show: () => { live.clashShown++; } },
    selection: { get: () => live.selected, set: (list) => { live.selected = list; live.order.push(list.length ? 'select' : 'deselect'); } },
    fly: (p, t) => { camera.position.copy(p); controls.target.copy(t); live.flown++; live.order.push('fly'); },
    fitAll: () => { live.fitted++; live.order.push('fit'); },
  });
  const view = new ViewState(features, {
    draw: (changed) => { live.draws.push([...changed]); live.order.push('draw'); look.refresh(); },
  });
  return { live, view };
}

const el = ({ live }, k) => live.byKey.get(k);

/** Sets up something for every feature. */
function busy(sc) {
  const { live } = sc;
  live.filter.search = 'beam';
  live.filter.rules = [{ name: 'Level', op: 'eq', value: 'L1' }];
  live.filter.excluded.category.add('Walls');
  live.mode = 'hide';
  live.look.setGhostCube(true);
  live.grid = false;
  live.colour.field = 'Type'; live.colour.kind = 'values'; live.picked = { 'B 30': '#ff0000' }; live.see = { 'B 30': 60, 'C 25': 35 };
  live.look.hide([el(sc, 'm1/e0')]);
  live.look.leaveOut([el(sc, 'm2/e1')]);
  live.cuts.addPlane(new THREE.Vector3(1, 2, 3), new THREE.Vector3(0, 0, 1), 4);
  live.cuts.setOffset(live.cuts.items[0], 0.5, true);   // snapped onto the model: 1 mm past it
  live.cuts.setBox(new THREE.Box3(new THREE.Vector3(-1, -2, -3), new THREE.Vector3(4, 5, 6)), 0.3, { snug: ['y:max', 'x:min'] });
  live.explode.mode = 'vertical'; live.explode.f = 0.4;
  live.measureObj.addPoint({ e: el(sc, 'm1/e1'), local: new THREE.Vector3(1, 1, 1) });
  live.measureObj.addDistance({ e: el(sc, 'm2/e2'), local: new THREE.Vector3(2, 0, 0) }, { e: null, local: new THREE.Vector3(5, 0, 0) });
  live.qtoOpen = true; live.qto.scope = 'all';
  live.models[1].hidden = true;
  live.axes.items[0].on = false;
  live.camera.position.set(10, 20, 30); live.controls.target.set(1, 2, 3);
  live.selected = [el(sc, 'm1/e2')];
  live.clash = { check: 'c1', a: 'm1/e1', b: 'm2/e1' };
  live.look.refresh();
}

test('every feature\'s state goes into a View and comes back the same, drawn once', () => {
  const a = scene();
  busy(a);
  const s = a.view.capture();
  assert.deepEqual(Object.keys(s).sort(), ['axes', 'camera', 'clash', 'colour', 'cuts', 'explode', 'files', 'filter', 'ghostRest',
    'grid', 'hidden', 'isolated', 'measures', 'off', 'qto', 'selected']);
  assert.equal(s.grid, false);
  assert.deepEqual([s.cuts.planes[0].snug, s.cuts.box.snug], [true, ['x:min', 'y:max']], 'the sides snapped onto the model');
  assert.deepEqual(s.colour, { field: 'Type', kind: 'values', colours: { 'B 30': '#ff0000' }, transparency: { 'B 30': 60, 'C 25': 35 } });
  const b = scene();
  b.view.apply(JSON.parse(JSON.stringify(s)), { animate: false });
  assert.deepEqual(b.view.capture(), s);
  assert.equal(b.live.grid, false, 'the grid is hidden again');
  assert.deepEqual(b.live.see, { 'B 30': 60, 'C 25': 35 }, 'the transparencies come back');
  assert.deepEqual(b.live.qto.spec.columns, [{ name: 'Volume', agg: 'sum' }, { name: 'Count', count: true }], 'Count where it was put');
  // a view saved before Transparency: the colours as saved, nothing see-through
  const t = scene();
  const before = JSON.parse(JSON.stringify(s));
  delete before.colour.transparency;
  before.qto.spec.columns = [{ name: 'Volume', agg: 'sum' }];
  t.live.see = { 'B 30': 50 };
  t.view.apply(before, { animate: false });
  assert.deepEqual([t.live.picked, t.live.see], [{ 'B 30': '#ff0000' }, {}]);
  // none see-through: the view has no transparency key, as views saved before it had none
  assert.equal('transparency' in t.view.capture().colour, false);
  // a Quantities table saved before Count could move: Count first, the sort still on Volume
  assert.deepEqual([t.live.qto.spec.columns, t.live.qto.spec.sort], [[{ name: 'Count', count: true }, { name: 'Volume', agg: 'sum' }], { by: 'c1', dir: 1 }]);
  assert.deepEqual([b.live.cuts.items[0].snug, b.live.cuts.boxSnug()], [true, ['x:min', 'y:max']], 'they clip 1 mm past again');
  // a view saved before: none snapped
  const old = JSON.parse(JSON.stringify(s));
  delete old.cuts.planes[0].snug;
  delete old.cuts.box.snug;
  const e = scene();
  e.view.apply(old, { animate: false });
  assert.deepEqual([e.live.cuts.items[0].snug, e.live.cuts.boxSnug(), 'snug' in e.view.capture().cuts.box], [false, [], false]);
  assert.equal(b.live.draws.length, 1, 'the scene is drawn once');
  for (const name of ['filter', 'ghost', 'grid', 'colour', 'look', 'cuts', 'explode', 'measures', 'qto', 'files', 'axes']) {
    assert.ok(b.live.draws[0].includes(name), `${name} is drawn`);
  }
  assert.equal(b.live.measuresShown, 1);
  assert.deepEqual([b.live.clash, b.live.clashShown], [s.clash, 1], 'the Clash looked at, once the scene is drawn');
  // a laser's beams and info come back too
  const c = scene();
  const o = { e: el(c, 'm1/e0'), local: new THREE.Vector3(0, 0, 0) };
  const end = { e: el(c, 'm1/e1'), local: new THREE.Vector3(3, 0, 0) };
  c.live.measureObj.addLaser(o, [{ label: 'X', colour: '#e34948', d: 3, from: o, to: end, at: [o, end, 0.5] }], { thickness: 0.2 });
  const withLaser = c.view.capture();
  const d = scene();
  d.view.apply(withLaser);
  assert.deepEqual(d.view.capture().measures, withLaser.measures);
});

test('saved measurements after a File moved: its points go with it, turned too; lasers are to be taken again', () => {
  const list = () => [
    { kind: 'distance', anchors: [{ k: 'm1/a', p: [1, 0, 0] }, { k: 'm2/b', p: [2, 0, 0] }] },
    { kind: 'laser', anchors: [{ k: 'm2/b', p: [2, 0, 0] }, { k: 'm1/a', p: [1, 0, 0] }], beams: [], info: { n: [1, 0, 0], clear: 1 } },
    { kind: 'point', anchors: [{ k: null, p: [5, 5, 5] }] },
  ];
  const near = (a, b) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 1e-12), `${a} is not ${b}`);
  const l = list(), quarter = new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(0, 3, 0);
  assert.equal(moveMeasures(l, { key: 'm2', change: quarter }), true);
  near(l[0].anchors[0].p, [1, 0, 0]);
  near(l[0].anchors[1].p, [0, 3, -2]);
  near(l[1].info.n, [0, 0, -1]);
  assert.deepEqual([l[1].stale, l[1].info.clear, l[2].anchors[0].p], [true, 1, [5, 5, 5]]);
  const other = [list()[0]];
  assert.equal(moveMeasures(other, { key: 'm3', change: quarter }), false);
  assert.deepEqual([other, moveMeasures(undefined, { key: 'm1', change: quarter })], [[list()[0]], false]);
});

test('the selection is cleared first and comes back after the scene is drawn and the camera has flown; not when it is hidden', () => {
  const a = scene();
  busy(a);
  const s = a.view.capture();
  const b = scene();
  b.live.selected = [el(b, 'm2/e0')];
  b.view.apply(s);
  assert.deepEqual(b.live.order, ['deselect', 'draw', 'fly', 'select']);
  assert.deepEqual(b.live.selected, [el(b, 'm1/e2')]);
  assert.equal(b.live.flown, 1);
  const c = scene();
  c.view.apply({ ...s, hidden: ['m1/e2'] });
  assert.deepEqual(c.live.selected, [], 'a hidden element is not selected');
});

test('several selected: saved as a list of keys (the current one last) and taken back in that order; one is saved as its key, as before', () => {
  const a = scene();
  a.live.selected = [el(a, 'm2/e1'), el(a, 'm1/e0'), el(a, 'm1/e2')];
  const s = a.view.capture();
  assert.deepEqual(s.selected, ['m2/e1', 'm1/e0', 'm1/e2']);
  const b = scene();
  b.view.apply(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(b.live.selected.map((e) => e.key), ['m2/e1', 'm1/e0', 'm1/e2']);
  assert.ok(b.live.selected.every((e) => e === el(b, e.key)));
  const c = scene();
  c.view.apply({ ...s, hidden: ['m1/e0'] });
  assert.deepEqual(c.live.selected.map((e) => e.key), ['m2/e1', 'm1/e2'], 'only the shown ones');
  // a View saved before several could be selected names one
  const d = scene();
  d.view.apply({ selected: 'm1/e1' });
  assert.deepEqual(d.live.selected.map((e) => e.key), ['m1/e1']);
  assert.equal(d.view.capture().selected, 'm1/e1', 'one is saved as its key');
  // Save file leaves out the elements of Files not in the scene
  assert.deepEqual(a.view.only(s, new Set(['m1'])).selected, ['m1/e0', 'm1/e2']);
  assert.deepEqual(a.view.only(s, new Set([])).selected, []);
});

test('Whole model clears the filter, colours, hiding, cuts, explode, measurements and the selection; Files\' eyes and axes stay', () => {
  const a = scene();
  busy(a);
  a.view.apply(a.view.home(), { animate: false });
  const s = a.view.capture();
  assert.equal(s.filter.search, '');
  assert.deepEqual(s.filter.rules, []);
  assert.ok(Object.values(s.filter.excluded).every((l) => l.length === 0));
  assert.equal(s.colour, null);
  assert.deepEqual([s.hidden, s.off, s.isolated], [[], [], null]);
  assert.deepEqual(s.cuts, { planes: [], box: null });
  assert.deepEqual(s.explode, { mode: 'vertical', amount: 0 });
  assert.deepEqual(s.measures, []);
  assert.equal(s.selected, null);
  assert.equal(a.live.fitted, 1, 'the whole scene is fitted on the screen');
  assert.equal('clash' in s, false, 'no Clash is looked at');
  // left as they were: the Files' eyes, the axes, the Ghost cube, the grid, the filter's mode, the Quantities table
  assert.deepEqual(s.files.hidden, ['m2']);
  assert.deepEqual(s.axes.off, ['m2:Road']);
  assert.equal(s.ghostRest, true);
  assert.equal(s.grid, false);
  assert.equal(s.filter.mode, 'hide');
  assert.deepEqual([s.qto.open, s.qto.scope], [true, 'all']);
});

test('a View without a feature\'s keys leaves it as it is; one with no axes switched off turns them all on, one with no Clash ends the one looked at', () => {
  const a = scene();
  busy(a);
  const before = a.view.capture();
  a.view.apply({ explode: { mode: 'centre', amount: 0 } });
  const s = a.view.capture();
  for (const k of ['filter', 'ghostRest', 'grid', 'colour', 'hidden', 'off', 'isolated', 'cuts', 'measures', 'qto', 'files', 'camera']) {
    assert.deepEqual(s[k], before[k], `${k} stays`);
  }
  assert.deepEqual(s.explode, { mode: 'centre', amount: 0 });
  assert.equal(a.live.axes.items[0].on, true);
  assert.equal(s.selected, null, 'the selection is cleared by every view');
  assert.deepEqual([a.live.clash, a.live.clashShown], [null, 0]);
  // a view from before the Ghost cube: its filter mode "ghost" turns the cube on
  const b = scene();
  b.view.apply({ filter: { mode: 'ghost' } });
  assert.deepEqual([b.live.mode, b.live.look.ghostCube], ['isolate', true]);
});

test('the summary names what a View holds, in a fixed order', () => {
  const a = scene();
  assert.equal(a.view.describe(a.view.capture()), 'camera only');
  busy(a);
  assert.equal(a.view.describe(a.view.capture()), 'clash · filter · colour: Type · hidden · box + 1 cut · exploded · 2 measures · quantities');
  a.live.look.isolate([el(a, 'm1/e1')]);
  assert.match(a.view.describe(a.view.capture()), /^clash · filter · colour: Type · isolated · hidden · /);
  assert.equal(a.view.describe({ cuts: { planes: [{}, {}] } }), '2 cuts');
  assert.equal(a.view.describe({ cuts: { planes: [{}, {}], box: {} } }), 'box + 2 cuts');
  assert.equal(a.view.describe({ measures: [{}] }), '1 measure');
});

test('Save file leaves out what a View names on a File not in the scene; the View itself stays', () => {
  const a = scene();
  busy(a);
  const s = a.view.capture();
  const o = a.view.only(s, new Set(['m1']));
  assert.deepEqual(o.hidden, ['m1/e0']);
  assert.deepEqual(o.off, []);
  assert.deepEqual(o.measures.map((m) => m.kind), ['point'], 'the distance with a point on m2 goes');
  assert.deepEqual(o.files.hidden, []);
  assert.deepEqual(o.axes.off, []);
  assert.equal(o.selected, 'm1/e2');
  assert.equal('clash' in o, false, 'one of its Elements is on m2');
  assert.deepEqual(a.view.only({ clash: { check: 'c1', a: 'm1/e1', b: 'm1/e2' } }, new Set(['m1'])).clash, { check: 'c1', a: 'm1/e1', b: 'm1/e2' });
  assert.deepEqual(s, a.view.capture(), 'the view is not changed');
  assert.equal(a.view.only({ isolated: ['m2/e0'] }, new Set(['m1'])).isolated, null, 'only absent Files\' elements were isolated: Isolate ends');
  assert.deepEqual(a.view.only({ isolated: [] }, new Set(['m1'])).isolated, []);
  assert.equal(a.view.only({ selected: 'm2/e0' }, new Set(['m1'])).selected, null);
});

test('a File\'s share: taken before it goes, given back when it comes back, measurements at their places', () => {
  const a = scene();
  busy(a);
  const share = a.view.take('m2');
  assert.deepEqual(share.look, { hidden: [], off: ['m2/e1'], isolated: [], alone: false });
  assert.deepEqual(share.axes, ['m2:Road']);
  assert.deepEqual(share.measures.map(({ at, m }) => [at, m.kind]), [[1, 'distance']]);
  // the File goes: its elements, measurements and axes leave the scene
  const gone = a.live.elements.filter((e) => e.model.key === 'm2');
  a.live.look.remove(gone);
  a.live.measureObj.items.splice(1, 1);
  a.live.measureObj.addPoint({ e: null, local: new THREE.Vector3(9, 9, 9) });
  a.live.axes.items[0].on = true;
  // and comes back
  a.view.give(share);
  const s = a.view.capture();
  assert.deepEqual(s.off, ['m2/e1']);
  assert.deepEqual(s.hidden, ['m1/e0']);
  assert.deepEqual(s.axes.off, ['m2:Road']);
  assert.deepEqual(s.measures.map((m) => [m.kind, m.anchors[0].k]), [['point', 'm1/e1'], ['distance', 'm2/e2'], ['point', null]]);
  assert.ok(a.live.measuresShown > 0);
});

test('isolated alone: Isolate ends without the File and starts again with it; joins Isolate when it is on', () => {
  const a = scene();
  a.live.look.isolate([el(a, 'm2/e0')]);
  const share = a.view.take('m2');
  assert.equal(share.look.alone, true);
  a.live.look.remove(a.live.elements.filter((e) => e.model.key === 'm2'));
  assert.equal(a.live.look.summary().isolated, null);
  a.view.give(share);
  assert.deepEqual(a.view.capture().isolated, ['m2/e0']);

  const b = scene();
  b.live.look.isolate([el(b, 'm1/e0'), el(b, 'm2/e0')]);
  const s2 = b.view.take('m2');
  assert.equal(s2.look.alone, false);
  b.live.look.remove(b.live.elements.filter((e) => e.model.key === 'm2'));
  b.view.give(s2);
  assert.deepEqual(b.view.capture().isolated, ['m1/e0', 'm2/e0']);

  // isolated elsewhere, then Isolate ended by hand: the File's isolated ones stay out of it
  const c = scene();
  c.live.look.isolate([el(c, 'm1/e0'), el(c, 'm2/e0')]);
  const s3 = c.view.take('m2');
  c.live.look.remove(c.live.elements.filter((e) => e.model.key === 'm2'));
  c.live.look.restore({ hidden: [], off: [], isolated: null });
  c.view.give(s3);
  assert.equal(c.view.capture().isolated, null);
});

test('the Files and axes a View switches are in the Look\'s step with what it hides; a View the page opens on makes none of them', () => {
  const a = scene(), axis = a.live.axes.items[0];
  Object.defineProperty(axis, 'hidden', { get() { return !this.on; }, set(off) { this.on = !off; } });   // as axes.js has it
  const on = () => [a.live.models.map((m) => !m.hidden), axis.on, a.live.look.summary().hidden], steps = () => a.live.look.summary().undo;
  const view = { hidden: ['m1/e0'], off: [], isolated: null, files: { hidden: ['m2'] }, axes: { off: ['m2:Road'] } };
  a.view.apply(view);
  assert.deepEqual([on(), steps()], [[[true, false], false, 1], 1]);
  a.view.apply(view);
  assert.equal(steps(), 1, 'the same again: no step');
  a.live.look.undo();
  assert.deepEqual([on(), steps()], [[[true, true], true, 0], 0]);
  // one that says nothing of what is hidden: that stays
  a.live.look.hide([el(a, 'm1/e1')]);
  a.view.apply({ files: { hidden: ['m1'] } });
  assert.deepEqual([on(), steps()], [[[false, true], true, 1], 2]);
  a.live.look.undo();
  assert.deepEqual(on(), [[true, true], true, 1]);
  // Whole model leaves Files and axes: no step for them
  a.live.look.undo();
  a.view.apply(a.view.home());
  assert.equal(steps(), 0);
  a.view.apply({ files: view.files, axes: view.axes, hidden: [], off: [], isolated: null }, { start: true });
  assert.deepEqual([on(), steps()], [[[true, false], false, 0], 0]);
});
