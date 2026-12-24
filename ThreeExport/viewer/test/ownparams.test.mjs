// Own parameters (ownparams.js): kinds, names, values by Element key, the rows the viewer
// reads, Undo, and Save file's block.
import test from 'node:test';
import assert from 'node:assert/strict';
import { OwnParams, parseValue, valueText, formatNumber, renameIn, DATE_FORMATS, dateScale } from '../src/ownparams.js';
import { emptyFilter, matches, searchText, fieldValue, dateKey } from '../src/filter.js';
import { colourScheme, valueKey } from '../src/colour.js';
import { buildQto, VARIES } from '../src/qto.js';
import { pageParts } from '../src/page.js';
import { Look } from '../src/look.js';

const num = (unit = '') => ({ name: 'Pour', kind: 'number', unit });
const list = (...values) => ({ name: 'Status', kind: 'list', list: values });
const ok = (r) => { assert.equal(r.error, undefined, r.error); return r.value; };

test('values of each kind: typed or imported, read back, shown', () => {
  assert.equal(ok(parseValue({ kind: 'text' }, '  wall north  ')), 'wall north');
  assert.equal(ok(parseValue({ kind: 'text' }, '   ')), null, 'empty clears');

  const m3 = num('m³');
  assert.equal(ok(parseValue(m3, '12,5')), 12.5);
  assert.equal(ok(parseValue(m3, '12.5 m³')), 12.5, 'its own unit may be typed');
  assert.equal(ok(parseValue(m3, '1 234,5')), 1234.5);
  assert.deepEqual(['1.500', '1,500', '1.234,5', '1,234.5', '12 37', '12 kg'].map((t) => parseValue(m3, t)), [{ value: 1.5 }, { value: 1.5 },
    { error: 'Two decimal signs. Write 1234.5' }, { error: 'Two decimal signs. Write 1234.5' }, { error: 'Not one number. Write it without spaces, as 1500' }, { error: "kg can't be turned into m³" }]);
  assert.deepEqual([ok(parseValue(m3, '250 dm³')), ok(parseValue(num('m'), '1200 mm')), ok(parseValue(num('kg'), '1.5 t')), ok(parseValue(num(), '50%'))], [0.25, 1.2, 1500, 50], 'another unit of its kind is turned into it');
  assert.equal(ok(parseValue(m3, '-3')), -3);
  assert.equal(ok(parseValue(m3, 7)), 7);
  for (const bad of ['1.2.3', 'abc', '12 kg', '5x']) assert.ok(parseValue(m3, bad).error, bad);
  assert.equal(valueText(m3, 12.5), '12.5 m³');
  assert.equal(valueText(num(), 0.1 + 0.2), '0.3');
  assert.equal(formatNumber(1e-7), '0.0000001');
  assert.equal(formatNumber(123456789.123), '123456789.1');

  const yn = { kind: 'yesno' };
  for (const y of ['yes', 'Yes', 'TRUE', '1', 'da', 'x', true]) assert.equal(ok(parseValue(yn, y)), true, String(y));
  for (const n of ['no', 'N', 'false', '0', 'ne', false]) assert.equal(ok(parseValue(yn, n)), false, String(n));
  assert.ok(parseValue(yn, 'maybe').error);
  assert.equal(valueText(yn, true), 'Yes');
  assert.equal(valueText(yn, false), 'No');

  const st = list('Poured', 'Checked');
  assert.equal(ok(parseValue(st, 'poured')), 'Poured', 'the list\'s own spelling');
  assert.deepEqual(parseValue(st, 'Rejected'), { error: '"Rejected" is not in the list', add: 'Rejected' });

  const day = { kind: 'date' };
  assert.equal(ok(parseValue(day, '2026-12-10')), '2026-12-10');
  assert.equal(ok(parseValue(day, '10.12.2026')), '2026-12-10');
  assert.equal(ok(parseValue(day, '1. 2. 2027.')), '2027-02-01');
  assert.equal(ok(parseValue(day, 46000)), '2025-12-09', 'a spreadsheet\'s day number');
  assert.equal(ok(parseValue(day, new Date(2026, 11, 10))), '2026-12-10');
  for (const bad of ['2026-02-30', '12/10/2026', '46000', 'soon']) assert.ok(parseValue(day, bad).error, bad);
});

