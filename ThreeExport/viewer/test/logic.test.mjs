// Unit tests for the viewer's pure logic: filter rules, number parsing, explode offsets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseNumber, testRule, matches, emptyFilter, filterActive, searchText, ruleComplete, facetValues, FACETS, NONE, isDate, renameValue, ruleUnread, ruleNote, DATE_NOTE,
} from '../src/filter.js';
import { explodeOffsets } from '../src/explode.js';
import { levelIn } from '../src/tree.js';

const wall = {
  id: 843064, category: 'Walls', family: 'Basic Wall', type: 'Obloga od Kulira', level: 'Nula',
  mark: null, comments: null, volume_m3: 8.5254, materials: ['Kulir'], uniqueId: 'b1ff-000cdd38',
  params: { Volume: '8.53 m³', Area: '171 m²', Length: '13.8000', 'Base Offset': '25.0280', Faktor: '1,5', Dilatacija: 'Novi most', Empty: '' },
  typeParams: { Width: '0.0500', Function: 'Exterior' },
};
const floor = {
  id: 452339, category: 'Floors', family: 'Floor', type: 'Montažne ploče d=12cm', level: 'GKT_24.2980',
  mark: 'P-1', comments: 'Provjeriti – šđčćž', volume_m3: 2.5, materials: ['Beton C25/30', 'Hidroizolacija'],
  params: { Volume: '2.50 m³', Area: '20 m²', Faktor: '2,0', Dilatacija: 'Stari most' },
  typeParams: { Width: '0.1200', Function: 'Interior' },
};
const rule = (name, op, value = '') => ({ name, op, value });

test('equals a number: with a unit or none, never a code or a size that starts like it; grouped digits; the exact number beside an ambiguous text', () => {
  const eq = (v, value, more = {}) => testRule({ params: { P: v }, ...more }, { name: 'P', op: 'eq', value });
  for (const v of ['12', '12 m²', '12.00 m²', '12,0 m²', '12 bags', '12m', '12 kg/m3']) assert.ok(eq(v, '12') || v === '12.00', v);
  for (const v of ['12A', '12 A', '12/3', '012', '12x60', '12.5', '5.1.3', 'M12', '1 2']) assert.ok(!eq(v, '12'), v);
  assert.ok(!eq('300x600', '300') && !eq('1.10', '1.1') && eq('1,1', '1.1') && eq('1.10', '1.10') && !eq('12', '012'));
  assert.ok(eq('1.10', '1.1', { paramNumbers: { P: 1.1 } }), 'a number of the file, not a mark');
  assert.ok(eq('12.5 m3', '12.5 m³') && eq('12.50 m³', '12,5 m3') && !eq('12.5 m³', '12.5 m²') && !eq('12.5', '12.5 m³') && !eq('12 A', '12 B'), 'its unit written another way');
  assert.ok(testRule({ params: { P: '12A' } }, { name: 'P', op: 'ne', value: '12' }) && !testRule({ params: { P: '12 m' } }, { name: 'P', op: 'ne', value: '12' }));
  // more and less, with the thousands set apart in the value or in the rule
  const is = (v, op, value, more = {}) => testRule({ params: { P: v }, ...more }, { name: 'P', op, value });
  assert.deepEqual([parseNumber('1 234.5 m³'), parseNumber('12\u202f500,5'), parseNumber("-1'200"), parseNumber('1 23')], [1234.5, 12500.5, -1200, 1]);
  assert.ok(is('1 234.5 m³', 'gt', '100') && !is('900 m³', 'gt', '1 200') && is('1 300 m³', 'gt', '1 200') && eq('1 200 m³', '1200') && eq('1200', '1 200'));
  // "1,234 m²" is 1234 or 1.234: the file knows
  assert.ok(is('1,234 m²', 'gt', '1000', { paramNumbers: { P: 1233.7 } }) && !is('1,234 m²', 'gt', '1000', { paramNumbers: { P: 1.2337 } }) && !is('1,234 m²', 'gt', '1000'));
  assert.ok(is('8.53 m³', 'ge', '8.53', { paramNumbers: { P: 8.5254 } }), 'as it is written, not a hair less');
});

/** Whether a rule finds the text v; more: what the Element has beside it ({ paramNumbers: { P: 1234 } }). */
const is = (v, op, value, more = {}) => testRule({ params: { P: v }, ...more }, rule('P', op, value));

test('thousands a File sets apart with a thin space: found by the number they are, with a unit or none, below zero with one, a million', () => {
  const T = '\u2009';
  for (const more of [{}, { paramNumbers: { P: 1234 } }]) {
    const asks = [['gt', '1000'], ['lt', '10'], ['eq', '1234'], ['ne', '1234'], ['gt', '1 t']];
    assert.deepEqual(asks.map(([op, value]) => is(`1${T}234 kg`, op, value, more)), [true, false, true, false, true], more.paramNumbers ? 'the exact number beside it' : 'the text only');
  }
  for (const minus of ['-', '−']) assert.deepEqual([is(`${minus}1${T}234 kg`, 'lt', '-1000'), is(`${minus}1${T}234 kg`, 'eq', '-1234'), is(`${minus}1${T}234 kg`, 'gt', '-10')], [true, true, false], minus);
  assert.deepEqual([is(`1${T}234${T}567 kg`, 'gt', '1000000'), is(`1${T}234${T}567 kg`, 'eq', '1234567'), is(`1${T}234${T}567 kg`, 'lt', '10')], [true, true, false]);
  assert.deepEqual([is(`1${T}234`, 'gt', '1000'), is(`1${T}234`, 'eq', '1234'), is(`1${T}234`, 'eq', '1 234'), is('1234', 'eq', `1${T}234`), is(`1${T}234`, 'lt', '10')], [true, true, true, true, false], 'no unit');
  assert.deepEqual([`1${T}234,5 kg`, `12${T}345.25 m²`, `1${T}234kg`].map(parseNumber), [1234.5, 12345.25, 1234]);
  // a code that starts with such a number: that number to more and less, equal to none, as with a plain space
  for (const code of ['1 234 56', `1${T}234${T}56`]) assert.deepEqual([is(code, 'eq', code), is(code, 'eq', '1234'), is(code, 'eq', '123456'), is(code, 'gt', '1000'), is(code, 'gt', '1234')], [true, false, false, true, false], code);
});

test('thousands set apart with the other spaces and the apostrophes, by a comma beside the exact number, codes and the very text: read as ever', () => {
  for (const apart of [' ', '\u00a0', '\u202f', "'", '’']) {
    assert.deepEqual([is(`1${apart}234 kg`, 'gt', '1000'), is(`1${apart}234 kg`, 'eq', '1234'), is(`1${apart}234 kg`, 'gt', '1 t'), is(`1${apart}234 kg`, 'lt', '10')], [true, true, true, false], `“${apart}”`);
    assert.deepEqual([is(`-1${apart}234 kg`, 'lt', '-1000'), is(`1${apart}234${apart}567 kg`, 'eq', '1234567'), is(`1${apart}234`, 'eq', '1234')], [true, true, true], `“${apart}”`);
  }
  assert.deepEqual([is('1,234 kg', 'gt', '1000', { paramNumbers: { P: 1234 } }), is('1,234 kg', 'gt', '1000', { paramNumbers: { P: 1.234 } }), is('1,234 kg', 'eq', '1.234')], [true, false, true]);
  // a group is three digits: "12 34" is a code, whichever space is in it
  for (const space of [' ', '\u2009']) {
    for (const code of [`12${space}34`, `1${space}23`, `1${space}2345`]) assert.deepEqual([is(code, 'eq', code), is(code, 'eq', code.replace(/\D/g, '')), is(code, 'gt', '1000')], [true, false, false], code);
    assert.deepEqual([parseNumber(`12${space}34`), is(`12${space}34`, 'eq', '12')], [12, false]);
  }
  for (const text of ['1\u2009234 kg', '1\u2009234', '−1\u2009234 kg', '1\u2009234\u2009567 kg']) assert.deepEqual([is(text, 'eq', text), is(text, 'ne', text), is(text, 'eq', '5')], [true, false, false], text);
});

test('a number in a rule is read as every one typed: 1.500 is 1.5; one that is refused finds no size, and the rule says how to write it', () => {
  const at = (v, op, value, more = {}) => testRule({ params: { P: v }, ...more }, { name: 'P', op, value });
  const note = (op, value, more) => ruleNote({ name: 'P', op, value }, more);
  assert.ok(at('2 m³', 'gt', '1.500') && at('2 m³', 'gt', '1,500 m³') && !at('2 m³', 'gt', '1 500') && !at('2 m³', 'gt', "1'500") && at('1600 m³', 'gt', '1 500 m3') && at('6000 mm', 'gt', '5 m') && at('30 bags', 'gt', '12 bags'));
  // refused: no element is found by a guess, whichever way it asks
  for (const value of ['1.234,5', '1,234.5', '1.234.567', '12 37', '12abc', '1e3', 'abc', '10.12.2026']) for (const op of ['gt', 'ge', 'lt', 'le']) for (const v of ['2 m³', '20 m³', '1234.5 m³', '99999999']) assert.ok(!at(v, op, value, { paramNumbers: { P: parseFloat(v) } }), `${v} ${op} ${value}`);
  assert.ok(!at('1234.5 m³', 'eq', '1.234,5') && !at('1234567', 'eq', '1.234.567', { paramNumbers: { P: 1234567 } }) && !at('1234.50 m³', 'eq', '1.234,5 m³'));
  // but the very text is found: Filter on value puts a File's own there
  assert.ok(at('1.234,50 m²', 'eq', '1.234,50 m²') && !at('1.234,50 m²', 'ne', '1.234,50 m²') && at('5.1.3', 'eq', '5.1.3') && at('12 37', 'eq', '12 37') && at('1,234 m²', 'eq', '1,234 m²', { paramNumbers: { P: 1234 } }));
  assert.deepEqual([note('gt', '1.234,5'), note('le', '12 37'), note('ge', 'abc'), note('lt', '5kNm'), note('gt', '1.500'), note('gt', '5 m'), note('gt', '12 bags'), note('gt', ''), note('contains', '1.234,5'), note('has', '')],
    ['Two decimal signs. Write 1234.5.', 'Not one number. Write it without spaces, as 1500.', 'Not a number. Write one, as 1500 or 2.5 m.', 'Not a number. Write 5 kNm, or 5.', '', '', '', '', '', '']);
  assert.deepEqual([note('eq', '1.234,5'), note('ne', '1.234,5'), note('eq', '1.234,5', { there: () => true }), note('eq', '5.1.3'), note('eq', '12 37'), note('eq', 'abc')], ['Two decimal signs. Write 1234.5.', 'Two decimal signs. Write 1234.5.', '', '', '', ''], 'an "equals" looks for a text too');
  // a unit nobody listed is one still, after a space
  for (const [v, value] of [['230 V', '200 V'], ['16 A', '10 A'], ['9 m/s²', '5 m/s²'], ['0.4 W/(m²·K)', '0.3 W/(m²·K)'], ['25 x', '20 x']]) assert.ok(at(v, 'gt', value) && !at(v, 'lt', value) && note('gt', value) === '', value);
  assert.equal(note('gt', '200V'), 'Not a number. Write 200 V, or 200.');
  assert.equal(note('gt', '1e3'), 'Write 1000, not 1e3.');
  // the very text is found, but not what is equal as a number: that is said too
  assert.equal(note('eq', '1.234,5 m²', { there: () => true, more: (value) => value === '1234.5 m²' }), 'Only this very text is found. For the number write 1234.5 m².');
  // among dates it is a date that is asked for
  assert.deepEqual([note('gt', '10.12.2026', { dates: true }), note('gt', '1.234,5', { dates: true }), note('eq', '10/12/2026', { dates: true })], ['', DATE_NOTE, DATE_NOTE]);
});

test('dates in rules: a year too; what is no date matches none and is said', () => {
  const is = (v, op, value, more = {}) => testRule({ own: { P: v }, ...more }, { name: 'P', op, value });
  assert.ok(is('10.12.2026', 'lt', '2027') && is('2026-12-10', 'lt', '2027') && !is('10.12.2026', 'gt', '2026') && is('10.12.2026', 'ge', '2026') && is('12.2026', 'eq', '2026') && !is('12.2026', 'eq', '2025'));
  for (const op of ['gt', 'ge', 'lt', 'le', 'eq']) assert.ok(!is('10.12.2026', op, '10/12/2027') && !is('10.12.2026', op, '5'), op);
  assert.deepEqual(['10/12/2027', '2027', '12.2027', '2027-12-10', 'abc'].map((value) => ruleUnread({ name: 'P', op: 'gt', value })), [true, false, false, false, true]);
  assert.deepEqual([ruleUnread({ name: 'P', op: 'contains', value: 'abc' }), ruleUnread({ name: 'P', op: 'gt', value: '' })], [false, false]);
  assert.deepEqual([isDate({ own: { P: '10.12.2026' } }, 'P'), isDate({ params: { P: '12.2026' }, paramNumbers: { P: 12.2026 } }, 'P'), isDate({}, 'P')], [true, false, false]);
  // a number that looks like a month is a number
  assert.ok(testRule({ params: { P: '12.2026' }, paramNumbers: { P: 12.2026 } }, { name: 'P', op: 'gt', value: '12' }));
});

