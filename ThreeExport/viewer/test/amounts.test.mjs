// What an Element amounts to (src/amounts.js): the area and the mass its File gives, whatever it
// calls them; densities guessed from material names, set, kept and saved; a mass worked out from
// them; and what a Zone holds, added up in full (src/zones.js zoneTotals, zoneShares).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  areaOf, massOf, materialsOf, mixGiven, guessDensity, densityOf, isSet, setDensity, loadDensities, keepDensities, saveDensities, keepSwitch, densitiesOn, setDensitiesOn, massGap, massWarning, offWord, NO_MATERIAL, AREA_FIELD, SURFACE_FIELD, MASS_FIELD,
} from '../src/amounts.js';
import { fieldValue, matches, emptyFilter } from '../src/filter.js';
import { buildQto } from '../src/qto.js';
import { zoneTotals, zoneShares, partData, TOTALS } from '../src/zones.js';
import { readDensity } from '../src/units.js';

const store = (kept = {}) => ({ kept, getItem: (k) => kept[k] ?? null, setItem(k, v) { kept[k] = v; } });
beforeEach(() => loadDensities(null, store()));

test('the area a file gives: Revit\'s, an IFC\'s under the name that says most, in its unit; none for a beam', () => {
  assert.equal(areaOf({ params: { Area: '86 m²' }, paramNumbers: { Area: 86.37 } }), 86.37);
  assert.equal(areaOf({ params: { 'BaseQuantities.GrossArea': '12 m²', 'BaseQuantities.NetArea': '10.5 m²', 'Pset_RoofCommon.TotalArea': '13 m²' }, paramNumbers: {} }), 10.5);
  assert.equal(areaOf({ params: { 'Qto_WallBaseQuantities.NetSideArea': '1,234.5 m²' } }), 1234.5);
  assert.ok(Math.abs(areaOf({ params: { Area: '500000 cm²' }, paramNumbers: { Area: 500000 } }) - 50) < 1e-9);
  assert.equal(areaOf({ params: { 'Cross Section Area': '0.3 m²', 'Areal weight': '4 kg', Area: 'A1' } }), null);
  assert.equal(areaOf({}), null);
});

test('the mass a file gives wins: Mass, NetWeight, a type\'s; not a weight per metre, a load or the rebar\'s; an own Mass before it', () => {
  const d = { volume_m3: 2, materials: ['Beton C30/37'], params: { 'Qto_BeamBaseQuantities.GrossWeight': '5100 kg', 'Qto_BeamBaseQuantities.NetWeight': '4.9 t' } };
  assert.deepEqual(massOf(d), { kg: 4900, given: 'Qto_BeamBaseQuantities.NetWeight' });
  assert.equal(massOf({ typeParams: { Weight: '48 kg' }, typeParamNumbers: { Weight: 48 } }).kg, 48);
  assert.equal(massOf({ ...d, own: { Mass: '5 t' }, ownNumbers: {} }).kg, 5000);
  assert.equal(massOf({ params: { Weight: '25 kg/m', 'Rebar weight': '500 kg', Load: '10 kg' } }), null);
  assert.deepEqual(massOf({ volume_m3: 2, materials: ['Beton'], params: { Weight: '25 kg/m' }, own: { 'Rebar weight': '500 kg' } }), { kg: 5000, density: 2500 });
});

test('a mass and an area a file gives as text only, thousands set apart with a thin space: the number they are; as a field in a rule too', () => {
  const T = '\u2009', kg = (text) => massOf({ params: { Weight: text } })?.kg, m2 = (text) => areaOf({ params: { NetArea: text } });
  assert.deepEqual([`1${T}234 kg`, `1${T}234${T}567 kg`, `1${T}234,5 kg`, `1${T}234 t`].map(kg), [1234, 1234567, 1234.5, 1234000]);
  assert.deepEqual([`1${T}234 m²`, `1${T}234${T}567 m²`, `1${T}234.5 m2`].map(m2), [1234, 1234567, 1234.5]);
  assert.equal(massOf({ typeParams: { Weight: `1${T}234 kg` } }).kg, 1234, 'a type\'s');
  const over = (field, params) => matches({ d: { params }, text: '' }, { ...emptyFilter(), rules: [{ name: field, op: 'gt', value: '1000' }] });
  assert.deepEqual([over(MASS_FIELD, { Weight: `1${T}234 kg` }), over(AREA_FIELD, { Area: `1${T}234 m²` })], [true, true]);
});

