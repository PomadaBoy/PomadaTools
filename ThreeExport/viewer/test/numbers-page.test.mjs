// Numbers in the page (README, Numbers): what is typed in the fields, read the same way in each, and
// what is refused, said with how to write it. Opens dist/pb-viewer in headless Chromium.
// The reading and the writing itself: units.test.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { box, roomsGlb } from './rooms-sample.mjs';

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'pb-viewer', 'index.html');
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const glb = (elements, name) => ({ name: `${name}.glb`, mimeType: 'model/gltf-binary', buffer: Buffer.from(roomsGlb({ elements, name })) });
const slab = (id, name, x, w, v) => ({ id, name, category: 'Floors', solid: box(x, 0, 0, x + w, 0.5, 4), params: { Volume: `${v} m³`, Mark: `P${id}` }, numbers: { Volume: v }, more: { volume_m3: v } });
const MODEL = [slab(1, 'Deck A', 0, 6, 12), slab(2, 'Deck B', 8, 10, 1234.5), slab(3, 'Deck C', 20, 4, 2000)];

let browser;
before(async () => { browser = await chromium.launch({ args }); });
after(async () => { await browser?.close(); });

async function open(files, { units = null, locale = 'en-GB' } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 }, reducedMotion: 'reduce', locale, acceptDownloads: true });
  const page = await context.newPage(), errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.setDefaultTimeout(10000);
  await page.route(/^https?:/, (route) => route.abort());
  await page.addInitScript((kept) => { window.showSaveFilePicker = undefined; if (kept) localStorage.setItem('rte-units', JSON.stringify(kept)); }, units);
  await page.goto(pathToFileURL(app).href);
  await page.setInputFiles('#start-input', files);
  await page.waitForFunction((n) => window.viewer.models().length === n, files.length, { timeout: 30000 });
  await page.waitForSelector('#status', { state: 'hidden' });
  return { page, close: () => context.close(), errors: () => errors.filter((e) => !/fonts\.googleapis|ERR_FAILED|net::/.test(e)) };
}
const card = async (page, name) => { if (await page.isHidden(`#${name}`)) await page.click(`#tb-${name}`); };
const type = async (page, field, text) => { await page.fill(field, text); await page.press(field, 'Enter'); };
const red = (page, field) => page.getAttribute(field, 'aria-invalid');
const MM = { length: { unit: 'mm', decimals: 0 } };

test('a density typed: 1.500 is 1.5; one that is refused changes nothing, stays in its field in red, and it is said how to write it', async () => {
  const { page, close, errors } = await open([glb(MODEL, 'Decks')]);
  await page.click('#settings-toggle');
  await page.click('#densities summary');
  const field = '#dens-list li[data-m="Concrete"] input', note = () => page.textContent('#dens-note');
  await page.waitForSelector(field);
  for (const [text, said] of [['1.500,5', 'Concrete: Two decimal signs. Write 1500.5.'], ['12 37', 'Concrete: Not one number. Write it without spaces, as 1500.'], ['heavy', 'Concrete: Type a density in kg/m³, as 2500.'], ['-3', 'Concrete: A density is not less than 0.'],
    ['40000', 'Concrete: A density is 30000 kg/m³ at most.'], ['5 kg', 'Concrete: “5 kg” is no density: write it in kg/m³, t/m³ or g/cm³.']]) {
    await type(page, field, text);
    assert.deepEqual([await note(), await page.inputValue(field), await red(page, field)], [said, text, 'true']);
  }
  await type(page, field, '1.500');
  assert.deepEqual([await note(), await page.inputValue(field), await red(page, field)], ['', '1.5', null]);
  await type(page, field, '2.4 t/m³');
  assert.equal(await page.inputValue(field), '2400');
  await type(page, field, '1.500,5');
  await type(page, field, '');
  assert.deepEqual([await note(), await page.inputValue(field), await red(page, field)], ['', '', null], 'empty is the guess again');
  assert.deepEqual(errors(), []);
  await close();
});