test('a Zone or a File called otherwise: unticked still, and in rules that ask for it, live or saved', () => {
  const live = emptyFilter();
  live.excluded.zone.add('Pour 1');
  live.rules = [{ name: 'zone', op: 'eq', value: 'pour 1' }, { name: 'Zone', op: 'contains', value: 'Pour 1' }, { name: 'File', op: 'eq', value: 'Pour 1' }];
  assert.equal(renameValue(live, 'zone', 'Pour 1', 'Deck'), true);
  assert.deepEqual([[...live.excluded.zone], live.rules.map((r) => r.value)], [['Deck'], ['Deck', 'Pour 1', 'Pour 1']]);
  const saved = { excluded: { file: ['A', 'B'] } };
  assert.equal(renameValue(saved, 'file', 'A', 'A v2'), true);
  assert.deepEqual([saved.excluded.file, renameValue(saved, 'file', 'A', 'x'), renameValue(undefined, 'file', 'A', 'x'), renameValue({}, 'zone', 'A', 'x')], [['A v2', 'B'], false, false, false]);
});

test('parseNumber reads the leading number of display strings', () => {
  const cases = {
    '8.53 m³': 8.53, '171 m²': 171, '25.0280': 25.028, '1,5': 1.5, '-3 mm': -3, '−2.5': -2.5,
    '1.234,5 kg': 1234.5, '1,234.5': 1234.5, '1.234.567': 1234567, '.5': 0.5, ',25': 0.25, '8.': 8,
    '0.0500': 0.05, 'Interior <20 mm>': NaN, '': NaN, 'abc': NaN,
  };
  for (const [s, v] of Object.entries(cases)) {
    if (Number.isNaN(v)) assert.ok(Number.isNaN(parseNumber(s)), s);
    else assert.equal(parseNumber(s), v, s);
  }
  assert.equal(parseNumber(12), 12);
  assert.ok(Number.isNaN(parseNumber(null)));
});

test('every operator', () => {
  const t = (r, d = wall) => testRule(d, r);
  // equals / does not equal: case-insensitive, numbers equal across units and comma decimals
  assert.ok(t(rule('Dilatacija', 'eq', 'novi MOST')));
  assert.ok(t(rule('Volume', 'eq', '8.53')));
  assert.ok(t(rule('Volume', 'eq', '8,53')));
  assert.ok(t(rule('Faktor', 'eq', '1.5')));
  assert.ok(!t(rule('Volume', 'eq', '8.5')));
  assert.ok(t(rule('Dilatacija', 'ne', 'Stari most')));
  assert.ok(!t(rule('Dilatacija', 'ne', 'Novi most')));
  assert.ok(t(rule('Missing', 'ne', 'x')), 'no value does not equal x');
  // contains / does not contain / begins with
  assert.ok(t(rule('Type', 'contains', 'kulir')));
  assert.ok(!t(rule('Type', 'ncontains', 'Kulir')));
  assert.ok(t(rule('Type', 'ncontains', 'beton')));
  assert.ok(t(rule('Type', 'begins', 'obloga')));
  assert.ok(!t(rule('Type', 'begins', 'Kulir')));
  // numeric: leading number of "8.53 m³", "1,5"
  assert.ok(t(rule('Volume', 'gt', '8')));
  assert.ok(!t(rule('Volume', 'gt', '8.53')));
  assert.ok(t(rule('Volume', 'ge', '8.53')));
  assert.ok(t(rule('Volume', 'lt', '9')));
  assert.ok(t(rule('Volume', 'le', '8,53')));
  assert.ok(t(rule('Faktor', 'gt', '1,25')));
  assert.ok(t(rule('Faktor', 'lt', '2')));
  assert.ok(!t(rule('Dilatacija', 'gt', '0')), 'text is never greater than a number');
  // has value / has no value (empty strings count as no value)
  assert.ok(t(rule('Area', 'has')));
  assert.ok(t(rule('Empty', 'hasnot')));
  assert.ok(t(rule('Missing', 'hasnot')));
  assert.ok(!t(rule('Area', 'hasnot')));
  // type parameters and built-in fields
  assert.ok(t(rule('Width', 'lt', '0.1')));
  assert.ok(t(rule('Level', 'eq', 'Nula')));
  assert.ok(t(rule('Element ID', 'eq', '843064')));
  assert.ok(t(rule('Volume (m³)', 'gt', '8.5')));
});

test('multi-valued material: any value matches, negatives mean none matches', () => {
  assert.ok(testRule(floor, rule('Material', 'eq', 'hidroizolacija')));
  assert.ok(testRule(floor, rule('Material', 'contains', 'beton')));
  assert.ok(!testRule(floor, rule('Material', 'ncontains', 'beton')));
  assert.ok(testRule(wall, rule('Material', 'ncontains', 'beton')));
});

test('incomplete rules are ignored', () => {
  assert.ok(!ruleComplete(rule('', 'eq', 'x')));
  assert.ok(!ruleComplete(rule('Volume', 'gt', '  ')));
  assert.ok(ruleComplete(rule('Volume', 'has')));
  const s = emptyFilter();
  s.rules.push(rule('Volume', 'gt', ''));
  assert.ok(!filterActive(s));
  assert.ok(matches({ d: floor }, s));
});

test('rules combine with AND or OR; facets and search narrow further', () => {
  const els = [wall, floor].map((d) => ({ d, text: searchText(d) }));
  const ids = (s) => els.filter((e) => matches(e, s)).map((e) => e.d.id);
  const s = emptyFilter();
  assert.deepEqual(ids(s), [843064, 452339]);
  s.rules = [rule('Volume', 'gt', '5'), rule('Dilatacija', 'eq', 'Stari most')];
  assert.deepEqual(ids(s), []);
  s.combine = 'or';
  assert.deepEqual(ids(s), [843064, 452339]);
  s.rules = [];
  s.excluded.category = new Set(['Walls']);
  assert.ok(filterActive(s));
  assert.deepEqual(ids(s), [452339]);
  s.excluded.category = new Set();
  s.excluded.material = new Set(['Beton C25/30']);   // floor still has Hidroizolacija
  assert.deepEqual(ids(s), [843064, 452339]);
  s.excluded.material = new Set(['Beton C25/30', 'Hidroizolacija']);
  assert.deepEqual(ids(s), [843064]);
  s.excluded.material = new Set();
  s.search = 'šđčćž';
  assert.deepEqual(ids(s), [452339]);
  s.search = '843064';
  assert.deepEqual(ids(s), [843064]);
  s.search = 'kulir 171';   // every word must be found
  assert.deepEqual(ids(s), [843064]);
  s.search = 'kulir stari';
  assert.deepEqual(ids(s), []);
});

test('facet values show missing values as (none)', () => {
  const level = FACETS.find((f) => f.key === 'level');
  assert.deepEqual(facetValues({ ...wall, level: null }, level), [NONE]);
  const material = FACETS.find((f) => f.key === 'material');
  assert.deepEqual(facetValues(floor, material), ['Beton C25/30', 'Hidroizolacija']);
  assert.deepEqual(facetValues({ ...wall, materials: [] }, material), [NONE]);
});

test('Zone: a facet, a field for rules, found by the search (a Part, an Element wholly in a Zone)', () => {
  const zone = FACETS.find((f) => f.key === 'zone');
  const part = { ...wall, zone: 'Pour 1' }, rest = { ...wall, zone: '' };
  assert.deepEqual(facetValues(part, zone), ['Pour 1']);
  assert.deepEqual(facetValues(rest, zone), [NONE], 'the rest of a cut Element: no Zone');
  assert.deepEqual(facetValues(floor, zone), [NONE]);
  assert.ok(testRule(part, { name: 'Zone', op: 'eq', value: 'pour 1' }));
  assert.ok(testRule(rest, { name: 'Zone', op: 'hasnot', value: '' }));
  const els = [part, rest, floor].map((d) => ({ d, text: searchText(d) }));
  const s = emptyFilter();
  s.search = 'pour 1';
  assert.deepEqual(els.filter((e) => matches(e, s)).map((e) => e.d.zone), ['Pour 1']);
  s.search = '';
  s.excluded.zone.add(NONE);
  assert.deepEqual(els.filter((e) => matches(e, s)).map((e) => e.d.zone), ['Pour 1']);
});

test('explode offsets', () => {
  const items = [
    { center: [-10, 0, 0], category: 'Floors', shown: true },
    { center: [10, 0, 0], category: 'Floors', shown: true },
    { center: [0, 8, 0], category: 'Roofs', shown: true },
    { center: [0, 4, 0], category: 'Walls', shown: true },
    { center: [50, 50, 50], category: 'Walls', shown: false },
  ];
  // nothing moves at 0 %, hidden items never move
  for (const mode of ['centre', 'vertical', 'category']) {
    assert.deepEqual(explodeOffsets(items, mode, 0, 20), items.map(() => [0, 0, 0]));
    assert.deepEqual(explodeOffsets(items, mode, 1, 20)[4], [0, 0, 0]);
  }
  // from centre: centre of shown centres is (0, 4, 0); the farthest moves the full radius
  const c = explodeOffsets(items, 'centre', 1, 20);
  const far = Math.max(...c.map((o) => Math.hypot(...o)));
  assert.ok(Math.abs(far - 20) < 1e-9);
  assert.ok(c[0][0] < 0 && c[1][0] > 0, 'moves away from the centre');
  assert.deepEqual(c[3], [0, 0, 0], 'the element at the centre stays');
  // vertical: Y only, proportional to height
  const v = explodeOffsets(items, 'vertical', 0.5, 20);
  assert.deepEqual(v.map((o) => o[1]), [0, 0, 10, 5, 0]);
  assert.ok(v.every((o) => o[0] === 0 && o[2] === 0));
  // by category: ordered by average height Floors < Walls < Roofs
  const k = explodeOffsets(items, 'category', 1, 20);
  assert.deepEqual(k.map((o) => o[1]), [0, 0, 20, 10, 0]);
});

// ---------- colour by parameter ----------
import { colourScheme, valueKey, numberOf, formatBound, extraColour, cleanHex, parseColour, rgbText, SLOTS, BINS, MAX_VALUES, OTHER, NOT_A_NUMBER, cleanTransparency, swatchBackground, takePicked, givePicked, renamePicked, MAX_TRANSPARENCY } from '../src/colour.js';
import { PALETTE, PALETTE_COLUMNS } from '../src/palette.js';

const tones = (s) => s.entries.map((e) => e.tone);
const labels = (s) => s.entries.map((e) => e.label);

test('valueKey: arrays joined, empty and missing are (none)', () => {
  assert.equal(valueKey('  Nula '), 'Nula');
  assert.equal(valueKey(8.53), '8.53');
  assert.equal(valueKey(null), NONE);
  assert.equal(valueKey(''), NONE);
  assert.equal(valueKey(['Kulir', '', 'Beton']), 'Kulir, Beton');
  assert.equal(valueKey([]), NONE);
});

test('values: one colour per value in natural order, (none) last and grey', () => {
  const s = colourScheme(['Zid', 'Ploča', 'Zid', null, 'Krov', 'Zid', '']);
  assert.equal(s.kind, 'values');
  assert.deepEqual(labels(s), ['Krov', 'Ploča', 'Zid', NONE]);
  assert.deepEqual(tones(s), ['s1', 's2', 's3', 'none']);
  assert.deepEqual(s.entries.map((e) => e.count), [1, 1, 3, 2]);
  assert.equal(s.entries[s.entryOf('Zid')].tone, 's3');
  assert.equal(s.entries[s.entryOf(NONE)].label, NONE);
  assert.equal(s.canRange, false);
});

