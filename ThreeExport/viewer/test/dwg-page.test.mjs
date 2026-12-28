// Drawings (.dwg, .dxf) in the page: added in Files, read by the drawing engine packed in the
// page, their lines and points drawn in a batch of their own (lines.js), clicked, Hidden at
// start on layers switched off, the Tree by layer, and in Files their units and coordinates.
//   dotnet test ../tests/RevitThreeExport.Tests && node --test test/dwg-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch } from './browser.mjs';
import * as acad from '@node-projects/acad-ts';
import { makeDrawing, makeBigObjectDrawing, dxfBytes, dwgBytes } from './dwg-sample.mjs';
import { walkDrawing } from '../src/dwg/read.js';
import { drawingScene } from '../src/dwg/convert.js';
import { writeGlb } from '../src/ifc/glbwrite.js';
import { boxSat, vaultSat, loftVolume } from './acis-sample.mjs';
import { setRecord, defRecord, drawing, PROPS, VALUES } from './propsets-sample.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', '..', 'tests', 'out');
const near = (a, b, tol, msg) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= tol, `${msg}: ${a} vs ${b}`));

let browser;
before(async () => { browser = await launch(); });
after(async () => { await browser?.close(); });

async function openPage() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route(/^https?:/, (route) => route.abort());
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });   // Save file downloads
  await page.goto(pathToFileURL(path.join(out, 'synthetic.html')).href);
  await page.waitForSelector('#status', { state: 'hidden' });
  await page.click('#tb-files');
  return { page, errors };
}

async function addDrawing(page, file, n) {
  await page.setInputFiles('#fl-input', file);
  // (one that does not open says so in Files, and is not waited for)
  await page.waitForFunction((k) => window.viewer.models().length === k || /Could not open/.test(document.querySelector('#fl-note').textContent), n, { timeout: 60000 });
  assert.doesNotMatch(await page.textContent('#fl-note'), /Could not open/);
  const rec = (await page.evaluate(() => window.viewer.models()))[n - 1];
  const els = (await page.evaluate(() => window.viewer.elements())).filter((e) => e.model === rec.key);
  return { rec, els };
}

test('a layer switched off shown by hand, then a newer drawing without it: with the version back it is shown, as it was; Ctrl+Z then hides it', async () => {
  const file = (name, off) => {
    const doc = new acad.CadDocument(), l = new acad.Layer('OFF'), at = (x) => new acad.Line(new acad.XYZ(x, 0, 0), new acad.XYZ(x, 5, 0));
    doc.header.insUnits = 6;
    l.isOn = false;
    doc.layers.add(l);
    for (const x of [0, 1, 2]) doc.entities.add(at(x));
    if (off) { const e = at(3); e.layer = l; doc.entities.add(e); }
    fs.writeFileSync(path.join(out, name), dxfBytes(doc));
    return path.join(out, name);
  };
  const { page, errors } = await openPage(), { rec, els } = await addDrawing(page, file('layers 1.dxf', true), 2);
  const shown = () => page.evaluate((k) => window.viewer.elements().filter((e) => e.model === k).map((e) => e.shown), rec.key), z = () => page.evaluate(() => document.activeElement?.blur()).then(() => page.keyboard.press('Control+z'));
  assert.deepEqual(els.map((e) => e.shown), [true, true, true, false]);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('h');
  await page.keyboard.press('r');
  assert.deepEqual(await shown(), [true, true, true, true]);
  await Promise.all([page.waitForEvent('filechooser').then((c) => c.setFiles(file('layers 2.dxf', false))), page.click(`#fl-list li[data-key="${rec.key}"] [data-a="replace"]`)]);
  await page.waitForFunction((k) => window.viewer.models().find((m) => m.key === k).count === 3, rec.key);
  await z();
  await page.waitForFunction((k) => window.viewer.models().find((m) => m.key === k).count === 4, rec.key);
  assert.deepEqual(await shown(), [true, true, true, true]);
  await page.waitForTimeout(200);
  await z();
  assert.deepEqual(await shown(), [true, true, true, false]);
  assert.deepEqual(errors.filter((e) => !/ERR_FAILED|net::/.test(e)), []);   // the internet is shut off
  await page.close();
});

test('a drawing in the page: lines drawn and clicked, layers off Hidden, the foreground follows the theme, the Tree by layer', async () => {
  const file = path.join(out, 'drawing.dxf');
  fs.writeFileSync(file, dxfBytes(makeDrawing()));
  const { page, errors } = await openPage();
  const { rec, els } = await addDrawing(page, file, 2);
  assert.equal(rec.source, 'DWG');
  assert.equal(rec.placedBy, 'own', 'near the origin, no geolocation: its own coordinates');
  assert.equal(els.length, 9);
  assert.equal(els.find((e) => e.category === 'OFF').shown, false, 'on a layer switched off: Hidden at start');

  // drawn by the line batch, in the layer's colour; the Hidden one not at all
  const wall = els.find((e) => e.category === 'WALLS' && e.type === 'Line');
  assert.deepEqual(wall.lines, [{ colour: '#ff0000', alpha: 1 }]);
  assert.equal(els.find((e) => e.category === 'OFF').lines[0].alpha, 0);
  const point = els.find((e) => e.type === 'Point');
  assert.equal(point.lines.length, 1, 'a point: one point object');
  // colour 7 (the foreground) is dark on the light theme, light on the dark one
  const circle = () => page.evaluate(() => window.viewer.elements().find((e) => e.type === 'Circle').lines[0].colour);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await page.waitForFunction(() => window.viewer.elements().find((e) => e.type === 'Circle').lines[0].colour === '#404040');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.waitForFunction(() => window.viewer.elements().find((e) => e.type === 'Circle').lines[0].colour === '#d8d8d8');
  assert.equal(await circle(), '#d8d8d8');

  // the other file out of the way; a click on the line selects it and tints it
  await page.click(`#fl-list li[data-key="${(await page.evaluate(() => window.viewer.models()))[0].key}"] [data-a="eye"]`);
  await page.click(`#fl-list li[data-key="${rec.key}"] [data-a="zoom"]`);
  await page.click('#fl-close');
  const [x, y] = await page.evaluate((id) => window.viewer.screenPoint(id), wall.id);
  await page.mouse.click(x + 2, y + 2);   // a few pixels off the line still hits it
  await page.waitForFunction((id) => window.viewer.state().selected === id, wall.id);
  const tinted = await page.evaluate((id) => window.viewer.elements().find((e) => e.id === id).lines[0].colour, wall.id);
  assert.notEqual(tinted, '#ff0000', 'Highlighted: tinted blue');
  await page.keyboard.press('Escape');

  // a Layer's colour given a Transparency: its lines drawn that see-through, solid while selected
  await page.click('#tb-colour');
  await page.click('#c-quick [data-field="Category"]');
  const wi = (await page.evaluate(() => window.viewer.state().colour.entries)).findIndex((e) => e.label === 'WALLS');
  await page.click(`#c-legend button[data-colour="${wi}"]`);
  await page.locator('#cp-alpha').fill('50');
  await page.waitForFunction((id) => window.viewer.elements().find((e) => e.id === id).lines[0].alpha === 0.5, wall.id);
  await page.keyboard.press('Escape');
  await page.click('#tb-colour');   // the panel away from the line
  await page.mouse.click(x + 2, y + 2);
  await page.waitForFunction((id) => window.viewer.state().selected === id, wall.id);
  await page.waitForFunction((id) => window.viewer.elements().find((e) => e.id === id).lines[0].alpha === 1, wall.id);
  await page.keyboard.press('Escape');
  await page.waitForFunction((id) => window.viewer.elements().find((e) => e.id === id).lines[0].alpha === 0.5, wall.id);
  await page.click('#tb-colour');
  await page.click('#c-off');
  await page.waitForFunction((id) => window.viewer.elements().find((e) => e.id === id).lines[0].alpha === 1, wall.id);

  // the Tree: the file, then its layers, then the Elements
  await page.click('#tb-files');
  await page.click('#fl-tab-tree');
  const rows = await page.evaluate(() => window.viewer.tree());
  const at = rows.findIndex((r) => r.kind === 'file' && r.label === 'drawing');
  assert.ok(at >= 0, 'the drawing in the Tree');
  const layers = rows.slice(at + 1).filter((r) => r.level === 1).map((r) => r.label);
  assert.deepEqual(layers, ['0', 'OFF', 'TERRAIN', 'WALLS']);
  assert.ok(!rows.some((r) => r.label === '(no level)' && rows.indexOf(r) > at), 'no levels in a drawing');
  assert.deepEqual(errors.filter((e) => !/ERR_FAILED|net::/.test(e)), []);   // the internet is shut off
  await page.close();
});

