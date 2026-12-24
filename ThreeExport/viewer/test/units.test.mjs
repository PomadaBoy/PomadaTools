// Display units (src/units.js; Settings > Units): lengths, areas, volumes and weights written in
// the unit chosen, lengths typed read in it (or in the unit typed with them), the choice kept in
// the browser, and a parameter's number taken to SI by the unit its text is written in.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { units, setUnit, resetUnits, loadUnits, saveUnits, atDefaults, fmt, len, lenN, area, volume, weight, inUnit, fromUnit, readLength, readLengths, readSize, readAngle, readArea, readDensity, readMetres, readIn, typed, whyNot, areaInput, written, exact, lenExact, density, angle, toSI, UNITS } from '../src/units.js';

beforeEach(() => resetUnits());

const store = () => {
  const kept = new Map();
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), kept };
};

test('the defaults are as before: metres with 3 decimals, m² with 2, m³ with 3 (zeros dropped), kg', () => {
  assert.ok(atDefaults());
  assert.equal(len(1234.5678), '1234.568 m');
  assert.equal(lenN(10), '10.000');
  assert.equal(area(12.5), '12.50 m²');
  assert.equal(volume(8.53), '8.53 m³');
  assert.equal(volume(8.123456), '8.123 m³');
  assert.equal(weight(1250.4), '1250 kg');
  assert.equal(len(-0.0001), '-0.000 m', 'a tiny negative keeps its sign, as toLocaleString writes it');
  assert.equal(len(-0), '0.000 m');
});

test('another unit: the value in it, with the decimals that unit starts with (the same step where it can)', () => {
  assert.ok(setUnit('length', 'mm'));
  assert.equal(units.length.decimals, 0);
  assert.equal(len(1.2345), '1235 mm');
  assert.equal(len(0.0215), '22 mm', 'times 1000, not divided by 0.001 (21.4999…)');
  setUnit('length', 'cm');
  assert.equal(len(1.2346), '123.5 cm');
  setUnit('length', 'km');
  assert.equal(len(1234.5), '1.235 km');
  setUnit('length', 'mm', 2);
  assert.equal(len(0.0012345), '1.23 mm');
  assert.equal(inUnit('length', 2.5), 2500);
  assert.equal(fromUnit('length', 2500), 2.5);
  setUnit('area', 'cm²');
  assert.equal(area(1.5), '15000 cm²');
  setUnit('volume', 'dm³');
  assert.equal(volume(0.25), '250 dm³');
  setUnit('weight', 't');
  assert.equal(weight(12345), '12.345 t');
  setUnit('weight', 'g');
  assert.equal(weight(0.5), '500 g');
  assert.equal(fmt('length', 1, { decimals: 1 }), '1000.0 mm', 'a rough size: decimals of its own');
  assert.ok(!atDefaults());
});

test('a number written: a point, thousands not set apart, whatever the region; zeros at the end dropped where asked; as exact as typed for a field', () => {
  assert.deepEqual([written(1234567.891, 2), written(1234567), written(0.5, 3), written(2.5, 3, true), written(1500, 3, true), written(-1234.5, 1), written(-0, 2), written(1.005, 2), written(1e21), written(-1e-9, 3, true)],
    ['1234567.89', '1234567', '0.500', '2.5', '1500', '-1234.5', '0.00', '1.01', '1000000000000000000000', '0']);
  assert.deepEqual([density(2500), density(1.5), density(2466.66667), density(0)], ['2500 kg/m³', '1.5 kg/m³', '2466.667 kg/m³', '0 kg/m³']);
  assert.deepEqual([angle(12.5), angle(-30), angle(0.12345), angle(90, 1)], ['12.5°', '-30°', '0.123°', '90.0°']);
  assert.deepEqual([exact(0.1 + 0.2), exact(1e-7), exact(7412345678.125, 13), exact(12.5e-9), exact(1500)], ['0.3', '0.0000001', '7412345678.125', '0.0000000125', '1500']);
  setUnit('length', 'mm');
  assert.deepEqual([lenExact(1.2345678), lenExact(12.5)], ['1234.5678', '12500']);
});