test(`values: every value has its own colour; the ${SLOTS} most common get the palette`, () => {
  // b1 x12 ... b12 x1, a1 x1 (natural order: a1, b1, b2 ... b12)
  const items = ['a1'];
  for (let i = 1; i <= 12; i++) for (let k = 0; k <= 12 - i; k++) items.push(`b${i}`);
  const s = colourScheme(items, 'values');
  assert.deepEqual(labels(s), ['a1', ...Array.from({ length: 12 }, (_, i) => `b${i + 1}`)]);
  // b1..b8 are the most common: palette slots; a1 and b9..b12 generated, in natural order
  assert.deepEqual(tones(s), ['x1', 's1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 'x2', 'x3', 'x4', 'x5']);
  assert.ok(!s.entries.some((e) => e.tone === 'other'), 'no Other');
  assert.equal(s.entries[s.entryOf('b11')].tone, 'x4');
  // the colours follow the values, not the order they came in
  const again = colourScheme([...items].reverse(), 'values');
  assert.deepEqual(again.entries.map((e) => [e.label, e.tone]), s.entries.map((e) => [e.label, e.tone]));
});

test(`values: past ${MAX_VALUES} values the least common fold into Other`, () => {
  const items = [];
  for (let i = 1; i <= MAX_VALUES + 10; i++) for (let k = 0; k < (i <= MAX_VALUES ? 2 : 1); k++) items.push(`v${i}`);
  const s = colourScheme(items, 'values');
  assert.equal(s.entries.length, MAX_VALUES + 1);
  const other = s.entries.at(-1);
  assert.equal(other.label, OTHER);
  assert.equal(other.tone, 'other');
  assert.equal(other.keys.length, 10);
  assert.equal(other.count, 10);
  assert.equal(s.entries[s.entryOf(`v${MAX_VALUES + 3}`)].tone, 'other');
});

test('generated colours: valid, all different, coloured (not grey), neighbours far apart', () => {
  const cols = Array.from({ length: MAX_VALUES }, (_, j) => extraColour(j));
  for (const c of cols) assert.match(c, /^#[0-9a-f]{6}$/);
  assert.equal(new Set(cols).size, cols.length);
  const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  for (const c of cols) {
    const [r, g, b] = rgb(c);
    assert.ok(Math.max(r, g, b) - Math.min(r, g, b) >= 40, `${c} is nearly grey`);
  }
  for (let j = 1; j < cols.length; j++) {
    const a = rgb(cols[j - 1]), b = rgb(cols[j]);
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) >= 80, `${cols[j - 1]} and ${cols[j]}`);
  }
  assert.equal(extraColour(3), extraColour(3), 'the same every time');
});

test('cleanHex: only #rrggbb', () => {
  assert.equal(cleanHex('#FF00aa'), '#ff00aa');
  assert.equal(cleanHex(' #123456 '), '#123456');
  for (const v of ['#fff', 'red', '#12345g', '', null, 5, 'url(x)']) assert.equal(cleanHex(v), null, String(v));
});

test('Transparency: a whole percent from 0 to 90; the swatch half solid, half see-through over a checkerboard', () => {
  assert.equal(MAX_TRANSPARENCY, 90);
  for (const [v, want] of [[0, 0], [35, 35], [42.4, 42], ['60', 60], [90, 90], [100, 90], [-5, 0], [NaN, 0], ['', 0], ['x', 0], [null, 0], [undefined, 0], [{}, 0]]) {
    assert.equal(cleanTransparency(v), want, String(v));
  }
  assert.equal(swatchBackground('#2a78d6', 0), '#2a78d6', 'solid: the colour alone');
  assert.equal(swatchBackground('#2a78d6'), '#2a78d6');
  const bg = swatchBackground('#2a78d6', 60);
  assert.match(bg, /^linear-gradient\(135deg, #2a78d6 0 50%, #2a78d666 50% 100%\), repeating-conic-gradient\(/, '40 % solid: alpha 0x66');
  assert.match(swatchBackground('#000000', 90), /#0000001a 50%/, '90 %: alpha 0x1a');
  assert.match(swatchBackground('#000000', 5), /#000000f2 50%/, '5 %: alpha 0xf2');
});

test('what was picked for a value goes with it when it is renamed: two at once, one onto a name picked before, none picked', () => {
  const picked = { colours: { 'Zone 1': '#111111', 'Zone 2': '#222222', Deck: '#333333' }, transparency: { 'Zone 1': 10, Deck: 30 } }, { colours, transparency: clear } = picked;
  assert.equal(renamePicked(picked, new Map([['Zone 1', 'Zone 2'], ['Zone 2', 'Zone 1']])), true);
  assert.deepEqual([colours, clear], [{ 'Zone 1': '#222222', 'Zone 2': '#111111', Deck: '#333333' }, { 'Zone 2': 10, Deck: 30 }]);
  // a colour and no transparency, onto a name that had both: solid still
  assert.equal(renamePicked(picked, new Map([['Zone 1', 'Deck']])), true);
  assert.deepEqual([colours, clear], [{ 'Zone 2': '#111111', Deck: '#222222' }, { 'Zone 2': 10 }]);
  assert.deepEqual([renamePicked({ colours }, new Map([['Zone 7', 'Deck']])), renamePicked({}, new Map([['Deck', 'Pier']])), colours.Deck], [false, false, '#222222']);
  // taken away with what has it, and given back under the name it has then
  const had = takePicked(picked, 'Zone 2');
  assert.deepEqual([had, takePicked(picked, 'Zone 2'), picked], [{ colours: '#111111', transparency: 10 }, null, { colours: { Deck: '#222222' }, transparency: {} }]);
  const view = { colours: {} };
  givePicked(view, 'Pier', had);
  assert.deepEqual(view, { colours: { Pier: '#111111' }, transparency: { Pier: 10 } });
});

test('parseColour: hex with or without #, short hex, RGB as Revit shows it', () => {
  for (const [v, want] of [
    ['#3A7BD5', '#3a7bd5'], ['3a7bd5', '#3a7bd5'], [' #37d ', '#3377dd'],
    ['58 123 213', '#3a7bd5'], ['58, 123, 213', '#3a7bd5'], ['58;123;213', '#3a7bd5'], ['rgb(58, 123, 213)', '#3a7bd5'], ['0 0 0', '#000000'],
  ]) assert.equal(parseColour(v), want, v);
  for (const v of ['', 'red', '#12', '#1234', '256 0 0', '1 2', '1 2 3 4', null]) assert.equal(parseColour(v), null, String(v));
  // the Hex box takes only hex, the RGB box only RGB: "123" is not #112233 there
  assert.equal(parseColour('123', 'rgb'), null);
  assert.equal(parseColour('58 123 213', 'hex'), null);
  assert.equal(parseColour('abc', 'hex'), '#aabbcc');
  assert.equal(rgbText('#3a7bd5'), '58 123 213');
});

test('palette: twelve ink families in five shades, then greys; all different, named', () => {
  assert.equal(PALETTE_COLUMNS, 12);
  assert.equal(PALETTE.length, PALETTE_COLUMNS * 6);
  for (const p of PALETTE) assert.match(p.hex, /^#[0-9a-f]{6}$/);
  assert.equal(new Set(PALETTE.map((p) => p.hex)).size, PALETTE.length);
  assert.equal(new Set(PALETTE.map((p) => p.name)).size, PALETTE.length);
  // a column is one ink: pale (light) at the top to dark at the bottom
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (let c = 0; c < PALETTE_COLUMNS; c++) {
    const col = [0, 1, 2, 3, 4].map((r) => PALETTE[r * PALETTE_COLUMNS + c].hex);
    for (let r = 1; r < 5; r++) assert.ok(lum(col[r]) < lum(col[r - 1]), `column ${c}: ${col.join(' ')}`);
  }
  assert.equal(PALETTE[2 * PALETTE_COLUMNS + 4].name, 'Rubine');
});

test('several values per element (materials) count each element once', () => {
  const s = colourScheme([['Beton', 'Keramika'], ['Beton'], ['Kulir'], []]);
  assert.deepEqual(labels(s), ['Beton', 'Keramika', 'Kulir', NONE]);
  assert.deepEqual(s.entries.map((e) => e.count), [2, 1, 1, 1]);
});

test('numberOf: numbers with units are numbers; codes and sizes are text', () => {
  for (const [v, n] of [['8.53 m³', 8.53], ['1,5', 1.5], ['-3', -3], ['25.0280', 25.028], ['1 234,5 kN', 1234.5],
    ['1,234.5', 1234.5], ['30 %', 30], ['.5', 0.5], ['841.641 m³', 841.641], ['13.8000', 13.8]]) {
    assert.equal(numberOf(v), n, v);
  }
  for (const v of ['5.1.3', '25 x 40', '400 x 800mm', 'HEB 300', 'M-7', '2.2a1', '']) assert.ok(Number.isNaN(numberOf(v)), v);
});

test('range: one big element does not squeeze everything into one step', () => {
  // 140 small volumes and two huge ones, like a bridge with abutments
  const items = [...Array.from({ length: 140 }, (_, i) => `${(0.5 + i * 0.25).toFixed(2)} m³`), '600 m³', '841.641 m³'];
  const s = colourScheme(items, 'range');
  assert.equal(s.entries.length, BINS);
  for (const e of s.entries) assert.ok(e.count >= 30 && e.count <= 40, `${e.label}: ${e.count}`);
  assert.equal(s.entries.at(-1).hi, 841.641);
  assert.equal(s.entries[s.entryOf('841.641 m³')].tone, 'q4');
});

test('range: few different numbers give fewer steps, still light to dark', () => {
  const s = colourScheme(['1', '1', '1', '1', '1', '1', '2', '2'], 'range');
  assert.deepEqual(labels(s), ['1', '2']);
  assert.deepEqual(tones(s), ['q1', 'q4']);
  assert.deepEqual(s.entries.map((e) => e.count), [6, 2]);
});

test('BOQ positions such as 5.1.3 are codes: shown as values, not a range', () => {
  const items = ['2.2', '2.2', '5.1.3', '5.1.4', '2.10', '3.1', '3.2', '4.1', '4.2', '4.3', '6.1.1'];
  const s = colourScheme(items);
  assert.equal(s.kind, 'values');
  assert.ok(labels(s).includes('5.1.3'));
});

test(`range: numbers in up to ${BINS} steps, with the unit and decimal commas`, () => {
  const items = ['0 m³', '2,5 m³', '5 m³', '7.5 m³', '10 m³', '10 m³', '1 m³', '3 m³', '6 m³', null];
  const s = colourScheme(items, 'range');
  assert.equal(s.kind, 'range');
  assert.deepEqual(labels(s), ['0 – 1 m³', '2.5 – 3 m³', '5 – 6 m³', '7.5 – 10 m³', NONE]);
  assert.deepEqual(tones(s), ['q1', 'q2', 'q3', 'q4', 'none']);
  // lower bound included; the largest value goes in the last step
  assert.deepEqual(s.entries.map((e) => e.count), [2, 2, 2, 3, 1]);
  assert.equal(s.entries[s.entryOf('2,5 m³')].tone, 'q2');
  assert.equal(s.entries[s.entryOf('10 m³')].tone, 'q4');
});

test('auto: numbers with many values are a range; few values, codes or text stay values', () => {
  const many = Array.from({ length: 20 }, (_, i) => `${(i * 0.37).toFixed(2)} m`);
  assert.equal(colourScheme(many).kind, 'range');
  assert.equal(colourScheme(['2.1', '2.2', '2.10', '3']).kind, 'values');      // BOQ positions
  assert.equal(colourScheme(['2.1', '2.2', '2.10', '3']).canRange, true);
  assert.equal(colourScheme([...many, 'n/a']).kind, 'values');                  // not all numbers
  const forced = colourScheme([...many, 'n/a'], 'range');
  assert.equal(forced.kind, 'range');
  assert.equal(forced.entries.at(-1).label, NOT_A_NUMBER);
  assert.equal(forced.entries.at(-1).tone, 'other');
  // a range needs two different numbers
  assert.equal(colourScheme(['5', '5', 'x'], 'range').kind, 'values');
});

test('a range\'s steps by the names they had when each region wrote its own way: colours picked for them are found again', () => {
  const s = colourScheme(['1234.5 kg', '2500 kg', '12000 kg', '1500000 kg'], 'range');
  assert.deepEqual(labels(s), ['1235 kg', '2500 kg', '12000 kg', '1500000 kg']);
  for (const old of ['1,235 kg', '1.235 kg', '1\u202f235 kg', '1’235 kg', '1\u00a0235 kg']) assert.equal(s.nameNow(old), '1235 kg', old);
  assert.deepEqual([s.nameNow('1,500,000 kg'), s.nameNow('1,236 kg')], ['1500000 kg', undefined]);
  // a File's dates: 10/12/2026 in one region, 12/10/2026 in another
  const d = colourScheme(['2026-12-10', '2027-01-05'], 'range', { dates: true });
  assert.deepEqual(labels(d), ['2026-12-10', '2027-01-05']);
  assert.deepEqual(['10/12/2026', '10.12.2026', '12/10/2026', '05/01/2027'].map((x) => d.nameNow(x)), ['2026-12-10', '2026-12-10', '2026-12-10', '2027-01-05']);
  assert.equal(colourScheme(['a', 'b']).nameNow, undefined, 'values are called what they are');
});

test('range labels keep enough decimals to tell steps apart', () => {
  assert.equal(formatBound(0.123456, 0.01), '0.123');
  assert.equal(formatBound(1234.5, 300), '1235');
  assert.equal(formatBound(2.5, 2.5), '2.5');
});

// ---------- cuts and measuring ----------
import { Vector2, Vector3, Plane, Ray, ShapeUtils } from 'three';
import { axisParam, snapNormal, nearestWithin, keptBy, boxKeptBy, faceUnder, faceEdgeDirection, alongFace, isOnFace } from '../src/geom.js';
import { metres, setUnit, resetUnits } from '../src/units.js';
import { toRevit } from '../src/frames.js';

test('preciseBox: the same numbers as three.js setFromObject(precise), for every kind of position data', async () => {
  const THREE = await import('three');
  const { preciseBox } = await import('../src/geom.js');
  const rand = (n, k) => Array.from({ length: n }, (_, i) => Math.sin(i * 12.9898 + k) * 43758.5453 % 1);
  // a turned, scaled, placed element far from the origin, with parts: floats, interleaved floats, quantized int16 and uint8
  const root = new THREE.Group();
  root.position.set(7495011.75, 80.5, -4600102.333);
  root.rotation.set(0.1, 0.83, -0.05);
  const el = new THREE.Group();
  el.position.set(12.5, -3, 4.25);
  el.rotation.y = 1.234;
  root.add(el);
  const floats = new THREE.BufferGeometry();
  floats.setAttribute('position', new THREE.BufferAttribute(new Float32Array(rand(300, 1).map((v) => v * 40)), 3));
  el.add(new THREE.Mesh(floats));
  const inter = new THREE.InterleavedBuffer(new Float32Array(rand(600, 2).map((v) => v * 9)), 6);
  const ig = new THREE.BufferGeometry();
  ig.setAttribute('position', new THREE.InterleavedBufferAttribute(inter, 3, 2));
  const im = new THREE.Mesh(ig);
  im.position.set(-5, 2, 1);
  im.scale.set(1, 2, 0.5);
  el.add(im);
  const q16 = new THREE.BufferGeometry();
  q16.setAttribute('position', new THREE.BufferAttribute(new Int16Array(rand(300, 3).map((v) => Math.round(v * 32767))), 3, true));
  const qm = new THREE.Mesh(q16);
  qm.scale.setScalar(25.4);
  el.add(qm);
  const q8 = new THREE.BufferGeometry();
  q8.setAttribute('position', new THREE.BufferAttribute(new Uint8Array(rand(300, 4).map((v) => Math.round(Math.abs(v) * 255))), 3, true));
  el.add(new THREE.Mesh(q8));
  root.updateMatrixWorld(true);
  const mine = preciseBox(el, new THREE.Box3()), theirs = new THREE.Box3().setFromObject(el, true);
  assert.deepEqual([mine.min.toArray(), mine.max.toArray()], [theirs.min.toArray(), theirs.max.toArray()]);
  // morph targets go the three.js way; an object without geometry has an empty box
  floats.morphAttributes.position = [new THREE.BufferAttribute(new Float32Array(300).fill(1), 3)];
  el.children[0].morphTargetInfluences = [0.5];
  const morphed = preciseBox(el, new THREE.Box3());
  assert.deepEqual(morphed.min.toArray(), new THREE.Box3().setFromObject(el, true).min.toArray());
  assert.ok(preciseBox(new THREE.Group(), new THREE.Box3()).isEmpty());
});

test('toRevit undoes the exporter axes: (x, z, -y) recentred', () => {
  assert.deepEqual(toRevit(new Vector3(1, 2, 3), [100, 200, 10]), [101, 197, 12]);
  assert.deepEqual(toRevit(new Vector3(0, 0, 0)).map((v) => v + 0), [0, 0, 0]);
});

test('axisParam: where along a handle axis the pointer ray passes closest', () => {
  const X = new Vector3(1, 0, 0);
  // a ray straight down through x = 5 crosses the X axis at t = 5
  assert.equal(axisParam(new Vector3(0, 0, 0), X, new Vector3(5, 10, 0), new Vector3(0, -1, 0)), 5);
  // the axis starting elsewhere: t is measured from its own origin
  assert.equal(axisParam(new Vector3(2, 0, 0), X, new Vector3(5, 10, 3), new Vector3(0, -1, 0)), 3);
  // a slanted ray
  const t = axisParam(new Vector3(0, 0, 0), X, new Vector3(0, 4, 0), new Vector3(1, -1, 0).normalize());
  assert.ok(Math.abs(t - 4) < 1e-9, String(t));
  // looking along the axis: no answer
  assert.equal(axisParam(new Vector3(0, 0, 0), X, new Vector3(-5, 0, 0), X), null);
});

test('how far a line goes until a cut: planes and the box, to where they were put, not the 1 mm a snapped one leaves', async () => {
  const { Cuts } = await import('../src/cuts.js'), { Scene, Box3 } = await import('three');
  const cuts = new Cuts(new Scene(), () => {}), X = new Vector3(1, 0, 0), o = new Vector3(1, 0, 0);
  assert.equal(cuts.reach(o, X), Infinity);
  const item = cuts.addPlane(new Vector3(6, 0, 0), new Vector3(-1, 0, 0), 2);   // keeps x < 6
  assert.ok(Math.abs(cuts.reach(o, X) - 5) < 1e-9);
  cuts.setOffset(item, 0, true);
  assert.ok(Math.abs(cuts.reach(o, X) - 5) < 1e-9, 'snapped onto a face');
  assert.deepEqual([cuts.reach(o, new Vector3(-1, 0, 0)), cuts.reach(o, new Vector3(0, 0, 1))], [Infinity, Infinity]);
  cuts.setBox(new Box3(new Vector3(-2, -2, -2), new Vector3(4, 2, 3)), 0, { snug: ['x:max', 'z:min'] });
  assert.deepEqual([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1]].map((d) => Math.round(cuts.reach(o, new Vector3(...d)) * 1e6) / 1e6), [3, 3, 2, 3, 2]);
});

test('snapNormal: a face square but for rounding becomes square; slopes stay, a crossfall of 0.1 % too', () => {
  assert.deepEqual(snapNormal(new Vector3(1e-6, 1, -5e-6)).toArray(), [0, 1, 0]);
  assert.ok(Math.abs(snapNormal(new Vector3(0.001, 1, 0)).x - 0.001) < 1e-8);
  assert.deepEqual(snapNormal(new Vector3(0, 0, -1)).toArray(), [0, 0, -1]);
  const roof = snapNormal(new Vector3(0, 0.9, 0.3));   // about 18° slope
  assert.ok(Math.abs(roof.length() - 1) < 1e-12 && roof.z > 0.3);
});

test('nearestWithin picks the closest point inside the radius', () => {
  assert.equal(nearestWithin([[0, 0], [10, 0], null, [3, 4]], [2, 3], 12), 3);
  assert.equal(nearestWithin([[50, 50]], [0, 0], 12), -1);
});

test('keptBy: three.js keeps the side the plane normal points to', () => {
  const keepAboveZero = new Plane(new Vector3(0, 1, 0), 0);
  const keepBelowTwo = new Plane(new Vector3(0, -1, 0), 2);
  assert.equal(keptBy([keepAboveZero, keepBelowTwo], new Vector3(0, 1, 0)), true);
  assert.equal(keptBy([keepAboveZero, keepBelowTwo], new Vector3(0, 3, 0)), false);
  assert.equal(keptBy([keepAboveZero], new Vector3(0, -0.5, 0)), false);
  assert.equal(keptBy([], new Vector3(9, 9, 9)), true);
});

test('boxKeptBy: all of a box, none of it, or a plane through it', () => {
  const box = { min: new Vector3(0, 0, 0), max: new Vector3(4, 1, 2) }, s = Math.SQRT1_2;
  const cut = (n, constant) => new Plane(new Vector3(...n), constant);
  assert.equal(boxKeptBy([], box), true);
  assert.equal(boxKeptBy([cut([1, 0, 0], 0), cut([0, -1, 0], 1)], box), true, 'planes on its faces, outside');
  assert.equal(boxKeptBy([cut([1, 0, 0], -4.1)], box), false);
  assert.equal(boxKeptBy([cut([1, 0, 0], 1), cut([-1, 0, 0], -5)], box), false, 'one is enough');
  assert.equal(boxKeptBy([cut([1, 0, 0], -2)], box), null);
  // along a slope: x + z over 0, over 6.1 and over 3
  assert.deepEqual([0, -6.1 * s, -3 * s].map((c) => boxKeptBy([cut([s, 0, s], c)], box)), [true, false, null]);
});

test('metres: three decimals', () => {
  assert.equal(metres(10), '10.000');
  assert.equal(metres(1234.5678), '1234.568');
});

test('toShared: survey coordinates from the exporter map, rotation included', async () => {
  const { toShared } = await import('../src/frames.js');
  const flat = { origin: [6601541.966, 4699562.621, 0], basisX: [1, 0, 0], basisY: [0, 1, 0], basisZ: [0, 0, 1] };
  assert.deepEqual(toShared([-9.138, -5.761, 30.214], flat).map((v) => Number(v.toFixed(3))), [6601532.828, 4699556.86, 30.214]);
  // project north turned 90° from true north: internal +X is shared +Y
  const turned = { origin: [100, 200, 5], basisX: [0, 1, 0], basisY: [-1, 0, 0], basisZ: [0, 0, 1] };
  assert.deepEqual(toShared([10, 0, 1], turned), [100, 210, 6]);
  assert.deepEqual(toShared([0, 10, 0], turned), [90, 200, 5]);
  assert.equal(toShared([1, 2, 3], undefined), null);
});

test('faceEdgeDirection: the laser follows the element, not the grid', async () => {
  const { faceEdgeDirection, faceUnder } = await import('../src/geom.js');
  // a pad 3 x 1.5 m turned 25° in plan, top face at y = 0 (viewer axes, y up), as two
  // triangles, plus a side face that must be ignored
  const ang = (25 * Math.PI) / 180;
  const at = (u, v, y = 0) => new Vector3(u * Math.cos(ang) - v * Math.sin(ang), y, u * Math.sin(ang) + v * Math.cos(ang));
  const c = [at(-1.5, -0.75), at(1.5, -0.75), at(1.5, 0.75), at(-1.5, 0.75)];
  const tris = [c[0], c[1], c[2], c[0], c[2], c[3], at(-1.5, -0.75, -1.2), at(1.5, -0.75, -1.2), c[1]];
  const dir = (p) => faceEdgeDirection(faceUnder({ at: (i) => tris[i], count: tris.length }, new Vector3(0, 1, 0), p));
  const long = new Vector3(Math.cos(ang), 0, Math.sin(ang));
  // clicked in the middle: the nearest edges are the long sides
  assert.ok(Math.abs(Math.abs(dir(at(0, 0)).dot(long)) - 1) < 1e-9);
  // near a short side too: an end does not decide
  assert.ok(Math.abs(Math.abs(dir(at(1.4, 0)).dot(long)) - 1) < 1e-9);
  // a face in another plane is not this face
  assert.equal(faceEdgeDirection(faceUnder({ at: (i) => tris[i], count: 6 }, new Vector3(0, 1, 0), at(0, 0, 5))), null);

  // a strip 2 m wide on a curve of 20 m, its chords 0.35 m: along the chord beside the point, not the strip's end; a chamfer of 0.2 m decides nothing
  const arc = (r, i) => new Vector3(r * Math.cos(i / 57), 0, r * Math.sin(i / 57)), curve = [];
  for (let i = 0; i < 40; i++) curve.push(arc(20, i), arc(22, i), arc(22, i + 1), arc(20, i), arc(22, i + 1), arc(20, i + 1));
  const beside = faceEdgeDirection(faceUnder({ at: (i) => curve[i], count: curve.length }, new Vector3(0, 1, 0), arc(21.7, 20.5)));
  assert.ok(Math.abs(beside.dot(arc(1, 20.5))) < 1e-6, 'square to the radius');
  const cham = [[0, 0], [5.8, 0], [6, 0.2], [6, 4], [0, 4]].map(([x, z]) => new Vector3(x, 0, z)), fan = [0, 1, 2, 0, 2, 3, 0, 3, 4].map((i) => cham[i]);
  const corner = faceEdgeDirection(faceUnder({ at: (i) => fan[i], count: fan.length }, new Vector3(0, 1, 0), new Vector3(5.88, 0, 0.12)));
  assert.ok(Math.min(Math.abs(corner.x), Math.abs(corner.z)) < 1e-9, 'along a side');
});

/**
 * A road's top as triangle corners: L along x, W across (z from -W/2), n pieces along; h(x): its height; skew: both ends
 * slanted by so many degrees. fan: from the middle of the right side, as an export often has it; from its first corner; or strips.
 */
function roadTop({ L = 24, W = 8, n = 8, h = () => 0, skew = 0, fan = 'middle' }) {
  const k = Math.tan((skew * Math.PI) / 180), P = (i, z) => { const x = (i * L) / n + (z + W / 2) * k; return new Vector3(x, h(x), z); }, l = -W / 2, r = W / 2, out = [];
  const m = fan === 'middle' ? n / 2 : 0;
  if (fan === 'strips') for (let i = 0; i < n; i++) out.push(P(i, l), P(i, r), P(i + 1, l), P(i + 1, l), P(i, r), P(i + 1, r));
  else {
    for (let i = 0; i < n; i++) out.push(P(i, l), P(m, r), P(i + 1, l));
    for (let i = 0; i < n; i++) out.push(P(i, r), P(i + 1, r), i < m ? P(0, l) : P(n, l));
  }
  return out;
}
/** Where the plan point (x, z) is on those triangles: { p, n }. */
function onTop(tris, x, z) {
  const ray = new Ray(new Vector3(x, 100, z), new Vector3(0, -1, 0));
  for (let i = 0; i < tris.length; i += 3) {
    const [a, b, c] = tris.slice(i, i + 3), p = ray.intersectTriangle(a, b, c, false, new Vector3());
    if (p) { const n = new Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize(); return { p, n: n.y < 0 ? n.negate() : n }; }
  }
  return null;
}
/** Which way the laser goes along, clicked at the plan point (x, z) of a top: degrees from x, 0 to 180. */
const wayAt = (tris, x, z) => { const { p, n } = onTop(tris, x, z), d = faceEdgeDirection(faceUnder({ at: (i) => tris[i], count: tris.length }, n, p)); return ((Math.atan2(d.z, d.x) * 180) / Math.PI + 360) % 180; };
const nearly = (a, b, tol = 0.1) => Math.min(Math.abs(a - b), 180 - Math.abs(a - b)) < tol;
const ROUNDED = { up: (x) => 0.02 * x - (x * x) / 2000, down: (x) => 0.02 * x + (x * x) / 2000 };   // rises 2 %, radius 1000 m
/** A flat top at y of an outline [[x, z], ...] with holes. */
function flatTop(ring, holes = [], y = 0) {
  const v2 = (r) => r.map(([x, z]) => new Vector2(x, z)), all = [ring, ...holes].flat();
  return ShapeUtils.triangulateShape(v2(ring), holes.map(v2)).flat().map((i) => new Vector3(all[i][0], y, all[i][1]));
}

test('the laser on a top that is a little rounded: all of it is one face, whatever its triangles, and it goes along its side', () => {
  for (const fan of ['middle', 'corner', 'strips']) for (const [way, h] of Object.entries(ROUNDED)) {
    const tris = roadTop({ h, fan });
    for (const [x, z] of [[3, 0], [6, 0], [9, 1], [12, 0], [12, -3], [18, 0], [21, 2]]) {
      const d = wayAt(tris, x, z), { p, n } = onTop(tris, x, z), face = faceUnder({ at: (i) => tris[i], count: tris.length }, n, p);
      assert.ok(nearly(d, 0) || nearly(d, 90), `rounded ${way}, ${fan}, clicked at ${x}, ${z}: ${d.toFixed(2)}°`);
      assert.deepEqual([face.tris.length / 9, face.flat], [16, false], 'all of the top');
    }
  }
});

test('the laser near an end shorter than the two sides it meets goes along those, the end slanted, chamfered or rounded off; an end that is the longer goes for the long side', () => {
  const slanted = roadTop({ skew: 30 });
  for (const [x, z] of [[2, -2], [3, 0], [6, 1], [14, 0], [25, 1], [27, 3.5]]) assert.ok(nearly(wayAt(slanted, x, z), 0), `at ${x}, ${z}: ${wayAt(slanted, x, z)}°`);
  // the corners of the slanted end cut off by 0.3 m, or rounded in six steps
  assert.ok(nearly(wayAt(flatTop([[0.3, 0], [24, 0], [24, 8], [4.92, 8], [4.47, 7.74], [0.15, 0.26]]), 3, 4), 0), 'chamfered');
  const round = (cx, cz, r, a, b) => Array.from({ length: 7 }, (_, i) => { const t = ((a + ((b - a) * i) / 6) * Math.PI) / 180; return [cx + r * Math.cos(t), cz + r * Math.sin(t)]; });
  const rounded = flatTop([[24, 0], [24, 8], ...round(5.196, 7.5, 0.5, 90, 150), ...round(0.866, 0.5, 0.5, 150, 270)]);
  for (const [x, z] of [[3.3, 4], [1.2, 0.8], [5, 7.4]]) assert.ok(nearly(wayAt(rounded, x, z), 0), `rounded off, at ${x}, ${z}: ${wayAt(rounded, x, z)}°`);
  // a notch in the long side near the slanted end: the side goes on past it
  assert.ok(nearly(wayAt(flatTop([[0, 0], [2, 0], [2, 0.3], [3, 0.3], [3, 0], [24, 0], [24, 8], [4.62, 8]]), 3.2, 4), 0), 'with a notch');
  // an end that is no one straight line: pointed, a half circle, corners rounded by 3 m
  const arc = (cx, cz, r, a, b) => Array.from({ length: 13 }, (_, i) => { const t = ((a + ((b - a) * i) / 12) * Math.PI) / 180; return [cx + r * Math.cos(t), cz + r * Math.sin(t)]; });
  for (const [what, ring] of [['pointed', [[0, -4], [20, -4], [23, 0], [20, 4], [0, 4]]], ['a half circle', [[0, -4], ...arc(20, 0, 4, -90, 90), [0, 4]]], ['3 m', [[0, -4], ...arc(21, -1, 3, -90, 0), ...arc(21, 1, 3, 0, 90), [0, 4]]]]) {
    for (const [x, z] of [[10, 1], [21, 1], [22, -2], [22, 0.5]]) if (what !== 'pointed' || z !== -2) assert.ok(nearly(wayAt(flatTop(ring), x, z), 0), `${what}, at ${x}, ${z}: ${wayAt(flatTop(ring), x, z)}°`);
  }
  // 5 m along, its slanted end 9.24 m: that is the long side
  assert.ok(nearly(wayAt(roadTop({ L: 5, skew: 30, n: 2 }), 3, 0), 60), 'the longer one');
});

test('the laser in a wing at an angle goes by its own long sides, however long the slab\'s are; a slot at an angle, a small hole and a step beside the face decide nothing', () => {
  const c = Math.cos(Math.PI / 3), s = Math.sin(Math.PI / 3), w = 4 / s;
  // 100 x 20, a wing of 10 x 4 on it at 60°, its sides less than a fifth of the slab's
  const wing = flatTop([[0, 0], [100, 0], [100, 20], [20 + w, 20], [20 + w + 12 * c, 20 + 12 * s], [20 + w + 12 * c - 4 * s, 20 + 12 * s + 4 * c], [20, 20], [0, 20]]);
  for (const t of [3, 6, 9, 12]) assert.ok(nearly(wayAt(wing, 20 + w / 2 + t * c, 20 + t * s), 60), `in the wing, ${t} m out`);
  for (const [x, z] of [[2, 10], [22, 17], [50, 10], [98, 10]]) assert.ok([0, 90].some((d) => nearly(wayAt(wing, x, z), d)), `on the slab, at ${x}, ${z}`);
  // a slot 0.2 m wide and 1.5 m deep, cut in at 60°; a hole of 0.6 m turned by 45°
  const slot = flatTop([[0, 0], [30, 0], [30, 10], [10.23, 10], [10.23 - 1.5 * c, 10 - 1.5 * s], [10 - 1.5 * c, 10 - 1.5 * s], [10, 10], [0, 10]], [[[20, 4.6], [20.4, 5], [20, 5.4], [19.6, 5]]]);
  for (const [x, z] of [[9, 9.2], [10.4, 9.2], [20.5, 5.2], [19.4, 4.7]]) assert.ok(nearly(wayAt(slot, x, z), 0), `beside the slot or the hole, at ${x}, ${z}: ${wayAt(slot, x, z)}°`);
  // a step up of 0.15 m along the top, what is on it slanted: a face of its own
  const low = flatTop([[0, 0], [30, 0], [30, 6], [0, 6]]), up = flatTop([[0, 6], [30, 6], [30, 9], [0, 7]], [], 0.15), foot = [[0, 0], [30, 0], [30, 0.15], [0, 0], [30, 0.15], [0, 0.15]].map(([x, y]) => new Vector3(x, y, 6));
  const step = [...low, ...foot, ...up];
  assert.ok(nearly(wayAt(step, 15, 5.9), 0));
  assert.equal(faceUnder({ at: (i) => step[i], count: step.length }, new Vector3(0, 1, 0), new Vector3(15, 0, 5)).tris.length / 9, 2, 'only the lower top');
});

test('the laser\'s face over two lanes with other corners along the middle, or a crack there, is both of them, flat or rounded; a pipe\'s is the strip clicked', () => {
  for (const h of [() => 0, ROUNDED.up]) for (const crack of [0, 0.001]) {
    const lane = (z, n) => roadTop({ W: 4, n, h, fan: 'strips' }).map((v) => v.setZ(v.z + z)), tris = [...lane(-2, 8), ...lane(2 + crack, 5)];
    for (const [x, z] of [[3, -0.3], [12, 0.3], [20, -0.1]]) {
      const { p, n } = onTop(tris, x, z), face = faceUnder({ at: (i) => tris[i], count: tris.length }, n, p), across = (q) => p.z + q[0] * face.u.z + q[1] * face.v.z;
      assert.equal(face.tris.length / 9, 26);
      assert.ok(face.outline.every(([a, b]) => Math.max(Math.abs(across(a)), Math.abs(across(b))) > 1), 'no edge of it in the middle');
      assert.ok(nearly(wayAt(tris, x, z), 0, 0.2));
    }
  }
  const round = [], q = (i, x) => new Vector3(x, 0.4 * Math.cos((i * Math.PI) / 24), 0.4 * Math.sin((i * Math.PI) / 24));
  for (let i = 0; i < 48; i++) round.push(q(i, 0), q(i + 1, 0), q(i + 1, 6), q(i, 0), q(i + 1, 6), q(i, 6));
  const { p, n } = onTop(round, 3, 0.02), face = faceUnder({ at: (i) => round[i], count: round.length }, n, p);
  assert.deepEqual([face.tris.length / 9, face.flat], [2, true]);
});

test('the laser\'s face on a line painted on a road, 5 mm thick, its sides in crumbs with corners of their own: its top only, 0.12 m wide', () => {
  const tris = [], W = 0.06, t = 0.005, put = (...c) => tris.push(...c.map((p) => new Vector3(...p)));
  for (let i = 0; i < 8; i++) {
    const [a, b] = [i, i + 1];
    put([a, 0, -W], [a, 0, W], [b, 0, -W]); put([b, 0, -W], [a, 0, W], [b, 0, W]);
    put([a, -t, -W], [b, -t, -W], [a, -t, W]); put([b, -t, -W], [b, -t, W], [a, -t, W]);
    // each side in tenths, its middle a little in or out, joined to neither the top's nor the underside's corners
    for (const z of [-W, W]) for (let k = 0; k < 10; k++) {
      const x = a + 0.004 + k * 0.0992, y = x + 0.0992, m = [(x + y) / 2, -0.0015, z + 0.0005 * (k % 2 ? 1 : -1)], c = [[x, 0, z], [y, 0, z], [y, -t, z], [x, -t, z]];
      for (let q = 0; q < 4; q++) if (z > 0) put(c[(q + 1) % 4], c[q], m); else put(c[q], c[(q + 1) % 4], m);
    }
  }
  const face = faceUnder({ at: (i) => tris[i], count: tris.length }, new Vector3(0, 1, 0), new Vector3(3.3, 0, 0.01));
  assert.ok(Array.from(face.tris).every((v, i) => i % 3 !== 2 || Math.abs(v) < 0.0016), 'nothing of its underside');
  for (const z of [1, -1]) assert.ok(Math.abs(alongFace(face, new Vector3(0, 0, z)).length - (W - 0.01 * z)) < 2e-3);
  assert.ok(nearly(wayAt(tris, 3.3, 0.01), 0));
});

test('alongFace: how long a rounded top is along it, the same wherever it is clicked, in pieces that stay on it', () => {
  const h = ROUNDED.up, tris = roadTop({ h }), real = Array.from({ length: 8 }, (_, i) => Math.hypot(3, h(3 * i + 3) - h(3 * i))).reduce((a, b) => a + b);
  for (const [x, z] of [[1, 0], [3, 0], [9, 1], [18, 0], [23, -3.9]]) {
    const { p, n } = onTop(tris, x, z), face = faceUnder({ at: (i) => tris[i], count: tris.length }, n, p), a = new Vector3(1, 0, 0).addScaledVector(n, -n.x).normalize();
    const ways = [a, a.clone().negate()].map((d) => alongFace(face, d));
    assert.ok(Math.abs(ways[0].length + ways[1].length - real) < 1e-3, `clicked at ${x}: ${ways[0].length + ways[1].length}, it is ${real}`);
    for (const { pieces, length } of ways) {
      assert.ok(Math.abs(pieces.reduce((s, o) => s + o.d, 0) - length) < 1e-9);
      for (const o of pieces) for (const t of [0.001, 0.5, 0.999]) { const at = o.from.clone().addScaledVector(o.dir, t * o.d); assert.ok(Math.abs(onTop(tris, at.x, at.z).p.y - at.y) < 2e-3, 'on it'); }
    }
  }
});

test('isOnFace: over a rounded top or its edge, not beside it', () => {
  const { p, n } = onTop(roadTop({ h: ROUNDED.up }), 9, 1), tris = roadTop({ h: ROUNDED.up }), face = faceUnder({ at: (i) => tris[i], count: tris.length }, n, p);
  for (const [x, z, on] of [[9, 1, true], [0.01, -3.99, true], [23.98, 3.99, true], [-0.02, 0, false], [12, 4.02, false], [12, -4.02, false]]) {
    assert.equal(isOnFace(face, new Vector3(x, x >= 0 ? ROUNDED.up(x) : 0, z)), on, `${x}, ${z}`);
  }
});

/** What fn returns, and the quickest of three goes, ms: one alone may fall in a moment when the PC does something else. */
const quickest = (fn) => { let ms = Infinity, got; for (let i = 0; i < 3; i++) { const t0 = performance.now(); got = fn(); ms = Math.min(ms, performance.now() - t0); } return { got, ms }; };

test('the laser\'s face of 40,000 triangles is found at once', () => {
  const n = 400, m = 50, pos = [], index = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) pos.push(new Vector3(i / 4, (i * i) / 64000, j / 5));
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + m + 1; index.push(a, a + 1, b, a + 1, b + 1, b); }
  const [a, b, c] = index.slice(60000, 60003).map((i) => pos[i]), N = new Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize(), P = a.clone().add(b).add(c).divideScalar(3);
  const { got: [face, d], ms } = quickest(() => { const f = faceUnder({ at: (i) => pos[index[i]], count: index.length, index, vertices: pos.length }, N, P); return [f, faceEdgeDirection(f)]; });
  assert.deepEqual([face.tris.length / 9, Math.abs(d.z) < 1e-6], [40000, true]);
  assert.ok(ms < 1000, `${ms.toFixed(0)} ms`);   // (some 30 on a PC; this is under load)
});

test('nor does it take long over 40,000 triangles in strips side by side, none with a corner of its neighbour\'s, or at each of 200 joints', () => {
  const pos = [], tri = (...p) => pos.push(...p.map(([x, z]) => new Vector3(x, 0.02 * x - (x * x) / 20000, z)));
  for (let i = 0; i < 4000; i++) for (let j = 0, m = 3 + (i % 5); j < m; j++) { const [a, b, c, d] = [i * 0.05, (i + 1) * 0.05, (j * 8) / m, ((j + 1) * 8) / m]; tri([a, c], [a, d], [b, d]); tri([a, c], [b, d], [b, c]); }
  const { p, n } = onTop(pos, 100.1, 3.1), { got: [face, way], ms } = quickest(() => { const f = faceUnder({ at: (i) => pos[i], count: pos.length }, n, p); return [f, faceEdgeDirection(f)]; });
  assert.deepEqual([face.tris.length / 9, Math.abs(way.z) < 1e-6], [40000, true]);
  assert.ok(ms < 2000, `strips: ${ms.toFixed(0)} ms`);   // (some 200 on a PC, 6,800 when each edge is held against all others)
  // 1000 m of road, a joint every 5 m, one mesh of 100,000 triangles: each piece's face from the one before
  const top = [], y = (x) => 0.02 * x - (x * x) / 20000;
  for (let k = 0; k < 200; k++) for (let i = 0; i < 25; i++) for (let j = 0; j < 10; j++) { const a = 5 * k + i * 0.199, b = a + 0.199, c = j * 0.8, d = c + 0.8, P = (x, z) => new Vector3(x, y(x), z); top.push(P(a, c), P(a, d), P(b, c), P(b, c), P(a, d), P(b, d)); }
  const at = onTop(top, 1, 3.1), { got: { piece, joints }, ms: all } = quickest(() => {
    let piece = faceUnder({ at: (i) => top[i], count: top.length }, at.n, at.p), joints = 0;
    for (let k = 1; k < 200; k++) { piece = piece.on(new Vector3(5 * k + 1, y(5 * k + 1), 3.1), 0.05); joints += piece?.tris.length / 9 === 500; }
    return { piece, joints };
  });
  assert.equal(joints, 199);
  assert.ok(all < 3000, `joints: ${all.toFixed(0)} ms`);   // (some 250; over 10,000 when the mesh is read at each)
  assert.equal(piece.on(new Vector3(996, y(996) - 0.3, 3.1), 0.2), null, 'too far under it');
});

test('nor over 3,000 strips of 5 cm x 500 m, every second one in two pieces, whichever way they lie', () => {
  for (const deg of [0, 20]) {
    const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180), pos = [], P = (x, z) => new Vector3(c * x - s * z, 0, s * x + c * z);
    const tile = (x0, x1, z0, z1) => pos.push(P(x0, z0), P(x0, z1), P(x1, z1), P(x0, z0), P(x1, z1), P(x1, z0));
    for (let i = 0; i < 3000; i++) for (const [z0, z1] of i % 2 ? [[0, 200], [200, 500]] : [[0, 500]]) tile(i * 0.05, (i + 1) * 0.05, z0, z1);
    const { got: [face, way], ms } = quickest(() => { const f = faceUnder({ at: (i) => pos[i], count: pos.length }, new Vector3(0, 1, 0), P(60.02, 120)); return [f, faceEdgeDirection(f)]; });
    assert.equal(face.tris.length / 9, 9000);
    assert.ok(Math.abs(way.dot(P(0, 1))) > 1 - 1e-9, 'along the strips, the long side');
    assert.ok(ms < 1000, `turned by ${deg}°: ${ms.toFixed(0)} ms`);   // (some 50 on a PC; 400 and 2,400 when long edges are held against all long ones)
  }
});

test('bestTurn: the box turns to fit a skewed element; square and round ones stay square', async () => {
  const { bestTurn, convexHull } = await import('../src/geom.js');
  const deg = (r) => (r * 180) / Math.PI;
  // a 6 x 0.3 m beam turned 30° anticlockwise, with points inside that are not on the hull
  const rect = (w, h, a, cx = 0, cy = 0) => {
    const c = Math.cos(a), s = Math.sin(a), out = [];
    for (const [u, v] of [[0, -h / 2], [w, -h / 2], [w, h / 2], [0, h / 2], [w / 2, 0], [w / 3, 0.01]]) out.push(cx + u * c - v * s, cy + u * s + v * c);
    return out;
  };
  assert.equal(convexHull(rect(6, 0.3, 0.5)).length, 4);
  let t = bestTurn(rect(6, 0.3, Math.PI / 6, 100, -50));
  assert.ok(Math.abs(deg(t.angle) - 30) < 1e-9, `${deg(t.angle)}`);
  assert.ok(Math.abs(t.area - 1.8) < 1e-9 && t.axisArea > 5);
  // turned the other way, and past 45°: a box turned 90° more is the same box
  assert.ok(Math.abs(deg(bestTurn(rect(6, 0.3, -Math.PI / 9)).angle) + 20) < 1e-9);
  assert.ok(Math.abs(deg(bestTurn(rect(6, 0.3, (110 * Math.PI) / 180)).angle) - 20) < 1e-9);
  // square to the axes: no turn
  t = bestTurn(rect(0.4, 0.4, 0));
  assert.equal(t.angle, 0);
  // a round pier (48 corners): a turned box is hardly smaller, the caller keeps it square
  const round = [];
  for (let k = 0; k < 48; k++) round.push(Math.cos(k * Math.PI / 24 + 0.1), Math.sin(k * Math.PI / 24 + 0.1));
  t = bestTurn(round);
  assert.ok(t.area > t.axisArea * 0.97, `${t.area} / ${t.axisArea}`);
});

test('Cuts: a turned section box keeps what is inside it; turning keeps its centre', async () => {
  const { Cuts, normaliseAngle } = await import('../src/cuts.js');
  const { Scene, Box3, Quaternion } = await import('three');
  assert.ok(Math.abs(normaliseAngle((190 * Math.PI) / 180) - (-170 * Math.PI) / 180) < 1e-12);
  assert.ok(Math.abs(normaliseAngle(-Math.PI) - Math.PI) < 1e-12);
  let changes = 0;
  const cuts = new Cuts(new Scene(), () => { changes++; });
  const a = Math.PI / 6;
  cuts.setBox(new Box3(new Vector3(-1, 0, -2), new Vector3(1, 1, 2)), a);
  const R = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), a);
  const world = (x, y, z) => new Vector3(x, y, z).applyQuaternion(R);
  assert.equal(cuts.isKept(world(0.9, 0.5, 1.9)), true);
  assert.equal(cuts.isKept(world(1.1, 0.5, 0)), false);
  assert.equal(cuts.isKept(world(0, 0.5, -2.1)), false);
  assert.equal(cuts.isKept(world(0, 1.1, 0)), false);
  // the planes really turned: that point is outside the same box square to the axes, and a
  // point inside that one is outside the turned box
  assert.ok(world(0.9, 0.5, 1.9).x > 1);
  assert.equal(cuts.isKept(new Vector3(-0.95, 0.5, -1.9)), false);
  const bounds = cuts.boxBounds();
  for (const p of [world(-1, 0, -2), world(1, 1, 2), world(1, 0, -2), world(-1, 1, 2)]) assert.ok(bounds.containsPoint(p));
  // turning about its centre: the centre stays, the size stays
  cuts.box.box.translate(new Vector3(3, 0, 0));
  cuts.placeBox();
  const centre = () => cuts.box.box.getCenter(new Vector3()).applyQuaternion(cuts.box.group.quaternion);
  const before = centre(), size = cuts.box.box.getSize(new Vector3());
  const n = changes;
  cuts.setBoxAngle(-Math.PI / 4);
  assert.ok(centre().distanceTo(before) < 1e-9);
  assert.ok(cuts.box.box.getSize(new Vector3()).distanceTo(size) < 1e-12);
  assert.ok(changes > n);
  assert.equal(cuts.handleObjects().length, 7);
});

