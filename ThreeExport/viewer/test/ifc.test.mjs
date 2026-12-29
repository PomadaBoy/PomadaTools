// IFC import: the converter (src/ifc/convert.js) with web-ifc in Node on a sample with known
// answers (test/ifc-sample.mjs), the units, and the whole path in the page: an export opened
// from file:// with no network adds an IFC file through its own engine.
//   dotnet test ../tests/RevitThreeExport.Tests && node --test test/ifc.test.mjs
// With PB_IFC_DIR set to a folder of real IFC files, each is converted too (nothing is kept).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch } from './browser.mjs';
import { buildTree } from '../src/tree.js';
import * as WebIFC from 'web-ifc';
import { convertIfc, det3, surveyOf } from '../src/ifc/convert.js';
import { readValue, unitFactor, unitFactors, numberOf } from '../src/ifc/units.js';
import { writeGlb, toLinear } from '../src/ifc/glbwrite.js';
import { sampleIfc, SAMPLE, sampleShapesIfc, SHAPES, sampleRoundIfc, ROUND, OPENINGS, SECTIONS, TAPERED, WHOLE, byHand } from './ifc-sample.mjs';
import { plane, solidOf, splitByPlane, volume as volumeOf } from '../src/split.js';
import { outsideArea } from '../src/outside.js';
import { wholeFace } from '../src/faces.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', '..', 'tests', 'out');

let api;
before(async () => {
  api = new WebIFC.IfcAPI();
  await api.Init();
  api.SetLogLevel?.(6);
});

function convertText(text, name = 'sample') {
  return convertBytes(Buffer.from(text, 'latin1'), name);
}
function convertBytes(bytes, name) {
  const read = (o, n) => new Uint8Array(bytes.buffer, bytes.byteOffset + o, Math.max(0, Math.min(n, bytes.length - o)));
  return convertIfc(api, WebIFC, { read, name });
}
const gltfOf = (glb) => JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + new DataView(glb.buffer, glb.byteOffset).getUint32(12, true))));
const elementsOf = (gltf) => gltf.nodes.filter((n) => n.extras?.id && n.extras?.category);
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;

// ---------- units and values ----------
test('IFC units: prefixes, squares and cubes, grams, conversion-based units', () => {
  const lines = {
    1: { UnitType: { value: 'LENGTHUNIT' }, Prefix: { value: 'MILLI' }, Name: { value: 'METRE' } },
    2: { UnitType: { value: 'AREAUNIT' }, Prefix: { value: 'MILLI' }, Name: { value: 'SQUARE_METRE' } },
    3: { UnitType: { value: 'VOLUMEUNIT' }, Prefix: { value: 'CENTI' }, Name: { value: 'CUBIC_METRE' } },
    4: { UnitType: { value: 'MASSUNIT' }, Prefix: null, Name: { value: 'GRAM' } },
    5: { UnitType: { value: 'PLANEANGLEUNIT' }, Name: { value: 'DEGREE' }, ConversionFactor: { value: 6 } },
    6: { ValueComponent: { _representationValue: Math.PI / 180, type: 4 }, UnitComponent: { value: 7 } },
    7: { UnitType: { value: 'PLANEANGLEUNIT' }, Prefix: null, Name: { value: 'RADIAN' } },
  };
  const line = (id) => lines[id];
  const f = unitFactors([1, 2, 3, 4, 5].map(line), line);
  assert.ok(near(f.LENGTHUNIT, 1e-3) && near(f.AREAUNIT, 1e-6) && near(f.VOLUMEUNIT, 1e-6) && near(f.MASSUNIT, 1e-3));
  assert.ok(near(f.PLANEANGLEUNIT, Math.PI / 180, 1e-15));
  assert.equal(unitFactor(null, line), 1);
  // values: measures in SI with their symbol, booleans, labels, lists
  assert.deepEqual(readValue({ type: 4, _representationValue: 250, name: 'IFCLENGTHMEASURE' }, f), { text: '0.25 m', number: 0.25 });
  const angle = readValue({ type: 4, _representationValue: 90, name: 'IFCPLANEANGLEMEASURE' }, f);
  assert.equal(angle.text, '90 °');
  assert.ok(near(angle.number, 90, 1e-9));
  assert.deepEqual(readValue({ type: 3, value: 'T', name: 'IFCBOOLEAN' }, f), { text: 'Yes', number: undefined });
  assert.deepEqual(readValue({ type: 3, value: 'F', name: 'IFCBOOLEAN' }, f), { text: 'No', number: undefined });
  assert.deepEqual(readValue({ type: 1, value: '458144', name: 'IFCIDENTIFIER' }, f), { text: '458144', number: undefined });
  assert.deepEqual(readValue({ type: 2, value: 4, name: 'IFCINTEGER' }, f), { text: '4', number: 4 });
  assert.equal(readValue([{ type: 1, value: 'A', name: 'IFCLABEL' }, { type: 1, value: 'B', name: 'IFCLABEL' }], f).text, 'A, B');
  // a quantity's unit kind comes from its class, whatever its value says
  assert.deepEqual(readValue({ type: 4, _representationValue: 4000, name: 'IFCLENGTHMEASURE' }, f, 'LENGTHUNIT'), { text: '4 m', number: 4 });
  assert.ok(Number.isNaN(numberOf(null)));
});