test('names: unique without case, never one a file has; a name that is free is suggested', () => {
  const p = new OwnParams();
  const fileHas = new Set(['status', 'comments', 'status (own)']);
  const taken = (n) => fileHas.has(n.toLocaleLowerCase());
  assert.equal(p.define({ name: ' ', kind: 'text' }).error, 'Give it a name');
  assert.deepEqual(p.define({ name: 'Status', kind: 'list', list: [] }, taken),
    { error: 'A file has a parameter "Status" already', suggest: 'Status (own 2)' });
  assert.equal(p.define({ name: 'Comments', kind: 'text' }, taken).suggest, 'Comments (own)');
  assert.ok(p.define({ name: 'Pour', kind: 'number', unit: 'm³' }, taken).step);
  assert.equal(p.define({ name: 'POUR', kind: 'text' }, taken).error, 'There is an own parameter "Pour" already');
  assert.equal(p.define({ name: 'Odd', kind: 'colour' }).error, 'Choose a kind');
  assert.equal(p.def('pour').name, 'Pour');
  // a list keeps its values once each, in order
  p.define({ name: 'Crew', kind: 'list', list: ['A', ' B ', 'a', '', 'C'] });
  assert.deepEqual(p.def('Crew').list, ['A', 'B', 'C']);
  assert.deepEqual(p.defs.map((d) => d.name), ['Pour', 'Crew']);
});

test('values by Element key: each Element\'s row holds the texts Filter, Colour and Quantities read', () => {
  const p = new OwnParams();
  p.define({ name: 'Pour', kind: 'number', unit: 'm³' });
  p.define(list('Poured', 'Checked'));
  const row = p.row('m1/a');
  assert.equal(p.row('m1/a'), row, 'the same object for good');
  const step = p.set(['m1/a', 'm1/b', 'm1/a'], 'Pour', 12.5);
  assert.equal(step.text, 'Pour = 12.5 m³ on 2 elements');
  assert.deepEqual(row, { Pour: '12.5 m³' });
  assert.equal(p.get('m1/b', 'pour'), 12.5);
  assert.equal(p.set(['m1/a', 'm1/b'], 'Pour', 12.5), null, 'nothing changed: no step');
  assert.equal(p.count('Pour'), 2);
  // a value not in the list joins it
  const add = p.set(['m2/c'], 'Status', 'Rejected');
  assert.equal(add.added, 'Rejected');
  assert.deepEqual(p.def('Status').list, ['Poured', 'Checked', 'Rejected']);
  // clearing
  const clear = p.set(['m1/a'], 'Pour', null);
  assert.equal(clear.text, 'Cleared Pour on 1 element');
  assert.deepEqual(row, {});
  assert.equal(p.count(), 2, 'Elements with any value');
  assert.equal(p.count(null, ['m1/a', 'm2/c']), 1);
});

test('Undo takes back each change, newest first: values, a new one, unit and list, rename, delete', () => {
  const p = new OwnParams();
  const states = [p.save()];
  const steps = [];
  const did = (step) => { assert.ok(step); steps.push(step); states.push(JSON.parse(JSON.stringify(p.save()))); };
  did(p.define({ name: 'Pour', kind: 'number', unit: 'm³' }).step);
  did(p.define(list('Poured', 'Checked')).step);
  did(p.set(['k1', 'k2'], 'Pour', 3));
  did(p.set(['k2', 'k3'], 'Status', 'Checked'));
  did(p.set(['k1'], 'Status', 'Rejected'));
  const r1 = p.row('k1'), r2 = p.row('k2');
  assert.deepEqual(r1, { Pour: '3 m³', Status: 'Rejected' });
  // the unit: the texts follow
  did(p.update('Pour', { unit: 'm' }).step);
  assert.equal(r1.Pour, '3 m');
  // a list value taken out clears it where it was set
  const upd = p.update('Status', { list: ['Poured', 'Rejected'] });
  did(upd.step);
  assert.equal(upd.cleared, 2);
  assert.equal(r2.Status, undefined);
  assert.equal(r1.Status, 'Rejected');
  // rename keeps the values under the new name
  did(p.rename('Status', 'State').step);
  assert.deepEqual(r1, { Pour: '3 m', State: 'Rejected' });
  assert.equal(p.get('k1', 'State'), 'Rejected');
  // delete
  const del = p.remove('Pour').step;
  did(del);
  assert.equal(del.count, 2);
  assert.deepEqual(r1, { State: 'Rejected' });

  // back one step at a time: each lands where the step before it left things
  for (let i = steps.length - 1; i >= 0; i--) {
    p.undo(steps[i]);
    assert.deepEqual(p.save(), states[i], `after taking back step ${i + 1} (${steps[i].text})`);
  }
  assert.equal(p.save(), null);
  assert.deepEqual(r1, {});
  assert.deepEqual(r2, {});
});

