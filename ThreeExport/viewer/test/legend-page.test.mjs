// The colour legend in the page and the units of Settings: what the viewer works out is written in them, and at
// once when they change; a colour picked, a row unticked and a saved view stay right then, also on a computer
// with other Settings, and what was picked before the legend had units is found again.
// The rows themselves: legend.test.mjs.
//   node build.mjs && node --test test/legend-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open, save } = pages('legend');
before(up);
after(down);

// a hair under 3.6 m³ as a sum gives it, 3.6, and 3.62; 12 and 1.25
const BLOCKS = [['Sum', 3.5999999999999996], ['Plain', 3.6], ['More', 3.62], ['Big', 12], ['Small', 1.25]]
  .map(([name, volume], i) => ({ id: i + 1, name, volume, at: [i * 4, 0, 0], size: [2, 1, 2], params: { 'Tag load': `${(i + 1) * 500} kg` }, numbers: { 'Tag load': (i + 1) * 500 } }));

async function colourBy(s, field, kind = null) {
  s.page.setDefaultTimeout(8000);
  await s.card('colour');
  await s.page.fill('#c-field', field);
  await s.page.press('#c-field', 'Enter');
  if (kind) await s.page.click(`#c-kind button[data-kind="${kind}"]`);
}
/** A unit, or its decimals, chosen in Settings. */
async function unit(page, kind, value, what = 'unit') {
  if (await page.isHidden('#settings')) await page.click('#settings-toggle');
  await page.selectOption(`#set-units select[data-kind="${kind}"][data-what="${what}"]`, value);
}
const legend = (page) => page.$$eval('#c-legend > li', (l) => l.map((li) => li.querySelector('.v').textContent));
const ticks = (page) => page.$$eval('#c-legend > li', (l) => Object.fromEntries(l.map((li) => [li.querySelector('.v').textContent, li.querySelector('input').checked])));
const row = (page, label) => page.locator('#c-legend > li').filter({ has: page.getByText(label, { exact: true }) });
/** Each block's colour and how solid it is drawn, or 'hidden'. */
const drawn = (page) => page.evaluate(async () => {
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return Object.fromEntries(window.viewer.elements().map((e) => [e.type, e.shown ? [e.colours[0], Math.round(100 * (e.drawn[0].alpha ?? 1))] : 'hidden']));
});
const builds = (page) => page.evaluate(() => window.viewer.builds().legends);
const RED = '#c8102e', PALE = 50;
const card = async (page) => { if (await page.isHidden('#colour')) await page.click('#tb-colour'); };
/** A row's tick set. */
async function tick(page, label, on) { await card(page); await row(page, label).locator('input').setChecked(on); }
/** A colour and a transparency picked for a row. */
async function pick(page, label, hex = RED, through = 0) {
  await card(page);
  await row(page, label).locator('button[data-colour]').click();
  await page.click('#cp-t-own');
  await page.fill('#cp-hex', hex);
  if (through) await page.locator('#cp-alpha').fill(String(through));
  await page.keyboard.press('Escape');
}

