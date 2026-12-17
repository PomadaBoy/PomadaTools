// Several files in one scene: placement maths (frames.js) and pages with two models, built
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
import { placement, placedBy, sceneFrame, worldMatrix, turnMatrix, normDeg, alignTwoPoints, toRevit, toShared } from '../src/frames.js';
import { elementKeys, newKey } from '../src/keys.js';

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

/** A file's point x (survey, unmoved) where a turn `deg` about `pivot` and a move put it. */
const placedAt = (x, { deg, pivot, move }) => {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), dx = x[0] - pivot[0], dy = x[1] - pivot[1];
  return [c * dx - s * dy + pivot[0] + move[0], s * dx + c * dy + pivot[1] + move[1], x[2] + move[2]];
};

test('rotation: about the vertical through the pivot, millions of metres away, to well under a micrometre', () => {
  close(apply(turnMatrix(90, [7.4e6, 4.9e6]), [7.4e6 + 10, 4.9e6, 3]), [7.4e6, 4.9e6 + 10, 3], 1e-8, 'east goes north: anticlockwise');
  close(apply(turnMatrix(0, [5, 5]), [1, 2, 3]), [1, 2, 3], 0, 'no turn');
  const a = { revitOffsetMetres: [12003.713212966919, 7994.46817111969, 7.25], sharedCoordinates: turned(-17.25, [7496189.194, 4599366.448, 80.5]) };
  const b = { revitOffsetMetres: [-350.125, 912.5, 0], sharedCoordinates: turned(62.5, [7495011.75, 4600102.333, 79.25]) };
  const how = { deg: 33.3, pivot: [7495100.5, 4600050.25], move: [1.5, -2, 0.25] };
  const m = placement(a, b, how.move, how);
  for (const p of [[0, 0, 0], [12.345, 6.789, -3.21], [-250, 30, 400]]) {
    const inB = toShared(toRevit(new Vector3(...p), b.revitOffsetMetres), b.sharedCoordinates);
    const inA = toShared(toRevit(new Vector3(...apply(m, p)), a.revitOffsetMetres), a.sharedCoordinates);
    close(inA, placedAt(inB, how), 1e-7, 'turned about the pivot, then moved');
  }
  // the scene's own file turned is not the identity any more
  assert.notDeepEqual(placement(a, a, [0, 0, 0], { deg: 5, pivot: [7496000, 4599000] }).toArray(), placement(a, a, [0, 0, 0]).toArray());
  assert.deepEqual([normDeg(370), normDeg(-190), normDeg(180), normDeg(-180), normDeg(359.99999999999), normDeg('x')], [10, 170, 180, 180, 0, 0]);
});

test('rotation: two points on a file onto the same two on another give the turn and move exactly', () => {
  const pivot = [7495000.25, 4600000.75];
  const now = { deg: 20, pivot, move: [3, -4, 0.5] };
  const truth = { deg: -47.125, pivot, move: [-12.5, 30.25, -1.5] };
  const x1 = [7495031.5, 4600012.25, 80.5], x2 = [7495102.75, 4599990.5, 82];   // two points of the file, unmoved
  const a1 = placedAt(x1, now), a2 = placedAt(x2, now), b1 = placedAt(x1, truth), b2 = placedAt(x2, truth);
  const got = alignTwoPoints(now, a1, a2, b1, b2);
  assert.ok(Math.abs(got.deg - truth.deg) < 1e-9, `angle ${got.deg}`);
  close(got.move, truth.move, 1e-7, 'move');
  assert.ok(got.miss < 1e-7, `the second points meet: ${got.miss}`);
  // the first points always meet; a second point picked 5 cm off shows in miss
  const off = alignTwoPoints(now, a1, a2, b1, [b2[0] + 0.05, b2[1], b2[2]]);
  close(placedAt(x1, { ...off, pivot }), b1, 1e-7, 'first points meet');
  assert.ok(off.miss > 0.02 && off.miss < 0.06, `miss ${off.miss}`);
  // points on top of each other in plan give no direction
  assert.equal(alignTwoPoints(now, a1, [a1[0] + 0.004, a1[1], a1[2] + 3], b1, b2), null);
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
  return glbEdited((json) => change(json.nodes[json.scenes[json.scene ?? 0].nodes[0]].extras));
}

/** The synthetic .glb with its glTF changed by edit(json). */
function glbEdited(edit) {
  const n = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + n).toString('utf8'));
  edit(json);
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