test('what is written is read back as the same, for every kind and unit', () => {
  const near = (a, b, tol, what) => assert.ok(a != null && Math.abs(a - b) <= tol, `${what}: ${a}, not ${b}`);
  const kinds = { length: [len, readLength, lenExact], area: [area, readArea, areaInput] };
  for (const [kind, [write, read, field]] of Object.entries(kinds)) for (const [unit, size] of UNITS[kind]) for (const decimals of [0, 3, 6]) {
    setUnit(kind, unit, decimals);
    for (const v of [0, 0.0215, 1.5, 12.5, 1234.567, 98765.4321, 1234567.891].flatMap((x) => (kind === 'length' ? [x, -x] : [x]))) {
      const text = write(v);
      assert.doesNotMatch(text, /[,'’\s]\d/, text);
      near(read(text), v, 0.5001 * 10 ** -decimals * size + 1e-9 * Math.abs(v), text);
      near(read(field(v)), v, 1e-9 * Math.abs(v), field(v));
    }
    resetUnits();
  }
  // volumes and weights are typed for own parameters and in rules
  for (const [kind, write, own] of [['volume', volume, 'm³'], ['weight', weight, 'kg']]) for (const [unit, size] of UNITS[kind]) {
    setUnit(kind, unit, 3);
    for (const v of [0.5, 1.5, 1234.567, 1234567.891]) near(readIn(write(v), own).value, v, 0.5001e-3 * size + 1e-9 * v, write(v));
    resetUnits();
  }
  for (const v of [2500, 1.5, 7850.125]) near(readDensity(density(v)), v, 1e-9, density(v));
  for (const v of [12.5, -30, 1234.567]) near(readAngle(angle(v)), v, 1e-9, angle(v));
});

test('a unit or decimals that are not offered change nothing; decimals stay between 0 and 6', () => {
  assert.equal(setUnit('length', 'ft'), false);
  assert.equal(setUnit('speed', 'm'), false);
  assert.equal(units.length.unit, 'm');
  assert.equal(setUnit('length', 'm'), false, 'the same again is no change');
  setUnit('length', 'm', 9);
  assert.equal(units.length.decimals, 6);
  setUnit('length', 'm', -2);
  assert.equal(units.length.decimals, 0);
  setUnit('length', 'm', 1.5);
  assert.equal(units.length.decimals, 3, 'not a whole number: the unit\'s own');
  for (const kind of Object.keys(UNITS)) assert.ok(UNITS[kind].length >= 3, kind);
  assert.deepEqual(UNITS.length.map(([u]) => u), ['m', 'cm', 'mm', 'km']);
  assert.deepEqual(UNITS.weight.map(([u]) => u), ['kg', 'g', 't']);
});

test('kept in the browser: saved, taken back; nothing kept or a broken entry leaves the defaults', () => {
  const s = store();
  setUnit('length', 'mm', 1);
  setUnit('volume', 'dm³');
  saveUnits(s);
  resetUnits();
  loadUnits(s);
  assert.deepEqual(units.length, { unit: 'mm', decimals: 1 });
  assert.deepEqual(units.volume, { unit: 'dm³', decimals: 0 });
  assert.deepEqual(units.area, { unit: 'm²', decimals: 2 });
  resetUnits();
  loadUnits(store());
  assert.ok(atDefaults());
  const bad = store();
  bad.setItem('rte-units', '{"length":{"unit":"ft","decimals":2},"area":"m²"');
  loadUnits(bad);
  assert.ok(atDefaults());
  const odd = store();
  odd.setItem('rte-units', JSON.stringify({ length: { unit: 'ft', decimals: 2 }, area: { unit: 'mm²', decimals: 1 } }));
  loadUnits(odd);
  assert.equal(units.length.unit, 'm');
  assert.deepEqual(units.area, { unit: 'mm²', decimals: 1 });
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  loadUnits(blocked);
  saveUnits(blocked);
});

test('an area typed: in the unit now, or in its own; shown again as exact as it was typed', () => {
  assert.deepEqual(['2.5', ' 2,5 ', '2.5 m²', '2.5m2', '25000 cm²', '250 dm2', '0'].map(readArea), [2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 0]);
  for (const bad of ['', ' ', 'abc', '2.5 m', '2.5 ft²', '1;2', null]) assert.equal(readArea(bad), null, String(bad));
  assert.equal(areaInput(0.125), '0.125');
  setUnit('area', 'cm²');
  assert.equal(readArea('500'), 0.05);
  assert.equal(readArea('2 m²'), 2);
  assert.deepEqual(['1,500', '1 250', '1.500 m²'].map((t) => readArea(t)?.toFixed(6)), ['0.000150', '0.125000', '1.500000'], 'a point or a comma is the decimal sign in cm² too');
  assert.equal(areaInput(0.05), '500');
  resetUnits();
});

test('a length typed: in the unit now, or in its own; a decimal comma; none when it is no length', () => {
  assert.equal(readLength('2.5'), 2.5);
  assert.equal(readLength(' 2,5 '), 2.5);
  assert.equal(readLength('2500 mm'), 2.5);
  assert.equal(readLength('2500mm'), 2.5);
  assert.equal(readLength('25 cm'), 0.25);
  assert.equal(readLength('1.2 km'), 1200);
  assert.equal(readLength('3M'), 3);
  assert.equal(readLength('−1.5'), -1.5);
  assert.equal(readLength('.5'), 0.5);
  for (const bad of ['', '  ', 'abc', '2.5 ft', '1;2', '1 2', '2..5', 'm']) assert.equal(readLength(bad), null, bad);
  setUnit('length', 'mm');
  assert.equal(readLength('2500'), 2.5);
  assert.equal(readLength('2.5 m'), 2.5);
  // a point or a comma is the decimal sign in mm too; thousands are set apart with a space or an apostrophe, or not at all
  assert.deepEqual(['1,500', '1.500', '12 500', '12\u202f500', "1'500", '1,5', '1.25', '0,500', '-1,500'].map(readLength), [0.0015, 0.0015, 12.5, 12.5, 1.5, 0.0015, 0.00125, 0.0005, -0.0015]);
  assert.equal(readLength('1,500 m'), 1.5);
  for (const bad of ['1,23,456', '1 23', '12,3456,7', '1,234,5', '1,234.5', '1.234,5']) assert.equal(readLength(bad), null, bad);
  setUnit('length', 'cm');
  assert.equal(readLength('12,5'), 0.125);
  resetUnits();
  assert.deepEqual(['1,500', '1.500', '1,500 mm', '1,234.5'].map(readLength), [1.5, 1.5, 0.0015, null]);
});

test('several lengths typed: ; or spaces between them, each with its unit or none', () => {
  assert.deepEqual(readLengths('12; 24,5 37'), [12, 24.5, 37]);
  assert.deepEqual(readLengths('12 m; 2500 mm 3'), [12, 2.5, 3]);
  assert.deepEqual(readLengths('3 2'), [3, 2]);
  assert.equal(readLengths(''), null);
  assert.equal(readLengths('12; x'), null);
  setUnit('length', 'mm');
  assert.deepEqual(readLengths('3000 2000'), [3, 2]);
  assert.deepEqual(readLengths('3 m 2000'), [3, 2]);
});

test('a parameter\'s number by the unit of its text, in SI; units that are none of these: null', () => {
  assert.deepEqual(toSI(12.5, 'm²'), { kind: 'area', si: 12.5 });
  assert.deepEqual(toSI(250, 'dm³'), { kind: 'volume', si: 0.25 });
  assert.deepEqual(toSI(2, 't'), { kind: 'weight', si: 2000 });
  assert.deepEqual(toSI(1500, 'mm'), { kind: 'length', si: 1.5 });
  assert.deepEqual(toSI(3, 'ha'), { kind: 'area', si: 30000 });
  assert.deepEqual(toSI(40, 'L'), { kind: 'volume', si: 0.04 });
  assert.equal(toSI(5, 'kN'), null);
  assert.equal(toSI(5, ''), null);
  assert.equal(toSI(5, 'pcs'), null);
});

test('a field\'s value, a rough size and the unit in words', async () => {
  const { lenInput, lengthWord } = await import('../src/units.js');
  assert.equal(lenInput(2.5), '2.5');
  assert.equal(lenInput(1234.5678), '1234.568');
  assert.equal(lengthWord(), 'metres');
  assert.equal(len(45.27, { rough: true }), '45.3 m');
  assert.equal(len(45, { rough: true }), '45 m');
  setUnit('length', 'mm');
  assert.equal(lenInput(2.5), '2500');
  assert.equal(lenInput(-0.0004), '0');
  assert.equal(lengthWord(), 'millimetres');
  assert.equal(len(45.27, { rough: true }), '45270 mm');
  setUnit('length', 'km');
  assert.equal(len(45.27, { rough: true }), '0.0453 km');
});

test('a number typed: a point or a comma is the decimal sign; thousands apart with spaces or apostrophes; two marks are refused, and it says how to write it', () => {
  const read = (t) => { const r = typed(t); return r.error ?? (r.unit ? [r.value, r.unit] : r.value); };
  for (const [text, value] of [['1500', 1500], ['1.5', 1.5], ['1,5', 1.5], ['1.500', 1.5], ['1,500', 1.5], ['.5', 0.5], [',5', 0.5], ['5.', 5], ['-3', -3], ['−3', -3], ['+3', 3], ['-0', 0],
    ['1 500', 1500], ['1\u00a0500', 1500], ['1\u202f500', 1500], ['1\u2009500', 1500], ['-1\u2009234\u2009567,5 kg', [-1234567.5, 'kg']], ["1'500", 1500], ['1’500', 1500], ['1 500,5', 1500.5], ['1 234 567.8', 1234567.8], ['0.500', 0.5], [' 2,5 m² ', [2.5, 'm²']], ['1 500 kg/m3', [1500, 'kg/m3']], ['12abc', [12, 'abc']]]) assert.deepEqual(read(text), value, text);
  for (const [text, write] of [['1.500,5', '1500.5'], ['1,500.5', '1500.5'], ['1.234.567', '1234567'], ['1,234,567.8', '1234567.8'], ['-1.500,5', '-1500.5'], ['1.500,5 mm', '1500.5 mm']]) assert.equal(read(text), `Two decimal signs. Write ${write}`, text);
  for (const text of ['12 37', '12\u200937', '1 50', '1500 200', '0 500', "1'5", '1 500 20', "1 500'200"]) assert.match(read(text), /^Not one number\. Write it without spaces/, text);
  assert.deepEqual(['1e3', '-2.5E-2 m', '1e400'].map(read), ['Write 1000, not 1e3', 'Write -0.025 m, not -2.5E-2 m', '']);
  for (const text of ['', ' ', 'abc', '.', '-', null, undefined, 'm 5', '5.1.3', '2..5', '1.50.5', '10.12.2026', '1 500.250,5']) assert.equal(read(text), '', String(text));
});

test('each kind of value takes its own unit and the others of its kind, says what it is refused for, and is SI inside', () => {
  const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(b)), `${what}: ${a}, not ${b}`);
  for (const [text, v] of [['2500', 2500], ['2 500', 2500], ['2.500', 2.5], ['2500 kg/m3', 2500], ['2500kg/m³', 2500], ['2.5 t/m³', 2500], ['2,5 g/cm3', 2500], ['0', 0]]) near(readDensity(text), v, text);
  for (const [text, v] of [['10', 10], ['10 m', 10], ['0.5 km', 500], ['2500 mm', 2.5]]) { near(readMetres(text), v, text); setUnit('length', 'mm'); near(readMetres(text), v, `${text}, with lengths in mm`); resetUnits(); }
  for (const [text, v] of [['12.5', 12.5], ['12,5°', 12.5], ['-30 °', -30]]) near(readAngle(text), v, text);
  assert.deepEqual([readDensity('-3'), readDensity('1.500,5'), readAngle('5 m'), readMetres('1e3'), readArea('5 m'), readLength('5 kg')], [null, null, null, null, null, null]);
  assert.deepEqual([whyNot('length', '5 kg'), whyNot('density', '1,500.5'), whyNot('density', '-3'), whyNot('area', '2 m'), whyNot('angle', '12 37'), whyNot('length', 'abc'), whyNot('length', '2.5')],
    ['“5 kg” is no length: write it in mm, cm, dm, m or km', 'Two decimal signs. Write 1500.5', 'A density is not less than 0', '“2 m” is no area: write it in mm², cm², dm² or m²', 'Not one number. Write it without spaces, as 1500', '', '']);
  assert.deepEqual([whyNot('lengths', '1 200; 2 400'), whyNot('lengths', '100 250 400'), whyNot('lengths', '-1 500,5'), whyNot('lengths', "12; 1'500"), whyNot('lengths', '12; 1.500,5'), whyNot('lengths', '12 37 0 500')],
    ['“1 200” can be one number or two. Write 1200, or 1; 200', '“100 250 400” can be one number or two. Write 100250400, or 100; 250; 400', '“-1 500,5” can be one number or two. Write -1500,5, or -1; 500,5', "Write 1500, not 1'500", 'Two decimal signs. Write 1500.5', '']);
  assert.match(whyNot('size', '1 200'), /can be one number or two/);
});

