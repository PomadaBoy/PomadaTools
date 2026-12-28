// What a Zone holds, written out in full in the page: volume, area, surface and mass in its row, in
// the details panel and in Quantities by zone; densities set in Settings and kept by Save file; a
// number typed on a Zone, or on an Area split at the Zones, shared so that it counts once. Opens
// dist/pb-viewer in headless Chromium. The sums themselves: amounts.test.mjs, outside.test.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { downloaded, launch } from './browser.mjs';
import { box, roomsGlb } from './rooms-sample.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', '..', 'tests', 'out');
const app = path.join(here, '..', 'dist', 'pb-viewer', 'index.html');
// a pier the zone (up to 4 m) cuts in half; wholly in it: a slab, a beam of steel, a block of no
// known material, a post of concrete in a steel tube beside it (two solids); above it: a roof
const MODEL = [
  { id: 1, name: 'Pier', category: 'Structural Columns', solid: box(0, 0, 0, 1, 8, 1), more: { volume_m3: 8 } },
  { id: 2, name: 'Slab', category: 'Floors', solid: box(3, 0, 0, 6, 0.3, 4), params: { Area: '12 m²' }, numbers: { Area: 12 }, more: { volume_m3: 3.6 } },
  { id: 3, name: 'Beam', category: 'Structural Framing', solids: [[box(8, 0, 0, 8.2, 0.2, 5), 'Čelik S355']], more: { volume_m3: 0.2 } },
  { id: 4, name: 'Block', category: 'Generic Models', solids: [[box(10, 0, 0, 11, 1, 1), 'HI']], more: { volume_m3: 1 } },
  { id: 5, name: 'Post', category: 'Structural Columns', solids: [[box(12, 0, 0, 13, 2, 1), 'Beton'], [box(13, 0, 0, 13.1, 2, 1), 'Čelik S355']], more: { volume_m3: 2.2 } },
  { id: 6, name: 'Roof', category: 'Roofs', solid: box(3, 9, 0, 6, 9.3, 4), more: { volume_m3: 3.6 } },
];
// surfaces by hand: half the pier without the cut, slab, beam, block, post (one shape 1.1 x 2 x 1: the faces between its solids are inside)
const SURFACE = 17 + 28.2 + 4.08 + 6 + 2 * (2.2 + 1.1 + 2), MASS = 4 * 2500 + 3.6 * 2500 + 0.2 * 7850 + 2 * 2500 + 0.2 * 7850;

let browser;
before(async () => { browser = await launch(); });
after(async () => { await browser?.close(); });