test('a drawing in Files: what was left out, survey coordinates switched, a drawing without units read again in mm', async () => {
  // the synthetic model's survey origin is 6 600 000 E, 4 700 000 N, 100 m: a drawing there is placed by them
  const far = path.join(out, 'drawing-survey.dxf');
  fs.writeFileSync(far, dxfBytes(makeDrawing({ dx: 6_600_010, dy: 4_700_020 })));
  const plain = path.join(out, 'drawing-nounits.dxf');
  fs.writeFileSync(plain, dxfBytes(makeDrawing({ units: 0 })));
  const { page, errors } = await openPage();

  const { rec, els } = await addDrawing(page, far, 2);
  assert.equal(rec.placedBy, 'survey', 'far from the origin: survey coordinates');
  const wall = els.find((e) => e.category === 'WALLS' && e.type === 'Line');
  const start = await page.evaluate((b) => window.viewer.toRevit(b[0]), wall.box);
  near(start, [10, 20, -100], 1e-3, 'the line starts at 6 600 010 E, 4 700 020 N, height 0: Revit (10, 20, -100)');
  const row = `#fl-list li[data-key="${rec.key}"]`;
  assert.match(await page.textContent(`${row} .fl-dwg summary`), /^DXF drawing · in m · 1 left out$/);
  await page.click(`${row} .fl-dwg summary`);
  assert.match(await page.textContent(`${row} .fl-dwg`), /Left out: Text 1/);
  assert.equal(await page.isChecked(`${row} input[data-a="survey"]`), true);

  // its coordinates as its own: placed by them, thousands of kilometres off; and back
  await page.uncheck(`${row} input[data-a="survey"]`);
  await page.waitForFunction((k) => window.viewer.models().find((m) => m.key === k).placedBy === 'own', rec.key);
  assert.equal((await page.evaluate(() => window.viewer.models()))[1].placement, 'own');
  await page.check(`${row} input[data-a="survey"]`);
  await page.waitForFunction((k) => window.viewer.models().find((m) => m.key === k).placedBy === 'survey', rec.key);
  const again = await page.evaluate((id) => window.viewer.elements().find((e) => e.id === id).box[0], wall.id);
  near(await page.evaluate((p) => window.viewer.toRevit(p), again), [10, 20, -100], 1e-3, 'back where it was');

  // no units: read in metres, then in millimetres from the file kept while the page is open
  const second = await addDrawing(page, plain, 3);
  assert.equal(second.rec.unitless, 'm');
  const length = (b) => b[1][0] - b[0][0];
  const before = length(second.els.find((e) => e.category === 'WALLS' && e.type === 'Line').box);
  near([before], [10], 1e-6, 'read in metres');
  const row3 = `#fl-list li[data-key="${second.rec.key}"]`;
  assert.match(await page.textContent(`${row3} .fl-dwg summary`), /no units/);
  await page.click(`${row3} .fl-dwg summary`);
  await page.selectOption(`${row3} select[data-a="unitless"]`, 'mm');
  await page.waitForFunction((k) => window.viewer.models().find((m) => m.key === k)?.unitless === 'mm', second.rec.key, { timeout: 60000 });
  const after = (await page.evaluate(() => window.viewer.elements())).filter((e) => e.model === second.rec.key);
  assert.equal(after.length, second.els.length, 'the same Elements');
  near([length(after.find((e) => e.category === 'WALLS' && e.type === 'Line').box)], [0.01], 1e-6, 'read in millimetres');
  assert.equal(after.find((e) => e.category === 'OFF').shown, false, 'still Hidden');
  assert.deepEqual(errors.filter((e) => !/ERR_FAILED|net::/.test(e)), []);   // the internet is shut off
  await page.close();
});

test('a drawing replaced by a newer version keeps its units, and what is new on a layer switched off starts Hidden; a saved page added in Files keeps the survey switch', async () => {
  const first = path.join(out, 'drawing-v1.dxf'), second = path.join(out, 'drawing-v2.dxf');
  fs.writeFileSync(first, dxfBytes(makeDrawing({ units: 0 })));
  const newer = makeDrawing({ units: 0 });
  const added = new acad.Line(new acad.XYZ(0, 0, 0), new acad.XYZ(0, 3, 0));
  added.layer = [...newer.layers].find((l) => l.name === 'OFF');
  newer.entities.add(added);
  fs.writeFileSync(second, dxfBytes(newer));
  const { page, errors } = await openPage();
  const { rec, els } = await addDrawing(page, first, 2);
  const row = `#fl-list li[data-key="${rec.key}"]`;
  const model = () => page.evaluate((k) => window.viewer.models().find((m) => m.key === k), rec.key);
  const elements = async () => (await page.evaluate(() => window.viewer.elements())).filter((e) => e.model === rec.key);
  await page.click(`${row} .fl-dwg summary`);
  await page.selectOption(`${row} select[data-a="unitless"]`, 'mm');
  await page.waitForFunction((k) => window.viewer.models().find((m) => m.key === k)?.unitless === 'mm', rec.key, { timeout: 60000 });

  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(`${row} [data-a="replace"]`)]);
  await chooser.setFiles(second);
  await page.waitForFunction(() => /^Replaced/.test(document.querySelector('#fl-note').textContent), null, { timeout: 60000 });
  assert.equal((await model()).unitless, 'mm', 'still read in millimetres');
  const now = await elements(), off = now.filter((e) => e.category === 'OFF');
  assert.equal(now.length, els.length + 1);
  assert.deepEqual(off.map((e) => e.shown), [false, false], 'the one it had and the new one');
  const wall = now.find((e) => e.category === 'WALLS' && e.type === 'Line');
  near([wall.box[1][0] - wall.box[0][0]], [0.01], 1e-6, '10 mm long');

  // its survey switch ticked, saved, and the saved page added to another: ticked still
  await page.check(`${row} input[data-a="survey"]`);
  await page.waitForFunction((k) => window.viewer.models().find((m) => m.key === k).placement === 'survey', rec.key);
  await page.click('#tb-views');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#v-file')]);
  const saved = path.join(out, 'drawing-saved.html');
  await dl.saveAs(saved);
  assert.deepEqual(errors.filter((e) => !/ERR_FAILED|net::/.test(e)), []);   // the internet is shut off
  await page.close();
  const other = await openPage();
  await other.page.setInputFiles('#fl-input', saved);
  await other.page.waitForFunction(() => window.viewer.models().length === 3, null, { timeout: 60000 });
  assert.equal((await other.page.evaluate(() => window.viewer.models())).find((m) => m.source === 'DWG').placement, 'survey');
  await other.page.close();
});

test('a drawing with a point far away from the rest opens on the rest; Files says so; the point alone is framed when only it shows', async () => {
  const file = path.join(out, 'drawing-stray.dxf'), doc = makeDrawing();
  // twenty lines in 20 m, and the drawing's own few things; a line 900 km away
  for (let i = 0; i < 20; i++) doc.entities.add(new acad.Line(new acad.XYZ(100 + i, 0, 0), new acad.XYZ(100 + i, 5, 0)));
  const l = new acad.Layer('FAR');
  doc.layers.add(l);
  const far = new acad.Line(new acad.XYZ(900_000, 0, 0), new acad.XYZ(900_003, 0, 0));
  far.layer = l;
  doc.entities.add(far);
  fs.writeFileSync(file, dxfBytes(doc));
  const { page, errors } = await openPage();
  const { rec, els } = await addDrawing(page, file, 2);
  const seen = () => page.evaluate(() => { const c = window.viewer.camera(); return Math.hypot(...c.position.map((v, i) => v - c.target[i])); });
  // (the synthetic model is 14 km from the drawing's origin)
  assert.ok(await seen() < 30_000, `the view is ${await seen()} m away`);
  await page.click(`#fl-list li[data-key="${(await page.evaluate(() => window.viewer.models()))[0].key}"] [data-a="eye"]`);
  await page.click('#fit');
  assert.ok(await seen() < 500, `the drawing alone: ${await seen()} m away`);
  await page.click(`#fl-list li[data-key="${rec.key}"] .fl-dwg summary`);
  assert.match(await page.textContent(`#fl-list li[data-key="${rec.key}"] .fl-dwg`), /1 element lies far from the others, 900 km away: the view leaves it out/);
  // the file's own Zoom to, as the whole model's
  await page.click(`#fl-list li[data-key="${rec.key}"] [data-a="zoom"]`);
  assert.ok(await seen() < 500);
  // only the stray shown: Fit goes to it
  const id = els.find((e) => e.category === 'FAR').id;
  await page.click('#fl-tab-tree');
  await page.hover('#tree li:has(.t-l:text-is("FAR"))');   // its buttons show
  await page.click('#tree li:has(.t-l:text-is("FAR")) [data-a="isolate"]');
  await page.click('#fit');
  const box = await page.evaluate((i) => window.viewer.elements().find((e) => e.id === i).box, id);
  const target = await page.evaluate(() => window.viewer.camera().target);
  near(target, box[0].map((v, i) => (v + box[1][i]) / 2), 1, 'looking at it');
  assert.ok(await seen() < 50);
  assert.deepEqual(errors.filter((e) => !/ERR_FAILED|net::/.test(e)), []);   // the internet is shut off
  await page.close();
});

