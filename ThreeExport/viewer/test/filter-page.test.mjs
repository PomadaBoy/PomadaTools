// The filter in the page where names and ticks change under it: a View taken, Zones renamed and
// cleared, a File replaced, own parameters written on what matches; dates that can't be read.
// Opens dist/pb-viewer in headless Chromium. The matching itself: logic.test.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch } from './browser.mjs';
import { box, roomsGlb } from './rooms-sample.mjs';

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'pb-viewer', 'index.html');
const glb = (elements, name) => ({ name: `${name}.glb`, mimeType: 'model/gltf-binary', buffer: Buffer.from(roomsGlb({ elements, name })) });
const wall = (id, name, x, params = {}) => ({ id, name, category: 'Walls', solid: box(x, 0, 0, x + 1, 3, 0.25), params });
const A = [
  wall(1, 'North', 0, { Mark: '12', Pour: '10.12.2026', MATERIAL: 'C30/37' }), wall(2, 'South', 2, { Mark: '12A', Pour: '20.01.2027' }),
  { id: 3, name: 'Slab', category: 'Floors', solid: box(0, 3, 0, 3, 3.3, 4), params: { Mark: '300x600' } }, { id: 4, name: 'Pier', category: 'Structural Columns', solid: box(6, 0, 0, 7, 8, 1) },
];

let browser;
before(async () => { browser = await launch(); });
after(async () => { await browser?.close(); });

async function open(...files) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.setDefaultTimeout(10000);
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(app).href);
  await page.setInputFiles('#start-input', files);
  await page.waitForFunction((n) => window.viewer.models().length === n, files.length, { timeout: 30000 });
  await page.waitForSelector('#status', { state: 'hidden' });
  return { page, errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)) };
}
const card = async (page, name) => { if (await page.isHidden(`#${name}`)) await page.click(`#tb-${name}`); };
const count = (page) => page.textContent('#f-count');
async function facet(page, key) {
  await card(page, 'filter');
  const det = page.locator(`#f-facets details[data-facet="${key}"]`);
  if (await det.getAttribute('open') === null) await det.locator('summary').click();
  return det;
}
const tick = async (page, key, value, on = false) => (await facet(page, key)).locator(`input[value="${value}"]`).setChecked(on);
/** One rule, in place of any there is. */
async function rule(page, name, op, value) {
  await card(page, 'filter');
  while (await page.locator('#f-rules .r-del').count()) await page.locator('#f-rules .r-del').first().click();
  await page.click('#f-add');
  await page.fill('.r-name', name);
  await page.selectOption('.r-op', op);
  await page.fill('.r-val', value);
  // the page's own clock: it filters 120 ms after the last key, however busy the computer is
  await page.evaluate(() => new Promise((done) => { setTimeout(done, 180); }));
  return count(page);
}
async function heights(page, from, to) {
  await card(page, 'zones');
  await page.click('#z-heights');
  await page.fill('#z-from', String(from));
  await page.fill('#z-to', String(to));
  await page.locator('#z-to').press('Enter');
  await page.waitForFunction(() => window.viewer.zones().zones.length);
}

