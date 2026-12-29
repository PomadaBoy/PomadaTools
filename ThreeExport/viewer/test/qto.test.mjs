// Unit tests for the quantity take-off (qto.js) and the .xlsx writer (xlsx.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQto, exactNumber, describeColumn, decimalsOf, unitOf, compileFormula, toCsv, toSheet, cellText, VARIES, moveField, qtoSpec, countColumn,
} from '../src/qto.js';
import { xlsx, crc32, columnName } from '../src/xlsx.js';
import { NONE } from '../src/filter.js';

// three walls and two floors; the text is rounded as Revit shows it, the numbers are exact
const wall = (id, type, vol, area, comments = 'A') => ({
  id, category: 'Walls', family: 'Basic Wall', type, level: 'Nula', volume_m3: vol,
  params: { Volume: `${vol.toFixed(2)} m³`, Area: `${Math.round(area)} m²`, Comments: comments },
  paramNumbers: { Volume: vol, Area: area },
  typeParams: { Width: '0.2000' }, typeParamNumbers: { Width: 0.2 },
});
const ds = [
  wall(1, 'Zid 20', 0.1049, 86.37),
  wall(2, 'Zid 20', 0.1251, 12.25, 'B'),
  wall(3, 'Zid 25', 1.5, 10.4),
  { id: 4, category: 'Floors', family: 'Floor', type: 'Ploča 20', level: 'Nula', volume_m3: 10, params: { Volume: '10.00 m³', Area: '50 m²' } },
  { id: 5, category: 'Floors', family: 'Floor', type: 'Ploča 20', level: 'Nula', volume_m3: 5, params: { Volume: '5.00 m³', Area: '25 m²' } },
];
const rowsOf = (t) => t.rows.map((r) => [r.kind, ...r.cells.map((v) => (v === VARIES ? 'varies' : v))]);

test("exactNumber: the exporter's exact value, else the number in the text; IDs and marks are text", () => {
  assert.equal(exactNumber(ds[0], 'Area'), 86.37);              // the text says "86 m²"
  assert.equal(exactNumber(ds[3], 'Area'), 50);                 // no exact value: the text
  assert.equal(exactNumber(ds[0], 'Width'), 0.2);               // a type parameter
  assert.equal(exactNumber(ds[0], 'Volume (m³)'), 0.1049);      // the volume field
  assert.ok(Number.isNaN(exactNumber(ds[0], 'Comments')));
  assert.ok(Number.isNaN(exactNumber({ id: 7, mark: '12', params: { Mark: '12' } }, 'Mark')));
  assert.ok(Number.isNaN(exactNumber(ds[0], 'Element ID')));
  // no usable exact value (null): the text
  assert.equal(exactNumber({ params: { L: '2.5' }, paramNumbers: { L: null } }, 'L'), 2.5);
});

test('decimals and units come from the display text', () => {
  assert.equal(decimalsOf('0.10 m³'), 2);
  assert.equal(decimalsOf('86 m²'), 0);
  assert.equal(decimalsOf('13.8000'), 4);
  assert.equal(decimalsOf('1.234,5 m'), 1);
  assert.equal(decimalsOf('1,5'), 1);
  assert.equal(decimalsOf('1.234.567'), 0);
  // the exact number says whether three digits are decimals or the end of a thousand
  assert.deepEqual([decimalsOf('1,250 kN', 1250), decimalsOf('1.250 kN', 1.25), decimalsOf('1,250 kN'), decimalsOf('-1,250 kN', -1250), decimalsOf('1250.125 kN', 1250.125)], [0, 3, 3, 0, 3]);
  assert.equal(describeColumn([{ params: { L: '1,250 kN' }, paramNumbers: { L: 1250 } }, { params: { L: '7.25 kN' }, paramNumbers: { L: 7.25 } }], 'L').places, 2);
  assert.equal(unitOf('171.60 m³'), 'm³');
  assert.equal(unitOf('1 234,5 cm³'), 'cm³');
  assert.equal(unitOf('0.1200'), '');
  assert.deepEqual(describeColumn(ds, 'Area'), { numeric: true, mixedUnits: false, unit: 'm²', places: 2 },
    'whole m² in the text, but the exact values are not whole: two decimals');
  assert.equal(describeColumn(ds, 'Volume').places, 2);
  assert.equal(describeColumn(ds, 'Comments').numeric, false);
  const mixed = [{ params: { V: '1.00 m³' } }, { params: { V: '500.00 cm³' } }];
  assert.deepEqual(describeColumn(mixed, 'V'), { numeric: false, mixedUnits: true, unit: '', places: 2 }, 'different units are not added up');
});

test('groups by category and type, totals the exact values, subtotals only for groups of several rows', () => {
  const t = buildQto(ds, { groupBy: ['Category', 'Type'], columns: [{ name: 'Volume' }, { name: 'Area' }, { name: 'Comments' }] });
  assert.deepEqual(t.head.map((h) => h.label), ['Category', 'Type', 'Count', 'Volume (m³)', 'Area (m²)', 'Comments']);
  assert.deepEqual(rowsOf(t), [
    ['group', 'Floors', 'Ploča 20', 2, 15, 75, null],
    ['group', 'Walls', 'Zid 20', 2, 0.23, 98.62, 'varies'],
    ['group', 'Walls', 'Zid 25', 1, 1.5, 10.4, 'A'],
    ['subtotal', 'Walls', 'Total', 3, 1.73, 109.02, 'varies'],
    ['total', 'Total', '', 5, 16.73, 184.02, 'varies'],
  ]);
  assert.equal(cellText(98.62, t.head[4]), '98.62');
  assert.equal(cellText(1234.5, t.head[3]), '1234.50');
  assert.equal(cellText(5, t.head[2]), '5');
});

test('average, min and max; sorting by a column; no grouping is one total row', () => {
  const t = buildQto(ds, { groupBy: ['Category'], columns: [{ name: 'Area', agg: 'max' }, { name: 'Volume', agg: 'avg' }], sort: { by: 'c0', dir: -1 } });
  assert.deepEqual(rowsOf(t), [
    ['group', 'Walls', 3, 86.37, 0.576666666667],
    ['group', 'Floors', 2, 50, 7.5],
    ['total', 'Total', 5, 86.37, 3.346],
  ]);
  const up = buildQto(ds, { groupBy: ['Category'], columns: [{ name: 'Area' }], sort: { by: 'c0', dir: 1 } });
  assert.deepEqual(up.rows.map((r) => r.keys[0]), ['Floors', 'Walls', 'Total']);
  const flat = buildQto(ds, { groupBy: [], columns: [{ name: 'Area', agg: 'min' }] });
  assert.deepEqual(rowsOf(flat), [['total', 5, 10.4]]);
});