test('two files: a long title stays inside the header, whole when opened; Hide and Isolate ▼ offer Same file', async () => {
  const east = glbWith((x) => { x.sharedCoordinates.origin[0] += 10; x.document = 'East copy'; });
  const names = { version: 1, models: [
    { key: 'm1', name: '1.0 CUT 7 + 2.0 EMBANKMENT 6 + 2.1 APPROACH EMBANKMENTS (Underpass 6+439) west' },
    { key: 'm2', name: '3.0 CUT 8 + 4.0 EMBANKMENT 7.0 + 4.1 EMBANKMENT 7.1 + 5.0 EMBANKMENT 8.0 east' }] };
  const { page, errors } = await open(twoModelPage('two-models-long-names.html', east, names));
  const full = `${names.models[0].name} + ${names.models[1].name}`;
  assert.equal(await page.textContent('#doc-title'), full);
  assert.equal(await page.getAttribute('#doc-title', 'title'), full, 'the whole name on hover');
  const title = () => page.evaluate(() => {
    const head = document.querySelector('#head').getBoundingClientRect();
    const h1 = document.querySelector('#doc-title'), t = h1.getBoundingClientRect();
    const fit = document.querySelector('#fit').getBoundingClientRect();
    return { inside: t.left >= head.left && t.right <= head.right && fit.right <= head.right, height: t.height, cut: h1.scrollWidth > h1.clientWidth };
  });
  // one line in the top bar, cut off inside it (the whole name on hover); the information drops down under it
  let t = await title();
  assert.ok(t.inside, 'inside the top bar');
  assert.ok(t.height < 40 && t.cut, `one line, cut off (${t.height}px)`);
  assert.ok(await page.isHidden('#doc-meta'), 'the information folded at first');
  await page.click('#head-toggle');
  assert.ok(await page.isVisible('#doc-meta'));
  t = await title();
  assert.ok(t.inside && t.height < 40, 'opened: the title still one line');
  await page.click('#head-toggle');

  // one element of the first file, picked from the filter's list
  const all = await els(page);
  const pickFromList = async (i) => {
    await page.click('#tb-filter');
    await page.fill('#f-search', String(all[3].id));
    await page.locator('#f-search').press('Enter');
    await page.click(`#f-list button[data-i="${i}"]`);
    await page.fill('#f-search', '');
    await page.locator('#f-search').press('Enter');
    await page.click('#f-close');
  };
  const shownBy = async () => (await els(page)).reduce((n, e) => { if (e.shown) n[e.model]++; return n; }, { m1: 0, m2: 0 });
  await pickFromList(3);
  await page.click('#panel .pk-more[data-act="isolate"]');
  assert.equal(await page.textContent('#pk-menu [data-scope="file"]'), 'Same file305');
  assert.equal(await page.getAttribute('#pk-menu [data-scope="file"]', 'title'), `Isolate: ${names.models[0].name}`);
  await page.click('#pk-menu [data-scope="file"]');
  assert.deepEqual(await shownBy(), { m1: 305, m2: 0 }, 'Isolate: only the first file');
  assert.deepEqual((await page.evaluate(() => window.viewer.state())).selection, [all[3].id], 'still selected');
  await page.click('#vis-undo');
  assert.deepEqual(await shownBy(), { m1: 305, m2: 305 });
  // its copy in the second file: Hide ▼ Same file hides that file only
  await pickFromList(308);
  await page.click('#panel .pk-more[data-act="hide"]');
  assert.equal(await page.getAttribute('#pk-menu [data-scope="file"]', 'title'), `Hide: ${names.models[1].name}`);
  await page.click('#pk-menu [data-scope="file"]');
  assert.deepEqual(await shownBy(), { m1: 305, m2: 0 }, 'Hide: the second file');
  await page.click('#vis-all');
  // both files selected: Same file counts all of them, naming none
  await pickFromList(3);
  await page.click('#tb-filter');
  await page.fill('#f-search', String(all[3].id));
  await page.locator('#f-search').press('Enter');
  await page.click('#f-list button[data-i="308"]', { modifiers: ['Control'] });
  await page.fill('#f-search', '');
  await page.locator('#f-search').press('Enter');
  await page.click('#f-close');
  await page.click('#panel .pk-more[data-act="isolate"]');
  assert.equal(await page.textContent('#pk-menu [data-scope="file"] .n'), '610');
  assert.equal(await page.getAttribute('#pk-menu [data-scope="file"]', 'title'), 'Isolate');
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
  await first.page.click('#panel .pk-main[data-act="hide"]');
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
  // each is unpacked first (kept gzipped): both come
  for (let t = 0; downloads.length < 2 && t < 100; t++) await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(downloads.map((d) => d.suggestedFilename()), ['Bridge.glb', 'Bridge, 10 m east.glb']);
  assert.ok(fs.readFileSync(await downloads[0].path()).equals(glb), 'the first file\'s .glb is unchanged');
  assert.ok(fs.readFileSync(await downloads[1].path()).equals(east), 'the second file\'s .glb is unchanged');
  assert.deepEqual(second.errors(), []);
  await second.page.close();
});

// ---------- adding, moving and removing files ----------
/** synthetic.html with its model replaced: an export of another model. */
function exportPage(name, model) {
  const html = fs.readFileSync(synthetic, 'utf8');
  const tag = '<script id="model-glb" type="application/octet-stream" data-encoding="gzip-base64">';
  const a = html.indexOf(tag) + tag.length, b = html.indexOf('</script>', a);
  const file = path.join(out, name);
  fs.writeFileSync(file, html.slice(0, a) + zlib.gzipSync(model).toString('base64') + html.slice(b));
  return file;
}
const fileRow = (key) => `#fl-list li[data-key="${key}"]`;
/** Files opened, if another panel took its place in the dock (one at a time). */
const filesOpen = async (page) => { if (await page.isHidden('#files')) await page.click('#tb-files'); };
/** One panel at a time: Views back, if another took its place. */
const viewsOpen = async (page) => { if (await page.isHidden('#views')) await page.click('#tb-views'); };
const roofOf = (all, key) => all.filter((e) => e.model === key && e.category === 'Roofs')
  .sort((p, q) => q.box[1][2] - p.box[1][2] || q.box[0][0] - p.box[0][0])[0];

test('Views: a view with a filter, colours and a file switched off is drawn in one pass; Whole model too, leaving the file off', async () => {
  const east = glbWith((x) => { x.sharedCoordinates.origin[0] += 10; });
  const { page, errors } = await open(twoModelPage('two-models-one-pass.html', east, meta));
  const all = await els(page);
  const walls = all.filter((e) => e.category === 'Walls').length;
  await page.click('#tb-filter');
  await page.fill('#f-search', 'walls');
  await page.locator('#f-search').press('Enter');
  await page.waitForFunction((n) => window.viewer.elements().filter((e) => e.match).length === n, walls);
  await page.click('#tb-colour');
  await page.click('#c-quick [data-field="Type"]');
  await page.click('#c-close');
  if (await page.isHidden('#files')) await page.click('#tb-files');
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="eye"]`);
  const shownThen = (await els(page)).filter((e) => e.shown).map((e) => e.key);
  assert.equal(shownThen.length, walls / 2);
  if (await page.isHidden('#views')) await page.click('#tb-views');
  await viewsOpen(page);
  await page.fill('#v-name', 'Walls by type');
  await page.press('#v-name', 'Enter');

  const draws = () => page.evaluate(() => window.viewer.visibilityDraws());
  let n = await draws();
  await viewsOpen(page);
  await page.click('#v-home');
  assert.equal(await draws() - n, 1, 'Whole model draws once');
  const home = await els(page);
  assert.ok(home.every((e) => e.match && !e.tones), 'no filter, no colours');
  assert.deepEqual(home.filter((e) => !e.shown).map((e) => e.model), Array(305).fill('m2'), 'the file switched off stays off');
  // the file comes back on by hand; the view switches it off again, in the same one pass
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="eye"]`);
  n = await draws();
  await viewsOpen(page);
  await page.click('#v-list [data-a="go"]');
  assert.equal(await draws() - n, 1, 'the view draws once');
  const back = await els(page);
  assert.deepEqual(back.filter((e) => e.shown).map((e) => e.key), shownThen);
  assert.ok(back.filter((e) => e.model === 'm1').every((e) => e.tones?.length), 'coloured by type');
  assert.deepEqual((await page.evaluate(() => window.viewer.models())).map((m) => m.hidden), [false, true]);
  assert.equal(await page.inputValue('#f-search'), 'walls');
  assert.deepEqual(errors(), []);
  await page.close();
});

