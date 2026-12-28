// Drawings (.dwg, .dxf) to the viewer's .glb (src/dwg/): read with acad-ts, walked into items,
// written as Elements. The drawings are made here with acad-ts's own writers, so no drawing of
// anyone's is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import validator from 'gltf-validator';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as acad from '@node-projects/acad-ts';
import { readDrawing, walkDrawing, formatOf, drawingEnv, geolocationOf, MODEL } from '../src/dwg/read.js';
import { customItems, customKind, isAnnotation } from '../src/dwg/civil.js';
import { convertDrawing, drawingScene, SURVEY_DISTANCE } from '../src/dwg/convert.js';

import { makeDrawing, dxfBytes, dwgBytes } from './dwg-sample.mjs';
import { boxSat, cylinderSat, toSab, vaultSat, loftVolume } from './acis-sample.mjs';
import { setRecord, defRecord, drawing as withSets, PROPS, VALUES } from './propsets-sample.mjs';
import { volume6 } from '../src/dwg/acismesh.js';
import { ARC_MOST } from '../src/dwg/geom.js';
import { curvePoint } from '../src/dwg/nurbs.js';

const { XYZ } = acad;
const BOTH = [['dxf', dxfBytes], ['dwg', dwgBytes]];

/** An empty drawing in metres (6) or another unit. */
function drawing(units = 6) {
  const doc = new acad.CadDocument();
  doc.header.insUnits = units;
  return doc;
}
const line = (a, b) => new acad.Line(new XYZ(...a), new XYZ(...b));
const layerOf = (doc, name, { off = false, frozen = false } = {}) => {
  const l = new acad.Layer(name);
  if (off) l.isOn = false;
  if (frozen) l.layerFlags = 1;
  doc.layers.add(l);
  return l;
};
/** A block with these entities in it, and an insert of it in model space (on a layer, if given). */
function insertOf(doc, name, entities, layer) {
  const block = new acad.BlockRecord(name);
  for (const e of entities) block.entities.add(e);
  doc.blockRecords.add(block);
  const ins = new acad.Insert(block);
  if (layer) ins.layer = layer;
  doc.entities.add(ins);
  return ins;
}
const solidOf = (sat) => { const s = new acad.Solid3D(); s.acisData = new TextEncoder().encode(sat); return s; };
const walked = (doc, bytesOf) => walkDrawing(readDrawing(acad, bytesOf(doc)).doc);
const sceneOf = (doc, bytesOf = dxfBytes) => {
  const read = readDrawing(acad, bytesOf(doc));
  return drawingScene(walkDrawing(read.doc), { name: 'x', geolocation: geolocationOf(read.doc) });
};

const flat = (it, k) => it.parts.flatMap((p) => [...p[k]]);
const byName = (items, name) => items.find((i) => i.name === name || i.block === name);

for (const [format, bytesOf] of [['dxf', dxfBytes], ['dwg', dwgBytes]]) {
  test(`a ${format} drawing: entities, blocks, layers, colours`, () => {
    const bytes = bytesOf(makeDrawing());
    assert.equal(formatOf(bytes), format);
    const { doc } = readDrawing(acad, bytes);
    const w = walkDrawing(doc);
    assert.equal(w.units.name, 'm');
    const kinds = w.items.map((i) => i.kind).sort();
    // acad-ts's DWG writer (only these tests write) leaves this drawing's 3D polyline out; its
    // reader reads them: as many in a Civil 3D drawing as LibreDWG does
    const expected = ['3D face', '3D polyline', 'Block', 'Block', 'Circle', 'Line', 'Line', 'Point', 'Polyline'];
    assert.deepEqual(kinds, format === 'dwg' ? expected.filter((k) => k !== '3D polyline') : expected);
    assert.equal(w.skipped.Text, 1);

    const line = w.items.find((i) => i.kind === 'Line' && i.layer === 'WALLS');
    assert.deepEqual(flat(line, 'seg'), [0, 0, 0, 10, 0, 0]);
    assert.equal(line.length, 10);
    assert.deepEqual(line.parts[0].rgb, [255, 0, 0], 'ByLayer: the layer colour');
    assert.equal(line.key, line.handle);

    const circle = w.items.find((i) => i.kind === 'Circle');
    const c = flat(circle, 'seg');
    for (let i = 0; i < c.length; i += 3) assert.ok(Math.abs(Math.hypot(c[i] - 5, c[i + 1] - 5) - 2) < 1e-9, 'normal down: the centre at x = 5');
    assert.ok(circle.parts[0].fg, 'colour 7 on layer 0 is the foreground');

    const lw = w.items.find((i) => i.kind === 'Polyline');
    const s = flat(lw, 'seg');
    for (let i = 2; i < s.length; i += 3) assert.equal(s[i], 7, 'at its elevation');
    assert.ok(Math.abs(lw.length - Math.PI) < 0.01, 'a half circle of radius 1');
    assert.equal(lw.elevation, 7);

    if (format === 'dxf') assert.equal(w.items.find((i) => i.kind === '3D polyline').length, 5);
    assert.equal(flat(w.items.find((i) => i.kind === '3D face'), 'tri').length, 18);
    assert.deepEqual(flat(w.items.find((i) => i.kind === 'Point'), 'pts'), [1, 2, 3]);
    assert.ok(w.items.find((i) => i.layer === 'OFF').hidden, "a layer switched off: its Elements start Hidden");

    const box = byName(w.items, 'BOX');
    assert.equal(box.family, 'BOX');
    assert.equal(box.layer, 'WALLS');
    near(flat(box, 'seg'), [100, 0, 0, 100, 2, 0], 'base point, rotation and scale; the frozen line left out');
    assert.deepEqual(box.parts[0].rgb, [0, 255, 0], 'ByBlock: the insert colour');
    near(flat(byName(w.items, 'OTHER'), 'seg'), [200, 0, 0, 201, 0, 0], 'each block its own base point');
  });
}

function near(a, b, msg, tol = 1e-9) {
  assert.equal(a.length, b.length, msg);
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < tol, `${msg}: ${a} vs ${b}`));
}

test('the .glb: valid, Elements by layer, lines and points as glTF lines and points', async () => {
  const { glb, stats } = convertDrawing(acad, dxfBytes(makeDrawing()), { name: 'test.dxf' });
  const report = await validator.validateBytes(glb, { maxIssues: 20 });
  assert.equal(report.issues.numErrors, 0, JSON.stringify(report.issues.messages));
  assert.equal(stats.survey, false, 'near its origin: its own coordinates');
  const gltf = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
  const root = gltf.scene.children[0];
  assert.equal(root.userData.source, 'DWG');
  assert.deepEqual(root.children.map((c) => c.name).sort(), ['0', 'OFF', 'TERRAIN', 'WALLS']);
  assert.ok(root.userData.layers.find((l) => l.name === 'OFF').on === false);
  const kinds = new Set();
  gltf.scene.traverse((o) => { if (o.isLineSegments) kinds.add('lines'); else if (o.isPoints) kinds.add('points'); else if (o.isMesh) kinds.add('mesh'); });
  assert.deepEqual([...kinds].sort(), ['lines', 'mesh', 'points']);
  const walls = root.children.find((c) => c.name === 'WALLS');
  const line = walls.children.find((c) => c.userData.type === 'Line');
  assert.equal(line.userData.category, 'WALLS');
  assert.equal(line.userData.paramNumbers['Drawing.Length'], 10);
  const off = root.children.find((c) => c.name === 'OFF').children[0];
  assert.equal(off.userData.hidden, true);
});

test('survey coordinates: far from the origin, placed by them, to the millimetre', async () => {
  const dx = 6_601_534.825, dy = 4_699_571.456;
  const { glb, stats } = convertDrawing(acad, dwgBytes(makeDrawing({ dx, dy })), { name: 'far.dwg' });
  assert.ok(Math.hypot(dx, dy) > SURVEY_DISTANCE);
  assert.equal(stats.survey, true);
  const gltf = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
  const root = gltf.scene.children[0];
  assert.deepEqual(root.userData.sharedCoordinates.basisX, [1, 0, 0]);
  const o = root.userData.revitOffsetMetres;
  const point = root.children.find((c) => c.name === 'TERRAIN').children.find((c) => c.userData.type === 'Point');
  point.updateMatrixWorld(true);
  const pos = point.geometry.getAttribute('position');
  const v = point.localToWorld(pos.array.length ? new (await import('three')).Vector3(pos.getX(0), pos.getY(0), pos.getZ(0)) : null);
  // glTF (x, y, z) -> drawing (x + o.x, -z + o.y, y + o.z)
  near([v.x + o[0], -v.z + o[1], v.y + o[2]].map((x) => Math.round(x * 1000) / 1000), [1 + dx, 2 + dy, 3].map((x) => Math.round(x * 1000) / 1000), 'the point');
});

