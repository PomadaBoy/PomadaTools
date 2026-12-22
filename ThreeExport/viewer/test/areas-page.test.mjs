// Areas in the page (areas.js, faces.js, areascene.js; words in CONTEXT.md): faces marked with a
// click, each an item of its own in the details panel, Quantities, Filter and Colour by, with own
// parameters; hidden, isolated and moved with its Element; one Undo history; on Parts; kept by
// Save file. Opens tests/out/synthetic.html (written by the C# tests) in headless Chromium.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(file).href);
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  await page.waitForSelector('#status', { state: 'hidden' });
  return { page, errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)) };
}

const els = (page) => page.evaluate(() => window.viewer.elements());
const state = (page) => page.evaluate(() => window.viewer.state());
const areas = (page) => page.evaluate(() => window.viewer.areas());
const qto = (page) => page.evaluate(() => window.viewer.qto());
const note = (page) => page.textContent('#a-note');
const near = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
/** Waits for what the page shows a moment after a change (the lists, colours and tables). */
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 15000 });

/** The four roof slabs nearest the camera, each with where the middle of its top is on the screen. */
async function roofs(page) {
  const list = (await els(page)).filter((e) => e.category === 'Roofs');
  const out = [];
  for (const e of list) {
    const p = [(e.box[0][0] + e.box[1][0]) / 2, e.box[1][1], (e.box[0][2] + e.box[1][2]) / 2];
    const [x, y] = await page.evaluate((q) => window.viewer.project(q), p);
    out.push({ ...e, x, y });
  }
  return out.sort((a, b) => b.y - a.y).slice(0, 4);
}
/** A click on a face; two within 400 ms at one place count as one, so it waits first. */
async function mark(page, at) {
  await page.waitForTimeout(420);
  await page.mouse.click(at.x, at.y);
}
/** The page with the Areas card open and the first n roofs marked as Formwork. */
async function marked(n, file) {
  const o = await open(file), spots = await roofs(o.page);
  await o.page.click('#tb-areas');
  for (const s of spots.slice(0, n)) await mark(o.page, s);
  assert.equal((await areas(o.page)).length, n);
  return { ...o, spots };
}

