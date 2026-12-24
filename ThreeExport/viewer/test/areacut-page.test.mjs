// An Area cut by lines in the page (facecut.js, areas.js cut(), the sketch tools of Zones): each
// piece an Area with its own m², the lines edited and taken away again, a piece taken off and
// marked again, Undo, Save file, moved with its element. Opens tests/out/synthetic.html (written by the C# tests) in
// headless Chromium.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', '..', 'tests', 'out');
const synthetic = path.join(out, 'synthetic.html');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

let browser;
before(async () => { browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

async function open(file = synthetic) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', acceptDownloads: true });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(file).href);
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  await page.waitForSelector('#status', { state: 'hidden' });
  return { page, errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)) };
}
const areas = (page) => page.evaluate(() => window.viewer.areas());
const sketch = (page) => page.evaluate(() => window.viewer.sketch());
const note = (page) => page.textContent('#a-note');
const near = (a, b, tol = 0.02) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const sizes = async (page) => (await areas(page)).map((a) => [a.id, +a.net.toFixed(1)]);

/** The roof slab nearest the camera (10 × 10 m), and clicks on it: [metres from its left, metres from its back]. */
async function roof(page) {
  const all = await page.evaluate(() => window.viewer.elements());
  const list = all.filter((e) => e.category === 'Roofs');
  let best = null, low = -1;
  for (const e of list) {
    const [, y] = await page.evaluate((p) => window.viewer.project(p), [(e.box[0][0] + e.box[1][0]) / 2, e.box[1][1], (e.box[0][2] + e.box[1][2]) / 2]);
    if (y > low) { low = y; best = e; }
  }
  const at = (x, z) => page.evaluate((p) => window.viewer.project(p), [best.box[0][0] + x, best.box[1][1], best.box[0][2] + z]);
  return {
    ...best, at,
    async click(x, z) { const [px, py] = await at(x, z); await page.mouse.move(px, py); await page.mouse.click(px, py); },
  };
}
/** The slab marked, and cut across at x metres from its left. */
async function cutAt(x, file) {
  const o = await open(file), slab = await roof(o.page);
  await o.page.click('#tb-areas');
  await slab.click(5, 5);
  await o.page.keyboard.press('Escape');
  await slab.click(5, 5);
  await o.page.click('#panel [data-area-act="cut"]');
  await slab.click(x, 0);
  await slab.click(x, 10);
  await o.page.keyboard.press('Enter');
  return { ...o, slab };
}