test('a number for a value kept in a unit of any text: its own, or another of the kind turned into it; none for another kind', () => {
  const read = (...a) => { const r = readIn(...a); return r.error ?? r.value; };
  for (const [text, unit, v] of [['12,5', 'm³', 12.5], ['12.5 m³', 'm³', 12.5], ['2 m3', 'm³', 2], ['250 dm³', 'm³', 0.25], ['1200 mm', 'm', 1.2], ['1.5 t', 'kg', 1500], ['2500 kg', 't', 2.5], ['2.5 t/m³', 'kg/m³', 2500], ['12 PCS', 'pcs', 12], ['12 EUR/m²', 'EUR/m2', 12],
    ['50%', '%', 50], ['50 %', '', 50], ['7', '', 7], ['3 M', 'cm', 300]]) assert.equal(read(text, unit), v, `${text} in ${unit}`);
  // a millipascal is no megapascal; a unit may start with a digit
  assert.deepEqual([read('5 mPa', 'MPa'), read('5 mN', 'MN'), read('5 kn', 'kN'), read('5 MM', 'mm'), read('5 eur', 'EUR')], ["mPa can't be turned into MPa", "mN can't be turned into MN", 5, 5, 5]);
  assert.deepEqual([read('1.5 1/m', '1/m'), read('1,5', '1/m'), read('1e3', '')], [1.5, 1.5, 'Write 1000, not 1e3']);
  assert.deepEqual([read('30', 'm', 'mm'), read('30 m', 'm', 'mm'), read('30 cm', 'm', 'mm'), read('5', '', 'kg'), read('5 kg', '', 'kg')], [0.03, 30, 0.3, 5, 5], 'one that says no unit has its column\'s');
  assert.deepEqual([read('12 kg', 'm³'), read('5 m', ''), read('abc', 'm'), read('', 'm'), read('1.500,5', 'm'), read('12 37', '')],
    ["kg can't be turned into m³", 'It has no unit. Write 5', 'Not a number', 'Not a number', 'Two decimal signs. Write 1500.5', 'Not one number. Write it without spaces, as 1500']);
});