test('a click marks the whole face, another takes it off; types; Undo in the note and with Ctrl+Z; Esc stops, the card stays', async () => {
  const { page, errors } = await open(), [a, b] = await roofs(page);
  assert.ok(await page.isHidden('#q-of'), 'no choice in Quantities without Areas');
  await page.click('#tb-areas');
  assert.equal(await page.getAttribute('#a-mark', 'aria-pressed'), 'true', 'the card opens clicking faces');
  await page.mouse.move(a.x, a.y);
  await until(page, () => /m²\nFormwork$/.test(document.querySelector('#area-tip')?.textContent ?? ''));
  assert.match(await page.textContent('#area-tip'), /^100\.00 m²\nFormwork$/);
  await mark(page, a);
  let list = await areas(page);
  assert.deepEqual(list.map((x) => [x.id, x.of, x.type, x.facing, x.look]), [['A1', a.key, 'Formwork', 'Up', 'shown']]);
  near(list[0].net, 100);
  assert.match(await note(page), /^Marked A1, Formwork: 100\.00 m²\. Undo$/);
  assert.equal((await state(page)).selected, null, 'marking selects nothing');
  assert.equal(await page.textContent('#tb-areas-n'), '1');
  assert.match(await page.textContent('#area-tip'), /click to take it off/);
  // a double click marks once
  await page.waitForTimeout(420);
  await page.mouse.dblclick(b.x, b.y);
  assert.deepEqual((await areas(page)).map((x) => x.of), [a.key, b.key]);
  assert.match(await page.textContent('#a-types li[data-id="t1"] .a-sum'), /^2 · 200\.00 m²$/);
  // the same face as another type: two Areas on it
  await page.check('#a-types li[data-id="t2"] .a-use');
  await mark(page, a);
  assert.deepEqual((await areas(page)).map((x) => [x.of, x.type]), [[a.key, 'Formwork'], [b.key, 'Formwork'], [a.key, 'Paint']]);
  // clicked again as Paint: that one goes, the Formwork stays
  await mark(page, a);
  assert.match(await note(page), /^Removed A3, Paint\. Undo$/);
  assert.equal((await areas(page)).length, 2);
  await page.click('#a-note button');
  assert.equal((await areas(page)).length, 3);
  // Esc: clicks select again, the card is still there; Ctrl+Z goes on back
  await page.keyboard.press('Escape');
  assert.equal(await page.getAttribute('#a-mark', 'aria-pressed'), 'false');
  assert.ok(await page.isVisible('#areas'));
  await page.keyboard.press('Control+z');
  assert.deepEqual((await areas(page)).map((x) => x.type), ['Formwork', 'Formwork']);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await areas(page)).map((x) => x.of), [a.key]);
  // a type: made, named, coloured, not shown, removed with its Areas
  await page.click('#a-new');
  assert.equal(await page.evaluate(() => document.activeElement.value), 'Type 3');
  await page.keyboard.type('Tiles');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.$$eval('#a-types .a-name', (l) => l.map((x) => x.value)), ['Formwork', 'Paint', 'Tiles']);
  await page.fill('#a-types li[data-id="t1"] .a-name', 'Paint');
  await page.press('#a-types li[data-id="t1"] .a-name', 'Enter');
  assert.match(await note(page), /called that/);
  assert.equal(await page.inputValue('#a-types li[data-id="t1"] .a-name'), 'Formwork');
  await page.click('#a-types li[data-id="t1"] [data-aa="show"]');
  assert.deepEqual((await areas(page)).map((x) => [x.look, x.drawn[0].pass]), [['hidden', null]]);
  await page.click('#a-types li[data-id="t1"] [data-aa="remove"]');
  assert.equal((await areas(page)).length, 0);
  await page.click('#a-note button');
  assert.equal((await areas(page)).length, 1);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('a type’s colour is picked with the Colour window’s picker: palette, custom, transparency; drawn at once, one Undo for each time it is open; Save file', async () => {
  const { page, errors } = await marked(2);
  await page.keyboard.press('Escape');
  const sw = '#a-types li[data-id="t1"] .a-col', first = '#eda100', types = async () => (await page.evaluate(() => window.viewer.areasKept())).types;
  const drawn = async () => (await areas(page)).map((a) => [a.colour, a.drawn[0].pass, a.drawn[0].alpha]);
  const shows = (colour, alpha) => until(page, ([c, al]) => window.viewer.areas().every((a) => a.colour === c && a.drawn[0].alpha === al), [colour, alpha]);
  assert.deepEqual(await drawn(), [[first, 'scene', 1], [first, 'scene', 1]]);
  await page.click(sw);
  assert.ok(await page.isVisible('#cpick') && await page.isVisible('#cp-grid'));
  assert.deepEqual([await page.textContent('#cp-title'), await page.textContent('#cp-code'), await page.inputValue('#cp-alpha')], ['Formwork', `${first}  ·  RGB 237 161 0`, '0']);
  assert.equal(await page.getAttribute(sw, 'aria-expanded'), 'true');
  // beside the swatch it was opened from
  const [box, at] = [await page.locator('#cpick').boundingBox(), await page.locator(sw).boundingBox()];
  assert.ok(Math.abs(box.x + 6 - at.x) < 2 && (Math.abs(box.y - at.y - at.height - 6) < 2 || box.y < at.y), JSON.stringify([box, at]));
  // a palette colour: one click, and it closes
  await page.click('#cp-grid button[aria-label="Teal"]');
  assert.ok(await page.isHidden('#cpick'));
  await shows('#079b8b', 1);
  assert.equal(await note(page), 'Another colour for Formwork. Undo');
  // the slider: see-through while it is dragged, the colour kept; a step when the picker closes
  await page.click(sw);
  await page.waitForTimeout(500);   // what follows a step a moment later draws them too: past that
  for (const t of ['20', '45', '60']) await page.locator('#cp-alpha').fill(t);
  await shows('#079b8b', 0.4);
  assert.deepEqual((await drawn()).map((x) => x[1]), ['see-through', 'see-through']);
  assert.equal(await page.textContent('#cp-alpha-v'), '60 %');
  assert.equal(await note(page), 'Another colour for Formwork. Undo', 'no step yet');
  // closed by a click on another button, which does what it does
  await page.click('#a-types li[data-id="t1"] [data-aa="show"]');
  assert.ok(await page.isHidden('#cpick'));
  assert.equal(await note(page), 'Formwork 60 % transparent. Undo');
  assert.deepEqual((await areas(page)).map((a) => a.look), ['hidden', 'hidden']);
  await page.click('#a-types li[data-id="t1"] [data-aa="show"]');
  assert.equal(await page.getAttribute(sw, 'aria-label'), 'Colour of Formwork, 60 % transparent');
  assert.match(await page.evaluate((q) => getComputedStyle(document.querySelector(q)).backgroundImage, sw), /^linear-gradient/, 'the swatch shows it');
  // Custom: any colour, by its code too; another type's swatch: its own
  await page.click(sw);
  await page.click('#cp-t-own');
  await page.locator('#cp-input').fill('#ff00ff');
  await page.fill('#cp-hex', '#112233');
  await shows('#112233', 0.4);
  await page.keyboard.press('Escape');   // the browser's own picker, which Custom opens over it, takes the first
  if (await page.isVisible('#cpick')) await page.keyboard.press('Escape');
  assert.ok(await page.isHidden('#cpick'));
  assert.equal(await note(page), 'Another colour for Formwork. Undo');
  await page.click('#a-types li[data-id="t2"] .a-col');
  assert.deepEqual([await page.textContent('#cp-title'), await page.inputValue('#cp-hex'), await page.inputValue('#cp-alpha')], ['Paint', '#1baf7a', '0']);
  await page.locator('#cp-alpha').fill('10');
  await page.click(sw);
  assert.deepEqual([await page.textContent('#cp-title'), await page.inputValue('#cp-hex'), await page.inputValue('#cp-alpha'), await note(page)], ['Formwork', '#112233', '60', 'Paint 10 % transparent. Undo']);
  await page.keyboard.press('Escape');
  assert.ok(await page.isHidden('#cpick') && await page.isVisible('#areas'), 'Esc closes only the picker');
  assert.equal(await page.evaluate(() => document.activeElement.className), 'a-col', 'back on the swatch');
  // opened and closed with nothing picked: no step. Each Undo takes back one visit
  await page.keyboard.press('Control+z');
  assert.equal(await note(page), 'Undone: Paint 10 % transparent.');
  await page.keyboard.press('Control+z');
  await shows('#079b8b', 0.4);
  await page.keyboard.press('Control+z');
  await shows('#079b8b', 1);
  // Ctrl+Z with the picker open: what was picked in it
  await page.click(sw);
  await page.locator('#cp-alpha').fill('30');
  await shows('#079b8b', 0.7);
  await page.focus('#cp-grid button[aria-label="Teal"]');
  await page.keyboard.press('Control+z');
  assert.ok(await page.isHidden('#cpick'));
  await shows('#079b8b', 1);
  await page.keyboard.press('Control+z');
  await shows(first, 1);
  assert.equal((await types())[0].colour, first);
  // coloured by a parameter: the legend's colours; off: the type's again
  await page.click(sw);
  await page.locator('#cp-alpha').fill('50');
  await page.keyboard.press('Escape');
  await page.click('#tb-colour');
  await page.click('#c-quick [data-field="Category"]');
  await until(page, () => window.viewer.areas().every((a) => a.drawn[0].alpha === 1));
  await page.click('#c-off');
  await shows(first, 0.5);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#tb-save')]), file = path.join(out, 'areas-colour-saved.html');
  await dl.saveAs(file);
  assert.deepEqual(errors(), []);
  await page.close();
  const copy = await open(file);
  assert.deepEqual((await areas(copy.page)).map((a) => [a.colour, a.drawn[0].alpha]), [[first, 0.5], [first, 0.5]]);
  assert.deepEqual(copy.errors(), []);
  await copy.page.close();
});

