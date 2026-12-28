// Zones in the page, where a review (December 22, 2026) found them wrong: Undo beside Hide, what
// + Box and Edit box cut chosen before they do, a zone that crosses nothing said however it is
// made, and what the labels measure. Opens dist/pb-viewer in headless Chromium.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { downloaded, launch } from './browser.mjs';
import { box, plan, prism, rect, roomsGlb } from './rooms-sample.mjs';

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'pb-viewer', 'index.html');

let browser;
before(async () => { browser = await launch(); });
after(async () => { await browser?.close(); });

// a deck 10 x 8 m with a slab beside it, a column, and further off a strip 20 x 4 m turned 30 degrees
const [c, s] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
const YARD = [
  { name: 'Deck', category: 'Floors', id: 1, solid: box(0, -0.3, 0, 10, 0, 8) },
  { name: 'Beside', category: 'Floors', id: 2, solid: box(12, -0.3, 0, 20, 0, 8) },
  { name: 'Column', category: 'Structural Columns', id: 3, solid: box(4, 0, -6, 5, 3, -5) },
  { name: 'Strip', category: 'Floors', id: 4, solid: plan(rect(0, 0, 20, 4).map(([x, y]) => [30 + x * c - y * s, 20 - x * s - y * c]), -0.3, 0) },
];
const key = (name) => `m1/rooms-${name}`;

async function open(elements = YARD, saved = null) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.setDefaultTimeout(4000);
  await page.route(/^https?:/, (route) => route.abort());
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });   // Save file downloads
  await page.goto(pathToFileURL(saved ?? app).href);
  if (!saved) await page.setInputFiles('#start-input', { name: 'Yard.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(roomsGlb({ elements, name: 'Yard' })) });
  await page.waitForFunction(() => window.viewer?.elements().length > 0, null, { timeout: 30000 });
  await page.waitForSelector('#status', { state: 'hidden' });
  const v = {
    page, errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)),
    fit: (a, b) => page.evaluate(([p, q]) => window.viewer.fitBox(p, q), [a, b]),
    click: async (p, how = {}) => {
      const [x, y] = await page.evaluate((q) => window.viewer.project(q), p);
      await page.waitForTimeout(420);   // two within 400 ms at one place count as one
      await page.mouse.move(x, y);
      await page.mouse.click(x, y, how);
    },
    zones: async () => (await page.evaluate(() => window.viewer.zones())).zones,
    /** The Parts once cut: "Deck Zone 1": its Look. */
    looks: async () => {
      await page.evaluate(() => window.viewer.recut());
      return Object.fromEntries((await page.evaluate(() => window.viewer.parts())).map((p) => [`${p.of.replace('m1/rooms-', '')} ${p.name || '-'}`, p.look]));
    },
    hidden: async () => (await page.evaluate(() => window.viewer.state())).hidden,
    note: async () => { await page.evaluate(() => window.viewer.recut()); return page.textContent('#z-note'); },
    row: () => page.$$eval('#z-form [data-cut]', (l) => l.map((b) => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? ' *' : ''}`)),
    card: async () => { if (await page.isHidden('#zones')) await page.click('#tb-zones'); },
    undo: async () => { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Control+z'); },
    heights: async (from, to, cut = null) => {
      await v.card();
      await page.click('#z-heights');
      await page.fill('#z-from', String(from));
      await page.fill('#z-to', String(to));
      if (cut) await page.click(`#z-form [data-cut="${cut}"]`);
      await page.click('#z-form [type="submit"]');
    },
    /** + Sketch on the deck's top, lines in x and z: a line across, or a rectangle by two corners. */
    sketch: async (tool, ...pts) => {
      await v.card();
      await page.click('#z-sketch');
      await v.click([3, 0, 4]);
      if (tool === 'rect') await page.click('#z-form [data-tool="rect"]');
      const [ox, , oz] = (await page.evaluate(() => window.viewer.sketch())).plane.origin;
      for (const [x, z] of pts) await page.mouse.click(...await page.evaluate((q) => window.viewer.sketchAt(q), [x - ox, oz - z]));
      if (tool === 'line') await page.keyboard.press('Enter');
    },
    hide: async (p) => { await page.keyboard.press('Escape'); await v.click(p); await page.keyboard.press('h'); await page.waitForTimeout(60); await page.keyboard.press('h'); },
  };
  return v;
}