async function open({ file = app, model = MODEL, idle = true } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', acceptDownloads: true, locale: 'en-GB' });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  if (!idle) await page.addInitScript(() => { window.requestIdleCallback = () => 0; });
  await page.route(/^https?:/, (route) => route.abort());
  await page.goto(pathToFileURL(file).href);
  if (file === app) await page.setInputFiles('#start-input', [{ name: 'Bridge.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(roomsGlb({ elements: model, name: 'Bridge' })) }]);
  await page.waitForFunction(() => window.viewer.models().length === 1, null, { timeout: 30000 });
  await page.waitForSelector('#status', { state: 'hidden' });
  await page.evaluate(() => window.viewer.recut());
  return { page, close: () => context.close(), errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)) };
}
const card = async (page, name) => { if (await page.isHidden(`#${name}`)) await page.click(`#tb-${name}`); };
async function zone(page, from, to) {
  await card(page, 'zones');
  await page.click('#z-heights');
  await page.fill('#z-from', String(from));
  await page.fill('#z-to', String(to));
  await page.locator('#z-to').press('Enter');
  await page.waitForSelector('#z-list li');
  await page.evaluate(() => window.viewer.recut());
}
const row = (page) => page.textContent('#z-list li .z-tot');
const inZone = (page) => page.$$eval('#panel .z-in table.key tr', (l) => Object.fromEntries(l.map((x) => [x.dataset.t, x.querySelector('td').textContent])));
const area = (v) => `${v.toFixed(2)} m²`, mass = (v) => `${Math.round(v)} kg`;
const pick = async (page, name) => { await card(page, 'filter'); await page.locator('#f-list button', { hasText: name }).first().click(); };
async function param(page, name, kind, unit, value) {
  await page.click('#panel .own [data-own-act="add"]');
  await page.fill('#panel .own-add [name="name"]', name);
  await page.selectOption('#panel .own-add [name="kind"]', kind);
  await page.fill('#panel .own-add [name="unit"]', unit);
  await page.click('#panel .own-add [type="submit"]');
  await type(page, name, value);
}
const field = (page, name) => page.locator(`#panel .own tr[data-name="${name}"] .own-in`);
async function type(page, name, value) { await field(page, name).fill(value); await field(page, name).press('Enter'); }
/** Each element's and part's own values: { 'Slab': {...}, 'Pier~z1': {...}, 'Pier~': {...} }. */
const own = (page) => page.evaluate(() => {
  const all = window.viewer.elements(), of = (k) => all.find((e) => e.key === k).type;
  return Object.fromEntries([...all.map((e) => [e.type, e.own]), ...window.viewer.parts().map((p) => [`${of(p.of)}~${p.zone ?? ''}`, p.own])]);
});

test('a zone says all that is in it: volume, area, surface, mass, and of how many it is not known; a density typed; the element says where its mass is from; Save file keeps it', async () => {
  const { page, close, errors } = await open();
  await zone(page, -1, 4);
  assert.equal(await row(page), `Volume 11 m³ · Area 12.00 m² (4 without) · Surface ${area(SURFACE)} · Mass ${mass(MASS)} (1 without)`);
  await page.click('#z-list [data-za="values"]');
  assert.equal(await page.textContent('#panel .z-in h3'), 'In this zone: 1 part, 4 whole elements');
  assert.deepEqual(await inZone(page), { Volume: '11 m³', Area: '12.00 m² 4 of 5 have none', Surface: area(SURFACE), Mass: `${mass(MASS)} 1 of 5 has none` });

  // Quantities by zone: the same, and what is in no zone
  await page.click('#z-qto');
  const q = await page.evaluate(() => window.viewer.qto());
  assert.deepEqual(q.head, ['Zone', 'Count', 'Volume (m³)', 'Area (m²)', 'Surface (m²)', 'Mass (kg)']);
  const [z1, none, all] = ['Zone 1', '(none)', 'Total'].map((k) => q.rows.find((r) => r.cells[0] === k).cells.slice(1).map((v) => (typeof v === 'number' ? +v.toFixed(2) : v)));
  assert.deepEqual(z1, [5, 11, 12, +SURFACE.toFixed(2), MASS]);
  assert.deepEqual(none, [2, 7.6, null, 17 + 28.2, 7.6 * 2500]);
  assert.deepEqual(all, [7, 18.6, 12, +(SURFACE + 45.2).toFixed(2), MASS + 19000], 'the pier\'s two parts have its whole surface: 34 m²');
  await page.click('#q-close');

  // the density of the material nobody could guess, typed as it is written here
  await page.click('#panel [data-z-dens]');
  assert.ok(await page.isVisible('#densities'));
  const list = () => page.$$eval('#dens-list li', (l) => l.map((x) => [x.dataset.m, x.querySelector('input').value, x.querySelector('input').placeholder, x.className]));
  assert.deepEqual(await list(), [['HI', '', 'none', 'none'], ['Beton', '', '2500', ''], ['Čelik S355', '', '7850', ''], ['Concrete', '', '2500', '']]);
  const density = (m) => page.locator(`#dens-list li[data-m="${m}"] input`);
  await density('HI').fill('heavy');
  await density('HI').press('Tab');
  assert.deepEqual([await density('HI').inputValue(), await page.textContent('#dens-note'), (await list())[0][3]], ['heavy', 'HI: Type a density in kg/m³, as 2500.', 'none'], 'no number: nothing is changed, and it is said');
  await density('HI').fill('1200');
  await density('HI').press('Enter');
  assert.deepEqual((await list())[0], ['HI', '1200', 'none', '']);
  assert.equal((await inZone(page)).Mass, mass(MASS + 1200));
  await density('Concrete').fill('2400');
  await density('Concrete').press('Enter');
  const now = MASS + 1200 - 7.6 * 100;
  assert.equal((await inZone(page)).Mass, mass(now));
  assert.match(await row(page), new RegExp(` · Mass ${mass(now)}$`));
  await page.click('#settings-toggle');

  // the element: its surface and its mass, and by what; two materials: by how much there is of each
  const details = () => page.$$eval('#panel table.key tr', (l) => Object.fromEntries(l.map((x) => [x.querySelector('th').textContent, x.querySelector('.val')?.textContent])));
  await pick(page, 'Block');
  assert.deepEqual([(await details()).Surface, (await details()).Mass], ['6.00 m² (computed)', '1200 kg (1200 kg/m³)']);
  await pick(page, 'Post');
  assert.equal((await details()).Surface, '10.60 m² (computed)');
  assert.match((await details()).Mass, /^6570 kg \(2986\.36\d kg\/m³\)$/);   // (the shares are measured on the shapes: to a millionth)
  await page.keyboard.press('Escape');

  // Save file, opened by someone else: the same mass; empty again: the guess
  await card(page, 'views');
  assert.match(await page.textContent('#v-note'), /zones are not in the file yet|densities are not in the file yet/);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#v-file')]);
  const file = path.join(out, 'zone-totals.html');
  await dl.saveAs(file);
  assert.deepEqual(errors(), []);
  await close();
  const again = await open({ file });
  await card(again.page, 'zones');
  assert.match(await row(again.page), new RegExp(` · Mass ${mass(now)}$`));
  await again.page.click('#settings-toggle');
  await again.page.click('#densities summary');
  await again.page.locator('#dens-list li[data-m="Concrete"] input').fill('');
  await again.page.locator('#dens-list li[data-m="Concrete"] input').press('Enter');
  assert.match(await row(again.page), new RegExp(` · Mass ${mass(MASS + 1200)}$`));
  assert.deepEqual(again.errors(), []);
  await again.close();
});

test('what is typed in a density stays there when the list is drawn again: a number not finished, with the cursor in it, and a text refused, in red with its message', async () => {
  const { page, close, errors } = await open();
  await page.click('#settings-toggle');
  await page.click('#densities summary');
  await page.waitForSelector('#dens-list li');
  const density = (m) => page.locator(`#dens-list li[data-m="${m}"] input`);
  const list = () => page.$$eval('#dens-list li', (l) => l.map((x) => [x.dataset.m, x.querySelector('input').value, x.querySelector('input').getAttribute('aria-invalid') === 'true']));
  const typing = () => page.evaluate(() => { const f = document.activeElement; return [f.closest('#dens-list li')?.dataset.m, f.selectionStart]; });
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('rte-densities')));
  // a file with materials of its own: the list is drawn again, with rows above and below the one typed in
  let files = 1;
  const add = async (...materials) => {
    const elements = materials.map((m, i) => ({ id: i + 1, name: m, category: 'Floors', solids: [[box(20 * files, 0, 3 * i, 20 * files + 1, 1, 3 * i + 1), m]], more: { volume_m3: 1 } }));
    await page.setInputFiles('#fl-input', [{ name: `More ${files}.glb`, mimeType: 'model/gltf-binary', buffer: Buffer.from(roomsGlb({ elements, name: `More ${files}` })) }]);
    await page.waitForFunction((n) => window.viewer.models().length === n, ++files);
    await page.waitForSelector(`#dens-list li[data-m="${materials[0]}"]`);
  };

  await density('Beton').pressSequentially('24');
  await page.keyboard.press('ArrowLeft');
  await add('AA', 'Beton B', 'Stone');   // (AA is no known material: it goes to the top)
  assert.deepEqual(await list(), [['AA', '', false], ['HI', '', false], ['Beton', '24', false], ['Beton B', '', false], ['Čelik S355', '', false], ['Concrete', '', false], ['Stone', '', false]]);
  assert.deepEqual(await typing(), ['Beton', 1], 'the cursor is where it was');
  await page.keyboard.press('End');
  await page.keyboard.type('00');
  await page.keyboard.press('Tab');
  assert.equal((await list())[2][1], '2400');
  assert.deepEqual((await typing())[0], 'Beton B', 'Tab goes on to the next');
  assert.equal((await kept()).Beton, 2400, 'and it was taken');

  await density('HI').fill('heavy');
  await density('HI').press('Tab');
  const said = 'HI: Type a density in kg/m³, as 2500.';
  assert.equal(await page.textContent('#dens-note'), said);
  await add('AB');
  assert.deepEqual((await list()).slice(0, 3), [['AA', '', false], ['AB', '', false], ['HI', 'heavy', true]]);
  assert.equal(await page.textContent('#dens-note'), said);
  // another refused as well, and then put right: the first is still in red, and it says so again
  await density('AA').fill('light');
  await density('AA').press('Tab');
  assert.equal(await page.textContent('#dens-note'), 'AA: Type a density in kg/m³, as 2500.');
  await density('AA').fill('700');
  await density('AA').press('Tab');
  assert.deepEqual([await page.textContent('#dens-note'), (await list()).find(([m]) => m === 'HI')], [said, ['HI', 'heavy', true]]);
  // a number not finished there, then: the same
  await density('HI').fill('12');
  await add('AC');
  assert.deepEqual((await list()).find(([m]) => m === 'HI').slice(0, 2), ['HI', '12']);
  await page.keyboard.type('00');
  await page.keyboard.press('Enter');
  assert.deepEqual((await list()).find(([m]) => m === 'HI'), ['HI', '1200', false]);
  assert.equal(await page.textContent('#dens-note'), '');
  assert.deepEqual(await kept(), { Beton: 2400, AA: 700, HI: 1200 });
  assert.deepEqual(errors(), []);
  await close();
});

