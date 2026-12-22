// Areas on walls with windows and elements against them (test/rooms-sample.mjs) in the page:
// openings smaller than a type's limit not deducted. Opens dist/pb-viewer in headless Chromium.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { roomsGlb } from './rooms-sample.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', '..', 'tests', 'out');
const app = path.join(here, '..', 'dist', 'pb-viewer', 'index.html');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

let browser;
before(async () => { browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

/** A page with the rooms in it (or a saved page: file); at(x, y, z): where a point is on the screen, clicked by click. */
async function open({ file = app, glb = roomsGlb(), name = 'Rooms.glb' } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', acceptDownloads: true });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(file).href);
  if (file === app) await page.setInputFiles('#start-input', { name, mimeType: 'model/gltf-binary', buffer: Buffer.from(glb) });
  await page.waitForFunction(() => window.viewer.elements().length > 0, null, { timeout: 30000 });
  await page.waitForSelector('#status', { state: 'hidden' });
  const click = async (...p) => {
    const [x, y] = await page.evaluate((q) => window.viewer.project(q), p);
    await page.waitForTimeout(420);   // two within 400 ms at one place count as one
    await page.mouse.move(x, y);
    await page.mouse.click(x, y);
  };
  return { page, click, errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)) };
}
const areas = (page) => page.evaluate(() => window.viewer.areas());
const note = (page) => page.textContent('#a-note');
const round = (x) => +x.toFixed(2);
const numbers = async (page) => (await areas(page)).map((a) => [a.id, round(a.net), round(a.openings), round(a.kept)]);
/** A type's limit typed. */
async function limit(page, id, text) {
  await page.fill(`#a-types li[data-id="${id}"] .a-min`, text);
  await page.press(`#a-types li[data-id="${id}"] .a-min`, 'Enter');
}

// the long wall: 36 m² gross, windows of 1.2 and 3 m², and the pipe's place is on it
test('openings under a type’s limit are not deducted: typed in the card, for its Areas at once; Undo, other types, Quantities, a cut window, Save file', async () => {
  const { page, click, errors } = await open();
  await page.click('#tb-areas');
  await click(0.5, 0.5, 0);
  assert.match(await note(page), /^Marked A1, Formwork: 31\.80 m², openings of 4\.20 m² deducted\. Undo$/);
  assert.deepEqual(await numbers(page), [['A1', 31.8, 4.2, 0]]);
  assert.equal(await page.inputValue('#a-types li[data-id="t1"] .a-min'), '');
  assert.equal(await page.locator('#a-types .a-min').count(), 1, 'only for the type picked while no other has one');
  // a comma is a decimal point too
  await limit(page, 't1', '2,5');
  assert.deepEqual(await numbers(page), [['A1', 33, 3, 1.2]]);
  assert.match(await note(page), /^Formwork: openings under 2\.5 m² not deducted\. Undo$/);
  assert.match(await page.textContent('#a-types li[data-id="t1"] .a-sum'), /^1 · 33\.00 m²$/);
  // no size: said, and as it was
  await limit(page, 't1', 'small');
  assert.match(await note(page), /^Type a size such as 2\.5/);
  assert.equal(await page.inputValue('#a-types li[data-id="t1"] .a-min'), '2.5');
  // the same face as Paint: every opening deducted
  await page.check('#a-types li[data-id="t2"] .a-use');
  assert.equal(await page.locator('#a-types .a-min').count(), 2);
  await click(0.5, 0.5, 0);
  assert.deepEqual(await numbers(page), [['A1', 33, 3, 1.2], ['A2', 31.8, 4.2, 0]]);
  // the label by the pointer says both
  await page.check('#a-types li[data-id="t1"] .a-use');
  await click(0.5, 0.5, 0);
  await click(0.5, 0.5, 0);
  assert.match(await note(page), /^Marked A3, Formwork: 33\.00 m², openings of 3\.00 m² deducted, 1\.20 m² of openings under 2\.5 m² not deducted\. Undo$/);
  await page.waitForFunction(() => document.querySelector('#area-tip')?.textContent === '33.00 m²\nopenings of 3.00 m² deducted, 1.20 m² of openings under 2.5 m² not deducted\nFormwork: click to take it off');
  // Quantities: a column for what was not deducted
  await page.click('#a-qto');
  await page.waitForFunction(() => window.viewer.qto().rows.length > 0);
  const q = await page.evaluate(() => window.viewer.qto());
  assert.deepEqual(q.head, ['Type', 'Count', 'Net area (m²)', 'Openings (m²)', 'Openings not deducted (m²)', 'Gross area (m²)']);
  assert.deepEqual(q.rows.find((r) => r.cells[0] === 'Formwork').cells.slice(2).map(round), [33, 3, 1.2, 36]);
  await page.click('#q-close');
  // in the details: gross less openings is net
  await page.keyboard.press('Escape');
  await page.click('#a-types li[data-id="t2"] [data-aa="remove"]');
  await click(0.5, 0.5, 0);
  const rows = Object.fromEntries(await page.$$eval('#panel table.key tr', (l) => l.map((r) => [r.querySelector('th')?.textContent.trim(), r.querySelector('td')?.textContent.trim()])));
  assert.deepEqual(['Net area', 'Openings', 'Openings not deducted', 'Gross area'].map((k) => rows[k]?.match(/^[\d.]+ m²/)?.[0]), ['33.00 m²', '3.00 m²', '1.20 m²', '36.00 m²']);
  assert.equal(await page.textContent('#panel h2'), 'Formwork · 33.00 m²');
  // cut through the middle of the big window: its halves are deducted still, the total stays
  await page.click('#panel [data-area-act="cut"]');
  await click(9, 0, 0);
  await click(9, 3, 0);
  await page.keyboard.press('Enter');
  assert.equal(await page.textContent('#z-sketch-n'), '2 pieces: 25.50 m² and 7.50 m². Each becomes an area of its own.');
  await page.click('#z-form [data-za="finish"]');
  assert.deepEqual((await numbers(page)).map((x) => x.slice(1)), [[25.5, 1.5, 1.2], [7.5, 1.5, 0]]);
  // Save file keeps it
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#tb-save')]);
  const saved = path.join(out, 'areas-rooms-saved.html');
  await dl.saveAs(saved);
  // back to every opening deducted, and Undo
  await limit(page, 't1', '');
  assert.deepEqual((await numbers(page)).map((x) => x.slice(1)), [[24.3, 2.7, 0], [7.5, 1.5, 0]]);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  assert.deepEqual((await numbers(page)).map((x) => x.slice(1)), [[25.5, 1.5, 1.2], [7.5, 1.5, 0]]);
  assert.deepEqual(errors(), []);
  await page.close();

  const again = await open({ file: saved });
  assert.deepEqual((await numbers(again.page)).map((x) => x.slice(1)), [[25.5, 1.5, 1.2], [7.5, 1.5, 0]]);
  assert.deepEqual(again.errors(), []);
  await again.page.close();
});