test('Cut with lines from the details panel: each piece an Area with its own m², own values too; Undo; Esc leaves it as it was', async () => {
  const { page, errors } = await open(), slab = await roof(page);
  assert.ok(await page.isDisabled('#a-cut'), 'nothing to cut yet');
  await page.click('#tb-areas');
  await slab.click(5, 5);
  await page.keyboard.press('Escape');
  await slab.click(5, 5);
  await page.click('#panel .own [data-own-act="add"]');
  await page.fill('#panel .own-add [name="name"]', 'Coats');
  await page.click('#panel .own-add [type="submit"]');
  await page.locator('#panel .own tr[data-name="Coats"] .own-in').fill('two');
  await page.locator('#panel .own tr[data-name="Coats"] .own-in').press('Enter');
  await page.evaluate(() => document.activeElement?.blur());
  assert.equal(await page.textContent('#panel [data-area-act="cut"]'), 'Cut with lines');
  await page.click('#panel [data-area-act="cut"]');
  // the card shows only the drawing; nothing drawn: no Finish
  assert.ok(await page.isVisible('#areas #z-form') && await page.isHidden('#a-types') && await page.isHidden('#panel'));
  assert.ok(await page.isDisabled('#z-form [data-za="finish"]'));
  assert.match(await page.textContent('#z-sketch-n'), /^Draw a line across the area/);
  await slab.click(4, 0);
  await slab.click(4, 10);
  await page.keyboard.press('Enter');
  assert.equal(await page.textContent('#z-sketch-n'), '2 pieces: 60.00 m² and 40.00 m². Each becomes an area of its own.');
  // Esc: as it was
  await page.keyboard.press('Escape');
  assert.deepEqual(await sizes(page), [['A1', 100]]);
  assert.ok(await page.isVisible('#a-types'));
  assert.equal(await sketch(page), null);
  // again, picked with a click on it, and Finish
  await page.click('#a-cut');
  await slab.click(5, 5);
  await slab.click(4, 0);
  await slab.click(4, 10);
  await page.keyboard.press('Enter');
  await page.click('#z-form [data-za="finish"]');
  assert.match(await note(page), /^Cut A1 into A1 and A2\..*Undo$/);
  const list = await areas(page);
  assert.deepEqual(list.map((a) => [a.id, +a.net.toFixed(1), a.piece, a.type, a.own.Coats, a.of]), [['A1', 60, true, 'Formwork', 'two', slab.key], ['A2', 40, true, 'Formwork', 'two', slab.key]]);
  assert.deepEqual(list.map((a) => a.outline.map((o) => o.alpha)), [[1], [1]], 'their edges are drawn');
  // a click takes the piece under it; its type is its own
  await slab.click(2, 5);
  assert.deepEqual((await areas(page)).map((a) => a.selected), [false, true]);
  assert.equal(await page.textContent('#panel h2'), 'Formwork · 40.00 m²');
  assert.equal(await page.textContent('#panel [data-area-act="cut"]'), 'Edit the lines');
  await page.selectOption('#a-type', 't2');
  assert.deepEqual((await areas(page)).map((a) => a.type), ['Formwork', 'Paint']);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual((await areas(page)).map((a) => [a.id, +a.net.toFixed(1), a.piece, a.outline.length, a.own.Coats]), [['A1', 100, false, 0, 'two']]);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('a piece taken off and marked again; the lines edited: what was off stays off, a line more cuts on, no line makes it whole', async () => {
  const { page, errors, slab } = await cutAt(4);
  await page.click('#z-form [data-za="finish"]');
  await slab.click(2, 5);
  await page.keyboard.press('Delete');
  assert.deepEqual(await sizes(page), [['A1', 60]]);
  // Click faces: the pointer shows the piece, a click marks it, not the whole face
  await page.click('#a-mark');
  const [x, y] = await slab.at(2, 5);
  await page.mouse.move(x, y);
  await page.waitForFunction(() => /^40\.00 m²\nFormwork$/.test(document.querySelector('#area-tip')?.textContent ?? ''));
  await page.mouse.click(x, y);
  assert.deepEqual(await sizes(page), [['A1', 60], ['A3', 40]]);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Escape');
  // edited: its line is there to move; the piece taken off is grey and stays off
  await slab.click(7, 5);
  await page.click('#panel [data-area-act="cut"]');
  let s = await sketch(page);
  assert.deepEqual([s.tool, s.lines.length, s.unmarked, s.area], ['modify', 1, 1, true]);
  assert.match(await page.textContent('#z-sketch-n'), /^1 piece: 60\.00 m²\..*Grey: not marked, it stays so\.$/);
  await page.click('#z-form [data-tool="rect"]');
  await slab.click(6, 2);
  await slab.click(9, 5);
  assert.match(await page.textContent('#z-sketch-n'), /^2 pieces: 51\.00 m² and 9\.00 m²/);
  await page.click('#z-form [data-za="finish"]');
  assert.deepEqual((await sizes(page)).map((q) => q[1]).sort((a, b) => a - b), [9, 51]);
  assert.ok((await areas(page)).some((a) => a.id === 'A1' && Math.abs(a.net - 51) < 0.05), 'the bigger piece goes on as A1');
  // the lines taken away: one whole area again
  await slab.click(5, 8);
  await page.click('#panel [data-area-act="cut"]');
  for (let k = 0; k < 2; k++) await page.keyboard.press('Backspace');
  s = await sketch(page);
  assert.equal(s.lines.length, 0);
  assert.equal(await page.textContent('#z-sketch-n'), 'No line across it: Finish makes it one whole area again.');
  await page.click('#z-form [data-za="finish"]');
  assert.deepEqual(await sizes(page), [['A1', 100]]);
  assert.match(await note(page), /^A1 is the whole face again/);
  await page.click('#a-note button');
  assert.equal((await areas(page)).length, 2);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Quantities add the pieces up; hidden and exploded with the element, their edges too; Save file keeps the cut', async () => {
  const { page, errors, slab } = await cutAt(3);
  await page.click('#z-form [data-za="finish"]');
  await page.click('#a-qto');
  await page.waitForFunction(() => window.viewer.qto().rows.length > 0);
  const row = (await page.evaluate(() => window.viewer.qto())).rows.find((r) => r.cells[0] === 'Formwork');
  assert.equal(row.n, 2);
  near(row.cells[2], 100);
  await page.click('#q-close');
  await slab.click(6, 5);
  await page.click('#panel [data-area-act="host"]');
  await page.keyboard.press('h');
  await page.keyboard.press('h');
  assert.deepEqual((await areas(page)).map((a) => [a.look, a.outline[0].alpha]), [['hidden', 0], ['hidden', 0]]);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await areas(page)).map((a) => [a.look, a.outline[0].alpha]), [['shown', 1], ['shown', 1]]);
  // Explode: the edges stay on the pieces
  const lift = async () => (await areas(page)).map((a) => a.outline[0].first[1] - a.box[1][1]);
  const height = (await areas(page))[0].box[1][1];
  await page.click('#tb-explode');
  await page.locator('#explode input[type="range"]').first().fill('50');
  await page.waitForFunction(() => window.viewer.state().explode.amount > 0 && !window.viewer.state().explode.animating);
  assert.ok((await areas(page))[0].box[1][1] > height + 0.5, 'the slab went up');
  for (const d of await lift()) near(d, 0, 0.001);
  await page.locator('#explode input[type="range"]').first().fill('0');
  await page.waitForFunction(() => window.viewer.state().explode.amount === 0 && !window.viewer.state().explode.animating);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#tb-save')]);
  const file = path.join(out, 'areacut-saved.html');
  await dl.saveAs(file);
  const was = (await areas(page)).map((a) => [a.key, a.net.toFixed(3), a.piece]);
  assert.deepEqual(errors(), []);
  await page.close();
  const copy = await open(file);
  assert.deepEqual((await areas(copy.page)).map((a) => [a.key, a.net.toFixed(3), a.piece]), was);
  assert.deepEqual(copy.errors(), []);
  await copy.page.close();
});