test('a header clicked with two Group bys: the blocks follow it too (a number by the block\'s total, text by its first row, dates in time), their rows too; the subtotals stay', () => {
  const spec = { groupBy: ['Category', 'Type'], columns: [{ name: 'Volume' }] };
  const order = (t) => t.rows.map((r) => [r.kind, r.keys[0], r.keys[1]]);
  // smallest volume first: Walls (1.73 m³ in all) before Floors (15), and in Walls Zid 20 before Zid 25
  assert.deepEqual(order(buildQto(ds, { ...spec, sort: { by: 'c0', dir: 1 } })), [
    ['group', 'Walls', 'Zid 20'], ['group', 'Walls', 'Zid 25'], ['subtotal', 'Walls', 'Total'], ['group', 'Floors', 'Ploča 20'], ['total', 'Total', ''],
  ]);
  assert.deepEqual(order(buildQto(ds, { ...spec, sort: { by: 'c0', dir: -1 } })).map((r) => r[2]), ['Ploča 20', 'Zid 25', 'Zid 20', 'Total', '']);
  // by Count, most first: Walls' 3 before Floors' 2
  assert.deepEqual(order(buildQto(ds, { ...spec, sort: { by: 'count', dir: -1 } })).map((r) => r[1]), ['Walls', 'Walls', 'Walls', 'Floors', 'Total']);
  // by Type, Z to A: Walls (its first now Zid 25) before Floors (Ploča 20)
  assert.deepEqual(order(buildQto(ds, { ...spec, sort: { by: 'k1', dir: -1 } })).map((r) => r[2]), ['Zid 25', 'Zid 20', 'Total', 'Ploča 20', '']);
  // pours by zone and the day each was poured: by the day, in time (not as text: 2027 after 2026); none last
  const pour = (id, zone, day) => ({ id, category: 'Floors', volume_m3: id, params: { Pour: zone, ...(day ? { Poured: day } : {}) } });
  const pours = [pour(1, 'Zone 3', '05.12.2026'), pour(2, 'Zone 4', '19.12.2026'), pour(3, 'Zone 5', '01.12.2026'), pour(4, 'Zone 6', '04.01.2027'), pour(5, 'Zone 7', null)];
  const by = (dir) => buildQto(pours, { groupBy: ['Pour', 'Poured'], columns: [], sort: { by: 'k1', dir } }).rows.map((r) => r.keys[0]);
  assert.deepEqual(by(1), ['Zone 5', 'Zone 3', 'Zone 4', 'Zone 6', 'Zone 7', 'Total']);
  assert.deepEqual(by(-1), ['Zone 6', 'Zone 4', 'Zone 3', 'Zone 5', 'Zone 7', 'Total'], '(none) last either way');
  // by the first Group by: as before, the blocks by it
  assert.deepEqual(order(buildQto(ds, { ...spec, sort: { by: 'k0', dir: -1 } })).map((r) => r[1]), ['Walls', 'Walls', 'Walls', 'Floors', 'Total']);
});

test('one row per element, with its ID, under subtotals; (none) groups last', () => {
  const more = [...ds, { id: 6, category: 'Walls', type: '', params: {} }];
  const t = buildQto(more, { groupBy: ['Category'], columns: [{ name: 'Volume' }], itemize: true });
  assert.deepEqual(t.head.map((h) => h.label), ['Category', 'Element ID', 'Count', 'Volume (m³)']);
  assert.deepEqual(rowsOf(t), [
    ['item', 'Floors', '4', 1, 10], ['item', 'Floors', '5', 1, 5], ['subtotal', 'Floors', 'Total', 2, 15],
    ['item', 'Walls', '1', 1, 0.1049], ['item', 'Walls', '2', 1, 0.1251], ['item', 'Walls', '3', 1, 1.5], ['item', 'Walls', '6', 1, null],
    ['subtotal', 'Walls', 'Total', 4, 1.73],
    ['total', 'Total', '', 6, 16.73],
  ]);
  // a cut Element's Parts: a row each, named by their Zone (zones.js partData)
  const parts = [{ ...ds[3], item: '4 · Pour 1', volume_m3: 4 }, { ...ds[3], item: '4 · (no zone)', volume_m3: 6 }];
  const cut = buildQto(parts, { groupBy: [], columns: [{ name: 'Volume (m³)' }], itemize: true });
  assert.deepEqual(rowsOf(cut).map((r) => r.slice(1)), [['4 · (no zone)', 1, 6], ['4 · Pour 1', 1, 4], ['Total', 2, 10]]);
  // an own number of the Element shared over its Parts: added up from the exact numbers, not the rounded texts
  const third = { own: { Rebar: '33.3 kg' }, ownNumbers: { Rebar: 100 / 3 } }, rebar = buildQto(['a', 'b', 'c'].map((z) => ({ ...ds[3], ...third, item: `4 · ${z}` })), { groupBy: [], columns: [{ name: 'Rebar' }] });
  assert.deepEqual([rebar.head[1].label, rebar.rows.at(-1).cells], ['Rebar (kg)', [3, 100]]);
  const byType = buildQto(more, { groupBy: ['Type'], columns: [] });
  assert.deepEqual(byType.rows.map((r) => r.keys[0]), ['Ploča 20', 'Zid 20', 'Zid 25', NONE, 'Total']);
});

test('a formula\'s numbers are read as every one typed: 1.500 is 1.5; two marks, thousands apart and a unit are refused, and it says how to write them', () => {
  const of = (text) => { try { return compileFormula(text).evaluate(() => 10); } catch (err) { return err.message; } };
  assert.deepEqual(['[V] * 1.500', '[V] * 1,500', '[V] * 1500', '[V]*.5', '-[V] - 2,5', '(1500)', '[V] + 5.'].map(of), [15, 15, 15000, 5, -12.5, 1500, 15]);
  assert.deepEqual(['[V] * 1.500,5', '1,500.5', '[V] * 1.234.567', '[V] * 1 500', "[V] * 1'500", '1\u00a0500,5 + [V]', '2 [V]', '[V] * 12 37', '[V] * 2400 kg/m³', '[V] * 5%', '5.1.3', '[V] * 1e3'].map(of), [
    'Two decimal signs. Write 1500.5', 'Two decimal signs. Write 1500.5', 'Two decimal signs. Write 1234567', '“1 500” can be one number or two. Write 1500', "Write 1500, not 1'500", '“1 500,5” can be one number or two. Write 1500,5',
    'Unexpected "V" in the formula', '“12 37” is two numbers. Write + - * or / between them', 'A number has no unit in a formula. Write 2400', 'A number has no unit in a formula. Write 5', '“5.1.3” is no number. Write it as 1500 or 2.5', 'Write 1000, not 1e3']);
});