test('IFC geometry helpers: how a matrix scales volumes, colours to linear', () => {
  assert.equal(det3([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), 1);
  assert.equal(det3([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1]), -1);
  assert.ok(near(toLinear(255), 1) && near(toLinear(0), 0));
});

test('IFC survey: map conversion turned and in another unit; a Revit export on shared coordinates; none', () => {
  const lines = { 9: { Name: { value: 'EPSG:31277' }, MapUnit: { value: 10 } }, 10: { UnitType: { value: 'LENGTHUNIT' }, Prefix: { value: 'KILO' }, Name: { value: 'METRE' } } };
  const line = (id) => lines[id];
  const text = (v) => (v && typeof v === 'object' ? v.value : v) ?? null;
  const map = {
    Eastings: { _representationValue: 7412.5, type: 4 }, Northings: { _representationValue: 4900.25, type: 4 }, OrthogonalHeight: { _representationValue: 0.1, type: 4 },
    XAxisAbscissa: { _representationValue: 0, type: 4 }, XAxisOrdinate: { _representationValue: 2, type: 4 }, Scale: null, TargetCRS: { value: 9, type: 5 },
  };
  const s = surveyOf(map, line, text, { LENGTHUNIT: 1e-3 });
  assert.deepEqual(s.origin, [7412500, 4900250, 100]);
  assert.ok(near(s.basisX[0], 0) && near(s.basisX[1], 1) && near(s.basisY[0], -1) && near(s.basisY[1], 0));
  assert.equal(s.location, 'EPSG:31277');
  assert.equal(surveyOf(null, line, text, {}, ['CoordinateReference [CoordinateBase: Shared Coordinates, ProjectSite: Internal]']).from, 'Revit IFC export');
  assert.equal(surveyOf(null, line, text, {}, ['CoordinateReference [CoordinateBase: Project Base Point, ProjectSite: EMO]']), null);
});

test('IFC writer: a .glb the layout of the Revit exporter\'s, shared geometry written once', () => {
  const g = { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), indices: new Uint32Array([0, 1, 2]) };
  const m = (x) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1];
  const { glb } = writeGlb({
    name: 'w', rootExtras: { source: 'IFC' }, geometries: [g], materials: [{ name: 'Steel', rgb: [255, 0, 0], alpha: 1 }],
    elements: [
      { name: 'a', category: 'IfcBeam', extras: { id: 1, category: 'IfcBeam' }, parts: [{ geometry: 0, material: 0, matrix: m(0) }] },
      { name: 'b', category: 'IfcBeam', extras: { id: 2, category: 'IfcBeam' }, parts: [{ geometry: 0, material: 0, matrix: m(5) }, { geometry: 0, material: 0, matrix: m(9) }] },
    ],
  });
  const gl = gltfOf(glb);
  assert.equal(gl.meshes.length, 1);
  assert.equal(gl.accessors.length, 3);
  assert.equal(gl.nodes[0].extras.source, 'IFC');
  assert.deepEqual(gl.nodes[1], { name: 'IfcBeam', children: [2, 5], extras: { kind: 'category' } });
  assert.equal(gl.nodes[2].mesh, 0);
  assert.equal(gl.nodes[2].matrix, undefined, 'identity: no matrix');
  assert.deepEqual(gl.nodes[5].children.map((c) => gl.nodes[c].matrix[12]), [5, 9]);
  assert.equal(gl.accessors[2].componentType, 5123, 'few vertices: 16-bit indices');
  assert.equal(glb.length % 4, 0);
});

// ---------- the converter on the sample ----------
test('IFC convert: classes, types, levels, materials, property sets in SI, IFC and computed volumes, one mesh for two beams', () => {
  const { glb, stats } = convertText(sampleIfc());
  assert.equal(stats.products, 4);
  assert.equal(stats.schema, 'IFC4');
  const gl = gltfOf(glb);
  const els = Object.fromEntries(elementsOf(gl).map((n) => [n.extras.name, n]));
  assert.deepEqual(Object.keys(els).sort(), ['Beam 1', 'Beam 2', 'Column C1', 'Wall A']);
  const wall = els['Wall A'].extras;
  assert.equal(wall.category, 'IfcWall');
  assert.equal(wall.type, 'Basic Wall:Concrete 200');
  assert.equal(wall.level, 'Level 1');
  assert.deepEqual(wall.materials, ['Concrete C30/37']);
  assert.equal(wall.uniqueId, '0PBV000000000000000057');
  assert.equal(wall.params['Pset_WallCommon.IsExternal'], 'Yes');
  assert.equal(wall.params['Pset_WallCommon.FireRating'], 'EI 60');
  assert.equal(wall.params['Qto_WallBaseQuantities.Length'], '4 m', 'millimetres to metres');
  assert.equal(wall.paramNumbers['Qto_WallBaseQuantities.Length'], SAMPLE.wall.length);
  assert.equal(wall.volume_m3, SAMPLE.wall.netVolume);
  assert.equal(wall.volumeSource, 'IFC');
  assert.equal(wall.params['IFC.Tag'], '1001');
  const types = gl.nodes[0].extras.types;
  assert.deepEqual(types[wall.typeRef].params, { 'Pset_WallTypeCommon.Reference': 'C200' });
  const col = els['Column C1'].extras;
  assert.equal(col.params['Pset_Custom.Offset'], '0.25 m');
  assert.equal(col.paramNumbers['Pset_Custom.Offset'], SAMPLE.column.offset);
  assert.equal(col.paramNumbers['Pset_Custom.Count'], 4);
  assert.ok(near(col.volume_m3, 0.48, 1e-6) && col.volumeSource === 'computed');
  for (const b of ['Beam 1', 'Beam 2']) {
    assert.ok(near(els[b].extras.volume_m3, SAMPLE.beam.volume, 1e-6), `${b}: ${els[b].extras.volume_m3}`);
    assert.equal(els[b].extras.volumeSource, 'computed');
    assert.deepEqual(els[b].extras.materials, ['Steel S355']);
  }
  assert.equal(els['Beam 1'].mesh, els['Beam 2'].mesh, 'a mapped item: one mesh, two placements');
  assert.notDeepEqual(els['Beam 1'].matrix, els['Beam 2'].matrix);
  assert.equal(gl.meshes.length, 3);
  // the spatial structure: project > site > building > storey with the four elements
  const sp = gl.nodes[0].extras.spatial;
  assert.equal(sp.roots.length, 1);
  const [cls, name] = sp.nodes[sp.roots[0]];
  assert.deepEqual([cls, name], ['IfcProject', 'Sample project']);
  const storey = Object.values(sp.nodes).find((n) => n[0] === 'IfcBuildingStorey');
  assert.equal(storey[1], 'Level 1');
  assert.equal(storey[3].length, 4);
  // where it is: survey coordinates from the map conversion
  const root = gl.nodes[0].extras;
  assert.equal(root.sharedCoordinates.from, 'IfcMapConversion');
  assert.deepEqual(root.sharedCoordinates.origin, SAMPLE.survey.origin);
});

test('IFC convert: volumes of mirrored, open and holed shapes; whose quantity it is and in what unit', () => {
  const gl = gltfOf(convertText(sampleShapesIfc()).glb);
  const els = Object.fromEntries(elementsOf(gl).map((n) => [n.extras.name, n.extras]));
  assert.equal(els.Site.volume_m3, undefined, 'a terrain has no volume');
  assert.equal(els.Site.volumeSource, undefined);
  for (const [name, { volume, source }] of Object.entries(SHAPES)) {
    const d = els[name];
    assert.equal(d.volumeSource, source, name);
    if (volume == null) assert.equal(d.volume_m3, undefined, `${name}: none, not 0`);
    else assert.ok(near(d.volume_m3, volume, 1e-5), `${name}: ${d.volume_m3} vs ${volume}`);
  }
  // each value in its own unit
  assert.equal(els['Wall with an opening volume'].params['Qto_WallBaseQuantities.OpeningVolume'], '0.3 m³', 'kept as a property');
  const litres = els['Wall measured in litres'];
  assert.deepEqual([litres.params['Qto_WallBaseQuantities.NetVolume'], litres.params['Qto_WallBaseQuantities.Length']], ['2.4 m³', '4 m']);
  const p = els['Wall with an opening volume'];
  assert.deepEqual(Object.fromEntries(Object.entries(p.params).filter(([k]) => k.startsWith('Pset_Test')).map(([k, v]) => [k.slice(10), v])),
    { Strength: '30 MPa', Wind: '0.5 kPa', ThermalTransmittance: '0.24 W/(m²·K)', Layers: '0.1 m, 0.2 m', Cover: '0.035 m', Ratio: '0.8' });
  assert.deepEqual([p.paramNumbers['Pset_Test.Strength'], p.paramNumbers['Pset_Test.Cover']], [30, 0.035]);
});

