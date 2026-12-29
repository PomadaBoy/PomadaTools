// The colour legend's rows (src/colour.js colourScheme): what the viewer works out in the unit and the
// decimals of Settings, a File's own text as it writes it, a range as a column of Quantities, thousands
// set apart; and what is picked for a row found again when it is written otherwise. In the page: legend-page.test.mjs.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { colourScheme, pickRow, numberOf, NOT_A_NUMBER } from '../src/colour.js';
import { NONE } from '../src/filter.js';
import { setUnit, resetUnits, columnIn } from '../src/units.js';
import { buildQto, cellText, isName } from '../src/qto.js';

afterEach(resetUnits);
const labels = (s) => s.entries.map((e) => e.label);
const counts = (s) => s.entries.map((e) => e.count);
/** The rows' colours by what was picked: names as kept -> a colour. */
const coloured = (s, picked) => { const at = s.pickedRows(picked); return s.entries.map((_, i) => at.get(i) ?? null); };
/** What is kept when row i gets this colour, with what was kept before. */
const pick = (s, i, value, kept = {}) => { pickRow(s, i, kept, value); return kept; };

test('what the viewer works out, each value: in the unit and decimals of Settings, with the unit; what reads the same is one row; by size', () => {
  const volumes = [3.5999999999999996, 3.6, 12, null, 1.25, 1.3], of = () => colourScheme(volumes, 'values', { kind: 'volume' });
  assert.deepEqual([labels(of()), counts(of())], [['1.25 m³', '1.3 m³', '3.6 m³', '12 m³', NONE], [1, 1, 2, 1, 1]]);
  setUnit('volume', 'dm³');
  assert.deepEqual(labels(of()), ['1250 dm³', '1300 dm³', '3600 dm³', '12000 dm³', NONE]);
  setUnit('volume', 'm³', 1);
  assert.deepEqual([labels(of()), counts(of())], [['1.3 m³', '3.6 m³', '12 m³', NONE], [2, 2, 1, 1]]);
  setUnit('area', 'm²', 1);
  assert.deepEqual(labels(colourScheme([12, 7.25], 'values', { kind: 'area' })), ['7.3 m²', '12.0 m²']);
  setUnit('weight', 't');
  assert.deepEqual(labels(colourScheme([12500, 950], 'values', { kind: 'weight' })), ['0.95 t', '12.5 t']);
  const s = of();
  assert.deepEqual([s.entryOf(1.25), s.entryOf(1.3), s.entryOf(3.6), s.entryOf(null)], [0, 0, 1, 3]);
  assert.deepEqual(volumes.map((_, i) => s.rowAt(i)), volumes.map((v) => s.entryOf(v)));
});

test('what the viewer works out, a range: in the unit and decimals of Settings; more decimals where two steps would read the same', () => {
  const of = (list) => colourScheme(list, 'range', { kind: 'volume' });
  const volumes = [0.5, 1.25, 3.5999999999999996, 3.6, 8.123456, 12];
  assert.deepEqual(labels(of(volumes)), ['0.5 m³', '1.25 m³', '3.6 m³', '8.123 – 12 m³']);
  setUnit('volume', 'dm³');
  assert.deepEqual(labels(of(volumes)), ['500 dm³', '1250 dm³', '3600 dm³', '8123 – 12000 dm³']);
  setUnit('volume', 'm³', 0);
  assert.deepEqual(labels(of([2, 2.1, 2.2, 2.3])), ['2 m³', '2.1 m³', '2.2 m³', '2.3 m³']);
  assert.deepEqual(labels(of([1, 2, 3, 4])), ['1 m³', '2 m³', '3 m³', '4 m³']);
  setUnit('area', 'm²', 0);
  assert.deepEqual(labels(colourScheme([10.0001, 10.0002, 10.0003, 15], 'range', { kind: 'area' })), ['10.0001 m²', '10.0002 m²', '10.0003 m²', '15.0000 m²']);
  assert.equal(of([3.5999999999999996, 3.6]).canRange, false, 'one number, a hair apart by rounding');
});

test('values or a range is not decided by the decimals of Settings', () => {
  const twelve = Array.from({ length: 12 }, (_, i) => 1 + i / 100);
  assert.equal(colourScheme(twelve, 'auto', { kind: 'volume' }).kind, 'range');
  setUnit('volume', 'm³', 0);
  assert.equal(colourScheme(twelve, 'auto', { kind: 'volume' }).kind, 'range');
});

