// Importing Own parameter values from Excel or CSV (src/ownimport.js), and the Unique ID column
// that a Quantities file of every element carries so it can come back (src/qto.js forFile).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { parseCsv, readXlsx, readTable, sceneIndex, planImport, applyImport, guessKind, guessDateFormat } from '../src/ownimport.js';
import { OwnParams } from '../src/ownparams.js';
import { buildQto, toCsv, toSheet } from '../src/qto.js';
import { xlsx, crc32 } from '../src/xlsx.js';

const enc = new TextEncoder();

/** A zip whose entries are deflated (as Excel writes them): [name, text]. */
function zipDeflated(files) {
  const parts = [], central = [];
  let offset = 0;
  for (const [n, text] of files) {
    const name = enc.encode(n), raw = enc.encode(text), data = zlib.deflateRawSync(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(raw), 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(crc32(raw), 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24);
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += 30 + name.length + data.length;
  }
  const size = central.reduce((s, b) => s + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, ...central, end]));
}

/** A workbook as Excel saves it: shared strings, a date style, a boolean, its sheet named by a relationship. */
const excelBook = () => zipDeflated([
  ['[Content_Types].xml', '<Types/>'],
  ['xl/workbook.xml', '<workbook xmlns:r="r"><sheets><sheet name="Pours" sheetId="1" r:id="rId3"/></sheets></workbook>'],
  ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="styles.xml"/><Relationship Id="rId3" Target="worksheets/pours.xml"/></Relationships>'],
  ['xl/styles.xml', '<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\.mm\\.yyyy"/></numFmts>' +
    '<cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="2"/></cellXfs></styleSheet>'],
  ['xl/sharedStrings.xml', '<sst><si><t>Unique ID</t></si><si><t>Pour (m³)</t></si><si><t>Poured on</t></si><si><t>Checked</t></si>' +
    '<si><r><t>Status </t></r><r><t>&amp; note</t></r><rPh><t>x</t></rPh></si><si><t>abc-1</t></si><si><t>abc-2</t></si><si><t>Done</t></si></sst>'],
  ['xl/worksheets/pours.xml', '<worksheet><sheetData>' +
    '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c></row>' +
    '<row r="2"><c r="A2" t="s"><v>5</v></c><c r="B2" s="2"><v>12.5</v></c><c r="C2" s="1"><v>46366</v></c><c r="D2" t="b"><v>1</v></c><c r="E2" t="s"><v>7</v></c></row>' +
    '<row r="4"><c r="A4" t="s"><v>6</v></c><c r="C4" s="1"><v>46367</v></c><c r="D4" t="b"><v>0</v></c><c r="E4" t="inlineStr"><is><t>To do</t></is></c></row>' +
    '</sheetData></worksheet>'],
]);

test('reading: CSV as Excel writes it in Europe and elsewhere; an .xlsx with shared strings, dates and booleans', async () => {
  assert.deepEqual(parseCsv('﻿Unique ID;Note;Pour\r\nabc-1;"a; ""b""\nc";12,5\r\nabc-2;;\r\n'),
    [['Unique ID', 'Note', 'Pour'], ['abc-1', 'a; "b"\nc', '12,5'], ['abc-2', null, null]]);
  assert.deepEqual(parseCsv('Element ID,Note\n843064,"x, y"'), [['Element ID', 'Note'], ['843064', 'x, y']]);
  assert.deepEqual(parseCsv('Element ID\tNote\n1\tz\n'), [['Element ID', 'Note'], ['1', 'z']]);

  const rows = await readXlsx(excelBook());
  assert.deepEqual(rows, [
    ['Unique ID', 'Pour (m³)', 'Poured on', 'Checked', 'Status & note'],
    ['abc-1', 12.5, '2026-12-10', true, 'Done'],
    [],
    ['abc-2', null, '2026-12-11', false, 'To do'],
  ]);
  await assert.rejects(readTable('pours.pdf', new Uint8Array(4)), /Excel workbook \(\.xlsx\) or a CSV/);
  await assert.rejects(readTable('pours.xlsx', enc.encode('not a zip')), /not an Excel workbook/);
});

/** Six elements in two Revit files: 843064 is in both, so the Element ID alone does not say which. */
const scene = [
  { key: 'm1/abc-1', id: 843064, uniqueId: 'abc-1' },
  { key: 'm1/abc-2', id: 843065, uniqueId: 'abc-2' },
  { key: 'm1/abc-3', id: 843066, uniqueId: 'abc-3' },
  { key: 'm2/def-1', id: 843064, uniqueId: 'def-1' },
  { key: 'm2/def-2', id: 900001, uniqueId: 'def-2' },
  { key: 'm3/1hXk$9', id: 17, uniqueId: '1hXk$9' },
];
const fileHas = (n) => ['volume', 'category', 'type'].includes(String(n).toLowerCase());