/** The solid (split.js) of each element of a .glb, about its middle: name -> solid. */
function solidsOf(glb) {
  const gl = gltfOf(glb), bin = glb.byteOffset + 28 + new DataView(glb.buffer, glb.byteOffset).getUint32(12, true);
  const numbersOf = (i) => {
    const a = gl.accessors[i], at = bin + gl.bufferViews[a.bufferView].byteOffset + (a.byteOffset ?? 0), n = a.count * (a.type === 'VEC3' ? 3 : 1);
    return new { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[a.componentType](glb.buffer.slice(at, at + n * (a.componentType === 5123 ? 2 : 4)));
  };
  return Object.fromEntries(elementsOf(gl).map((n) => {
    const parts = n.mesh != null ? [n] : n.children.map((c) => gl.nodes[c]), m0 = parts[0].matrix ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    return [n.extras.name, solidOf(parts.map((c) => {
      const { attributes: { POSITION, NORMAL }, indices } = gl.meshes[c.mesh].primitives[0], matrix = [...(c.matrix ?? m0)];
      for (const k of [12, 13, 14]) matrix[k] -= m0[k];   // from the middle of its box: web-ifc has it there
      return { positions: numbersOf(POSITION), normals: numbersOf(NORMAL), index: numbersOf(indices), matrix };
    }))];
  }));
}
const within = (got, want, what, share = 0.002) => assert.ok(Math.abs(got / want - 1) <= share, `${what}: ${got}, by hand ${want} (${(100 * (got / want - 1)).toFixed(3)} %)`);

for (const [schema, unit] of [['IFC4', 'mm'], ['IFC2X3', 'mm'], ['IFC2X3', 'ft'], ['IFC4', 'ft'], ['IFC4X3_ADD2', 'm']]) {
  test(`IFC convert: round shapes have their m³ and m² to 0.2 % (${schema}, ${unit})`, () => {
    const { glb } = convertText(sampleRoundIfc({ schema, unit })), els = Object.fromEntries(elementsOf(gltfOf(glb)).map((n) => [n.extras.name, n.extras])), solids = solidsOf(glb);
    for (const [name, { volume, surface }] of Object.entries(ROUND)) {
      within(els[name].volume_m3, volume, `${name}, volume`);
      assert.equal(els[name].volumeSource, 'computed');
      within(outsideArea(solids[name]), surface, `${name}, surface`);
    }
    // an Area on the side and on the top of the round column, on the slab round its hole, in the hole
    const face = (name, point, normal) => wholeFace(solids[name], point, normal, { reach: 0.01 });
    const side = face('Round column', [0.5 * Math.cos(0.05), 0, -0.5 * Math.sin(0.05)], [1, 0, 0]), top = face('Round column', [0.1, 2, 0.1], [0, 1, 0]);
    assert.deepEqual([side.curved, side.openings, top.curved], [true, 0, false]);
    within(side.area, 4 * Math.PI, 'side');
    within(top.area, Math.PI / 4, 'top');
    for (const name of ['Slab with a round hole', 'Slab with a round void']) {
      const deck = face(name, [1.5, 0.15, 1.5], [0, 1, 0]), hole = face(name, [0.5 * Math.cos(0.05), 0, -0.5 * Math.sin(0.05)], [-1, 0, 0]);
      within(deck.area, 16 - Math.PI / 4, `${name}, top`);
      within(deck.openings, Math.PI / 4, `${name}, the opening`);
      assert.equal(deck.opens.length, 1);
      within(hole.area, Math.PI * 0.3, `${name}, in the hole`);
    }
    // cut lengthwise off its middle, or on a slant: the pieces add up to it
    for (const name of ['Round column', 'Pipe', 'Pile notched by an opening']) for (const cut of [plane([1, 0, 0], [0.2, 0, 0]), plane([1, 1, 0.3], [0, 0, 0])]) {
      const pieces = Object.values(splitByPlane(solids[name], cut)).filter((s) => s?.t?.length).map((s) => volumeOf(s));
      assert.equal(pieces.length, 2);
      within(pieces[0] + pieces[1], els[name].volume_m3, `${name}, its pieces together`, 1e-6);
    }
  });
}

test('IFC sections by hand: as the steel tables have them', () => {
  for (const [name, { corners, table }] of Object.entries(SECTIONS)) if (table) within(byHand(corners)[0] * 1e4, table, `${name}, cm²`, 0.002);   // (the tables are rounded)
});

for (const [schema, unit, degrees = false] of [['IFC4', 'mm'], ['IFC4', 'ft'], ['IFC2X3', 'mm'], ['IFC2X3', 'ft'], ['IFC4X3_ADD2', 'mm', true]]) {
  test(`IFC convert: steel sections and rounded rectangles have their m³ and m² to 0.2 %, with their fillets and slopes (${schema}, ${unit}${degrees ? ', degrees' : ''})`, () => {
    const { glb } = convertText(sampleRoundIfc({ schema, unit, degrees, sections: true })), els = Object.fromEntries(elementsOf(gltfOf(glb)).map((n) => [n.extras.name, n.extras])), solids = solidsOf(glb), wrong = [];
    const is = (got, want, what, share) => { try { within(got, want, what, share); } catch (e) { wrong.push(e.message); } };
    for (const [name, { corners, hole, since }] of Object.entries(SECTIONS)) {
      if (since && schema === 'IFC2X3') continue;
      const [area, round] = byHand(corners), [less, inside] = hole ? byHand(hole) : [0, 0];
      if (!els[name]) { wrong.push(`${name}: not there`); continue; }
      is(els[name].volume_m3, 6 * (area - less), `${name}, volume`);
      is(outsideArea(solids[name]), 6 * (round + inside) + 2 * (area - less), `${name}, surface`);
    }
    assert.deepEqual(wrong, []);
    const [area, round] = byHand(SECTIONS['HEA 300'].corners), beam = 'Beam with a hole in its web';
    within(els[beam].volume_m3, 6 * area - Math.PI * 0.05 ** 2 * 0.0085, beam);
    within(outsideArea(solids[beam]), 6 * round + 2 * area - 2 * Math.PI * 0.05 ** 2 + 2 * Math.PI * 0.05 * 0.0085, `${beam}, surface`);
    within(els['I with two flanges'].volume_m3, 6 * byHand([[-150, -200], [150, -200], [150, -180], [6, -180, 18], [6, 185, 12], [100, 185], [100, 200], [-100, 200], [-100, 185], [-6, 185, 12], [-6, -180, 18], [-150, -180]])[0], 'I with two flanges');
    if (schema !== 'IFC2X3') {
      for (const [name] of TAPERED) assert.ok(els[name]?.volume_m3 > 0.01, `${name}: there`);
      within(els['Tapered I'].volume_m3, area + 0.1 * 0.0085, 'Tapered I');   // (0.2 m more web at one end)
    }
    // the fillet is there, as a curve of its own, and the pieces a Zone cuts it into add up to it
    const fillet = wholeFace(solids['HEA 300'], [0.004251 + 0.027 * (1 - Math.SQRT1_2), 0, 0.131 - 0.027 * (1 - Math.SQRT1_2)], [Math.SQRT1_2, 0, -Math.SQRT1_2], { reach: 0.005 });
    assert.equal(fillet.curved, true, 'the fillet');
    within(fillet.area, 6 * 0.027 * (Math.PI / 2), 'the fillet', 0.01);
    for (const cut of [plane([1, 0, 0], [0.01, 0, 0]), plane([0, 1, 0], [0, 1, 0]), plane([1, 1, 0.3], [0, 0, 0])]) {
      const pieces = Object.values(splitByPlane(solids['HEA 300'], cut)).filter((s) => s?.t?.length).map((s) => volumeOf(s));
      assert.equal(pieces.length, 2);
      within(pieces[0] + pieces[1], els['HEA 300'].volume_m3, 'its pieces together', 1e-6);
    }
    // where it stands: its middle on its axis, or beside it
    const boxOf = (name) => { const { p } = solids[name], b = [0, 2].map((k) => { const v = p.filter((_, i) => i % 3 === k); return [Math.min(...v), Math.max(...v)]; }); return b.map(([a, c]) => Math.round((c - a) * 1e4) / 1e4); };
    assert.deepEqual(boxOf('HEA 300'), [0.3, 0.29]);
    assert.deepEqual(boxOf('HEA 300, turned and beside its axis').map((v) => Math.round(v * 1000)), [Math.round(300 * 0.6 + 290 * 0.8), Math.round(300 * 0.8 + 290 * 0.6)]);
  });
}

test('IFC convert: a column whose outline is one arc all the way round is there, from whatever angle it goes and however its 2π is rounded, in radians and degrees', () => {
  for (const schema of ['IFC4', 'IFC2X3']) for (const degrees of [false, true]) {
    const { glb, stats } = convertText(sampleRoundIfc({ schema, degrees, whole: true })), nodes = elementsOf(gltfOf(glb)), els = Object.fromEntries(nodes.map((n) => [n.extras.name, n])), solids = solidsOf(glb), names = Object.keys(WHOLE), first = els['Column from -pi to pi'];
    for (const name of names) {
      const said = `${schema}, ${degrees ? 'degrees' : 'radians'}: ${name}`;
      assert.ok(els[name], `${said}: not there`);
      within(els[name].extras.volume_m3, Math.PI, said);
      within(outsideArea(solids[name]), Math.PI * 4.5, `${said}, surface`);
      assert.ok(near(els[name].matrix[12] - first.matrix[12], 6 * (names.indexOf(name) - names.indexOf('Column from -pi to pi')), 0.002), `${said}: where it stands`);
    }
    assert.equal(stats.withoutShape, 0);
    assert.equal(gltfOf(glb).nodes[0].extras.withoutShape, undefined);
  }
});

test('IFC convert: elements whose shape could not be made are said, with what they are; openings, notes and those made of parts are not among them', () => {
  for (const schema of ['IFC4', 'IFC2X3']) {
    const { glb, stats } = convertText(sampleRoundIfc({ schema, lost: true })), gl = gltfOf(glb), said = gl.nodes[gl.scenes[0].nodes[0]].extras.withoutShape;
    assert.equal(stats.withoutShape, 3);
    assert.deepEqual(said.map(({ category, name, why }) => [category, name, why]), [
      ['IfcBeam', 'Beam with an axis only', 'lines'], ['IfcColumn', 'Column cut away', undefined], ['IfcSlab', 'Slab of nothing', undefined]]);
    assert.ok(said.every((e) => /^0PBR\d{18}$/.test(e.uniqueId)));
    const there = elementsOf(gl).map((n) => n.extras.name);
    assert.ok(there.includes('Cover of the roof') && !there.some((n) => said.some((e) => e.name === n)));
  }
});

test('IFC convert: elements of which only one of several bodies could not be made are said; those with an axis or a footprint beside their body, or a body taken away, are not; a mirrored section is made', () => {
  const L = 0.0029, plate = 0.09;
  for (const schema of ['IFC4', 'IFC2X3']) {
    const { glb, stats } = convertText(sampleRoundIfc({ schema, several: true })), gl = gltfOf(glb), els = Object.fromEntries(elementsOf(gl).map((n) => [n.extras.name, n.extras])), solids = solidsOf(glb), root = gl.nodes[gl.scenes[0].nodes[0]].extras;
    assert.deepEqual((root.bodiesMissing ?? []).map(({ category, name }) => [category, name]), [
      ['IfcBeam', 'Box and nothing, of faces'], ['IfcBeam', 'Box and nothing, of shells'], ['IfcBeam', 'Nothing in a joined body'], ['IfcBeam', 'Plate and nothing'], ['IfcBeam', 'Plate and nothing in a map of its own'], ['IfcBeam', 'Plate and nothing, mapped'], ['IfcBeam', 'Plate and nothing, with a hole'], ['IfcBeam', 'Plate joined with nothing']], schema);
    assert.deepEqual(root.cutsMissing.map((e) => e.name), ['Plate less nothing']);
    assert.ok(root.bodiesMissing.every((e) => /^0PBR\d{18}$/.test(e.uniqueId)));
    assert.equal(stats.bodiesMissing, 8);
    assert.deepEqual(root.withoutShape.map((e) => e.name), ['Nothing joined with a plate']);
    for (const [name, m3, m2] of [['Plate and L', plate + L, 0.18 + 1.2 + 2 * L + 0.6], ['Plate and mirrored L', plate + L, 0.18 + 1.2 + 2 * L + 0.6], ['Mirrored L only', L, 2 * L + 0.6], ['Two sections in one, one mirrored', plate + L, null],
      ['Plate with its axis', plate, 1.38], ['Two plates, one cut away', plate, 1.38], ['Two plates, one clipped away', plate, 1.38], ...['shells', 'faces'].flatMap((of) => [`Two boxes of ${of}, one cut away`, `Two boxes of ${of} in one, one cut away`, `Box and nothing, of ${of}`].map((name) => [name, plate, 1.38])), ['A plate twice', 3 * plate, null]]) {
      within(els[name].volume_m3, m3, `${schema}: ${name}`, 1e-5);
      if (m2) within(outsideArea(solids[name]), m2, `${schema}: ${name}, surface`, 0.005);   // (the two bodies go through each other: that counts here as two)
    }
    // mirrored about its own upright axis: the leg stands on the other side
    const right = (name) => { const { p, t } = solids[name], high = [...new Set(t)].filter((i) => -p[3 * i + 2] > 0).map((i) => p[3 * i]); return [Math.min(...high), Math.max(...high)].map((v) => Math.round(v * 1000)); };
    assert.deepEqual([right('L only'), right('Mirrored L only')], [[-50, -40], [40, 50]]);
  }
  assert.equal(convertText(sampleRoundIfc()).stats.bodiesMissing, 0);
  assert.equal(gltfOf(convertText(sampleRoundIfc({ openings: true })).glb).nodes[0].extras.bodiesMissing, undefined);
});

test('IFC convert: a clearance or a spare body beside the body of an element is not drawn or counted; a spare body is, when there is no other', () => {
  const block = [1, 6], hole = 0.25, holed = [1 - hole, 6 - 2 * hole + 2], left = ['Block taken away', 'Nothing, and a clearance'];
  const right = { 'Clearance only': [2.25, 10.5], 'No body in it, and a clearance': [2.25, 10.5], 'Slab of 14 round holes with a clearance': [(40 - hole - 14 * Math.PI * 0.04) * 0.3, null] };
  for (const name of ['Block with a clearance and a hole', 'Opening of nothing, and a spare body', 'Opening with a spare body', 'Opening with a clearance']) right[name] = holed;
  for (const name of ['Block', 'Block with a clearance', 'Block after its clearance', 'Block with a spare body', 'Block with both', 'Spare body only', 'Spare body and an axis', 'Spare body and a clearance', 'Block by another name',
    'Block by another name, with a clearance', 'Block without a name', 'Nothing at all, and a spare body', 'Nothing, and a spare body', 'Nothing, and a spare body, 1 of 2', 'Nothing, and a spare body, 2 of 2',
    'Three sides of a block, and a spare body', 'Flat, and a spare body', 'Block with a spare body of one side']) right[name] = block;
  for (const [schema, unit] of [['IFC4', 'mm'], ['IFC2X3', 'ft'], ['IFC4X3_ADD2', 'm']]) {
    const { glb, stats } = convertText(sampleRoundIfc({ schema, unit, spares: true })), gl = gltfOf(glb), els = Object.fromEntries(elementsOf(gl).map((n) => [n.extras.name, n.extras])), solids = solidsOf(glb), root = gl.nodes[gl.scenes[0].nodes[0]].extras;
    assert.equal(stats.cutApart, 1);   // (the slab, in the pass of its own)
    for (const [name, [m3, m2]] of Object.entries(right)) {
      within(els[name]?.volume_m3, m3, `${schema}: ${name}`, 3e-4);
      if (m2) within(outsideArea(solids[name]), m2, `${schema}: ${name}, surface`, 1e-3);
    }
    assert.deepEqual(root.withoutShape.map((e) => e.name), left, schema);   // (the body of the first can be made, and is wholly in the opening)
    assert.equal(root.bodiesMissing, undefined);
    assert.equal(root.cutsMissing, undefined);
  }
  // far from the origin the model is moved near it all the same, though some bodies are made by themselves first
  const [near0, far] = [false, true].map((far) => { const gl = gltfOf(convertText(sampleRoundIfc({ spares: true, far })).glb); return { at: gl.nodes[gl.scenes[0].nodes[0]].extras.revitOffsetMetres, els: elementsOf(gl) }; });
  far.els.forEach((n, i) => {
    const [a, b] = [[n, far], [near0.els[i], near0]].map(([{ matrix: m }, { at }]) => [m[12] + at[0], at[1] - m[14], m[13] + at[2]]);
    assert.ok(Math.hypot(n.matrix[12], n.matrix[13], n.matrix[14]) < 1000, `${n.extras.name}: near the origin`);
    [5e5, 5e6, 0].forEach((v, k) => assert.ok(near(a[k] - b[k], v, 1e-3), `${n.extras.name}: where it stands`));
  });
});

test('IFC convert: elements with an opening or a cut that could not be made are said; those with one beside them, or one that takes all away, are not', () => {
  const UNCUT = { 'Clipped by a half space of nothing': 1, 'Less a hole and nothing': 0.875, 'Less nothing': 1, 'Less nothing and a hole': 0.875, 'Less nothing, joined': 1.5, 'Less nothing, mapped': 1, 'One opening, one of nothing': 0.875,
    'Opening of a brep with nothing in it': 1, 'Opening of a hole and nothing': 0.875, 'Opening of a hole joined with nothing': 0.875, 'Opening of a shell with nothing in it': 1, 'Opening of nothing': 1, 'Opening of six face sets': null, 'Opening of six face sets with nothing in it': 1,
    'Opening whose points are in a line': 1, 'Opening without depth': 1, 'Opening without width': 1, 'Slab of 14 round holes and one of nothing': (40 - 14 * Math.PI * 0.04) * 0.3, 'Layer of a wall with an opening of nothing': 1 };
  const MADE = { 'Opening of a shell': 0.75, 'Opening of a brep': 0.75, 'Opening beside it': 1, 'Less a block beside it': 1, 'Clipped beside it': 1, 'Opening scaled up': 1 - 0.25 * 0.5, Clipped: 0.5, 'Clipped in one half': 0.75, 'Two openings, one twice': 0.75 };
  for (const [schema, unit] of [['IFC4', 'mm'], ['IFC2X3', 'ft'], ['IFC4X3_ADD2', 'm']]) {
    const { glb, stats } = convertText(sampleRoundIfc({ schema, unit, uncut: true })), gl = gltfOf(glb), els = Object.fromEntries(elementsOf(gl).map((n) => [n.extras.name, n.extras])), root = gl.nodes[gl.scenes[0].nodes[0]].extras;
    assert.deepEqual(root.cutsMissing.map((e) => e.name), Object.keys(UNCUT), schema);
    assert.ok(root.cutsMissing.every((e) => /^0PBR\d{18}$/.test(e.uniqueId) && /^Ifc(Beam|BuildingElementProxy)$/.test(e.category)));
    assert.equal(stats.cutsMissing, Object.keys(UNCUT).length);
    // too much is taken off these: they lack something
    assert.deepEqual(root.bodiesMissing.map((e) => e.name), ['Less a hole that is less nothing', 'Opening that is a hole less nothing'], schema);
    assert.deepEqual(root.withoutShape.map((e) => e.name), ['All of it taken away'], schema);
    for (const [name, m3] of Object.entries({ ...UNCUT, ...MADE })) if (m3) within(els[name].volume_m3, m3, `${schema}: ${name}`, 3e-4);
  }
  assert.equal(convertText(sampleRoundIfc({ openings: true, sections: true })).stats.cutsMissing, 0);
});

test('IFC convert: elements that share one shape have each their own openings, in every order in the file; a shape without any is kept once', () => {
  const m3 = (n) => (120 - n * Math.PI * 0.04) * 0.3, m2 = (n) => 2 * (120 - n * Math.PI * 0.04) + 68 * 0.3 + n * Math.PI * 0.4 * 0.3;
  for (const shared of [[0, 3, 14], [0, 14, 3], [3, 0, 14], [3, 14, 0], [14, 0, 3], [14, 3, 0], [3, 5, 3], [30, 0, 14, 20, 0, 14]]) {
    const { glb } = convertText(sampleRoundIfc({ shared })), els = Object.fromEntries(elementsOf(gltfOf(glb)).map((n) => [n.extras.name, n.extras])), solids = solidsOf(glb);
    shared.forEach((n, k) => {
      const name = `Plank ${k + 1} with ${n}`, said = `${shared}: ${name}`;
      within(els[name].volume_m3, m3(n), said, 3e-4);   // (with more than 12 a hole is 0.6 % smaller)
      within(outsideArea(solids[name]), m2(n), `${said}, surface`, 1e-3);
      const top = wholeFace(solids[name], [14.5, 0.15, 0], [0, 1, 0], { reach: 0.01 });
      assert.equal(top.opens.length, n, `${said}: its holes`);
    });
  }
  // kept once: a hundred without openings, and those with the very same ones
  const kept = (shared) => convertText(sampleRoundIfc({ shared })).stats.geometries, none = kept([0]);
  assert.equal(kept(Array.from({ length: 100 }, () => 0)), none);
  assert.equal(kept([0, 3, 0, 3, 3, 0]), none + 1);
  assert.equal(kept([14, 0, 14, 0]), none + 1);
});

test('IFC convert: elements with very many openings, round ones among them, are cut in a pass of their own, in fewer pieces: their m³ and m², where they stand and their order stay right; a round tower keeps its pieces', () => {
  for (const [schema, unit] of [['IFC4', 'mm'], ['IFC2X3', 'ft']]) {
    const { glb, stats } = convertText(sampleRoundIfc({ schema, unit, openings: true })), nodes = elementsOf(gltfOf(glb)), solids = solidsOf(glb);
    const els = Object.fromEntries(nodes.map((n) => [n.extras.name, n]));
    for (const [name, { volume, surface }] of Object.entries({ ...ROUND, ...OPENINGS })) {
      within(els[name].extras.volume_m3, volume, `${name}, volume`);
      if (surface) within(outsideArea(solids[name]), surface, `${name}, surface`);
    }
    const triangles = (name) => solids[name].t.length / 3;
    assert.ok(triangles('Deck with 40 round holes') < 40 * 4 * 40, `${triangles('Deck with 40 round holes')} triangles: 32 pieces a hole, not 60`);
    assert.equal(stats.computedVolumes, nodes.length, 'none left without its shape');
    assert.equal(stats.cutApart, 3, 'the deck, the wall of the layer and the layer: not the round tower, nor the wall with windows only');
    // each stands 6 m from the one before, in the file's order
    const along = Object.keys({ ...ROUND, ...OPENINGS }).map((name) => { const n = els[name], c = n.matrix ? n : gltfOf(glb).nodes[n.children[0]]; return c.matrix[12]; });
    for (const name of ['Deck with 40 round holes', 'Layer of a wall with 14 round openings']) {
      const i = Object.keys({ ...ROUND, ...OPENINGS }).indexOf(name);
      assert.ok(near(along[i] - along[0], 6 * i, 1e-3), `${name}: ${along[i] - along[0]} m from the first, not ${6 * i}`);
    }
    // the same order as when the file has no such elements
    const order = elementsOf(gltfOf(convertText(sampleRoundIfc({ schema, unit })).glb)).map((n) => n.extras.name);
    assert.deepEqual(nodes.map((n) => n.extras.name).filter((n) => order.includes(n)), order);
  }
});

test('IFC tree: a site with a terrain holds its building; an element holds an assembly without a shape', () => {
  const gl = gltfOf(convertText(sampleShapesIfc()).glb), els = elementsOf(gl);
  const rec = { key: 'm1', name: 'shapes', info: gl.nodes[0].extras, first: 0, count: els.length };
  const rows = [];
  const walk = (n, lv) => { rows.push(`${'  '.repeat(lv)}${n.label} ${n.els.length}`); n.kids.forEach((k) => walk(k, lv + 1)); };
  walk(buildTree([rec], els.map((n) => ({ d: n.extras, key: `m1/${n.extras.uniqueId}`, model: rec, box0: { min: { y: 0 } } })))[0], 0);
  assert.deepEqual(rows.slice(0, 5), ['shapes 9', '  Shapes 9', '    Site 9', '      Building 8', '        Level 1 8']);
  assert.deepEqual(rows.slice(-2), ['      IfcSite 1', '        Site 1'], 'the terrain itself, under its site');
  const stair = rows.findIndex((r) => r.trim() === 'Stair with a shape 2');
  assert.deepEqual(rows.slice(stair, stair + 3).map((r) => r.trim()), ['Stair with a shape 2', 'Railing assembly 1', 'Handrail 1']);
});

test('IFC convert: no map conversion, no survey coordinates; IFC2X3 files open too', () => {
  const { glb, stats } = convertText(sampleIfc({ mapConversion: false }));
  assert.equal(gltfOf(glb).nodes[0].extras.sharedCoordinates, undefined);
  assert.equal(stats.products, 4);
  assert.equal(convertText(sampleIfc({ schema: 'IFC2X3', mapConversion: false })).stats.schema, 'IFC2X3');
});

test('IFC convert: real files from PB_IFC_DIR (skipped without it)', { skip: !process.env.PB_IFC_DIR }, () => {
  for (const f of fs.readdirSync(process.env.PB_IFC_DIR).filter((n) => /\.ifc$/i.test(n))) {
    const file = path.join(process.env.PB_IFC_DIR, f);
    if (fs.statSync(file).size > 50 * 1048576) continue;   // the big ones take minutes
    const { glb, stats } = convertBytes(fs.readFileSync(file), f);
    const els = elementsOf(gltfOf(glb));
    assert.ok(els.length > 0 && els.length === stats.products, f);
    assert.ok(els.every((n) => n.extras.uniqueId && n.extras.category.startsWith('Ifc')), f);
    console.log(`${f}: ${stats.products} elements, ${stats.triangles} triangles, survey: ${stats.survey}`);
  }
});

// ---------- in the page ----------
let browser;
before(async () => { browser = await launch(); });
after(async () => { await browser?.close(); });

async function open(viewport = { width: 1280, height: 800 }, file = path.join(out, 'synthetic.html')) {
  const page = await browser.newPage({ viewport, reducedMotion: 'reduce', acceptDownloads: true });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });   // Save file downloads
  let network = 0;
  await page.route(/^https?:/, (route) => { if (!/fonts\.(googleapis|gstatic)/.test(route.request().url())) network++; route.abort(); });
  await page.goto(pathToFileURL(file).href);
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  await page.waitForSelector('#status', { state: 'hidden' });
  return { page, errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)), network: () => network };
}