test('a mass and an area with the other spaces, the apostrophes or a comma between the thousands, and one with the exact number: as ever', () => {
  const both = (text, exact) => [massOf({ params: { Weight: `${text} kg` }, paramNumbers: exact && { Weight: exact } })?.kg ?? null, areaOf({ params: { Area: `${text} m²` }, paramNumbers: exact && { Area: exact } })];
  for (const apart of [' ', '\u00a0', '\u202f', "'", '’']) assert.deepEqual([both(`1${apart}234`), both(`1${apart}234${apart}567`)], [[1234, 1234], [1234567, 1234567]], `“${apart}”`);
  assert.deepEqual([both('1\u2009234', 1233.7), both('1,234', 1234), both('1,234')], [[1233.7, 1233.7], [1234, 1234], [1.234, 1.234]]);
  assert.deepEqual(both('-1\u2009234'), [null, null], 'none below zero');
});

test('densities guessed from names, in English and Serbian; none for a name that says nothing', () => {
  const guess = {
    2500: ['Beton C25/30', 'Concrete - RC Floor SLab C35/45 (MB40)', 'Concrete, Precast Panels - Curb', 'C30/37', 'Reinforced concrete', 'Staklo'],
    7850: ['Čelik S355', 'Steel', 'Metal Deck', 'Armatura B500B', 'S 235'],
    2400: ['Asphalt, Bitumen', 'Asfalt AB11'], 1100: ['Damp-proofing', 'Hidroizolacija', 'Waterproofing membrane'], 40: ['XPS 10 cm', 'Termoizolacija', 'Fiberglass insulation'],
    1800: ['Concrete Masonry Units', 'Opeka', 'Šljunak'], 500: ['Drvo', 'Timber GL24h'], 700: ['Drvo – hrast'], 900: ['Gipsana ploča', 'Plasterboard'], 2700: ['Aluminium'],
  };
  for (const [v, names] of Object.entries(guess)) for (const n of names) assert.equal(guessDensity(n), Number(v), n);
  for (const n of ['<Unnamed>', 'Default', 'IFC colour #d2ffff', 'HI', NO_MATERIAL, '', 'Tampon boje']) assert.equal(guessDensity(n), null, n);
});

test('a mass: the volume by the density of its material; several only when each one\'s share is known, or they weigh the same', () => {
  assert.deepEqual(massOf({ volume_m3: 3, materials: ['Beton C30/37'] }), { kg: 7500, density: 2500 });
  assert.equal(massOf({ volume_m3: 3, materials: ['<Unnamed>'] }), null);
  assert.equal(massOf({ volume_m3: 3 }), null, 'no material, until (no material) has a density');
  setDensity(NO_MATERIAL, 2400);
  assert.equal(massOf({ volume_m3: 3 }).kg, 7200);
  assert.equal(massOf({ materials: ['Beton'] }), null, 'no volume');
  const two = { volume_m3: 2, materials: ['Beton', 'Čelik'] };
  assert.equal(massOf(two), null);
  assert.equal(massOf({ ...two, mix: { Beton: 0.75, 'Čelik': 0.25 } }).kg, 2 * (0.75 * 2500 + 0.25 * 7850));
  assert.equal(massOf({ ...two, mix: { Beton: 1 } }), null, 'one of them is not drawn');
  assert.equal(massOf({ ...two, materials: ['Beton', 'Concrete'] }).kg, 5000);
});

