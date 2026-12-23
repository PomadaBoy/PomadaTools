// Own values that go into a bill of quantities stay in it: an own parameter renamed that is in the
// Zones' Totals, a Zone renamed that has a colour, a table back with two Versions of a File open, and
// what is said of values on Parts when a File is replaced.
//   node build.mjs && node --test test/ownstays-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { xlsx } from '../src/xlsx.js';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open } = pages('ownstays');
before(up);
after(down);

// two walls the zone cuts in half (9 and 3.6 m³), a block of 2 m³ wholly in it
const PARTS = [{ id: 1, name: 'WallA', at: [0, 0, 0], size: [10, 3, 0.3] }, { id: 2, name: 'WallB', at: [0, 0, 5], size: [4, 3, 0.3] }, { id: 3, name: 'Low', category: 'Floors', at: [0, 0, 10], size: [2, 1, 1] }];

test('an own parameter picked in Totals and renamed stays in the zones\' rows and in Quantities by zone; Undo too', async () => {
  const s = await open([boxes('Totals', PARTS)]), { page } = s;
  await s.heights(0, 1.5);
  await page.click('#z-list [data-za="values"]');
  await s.own('Steel', '830', { kind: 'number', unit: 'kg' });
  await page.click('#z-totals summary');
  for (const n of ['Volume', 'Area', 'Surface', 'Mass']) if (await page.locator(`#z-totals-pick input[value="${n}"]`).count()) await page.uncheck(`#z-totals-pick input[value="${n}"]`);
  await page.check('#z-totals-pick input[value="Steel"]');
  const row = async () => (await page.locator('#z-list li .z-tot').allTextContents()).join(), picked = () => page.textContent('#z-totals-what');
  const byZone = async () => {
    await page.click('#z-qto');
    const head = await page.evaluate(() => window.viewer.qto().head), rows = await s.rows();
    await page.click('#q-close');
    return [head.slice(2), rows.map((r) => [r[0], r[2]])];
  };
  assert.deepEqual([await row(), await picked()], ['Steel 830 kg', 'Steel']);

  await page.click('#panel .own [data-own-act="manage"]');
  await page.fill('#panel .own-manage li[data-name="Steel"] .own-rename', 'Rebar');
  await page.press('#panel .own-manage li[data-name="Steel"] .own-rename', 'Enter');
  assert.deepEqual([await row(), await picked()], ['Rebar 830 kg', 'Rebar']);
  assert.deepEqual(await byZone(), [['Rebar (kg)'], [['Zone 1', 830], ['(none)', null], ['Total', 830]]]);

  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  assert.deepEqual([await row(), await picked()], ['Steel 830 kg', 'Steel']);
  assert.deepEqual(await byZone(), [['Steel (kg)'], [['Zone 1', 830], ['(none)', null], ['Total', 830]]]);
  await s.close();
});

test('a zone renamed keeps the colour and the transparency picked for it, in a saved view too; the next zone of its old name gets neither; Undo gives them back', async () => {
  const s = await open([boxes('Pours', PARTS)]), { page } = s;
  const picked = () => page.evaluate(() => { const c = window.viewer.state().colour; return [c.picked, c.transparency]; });
  const kept = () => page.evaluate(() => ['rte-colours', 'rte-transparency'].map((k) => JSON.parse(localStorage.getItem(k) ?? '{}').Zone ?? {}));
  const view = () => page.evaluate(() => { const c = window.viewer.viewStates()[0].colour; return [c.colours, c.transparency]; });
  const undo = async () => { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Control+z'); await s.settled(); };
  await s.heights(0, 1);
  await s.card('colour');
  await page.click('#c-quick [data-field="Zone"]');
  await page.locator('#c-legend li', { hasText: 'Zone 1' }).locator('button[data-colour]').click();
  await page.locator('#cp-alpha').fill('40');
  await page.click('#cp-grid button:nth-child(3)');   // (closes the picker)
  const colour = (await picked())[0]['Zone 1'];
  assert.match(colour, /^#[0-9a-f]{6}$/);
  const of = (name) => [{ [name]: colour }, { [name]: 40 }];
  assert.deepEqual(await picked(), of('Zone 1'));
  await s.card('views');
  await page.fill('#v-name', 'pours');
  await page.press('#v-name', 'Enter');

  await s.rename('Zone 1', 'Pour 1');
  assert.deepEqual([await picked(), await kept(), await view()], [of('Pour 1'), of('Pour 1'), of('Pour 1')]);
  await s.heights(1, 2);
  await s.rename('Zone 2', 'Zone 1');
  assert.deepEqual([await picked(), await kept()], [of('Pour 1'), of('Pour 1')], 'the next Zone 1 has a colour of its own');
  await undo();
  await undo();
  await undo();
  assert.deepEqual([await picked(), await kept(), await view()], [of('Zone 1'), of('Zone 1'), of('Zone 1')]);

  // renamed, removed, and both taken back before the elements are cut again: still its own
  await s.rename('Zone 1', 'Pour 1');
  await page.locator('#z-list li').first().locator('[data-za="remove"]').click();
  await s.settled();
  await page.evaluate(() => { document.activeElement?.blur(); for (let i = 0; i < 2; i++) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })); });
  await s.settled();
  assert.deepEqual([await picked(), await kept()], [of('Zone 1'), of('Zone 1')]);

  // the saved view shown (its colours, not the browser's), then renamed: they follow as well
  await s.card('views');
  await page.click('#v-list [data-a="go"]');
  await s.rename('Zone 1', 'Deck');
  assert.deepEqual([await picked(), await view()], [of('Deck'), of('Deck')]);
  await s.close();
});