test('matching: Element key, then Unique ID / GlobalId, then Element ID when only one element has it', () => {
  const own = new OwnParams();
  own.define({ name: 'Status', kind: 'list', list: ['To do', 'Done'] });
  const rows = [
    ['Quantities – Most'], ['Model', 'Most'], [],          // a Quantities file's title block
    ['Category', 'Element ID', 'Unique ID', 'Count', 'Volume (m³)', 'status', 'Pour (m³)', 'Poured on', 'Checked', 'Note', 'Empty'],
    ['Walls', '843064', 'abc-1', 1, 2.5, 'Done', '12,5', '10.12.2026', 'yes', 'first', null],
    ['Walls', '843065', null, 1, 1, 'to do', 3, '2026-12-11', 'no', null, null],
    ['Walls', '843064', null, 1, 1, null, 4, null, null, null, null],           // in two files: unclear
    ['Walls', '777', 'zzz', 1, 1, null, 5, null, null, null, null],             // not in the scene
    ['Walls', null, '1HXK$9', 1, 1, 'Checking', 6, null, null, null, null],     // a GlobalId, any case
    ['Walls', 'Total', null, 5, 6.5, null, null, null, null, null, null],      // a Quantities subtotal
  ];
  const plan = planImport(rows, sceneIndex(scene), own, fileHas);
  assert.equal(plan.header, 3);
  assert.deepEqual(plan.matched.map((m) => m.key), ['m1/abc-1', 'm1/abc-2', 'm3/1hXk$9']);
  assert.equal(plan.unclear, 1);
  assert.equal(plan.notFound, 1, 'zzz (the subtotal is no element)');
  assert.deepEqual(plan.columns.map((c) => [c.header, c.action, c.name, c.kind, c.unit ?? '']), [
    ['Category', 'skip', 'Category', 'text', ''],
    ['Volume (m³)', 'skip', 'Volume (m³)', 'text', ''],
    ['status', 'existing', 'Status', 'list', ''],
    ['Pour (m³)', 'new', 'Pour', 'number', 'm³'],
    ['Poured on', 'new', 'Poured on', 'date', ''],
    ['Checked', 'new', 'Checked', 'yesno', ''],
    ['Note', 'new', 'Note', 'text', ''],
    ['Empty', 'skip', 'Empty', 'text', ''],
  ]);
  assert.equal(plan.columns[0].reason, 'a file has this parameter');
  assert.equal(plan.columns.at(-1).reason, 'no values');

  // the reader makes Note a list; empty cells leave values as they are
  own.set(['m1/abc-2'], 'Status', 'Done');
  const choices = plan.columns.map((c) => (c.name === 'Note' ? { ...c, kind: 'list' } : c));
  const r = applyImport(plan, choices, own, fileHas, 'pours.xlsx');
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.columns, [
    { name: 'Status', set: 3, unread: 0 }, { name: 'Pour', set: 3, unread: 0 }, { name: 'Poured on', set: 2, unread: 0 },
    { name: 'Checked', set: 2, unread: 0 }, { name: 'Note', set: 1, unread: 0 },
  ]);
  assert.equal(r.step.text, 'Imported 11 values into Status, Pour, Poured on, Checked, Note from pours.xlsx');
  assert.equal(own.get('m1/abc-1', 'Pour'), 12.5);
  assert.equal(own.get('m1/abc-1', 'Poured on'), '2026-12-10');
  assert.equal(own.get('m1/abc-2', 'Checked'), false);
  assert.equal(own.get('m1/abc-2', 'Status'), 'To do', 'the list value as the list writes it');
  assert.equal(own.get('m3/1hXk$9', 'Status'), 'Checking', 'a value not in the list is added to it');
  assert.deepEqual(own.def('Status').list, ['To do', 'Done', 'Checking']);
  assert.deepEqual(own.def('Note').list, ['first']);
  assert.equal(own.get('m1/abc-2', 'Note'), null);
  assert.equal(own.get('m2/def-1', 'Pour'), null, 'the unclear row set nothing');

  // one Undo takes all of it back: values, new parameters, the list value
  own.undo(r.step);
  assert.deepEqual(own.defs.map((d) => d.name), ['Status']);
  assert.deepEqual(own.def('Status').list, ['To do', 'Done']);
  assert.equal(own.get('m1/abc-2', 'Status'), 'Done');
  assert.equal(own.get('m1/abc-1', 'Status'), null);
});

