// Several files in one scene: placement maths (models.js) and pages with two models, built
// from the synthetic export (tests/out/synthetic.*, written by the C# tests).
//   dotnet test ../tests/RevitThreeExport.Tests && node --test test/models.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { Vector3 } from 'three';
import { placement, placedBy, newKey, sceneFrame, worldMatrix } from '../src/models.js';
import { toRevit, toShared } from '../src/geom.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', '..', 'tests', 'out');
const synthetic = path.join(out, 'synthetic.html');
const glb = fs.readFileSync(path.join(out, 'synthetic.glb'));
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

// ---------- placement maths ----------
const close = (a, b, tol, msg) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= tol, `${msg}: ${a} vs ${b}`));
const apply = (m, p) => new Vector3(...p).applyMatrix4(m).toArray();
const turned = (deg, origin) => {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return { origin, basisX: [c, s, 0], basisY: [-s, c, 0], basisZ: [0, 0, 1] };
};

test('placement: the scene\'s own file stays exactly where it is', () => {
  const info = { revitOffsetMetres: [12003.7, 7994.5, 7.25], sharedCoordinates: turned(30, [7.4e6, 4.9e6, 80]) };
  assert.deepEqual(placement(info, info, [0, 0, 0]).toArray(), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  assert.equal(placedBy(info, info), 'survey');
});

test('placement: without survey coordinates files meet in their own coordinates', () => {
  const a = { revitOffsetMetres: [100, 200, 5] };
  const b = { revitOffsetMetres: [110, 195, 7] };   // Revit x +10, y -5, z +2
  assert.equal(placedBy(a, b), 'own');
  const p = [1, 2, 3];
  // the same Revit point in both: b's glTF point lands where a has it
  close(toRevit(new Vector3(...apply(placement(a, b), p)), a.revitOffsetMetres), toRevit(new Vector3(...p), b.revitOffsetMetres), 1e-9, 'same Revit point');
  // a survey map on one side only does not count
  assert.equal(placedBy(a, { ...b, sharedCoordinates: turned(0, [1, 2, 3]) }), 'own');
});

test('placement: by survey coordinates, turned and millions of metres away, to well under a micrometre', () => {
  const a = { revitOffsetMetres: [12003.713212966919, 7994.46817111969, 7.25], sharedCoordinates: turned(-17.25, [7496189.194, 4599366.448, 80.5]) };
  const b = { revitOffsetMetres: [-350.125, 912.5, 0], sharedCoordinates: turned(62.5, [7495011.75, 4600102.333, 79.25]) };
  const m = placement(a, b);
  for (const p of [[0, 0, 0], [12.345, 6.789, -3.21], [-250, 30, 400]]) {
    const inB = toShared(toRevit(new Vector3(...p), b.revitOffsetMetres), b.sharedCoordinates);
    const inA = toShared(toRevit(new Vector3(...apply(m, p)), a.revitOffsetMetres), a.sharedCoordinates);
    close(inA, inB, 1e-7, 'same survey point');
  }
  // a manual move is in survey metres
  const moved = placement(a, b, [1, -2, 0.5]);
  const p = [3, 4, 5];
  const inB = toShared(toRevit(new Vector3(...p), b.revitOffsetMetres), b.sharedCoordinates);
  const inA = toShared(toRevit(new Vector3(...apply(moved, p)), a.revitOffsetMetres), a.sharedCoordinates);
  close(inA, [inB[0] + 1, inB[1] - 2, inB[2] + 0.5], 1e-7, 'moved');
});

test('placement helpers: glTF to Z-up, scene frame, new keys', () => {
  close(apply(worldMatrix({ revitOffsetMetres: [1, 2, 3] }), [10, 20, 30]), [11, -28, 23], 0, 'glTF (x, z, -y)');
  assert.deepEqual(sceneFrame({ document: 'A', view: 'V', types: { 1: {} }, revitOffsetMetres: [1, 2, 3], params: {} }),
    { document: 'A', view: 'V', revitOffsetMetres: [1, 2, 3] });
  assert.equal(newKey([]), 'm1');
  assert.equal(newKey(['m1', 'm2']), 'm3');
  assert.equal(newKey(['m2', 'm3']), 'm1');
  assert.equal(newKey(['m1', 'm3']), 'm2');
});

// ---------- pages with two models ----------
/** The synthetic .glb with its root extras changed. */
function glbWith(change) {
  const n = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + n).toString('utf8'));
  change(json.nodes[json.scenes[json.scene ?? 0].nodes[0]].extras);
  let text = Buffer.from(JSON.stringify(json), 'utf8');
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const rest = glb.subarray(20 + n);
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + text.length + rest.length, 8);
  head.writeUInt32LE(text.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([head, text, rest]);
}