test('Undo of a delete puts it back in its place with its values; undo of rename moves them back', () => {
  const p = new OwnParams();
  p.define({ name: 'A', kind: 'text' });
  p.define({ name: 'B', kind: 'yesno' });
  p.define({ name: 'C', kind: 'date' });
  p.set(['k'], 'B', true);
  const row = p.row('k');
  const del = p.remove('B').step;
  assert.deepEqual(row, {});
  assert.deepEqual(p.undo(del), ['B']);
  assert.deepEqual(p.defs.map((d) => d.name), ['A', 'B', 'C']);
  assert.deepEqual(row, { B: 'Yes' });
  const ren = p.rename('B', 'Done').step;
  assert.deepEqual(row, { Done: 'Yes' });
  assert.deepEqual(p.undo(ren), ['Done', 'B']);
  assert.deepEqual(row, { B: 'Yes' });
  assert.equal(p.rename('B', 'b').step.to, 'b', 'its own name in another case is allowed');
  const def = p.define({ name: 'D', kind: 'text' }).step;
  // a value given since would be lost with it, for good: it stays until that is taken back (Delete asks)
  const x = p.set(['k'], 'D', 'x');
  assert.deepEqual([p.undo(def), row.D], [[], 'x']);
  p.undo(x);
  assert.deepEqual([p.undo(def), p.def('D'), row.D], [['D'], null, undefined]);
});

test('Save file: definitions and the values of the Elements in the scene; read back the same', () => {
  const p = new OwnParams();
  p.define({ name: 'Pour', kind: 'number', unit: 'm³' });
  p.define(list('Poured', 'Checked'));
  p.define({ name: 'Done', kind: 'yesno' });
  p.define({ name: 'On', kind: 'date' });
  p.define({ name: 'Note', kind: 'text' });
  p.set(['m1/a'], 'Pour', 4.25);
  p.set(['m1/a', 'm2/b'], 'Status', 'Poured');
  p.set(['m2/b'], 'Done', false);
  p.set(['m2/b'], 'On', '2026-12-10');
  p.set(['m1/gone'], 'Note', 'from an older version');
  const all = p.save();
  assert.deepEqual(all.defs[0], { name: 'Pour', kind: 'number', unit: 'm³' });
  assert.deepEqual(all.values['m2/b'], { Status: 'Poured', Done: false, On: '2026-12-10' });
  // only the Elements in the scene
  const present = new Set(['m1/a', 'm2/b']);
  const saved = JSON.parse(JSON.stringify(p.save(present)));
  assert.deepEqual(Object.keys(saved.values).sort(), ['m1/a', 'm2/b']);
  const back = new OwnParams(saved);
  assert.deepEqual(back.save(), saved);
  assert.deepEqual(back.row('m1/a'), { Pour: '4.25 m³', Status: 'Poured' });
  assert.deepEqual(back.row('m2/b'), { Status: 'Poured', Done: 'No', On: '2026-12-10' });
  assert.equal(new OwnParams().save(), null, 'nothing to save without own parameters');
});

test('a damaged or hand-edited block: what makes sense is kept, the rest left out', () => {
  const p = new OwnParams({
    version: 1,
    defs: [
      { name: 'Pour', kind: 'number', unit: 'm³' }, { name: 'pour', kind: 'text' }, { name: '', kind: 'text' },
      { name: 'Colour', kind: 'colour' }, null, { name: 'Status', kind: 'list', list: ['Poured'] },
    ],
    values: {
      'm1/a': { Pour: '7,5', Status: 'Checked', Nope: 1 },
      'm1/b': { Pour: 'lots' },
      'm1/c': null,
    },
  });
  assert.deepEqual(p.defs.map((d) => d.name), ['Pour', 'Status']);
  assert.deepEqual(p.row('m1/a'), { Pour: '7.5 m³', Status: 'Checked' });
  assert.deepEqual(p.def('Status').list, ['Poured', 'Checked'], 'a saved value missing from its list joins it');
  assert.deepEqual(p.row('m1/b'), {});
  assert.equal(new OwnParams('nonsense').save(), null);
});