test('Cuts: a side dragged goes where snap puts it; moved by a distance typed, out or in; the sides of zones square to an arrow', async () => {
  const { Cuts, sideValues } = await import('../src/cuts.js');
  const { Scene, Box3, Ray } = await import('three');
  const cuts = new Cuts(new Scene(), () => {});
  cuts.setBox(new Box3(new Vector3(-1, 0, -2), new Vector3(1, 1, 2)), 0);
  const handle = (axis, side) => cuts.handleObjects().map((h) => h.userData.grab.userData.handle).find((h) => h.axis === axis && h.side === side);
  const top = handle('y', 'max');
  // a ray looking along -z at the top's middle, then half a metre higher: dragged to 1.5, snapped to 1.25
  const ray = (y) => new Ray(new Vector3(0, y, 10), new Vector3(0, 0, -1));
  assert.ok(cuts.beginDrag(top, ray(1)));
  let seen = null;
  cuts.dragTo(ray(1.5), (v, d) => { seen = [v, d.v0, d.dir.y]; return 1.25; });
  assert.deepEqual(seen.map((x) => +x.toFixed(9)), [1.5, 1, 1]);
  assert.equal(cuts.box.box.max.y, 1.25);
  cuts.dragTo(ray(1.7));
  assert.ok(Math.abs(cuts.box.box.max.y - 1.7) < 1e-9, 'no snap: where the pointer is');
  cuts.endDrag();
  // typed: out for more than 0, in for less; a min side's out is down
  cuts.moveSide(top, 0.3);
  assert.ok(Math.abs(cuts.box.box.max.y - 2) < 1e-9);
  cuts.moveSide(handle('y', 'min'), 0.5);
  assert.ok(Math.abs(cuts.box.box.min.y + 0.5) < 1e-9);
  cuts.moveSide(handle('x', 'max'), -0.5);
  assert.ok(Math.abs(cuts.box.box.max.x - 0.5) < 1e-9);
  // the sides of zones along an arrow: a box's top and bottom up, its x sides along x; a turned side not; each once
  const cell = [{ n: [1, 0, 0], d: 4 }, { n: [-1, 0, 0], d: 2 }, { n: [0, 1, 0], d: 3 }, { n: [0, -1, 0], d: -1 }];
  assert.deepEqual(sideValues([cell], [0, 1, 0]), [3, 1]);
  assert.deepEqual(sideValues([cell], [1, 0, 0]), [4, -2]);
  assert.deepEqual(sideValues([[{ n: [Math.cos(0.3), 0, -Math.sin(0.3)], d: 1 }]], [1, 0, 0]), []);
  assert.deepEqual(sideValues([[{ n: [0, 1, 0], d: 3 }], [{ n: [0, 1, 0], d: 3 }]], [0, 1, 0]), [3]);
});