test("an element's property sets: each a group in its properties, a number one to add up in Quantities", async () => {
  // (acad-ts writes no property sets: the .glb the drawing engine would make of such a drawing)
  const { doc, entity } = drawing([[0x20, 'Road data', defRecord(PROPS)]], [setRecord(0x20, VALUES)]);
  const line = (handle, y, more) => ({ objectName: 'LINE', objectType: 19, handle, layer: { name: '0' }, color: acad.Color.byLayer, startPoint: { x: 0, y, z: 0 }, endPoint: { x: 9, y, z: 0 }, ...more });
  const walk = walkDrawing({ ...doc, layers: [], header: { insUnits: 6 }, modelSpace: { entities: [line(1, 0, entity), line(2, 5)] } });
  const file = path.join(out, 'drawing-sets.glb');
  fs.writeFileSync(file, writeGlb(drawingScene(walk, { name: 'sets' })).glb);
  const { page, errors } = await openPage();
  const { rec } = await addDrawing(page, file, 2);
  const pick = (handle) => page.click(`#tree li[data-k="e:${rec.key}/${handle}"] .t-name`);
  await page.click('#fl-tab-tree');
  await page.click(`#tree li[data-k^="d:${rec.key}/"] .t-name`);   // its one layer opened
  await pick(1);
  const groups = () => page.$$eval('#panel details summary', (l) => l.map((x) => x.textContent.trim()));
  await page.waitForFunction(() => /Road data/.test(document.querySelector('#panel')?.textContent ?? ''));
  assert.deepEqual((await groups()).filter((g) => /^(Drawing|Road data|Instance)/.test(g)), ['Drawing 1', 'Road data 4']);
  assert.match(await page.textContent('#panel'), /Station end\s*123\.456/);
  // a number of it from its row: a column with the sum
  await page.click('#panel details:has(summary:has-text("Road data")) summary');
  const row = page.locator('#panel [data-f="Road data.Station end"]').first();
  await row.hover();
  await row.locator('[data-a="qto"]').click();
  await page.waitForFunction(() => window.viewer.qto().open);
  const table = await page.evaluate(() => window.viewer.qto());
  const column = table.head.findIndex((h) => /Station end/.test(h));
  assert.ok(column > 0, table.head.join(', '));
  assert.equal(table.rows.at(-1).cells[column], 123.456, 'its sum');
  await page.click('#q-close');
  // one with none: as any drawing's
  await pick(2);
  await page.waitForFunction(() => /Instance parameters/.test(document.querySelector('#panel')?.textContent ?? ''), null, { timeout: 5000 });
  assert.deepEqual(errors.filter((e) => !/ERR_FAILED|net::/.test(e)), []);   // the internet is shut off
  await page.close();
});

test('zones from a drawing: + Sketch, Pick line lays a drawing\'s line on the plane; a closed one is a shape; every line on its layer at once', async () => {
  // a drawing of pours: two closed outlines and a line on ZONES, a closed outline on OTHER
  const doc = new acad.CadDocument();
  doc.header.insUnits = 6;
  const layer = (name) => { const l = new acad.Layer(name); doc.layers.add(l); return l; };
  const zonesL = layer('ZONES'), otherL = layer('OTHER');
  const outline = (pts, l) => {
    const e = new acad.LwPolyline(pts.map(([x, y]) => new acad.XY(x, y)));
    e.isClosed = true;
    e.layer = l;
    doc.entities.add(e);
  };
  outline([[0, 0], [4, 0], [4, 3], [0, 3]], zonesL);
  outline([[6, 0], [10, 0], [10, 2], [6, 2]], zonesL);
  outline([[0, 10], [1, 10], [1, 11]], otherL);
  const open = new acad.Line(new acad.XYZ(0, 5, 0), new acad.XYZ(10, 5, 0));
  open.layer = zonesL;
  doc.entities.add(open);
  const file = path.join(out, 'pours.dxf');
  fs.writeFileSync(file, dxfBytes(doc));
  const { page, errors } = await openPage();
  const { els } = await addDrawing(page, file, 2);
  const zl = els.filter((e) => e.category === 'ZONES');
  assert.equal(zl.length, 3);
  const big = zl.find((e) => Math.abs(e.box[1][0] - e.box[0][0] - 4) < 1e-6 && Math.abs(e.box[1][2] - e.box[0][2] - 3) < 1e-6);
  assert.ok(big, 'the 4 × 3 outline, in plan (x, z)');
  const level = big.box[0][1];

  // + Sketch in the open, on the grid's level, from a point beside everything on the camera's side
  const all = await page.evaluate(() => window.viewer.elements());
  const lo = [0, 1, 2].map((i) => Math.min(...all.map((e) => e.box[0][i]))), hi = [0, 1, 2].map((i) => Math.max(...all.map((e) => e.box[1][i])));
  const cam = await page.evaluate(() => window.viewer.camera());
  let d = [cam.position[0] - cam.target[0], cam.position[2] - cam.target[2]];
  d = d.map((x) => x / Math.hypot(...d));
  const R = Math.hypot(hi[0] - lo[0], hi[2] - lo[2]) / 2 + 6;
  const P = [(lo[0] + hi[0]) / 2 + d[0] * R, lo[1] - 0.01, (lo[2] + hi[2]) / 2 + d[1] * R];
  await page.evaluate(([a, b]) => window.viewer.fitBox(a, b), [lo.map((v, i) => Math.min(v, P[i]) - 2), hi.map((v, i) => Math.max(v, P[i]) + 2)]);
  await page.click('#tb-files');   // closed
  await page.click('#tb-zones');
  await page.click('#z-sketch');
  const at = await page.evaluate((p) => window.viewer.project(p), P);
  await page.mouse.click(at[0], at[1]);
  let k = await page.evaluate(() => window.viewer.sketch());
  assert.equal(k.free, true);
  await page.click('#z-form [data-tool="dwg"]');
  assert.match(await page.textContent('#z-form'), /Click a line of a drawing/);

  // nothing there: a note; over the 4 × 3 outline's side: it, closed; a click lays it on the plane
  await page.mouse.click(at[0], at[1]);
  assert.match(await page.textContent('#z-note'), /^Click a line of a drawing\./);
  const side = await page.evaluate((p) => window.viewer.project(p), [big.box[0][0], level, (big.box[0][2] + big.box[1][2]) / 2]);
  await page.mouse.move(side[0], side[1]);
  k = await page.evaluate(() => window.viewer.sketch());
  assert.deepEqual(k.picked, { layer: 'ZONES', chains: [[4, true]] });
  assert.equal(k.tip, 'ZONES: closed, a shape');
  await page.mouse.click(side[0], side[1]);
  k = await page.evaluate(() => window.viewer.sketch());
  assert.deepEqual(k.lines.map((l) => [l.points.length, l.closed]), [[4, true]]);
  assert.deepEqual(k.pieces.map((a) => +a.toFixed(6)), [12], 'laid on the grid\'s level, straight down: its plan area');
  // Backspace takes it back; every line on its layer: the two outlines and the line, not OTHER's
  await page.keyboard.press('Backspace');
  await page.check('#z-sk-layer');
  await page.mouse.move(side[0] + 1, side[1]);
  await page.mouse.move(side[0], side[1]);
  k = await page.evaluate(() => window.viewer.sketch());
  assert.deepEqual(k.picked.chains.sort(), [[2, false], [4, true], [4, true]]);
  assert.equal(k.tip, '3 lines (2 closed) on ZONES');
  await page.mouse.click(side[0], side[1]);
  assert.match(await page.textContent('#z-note'), /^Added 3 lines \(2 closed\) from ZONES\./);
  k = await page.evaluate(() => window.viewer.sketch());
  assert.deepEqual(k.pieces.map((a) => +a.toFixed(6)), [8, 12], 'in the open the line divides nothing: it crosses no outline');
  await page.click('#z-form [data-za="finish"]');
  assert.match(await page.textContent('#z-note'), /^Added Zones 1 to 2 from Sketch 1\. They divide every element they cross\./);
  const z = await page.evaluate(() => window.viewer.zones());
  assert.deepEqual(z.zones.map((x) => [+x.area.toFixed(6), x.only, x.on]), [[8, null, null], [12, null, null]]);
  assert.deepEqual(errors.filter((e) => !/ERR_FAILED|net::/.test(e)), []);
  await page.close();
});