// ---------- like any parameter: Filter, Colour by, Quantities ----------
/** Three walls of one file with own values, as the viewer has them: each Element's data carries its row. */
function walls() {
  const p = new OwnParams();
  p.define({ name: 'Pour', kind: 'number', unit: 'm³' });
  p.define({ name: 'Status', kind: 'list', list: ['Planned', 'Poured', 'Checked'] });
  p.define({ name: 'Poured on', kind: 'date' });
  p.define({ name: 'Done', kind: 'yesno' });
  const ds = ['a', 'b', 'c'].map((k, i) => ({ id: 100 + i, category: 'Walls', type: 'Zid 25', params: { Mark: `W${i}` }, own: p.row(`m1/${k}`) }));
  p.set(['m1/a', 'm1/b'], 'Pour', 2.5);
  p.set(['m1/c'], 'Pour', 4);
  p.set(['m1/a'], 'Status', 'Checked');
  p.set(['m1/b', 'm1/c'], 'Status', 'Poured');
  p.set(['m1/a'], 'Poured on', '2026-12-01');
  p.set(['m1/b'], 'Poured on', '2026-12-10');
  p.set(['m1/c'], 'Poured on', '2027-01-05');
  p.set(['m1/a', 'm1/c'], 'Done', true);
  return { p, ds };
}
const ruleFilter = (...rules) => ({ ...emptyFilter(), rules: rules.map(([name, op, value = '']) => ({ name, op, value })) });
const ids = (ds, state) => ds.filter((d) => matches({ d }, state)).map((d) => d.id);

test('Filter reads them like any parameter: rules, numbers with their unit, dates later and earlier, search', () => {
  const { p, ds } = walls();
  assert.equal(fieldValue(ds[0], 'Pour'), '2.5 m³');
  assert.equal(fieldValue(ds[0], 'Mark'), 'W0', 'the file\'s own parameters as before');
  assert.deepEqual(ids(ds, ruleFilter(['Status', 'eq', 'poured'])), [101, 102]);
  assert.deepEqual(ids(ds, ruleFilter(['Pour', 'gt', '3'])), [102]);
  assert.deepEqual(ids(ds, ruleFilter(['Done', 'eq', 'yes'])), [100, 102]);
  assert.deepEqual(ids(ds, ruleFilter(['Done', 'hasnot'])), [101]);
  assert.deepEqual(ids(ds, ruleFilter(['Poured on', 'ge', '2026-12-10'])), [101, 102], 'on or after');
  assert.deepEqual(ids(ds, ruleFilter(['Poured on', 'lt', '10.12.2026'])), [100], 'before, written the local way');
  assert.deepEqual(ids(ds, ruleFilter(['Poured on', 'eq', '5.1.2027'])), [102]);
  // search finds own values; the viewer builds each Element's search text again when they change
  assert.deepEqual(ds.filter((d) => matches({ d, text: searchText(d) }, { ...emptyFilter(), search: 'checked' })).map((d) => d.id), [100]);
  p.set(['m1/b'], 'Status', 'Checked');
  assert.deepEqual(ds.filter((d) => matches({ d, text: searchText(d) }, { ...emptyFilter(), search: 'checked' })).map((d) => d.id), [100, 101]);
});

test('Colour by: a list in its own order, yes / no, dates as a range from earliest to latest', () => {
  const { p, ds } = walls();
  const items = (name) => ds.map((d) => valueKey(fieldValue(d, name)));
  const list = colourScheme(items('Status'), 'auto', { order: p.def('Status').list });
  assert.deepEqual(list.entries.map((e) => [e.label, e.tone, e.count]), [['Poured', 's1', 2], ['Checked', 's2', 1]],
    'the list\'s order, not the most common or the alphabet');
  const plain = colourScheme(items('Status'), 'auto');
  assert.deepEqual(plain.entries.map((e) => e.label), ['Checked', 'Poured']);
  const yn = colourScheme(items('Done'), 'auto', { order: ['Yes', 'No'] });
  assert.deepEqual(yn.entries.map((e) => e.label), ['Yes', '(none)']);
  const dates = colourScheme(items('Poured on'), 'auto', { dates: true });
  assert.equal(dates.kind, 'range', 'three dates are already a range');
  assert.deepEqual(dates.entries.map((e) => e.label), ['2026-12-01', '2026-12-10', '2027-01-05']);
  assert.deepEqual(dates.entries.map((e) => e.tone), ['q1', 'q3', 'q4'], 'light to dark: earliest to latest');
  assert.equal(dates.entryOf('2027-01-05'), 2);
});