test('Cuts: a side snapped onto the model clips 1 mm outside it (a face on it stays drawn), its numbers exact; until it moves again or (around) the box turns; a plane too', async () => {
  const { Cuts, SNUG } = await import('../src/cuts.js');
  const { Scene, Box3, Ray } = await import('three');
  assert.equal(SNUG, 0.001);
  const cuts = new Cuts(new Scene(), () => {});
  cuts.setBox(new Box3(new Vector3(-1, 0, -2), new Vector3(1, 1, 2)), 0);
  const handle = (axis, side) => cuts.handleObjects().map((h) => h.userData.grab.userData.handle).find((h) => h.axis === axis && h.side === side);
  const plane = (axis, side) => cuts.box.planes[['x', 'y', 'z'].indexOf(axis) * 2 + (side === 'min' ? 0 : 1)];
  const top = handle('y', 'max');
  const ray = (y) => new Ray(new Vector3(0, y, 10), new Vector3(0, 0, -1));
  // the top dragged and snapped to a face at 1.25: there exactly, clipping at 1.251
  cuts.beginDrag(top, ray(1));
  cuts.dragTo(ray(1.3), () => ({ v: 1.25, snug: true }));
  cuts.endDrag();
  assert.equal(cuts.box.box.max.y, 1.25);
  assert.ok(Math.abs(plane('y', 'max').constant - 1.251) < 1e-12);
  assert.deepEqual(cuts.boxSnug(), ['y:max']);
  assert.ok(cuts.isKept(new Vector3(0, 1.2505, 0)) && !cuts.isKept(new Vector3(0, 1.252, 0)), 'kept up to 1 mm past it');
  // the x side snapped too; the box turned: the sides around snapped no more, the top still
  const east = handle('x', 'max');
  cuts.beginDrag(east, new Ray(new Vector3(1, 0.5, 10), new Vector3(0, 0, -1)));
  cuts.dragTo(new Ray(new Vector3(1.2, 0.5, 10), new Vector3(0, 0, -1)), () => ({ v: 1.1, snug: true }));
  cuts.endDrag();
  assert.deepEqual(cuts.boxSnug(), ['x:max', 'y:max']);
  cuts.setBoxAngle(0);
  assert.deepEqual(cuts.boxSnug(), ['x:max', 'y:max'], 'not turned: as it was');
  cuts.setBoxAngle(Math.PI / 6);
  assert.deepEqual(cuts.boxSnug(), ['y:max']);
  assert.ok(Math.abs(plane('x', 'max').constant - cuts.box.box.max.x) < 1e-12);
  // dragged without snapping, or typed: where it is, no more
  cuts.beginDrag(top, ray(1.25));
  cuts.dragTo(ray(1.4), () => 1.4);
  cuts.endDrag();
  assert.deepEqual([cuts.boxSnug(), plane('y', 'max').constant], [[], 1.4]);
  cuts.beginDrag(top, ray(1.4));
  cuts.dragTo(ray(1.5), () => ({ v: 1.5, snug: true }));
  cuts.endDrag();
  cuts.moveSide(top, 0.1);
  assert.deepEqual(cuts.boxSnug(), []);
  // a box set with its snapped sides (a view, a file): those clip 1 mm out; an unknown side is none
  cuts.setBox(new Box3(new Vector3(-1, 0, -2), new Vector3(1, 1, 2)), 0, { snug: ['y:min', 'q:max'] });
  assert.deepEqual(cuts.boxSnug(), ['y:min']);
  assert.ok(Math.abs(plane('y', 'min').constant - 0.001) < 1e-12, 'the bottom at 0 keeps down to -1 mm');
  // a plane: snapped, 1 mm past it; moved again, on it
  const item = cuts.addPlane(new Vector3(0, 2, 0), new Vector3(0, -1, 0), 4);
  cuts.setOffset(item, 0, true);
  assert.equal(item.snug, true);
  assert.ok(cuts.isKept(new Vector3(0, 0.5, 0)) && Math.abs(item.plane.constant - (2 + SNUG)) < 1e-12);
  cuts.setOffset(item, 0.2);
  assert.ok(!item.snug && Math.abs(item.plane.constant - 1.8) < 1e-12);
});