test('a File\'s own text: a row of its own as the File writes it; a range as a column of Quantities, in the unit chosen, else in the File\'s', () => {
  const texts = ['300 mm', '1200 mm', '2500 mm', '4000 mm'], range = () => labels(colourScheme(texts, 'range'));
  assert.deepEqual(range(), ['300 mm', '1200 mm', '2500 mm', '4000 mm']);
  setUnit('length', 'cm');
  assert.deepEqual(labels(colourScheme(texts, 'values')), texts);
  assert.deepEqual(range(), ['30.0 cm', '120.0 cm', '250.0 cm', '400.0 cm']);
  // the same as Quantities has them
  const t = buildQto(texts.map((Length, id) => ({ id, params: { Length } })), { groupBy: [], columns: [{ name: 'Length' }], itemize: true, count: false }, { convert: columnIn });
  assert.deepEqual(t.rows.filter((r) => r.kind === 'item').map((r) => `${cellText(r.cells.at(-1), t.head.at(-1))} ${t.head.at(-1).unit}`), range());
  setUnit('volume', 'dm³', 1);
  assert.deepEqual(labels(colourScheme(['1.50 m³', '2,25 m³', '4 m3'], 'range')), ['1500 dm³', '2250 dm³', '4000 dm³']);
  assert.deepEqual(labels(colourScheme(['5 kN', '7.5 kN'], 'range')), ['5 kN', '7.5 kN'], 'no unit of Settings');
});

test('a range of one unit written two ways is in that unit, as a column of Quantities; kept by the names it had', () => {
  const of = (list) => { const s = colourScheme(list, 'range'); return [labels(s), s.entries.map((e) => e.names[0])]; };
  assert.deepEqual(of(['10 lb', '20 lbs', '30 lb', '40 lbs']), [['10 lb', '20 lb', '30 lb', '40 lb'], ['10', '20', '30', '40']]);
  assert.deepEqual(of(['1 m3', '2 m³', '3 m3']), [['1 m³', '2 m³', '3 m³'], ['1 m3', '2 m3', '3 m3']]);
  assert.deepEqual(of(['1 CF', '2 CF']), [['1 CF', '2 CF'], ['1 CF', '2 CF']]);
  assert.deepEqual(of(['1 kN', '2 kg']), [['1', '2'], ['1', '2']]);
  setUnit('volume', 'dm³');
  assert.deepEqual(of(['1 m3', '2 m³', '3 m3']), [['1000 dm³', '2000 dm³', '3000 dm³'], ['1 m3', '2 m3', '3 m3']]);
});

test('steps in the File\'s unit never read the same either', () => {
  assert.deepEqual(labels(colourScheme(['1.000001 kN', '1.000002 kN', '5000 kN'], 'range')), ['1.000001 kN', '1.000002 kN', '5000 kN']);
});

test('thousands set apart by a File: with any space or an apostrophe, or by a comma or a point where the exact number says so', () => {
  const range = (list, exact) => { const s = colourScheme(list, 'range', { exact: (i) => exact?.[i] }); return [labels(s), counts(s)]; };
  for (const apart of [' ', '\u00a0', '\u202f', '\u2009', "'", '’']) {
    assert.deepEqual(range(['950 kg', `1${apart}234 kg`, `12${apart}234.5 kg`]), [['950 kg', '1234 kg', '12235 kg'], [1, 1, 1]], `“${apart}”`);
  }
  assert.deepEqual(['1\u2009234,5 kN', '1\u202f234', '12’500 kg', '1\u2009234kg'].map(numberOf), [1234.5, 1234, 12500, 1234], 'read so wherever a number is read from a text');
  assert.deepEqual(range(['950 kg', '1,234 kg', '2.500 kg'], [950, 1234, 2500]), [['950 kg', '1234 kg', '2500 kg'], [1, 1, 1]]);
  assert.deepEqual(range(['950 kg', '1,234 kg'], [950, 1.234]), [['1 kg', '950 kg'], [1, 1]]);
  assert.deepEqual(range(['950 kg', '1,234 kg']), [['1 kg', '950 kg'], [1, 1]], 'no exact number: as it was read');
  // one text, two numbers (two files): each in its own step; as values one row
  const both = ['1,234 kg', '1,234 kg', '500 kg'], exact = [1234, 1.234, 500], s = colourScheme(both, 'range', { exact: (i) => exact[i] });
  assert.deepEqual([labels(s), counts(s)], [['1 kg', '500 kg', '1234 kg'], [1, 1, 1]]);
  assert.deepEqual([s.entryOf('1,234 kg', () => 1234), s.entryOf('1,234 kg', () => 1.234), s.rowAt(0), s.rowAt(1)], [2, 0, 2, 0]);
  const v = colourScheme(both, 'values', { exact: (i) => exact[i] });
  assert.deepEqual([labels(v), counts(v), v.entryOf('1,234 kg', () => 1234), v.entryOf('1,234 kg', () => 1.234)], [['500 kg', '1,234 kg'], [1, 2], 1, 1]);
});

