// The 3D model in the page: what the camera draws near and far, mirrored parts, lighter versions of
// shapes in millimetres, equal IDs in links, a .glb of another program, IDs and volumes.
//   node build.mjs && node --test test/scene-page.test.mjs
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
const dir = path.join(here, '..', '..', 'tests', 'out', 'scene');
const app = path.join(here, '..', 'dist', 'pb-viewer', 'index.html');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

let browser;
before(async () => { fs.mkdirSync(dir, { recursive: true }); browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

/** A placement: at (x, y, z), scaled s each way ([-1, 1, 1]: mirrored). */
const at = (x, y, z, [a, b, c] = [1, 1, 1]) => [a, 0, 0, 0, 0, b, 0, 0, 0, 0, c, 0, x, y, z, 1];
/** A .glb as an export's: elements [{ id, name, geometry, matrix, ...extras }]. */
function model(name, geometries, elements) {
  const file = path.join(dir, `${name}.glb`);
  fs.writeFileSync(file, writeGlb({
    name, rootExtras: { source: 'Revit', document: name, view: '3D', units: 'm', upAxis: 'Y', elementCount: elements.length, revitOffsetMetres: [0, 0, 0] },
    geometries, materials: [{ name: 'Concrete', rgb: [180, 180, 180], alpha: 1 }],
    elements: elements.map(({ geometry = 0, matrix, ...d }) => ({
      name: d.name, category: 'Walls', parts: [{ geometry, material: 0, matrix }],
      extras: { uniqueId: `${name}-${d.id}`, category: 'Walls', type: d.name, level: 'L1', params: {}, paramNumbers: {}, ...d },
    })),
  }).glb);
  return file;
}
async function open(...files) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(app).href);
  await page.setInputFiles('#start-input', files);
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  await page.waitForSelector('#status', { state: 'hidden' });
  return { page, errors };
}
/** How many triangles are drawn, once the view is still (while it moves the smallest parts are left out). */
async function drawn(page) {
  await page.waitForFunction(() => !document.body.classList.contains('moving'));
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.body.classList.contains('moving'));
  return page.evaluate(() => new Promise((done) => {
    window.dispatchEvent(new Event('change'));   // any input draws
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done(window.viewer.stats().triangles))));
  }));
}
/** The colours on the screen at these points of the scene. */
async function colours(page, points) {
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(async ([data, list]) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    return list.map((p) => { const [u, v] = window.viewer.project(p); return x.getImageData(Math.round(u), Math.round(v), 1, 1).data[0]; });
  }, [png, points]);
}

test('zoomed to a bolt and out again, or to a saved view: the whole model is drawn', async () => {
  // eleven piers over 400 m, and a bolt of 3 cm on the middle one
  const { page, errors } = await open(model('row', [box(0, 0, 0, 4, 20, 4), box(0, 0, 0, 0.03, 0.03, 0.1)], [
    ...Array.from({ length: 11 }, (_, i) => ({ id: 100 + i, name: `Pier ${i}`, matrix: at(i * 40, 0, 0) })), { id: 500, name: 'Bolt', geometry: 1, matrix: at(200, 20, 2) }]));
  await page.click('#tb-views');
  await page.fill('#v-name', 'All');
  await page.press('#v-name', 'Enter');
  const all = await drawn(page);
  assert.equal(all, 12 * 12);
  // from afar it begins drawing far off too, short of the nearest pier: faces close to each other stay apart
  const [near, way] = await page.evaluate(() => { const c = window.viewer.camera(); return [window.viewer.stats().depth[0], Math.hypot(...c.position.map((v, k) => v - c.target[k]))]; });
  assert.ok(near > way / 100 && near <= way / 50 + 1e-6, `${near} of ${way}`);
  const bolt = () => page.evaluate(() => window.viewer.fitBox([200, 20, 2], [200.03, 20.03, 2.1]));
  await bolt();
  assert.ok(await drawn(page) < all, 'the far piers are out of the view');
  await page.click('#v-list .v-go');
  assert.equal(await drawn(page), all, 'the saved view shows all of it');
  // the same with the wheel, some 300 m out
  await bolt();
  await page.mouse.move(600, 400);
  const away = () => page.evaluate(() => { const c = window.viewer.camera(); return Math.hypot(...c.position.map((v, k) => v - c.target[k])); });
  for (let i = 0; i < 80 && await away() < 300; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(16); }
  assert.ok(await away() >= 300);
  const [pier] = await colours(page, [[202, 10, 4]]);
  assert.ok(pier < 200, `the pier is there, not the background: ${pier}`);
  assert.deepEqual(errors, []);
  await page.close();
});