test('units: from the drawing; a drawing without units in the unit chosen', () => {
  const cm = walkDrawing(readDrawing(acad, dxfBytes(makeDrawing({ units: 5 }))).doc);
  assert.equal(drawingScene(cm, { name: 'cm' }).rootExtras.unitScale, 0.01);
  const none = walkDrawing(readDrawing(acad, dxfBytes(makeDrawing({ units: 0 }))).doc);
  assert.equal(drawingScene(none, { name: 'x' }).rootExtras.unitScale, 1);
  const mm = drawingScene(none, { name: 'x', unitless: 'mm' });
  assert.equal(mm.rootExtras.unitScale, 0.001);
  assert.equal(mm.rootExtras.unitless, 'mm');
});

test('a shape far outside the model is left out and counted', () => {
  const doc = makeDrawing();
  doc.entities.add(new acad.Line(new XYZ(0, 0, 0), new XYZ(0, 0, 4_500_000)));
  const scene = drawingScene(walkDrawing(readDrawing(acad, dxfBytes(doc)).doc), { name: 'x' });
  assert.equal(scene.rootExtras.skipped['Far outside the model'], 1);
});

test('3D solids: meshed closed, their volume a computed volume; a region, an open solid: none', async () => {
  for (const bytesOf of [dwgBytes, dxfBytes]) {
    const doc = new acad.CadDocument();
    doc.header.insUnits = 4; // millimetres
    const solid = (Kind, sat, binary) => { const s = new Kind(); s.acisData = binary ? toSab(sat) : new TextEncoder().encode(sat); return s; };
    const named = (e, layer) => { const l = new acad.Layer(layer); doc.layers.add(l); e.layer = l; return e; };
    doc.entities.add(named(solid(acad.Solid3D, boxSat(2000, 3000, 4000), true), 'BOX'));
    doc.entities.add(named(solid(acad.Region, boxSat(1000, 1000, 1000), false), 'REGION'));
    const open = cylinderSat(1000, 1000).replace(/cone-surface \$-1 -1 \$-1 [^#]*#/, 'law-surface $-1 -1 $-1 #');
    doc.entities.add(named(solid(acad.Solid3D, open, false), 'OPEN'));
    // in a block, inserted twice as large
    const block = new acad.BlockRecord('PIER');
    block.entities.add(solid(acad.Solid3D, cylinderSat(500, 1000), true));
    doc.blockRecords.add(block);
    const ins = named(new acad.Insert(block), 'PIERS');
    ins.xScale = 2; ins.yScale = 2; ins.zScale = 2;
    doc.entities.add(ins);
    // and mirrored: its triangles still face out
    const mirrored = named(new acad.Insert(block), 'MIRRORED');
    mirrored.xScale = -2; mirrored.yScale = 2; mirrored.zScale = 2;
    doc.entities.add(mirrored);
    const walked = walkDrawing(readDrawing(acad, bytesOf(doc)).doc).items.find((i) => i.layer === 'MIRRORED');
    assert.ok(volume6(walked.parts[0].tri) > 0, 'a mirrored solid faces out');

    const { glb, stats } = convertDrawing(acad, bytesOf(doc), { name: 'solids' });
    assert.deepEqual(stats.skipped, { '3D solid face, not drawn': 1 });
    const report = await validator.validateBytes(glb, { maxIssues: 20 });
    assert.equal(report.issues.numErrors, 0, JSON.stringify(report.issues.messages));
    const gltf = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
    const root = gltf.scene.children[0];
    const element = (layer) => root.children.find((c) => c.name === layer).children[0].userData;
    const box = element('BOX');
    assert.equal(box.type, '3D solid');
    assert.equal(box.volume_m3, 24);
    assert.equal(box.volumeSource, 'computed');
    for (const layer of ['PIERS', 'MIRRORED']) assert.ok(Math.abs(element(layer).volume_m3 - 2 * Math.PI) < 2 * Math.PI * 3e-3, `${layer}: ${element(layer).volume_m3}`);
    assert.equal(element('REGION').volume_m3, undefined, 'a region holds no volume');
    assert.equal(element('OPEN').volume_m3, undefined, 'nor a solid with a face left out');
  }
});

test('3D solids with a lofted face: drawn whole with their volume, or said to have none, and counted', () => {
  const noSpline = { keep: (f) => f.slice(0, f.indexOf('nubs')) }, UNREAD = 'a face of its solid could not be read for certain';
  for (const [format, bytesOf] of BOTH) {
    const doc = drawing(), on = (layer, e) => { const l = new acad.Layer(layer); doc.layers.add(l); e.layer = l; return e; };
    doc.entities.add(on('PIER', solidOf(vaultSat())));
    doc.entities.add(on('BOX', solidOf(boxSat(2, 3, 4))));
    doc.entities.add(on('UNREAD', solidOf(vaultSat(noSpline))));
    doc.entities.add(on('THIN', solidOf(vaultSat({ from: [0.1, 0.1], to: [0.1, 0.1] }))));
    const open = new acad.Region(); open.acisData = new TextEncoder().encode(boxSat(1, 1, 1).replace('plane-surface', 'law-surface'));
    doc.entities.add(on('REGION', open));
    on('BLOCK', insertOf(doc, 'TWO', [solidOf(boxSat(2, 3, 4)), solidOf(vaultSat(noSpline))]));
    const scene = drawingScene(walkDrawing(readDrawing(acad, bytesOf(doc)).doc), { name: 'lofts' });
    const of = Object.fromEntries(scene.elements.map((e) => [e.category, e.extras])), volume = loftVolume() / 2;
    assert.ok(Math.abs(of.PIER.volume_m3 - volume) < volume * 1e-3, `${format}: ${of.PIER.volume_m3} for ${volume}`);
    assert.deepEqual([of.PIER.volumeSource, of.PIER.noVolume, of.BOX.volume_m3, of.BOX.noVolume], ['computed', undefined, 24, undefined]);
    for (const layer of ['UNREAD', 'THIN', 'BLOCK']) assert.deepEqual([of[layer].volume_m3, of[layer].volumeSource, of[layer].noVolume], [undefined, undefined, UNREAD], `${format}: ${layer}`);
    assert.deepEqual([of.REGION.volume_m3, of.REGION.noVolume], [undefined, undefined], 'a region never has one: nothing to say');
    assert.deepEqual(scene.rootExtras.skipped, { '3D solid face, spline of another kind': 2, '3D solid face, not drawn': 1 });
    // a face left out: no Surface; one drawn whole keeps it, its volume certain or not
    assert.deepEqual(['PIER', 'BOX', 'THIN', 'UNREAD', 'BLOCK', 'REGION'].map((layer) => of[layer].noSurface), [undefined, undefined, undefined, UNREAD, UNREAD, UNREAD], format);
    assert.deepEqual(scene.rootExtras.notes, ['3 elements have no volume: a face of the solid in each could not be read for certain. In Filter, Volume source finds them.',
      '3 elements have no Surface: a face of each is left out. In Filter, Surface source finds them.']);
  }
});

test('a block with a solid that cannot be read has no volume', () => {
  const unreadable = '700 0 1 0\n@2 PB @2 xx @2 yy\n1 1e-6 1e-10\nEnd-of-ACIS-data\n';
  for (const [format, bytesOf] of BOTH) {
    for (const [sat, volume] of [[boxSat(1, 1, 1), 25], [unreadable, undefined], [boxSat(1, 1, 1).replace(/plane-surface/g, 'law-surface'), undefined]]) {
      const doc = drawing();
      insertOf(doc, 'TWO', [solidOf(boxSat(2, 3, 4)), solidOf(sat)]);
      const w = walked(doc, bytesOf);
      assert.equal(w.items.length, 1);
      assert.equal(w.items[0].volume === undefined ? undefined : +w.items[0].volume.toFixed(9), volume, `${format}: ${JSON.stringify(w.skipped)}`);
      assert.equal(!w.items[0].noSurface, volume !== undefined, 'nor a Surface');
    }
  }
});

test('a solid in a scaled block keeps to 1 mm, and is not made finer than that', () => {
  for (const [scale, r] of [[1000, 0.5], [1, 500], [0.01, 50000]]) {
    const doc = drawing(4); // millimetres; always a cylinder of radius 500 mm
    const ins = insertOf(doc, 'UNIT', [solidOf(cylinderSat(r, r))]);
    ins.xScale = ins.yScale = ins.zScale = scale;
    const tri = walked(doc, dxfBytes).items[0].parts[0].tri;
    // the curved side's triangles: from one end to the other
    let worst = 0;
    for (let i = 0; i < tri.length; i += 9) {
      if (tri[i + 2] === tri[i + 5] && tri[i + 5] === tri[i + 8]) continue;
      for (const [a, b] of [[0, 3], [3, 6], [6, 0]]) worst = Math.max(worst, 500 - Math.hypot((tri[i + a] + tri[i + b]) / 2, (tri[i + a + 1] + tri[i + b + 1]) / 2));
    }
    assert.ok(worst > 0.3 && worst <= 1 + 1e-6, `scale ${scale}: ${worst} mm off`);
  }
});

/** How far an item's segments lie beside a curve at most (in the drawing's units); off(x, y): how far a point is from it. */
function besideOf(it, off) {
  const s = flat(it, 'seg');
  let worst = 0;
  for (let i = 0; i < s.length; i += 6) for (const t of [0, 0.25, 0.5, 0.75, 1]) worst = Math.max(worst, off(s[i] + t * (s[i + 3] - s[i]), s[i + 1] + t * (s[i + 4] - s[i + 1])));
  return worst;
}
const piecesOf = (it) => flat(it, 'seg').length / 6;
const circleOf = (r, c = [0, 0]) => { const e = new acad.Circle(); e.center = new XYZ(...c, 0); e.radius = r; return e; };
const arcOf = (r, start, sweep) => { const e = new acad.Arc(); e.center = new XYZ(0, 0, 0); e.radius = r; e.startAngle = start; e.endAngle = start + sweep; return e; };
const bulged = (r, sweep) => { const p = new acad.LwPolyline([new acad.XY(r, 0), new acad.XY(r * Math.cos(sweep), r * Math.sin(sweep))]); p.vertices[0].bulge = Math.tan(sweep / 4); return p; };
const ellipseOf = (a, ratio) => { const e = new acad.Ellipse(); e.center = new XYZ(0, 0, 0); e.majorAxisEndPoint = new XYZ(a, 0, 0); e.radiusRatio = ratio; e.startParameter = 0; e.endParameter = 2 * Math.PI; return e; };

test('arcs, circles, bulges and ellipses lie within 1 mm of their curve whatever the radius, in m, cm, mm and feet, and their Length is right to 1 mm', () => {
  for (const [units, metre] of [[6, 1], [5, 100], [4, 1000], [2, 1 / 0.3048]]) {
    for (const [r, sweep] of [[20, 2 * Math.PI], [100, 1], [300, 1 / 3], [300, 2 / 3], [1000, 0.3]]) {
      const doc = drawing(units), R = r * metre, whole = sweep > 6;
      if (whole) doc.entities.add(circleOf(R));
      else for (const e of [arcOf(R, 1, sweep), bulged(R, sweep)]) doc.entities.add(e);
      for (const it of walked(doc, dxfBytes).items) {
        const say = `${it.kind} of radius ${r} m in unit ${units}`;
        assert.ok(besideOf(it, (x, y) => Math.abs(Math.hypot(x, y) - R)) <= 0.001 * metre * 1.0001, `${say}: ${besideOf(it, (x, y) => Math.abs(Math.hypot(x, y) - R)) / metre} m beside`);
        assert.ok(Math.abs(it.length / metre - r * sweep) < 0.001, `${say}: ${it.length / metre} m long`);
        assert.ok(piecesOf(it) >= Math.ceil((sweep * 32) / Math.PI - 1e-9), `${say}: not fewer pieces than before`);
      }
    }
    // an ellipse of half axes 50 and 30 m; a point's place on it from its angle there
    const doc = drawing(units), [a, b] = [50 * metre, 30 * metre];
    doc.entities.add(ellipseOf(a, 0.6));
    const [it] = walked(doc, dxfBytes).items, s = flat(it, 'seg');
    let worst = 0;
    for (let i = 0; i < s.length; i += 6) {
      const [t0, t1] = [Math.atan2(s[i + 1] / b, s[i] / a), Math.atan2(s[i + 4] / b, s[i + 3] / a)], t = t0 + Math.atan2(Math.sin(t1 - t0), Math.cos(t1 - t0)) / 2;
      worst = Math.max(worst, Math.hypot((s[i] + s[i + 3]) / 2 - a * Math.cos(t), (s[i + 1] + s[i + 4]) / 2 - b * Math.sin(t)));
    }
    assert.ok(worst <= 0.001 * metre * 1.0001, `an ellipse in unit ${units}: ${worst / metre} m beside`);
    assert.ok(Math.abs(it.length / metre - 4 * 50 * 1.2763499431699064) < 0.001);
  }
});

test('an arc in a scaled block keeps to 1 mm as inserted, also when stretched one way, and is not made finer than that', () => {
  // always 20 m as inserted: a circle, and a half circle by a bulge
  for (const scale of [1000, 1, 0.01]) {
    const doc = drawing(), ins = insertOf(doc, 'ROUND', [circleOf(20 / scale), bulged(20 / scale, Math.PI)]);
    ins.xScale = ins.yScale = ins.zScale = scale;
    const [it] = walked(doc, dxfBytes).items, off = besideOf(it, (x, y) => Math.abs(Math.hypot(x, y) - 20));
    assert.ok(off > 0.0009 && off <= 0.001001, `scale ${scale}: ${off} m beside`);
    assert.ok(Math.abs(it.length - 60 * Math.PI) < 0.001);
  }
  const doc = drawing(), ins = insertOf(doc, 'LONG', [circleOf(1)]);
  ins.xScale = 50; ins.yScale = 30;
  const [it] = walked(doc, dxfBytes).items, alone = drawing();
  alone.entities.add(ellipseOf(50, 0.6));
  const [same] = walked(alone, dxfBytes).items;
  assert.equal(piecesOf(it), piecesOf(same), 'as the ellipse it is then');
  assert.ok(Math.abs(it.length - same.length) < 1e-6);
});

test('small circles and arcs keep the pieces they had', () => {
  const doc = drawing();
  for (const r of [0.01, 0.1, 0.4, 0.8]) for (const e of [circleOf(r), arcOf(r, 0, Math.PI / 2)]) doc.entities.add(e);
  assert.deepEqual(walked(doc, dxfBytes).items.map(piecesOf), [64, 16, 64, 16, 64, 16, 64, 16]);
});

test('damaged radii: no more than ARC_MOST pieces each, and as before once a drawing has very many; Files says how many', () => {
  const doc = drawing(), many = Array.from({ length: 1200 }, (_, i) => circleOf(1e6 + i));
  for (const e of many) doc.entities.add(e);
  const w = walked(doc, dxfBytes), n = w.items.map(piecesOf);
  assert.equal(n[0], ARC_MOST);
  assert.equal(n.at(-1), 64);
  assert.ok(n.reduce((a, b) => a + b, 0) < 2.2e6);
  assert.ok(w.items.every((it, i) => Math.abs(it.length - 2 * Math.PI * (1e6 + i)) < 0.001), 'the Length is right all the same');
  assert.ok(w.notes.some((t) => /^1200 curves are too large, or too many, to be drawn to 1 mm/.test(t)), String(w.notes));
});

/** A spline: its control points ([x, y] or [x, y, z]), knots and weights (none: all 1). */
const splineOf = (points, knots, { degree = 3, weights = points.map(() => 1), ...set } = {}) => Object.assign(new acad.Spline(), { degree, controlPoints: points.map(([x, y, z = 0]) => new XYZ(x, y, z)), weights, knots, ...set });
const ONCE = [0, 0, 0, 0, 1, 1, 1, 1], ROUND = (4 / 3) * Math.tan(Math.PI / 8);
/** One cubic piece that goes round a quarter of a circle, and the same curve by its formula. */
const quarter = (r) => [[r, 0], [r, ROUND * r], [ROUND * r, r], [0, r]];
const cubicAt = (c, t) => [0, 1].map((k) => (1 - t) ** 3 * c[0][k] + 3 * t * (1 - t) ** 2 * c[1][k] + 3 * t * t * (1 - t) * c[2][k] + t ** 3 * c[3][k]);
/** The curve at(t), t from 0 to 1: its length, and how far an item's pieces, drawn along it, lie beside it at most. */
function alongCurve(it, at, n = 20000) {
  const s = flat(it, 'seg');
  let length = 0, worst = 0, k = 0, last = null;
  const off = (q, i) => { const [ax, ay, bx, by] = [s[i], s[i + 1], s[i + 3], s[i + 4]], l = (bx - ax) ** 2 + (by - ay) ** 2, f = l ? Math.max(0, Math.min(1, ((q[0] - ax) * (bx - ax) + (q[1] - ay) * (by - ay)) / l)) : 0; return Math.hypot(ax + f * (bx - ax) - q[0], ay + f * (by - ay) - q[1]); };
  for (let i = 0; i <= n; i++) {
    const q = at(i / n);
    if (last) length += Math.hypot(q[0] - last[0], q[1] - last[1]);
    last = q;
    while (k + 6 < s.length && off(q, k + 6) <= off(q, k)) k += 6;
    worst = Math.max(worst, off(q, k));
  }
  return { length, worst };
}

test('splines lie within 1 mm of their curve whatever their size, in m, cm, mm and feet, and their Length is right to 1 mm', () => {
  for (const [units, metre] of [[6, 1], [5, 100], [4, 1000], [2, 1 / 0.3048]]) {
    for (const r of [20, 100, 300, 1000]) {
      const doc = drawing(units), c = quarter(r * metre);
      doc.entities.add(splineOf(c, ONCE));
      const [it] = walked(doc, dxfBytes).items, { worst, length } = alongCurve(it, (t) => cubicAt(c, t)), say = `about a quarter of a circle of ${r} m in unit ${units}`;
      assert.ok(worst <= 0.001 * metre * 1.0001, `${say}: ${worst / metre} m beside`);
      assert.ok(Math.abs(it.length - length) < 0.001 * metre, `${say}: ${it.length / metre} m long, not ${length / metre}`);
      assert.ok(piecesOf(it) >= 31, `${say}: not fewer pieces than before`);
    }
  }
});

test('a spline that bends both ways, one with a sharp bend in a long straight, and one with a corner in it keep to 1 mm', () => {
  for (const [say, c] of [['an S', [[0, 0], [400, 0], [-100, 300], [300, 300]]], ['a sharp bend', [[0, 0], [500, 0], [500, 0], [500, 500]]], ['an uneven one', [[0, 0], [1, 0], [900, 5], [1000, 400]]]]) {
    const doc = drawing();
    doc.entities.add(splineOf(c, ONCE));
    const [it] = walked(doc, dxfBytes).items, { worst, length } = alongCurve(it, (t) => cubicAt(c, t), 200000);
    assert.ok(worst <= 0.0010001, `${say}: ${worst} m beside`);
    assert.ok(Math.abs(it.length - length) < 0.001, `${say}: ${it.length} m long, not ${length}`);
    assert.ok(piecesOf(it) < 3000, `${say}: ${piecesOf(it)} pieces`);
  }
  // two quarters that meet in a corner: a point of it is there
  const doc = drawing(), one = quarter(50), two = one.slice(1).map(([x, y]) => [x - 50, y + 50]).reverse();
  const c = [...one, ...two.slice(1), [-90, 60]].slice(0, 7);
  doc.entities.add(splineOf(c, [0, 0, 0, 0, 1, 1, 1, 2.7, 2.7, 2.7, 2.7]));
  const s = flat(walked(doc, dxfBytes).items[0], 'seg');
  assert.ok(s.some((x, i) => i % 3 === 0 && Math.hypot(x - c[3][0], s[i + 1] - c[3][1]) < 1e-9), 'the corner itself');
});

test('a short bump in a long straight spline is not missed, wherever it is', () => {
  // control points every 100 m, those of the bump close together; knots by the way between them
  for (const r of [0.05, 0.1, 0.2]) for (let k = 0; k < 20; k++) {
    const c = 500 + k * 0.37, P = [], u = [0];
    for (let x = 0; x <= c - 50; x += 100) P.push([x, 0]);
    P.push([c - 3 * r, 0], [c - 2 * r, 0], [c - 1.5 * r, 0], ...Array.from({ length: 7 }, (_, i) => [c - r * Math.cos((i * Math.PI) / 6), r * Math.sin((i * Math.PI) / 6)]), [c + 1.5 * r, 0], [c + 2 * r, 0], [c + 3 * r, 0]);
    for (let x = Math.ceil((c + 50) / 100) * 100; x <= 1000; x += 100) P.push([x, 0]);
    for (let i = 1; i < P.length; i++) u.push(u[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const knots = [0, 0, 0, 0, ...Array.from({ length: P.length - 4 }, (_, j) => (u[j + 1] + u[j + 2] + u[j + 3]) / 3), ...Array(4).fill(u.at(-1))];
    const doc = drawing(), bs = { degree: 3, knots, n: P.length, ctrl: P.flatMap(([x, y]) => [x, y, 0, 1]) };
    doc.entities.add(splineOf(P, knots));
    // looked at closely round the bump, where all of it is
    const [it] = walked(doc, dxfBytes).items, from = (c - 100) / u.at(-1), to = (c + 100) / u.at(-1);
    const s = flat(it, 'seg'), near = [];
    for (let i = 0; i < s.length; i += 6) if (s[i + 3] > c - 5 && s[i] < c + 5) near.push(s.slice(i, i + 6));
    let worst = 0;
    for (let i = 0; i <= 20000; i++) {
      const q = curvePoint(bs, u.at(-1) * (from + ((to - from) * i) / 20000), []);
      if (Math.abs(q[0] - c) > 4) continue;
      worst = Math.max(worst, Math.min(...near.map(([ax, ay, , bx, by]) => { const l = (bx - ax) ** 2 + (by - ay) ** 2, f = l ? Math.max(0, Math.min(1, ((q[0] - ax) * (bx - ax) + (q[1] - ay) * (by - ay)) / l)) : 0; return Math.hypot(ax + f * (bx - ax) - q[0], ay + f * (by - ay) - q[1]); })));
    }
    assert.ok(worst <= 0.0010001, `a bump of ${r} m at ${c}: ${worst} m beside`);
    assert.ok(it.length > 1000 + 0.5 * r, `its way round is in the Length: ${it.length}`);
  }
});

test('a spline in a scaled block keeps to 1 mm as inserted, also when stretched one way, and is not made finer than that', () => {
  for (const scale of [1000, 1, 0.01]) {
    const doc = drawing(), ins = insertOf(doc, 'BEND', [splineOf(quarter(300 / scale), ONCE)]);
    ins.xScale = ins.yScale = ins.zScale = scale;
    const [it] = walked(doc, dxfBytes).items, { worst, length } = alongCurve(it, (t) => cubicAt(quarter(300), t));
    assert.ok(worst > 0.0005 && worst <= 0.0010001, `scale ${scale}: ${worst} m beside`);
    assert.ok(Math.abs(it.length - length) < 0.001);
  }
  const doc = drawing(), ins = insertOf(doc, 'LONG', [splineOf(quarter(1), ONCE)]);
  ins.xScale = 500; ins.yScale = 100;
  const [it] = walked(doc, dxfBytes).items, { worst } = alongCurve(it, (t) => cubicAt(quarter(1).map(([x, y]) => [500 * x, 100 * y]), t));
  assert.ok(worst > 0.0005 && worst <= 0.0010001, `stretched: ${worst} m beside`);
});

test('an arc written as an exact spline (with weights) lies on its circle, to 1 mm', () => {
  for (const r of [5, 20, 300, 1000]) {
    const h = Math.SQRT1_2, doc = drawing();
    doc.entities.add(splineOf([[r, 0], [r, r], [0, r], [-r, r], [-r, 0]], [0, 0, 0, 1, 1, 2, 2, 2], { degree: 2, weights: [1, h, 1, h, 1] }));
    for (const bytesOf of [dxfBytes, dwgBytes]) {
      const [it] = walked(doc, bytesOf).items, off = besideOf(it, (x, y) => Math.abs(Math.hypot(x, y) - r));
      assert.ok(off <= 0.0010001, `radius ${r}: ${off} m beside`);
      assert.ok(Math.abs(it.length - Math.PI * r) < 0.001, `radius ${r}: ${it.length} m long`);
    }
  }
});

test('a spline kept only by the points it goes through is the smooth curve through them, not straight lines', () => {
  // points every 30° of a circle of 40 m: the curve through them is the circle, to a few mm; straight lines are 1.4 m beside it
  const on = (i) => [40 * Math.cos((i * Math.PI) / 6), 40 * Math.sin((i * Math.PI) / 6), 0], fits = (n, set) => Object.assign(new acad.Spline(), { degree: 3, fitPoints: Array.from({ length: n }, (_, i) => new XYZ(...on(i))), ...set });
  const tangents = { startTangent: new XYZ(0, 1, 0), endTangent: new XYZ(0, -1, 0) };
  const doc = drawing();
  doc.entities.add(fits(7, tangents));
  const [it] = walked(doc, dxfBytes).items, off = besideOf(it, (x, y) => Math.abs(Math.hypot(x, y) - 40));
  assert.ok(off < 0.05, `${off} m beside the circle`);
  assert.ok(Math.abs(it.length - 40 * Math.PI) < 0.05);
  const s = flat(it, 'seg'), ends = Array.from({ length: s.length / 3 }, (_, i) => [s[3 * i], s[3 * i + 1]]);
  for (let i = 0; i < 7; i++) assert.ok(Math.min(...ends.map((q) => Math.hypot(q[0] - on(i)[0], q[1] - on(i)[1]))) < 0.5);
  assert.ok(Math.hypot(ends[0][0] - 40, ends[0][1]) < 1e-9 && Math.hypot(ends.at(-1)[0] + 40, ends.at(-1)[1]) < 1e-9, 'from the first to the last');
  // the points as far apart as each other: the same curve whatever its knots go by (1: the root of the chord, 2: all alike), in m and mm
  for (const knotParametrization of [1, 2]) for (const [unit, f] of [[6, 1], [4, 1000]]) {
    const other = drawing(unit), sp = fits(7, { ...tangents, knotParametrization });
    for (const q of sp.fitPoints) { q.x *= f; q.y *= f; }
    other.entities.add(sp);
    const [again] = walked(other, dwgBytes).items, beside = besideOf(again, (x, y) => Math.abs(Math.hypot(x, y) / f - 40));
    assert.ok(Math.abs(beside - off) < 0.002, `knots ${knotParametrization}, unit ${unit}: ${beside} m beside the circle`);
  }
  // two points: a straight line
  const two = drawing();
  two.entities.add(fits(2, {}));
  assert.ok(Math.abs(walked(two, dxfBytes).items[0].length - 80 * Math.sin(Math.PI / 12)) < 1e-6);
});

test('small splines keep the points they had, one at every even step along them', () => {
  const doc = drawing(), all = [0.05, 0.5, 2].map((r) => quarter(r));
  for (const c of all) doc.entities.add(splineOf(c, ONCE));
  walked(doc, dxfBytes).items.forEach((it, i) => {
    const s = flat(it, 'seg');
    assert.equal(s.length / 6, 31);
    for (let k = 0; k < 31; k++) { const q = cubicAt(all[i], k / 31); assert.ok(Math.hypot(s[6 * k] - q[0], s[6 * k + 1] - q[1]) < 1e-9); }
  });
});

test('a spline says in the .glb which of its points only draw it: all but its ends and corners, and those another line ends at', async () => {
  const doc = drawing(), one = quarter(50), tail = [[-40, 80], [-70, 80], [-90, 60]];
  doc.entities.add(splineOf(one, ONCE));
  // two pieces that meet in a corner at (0, 50)
  doc.entities.add(splineOf([...one, ...tail], [0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 2]));
  // in a block with a line from its end and a polyline: only the spline's points
  insertOf(doc, 'MIXED', [splineOf(one, ONCE), line([0, 50, 0], [0, 90, 0]), new acad.Polyline3D([[60, 0, 0], [61, 0, 0], [62, 0, 0], [63, 0, 0]].map((q) => new XYZ(...q)))]);
  doc.entities.add(line([0, 0, 0], [5, 0, 0]));
  const { glb } = convertDrawing(acad, dxfBytes(doc), { name: 'x' });
  assert.equal((await validator.validateBytes(glb, { maxIssues: 20 })).issues.numErrors, 0);
  const gltf = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), ''), root = gltf.scene.children[0], o = root.userData.revitOffsetMetres;
  /** The points of an Element's line that are ends or corners, in the drawing; all of them when it says nothing. */
  const ends = (kind) => root.children[0].children.filter((c) => c.userData.type === kind).map((e) => { const g = e.geometry, p = g.getAttribute('position'), n = g.userData.curve ?? p.count; assert.ok(n <= p.count); return Array.from({ length: n }, (_, i) => [p.getX(i) + e.position.x + o[0], -(p.getZ(i) + e.position.z) + o[1]].map((x) => Math.round(x * 100) / 100 + 0).join()).sort(); });
  assert.deepEqual(ends('Spline'), [['50,0', '0,50'].sort(), ['50,0', '0,50', '-90,60'].sort()]);
  assert.deepEqual(ends('Block'), [['50,0', '0,50', '0,90', '60,0', '61,0', '62,0', '63,0'].sort()]);
  assert.equal(root.children[0].children.find((c) => c.userData.type === 'Line').geometry.userData.curve, undefined);
});

test('damaged splines: no more than ARC_MOST pieces each, or 64 for each of many control points, and as before once a drawing has very many; Files says how many', () => {
  const doc = drawing(), n = 700;
  for (let i = 0; i < n; i++) doc.entities.add(splineOf(quarter(4e7 + i), ONCE));
  doc.entities.add(splineOf([[0, 0], [NaN, 5], [10, 10], [20, 0]], ONCE));
  const t = performance.now(), w = walked(doc, dxfBytes), pieces = w.items.filter((it) => it.length > 1e6).map(piecesOf);
  assert.ok(performance.now() - t < 20000);
  assert.ok(pieces[0] > 0.9 * ARC_MOST && pieces[0] <= ARC_MOST, `${pieces[0]} pieces`);
  assert.equal(pieces.at(-1), 31);
  assert.ok(pieces.reduce((a, b) => a + b, 0) < 2.2e6);
  assert.ok(w.notes.some((x) => new RegExp(`^${n} curves are too large, or too many, to be drawn to 1 mm`).test(x)), String(w.notes));
  // a long one of 1000 control points, 10 km of bends, is not damaged: more than ARC_MOST, and all of it to 1 mm
  const long = drawing(), many = Array.from({ length: 1000 }, (_, i) => [i * 10, i % 2 ? 10 : 0]), knots = [0, 0, 0, ...Array.from({ length: 998 }, (_, i) => i), 997, 997, 997];
  long.entities.add(splineOf(many, knots));
  const w2 = walked(long, dxfBytes), [it] = w2.items, bs = { degree: 3, knots, n: 1000, ctrl: many.flatMap(([x, y]) => [x, y, 0, 1]) };
  assert.ok(piecesOf(it) > ARC_MOST && piecesOf(it) <= 64000, `${piecesOf(it)} pieces`);
  assert.ok(alongCurve(it, (t) => curvePoint(bs, 997 * t), 200000).worst <= 0.0010001);
  assert.deepEqual(w2.notes, []);
});

test('a block on a layer switched off or frozen starts Hidden, whatever is in it', () => {
  for (const [format, bytesOf] of BOTH) {
    for (const how of [{ off: true }, { frozen: true }]) {
      // its content on layer 0 takes the insert's layer; content on a layer switched off, the insert on one that is on
      const doc = drawing();
      insertOf(doc, 'PIER', [line([0, 0, 0], [1, 0, 0])], layerOf(doc, 'PIERS', how));
      const inner = line([0, 0, 0], [2, 0, 0]);
      inner.layer = layerOf(doc, 'INNER', how);
      const text = new acad.TextEntity();
      text.value = 'note';
      insertOf(doc, 'INSIDE', [text, inner], layerOf(doc, 'SHOWN'));
      const w = walked(doc, bytesOf);
      assert.deepEqual(w.items.map((i) => [i.block, i.layer, i.hidden, i.length]), [['PIER', 'PIERS', true, 1], ['INSIDE', 'SHOWN', true, 2]], format);
      assert.deepEqual(w.skipped, { Text: 1 });
    }
  }
});

test('a polyline in a block: its elevation is where it stands, none when a block has several', () => {
  const flatAt = (z) => { const p = new acad.LwPolyline([new acad.XY(0, 0), new acad.XY(1, 0)]); p.elevation = z; return p; };
  for (const [, bytesOf] of BOTH) {
    const doc = drawing();
    insertOf(doc, 'PAD', [flatAt(2)]).insertPoint = new XYZ(0, 0, 50);
    insertOf(doc, 'PADS', [flatAt(2), flatAt(3)]);
    doc.entities.add(flatAt(7));
    assert.deepEqual(walked(doc, bytesOf).items.map((i) => i.elevation), [52, undefined, 7]);
  }
});

test('a closed spline comes back to its start; so does a periodic one, along its own curve', () => {
  const P = Array.from({ length: 8 }, (_, i) => new XYZ(10 * Math.cos((i * Math.PI) / 4), 10 * Math.sin((i * Math.PI) / 4), 0));
  const spline = (points, knots, set) => { const s = new acad.Spline(); s.degree = 3; s.controlPoints = points; s.weights = points.map(() => 1); s.knots = knots; Object.assign(s, set); return s; };
  // clamped, its first control point again at the end; and periodic as AutoCAD writes it: the
  // first three again, the knots running past both ends
  const clamped = [0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 6, 6, 6], periodic = Array.from({ length: 15 }, (_, i) => i - 3);
  for (const [, bytesOf] of BOTH) {
    const doc = drawing();
    doc.entities.add(spline([...P, P[0]], clamped, { isClosed: true }));
    doc.entities.add(spline([...P, ...P.slice(0, 3)], periodic, { isClosed: true, isPeriodic: true }));
    doc.entities.add(spline([...P], [0, 0, 0, 0, 1, 2, 3, 4, 5, 5, 5, 5], {}));
    const [a, b, open] = walked(doc, bytesOf).items;
    for (const it of [a, b]) assert.deepEqual(flat(it, 'seg').slice(0, 3), flat(it, 'seg').slice(-3), 'its end is its start');
    // a uniform cubic through a regular octagon's corners: round, its radius at a knot 10 (2 + cos 45°) / 3
    const at = flat(b, 'seg').slice(0, 2), radii = [];
    for (let i = 0; i < flat(b, 'seg').length; i += 3) radii.push(Math.hypot(...flat(b, 'seg').slice(i, i + 2)));
    assert.ok(Math.abs(Math.hypot(...at) - (10 * (2 + Math.SQRT1_2)) / 3) < 1e-9);
    assert.ok(Math.max(...radii) - Math.min(...radii) < 0.05, 'no kink');
    assert.notDeepEqual(flat(open, 'seg').slice(0, 3), flat(open, 'seg').slice(-3));
  }
});

test('a mesh (MESH) is drawn as its faces', () => {
  for (const [, bytesOf] of BOTH) {
    const doc = drawing(), m = new acad.Mesh();
    m.vertices = [new XYZ(0, 0, 0), new XYZ(1, 0, 0), new XYZ(1, 1, 0), new XYZ(0, 1, 0)];
    m.faces = [[0, 1, 2, 3]];
    m.edges = [];
    doc.entities.add(m);
    const w = walked(doc, bytesOf);
    assert.deepEqual(w.skipped, {});
    assert.equal(w.items[0].kind, 'Mesh');
    assert.deepEqual(flat(w.items[0], 'tri'), [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0]);
  }
});

test('paper space is not the model, also in a DXF that does not say whose an entity is', () => {
  const entity = (y, paper) => ['0', 'LINE', ...(paper ? ['67', '1'] : []), '8', '0', '10', '0', '20', y, '30', '0', '11', '1', '21', y, '31', '0'];
  const dxf = ['  0', 'SECTION', '2', 'ENTITIES', ...entity('0'), ...entity('1'), ...entity('5', true), '0', 'ENDSEC', '0', 'EOF', ''].join('\r\n');
  const w = walkDrawing(readDrawing(acad, new TextEncoder().encode(dxf)).doc);
  assert.deepEqual(w.items.map((i) => flat(i, 'seg')[1]), [0, 1]);
});

test('one stray shape moves neither the origin nor the choice of survey coordinates', () => {
  const at = (x, y) => line([x, y, 0], [x + 0.1, y, 0]);
  // a drawing on the state grid with something left at 0,0
  const grid = drawing();
  for (let i = 0; i < 9; i++) grid.entities.add(at(6_601_534 + i, 4_699_571));
  grid.entities.add(at(0, 0));
  const far = sceneOf(grid);
  assert.ok(far.rootExtras.sharedCoordinates, 'most of it is far from the origin: survey coordinates');
  near(far.rootExtras.revitOffsetMetres, [6_601_538, 4_699_571, 0], 'the origin among the work', 2);
  // and a drawing at its own origin with something 50 km away
  const local = drawing();
  for (let i = 0; i < 9; i++) local.entities.add(at(i, 0));
  local.entities.add(at(50_000, 0));
  const own = sceneOf(local);
  assert.equal(own.rootExtras.sharedCoordinates, undefined, 'its own coordinates');
  near(own.rootExtras.revitOffsetMetres, [4, 0, 0], 'the origin among the work', 2);
});

test('a geolocation: the grid itself, or a local grid with its point and north on it; in degrees: its own coordinates, and a note', () => {
  const geo = (doc, set) => {
    const g = new acad.GeoData();
    g.name = 'ACAD_GEOGRAPHICDATA';
    Object.assign(g, set);
    const d = new acad.CadDictionary('x');
    d.add(g);
    g.hostBlock = doc.modelSpace;
    doc.modelSpace.xDictionary = d;
  };
  for (const [, bytesOf] of BOTH) {
    const made = (set, units = 6) => { const doc = drawing(units); doc.entities.add(line([0, 0, 0], [100, 0, 0])); geo(doc, set); return sceneOf(doc, bytesOf); };
    const grid = made({ coordinatesType: 2, designPoint: new XYZ(10, 20, 0), referencePoint: new XYZ(19.3, 42.4, 0) });
    assert.deepEqual([grid.rootExtras.sharedCoordinates.origin, grid.rootExtras.sharedCoordinates.basisX], [[0, 0, 0], [1, 0, 0]], 'drawn on the grid');

    // in millimetres, its point (1000, 0) at a place on the grid, north towards its x
    const turned = made({ coordinatesType: 1, designPoint: new XYZ(1000, 0, 0), referencePoint: new XYZ(6_601_534, 4_699_571, 0), northDirection: new acad.XY(1, 0) }, 4);
    const sc = turned.rootExtras.sharedCoordinates;
    near(sc.basisX, [0, 1, 0], 'its x runs north');
    near(sc.basisY, [-1, 0, 0], 'its y west');
    near(sc.origin, [6_601_534, 4_699_570, 0], 'the drawing origin, 1 m south of the point');

    const degrees = made({ coordinatesType: 1, designPoint: new XYZ(0, 0, 0), referencePoint: new XYZ(19.3, 42.4, 0) });
    assert.equal(degrees.rootExtras.sharedCoordinates, undefined);
    assert.match(degrees.rootExtras.notes[0], /latitude and longitude/);
  }
});

test('what the reader could not read is counted, and a drawing with nothing to show says so', () => {
  const failing = {
    ...acad,
    DwgReader: { readFromStreamWithConfig: (bytes, cfg, notify) => {
      const doc = acad.DwgReader.readFromStreamWithConfig(bytes, cfg, notify);
      for (const h of [1, 2]) notify(null, new acad.NotificationEventArgs(`Could not read 18 with handle: ${h}`, acad.NotificationType.Error));
      notify(null, new acad.NotificationEventArgs('Entry not found', acad.NotificationType.Warning));
      return doc;
    } },
  };
  const some = convertDrawing(failing, dwgBytes(makeDrawing()), { name: 'x' });
  assert.equal(some.stats.skipped['Damaged, could not be read'], 2);
  assert.deepEqual(some.stats.notes, []);
  const none = convertDrawing(failing, dwgBytes(drawing()), { name: 'x' });
  assert.deepEqual(none.stats.notes, ['Nothing to show was found in it: the file is damaged.']);
  assert.deepEqual(convertDrawing(acad, dwgBytes(drawing()), { name: 'x' }).stats.notes, ['Nothing to show was found in its model space.']);
});

test('shapes with no length are left out and counted, not Elements', () => {
  const doc = drawing();
  doc.entities.add(line([0, 0, 0], [1, 1, 0]));
  const dot = line([1, 1, 0], [1, 1, 0]);
  dot.layer = layerOf(doc, 'EMPTY');
  doc.entities.add(dot);
  const scene = sceneOf(doc);
  assert.equal(scene.rootExtras.elementCount, 1);
  assert.deepEqual(scene.rootExtras.layers.map((l) => [l.name, l.elements]), [['0', 1]]);
  assert.deepEqual(scene.rootExtras.skipped, { 'Without length or area': 1 });
});

test('property sets: an Element\'s parameters, set by set, numbers as numbers; one that cannot be read in a note', async () => {
  const bad = setRecord(0x20, VALUES);
  bad.bits = bad.bits.slice(0, -1);
  const { doc, entity } = withSets([[0x20, 'Road data v1.2', defRecord(PROPS)]], [setRecord(0x20, VALUES)]);
  const own = { objectName: 'LINE', objectType: 19, layer: { name: '0' }, color: acad.Color.byLayer, startPoint: { x: 0, y: 0, z: 0 }, endPoint: { x: 1, y: 0, z: 0 } };
  const entities = [{ ...own, handle: 1, ...entity }, { ...own, handle: 2 }, { ...own, handle: 3, ...withSets([], [bad]).entity }];
  const w = walkDrawing({ ...doc, layers: [], header: { insUnits: 6 }, modelSpace: { entities } });
  assert.deepEqual(w.notes, ['1 property set could not be read for certain, so its values are left out: Road data v1.2 1']);
  const { rootExtras, elements } = drawingScene(w, { name: 'x' });
  assert.deepEqual(rootExtras.notes, w.notes);
  const [a, b, c] = elements.map((e) => e.extras);
  assert.deepEqual(a.params, { 'Drawing.Length': '1 m', 'Road data v1 2.Corridor': 'Road A', 'Road data v1 2.Station start': '0', 'Road data v1 2.Station end': '123.456', 'Road data v1 2.Layer no': '1200' });
  assert.deepEqual(a.paramNumbers, { 'Drawing.Length': 1, 'Road data v1 2.Station start': 0, 'Road data v1 2.Station end': 123.456, 'Road data v1 2.Layer no': 1200 });
  for (const x of [b, c]) assert.deepEqual(x.params, { 'Drawing.Length': '1 m' });
});

// ---- Civil 3D objects, through the shapes saved with them (proxy graphics) ----

const G = { SHELL: 9, POLYLINE: 6, LAYER: 16, COLOUR: 14, PUSH: 29, POP: 31, CIRCLE: 2, ARC: 4 };
const pt = (x, y, z) => ({ x, y, z });
function civilEnv() {
  const env = drawingEnv(readDrawing(acad, dxfBytes(makeDrawing())).doc);
  const index = (name) => env.layers.findIndex((l) => l.name === name);
  return { env, index };
}
const object = (objectName, proxyGeometries) => ({ objectName, handle: 0x4eb7, layer: { name: '0' }, color: acad.Color.byLayer, proxyGeometries });

test('a Civil 3D surface: one Element per layer its parts are on', () => {
  const { env, index } = civilEnv();
  const items = customItems(object('AECC_TIN_SURFACE', [
    { graphicsType: G.LAYER, value: index('TERRAIN') },
    { graphicsType: G.SHELL, vertices: [pt(0, 0, 1), pt(1, 0, 1), pt(0, 1, 2)], faces: [[0, 1, 2]], holes: [] },
    { graphicsType: G.LAYER, value: index('WALLS') },
    { graphicsType: G.PUSH, matrix: { m00: 1, m01: 0, m02: 0, m03: 10, m10: 0, m11: 1, m12: 0, m13: 0, m20: 0, m21: 0, m22: 1, m23: 0 } },
    { graphicsType: G.POLYLINE, points: [pt(0, 0, 0), pt(1, 0, 0)] },
    { graphicsType: G.POP },
    { graphicsType: G.POLYLINE, points: [pt(0, 0, 0), pt(0, 1, 0)] },
  ]), MODEL, env);
  assert.deepEqual(items.map((i) => i.key), ['4EB7:TERRAIN', '4EB7:WALLS']);
  assert.ok(items.every((i) => i.kind === 'TIN surface' && i.family === 'Civil 3D' && i.name === 'TIN surface 4EB7'));
  assert.deepEqual(items[0].parts[0].tri, [0, 0, 1, 1, 0, 1, 0, 1, 2]);
  assert.deepEqual(items[0].parts[0].rgb, [0, 255, 0], 'by layer: TERRAIN');
  assert.deepEqual(items[1].parts[0].seg, [10, 0, 0, 11, 0, 0, 0, 0, 0, 0, 1, 0], 'the pushed transform, then back');
  assert.deepEqual(env.notes, []);
});

test("a Civil 3D object's damaged shape is left out and counted, the rest of it drawn", () => {
  const seg = (x) => ({ graphicsType: G.POLYLINE, points: [pt(x, 0, 0), pt(x, 1, 0)] });
  // what acad-ts gives for a shape cut short: its bytes
  const cut = (graphicsType) => ({ graphicsType, data: new Uint8Array(24) });
  for (const type of [G.CIRCLE, G.ARC]) {
    const { env } = civilEnv();
    const items = customItems(object('AECC_PIPE', [seg(0), cut(type), seg(5)]), MODEL, env);
    assert.deepEqual(items[0].parts[0].seg, [0, 0, 0, 0, 1, 0, 5, 0, 0, 5, 1, 0]);
    assert.deepEqual(env.skipped, { 'Pipe, a damaged shape': 1 });
  }
  // a transform cut short: what comes after it has no known place
  const { env } = civilEnv();
  const items = customItems(object('AECC_PIPE', [seg(0), cut(G.PUSH), seg(5)]), MODEL, env);
  assert.deepEqual(items[0].parts[0].seg, [0, 0, 0, 0, 1, 0]);
  assert.deepEqual(env.skipped, { 'Pipe, a damaged shape': 1 });
});

test("a Civil 3D object's arcs lie within 1 mm of their curve, by centre and by three points, also under a transform; their Length is right", () => {
  const { env } = civilEnv(), n = pt(0, 0, 1), on = (r, a) => pt(r * Math.cos(a), r * Math.sin(a), 0), half = { m00: 0.5, m01: 0, m02: 0, m03: 0, m10: 0, m11: 0.5, m12: 0, m13: 0, m20: 0, m21: 0, m22: 0.5, m23: 0 };
  for (const [shape, sweep] of [
    [{ graphicsType: G.ARC, center: pt(0, 0, 0), normal: n, radius: 600, startVectorDirection: pt(1, 0, 0), sweepAngle: 1 / 3 }, 1 / 3],
    [{ graphicsType: 5, point1: on(600, 0), point2: on(600, 0.1), point3: on(600, 1 / 3) }, 1 / 3],
    [{ graphicsType: G.CIRCLE, center: pt(0, 0, 0), normal: n, radius: 600 }, 2 * Math.PI],
    [{ graphicsType: 3, point1: on(600, 0), point2: on(600, 1), point3: on(600, 2) }, 2 * Math.PI],
  ]) for (const [push, r] of [[[], 600], [[{ graphicsType: G.PUSH, matrix: half }], 300]]) {
    const [it] = customItems(object('AECC_ALIGNMENT', [...push, shape]), MODEL, env);
    const off = besideOf(it, (x, y) => Math.abs(Math.hypot(x, y) - r));
    assert.ok(off <= 0.001001 && off > 0.0008, `type ${shape.graphicsType}, radius ${r}: ${off} m beside`);
    assert.ok(Math.abs(it.length - r * sweep) < 0.001, `type ${shape.graphicsType}: ${it.length} m`);
  }
});

test("a Civil 3D object's arc that runs clockwise, or stands upright, is on its own side", () => {
  const { env } = civilEnv(), on = (a) => pt(30 * Math.cos(a), 30 * Math.sin(a), 0), quarter = Math.PI / 2;
  const drawn = (shape) => { const s = flat(customItems(object('AECC_ALIGNMENT', [shape]), MODEL, env)[0], 'seg'); return [s.slice(0, 3), s.slice(-3)]; };
  const is = (got, want, say) => got.flat().forEach((v, i) => assert.ok(Math.abs(v - want.flat()[i]) < 1e-9, `${say}: ${got} for ${want}`));
  is(drawn({ graphicsType: 5, point1: on(quarter), point2: on(quarter / 2), point3: on(0) }), [[0, 30, 0], [30, 0, 0]], 'by three points, clockwise');
  is(drawn({ graphicsType: G.ARC, center: pt(0, 0, 0), normal: pt(0, 0, -1), radius: 30, startVectorDirection: pt(1, 0, 0), sweepAngle: quarter }), [[30, 0, 0], [0, -30, 0]], 'its normal down');
  is(drawn({ graphicsType: G.ARC, center: pt(0, 0, 0), normal: pt(0, -1, 0), radius: 30, startVectorDirection: pt(1, 0, 0), sweepAngle: quarter }), [[30, 0, 0], [0, 0, 30]], 'upright');
});

test('an entity that cannot be drawn is counted, the drawing still read', () => {
  const bad = { objectName: 'CIRCLE', objectType: 18, handle: 7, layer: { name: '0' }, color: acad.Color.byLayer, center: null, radius: 1 };
  const good = { objectName: 'LINE', objectType: 19, handle: 8, layer: { name: '0' }, color: acad.Color.byLayer, startPoint: pt(0, 0, 0), endPoint: pt(1, 0, 0) };
  const block = { name: 'B', entities: [bad, good] };
  const insert = { objectName: 'INSERT', objectType: 7, handle: 9, layer: { name: '0' }, color: acad.Color.byLayer, block };
  const w = walkDrawing({ layers: [], modelSpace: { entities: [bad, good, insert] } });
  assert.deepEqual(w.items.map((i) => i.kind), ['Line', 'Block']);
  assert.equal(w.skipped.Circle, 2);
});

test("a Civil 3D object's true colours, from the bytes acad-ts leaves them in", () => {
  const { env } = civilEnv();
  const colour = (...bytes) => ({ graphicsType: 22, data: Uint8Array.from(bytes) });
  const seg = { graphicsType: G.POLYLINE, points: [pt(0, 0, 0), pt(1, 0, 0)] };
  const items = customItems(object('AECC_PIPE', [colour(30, 20, 10, 0xc2), seg, colour(3, 0, 0, 0xc3), seg]), MODEL, env);
  assert.deepEqual(items[0].parts.map((p) => p.rgb), [[10, 20, 30], [0, 255, 0]]);
});

test('a Civil 3D object in a block: its parts on a layer switched off are left out, as any entity there', () => {
  const { env, index } = civilEnv();
  const seg = (x) => ({ graphicsType: G.POLYLINE, points: [pt(x, 0, 0), pt(x, 1, 0)] });
  const surface = object('AECC_TIN_SURFACE', [{ graphicsType: G.LAYER, value: index('OFF') }, seg(0), { graphicsType: G.LAYER, value: index('WALLS') }, seg(5)]);
  const insert = { objectName: 'INSERT', objectType: 7, handle: 9, layer: { name: 'WALLS' }, color: acad.Color.byLayer, block: { name: 'B', entities: [{ ...surface, objectType: 0 }] } };
  const w = walkDrawing({ layers: env.doc.layers, modelSpace: { entities: [insert] } });
  assert.deepEqual(flat(w.items[0], 'seg'), [5, 0, 0, 5, 1, 0]);
});

test('Civil 3D objects saved without proxy graphics: a box is drawn where the object is, a name at 0,0 is not; a note says what to do', () => {
  const rect = (x, y, z) => ({ graphicsType: G.POLYLINE, points: [pt(x, y, z), pt(x + 150, y, z), pt(x + 150, y + 12, z), pt(x, y + 12, z), pt(x, y, z)] });
  const edge = (x, y) => ({ graphicsType: G.POLYLINE, points: [pt(x, y, 10), pt(x, y, 20)] });
  const name = { graphicsType: 36, data: new Uint8Array(8) }, end = { graphicsType: 21, data: new Uint8Array(4) };
  const tag = object('AECC_CORRIDOR', [name, rect(0, 0, 0), end]);
  const box = object('AECC_TIN_SURFACE', [name, rect(500, 500, 10), rect(500, 500, 20), edge(500, 500), edge(650, 500), edge(650, 512), edge(500, 512), end]);
  const real = object('AECC_FEATURE_LINE', [{ graphicsType: G.LAYER, value: 0 }, { graphicsType: G.POLYLINE, points: [pt(0, 0, 0), pt(5, 0, 0)] }]);
  const entities = [tag, box, real].map((e, i) => ({ ...e, objectType: 0, handle: 100 + i }));
  const w = walkDrawing({ layers: civilEnv().env.doc.layers, modelSpace: { entities } });
  assert.deepEqual(w.items.map((i) => i.kind), ['TIN surface', 'Feature line']);
  assert.deepEqual(w.skipped, { 'Corridor, saved without shapes': 1 });
  assert.equal(w.notes.length, 1, 'no word of contours for a box');
  assert.match(w.notes[0], /^2 Civil 3D objects were saved as a box or a name only.*PROXYGRAPHICS, enter 1/);
});

test('a surface saved as contours: its contours, and a note', () => {
  const { env } = civilEnv();
  const items = customItems(object('AECC_TIN_SURFACE', [{ graphicsType: G.POLYLINE, points: [pt(0, 0, 20), pt(5, 0, 20)] }]), MODEL, env);
  assert.equal(items.length, 1);
  assert.match(env.notes[0], /TIN surface 4EB7: contours only/);
});

test('Civil 3D annotation is skipped and counted; so is an object saved without shapes', () => {
  const { env } = civilEnv();
  assert.deepEqual(customItems(object('AECC_GRAPH_SECTION_VIEW', [{ graphicsType: G.POLYLINE, points: [pt(0, 0, 0), pt(1, 0, 0)] }]), MODEL, env), []);
  assert.deepEqual(customItems(object('AECC_ALIGNMENT', [{ graphicsType: G.LAYER, value: 0 }]), MODEL, env), []);
  assert.deepEqual(env.skipped, { 'Section view': 1, 'Alignment, saved without shapes': 1 });
  for (const n of ['AECC_SECTIONDATABAND_LABELGROUP', 'AECC_SHEET', 'AECC_QUANTITY_TAKEOFF_MATERIAL_SECTION', 'AECC_SECTION', 'AECC_PROFILE', 'AECC_GRAPH_PROFILE_VIEW']) {
    assert.ok(isAnnotation(n), n);
  }
  for (const n of ['AECC_TIN_SURFACE', 'AECC_ALIGNMENT', 'AECC_SAMPLE_LINE', 'AECC_COGO_POINT', 'AECC_CORRIDOR', 'AECC_FEATURE_LINE', 'AECC_PIPE', 'AEC_WALL']) {
    assert.ok(!isAnnotation(n), n);
  }
  assert.equal(customKind('AECC_COGO_POINT'), 'COGO point');
  assert.equal(customKind('AECC_SOME_NEW_THING'), 'Some new thing');
});

test('polyface meshes, as Revit writes its solids into a drawing: closed ones have a volume, whichever way their faces look; a sheet, an open one: none', async () => {
  const doc = new acad.CadDocument();
  doc.header.insUnits = 4; // millimetres
  const layer = (name) => { const l = new acad.Layer(name); doc.layers.add(l); return l; };
  /** A box's polyface mesh at (x, 0, 0); faces: which of its six; inwards: wound the other way. */
  const mesh = (name, x, [a, b, c], { faces = [0, 1, 2, 3, 4, 5], inwards = false, into = doc.entities } = {}) => {
    const m = new acad.PolyfaceMesh();
    for (const [i, j, k] of [[0, 0, 0], [a, 0, 0], [a, b, 0], [0, b, 0], [0, 0, c], [a, 0, c], [a, b, c], [0, b, c]]) {
      const v = new acad.VertexFaceMesh();
      v.location = new acad.XYZ(x + i, j, k);
      if (m.vertices.add) m.vertices.add(v); else m.vertices.push(v);
    }
    const all = [[1, 4, 3, 2], [5, 6, 7, 8], [1, 2, 6, 5], [2, 3, 7, 6], [3, 4, 8, 7], [4, 1, 5, 8]];
    for (const f of faces.map((n) => (inwards ? [...all[n]].reverse() : all[n]))) { const r = new acad.VertexFaceRecord(); [r.index1, r.index2, r.index3, r.index4] = f; m.faces.push(r); }
    if (name) m.layer = layer(name);
    into.add(m);
    return m;
  };
  mesh('FOOTING', 0, [10000, 4000, 1000]);
  mesh('INWARDS', 20000, [2000, 2000, 6000], { inwards: true });
  mesh('OPEN', 30000, [1000, 1000, 1000], { faces: [0, 2, 3, 4, 5] });
  mesh('SHEET', 40000, [1000, 1000, 1000], { faces: [0] });
  // a block of two, one of them wound inwards
  const block = new acad.BlockRecord('PAIR');
  mesh(null, 0, [1000, 1000, 1000], { into: block.entities });
  mesh(null, 3000, [1000, 1000, 2000], { into: block.entities, inwards: true });
  doc.blockRecords.add(block);
  const ins = new acad.Insert(block);
  ins.layer = layer('PAIR');
  ins.insertPoint = new acad.XYZ(50000, 0, 0);
  doc.entities.add(ins);
  const { glb } = convertDrawing(acad, dxfBytes(doc), { name: 'from Revit' });
  const gltf = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
  const of = Object.fromEntries(gltf.scene.children[0].children.map((c) => [c.name, c.children[0].userData]));
  assert.deepEqual(Object.fromEntries(Object.entries(of).map(([k, d]) => [k, d.volume_m3])), { FOOTING: 40, INWARDS: 24, OPEN: undefined, SHEET: undefined, PAIR: 3 });
  assert.equal(of.FOOTING.volumeSource, 'computed');
});