test('a colour picked for a value stays with it in another unit and with other decimals, and one picked before the legend had units is found', () => {
  const volumes = [1.21, 1.24, 3.5999999999999996, 3.6, 12], of = () => colourScheme(volumes, 'values', { kind: 'volume' });
  // picked before: by the bare number, all its digits
  assert.deepEqual(coloured(of(), { '3.5999999999999996': '#111111', 12: '#222222' }), [null, null, '#111111', '#222222']);
  setUnit('volume', 'dm³');
  const kept = pick(of(), 2, '#111111');
  assert.deepEqual(coloured(of(), kept), [null, null, '#111111', null]);
  resetUnits();
  assert.deepEqual(coloured(of(), kept), [null, null, '#111111', null]);
  // two values one row at these decimals: what is picked is of both, also once they are apart again
  setUnit('volume', 'm³', 1);
  assert.deepEqual(labels(of()), ['1.2 m³', '3.6 m³', '12 m³']);
  const two = pick(of(), 0, '#333333');
  resetUnits();
  assert.deepEqual([labels(of()).slice(0, 2), coloured(of(), two)], [['1.21 m³', '1.24 m³'], ['#333333', '#333333', null, null]]);
  // picked for one of them alone: the row of both has it
  const one = pick(of(), 1, '#444444');
  setUnit('volume', 'm³', 1);
  assert.deepEqual(coloured(of(), one), ['#444444', null, null]);
  // each its own: the row has what most of its elements have
  const s = colourScheme([1.21, 1.24, 1.24, 5], 'values', { kind: 'volume' });
  assert.deepEqual([coloured(s, { 1.21: 'a', 1.24: 'b' }), coloured(s, { 1.24: 'b', 1.21: 'a' })], [['b', null], ['b', null]]);
  // another file's value that reads the same here
  assert.deepEqual(coloured(s, { 1.2004: 'c' }), ['c', null]);
  // the row picked again, or taken away: nothing of what it had is left for other decimals
  const again = pick(s, 0, 'd', { 1.21: 'a', 1.2004: 'c', 5: 'e' });
  assert.deepEqual(again, { 1.21: 'd', 1.24: 'd', 5: 'e' });
  assert.deepEqual(pick(s, 0, null, again), { 5: 'e' });
});

test('a colour picked for a step of a range is kept by a name Settings do not change, the one it had before', () => {
  const volumes = [0.5, 1.25, 3.5999999999999996, 3.6, 8.123456, 12], of = () => colourScheme(volumes, 'range', { kind: 'volume' });
  const names = ['0.5', '1.25', '3.6', '8.12 – 12'], picked = { '3.6': 'a', '8.12 – 12': 'b' };
  assert.deepEqual(of().entries.map((e) => e.names), names.map((n) => [n]));
  assert.deepEqual(coloured(of(), picked), [null, null, 'a', 'b']);
  setUnit('volume', 'cm³', 2);
  assert.deepEqual(of().entries.map((e) => e.names), names.map((n) => [n]));
  assert.deepEqual(coloured(of(), picked), [null, null, 'a', 'b']);
  const texts = colourScheme(['1000 kg', '2000 kg', '3500 kg'], 'range');
  setUnit('weight', 't');
  const tonnes = colourScheme(['1000 kg', '2000 kg', '3500 kg'], 'range');
  assert.deepEqual([labels(tonnes), tonnes.entries.map((e) => e.names)], [['1 t', '2 t', '3.5 t'], texts.entries.map((e) => [e.label])]);
  assert.equal(tonnes.nameNow('3,500 kg'), '3500 kg');
});