test('a set of bars has the volume its file gives, not that of its shape (drawn with the ribs): the same in the details, Mass, a zone and Quantities, and its parts add up to it', async () => {
  // 100 bars of 20 mm, 10 m high, drawn 23 mm thick (here as one square bar of the same section)
  const list = 100 * 10 * Math.PI * 0.02 ** 2 / 4, side = Math.sqrt(100 * Math.PI * 0.023 ** 2 / 4), kg = list * 7850;
  const { page, close, errors } = await open({ model: [
    { id: 1, name: 'Bars', category: 'Structural Rebar', solids: [[box(0, 0, 0, side, 10, side), 'Armatura B500B']], more: { volume_m3: +list.toFixed(9) } },
    { id: 2, name: 'Slab', category: 'Floors', solid: box(3, 20, 0, 6, 20.3, 4), more: { volume_m3: 3.6 } },
  ] });
  const details = () => page.$$eval('#panel table.key tr', (l) => Object.fromEntries(l.map((x) => [x.querySelector('th').textContent, x.querySelector('.val')?.textContent])));
  await pick(page, 'Structural Rebar');
  assert.deepEqual([(await details()).Volume, (await details()).Mass], ['0.314 m³', '2466 kg (7850 kg/m³)']);
  await page.keyboard.press('Escape');

  await zone(page, -1, 4);   // four tenths of them
  assert.match(await row(page), new RegExp(`^Volume 0\\.126 m³ .* · Mass ${mass(0.4 * kg)}$`));
  const parts = await page.evaluate(() => window.viewer.parts().map((p) => [p.zone, p.volume]));
  assert.equal(parts.length, 2);
  const inIt = parts.find(([z]) => z)[1], rest = parts.find(([z]) => !z)[1];
  assert.ok(Math.abs(inIt - 0.4 * list) < 1e-6 && Math.abs(inIt + rest - list) < 1e-8, `${inIt} + ${rest} of ${list}`);

  await page.click('#z-list [data-za="values"]');
  await page.click('#z-qto');
  const q = await page.evaluate(() => window.viewer.qto()), col = (name) => q.head.indexOf(name);
  const cells = (k) => { const c = q.rows.find((r) => r.cells[0] === k).cells; return [c[col('Volume (m³)')], c[col('Mass (kg)')]]; };
  for (const [name, share] of [['Zone 1', 0.4], ['(none)', 0.6]]) {
    const [v, m] = cells(name), slab = name === 'Zone 1' ? 0 : 3.6;
    assert.ok(Math.abs(v - slab - share * list) < 1e-5 && Math.abs(m - slab * 2500 - share * kg) < 0.1, `${name}: ${v} m³, ${m} kg`);
  }
  assert.deepEqual(errors(), []);
  await close();
});

