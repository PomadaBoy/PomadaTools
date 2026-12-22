// Areas on walls with windows and elements against them (test/rooms-sample.mjs) in the page:
// openings smaller than a type's limit not deducted, and faces cut by those elements. Opens dist/pb-viewer in headless Chromium.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { box, roomsGlb } from './rooms-sample.mjs';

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

test('Cut by elements: both m² by the pointer, the part clicked marked; a corner once; a covered spot; the distance; Undo; Save file', async () => {
  const { page, click, errors } = await open();
  await page.click('#tb-areas');
  assert.ok(await page.isHidden('#a-near-row'), 'no distance while full faces are marked');
  const tip = async (...p) => {
    const [x, y] = await page.evaluate((q) => window.viewer.project(q), p);
    await page.mouse.move(x, y);
    await page.waitForFunction(() => document.querySelector('#area-tip')?.hidden === false);
    await page.waitForTimeout(100);
    return page.textContent('#area-tip');
  };
  assert.equal(await tip(0.5, 0.5, 0), '31.80 m²\ncut by elements: 13.65 m²\nopenings of 4.20 m² deducted\nFormwork');
  await page.click('#a-by [data-by="elements"]');
  assert.match(await note(page), /^Click a face: the part of it/);
  assert.equal(await page.inputValue('#a-near'), '0.01');
  assert.equal(await tip(0.5, 0.5, 0), '13.65 m²\nfull face: 31.80 m²\nopenings of 1.35 m² deducted\nFormwork');
  await click(0.5, 0.5, 0);
  assert.match(await note(page), /^Marked A1, Formwork: 13\.65 m² \(full face 31\.80 m²\), openings of 1\.35 m² deducted\. Undo$/);
  await click(11.5, 2.7, 0);
  // two walls that cross: the corner once
  await click(15, 3, 0.1);
  await click(17.1, 3, 1);
  assert.deepEqual(await numbers(page), [['A1', 13.65, 1.35, 0], ['A2', 12.6, 3, 0], ['A3', 1.8, 0, 0], ['A4', 0.51, 0, 0]]);
  assert.match(await tip(17.1, 3, 0.15), /^A3 covers the face there$|^1\.80 m²\nFormwork: click to take it off$/);
  // the column is 8 mm away: nearer than that it does not cut
  await page.fill('#a-near', '5 mm');
  await page.press('#a-near', 'Enter');
  assert.match(await note(page), /^Elements up to 0\.005 m away cut a face\. Undo$/);
  assert.deepEqual((await numbers(page))[1], ['A2', 17.4, 3, 0]);
  await page.fill('#a-near', '3');
  await page.press('#a-near', 'Enter');
  assert.match(await note(page), /^Type a distance up to 0\.5 m/);
  assert.equal(await page.inputValue('#a-near'), '0.005');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  assert.deepEqual((await numbers(page))[1], ['A2', 12.6, 3, 0]);
  // the partition hidden: it cuts still, and the strip behind it is no area; all of the face can be
  await page.keyboard.press('Escape');
  await click(5.1, 1.5, 4);
  await page.keyboard.press('h');
  await page.keyboard.press('h');
  assert.equal((await page.evaluate(() => window.viewer.elements())).find((e) => e.key.endsWith('Partition')).shown, false);
  await page.click('#a-mark');
  await click(5.1, 2.5, 0);
  assert.match(await note(page), /^Partition covers the face there\. Mark the full face$/);
  assert.equal((await areas(page)).length, 4);
  // Save file: the choice and the parts, cut anew when it opens
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#tb-save')]);
  const saved = path.join(out, 'areas-by-saved.html');
  await dl.saveAs(saved);
  await click(5.1, 2.5, 0);
  await page.click('#a-note button');
  assert.match(await note(page), /^Marked A5, Formwork, instead of A1 and A2: 31\.80 m²/);
  assert.deepEqual(await numbers(page), [['A3', 1.8, 0, 0], ['A4', 0.51, 0, 0], ['A5', 31.8, 4.2, 0]]);
  assert.deepEqual(errors(), []);
  await page.close();

  const again = await open({ file: saved });
  assert.deepEqual(await numbers(again.page), [['A1', 13.65, 1.35, 0], ['A2', 12.6, 3, 0], ['A3', 1.8, 0, 0], ['A4', 0.51, 0, 0]]);
  assert.deepEqual((await areas(again.page)).map((a) => a.by), Array(4).fill('elements'));
  assert.deepEqual(await again.page.evaluate(() => window.viewer.areasChanged()), []);
  assert.deepEqual(again.errors(), []);
  await again.page.close();
});