test('Save file: the views go in front of the model; their JSON cannot end the script element', async () => {
  const { jsonForScript, pageParts, viewsTag } = await import('../src/page.js');
  const data = { views: [{ name: 'a</script><script>alert(1)</script><!-- b' }] };
  const json = jsonForScript(data);
  assert.ok(!json.includes('<'));
  assert.deepEqual(JSON.parse(json), data);
  assert.ok(viewsTag(data).endsWith('</script>') && viewsTag(data).indexOf('</script>') === viewsTag(data).length - 9);
  const page = pageParts('<!doctype html>\n<html><body><!--here--><script>app()</script></body></html>', data, 'H4sIAAA', '<!--here-->').join('');
  assert.equal(page, '<!doctype html>\n<html><body>' + viewsTag(data) +
    '<script id="model-glb" type="application/octet-stream" data-encoding="gzip-base64">H4sIAAA</script><script>app()</script></body></html>');
  assert.throws(() => pageParts('<html></html>', data, '', '<!--here-->'), /no place for the model/);
});

test('Add file reads the models of a page of any size: a 20 MB model, the files block, not the page code', async () => {
  const { modelsInPage } = await import('../src/page.js');
  const big = 'QUJD'.repeat(5e6);   // 20 MB of base64, like a real export (a pattern over it ran out of stack)
  const text = '<!doctype html>\n<html><head><script data-app>navigator.serviceWorker.register("sw.js")</script></head><body>\n' +
    '<script id="rte-views" type="application/json">{"views":[]}</script>' +
    '<script id="pb-models" type="application/json">{"version":1,"models":[{"key":"m1","name":"Deck"},{"key":"m2","name":"Piers","move":[1.5,0,0]}]}</script>' +
    `<script id="model-glb" type="application/octet-stream" data-encoding="gzip-base64" data-key="m1">${big}</script>` +
    '<script data-model type="application/octet-stream" data-encoding="gzip-base64" data-key="m2">\nQUJDREVGR0hJSktMTU5PUA==\n</script>' +
    '<script data-model data-src="far.glb" data-encoding="gzip-base64">QUJDREVGR0hJSktMTU5PUA==</script>' +
    '<!-- IFC engine below -->\n<script id="ifc-engine-js" type="application/octet-stream" data-encoding="gzip-base64">H4sIAAAAAAAAA+3BMQEAAADCoPVPbQ</script>' +
    // the page's own code spells the tags out; it is not data
    '<script>const a = \'<script id="model-glb" data-encoding="gzip-base64">QUJDREVGR0hJSktMTU5PUA==<\\/script>\';' +
    ' const b = \'<script id="pb-models" type="application/json">{"models":[{"name":"wrong"}]}<\\/script>\';</script>\n</body></html>';
  const t0 = performance.now();
  const { meta, models } = modelsInPage(text);
  assert.ok(performance.now() - t0 < 2000, 'quick');
  assert.deepEqual(meta.models.map((m) => m.name), ['Deck', 'Piers']);
  assert.equal(models.length, 2);
  assert.equal(models[0].base64.length, big.length);
  assert.equal(models[0].gz, true);
  assert.equal(models[1].base64.trim(), 'QUJDREVGR0hJSktMTU5PUA==');
  // a plain export: no files block; the template's placeholder and an empty tag are no model
  assert.deepEqual(modelsInPage('<script id="model-glb" data-encoding="gzip-base64">__MODEL_BASE64__</script><script data-model></script>'), { meta: null, models: [], holds: [] });
  assert.equal(modelsInPage('<script id="pb-models" type="application/json">{damaged</script>').meta, null);
});