test('Ctrl+Z takes changes back in their order, Hide and Zones alike; a Zone taken away and put back keeps its hidden Parts', async () => {
  const v = await open(), { page } = v;
  await v.fit([-2, 0, -7], [21, 1, 9]);
  await v.sketch('line', [5, -1], [5, 9]);
  await page.click('#z-form [data-za="finish"]');
  await v.looks();
  await v.hide([16, 0, 4]);
  assert.equal(await v.hidden(), 1);
  await v.heights(-1, -0.1, 'all');
  assert.equal((await v.zones()).length, 3);
  await v.looks();
  await v.undo();
  assert.equal(await v.note(), 'Undone: Added Zone 3.');
  assert.deepEqual([(await v.zones()).length, await v.hidden()], [2, 1]);
  await v.undo();
  assert.deepEqual([(await v.zones()).length, await v.hidden()], [2, 0], 'the Hide before it, not the sketch');
  await v.undo();
  assert.deepEqual([(await v.zones()).length, await v.hidden()], [0, 0]);

  // x on a Zone, then Undo: what was hidden in it is still
  await page.keyboard.press('Escape');
  await v.heights(-1, -0.1, 'all');
  await v.looks();
  await v.hide([3, 0, 4]);
  const before = await v.looks();
  assert.deepEqual([before['Deck -'], before['Deck Zone 4']], ['hidden', 'shown']);
  await page.click('#z-list [data-za="remove"]');
  assert.deepEqual(await v.looks(), {});
  await page.click('#z-note button');
  assert.deepEqual(await v.looks(), before);
  await v.undo();
  assert.equal((await v.looks())['Deck -'], 'shown', 'and the Hide is still a step');
  assert.deepEqual(v.errors(), []);
  await page.close();
});