test('formulas: precedence, brackets, decimal commas, missing values, readable errors', () => {
  const f = compileFormula('([Volume] + 2) * 2,5 - -1 / 4');
  assert.deepEqual(f.refs, ['Volume']);
  assert.equal(f.evaluate(() => 2), 10.25);
  assert.ok(Number.isNaN(f.evaluate(() => NaN)), 'a missing value gives no value');
  assert.ok(Number.isNaN(compileFormula('[A] / [B]').evaluate((n) => (n === 'A' ? 1 : 0))), 'division by zero gives no value');
  assert.equal(compileFormula('[Area] × 2').evaluate(() => 3), 6);
  for (const bad of ['', '[Area', '[Area] *', '(1 + 2', '1 + ] 2', '[Area] ^ 2', '[ ] + 1']) {
    assert.throws(() => compileFormula(bad), Error, `"${bad}"`);
  }
  const t = buildQto(ds, {
    groupBy: ['Category'],
    columns: [{ name: 'Concrete (kg)', formula: '[Volume] * 2400' }, { name: 'Bad', formula: '[Volume] *' }],
  });
  assert.equal(t.head[2].label, 'Concrete (kg)');
  assert.match(t.head[3].error, /ends too early/);
  assert.deepEqual(rowsOf(t).map((r) => r.slice(0, 4)), [['group', 'Floors', 2, 36000], ['group', 'Walls', 3, 4152], ['total', 'Total', 5, 40152]]);
});

test("CSV opens in Excel in the reader's region: ';' and decimal commas where the comma is the decimal", () => {
  const t = buildQto(ds.slice(0, 2), { groupBy: ['Type'], columns: [{ name: 'Area' }, { name: 'Comments' }] });
  const de = toCsv(t, 'de');
  assert.ok(de.startsWith('﻿'), 'a BOM, so Excel reads UTF-8');
  assert.deepEqual(de.slice(1).trim().split('\r\n'), ['Type;Count;Area (m²);Comments', 'Zid 20;2;98,62;', 'Total;2;98,62;']);
  const en = toCsv(buildQto([{ id: 1, type: 'A, "B"', params: { L: '1234.5' } }], { groupBy: ['Type'], columns: [{ name: 'L' }] }), 'en');
  assert.deepEqual(en.slice(1).trim().split('\r\n'), ['Type,Count,L', '"A, ""B""",1,1234.5', 'Total,1,1234.5']);
});

/** The files of a zip whose entries are stored: name -> text. Checks every CRC. */
export function unzipStored(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = {};
  let at = 0;
  while (v.getUint32(at, true) === 0x04034b50) {
    assert.equal(v.getUint16(at + 8, true), 0, 'stored');
    const crc = v.getUint32(at + 14, true), size = v.getUint32(at + 18, true), nameLen = v.getUint16(at + 26, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLen));
    const data = bytes.subarray(at + 30 + nameLen, at + 30 + nameLen + size);
    assert.equal(crc32(data), crc, `${name}: CRC`);
    out[name] = new TextDecoder().decode(data);
    at += 30 + nameLen + size;
  }
  assert.equal(v.getUint32(bytes.length - 22, true), 0x06054b50, 'end of the central directory');
  assert.equal(v.getUint16(bytes.length - 22 + 10, true), Object.keys(out).length);
  return out;
}

test("xlsx: a valid zip of the workbook parts; numbers stay numbers with the column's decimals", () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  assert.deepEqual([0, 25, 26, 51, 52, 701, 702].map(columnName), ['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA']);
  const t = buildQto(ds, { groupBy: ['Category', 'Type'], columns: [{ name: 'Volume' }, { name: 'Comments' }] });
  const sheet = toSheet(t, 'Quantities – Most <A&B>', [['Model', 'Most'], ['Elements', 'All 5']]);
  assert.equal(sheet.freeze, 5, 'the title, two lines, a blank line and the header stay in view');
  const files = unzipStored(xlsx({ name: 'Quantities', ...sheet }));
  assert.deepEqual(Object.keys(files).sort(), [
    '[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml',
  ]);
  assert.match(files['xl/styles.xml'], /formatCode="0"\/>.*formatCode="0\.00"\/>/);
  assert.doesNotMatch(files['xl/styles.xml'], /#,##0/, 'numbers, shown without thousands');
  const ws = files['xl/worksheets/sheet1.xml'];
  assert.match(ws, /<c r="A1" s="1" t="inlineStr"><is><t>Quantities – Most &lt;A&amp;B&gt;<\/t><\/is><\/c>/);
  assert.match(ws, /<pane ySplit="5" topLeftCell="A6"/);
  assert.match(ws, /<row r="5"><c r="A5" s="3" t="inlineStr"><is><t>Category<\/t>/);
  // Walls / Zid 20: count 2 (whole numbers), volume 0.23 (two decimals); the comments vary: empty
  const row7 = ws.match(/<row r="7">(.*?)<\/row>/)[1];
  assert.match(row7, /<c r="C7" s="6"><v>2<\/v><\/c><c r="D7" s="8"><v>0.23<\/v><\/c>$/);
  assert.match(ws, /<c r="A10" s="5" t="inlineStr"><is><t>Total<\/t>/, 'the total row is bold');
  assert.match(files['xl/workbook.xml'], /<sheet name="Quantities" sheetId="1" r:id="rId1"\/>/);
  for (const [name, text] of Object.entries(files)) assert.ok(!/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(text), `${name}: no control characters`);
});