/** Clicks a few pixels inside the top corner (hi x, hi y, hi z) of an element, towards its top centre. */
async function clickCorner(page, e) {
  const corner = [e.box[1][0], e.box[1][1], e.box[1][2]], mid = [(e.box[0][0] + e.box[1][0]) / 2, e.box[1][1], (e.box[0][2] + e.box[1][2]) / 2];
  const [c, m] = await Promise.all([corner, mid].map((p) => page.evaluate((q) => window.viewer.project(q), p)));
  const d = Math.hypot(m[0] - c[0], m[1] - c[1]);
  const at = [c[0] + ((m[0] - c[0]) / d) * 5, c[1] + ((m[1] - c[1]) / d) * 5];
  await page.mouse.move(at[0], at[1] + 1);
  await page.mouse.move(...at);
  await page.mouse.click(...at);
}

test('Add file: an export\'s .glb and .html join the scene; File facet, hide a file, move it by numbers and by two points', async () => {
  const { page, errors } = await open(synthetic);
  assert.ok(await page.isHidden('#tb-files-n'), 'one file: no count');
  assert.equal(await page.locator('#f-facets details[data-facet="file"]').count(), 0, 'one file: no File facet');
  const east = path.join(out, 'east.glb');
  fs.writeFileSync(east, glbWith((x) => { x.sharedCoordinates.origin[0] += 10; }));
  const west = exportPage('west-export.html', glbWith((x) => { x.sharedCoordinates.origin[0] -= 20; }));
  await page.click('#tb-files');
  await page.setInputFiles('#fl-input', [east, west]);
  await page.waitForFunction(() => window.viewer.models().length === 3);
  await page.waitForFunction(() => /^Added/.test(document.querySelector('#fl-note').textContent));
  const models = await page.evaluate(() => window.viewer.models());
  assert.deepEqual(models.map((m) => [m.key, m.name, m.placedBy, m.count]),
    [['m1', 'Sintetički model', 'survey', 305], ['m2', 'east', 'survey', 305], ['m3', 'west-export', 'survey', 305]]);
  let all = await els(page);
  close(all[305 + 9].box[0], [all[9].box[0][0] + 10, all[9].box[0][1], all[9].box[0][2]], 1e-6, 'east copy');
  close(all[610 + 9].box[0], [all[9].box[0][0] - 20, all[9].box[0][1], all[9].box[0][2]], 1e-6, 'west copy');
  assert.equal(await page.textContent('#tb-files-n'), '3');

  // the File facet: leave the east copy out
  await page.click('#tb-filter');
  const facet = page.locator('#f-facets details[data-facet="file"]');
  await facet.locator('summary').click();
  assert.equal(await facet.locator('input').count(), 3);
  await facet.locator('input[value="east"]').uncheck();
  all = await els(page);
  assert.equal(all.filter((e) => e.match).length, 610);
  assert.ok(all.filter((e) => e.model === 'm2').every((e) => !e.match));
  await facet.locator('input[value="east"]').check();
  await page.click('#f-close');

  // hide a file and show it again
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="eye"]`);
  all = await els(page);
  assert.ok(all.filter((e) => e.model === 'm2').every((e) => !e.shown) && all.filter((e) => e.model !== 'm2').every((e) => e.shown));
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="eye"]`);
  assert.ok((await els(page)).every((e) => e.shown));

  // move the west copy back by numbers: 20 m east
  await filesOpen(page);
  await page.click(`${fileRow('m3')} [data-a="move"]`);
  const inputs = page.locator(`${fileRow('m3')} .fl-move input`);
  await inputs.nth(0).fill('20');
  await filesOpen(page);
  await page.click(`${fileRow('m3')} [data-a="apply"]`);
  all = await els(page);
  for (const i of [0, 9, 200]) close(all[610 + i].box[0], all[i].box[0], 1e-6, `west copy moved onto the first, element ${i}`);
  assert.match(await page.textContent(`${fileRow('m3')} .fl-sum`), /moved \+20\.000 \/ \+0\.000 \/ \+0\.000 m/);
  // in millimetres (Settings): the fields and the sum in mm, 20500 typed is 20.5 m
  const lengthIn = async (u) => {
    await page.click('#settings-toggle');
    await page.selectOption('#set-units select[data-kind="length"][data-what="unit"]', u);
    await page.click('#settings-toggle');
  };
  await lengthIn('mm');
  if (!(await page.isVisible(`${fileRow('m3')} .fl-move`))) await page.click(`${fileRow('m3')} [data-a="move"]`);
  assert.equal(await inputs.nth(0).inputValue(), '20000');
  assert.match(await page.textContent(`${fileRow('m3')} .fl-move label`), /\(mm\)/);
  assert.match(await page.textContent(`${fileRow('m3')} .fl-sum`), /moved \+20,000 \/ \+0 \/ \+0 mm/);
  await inputs.nth(0).fill('20500');
  await filesOpen(page);
  await page.click(`${fileRow('m3')} [data-a="apply"]`);
  close((await page.evaluate(() => window.viewer.models())).find((r) => r.key === 'm3').move, [20.5, 0, 0], 1e-9, '20500 mm');
  await inputs.nth(0).fill('20000');
  await filesOpen(page);
  await page.click(`${fileRow('m3')} [data-a="apply"]`);
  await lengthIn('m');

  // move the east copy by two points: a roof corner on it, then the same corner on the first file
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="move"]`);
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="pick"]`);
  for (const k of ['m1', 'm3']) await page.click(`${fileRow(k)} [data-a="eye"]`);   // only the east copy can be hit
  await clickCorner(page, roofOf(all, 'm2'));
  await page.waitForFunction(() => /same point on another file/.test(document.querySelector('#fl-note').textContent));
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="eye"]`);
  await filesOpen(page);
  await page.click(`${fileRow('m1')} [data-a="eye"]`);
  await clickCorner(page, roofOf(all, 'm1'));
  await page.waitForFunction(() => /^Moved/.test(document.querySelector('#fl-note').textContent));
  const moved = (await page.evaluate(() => window.viewer.models()))[1].move;
  close(moved, [-10, 0, 0], 1e-6, 'two points: back onto the first file');
  all = await els(page);
  for (const i of [0, 9, 200]) close(all[305 + i].box[0], all[i].box[0], 1e-6, `east copy moved onto the first, element ${i}`);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Click modes: one at a time; opening Measure ends picking points, Pick points closes Measure; Esc brings Select back', async () => {
  const east = glbWith((x) => { x.sharedCoordinates.origin[0] += 10; });
  const { page, errors } = await open(twoModelPage('two-models-modes.html', east, meta));
  const all = await els(page);
  const modeNow = () => page.evaluate(() => ({
    picking: document.querySelector('#viewport').classList.contains('picking'),
    measuring: window.viewer.state().measure.active, measureOpen: !document.querySelector('#measure').hidden,
  }));
  if (await page.isHidden('#files')) await page.click('#tb-files');
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="move"]`);
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="pick"]`);
  assert.deepEqual(await modeNow(), { picking: true, measuring: false, measureOpen: false });
  // Measure opened while picking: the picking ends, and a click measures
  await page.click('#tb-measure');
  assert.deepEqual(await modeNow(), { picking: false, measuring: true, measureOpen: true });
  assert.equal(await page.textContent('#fl-note'), '', 'the picking note goes');
  await clickCorner(page, roofOf(all, 'm1'));
  assert.equal((await page.evaluate(() => window.viewer.state())).measure.first, true, 'the click is the first point of a distance');
  // Pick points again: Measure closes, its half-made distance with it
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="pick"]`);
  assert.deepEqual(await modeNow(), { picking: true, measuring: false, measureOpen: false });
  assert.equal((await page.evaluate(() => window.viewer.state())).measure.first, false);
  // Esc: Select is on again, and a click selects
  await page.keyboard.press('Escape');
  assert.deepEqual(await modeNow(), { picking: false, measuring: false, measureOpen: false });
  await clickCorner(page, roofOf(all, 'm1'));
  assert.ok((await page.evaluate(() => window.viewer.state())).selected != null, 'a click selects');
  assert.equal((await page.evaluate(() => window.viewer.measures())).length, 0);
  assert.deepEqual(errors(), []);
  await page.close();
});

