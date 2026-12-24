// Importing Own parameter values from Excel or CSV (src/ownimport.js), and the Unique ID column
// that a Quantities file of every element carries so it can come back (src/qto.js forFile).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { parseCsv, readBook, readXlsx, readTable, sceneIndex, needsKey, rowsDiffer, planImport, applyImport, readsAs, guessKind, guessDateFormat } from '../src/ownimport.js';
import { OwnParams } from '../src/ownparams.js';
import { unitScale } from '../src/units.js';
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
  assert.deepEqual([plan.unclear, plan.unclearBy], [1, { key: 0, unique: 0, id: 1 }]);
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

test('two Versions of a File in the scene: their Unique IDs do not tell them apart, the Element key column does; which ID a refused row had', async () => {
  const two = [{ key: 'm1/abc-1', id: 1, uniqueId: 'abc-1', file: 'v1' }, { key: 'm2/abc-1', id: 1, uniqueId: 'abc-1', file: 'v2' }, { key: 'm2/abc-9', id: 9, uniqueId: 'abc-9', file: 'v2' }, { key: 'm2/abc-1~z1', uniqueId: 'm2/abc-1~z1', file: 'v2' }];
  const index = sceneIndex(two);
  assert.deepEqual(two.map((e) => needsKey(index, e)), [true, true, false, false], 'a Part has its key as its Unique ID');
  assert.deepEqual([{ id: 1 }, { id: 9 }].map((e) => needsKey(index, e)), [true, false], 'without a Unique ID, by the number');
  const t = buildQto(two.map((e) => ({ id: e.id ?? 1, uniqueId: e.uniqueId, category: 'Walls', params: {} })), { groupBy: ['Category'], columns: [], itemize: true });
  const rows = await readXlsx(xlsx({ name: 'Quantities', ...toSheet(t, 'Quantities', [], (i) => ({ key: two[i].key, file: two[i].file })) }));
  assert.deepEqual(rows[2], ['Category', 'Element ID', 'Unique ID', 'Element key', 'File', 'Count']);
  assert.deepEqual(rows.at(-1), ['Total', null, null, null, null, 4], 'a total is no element');
  const plan = planImport(rows, index, new OwnParams(), fileHas);
  assert.deepEqual([plan.matched.map((m) => m.key).sort(), plan.notFound, plan.unclear], [two.map((e) => e.key).sort(), 0, 0]);
  const by = (head, ...row) => planImport([head, row], index, new OwnParams()).unclearBy;
  assert.deepEqual(by(['Unique ID', 'Element ID'], 'abc-1', 1), { key: 0, unique: 1, id: 0 });
  assert.deepEqual(by(['Element ID'], 1), { key: 0, unique: 0, id: 1 });
  assert.deepEqual(by(['Element key', 'Unique ID'], 'm5/abc-1', 'abc-1'), { key: 1, unique: 0, id: 0 }, 'a key of another scene');
  // the File's name says which: by any ID, and before a key whose File had another place in the scene; one not here says nothing
  const key = (head, ...row) => planImport([head, row], index, new OwnParams()).matched.map((m) => m.key);
  assert.deepEqual(key(['File', 'Unique ID'], 'V2', 'abc-1'), ['m2/abc-1']);
  assert.deepEqual(key(['Element ID', 'File'], 1, 'v1'), ['m1/abc-1']);
  assert.deepEqual(key(['Element key', 'File'], 'm1/abc-1', 'v2'), ['m2/abc-1']);
  assert.deepEqual(key(['Element key', 'File'], 'm1/abc-1~z1', 'v2'), ['m2/abc-1~z1']);
  assert.deepEqual(key(['Element key', 'File'], 'm1/abc-1', 'v0'), ['m1/abc-1']);
  assert.deepEqual(key(['Element key', 'File'], 'm2/abc-9', 'v1'), ['m2/abc-9'], 'nothing of that ID in the File named');
  // beside the Element key it is the table's own, no parameter to make; a column called File in another table may be one
  const mine = new OwnParams(), columns = (head, ...row) => planImport([head, row], sceneIndex([two[2]]), mine).columns.map((c) => [c.header, c.action, c.reason ?? '']);
  assert.deepEqual(columns(['Unique ID', 'Element key', 'File', 'Pour'], 'abc-9', 'm2/abc-9', 'v2', 'P1'), [['File', 'skip', 'says which file the element is in'], ['Pour', 'new', '']]);
  assert.deepEqual(columns(['Unique ID', 'File'], 'abc-9', 'plan 12'), [['File', 'new', '']]);
  mine.define({ name: 'File', kind: 'text' });
  assert.deepEqual(columns(['Element key', 'File'], 'm2/abc-9', 'plan 12'), [['File', 'existing', '']], 'an own parameter of that name');
});

