// The Mass in the details: the one Quantities has, at once after an own Mass or Weight is typed, cleared,
// imported or taken back, with the keyboard and what is typed staying in its field; and "shared" at a Part's.
//   node build.mjs && node --test test/massrow-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pages } from './boxes-page.mjs';

const { dir, up, down, boxes, open } = pages('massrow');
before(up);
after(down);

const WALLS = [
  { id: 1, name: 'wall', at: [0, 0, 0], size: [1, 2, 2] },   // 4 m³ of concrete: 10000 kg
  { id: 2, name: 'column', at: [6, 0, 0], size: [1, 2, 1] },
  { id: 3, name: 'panel', at: [12, 0, 0], size: [1, 2, 2], volume: null, material: 'Something' },   // no volume: no mass
  { id: 4, name: 'plate', at: [18, 0, 0], size: [1, 2, 2], params: { Weight: '300 kg' }, numbers: { Weight: 300 } },
];
/** The Mass in the details; null when there is no such row. */
const mass = (page) => page.evaluate(() => document.querySelector('#panel table.key tr[data-f="Mass (kg)"] .val')?.textContent ?? null);
const labels = (page) => page.$$eval('#panel table.key tr[data-f] th', (l) => l.map((x) => x.textContent));
const undo = (page) => page.keyboard.press('Control+z');
const field = (page, name) => page.locator(`#panel .own tr[data-name="${name}"] .own-in`);

test('an own Mass typed, cleared or taken back: the Mass in the details is the new one at once, as in Quantities', async () => {
  const s = await open([boxes('Mass', WALLS)]), { page } = s;
  await s.clickAt([0.5, 2, 1]);
  assert.equal(await mass(page), '10000 kg (2500 kg/m³)');
  await s.own('Tezina', '1234', { kind: 'number', unit: 'kg' });
  assert.equal(await mass(page), '1234 kg');
  assert.equal((await s.table(['Type'], ['Mass (kg)'])).find((r) => r[0] === 'wall')[1], 1234);
  await page.click('#q-close');
  // what its buttons go by is the new one too
  assert.equal(await page.getAttribute('#panel tr[data-f="Mass (kg)"]', 'data-v'), '1234');
  await page.evaluate(() => document.activeElement?.blur());
  await page.click('#panel .own tr[data-name="Tezina"] .own-clear');
  assert.equal(await mass(page), '10000 kg (2500 kg/m³)');
  await undo(page);
  assert.equal(await mass(page), '1234 kg');
  await undo(page);
  assert.equal(await mass(page), '10000 kg (2500 kg/m³)');
  // in t; a text that says its unit; one without a unit is not the wall's mass
  await undo(page);
  await s.own('Mass', '1.2', { kind: 'number', unit: 't' });
  assert.equal(await mass(page), '1200 kg');
  await page.evaluate(() => document.activeElement?.blur());
  await undo(page);
  await undo(page);
  await s.own('Mass', '1234 kg');
  assert.equal(await mass(page), '1234 kg');
  await s.type('Mass', '1234');
  assert.equal(await mass(page), '10000 kg (2500 kg/m³)');
  // renamed, it is its mass no more, nor before
  await s.type('Mass', '99 kg');
  assert.equal(await mass(page), '99 kg');
  await page.click('#panel [data-own-act="manage"]');
  await page.fill('#own-name-0', 'Poids');
  await page.press('#own-name-0', 'Enter');
  assert.equal(await mass(page), '10000 kg (2500 kg/m³)');
  await s.close();
});

test('an element with no mass gets the row in its place when one is typed, and loses it when that is cleared', async () => {
  const s = await open([boxes('None', WALLS), boxes('Other', [{ id: 9, name: 'far', at: [0, 0, 20], size: [1, 1, 1] }])]), { page } = s;
  await s.clickAt([12.5, 2, 1]);
  const was = await labels(page);
  assert.deepEqual([await mass(page), was.includes('Mass'), was.at(-1)], [null, false, 'File']);
  await s.own('Mass', '55', { kind: 'number', unit: 'kg' });
  assert.equal(await mass(page), '55 kg');
  const at = was.indexOf('Surface') + 1;
  assert.deepEqual(await labels(page), [...was.slice(0, at), 'Mass', ...was.slice(at)]);
  await page.click('#panel .own tr[data-name="Mass"] .own-clear');
  assert.deepEqual([await mass(page), await labels(page)], [null, was]);
  await s.close();
});