test('+ Box: what it cuts is chosen in its form; Edit box has the same row, and Ctrl+Z and Ctrl+Y of its own', async () => {
  const v = await open(), { page } = v;
  await v.fit([-2, 0, -7], [21, 1, 9]);
  await v.click([3, 0, 4]);
  await page.click('#pick .pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  await v.card();
  await page.click('#z-box');
  assert.equal((await v.zones()).length, 0, 'not before Add zone');
  assert.deepEqual(await v.row(), ['Selected (1) *', 'All']);
  await page.click('#z-form [data-cut="all"]');
  await page.click('#z-form [type="submit"]');
  assert.equal(await v.note(), 'Added Zone 1. It divides every element it crosses. Undo');
  assert.equal((await v.zones())[0].only, null);
  // the Box cut taken away while its form is open: said, nothing made
  await page.click('#z-box');
  await page.click('#vis-cuts');
  assert.match(await page.textContent('#z-form'), /none, it was removed/);
  await page.click('#z-form [type="submit"]');
  assert.match(await page.textContent('#z-note'), /^Make a Box cut first/);
  await page.click('#z-form [data-za="cancel"]');
  await page.keyboard.press('Escape');

  // Edit box: Selected with nothing selected: clicks add
  const edit = () => page.evaluate(() => window.viewer.boxEdit());
  await page.click('#z-list [data-za="edit-box"]');
  assert.deepEqual(await v.row(), ['Selected (0)', 'All *']);
  const as0 = await edit();
  await page.click('#z-form [data-cut="sel"]');
  await v.click([16, 0, 4]);
  assert.deepEqual(await v.row(), ['Selected (1) *', 'All']);
  await page.keyboard.press('Enter');
  assert.ok(await edit(), 'back to the box');
  // turned twice: a step each; Ctrl+Z and Ctrl+Y go through them and leave the zones alone
  for (const turn of ['10', '25']) { await page.fill('#z-box-turn', turn); await page.press('#z-box-turn', 'Tab'); }
  const angle = async () => Math.round((await edit()).angle);
  assert.equal(await angle(), 25);
  await v.undo();
  assert.equal(await angle(), 10);
  assert.equal(await page.inputValue('#z-box-turn'), '10');
  await v.undo();
  await v.undo();
  assert.deepEqual([await angle(), (await v.zones()).length], [0, 1], 'no further back than the box as it was');
  assert.deepEqual((await edit()).max, as0.max);
  await page.keyboard.press('Control+y');
  assert.equal(await angle(), 10);
  await v.undo();
  await page.click('#z-form [data-za="finish-box"]');
  assert.equal(await v.note(), "Edited Zone 1's box. It keeps its name, values and hidden parts. It does not cross the 1 selected element: every one, in its row, cuts what is there. Undo");
  assert.deepEqual((await v.zones())[0].only, [key('Beside')]);
  // as now, kept by a Finish that changes nothing
  await page.keyboard.press('Escape');
  await page.click('#z-list [data-za="edit-box"]');
  assert.deepEqual(await v.row(), ['As now (1) *', 'Selected (0)', 'All']);
  await page.click('#z-form [data-za="finish-box"]');
  assert.equal(await page.textContent('#z-note'), "Zone 1's box is as it was.");
  await v.undo();
  assert.equal((await v.zones())[0].only, null);
  assert.deepEqual(v.errors(), []);
  await page.close();
});

test('a zone that crosses none of what it is to cut is said: + Heights, + Split, a sketch edited, its row', async () => {
  const v = await open(), { page } = v;
  await v.fit([-2, 0, -7], [21, 1, 9]);
  await v.heights(50, 60);
  assert.equal(await v.note(), 'Added Zone 1. It crosses no element. Undo');
  await page.keyboard.press('Escape');
  await v.click([3, 0, 4]);
  await v.heights(50, 60);
  assert.equal(await v.note(), 'Added Zone 2. It does not cross the 1 selected element, nor any other element. Undo');
  await v.heights(1, 2);
  assert.equal(await v.note(), 'Added Zone 3. It does not cross the 1 selected element: every one, in its row, cuts what is there. Undo');
  await page.click('#z-list li[data-id="z3"] [data-za="all"]');
  assert.equal(await v.note(), 'Zone 3 divides every element it crosses. Undo');
  await page.click('#z-list li[data-id="z2"] [data-za="all"]');
  assert.equal(await v.note(), 'Zone 2 divides every element it crosses. It crosses no element. Undo');
  // a split from the deck on to the slab beside it, for the deck
  // (its points first: the details of the selected lie over them)
  await page.keyboard.press('Escape');
  await page.click('#z-split');
  await v.click([1, 0, 4]);
  await v.click([19, 0, 4]);
  await v.click([3, 0, 4]);
  await page.fill('#z-at', '5; 11; 13');
  await page.click('#z-form [type="submit"]');
  assert.equal(await v.note(), 'Added Zones 4 to 7. They divide the 1 selected element. Zone 6, Zone 7 do not cross it: every one, in their row, cuts what is there. Undo');
  await v.undo();
  // a sketch on the deck, edited
  await v.sketch('rect', [8.5, 2], [9.5, 6]);
  await page.click('#z-form [data-za="finish"]');
  assert.equal(await v.note(), 'Added Zones 8 to 9 from Sketch 1. They divide the element drawn on. Undo');
  // the same sketch for the slab beside only: neither piece is on it
  await page.click('#z-list li[data-id="z8"] [data-za="edit"]');
  await page.click('#z-form [data-cut="sel"]');
  await v.click([3, 0, 4]);
  await v.click([16, 0, 4]);
  await page.keyboard.press('Enter');
  await page.click('#z-form [data-za="finish"]');
  assert.equal(await v.note(), 'Edited Sketch 1: Zone 8, Zone 9 kept. They do not cross the 1 selected element: every one, in their row, cuts what is there. Undo');
  assert.deepEqual((await v.zones()).slice(-2).map((z) => z.only), [[key('Beside')], [key('Beside')]]);
  assert.deepEqual(v.errors(), []);
  await page.close();
});

test('labels: Length along a line turned in plan, as far as the strip reaches; Area of a rectangle past the deck, what of it is on the faces it cuts', async () => {
  const v = await open(), { page } = v;
  const labels = async (what) => { await page.evaluate(() => window.viewer.recut()); await page.selectOption('#z-labels-what', what); return (await page.evaluate(() => window.viewer.zoneLabels())).map((l) => l.text.split('\n')[1]); };
  // along the strip, 1 m in from its end: cut at 9 m from there
  const on = (x, y) => [30 + x * c - y * s, 0, 20 - x * s - y * c];
  await v.fit([28, 0, 5], [50, 1, 21]);
  await v.card();
  await page.click('#z-split');
  await v.click(on(1, 2));
  await v.click(on(19, 2));
  await v.click(on(10, 2));
  await page.fill('#z-at', '9');
  await page.click('#z-form [type="submit"]');
  const long = (await labels('length')).map((t) => Number(/^L ([\d.]+) m$/.exec(t)[1]));
  assert.ok(long.length === 2 && long.every((l) => Math.abs(l - 10) < 0.1), `${long} m, 10 each`);
  await v.undo();
  await page.keyboard.press('Escape');

  // 3 m on the deck, 5 m past it (2 m of nothing, 3 m on the slab beside): 5 m wide
  await v.fit([-2, 0, -7], [21, 1, 9]);
  await v.sketch('rect', [7, 2], [15, 7]);
  await page.click('#z-form [data-za="finish"]');
  const near = (text, want) => assert.ok(Math.abs(parseFloat(text) - want) < 0.5, `${text}: ${want} m²`);
  let [one] = await labels('area');
  near(one, 15);
  assert.ok((await page.textContent('#z-list li .z-what')).includes(`A piece of Sketch 1, ${one}`), 'its row says the same');
  await page.click('#z-list li [data-za="all"]');
  [one] = await labels('area');
  near(one, 30);
  assert.deepEqual(v.errors(), []);
  await page.close();
});

test('an element hidden stays hidden when a new zone set to All cuts it, by Hide and by an unticked legend row; Show all and the tick bring its parts back', async () => {
  const v = await open(), { page } = v;
  const looksOf = async (name) => Object.entries(await v.looks()).filter(([k]) => k.startsWith(`${name} `)).map(([, l]) => l);
  const whole = async (name) => (await page.evaluate(() => window.viewer.zoneOf())).find((e) => e.key === key(name)).look;
  await v.fit([-2, 0, -7], [21, 1, 9]);
  await v.hide([16, 0, 4]);
  await v.heights(-1, -0.1, 'all');
  assert.deepEqual([await looksOf('Beside'), await looksOf('Deck'), await v.hidden()], [['hidden', 'hidden'], ['shown', 'shown'], 1]);
  await page.click('#z-show [data-show="both"]');
  assert.deepEqual([await whole('Beside'), await looksOf('Beside'), await whole('Deck')], ['hidden', ['hidden', 'hidden'], 'shown']);
  await page.click('#z-show [data-show="parts"]');
  // the zone taken back: the element whole again, and still hidden; Show all with the zone there
  await v.undo();
  await v.looks();
  assert.deepEqual([await whole('Beside'), await v.hidden()], ['hidden', 1]);
  await v.heights(-1, -0.1, 'all');
  assert.deepEqual(await looksOf('Beside'), ['hidden', 'hidden']);
  await page.click('#vis-all');
  assert.deepEqual([await looksOf('Beside'), await v.hidden()], [['shown', 'shown'], 0]);
  await v.undo();   // Show all
  await v.undo();   // the zone
  await v.undo();   // the Hide
  assert.deepEqual([await v.looks(), await whole('Beside')], [{}, 'shown']);

  // left out by its row in the colour legend
  await page.click('#tb-colour');
  await page.fill('#c-field', 'Category');
  await page.locator('#c-field').press('Enter');
  const row = (name) => page.locator('#c-legend > li', { hasText: name }).locator('input[data-entry]');
  await row('Floors').uncheck();
  assert.equal(await whole('Deck'), 'hidden');
  await v.heights(-1, 1, 'all');
  assert.deepEqual([await looksOf('Column'), await whole('Deck')], [['shown', 'shown'], 'hidden']);
  await v.heights(-0.2, -0.1, 'all');
  await v.heights(-0.3, -0.25, 'all');
  await page.click('#z-list [data-za="remove"]');   // the first, that the floors lay wholly in
  const deck = await looksOf('Deck');
  assert.ok(deck.length > 1 && deck.every((l) => l === 'hidden'), `${deck}`);
  await page.click('#tb-colour');
  assert.equal(await row('Floors').isChecked(), false);
  await row('Floors').check();
  assert.deepEqual([...new Set(await looksOf('Deck'))], ['shown']);
  assert.deepEqual(v.errors(), []);
  await page.close();
});

test('a category unticked in the Files tree hides the parts of its elements too; a hidden part picked in the filter\'s list shows again alone', async () => {
  const v = await open(), { page } = v;
  await v.fit([-2, 0, -7], [21, 1, 9]);
  await v.heights(-1, -0.1, 'all');
  assert.equal((await v.looks())['Deck Zone 1'], 'shown');
  await page.click('#tb-files');
  await page.click('#fl-tab-tree');
  await page.locator('#tree input[aria-label="Show Floors"]').first().uncheck();
  const floors = async () => Object.fromEntries(Object.entries(await v.looks()).filter(([, l]) => l === 'shown'));
  assert.deepEqual(await floors(), {});
  await page.click('#tb-filter');
  await page.locator(`#f-list button[data-k^="${key('Deck')}"]`).first().click();
  assert.equal(Object.keys(await floors()).length, 1);
  assert.deepEqual(v.errors(), []);
  await page.close();
});

// a slab 30 x 20 x 1 m with a pit 4 x 4 m through its middle, its bottom, a floor below and a wall across, each with its own m³
const lay = (g) => { const turn = (a) => a.map((_, i) => (i % 3 === 0 ? a[i] : i % 3 === 1 ? a[i + 1] : -a[i - 1])); return { positions: turn(g.positions), normals: turn(g.normals), indices: g.indices }; };   // (x, y, z) -> (x, z, -y)
const flat = (outline, holes, y0, y1) => lay(prism(outline, holes, y0, y1));
const pitted = (x1 = 30) => [
  { name: 'Slab', category: 'Floors', id: 11, solid: flat(rect(0, 0, x1, 20), [rect(13, 8, 17, 12)], -1, 0), more: { volume_m3: x1 * 20 - 16 } },
  { name: 'Bottom', category: 'Floors', id: 12, solid: flat(rect(13, 8, 17, 12), [], -3, -2), more: { volume_m3: 16 } },
  { name: 'Below', category: 'Floors', id: 13, solid: flat(rect(0, 0, 30, 20), [], -6, -5), more: { volume_m3: 600 } },
  { name: 'Wall', category: 'Walls', id: 14, solid: flat(rect(0, 9.85, 30, 10.15), [], -4.5, -3.5), more: { volume_m3: 9 } },
];
/** What each zone has in all: the card's row, its label, Quantities by zone, and its parts and whole elements one by one; every one of them the same. */
async function totals(v, volumes) {
  const { page } = v;
  await page.evaluate(() => window.viewer.recut());
  await v.card();
  await page.selectOption('#z-labels-what', 'volume');
  await page.locator('#zones button', { hasText: 'Quantities by zone' }).click();
  await page.waitForFunction(() => window.viewer.qto().rows.length > 0);
  const zones = await v.zones(), q = await page.evaluate(() => window.viewer.qto()), at = q.head.indexOf('Volume (m³)');
  await page.click('#q-close');
  await v.card();
  const rows = await page.$$eval('#z-list li .z-tot', (l) => l.map((x) => x.textContent)), labels = await page.evaluate(() => window.viewer.zoneLabels());
  const parts = await page.evaluate(() => window.viewer.parts()), wholes = await page.evaluate(() => window.viewer.zoneOf());
  const each = {}, note = (zone, key, m3) => { (each[key.replace('m1/rooms-', '')] ??= {})[zones.find((z) => z.id === zone)?.name ?? 'none'] = +m3.toFixed(3); };
  for (const p of parts) note(p.zone, p.of, p.volume);
  for (const e of wholes) if (!e.cut) note(e.zone, e.key, volumes[e.key.replace('m1/rooms-', '')]);
  for (const [i, z] of zones.entries()) {
    const sum = Object.values(each).reduce((t, x) => t + (x[z.name] ?? 0), 0), read = (s) => Number(s.match(/([\d.]+) m³/)[1]);
    for (const [what, m3] of [['row', read(rows[i])], ['label', read(labels.find((l) => l.id === z.id).text)], ['Quantities', q.rows.find((r) => r.cells[0] === z.name).cells[at]]]) assert.ok(Math.abs(m3 - sum) < 2e-3, `${z.name}: ${what} ${m3}, its elements ${sum}`);
  }
  for (const [k, m3] of Object.entries(volumes)) assert.ok(Math.abs(Object.values(each[k]).reduce((a, b) => a + b, 0) - m3) < 2e-3, `${k}: ${JSON.stringify(each[k])}`);
  return each;
}

test('a pit on the border of two zones: divided by the line, and the card, the label and Quantities say so; zones saved before that until Edit sketch and Finish; Replace, Undo, Save file', async () => {
  const VOL = { Slab: 584, Bottom: 16, Below: 600, Wall: 9 }, v = await open(pitted()), { page } = v;
  // two lines that stop at the pit, on both sides of it
  const line = async (a, b) => { for (const [x, y] of [a, b]) await page.mouse.click(...await page.evaluate((q) => window.viewer.sketchAt(q), [x - origin[0], y + origin[2]])); await page.keyboard.press('Enter'); };
  await v.card();
  await page.click('#z-sketch');
  await v.click([5, 0, -5]);
  const { origin } = (await page.evaluate(() => window.viewer.sketch())).plane;
  await line([15, 0], [15, 8]);
  await line([15, 12], [15, 20]);
  assert.deepEqual((await page.evaluate(() => window.viewer.sketch())).pieces.map((a) => +a.toFixed(3)), [292, 292]);
  await page.click('#z-form [data-cut="all"]');
  await page.click('#z-form [data-za="finish"]');
  const halves = { Slab: 292, Bottom: 8, Below: 300, Wall: 4.5 }, now = await totals(v, VOL), [a, b] = (await v.zones()).map((z) => z.name);
  assert.deepEqual(now, Object.fromEntries(Object.entries(halves).map(([k, m3]) => [k, { [a]: m3, [b]: m3 }])));
  // a longer slab in a newer version: what it was drawn on goes along to its new end; Undo
  await page.locator(`#z-list .z-name[aria-label="Name of ${a}"]`).fill('Pour A');
  await page.keyboard.press('Enter');
  await page.click('#tb-files');
  await Promise.all([page.waitForEvent('filechooser').then((c) => c.setFiles({ name: 'Yard v2.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(roomsGlb({ elements: pitted(31), name: 'Yard v2' })) })), page.locator('#fl-list li[data-key="m1"] [data-a="replace"]').click()]);
  await page.waitForFunction(() => /v2/.test(window.viewer.models()[0].name));
  const longer = await totals(v, { ...VOL, Slab: 604 });
  assert.deepEqual([longer.Bottom, longer.Below, Object.values(longer.Slab).sort()], [{ 'Pour A': 8, [b]: 8 }, { 'Pour A': 300, [b]: 300 }, [292, 312]]);
  await v.undo();
  await page.waitForFunction(() => !/v2/.test(window.viewer.models()[0].name));
  const again = await totals(v, VOL);
  assert.deepEqual(again.Bottom, { 'Pour A': 8, [b]: 8 });
  // saved and opened again: the same; the file as it was before: the pit cut out of both zones, until Finish
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#tb-save')]);
  const html = String(await downloaded(d)), dir = path.join(path.dirname(app), '..', '..', '..', 'tests', 'out', 'zonepit');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'saved.html'), older = path.join(dir, 'older.html');
  fs.writeFileSync(file, html);
  const s = await open(null, file);
  assert.deepEqual(await totals(s, VOL), again);
  assert.deepEqual(s.errors(), []);
  await s.page.close();
  const tag = /(<script id="pb-zones" type="application\/json">)([^]*?)(<\/script>)/, data = JSON.parse(html.match(tag)[2]);
  for (const z of data.zones) {
    const x = (q) => q[0] + z.plane.origin[0], left = Math.min(...z.outline.map(x)) < 1, o = ([X, Y]) => [X - z.plane.origin[0], Y + z.plane.origin[2]];
    z.outline = (left ? [[0, 0], [15, 0], [15, 8], [13, 8], [13, 12], [15, 12], [15, 20], [0, 20]] : [[15, 0], [30, 0], [30, 20], [15, 20], [15, 12], [17, 12], [17, 8], [15, 8]]).map(o);
  }
  fs.writeFileSync(older, html.replace(tag, (_, x, y, z) => x + JSON.stringify(data).replace(/</g, '\\u003c') + z));
  const w = await open(null, older), was = await totals(w, VOL);
  assert.deepEqual([was.Bottom, was.Below], [{ none: 16 }, { 'Pour A': 292, [b]: 292, none: 16 }], 'as it was saved');
  await w.page.locator('#zones button', { hasText: 'Edit sketch' }).first().click();
  await w.page.click('#z-form [data-za="finish"]');
  assert.deepEqual(await totals(w, VOL), again, 'divided now, each zone with its name');
  await w.undo();
  assert.deepEqual((await totals(w, VOL)).Bottom, { none: 16 });
  // a part hidden before it stays hidden, and each zone is the one its values are kept by
  const ids = (await w.zones()).map((z) => [z.id, z.name]);
  await w.hide([5, 0, -5]);
  assert.equal((await w.looks())['Slab Pour A'], 'hidden');
  await w.card();
  await w.page.locator('#zones button', { hasText: 'Edit sketch' }).first().click();
  await w.page.click('#z-form [data-za="finish"]');
  const looks = await w.looks();
  assert.deepEqual([looks['Slab Pour A'], looks[`Slab ${b}`], looks['Bottom Pour A'], looks[`Bottom ${b}`]], ['hidden', 'shown', 'shown', 'shown']);
  assert.deepEqual((await w.zones()).map((z) => [z.id, z.name]), ids);
  assert.deepEqual([...w.errors(), ...v.errors()], []);
  await w.page.close();
  await page.close();
});