test('an area marked already: cut by elements and back in its details, several at once; Cut with lines on a part', async () => {
  const { page, click, errors } = await open();
  await page.click('#tb-areas');
  await click(0.5, 0.5, 0);
  await click(15, 3, 0.1);
  await click(17.1, 3, 1);
  await page.keyboard.press('Escape');
  await click(0.5, 0.5, 0);
  assert.equal(await page.getAttribute('#panel [data-area-act="full"]', 'aria-pressed'), 'true');
  await page.click('#panel [data-area-act="by"]');
  assert.match(await note(page), /^A1 cut by elements\. Undo$/);
  assert.equal(await page.textContent('#panel h2'), 'Formwork · 13.65 m²');
  assert.equal(await page.getAttribute('#panel [data-area-act="by"]', 'aria-pressed'), 'true');
  assert.ok(await page.isVisible('#a-near-row'), 'the distance is there for it');
  // lines on that part only; the partition's side is an edge of it
  assert.equal(await page.textContent('#panel [data-area-act="cut"]'), 'Cut with lines');
  await page.click('#panel [data-area-act="cut"]');
  await click(0, 0.5, 0);
  await click(3, 0.5, 0);
  await page.keyboard.press('Enter');
  assert.equal(await page.textContent('#z-sketch-n'), '2 pieces: 11.15 m² and 2.50 m². Each becomes an area of its own.');
  await page.click('#z-form [data-za="finish"]');
  assert.deepEqual((await numbers(page)).map((x) => x.slice(0, 3)), [['A1', 11.15, 1.35], ['A4', 2.5, 0], ['A2', 1.8, 0], ['A3', 1.2, 0]]);
  await click(0.5, 0.2, 0);
  assert.equal(await page.textContent('#panel [data-area-act="cut"]'), 'Edit the lines');
  // the two walls' tops, both at once
  await click(15, 3, 0.1);
  await page.keyboard.down('Control');
  await click(17.1, 3, 1.5);
  await page.keyboard.up('Control');
  await page.click('#panel [data-area-act="by"]');
  assert.match(await note(page), /^A2 and A3 cut by elements\. Undo$/);
  assert.deepEqual((await numbers(page)).slice(2).map((x) => x[1]), [1.8, 0.51]);
  await page.click('#panel [data-area-act="full"]');
  assert.deepEqual((await numbers(page)).slice(2).map((x) => x[1]), [1.8, 1.2]);
  await page.evaluate(() => document.activeElement?.blur());
  for (let i = 0; i < 4; i++) await page.keyboard.press('Control+z');
  assert.deepEqual((await numbers(page)).map((x) => x.slice(0, 2)), [['A1', 31.8], ['A2', 1.8], ['A3', 1.2]]);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('a file added, taken out or replaced: cut again, and the card and the note in Files say which areas changed', async () => {
  const { page, click, errors } = await open(), changed = () => page.evaluate(() => window.viewer.areasChanged().map((x) => [x[0], ...x.slice(1).map((v) => +v.toFixed(2))]));
  await page.click('#tb-areas');
  await page.click('#a-by [data-by="elements"]');
  await click(0.5, 0.5, 0);
  await click(15, 3, 0.1);
  await page.click('#tb-files');
  // another file: a wall against the first one at 0.3
  const wall = roomsGlb({ name: 'Extra', elements: [{ name: 'Extra wall', category: 'Walls', solid: box(0, 0, 0, 0.3, 3, 2) }] });
  await page.setInputFiles('#fl-input', { name: 'Extra.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(wall) });
  await page.waitForFunction(() => /^Added/.test(document.querySelector('#fl-note').textContent));
  assert.equal(await page.textContent('#fl-note'), 'Added “Extra”. 1 area changed with it: see Areas.');
  assert.deepEqual(await changed(), [['a1', 13.65, 12.75]]);
  assert.ok(await page.locator('#tb-areas-n.news').count());
  // out again: as it was, nothing to tell
  await page.locator('#fl-list li', { hasText: 'Extra' }).locator('[data-a="remove"]').click();
  assert.match(await page.textContent('#fl-note'), /^Took “Extra” out of the scene\. Undo$/);
  assert.deepEqual([await changed(), (await numbers(page))[0][1]], [[], 13.65]);
  // a newer version: the partition a metre nearer
  const file = page.locator('#fl-list li', { hasText: 'Rooms' });
  await Promise.all([page.waitForEvent('filechooser').then((c) => c.setFiles({ name: 'Rooms v2.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(roomsGlb({ changed: { Partition: { solid: box(4, 0, 0, 4.2, 3, 4) } } })) })), file.locator('[data-a="replace"]').click()]);
  await page.waitForFunction(() => /^Replaced/.test(document.querySelector('#fl-note').textContent));
  assert.match(await page.textContent('#fl-note'), /1 area changed with it: see Areas\. Undo$/);
  await page.click('#tb-areas');
  assert.equal(await page.textContent('#a-changed'), 'Changed with the model: A1 13.65 → 10.65 m². Select OK');
  await page.click('#a-changed button:has-text("Select")');
  assert.deepEqual((await areas(page)).map((a) => a.selected), [true, false]);
  await page.click('#a-changed button:has-text("OK")');
  assert.ok(await page.isHidden('#a-changed'));
  assert.equal(await page.locator('#tb-areas-n.news').count(), 0);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('a face with much against it: a moving pointer does not wait for the cut, a resting one gets it; so does a click', async () => {
  // a wall 40 x 3 m with 60 posts against it, 10 cm wide each
  const posts = Array.from({ length: 60 }, (_, i) => ({ name: `Post ${i}`, category: 'Structural Columns', solid: box(0.6 + 0.65 * i, 0, 0, 0.7 + 0.65 * i, 2, 0.2) }));
  const glb = roomsGlb({ elements: [{ name: 'Wall', category: 'Walls', solid: box(0, 0, -0.3, 40, 3, 0) }, ...posts] });
  const { page, click, errors } = await open({ glb });
  await page.click('#tb-areas');
  const tip = () => page.evaluate(() => { const t = document.querySelector('#area-tip'); return t && !t.hidden ? t.textContent : null; });
  /** The labels seen while the pointer goes along the wall (a step for each frame), then once it rests. */
  const pass = async () => {
    const seen = [];
    for (let i = 0; i < 12; i++) {
      const [x, y] = await page.evaluate((q) => window.viewer.project(q), [8 + i, 2.6, 0]);
      await page.mouse.move(x, y);
      // the next frame handles it: well before the pointer counts as resting
      seen.push(await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(() => {
        const t = document.querySelector('#area-tip');
        r(t && !t.hidden ? t.textContent : null);
      })))));
    }
    return seen;
  };
  const first = await pass();
  assert.ok(first.slice(0, 3).some((t) => t === '120.00 m²\nFormwork'), `the face at once, without the other choice: ${JSON.stringify(first.slice(0, 3))}`);
  await page.waitForFunction(() => /cut by elements: 108\.00 m²/.test(document.querySelector('#area-tip').textContent));
  // known now: at every move
  const second = await pass();
  assert.ok(second.every((t) => /cut by elements: 108\.00 m²/.test(t)), JSON.stringify(second));
  // the other choice, on a page that does not know it yet: nothing while it moves, the part once it rests
  await page.click('#a-by [data-by="elements"]');
  await page.fill('#a-near', '0.02');
  await page.press('#a-near', 'Enter');
  assert.equal((await pass())[0], null);
  await page.waitForFunction(() => /^108\.00 m²\nfull face: 120\.00 m²/.test(document.querySelector('#area-tip').textContent));
  // a click waits for nothing
  await page.fill('#a-near', '0.03');
  await page.press('#a-near', 'Enter');
  await click(8, 2.6, 0);
  assert.deepEqual(await numbers(page), [['A1', 108, 12, 0]]);
  // left while it waits: nothing comes after
  await page.fill('#a-near', '0.04');
  await page.press('#a-near', 'Enter');
  await page.keyboard.press('Escape');
  const [x, y] = await page.evaluate((q) => window.viewer.project(q), [9, 2.6, 0]);
  await page.mouse.move(x, y);
  await page.waitForTimeout(400);
  assert.equal(await tip(), null);
  assert.deepEqual(errors(), []);
  await page.close();
});