test('a rule that says its unit: values in another one are turned into it; two kinds match nothing; without a unit the numbers as they are', () => {
  const d = (Length, exact) => ({ params: { Length }, ...(exact == null ? {} : { paramNumbers: { Length: exact } }) });
  const hits = (op, value) => [d('2000 mm', 2000), d('5000 mm', 5000), d('6.00 m', 6), d('4.99 m')].map((x) => testRule(x, { name: 'Length', op, value }));
  assert.deepEqual(hits('lt', '5 m'), [true, false, false, true]);
  assert.deepEqual(hits('le', '5000 mm'), [true, true, false, true]);
  assert.deepEqual(hits('ge', '5m'), [false, true, true, false]);
  assert.deepEqual(hits('eq', '5 m'), [false, true, false, false]);
  assert.deepEqual(hits('ne', '6000 mm'), [true, true, false, true]);
  assert.deepEqual(hits('gt', '5 kg'), [false, false, false, false]);
  assert.deepEqual(hits('lt', '5 kg'), [false, false, false, false]);
  assert.deepEqual(hits('gt', '100'), [true, true, false, false]);
  // units nobody can turn into each other: the numbers, as before
  assert.equal(testRule({ params: { N: '12 bags' } }, { name: 'N', op: 'gt', value: '10 boxes' }), true);
});

test('a colour range over one parameter in several units: by size, in the unit most have; thousands set apart are no unit', () => {
  const range = (values) => colourScheme(values, 'range').entries.map((e) => [e.label, e.count]);
  assert.deepEqual(range(['3.00 m', '6.00 m', '9.00 m', '2000 mm', '7000 mm', '4.00 m']), [['2 m', 1], ['3 – 4 m', 2], ['6 m', 1], ['7 – 9 m', 2]]);
  const s = colourScheme(['3.00 m', '2000 mm', '9.00 m'], 'range');
  assert.deepEqual(['2000 mm', '3.00 m', '9.00 m'].map((v) => s.entries[s.entryOf(v)].lo), [2, 3, 9]);
  assert.deepEqual(range(['1 234 kg', '2 234 kg', '950 kg', '10 234 kg']), [['950 kg', 1], ['1234 kg', 1], ['2234 kg', 1], ['10234 kg', 1]]);
  // units of two kinds: the numbers alone, no unit said
  assert.deepEqual(range(['3 m', '5 kg']), [['3', 1], ['5', 1]]);
});

test('Explode: a drawing\'s shape far away stays where it is and does not hold the others together; alone, it is what there is', () => {
  const at = (x, stray) => ({ center: [x, x / 10, 0], category: x > 5 ? 'B' : 'A', shown: true, stray });
  const near = [at(0), at(5), at(10)], far = at(300000, true);
  for (const mode of ['centre', 'vertical', 'category']) {
    const without = explodeOffsets(near, mode, 1, 20);
    assert.deepEqual(explodeOffsets([...near, far], mode, 1, 20), [...without, [0, 0, 0]], mode);
  }
  assert.deepEqual(explodeOffsets([far, { ...far, center: [300010, 30000, 0] }], 'centre', 1, 20).map((o) => o[0]), [-20, 20]);
});

test('a saved page inside another: what else was made in it, in words', async () => {
  const { modelsInPage } = await import('../src/page.js');
  const tag = (id, data) => `<script id="${id}" type="application/json">${JSON.stringify(data)}</script>`;
  const page = tag('rte-views', { views: [{ name: 'a' }, { name: 'b' }] }) + tag('pb-params', { defs: [{ name: 'Pour' }] }) + tag('pb-zones', { zones: [{}, {}, {}] }) +
    tag('pb-areas', { areas: [] }) + tag('pb-clashes', { checks: [{}] }) + tag('pb-densities', { values: { Steel: 7850 } }) + '<script id="pb-params">{damaged</script>' +
    '<script id="model-glb" data-encoding="gzip-base64">QUJDREVGR0hJSktMTU5PUA==</script>';
  assert.deepEqual(modelsInPage(page).holds, ['3 zones', '1 own parameter', '2 views', '1 clash check', 'densities']);
  assert.deepEqual(modelsInPage(tag('rte-views', { views: [] })).holds, []);
  assert.deepEqual(modelsInPage(tag('pb-densities', { values: {}, on: false })).holds, ['densities'], 'switched off');
});

test('the level of an export\'s element: its own; else a beam\'s Reference Level or a stair\'s Base Level; none stays none', () => {
  const of = (level, params, category = 'Stairs') => levelIn({ level, params, category });
  assert.deepEqual([of(null, { 'Base Level': 'Level 1' }, 'Railings'), of(null, { 'Base Level': 'Level 1' }, 'Ramps')], [null, 'Level 1'], 'as a new export: a railing stays without');
  assert.equal(of('Level 1', { 'Reference Level': 'Level 2' }), 'Level 1', 'one that is there does not change');
  assert.deepEqual([of(null, { 'Reference Level': 'Level 1', 'Reference Level Elevation': '3.0000' }), of('', { 'Base Level': 'Level 2', 'Top Level': 'Level 3' })], ['Level 1', 'Level 2']);
  assert.deepEqual([of(null, { 'Elevation from Level': '1.2000', 'Host Id': '12', 'Schedule Level': 'Level 1' }), of(undefined, {}), levelIn({}), of(null, { 'Base Level': '' }), of(null, { 'Reference Level': '<None>' }), of(null, { 'Base Level': 'None' })],
    [null, null, null, null, null, null]);
});

test('equals finds the rounded number the viewer shows too: a volume, an area, a surface, a mass, in the unit and decimals of Settings; what a File gives, and the other rules, as before', () => {
  const is = (d, name, value, right) => {
    assert.equal(testRule(d, rule(name, 'eq', value)), right, `${JSON.stringify(d)} ${name} equals ${value}`);
    assert.equal(testRule(d, rule(name, 'ne', value)), !right, `${JSON.stringify(d)} ${name} does not equal ${value}`);
  };
  const V = 'Volume (m³)', vol = { volume_m3: 3.60042 }, surface = { surface_m2: 12.3449 }, mass = { volume_m3: 0.50016, materials: ['Beton C25/30'] };   // (1250.4 kg)
  try {
    for (const [value, right] of [['3.6', true], ['3,60', true], ['3.60042', true], ['3.6004', false], ['3.601', false], ['3.599', false], ['4', false], ['3.6 m³', true], ['3.6 m3', true], ['3.60042 m³', true], ['3600 dm³', true], ['3601 dm³', false], ['3.6 kg', false], ['3.6 m', false]]) is(vol, V, value, right);
    for (const [value, right] of [['12.34', true], ['12.34 m²', true], ['12.35', false], ['12.3', false], ['12.3449', true]]) is(surface, 'Surface (m²)', value, right);
    for (const [value, right] of [['1250.4', true], ['1250', true], ['1250 kg', true], ['1.25 t', true], ['1251', false], ['1250.5', false]]) is(mass, 'Mass (kg)', value, right);
    is({ volume_m3: 2.0006 }, V, '2.001', true); is({ volume_m3: 2.0006 }, V, '2', false);
    // both: 1 × 3.15 × 0.35 is 1.102 in the details, and 1.103 in Quantities and the legend, which drop what counting leaves behind first
    for (const [value, right] of [['1.102', true], ['1.103', true], ['1.1025', true], ['1.104', false], ['1.101', false]]) is({ volume_m3: 1 * 3.15 * 0.35 }, V, value, right);
    is({ volume_m3: 0.4875 }, V, '0.488', true); is({ volume_m3: 0.4875 }, V, '0.487', false);   // (0.488 everywhere)
    is(vol, V, '3600 l', true);
    // so little is not nothing
    for (const [value, right] of [['0', false], ['0 m³', false], ['0.0000004', true]]) is({ volume_m3: 4e-7 }, V, value, right);
    is({ volume_m3: 0 }, V, '0', true); is({}, V, '3.6', false);
    // the decimals and the unit of Settings
    setUnit('volume', 'm³', 1); is({ volume_m3: 47.215364 }, V, '47.2', true); is({ volume_m3: 47.215364 }, V, '47.215', false); is({ volume_m3: 47.215364 }, V, '47.215364', true);
    setUnit('volume', 'dm³'); is({ volume_m3: 47.215364 }, V, '47215 dm³', true); is({ volume_m3: 47.215364 }, V, '47.215', true); is({ volume_m3: 47.215364 }, V, '47215', false);
  } finally { resetUnits(); }
  // larger and smaller, with a unit: in that unit, never the bare numbers
  for (const [value, right] of [['3600 dm³', [true, true, false, false]], ['3 m³', [true, true, false, false]], ['3601 dm³', [false, false, true, true]], ['4 m3', [false, false, true, true]], ['3 kg', [false, false, false, false]]]) {
    assert.deepEqual(['gt', 'ge', 'lt', 'le'].map((op) => testRule(vol, rule(V, op, value))), right, value);
  }
  assert.equal(testRule(mass, rule('Mass (kg)', 'gt', '1.2 t')), true);
  // the size of the exact number, and the ID, which is no number worked out
  assert.deepEqual(['gt', 'ge', 'lt', 'le'].map((op) => testRule(vol, rule(V, op, '3.6'))), [true, true, false, false]);
  is({ id: 1250.4 }, 'Element ID', '1250', false);
  // a parameter of the File with that very name is the File's text
  is({ volume_m3: 3.60042, params: { [V]: '3.60 bags' } }, V, '3.6 m³', false);
});

