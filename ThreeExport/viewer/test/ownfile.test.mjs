// Own parameters as an Excel file (src/ownfile.js): exported from one model, their definitions
// and, if chosen, their values; imported into another through a preview (planParams), one Undo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paramsBook, readParamsBook, planParams, previewValues, applyParams } from '../src/ownfile.js';
import { OwnParams } from '../src/ownparams.js';
import { readXlsxBook, sceneIndex } from '../src/ownimport.js';
import { xlsx } from '../src/xlsx.js';

/** The model the parameters were made in: four elements, three in the scene. */
function source() {
  const p = new OwnParams();
  p.define({ name: 'Status', kind: 'list', list: ['To do', 'Done; checked'] });
  p.define({ name: 'Pour', kind: 'number', unit: 'm³' });
  p.define({ name: 'Poured in', kind: 'date', format: 'mm.yyyy' });
  p.define({ name: 'Checked', kind: 'yesno' });
  p.define({ name: 'Note', kind: 'text' });
  p.set(['m1/a', 'm1/b'], 'Status', 'To do');
  p.set(['m1/a'], 'Pour', 12.25);
  p.set(['m1/a'], 'Poured in', '2026-12');
  p.set(['m1/b'], 'Checked', false);
  p.set(['m1/gone'], 'Note', 'not in the scene');
  const elements = [
    { key: 'm1/a', id: 1001, uniqueId: 'a' }, { key: 'm1/b', id: 1002, uniqueId: 'b' }, { key: 'm1/c', id: 1003, uniqueId: 'c' },
  ];
  return { p, elements };
}
const book = async (sheets) => readXlsxBook(xlsx({ sheets }));
/** Rows as read are as long as their last cell: padded to n for comparing. */
const pad = (rows, n) => rows.map((r) => Array.from({ length: n }, (_, i) => r[i] ?? null));

test('export: a sheet of definitions; with values, a second sheet of the elements in the scene that have one', async () => {
  const { p, elements } = source();
  const defsOnly = await book(paramsBook(p, { title: 'Most', elements }));
  assert.deepEqual(defsOnly.map((s) => s.name), ['Own parameters']);
  const rows = defsOnly[0].rows;
  const at = rows.findIndex((r) => r[0] === 'Name');
  assert.deepEqual(rows[at], ['Name', 'Kind', 'Unit', 'Values', 'Format']);
  assert.deepEqual(pad(rows.slice(at + 1), 5), [
    ['Status', 'List of values', null, 'To do\nDone; checked', null],
    ['Pour', 'Number', 'm³', null, null],
    ['Poured in', 'Date', null, null, 'mm.yyyy'],
    ['Checked', 'Yes / No', null, null, null],
    ['Note', 'Text', null, null, null],
  ], 'a list with a ";" in a value: one per line');
  assert.match(rows[0][0], /Own parameters – Most/);

  const withValues = await book(paramsBook(p, { title: 'Most', elements, values: true }));
  assert.deepEqual(withValues.map((s) => s.name), ['Own parameters', 'Values']);
  const v = withValues[1].rows;
  const h = v.findIndex((r) => r[0] === 'Element key');
  assert.deepEqual(v[h], ['Element key', 'Unique ID', 'Element ID', 'Status', 'Pour (m³)', 'Poured in', 'Checked', 'Note']);
  assert.deepEqual(pad(v.slice(h + 1), 8), [
    ['m1/a', 'a', '1001', 'To do', 12.25, '12.2026', null, null],
    ['m1/b', 'b', '1002', 'To do', null, null, 'No', null],
  ], 'numbers stay numbers, dates in their format; only elements in the scene with a value');

  // several files in the scene: which one each element is in
  const two = await book(paramsBook(p, { elements: elements.map((e, i) => ({ ...e, file: i ? 'B' : 'A' })), values: true }));
  assert.deepEqual(two[1].rows.slice(h).map((r) => r.slice(0, 5)), [['Element key', 'Unique ID', 'Element ID', 'File', 'Status'], ['m1/a', 'a', '1001', 'A', 'To do'], ['m1/b', 'b', '1002', 'B', 'To do']]);
});

