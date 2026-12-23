// Files in the page: a saved page's files brought into a scene, a drawing taken out and put back,
// its survey switch after saving, a single file's name and eye.
//   node build.mjs && node --test test/files-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { writeGlb } from '../src/ifc/glbwrite.js';
import { box } from './rooms-sample.mjs';
import { makeDrawing, dxfBytes } from './dwg-sample.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, '..', '..', 'tests', 'out', 'files');
const app = path.join(here, '..', 'dist', 'pb-viewer', 'index.html');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

let browser;
before(async () => { fs.mkdirSync(dir, { recursive: true }); browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

/** Survey coordinates: E 7,412,000 + e, N 4,900,000 + n, turned deg anticlockwise. */
const survey = (e, n = 0, deg = 0) => {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return { location: 'Site', origin: [7412000 + e, 4900000 + n, 100], basisX: [c, s, 0], basisY: [-s, c, 0], basisZ: [0, 0, 1] };
};
/** An export of one 4 m cube at its origin. */
function cube(name, sharedCoordinates, file = name) {
  const p = path.join(dir, `${file}.glb`);
  fs.writeFileSync(p, writeGlb({
    name, rootExtras: { source: 'Revit', document: name, view: '3D', units: 'm', upAxis: 'Y', elementCount: 1, revitOffsetMetres: [0, 0, 0], ...(sharedCoordinates ? { sharedCoordinates } : {}) },
    geometries: [box(0, 0, 0, 4, 4, 4)], materials: [{ name: 'Concrete', rgb: [180, 180, 180], alpha: 1 }],
    elements: [{ name, category: 'Walls', extras: { id: 1, uniqueId: `u-${name}`, category: 'Walls', type: name, params: {}, paramNumbers: {} }, parts: [{ geometry: 0, material: 0, matrix: null }] }],
  }).glb);
  return p;
}
async function open(files, url = app) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, reducedMotion: 'reduce', acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });   // Save file downloads
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(url).href);
  if (files) await page.setInputFiles('#start-input', files);
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  await page.waitForSelector('#status', { state: 'hidden' });
  return { page, errors, close: async () => { assert.deepEqual(errors, []); await page.close(); } };
}
async function save(page, name) {
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#tb-save')]);
  const p = path.join(dir, name);
  await d.saveAs(p);
  return p;
}
const files = (page) => page.click('#tb-files').then(() => page.waitForSelector('#files:not([hidden])'));
/** Where each file's elements are drawn: its name -> the corner of its box, Scene coordinates. */
const corners = (page) => page.evaluate(() => Object.fromEntries(window.viewer.models().map((m) => [m.name, window.viewer.drawnBox(m.first)])));
/** Files a and b lie to each other in `now` as in `was` (boxes: the distance between their corners, each way). */
function together(was, now, a, b, tol = 1e-3) {
  for (const i of [0, 1]) for (let k = 0; k < 3; k++) {
    const p = was[b][i][k] - was[a][i][k], q = now[b][i][k] - now[a][i][k];
    assert.ok(Math.abs(p - q) <= tol, `${b} from ${a}, ${'xyz'[k]}: ${q} instead of ${p}`);
  }
}
async function move(page, n, axis, value) {
  await page.click(`#fl-list li:nth-child(${n}) [data-a="move"]`);
  await page.fill(`#fl-list li:nth-child(${n}) input[data-axis="${axis}"]`, String(value));
  await page.click(`#fl-list li:nth-child(${n}) [data-a="apply"]`);
  await page.click(`#fl-list li:nth-child(${n}) [data-a="move"]`);
}