test('close to a part of a model kilometres long: it is not cut away in front', async () => {
  const { page, errors } = await open(model('long', [box(0, 0, 0, 4, 4, 4)], Array.from({ length: 21 }, (_, i) => ({ id: 1 + i, name: `Pier ${i}`, matrix: at(i * 150, 0, 0) }))));
  // with the wheel only, to where the camera is 6 m from the middle pier's middle: its corner is under 3 m away
  await page.mouse.move(600, 400);
  const way = () => page.evaluate(() => { const c = window.viewer.camera(); return Math.hypot(...c.position.map((v, k) => v - c.target[k])); });
  for (let i = 0; i < 200 && await way() > 6; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(16); }
  await page.waitForTimeout(300);
  const corner = [1500, 4, 4];   // the pier's corner towards the camera
  const d = await page.evaluate((p) => Math.hypot(...window.viewer.camera().position.map((v, k) => v - p[k])), corner);
  assert.ok(d < 4, `the corner is ${d} m from the camera`);
  // just under the corner, on the face in front: lit as the face from afar, not the inside behind it
  const [front, top] = await colours(page, [[1500.3, 3.6, 4], [1500.3, 4, 3.6]]);
  assert.ok(top > front + 20, `the top (${top}) is lighter than the front (${front})`);
  const hit = await page.evaluate((p) => window.viewer.project(p), [1500.3, 4, 3.6]);
  assert.ok(hit.every(Number.isFinite));
  assert.deepEqual(errors, []);
  await page.close();
});

test('a mirrored part is lit as one that is not, drawn itself and in its lighter versions', async () => {
  const { page, errors } = await open(model('mirror', [box(0, 0, 0, 2, 2, 2)], [
    { id: 1, name: 'As drawn', matrix: at(0, 0, 0) }, { id: 2, name: 'Mirrored', matrix: at(5, 0, 0, [-1, 1, 1]) }]));
  await drawn(page);
  const [top, topM, front, frontM] = await colours(page, [[1, 2, 1], [4, 2, 1], [1, 1, 2], [4, 1, 2]]);
  assert.ok(Math.abs(top - topM) <= 3, `the tops: ${top} and ${topM}`);
  assert.ok(Math.abs(front - frontM) <= 3, `the fronts: ${front} and ${frontM}`);
  assert.ok(top > front + 20, 'lit from above');
  assert.deepEqual(errors, []);
  await page.close();
});

/** A ball of radius r, n rings: 4 n² triangles. */
function ball(r, n) {
  const P = [], N = [], X = [], w = 2 * n + 1;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= 2 * n; j++) {
    const a = (Math.PI * i) / n, b = (Math.PI * j) / n, v = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
    P.push(...v.map((c) => c * r)); N.push(...v);
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < 2 * n; j++) { const k = i * w + j; X.push(k, k + 1, k + w, k + 1, k + w + 1, k + w); }
  return { positions: new Float32Array(P), normals: new Float32Array(N), indices: new Uint32Array(X) };
}

test('lighter versions of a shape in millimetres, mirrored ones too: as of the same one in metres', async () => {
  const seen = {};
  for (const [unit, s] of [['m', 1], ['mm', 0.001]]) {
    const { page, errors } = await open(model(`balls-${unit}`, [ball(1 / s, 60)], Array.from({ length: 6 }, (_, i) => ({ id: i + 1, name: `Ball ${i}`, matrix: at((i % 3) * 12, 0, Math.floor(i / 3) * 12, [i % 2 ? -s : s, s, s]) }))));
    await page.waitForFunction(() => window.viewer.stats().lod.done, null, { timeout: 60000 });
    const triangles = await drawn(page);
    seen[unit] = { triangles, ...await page.evaluate(() => { const { lods, lighter } = window.viewer.stats().batches; return { lods, lighter }; }) };
    assert.deepEqual(errors, []);
    await page.close();
  }
  assert.deepEqual([seen.mm.lods, seen.mm.lighter], [6, 6]);
  assert.deepEqual([seen.m.lods, seen.m.lighter], [6, 6]);
  assert.ok(seen.mm.triangles < 6 * 4 * 60 * 60 / 5, `${seen.mm.triangles} triangles drawn`);
  assert.ok(Math.abs(seen.mm.triangles - seen.m.triangles) < 0.1 * seen.m.triangles, `${seen.mm.triangles} and ${seen.m.triangles}`);
});