test('several lengths need a ";" or a space between them, and no thousands set apart: one alone could be two and is none; a rectangle\'s size; an angle', () => {
  resetUnits();
  setUnit('length', 'mm');
  for (const text of ['1 200', '2 400 mm', '100 1 200', '1\u00a0200', '1 200; 2 400', '1 200 mm; 2,4 m', "1'200"]) assert.equal(readLengths(text), null, text);
  assert.deepEqual(readLengths('1200 2400 50'), [1.2, 2.4, 0.05]);
  const size = (text) => readSize(text)?.map((x) => Number(x.toFixed(6))) ?? null;
  assert.deepEqual(['3000 x 2000', '3 000 × 2 000', '3000*2000', '3000 2000', '3 x 2 m', '3 m x 2000', '2500'].map(size), [[3, 2], [3, 2], [3, 2], [3, 2], [3, 2], [3, 2], [2.5]]);
  for (const text of ['1 200', '3 x', 'x 2', '1 x 2 x 3', 'wide', '']) assert.equal(size(text), null, text);
  resetUnits();
  assert.deepEqual(['3 x 2', '2,5 × 1,5'].map(size), [[3, 2], [2.5, 1.5]]);
  assert.deepEqual(['12.5', '12,5', '-30', '−7,25°', '0', ' 90 ° '].map(readAngle), [12.5, 12.5, -30, -7.25, 0, 90]);
  for (const text of ['', 'left', '12;5', '1.2.3', '5 m']) assert.equal(readAngle(text), null, text);
});