test('Settings > Units: a column of lengths, areas, volumes or weights added up in the unit chosen; at a kind\'s default as written', async () => {
  const U = await import('../src/units.js');
  const spec = { groupBy: ['Category'], columns: [{ name: 'Volume' }, { name: 'Area' }, { name: 'Volume (m³)' }, { name: 'Comments' }, { name: '[Volume] * 2', formula: '[Volume] * 2' }] };
  U.resetUnits();
  const before = buildQto(ds, spec, { convert: U.columnIn });
  assert.deepEqual(before.head.map((h) => h.label), ['Category', 'Count', 'Volume (m³)', 'Area (m²)', 'Volume (m³)', 'Comments', '[Volume] * 2']);
  const plain = buildQto(ds, spec);
  assert.deepEqual(rowsOf(before), rowsOf(plain), 'at the defaults: as without Settings');
  assert.deepEqual(before.head.map((h) => [h.unit, h.places]), plain.head.map((h) => [h.unit, h.places]), 'with the decimals the values have');
  U.setUnit('volume', 'dm³');
  U.setUnit('area', 'm²', 1);
  const t = buildQto(ds, spec, { convert: U.columnIn });
  assert.deepEqual(t.head.map((h) => h.label), ['Category', 'Count', 'Volume (dm³)', 'Area (m²)', 'Volume (dm³)', 'Comments', '[Volume] * 2']);
  assert.deepEqual(t.head.slice(2, 5).map((h) => [h.unit, h.places]), [['dm³', 0], ['m²', 1], ['dm³', 0]]);
  const total = t.rows.at(-1).cells;
  assert.equal(total[1], 5);
  assert.ok(Math.abs(total[2] - 16730) < 1e-9, `Volume ${total[2]}`);
  assert.ok(Math.abs(total[3] - 184.02) < 1e-9, 'm² with 1 decimal: the same numbers');
  assert.ok(Math.abs(total[4] - 16730) < 1e-9, 'the volume field too');
  assert.ok(Math.abs(total[6] - 16.73 * 2) < 1e-9, 'a formula stays in what its parameters are written in');
  assert.equal(cellText(total[2], t.head[2]), '16730');
  // lengths written in mm, chosen in cm
  U.setUnit('length', 'cm');
  const w = buildQto([{ id: 9, category: 'Walls', params: { Width: '300 mm' }, paramNumbers: { Width: 300 } }], { groupBy: [], columns: [{ name: 'Width' }] }, { convert: U.columnIn });
  assert.equal(w.head.at(-1).label, 'Width (cm)');
  assert.ok(Math.abs(w.rows.at(-1).cells.at(-1) - 30) < 1e-9);
  U.resetUnits();
});

test('a Group by or a column moved (dragged): into another order, across (a Group by becomes a column of its values, a column a Group by; a formula cannot), not twice; the sort stays on what it was on', () => {
  const vol = { name: 'Volume', agg: 'max' }, area = { name: 'Area', agg: 'sum' }, f = { name: 'Twice', formula: '[Volume] * 2' };
  const spec = { groupBy: ['Category', 'Type', 'Level'], columns: [vol, area, f], itemize: false, sort: { by: 'k1', dir: -1 } };
  const g = (i) => ({ list: 'group', i }), c = (i) => ({ list: 'col', i });
  // Level before Category; Category after Type (the place counted with it still there)
  let s = moveField(spec, g(2), g(0));
  assert.deepEqual([s.groupBy, s.sort], [['Level', 'Category', 'Type'], { by: 'k2', dir: -1 }], 'the sort on Type, now third');
  s = moveField(spec, g(0), g(2));
  assert.deepEqual([s.groupBy, s.sort.by], [['Type', 'Category', 'Level'], 'k0']);
  assert.deepEqual(spec.groupBy, ['Category', 'Type', 'Level'], 'the spec given is left as it was');
  // where it is: no move
  assert.equal(moveField(spec, g(1), g(1)), null);
  assert.equal(moveField(spec, g(1), g(2)), null);
  // Area before Volume; the sort on Volume follows it
  s = moveField({ ...spec, sort: { by: 'c0', dir: 1 } }, c(1), c(0));
  assert.deepEqual([s.columns, s.sort.by], [[area, vol, f], 'c1']);
  // Type (sorted) into Columns, between Volume and Area: a column of its values, the sort with it
  s = moveField(spec, g(1), c(1));
  assert.deepEqual([s.groupBy, s.columns, s.sort], [['Category', 'Level'], [vol, { name: 'Type', agg: 'sum' }, area, f], { by: 'c1', dir: -1 }]);
  // Area into Group by, first: grouping by its values; the sort (on Type) moves along a place
  s = moveField(spec, c(1), g(0));
  assert.deepEqual([s.groupBy, s.columns, s.sort.by], [['Area', 'Category', 'Type', 'Level'], [vol, f], 'k2']);
  // a formula has no values to group by
  assert.equal(moveField(spec, c(2), g(0)), null);
  // there already: not twice (the one there kept, the sort on it)
  s = moveField({ ...spec, columns: [vol, { name: 'level' }], sort: { by: 'k2', dir: 1 } }, g(2), c(0));
  assert.deepEqual([s.groupBy, s.columns, s.sort.by], [['Category', 'Type'], [vol, { name: 'level' }], 'c1']);
  s = moveField({ ...spec, sort: { by: 'c0', dir: 1 }, columns: [{ name: 'Type' }] }, c(0), g(3));
  assert.deepEqual([s.groupBy, s.columns, s.sort.by], [['Category', 'Type', 'Level'], [], 'k1']);
  // Count and one row per element's Element ID (after the Group bys) keep the sort
  assert.deepEqual(moveField({ ...spec, sort: { by: 'count', dir: -1 } }, g(0), c(0)).sort, { by: 'count', dir: -1 });
  assert.deepEqual(moveField({ ...spec, itemize: true, sort: { by: 'k3', dir: 1 } }, g(0), c(0)).sort, { by: 'k2', dir: 1 });
  // no sort, or a move that makes no sense
  assert.equal(moveField({ ...spec, sort: null }, g(0), g(3)).sort, null);
  assert.equal(moveField(spec, g(5), g(0)), null);
  assert.equal(moveField(spec, { list: 'count', i: 0 }, g(0)), null);
});