test('a filter rule with a number that is refused finds nothing and says why, in the panel and in the top bar; a saved view brings it back saying so', async () => {
  const { page, close, errors } = await open([glb(MODEL, 'Decks')]);
  await card(page, 'filter');
  await page.click('#f-add');
  const rule = async (op, value) => {
    await page.fill('.rule .r-name', 'Volume');
    await page.fill('.rule .r-val', value);
    await page.selectOption('.rule .r-op', op);   // taken at once
    return [await page.textContent('#f-count'), await page.isVisible('.rule .r-unread') ? await page.textContent('.rule .r-unread') : '', await page.textContent('#vis-text')];
  };
  assert.deepEqual(await rule('gt', '1 200'), ['2 of 3 elements', '', 'Filter: 2 of 3']);
  assert.deepEqual(await rule('gt', '1.500'), ['3 of 3 elements', '', 'Filter: 3 of 3']);
  const refused = ['0 of 3 elements', 'Two decimal signs. Write 1234.5.', 'Filter: 0 of 3, a rule can’t be read'];
  assert.deepEqual(await rule('ge', '1.234,5'), refused);
  assert.deepEqual(await rule('eq', '1.234,5 m³'), ['0 of 3 elements', 'Two decimal signs. Write 1234.5 m³.', refused[2]]);
  assert.deepEqual(await rule('eq', '1234.5 m³'), ['1 of 3 elements', '', 'Filter: 1 of 3']);
  assert.deepEqual(await rule('contains', '1.234,5'), ['0 of 3 elements', '', 'Filter: 0 of 3']);
  await rule('ge', '1.234,5');
  await card(page, 'views');
  await page.fill('#v-name', 'Big ones');
  await page.press('#v-name', 'Enter');
  await page.click('#v-home');
  assert.equal(await page.isVisible('#vis-text'), false);
  await page.click('#v-list li .v-go');
  assert.equal(await page.textContent('#vis-text'), refused[2], 'said without the Filter panel open');
  // the same as a side of a clash check
  await page.click('#tb-clashes');
  await page.waitForSelector('#cl-form');
  assert.match(await page.textContent('#cl-form .cl-side[data-side="a"]'), /A rule of its filter can’t be read: Volume ≥ 1\.234,5\. Two decimal signs\. Write 1234\.5\./);
  await page.click('#cl-go');
  assert.equal(await page.textContent('#cl-note'), 'Nothing is on side A. A rule of its filter can’t be read: Volume ≥ 1.234,5. Two decimal signs. Write 1234.5.');
  assert.deepEqual(errors(), []);
  await close();
});

test('lengths in mm: 1.500 is a millimetre and a half, in each field; what is refused is said, and a field that stays shows what was read', async () => {
  const { page, close, errors } = await open([glb(MODEL, 'Decks'), glb([slab(9, 'Pier', 40, 2, 3)], 'Piers')], { units: MM });
  // a File moved
  await card(page, 'files');
  await page.click('#fl-list li:nth-child(2) button[data-a="move"]');
  const x = '#fl-list .fl-move input[data-axis="0"]', turn = '#fl-list .fl-move input[data-rotate]', move = () => page.click('#fl-list .fl-move button[data-a="apply"]');
  await page.fill(x, '1.500,5');
  await move();
  assert.deepEqual([await page.textContent('#fl-note'), await red(page, x)], ['Two decimal signs. Write 1500.5.', 'true']);
  await page.fill(x, 'far');
  await move();
  assert.equal(await page.textContent('#fl-note'), 'Type how far to move it in millimetres, as 2500.');
  await page.fill(x, '1.500');
  await page.fill(turn, '12 37');
  await move();
  assert.equal(await page.textContent('#fl-note'), 'Not one number. Write it without spaces, as 1500.');
  await page.fill(turn, '12,500');
  await move();
  await page.waitForFunction((f) => document.querySelector(f)?.value === '1.5', x);
  assert.equal(await page.inputValue(turn), '12.5');

  // Zones: heights, every so far
  await card(page, 'zones');
  await page.click('#z-heights');
  const note = () => page.textContent('#z-note');
  for (const [from, said] of [['1.500,5', 'Two decimal signs. Write 1500.5.'], ['low', 'Type two different heights in millimetres, as 0 and 2500.']]) {
    await page.fill('#z-from', from);
    await page.click('#z-form button[type="submit"]');
    assert.equal(await note(), said);
  }

  // the limit of a clash check: as it was typed, not rounded to whole millimetres
  await page.click('#tb-clashes');
  await page.waitForSelector('#cl-limit');
  const limit = async (text) => { await page.fill('#cl-limit', text); await page.press('#cl-limit', 'Tab'); return [await page.inputValue('#cl-limit'), await page.textContent('#cl-note')]; };
  assert.deepEqual(await limit('12.500'), ['12.5 mm', '']);
  assert.deepEqual(await limit('1.500,5'), ['1.500,5', 'Two decimal signs. Write 1500.5.']);
  assert.deepEqual(await limit('1 500'), ['1500 mm', '']);
  assert.deepEqual(await limit('deep'), ['deep', 'Type a length such as 10 mm, or 4.5 m.']);
  await limit('0,5 m');
  await page.selectOption('#cl-form [data-side="a"] [data-src]', 'all');   // the form made again
  assert.equal(await page.inputValue('#cl-limit'), '500 mm');
  assert.deepEqual(errors(), []);
  await close();
});