test('an arc of 300 m in a drawing: Pick line takes all of it with one click, its zones and an offset are right, drawing and measuring go to its ends, not to the points along it', async () => {
  // a field of 90 × 40 m on FIELD, an arc of 300 m through it (100 m long) and one beside it on ARCS
  const doc = new acad.CadDocument();
  doc.header.insUnits = 6;
  const layer = (name) => { const l = new acad.Layer(name); doc.layers.add(l); return l; }, field = layer('FIELD'), arcs = layer('ARCS');
  const outline = new acad.LwPolyline([[-45, 0], [45, 0], [45, 40], [-45, 40]].map(([x, y]) => new acad.XY(x, y)));
  outline.isClosed = true;
  outline.layer = field;
  doc.entities.add(outline);
  for (const y of [20, 46]) { const e = new acad.Arc(); e.center = new acad.XYZ(0, y - 300, 0); e.radius = 300; e.startAngle = Math.PI / 2 - 1 / 6; e.endAngle = Math.PI / 2 + 1 / 6; e.layer = arcs; doc.entities.add(e); }
  const file = path.join(out, 'arcs.dxf');
  fs.writeFileSync(file, dxfBytes(doc));
  const { page, errors } = await openPage(), sketch = () => page.evaluate(() => window.viewer.sketch()), at = (q) => page.evaluate((x) => window.viewer.sketchAt(x), q);
  const { rec, els } = await addDrawing(page, file, 2);
  await page.click(`#fl-list li[data-key="${(await page.evaluate(() => window.viewer.models()))[0].key}"] [data-a="eye"]`);   // the drawing alone
  await page.click('#tb-files');
  assert.ok(rec);
  const box = els.find((e) => e.category === 'FIELD').box, level = box[0][1];
  await page.evaluate(([a, b]) => window.viewer.fitBox(a, b), [[box[0][0] - 8, level, box[0][2] - 8], [box[1][0] + 8, level, box[1][2] + 8]]);
  await page.click('#tb-zones');
  await page.click('#z-sketch');
  const px = (p) => page.evaluate((x) => window.viewer.project(x), p), free = await px([box[0][0] + 20, level, box[1][2] - 5]);
  await page.mouse.click(...free);
  assert.equal((await sketch()).free, true);
  const pick = async (p) => { await page.mouse.move(p[0] + 1, p[1]); await page.mouse.move(p[0], p[1]); await page.waitForTimeout(50); };
  await page.click('#z-form [data-tool="dwg"]');
  const side = await px([box[0][0], level, box[1][2] - 5]);
  await pick(side);
  await page.mouse.click(...side);
  assert.deepEqual((await sketch()).lines.map((l) => l.points.length), [4]);

  // the arc: one line, all of its pieces; the field in two, each as worked out
  const middle = await px([(box[0][0] + box[1][0]) / 2, level, box[1][2] - 20]);
  await pick(middle);
  let k = await sketch();
  assert.equal(k.picked.chains.length, 1);
  assert.ok(k.picked.chains[0][0] > 60, `${k.picked.chains[0][0]} points`);
  await page.mouse.click(...middle);
  k = await sketch();
  assert.equal(k.lines.length, 2);
  const under = 2 * ((45 * Math.sqrt(300 ** 2 - 45 ** 2) + 300 ** 2 * Math.asin(45 / 300)) / 2 - 280 * 45);
  near([...k.pieces].sort((a, b) => a - b), [under, 3600 - under].sort((a, b) => a - b), 0.1, 'm² of the two pieces');
  // Ctrl+Z, then every line on its layer: both arcs, one line each
  await page.keyboard.press('Control+z');
  await page.check('#z-sk-layer');
  await pick(middle);
  k = await sketch();
  assert.deepEqual([k.picked.chains.length, k.tip], [2, '2 lines on ARCS']);
  await page.uncheck('#z-sk-layer');
  await pick(middle);
  await page.mouse.click(...middle);
  const arc = (await sketch()).lines[1].points, dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

  // a line drawn to it: at its end when near it, though another of its points is nearer; along it where the way meets it
  await page.click('#z-form [data-tool="line"]');
  for (const [end, near1, near2] of [[arc[0], arc[1], arc[2]], [arc.at(-1), arc.at(-2), arc.at(-3)]]) {
    const [a, b, c] = [await at(end), await at(near1), await at(near2)], p = dist(a, b) > 7 ? [a[0] + 0.6 * (b[0] - a[0]), a[1] + 0.6 * (b[1] - a[1])] : dist(a, c) < 9 ? c : b;
    await pick(p);
    k = await sketch();
    assert.ok(k.aim.snapped && dist(k.aim.q, end) < 1e-9, `at the arc's end: ${k.aim.q}, not ${end}`);
  }
  const mid = arc.length >> 1;
  for (const f of [0.3, 0.5, 0.7]) {
    const q = [0, 1].map((i) => arc[mid][i] + f * (arc[mid + 1][i] - arc[mid][i]));
    await pick(await at(q));
    k = await sketch();
    assert.ok(k.aim.snapped && dist(k.aim.q, q) < 0.2 && !arc.some((p) => dist(p, k.aim.q) < 1e-6), `on the arc, at none of its points: ${k.aim.q} for ${q}`);
  }

  // an offset of 2 m: 2 m beside it all along
  await page.click('#z-form [data-tool="edge"]');
  await page.fill('#z-sk-len', '2');
  await pick(middle);
  await page.mouse.click(...middle);
  k = await sketch();
  assert.equal(k.lines.length, 3);
  const off = k.lines[2].points;
  assert.equal(off.length, arc.length);
  near(off.map((p, i) => dist(p, arc[i])), off.map(() => 2), 0.002, 'the offset');
  await page.keyboard.press('Control+z');
  await page.click('#z-form [data-za="finish"]');
  assert.match(await page.textContent('#z-note'), /^Added Zones 1 to 2 from Sketch 1\./);

  // Measure, a distance from near one end of the arc to near the other: from end to end, 600 sin(1/6) m
  await page.click('#tb-zones');
  await page.click('#tb-measure');
  await page.click('#m-mode [data-mode="distance"]');
  const y = (x) => box[1][2] - (Math.sqrt(300 ** 2 - x ** 2) - 280), middleX = (box[0][0] + box[1][0]) / 2, end = 300 * Math.sin(1 / 6);
  for (const side of [-1, 1]) {
    const p = await px([middleX + side * (end - 1), level, y(end - 1)]);
    await pick(p);
    await page.mouse.click(...p);
    await page.waitForTimeout(450);
  }
  const [m] = await page.evaluate(() => window.viewer.measures());
  near([m.d], [2 * end], 1e-4, 'from end to end');
  assert.deepEqual(errors.filter((e) => !/ERR_FAILED|net::/.test(e)), []);
  await page.close();
});