test('a number typed on a zone is all of the zone\'s: shared by volume, once in every total; a price is on each; its own wins', async () => {
  const { page, close, errors } = await open();
  await zone(page, -1, 4);
  await page.click('#z-list [data-za="values"]');
  await param(page, 'Rebar', 'number', 'kg', '1100');
  await param(page, 'Price', 'number', '€', '80');
  let v = await own(page);
  assert.deepEqual(v['Pier~z1'], { Rebar: '400 kg', Price: '80 €' });
  assert.deepEqual([v.Slab.Rebar, v.Beam.Rebar, v.Block.Rebar, v.Post.Rebar], ['360 kg', '20 kg', '100 kg', '220 kg']);
  assert.deepEqual([v['Pier~'], v.Pier, v.Roof], [{}, {}, {}], 'what is not in it has none');
  assert.equal((await inZone(page)).Rebar, '1100 kg');
  assert.equal(await field(page, 'Rebar').inputValue(), '1100');
  await page.click('#z-totals summary');
  await page.check('#z-totals-pick input[value="Rebar"]');
  assert.match(await row(page), / · Rebar 1100 kg$/);
  await page.click('#z-qto');
  const total = (name) => page.evaluate((n) => { const q = window.viewer.qto(); return q.rows.at(-1).cells[q.head.indexOf(n)]; }, name);
  assert.equal(await total('Rebar (kg)'), 1100);
  await type(page, 'Rebar', '1000');
  assert.equal((await own(page))['Pier~z1'].Rebar, '364 kg');
  assert.equal(await total('Rebar (kg)'), 1000, 'the exact shares added up, not 364 + 327 + 18.2 + 91 + 200');
  await type(page, 'Rebar', '1100');
  await page.click('#q-close');

  // in the details of what takes it, and one with a number of its own
  await pick(page, 'Slab');
  assert.equal(await field(page, 'Rebar').getAttribute('placeholder'), '360 kg (shared) · Zone 1');
  assert.equal(await field(page, 'Price').getAttribute('placeholder'), '80 € · from Zone 1');
  await type(page, 'Rebar', '300');
  v = await own(page);
  assert.deepEqual([v.Slab.Rebar, v.Beam.Rebar], ['300 kg', '20 kg']);
  assert.match(await row(page), / · Rebar 1040 kg$/, 'the row follows a value typed');
  await page.click('#panel .own tr[data-name="Rebar"] [data-own-act="clear"]');
  assert.equal((await own(page)).Slab.Rebar, '360 kg');

  // the zone moved off the slab: the others share it all; gone: nobody has it
  await zone(page, 20, 21);
  await card(page, 'zones');
  await page.locator('#z-list li').first().locator('[data-za="remove"]').click();
  await page.evaluate(() => window.viewer.recut());
  assert.deepEqual((await own(page)).Slab, {});
  assert.deepEqual(errors(), []);
  await close();
});