test('Count is a column: it moves among the columns, is taken away and comes back; saved before it could move, it is first', () => {
  const vol = { name: 'Volume (m³)', agg: 'sum' }, area = { name: 'Area', agg: 'sum' };
  const head = (t) => t.head.map((h) => `${h.key}:${h.label}`);
  // where it is among the columns: after Volume; the cells follow the head
  let t = buildQto(ds, { groupBy: ['Category'], columns: [vol, countColumn(), area], itemize: false, sort: null });
  assert.deepEqual(head(t), ['k0:Category', 'c0:Volume (m³)', 'count:Count', 'c2:Area (m²)']);
  assert.deepEqual(rowsOf(t).map((r) => r.slice(1)), [['Floors', 15, 2, 75], ['Walls', 1.73, 3, 109.02], ['Total', 16.73, 5, 184.02]]);
  // sorted by Count (a key of its own wherever it is), and by a column after it
  t = buildQto(ds, { groupBy: ['Category'], columns: [vol, countColumn(), area], itemize: false, sort: { by: 'count', dir: -1 } });
  assert.deepEqual(rowsOf(t).map((r) => r[1]), ['Walls', 'Floors', 'Total']);
  t = buildQto(ds, { groupBy: ['Category'], columns: [vol, countColumn(), area], itemize: false, sort: { by: 'c2', dir: -1 } });
  assert.deepEqual(rowsOf(t).map((r) => r[1]), ['Walls', 'Floors', 'Total'], 'Area: Walls 109, Floors 75');
  // taken away: no Count at all; a spec with no place for it (saved before): first
  assert.deepEqual(head(buildQto(ds, { groupBy: ['Category'], columns: [vol], itemize: false, sort: null, count: false })), ['k0:Category', 'c0:Volume (m³)']);
  assert.deepEqual(head(buildQto(ds, { groupBy: ['Category'], columns: [vol], itemize: false, sort: null })), ['k0:Category', 'count:Count', 'c0:Volume (m³)']);
  // two Counts: one
  assert.deepEqual(head(buildQto(ds, { groupBy: [], columns: [countColumn(), countColumn()], itemize: false, sort: null })), ['count:Count']);

  // moved like any column (a Group by across it too), the sort staying on its column; never into Group by
  const spec = { groupBy: ['Category'], columns: [countColumn(), vol, area], itemize: false, sort: { by: 'c1', dir: 1 } };
  let s = moveField(spec, { list: 'col', i: 0 }, { list: 'col', i: 3 });
  assert.deepEqual([s.columns, s.sort.by], [[vol, area, countColumn()], 'c0']);
  s = moveField({ ...spec, sort: { by: 'count', dir: -1 } }, { list: 'col', i: 0 }, { list: 'col', i: 2 });
  assert.deepEqual([s.columns, s.sort], [[vol, countColumn(), area], { by: 'count', dir: -1 }]);
  assert.equal(moveField(spec, { list: 'col', i: 0 }, { list: 'group', i: 0 }), null, 'Count: nothing to group by');
  s = moveField(spec, { list: 'group', i: 0 }, { list: 'col', i: 0 });
  assert.deepEqual([s.groupBy, s.columns], [[], [{ name: 'Category', agg: 'sum' }, countColumn(), vol, area]]);
  // a parameter that happens to be called Count is not the Count column
  s = moveField({ groupBy: ['Count'], columns: [countColumn()], itemize: false, sort: null }, { list: 'group', i: 0 }, { list: 'col', i: 1 });
  assert.deepEqual(s.columns, [countColumn(), { name: 'Count', agg: 'sum' }]);

  // qtoSpec: a spec as saved, checked; saved before Count could move: Count first, a column's sort following it
  assert.deepEqual(qtoSpec({ groupBy: ['Category'], columns: [vol, area], itemize: 1, sort: { by: 'c1', dir: -1 } }),
    { groupBy: ['Category'], columns: [countColumn(), vol, area], itemize: true, sort: { by: 'c2', dir: -1 } });
  assert.deepEqual(qtoSpec({ groupBy: [], columns: [vol], sort: { by: 'count', dir: 1 } }).sort, { by: 'count', dir: 1 });
  // where it was put, and taken away, kept as they are
  assert.deepEqual(qtoSpec({ groupBy: [], columns: [vol, { name: 'Count', count: true }], sort: null }).columns, [vol, countColumn()]);
  assert.deepEqual(qtoSpec({ groupBy: [], columns: [vol], count: false, sort: { by: 'c0', dir: 1 } }),
    { groupBy: [], columns: [vol], itemize: false, sort: { by: 'c0', dir: 1 }, count: false });
  // one Count; no names dropped; not a spec: null
  assert.deepEqual(qtoSpec({ groupBy: [], columns: [countColumn(), null, { agg: 'sum' }, countColumn()] }).columns, [countColumn()]);
  assert.equal(qtoSpec({ groupBy: 'Category', columns: [] }), null);
  assert.equal(qtoSpec(null), null);
});

test('what must not be added up, or not silently: mixed units in a formula, dates, names that look like numbers; how many have no value', () => {
  const mm = { id: 1, category: 'Beams', type: '200', params: { Length: '3500 mm' }, paramNumbers: { Length: 3500 }, own: { 'Pour month': '12.2026' } };
  const m = { id: 2, category: 'Beams', type: '300', params: { Length: '4 m' }, paramNumbers: { Length: 4 }, own: { 'Pour month': '01.2027' } };
  const none = { id: 3, category: 'Beams', type: '200', params: {} };
  const spec = { groupBy: ['Category'], count: false, columns: [{ name: 'Length' }, { name: 'Cost', formula: '[Length] * 10' }, { name: 'Pour month' }, { name: 'Type' }] };
  const t = buildQto([mm, m], spec, { isDate: (n) => n === 'Pour month' });
  assert.deepEqual([t.head[1].mixedUnits, t.head[2].error], [true, 'Length is in different units, so nothing is worked out with it']);
  assert.deepEqual(t.rows.at(-1).cells.slice(1), [VARIES, null, VARIES, VARIES]);
  assert.deepEqual(buildQto([mm], spec, { isDate: (n) => n === 'Pour month' }).rows.at(-1).cells.slice(1), [3500, 35000, '12.2026', '200']);
  // a date is no number in a formula either
  assert.equal(buildQto([mm], { groupBy: [], count: false, columns: [{ name: 'x', formula: '[Pour month] * 1' }] }, { isDate: () => true }).rows[0].cells[0], null);
  const w = buildQto([mm, none], spec).head;
  assert.deepEqual([w[1].without, w[2].without, w[4].without], [1, 1, undefined]);
});

