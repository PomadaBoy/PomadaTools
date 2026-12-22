// Quantities in the page with several files: the volume that has them all, how many have no
// value, what the Excel file says of it; dates, averages, an element cut by a zone. Opens
// dist/pb-viewer in headless Chromium. The table itself: qto.test.mjs, viewer.test.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { readXlsx } from '../src/ownimport.js';
import { box, roomsGlb } from './rooms-sample.mjs';

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'pb-viewer', 'index.html');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const glb = (elements, name) => ({ name: `${name}.glb`, mimeType: 'model/gltf-binary', buffer: Buffer.from(roomsGlb({ elements, name })) });
const revit = (id, name, category, solid, v) => ({ id, name, category, solid, params: { Volume: `${v.toFixed(2)} m³` }, numbers: { Volume: v }, more: { volume_m3: v } });
const A = [revit(1, 'Wall', 'Walls', box(0, 0, 0, 4, 3, 0.25), 3), revit(2, 'Slab', 'Floors', box(0, 3, 0, 4, 3.5, 4), 8)];
const B = [{ id: 3, name: 'Pier', category: 'IfcColumn', solid: box(10, 0, 0, 11, 5, 1), more: { volume_m3: 5 } }];

let browser;
before(async () => { browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

async function open(...files) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', acceptDownloads: true });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(app).href);
  await add(page, '#start-input', files);
  return { page, errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)) };
}
async function add(page, input, files) {
  const n = await page.evaluate(() => window.viewer.models().length) + files.length;
  await page.setInputFiles(input, files);
  await page.waitForFunction((k) => window.viewer.models().length === k, n, { timeout: 30000 });
  await page.waitForSelector('#status', { state: 'hidden' });
}
const table = (page) => page.evaluate(() => window.viewer.qto());
const total = async (page) => (await table(page)).rows.at(-1).cells;
/** The lines above the table in its Excel file: { label: text }, and its header row. */
async function excel(page) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#q-xlsx')]);
  const rows = (await readXlsx(new Uint8Array(fs.readFileSync(await file.path())))).map((r) => Array.from(r, (c) => String((c && typeof c === 'object' ? c.v ?? c.text : c) ?? '')));
  const head = rows.findIndex((r) => r.includes('Count'));
  return { meta: Object.fromEntries(rows.slice(1, head).filter((r) => r[0]).map((r) => [r[0], r[1]])), head: rows[head] };
}

test('an IFC beside a Revit export: the volume to start with has both; the file\'s own Volume says how many have none, and so does Excel', async () => {
  const { page, errors } = await open(glb(A, 'Bridge'));
  await page.click('#tb-qto');
  assert.deepEqual([(await table(page)).spec.columns.map((c) => c.name), (await total(page)).at(-1)], [['Count', 'Volume'], 11]);
  await page.click('#tb-files');
  await add(page, '#fl-input', [glb(B, 'Piers')]);
  await page.waitForFunction(() => window.viewer.qto().rows.at(-1).n === 3);
  assert.deepEqual([(await table(page)).spec.columns.map((c) => c.name), (await total(page)).at(-1)], [['Count', 'Volume (m³)'], 16], 'every element has that one');
  let x = await excel(page);
  assert.deepEqual([x.meta.Models, x.meta.Elements, 'Not in a total' in x.meta], ['Bridge, Piers', 'All 3 elements', false]);
  // the parameter Volume chosen: the pier has none
  await page.fill('#q-col-add', 'Volume');
  await page.press('#q-col-add', 'Enter');
  assert.equal((await total(page)).at(-1), 11);
  assert.equal(await page.textContent('#q-cols .q-without'), '1 without');
  x = await excel(page);
  assert.equal(x.meta['Not in a total'], 'Volume: 1 of 3 have none');
  // an average says that it is one
  await page.selectOption('#q-cols select >> nth=1', 'avg');
  assert.equal((await table(page)).head.at(-1), 'Volume (m³), average');
  assert.equal((await excel(page)).head.at(-1), 'Volume (m³), average');
  // changed by hand: the columns stay as they are when a file goes
  await page.click('#fl-list li[data-key="m2"] [data-a="remove"]');
  await page.waitForFunction(() => window.viewer.qto().rows.at(-1).n === 2);
  assert.deepEqual((await table(page)).spec.columns.map((c) => c.name), ['Count', 'Volume (m³)', 'Volume']);
  assert.deepEqual(errors(), []);
  await page.close();
});