test('the lists\' ticks work after a view and Whole model as before, and say what is off', async () => {
  const { page, errors } = await open(glb(A, 'Bridge'));
  await tick(page, 'category', 'Floors');
  await card(page, 'views');
  await page.fill('#v-name', 'No floors');
  await page.press('#v-name', 'Enter');
  await page.click('#v-home');
  await tick(page, 'category', 'Structural Columns');
  assert.equal(await count(page), '3 of 4 elements', 'after Whole model');
  await card(page, 'views');
  await page.click('#v-list [data-a="go"]');
  const cat = await facet(page, 'category');
  assert.deepEqual([await count(page), await cat.locator('input:not(:checked)').evaluateAll((l) => l.map((x) => x.value)), await cat.locator('.off').textContent()], ['3 of 4 elements', ['Floors'], '1 off']);
  await tick(page, 'category', 'Walls');
  assert.equal(await count(page), '1 of 4 elements');
  await cat.locator('[data-none]').click();
  assert.equal(await count(page), '0 of 4 elements');
  await cat.locator('[data-all]').click();
  assert.equal(await count(page), '4 elements');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('zones: one renamed stays unticked, Undo too, and in a saved view; with the last one gone, what was unticked counts for nothing', async () => {
  const { page, errors } = await open(glb(A, 'Bridge'));
  await heights(page, 0, 4);
  const name = (await page.evaluate(() => window.viewer.zones())).zones[0].name;
  await tick(page, 'zone', name);
  const without = await count(page);
  assert.match(without, /^\d+ of \d+/);
  await card(page, 'views');
  await page.fill('#v-name', 'Upper');
  await page.press('#v-name', 'Enter');
  await card(page, 'zones');
  await page.fill('#z-list .z-name', 'Pour 7');
  await page.press('#z-list .z-name', 'Enter');
  const off = async () => (await facet(page, 'zone')).locator('input:not(:checked)').evaluateAll((l) => l.map((x) => x.value));
  assert.deepEqual([await count(page), await off()], [without, ['Pour 7']]);
  await card(page, 'views');
  await page.click('#v-home');
  await page.click('#v-list [data-a="go"]');
  assert.deepEqual([await count(page), await off()], [without, ['Pour 7']], 'the view knows its new name');
  // all of them off but the rest, then no zones at all: everything is there
  await tick(page, 'zone', 'Pour 7', true);
  await tick(page, 'zone', '(none)');
  await card(page, 'zones');
  await page.click('#z-list li [data-za="remove"]');
  await page.waitForFunction(() => !window.viewer.zones().zones.length);
  assert.equal(await count(page), '4 elements');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('two files: one unticked and replaced under another name stays unticked in a saved view; left alone, it is there', async () => {
  const { page, errors } = await open(glb(A, 'Bridge'), glb([{ id: 9, name: 'Rail', category: 'Railings', solid: box(0, 5, 0, 5, 5.1, 0.1) }], 'Rails'));
  await tick(page, 'file', 'Rails');
  await card(page, 'views');
  await page.fill('#v-name', 'No rails');
  await page.press('#v-name', 'Enter');
  await page.click('#v-home');
  await card(page, 'files');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#fl-list li[data-key="m2"] [data-a="replace"]')]);
  await chooser.setFiles([glb([{ id: 9, name: 'Rail', category: 'Railings', solid: box(0, 5, 0, 5, 5.2, 0.1) }], 'Rails v2')]);
  await page.waitForFunction(() => window.viewer.models().some((m) => m.name === 'Rails v2'));
  await card(page, 'views');
  await page.click('#v-list [data-a="go"]');
  assert.equal(await count(page), '4 of 5 elements');
  // the other file taken out: nobody could tick it again
  await card(page, 'files');
  await page.click('#fl-list li[data-key="m1"] [data-a="remove"]');
  await page.waitForFunction(() => window.viewer.models().length === 1);
  assert.equal(await count(page), '1 elements');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('rules: a mark is not a number that starts like it; a date that can\'t be read is said; names that differ in capitals', async () => {
  const { page, errors } = await open(glb(A, 'Bridge'));
  assert.equal(await rule(page, 'Mark', 'eq', '12'), '1 of 4 elements');
  assert.equal(await rule(page, 'Mark', 'eq', '300'), '0 of 4 elements');
  assert.equal(await rule(page, 'Pour', 'gt', '10/12/2025'), '0 of 4 elements');
  assert.equal(await page.isVisible('.r-unread'), true);
  assert.equal(await rule(page, 'Pour', 'gt', '2026'), '1 of 4 elements');
  assert.equal(await page.isVisible('.r-unread'), false);
  assert.equal(await rule(page, 'Mark', 'gt', '10'), '3 of 4 elements');
  assert.equal(await page.isVisible('.r-unread'), false);
  assert.equal(await rule(page, 'Mark', 'gt', '10/12'), '0 of 4 elements', 'no number: not read as 10');
  assert.equal(await page.textContent('.r-unread'), 'Not a number. Write one, as 1500 or 2.5 m.');
  // MATERIAL is the model's own; Material the built-in list
  assert.equal(await rule(page, 'MATERIAL', 'eq', 'C30/37'), '1 of 4 elements');
  assert.equal(await rule(page, 'Material', 'eq', 'Concrete'), '4 of 4 elements');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('equals finds the number as it is shown, and at once the ones of other decimals when Settings change', async () => {
  // two walls of 8 m² outside, one of 2 × (1.002 × 3 + 1.002 × 0.25 + 3 × 0.25) = 8.013 m²
  const { page, errors } = await open(glb([...A.slice(0, 2), { ...wall(5, 'Long', 4), solid: box(4, 0, 0, 5.002, 3, 0.25) }], 'Walls'));
  assert.equal(await rule(page, 'Surface (m²)', 'eq', '8.01'), '1 of 3 elements');
  assert.equal(await rule(page, 'Surface (m²)', 'eq', '8.01 m²'), '1 of 3 elements');
  assert.equal(await rule(page, 'Surface (m²)', 'ne', '8.01'), '2 of 3 elements');
  assert.equal(await rule(page, 'Surface (m²)', 'eq', '8'), '2 of 3 elements');
  await page.click('#settings-toggle');
  await page.selectOption('#set-units [data-kind="area"][data-what="decimals"]', '1');
  assert.equal(await count(page), '3 of 3 elements');
  await page.click('#set-reset');
  assert.equal(await count(page), '2 of 3 elements');
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Set value, a value not in the list yet: Add it sets it on what matches when it is clicked', async () => {
  const { page, errors } = await open(glb(A, 'Bridge'));
  await card(page, 'filter');
  await page.locator('#f-list button').first().click();
  await page.click('#panel .own [data-own-act="add"]');
  await page.fill('#panel .own-add [name="name"]', 'Status');
  await page.selectOption('#panel .own-add [name="kind"]', 'list');
  await page.fill('#panel .own-add [name="list"]', 'Planned');
  await page.click('#panel .own-add [type="submit"]');
  await card(page, 'filter');
  await page.click('#f-set');
  await page.evaluate(() => { const f = document.querySelector('#fs-in'); if (f.tagName === 'SELECT') { f.append(new Option('Poured', 'Poured')); } f.value = 'Poured'; });
  await page.click('#fs-go');
  assert.match(await page.textContent('#fs-note'), /“Poured” is not in the list of Status/);
  await tick(page, 'category', 'Walls');
  await tick(page, 'category', 'Floors');
  assert.equal(await count(page), '1 of 4 elements');
  await page.locator('#fs-note button', { hasText: 'Add it' }).click();
  const own = await page.evaluate(() => window.viewer.elements().filter((e) => e.own?.Status).map((e) => e.type));
  assert.deepEqual(own, ['Pier']);
  assert.deepEqual(errors(), []);
  await page.close();
});