test('whether a parameter has dates is asked once for each table, not for each element: also of one nobody has, and in two formulas', () => {
  // (the answer takes a look at every element: asked for each of them, 20,000 took half a minute)
  const ds = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, params: { Length: `${i + 1} m`, 'Pour month': '12.2026' }, paramNumbers: { Length: i + 1 } }));
  const asked = [], isDate = (n) => { asked.push(n); return n === 'Pour month'; };
  const columns = [{ name: 'Length' }, { name: 'Twice', formula: '[Length] * 2' }, { name: 'Links', formula: '[Link] * 2' }, { name: 'Both', formula: '[link] + [Length]' }, { name: 'Late', formula: '[Pour month] * 1' }, { name: 'Pour month' }];
  const t = buildQto(ds, { groupBy: [], columns }, { isDate, resolve: (n) => (n === 'link' ? 'Link' : n) });
  assert.deepEqual(asked.sort(), ['Length', 'Link', 'Pour month']);
  assert.deepEqual(t.rows[0].cells, [30, 465, 930, null, null, null, '12.2026']);
  assert.deepEqual(t.head.map((h) => h.without), [undefined, 0, 0, 30, 30, 30, undefined]);
  // the next table asks again: the values may be others
  buildQto(ds, { groupBy: [], columns: [columns[2]] }, { isDate });
  assert.deepEqual(asked, ['Length', 'Link', 'Pour month', 'Link']);
});

test('a number with a unit of its own digit is one: m3, m2, kg/m3; sizes and codes are text still', () => {
  const of = (text) => exactNumber({ own: { a: text } }, 'a');
  assert.deepEqual(['12.5 m3', '7,5 m2', '2400 kg/m3', '3 m3/h', '12 ft3', '1 250 m3'].map(of), [12.5, 7.5, 2400, 3, 12, 1250]);
  for (const text of ['25 x 40', '300x600', '5.1.3', '12A3', '2 m2x3', '40 M12', '12 m25']) assert.ok(Number.isNaN(of(text)), text);
  const t = buildQto([{ own: { Pour: '12.5 m3' } }, { own: { Pour: '7.5 m3' } }], { groupBy: [], columns: [{ name: 'Pour' }, { name: 'Cost', formula: '[Pour] * 100' }] });
  assert.deepEqual([t.head.map((h) => h.label), t.rows[0].cells], [['Count', 'Pour (m3)', 'Cost'], [2, 20, 2000]]);
});

test('headers: a word in brackets is no unit; a column that is no sum says so', () => {
  const d = { params: { 'Area (gross)': '20 m²', 'Area (net)': '15 m²', 'Length (m)': '3 m' }, paramNumbers: { 'Area (gross)': 20, 'Area (net)': 15, 'Length (m)': 3 } };
  const spec = { groupBy: [], columns: [{ name: 'Area (gross)' }, { name: 'Area (net)', agg: 'avg' }, { name: 'Length (m)', agg: 'max' }, { name: 'Volume (m³)', agg: 'min' }] };
  const labels = (opts) => buildQto([{ ...d, volume_m3: 2 }], spec, opts).head.slice(1).map((h) => h.label);
  assert.deepEqual(labels(), ['Area (gross) (m²)', 'Area (net) (m²), average', 'Length (m), max', 'Volume (m³), min']);
  const convert = (u) => ({ 'm²': { scale: 1e4, unit: 'cm²', places: 0 }, m: { scale: 100, unit: 'cm', places: 0 } })[u] ?? null;
  assert.deepEqual(labels({ convert }), ['Area (gross) (cm²)', 'Area (net) (cm²), average', 'Length (cm), max', 'Volume (m³), min']);
  assert.match(toCsv(buildQto([d], spec), 'en'), /Area \(net\) \(m²\), average/);
});

test('one row per element: two of the same ID, in two files, are two; CSV rounds no small number away', () => {
  const a = { id: 123, uniqueId: 'x1', category: 'IfcWall', volume_m3: 0.0042 }, b = { id: 123, uniqueId: 'x2', category: 'IfcWall', volume_m3: 3 };
  const t = buildQto([a, b], { groupBy: ['Category'], columns: [{ name: 'Volume (m³)' }], itemize: true });
  assert.deepEqual(t.rows.filter((r) => r.kind === 'item').map((r) => [r.uid, r.cells.at(-1)]).sort(), [['x1', 0.0042], ['x2', 3]]);
  const lines = toCsv(t, 'en').split('\r\n');
  assert.ok(lines.some((l) => l.endsWith(',0.0042')) && !lines.some((l) => l.endsWith(',0.00')), lines.join('\n'));
  // a file's text says two decimals, its number has more
  const bolt = { id: 1, params: { Volume: '0.00 m³' }, paramNumbers: { Volume: 0.0042 } }, slab = { id: 2, params: { Volume: '2.50 m³' }, paramNumbers: { Volume: 2.5 } };
  assert.deepEqual(toCsv(buildQto([bolt, slab], { groupBy: [], columns: [{ name: 'Volume' }], itemize: true }), 'en').split('\r\n').slice(1, 4).map((l) => l.split(',').at(-1)), ['0.0042', '2.50', '2.5042']);
});

test('a table reads each number it adds up once from an element: a mass is long to work out', () => {
  const reads = {}, spec = { groupBy: ['Category'], columns: [countColumn(), { name: 'Surface (m²)' }, { name: 'Volume (m³)', agg: 'max' }, { name: 'Weight each' }] };
  const counted = (id, surface, volume, params) => {
    const d = { id, category: 'Walls' };
    for (const [k, v] of Object.entries({ surface_m2: surface, volume_m3: volume, params })) Object.defineProperty(d, k, { get: () => { reads[`${k} ${id}`] = (reads[`${k} ${id}`] ?? 0) + 1; return v; } });
    return d;
  };
  const t = buildQto([counted(1, 12.345, 2.5, { 'Weight each': '8 kg' }), counted(2, undefined, 4, {}), counted(3, 0.005, undefined, { 'Weight each': '9.5 kg' })], spec);
  assert.deepEqual(t.rows.at(-1).cells, ['Total', 3, 12.35, 4, 17.5]);
  assert.deepEqual(t.head.map((h) => [h.label, h.numeric, h.places, h.without]), [['Category', undefined, undefined, undefined], ['Count', true, 0, undefined], ['Surface (m²)', true, 2, 1], ['Volume (m³), max', true, 1, 1], ['Weight each (kg)', true, 1, 1]]);
  assert.deepEqual([1, 2, 3].map((id) => [reads[`surface_m2 ${id}`], reads[`volume_m3 ${id}`]]), [[1, 1], [1, 1], [1, 1]]);
});