test('the cuts: a side moved and the box turned by what is typed; what is refused is said beside it', async () => {
  const { page, close, errors } = await open([glb(MODEL, 'Decks')]);
  await page.evaluate(() => window.viewer.fitBox([-4, -6, -6], [30, 8, 14]));
  await page.waitForTimeout(60);
  await page.mouse.click(...(await page.evaluate(() => window.viewer.project([13, 0.5, 2]))));
  await page.click('#pick .pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  await card(page, 'cuts');
  const turn = '#cut-list [data-turn]', note = () => page.textContent('#cut-note'), angle = () => page.evaluate(() => window.viewer.state().cuts.boxAngle);
  await type(page, turn, '12.500');
  assert.deepEqual([await page.inputValue(turn), Math.round(await angle() * 1e6) / 1e6, await note()], ['12.5', 12.5, '']);
  await type(page, turn, '1.234,5');
  assert.deepEqual([await red(page, turn), await note(), Math.round(await angle() * 1e6) / 1e6], ['true', 'Two decimal signs. Write 1234.5.', 12.5]);
  await type(page, turn, 'left');
  assert.equal(await note(), 'Type the turn in degrees, as 12.5.');
  await type(page, turn, '0');
  assert.deepEqual([await red(page, turn), await note()], [null, '']);
  await page.click('#cuts h2');
  await page.keyboard.press('Escape');   // nothing selected: its bubble would lie on the arrow
  await page.evaluate(() => window.viewer.fitBox([-4, -6, -6], [30, 8, 14]));
  await page.waitForTimeout(450);
  const top = (await page.evaluate(() => window.viewer.handles())).find((h) => h.axis === 'y' && h.side === 'max');
  await page.mouse.click(...top.at);
  await type(page, '#cut-move input', '1.500,5');
  assert.equal(await page.textContent('#cut-move .own-note'), 'Two decimal signs. Write 1500.5.');
  await type(page, '#cut-move input', 'up');
  assert.equal(await page.textContent('#cut-move .own-note'), 'Type how far in metres, as 2.5.');
  await page.fill('#cut-move input', '1');
  assert.equal(await page.textContent('#cut-move .own-note'), '');
  await page.press('#cut-move input', 'Enter');
  assert.equal(await page.locator('#cut-move').count(), 0);
  assert.deepEqual(errors(), []);
  await close();
});

test('a table imported: cells that can\'t be read are counted before they are left out; a column of 1,500 alone says how it is read', async () => {
  const { page, close, errors } = await open([glb(MODEL, 'Decks')]);
  const bring = async (csv) => {
    await page.setInputFiles('#oi-input', { name: 'pours.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.waitForSelector('#own-import [data-oi="go"]');
    return page.$$eval('#oi-body .oi-reads', (l) => l.map((p) => p.textContent));
  };
  // as Excel writes a CSV of cells shown with thousands
  assert.deepEqual(await bring('Unique ID,Pour (m³),Load (kg)\r\nrooms-Deck A,"1,500","1,250"\r\nrooms-Deck B,"1,234.5",12\r\nrooms-Deck C,12.5,\r\n'), [
    'Pour (m³): 2 values can’t be read, such as “1,500”: they stay out. It can be 1500 or 1.5. Write 1500 or 1.5, or import the Excel file (.xlsx) itself.',
    'Load (kg): “1,250” is read as 1.25. If it is 1250, write 1250, or import the Excel file (.xlsx) itself.']);
  await page.click('#own-import [data-oi="go"]');
  await page.waitForSelector('#own-import [data-oi="go"]', { state: 'detached' });
  assert.match(await page.textContent('#oi-note'), /2 values in Pour could not be read, such as “1,500”: left out\./);
  assert.deepEqual(await page.evaluate(() => window.viewer.elements().map((e) => e.own)), [{ Load: '1.25 kg' }, { Load: '12 kg' }, { Pour: '12.5 m³' }]);
  await page.click('#own-import [data-oi="close"]');
  assert.deepEqual(await bring('Unique ID,Pour (m³)\r\nrooms-Deck A,1500\r\nrooms-Deck B,1234.5\r\n'), []);
  assert.deepEqual(errors(), []);
  await close();
});