test('a large spline in a drawing: Pick line takes all of it with one click, its zones and an offset are right, drawing and measuring go to its ends, not to the points along it', async () => {
  // a field of 90 × 40 m on FIELD, and through it on CURVES a spline of one cubic piece, 100 m along x, that bends both ways: its control points stand evenly along x, so under it is an integral
  const doc = new acad.CadDocument();
  doc.header.insUnits = 6;
  const layer = (name) => { const l = new acad.Layer(name); doc.layers.add(l); return l; }, field = layer('FIELD'), curves = layer('CURVES');
  const outline = new acad.LwPolyline([[-45, 0], [45, 0], [45, 40], [-45, 40]].map(([x, y]) => new acad.XY(x, y)));
  outline.isClosed = true;
  outline.layer = field;
  doc.entities.add(outline);
  const c = [26, -16, 56, 14], y = (x) => { const t = (x + 50) / 100, s = 1 - t; return s ** 3 * c[0] + 3 * t * s * s * c[1] + 3 * t * t * s * c[2] + t ** 3 * c[3]; };
  const s = new acad.Spline();
  Object.assign(s, { degree: 3, controlPoints: c.map((v, i) => new acad.XYZ(-50 + (i * 100) / 3, v, 0)), weights: [1, 1, 1, 1], knots: [0, 0, 0, 0, 1, 1, 1, 1], layer: curves });
  doc.entities.add(s);
  const file = path.join(out, 'spline.dxf');
  fs.writeFileSync(file, dxfBytes(doc));
  const { page, errors } = await openPage(), sketch = () => page.evaluate(() => window.viewer.sketch()), at = (q) => page.evaluate((x) => window.viewer.sketchAt(x), q), dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const { els } = await addDrawing(page, file, 2);
  await page.click(`#fl-list li[data-key="${(await page.evaluate(() => window.viewer.models()))[0].key}"] [data-a="eye"]`);   // the drawing alone
  await page.click('#tb-files');
  const box = els.find((e) => e.category === 'FIELD').box, level = box[0][1], X = (box[0][0] + box[1][0]) / 2;
  await page.evaluate(([a, b]) => window.viewer.fitBox(a, b), [[box[0][0] - 8, level, box[0][2] - 8], [box[1][0] + 8, level, box[1][2] + 8]]);
  await page.click('#tb-zones');
  await page.click('#z-sketch');
  /** Where (x, y) of the drawing is on the screen. */
  const px = (x, v) => page.evaluate((p) => window.viewer.project(p), [X + x, level, box[1][2] - v]);
  await page.mouse.click(...await px(-25, 35));
  assert.equal((await sketch()).free, true);
  const move = async (p) => { await page.mouse.move(p[0] + 1, p[1]); await page.mouse.move(p[0], p[1]); await page.waitForTimeout(50); };
  const click = async (p) => { await move(p); await page.mouse.click(...p); };
  await page.click('#z-form [data-tool="dwg"]');
  await click(await px(45, 5));
  await page.waitForTimeout(450);   // (two clicks, not a double one)
  const on = await px(5, y(5));
  await click(on);
  let k = await sketch();
  assert.equal(k.lines.length, 2);
  const line = k.lines[1].points, n = line.length;
  assert.ok(n > 60, `all of it with one click: ${n} points`);
  assert.deepEqual(k.lines[1].along, line.map((_, i) => i).slice(1, -1), 'its points but the ends only draw it');
  let under = 0;
  for (let i = 0; i < 90000; i++) under += y(-45 + (i + 0.5) / 1000) / 1000;
  near([...k.pieces].sort((a, b) => a - b), [under, 3600 - under].sort((a, b) => a - b), 0.1, 'm² of the two pieces');

  // a line drawn to it: at its end when near it, though another of its points is nearer; along it where the way meets it, also where it hardly bends
  await page.click('#z-form [data-tool="line"]');
  for (const [end, next, after] of [[line[0], line[1], line[2]], [line.at(-1), line.at(-2), line.at(-3)]]) {
    const [a, b, d] = [await at(end), await at(next), await at(after)], p = dist(a, b) > 7 ? [a[0] + 0.6 * (b[0] - a[0]), a[1] + 0.6 * (b[1] - a[1])] : dist(a, d) < 9 ? d : b;
    await move(p);
    k = await sketch();
    assert.ok(k.aim.snapped && dist(k.aim.q, end) < 1e-9, `at the spline's end: ${k.aim.q}, not ${end}`);
  }
  for (const i of [n >> 3, n >> 2, n >> 1, (n >> 1) + 1, (3 * n) >> 2]) {
    const q = [0, 1].map((j) => line[i][j] + 0.4 * (line[i + 1][j] - line[i][j]));
    await move(await at(q));
    k = await sketch();
    assert.ok(k.aim.snapped && dist(k.aim.q, q) < 0.2 && !line.some((p) => dist(p, k.aim.q) < 1e-6), `on the spline, at none of its points: ${k.aim.q} for ${q}`);
  }

  // an offset of 2 m, still a curve; one point fewer to go to is none lost: its ends are there
  await page.click('#z-form [data-tool="edge"]');
  await page.fill('#z-sk-len', '2');
  await click(on);
  k = await sketch();
  assert.equal(k.lines.length, 3);
  assert.deepEqual(k.lines[2].along, k.lines[1].along);
  near(k.lines[2].points.map((p, i) => dist(p, line[i])), line.map(() => 2), 0.002, 'the offset');
  await page.keyboard.press('Control+z');
  await page.click('#z-form [data-za="finish"]');
  assert.match(await page.textContent('#z-note'), /^Added Zones 1 to 2 from Sketch 1\./);
  // kept with the Zones, and there again in Edit sketch
  assert.deepEqual((await page.evaluate(() => window.viewer.zones())).zones[0].lines[1].along?.length, n - 2);
  await page.locator('#zones button', { hasText: 'Edit sketch' }).first().click();
  await page.waitForTimeout(200);
  assert.equal((await sketch()).lines[1].along.length, n - 2);
  await page.keyboard.press('Escape');

  // Measure, a distance from near one end of the spline to near the other: from end to end
  await page.click('#tb-zones');
  await page.click('#tb-measure');
  await page.click('#m-mode [data-mode="distance"]');
  for (const x of [-49.3, 49.3]) { await click(await px(x, y(x))); await page.waitForTimeout(450); }
  const [m] = await page.evaluate(() => window.viewer.measures());
  near([m.d], [Math.hypot(100, 12)], 1e-4, 'from end to end');
  assert.deepEqual(errors.filter((e) => !/ERR_FAILED|net::/.test(e)), []);
  await page.close();
});

