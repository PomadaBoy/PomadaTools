// Display units (src/units.js; Settings > Units): lengths, areas, volumes and weights written in
// the unit chosen, lengths typed read in it (or in the unit typed with them), the choice kept in
// the browser, and a parameter's number taken to SI by the unit its text is written in.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { units, setUnit, resetUnits, loadUnits, saveUnits, atDefaults, fmt, len, lenN, area, volume, weight, inUnit, fromUnit, readLength, readLengths, readSize, readAngle, readArea, areaInput, toSI, UNITS } from '../src/units.js';

const L = 'en-US';
beforeEach(() => resetUnits());

const store = () => {
  const kept = new Map();
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), kept };
};

test('the defaults are as before: metres with 3 decimals, m² with 2, m³ with 3 (zeros dropped), kg', () => {
  assert.ok(atDefaults());
  assert.equal(len(1234.5678, { locale: L }), '1,234.568 m');
  assert.equal(lenN(10, { locale: L }), '10.000');
  assert.equal(area(12.5, { locale: L }), '12.50 m²');
  assert.equal(volume(8.53, { locale: L }), '8.53 m³');
  assert.equal(volume(8.123456, { locale: L }), '8.123 m³');
  assert.equal(weight(1250.4, { locale: L }), '1,250 kg');
  assert.equal(len(-0.0001, { locale: L }), '-0.000 m', 'a tiny negative keeps its sign, as toLocaleString writes it');
  assert.equal(len(-0, { locale: L }), '0.000 m');
});

test('another unit: the value in it, with the decimals that unit starts with (the same step where it can)', () => {
  assert.ok(setUnit('length', 'mm'));
  assert.equal(units.length.decimals, 0);
  assert.equal(len(1.2345, { locale: L }), '1,235 mm');
  assert.equal(len(0.0215, { locale: L }), '22 mm', 'times 1000, not divided by 0.001 (21.4999…)');
  assert.equal(len(1.2345, { locale: 'de-DE' }), '1.235 mm');
  setUnit('length', 'cm');
  assert.equal(len(1.2346, { locale: L }), '123.5 cm');
  setUnit('length', 'km');
  assert.equal(len(1234.5, { locale: L }), '1.235 km');
  setUnit('length', 'mm', 2);
  assert.equal(len(0.0012345, { locale: L }), '1.23 mm');
  assert.equal(inUnit('length', 2.5), 2500);
  assert.equal(fromUnit('length', 2500), 2.5);
  setUnit('area', 'cm²');
  assert.equal(area(1.5, { locale: L }), '15,000 cm²');
  setUnit('volume', 'dm³');
  assert.equal(volume(0.25, { locale: L }), '250 dm³');
  setUnit('weight', 't');
  assert.equal(weight(12345, { locale: L }), '12.345 t');
  setUnit('weight', 'g');
  assert.equal(weight(0.5, { locale: L }), '500 g');
  assert.equal(fmt('length', 1, { decimals: 1, locale: L }), '1,000.0 mm', 'a rough size: decimals of its own');
  assert.ok(!atDefaults());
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
  assert.deepEqual(['1,500', '1 250', '1.500 m²'].map(readArea), [0.15, 0.125, 1.5]);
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
  // as the viewer writes them, in any country's way: 1,500 mm is not 1.5 mm; in metres it is 1.5 m
  assert.deepEqual(['1,500', '1.500', '12 500', '12 500', "1'500", '1,234.5', '1.234,5', '1,5', '1.25', '0,500', '-1,500'].map(readLength), [1.5, 1.5, 12.5, 12.5, 1.5, 1.2345, 1.2345, 0.0015, 0.00125, 0.0005, -1.5]);
  for (const m of [1.5, 12.5, 0.02, 1234.567, -3]) for (const locale of ['en', 'de', 'fr', 'sr-Latn', 'de-CH']) assert.ok(Math.abs(readLength(len(m, { locale })) - m) < 1e-9 && Math.abs(readLength(lenN(m, { locale })) - m) < 1e-9, `${len(m, { locale })}, ${locale}`);
  assert.equal(readLength('1,500 m'), 1.5);
  for (const bad of ['1,23,456', '1 23', '12,3456,7', '1,234,5']) assert.equal(readLength(bad), null, bad);
  setUnit('length', 'cm');
  assert.equal(readLength('12,5'), 0.125);
  resetUnits();
  assert.deepEqual(['1,500', '1.500', '1,500 mm', '1,234.5'].map(readLength), [1.5, 1.5, 1.5, 1234.5]);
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
  assert.equal(len(45.27, { rough: true, locale: L }), '45.3 m');
  assert.equal(len(45, { rough: true, locale: L }), '45 m');
  setUnit('length', 'mm');
  assert.equal(lenInput(2.5), '2500');
  assert.equal(lenInput(-0.0004), '0');
  assert.equal(lengthWord(), 'millimetres');
  assert.equal(len(45.27, { rough: true, locale: L }), '45,270 mm');
  setUnit('length', 'km');
  assert.equal(len(45.27, { rough: true, locale: L }), '0.0453 km');
});

test('lengths with their thousands set apart: two of them need a ";", one alone could be two and is none; a rectangle\'s size; an angle', () => {
  resetUnits();
  setUnit('length', 'mm');
  assert.deepEqual(readLengths('1 200; 2 400'), [1.2, 2.4]);
  assert.deepEqual(readLengths('1 200 mm; 2,4 m'), [1.2, 2.4]);
  for (const text of ['1 200', '2 400 mm', '100 1 200', '1\u00a0200']) assert.equal(readLengths(text), null, text);
  assert.deepEqual(readLengths('1200 2400 50'), [1.2, 2.4, 0.05]);
  const size = (text) => readSize(text)?.map((x) => Number(x.toFixed(6))) ?? null;
  assert.deepEqual(['3000 x 2000', '3 000 × 2 000', '3000*2000', '3000 2000', '3 x 2 m', '3 m x 2000', '2500'].map(size), [[3, 2], [3, 2], [3, 2], [3, 2], [3, 2], [3, 2], [2.5]]);
  for (const text of ['1 200', '3 x', 'x 2', '1 x 2 x 3', 'wide', '']) assert.equal(size(text), null, text);
  resetUnits();
  assert.deepEqual(['3 x 2', '2,5 × 1,5'].map(size), [[3, 2], [2.5, 1.5]]);
  assert.deepEqual(['12.5', '12,5', '-30', '−7,25°', '0', ' 90 ° '].map(readAngle), [12.5, 12.5, -30, -7.25, 0, 90]);
  for (const text of ['', 'left', '12;5', '1.2.3', '5 m']) assert.equal(readAngle(text), null, text);
});
