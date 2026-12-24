// What a Zone holds, written out in full in the page: volume, area, surface and mass in its row, in
// the details panel and in Quantities by zone; densities set in Settings and kept by Save file; a
// number typed on a Zone, or on an Area split at the Zones, shared so that it counts once. Opens
// dist/pb-viewer in headless Chromium. The sums themselves: amounts.test.mjs, outside.test.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { box, roomsGlb } from './rooms-sample.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', '..', 'tests', 'out');
const app = path.join(here, '..', 'dist', 'pb-viewer', 'index.html');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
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
before(async () => { browser = await chromium.launch({ args }); });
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
const area = (v) => `${v.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²`, mass = (v) => `${Math.round(v).toLocaleString('en-GB')} kg`;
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
  assert.deepEqual([(await details()).Surface, (await details()).Mass], ['6.00 m² (computed)', '1,200 kg (1,200 kg/m³)']);
  await pick(page, 'Post');
  assert.deepEqual([(await details()).Surface, (await details()).Mass], ['10.60 m² (computed)', '6,570 kg (2,986 kg/m³)']);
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
  assert.equal((await inZone(page)).Rebar, '1,100 kg');
  assert.equal(await field(page, 'Rebar').inputValue(), '1100');
  await page.click('#z-totals summary');
  await page.check('#z-totals-pick input[value="Rebar"]');
  assert.match(await row(page), / · Rebar 1,100 kg$/);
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
  assert.match(await row(page), / · Rebar 1,040 kg$/, 'the row follows a value typed');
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
  assert.equal(await weight(), '75,000 kg (2,500 kg/m³)');
  await page.click('#settings-toggle');
  await page.click('#densities summary');
  await page.waitForSelector('#dens-list li');   // the browser says it is open a moment after the click
  assert.deepEqual(await page.$$eval('#dens-list li', (l) => l.map((x) => x.dataset.m)), ['Beton C25/30', 'Concrete']);
  await page.locator('#dens-list li[data-m="Concrete"] input').fill('2000');
  await page.locator('#dens-list li[data-m="Concrete"] input').press('Enter');
  assert.equal(await weight(), '74,000 kg (2,467 kg/m³)');
  await page.click('#settings-toggle');
  await zone(page, -1, 0.75);
  assert.match(await row(page), / · Mass 18,500 kg$/);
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