test('closing the card ends the cutting, its line let go; + Sketch in Zones draws in its own card as before', async () => {
  const { page, errors } = await cutAt(4);
  page.once('dialog', (d) => d.accept());   // the line is lost: asked (esc-page.test.mjs)
  await page.click('#a-close');
  assert.equal(await sketch(page), null);
  assert.deepEqual(await sizes(page), [['A1', 100]]);
  await page.click('#tb-zones');
  await page.click('#z-sketch');
  assert.ok(await page.isVisible('#zones #z-form'), 'the form is back in Zones');
  const slab = await roof(page);
  await slab.click(5, 5);
  await slab.click(4, 0);
  await slab.click(4, 10);
  await page.keyboard.press('Enter');
  assert.match(await page.textContent('#z-sketch-n'), /^2 pieces: each becomes a zone\.$/);
  await page.click('#z-form [data-za="cancel"]');
  // straight from drawing on an Area to the Zones card
  await page.click('#tb-areas');
  await page.click('#a-cut');
  await slab.click(5, 5);
  assert.equal((await sketch(page)).area, true);
  await page.click('#tb-zones');
  assert.equal(await sketch(page), null);
  assert.ok(await page.isVisible('#zones .z-add') && await page.isHidden('#areas'));
  assert.deepEqual(errors(), []);
  await page.close();
});