/** synthetic.html with a second model after its own, and a files' block. */
function twoModelPage(name, second, meta) {
  const html = fs.readFileSync(synthetic, 'utf8');
  const tag = '<script id="model-glb" type="application/octet-stream" data-encoding="gzip-base64">';
  const a = html.indexOf(tag), b = html.indexOf('</script>', a) + 9;
  const extra = '<script data-model type="application/octet-stream" data-encoding="gzip-base64" data-key="m2">' +
    `${zlib.gzipSync(second).toString('base64')}</script>`;
  const block = `<script id="pb-models" type="application/json">${JSON.stringify(meta)}</script>`;
  const file = path.join(out, name);
  fs.writeFileSync(file, html.slice(0, a) + block + html.slice(a, b).replace(tag, tag.replace('>', ' data-key="m1">')) + extra + html.slice(b));
  return file;
}

let browser;
before(async () => { browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

async function open(file) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', acceptDownloads: true });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(file).href);
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  await page.waitForSelector('#status', { state: 'hidden' });
  return { page, errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)) };
}

const els = (page) => page.evaluate(() => window.viewer.elements());
const centre = (box) => box[0].map((v, i) => (v + box[1][i]) / 2);
const meta = { version: 1, models: [{ key: 'm1', name: 'Bridge' }, { key: 'm2', name: 'Bridge, 10 m east' }] };

test('two files: both load, each element knows its file, the second sits 10 m east by survey coordinates', async () => {
  const east = glbWith((x) => { x.sharedCoordinates.origin[0] += 10; x.document = 'East copy'; });
  const { page, errors } = await open(twoModelPage('two-models.html', east, meta));
  const models = await page.evaluate(() => window.viewer.models());
  assert.deepEqual(models.map((m) => [m.key, m.name, m.placedBy, m.first, m.count]), [['m1', 'Bridge', 'survey', 0, 305], ['m2', 'Bridge, 10 m east', 'survey', 305, 305]]);
  const all = await els(page);
  assert.equal(all.length, 610);
  assert.deepEqual([...new Set(all.map((e) => e.model))], ['m1', 'm2']);
  for (let i = 0; i < 305; i++) close(all[305 + i].box[0], [all[i].box[0][0] + 10, all[i].box[0][1], all[i].box[0][2]], 1e-6, `element ${i}`);
  // measuring is in the scene's frame (the first file's): the copy's Revit X is 10 m more
  const [r1, r2] = await page.evaluate(([p, q]) => [window.viewer.toRevit(p), window.viewer.toRevit(q)], [centre(all[3].box), centre(all[308].box)]);
  close(r2, [r1[0] + 10, r1[1], r1[2]], 1e-6, 'Revit coordinates');
  assert.match(await page.textContent('#doc-title'), /Bridge \+ Bridge, 10 m east/);
  assert.match(await page.textContent('#doc-meta'), /^2 files · /);

  // filter, colour and explode work on both files
  const walls = all.filter((e) => e.category === 'Walls').length;
  await page.click('#tb-filter');
  await page.fill('#f-search', 'walls');
  await page.locator('#f-search').press('Enter');
  const matched = (await els(page)).filter((e) => e.match);
  assert.equal(matched.length, walls);
  assert.equal(matched.filter((e) => e.model === 'm2').length, walls / 2);
  await page.fill('#f-search', '');
  await page.locator('#f-search').press('Enter');
  await page.click('#tb-colour');
  await page.click('#c-quick [data-field="Type"]');
  const coloured = await els(page);
  assert.ok(coloured.every((e) => e.tones?.length), 'every element of both files is coloured');
  assert.deepEqual(coloured[305 + 7].colours, coloured[7].colours, 'the same type, the same colour');
  await page.click('#c-close');
  await page.click('#tb-explode');
  await page.locator('#explode-amount').fill('50');
  const exploded = await els(page);
  assert.ok(exploded.filter((e) => e.model === 'm2').some((e, i) => Math.abs(e.position[0] - all[305 + i].position[0]) > 0.01));
  for (const i of [0, 100, 305, 450, 609]) {
    const drawn = await page.evaluate((k) => window.viewer.drawnBox(k), i);
    close(drawn[0], exploded[i].box[0], 1e-6, `drawn where the viewer thinks, element ${i}`);
  }
  assert.deepEqual(errors(), []);
  await page.close();
});

