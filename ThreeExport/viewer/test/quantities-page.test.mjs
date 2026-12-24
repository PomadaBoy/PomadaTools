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

test('months and days in a file\'s own parameter are dates, as the filter takes them: never added up, coloured in time; a number with a file\'s exact one beside it is one', async () => {
  const pour = (id, text, day, x) => ({ id, name: `W${id}`, category: 'Walls', solid: box(x, 0, 0, x + 1, 1, 1), params: { Pour: text, Day: day, Load: '12.2026' }, numbers: { Load: 12.2026 }, more: { volume_m3: 1 } });
  const { page, errors } = await open(glb([pour(1, '03.2027', '05.01.2027', 0), pour(2, '12.2026', '10.12.2026', 2), pour(3, '01.2027', '20.01.2026', 4)], 'Dates'));
  await page.click('#tb-qto');
  for (const name of ['Pour', 'Load']) { await page.fill('#q-col-add', name); await page.press('#q-col-add', 'Enter'); }
  const t = await table(page), at = (n) => t.head.findIndex((h) => h.startsWith(n));
  assert.deepEqual([t.rows.at(-1).cells[at('Pour')], Number(t.rows.at(-1).cells[at('Load')].toFixed(4))], ['varies', 36.6078]);
  // from the details, Add to Quantities: a grouping, not a sum
  await page.evaluate(() => { document.querySelector('#q-close').click(); });
  const [x, y] = await page.evaluate(() => window.viewer.screenPoint(2));
  await page.mouse.click(x, y);
  await page.click('#panel details:has(tr[data-f="Day"]) summary');
  await page.hover('#panel tr[data-f="Day"]');
  await page.click('#panel tr[data-f="Day"] [data-a="qto"]');
  assert.ok((await table(page)).spec.groupBy.includes('Day'));
  // the legend: in time
  await page.click('#tb-colour');
  await page.fill('#c-field', 'Day');
  await page.press('#c-field', 'Enter');
  const legend = () => page.evaluate(() => window.viewer.state().colour.entries.map((e) => e.label));
  assert.deepEqual(await legend(), ['2026-01-20', '2026-12-10', '2027-01-05']);
  await page.click('#c-kind [data-kind="values"]');
  assert.deepEqual(await legend(), ['20.01.2026', '10.12.2026', '05.01.2027']);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Volume (m³) has three decimals at most: a volume cut to 3.5999999999999996 is 3.6 on the page, in Excel and in CSV; 8.525412 is 8.525, and the files keep it; one of 0.0000004 adds up', async () => {
  const pier = (id, name, volume_m3) => ({ id, name, category: name, solid: box(id * 3, 0, 0, id * 3 + 1, 1, 1), more: { volume_m3 } });
  /** The column as the page, the CSV and an Excel cell have it; the total last. */
  const column = async (...volumes) => {
    const { page, errors } = await open(glb(volumes.map((v, i) => pier(i + 1, `Pier ${i + 1}`, v)), 'Piers'));
    await page.click('#tb-qto');
    assert.equal(await page.textContent('#q-table thead th:nth-last-child(2)'), 'Volume (m³)');
    const shown = await page.$$eval('#q-table tbody tr, #q-table tfoot tr', (rows) => rows.map((r) => r.cells[r.cells.length - 2].textContent));
    const [csv] = await Promise.all([page.waitForEvent('download'), page.click('#q-csv')]);
    const lines = fs.readFileSync(await csv.path(), 'utf8').trim().split('\r\n').slice(1).map((l) => l.split(',').at(-1));
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#q-xlsx')]);
    const cells = (await readXlsx(new Uint8Array(fs.readFileSync(await file.path())))).slice(-shown.length).map((r) => { const c = r.at(-1); return c && typeof c === 'object' ? c.v : c; });
    assert.deepEqual(errors(), []);
    await page.close();
    return { shown, lines, cells: cells.map(Number) };
  };
  assert.deepEqual(await column(3.5999999999999996, 12), { shown: ['3.6', '12.0', '15.6'], lines: ['3.6', '12.0', '15.6'], cells: [3.6, 12, 15.6] });
  assert.deepEqual(await column(8.525412, 1.2), { shown: ['8.525', '1.200', '9.725'], lines: ['8.525412', '1.200', '9.725412'], cells: [8.525412, 1.2, 9.725412] });
  assert.deepEqual((await column(0.0000004, 12)).shown, ['0.000', '12.000', '12.000']);
});