test('the same ID in the model and in a link placed twice: each row of the tree is its own element', async () => {
  const link = (n) => ({ link: 'A', linkInstanceId: n, uniqueId: 'linked' });
  const { page, errors } = await open(model('links', [box(0, 0, 0, 2, 3, 2)], [
    { id: 7, name: 'Host wall', matrix: at(0, 0, 0) }, { id: 7, name: 'Linked wall', matrix: at(10, 0, 0), ...link(901) }, { id: 7, name: 'Linked wall', matrix: at(20, 0, 0), ...link(902) }]));
  await page.click('#tb-files');
  await page.click('#fl-tab-tree');
  await page.click('#tree li[data-k="l:m1:L1/Walls"] .t-name');
  const keys = await page.evaluate(() => window.viewer.elements().map((e) => e.key));
  assert.equal(new Set(keys).size, 3);
  for (const [i, key] of keys.entries()) {
    await page.click(`#tree li[data-k="e:${key}"] .t-name`);
    // only its row is marked, and hiding it hides it and no other
    assert.deepEqual(await page.$$eval('#tree li[aria-current="true"]', (l) => l.map((li) => li.dataset.k)), [`e:${key}`]);
    await page.uncheck(`#tree li[data-k="e:${key}"] input`);
    assert.deepEqual(await page.evaluate(() => window.viewer.elements().map((e) => e.shown)), keys.map((_, k) => k !== i));
    await page.click('#vis-undo');
  }
  assert.deepEqual(errors, []);
  await page.close();
});

test('a .glb of another program: one element, hidden with its eye and gone when taken out; kept by Save file\'s way of reading', async () => {
  const foreign = path.join(dir, 'foreign.glb');
  const g = writeGlb({ name: 'Scene', rootExtras: undefined, geometries: [box(0, 0, 0, 2, 2, 2)], materials: [{ name: 'Paint', rgb: [200, 30, 30], alpha: 1 }], elements: [{ name: 'Cube', category: 'x', extras: undefined, parts: [{ geometry: 0, material: 0, matrix: at(0, 0, 0) }, { geometry: 0, material: 0, matrix: at(4, 0, 0) }] }] });
  fs.writeFileSync(foreign, g.glb);
  const { page, errors } = await open(model('own', [box(0, 0, 0, 2, 2, 2)], [{ id: 1, name: 'Wall', matrix: at(0, 0, 10) }]));
  await page.click('#tb-files');
  await page.setInputFiles('#fl-input', foreign);
  await page.waitForFunction(() => window.viewer.models().length === 2);
  const files = () => page.evaluate(() => window.viewer.models().map((m) => [m.name, m.source, m.count]));
  assert.deepEqual(await files(), [['own', 'Revit', 1], ['foreign', 'glTF', 1]]);
  assert.equal(await drawn(page), 36);
  await page.click('#fl-list li[data-key="m2"] [data-a="eye"]');
  assert.equal(await drawn(page), 12, 'hidden');
  await page.click('#fl-list li[data-key="m2"] [data-a="eye"]');
  await page.click('#fl-list li[data-key="m2"] [data-a="remove"]');
  assert.equal(await drawn(page), 12, 'taken out');
  await page.click('#fl-list [data-a="putback"]');
  await page.waitForFunction(() => window.viewer.models().length === 2);
  assert.equal(await drawn(page), 36, 'put back');
  assert.deepEqual(errors, []);
  await page.close();
});

test('Copy filtered IDs: Revit\'s only, no drawing\'s handles; an element with volume 0 is one without', async () => {
  const drawing = path.join(dir, 'ids.dxf');
  fs.writeFileSync(drawing, dxfBytes(makeDrawing()));
  const { page, errors } = await open(model('ids', [box(0, 0, 0, 1, 1, 1)], [
    { id: 11, name: 'Wall', matrix: at(0, 0, 0), volume_m3: 1 }, { id: 12, name: 'Lines', matrix: at(3, 0, 0), volume_m3: 0 }]), drawing);
  await page.evaluate(() => { navigator.clipboard.writeText = async (t) => { window.copied = t; }; });
  await page.click('#tb-filter');
  await page.click('#f-copy');
  assert.equal(await page.evaluate(() => window.copied), '11,12');
  assert.match(await page.getAttribute('#f-copy', 'title'), /IFC file or a drawing|IFC files or drawings/);
  // Quantities: the one without is left out of the total, and said so
  await page.click('#tb-qto');
  const { head, rows } = await page.evaluate(() => window.viewer.qto()), v = head.findIndex((h) => /^Volume/.test(h));
  const of = (name) => rows.find((r) => r.kind === 'group' && r.cells.includes(name)).cells[v];
  assert.deepEqual([of('Wall'), of('Lines')], [1, null]);
  // a drawing's block by its name, in the tree and in the details
  await page.click('#tb-files');
  await page.click('#fl-tab-tree');
  const key = await page.evaluate(() => window.viewer.tree().find((n) => n.label === 'BOX')?.key);
  assert.ok(key, 'the block BOX in the tree');
  assert.deepEqual(errors, []);
  await page.close();
});
