// Numbers in the page (README, Numbers): what is typed in the fields, read the same way in each, and
// what is refused, said with how to write it; what is written, the same in every region, and read back
// as it was. Opens dist/pb-viewer in headless Chromium.
// The reading and the writing itself: units.test.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { build } from 'esbuild';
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
  assert.deepEqual(await rule('eq', '1,234.5 m³'), ['0 of 3 elements', 'Two decimal signs. Write 1234.5 m³.', refused[2]]);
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

const REGIONS = ['en-US', 'de-DE', 'sr-Latn-RS', 'fr-FR', 'de-CH'];

test('in every region: what is written is the same, and is read back as the same number, for each kind and unit', async () => {
  const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
  const code = `import * as U from './units.js'; import { cellText, toCsv, decimalSeparator, compileFormula } from './qto.js'; import { parseValue, valueText } from './ownparams.js';
    import { testRule } from './filter.js'; import { colourScheme } from './colour.js'; import { stationName, stationsOf } from './stations.js';
    Object.assign(window, { U, cellText, toCsv, decimalSeparator, compileFormula, parseValue, valueText, testRule, colourScheme, stationName, stationsOf });`;
  const { outputFiles: [{ text }] } = await build({ stdin: { contents: code, resolveDir: src }, bundle: true, write: false, format: 'iife' });
  const all = await Promise.all(REGIONS.map(async (locale) => {
    const context = await browser.newContext({ locale }), page = await context.newPage();
    await page.addScriptTag({ content: text });
    const r = await page.evaluate(() => {
      const said = [], wrong = [], near = (a, b, tol) => a != null && Math.abs(a - b) <= tol + 1e-9 * Math.abs(b);
      const check = (what, back, v, tol) => { said.push(what); if (!near(back, v, tol)) wrong.push([what, back, v]); };
      const VALUES = [0.0215, 1.5, 12.5, 1234.567, 1500, 98765.4321, 1234567.891];
      for (const [kind, list] of Object.entries(U.UNITS)) for (const [unit, size, places] of list) {
        U.setUnit(kind, unit);
        const own = { kind: 'number', unit }, tol = 0.5001 * 10 ** -places;
        for (const v of VALUES) {
          const shown = U.fmt(kind, v), inIt = U.inUnit(kind, v);
          if (kind === 'length') { check(shown, U.readLength(shown), v, tol * size); check(U.lenN(v), U.readLength(U.lenN(v)), v, tol * size); check(U.lenExact(v), U.readLength(U.lenExact(v)), v, 0); }
          if (kind === 'area') { check(shown, U.readArea(shown), v, tol * size); check(U.areaInput(v), U.readArea(U.areaInput(v)), v, 0); }
          check(shown, parseValue(own, shown).value, inIt, tol);                                  // an own parameter's
          const cell = cellText(inIt, { places });                                                // Quantities
          check(cell, parseValue(own, cell).value, inIt, tol);
          check(cell, compileFormula(cell).evaluate(() => 0), inIt, tol);
          const kept = valueText(own, inIt);
          check(kept, parseValue(own, kept).value, inIt, 0);
          // a rule with what is shown finds the element that has it
          if (!testRule({ params: { P: shown } }, { name: 'P', op: 'eq', value: shown }) || !testRule({ params: { P: shown } }, { name: 'P', op: 'ge', value: cell }) || testRule({ params: { P: shown } }, { name: 'P', op: 'gt', value: cell })) wrong.push(['a rule', shown]);
        }
        U.resetUnits();
      }
      for (const v of [2500, 1.5, 7850.125]) check(U.density(v), U.readDensity(U.density(v)), v, 0);
      for (const v of [12.5, -30, 1234.567]) check(U.angle(v), U.readAngle(U.angle(v)), v, 0);
      for (const v of [1260, 1287.5, 12345.678, -50]) check(stationName(v), stationsOf(stationName(v))?.[0], v, 0);
      said.push(U.metres(4812345.678), ...colourScheme(['1234.5 kg', '2500 kg', '12000 kg', '1500000 kg'], 'range').entries.map((e) => e.label), ...colourScheme(['2026-12-10', '2027-01-05'], 'range', { dates: true }).entries.map((e) => e.label));
      const csv = toCsv({ head: [{ label: 'V', kind: 'value', places: 2 }], rows: [{ cells: [1234.5] }] }).trim().split('\r\n')[1];
      return { said, wrong, csv, sign: decimalSeparator() };
    });
    await context.close();
    return r;
  }));
  REGIONS.forEach((locale, i) => {
    assert.deepEqual(all[i].wrong, [], locale);
    assert.deepEqual(all[i].said, all[0].said, `${locale} writes as en-US does`);
  });
  assert.ok(all[0].said.length > 500 && all[0].said.every((t) => !/\d[,'’\s]\d/.test(t)), 'nothing sets thousands apart');
  assert.deepEqual(all.map((r) => [r.sign, r.csv]), [['.', '1234.50'], [',', '1234,50'], [',', '1234,50'], [',', '1234,50'], ['.', '1234.50']], 'the CSV alone has the region\'s sign');
});

test('in every region the page shows the same: details, Quantities, the legend, zones, the limit of a clash check; the table of how numbers are written', async () => {
  const seen = await Promise.all(REGIONS.map(async (locale) => {
    const { page, close, errors } = await open([glb(MODEL, 'Decks')], { units: MM, locale });
    const out = {};
    await page.click('#tb-qto');
    await page.fill('#q-col-add', 'Mass (kg)');
    await page.press('#q-col-add', 'Enter');
    out.quantities = await page.$$eval('#q-table tfoot td.num', (l) => l.map((x) => x.textContent));
    await page.click('#q-close');
    await card(page, 'colour');
    await page.fill('#c-field', 'Volume');
    await page.press('#c-field', 'Enter');
    await page.click('#c-kind button[data-kind="range"]');
    out.legend = await page.$$eval('#c-legend .v', (l) => l.map((x) => x.textContent));
    await card(page, 'zones');
    await page.click('#z-heights');
    out.heights = [await page.inputValue('#z-from'), await page.inputValue('#z-to')];
    await page.fill('#z-from', '0');
    await page.fill('#z-to', '1 500');
    await page.click('#z-form button[type="submit"]');
    await page.waitForFunction(() => window.viewer.zones().zones.length === 1);
    await page.evaluate(() => window.viewer.recut());
    out.zone = [await page.textContent('#z-list .z-what > span'), await page.textContent('#z-list li .z-tot')];
    await page.click('#tb-clashes');
    await page.waitForSelector('#cl-limit');
    await page.fill('#cl-limit', '1500 mm');
    await page.press('#cl-limit', 'Tab');
    await page.selectOption('#cl-form [data-side="a"] [data-src]', { index: 0 });   // the form made again
    out.limit = await page.inputValue('#cl-limit');
    await page.press('#cl-limit', 'Tab');
    out.limitAgain = await page.inputValue('#cl-limit');
    await page.click('#settings-toggle');
    await page.click('#numbers summary');
    out.table = await page.$$eval('#numbers table', (l) => l.map((t) => t.rows.length));
    assert.deepEqual(errors(), []);
    await close();
    return out;
  }));
  assert.deepEqual(seen[0], {
    quantities: ['3', '3246.5', '8116250.0'], legend: ['12 m³', '1235 m³', '2000 m³'], heights: ['0', '500'], zone: ['Heights 0 to 1500 mm', seen[0].zone[1]], limit: '1500 mm', limitAgain: '1500 mm', table: [7, 12],
  });
  assert.match(seen[0].zone[1], /^Volume 3246\.5 m³ · .* · Mass 8116250 kg$/);
  REGIONS.forEach((locale, i) => assert.deepEqual(seen[i], seen[0], locale));
});

test('colours picked for a range when its steps were named 1,500 – 2,000 are found again, those a view has too', async () => {
  const { page, close, errors } = await open([glb(MODEL, 'Decks')]);
  await page.evaluate(() => {
    localStorage.setItem('rte-colours', JSON.stringify({ Volume: { '1,235 m³': '#112233', '2.000 m³': '#445566', '12 m³': '#778899' } }));
    localStorage.setItem('rte-transparency', JSON.stringify({ Volume: { '1,235 m³': 40 } }));
  });
  await page.reload();
  await page.setInputFiles('#start-input', [glb(MODEL, 'Decks')]);
  await page.waitForFunction(() => window.viewer.models().length === 1, null, { timeout: 30000 });
  await page.waitForSelector('#status', { state: 'hidden' });
  await card(page, 'colour');
  await page.fill('#c-field', 'Volume');
  await page.press('#c-field', 'Enter');
  await page.click('#c-kind button[data-kind="range"]');
  assert.deepEqual(await page.evaluate(() => window.viewer.elements().map((e) => e.colours[0])), ['#778899', '#112233', '#445566']);
  assert.deepEqual(await page.evaluate(() => [JSON.parse(localStorage.getItem('rte-colours')), JSON.parse(localStorage.getItem('rte-transparency'))]),
    [{ Volume: { '12 m³': '#778899', '1235 m³': '#112233', '2000 m³': '#445566' } }, { Volume: { '1235 m³': 40 } }]);
  assert.deepEqual(errors(), []);
  await close();
});

test('Filter on value with a File\'s own text: the text is found, and it is said when others are equal as a number; Set value shows what was read', async () => {
  const own = (id, name, x, text, v) => ({ id, name, category: 'Floors', solid: box(x, 0, 0, x + 1, 0.5, 4), params: { Area: text }, numbers: { Area: v } });
  const { page, close, errors } = await open([glb([own(1, 'A', 0, '1,234.5 m²', 1234.5), own(2, 'B', 2, '1,234.5 m²', 1234.5), own(3, 'C', 4, '7 m²', 7)], 'Decks')]);
  await card(page, 'filter');
  await page.click('#f-add');
  const rule = async (value) => {
    await page.fill('.rule .r-name', 'Area');
    await page.fill('.rule .r-val', value);
    await page.selectOption('.rule .r-op', 'eq');
    return [await page.textContent('#f-count'), await page.textContent('.rule .r-unread')];
  };
  assert.deepEqual(await rule('1,234.5 m²'), ['2 of 3 elements', ''], 'a File writes it so: nothing to say');
  await card(page, 'files');
  await page.setInputFiles('#fl-input', [glb([own(4, 'D', 6, '1234.50 m²', 1234.5)], 'Others')]);
  await page.waitForFunction(() => window.viewer.models().length === 2);
  await card(page, 'filter');
  assert.deepEqual(await rule('1,234.5 m²'), ['2 of 4 elements', 'Only this very text is found. For the number write 1234.5 m².']);
  assert.deepEqual(await rule('1234.5 m²'), ['3 of 4 elements', '']);
  // Set value: a number in another unit, as it was read
  await page.setInputFiles('#oi-input', { name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from('Element ID,Cover (m)\r\n3,0.05\r\n') });
  await page.click('#own-import [data-oi="go"]');
  await page.click('#own-import [data-oi="close"]');
  await page.click('#f-set');
  await page.fill('#fs-in', '30 mm');
  await page.click('#fs-go');
  assert.equal(await page.inputValue('#fs-in'), '0.03');
  await page.fill('#fs-in', '1.500,5');
  await page.click('#fs-go');
  assert.equal(await page.textContent('#fs-note'), 'Cover: Two decimal signs. Write 1500.5.');
  assert.deepEqual(errors(), []);
  await close();
});