test('the other rows are kept by what they say: a File\'s text, Other, not a number, none', () => {
  const s = colourScheme(['Beton', 'Čelik', null], 'values'), r = colourScheme(['1 kg', '2 kg', 'x', null], 'range');
  assert.deepEqual([s.entries.map((e) => e.names), r.entries.map((e) => e.names)], [[['Beton'], ['Čelik'], [NONE]], [['1 kg'], ['2 kg'], [NOT_A_NUMBER], [NONE]]]);
  assert.deepEqual(coloured(s, { Beton: 'a', [NONE]: 'b', gone: 'c' }), ['a', null, 'b']);
});

test('whether Settings > Units changes what the rows say', () => {
  const said = (...a) => colourScheme(...a).bySettings;
  assert.deepEqual([said([1, 2], 'values', { kind: 'area' }), said([1, 2], 'range', { kind: 'area' }), said(['1 m', '2 m'], 'range'), said(['1 m', '2 m'], 'values'), said(['5 kN', '6 kN'], 'range'), said(['a', 'b'], 'auto')],
    [true, true, true, false, false, false]);
});

// ---------- a File's own numbers in order of size (#41) ----------
/** Both the legend's rows (each value) and Quantities' groups of a parameter whose values are these texts, "(none)" for null. numbers: the File has the numbers beside them. */
const rowsBoth = (texts, { name = 'P', numbers = false, dir = null, ...opts } = {}) => {
  const ds = texts.map((t, i) => ({ id: i, params: t == null ? {} : { [name]: t }, paramNumbers: numbers && t != null ? { [name]: numberOf(t) } : {} }));
  const legend = labels(colourScheme(texts, 'values', { exact: (i) => ds[i].paramNumbers[name], text: opts.isText?.(name) || isName(name) }));
  const groups = buildQto(ds, { groupBy: [name], columns: [], sort: dir ? { by: 'k0', dir } : null }, opts).rows.filter((r) => r.kind === 'group').map((r) => r.keys[0]);
  return dir ? groups : (assert.deepEqual(groups, legend, 'Quantities in the order of the legend'), legend);
};

test('a File\'s own numbers go by size, in the legend and in Quantities: decimals of any length, below zero, thousands set apart, units that can be turned into each other; "(none)" last', () => {
  for (const right of [
    ['1.05 m', '1.25 m', '1.3 m', '10 m', NONE], ['-10 m', '-2 m', '-1 m', '0 m'], ['−10', '-2.5', '−2.25', '1'],
    ['30 kg', '900 kg', '1 200 kg'], ['500 mm', '1500 mm', '2 m'], ['1,05', '1,25', '1,3'], ['0.5 m³', '0.75 m3', '12 m³'], ['1.05', '1.25', '1.3'],
    ['0', '1.25 m', '1.3 m', '10 m'], ['-2', '-1.50', '0', '0.35', '0.50', '1.20']]) {
    const texts = [...right].reverse().map((t) => (t === NONE ? null : t));
    assert.deepEqual(rowsBoth(texts), right);
    assert.deepEqual(rowsBoth(texts, { dir: 1 }), right);
    assert.deepEqual(rowsBoth(texts, { dir: -1 }), [...right].reverse().sort((a, b) => (a === NONE) - (b === NONE)), 'the other way round, "(none)" still last');
  }
  // said by the numbers beside them
  assert.deepEqual(rowsBoth(['1.9', '1.10', '1.2'], { numbers: true }), ['1.10', '1.2', '1.9']);
  assert.deepEqual(labels(colourScheme(['1,250 kg', '30 kg', '900 kg'], 'values', { exact: (i) => [1250, 30, 900][i] })), ['30 kg', '900 kg', '1,250 kg']);
});

test('names and codes, texts among numbers, units that can\'t be turned into each other, and dates keep their order', () => {
  for (const right of [
    ['1.1', '1.2', '1.9', '1.10'], ['5.1.2', '5.1.10'], ['C25/30', 'C30/37'], ['1.3', '1.25', 'A'], ['3 kg', '4 m', '20 kg'], ['1.3', '1.25 m'], ['05.01.2026', '01.02.2026', '10.12.2027'], ['12.2026', '01.2027'], ['1 OG', '2 OG', '10 OG']]) {
    const texts = [right.at(-1), ...right.slice(0, -1)];
    if (/\.20\d\d$/.test(right[0])) assert.deepEqual(buildQto(texts.map((t, id) => ({ id, params: { P: t } })), { groupBy: ['P'], columns: [] }).rows.slice(0, -1).map((r) => r.keys[0]), right);
    else assert.deepEqual(rowsBoth(texts), right);
  }
  for (const name of ['Mark', 'Type', 'Level']) assert.deepEqual(rowsBoth(['1.25', '1.3', '-1', '-2'], { name }), ['-1', '-2', '1.3', '1.25']);
  assert.deepEqual(rowsBoth(['1.25', '1.3'], { isText: (n) => n === 'P' }), ['1.3', '1.25'], 'an Own parameter that is text, or a list');
  assert.deepEqual(labels(colourScheme(['1.25', '1.3'], 'values', { order: ['1.3', '1.25'] })), ['1.3', '1.25']);
});