test('imported and taken back: the Mass in the details goes along', async () => {
  const s = await open([boxes('Import', WALLS)]), { page } = s;
  await s.clickAt([0.5, 2, 1]);
  await s.own('Mass', null, { kind: 'number', unit: 'kg' });
  const table = path.join(dir, 'mass.csv');
  fs.writeFileSync(table, 'Element ID;Mass\n1;777\n2;5\n');
  const [pick] = await Promise.all([page.waitForEvent('filechooser'), page.click('#panel [data-own-act="import"]')]);
  await pick.setFiles(table);
  await page.click('[data-oi="go"]');
  assert.equal(await mass(page), '777 kg');
  await undo(page);
  assert.equal(await mass(page), '10000 kg (2500 kg/m³)');
  await s.close();
});

test('typing goes on: Tab from the Mass to the next field, over the buttons between; what is typed there, its place and the keyboard stay; a row\'s button takes the click right after', async () => {
  const s = await open([boxes('Tab', WALLS)], { viewport: { width: 1300, height: 560 } }), { page } = s;
  await s.clickAt([0.5, 2, 1]);
  await s.own('Mass', null, { kind: 'number', unit: 'kg' });
  await s.own('Pour', 'first');
  const scroll = () => page.evaluate(() => document.querySelector('#panel .p-body').scrollTop);
  await field(page, 'Mass').click();
  const from = await scroll();
  await page.keyboard.type('1234');
  const on = () => page.evaluate(() => (document.activeElement.matches('.own-in') ? document.activeElement.closest('tr').dataset.name : document.activeElement.closest('.own') ? 'a button' : 'out of the group'));
  const way = [];
  while (way.at(-1) !== 'Pour' && way.length < 8) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(40);   // the group is drawn again after the field was left
    way.push(await on());
  }
  assert.deepEqual([way.at(-1), way.includes('out of the group')], ['Pour', false], way.join(', '));
  await page.keyboard.press('End');
  await page.keyboard.type(' floor');
  await page.waitForTimeout(100);
  assert.deepEqual([await mass(page), await on(), await field(page, 'Pour').inputValue(), await field(page, 'Mass').inputValue(), await scroll()], ['1234 kg', 'Pour', 'first floor', '1234', from]);
  assert.deepEqual(await s.values(), { 'm1/u-1': { Mass: '1234 kg', Pour: 'first' } }, 'not taken yet');
  await page.keyboard.press('Enter');
  assert.deepEqual(await s.values(), { 'm1/u-1': { Mass: '1234 kg', Pour: 'first floor' } });
  // the click that leaves the field, on the row that changes with it
  await field(page, 'Mass').fill('500');
  await page.hover('#panel tr[data-f="Mass (kg)"]');
  await page.click('#panel tr[data-f="Mass (kg)"] [data-a="qto"]');
  assert.equal(await mass(page), '500 kg');
  assert.ok((await page.evaluate(() => window.viewer.qto())).head.some((h) => /^Mass/.test(h)), 'the column was added');
  await s.close();
});

test('a Part says that its Mass is shared, as its Volume does; not one typed on it; a Zone\'s own Mass reaches the details of its Part at once', async () => {
  const s = await open([boxes('Part', WALLS)]), { page } = s;
  await s.heights(1, 5);
  await s.look([0, 0, 0], [1, 2, 2]);
  await s.clickAt([0.5, 2, 1]);
  const volume = () => page.textContent('#panel tr[data-f="Volume (m³)"] .val');
  assert.deepEqual([await volume(), await mass(page)], ['2 m³ (shared)', '5000 kg (shared, 2500 kg/m³)']);
  await s.own('Mass', '321', { kind: 'number', unit: 'kg' });
  assert.equal(await mass(page), '321 kg');
  await page.click('#panel .own tr[data-name="Mass"] .own-clear');
  assert.equal(await mass(page), '5000 kg (shared, 2500 kg/m³)');
  // all of the Zone's, by volume: 2 m³ of the 2 + 1 + 2 + 2 there
  await page.click('#z-list li [data-za="values"]');
  await s.type('Mass', '700');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  assert.match(await mass(page), /^200 kg \(shared\)$/);
  await s.close();
});

test('a Part whose File gives a mass, or that takes its Element\'s own one, says it is shared too', async () => {
  const s = await open([boxes('Given', WALLS)]), { page } = s;
  await s.look([18, 0, 0], [19, 2, 2]);
  await s.clickAt([18.5, 2, 1]);
  assert.equal(await mass(page), '300 kg');
  await page.keyboard.press('Escape');
  await s.look([0, 0, 0], [1, 2, 2]);
  await s.clickAt([0.5, 2, 1]);
  await s.own('Mass', '1000', { kind: 'number', unit: 'kg' });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await s.heights(1, 5);
  await s.look([0, 0, 0], [1, 2, 2]);
  await s.clickAt([0.5, 2, 1]);
  assert.equal(await mass(page), '500 kg (shared)');
  await page.keyboard.press('Escape');
  await s.look([18, 0, 0], [19, 2, 2]);
  await s.clickAt([18.5, 2, 1]);
  assert.equal(await mass(page), '150 kg (shared)');
  await s.close();
});