test('equals finds what the viewer shows: a very small volume, and a number written with a long minus; a rule on 0 finds what it did', () => {
  const vol = (v) => ({ volume_m3: v }), rule = (value, op = 'eq', name = 'Volume (m³)') => ({ name, op, value }), P = (v, n) => ({ params: { P: v }, ...(n != null && { paramNumbers: { P: n } }) });
  for (const [v, value, is] of [[4e-7, '0.0000004', true], [4e-7, '0,0000004', true], [4e-7, '4e-7', true], [4e-7, '0.00000041', false], [4e-7, '0', false], [1e-9, '0', false], [0, '0', true], [4e-7, '4', false],
    [3.5999999999999996, '3.6', true], [3.6, '3.6', true], [3.6, '3.61', false], [1.2345e-7, '0.00000012345', true]]) {
    assert.equal(testRule(vol(v), rule(value)), is, `${v} equals ${value}`);
    assert.equal(testRule(vol(v), rule(value, 'ne')), !is, `${v} does not equal ${value}`);
  }
  for (const [v, value, is] of [['−5', '-5', true], ['-5', '−5', true], ['−5', '−5', true], ['−5', '5', false], ['5', '-5', false], ['−5,5', '-5.5', true], ['−1 234', '-1234', true], ['−5 m', '-5', true], ['−1.1', '-1.10', false], ['A−5', 'A-5', false], ['−', '-', false]]) {
    assert.equal(testRule(P(v), rule(value, 'eq', 'P')), is, `“${v}” equals “${value}”`);
    assert.equal(testRule(P(v), rule(value, 'ne', 'P')), !is, `“${v}” does not equal “${value}”`);
  }
  assert.equal(testRule(P('−5', -5), rule('-5', 'eq', 'P')), true, 'with the number beside it, as before');
});

test('unite and wallOut: the bodies of a section joined to one, and the first wall that stands on a face', async () => {
  const { sectionOf, unite, outlineFrom, wallOut } = await import('../src/geom.js'), { box, prism } = await import('./rooms-sample.mjs');
  const N = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0), LOW = { low: 0.5, edge: 1, nose: 0.3 }, r3 = (v) => Math.round(v * 1000) / 1000;
  const of = (solids, x, y, mirrored = false) => {
    const at = solids.flatMap(({ positions: p, indices }) => Array.from(indices, (i) => new Vector3().fromArray(p, 3 * i))), turns = [];
    if (mirrored) for (const v of at) v.x *= -1;
    const pieces = sectionOf({ at: (i) => at[i], count: at.length }, N, new Vector3(mirrored ? -x : x, y, 1.7), X, turns);
    return { pieces, joined: unite(pieces, turns) };
  };
  /** How far the face goes right and left of x before a wall: null when none stands on it. */
  const seen = (solids, x, y, mirrored) => { const { joined } = of(solids, x, y, mirrored); return [1, -1].map((way) => { const w = wallOut(outlineFrom(joined, mirrored ? -way : way), LOW); return w && r3(w.d); }); };
  const long = (...corners) => prism(corners, [], 0, 4), block = (x0, y0, x1, y1) => box(x0, y0, 0, x1, y1, 4);
  const footing = block(0, 0, 6, 1.2);
  // one body, or two with a gap: the very same pieces
  for (const solids of [[footing], [footing, block(0, 2, 6, 3)], [prism([[0, 0], [6, 0], [6, 2], [0, 2]], [[[1, 0.5], [5, 0.5], [5, 1.5], [1, 1.5]]], 0, 4)]]) { const { pieces, joined } = of(solids, 1, 1.2); assert.equal(joined, pieces); }
  for (const into of [0, -0.0015, 0.001, 1, 1.2]) for (const mirrored of [false, true]) {
    assert.deepEqual(seen([footing, block(2, 1.2 - into, 3, 6)], 1, 1.2, mirrored), [1, null], `a wall ${into} m into the footing`);
    assert.deepEqual(seen([footing, block(2, 1.2 - into, 3, 6)], 4.5, 1.2, mirrored), [null, 1.5]);
  }
  // wide footings, and bodies that end in one plane
  assert.deepEqual(seen([footing, block(5, 0.2, 6, 6), block(0, 0.7, 1, 6)], 3, 1.2), [2, 2]);
  // a frame: its floor between its walls, as one body and as four
  const frame = [block(0, 0, 8, 0.5), block(0, 0.5, 0.6, 4), block(7.4, 0.5, 8, 4), block(0, 4, 8, 4.4)];
  for (const solids of [frame, [prism([[0, 0], [8, 0], [8, 4.4], [0, 4.4]], [[[0.6, 0.5], [7.4, 0.5], [7.4, 4], [0.6, 4]]], 0, 4)]]) assert.deepEqual(seen(solids, 3, 0.5), [4.4, 2.4]);
  const on = (...corners) => seen([footing, long(...corners)], 1, 1.2)[0];
  assert.equal(on([2, 1.2], [3, 1.2], [3, 1.7], [2, 1.7]), null, 'a step 0.5 m high');
  assert.equal(on([2, 1.2], [3, 1.2], [3, 1.71], [2, 1.71]), 1, 'and one a little higher');
  assert.equal(on([2, 1.2], [3, 1.2], [2.3, 6], [1.3, 6]), 1, 'leaning over the face');
  assert.equal(on([2, 1.2], [3, 1.2], [5, 4], [4, 4]), 1, 'leaning away');
  assert.equal(on([2, 1.2], [5, 1.2], [5, 3], [4.6, 3]), null, 'a slope is no wall');
  assert.equal(on([5.1, 1.2], [6, 1.2], [6, 2.2], [5.1, 2.2]), null, 'a parapet at the edge');
  assert.equal(on([5.1, 1.2], [6, 1.2], [6, 2.3], [5.1, 2.3]), 4.1, 'a higher one');
  assert.equal(on([4.7, 1.2], [5.6, 1.2], [5.6, 2.2], [4.7, 2.2]), 3.7, 'as low, not at the edge');
  // behind a plinth, a kerb, a groove; under a corbel; past a notch nothing stands
  assert.deepEqual([[block(1.9, 1.2, 3.1, 1.3), block(2, 1.3, 3, 6)], [block(1.3, 1.2, 1.6, 1.6), block(2, 1.2, 3, 6)], [block(2, 1.2, 3, 6), block(1.2, 1.5, 2, 2)]].map((b) => seen([footing, ...b], 1, 1.2)[0]), [1, 1, 1]);
  assert.deepEqual(seen([long([0, 0], [6, 0], [6, 4], [5, 4], [5, 1], [3, 1], [3, 0.2], [2, 0.2], [2, 1], [0, 1])], 1, 1), [4, null]);
  // a thin plate on the floor of a frame is as high as it is, not up to the ceiling; a haunch at the wall's foot; round ones are no wall
  assert.deepEqual(seen([...frame, block(5, 0.5, 5.01, 0.8)], 3, 0.5), [4.4, 2.4]);
  for (const h of [0.25, 0.35]) assert.equal(seen([footing, long([2.5, 1.2], [4, 1.2], [4, 5], [3, 5], [3, 1.2 + h])], 1, 1.2)[0], 1.5, 'a haunch');
  const ring = (r, n) => Array.from({ length: n }, (_, i) => [r * Math.cos(((i + 0.5) * 2 * Math.PI) / n), r * Math.sin(((i + 0.5) * 2 * Math.PI) / n)]);
  for (const n of [12, 24, 60]) for (const r of [0.4, 1, 5]) assert.deepEqual(seen([prism(ring(r + 0.2, n), [ring(r, n)], 0, 4)], 0.003, -r * Math.cos(Math.PI / n)), [null, null], `inside a pipe of ${r} m, ${n} sides`);
  // on a crest: a wall lower than where it was clicked, past an island that is long enough for the road to fall meanwhile
  const y = (x) => -(x * x) / 4000, xs = Array.from({ length: 61 }, (_, i) => i), road = long(...xs.map((x) => [x, y(x) - 1]), ...xs.toReversed().map((x) => [x, y(x)]));
  const island = long([10, y(10) - 0.5], [30, y(30) - 0.5], ...xs.slice(10, 31).toReversed().map((x) => [x, y(x) + 0.3])), { joined } = of([road, island, block(50, y(50) - 0.5, 50.5, y(50) + 0.8)], 0, 0), w = wallOut(outlineFrom(joined, 1), LOW);
  assert.ok(Math.abs(w.d - 50.005) < 0.01 && Math.abs(w.y - y(50)) < 0.02, `${w.d}, ${w.y}`);
  // thousands of plates over each other, or bars in a row, are joined at once
  for (const flip of [false, true]) {
    const many = Array.from({ length: 3000 }, (_, i) => (flip ? block(0.02 * i, 2, 0.02 * i + 0.01, 6) : block(1, 1.21 + 0.02 * i, 5, 1.22 + 0.02 * i))), t = performance.now();
    of([footing, ...many], 0.5, 1.2);
    assert.ok(performance.now() - t < 2000);
  }
});

test('sidesOut: what comes out of a face along its outline, step by step, up to where the outline turns back', async () => {
  const { sectionOf, outlineFrom, sidesOut, thickOver } = await import('../src/geom.js'), { prism } = await import('./rooms-sample.mjs');
  const N = new Vector3(0, -1, 0), X = new Vector3(1, 0, 0);
  /** The outline of a section from under it at x, on its underside at y. */
  const lineOf = (outline, x, y, way = 1) => {
    const { positions: p, indices } = prism(outline, [], 0, 4);
    return outlineFrom(sectionOf({ at: (i) => new Vector3().fromArray(p, 3 * indices[i]), count: indices.length }, N, new Vector3(x, y, 1.7), X.clone().multiplyScalar(way)), 1);
  };
  /** The sides seen from under a section at x, on its underside at y: [where, how deep] each. */
  const seen = (outline, x, y, way = 1) => {
    const line = lineOf(outline, x, y, way);
    return line && sidesOut(line).map((s) => [x + way * s.x, s.down].map((v) => Math.round(v * 1000) / 1000));
  };
  const deck = [[2.5, -2], [9.5, -2], [9.5, -0.4], [12, -0.4], [12, 0], [0, 0], [0, -0.4], [2.5, -0.4]];
  assert.deepEqual([seen(deck, 1, -0.4), seen(deck, 1, -0.4, -1), seen(deck, 11, -0.4, -1), seen(deck, 6, -2)], [[[2.5, 1.6]], [], [[9.5, 1.6]], []]);
  // two steps are two sides; a rib, then a web that leans back under the face; a coffer clicked on its rib
  assert.deepEqual(seen([[0, -0.6], [1, -0.6], [1, -1], [1.5, -1], [1.5, -1.4], [5, -1.4], [5, 0], [0, 0]], 0.5, -0.6), [[1, 0.4], [1.5, 0.4]]);
  assert.deepEqual(seen([[0, -0.3], [1, -0.3], [1, -0.45], [1.4, -0.45], [1.4, -0.3], [2.5, -0.3], [2.1, -2], [5, -2], [5, 0], [0, 0]], 0.5, -0.3), [[1, 0.15], [2.5, 1.7]]);
  assert.deepEqual(seen([[0, -0.4], [0.2, -0.4], [0.2, -0.1], [1, -0.1], [1, -0.4], [1.2, -0.4], [1.2, 0], [0, 0]], 0.1, -0.4), []);
  assert.equal(seen(deck, 1, -0.5), null, 'nothing just there');
  // what hangs there: how wide where it is as deep as the slab is thick, how deep, and how much of the element is past it
  const round = (v) => Math.round(v * 1000) / 1000, web = (outline, x, y, way) => {
    const line = lineOf(outline, x, y, way), [side] = sidesOut(line), thick = thickOver(line, side.x - 0.01, side.y), { wide, deep, behind } = side.web(thick);
    return [thick, wide, deep, behind].map(round);
  };
  assert.deepEqual([web(deck, 1, -0.4), web(deck, 11, -0.4, -1)], [[0.4, 7, 1.6, 2.5], [0.4, 7, 1.6, 2.5]]);
  // an edge beam whose outer side leans out: nothing is past it
  assert.deepEqual(web([[0, 0], [0, -0.3], [4, -0.3], [4, -0.8], [4.3, -0.8], [4.6, -0.3], [4.6, 0]], 2, -0.3), [0.3, 0.42, 0.5, 0]);
  // a rib less deep than the slab is thick isn't a web; under a ceiling, inside an outline, nothing tells how thick it is
  assert.deepEqual(web([[0, 0], [0, -0.3], [4, -0.3], [4, -0.4], [4.6, -0.4], [4.6, -0.3], [9, -0.3], [9, 0]], 2, -0.3), [0.3, 0, 0, 0]);
  assert.equal(thickOver([[0, 0], [3, 0], [3, 2], [0, 2]], 1, 0), null);
});