test('IFC in the page: an export opened from file:// with no network adds an IFC by survey coordinates; the inspect panel shows its sets', async () => {
  // this test file's own copy: test files run side by side, and one writing the file while another read it broke the read
  const ifcFile = path.join(out, 'ifc-page', 'sample.ifc');
  fs.mkdirSync(path.dirname(ifcFile), { recursive: true });
  fs.writeFileSync(ifcFile, sampleIfc());
  const { page, errors, network } = await open();
  await page.click('#tb-files');
  await page.setInputFiles('#fl-input', ifcFile);
  await page.waitForFunction(() => window.viewer.models().length === 2, null, { timeout: 60000 });
  const models = await page.evaluate(() => window.viewer.models());
  assert.deepEqual([models[1].name, models[1].source, models[1].placedBy, models[1].count], ['sample', 'IFC', 'survey', 4]);
  const all = await page.evaluate(() => window.viewer.elements());
  const ifc = all.filter((e) => e.model === 'm2');
  assert.deepEqual(ifc.map((e) => e.category).sort(), ['IfcBeam', 'IfcBeam', 'IfcColumn', 'IfcWall']);

  // the wall where its survey coordinates put it in the export's frame
  const glb = fs.readFileSync(path.join(out, 'synthetic.glb'));
  const gl = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
  const { revitOffsetMetres: o, sharedCoordinates: sc } = gl.nodes[gl.scenes[0].nodes[0]].extras;
  assert.deepEqual([sc.basisX, sc.basisY], [[1, 0, 0], [0, 1, 0]], 'the sums below take the map of the export as not turned');
  const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const x of [0, 4]) for (const y of [0, 0.2]) for (const z of [0, 3]) {
    const survey = [6612000 + c * x - s * y, 4707990 + s * x + c * y, 107 + z];
    const r = survey.map((v, k) => v - sc.origin[k]);   // the export's map: identity basis
    const p = [r[0] - o[0], r[2] - o[2], -(r[1] - o[1])];
    p.forEach((v, k) => { lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); });
  }
  const wall = ifc.find((e) => e.category === 'IfcWall');
  wall.box[0].forEach((v, k) => assert.ok(Math.abs(v - lo[k]) < 1e-4, `wall min ${k}: ${v} vs ${lo[k]}`));
  wall.box[1].forEach((v, k) => assert.ok(Math.abs(v - hi[k]) < 1e-4, `wall max ${k}: ${v} vs ${hi[k]}`));

  // click a beam with the export hidden: GlobalId, its volume (computed) and the IFC sets
  await page.click('#fl-list li[data-key="m1"] [data-a="eye"]');
  const beam = ifc.find((e) => e.category === 'IfcBeam');
  const mid = beam.box[0].map((v, k) => (v + beam.box[1][k]) / 2);
  await page.evaluate(([a, b]) => window.viewer.fitBox(a, b), [beam.box[0], beam.box[1]]);
  await page.mouse.click(...await page.evaluate((p) => window.viewer.project(p), mid));
  await page.waitForSelector('#panel:not([hidden])');
  const panel = await page.textContent('#panel');
  assert.match(panel, /GlobalId\s*0PBV0000000000000001(06|10)/);
  assert.match(panel, /0\.9 m³ \(computed\)/);
  assert.match(panel, /IfcBeam/);
  assert.match(panel, /Steel S355/);
  assert.equal(network(), 0, 'no network');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('IFC in the page: Files says how many elements have no shape and how many miss a part of it or have an opening that could not be made, and which, also in a saved copy; a file without any says nothing', async () => {
  const dir = path.join(out, 'ifc-page'), lost = path.join(dir, 'lost.ifc'), whole = path.join(dir, 'whole.ifc');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(lost, sampleRoundIfc({ lost: true }));
  const text = sampleRoundIfc({ whole: true, sections: true, shared: [0, 3, 14] });
  fs.writeFileSync(whole, text, 'latin1');
  const parts = path.join(dir, 'parts.ifc'), partsText = sampleRoundIfc({ several: true });
  fs.writeFileSync(parts, partsText, 'latin1');
  const spares = path.join(dir, 'spares.ifc'), sparesText = sampleRoundIfc({ spares: true });
  fs.writeFileSync(spares, sparesText, 'latin1');
  const { page, errors } = await open();
  await page.click('#tb-files');
  await page.setInputFiles('#fl-input', [lost, whole, parts, spares]);
  await page.waitForFunction(() => window.viewer.models().length === 5 && document.querySelectorAll('#fl-list li').length === 5, null, { timeout: 60000 });
  const said = (p) => p.evaluate(() => [...document.querySelectorAll('#fl-list .fl-lost')].map((d) => [d.closest('li').querySelector('.fl-name').textContent, d.open, d.querySelector('summary').textContent, ...[...d.querySelectorAll('.fl-lost-list > span')].map((s) => s.textContent)]));
  const right = [['lost', true, '3 elements left out: no shape could be made', 'IfcBeam 1: Beam with an axis only (only lines in the file)', 'IfcColumn 1: Column cut away', 'IfcSlab 1: Slab of nothing'],
    ['parts', true, '1 element left out: no shape could be made', 'IfcBeam 1: Nothing joined with a plate'],
    ['parts', true, '8 elements miss a part of their shape: it could not be made', 'IfcBeam 8: Box and nothing, of faces · Box and nothing, of shells · Nothing in a joined body · Plate and nothing · Plate and nothing in a map of its own · Plate and nothing, mapped · Plate and nothing, with a hole · Plate joined with nothing'],
    ['parts', true, '1 element has an opening or a cut that could not be made', 'IfcBeam 1: Plate less nothing'],
    ['spares', true, '2 elements left out: no shape could be made', 'IfcBeam 2: Block taken away · Nothing, and a clearance']];
  assert.deepEqual(await said(page), right);
  // each list is opened and closed on its own
  await page.click('#fl-list li[data-key="m4"] .fl-lost >> nth=1 >> summary');
  await page.click('#tb-files');
  await page.click('#tb-files');
  assert.deepEqual((await said(page)).map((l) => l[1]), [true, true, false, true, true]);
  await page.click('#fl-list li[data-key="m4"] .fl-lost >> nth=1 >> summary');
  await page.locator('#files').screenshot({ path: path.join(dir, 'lost.png') });
  await page.click('#tb-views');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#v-file')]);
  const saved = path.join(dir, 'lost-saved.html');
  await dl.saveAs(saved);
  assert.deepEqual(errors(), []);
  await page.close();
  // web-ifc's build for a page takes what is written into the open file more strictly than the one for Node: the same elements and m³ from both
  const glbs = [...fs.readFileSync(saved, 'utf8').matchAll(/<script (?:id="model-glb"|data-model)[^>]*>(H4sI[^<]*)/g)].map((m) => new Uint8Array(zlib.gunzipSync(Buffer.from(m[1], 'base64'))));
  const madeOf = (glb) => elementsOf(gltfOf(glb)).map((n) => [n.extras.name, n.extras.volume_m3]), inPage = madeOf(glbs[2]);
  assert.ok(inPage.length > 45);
  assert.deepEqual(inPage, madeOf(convertText(text).glb));
  assert.deepEqual(madeOf(glbs[3]), madeOf(convertText(partsText).glb));
  assert.deepEqual(madeOf(glbs[4]), madeOf(convertText(sparesText).glb));
  const m3 = Object.fromEntries(madeOf(glbs[4]));
  for (const name of ['Block', 'Block with a clearance', 'Block with a spare body', 'Spare body only', 'Nothing, and a spare body', 'Three sides of a block, and a spare body']) within(m3[name], 1, `${name}, in the page`);
  const again = await open(undefined, saved);
  await again.page.click('#tb-files');
  assert.deepEqual(await said(again.page), right);
  assert.deepEqual(again.errors(), []);
  await again.page.close();
});