test('a Revit slab with layers: its materials with how much of each, those inside too, its mass, their densities in Settings, a part\'s share', async () => {
  const layers = { 'Beton C25/30': 28, Concrete: 2 };
  const { page, close, errors } = await open({ model: [{ id: 1, name: 'Slab', category: 'Floors', solid: box(0, 0, 0, 10, 3, 1), more: { volume_m3: 30, materialVolumes: layers } }] });
  await pick(page, 'Slab');
  const materials = () => page.$$eval('#panel .mats li', (l) => l.map((x) => x.querySelector('.val').textContent));
  const weight = () => page.$$eval('#panel table.key tr', (l) => l.find((x) => x.querySelector('th').textContent === 'Mass')?.querySelector('.val').textContent);
  assert.deepEqual(await materials(), ['Concrete · 2 m³', 'Beton C25/30 · 28 m³ (inside)']);
  assert.equal(await weight(), '75000 kg (2500 kg/m³)');
  await page.click('#settings-toggle');
  await page.click('#densities summary');
  await page.waitForSelector('#dens-list li');   // the browser says it is open a moment after the click
  assert.deepEqual(await page.$$eval('#dens-list li', (l) => l.map((x) => x.dataset.m)), ['Beton C25/30', 'Concrete']);
  await page.locator('#dens-list li[data-m="Concrete"] input').fill('2000');
  await page.locator('#dens-list li[data-m="Concrete"] input').press('Enter');
  assert.equal(await weight(), '74000 kg (2466.667 kg/m³)');
  await page.click('#settings-toggle');
  await zone(page, -1, 0.75);
  assert.match(await row(page), / · Mass 18500 kg$/);
  await pick(page, '· Zone 1');
  assert.deepEqual(await materials(), ['Concrete · 0.5 m³', 'Beton C25/30 · 7 m³ (inside)']);
  assert.deepEqual(errors(), []);
  await close();
});