test('two rows for one element: the last one that has a value counts, whatever other rows say; how many differ, in the columns taken', () => {
  const own = new OwnParams();
  const rows = [['Unique ID', 'Pour', 'Note'], ['abc-2', 'B', 'n'], ['abc-1', 'A', 'n'], ['abc-1', 'B', 'n'], ['abc-3', 'C', 'n'], ['abc-3', 'c', 'n'], ['abc-1', null, 'n']];
  const plan = planImport(rows, sceneIndex(scene), own, fileHas), [pour, note] = plan.columns;
  assert.deepEqual([rowsDiffer(plan, [pour, note]), rowsDiffer(plan, [note]), rowsDiffer(plan, [])], [1, 0, 0], 'abc-1; C and c are the same word');
  const r = applyImport(plan, plan.columns, own, fileHas);
  assert.deepEqual(['abc-1', 'abc-2', 'abc-3'].map((k) => own.get(`m1/${k}`, 'Pour')), ['B', 'B', 'c']);
  assert.deepEqual(r.columns, [{ name: 'Pour', set: 3, unread: 0 }, { name: 'Note', set: 3, unread: 0 }], 'each element once');
  own.undo(r.step);
  assert.deepEqual([own.defs, own.get('m1/abc-1', 'Pour')], [[], null]);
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

test('a column\'s unit: turned into the parameter\'s, left out when it can\'t be; a word in brackets is a name', () => {
  const own = new OwnParams();
  own.define({ name: 'Cover', kind: 'number', unit: 'm' });
  own.define({ name: 'Pour', kind: 'number', unit: 'l' });
  own.define({ name: 'Bags', kind: 'number', unit: 'pcs.' });
  own.define({ name: 'Date', kind: 'date', format: 'yyyy-mm-dd' });
  const rows = [['Unique ID', 'Cover (mm)', 'Pour (kg)', 'Bags (pcs.)', 'Date', 'Date (planned)', 'Reach (m3)', 'Share'], ['u1', 2457, 3, 4, '2026-12-01', '2026-11-20', 1.5, '50%'], ['u2', '30 m', 3, null, '2026-12-02', '2026-11-21', 2, '7.5%']];
  const plan = planImport(rows, sceneIndex([{ key: 'm1/u1', uniqueId: 'u1' }, { key: 'm1/u2', uniqueId: 'u2' }]), own);
  const col = (h) => plan.columns.find((c) => c.header === h);
  assert.deepEqual(['Cover (mm)', 'Pour (kg)', 'Bags (pcs.)', 'Date', 'Date (planned)', 'Reach (m3)', 'Share'].map((h) => [col(h).action, col(h).name, col(h).unit]),
    [['existing', 'Cover', 'm'], ['skip', 'Pour', 'l'], ['existing', 'Bags', 'pcs.'], ['existing', 'Date', ''], ['new', 'Date (planned)', ''], ['new', 'Reach', 'm3'], ['new', 'Share', '%']]);
  assert.match(col('Pour (kg)').reason, /in kg, which can't be turned into l/);
  // taken all the same: said, nothing set
  const r = applyImport(plan, plan.columns.map((c) => (c.header === 'Pour (kg)' ? { ...c, action: 'existing' } : c)), own);
  assert.deepEqual(r.errors, ['Pour (kg): kg can\'t be turned into l']);
  assert.deepEqual([own.get('m1/u1', 'Cover'), own.get('m1/u2', 'Cover'), own.get('m1/u1', 'Pour'), own.get('m1/u1', 'Bags')], [2.457, 30, null, 4]);
  assert.deepEqual([own.get('m1/u1', 'Date'), own.get('m1/u1', 'Date (planned)'), own.get('m1/u1', 'Share'), own.get('m1/u2', 'Share')], ['2026-12-01', '2026-11-20', 50, 7.5]);
  assert.deepEqual([unitScale('mm', 'm'), unitScale('m³', 'm3'), unitScale('', 'm'), unitScale('kg', 'm'), unitScale('m³', 'l'), unitScale('kN', 'kN')], [0.001, 1, 1, null, 1000, 1]);
});

test('numbers in a table are read as typed ones: two marks are refused, and one cell with two says which mark sets thousands apart in its column', () => {
  const own = new OwnParams();
  own.define({ name: 'Pour', kind: 'number', unit: 'm³' });
  const scene5 = sceneIndex([1, 2, 3, 4, 5].map((i) => ({ key: `m1/u${i}`, uniqueId: `u${i}` })));
  const plan = (...cells) => planImport([['Unique ID', 'Pour'], ...cells.map((v, i) => [`u${i + 1}`, v])], scene5, own);
  const values = () => [1, 2, 3, 4, 5].map((i) => own.get(`m1/u${i}`, 'Pour'));
  // as Excel writes a CSV of cells shown with thousands: 1,500 is no 1.5 there
  let p = plan('1,500', '1,234.5', '12', '12,5', 1500.25);
  assert.deepEqual([p.columns[0].kind, readsAs(p, p.columns[0])], ['number', { unread: 2, such: '1,500', why: 'It can be 1500 or 1.5. Write 1500 or 1.5', like: null }]);
  let r = applyImport(p, p.columns, own);
  assert.deepEqual([r.columns, values()], [[{ name: 'Pour', set: 3, unread: 2 }], [null, null, 12, 12.5, 1500.25]], 'an Excel number cell is as it is');
  own.undo(r.step);
  p = plan('1.500', '1.234.567', '2 m3');
  assert.deepEqual(readsAs(p, p.columns[0]), { unread: 2, such: '1.500', why: 'It can be 1500 or 1.5. Write 1500 or 1.5', like: null });
  p = plan('12', '1.234,5 m³');
  assert.deepEqual(readsAs(p, p.columns[0]), { unread: 1, such: '1.234,5 m³', why: 'Two decimal signs. Write 1234.5 m³', like: null });
  // only such ones: read by the rule, and said; one that tells it is a decimal sign: nothing to say
  p = plan('1,500', '12', '-2,250 m³');
  assert.deepEqual(readsAs(p, p.columns[0]), { unread: 0, such: null, why: '', like: ['1,500', '1.5'] });
  r = applyImport(p, p.columns, own);
  assert.deepEqual(values(), [1.5, 12, -2.25, null, null]);
  for (const cells of [['1,500', '0,250'], ['1,500', '12,5'], ['1,500', '1234,500'], ['12', 1.5]]) assert.equal(readsAs(plan(...cells), plan(...cells).columns[0]).like, null, cells.join('; '));
  // a cell's own unit, and the column's
  own.define({ name: 'Cover', kind: 'number', unit: 'm' });
  const c = planImport([['Unique ID', 'Cover (mm)'], ['u1', '30 mm'], ['u2', '30'], ['u3', '3 cm'], ['u4', 30]], scene5, own);
  applyImport(c, c.columns, own);
  assert.deepEqual([1, 2, 3, 4].map((i) => own.get(`m1/u${i}`, 'Cover')), [0.03, 0.03, 0.03, 0.03]);
  // the kind a new one would have: a number still, but for lists such as "1." and two numbers in a cell
  assert.deepEqual([['1,500', '1,234.5'], ['1.234.567'], ['1.', '2.'], ['12 37'], ['5.1.3', '5.1.4']].map(guessKind), ['number', 'number', 'text', 'text', 'text']);
});

test('codes such as 0012 are text; numbers are not', () => {
  assert.deepEqual([guessKind(['0012', '0013']), guessKind(['12', '13']), guessKind(['0.5', '12']), guessKind([12, 7]), guessKind(['0', '5'])], ['text', 'number', 'number', 'number', 'number']);
});

test('which element a row is of: a GlobalId as it is written, a file with another place in the scene, a Part by its own key; not another element that has the same Element ID', () => {
  const A = '0abcdefghijklmnopqr05a', B = '0abcdefghijklmnopqr05A';
  const index = sceneIndex([{ key: `m1/${A}`, id: 7, uniqueId: A }, { key: `m1/${B}`, id: 8, uniqueId: B }, { key: 'm2/F3A-01', id: 9, uniqueId: 'F3A-01' }, { key: 'm2/F3A-01~z1', uniqueId: 'm2/F3A-01~z1' }, { key: 'm2/F3A-01~z2', uniqueId: 'm2/F3A-01~z2' }]);
  const match = (head, ...rows) => { const p = planImport([[...head, 'V'], ...rows.map((r) => [...r, 1])], index, new OwnParams()); return [p.matched.map((m) => m.key), p.notFound, p.unclear]; };
  assert.deepEqual(match(['GlobalId'], [A], [B], [A.slice(0, -1) + 'B']), [[`m1/${A}`, `m1/${B}`], 1, 0]);
  assert.deepEqual(match(['Unique ID'], ['f3a-01']), [['m2/F3A-01'], 0, 0], 'a Revit one in any case');
  assert.deepEqual(match(['Element key', 'Unique ID'], ['m1/F3A-01', 'F3A-01'], ['m9/x', 'f3a-01']), [['m2/F3A-01', 'm2/F3A-01'], 0, 0]);
  // a Part's row, as Quantities and the parameters' file write it
  assert.deepEqual(match(['Unique ID'], ['m2/F3A-01~z1'], ['m5/F3A-01~z2']), [['m2/F3A-01~z1', 'm2/F3A-01~z2'], 0, 0]);
  assert.deepEqual(match(['Element key', 'Unique ID', 'Element ID'], ['m2/F3A-01~z9', 'F3A-01', '9']), [[], 1, 0], 'a Part not here is not its element');
  assert.deepEqual(match(['Unique ID', 'Element ID'], ['gone', '9']), [[], 1, 0], 'nor one of the same number');
  assert.deepEqual(match(['Unique ID', 'Element ID'], [null, '9']), [['m2/F3A-01'], 0, 0]);
});

test('a CSV Excel wrote plainly in Central Europe, UTF-8 and UTF-16: the letters are read right, and what it was read as is said', async () => {
  const text = 'Unique ID;Status\r\nu1;Izvršeno – čćšžđ\r\n', cp = { š: 0x9a, '–': 0x96, č: 0xe8, ć: 0xe6, ž: 0x9e, đ: 0xf0 };
  const plain = Uint8Array.from([...text].map((c) => cp[c] ?? c.charCodeAt(0)));
  const wide = new Uint8Array([0xff, 0xfe, ...[...text].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
  for (const [bytes, as] of [[plain, 'Windows-1250'], [new TextEncoder().encode(text), 'UTF-8'], [new TextEncoder().encode(`\ufeff${text}`), 'UTF-8'], [wide, 'UTF-16']]) {
    const [sheet] = await readBook('a.csv', bytes);
    assert.deepEqual([sheet.rows, sheet.as], [[['Unique ID', 'Status'], ['u1', 'Izvršeno – čćšžđ']], as]);
  }
});