test('IFC in the page: a phone asks before opening a big IFC', async () => {
  const { page, errors } = await open({ width: 390, height: 844 });
  const messages = [];
  page.on('dialog', (d) => { messages.push(d.message()); d.dismiss(); });
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(101 * 1048576)], 'big.ifc'));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, cancelable: true }));
  });
  await page.waitForFunction(() => document.querySelector('#fl-note').textContent === '');
  assert.equal(messages.length, 1);
  assert.match(messages[0], /big\.ifc is 101 MB\. A phone may run out of memory/);
  assert.equal((await page.evaluate(() => window.viewer.models())).length, 1, 'declined: nothing added');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('IFC in the page: Save file keeps the IFC (no IFC needed to open the copy), its move, its structure and a hidden file', async () => {
  // this test file's own copy: test files run side by side, and one writing the file while another read it broke the read
  const ifcFile = path.join(out, 'ifc-page', 'sample.ifc');
  fs.mkdirSync(path.dirname(ifcFile), { recursive: true });
  fs.writeFileSync(ifcFile, sampleIfc());
  const first = await open();
  await first.page.click('#tb-files');
  await first.page.setInputFiles('#fl-input', ifcFile);
  await first.page.waitForFunction(() => window.viewer.models().length === 2, null, { timeout: 60000 });
  // move it 1.5 m east, hide the export
  await first.page.click('#fl-list li[data-key="m2"] [data-a="move"]');
  await first.page.locator('#fl-list li[data-key="m2"] .fl-move input').nth(0).fill('1.5');
  await first.page.click('#fl-list li[data-key="m2"] [data-a="apply"]');
  await first.page.click('#fl-list li[data-key="m1"] [data-a="eye"]');
  const before = (await first.page.evaluate(() => window.viewer.elements())).filter((e) => e.model === 'm2');
  await first.page.click('#tb-views');
  const [dl] = await Promise.all([first.page.waitForEvent('download'), first.page.click('#v-file')]);
  const saved = path.join(out, 'ifc-saved.html');
  await dl.saveAs(saved);
  await first.page.waitForFunction(() => /^Saved at/.test(document.querySelector('#v-note').textContent));
  assert.deepEqual(first.errors(), []);
  await first.page.close();

  const text = fs.readFileSync(saved, 'utf8');
  assert.equal(text.match(/<script (id="model-glb"|data-model)[^>]*>H4sI/g).length, 2, 'the export and the converted IFC');
  assert.equal(text.match(/<script id="ifc-engine-(js|wasm)"[^>]*>H4sI/g).length, 2, 'the IFC engine, once');
  const second = await open(undefined, saved);
  const models = await second.page.evaluate(() => window.viewer.models());
  assert.deepEqual(models.map((m) => [m.key, m.name, m.source, m.placedBy, m.count, m.move]),
    [['m1', 'Sintetički model', 'Revit', 'survey', 305, [0, 0, 0]], ['m2', 'sample', 'IFC', 'survey', 4, [1.5, 0, 0]]]);
  const after = await second.page.evaluate(() => window.viewer.elements());
  assert.ok(after.filter((e) => e.model === 'm1').every((e) => !e.shown), 'the export is still hidden');
  after.filter((e) => e.model === 'm2').forEach((e, i) => {
    assert.equal(e.id, before[i].id);
    e.box.flat().forEach((v, k) => assert.ok(Math.abs(v - before[i].box.flat()[k]) < 1e-9, `IFC element ${e.id} in the same place`));
  });
  // its structure came with it
  await second.page.click('#tb-files');
  await second.page.click('#fl-tab-tree');
  assert.deepEqual((await second.page.evaluate(() => window.viewer.tree())).filter((n) => n.key.startsWith('s:m2:3')).map((n) => n.label),
    ['Sample project', 'Site', 'Building', 'Level 1', 'IfcBeam', 'IfcColumn', 'IfcWall']);
  assert.deepEqual(second.errors(), []);
  await second.page.close();
});