test('in the new order a colour picked stays with its value, and each group has its own sum', () => {
  const texts = ['1.3 m', '1.25 m', '10 m', '1.3 m'], s = colourScheme(texts, 'values');
  assert.deepEqual(coloured(s, { '1.3 m': 'red' }), [null, 'red', null]);
  assert.deepEqual(texts.map((t) => labels(s)[s.entryOf(t)]), texts);
  const t = buildQto(texts.map((p, id) => ({ id, params: { P: p }, volume_m3: id + 1 })), { groupBy: ['P'], columns: [{ name: 'Volume (m³)' }] });
  assert.deepEqual(t.rows.map((r) => [r.keys[0], r.cells.at(-1), r.members]), [['1.25 m', 2, [1]], ['1.3 m', 5, [0, 3]], ['10 m', 3, [2]], ['Total', 10, [0, 1, 2, 3]]]);
  // two Group bys: the blocks by size too
  const two = buildQto(texts.map((p, id) => ({ id, category: id < 3 ? 'A' : 'B', params: { P: p } })), { groupBy: ['P', 'Category'], columns: [] });
  assert.deepEqual(two.rows.filter((r) => r.kind === 'group').map((r) => r.keys), [['1.25 m', 'A'], ['1.3 m', 'A'], ['1.3 m', 'B'], ['10 m', 'A']]);
});

test('Quantities grouped by what the viewer works out: written as in its column, by size; what is written the same is one row with one sum; all rows together stay the same', () => {
  const volumes = [3.6, 3.5999999999999996, 4e-7, 12, 1.3, 1.25, 8.525412, 8.5251, null, 0.1 + 0.2], ds = volumes.map((v, id) => ({ id, volume_m3: v, area_m2: v, surface_m2: v && v * 100 }));
  const of = (groupBy, columns, sort = null) => buildQto(ds, { groupBy: [groupBy], columns: [{ name: 'Count', count: true }, ...columns.map((name) => ({ name }))], sort }, { convert: columnIn });
  let t = of('Volume (m³)', ['Volume (m³)']);
  assert.deepEqual(t.rows.map((r) => r.cells.slice(0, 2)), [['0', 1], ['0.3', 1], ['1.25', 1], ['1.3', 1], ['3.6', 2], ['8.525', 2], ['12', 1], [NONE, 1], ['Total', 10]]);
  const sum = volumes.reduce((a, b) => a + (b ?? 0), 0);
  assert.ok(Math.abs(t.rows.at(-1).cells[2] - sum) < 1e-9);
  assert.ok(Math.abs(t.rows.slice(0, -1).reduce((a, r) => a + (r.cells[2] ?? 0), 0) - sum) < 1e-9);
  assert.equal(t.rows[4].cells[2], 7.2);
  assert.equal(t.rows[0].cells[2], 4e-7, 'the exact sum');
  assert.deepEqual(of('Volume (m³)', [], { by: 'k0', dir: -1 }).rows.map((r) => r.keys[0]), ['12', '8.525', '3.6', '1.3', '1.25', '0.3', '0', NONE, 'Total']);
  assert.deepEqual(of('Surface (m²)', []).rows.map((r) => r.keys[0]), ['0', '30', '125', '130', '360', '852.51', '852.54', '1200', NONE, 'Total']);
  // in the unit and the decimals of Settings, as its column
  setUnit('volume', 'dm³');
  t = of('Volume (m³)', ['Volume (m³)']);
  assert.deepEqual([t.head[0].label, t.head[2].label], ['Volume (dm³)', 'Volume (dm³)']);
  assert.deepEqual(t.rows.map((r) => r.keys[0]), ['0', '300', '1250', '1300', '3600', '8525', '12000', NONE, 'Total']);
});
