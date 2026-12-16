// Drawings (.dwg, .dxf) in the page: added in Files, read by the drawing engine packed in the
// page, their lines and points drawn in a batch of their own (lines.js), clicked, Hidden at
// start on layers switched off, the Tree by layer, and in Files their units and coordinates.
//   dotnet test ../tests/RevitThreeExport.Tests && node --test test/dwg-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import * as acad from '@node-projects/acad-ts';
import { makeDrawing, dxfBytes } from './dwg-sample.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', '..', 'tests', 'out');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const near = (a, b, tol, msg) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= tol, `${msg}: ${a} vs ${b}`));

let browser;
before(async () => { browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

async function openPage() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(path.join(out, 'synthetic.html')).href);
  await page.waitForSelector('#status', { state: 'hidden' });
  await page.click('#tb-files');
  return { page, errors };
}

async function addDrawing(page, file, n) {
  await page.setInputFiles('#fl-input', file);
  await page.waitForFunction((k) => window.viewer.models().length === k, n, { timeout: 60000 });
  const rec = (await page.evaluate(() => window.viewer.models()))[n - 1];
  const els = (await page.evaluate(() => window.viewer.elements())).filter((e) => e.model === rec.key);
  return { rec, els };
}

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

test('zones from a drawing: + Sketch, Pick line lays a drawing\'s line on the plane; a closed one is a shape; every closed line on its layer at once', async () => {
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
  // Backspace takes it back; every closed line on its layer: the two outlines, not the line, not OTHER's
  await page.keyboard.press('Backspace');
  await page.check('#z-sk-layer');
  await page.mouse.move(side[0] + 1, side[1]);
  await page.mouse.move(side[0], side[1]);
  k = await page.evaluate(() => window.viewer.sketch());
  assert.deepEqual(k.picked.chains, [[4, true], [4, true]]);
  assert.equal(k.tip, '2 closed lines on ZONES');
  await page.mouse.click(side[0], side[1]);
  assert.match(await page.textContent('#z-note'), /^Added 2 closed lines from ZONES\./);
  k = await page.evaluate(() => window.viewer.sketch());
  assert.deepEqual(k.pieces.map((a) => +a.toFixed(6)), [8, 12]);
  await page.click('#z-form [data-za="finish"]');
  assert.match(await page.textContent('#z-note'), /^Added Zones 1 to 2 from Sketch 1\. They divide every element they cross\./);
  const z = await page.evaluate(() => window.viewer.zones());
  assert.deepEqual(z.zones.map((x) => [+x.area.toFixed(6), x.only, x.on]), [[8, null, null], [12, null, null]]);
  assert.deepEqual(errors.filter((e) => !/ERR_FAILED|net::/.test(e)), []);
  await page.close();
});