test('m³ and m3 are one unit, m² and m2 too: added up, in a formula, in Excel and in CSV; m³ is written when a column has both', () => {
  const d = (Pour, Face, n) => ({ category: 'Floors', params: { Pour, Face }, paramNumbers: { Pour: n, Face: n } }), spec = { groupBy: [], count: false, columns: [{ name: 'Pour' }, { name: 'Face' }, { name: 'Cost', formula: '[Pour] * 100' }] };
  const t = buildQto([d('12.50 m³', '3 m2', 12.5), d('7.5 m3', '4 m²', 7.5)], spec);
  assert.deepEqual([t.head.map((h) => [h.label, h.unit, h.places, h.mixedUnits, h.error]), t.rows[0].cells],
    [[['Pour (m³)', 'm³', 2, false, null], ['Face (m²)', 'm²', 2, false, null], ['Cost', '', 2, false, null]], [20, 20, 2000]]);
  assert.deepEqual(toCsv(t, 'en').slice(1).split('\r\n').slice(0, 2), ['Pour (m³),Face (m²),Cost', '20.00,20.00,2000.00']);
  const sheet = toSheet(t, 'Quantities').rows;
  assert.deepEqual([sheet.at(-2).map((c) => c.v), sheet.at(-1).map((c) => c.v)], [['Pour (m³)', 'Face (m²)', 'Cost'], [20, 20, 2000]]);
  // one way alone: as it is written
  assert.deepEqual(buildQto([d('12.5 m3', '3 m2', 12.5)], spec).head.map((h) => h.label), ['Pour (m3)', 'Face (m2)', 'Cost']);
  // thousands set apart by any space or apostrophe are no part of the unit
  assert.deepEqual(['1\u2009234 kN', '1\u202f234 kN', '1’234 kN'].map((Load) => { const c = describeColumn([{ params: { Load }, paramNumbers: { Load: 1234 } }, { params: { Load: '5 kN' } }], 'Load'); return [c.numeric, c.unit, c.places]; }), Array(3).fill([true, 'kN', 0]));
  // the others that are one
  const load = (...texts) => describeColumn(texts.map((Load) => ({ params: { Load } })), 'Load');
  assert.deepEqual([load('10 CF', '5 ft3', '5 ft³').unit, load('10 lbs', '5 lb').unit, load('10 lbs').unit], ['ft³', 'lb', 'lbs']);
  assert.deepEqual([load('10 kN', '5 kg').mixedUnits, load('3 mm', '5 m').mixedUnits, load('3 ft³', '5 m³').mixedUnits, load('3 kg', '5').mixedUnits], [true, true, true, true]);
});

test('Settings > Units: a column of m³ and m3 in the unit chosen, one of cm2 too', async () => {
  const U = await import('../src/units.js');
  U.setUnit('volume', 'dm³');
  U.setUnit('area', 'm²', 3);
  const t = buildQto([{ params: { Pour: '1.5 m³', Face: '500 cm2' } }, { params: { Pour: '2 m3' } }], { groupBy: [], count: false, columns: [{ name: 'Pour' }, { name: 'Face' }] }, { convert: U.columnIn });
  U.resetUnits();
  assert.deepEqual([t.head.map((h) => h.label), t.rows[0].cells], [['Pour (dm³)', 'Face (m²)'], [3500, 0.05]]);
});

// Volume (m³) of these elements, a row each and their total: as the page, the CSV and an Excel cell have it
const volumesIn = (list, opts) => {
  const t = buildQto(list, { groupBy: [], count: false, columns: [{ name: 'Volume (m³)' }], itemize: true }, opts), h = t.head[1];
  return {
    page: t.rows.map((r) => cellText(r.cells[1], h)), csv: toCsv(t, 'en').slice(1).trim().split('\r\n').slice(1).map((l) => l.split(',').at(-1)),
    excel: toSheet(t, 'Quantities').rows.slice(-t.rows.length).map((r) => [r.at(-1).v, r.at(-1).places]),
  };
};
const volumes = (...list) => volumesIn(list.map((volume_m3, i) => ({ id: i + 1, category: 'Walls', volume_m3 })));

test('Volume (m³) has as many decimals as its volumes, three at most, and none for a rounding error of the arithmetic; an Excel cell keeps the number, the CSV its decimals to six', () => {
  assert.deepEqual(volumes(3.6, 12), { page: ['3.6', '12.0', '15.6'], csv: ['3.6', '12.0', '15.6'], excel: [[3.6, 1], [12, 1], [15.6, 1]] });
  // a 12 m³ box cut at 3.6 m, and one whose cut is off by more: the volumes as the zones measure them
  assert.deepEqual(volumes(3.5999999999999996, 12), { page: ['3.6', '12.0', '15.6'], csv: ['3.6', '12.0', '15.6'], excel: [[3.6, 1], [12, 1], [15.6, 1]] });
  assert.deepEqual([volumes(3.6000001731, 12).page, volumes(9.554999826938193, 12)], [['3.6', '12.0', '15.6'],
    { page: ['9.555', '12.000', '21.555'], csv: ['9.555', '12.000', '21.555'], excel: [[9.55499982694, 3], [12, 3], [21.5549998269, 3]] }]);
  assert.deepEqual(volumes(8.525412, 1.2), { page: ['8.525', '1.200', '9.725'], csv: ['8.525412', '1.200', '9.725412'], excel: [[8.525412, 3], [1.2, 3], [9.725412, 3]] });
  assert.deepEqual(volumes(0.0004), { page: ['0.000', '0.000'], csv: ['0.0004', '0.0004'], excel: [[0.0004, 3], [0.0004, 3]] });
  assert.deepEqual(volumes(12, 3), { page: ['12', '3', '15'], csv: ['12', '3', '15'], excel: [[12, 0], [3, 0], [15, 0]] });
  // the total is of the exact numbers, not of what is shown (0.000 three times)
  assert.deepEqual(volumes(0.0004, 0.0004, 0.0004).page, ['0.000', '0.000', '0.000', '0.001']);
  // a big one: the CSV has all six decimals of it, as before
  assert.deepEqual([volumes(12345.678901, 1.5).page, volumes(12345.678901, 1.5).csv], [['12345.679', '1.500', '12347.179'], ['12345.678901', '1.500', '12347.178901']]);
  // a 5 in the seventh decimal: the sixth is written as before, not rounded the other way
  assert.deepEqual([volumes(3.1000005).csv[0], volumes(57.6354895).csv[0]], [(3.1000005).toFixed(6), (57.6354895).toFixed(6)]);
  // average, Min and Max too
  const of = (agg) => { const t = buildQto([{ volume_m3: 3.5999999999999996 }, { volume_m3: 12 }], { groupBy: [], count: false, columns: [{ name: 'Volume (m³)', agg }] }); return [t.rows[0].cells[0], cellText(t.rows[0].cells[0], t.head[0])]; };
  assert.deepEqual(['avg', 'min', 'max'].map(of), [[7.8, '7.8'], [3.5999999999999996, '3.6'], [12, '12.0']]);
});