test('an Area in the details panel: numbers, type, its element, own parameters, several at once, Delete', async () => {
  const { page, errors, spots: [a, b] } = await marked(2);
  await page.keyboard.press('Escape');
  await page.mouse.click(a.x, a.y);
  assert.deepEqual((await areas(page)).map((x) => x.selected), [true, false], 'a click takes the Area, not the slab under it');
  assert.equal(await page.textContent('#panel .chip'), 'Area');
  assert.equal(await page.textContent('#panel h2'), 'Formwork · 100.00 m²');
  const rows = Object.fromEntries(await page.$$eval('#panel table.key tr', (l) => l.map((r) => [r.querySelector('th')?.textContent.trim(), r.querySelector('td')?.textContent.trim()])));
  assert.match(rows['Net area'], /^100\.00 m²/);
  assert.match(rows.Openings, /^0\.00 m²/);
  assert.match(rows.Perimeter, /^40\.00/);
  assert.match(rows.ID, new RegExp(`^${a.id}`));
  await page.selectOption('#a-type', 't2');
  assert.equal(await page.textContent('#panel h2'), 'Paint · 100.00 m²');
  // an own parameter of its own: not the slab's
  await page.click('#panel .own [data-own-act="add"]');
  await page.fill('#panel .own-add [name="name"]', 'Coats');
  await page.selectOption('#panel .own-add [name="kind"]', 'number');
  await page.click('#panel .own-add [type="submit"]');
  await page.locator('#panel .own tr[data-name="Coats"] .own-in').fill('2');
  await page.locator('#panel .own tr[data-name="Coats"] .own-in').press('Enter');
  assert.deepEqual((await areas(page)).map((x) => x.own.Coats ?? null), ['2', null]);
  assert.equal((await els(page)).find((e) => e.key === a.key).own.Coats, undefined);
  // several: their total, one type for them all
  await page.keyboard.down('Control');
  await page.mouse.click(b.x, b.y);
  await page.keyboard.up('Control');
  assert.match(await page.textContent('#panel .msel-head'), /2 areas selected.*200\.00 m² net area/);
  await page.selectOption('#a-type', 't1');
  assert.deepEqual((await areas(page)).map((x) => x.type), ['Formwork', 'Formwork']);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Delete');
  assert.equal((await areas(page)).length, 0);
  assert.ok(await page.isHidden('#panel'));
  await page.keyboard.press('Control+z');
  assert.deepEqual((await areas(page)).map((x) => x.own.Coats ?? null), ['2', null], 'back with its values');
  // Select its element
  await page.mouse.click(a.x, a.y);
  await page.click('#panel [data-area-act="host"]');
  assert.equal((await state(page)).selected, a.id);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Quantities (areas, elements or both), Filter and Colour by read them; hidden and isolated with their element; Explode', async () => {
  const { page, errors, spots } = await marked(3);
  const total = (await els(page)).length;
  await page.click('#a-types li[data-id="t2"] .a-use');
  await mark(page, spots[0]);
  await page.click('#a-qto');
  await until(page, () => window.viewer.qto().rows.length > 0);
  let q = await qto(page);
  assert.equal(q.spec.of, 'areas');
  assert.deepEqual(q.head, ['Type', 'Count', 'Net area (m²)', 'Openings (m²)', 'Gross area (m²)']);
  const row = (name) => q.rows.find((r) => r.cells[0] === name);
  assert.equal(row('Formwork').n, 3);
  near(row('Formwork').cells[2], 300, 0.05);
  near(row('Paint').cells[2], 100, 0.05);
  assert.match(await page.textContent('#q-count'), /^4 areas$/);
  await page.click('#q-of [data-of="both"]');
  assert.match(await page.textContent('#q-count'), new RegExp(`^${total + 4} elements and areas$`));
  await page.click('#q-of [data-of="elements"]');
  assert.match(await page.textContent('#q-count'), new RegExp(`^${total} elements$`));
  await page.click('#q-close');

  // Filter: a search finds them by type; the list says how much
  await page.click('#tb-filter');
  await page.fill('#f-search', 'formwork');
  await until(page, () => window.viewer.state().filterActive);
  await until(page, () => /3 of/.test(document.querySelector('#filter')?.textContent ?? '') || document.querySelectorAll('#f-list button').length === 3);
  assert.match(await page.textContent('#f-list'), /Areas.*Formwork · 100\.00 m²/s);
  await page.fill('#f-search', '');
  await until(page, () => !window.viewer.state().filterActive);
  await page.click('#f-close');

  // Colour by Type: the Areas are in the legend and drawn in its colours
  await page.click('#tb-colour');
  await page.fill('#c-field', 'Net area');
  await page.locator('#c-field').press('Enter');
  await until(page, () => !!window.viewer.state().colour);
  assert.deepEqual((await state(page)).colour.entries.map((e) => [e.label, e.count]), [['100.00 m²', 4], ['(none)', total]]);
  await page.click('#c-close');
  await page.click('#tb-areas');
  await page.keyboard.press('Escape');

  // hidden with the slab, and isolated with it
  const key = spots[1].key, look = async () => Object.fromEntries((await areas(page)).map((x) => [x.id, x.look]));
  await page.mouse.click(spots[1].x, spots[1].y);
  await page.click('#panel [data-area-act="host"]');
  await page.keyboard.press('h');
  await page.keyboard.press('h');
  const l = await look(), of = Object.fromEntries((await areas(page)).map((x) => [x.id, x.of]));
  for (const id of Object.keys(l)) assert.equal(l[id], of[id] === key ? 'hidden' : 'shown', id);
  await page.keyboard.press('Control+z');
  assert.ok(Object.values(await look()).every((x) => x === 'shown'));

  // Explode moves it with its element
  const slab = (await els(page)).findIndex((e) => e.key === key);
  const gap = async () => { const [, max] = await page.evaluate((i) => window.viewer.drawnBox(i), slab); return (await areas(page)).find((x) => x.of === key).box[1][1] - max[1]; };
  near(await gap(), 0.002, 0.0015);
  await page.click('#tb-explode');
  await page.locator('#explode input[type="range"]').first().fill('50');
  await until(page, () => window.viewer.state().explode.amount > 0 && !window.viewer.state().explode.animating);
  near(await gap(), 0.002, 0.0015);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('on the Parts of a cut element; the zone gone they are said to be lost, and Undo brings them back', async () => {
  const { page, errors } = await open(), [a] = await roofs(page);
  await page.click('#tb-zones');
  await page.click('#z-heights');
  const [from, to] = [await page.inputValue('#z-from'), await page.inputValue('#z-to')].map(Number);
  await page.fill('#z-from', String(to - 0.1));
  await page.fill('#z-to', String(to + 1));
  assert.ok(from < to);
  await page.click('#z-form [type="submit"]');
  await page.evaluate(() => window.viewer.recut());
  await page.click('#tb-areas');
  await mark(page, a);
  let [x] = await areas(page);
  assert.equal(x.of, a.key);
  assert.match(x.on, /~/, 'on the Part');
  assert.ok(x.zone, 'with its Zone');
  await page.keyboard.press('Escape');
  await page.click('#tb-zones');
  await page.click('#z-list [data-za="remove"]');
  await page.evaluate(() => window.viewer.recut());
  assert.deepEqual([await areas(page), await page.evaluate(() => window.viewer.areasLost())], [[], ['a1']]);
  await page.click('#tb-areas');
  assert.match(await page.textContent('#a-lost'), /^A1 is not counted: its face is no longer there.*Remove it$/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await page.evaluate(() => window.viewer.recut());
  assert.deepEqual((await areas(page)).map((y) => [y.key, y.net]), [[x.key, x.net]]);
  assert.ok(await page.isHidden('#a-lost'));
  // no Zones again, and Remove it: gone for good
  await page.click('#tb-zones');
  await page.click('#z-list [data-za="remove"]');
  await page.evaluate(() => window.viewer.recut());
  await page.click('#tb-areas');
  await page.click('#a-lost button');
  assert.equal(await page.evaluate(() => window.viewer.areasKept()?.areas?.length ?? 0), 0);
  assert.deepEqual(errors(), []);
  await page.close();
});

test('Save file keeps the Areas, their types and own values; the copy opens with them; Measure takes the faces under them', async () => {
  const { page, errors, spots } = await marked(2);
  await page.click('#a-types li[data-id="t1"] [data-aa="show"]');
  await page.click('#a-types li[data-id="t1"] [data-aa="show"]');
  await page.keyboard.press('Escape');
  await page.click('#tb-views');
  assert.match(await page.textContent('#views'), /areas are not in the file yet/);
  await page.click('#v-close');
  await page.mouse.click(spots[1].x, spots[1].y);
  await page.click('#panel .own [data-own-act="add"]');
  await page.fill('#panel .own-add [name="name"]', 'Coats');
  await page.selectOption('#panel .own-add [name="kind"]', 'number');
  await page.click('#panel .own-add [type="submit"]');
  await page.locator('#panel .own tr[data-name="Coats"] .own-in').fill('3');
  await page.locator('#panel .own tr[data-name="Coats"] .own-in').press('Enter');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Escape');   // its panel and bar lie over the buttons
  await page.click('#tb-views');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#v-file')]);
  const file = path.join(out, 'areas-saved.html');
  await dl.saveAs(file);
  assert.deepEqual(errors(), []);
  const before = await areas(page);
  await page.close();

  const copy = await open(file);
  const after = await areas(copy.page);
  assert.deepEqual(after.map((x) => [x.key, x.type, x.net.toFixed(3)]), before.map((x) => [x.key, x.type, x.net.toFixed(3)]));
  assert.equal(await copy.page.textContent('#tb-areas-n'), '2');
  assert.deepEqual(after.map((x) => x.own.Coats ?? null), [null, '3'], 'own values too');
  // Measure: the slab's top, not the Area 2 mm above it
  const top = spots[0].box[1][1];
  await copy.page.click('#tb-measure');
  await copy.page.click('#m-mode [data-mode="point"]');
  await copy.page.mouse.click(spots[0].x, spots[0].y);
  await until(copy.page, () => window.viewer.measures().length === 1);
  const [m] = await copy.page.evaluate(() => window.viewer.measures());
  const want = await copy.page.evaluate((y) => window.viewer.toRevit([0, y, 0])[2], top);
  near(m.points[0][2], want, 0.0005);
  assert.deepEqual(copy.errors(), []);
  await copy.page.close();
});

/** synthetic.glb with the slab called `gone` taken out and the one called `moved` 1 m up: a newer version. */
function newerVersion(name, { gone, moved }) {
  const glb = fs.readFileSync(path.join(out, 'synthetic.glb')), len = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + len).toString('utf8'));
  const drop = json.nodes.findIndex((n) => n.extras?.uniqueId === gone), up = json.nodes.find((n) => n.extras?.uniqueId === moved);
  assert.ok(drop >= 0 && up);
  for (const n of json.nodes) if (n.children) n.children = n.children.filter((c) => c !== drop);
  up.translation = (up.translation ?? [0, 0, 0]).map((x, i) => (i === 1 ? x + 1 : x));
  const text = Buffer.from(JSON.stringify(json)), body = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const rest = glb.subarray(20 + len), head = Buffer.from(glb.subarray(0, 20));
  head.writeUInt32LE(20 + body.length + rest.length, 8);
  head.writeUInt32LE(body.length, 12);
  const file = path.join(out, name);
  fs.writeFileSync(file, Buffer.concat([head, body, rest]));
  return file;
}

test('a file moved takes its Areas along; replaced by a newer version they are found on its elements, the ones gone said so; Undo', async () => {
  const { page, errors, spots: [a, b, c] } = await marked(3);
  await page.keyboard.press('Escape');
  const uid = (s) => s.key.split('/')[1];
  await page.mouse.click(a.x, a.y);
  await page.click('#panel .own [data-own-act="add"]');
  await page.fill('#panel .own-add [name="name"]', 'Coats');
  await page.click('#panel .own-add [type="submit"]');
  await page.locator('#panel .own tr[data-name="Coats"] .own-in').fill('primer');
  await page.locator('#panel .own tr[data-name="Coats"] .own-in').press('Enter');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Escape');   // its bar lies over the next roof
  // the third hidden by itself: it stays so
  await page.mouse.click(c.x, c.y);
  await page.keyboard.press('h');
  await page.keyboard.press('h');
  const was = await areas(page), top = (list, s) => list.find((x) => x.of === s.key)?.box[1][1];
  assert.deepEqual(was.map((x) => x.look), ['shown', 'shown', 'hidden']);

  await page.click('#tb-files');
  await page.click('#fl-list li[data-key="m1"] [data-a="move"]');
  await page.fill('#fl-list .fl-move input[data-axis="2"]', '5');
  await page.click('#fl-list .fl-move [data-a="apply"]');
  let now = await areas(page);
  const slab = (await els(page)).find((e) => e.key === a.key);
  near(top(now, a), slab.box[1][1] + 0.002, 0.0015);
  assert.deepEqual(now.map((x) => x.net.toFixed(3)), was.map((x) => x.net.toFixed(3)));
  await page.click('#fl-list .fl-move [data-a="reset"]');

  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#fl-list li[data-key="m1"] [data-a="replace"]')]);
  await chooser.setFiles(newerVersion('Areas v2.glb', { gone: uid(a), moved: uid(b) }));
  await until(page, () => document.querySelector('#fl-note').textContent.startsWith('Replaced'));
  now = await areas(page);
  assert.deepEqual(now.map((x) => [x.of, x.look]), [[b.key, 'shown'], [c.key, 'hidden']]);
  assert.deepEqual(await page.evaluate(() => window.viewer.areasLost()), ['a1']);
  const up = (await els(page)).find((e) => e.key === b.key);
  near(top(now, b), up.box[1][1] + 0.002, 0.0015);
  // saved now: the Area whose face is gone is kept, and its own value
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#tb-save')]);
  const text = fs.readFileSync(await dl.path(), 'utf8'), block = (id) => text.slice(text.indexOf(`<script id="${id}" type="application/json">{`)).split('</script>')[0];
  assert.ok(block('pb-params').includes(`${a.key}#a1`), 'its own value');
  assert.match(block('pb-areas'), /"id":"a1"/);
  await page.click('#fl-note button');
  await until(page, () => document.querySelector('#fl-note').textContent.startsWith('Back to'));
  assert.deepEqual((await areas(page)).map((x) => [x.key, x.look, x.net.toFixed(3)]), was.map((x) => [x.key, x.look, x.net.toFixed(3)]));
  assert.deepEqual(errors(), []);
  await page.close();
});