test('reading: the definitions as written, or typed by hand (kinds in words, a list with ";", a format as an example); problems named', async () => {
  const { p, elements } = source();
  const read = readParamsBook(await book(paramsBook(p, { elements, values: true })));
  assert.deepEqual(read.defs, p.defs);
  assert.equal(read.values.length > 2, true);
  assert.deepEqual(read.problems, []);

  const hand = readParamsBook([{ name: 'Sheet1', rows: [
    ['My parameters'], [],
    ['name', 'KIND', 'Values', 'Format', 'Unit'],
    ['Phase', 'list', 'A; B ;C', null, null],
    ['Ok', 'yes/no', null, null, null],
    ['On', 'date', null, '12.2026', null],
    ['Day', 'Date', null, '2026-12-10', null],
    ['Len', 'number', null, null, 'm'],
    ['Odd', 'colour', null, null, null],
    [null, 'Text', null, null, null],
  ] }]);
  assert.deepEqual(hand.defs, [
    { name: 'Phase', kind: 'list', list: ['A', 'B', 'C'] },
    { name: 'Ok', kind: 'yesno' },
    { name: 'On', kind: 'date', format: 'mm.yyyy' },
    { name: 'Day', kind: 'date', format: 'yyyy-mm-dd' },
    { name: 'Len', kind: 'number', unit: 'm' },
  ]);
  assert.deepEqual(hand.problems, ['Odd: “colour” is not a kind (Text, Number, Yes / No, List of values, Date)']);
  assert.equal(hand.values, null);
  assert.equal(readParamsBook([{ name: 'Sheet1', rows: [['Unique ID', 'Pour'], ['a', 1]] }]), null, 'a table of values: not a parameters file');
});

test('the preview against this model: new, there already (a list gains values), another kind skipped, a file\'s name renamed; then one Undo', async () => {
  const { p, elements } = source();
  const file = readParamsBook(await book(paramsBook(p, { elements, values: true })));
  // another model: Status is a list with other values, Pour a text, a file has "Checked"
  const here = new OwnParams();
  here.define({ name: 'status', kind: 'list', list: ['Done; checked', 'Late'] });
  here.define({ name: 'Pour', kind: 'text' });
  const fileHas = (n) => ['checked', 'category'].includes(n.toLocaleLowerCase());
  const plan = planParams(file, here, fileHas);
  assert.deepEqual(plan.defs.map((d) => [d.file.name, d.action, d.name, d.text]), [
    ['Status', 'merge', 'status', 'There already: adds 1 list value (To do)'],
    ['Pour', 'skip', 'Pour', 'Skipped: here it is Text'],
    ['Poured in', 'new', 'Poured in', 'New'],
    ['Checked', 'new', 'Checked (own)', 'A file has “Checked”: becomes “Checked (own)”'],
    ['Note', 'new', 'Note', 'New'],
  ]);
  // this model's elements: a and b are here, c is not (another model shares two keys)
  const index = sceneIndex([{ key: 'm1/a', id: 1001, uniqueId: 'a' }, { key: 'm1/b', id: 1002, uniqueId: 'b' }]);
  const values = previewValues(plan, index, here);
  assert.deepEqual([values.matched, values.notFound, values.unclear], [2, 0, 0]);

  const take = plan.defs.map((d) => d.file.name !== 'Note');
  const r = applyParams(plan, take, { index, values: true }, here, fileHas, 'params.xlsx');
  assert.equal(r.step.text, 'Imported 3 own parameters (status, Poured in, Checked (own)) and 4 values from params.xlsx');
  assert.deepEqual(here.defs.map((d) => d.name), ['status', 'Pour', 'Poured in', 'Checked (own)']);
  assert.deepEqual(here.def('status').list, ['Done; checked', 'Late', 'To do']);
  assert.deepEqual(here.row('m1/a'), { status: 'To do', 'Poured in': '12.2026' });
  assert.deepEqual(here.row('m1/b'), { status: 'To do', 'Checked (own)': 'No' });
  assert.equal(here.get('m1/a', 'Pour'), null, 'skipped: its values too');
  here.undo(r.step);
  assert.deepEqual(here.defs.map((d) => [d.name, d.list ?? null]), [['status', ['Done; checked', 'Late']], ['Pour', null]]);
  assert.deepEqual(here.row('m1/a'), {});

  // definitions only, from a file with values
  const r2 = applyParams(plan, plan.defs.map(() => true), { index, values: false }, here, fileHas, 'params.xlsx');
  assert.equal(r2.step.text, 'Imported 4 own parameters (status, Poured in, Checked (own), Note) from params.xlsx');
  assert.deepEqual(here.row('m1/a'), {});
  // nothing new to do
  const again = planParams(readParamsBook(await book(paramsBook(here, { elements }))), here, fileHas);
  assert.deepEqual(again.defs.map((d) => d.action), ['same', 'same', 'same', 'same', 'same']);
  assert.equal(applyParams(again, again.defs.map(() => true), { index, values: false }, here, fileHas).step, null);
});