test('zones from a drawing on a slab: every line on a layer of joints, short open lines in pieces, joined; one short of an edge carried on, one past it, one off the slab left out; slivers joined', async () => {
  const { page, errors } = await openPage();
  // where a drawing at the survey origin (6 600 000 E, 4 700 000 N) lands: points at it, 1 m east, 1 m north
  const E0 = 6600000, N0 = 4700000;
  const doc0 = new acad.CadDocument();
  doc0.header.insUnits = 6;
  const mark = new acad.Layer('MARK');
  doc0.layers.add(mark);
  for (const [e, n] of [[0, 0], [1, 0], [0, 1]]) { const q = new acad.Point(new acad.XYZ(E0 + e, N0 + n, 0)); q.layer = mark; doc0.entities.add(q); }
  const markFile = path.join(out, 'mark.dxf');
  fs.writeFileSync(markFile, dxfBytes(doc0));
  const { rec: markRec, els: marks } = await addDrawing(page, markFile, 2);
  assert.equal(markRec.placedBy, 'survey');
  const [o, ex, ey] = marks.map((e) => [e.box[0][0], e.box[0][2]]);
  const ux = [ex[0] - o[0], ex[1] - o[1]], uy = [ey[0] - o[0], ey[1] - o[1]], det = ux[0] * uy[1] - ux[1] * uy[0];
  near([Math.hypot(...ux), Math.hypot(...uy), Math.abs(det)], [1, 1, 1], 1e-6, 'a metre east and north, square');

  // slab 100221 (10 × 10 m): a point (a, b) on it, from its box's corner, in the drawing's survey X, Y; 1 m over it
  const slab = (await page.evaluate(() => window.viewer.elements())).find((e) => e.id === 100221);
  const lift = slab.box[1][1] + 1 - marks[0].box[0][1];
  const XY = ([a, b]) => {
    const d = [slab.box[0][0] + a - o[0], slab.box[0][2] + b - o[1]];
    return new acad.XYZ(E0 + (d[0] * uy[1] - d[1] * uy[0]) / det, N0 + (ux[0] * d[1] - ux[1] * d[0]) / det, lift);
  };
  const doc = new acad.CadDocument();
  doc.header.insUnits = 6;
  const joints = new acad.Layer('JOINTS'), other = new acad.Layer('OTHER');
  doc.layers.add(joints);
  doc.layers.add(other);
  const line = (a, b, l = joints) => { const e = new acad.Line(XY(a), XY(b)); e.layer = l; doc.entities.add(e); };
  // a joint across it, past both edges, drawn as three lines end to end
  line([4, -1], [4, 3]); line([4, 3], [4, 7]); line([4, 7], [4, 11]);
  // one from 1 mm beside it out past the far edge, drawn as two; one from where they meet, 0.5 m short of the edge
  line([4.001, 5], [7, 5]); line([7, 5], [10.5, 5]);
  line([7, 5], [7, 9.5]);
  // the joint across it drawn again, leaning off it (3.5 to 18.5 cm): slivers
  line([4.02, -1], [4.2, 11]);
  // one off the slab; a closed one on it; a line of another layer across it
  line([12, 0], [14, 0]);
  const sq = new acad.LwPolyline([[1, 1], [2, 1], [2, 2], [1, 2]].map((q) => { const p = XY(q); return new acad.XY(p.x, p.y); }));
  sq.isClosed = true;
  sq.layer = joints;
  doc.entities.add(sq);
  line([0, 8], [10, 8], other);
  const file = path.join(out, 'joints.dxf');
  fs.writeFileSync(file, dxfBytes(doc));
  const { els } = await addDrawing(page, file, 3);
  assert.equal(els.filter((e) => e.category === 'JOINTS').length, 9);
  await page.click(`#fl-list li[data-key="${(await page.evaluate(() => window.viewer.models()))[1].key}"] [data-a="eye"]`);   // the mark out of the way
  await page.click('#tb-files');   // closed
  // the model's floors alone (the drawings' layers stay): nothing over the slab
  await page.click('#tb-filter');
  const facet = page.locator('#f-facets details[data-facet="category"]');
  await facet.locator('summary').click();
  const cats = new Set((await page.evaluate(() => window.viewer.elements())).filter((e) => e.model === slab.model && e.category !== 'Floors').map((e) => e.category));
  for (const c of cats) await facet.locator(`input[value="${c}"]`).uncheck();
  await page.click('#f-close');

  // + Sketch on the slab's top
  await page.evaluate(([a, b]) => window.viewer.fitBox(a, b), [slab.box[0].map((v) => v - 3), slab.box[1].map((v) => v + 3)]);
  await page.click('#tb-zones');
  await page.click('#z-sketch');
  const top = await page.evaluate((p) => window.viewer.project(p), [slab.box[0][0] + 1.5, slab.box[1][1], slab.box[0][2] + 4.5]);   // clear of the lines over it
  await page.mouse.click(top[0], top[1]);
  let k = await page.evaluate(() => window.viewer.sketch());
  assert.equal(k.element, slab.key);
  assert.deepEqual(k.pieces.map((a) => +a.toFixed(4)), [100]);
  await page.click('#z-form [data-tool="dwg"]');
  await page.check('#z-sk-layer');
  assert.match(await page.textContent('#z-form'), /Every line on its layer/);

  // over the joint across it: every line on JOINTS that comes onto the slab, joined end to end
  const level = els.find((e) => e.category === 'JOINTS' && e.box[1][0] - e.box[0][0] < 1e-6).box[0][1];
  near([level], [slab.box[1][1] + 1], 1e-3, '1 m over the slab');
  const over = await page.evaluate((p) => window.viewer.project(p), [slab.box[0][0] + 4, level, slab.box[0][2] + 1.5]);
  await page.mouse.move(over[0] + 1, over[1]);
  await page.mouse.move(over[0], over[1]);
  k = await page.evaluate(() => window.viewer.sketch());
  assert.equal(k.picked.layer, 'JOINTS');
  assert.deepEqual(k.picked.chains.sort(), [[2, false], [2, false], [2, false], [2, false], [4, false], [4, true]], 'the three lines across it one, those meeting where three meet apart, the one off it left out');
  assert.equal(k.tip, '6 lines (1 closed) on JOINTS');
  await page.mouse.click(over[0], over[1]);
  assert.match(await page.textContent('#z-note'), /^Added 6 lines \(1 closed\) from JOINTS\./);
  k = await page.evaluate(() => window.viewer.sketch());
  // 40 | 60 across, the 60 halved, one half split by the line carried on to the edge; the square a piece of its own;
  // between the joint and the one leaning off it two slivers (red), the line from beside it dividing them
  const pieces = (x) => x.pieces.map((a) => +a.toFixed(3));
  assert.equal(k.pieces.length, 7);
  near(k.pieces, [0.3625, 0.7375, 1, 14.2625, 15, 29.6375, 39], 1e-4, 'the pieces, slivers first');
  assert.deepEqual([k.slivers, k.joined, k.joinedN], [2, false, 0]);
  assert.match(await page.textContent('#z-sk-slivers'), /^2 of them are slivers \(red\)/);
  // Join them: each to the piece it shares its longest side with (the leaning side, not the joint's)
  await page.click('#z-form [data-za="join-slivers"]');
  k = await page.evaluate(() => window.viewer.sketch());
  assert.deepEqual([pieces(k), k.joined, k.joinedN], [[1, 15, 15, 30, 39], true, 2]);
  assert.match(await page.textContent('#z-sk-slivers'), /^2 slivers joined, each to the piece beside it\./);
  assert.match(await page.textContent('#z-sketch-n'), /^5 pieces/);
  // Ctrl+Z apart again, Ctrl+Y joined
  await page.keyboard.press('Control+z');
  k = await page.evaluate(() => window.viewer.sketch());
  assert.deepEqual([k.pieces.length, k.joined], [7, false]);
  await page.keyboard.press('Control+y');
  k = await page.evaluate(() => window.viewer.sketch());
  assert.deepEqual([pieces(k), k.joined], [[1, 15, 15, 30, 39], true]);
  assert.equal(k.extensions.length, 1, 'only the line short of the edge carried on');
  near(k.extensions[0][1], k.extensions[0][0], 0.5 + 1e-6, 'carried on 0.5 m');
  await page.click('#z-form [data-za="finish"]');
  assert.match(await page.textContent('#z-note'), /^Added Zones 1 to 5 from Sketch 1\./);
  const z = await page.evaluate(() => window.viewer.zones());
  assert.deepEqual(z.zones.map((x) => [+x.area.toFixed(4), x.joined]), [[1, true], [15, true], [15, true], [30, true], [39, true]]);
  // Edit sketch: joined again; Keep apart, the slivers back; Esc leaves it as it was
  await page.click('#z-list li[data-id="z1"] [data-za="edit"]');
  k = await page.evaluate(() => window.viewer.sketch());
  assert.deepEqual([k.edit, pieces(k), k.joined], ['Sketch 1', [1, 15, 15, 30, 39], true]);
  await page.click('#z-form [data-za="slivers-apart"]');
  k = await page.evaluate(() => window.viewer.sketch());
  assert.deepEqual([k.pieces.length, k.joined, k.slivers], [7, false, 2]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.viewer.sketch()), null);
  assert.equal((await page.evaluate(() => window.viewer.zones())).zones.length, 5);
  assert.deepEqual(errors.filter((e) => !/ERR_FAILED|net::/.test(e)), []);
  await page.close();
});

test('a drawing with a shape left far away: turned, exploded and cut by heights as without it', async () => {
  const file = (name, far) => {
    const doc = makeDrawing();
    if (far) doc.entities.add(new acad.Line(new acad.XYZ(300_000, 0, 500), new acad.XYZ(300_001, 0, 500)));
    const p = path.join(out, name);
    fs.writeFileSync(p, dxfBytes(doc));
    return p;
  };
  const what = async (p) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    await page.route(/^https?:/, (route) => route.abort());
    await page.goto(pathToFileURL(path.join(here, '..', 'dist', 'pb-viewer', 'index.html')).href);
    await page.setInputFiles('#start-input', p);
    await page.waitForFunction(() => window.viewer.models().length === 1);
    await page.waitForSelector('#status', { state: 'hidden' });
    // from where the first element was: the model's origin is the middle one of its elements, one more moves it
    const o = await page.evaluate(() => window.viewer.elements()[0].box[0]);
    const boxes = () => page.evaluate((from) => window.viewer.elements().filter((e) => e.box[0][0] < 1e5).map((e) => e.box.flat().map((v, i) => Math.round((v - from[i % 3]) * 100) / 100 + 0)), o);
    await page.click('#tb-files');
    await page.click('#fl-list [data-a="move"]');
    await page.fill('#fl-list [data-rotate]', '5');
    await page.click('#fl-list [data-a="apply"]');
    const turned = await boxes();
    await page.click('#fl-list [data-a="reset"]');
    await page.click('#tb-explode');
    await page.fill('#explode-amount', '100');
    const exploded = await boxes();
    await page.click('#explode-reset');
    await page.click('#tb-zones');
    await page.click('#z-heights');
    const heights = [await page.inputValue('#z-from'), await page.inputValue('#z-to')];
    await page.close();
    return { turned, exploded, heights };
  };
  const near = await what(file('strays-near.dxf', false)), far = await what(file('strays-far.dxf', true));
  assert.deepEqual(far, near);
  assert.deepEqual(near.heights, ['0.000', '7.000']);
});