test('two files: one turned by its survey map is drawn turned, and explodes in the scene\'s directions', async () => {
  // the copy's survey map turns it 90° about the survey origin of the first one
  const turnedCopy = glbWith((x) => { x.sharedCoordinates = { ...x.sharedCoordinates, basisX: [0, 1, 0], basisY: [-1, 0, 0] }; });
  const { page, errors } = await open(twoModelPage('two-models-turned.html', turnedCopy, meta));
  const all = await els(page);
  const info = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
  const o = info.nodes[info.scenes[0].nodes[0]].extras.revitOffsetMetres;
  for (const i of [0, 17, 200]) {
    // Revit internal (x, y) of the first file = the copy's internal point turned by 90°
    const r1 = toRevit(new Vector3(...centre(all[i].box)), o);
    const r2 = toRevit(new Vector3(...centre(all[305 + i].box)), o);
    close(r2, [-r1[1], r1[0], r1[2]], 1e-6, `turned element ${i}`);
  }
  await page.click('#tb-explode');
  await page.locator('#explode-amount').fill('60');
  const exploded = await els(page);
  for (const i of [5, 310, 400, 600]) {
    const drawn = await page.evaluate((k) => window.viewer.drawnBox(k), i);
    close(drawn[0], exploded[i].box[0], 1e-6, `turned file drawn where exploded, element ${i}`);
    close(drawn[1], exploded[i].box[1], 1e-6, `turned file drawn where exploded, element ${i}`);
  }
  assert.deepEqual(errors(), []);
  await page.close();
});

test('two files: Save file writes both, with the files\' block; the copy opens with the same files and hidden elements', async () => {
  const east = glbWith((x) => { x.sharedCoordinates.origin[0] += 10; });
  const first = await open(twoModelPage('two-models-save.html', east, meta));
  const all = await els(first.page);
  // hide an element of the second file
  const at = await first.page.evaluate((i) => window.viewer.project(i), centre(all[400].box));
  await first.page.mouse.click(...at);
  const picked = (await first.page.evaluate(() => window.viewer.state())).selected;
  assert.ok(picked != null, 'an element was picked');
  await first.page.click('#pk-hide');
  const hiddenBefore = (await els(first.page)).filter((e) => !e.shown).map((e) => [e.model, e.id]);
  assert.equal(hiddenBefore.length, 1);
  await first.page.click('#tb-views');
  const [dl] = await Promise.all([first.page.waitForEvent('download'), first.page.click('#v-file')]);
  const saved = path.join(out, 'two-models-saved.html');
  await dl.saveAs(saved);
  await first.page.waitForFunction(() => /^Saved at/.test(document.querySelector('#v-note').textContent));
  assert.deepEqual(first.errors(), []);
  await first.page.close();

  const text = fs.readFileSync(saved, 'utf8');
  assert.equal(text.match(/data-encoding="gzip-base64" data-key="m\d">H4sI/g).length, 2, 'two models, with their keys');
  assert.equal(text.match(/<script id="pb-models" type="application\/json">{/g).length, 1);
  const second = await open(saved);
  const models = await second.page.evaluate(() => window.viewer.models());
  assert.deepEqual(models.map((m) => [m.key, m.name, m.count]), [['m1', 'Bridge', 305], ['m2', 'Bridge, 10 m east', 305]]);
  const again = await els(second.page);
  assert.deepEqual(again.filter((e) => !e.shown).map((e) => [e.model, e.id]), hiddenBefore);
  for (const i of [0, 305, 609]) close(again[i].box[0], all[i].box[0], 1e-9, `element ${i} in the same place`);
  // the .glb button gives each file's own .glb
  const downloads = [];
  second.page.on('download', (d) => downloads.push(d));
  await second.page.click('#tb-download');
  await second.page.waitForFunction(() => true);
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(downloads.map((d) => d.suggestedFilename()), ['Bridge.glb', 'Bridge, 10 m east.glb']);
  assert.ok(fs.readFileSync(await downloads[0].path()).equals(glb), 'the first file\'s .glb is unchanged');
  assert.ok(fs.readFileSync(await downloads[1].path()).equals(east), 'the second file\'s .glb is unchanged');
  assert.deepEqual(second.errors(), []);
  await second.page.close();
});