test('three decimals are for the volumes worked out: a File\'s own parameters have those of their texts, and Settings decide once they are changed', async () => {
  const U = await import('../src/units.js'), file = (name, text, n) => ({ params: { [name]: text }, paramNumbers: { [name]: n } });
  const column = (name, ...list) => { const t = buildQto(list, { groupBy: [], count: false, columns: [{ name }] }); return [cellText(t.rows[0].cells[0], t.head[0]), toCsv(t, 'en').trim().split('\r\n').at(-1)]; };
  assert.deepEqual(column('Volume', file('Volume', '8.525412 m³', 8.525412), file('Volume', '1.20 m³', 1.2)), ['9.725412', '9.725412']);
  assert.deepEqual(column('Volume (m³)', file('Volume (m³)', '8.525412 m³', 8.525412)), ['8.525412', '8.525412'], 'a File\'s own by that very name');
  assert.deepEqual(column('Volume', file('Volume', '12345.68 m³', 12345.678901)), ['12345.68', '12345.6789']);
  assert.deepEqual(column('Surface (m²)', { surface_m2: 8.525412 }, { surface_m2: 1.2 }), ['9.73', '9.725412']);
  const list = [{ id: 1, volume_m3: 8.525412 }, { id: 2, volume_m3: 1.2 }];
  U.setUnit('volume', 'm³', 5);
  const five = volumesIn(list, { convert: U.columnIn });
  U.setUnit('volume', 'dm³');
  const litres = volumesIn(list, { convert: U.columnIn });
  U.resetUnits();
  assert.deepEqual([five.page, five.csv], [['8.52541', '1.20000', '9.72541'], ['8.525412', '1.20000', '9.725412']]);
  assert.deepEqual([litres.page, litres.csv], [['8525', '1200', '9725'], ['8525.412', '1200', '9725.412']]);
});

test('a number worked out that is below 0.000001 has no unit after it (it is "4e-7" as a text): Volume, Area, Surface and Mass add up, and a formula with them', () => {
  // a group's row says what its column does: 1 × 3.15 × 0.35 is 1.1024999999999998
  assert.deepEqual(buildQto([{ id: 1, volume_m3: 1 * 3.15 * 0.35 }], { groupBy: ['Volume (m³)'], columns: [] }).rows[0].keys, ['1.103']);
  const tiny = 0.0000004, given = (name, unit, n) => ({ params: { [name]: `0.00 ${unit}` }, paramNumbers: { [name]: n } });
  const all = { 'Volume (m³)': (n) => ({ volume_m3: n }), 'Area (m²)': (n) => given('Area', 'm²', n), 'Surface (m²)': (n) => ({ surface_m2: n }), 'Mass (kg)': (n) => given('Mass', 'kg', n) };
  for (const [name, d] of Object.entries(all)) {
    const t = buildQto([d(tiny), d(12)], { groupBy: [], count: false, columns: [{ name }, { name: 'Half', formula: `[${name}] / 2` }] });
    assert.deepEqual([t.head.map((h) => [h.label, h.numeric, h.mixedUnits, h.error]), t.rows[0].cells], [[[name, true, false, null], ['Half', true, false, null]], [12.0000004, 6.0000002]], name);
  }
  assert.deepEqual(volumes(tiny, 12).page, ['0.000', '12.000', '12.000']);
});

// ---------- tables of more elements than a function takes numbers at once (about 124,000 in Chrome and Node) ----------
/** n boxes of 1 to 5 m³, a third of them floors, two types. */
const many = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, uniqueId: `u${i + 1}`, category: i % 3 ? 'Walls' : 'Floors', type: `T${i % 2}`, volume_m3: 1 + (i % 5) }));

test('Min and Max of 130,000 and of 300,000 elements in one row: in the total, in subtotals, in the CSV and Excel files', () => {
  for (const n of [130000, 300000]) {
    const all = many(n);
    for (const [agg, value] of [['min', 1], ['max', 5]]) {
      const t = buildQto(all, { groupBy: ['Type'], columns: [{ name: 'Volume (m³)', agg }] });
      assert.deepEqual(rowsOf(t), [['group', 'T0', n / 2, value], ['group', 'T1', n / 2, value], ['total', 'Total', n, value]], `${agg}, ${n}`);
      const last = toCsv(t, 'en-US').trimEnd().split('\r\n').at(-1);
      assert.deepEqual(last.split(',').map((x) => Number(x)).slice(1), [n, value]);
      assert.deepEqual(toSheet(t, 'Quantities').rows.at(-1).map((c) => c.v), ['Total', n, value]);
    }
  }
  // a subtotal of so many: all of one category
  const t = buildQto(many(130000).map((d) => ({ ...d, category: 'Walls' })), { groupBy: ['Category', 'Type'], columns: [{ name: 'Volume (m³)', agg: 'max' }], sort: { by: 'c1', dir: -1 } });
  assert.deepEqual(rowsOf(t).slice(-2), [['subtotal', 'Walls', 'Total', 130000, 5], ['total', 'Total', '', 130000, 5]]);
});

test('Every element of 130,000: a row for each, alone and in one group', () => {
  const all = many(130000).map((d) => ({ ...d, category: 'Walls' })), columns = [{ name: 'Volume (m³)' }];
  const t = buildQto(all, { groupBy: [], itemize: true, columns });
  assert.deepEqual([t.rows.length, rowsOf(t).at(-1)], [130001, ['total', 'Total', 130000, 390000]]);
  const g = buildQto(all, { groupBy: ['Category'], itemize: true, columns });
  assert.deepEqual([g.rows.length, ...rowsOf(g).slice(-2)], [130002, ['subtotal', 'Walls', 'Total', 130000, 390000], ['total', 'Total', '', 130000, 390000]]);
  assert.equal(toCsv(t, 'en-US').trimEnd().split('\r\n').length, 130002);
});