test('a drawing with one block round it that reaches 999,999 m down or up opens on the others, as without it; the block is listed, counted, selected and zoomed to', async () => {
  // (a height of 1,000,000 m or more is left out as it is read) boxes of 2 m (four lines and one up) on a site of 200 x 200 m; the block: a line round the site, one to the far point
  const file = (name, far) => {
    const doc = makeDrawing(), at = (...p) => new acad.XYZ(...p), line = (a, b) => new acad.Line(at(...a), at(...b));
    for (const e of [...doc.entities]) doc.entities.remove(e);
    for (let i = 0; i < 40; i++) {
      const x = (i % 8) * 28, y = Math.floor(i / 8) * 49, b = new acad.BlockRecord(`BOX${i}`);
      doc.blockRecords.add(b);
      for (const [p, q] of [[[0, 0, 0], [2, 0, 0]], [[2, 0, 0], [2, 2, 0]], [[2, 2, 0], [0, 2, 0]], [[0, 0, 0], [0, 0, 2]]]) b.entities.add(line(p, q));
      const ins = new acad.Insert(b);
      ins.insertPoint = at(x, y, 0);
      doc.entities.add(ins);
    }
    if (far) {
      const b = new acad.BlockRecord('GROUND'), l = new acad.Layer('GROUND');
      doc.blockRecords.add(b);
      doc.layers.add(l);
      for (const [p, q] of [[[-5, -5, 0], [205, -5, 0]], [[205, -5, 0], [205, 205, 1]], [[205, 205, 1], [100, 100, far]]]) b.entities.add(line(p, q));
      const ins = new acad.Insert(b);
      ins.insertPoint = at(0, 0, 0);
      ins.layer = l;
      doc.entities.add(ins);
    }
    const p = path.join(out, name);
    fs.writeFileSync(p, dxfBytes(doc));
    return p;
  };
  const what = async (p, far) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    await page.route(/^https?:/, (route) => route.abort());
    await page.goto(pathToFileURL(path.join(here, '..', 'dist', 'pb-viewer', 'index.html')).href);
    await page.setInputFiles('#start-input', p);
    await page.waitForFunction(() => window.viewer.models().length === 1);
    await page.waitForSelector('#status', { state: 'hidden' });
    const o = await page.evaluate(() => window.viewer.elements()[0].box[0]);
    const boxes = () => page.evaluate((from) => window.viewer.elements().slice(0, 40).map((e) => e.box.flat().map((v, i) => Math.round((v - from[i % 3]) * 100) / 100 + 0)), o);
    const seen = () => page.evaluate(() => { const c = window.viewer.camera(); return Math.round(Math.hypot(...c.position.map((v, i) => v - c.target[i]))); });
    const r = { opens: await seen(), cells: await page.evaluate(() => window.viewer.state().grid) };
    await page.click('#fit');
    r.fit = await seen();
    await page.click('#tb-files');
    await page.click('#fl-list [data-a="zoom"]');
    r.zoom = await seen();
    if (far) {
      await page.click('#fl-list .fl-dwg summary');
      assert.match(await page.textContent('#fl-list .fl-dwg'), /1 element lies far from the others, 1000 km away: the view leaves it out/);
      assert.equal((await page.evaluate(() => window.viewer.elements())).length, 41, 'counted');
      await page.click('#fl-tab-tree');
      await page.click('#tree li:has(.t-l:text-is("GROUND")) .t-name');
      await page.click('#tree li[data-k^="e:"] .t-name');
      assert.match(await page.textContent('#panel h2'), /GROUND/);
      await page.click('#zoom');
      assert.ok(await seen() > 100_000, `zoomed to it: ${await seen()} m away`);
      await page.keyboard.press('Escape');
      await page.click('#fit');
      assert.equal(await seen(), r.fit);
    }
    await page.click('#tb-explode');
    await page.fill('#explode-amount', '50');
    r.exploded = await boxes();
    await page.click('#explode-reset');
    await page.click('#tb-zones');
    await page.click('#z-heights');
    r.heights = [await page.inputValue('#z-from'), await page.inputValue('#z-to')];
    await page.close();
    return r;
  };
  const without = await what(file('drawing-boxes.dxf', 0));
  assert.deepEqual(without.heights, ['0.000', '2.000']);
  for (const [name, far] of [['drawing-down.dxf', -999_999], ['drawing-up.dxf', 999_999]]) assert.deepEqual(await what(file(name, far), true), without, name);
});

for (const [format, bytesOf] of [['DWG', dwgBytes], ['DXF', dxfBytes]]) {
  test(`a ${format} with one very big object (200,000 lines saved with it) opens, with all of them`, async () => {
    // (as many as one call's arguments are too many, for a browser's worker sooner than for Node)
    const file = path.join(out, `drawing-big.${format.toLowerCase()}`);
    fs.writeFileSync(file, bytesOf(makeBigObjectDrawing(200_000)));
    const { page, errors } = await openPage();
    const { rec, els } = await addDrawing(page, file, 2);
    assert.deepEqual(els.map((e) => e.type), ['Proxy entity']);
    assert.deepEqual(els[0].lines.map((l) => l.colour), ['#ff0000', '#0000ff'], 'in the order they were saved');
    near(els[0].box[1].map((v, i) => v - els[0].box[0][i]), [999, 1, 199], 1e-3, 'as far as they go');
    // 1 m each
    await page.click('#fl-tab-tree');
    await page.click(`#tree li[data-k^="d:${rec.key}/"] .t-name`);   // its one layer opened
    await page.click(`#tree li[data-k^="e:${rec.key}/"] .t-name`);
    await page.waitForFunction(() => /Length/.test(document.querySelector('#panel')?.textContent ?? ''));
    assert.match(await page.textContent('#panel'), /Length\s*200000 m/);
    assert.deepEqual(errors.filter((e) => !/ERR_FAILED|net::/.test(e)), []);   // the internet is shut off
    await page.close();
  });
}