test('a Revit export says how much there is of each material: the layers inside count, not the faces drawn; a Part has its share', () => {
  const slab = { id: 9, volume_m3: 30, materials: ['Završni sloj – keramika'], materialVolumes: { 'Beton C25/30': 28, 'Završni sloj – keramika': 2 } };
  assert.deepEqual(materialsOf(slab), ['Beton C25/30', 'Završni sloj – keramika']);
  const { kg, density } = massOf(slab);
  assert.ok(Math.abs(kg - (28 * 2500 + 2 * 2000)) < 1e-6 && Math.abs(density - 74000 / 30) < 1e-9, `${kg} kg, ${density}`);
  // the volumes say the share: the Element's own volume is what is weighed (some of it may be hidden in the view)
  assert.ok(Math.abs(massOf({ ...slab, volume_m3: 15 }).kg - kg / 2) < 1e-6);
  assert.deepEqual(mixGiven({ materialVolumes: { A: 3, B: 1 } }), { A: 0.75, B: 0.25 });
  assert.deepEqual([mixGiven({}), mixGiven({ materialVolumes: {} }), materialsOf({ materials: ['A'], materialVolumes: {} })], [null, null, ['A']]);
  // a wall drawn in paint alone, of concrete inside; a layer nobody knows
  assert.equal(massOf({ volume_m3: 2, materials: ['Boja'], materialVolumes: { Beton: 2 } }).kg, 5000);
  assert.equal(massOf({ volume_m3: 2, materials: ['Beton'], materialVolumes: { Beton: 1.9, HI: 0.1 } }), null);
  const part = partData(slab, { zone: 'Zone 1', share: 0.25 });
  assert.deepEqual(part.materialVolumes, { 'Beton C25/30': 7, 'Završni sloj – keramika': 0.5 });
  assert.ok(Math.abs(massOf(part).kg - kg / 4) < 1e-6);
  assert.equal('materialVolumes' in partData({ volume_m3: 1, params: {} }, { zone: '', share: 0.5 }), false);
});

test('a density set, back to the guess, kept in the browser; a page\'s own wins until one is set here; Save file writes them once one is set', () => {
  const s = store();
  assert.equal(saveDensities(['Beton']), null, 'nothing set: the guesses are in the page');
  assert.ok(setDensity('Beton', 2450) && isSet('beton'));
  assert.equal(densityOf('BETON'), 2450);
  assert.ok(!setDensity('Beton', 2450), 'the same again');
  for (const bad of [-1, NaN, 1e9]) assert.ok(!setDensity('Beton', bad));
  keepDensities(s);
  loadDensities({ version: 1, values: { Beton: 2300, HI: 1700, Bad: 'x' } }, s);
  assert.deepEqual([densityOf('Beton'), densityOf('HI'), densityOf('Bad')], [2300, 1700, null]);
  assert.deepEqual(saveDensities(['Beton', 'Čelik', '<Unnamed>']), { version: 1, values: { Beton: 2300, 'Čelik': 7850 } });
  assert.ok(setDensity('HI', 1650));
  assert.equal(densityOf('HI'), 1650, 'one set here wins over the page\'s');
  assert.ok(setDensity('HI', null));
  assert.equal(densityOf('HI'), null, 'and empty is the guess, not the page\'s again');
  keepDensities(s);
  loadDensities(null, s);
  assert.deepEqual([densityOf('Beton'), densityOf('HI')], [2450, null], 'a page\'s are not kept for others');
  assert.ok(setDensity('Beton', null));
  assert.deepEqual([densityOf('Beton'), isSet('Beton')], [2500, false]);
  assert.equal(setDensity('Voda', 0) && massOf({ volume_m3: 1, materials: ['Voda'] }).kg, 0);
  loadDensities({ values: 'damaged' }, { getItem: () => '{oops' });
  assert.equal(densityOf('Beton'), 2500);
  assert.deepEqual(['2500', '2.500', '2 450 kg/m3', '2450,5', '7850 kg/m³', '-3', 'heavy', ''].map(readDensity), [2500, 2.5, 2450, 2450.5, 7850, null, null, null]);
});