test('one unit written two ways is one: m3 and m³, CF and ft³, lbs and lb; two units are two', async () => {
  const { unitName } = await import('../src/units.js');
  for (const [unit, ...ways] of [['m³', 'm3', 'm³', ' m3 '], ['m²', 'm2'], ['cm²', 'cm2'], ['ft³', 'ft3', 'CF'], ['yd³', 'CY'], ['ft²', 'SF', 'ft2'], ['yd²', 'SY'], ['ft', 'LF'], ['lb', 'lbs'], ['kip', 'kips'], ['ton', 'tons'], ['acre', 'acres'], ['t', 'tonne', 'tonnes'], ['kg/m³', 'kg/m3'], ['kN', 'kN'], ['', ''], ['constructor', 'constructor']]) {
    for (const way of ways) assert.equal(unitName(way), unit, way);
  }
  assert.equal(new Set(['m', 'mm', 'kg', 't', 'ton', 'tonf', 'lb', 'lbf', 'N', 'kN', 'm³', 'ft³', 'L'].map(unitName)).size, 13);
});

test('units that Settings do not have are none for rules, masses and imports, as before', async () => {
  const { massOf } = await import('../src/amounts.js'), { testRule } = await import('../src/filter.js'), { readIn } = await import('../src/units.js');
  for (const unit of ['kN', 'N', 'lb', 'lbs', 'ft³', 'CF', 'CY', 'ft', 'km²', 'acre']) assert.equal(toSI(5, unit), null, unit);
  assert.equal(massOf({ params: { Weight: '100 lbs' }, paramNumbers: { Weight: 100 } }), null);
  assert.equal(massOf({ params: { Weight: '100 kN' }, paramNumbers: { Weight: 100 } }), null);
  assert.equal(testRule({ params: { Load: '12 kN' }, paramNumbers: { Load: 12 } }, { name: 'Load', op: 'gt', value: '5 kg' }), true, 'a unit nobody can turn into the other: the numbers, as before');
  assert.equal(readIn('5 lbs', 'lb').error, 'lbs can\'t be turned into lb');
});