test('a number on an area split at the zones is shared by area', async () => {
  const { page, close, errors } = await open({ model: undefined });
  await zone(page, 0, 1.5);
  await zone(page, 1.5, 2.2);
  await page.click('#tb-areas');
  await page.click('#a-split');
  const click = async () => { const [x, y] = await page.evaluate(() => window.viewer.project([0.5, 0.5, 0])); await page.waitForTimeout(420); await page.mouse.move(x, y); await page.mouse.click(x, y); };
  await click();
  await page.waitForFunction(() => window.viewer.areas().length === 3);
  await page.keyboard.press('Escape');
  await click();
  await page.click('#a-split-these');   // whole, a number on it, split again
  await param(page, 'Paint', 'number', 'kg', '318');
  await page.click('#a-split-these');
  await page.waitForFunction(() => window.viewer.areas().length === 3);
  const pieces = await page.evaluate(() => window.viewer.areas()), all = pieces.reduce((n, a) => n + a.net, 0);
  assert.deepEqual(pieces.map((a) => a.zone), ['Zone 1', 'Zone 2', null]);
  for (const a of pieces) assert.ok(Math.abs(parseFloat(a.own.Paint) - (318 * a.net) / all) <= 0.5, `${a.zone}: ${a.own.Paint} of ${a.net} of ${all} m²`);
  await page.click('#a-qto');
  await page.waitForFunction(() => window.viewer.qto().rows.length > 0);
  await page.locator('#panel .own tr[data-name="Paint"] th').hover();
  await page.click('#panel .own tr[data-name="Paint"] th [data-a="qto"]');
  const q = await page.evaluate(() => window.viewer.qto());
  assert.equal(q.rows.at(-1).cells[q.head.indexOf('Paint (kg)')], 318, 'once in the total');
  assert.deepEqual(errors(), []);
  await close();
});