test('Parts and Zones: Parts on the Values sheet by key, the Zones on a sheet of their own by name, read back by name', async () => {
  const { p, elements } = source();
  p.set(['m1/a~z1'], 'Note', 'the part');
  p.set(['zone:z1'], 'Status', 'Done; checked');
  p.set(['zone:z1'], 'Pour', 3);
  p.set(['zone:z2'], 'Note', 'east');
  const scene = [...elements, { key: 'm1/a~z1' }];
  const zones = [{ key: 'zone:z1', name: 'Pour 1' }, { key: 'zone:z2', name: 'Pour 2' }, { key: 'zone:z3', name: 'Empty' }];
  const sheets = paramsBook(p, { title: 'Deck', elements: scene, values: true, zones });
  assert.deepEqual(sheets.map((s) => s.name), ['Own parameters', 'Values', 'Zones']);
  const z = sheets[2].rows;
  assert.deepEqual(z[3].map((c) => c.v), ['Zone', 'Status', 'Pour (m³)', 'Poured in', 'Checked', 'Note']);
  assert.deepEqual(z.slice(4).map((r) => [r[0], r[1], r[2]?.v ?? r[2], r[5]]), [['Pour 1', 'Done; checked', 3, null], ['Pour 2', null, null, 'east']]);
  assert.ok(sheets[1].rows.some((r) => r[0] === 'm1/a~z1' && r[7] === 'the part'), 'the Part by its key');
  // no Zone with a value: no Zones sheet
  assert.deepEqual(paramsBook(source().p, { elements, values: true, zones }).map((s) => s.name), ['Own parameters', 'Values']);

  // into another model: the Zones by name (case aside), one missing; the Part by its key
  const file = readParamsBook(await book(sheets));
  assert.equal(file.zones.length, 6);
  const q = new OwnParams();
  const plan = planParams(file, q);
  const here = [{ key: 'm2/other' }, { key: 'm1/a~z1' }, { key: 'zone:z7' }];
  const keyOf = (name) => ({ 'pour 1': 'zone:z7' }[name.toLocaleLowerCase()] ?? null);
  const preview = previewValues(plan, sceneIndex(here), q, { zoneKeyOf: keyOf });
  assert.deepEqual(preview.zones, { matched: 1, notFound: 1, twice: 0 });
  assert.equal(preview.matched, 1, 'the Part row');
  const r = applyParams(plan, plan.defs.map(() => true), { index: sceneIndex(here), values: true, zoneKeyOf: keyOf }, q);
  assert.equal(q.get('zone:z7', 'Status'), 'Done; checked');
  assert.equal(q.get('zone:z7', 'Pour'), 3);
  assert.equal(q.get('m1/a~z1', 'Note'), 'the part');
  assert.equal(r.values, 3);
  q.undo(r.step);
  assert.equal(q.get('zone:z7', 'Pour'), null);
  assert.equal(q.defs.length, 0);
  // without a way to name Zones, the Zones sheet is left
  assert.equal(previewValues(plan, sceneIndex(here), q).zones, null);
});

test('Date and Date (planned) are two parameters; values in another unit are turned into the one here, or stay out', async () => {
  const p = new OwnParams();
  p.define({ name: 'Date', kind: 'date', format: 'dd.mm.yyyy' });
  p.define({ name: 'Date (planned)', kind: 'date', format: 'dd.mm.yyyy' });
  p.define({ name: 'Pour', kind: 'number', unit: 'm³' });
  p.define({ name: 'Load', kind: 'number', unit: 'kg' });
  p.set(['m1/a'], 'Date', '2026-12-01');
  p.set(['m1/a'], 'Date (planned)', '2026-11-20');
  p.set(['m1/a'], 'Pour', 2.5);
  p.set(['m1/a'], 'Load', 100);
  const file = readParamsBook(await book(paramsBook(p, { elements: [{ key: 'm1/a' }], values: true })));
  const q = new OwnParams();
  q.define({ name: 'Pour', kind: 'number', unit: 'l' });
  q.define({ name: 'Load', kind: 'number', unit: 'm' });
  const plan = planParams(file, q), index = sceneIndex([{ key: 'm1/a' }]);
  assert.deepEqual(plan.defs.map((d) => d.text), ['New', 'New', 'There already (its values turned from m³ into l)', 'There already (in m here: its values, in kg, stay out)']);
  assert.deepEqual(previewValues(plan, index, q).counts, [1, 1, 1, 1]);
  const r = applyParams(plan, plan.defs.map(() => true), { index, values: true }, q);
  assert.deepEqual([q.get('m1/a', 'Date'), q.get('m1/a', 'Date (planned)'), q.get('m1/a', 'Pour'), q.get('m1/a', 'Load')], ['2026-12-01', '2026-11-20', 2500, null]);
  assert.deepEqual(r.errors, ['Load (kg): kg can\'t be turned into m']);
  // a cell typed by hand that can't be read as a number stays out, and is said
  const typed = readParamsBook([{ name: 'Own parameters', rows: [['Name', 'Kind', 'Unit'], ['Pour', 'Number', 'l']] }, { name: 'Values', rows: [['Element key', 'Pour (l)'], ['m1/a', '1.234,5'], ['m1/b', '1 250'], ['m1/c', '2 m3']] }]);
  const of = planParams(typed, q), done = applyParams(of, [true], { index: sceneIndex([{ key: 'm1/a' }, { key: 'm1/b' }, { key: 'm1/c' }]), values: true }, q);
  assert.deepEqual([done.errors, ['m1/a', 'm1/b', 'm1/c'].map((k) => q.get(k, 'Pour'))], [['1 value in Pour could not be read: left out'], [2500, 1250, 2000]]);
});