test('two Versions of a File open: a table of every element comes back by Import, each value on the element it came from', async () => {
  const s = await open([boxes('Bridge v1', PARTS), boxes('Bridge v2', PARTS)]), { page } = s;
  const sum = () => page.textContent('#own-import .oi-sum');
  const bring = async (name, lines) => { await page.setInputFiles('#oi-input', [{ name, mimeType: 'text/csv', buffer: Buffer.from(lines.join('\r\n')) }]); await page.waitForSelector('#own-import .oi-sum'); };
  await s.heights(0, 1.5);   // (the walls' parts have a row each)
  await s.table(['File', 'Category'], ['Volume (m³)']);
  await page.check('#q-itemize');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#q-csv')]);
  const lines = fs.readFileSync(await file.path(), 'utf8').trim().split('\r\n'), sep = lines[0].includes(';') ? ';' : ',';
  // a value for each row that says where it is from: its file and what it is
  const cells = lines.map((l) => l.split(sep)), head = cells[0], at = (r, h) => r[head.indexOf(h)];
  const mine = (r) => (at(r, 'Unique ID') ? `${at(r, 'File')} ${at(r, 'Element ID')}` : '');
  await bring('filled.csv', lines.map((l, i) => `${l}${sep}${i ? mine(cells[i]) : 'From'}`));
  assert.match(await sum(), /^10 rows match elements\. Empty cells/);
  await page.click('#own-import [data-oi="go"]');
  const from = (v, n) => ({ [`m${n}/u-1~z1`]: { From: `${v} 1 · Zone 1` }, [`m${n}/u-1~`]: { From: `${v} 1 · (no zone)` }, [`m${n}/u-2~z1`]: { From: `${v} 2 · Zone 1` }, [`m${n}/u-2~`]: { From: `${v} 2 · (no zone)` }, [`m${n}/u-3`]: { From: `${v} 3` } });
  assert.deepEqual(await s.values(), { ...from('Bridge v1', 1), ...from('Bridge v2', 2) });

  // the Excel file too
  const [book1] = await Promise.all([page.waitForEvent('download'), page.click('#q-xlsx')]);
  await page.setInputFiles('#oi-input', [{ name: 'table.xlsx', mimeType: 'application/octet-stream', buffer: fs.readFileSync(await book1.path()) }]);
  await page.waitForFunction(() => document.querySelector('#oi-file').textContent === 'table.xlsx' && document.querySelector('#own-import .oi-sum'));
  assert.match(await sum(), /^10 rows match elements\. Empty cells/);

  // a table that can't tell them apart: refused, and why; the one with a key comes in
  await bring('older.csv', ['Unique ID,Checked', 'u-3,yes', 'u-1,yes', 'm2/u-3,yes']);
  assert.match(await sum(), /^1 row matches an element\. 2 rows have a Unique ID that more than one element has \(two versions of a file, or a link placed twice\): give them an Element key, as the Quantities file of every element has now\./);
  await bring('numbers.csv', ['Element ID,Checked', '3,yes']);
  assert.match(await sum(), /^0 rows match elements\. 1 row has an Element ID that more than one element has \(two files\): give it a Unique ID, or an Element key\.$/);
  await bring('elsewhere.csv', ['Element key,Checked', 'm7/u-3,yes']);
  assert.match(await sum(), /^0 rows match elements\. 1 row has an Element key of another scene that more than one element here fits: give it the one from this scene\.$/);
  // own parameters from a file with their values: the same
  const book = xlsx({ sheets: [{ name: 'Own parameters', rows: [['Name', 'Kind'], ['From', 'Text']] }, { name: 'Values', rows: [['Unique ID', 'From'], ['u-3', 'here'], ['u-1', 'there'], ['m2/u-3', 'second']] }] });
  await page.setInputFiles('#oi-input', [{ name: 'own.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(book) }]);
  await page.waitForSelector('#own-import .oi-params');
  assert.equal(await sum(), '1 own parameter in the file. Values: 1 row matches an element of this model, 2 unclear (a Unique ID that more than one element has).');

  // one Version alone: the table as it always was
  await page.click('#oi-close');
  await s.card('files');
  await page.click('#fl-list li:nth-child(2) [data-a="remove"]');
  await s.settled();
  const [alone] = await Promise.all([page.waitForEvent('download'), page.click('#q-csv')]);
  assert.deepEqual(fs.readFileSync(await alone.path(), 'utf8').trim().split('\r\n')[0].split(sep), head.filter((h) => h !== 'Element key'));
  await s.close();
});

test('two Versions opened again in the other order: the table\'s File says which is which, and each value is on its own', async () => {
  const v1 = boxes('Deck v1', PARTS), v2 = boxes('Deck v2', PARTS);
  const table = async (s, group) => {
    await s.table(group, []);
    if (!(await s.page.isChecked('#q-itemize'))) await s.page.check('#q-itemize');
    const [d] = await Promise.all([s.page.waitForEvent('download'), s.page.click('#q-csv')]);
    return fs.readFileSync(await d.path(), 'utf8').trim().split('\r\n');
  };
  const one = await open([v1, v2]);
  const lines = await table(one, ['Category']), sep = lines[0].includes(';') ? ';' : ',', head = lines[0].split(sep);
  assert.deepEqual(head, ['Category', 'Element ID', 'Unique ID', 'Element key', 'File']);
  const grouped = await table(one, ['File']);
  assert.deepEqual(grouped[0].split(sep), ['File', 'Element ID', 'Unique ID', 'Element key'], 'one File column');
  await one.close();
  const filled = (list) => list.map((l, i) => `${l}${sep}${i ? l.match(/Deck v\d/)?.[0] ?? '' : 'From'}`).join('\r\n');
  for (const list of [lines, grouped]) {
    const s = await open([v2, v1]), { page } = s;
    await page.setInputFiles('#oi-input', [{ name: 'filled.csv', mimeType: 'text/csv', buffer: Buffer.from(filled(list)) }]);
    await page.waitForSelector('#own-import .oi-sum');
    assert.match(await page.textContent('#own-import .oi-sum'), /^6 rows match elements\. Empty cells/);
    await page.click('#own-import [data-oi="go"]');
    const from = (n, v) => Object.fromEntries([1, 2, 3].map((id) => [`m${n}/u-${id}`, { From: v }]));
    assert.deepEqual(await s.values(), { ...from(1, 'Deck v2'), ...from(2, 'Deck v1') });
    await s.close();
  }
});

test('Replace: the note counts the parts with own values that are no longer there, those of an element that left the zone too; Undo brings them back', async () => {
  const s = await open([boxes('Old', PARTS)]), { page } = s;
  const note = () => page.textContent('#fl-note'), said = (re) => page.waitForFunction((t) => new RegExp(t).test(document.querySelector('#fl-note').textContent), re);
  const replace = async (file) => {
    await s.card('files');
    const [pick] = await Promise.all([page.waitForEvent('filechooser'), page.click('#fl-list li:first-child [data-a="replace"]')]);
    await pick.setFiles(file);
    await said('^Replaced');
  };
  await s.heights(0, 1.5);
  await s.look([0, 0, 0], [10, 3, 11]);
  // values on both parts of WallA, on the lower part of WallB, and on the block
  const rows = ['Element key,Pour', 'm1/u-1~z1,A1', 'm1/u-1~,A2', 'm1/u-2~z1,B1', 'm1/u-3,L'];
  await page.setInputFiles('#oi-input', [{ name: 'pours.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.join('\r\n')) }]);
  await page.waitForSelector('#own-import .oi-sum');
  await page.click('#own-import [data-oi="go"]');
  await page.click('#oi-close');
  const was = { 'm1/u-1~z1': { Pour: 'A1' }, 'm1/u-1~': { Pour: 'A2' }, 'm1/u-2~z1': { Pour: 'B1' }, 'm1/u-3': { Pour: 'L' } };
  assert.deepEqual(await s.values(), was);

  // WallA is gone with its two parts; WallB stands above the zone now, so it is not cut; the block stays
  await replace(boxes('New', [{ ...PARTS[1], at: [0, 2, 5] }, PARTS[2], { id: 4, name: 'WallC', at: [0, 0, 15], size: [4, 1, 0.3] }]));
  await s.settled();   // (which parts of WallB are still there, once it is cut)
  assert.equal(await note(), 'Replaced “Old” with “New”: 2 kept, 1 new, 1 no longer there (3 parts with own parameter values, which Save file leaves out). Undo');
  assert.deepEqual(await s.values(), { 'm1/u-3': { Pour: 'L' } });
  await page.click('#fl-note button.link');
  await said('^Back to');
  await s.settled();
  assert.deepEqual([await note(), await s.values()], ['Back to “Old”: 2 kept, 1 new, 1 no longer there.', was]);

  // an element with a value and a part of another
  await replace(boxes('Next', [{ ...PARTS[0] }, { ...PARTS[1], at: [0, 2, 5] }]));
  await s.settled();
  assert.equal(await note(), 'Replaced “Old” with “Next”: 2 kept, 0 new, 1 no longer there (1 of them and 1 part with own parameter values, which Save file leaves out). Undo');
  await s.close();
});