test('a saved page opened from the start screen, or added to a scene: its files lie as they did in it', async () => {
  // X knows its survey coordinates, B does not and was put 20 m east of it by hand, C is 50 m east by survey
  const s = await open([cube('X', survey(0)), cube('B'), cube('C', survey(50))]);
  await files(s.page);
  await move(s.page, 2, 0, 20);
  const was = await corners(s.page);
  assert.ok(Math.abs(was.B[0][0] - was.X[0][0] - 20) < 1e-6 && Math.abs(was.C[0][0] - was.X[0][0] - 50) < 1e-6);
  const all = await save(s.page, 'xbc.html');
  await s.page.click('#fl-list li:nth-child(1) [data-a="remove"]');   // the file that set the scene
  const two = await save(s.page, 'bc.html');
  await s.close();

  // double-clicked, and through the start screen: the same
  for (const [what, r] of [['double-clicked', await open(null, two)], ['opened', await open([two])]]) {
    const now = await corners(r.page);
    assert.deepEqual(Object.keys(now), ['B', 'C'], what);
    together(was, now, 'B', 'C');
    await r.close();
  }
  // into a scene with survey coordinates, turned 30° there: X and C where the survey puts them, B with them
  const r = await open([cube('Site', survey(-100, 40, 30))]);
  await files(r.page);
  await r.page.setInputFiles('#fl-input', [all]);
  await r.page.waitForFunction(() => window.viewer.models().length === 4);
  const now = await corners(r.page), models = await r.page.evaluate(() => window.viewer.models());
  assert.deepEqual(models.filter((m) => m.name !== 'B').map((m) => [m.name, m.placedBy, m.move, m.rotate]), ['Site', 'X', 'C'].map((n) => [n, 'survey', [0, 0, 0], 0]), 'not moved');
  const flat = (a, b) => { const [p, q] = [a, b].map((n) => now[n][0].map((v, k) => (v + now[n][1][k]) / 2)); return Math.hypot(q[0] - p[0], q[2] - p[2]); };
  assert.ok(Math.abs(flat('X', 'B') - 20) < 1e-3 && Math.abs(flat('X', 'C') - 50) < 1e-3 && Math.abs(flat('B', 'C') - 30) < 1e-3, `${flat('X', 'B')} ${flat('X', 'C')} ${flat('B', 'C')}`);
  // and that scene saved and opened again: all where they were
  const again = await open(null, await save(r.page, 'four.html'));
  const last = await corners(again.page);
  for (const n of ['X', 'B', 'C']) together(now, last, 'Site', n, 1e-6);
  await again.close();
  await r.close();
  // two of them, whose page has no survey coordinates left to go by but C's: C by survey, B with it
  const c = await open([cube('Site', survey(-100, 40, 30))]);
  await files(c.page);
  await c.page.setInputFiles('#fl-input', [two]);
  await c.page.waitForFunction(() => window.viewer.models().length === 3);
  const m = Object.fromEntries((await c.page.evaluate(() => window.viewer.models())).map((x) => [x.name, x]));
  assert.deepEqual([m.C.placedBy, m.C.move, m.C.rotate], ['survey', [0, 0, 0], 0]);
  await c.close();
});

test('a drawing whose survey switch was changed: taken out and put back, and after Save file, it stays where it was', async () => {
  const drawing = path.join(dir, 'drawing.dxf');
  fs.writeFileSync(drawing, dxfBytes(makeDrawing({ units: 0 })));   // without units: read in metres, others can be chosen
  const { page, close } = await open([drawing, cube('Revit', survey(0))]);
  await files(page);
  const tick = '#fl-list li:nth-child(1) input[data-a="survey"]';
  const open1 = (p) => p.evaluate(() => { for (const d of document.querySelectorAll('#fl-list details')) d.open = true; });
  const placed = (p) => p.evaluate(() => window.viewer.models().map((m) => [m.name, m.placedBy, m.placement]));
  await open1(page);
  assert.deepEqual(await placed(page), [['drawing', 'own', null], ['Revit', 'own', null]]);
  await page.click(tick);
  assert.deepEqual(await placed(page), [['drawing', 'survey', 'survey'], ['Revit', 'survey', null]], 'both by survey');
  const was = await corners(page);
  // out and back
  await page.click('#fl-list li:nth-child(1) [data-a="remove"]');
  await page.click('#fl-list [data-a="putback"]');
  await page.waitForFunction(() => window.viewer.models().length === 2);
  assert.deepEqual(await placed(page), [['drawing', 'survey', 'survey'], ['Revit', 'survey', null]]);
  together(was, await corners(page), 'Revit', 'drawing', 1e-6);
  await open1(page);
  assert.ok(await page.isEnabled('#fl-list li:nth-child(1) select[data-a="unitless"]'), 'its units can still be chosen');
  const saved = await save(page, 'drawing-first.html');
  await close();

  // the drawing set the scene: its switch places every file again, in the saved page too
  const r = await open(null, saved);
  together(was, await corners(r.page), 'Revit', 'drawing', 1e-6);
  await files(r.page);
  assert.match(await r.page.textContent('#fl-list li:nth-child(1) .fl-sum'), /sets the scene/);
  await open1(r.page);
  await r.page.click(tick);
  assert.deepEqual(await placed(r.page), [['drawing', 'own', 'own'], ['Revit', 'own', null]]);
  const now = await corners(r.page);
  assert.ok(Math.abs(now.Revit[0][0]) < 0.01 + Math.abs(now.drawing[0][0]) + 1000, 'beside it again, not on the state grid');
  await r.close();
});

test('one file: its name and its eye come back from Save file; a plain export is written as it was', async () => {
  const first = await open([cube('Document', null, 'Option B')]);
  assert.equal((await first.page.evaluate(() => window.viewer.models()))[0].name, 'Option B');
  await files(first.page);
  await first.page.click('#fl-list [data-a="eye"]');
  const saved = await save(first.page, 'one.html');
  await first.close();
  const second = await open(null, saved);
  assert.deepEqual((await second.page.evaluate(() => window.viewer.models())).map((m) => [m.name, m.hidden, m.move]), [['Option B', true, [0, 0, 0]]]);
  assert.equal((await second.page.textContent('#doc-title')).trim(), 'Option B');
  await second.close();
  const plain = await open([cube('Document')]);
  const text = fs.readFileSync(await save(plain.page, 'plain.html'), 'utf8');
  assert.ok(!/<script id="pb-models"[^>]*>\{/.test(text), 'its own name, not moved: no files\' block');
  await plain.close();
});