test('the legend of what the viewer works out is in the units of Settings, and follows them at once: volumes, areas, weights; values and a range', async () => {
  const s = await open([boxes('Blocks', BLOCKS)]), { page } = s;
  await colourBy(s, 'Volume (m³)');
  assert.deepEqual(await legend(page), ['1.25 m³', '3.6 m³', '3.62 m³', '12 m³']);
  const was = await builds(page);
  await unit(page, 'volume', 'dm³');
  assert.deepEqual(await legend(page), ['1250 dm³', '3600 dm³', '3620 dm³', '12000 dm³']);
  await unit(page, 'volume', '1', 'decimals');
  assert.equal(await builds(page), was + 2, 'built once for each change');
  await page.click('#set-reset');
  await unit(page, 'volume', '1', 'decimals');
  assert.deepEqual(await legend(page), ['1.3 m³', '3.6 m³', '12 m³']);
  await page.click('#c-kind button[data-kind="range"]');
  assert.deepEqual(await legend(page), ['1.3 m³', '3.6 m³', '3.6 – 12 m³']);
  await unit(page, 'volume', 'dm³');
  assert.deepEqual(await legend(page), ['1250 dm³', '3600 dm³', '3620 – 12000 dm³']);

  await colourBy(s, 'Mass (kg)', 'values');
  assert.deepEqual(await legend(page), ['3125 kg', '9000 kg', '9050 kg', '30000 kg']);
  await unit(page, 'weight', 't');
  assert.deepEqual(await legend(page), ['3.125 t', '9 t', '9.05 t', '30 t']);
  await colourBy(s, 'Surface (m²)');
  assert.deepEqual(await legend(page), ['16.00 m²']);
  await unit(page, 'area', 'cm²');
  assert.deepEqual(await legend(page), ['160000 cm²']);

  // a File's own numbers: as it writes them, a range in the unit chosen
  await colourBy(s, 'Tag load');
  assert.deepEqual(await legend(page), ['500 kg', '1000 kg', '1500 kg', '2000 kg', '2500 kg']);
  const text = await builds(page);
  await unit(page, 'weight', '1', 'decimals');
  assert.equal(await builds(page), text, 'no legend of a File\'s texts is built for it');
  await page.click('#c-kind button[data-kind="range"]');
  assert.deepEqual(await legend(page), ['0.5 t', '1 t', '1.5 t', '2 – 2.5 t']);
  await page.click('#set-reset');
  assert.deepEqual(await legend(page), ['500 kg', '1000 kg', '1500 kg', '2000 – 2500 kg']);
  await s.close();
});

test('a colour, a transparency and an unticked row stay with their elements when a unit or the decimals change, and in a view and a saved file with other Settings', async () => {
  const s = await open([boxes('Blocks', BLOCKS)]), { page } = s;
  await colourBy(s, 'Volume (m³)');
  await pick(page, '3.6 m³', RED, PALE);
  await tick(page, '12 m³', false);
  const own = (all) => ({ Sum: all.Sum, Plain: all.Plain, Big: all.Big }), right = { Sum: [RED, PALE], Plain: [RED, PALE], Big: 'hidden' };
  assert.deepEqual(own(await drawn(page)), right);
  assert.notEqual((await drawn(page)).More[0], RED);
  await s.card('views');
  await page.fill('#v-name', 'In m³');
  await page.press('#v-name', 'Enter');

  await unit(page, 'volume', 'dm³');
  assert.deepEqual([own(await drawn(page)), await ticks(page)], [right, { '1250 dm³': true, '3600 dm³': true, '3620 dm³': true, '12000 dm³': false }]);
  // three that read the same have one row and its colour; apart again, those picked have it still
  await page.click('#set-reset');
  await unit(page, 'volume', '1', 'decimals');
  assert.deepEqual([await legend(page), own(await drawn(page))], [['1.3 m³', '3.6 m³', '12 m³'], right]);
  await unit(page, 'volume', '3', 'decimals');
  assert.deepEqual([own(await drawn(page)), await ticks(page)], [right, { '1.25 m³': true, '3.6 m³': true, '3.62 m³': true, '12 m³': false }]);
  assert.notEqual((await drawn(page)).More[0], RED);

  // picked while they are one row: all of them, whatever the decimals are later
  await unit(page, 'volume', '1', 'decimals');
  await pick(page, '3.6 m³', '#112233', 20);
  await unit(page, 'volume', 'cm³');
  const three = Object.fromEntries(['Sum', 'Plain', 'More'].map((k) => [k, ['#112233', 80]]));
  const now = await drawn(page);
  assert.deepEqual({ Sum: now.Sum, Plain: now.Plain, More: now.More }, three);
  // solid again, for all of them too
  await page.click('#set-reset');
  await unit(page, 'volume', '1', 'decimals');
  await card(page);
  await row(page, '3.6 m³').locator('button[data-colour]').click();
  await page.locator('#cp-alpha').fill('0');
  await page.keyboard.press('Escape');
  await page.click('#set-reset');
  assert.deepEqual(['Sum', 'Plain', 'More'].map(((all) => (k) => all[k])(await drawn(page))), Array(3).fill(['#112233', 100]));

  // the view, shown in dm³
  await unit(page, 'volume', 'dm³');
  await s.card('views');
  await page.click('#v-list li .v-go');
  assert.deepEqual([own(await drawn(page)), await ticks(page)], [right, { '1250 dm³': true, '3600 dm³': true, '3620 dm³': true, '12000 dm³': false }]);
  const file = await save(page, 'saved.html');
  await s.close();

  // the file on another computer, its Settings as they come, then others
  const o = await open(null, { url: file });
  await o.card('colour');
  assert.deepEqual([own(await drawn(o.page)), await ticks(o.page)], [right, { '1.25 m³': true, '3.6 m³': true, '3.62 m³': true, '12 m³': false }]);
  await unit(o.page, 'volume', 'cm³');
  assert.deepEqual([own(await drawn(o.page)), (await ticks(o.page))['12000000 cm³']], [right, false]);
  await o.close();
});