test('the surfaces are worked out while the page is idle, of a file added later too; asked for before that, they are there all the same', async () => {
  const v = await open();
  try {
    const { page } = v, done = (n) => page.waitForFunction((n) => { const { surfaces, lod } = window.viewer.stats(); return surfaces.done === n && surfaces.pending === 0 && lod.done; }, n);
    await done(MODEL.length);
    await page.setInputFiles('#fl-input', [{ name: 'Next.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(roomsGlb({ elements: MODEL.slice(0, 2), name: 'Next' })) }]);
    await page.waitForFunction(() => window.viewer.models().length === 2);
    await done(MODEL.length + 2);
    assert.deepEqual(v.errors(), []);
  } finally { await v.close(); }
  // no idle time at all: a zone at once
  const w = await open({ idle: false });
  try {
    await zone(w.page, -1, 4);
    assert.equal((await w.page.evaluate(() => window.viewer.stats().surfaces.done)), 0);
    assert.match(await row(w.page), new RegExp(`Surface ${area(SURFACE)}`));
  } finally { await w.close(); }
});

// a zone up to 4 m halves the pier; slab and beam lie wholly in it; the roof is in none
const load = (id, name, solid, volume, params) => ({ id, name, category: 'Generic Models', solid, params: Object.fromEntries(Object.entries(params).map(([k, [t]]) => [k, t])), numbers: Object.fromEntries(Object.entries(params).map(([k, [, n]]) => [k, n])), more: { volume_m3: volume } });
const LOADS = [
  load(1, 'Pier', box(0, 0, 0, 1, 8, 1), 8, { 'Crane load': ['25 kN', 25], Fill: ['40 ft³', 40], Strap: ['10 lbs', 10], Odd: ['3 kN', 3], Pour: ['8 m3', 8] }),
  load(2, 'Slab', box(3, 0, 0, 6, 0.3, 4), 3.6, { 'Crane load': ['7.25 kN', 7.2468], Fill: ['5 CF', 5], Strap: ['4 lb', 4], Odd: ['20 kg', 20], Pour: ['3.6 m³', 3.6] }),
  load(3, 'Beam', box(8, 0, 0, 8.2, 0.2, 5), 0.2, { 'Crane load': ['1,250 kN', 1250], Fill: ['2 ft3', 2], Strap: ['1 lbs', 1], Odd: ['1 kN', 1], Outside: ['4 kN', 4], Line: ['6’500 kN', 6500], Pour: ['0.2 m3', 0.2] }),
  load(4, 'Roof', box(3, 9, 0, 6, 9.3, 4), 3.6, { 'Crane load': ['9.125 kN', 9.125], Outside: ['3 kg', 3], Pour: ['3.6 m³', 3.6] }),
];
test('numbers in kN, lb and ft³ are added up in their own unit, the same in the zone\'s row, in its Values and in Quantities by zone; kN and kg under one name are said', async () => {
  const { page, close, errors } = await open({ model: LOADS });
  await zone(page, -1, 4);
  const want = { 'Crane load': '1269.747 kN', Fill: '27 ft³', Strap: '10 lb', Odd: 'in different units', Outside: 'in different units', Line: '6500 kN', Pour: '7.8 m³' };
  await page.click('#z-totals summary');
  for (const n of ['Volume', 'Area', 'Surface', 'Mass']) if (await page.isVisible(`#z-totals-pick input[value="${n}"]`)) await page.uncheck(`#z-totals-pick input[value="${n}"]`);
  for (const n of Object.keys(want)) await page.check(`#z-totals-pick input[value="${n}"]`);
  assert.deepEqual((await row(page)).split(' · ').sort(), Object.entries(want).map(([k, t]) => `${k} ${t}`).sort());
  await page.click('#z-list [data-za="values"]');
  await page.click('#panel .z-in details summary');
  assert.deepEqual(await page.$$eval('#panel .z-in details tr', (l) => Object.fromEntries(l.map((x) => [x.dataset.t, x.querySelector('td').textContent]))), want);
  // Quantities by zone: the numbers in the cells, the units in the head
  await page.click('#z-qto');
  const table = () => page.evaluate(() => {
    const text = (l) => [...l].map((x) => x.textContent), head = text(document.querySelectorAll('#q-table thead th button'));
    const cells = text([...document.querySelectorAll('#q-table tbody tr')].find((tr) => tr.cells[0].textContent === 'Zone 1').cells);
    return Object.fromEntries(head.map((h, i) => [h, cells[i]]));
  });
  const q = await table();
  assert.deepEqual([q['Crane load (kN)'], q['Fill (ft³)'], q['Strap (lb)'], q['Line (kN)'], Number(q['Pour (m³)'])], ['1269.747', '27', '10', '6500', 7.8]);
  assert.ok('Odd' in q && 'Outside' in q, 'no unit in the head, no sum');
  assert.deepEqual(await page.$$eval('#q-cols .q-warn', (l) => l.map((x) => [x.closest('.q-chip').querySelector('span').textContent, x.textContent])), [['Odd', 'mixed units'], ['Outside', 'mixed units']]);
  await page.click('#q-close');

  // an own number in kN set on the zone: all of it, once
  await param(page, 'Prop load', 'number', 'kN', '12.5');
  assert.match((await inZone(page))['Prop load'], /^12\.50* kN$/);
  assert.deepEqual(errors(), []);
  await close();
});

test('m³ beside m3 in Quantities: one column in m³, a formula too, in CSV as well; in dm³ after Settings', async () => {
  const { page, close, errors } = await open({ model: LOADS });
  await page.click('#tb-qto');
  await page.fill('#q-col-add', 'Pour');
  await page.press('#q-col-add', 'Enter');
  const heads = () => page.$$eval('#q-table thead th button', (l) => l.map((x) => x.textContent)), total = () => page.$$eval('#q-table tfoot td', (l) => l.map((x) => x.textContent));
  const at = async (name) => (await total())[(await heads()).indexOf(name)];
  assert.equal(await at('Pour (m³)'), '15.4');
  assert.equal(await page.isVisible('#q-cols .q-warn'), false);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#q-csv')]);
  const csv = String(await downloaded(dl)).split('\r\n');
  assert.ok(csv[0].split(',').includes('Pour (m³)') && csv.some((l) => /^Total.*,15\.4/.test(l)), csv.join('\n'));
  await page.click('#settings-toggle');
  await page.selectOption('#set-units select[data-kind="volume"][data-what="unit"]', 'dm³');
  assert.equal(await at('Pour (dm³)'), '15400');
  assert.deepEqual(errors(), []);
  await close();
});