test('the densities switched off: only a mass the file gives, or an own one, counts; what was typed is there again when they are on', () => {
  const given = { volume_m3: 2, materials: ['Beton'], params: { Weight: '4 t' } }, own = { volume_m3: 1, materials: ['Beton'], own: { Mass: '3 t' } };
  const worked = { volume_m3: 1, materials: ['Beton'] }, unknown = { volume_m3: 1, materials: ['Material A'] }, noVolume = { materials: ['Material B'] };
  const all = [given, own, worked, unknown, noVolume], kg = () => all.map((d) => massOf(d)?.kg ?? null);
  setDensity('Beton', 2400);
  assert.deepEqual([densitiesOn(), kg(), massGap(all)], [true, [4000, 3000, 2400, null, null], { off: 0, materials: ['Material A'] }]);
  assert.equal(setDensitiesOn(false), true);
  assert.equal(setDensitiesOn(false), false, 'off already');
  assert.deepEqual([kg(), massGap(all)], [[4000, 3000, null, null, null], { off: 2, materials: [] }]);
  assert.deepEqual([densityOf('Beton'), fieldValue(worked, MASS_FIELD)], [2400, undefined]);
  assert.deepEqual([...zoneTotals([given, worked].map((d) => ({ zone: 'z', d }))).get('z').sums].filter(([k]) => k in TOTALS).map(([k, t]) => [k, t.si, t.n]), [['Volume', 3, 2], ['Mass', 4000, 1]]);
  setDensitiesOn(true);
  assert.deepEqual(kg(), [4000, 3000, 2400, null, null]);
});

test('the materials a mass is not complete for: each once, those of one shape too; none when each has a density, a density of 0 too', () => {
  const ds = [['Material A'], ['Material A', 'Beton'], ['Material C'], []].map((materials) => ({ volume_m3: 1, materials }));
  assert.deepEqual(massGap(ds).materials, [NO_MATERIAL, 'Material A', 'Material C']);
  assert.equal(massWarning(massGap(ds)), 'Mass is not complete: 3 materials have no density');
  setDensity('Material A', 1000);
  setDensity(NO_MATERIAL, 0);
  assert.equal(massWarning(massGap(ds)), 'Mass is not complete: 1 material has no density');
  setDensity('Material C', 1200);
  assert.equal(massWarning(massGap(ds)), '');
});

test('the switch is kept in the browser and by Save file; a saved page\'s wins, one saved before there was a switch has it on; a page never saved goes by the browser', () => {
  const s = store();
  loadDensities(null, s);
  assert.equal(densitiesOn(), true, 'to begin with');
  assert.equal(saveDensities(['Beton']), null, 'nothing set, and on: nothing to write');
  setDensitiesOn(false);
  keepSwitch(s);
  loadDensities(null, s, false);
  assert.equal(densitiesOn(), false, 'the browser\'s');
  loadDensities(null, store(), false);   // another tab, opened before: a density typed there does not turn it on again
  keepDensities(s);
  loadDensities(null, s, false);
  assert.equal(densitiesOn(), false, 'only the switch writes the switch');
  assert.deepEqual([offWord(3, 3), offWord(3, 1), offWord(3, 0)], [': densities are off', ', 1 as densities are off', '']);
  assert.deepEqual(saveDensities(['Beton']), { version: 1, values: {}, on: false });
  setDensity('Beton', 2400);
  const saved = saveDensities(['Beton', 'Material A']);
  assert.deepEqual(saved, { version: 1, values: { Beton: 2400 }, on: false });
  loadDensities(saved, store());
  assert.deepEqual([densitiesOn(), densityOf('Beton')], [false, 2400], 'opened by someone else');
  loadDensities(null, s, true);
  assert.equal(densitiesOn(), true, 'saved before, no density typed');
  loadDensities({ version: 1, values: { Beton: 2300 } }, s, true);
  assert.deepEqual([densitiesOn(), densityOf('Beton')], [true, 2300], 'saved before');
  setDensitiesOn(false);
  assert.equal(densitiesOn(), false, 'and it can be switched there');
});

