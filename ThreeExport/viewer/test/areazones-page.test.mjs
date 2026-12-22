// Areas split at the Zones in the page (zonecut.js, areascene.js; words in CONTEXT.md): the switch in
// the card and in the details, a piece for each Zone in Quantities, own values, hidden with its Part,
// taken off and put back, shapes across Zones, the Zones changed, Save file. The model:
// test/rooms-sample.mjs, its long wall's front 12 x 3 m, windows of 1.2 and 3 m². Opens dist/pb-viewer in headless Chromium.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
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

/** A page with the rooms in it (or a saved page: file) and a Zone for each of heights ([[from, to], ...], m). */
async function open({ file = app, heights = [] } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', acceptDownloads: true });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(file).href);
  if (file === app) await page.setInputFiles('#start-input', { name: 'Rooms.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(roomsGlb()) });
  await page.waitForFunction(() => window.viewer.elements().length > 0, null, { timeout: 30000 });
  await page.waitForSelector('#status', { state: 'hidden' });
  const hover = async (...p) => { const [x, y] = await page.evaluate((q) => window.viewer.project(q), p); await page.mouse.move(x, y); return [x, y]; };
  const click = async (...p) => { await page.waitForTimeout(420); await page.mouse.click(...await hover(...p)); };   // two within 400 ms at one place count as one
  const zone = async (from, to) => {
    if (await page.isHidden('#zones')) await page.click('#tb-zones');
    await page.click('#z-heights');
    await page.fill('#z-from', String(from));
    await page.fill('#z-to', String(to));
    await page.click('#z-form [type="submit"]');
    await page.evaluate(() => window.viewer.recut());
  };
  for (const h of heights) await zone(...h);
  return { page, hover, click, zone, errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)) };
}
const areas = (page) => page.evaluate(() => window.viewer.areas());
const note = (page) => page.textContent('#a-note');
const round = (x) => +x.toFixed(2);
/** [the Area, its Zone, net] of each piece. */
const pieces = async (page) => (await areas(page)).map((a) => [a.id, a.zone, round(a.net)]);
const LOW = 16.4, MID = 6.4, HIGH = 9;   // the wall's front up to 1.5 m, from there to 2.2, above

