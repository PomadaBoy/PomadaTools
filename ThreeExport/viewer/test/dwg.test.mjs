// Drawings (.dwg, .dxf) to the viewer's .glb (src/dwg/): read with acad-ts, walked into items,
// written as Elements. The drawings are made here with acad-ts's own writers, so no drawing of
// anyone's is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import validator from 'gltf-validator';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as acad from '@node-projects/acad-ts';
import { readDrawing, walkDrawing, formatOf, drawingEnv, MODEL } from '../src/dwg/read.js';
import { customItems, customKind, isAnnotation } from '../src/dwg/civil.js';
import { convertDrawing, drawingScene, SURVEY_DISTANCE } from '../src/dwg/convert.js';

import { makeDrawing, dxfBytes, dwgBytes } from './dwg-sample.mjs';
import { boxSat, cylinderSat, toSab } from './acis-sample.mjs';
import { volume6 } from '../src/dwg/acismesh.js';

const { XYZ } = acad;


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

function near(a, b, msg) {
  assert.equal(a.length, b.length, msg);
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${msg}: ${a} vs ${b}`));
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

// ---- Civil 3D objects, through the shapes saved with them (proxy graphics) ----

const G = { SHELL: 9, POLYLINE: 6, LAYER: 16, COLOUR: 14, PUSH: 29, POP: 31, CIRCLE: 2 };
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