test('Quantities: group by them, sum a number with its unit', () => {
  const { ds } = walls();
  const t = buildQto(ds, { groupBy: ['Status'], columns: [{ name: 'Pour' }, { name: 'Done' }] });
  assert.deepEqual(t.head.map((h) => h.label), ['Status', 'Count', 'Pour (m³)', 'Done']);
  const rows = t.rows.map((r) => [r.kind, ...r.cells.map((v) => (v === VARIES ? 'varies' : v))]);
  assert.deepEqual(rows, [
    ['group', 'Checked', 1, 2.5, 'Yes'],
    ['group', 'Poured', 2, 6.5, 'Yes'],     // an empty value does not count as different
    ['total', 'Total', 3, 9, 'Yes'],
  ]);
});

test('renameIn: the filter, Colour by and the Quantities table (formulas too) follow a new name', () => {
  const state = {
    filter: { rules: [{ name: 'status', op: 'eq', value: 'Poured' }, { name: 'Mark', op: 'has', value: '' }] },
    colour: { field: 'Status', kind: 'auto' },
    qto: { spec: { groupBy: ['Category', 'Status'], columns: [{ name: 'Status' }, { name: 'Twice', formula: '[Status] * 2 + [ Status ] + [Statuses]' }] } },
  };
  assert.equal(renameIn(state, 'Status', 'State'), true);
  assert.deepEqual(state.filter.rules.map((r) => r.name), ['State', 'Mark']);
  assert.equal(state.colour.field, 'State');
  assert.deepEqual(state.qto.spec.groupBy, ['Category', 'State']);
  assert.deepEqual(state.qto.spec.columns, [{ name: 'State' }, { name: 'Twice', formula: '[State] * 2 + [State] + [Statuses]' }]);
  assert.equal(renameIn(state, 'Status', 'State'), false, 'nothing left to rename');
  assert.equal(renameIn({}, 'a', 'b'), false, 'a View without these');
});