test("a column's values that do not read as its kind are counted; a name taken since is reported; no ID column", () => {
  const own = new OwnParams();
  own.define({ name: 'Pour', kind: 'number', unit: 'm³' });
  const rows = [['Element key', 'Pour', 'Volume'], ['m1/abc-1', 'lots', 1], ['m1/abc-2', '7 m³', 2], ['m9/none', 1, 3]];
  const plan = planImport(rows, sceneIndex(scene), own, fileHas);
  assert.deepEqual(plan.matched.map((m) => m.key), ['m1/abc-1', 'm1/abc-2']);
  assert.equal(plan.notFound, 1);
  const choices = plan.columns.map((c) => (c.header === 'Volume' ? { ...c, action: 'new', name: 'Volume', kind: 'number' } : c));
  const r = applyImport(plan, choices, own, fileHas);
  assert.deepEqual(r.columns, [{ name: 'Pour', set: 1, unread: 1 }]);
  assert.deepEqual(r.errors, ['Volume: A file has a parameter "Volume" already']);
  assert.equal(own.get('m1/abc-2', 'Pour'), 7);
  assert.equal(applyImport(plan, plan.columns.map((c) => ({ ...c, action: 'skip' })), own).step, null);

  assert.match(planImport([['Name', 'Pour'], ['x', 1]], sceneIndex(scene), own).error, /needs an ID column/);
  assert.deepEqual(['1', 2, '3,5'].map((v) => guessKind([v])), ['number', 'number', 'number']);
  assert.equal(guessKind(['yes', 'NE', true]), 'yesno');
  assert.equal(guessKind(['10.12.2026', '2026-12-11']), 'date');
  assert.equal(guessKind(['10.12.2026', 'soon']), 'text');
  assert.equal(guessKind([]), 'text');
});

test('Quantities files of every element carry a Unique ID column after Element ID, and come back', async () => {
  const ds = [
    { id: 1, uniqueId: 'abc-1', category: 'Walls', params: {} },
    { id: 2, uniqueId: 'abc-2', category: 'Walls', params: {} },
    { id: 3, uniqueId: 'abc-3', category: 'Floors', params: {} },
  ];
  const t = buildQto(ds, { groupBy: ['Category'], columns: [], itemize: true });
  assert.deepEqual(t.head.map((h) => h.label), ['Category', 'Element ID', 'Count'], 'the table on screen stays as it is');
  const csv = toCsv(t, 'de').slice(1).trim().split('\r\n');
  assert.deepEqual(csv, ['Category;Element ID;Unique ID;Count', 'Floors;3;abc-3;1', 'Walls;1;abc-1;1', 'Walls;2;abc-2;1', 'Walls;Total;;2', 'Total;;;3']);
  assert.equal(toCsv(buildQto(ds, { groupBy: ['Category'], columns: [] }), 'de').split('\r\n')[0], '﻿Category;Count', 'groups: no ID columns');

  // the Excel file goes through the reader: its title block above, the rows matched by Unique ID
  const sheet = toSheet(t, 'Quantities', [['Model', 'Most']]);
  const rows = await readXlsx(xlsx({ name: 'Quantities', ...sheet }));
  assert.deepEqual(rows[3], ['Category', 'Element ID', 'Unique ID', 'Count']);
  const own = new OwnParams();
  const plan = planImport(rows, sceneIndex(scene), own, fileHas);
  assert.deepEqual(plan.matched.map((m) => m.key), ['m1/abc-3', 'm1/abc-1', 'm1/abc-2']);
  assert.deepEqual([plan.notFound, plan.unclear], [0, 0]);
  assert.deepEqual(plan.columns.map((c) => [c.header, c.action]), [['Category', 'skip']]);
});

test('dates: a column of months becomes a month parameter written the way the table writes it; a day column too', () => {
  assert.equal(guessKind(['12.2026', '01.2027']), 'date', 'months, not numbers');
  assert.equal(guessKind(['1.5', '12.25']), 'number');
  assert.deepEqual([['12.2026'], ['2026/12'], ['2026-12'], ['2026/12/10'], ['10.12.2026', '2026-12'], ['2026-12-10']].map(guessDateFormat),
    ['mm.yyyy', 'yyyy/mm', 'yyyy-mm', 'yyyy/mm/dd', 'dd.mm.yyyy', 'yyyy-mm-dd']);
  const own = new OwnParams();
  own.define({ name: 'Checked on', kind: 'date', format: 'yyyy/mm/dd' });
  const rows = [['Unique ID', 'Poured in', 'Checked on'], ['abc-1', '12.2026', '10.12.2026'], ['abc-2', '01.2027', null]];
  const plan = planImport(rows, sceneIndex(scene), own);
  assert.deepEqual(plan.columns.map((c) => [c.header, c.action, c.kind, c.format]),
    [['Poured in', 'new', 'date', 'mm.yyyy'], ['Checked on', 'existing', 'date', 'yyyy/mm/dd']]);
  const r = applyImport(plan, plan.columns, own);
  assert.deepEqual(r.errors, []);
  assert.equal(own.def('Poured in').format, 'mm.yyyy');
  assert.deepEqual(own.row('m1/abc-2'), { 'Poured in': '01.2027' });
  assert.deepEqual(own.row('m1/abc-1'), { 'Poured in': '12.2026', 'Checked on': '2026/12/10' });
});