const extrasOf = (buf) => { const j = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8')); return j.nodes[j.scenes[j.scene ?? 0].nodes[0]].extras; };
const unionOf = (list) => list.reduce((b, e) => [b[0].map((v, k) => Math.min(v, e.box[0][k])), b[1].map((v, k) => Math.max(v, e.box[1][k]))],
  [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]);

/** Clicks 5 px from a point towards another (both in the scene), so the click lands on the element and snaps to the point. */
async function clickTowards(page, point, inner) {
  const [c, m] = await Promise.all([point, inner].map((p) => page.evaluate((q) => window.viewer.project(q), p)));
  const d = Math.hypot(m[0] - c[0], m[1] - c[1]);
  const at = [c[0] + ((m[0] - c[0]) / d) * 5, c[1] + ((m[1] - c[1]) / d) * 5];
  await page.mouse.move(at[0], at[1] + 1);
  await page.mouse.move(...at);
  await page.mouse.click(...at);
}

test('two files: after a laser on the exploded scene, a turned file can still be clicked where it is drawn', async () => {
  const turnedCopy = glbWith((x) => { x.sharedCoordinates = { ...x.sharedCoordinates, basisX: [0, 1, 0], basisY: [-1, 0, 0] }; });
  const { page, errors } = await open(twoModelPage('two-models-turned-laser.html', turnedCopy, meta));
  await page.click('#tb-explode');
  await page.locator('#explode-amount').fill('60');
  await page.waitForTimeout(300);
  await page.click('#fit');
  await page.waitForTimeout(500);
  const exploded = await els(page);
  // the laser on the first file's top roof, where it is drawn
  await page.click('#tb-measure');
  await page.click('#m-mode [data-mode="laser"]');
  const roof = roofOf(exploded, 'm1');
  await page.mouse.click(...await page.evaluate((p) => window.viewer.project(p), centre(roof.box)));
  assert.equal((await page.evaluate(() => window.viewer.measures())).filter((m) => m.kind === 'laser').length, 1, 'the laser measured');
  await page.click('#m-close');
  // the copy that clicks hit is where each element is drawn, in both files
  for (const i of [5, 200, 310, 400, 600]) {
    const drawn = await page.evaluate((k) => window.viewer.drawnBox(k), i);
    close(drawn[0], exploded[i].box[0], 1e-6, `clickable where drawn, element ${i}`);
    close(drawn[1], exploded[i].box[1], 1e-6, `clickable where drawn, element ${i}`);
  }
  // a click on the turned file's top roof selects it
  const turnedRoof = roofOf(exploded, 'm2');
  await page.mouse.click(...await page.evaluate((p) => window.viewer.project(p), centre(turnedRoof.box)));
  const picked = await page.evaluate(() => window.viewer.state().selected);
  assert.equal(picked, turnedRoof.id, 'the turned file\'s roof is picked');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Rotate: typed degrees turn a file about its centre, anticlockwise; Pick 2 points lays it onto another; Save file keeps it', async () => {
  // the copy: its survey map turned 30° and moved 25 m east, 8 m north
  const copy = glbWith((x) => {
    const sc = x.sharedCoordinates, r = (30 * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    const turn = (v) => [c * v[0] - s * v[1], s * v[0] + c * v[1], v[2]];
    x.sharedCoordinates = { ...sc, basisX: turn(sc.basisX), basisY: turn(sc.basisY), origin: [sc.origin[0] + 25, sc.origin[1] + 8, sc.origin[2]] };
  });
  const { page, errors } = await open(twoModelPage('two-models-rotate.html', copy, meta));
  const start = await els(page);
  const mine = (all) => all.filter((e) => e.model === 'm2');

  // typed: 90° about its centre; a point east of the centre goes north (viewer: x -> -z)
  await page.click('#tb-files');
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="move"]`);
  await page.locator(`${fileRow('m2')} .fl-move input[data-rotate]`).fill('90');
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="apply"]`);
  const quarter = await els(page);
  const [b0, b1] = [unionOf(mine(start)), unionOf(mine(quarter))];
  const mid = (b) => b[0].map((v, k) => (v + b[1][k]) / 2);
  const c0 = mid(b0);
  close(mid(b1), c0, 1e-6, 'turned about its centre');
  close(b1[1].map((v, k) => v - b1[0][k]), [b0[1][2] - b0[0][2], b0[1][1] - b0[0][1], b0[1][0] - b0[0][0]], 1e-6, 'plan sizes swap');
  for (const i of [305, 317, 500]) {
    const [p, q] = [centre(start[i].box), centre(quarter[i].box)];
    close([q[0] - c0[0], q[1], q[2] - c0[2]], [p[2] - c0[2], p[1], -(p[0] - c0[0])], 1e-6, `element ${i} anticlockwise`);
  }
  assert.match(await page.textContent(`${fileRow('m2')} .fl-sum`), /rotated \+90\.000°/);
  assert.ok(!/moved/.test(await page.textContent(`${fileRow('m2')} .fl-sum`)), 'not moved');
  // Reset puts it back
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="reset"]`);
  const back = await els(page);
  for (const i of [305, 400, 609]) close(back[i].box[0], start[i].box[0], 1e-6, `reset, element ${i}`);

  // Pick 2 points: two corners on the copy, then the same two on the first file
  // two corners of the roof, diagonally across its top
  const roof = roofOf(start, 'm1');
  const top = [(roof.box[0][0] + roof.box[1][0]) / 2, roof.box[1][1], (roof.box[0][2] + roof.box[1][2]) / 2];
  const p1 = roof.box[1], in1 = top;
  const p2 = [roof.box[0][0], roof.box[1][1], roof.box[0][2]], in2 = top;
  // where the copy has these points: its placement in the first file's scene
  const onCopy = placement(extrasOf(glb), extrasOf(copy), [0, 0, 0]);
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="pick2"]`);   // (its move row is still open)
  await page.waitForFunction(() => /Click two points/.test(document.querySelector('#fl-note').textContent));
  // (the copy is kilometres away: its survey map turns about the survey origin) zoom to each file to pick on it
  await filesOpen(page);
  await page.click(`${fileRow('m1')} [data-a="eye"]`);
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="zoom"]`);
  for (const [p, inner] of [[p1, in1], [p2, in2]]) await clickTowards(page, apply(onCopy, p), apply(onCopy, inner));
  await page.waitForFunction(() => /first point on another file/.test(document.querySelector('#fl-note').textContent));
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="eye"]`);
  await filesOpen(page);
  await page.click(`${fileRow('m1')} [data-a="eye"]`);
  await filesOpen(page);
  await page.click(`${fileRow('m1')} [data-a="zoom"]`);
  await clickTowards(page, p1, in1);
  await page.waitForFunction(() => /second point on another file/.test(document.querySelector('#fl-note').textContent));
  await clickTowards(page, p2, in2);
  await page.waitForFunction(() => /^Moved and rotated/.test(document.querySelector('#fl-note').textContent));
  assert.match(await page.textContent('#fl-note'), /by −30\.000°\. The second points are 0\.000 m apart\.$/);
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="eye"]`);
  const laid = await els(page);
  for (const i of [0, 9, 17, 200, 304]) {
    close(laid[305 + i].box[0], laid[i].box[0], 1e-5, `laid onto the first file, element ${i}`);
    close(laid[305 + i].box[1], laid[i].box[1], 1e-5, `laid onto the first file, element ${i}`);
  }
  const placed = (await page.evaluate(() => window.viewer.models()))[1];
  assert.ok(Math.abs(placed.rotate + 30) < 1e-6, `rotate ${placed.rotate}`);

  // Save file keeps the rotation and where it turns about
  await page.click('#tb-views');
  await viewsOpen(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#v-file')]);
  const saved = path.join(out, 'two-models-rotate-saved.html');
  await dl.saveAs(saved);
  assert.deepEqual(errors(), []);
  await page.close();
  const again = await open(saved);
  const reopened = (await again.page.evaluate(() => window.viewer.models()))[1];
  assert.deepEqual([reopened.rotate, reopened.pivot, reopened.move], [placed.rotate, placed.pivot, placed.move]);
  const same = await els(again.page);
  for (const i of [305, 400, 609]) close(same[i].box[0], laid[i].box[0], 1e-9, `reopened in the same place, element ${i}`);
  assert.match(await again.page.textContent(`${fileRow('m2')} .fl-sum`), /moved .* m, rotated −30\.000°/);
  assert.deepEqual(again.errors(), []);
  await again.page.close();
});

test('Remove a file: the others stay where they are, hidden elements and views follow; the first file can go too', async () => {
  const east = glbWith((x) => { x.sharedCoordinates.origin[0] += 10; });
  const { page, errors } = await open(twoModelPage('two-models-remove.html', east, meta));
  // a third file through a drop on the page
  const west = glbWith((x) => { x.sharedCoordinates.origin[0] -= 20; });
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'west.glb'));
    window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, cancelable: true }));
  }, west.toString('base64'));
  await page.waitForFunction(() => window.viewer.models().length === 3);
  assert.ok(await page.isHidden('#drop'));
  const before = await els(page);
  // hide an element of the third file (with the others hidden, a click can only hit it)
  await filesOpen(page);
  await page.click(`${fileRow('m1')} [data-a="eye"]`);
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="eye"]`);
  const roof = roofOf(before, 'm3');
  const at = await page.evaluate((p) => window.viewer.project(p), centre(roof.box));
  await page.mouse.click(...at);
  await page.click('#panel .pk-main[data-act="hide"]');
  await filesOpen(page);
  await page.click(`${fileRow('m1')} [data-a="eye"]`);
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="eye"]`);
  const hidden = (await els(page)).filter((e) => !e.shown);
  assert.deepEqual(hidden.map((e) => e.model), ['m3']);
  await page.click('#tb-views');
  await viewsOpen(page);
  await page.fill('#v-name', 'With the west copy');
  await page.press('#v-name', 'Enter');

  // the first file goes: the scene keeps its frame, the others do not move
  await filesOpen(page);
  await page.click(`${fileRow('m1')} [data-a="remove"]`);
  const models = await page.evaluate(() => window.viewer.models());
  assert.deepEqual(models.map((m) => [m.key, m.first, m.count]), [['m2', 0, 305], ['m3', 305, 305]]);
  const after = await els(page);
  assert.equal(after.length, 610);
  for (const i of [0, 9, 304]) close(after[i].box[0], before[305 + i].box[0], 1e-9, `east copy stays, element ${i}`);
  assert.deepEqual(after.filter((e) => !e.shown).map((e) => [e.model, e.id]), hidden.map((e) => [e.model, e.id]));
  // the view still hides the same element
  await viewsOpen(page);
  await page.click('#v-home');
  assert.ok((await els(page)).every((e) => e.shown));
  await viewsOpen(page);
  await page.click('#v-list [data-a="go"]');
  assert.deepEqual((await els(page)).filter((e) => !e.shown).map((e) => [e.model, e.id]), hidden.map((e) => [e.model, e.id]));
  assert.equal(await page.locator(`${fileRow('m2')} [data-a="remove"]`).count(), 1);
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="remove"]`);
  assert.equal(await page.locator('#fl-list [data-a="remove"]').count(), 0, 'the last file stays');
  assert.equal((await els(page)).length, 305);
  assert.deepEqual(errors(), []);
  await page.close();
});