test('Area, Surface and Mass are fields: the filter asks for them, Quantities add them up and say how many have none', () => {
  const ds = [
    { id: 1, category: 'Floors', volume_m3: 2, surface_m2: 24.123, materials: ['Beton'], params: { 'BaseQuantities.NetArea': '10 m²' }, paramNumbers: { 'BaseQuantities.NetArea': 10 } },
    { id: 2, category: 'Beams', volume_m3: 1, surface_m2: 10.0004, materials: ['Čelik'], params: {} },
    { id: 3, category: 'Beams', volume_m3: 1, materials: ['?'], params: {} },
  ];
  assert.deepEqual(ds.map((d) => fieldValue(d, MASS_FIELD)), [5000, 7850, undefined]);
  const heavy = { ...emptyFilter(), rules: [{ name: MASS_FIELD, op: 'gt', value: '6000' }] };
  assert.deepEqual(ds.map((d) => matches({ d, text: '' }, heavy)), [false, true, false]);
  const t = buildQto(ds, { groupBy: [], columns: [AREA_FIELD, SURFACE_FIELD, MASS_FIELD].map((name) => ({ name, agg: 'sum' })), count: false });
  assert.deepEqual(t.head.map((h) => [h.label, h.places, h.without]), [['Area (m²)', 2, 2], ['Surface (m²)', 2, 1], ['Mass (kg)', 1, 1]]);
  assert.deepEqual(t.rows.at(-1).cells, [10, 34.1234, 12850]);
  const tonnes = buildQto(ds, { groupBy: [], columns: [{ name: MASS_FIELD, agg: 'sum' }], count: false }, { convert: (u) => (u === 'kg' ? { scale: 0.001, unit: 't', places: 3 } : null) });
  assert.deepEqual([tonnes.head[0].label, tonnes.rows.at(-1).cells], ['Mass (t)', [12.85]]);
});

test('a Zone\'s totals in full: its volume, area, surface and mass, of how many; own numbers that add up; a parameter of their name not twice', () => {
  const items = [
    { zone: 'z1', d: { volume_m3: 2, surface_m2: 24, materials: ['Beton'], params: { Area: '10 m²', Mass: '1 t' }, paramNumbers: { Area: 10, Mass: 1 }, own: { Rebar: '200 kg', Price: '80 €', Kerb: '4 m', Cover: '0.05 m' }, ownNumbers: { Rebar: 200.4 } } },
    { zone: 'z1', d: { volume_m3: 1, surface_m2: 10, materials: ['Čelik'], params: {}, own: { Rebar: '0.1 t' } } },
    { zone: 'z1', d: { params: {} } },
  ];
  const { n, sums } = zoneTotals(items).get('z1');
  assert.equal(n, 3);
  assert.deepEqual(Object.fromEntries([...sums].map(([k, t]) => [k, [t.kind, t.si, t.n, !!t.own]])), {
    Volume: ['volume', 3, 2, false], Area: ['area', 10, 1, false], Surface: ['area', 34, 2, false], Mass: ['weight', 8850, 2, false], Rebar: ['weight', 300.4, 2, true], Kerb: ['length', 4, 1, true],
  });
  assert.deepEqual(Object.keys(TOTALS), ['Volume', 'Area', 'Surface', 'Mass']);
});

test('a number set on a Zone is shared by volume; what has no volume takes none, unless nothing has one', () => {
  assert.deepEqual(zoneShares([{ volume_m3: 3 }, { volume_m3: 1 }, {}]), [0.75, 0.25, 0]);
  assert.deepEqual(zoneShares([{}, { volume_m3: 0 }]), [0.5, 0.5]);
  assert.deepEqual(zoneShares([]), []);
});