test('a step of a range keeps its colour and its tick in another unit and in a view, worked out or a File\'s', async () => {
  const s = await open([boxes('Blocks', BLOCKS)]), { page } = s;
  const views = async (field, kind, was, to, now) => {
    await colourBy(s, field, 'range');
    await pick(page, was, RED, PALE);
    await tick(page, was, false);
    const before = await drawn(page);
    await s.card('views');
    await page.fill('#v-name', field);
    await page.press('#v-name', 'Enter');
    await unit(page, kind, to);
    assert.deepEqual([await drawn(page), (await ticks(page))[now]], [before, false], field);
    await tick(page, now, true);
    const back = await drawn(page);
    assert.deepEqual(Object.values(back).filter((x) => x[0] === RED && x[1] === PALE).length, 2, field);
    await s.card('views');
    await page.click('#v-home');
    await page.locator('#v-list li', { hasText: field }).locator('.v-go').click();
    assert.deepEqual([await drawn(page), (await ticks(page))[now]], [before, false], `${field}, its view`);
    await page.click('#set-reset');
    await page.click('#v-home');
  };
  await views('Volume (m³)', 'volume', '3.62 – 12 m³', 'dm³', '3620 – 12000 dm³');
  await views('Tag load', 'weight', '2000 – 2500 kg', 't', '2 – 2.5 t');
  await s.close();
});

test('colours picked before the legend had units are found again: by the bare number, and by a range\'s', async () => {
  const s = await open([boxes('Blocks', BLOCKS)]), { page } = s;
  await page.evaluate(() => {
    localStorage.setItem('rte-colours', JSON.stringify({ 'Volume (m³)': { '3.5999999999999996': '#112233', 12: '#445566', '3.62 – 12': '#778899' }, 'Tag load': { '2,000 – 2,500 kg': '#aabbcc' } }));
    localStorage.setItem('rte-transparency', JSON.stringify({ 'Volume (m³)': { 12: 40 } }));
    localStorage.setItem('rte-units', JSON.stringify({ volume: { unit: 'dm³', decimals: 0 }, weight: { unit: 't', decimals: 3 } }));
  });
  await page.reload();
  await page.setInputFiles('#start-input', [boxes('Blocks', BLOCKS)]);
  await page.waitForFunction(() => window.viewer.models().length === 1, null, { timeout: 30000 });
  await page.waitForSelector('#status', { state: 'hidden' });
  await colourBy(s, 'Volume (m³)');
  const all = await drawn(page);
  assert.deepEqual([all.Sum, all.Plain, all.Big], [['#112233', 100], ['#112233', 100], ['#445566', 60]]);
  await page.click('#c-kind button[data-kind="range"]');
  assert.deepEqual((await drawn(page)).Big, ['#778899', 100]);
  await colourBy(s, 'Tag load', 'range');
  const steps = await drawn(page);
  assert.deepEqual([steps.Big, steps.Small], [['#aabbcc', 100], ['#aabbcc', 100]]);
  await s.close();
});

test('thousands set apart by a File, with the exact number beside them: the right steps and the right unit', async () => {
  const loads = [['950 kg', 950], ['1,234 kg', 1234], ['2\u202f234 kg', 2234], ['12’500 kg', 12500]];
  const s = await open([boxes('Loads', loads.map(([Weight, n], i) => ({ id: i + 1, name: `B${i}`, at: [i * 4, 0, 0], size: [1, 1, 1], params: { Weight }, numbers: { Weight: n } })))]), { page } = s;
  await colourBy(s, 'Weight', 'range');
  assert.deepEqual(await legend(page), ['950 kg', '1234 kg', '2234 kg', '12500 kg']);
  await s.close();
});