/** The views block of a saved page. */
function viewsBlock(file) {
  const text = fs.readFileSync(file, 'utf8');
  const tag = '<script id="rte-views" type="application/json">';
  const at = text.indexOf(`${tag}{`) + tag.length;   // the block, not the page's own code
  return JSON.parse(text.slice(at, text.indexOf('</script>', at)));
}

test('Remove a file: Undo and Put back bring it back as it was; views keep it, Save file writes only the files in the scene', async () => {
  const east = glbWith((x) => { x.sharedCoordinates.origin[0] += 10; });
  const { page, errors } = await open(twoModelPage('two-models-putback.html', east, meta));
  const before = await els(page);
  const roofs = before.filter((e) => e.model === 'm1' && e.category === 'Roofs').sort((p, q) => q.box[1][2] - p.box[1][2] || q.box[0][0] - p.box[0][0]);
  // on the first file, with the second's eye off so a click can only hit it: a roof hidden by hand, a position marker on another
  if (await page.isHidden('#files')) await page.click('#tb-files');
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="eye"]`);
  await page.mouse.click(...await page.evaluate((p) => window.viewer.project(p), centre(roofs[0].box)));
  await page.click('#panel .pk-main[data-act="hide"]');
  await page.click('#tb-measure');
  await page.click('#m-mode [data-mode="point"]');
  await page.mouse.click(...await page.evaluate((p) => window.viewer.project(p), centre(roofs[1].box)));
  await page.click('#tb-measure');
  if (await page.isHidden('#files')) await page.click('#tb-files');   // Measure took its place
  // the second file's eye stays off: it comes back with the first
  const hidden = (await els(page)).filter((e) => !e.shown && e.model === 'm1').map((e) => e.key);
  assert.equal(hidden.length, 1);
  const marker = await page.evaluate(() => window.viewer.measures());
  assert.equal(marker.length, 1);
  await page.click('#tb-views');
  await viewsOpen(page);
  await page.fill('#v-name', 'Both');
  await page.press('#v-name', 'Enter');
  const asWas = async () => {
    const models = await page.evaluate(() => window.viewer.models());
    assert.deepEqual(models.map((m) => [m.key, m.name, m.first, m.count, m.hidden]), [['m1', 'Bridge', 0, 305, false], ['m2', 'Bridge, 10 m east', 305, 305, true]]);
    const now = await els(page);
    assert.deepEqual(now.map((e) => e.key), before.map((e) => e.key), 'the same elements, in the same order');
    for (const i of [0, 9, 304]) close(now[i].box[0], before[i].box[0], 1e-9, `element ${i} where it was`);
    assert.deepEqual(now.filter((e) => !e.shown && e.model === 'm1').map((e) => e.key), hidden, 'the element hidden on it');
    assert.deepEqual(await page.evaluate(() => window.viewer.measures()), marker, 'its position marker');
    assert.deepEqual(await page.evaluate(() => window.viewer.removed()), []);
    assert.equal(await page.locator('#fl-list li.out').count(), 0);
  };
  const takeOut = async () => {
    await filesOpen(page);
    await page.click(`${fileRow('m1')} [data-a="remove"]`);
    assert.deepEqual((await page.evaluate(() => window.viewer.models())).map((m) => [m.key, m.first]), [['m2', 0]]);
    assert.deepEqual(await page.evaluate(() => window.viewer.removed()), [{ key: 'm1', name: 'Bridge', at: 0 }]);
    assert.deepEqual(await page.evaluate(() => window.viewer.measures()), [], 'its marker went with it');
    assert.match(await page.textContent('#fl-note'), /^Took “Bridge” out of the scene\. Undo$/);
    assert.match(await page.textContent('#fl-list li[data-out="m1"]'), /Bridge.*taken out · 305 elements.*Put back/);
    const held = await page.evaluate(() => window.viewer.memory());
    assert.ok(held.heldGzip && held.held > 0 && held.held < glb.length / 2, 'its .glb is held gzipped');
  };

  await takeOut();
  await page.click('#fl-note button');
  await page.waitForFunction(() => window.viewer.models().length === 2);
  await asWas();
  await takeOut();
  await filesOpen(page);
  await page.click('#fl-list li[data-out="m1"] [data-a="putback"]');
  await page.waitForFunction(() => window.viewer.models().length === 2);
  await asWas();
  assert.equal(await page.textContent('#fl-note'), 'Put “Bridge” back.');

  // a file added while one is out gets a new entry: the one taken out keeps its own
  await filesOpen(page);
  await page.click(`${fileRow('m1')} [data-a="remove"]`);
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'west.glb'));
    window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, cancelable: true }));
  }, glbWith((x) => { x.sharedCoordinates.origin[0] -= 20; }).toString('base64'));
  await page.waitForFunction(() => window.viewer.models().length === 2);
  assert.deepEqual((await page.evaluate(() => window.viewer.models())).map((m) => m.key), ['m2', 'm3']);

  // saved with the first file out: the view and the start have only the files in the scene
  await viewsOpen(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#v-file')]);
  const saved = path.join(out, 'two-models-putback-saved.html');
  await dl.saveAs(saved);
  await page.waitForFunction(() => /^Saved at/.test(document.querySelector('#v-note').textContent));
  const block = viewsBlock(saved);
  const files = (s) => [...new Set([...s.hidden, ...s.off, ...(s.isolated ?? []), ...s.measures.flatMap((m) => m.anchors.map((a) => a.k)), s.selected]
    .filter(Boolean).map((k) => k.split('/')[0]))];
  assert.deepEqual(files(block.views[0].state), [], 'the view loses the first file\'s hidden element and marker');
  assert.deepEqual(block.views[0].state.files.hidden, ['m2']);
  // in this page the view still has them: put back, it hides the element again
  await filesOpen(page);
  await page.click('#fl-list li[data-out="m1"] [data-a="putback"]');
  await page.waitForFunction(() => window.viewer.models().length === 3);
  await viewsOpen(page);
  await page.click('#v-home');
  assert.ok((await els(page)).filter((e) => e.model !== 'm2').every((e) => e.shown), 'all shown but the file with its eye off');
  await viewsOpen(page);
  await page.click('#v-list [data-a="go"]');
  assert.deepEqual((await els(page)).filter((e) => !e.shown && e.model === 'm1').map((e) => e.key), hidden);
  assert.equal((await page.evaluate(() => window.viewer.measures())).length, 1);
  assert.deepEqual(errors(), []);
  await page.close();
});

// ---------- replacing a file with a newer version ----------
/** A glTF's element nodes in the order the viewer takes them (depth first). */
function elementNodes(json) {
  const list = [];
  const walk = (i) => {
    const n = json.nodes[i];
    if (n.extras?.id && n.extras?.category) list.push(n);
    (n.children ?? []).forEach(walk);
  };
  json.scenes[json.scene ?? 0].nodes.forEach(walk);
  return list;
}
const syntheticJson = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
const oldKeys = elementKeys('m1', elementNodes(syntheticJson).map((n) => n.extras));
const docName = syntheticJson.nodes[syntheticJson.scenes[0].nodes[0]].extras.document;

/**
 * A newer version of the synthetic model: the last 10 elements have new IDs (10 new, their
 * old ones gone), the 5 before them are deleted, the first is moved 1 m east.
 */
const newer = glbEdited((json) => {
  const list = elementNodes(json);
  list.slice(-10).forEach((n, k) => { n.extras.uniqueId = `newer-${k}`; });
  const drop = new Set(list.slice(-15, -10));
  for (const n of json.nodes) if (n.children) n.children = n.children.filter((c) => !drop.has(json.nodes[c]));
  list[0].translation = [1, 0, 0];
  json.nodes[json.scenes[0].nodes[0]].extras.exportedAt = '2026-12-10 09:00';
});

/** synthetic.html opening with `views` (the saved views block: start and views). */
function pageWithViews(name, views) {
  const html = fs.readFileSync(synthetic, 'utf8');
  const at = html.indexOf('<script id="model-glb"');
  const file = path.join(out, name);
  fs.writeFileSync(file, html.slice(0, at) + `<script id="rte-views" type="application/json">${JSON.stringify(views)}</script>` + html.slice(at));
  return file;
}

/** Replace on the file's row, picking `file`. */
async function replaceWith(page, key, file) {
  if (await page.isHidden('#files')) await page.click('#tb-files');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(`${fileRow(key)} [data-a="replace"]`)]);
  await chooser.setFiles(file);
}
const note = (page) => page.textContent('#fl-note');
const waitNote = (page, start) => page.waitForFunction((s) => document.querySelector('#fl-note').textContent.startsWith(s), start);

test('Replace a file with a newer version: kept, new and gone elements; what was set up carries over by key; Undo; Save file', async () => {
  const [moved, hiddenKept, selectedKept, measuredKept, unchanged] = [0, 5, 6, 7, 10].map((i) => oldKeys[i]);
  const hiddenGone = oldKeys[292], measuredGone = oldKeys[296];
  const measures = [
    { kind: 'point', anchors: [{ k: measuredKept, p: [1, 2, 3] }] },
    { kind: 'point', anchors: [{ k: measuredGone, p: [4, 5, 6] }] },
  ];
  const { page, errors } = await open(pageWithViews('replace.html', {
    version: 2, start: { hidden: [hiddenKept, hiddenGone], selected: selectedKept, measures },
    views: [{ name: 'Before', state: { hidden: [hiddenKept, hiddenGone], isolated: null, off: [] } }],
  }));
  const before = await els(page);
  const byKey = (list) => new Map(list.map((e) => [e.key, e]));
  const was = byKey(before);
  const hiddenNow = async () => (await els(page)).filter((e) => !e.shown).map((e) => e.key).sort();
  const selectedKey = async () => {
    const id = (await page.evaluate(() => window.viewer.state())).selected;
    return (await els(page)).find((e) => e.id === id)?.key ?? null;
  };
  assert.deepEqual(await hiddenNow(), [hiddenKept, hiddenGone].sort());
  assert.equal(await selectedKey(), selectedKept);
  const marks = await page.evaluate(() => window.viewer.measures());
  assert.equal(marks.length, 2);
  const v2 = path.join(out, 'Bridge v2.glb');
  fs.writeFileSync(v2, newer);
  await page.click('#tb-files');
  assert.equal(await page.locator(`${fileRow('m1')} [data-a="remove"]`).count(), 0, 'one file: no ×, but Replace');

  await replaceWith(page, 'm1', v2);
  await waitNote(page, 'Replaced');
  assert.equal(await note(page), `Replaced “${docName}” with “Bridge v2”: 290 kept, 10 new, 15 no longer there. Undo`);
  const models = await page.evaluate(() => window.viewer.models());
  assert.deepEqual(models.map((m) => [m.key, m.name, m.first, m.count, m.previous]), [['m1', 'Bridge v2', 0, 300, docName]]);
  const after = await els(page);
  const now = byKey(after);
  assert.equal(after.filter((e) => was.has(e.key)).length, 290);
  assert.deepEqual(after.filter((e) => !was.has(e.key)).map((e) => e.key), Array.from({ length: 10 }, (_, k) => `m1/newer-${k}`));
  // where they are: the moved one 1 m east, the rest where they were
  assert.ok(Math.abs(now.get(moved).box[0][0] - was.get(moved).box[0][0] - 1) < 1e-6, 'moved 1 m east');
  close(now.get(unchanged).box[0], was.get(unchanged).box[0], 1e-6, 'an unchanged element stays');
  close(now.get(unchanged).box[1], was.get(unchanged).box[1], 1e-6, 'an unchanged element stays');
  // hidden, selection and measurements carry over; the gone element's are dropped, its marker stays where it was
  assert.deepEqual(await hiddenNow(), [hiddenKept]);
  assert.equal(await selectedKey(), selectedKept);
  assert.deepEqual((await page.evaluate(() => window.viewer.measures())).map((m) => m.points), marks.map((m) => m.points));
  assert.match(await page.textContent('#doc-meta'), /exported 2026-12-10 09:00/);
  assert.equal(await page.textContent(`${fileRow('m1')} [data-a="back"]`), 'Back to the previous version');
  // the view: the element still there hides again, the gone one is skipped
  if (await page.isHidden('#views')) await page.click('#tb-views');
  await viewsOpen(page);
  await page.click('#v-home');
  assert.deepEqual(await hiddenNow(), []);
  await viewsOpen(page);
  await page.click('#v-list [data-a="go"]');
  assert.deepEqual(await hiddenNow(), [hiddenKept]);

  // Save file writes only the new version; the copy opens with it in the same place
  await viewsOpen(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#v-file')]);
  const saved = path.join(out, 'replace-saved.html');
  await dl.saveAs(saved);
  await page.waitForFunction(() => /^Saved at/.test(document.querySelector('#v-note').textContent));
  assert.equal(fs.readFileSync(saved, 'utf8').match(/data-key="m\d+">H4sI/g).length, 1, 'one model');
  const again = await open(saved);
  assert.deepEqual((await again.page.evaluate(() => window.viewer.models())).map((m) => [m.key, m.name, m.count]), [['m1', 'Bridge v2', 300]]);
  const reopened = byKey(await els(again.page));
  for (const k of [moved, unchanged]) close(reopened.get(k).box[0], now.get(k).box[0], 1e-6, `${k} in the same place`);
  assert.deepEqual((await els(again.page)).filter((e) => !e.shown).map((e) => e.key), [hiddenKept]);
  assert.deepEqual(again.errors(), []);
  await again.page.close();

  // Undo: the old version back, with what was done since (by key); the step is used up
  if (await page.isHidden('#files')) await page.click('#tb-files');
  await page.click('#fl-note button');
  await waitNote(page, 'Back to');
  assert.equal(await note(page), `Back to “${docName}”: 290 kept, 15 new, 10 no longer there.`);
  assert.deepEqual((await page.evaluate(() => window.viewer.models())).map((m) => [m.name, m.count, m.previous]), [[docName, 305, null]]);
  const back = await els(page);
  assert.deepEqual(back.map((e) => e.key), before.map((e) => e.key));
  for (const i of [0, 10, 304]) close(back[i].box[0], before[i].box[0], 1e-9, `element ${i} where it was`);
  assert.deepEqual(await hiddenNow(), [hiddenKept], 'the gone element was not hidden any more when this was undone');
  assert.equal(await page.locator(`${fileRow('m1')} [data-a="back"]`).count(), 0);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Replace: another model asks first; Back to the previous version; from a page with several models, the one of the same name', async () => {
  const east = glbWith((x) => { x.sharedCoordinates.origin[0] += 10; });
  const source = twoModelPage('replace-source.html', east, meta);
  const { page, errors } = await open(twoModelPage('replace-target.html', east, meta));
  const before = await els(page);
  // another model: all its elements have other IDs
  const other = path.join(out, 'Other model.glb');
  fs.writeFileSync(other, glbEdited((json) => elementNodes(json).forEach((n, k) => { n.extras.uniqueId = `other-${k}`; })));
  const asked = [];
  page.once('dialog', (d) => { asked.push(d.message()); d.dismiss(); });
  await replaceWith(page, 'm2', other);
  await waitNote(page, '“');
  assert.deepEqual(asked, ['Only 0 of the 305 elements of “Bridge, 10 m east” are in “Other model”: it may be another model. Replace anyway?']);
  assert.equal(await note(page), '“Bridge, 10 m east” was not replaced.');
  assert.deepEqual((await els(page)).map((e) => e.key), before.map((e) => e.key));
  page.once('dialog', (d) => d.accept());
  await replaceWith(page, 'm2', other);
  await waitNote(page, 'Replaced');
  assert.match(await note(page), /: 0 kept, 305 new, 305 no longer there\. Undo$/);
  // the entry keeps its place and survey placement: the other model lands where the first file is
  const models = await page.evaluate(() => window.viewer.models());
  assert.deepEqual(models.map((m) => [m.key, m.name, m.previous]), [['m1', 'Bridge', null], ['m2', 'Other model', 'Bridge, 10 m east']]);
  await filesOpen(page);
  await page.click(`${fileRow('m2')} [data-a="back"]`);
  await waitNote(page, 'Back to');
  assert.deepEqual((await els(page)).map((e) => e.key), before.map((e) => e.key));
  for (const i of [305, 400, 609]) close((await els(page))[i].box[0], before[i].box[0], 1e-9, `element ${i} where it was`);

  // a saved page with two models: the one called like the file replaced
  await replaceWith(page, 'm2', source);
  await waitNote(page, 'Replaced');
  assert.equal(await note(page), 'Replaced “Bridge, 10 m east” with “Bridge, 10 m east”: 305 kept, 0 new, 0 no longer there. Undo');
  for (const i of [305, 400, 609]) close((await els(page))[i].box[0], before[i].box[0], 1e-9, `element ${i} where it was`);
  await page.close();

  // none of that name: nothing replaced
  const single = await open(synthetic);
  await replaceWith(single.page, 'm1', source);
  await waitNote(single.page, 'replace-source.html');
  assert.equal(await note(single.page), `replace-source.html holds 2 models and none is called “${docName}”: nothing replaced. Add file brings them all in.`);
  assert.equal((await els(single.page)).length, 305);
  assert.deepEqual(single.errors(), []);
  await single.page.close();
  assert.deepEqual(errors(), []);
});

test('Own parameters and files: a newer Version keeps the values by key, the note counts those left out; a file with the same name renames the own one', async () => {
  const kept = oldKeys[3], gone = oldKeys[296];   // the newer version keeps the first and drops the 15 before its last 10 (renamed)
  const html = fs.readFileSync(pageWithViews('own-replace.html', { version: 2, start: {}, views: [] }), 'utf8');
  const params = { version: 1, defs: [{ name: 'Status', kind: 'list', list: ['Poured'] }],
    values: { [kept]: { Status: 'Poured' }, [gone]: { Status: 'Poured' } } };
  const file = path.join(out, 'own-replace.html');
  const at = html.indexOf('<script id="model-glb"');
  fs.writeFileSync(file, html.slice(0, at) + `<script id="pb-params" type="application/json">${JSON.stringify(params)}</script>` + html.slice(at));
  const { page, errors } = await open(file);
  const ownBy = async (key) => (await els(page)).find((e) => e.key === key)?.own ?? null;
  assert.deepEqual(await ownBy(kept), { Status: 'Poured' });
  assert.deepEqual(await ownBy(gone), { Status: 'Poured' });

  const v2 = path.join(out, 'Bridge v2.glb');
  fs.writeFileSync(v2, newer);
  await replaceWith(page, 'm1', v2);
  await waitNote(page, 'Replaced');
  assert.equal(await note(page), `Replaced “${docName}” with “Bridge v2”: 290 kept, 10 new, 15 no longer there (1 of them with own parameter values, which Save file leaves out). Undo`);
  assert.deepEqual(await ownBy(kept), { Status: 'Poured' }, 'kept by key');
  assert.equal(await ownBy(gone), null);
  // back to the previous version: its values are there again
  await page.click('#fl-note button.link');
  await waitNote(page, 'Back to');
  assert.deepEqual(await ownBy(gone), { Status: 'Poured' });

  // a file that has a parameter "Status": the own one becomes "Status (own)"
  const withStatus = path.join(out, 'With status.glb');
  fs.writeFileSync(withStatus, glbEdited((json) => { elementNodes(json)[0].extras.params = { ...elementNodes(json)[0].extras.params, Status: 'Approved' }; }));
  await page.setInputFiles('#fl-input', [withStatus]);
  await waitNote(page, 'Added');
  assert.match(await note(page), /A file has a parameter “Status”: your own one is now “Status \(own\)”\./);
  assert.deepEqual((await page.evaluate(() => window.viewer.ownDefs())).map((d) => d.name), ['Status (own)']);
  assert.deepEqual(await ownBy(kept), { 'Status (own)': 'Poured' });
  assert.deepEqual(errors(), []);
  await page.close();
});