test('Split at zones on: one click marks the face, a piece in each zone; Quantities by zone; own values; hidden with its part; taken off and put back', async () => {
  const { page, hover, click, zone, errors } = await open();
  await page.click('#tb-areas');
  assert.ok(await page.isHidden('#a-split-row'), 'nothing to split at yet');
  await zone(0, 1.5);
  await zone(1.5, 2.2);
  await page.click('#tb-areas');
  assert.equal(await page.isChecked('#a-split'), false);
  await page.click('#a-split');
  assert.equal(await page.getAttribute('#a-mark', 'aria-pressed'), 'true', 'and clicks mark');
  await hover(0.5, 0.5, 0);
  await page.waitForFunction(() => /Zone 1/.test(document.querySelector('#area-tip')?.textContent ?? ''));
  assert.match(await page.textContent('#area-tip'), /^31\.80 m²\nZone 1 16\.40 m²\nZone 2 6\.40 m²\n\(no zone\) 9\.00 m²\n/);
  await click(0.5, 0.5, 0);
  assert.equal(await note(page), 'Marked A1, Formwork: 31.80 m², openings of 4.20 m² deducted, by zone: Zone 1 16.40 m², Zone 2 6.40 m², (no zone) 9.00 m². Undo');
  assert.deepEqual(await pieces(page), [['A1', 'Zone 1', LOW], ['A1', 'Zone 2', MID], ['A1', null, HIGH]]);
  assert.ok((await areas(page)).every((a) => a.split && a.outline.length === 1 && /~/.test(a.on)));
  assert.match(await page.textContent('#a-types li[data-id="t1"] .a-sum'), /^1 · 31\.80 m²$/);
  // by zone in Quantities
  await page.click('#a-qto');
  await page.waitForFunction(() => window.viewer.qto().rows.length > 0);
  await page.click('#q-close');
  await page.keyboard.press('Escape');
  await click(0.5, 0.5, 0);
  assert.equal(await page.textContent('#panel h2'), 'Formwork · 16.40 m² · Zone 1');
  assert.equal(await page.textContent('#panel .a-of'), 'One of the 3 pieces of A1, split at the zones: 31.80 m² in all.');
  assert.ok(await page.isChecked('#a-split-these'));
  // a value of its own for that piece; whole again the Area has none, one set then is all its pieces'
  await page.click('#panel .own [data-own-act="add"]');
  await page.fill('#panel .own-add [name="name"]', 'Pour');
  await page.click('#panel .own-add [type="submit"]');
  const pour = '#panel .own tr[data-name="Pour"] .own-in';
  await page.fill(pour, 'first');
  await page.press(pour, 'Enter');
  assert.deepEqual((await areas(page)).map((a) => a.own.Pour ?? ''), ['first', '', '']);
  await page.click('#a-split-these');
  assert.equal(await note(page), 'A1 is whole again. Undo');
  assert.deepEqual([await pieces(page), (await areas(page))[0].selected, await page.textContent('#panel h2')], [[['A1', null, 31.8]], true, 'Formwork · 31.80 m²']);
  await page.fill(pour, 'all');
  await page.press(pour, 'Enter');
  await page.click('#a-split-these');
  assert.match(await note(page), /^A1 split at the zones, by zone: Zone 1 16\.40 m²/);
  assert.deepEqual((await areas(page)).map((a) => [a.own.Pour, a.selected]), [['first', true], ['all', true], ['all', true]]);
  await page.evaluate(() => document.activeElement?.blur());
  // one of them: what it takes is said
  await page.keyboard.press('Escape');
  await click(0.5, 2.6, 0);
  assert.equal(await page.getAttribute(pour, 'placeholder'), 'all · from all of A1');
  // its part hidden, it is too
  await page.click('#panel [data-area-act="host"]');
  await page.keyboard.press('h');
  await page.keyboard.press('h');
  assert.deepEqual((await areas(page)).map((a) => a.look), ['shown', 'shown', 'hidden']);
  await page.keyboard.press('Control+z');
  // only the piece selected goes; a click puts it back; another takes it off
  await page.keyboard.press('Escape');
  await click(0.5, 0.5, 0);
  await page.keyboard.press('Delete');
  assert.equal(await note(page), 'Removed A1 in Zone 1, Formwork. Undo');
  assert.deepEqual(await pieces(page), [['A1', 'Zone 2', MID], ['A1', null, HIGH]]);
  await page.click('#a-mark');
  await hover(0.5, 0.5, 0);
  await page.waitForFunction(() => /^16\.40 m²\n[^]*Formwork, Zone 1: click to put it back$/.test(document.querySelector('#area-tip')?.textContent ?? ''));
  await click(0.5, 0.5, 0);
  assert.match(await note(page), /^Marked A1 in Zone 1 again, Formwork/);
  assert.equal((await areas(page))[0].own.Pour, 'first', 'with its value');
  await click(0.5, 0.5, 0);
  assert.match(await note(page), /^Removed A1 in Zone 1/);
  await page.keyboard.press('Control+z');
  assert.equal((await pieces(page)).length, 3);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('the zones changed: the pieces follow; Quantities group them by zone; Undo; Save file', async () => {
  const { page, click, zone, errors } = await open({ heights: [[0, 1.5]] });
  await page.click('#tb-areas');
  await page.click('#a-split');
  await click(0.5, 0.5, 0);
  assert.deepEqual(await pieces(page), [['A1', 'Zone 1', LOW], ['A1', null, 15.4]]);
  await page.keyboard.press('Escape');
  await zone(1.5, 2.2);
  assert.deepEqual(await pieces(page), [['A1', 'Zone 1', LOW], ['A1', 'Zone 2', MID], ['A1', null, HIGH]]);
  // the first one gone: what it had is in none
  await page.click('#z-list li [data-za="remove"]');
  await page.evaluate(() => window.viewer.recut());
  assert.deepEqual(await pieces(page), [['A1', 'Zone 2', MID], ['A1', null, 25.4]]);
  await page.keyboard.press('Control+z');
  await page.evaluate(() => window.viewer.recut());
  await page.click('#tb-areas');
  assert.ok(await page.isHidden('#a-lost'));
  // openings under 1.5 m² stay in: those of the small window, in each piece it is in
  await page.fill('#a-types li[data-id="t1"] .a-min', '1.5');
  await page.press('#a-types li[data-id="t1"] .a-min', 'Enter');
  assert.deepEqual(await pieces(page), [['A1', 'Zone 1', 17], ['A1', 'Zone 2', 7], ['A1', null, HIGH]]);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  // a row for each zone
  await page.click('#a-qto');
  await page.waitForFunction(() => window.viewer.qto().rows.length > 2);
  const q = await page.evaluate(() => window.viewer.qto());
  assert.deepEqual(q.spec.groupBy, ['Type', 'Zone']);
  const net = q.head.indexOf('Net area (m²)');
  assert.deepEqual(q.rows.filter((r) => r.n === 1).map((r) => [r.cells[1], round(r.cells[net])]).sort((a, b) => a[1] - b[1]).map(([z, a]) => [/^Zone/.test(z) ? z : '', a]), [['Zone 2', MID], ['', HIGH], ['Zone 1', LOW]]);
  await page.click('#q-close');
  await click(0.5, 0.5, 0);
  await page.keyboard.press('Delete');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#tb-save')]), file = path.join(out, 'areazones-saved.html');
  await dl.saveAs(file);
  assert.deepEqual(errors(), []);
  await page.close();
  const copy = await open({ file });
  assert.deepEqual(await pieces(copy.page), [['A1', 'Zone 2', MID], ['A1', null, HIGH]], 'the piece taken off is off there too');
  await copy.page.click('#tb-areas');
  assert.ok(await copy.page.isChecked('#a-split'));
  assert.deepEqual(copy.errors(), []);
  await copy.page.close();
});

test('a shape drawn across zones; its lines edited, cut by elements: all its pieces at once; one marked on a part goes when all of the face is marked', async () => {
  const { page, hover, click, errors } = await open({ heights: [[0, 1.5]] });
  await page.click('#tb-areas');
  await page.click('#a-draw');
  await click(0.5, 0.5, 0);   // a Part: all of the wall's face is there to draw on
  assert.equal(await page.isChecked('#z-sk-split'), false);
  await page.click('#z-sk-split');
  await click(0, 0, 0);
  await hover(1.5, 1.5, 0);
  await page.keyboard.type('3x2.5');
  await page.keyboard.press('Enter');
  await page.click('#z-form [data-za="finish"]');
  assert.equal(await note(page), 'Drew A1, Formwork: 6.30 m², by zone: Zone 1 3.90 m², (no zone) 2.40 m². Undo');
  assert.ok(await page.isChecked('#a-split'), 'the same switch');
  assert.deepEqual((await areas(page)).map((a) => [a.id, a.shape, a.split]), [['A1', true, true], ['A1', true, true]]);
  await click(0.5, 0.5, 0);
  await page.click('#panel [data-area-act="cut"]');
  let s = await page.evaluate(() => window.viewer.sketch());
  assert.deepEqual([s.shape, s.lines.length, s.pieces.length], [true, 1, 2], 'all of the shape, not only its piece there');
  // divided by a line: each part in both zones
  await page.click('#z-form [data-tool="line"]');
  await click(0, 0.5, 0);
  await click(3, 0.5, 0);
  await page.keyboard.press('Enter');
  await page.click('#z-form [data-za="finish"]');
  assert.match(await note(page), /^Drew A1 again: now A1 and A2/);
  assert.deepEqual(await pieces(page), [['A1', 'Zone 1', 2.4], ['A1', null, 2.4], ['A2', 'Zone 1', 1.5]]);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await areas(page), []);
  // the face whole, then cut by elements: the part left of the partition, in both zones
  await page.click('#a-mark');
  await click(0.5, 0.5, 0);
  await page.keyboard.press('Escape');
  await click(0.5, 0.5, 0);
  await page.click('#panel [data-area-act="by"]');
  assert.match(await note(page), /^A2 cut by elements\. Undo$|^A\d cut by elements/);
  assert.deepEqual((await pieces(page)).map((x) => x.slice(1)), [['Zone 1', 6.9], [null, 6.75]]);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  // on a part first, not split; then all of the face: once, with the value of the part's
  await page.click('#tb-areas');
  await page.click('#tb-areas');
  await page.click('#a-split');
  await click(0.5, 0.5, 0);
  assert.deepEqual((await pieces(page)).map((x) => x.slice(1)), [['Zone 1', LOW]]);
  await hover(0.6, 0.5, 0);
  await page.waitForFunction(() => /Formwork: click to take it off$/.test(document.querySelector('#area-tip')?.textContent ?? ''));
  await page.click('#a-split');
  await click(0.5, 2.7, 0);
  assert.match(await note(page), /^Marked A\d, Formwork, instead of A\d: 31\.80 m²/);
  assert.deepEqual((await pieces(page)).map((x) => x.slice(1)), [['Zone 1', LOW], [null, 15.4]]);
  assert.deepEqual(errors(), []);
  await page.close();
});