test('solids with a lofted face: one whole with its volume; one with a face that cannot be read says so, in its details, in Files and in Filter; no volume for its Parts either', async () => {
  const doc = new acad.CadDocument();
  doc.header.insUnits = 6;
  const add = (layer, sat) => { const l = new acad.Layer(layer), s = new acad.Solid3D(); doc.layers.add(l); s.acisData = new TextEncoder().encode(sat); s.layer = l; doc.entities.add(s); };
  add('PIER', vaultSat());
  add('CAP', vaultSat({ from: [1, 1], to: [1, 1], keep: (f) => f.slice(0, f.indexOf('nubs')) }));
  add('SHELL', vaultSat({ from: [0.1, 0.1], to: [0.1, 0.1] }));   // closed, but too thin for what is known of its face
  add('FOOTING', boxSat(2, 3, 4));
  const file = path.join(out, 'lofts.dwg');
  fs.writeFileSync(file, dwgBytes(doc));
  // by itself in PB Viewer: the heights are its own
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' }), errors = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(path.join(here, '..', 'dist', 'pb-viewer', 'index.html')).href);
  await page.setInputFiles('#start-input', file);
  await page.waitForFunction(() => window.viewer.models().length === 1, null, { timeout: 30000 });
  await page.waitForSelector('#status', { state: 'hidden' });
  const [[rec], els] = await page.evaluate(() => [window.viewer.models(), window.viewer.elements()]);
  assert.equal(els.length, 4);
  await page.click('#tb-files');
  assert.match(await page.textContent('.fl-dwg'), /2 elements have no volume: a face of the solid in each could not be read for certain\. In Filter, Volume source finds them\./);
  await page.click('#fl-tab-tree');
  const details = async (layer) => {
    const { key } = els.find((e) => e.category === layer);
    if (!await page.isVisible(`#tree li[data-k="e:${key}"]`)) await page.locator(`#tree li[data-k^="d:${rec.key}/"] .t-name`, { hasText: layer }).first().click();
    await page.click(`#tree li[data-k="e:${key}"] .t-name`);
    return page.$$eval('#panel table.key tr', (l) => Object.fromEntries(l.map((x) => [x.querySelector('th').textContent, x.querySelector('.val')?.textContent])));
  };
  const pier = Number((await details('PIER')).Volume.replace(' m³ (computed)', '')), right = loftVolume() / 2;
  assert.ok(Math.abs(pier - right) <= right * 1e-3, `${pier} m³ for ${right}`);
  assert.equal((await details('FOOTING')).Volume, '24 m³ (computed)');
  for (const layer of ['CAP', 'SHELL']) assert.equal((await details(layer)).Volume, 'none: a face of its solid could not be read for certain', layer);

  // from its row, Filter finds every one of them
  const why = page.locator('#panel table.key tr[data-f="Volume source"]');
  await why.hover();
  await why.locator('button[data-a="filter"]').click();
  const found = await page.evaluate((k) => window.viewer.elements().filter((e) => e.model === k && e.shown).map((e) => e.category).sort(), rec.key);
  assert.deepEqual(found, ['CAP', 'SHELL']);
  await page.click('#f-clear');

  // cut by a zone: a part of the pier has its share, the others' parts have no volume either
  await page.keyboard.press('Escape');   // (with one selected it would divide only that one)
  await page.click('#tb-zones');
  await page.click('#z-heights');
  await page.fill('#z-from', '-1');
  await page.fill('#z-to', '0.05');
  await page.locator('#z-to').press('Enter');
  await page.waitForSelector('#z-list li');
  await page.evaluate(() => window.viewer.recut());
  const parts = await page.evaluate(() => window.viewer.parts()), of = (layer) => parts.filter((p) => p.of === els.find((e) => e.category === layer).key).map((p) => p.volume);
  assert.ok(of('PIER').length === 2 && Math.abs(of('PIER')[0] + of('PIER')[1] - pier) < 1e-3, `${of('PIER')} of ${pier}`);
  assert.deepEqual([of('CAP'), of('SHELL')], [[null, null], [null, null]]);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a solid with a face left out has no Surface and says why: in its details, Files, Filter, Colour by, Quantities, the totals of Zones and its Parts; saved, and replaced by one that is whole', async () => {
  // a body of 10 x 5 x 2 m whose top is not read (110 m² without it), one that is whole (160 m²), and one drawn whole whose volume is not certain
  const cap = (sat) => { const i = sat.lastIndexOf('plane-surface'); return `${sat.slice(0, i)}law-surface${sat.slice(i + 13)}`; };
  const drawingOf = (body) => {
    const doc = new acad.CadDocument();
    doc.header.insUnits = 6;
    for (const [layer, sat] of [['BODY', body], ['WHOLE', boxSat(10, 5, 2)], ['SHELL', vaultSat({ from: [0.1, 0.1], to: [0.1, 0.1] })]]) { const l = new acad.Layer(layer), s = new acad.Solid3D(); doc.layers.add(l); s.acisData = new TextEncoder().encode(sat); s.layer = l; doc.entities.add(s); }
    return dwgBytes(doc);
  };
  const file = path.join(out, 'leftout.dwg'), newer = path.join(out, 'leftout-v2.dwg'), saved = path.join(out, 'leftout-saved.html'), why = 'none: a face of its solid could not be read for certain';
  fs.writeFileSync(file, drawingOf(cap(boxSat(10, 5, 2))));
  fs.writeFileSync(newer, drawingOf(boxSat(10, 5, 2)));
  const errors = [], opened = async (url) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', acceptDownloads: true });
    page.setDefaultTimeout(10000);
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route(/^https?:/, (route) => route.abort());
    await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
    await page.goto(pathToFileURL(url).href);
    return page;
  };
  const ready = async (page) => { await page.waitForFunction(() => window.viewer?.models().length === 1, null, { timeout: 30000 }); await page.waitForSelector('#status', { state: 'hidden' }); };
  const details = async (page, layer) => {
    const [[rec], els] = await page.evaluate(() => [window.viewer.models(), window.viewer.elements()]), { key } = els.find((e) => e.category === layer);
    if (await page.isHidden('#files')) await page.click('#tb-files');
    await page.click('#fl-tab-tree');
    if (!await page.isVisible(`#tree li[data-k="e:${key}"]`)) await page.locator(`#tree li[data-k^="d:${rec.key}/"] .t-name`, { hasText: layer }).first().click();
    await page.click(`#tree li[data-k="e:${key}"] .t-name`);
    return page.$$eval('#panel table.key tr', (l) => Object.fromEntries(l.map((x) => [x.querySelector('th').textContent, x.querySelector('.val')?.textContent])));
  };
  let page = await opened(path.join(here, '..', 'dist', 'pb-viewer', 'index.html'));
  await page.setInputFiles('#start-input', file);
  await ready(page);
  await page.click('#tb-files');
  assert.match(await page.textContent('.fl-dwg'), /1 element has no Surface: a face of it is left out\. In Filter, Surface source finds it\./);
  assert.deepEqual([(await details(page, 'WHOLE')).Surface, (await details(page, 'WHOLE')).Volume], ['160.00 m² (computed)', '100 m³ (computed)']);
  const shell = await details(page, 'SHELL');
  assert.equal(shell.Volume, why);
  assert.match(shell.Surface, /^[\d.]+ m² \(computed\)$/, 'drawn whole: its Surface is right');
  const body = await details(page, 'BODY');
  assert.deepEqual([body.Surface, body.Volume], [why, why]);
  // from its row, Filter finds it
  const row = page.locator('#panel table.key tr[data-f="Surface source"]');
  await row.hover();
  await row.locator('button[data-a="filter"]').click();
  assert.deepEqual(await page.evaluate(() => window.viewer.elements().filter((e) => e.shown).map((e) => e.category)), ['BODY']);
  await page.click('#f-clear');
  await page.click('#f-close');

  // Quantities: not in the total, and said
  await page.click('#tb-qto');
  await page.waitForSelector('#q-col-add');
  await page.fill('#q-col-add', 'Surface (m²)');
  await page.press('#q-col-add', 'Enter');
  await page.waitForFunction(() => window.viewer.qto().head.includes('Surface (m²)'));
  assert.match((await page.$$eval('.q-without', (l) => l.map((x) => `${x.textContent} | ${x.title}`))).join(' ; '), /1 without \| 1 of 3 have no Surface \(m²\)/);
  await page.click('#q-close');

  // cut in two by a height: no Surface for its Parts either; the Zone's total says it is without one
  await page.keyboard.press('Escape');
  await page.click('#tb-zones');
  await page.click('#z-heights');
  await page.fill('#z-from', '-1');
  await page.fill('#z-to', '0.05');
  await page.locator('#z-to').press('Enter');
  await page.waitForSelector('#z-list li');
  await page.evaluate(() => window.viewer.recut());
  assert.match(await page.textContent('#z-list li'), /Surface [\d.]+ m² \(1 without\)/);
  const keys = await page.evaluate(() => window.viewer.parts().map((p) => [p.key, p.of]));
  assert.ok(keys.length >= 4);

  // Colour by: a row of its own for what has none
  await page.keyboard.press('Control+z');
  await page.evaluate(() => window.viewer.recut());
  assert.equal((await page.evaluate(() => window.viewer.zones())).zones.length, 0);
  await page.click('#tb-colour');
  await page.fill('#c-field', 'Surface (m²)');
  await page.press('#c-field', 'Enter');
  await page.waitForSelector('#c-legend > li');
  const rows = await page.$$eval('#c-legend > li', (l) => l.map((x) => x.textContent.replace(/\s+/g, ' ')));
  assert.ok(rows.some((x) => /160/.test(x)) && !rows.some((x) => /110/.test(x)), `${rows}`);

  // Save file, opened again: the same; then a newer version with the face read: its Surface, on its own
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#tb-save')]);
  await download.saveAs(saved);
  await page.close();
  page = await opened(saved);
  await ready(page);
  assert.equal((await details(page, 'BODY')).Surface, why);
  const key = (await page.evaluate(() => window.viewer.models()))[0].key;
  await page.click('#fl-tab-files');
  await Promise.all([page.waitForEvent('filechooser').then((c) => c.setFiles(newer)), page.click(`#fl-list li[data-key="${key}"] [data-a="replace"]`)]);
  await page.waitForFunction(() => /Replaced/.test(document.querySelector('#fl-note').textContent), null, { timeout: 30000 });
  await page.evaluate(() => window.viewer.recut());
  assert.deepEqual([(await details(page, 'BODY')).Surface, (await details(page, 'BODY')).Volume], ['160.00 m² (computed)', '100 m³ (computed)']);
  assert.deepEqual(errors, []);
  await page.close();
});