test('Save file writes the block after the views; the Look tells the viewer of each step to undo', () => {
  const parts = pageParts('<html><!--m--></html>', { version: 2 }, 'H4sI', { mark: '<!--m-->', params: { version: 1, defs: [], values: { 'm1/a': { Note: '</script>' } } } });
  const html = parts.join('');
  assert.match(html, /<script id="rte-views"[^>]*>.*<\/script><script id="pb-params" type="application\/json">\{"version":1/);
  assert.ok(!html.includes('"</script>"'), 'a value cannot end the element');
  assert.ok(!pageParts('<html><!--m--></html>', {}, 'H4sI', { mark: '<!--m-->' }).join('').includes('pb-params'), 'none: no block');

  const es = [{ meshes: [] }, { meshes: [] }];
  const look = new Look(es);
  let steps = 0;
  look.onStep = () => { steps++; };
  look.hide([es[0]]);
  look.isolate([es[1]]);
  assert.equal(steps, 2);
  look.undo();
  assert.equal(steps, 2, 'taking a step back is not a new step');
});

// ---------- dates: a day, or only a month and year, each date parameter written its own way ----------
const dateDef = (format) => ({ kind: 'date', format });

test('dates: each date parameter has a format, a day (10.12.2026, 2026-12-10, 2026/12/10) or a month (12.2026, 2026-12, 2026/12)', () => {
  assert.deepEqual(DATE_FORMATS.map((f) => [f.id, f.label, f.month]), [
    ['yyyy-mm-dd', '2026-12-10', false], ['dd.mm.yyyy', '10.12.2026', false], ['yyyy/mm/dd', '2026/12/10', false],
    ['yyyy-mm', '2026-12', true], ['mm.yyyy', '12.2026', true], ['yyyy/mm', '2026/12', true],
  ]);
  const ok = (r) => { assert.equal(r.error, undefined, r.error); return r.value; };
  const [iso, dots, slash] = ['yyyy-mm-dd', 'dd.mm.yyyy', 'yyyy/mm/dd'].map(dateDef);
  const [mIso, mDots, mSlash] = ['yyyy-mm', 'mm.yyyy', 'yyyy/mm'].map(dateDef);
  // a day: typed any of the three ways, kept as YYYY-MM-DD, shown in the parameter's format
  for (const typed of ['2026-12-10', '10.12.2026', '10. 12. 2026.', '2026/12/10']) assert.equal(ok(parseValue(dots, typed)), '2026-12-10', typed);
  assert.equal(ok(parseValue(slash, '2026/1/5')), '2026-01-05');
  assert.deepEqual([iso, dots, slash].map((d) => valueText(d, '2026-01-05')), ['2026-01-05', '05.01.2026', '2026/01/05']);
  assert.equal(valueText({ kind: 'date' }, '2026-01-05'), '2026-01-05', 'made before formats: as it was');
  assert.equal(parseValue(dots, '12.2026').error, 'Give the day too, as in 10.12.2026');
  assert.equal(parseValue(slash, 'soon').error, 'Not a date: write it as 2026/12/10');
  assert.ok(parseValue(dots, '2026/02/30').error, 'no such day');
  // a month: a day typed is taken as its month; kept as YYYY-MM
  for (const typed of ['12.2026', '12.2026.', '2026-12', '2026/12', '2026/12/10', '10.12.2026']) assert.equal(ok(parseValue(mDots, typed)), '2026-12', typed);
  assert.equal(ok(parseValue(mDots, '3.2027')), '2027-03');
  assert.equal(ok(parseValue(mDots, 46366)), '2026-12', 'an Excel date cell');
  assert.equal(ok(parseValue(mDots, 12.2026)), '2026-12', 'an Excel cell that made 12.2026 a number');
  assert.deepEqual([mIso, mDots, mSlash].map((d) => valueText(d, '2026-03')), ['2026-03', '03.2026', '2026/03']);
  assert.equal(parseValue(mDots, '13.2026').error, 'Not a date: write it as 12.2026');
});

test('a date parameter\'s format can change: to a month the days are dropped (Undo brings them back); back to a day only with no values; saved', () => {
  const p = new OwnParams();
  p.define({ name: 'Poured on', kind: 'date', format: 'dd.mm.yyyy' });
  p.define({ name: 'Old', kind: 'date' });
  assert.equal(p.def('Old').format, 'yyyy-mm-dd', 'made before formats: as it was');
  p.set(['m1/a'], 'Poured on', '2026-12-10');
  p.set(['m1/b'], 'Poured on', '2026-11-03');
  assert.equal(p.row('m1/a')['Poured on'], '10.12.2026');
  let r = p.update('Poured on', { format: 'yyyy/mm/dd' });
  assert.equal(r.dropped, 0);
  assert.equal(p.row('m1/a')['Poured on'], '2026/12/10');
  r = p.update('Poured on', { format: 'mm.yyyy' });
  assert.equal(r.dropped, 2);
  assert.equal(r.step.text, 'Poured on written as 12.2026');
  assert.equal(p.get('m1/a', 'Poured on'), '2026-12');
  assert.equal(p.row('m1/b')['Poured on'], '11.2026');
  assert.equal(p.update('Poured on', { format: 'dd.mm.yyyy' }).error, 'Its 2 values have no day: clear them first, or keep a month format');
  p.undo(r.step);
  assert.equal(p.def('Poured on').format, 'yyyy/mm/dd');
  assert.equal(p.get('m1/a', 'Poured on'), '2026-12-10');
  assert.equal(p.row('m1/a')['Poured on'], '2026/12/10');
  assert.equal(p.update('Old', { format: 'nonsense' }).error, 'Choose a format');
  // saved with its format, read back
  p.update('Poured on', { format: 'yyyy-mm' });
  const saved = JSON.parse(JSON.stringify(p.save()));
  assert.deepEqual(saved.defs, [{ name: 'Poured on', kind: 'date', format: 'yyyy-mm' }, { name: 'Old', kind: 'date', format: 'yyyy-mm-dd' }]);
  assert.deepEqual(saved.values['m1/a'], { 'Poured on': '2026-12' });
  const q = new OwnParams(saved);
  assert.equal(q.row('m1/a')['Poured on'], '2026-12');
  assert.equal(new OwnParams({ defs: [{ name: 'X', kind: 'date', format: 'nonsense' }] }).def('X').format, 'yyyy-mm-dd');
  const old = new OwnParams({ defs: [{ name: 'X', kind: 'date' }], values: { k: { X: '2026-12-10' } } });
  assert.equal(old.row('k').X, '2026-12-10', 'a file saved before formats opens as it was');
});

test('dates in other formats and months: Filter compares them in time, Colour by labels them in the format, Quantities sorts them in time', () => {
  const p = new OwnParams();
  p.define({ name: 'Day', kind: 'date', format: 'dd.mm.yyyy' });
  p.define({ name: 'Month', kind: 'date', format: 'mm.yyyy' });
  const ds = ['a', 'b', 'c'].map((k, i) => ({ id: 100 + i, params: {}, own: p.row(`m1/${k}`) }));
  p.set(['m1/a'], 'Day', '2026-12-10');
  p.set(['m1/b'], 'Day', '2027-01-05');
  p.set(['m1/c'], 'Day', '2026-02-28');
  p.set(['m1/a'], 'Month', '2026-12');
  p.set(['m1/b'], 'Month', '2027-01');
  p.set(['m1/c'], 'Month', '2026-02');
  assert.deepEqual(ids(ds, ruleFilter(['Day', 'gt', '2026/12/31'])), [101]);
  assert.deepEqual(ids(ds, ruleFilter(['Month', 'ge', '12.2026'])), [100, 101]);
  assert.deepEqual(ids(ds, ruleFilter(['Month', 'lt', '2026/12'])), [102]);
  assert.deepEqual(ids(ds, ruleFilter(['Month', 'eq', '2026-12-15'])), [100], 'a day in that month');
  assert.deepEqual(ids(ds, ruleFilter(['Day', 'eq', '12.2026'])), [100], 'the days of a month');
  assert.deepEqual(ids(ds, ruleFilter(['Month', 'lt', '1.2027'])), [100, 102], 'a month typed with one digit');
  // a number with four decimals is no date
  assert.deepEqual(['3.1415', '1.2026', '12.2026', '2026/12', '2026/12/10'].map((v) => dateKey(v)), [null, null, '2026-12', '2026-12', '2026-12-10']);
  // Colour by: earliest to latest, labelled in the format; values in time order too
  const items = (name) => ds.map((d) => valueKey(fieldValue(d, name)));
  const day = colourScheme(items('Day'), 'auto', { dates: dateScale(p.def('Day')) });
  assert.equal(day.kind, 'range');
  assert.deepEqual(day.entries.map((e) => e.label), ['28.02.2026', '10.12.2026', '05.01.2027']);
  const month = colourScheme(items('Month'), 'auto', { dates: dateScale(p.def('Month')) });
  assert.deepEqual(month.entries.map((e) => e.label), ['02.2026', '12.2026', '01.2027']);
  const values = colourScheme(items('Day'), 'values', { dates: dateScale(p.def('Day')) });
  assert.deepEqual(values.entries.map((e) => e.label), ['28.02.2026', '10.12.2026', '05.01.2027']);
  // Quantities: groups in time order
  assert.deepEqual(buildQto(ds, { groupBy: ['Day'], columns: [] }).rows.map((r) => r.keys[0]), ['28.02.2026', '10.12.2026', '05.01.2027', 'Total']);
  assert.deepEqual(buildQto(ds, { groupBy: ['Month'], columns: [] }).rows.map((r) => r.keys[0]), ['02.2026', '12.2026', '01.2027', 'Total']);
});

test('Undo of an older change: what was given since stays; a parameter renamed since is found; a list value still in use stays', () => {
  const own = new OwnParams();
  own.define({ name: 'Status', kind: 'list', list: ['Planned'] });
  const all = own.set(['a', 'b', 'c'], 'Status', 'Poured'), one = own.set(['b'], 'Status', 'Planned');
  assert.equal(all.added, 'Poured');
  own.rename('Status', 'Status (own)');
  assert.deepEqual(own.undo(all), ['Status (own)']);
  assert.deepEqual(['a', 'b', 'c'].map((k) => own.get(k, 'Status (own)')), [null, 'Planned', null]);
  assert.deepEqual(own.def('Status (own)').list, ['Planned']);
  // nothing left of it to take back
  own.set(['b'], 'Status (own)', 'Planned');
  const again = own.set(['a'], 'Status (own)', 'Planned');
  own.set(['a'], 'Status (own)', null);
  assert.deepEqual([own.undo(again), own.get('a', 'Status (own)')], [[], null]);
  assert.deepEqual([own.undo(one), own.get('b', 'Status (own)')], [['Status (own)'], 'Poured']);
  // a value added to the list with it stays there while something else has it
  const added = own.set(['a'], 'Status (own)', 'Cured');
  own.set(['c'], 'Status (own)', 'Cured');
  own.undo(added);
  assert.deepEqual([own.get('a', 'Status (own)'), own.get('c', 'Status (own)'), own.def('Status (own)').list.includes('Cured')], [null, 'Cured', true]);
  // a unit changed, then the name: Undo of the unit leaves the name
  own.define({ name: 'Pour', kind: 'number', unit: 'm³' });
  const unit = own.update('Pour', { unit: 'm3' }).step, name = own.rename('Pour', 'Cast').step;
  own.undo(unit);
  assert.deepEqual([own.def('Cast').unit, own.undo(name), own.def('Pour').unit], ['m³', ['Cast', 'Pour'], 'm³']);
});

test('numbers shared by an Area\'s pieces: given at once, and taken back as they were, also over a value typed since and a new name', () => {
  const p = new OwnParams();
  p.define({ name: 'Paint', kind: 'number', unit: 'kg' });
  p.define({ name: 'Status', kind: 'text' });
  p.set(['a1'], 'Paint', 100);
  p.set(['a1'], 'Status', 'done');
  p.copy('a1', 'a2', ['Paint']);
  assert.deepEqual([p.row('a2'), p.count('Paint')], [{ Status: 'done' }, 1]);
  const before = p.give([['a1', 'Paint', 60], ['a2', 'Paint', 40]]);
  assert.deepEqual([p.row('a1').Paint, p.row('a2').Paint], ['60 kg', '40 kg']);
  const typed = p.set(['a1'], 'Paint', 70);
  p.rename('Paint', 'Coat');
  p.takeBack(before);
  assert.deepEqual([p.row('a1').Coat, p.get('a2', 'Coat')], ['100 kg', null]);
  assert.deepEqual(p.undo(typed), [], 'what was typed for a piece that is gone: nothing to take back');
  assert.equal(p.get('a1', 'Coat'), 100);
  // the parameter deleted and back: another definition of that name
  const more = p.give([['a1', 'Coat', 5]]), gone = p.remove('Coat');
  p.undo(gone.step);
  p.takeBack(more);
  assert.equal(p.get('a1', 'Coat'), 100);
});

test('numbers shared by an Area\'s pieces, taken back while later steps stay: the first of them for a piece goes back to what was before the sharing', () => {
  const fresh = () => { const p = new OwnParams(); p.define({ name: 'Paint', kind: 'number', unit: 'kg' }); p.set(['a1'], 'Paint', 100); return { p, before: p.give([['a1', 'Paint', 60], ['a2', 'Paint', 40]]) }; };
  // the old number typed back
  const one = fresh(), typed = one.p.set(['a1'], 'Paint', 100);
  one.p.takeBack(one.before, [typed]);
  one.p.undo(typed);
  assert.equal(one.p.get('a1', 'Paint'), 100);
  // the parameter deleted: back with what there was
  const two = fresh(), gone = two.p.remove('Paint').step;
  two.p.takeBack(two.before, ['look', gone]);
  two.p.undo(gone);
  assert.deepEqual([two.p.get('a1', 'Paint'), two.p.get('a2', 'Paint')], [100, null]);
  // typed twice, in an import too: only the first of them knew the shared one
  const three = fresh(), first = three.p.set(['a1'], 'Paint', 70), last = three.p.set(['a1'], 'Paint', 100);
  three.p.takeBack(three.before, [{ kind: 'batch', steps: [first] }, last]);
  three.p.undo(last);
  assert.equal(three.p.get('a1', 'Paint'), 70);
  three.p.undo(first);
  assert.equal(three.p.get('a1', 'Paint'), 100);
});
