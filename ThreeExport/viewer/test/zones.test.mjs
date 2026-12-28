// Zones (src/zones.js): the four kinds as planes in Scene coordinates, which Zones each Element
// needs, the list kept with one Undo per change and saved, and what a Part carries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Zones, zoneCells, zoneWalls, boxAgainst, zonesFor, splitAlong, partData, ownShare, ownShares, partKey, solidMeets } from '../src/zones.js';
import { solidOf, divide, volume, SHAVE } from '../src/split.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const inside = (cells, p) => cells.some((cell) => cell.every(({ n, d }) => n[0] * p[0] + n[1] * p[1] + n[2] * p[2] <= d + 1e-12));
const box = (min, max) => ({ min, max });

test('the kinds as planes: a turned box (as the Box cut turns), a band between heights, a segment along a line', () => {
  const b = zoneCells({ kind: 'box', min: [0, 0, 0], max: [4, 2, 1], angle: Math.PI / 2 });
  // turned a quarter anticlockwise seen from above (about +Y, as three.js turns): local +x goes to -z
  assert.ok(inside(b, [0.5, 1, -3.5]));
  assert.ok(!inside(b, [3.5, 1, 0.5]));
  assert.ok(!inside(b, [0.5, 2.5, -3.5]));
  const h = zoneCells({ kind: 'heights', from: 10, to: 12.5 });
  assert.ok(inside(h, [1e6, 11, -1e6]) && !inside(h, [0, 12.6, 0]) && !inside(h, [0, 9.9, 0]));
  const s = zoneCells({ kind: 'segment', origin: [100, 50], dir: [0.6, 0.8], from: 10, to: 20 });
  assert.ok(inside(s, [100 + 0.6 * 15, -40, 50 + 0.8 * 15]));
  assert.ok(!inside(s, [100 + 0.6 * 25, 0, 50 + 0.8 * 25]));
  // open ends: the first and the last of a split reach as far as anything goes
  assert.ok(inside(zoneCells({ kind: 'segment', origin: [0, 0], dir: [1, 0], from: null, to: 5 }), [-1e5, 0, 7]));
  assert.ok(inside(zoneCells({ kind: 'segment', origin: [0, 0], dir: [1, 0], from: 5, to: null }), [1e5, 0, 7]));
});

test('split along a line: every N m between the two points, or at distances; the ends open, the line level', () => {
  const zs = splitAlong([0, 3, 0], [25, 9, 0], { every: 10 });
  assert.deepEqual(zs.map((z) => [z.from, z.to]), [[null, 10], [10, 20], [20, null]]);
  assert.deepEqual(zs[0].dir, [1, 0]);
  assert.deepEqual(splitAlong([0, 0, 0], [0, 0, -30], { at: [12.5, 5, 40, 5] }).map((z) => [z.from, z.to]), [[null, 5], [5, 12.5], [12.5, 40], [40, null]]);
  assert.deepEqual(splitAlong([0, 0, 0], [0, 0, -30], { at: [12.5] })[0].dir, [0, -1]);
  assert.throws(() => splitAlong([1, 0, 1], [1, 5, 1], { every: 2 }), /apart in plan/);
  assert.throws(() => splitAlong([0, 0, 0], [10, 0, 0], { every: 0 }), /every/);
});

test('which Zones an Element needs: out, wholly in, or crossing; the first wins; a Zone of its own Elements', () => {
  const zones = [
    { id: 'z1', cells: zoneCells({ kind: 'heights', from: 0, to: 3 }), only: null },
    { id: 'z2', cells: zoneCells({ kind: 'heights', from: 2, to: 6 }), only: null },
    { id: 'z3', cells: zoneCells({ kind: 'heights', from: 6, to: 9 }), only: new Set(['m1/b']) },
  ];
  assert.equal(boxAgainst(zones[0].cells, box([0, 0.5, 0], [1, 2, 1])), 'in');
  assert.equal(boxAgainst(zones[0].cells, box([0, 3, 0], [1, 4, 1])), 'out', 'touching is not crossing');
  assert.equal(boxAgainst(zones[0].cells, box([0, 2, 0], [1, 4, 1])), 'cross');
  assert.deepEqual(zonesFor(zones, box([0, 0.5, 0], [1, 2.5, 1]), 'm1/a'), { whole: 'z1' }, 'the overlap goes to the first');
  assert.deepEqual(zonesFor(zones, box([0, 4, 0], [1, 5, 1]), 'm1/a'), { whole: 'z2' });
  assert.deepEqual(zonesFor(zones, box([0, 1, 0], [1, 8, 1]), 'm1/a'), { zones: ['z1', 'z2'] }, 'z3 is not for m1/a');
  assert.deepEqual(zonesFor(zones, box([0, 1, 0], [1, 8, 1]), 'm1/b'), { zones: ['z1', 'z2', 'z3'] });
  assert.deepEqual(zonesFor(zones, box([0, 2.5, 0], [1, 5, 1]), 'm1/a'), { zones: ['z1', 'z2'] }, 'wholly in z2 after z1 took its share');
  assert.deepEqual(zonesFor(zones, box([0, 20, 0], [1, 21, 1]), 'm1/a'), { whole: null });
});

test('the list: added with names, renamed, moved, its Elements chosen, removed; each one Undo; saved and read', () => {
  const zones = new Zones();
  const a = zones.add([{ kind: 'heights', from: 0, to: 3 }]);
  assert.equal(a.step.text, 'Added Zone 1');
  const b = zones.add(splitAlong([0, 0, 0], [30, 0, 0], { every: 10 }));
  assert.equal(b.step.text, 'Added Zones 2 to 4');
  assert.deepEqual(zones.list.map((z) => [z.id, z.name]), [['z1', 'Zone 1'], ['z2', 'Zone 2'], ['z3', 'Zone 3'], ['z4', 'Zone 4']]);
  assert.equal(zones.rename('z2', ' zone 3 ').error, 'Another Zone is called that');
  assert.equal(zones.rename('z2', '').error, 'Give it a name');
  const r = zones.rename('z2', 'Pour 1');
  assert.equal(r.step.text, 'Renamed Zone 2 to Pour 1');
  const m = zones.move('z4', -3);
  assert.deepEqual(zones.list.map((z) => z.id), ['z4', 'z1', 'z2', 'z3']);
  assert.equal(m.step.text, 'Moved Zone 4 up');
  const o = zones.setOnly('z1', ['m1/a', 'm1/b']);
  assert.equal(o.step.text, 'Zone 1 divides only its 2 elements');
  const x = zones.remove('z3');
  assert.equal(x.step.text, 'Removed Zone 3');
  assert.equal(zones.nextName(), 'Zone 5', 'numbers are not used twice');
  const saved = JSON.parse(JSON.stringify(zones.save()));
  assert.deepEqual(new Zones(saved).save(), saved);
  assert.equal(saved.show, 'parts');
  for (const step of [x, o, m, r, b, a].map((y) => y.step)) zones.undo(step);
  assert.deepEqual(zones.list, []);
  // what a page saves with odd or damaged zones: skipped, not thrown
  const read = new Zones({ version: 1, show: 'both', zones: [{ id: 'z9', name: 'A', kind: 'heights', from: 1, to: 2 }, { id: 'zz', kind: 'nonsense' }, { name: 'B', kind: 'box', min: [0, 0, 0], max: [1, 1, 1] }] });
  assert.deepEqual(read.list.map((z) => [z.id, z.name]), [['z9', 'A'], ['z10', 'B']]);
  assert.equal(read.show, 'both');
});

test('a sketch\'s piece as a Zone: an endless prism square to its face, kept as drawn, saved and read; damaged ones skipped', () => {
  // a wall face on x = 5, seen from +x: u runs along -z, v up
  const plane = { origin: [5, 0, 0], u: [0, 0, -1], v: [0, 1, 0] };
  const piece = { kind: 'sketch', plane, outline: [[0, 0], [2, 0], [2, 3], [0, 3]], holes: [[[0.5, 1], [0.5, 2], [1.5, 2], [1.5, 1]]], area: 5, sketch: 'Sketch 1' };
  const cells = zoneCells(piece);
  assert.ok(inside(cells, [-1e4, 0.5, -1]), 'endless through the wall');
  assert.ok(inside(cells, [5, 2.5, -1.9]));
  assert.ok(!inside(cells, [5, 1.5, -1]), 'not in the shape drawn inside it');
  assert.ok(!inside(cells, [5, 0.5, 1]) && !inside(cells, [5, 3.5, -1]));
  // it cuts by its edges: a wall for each, the hole's too; the other kinds have none
  const walls = zoneWalls(piece);
  assert.equal(walls.length, 8);
  assert.deepEqual(walls[0].n.map((x) => Math.round(x * 1e9) / 1e9 + 0), [0, -1, 0], 'its bottom edge, facing down');
  assert.ok(walls.every((w) => !w.edge), 'kept without its lines: every edge cuts, as before');
  // kept with its drawing's lines: the edges on none of them are the face's own, and do not cut
  const drawn = zoneWalls({ ...piece, lines: [{ points: [[2, -1], [2, 4]] }, { points: [[0.5, 1], [0.5, 2], [1.5, 2], [1.5, 1]], closed: true }], on: 'm1/1' });
  assert.deepEqual(drawn.map((w) => !!w.edge), [true, false, true, true, false, false, false, false]);
  assert.equal(zoneWalls({ kind: 'heights', from: 0, to: 1 }), null);
  const zones = new Zones();
  assert.equal(zones.nextSketch(), 'Sketch 1');
  const a = zones.add([piece, { ...piece, outline: [[0.5, 1], [1.5, 1], [1.5, 2], [0.5, 2]], holes: [], area: 1 }]);
  assert.equal(a.step.text, 'Added Zones 1 to 2 from Sketch 1');
  assert.equal(zones.nextSketch(), 'Sketch 2');
  assert.deepEqual(zones.list[0].holes, piece.holes);
  const saved = JSON.parse(JSON.stringify(zones.save()));
  assert.deepEqual(new Zones(saved).save(), saved);
  const bad = [
    { ...piece, plane: { ...plane, u: [0, 0, -2] } },     // not unit
    { ...piece, plane: { ...plane, v: [0, 0.6, -0.8] } }, // not square to u
    { ...piece, outline: [[0, 0], [1, 0]] },
    { ...piece, outline: [[0, 0], [1, 0], [1, 'x']] },
  ];
  assert.equal(new Zones({ zones: bad }).list.length, 0);
  const odd = new Zones({ zones: [{ ...piece, holes: [[[0, 0]], 'x'], area: null, sketch: '' }] }).list[0];
  assert.deepEqual(odd.holes, []);
  assert.equal(odd.area, 6);
  assert.equal(odd.sketch, 'Sketch');
});

test('what a Part carries: its Zone, its share of the volume, the numbers that add up shared, the rest as they are', () => {
  const d = {
    id: 7, category: 'Floors', type: 'Deck 30', volume_m3: 12,
    params: { Area: '40 m²', Volume: '12.000 m³', Thickness: '300 mm', 'Cut Length': '10,00 m', Elevation: '24.30 m', Mass: '30 t', Comments: 'x' },
    paramNumbers: { Area: 40, Volume: 12, Thickness: 300, 'Cut Length': 10, Elevation: 24.3, Mass: 30 },
  };
  const p = partData(d, { zone: 'Pour 1', share: 0.25 });
  assert.equal(p.zone, 'Pour 1');
  near(p.volume_m3, 3);
  assert.equal(p.volumeSource, 'shared');
  assert.deepEqual(p.paramNumbers, { Area: 10, Volume: 3, Thickness: 300, 'Cut Length': 2.5, Elevation: 24.3, Mass: 7.5 });
  assert.deepEqual(p.params, { Area: '10 m²', Volume: '3.000 m³', Thickness: '300 mm', 'Cut Length': '2,50 m', Elevation: '24.30 m', Mass: '7.5 t', Comments: 'x' });
  assert.deepEqual(p.shared, ['Area', 'Volume', 'Cut Length', 'Mass']);
  assert.equal(d.paramNumbers.Area, 40, 'the Element keeps its own');
  // a list of single Parts names each by its Element and Zone
  assert.equal(p.item, '7 · Pour 1');
  assert.equal(partData(d, { zone: '', share: 0.75 }).item, '7 · (no zone)');
  // an element without a volume of its own: the Part's own volume; open shapes share by area
  assert.equal(partData({ params: {}, paramNumbers: {} }, { zone: '', share: 0.4, volume: 2.5 }).volume_m3, 2.5);
  assert.equal(partData({ volume_m3: 5 }, { zone: 'A', share: 0.5, by: 'area' }).volumeSource, 'shared by area');
  // an element whose volume could not be told for certain: nor can its Parts', though their shapes close
  assert.deepEqual([partData({ noVolume: 'why' }, { zone: 'A', share: 0.5, volume: 2.5 })].map((p) => [p.volume_m3, p.noVolume]), [[null, 'why']]);
  // a number of the type, one in feet or pounds, one a file has as text only: shared too, so the Parts add up to the Element
  const far = { params: { Volume: '70.63 CF', Load: '10 kip', Area: '12 m²', Width: '300 mm', Mark: '12' }, paramNumbers: { Volume: 70.63, Load: 10 }, typeParams: { Weight: '4800 kg', Height: '3 m' }, typeParamNumbers: { Weight: 4800, Height: 3 } };
  const [a, b] = [0.25, 0.75].map((share) => partData(far, { zone: 'A', share }));
  for (const [k, v] of [['Volume', 70.63], ['Load', 10], ['Area', 12]]) assert.ok(Math.abs(a.paramNumbers[k] + b.paramNumbers[k] - v) < 1e-9, k);
  assert.deepEqual([a.typeParamNumbers, a.typeParams, b.typeParamNumbers.Weight], [{ Weight: 1200, Height: 3 }, { Weight: '1200 kg', Height: '3 m' }, 3600]);
  assert.deepEqual([a.params.Area, a.params.Width, a.params.Mark, 'Width' in a.paramNumbers], ['3 m²', '300 mm', '12', false]);
  assert.deepEqual([far.typeParamNumbers.Weight, far.params.Area], [4800, '12 m²'], 'the Element keeps its own');
  // which of them are shared, its own and its type's apart: one name can be a number of the type and a text of the element
  assert.deepEqual([a.shared, a.sharedOfType], [['Volume', 'Load', 'Area'], ['Weight']]);
  const both = partData({ params: { Weight: 'see type', Load: '8 kg' }, paramNumbers: { Load: 8 }, typeParams: { Weight: '100 kg', Load: 'see element' }, typeParamNumbers: { Weight: 100 } }, { zone: 'A', share: 0.25 });
  assert.deepEqual([both.shared, both.sharedOfType, both.params.Weight, both.typeParams.Weight], [['Load'], ['Weight'], 'see type', '25 kg']);
  assert.deepEqual(partData({ volume_m3: 5 }, { zone: 'A', share: 0.5 }).sharedOfType, [], 'no type');
  // an own number of the Element: its share of one that adds up, in its own decimals or as many as it takes; a price, a
  // percentage, a number alone, pieces and a size are whole on every Part
  const own = (name, v, unit, share = 0.4) => ownShare(name, `${v}${unit ? ` ${unit}` : ''}`, v, share)?.text ?? null;
  assert.deepEqual([['Rebar', 500, 'kg'], ['Steel', 1.5, 't'], ['Concrete', 10, 'm³'], ['Paint', 5, 'm2'], ['Kerb', 12.5, 'm'], ['Rebar', 100, 'kg', 1 / 3]].map((x) => own(...x)),
    ['200 kg', '0.6 t', '4 m³', '2 m2', '5.0 m', '33.3 kg']);
  assert.deepEqual([['Price', 80, '€'], ['Done', 50, '%'], ['Pour', 3, ''], ['Anchors', 4, 'pcs'], ['Density', 2400, 'kg/m³'], ['Cover', 0.05, 'm'], ['Visina', 3, 'm'], ['Cover', 50, 'mm']].map((x) => own(...x)), Array(8).fill(null));
  assert.equal(own('Weld length', 900, 'mm'), '360 mm');
  assert.equal(own('Covered length', 9, 'm', 0.5), '4.5 m');
  near(ownShare('Rebar', '100 kg', 100, 1 / 3).value, 100 / 3);
  assert.equal(ownShare('Status', 'Done', 'Done', 0.4), null);
  assert.equal(partKey('m1/abc#2', 'z3'), 'm1/abc#2~z3');
  assert.equal(partKey('m1/abc', null), 'm1/abc~');
});

test('together with the cut: a deck crossing two pours is divided as zonesFor says, and the Parts add up', () => {
  const positions = new Float32Array([0, 0, 0, 30, 0, 0, 30, 1, 0, 0, 1, 0, 0, 0, -10, 30, 0, -10, 30, 1, -10, 0, 1, -10]);
  const index = new Uint32Array([0, 1, 2, 0, 2, 3, 5, 4, 7, 5, 7, 6, 4, 0, 3, 4, 3, 7, 1, 5, 6, 1, 6, 2, 3, 2, 6, 3, 6, 7, 4, 5, 1, 4, 1, 0]);
  const s = solidOf([{ positions, index }]);
  near(volume(s), 300);
  const list = splitAlong([0, 0, 0], [30, 0, 0], { at: [12] }).map((z, i) => ({ id: `z${i + 1}`, cells: zoneCells(z), only: null }));
  const need = zonesFor(list, box([0, 0, -10], [30, 1, 0]), 'm1/deck');
  assert.deepEqual(need, { zones: ['z1', 'z2'] });
  const r = divide(s, need.zones.map((id) => list.find((z) => z.id === id)));
  assert.deepEqual(r.parts.map((p) => [p.zone, Math.round(p.volume)]), [[0, 120], [1, 180]]);
});

test('a Zone\'s side less than 1 mm into an Element, or past it, does not cut it: a side put onto a face (micrometres off it) leaves no paper-thin Part', () => {
  assert.equal(SHAVE, 0.001);
  // a deck 30 × 1 × 10 m
  const positions = new Float32Array([0, 0, 0, 30, 0, 0, 30, 1, 0, 0, 1, 0, 0, 0, -10, 30, 0, -10, 30, 1, -10, 0, 1, -10]);
  const index = new Uint32Array([0, 1, 2, 0, 2, 3, 5, 4, 7, 5, 7, 6, 4, 0, 3, 4, 3, 7, 1, 5, 6, 1, 6, 2, 3, 2, 6, 3, 6, 7, 4, 5, 1, 4, 1, 0]);
  const s = solidOf([{ positions, index }]);
  const deck = box([0, 0, -10], [30, 1, 0]);
  const boxZone = (min, max) => ({ id: 'z1', cells: zoneCells({ kind: 'box', min, max, angle: 0 }), only: null });
  // a zone against the deck's end, its side 3 µm into it: the deck is not in it, and not cut
  assert.deepEqual(zonesFor([boxZone([30 - 3e-6, -1, -12], [40, 2, 2])], deck, 'm1/deck'), { whole: null });
  // around it, its side 3 µm short of the deck's end: the deck wholly in it
  assert.deepEqual(zonesFor([boxZone([-1, -1, -12], [30 - 3e-6, 2, 2])], deck, 'm1/deck'), { whole: 'z1' });
  // 2 mm into it: cut, as before
  assert.deepEqual(zonesFor([boxZone([30 - 0.002, -1, -12], [40, 2, 2])], deck, 'm1/deck'), { zones: ['z1'] });
  // cut by the planes themselves (as a turned zone's box crosses the deck's box): whole on its side
  const half = (n, d) => ({ id: 'z1', cells: [[{ n, d }]] });   // inside: n·p <= d
  // on its big faces, where such a sliver is more than a millionth of it (a pier's top under a deck's zone, a wall's side)
  assert.deepEqual(divide(s, [half([0, 1, 0], 3e-6)]), { whole: -1 }, '3 µm of its bottom in the zone: none of it');
  assert.deepEqual(divide(s, [half([0, 1, 0], 1 - 3e-6)]), { whole: 0 }, '3 µm of its top out of the zone: all of it in');
  assert.deepEqual(divide(s, [half([-1, 0, 0], -(30 - 3e-6))]), { whole: -1 }, '3 µm of its end');
  const r = divide(s, [half([-1, 0, 0], -(30 - 0.002))]);
  assert.deepEqual(r.parts.map((p) => [p.zone, +p.volume.toFixed(3)]), [[0, 0.02], [-1, 299.98]], '2 mm in: a Part of 2 mm');
  // and whether it reaches into one, for asking which Elements a new Zone divides
  assert.equal(solidMeets(boxZone([30 - 3e-6, -1, -12], [40, 2, 2]).cells, s), false);
  assert.equal(solidMeets(boxZone([30 - 0.002, -1, -12], [40, 2, 2]).cells, s), true);
});

test('whether a solid reaches into a Zone: a beam through a shape\'s prism with no corner in it, one beside it or only touching it, one under a band; by its box at once', () => {
  // a beam 10 m along x, 1 × 1, from x 0; at c it starts at x 100
  const positions = new Float32Array([0, 0, 0, 10, 0, 0, 10, 1, 0, 0, 1, 0, 0, 0, -1, 10, 0, -1, 10, 1, -1, 0, 1, -1]);
  const index = new Uint32Array([0, 1, 2, 0, 2, 3, 5, 4, 7, 5, 7, 6, 4, 0, 3, 4, 3, 7, 1, 5, 6, 1, 6, 2, 3, 2, 6, 3, 6, 7, 4, 5, 1, 4, 1, 0]);
  const beam = solidOf([{ positions, index }]);
  const plan = { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 0, -1] };   // seen from above: x, north
  const shape = (x0, x1) => zoneCells({ kind: 'sketch', plane: plan, outline: [[x0, -5], [x1, -5], [x1, 5], [x0, 5]], holes: [] });
  assert.equal(solidMeets(shape(104, 106), beam, [100, 0, 0]), true, 'through the middle: none of its corners in it');
  assert.equal(solidMeets(shape(111, 115), beam, [100, 0, 0]), false, 'beside it');
  assert.equal(solidMeets(shape(110, 115), beam, [100, 0, 0]), false, 'touching its end');
  assert.equal(solidMeets(shape(109.5, 115), beam, [100, 0, 0]), true, 'over its end');
  assert.equal(solidMeets(zoneCells({ kind: 'heights', from: 2, to: 3 }), beam, [100, 0, 0]), false);
  assert.equal(solidMeets(zoneCells({ kind: 'heights', from: 0.5, to: 3 }), beam, [100, 0, 0]), true);
  // by its box: wholly in, or clear, at once (no triangles looked at)
  const none = { p: [], t: [] };
  assert.equal(solidMeets(shape(0, 200), none, [100, 0, 0], box([100, 0, -1], [110, 1, 0])), true);
  assert.equal(solidMeets(shape(150, 200), none, [100, 0, 0], box([100, 0, -1], [110, 1, 0])), false);
});

test('a sketch drawn again (Edit Sketch): a piece mostly where a Zone was keeps it, its name, place and Elements; others are added or removed; one Undo; its lines kept and saved', () => {
  const plane = { origin: [0, 3, 0], u: [1, 0, 0], v: [0, 0, -1] };   // a floor's top, x and north
  const rect = (x0, x1) => ({ kind: 'sketch', plane, outline: [[x0, 0], [x1, 0], [x1, 10], [x0, 10]], holes: [], area: 10 * (x1 - x0), sketch: 'Sketch 1',
    lines: [{ points: [[4, -1], [4, 11]], closed: false }], on: 'm1/slab' });
  const zones = new Zones();
  zones.add([{ kind: 'heights', from: 0, to: 1 }]);
  zones.add([rect(0, 4), rect(4, 10)].map((z) => ({ ...z, only: ['m1/slab'] })));
  zones.add([{ kind: 'heights', from: 5, to: 6 }]);
  assert.deepEqual(zones.list.map((z) => z.name), ['Zone 1', 'Zone 2', 'Zone 3', 'Zone 4']);
  assert.deepEqual(zones.list[1].lines, [{ points: [[4, -1], [4, 11]], closed: false }]);
  assert.equal(zones.list[1].on, 'm1/slab');
  zones.rename('z2', 'West');
  zones.setOnly('z3', ['m1/slab', 'm1/other']);
  // the line moved 1 m east, another added at 9: West and Zone 3 stay (over half of each in the
  // other), a new one after them; half of one is not mostly it (below)
  const moved = [{ points: [[5, -1], [5, 11]], closed: false }, { points: [[9, -1], [9, 11]], closed: false }];
  let r = zones.editSketch('Sketch 1', [rect(0, 5), rect(5, 9), rect(9, 10)].map((z) => ({ ...z, lines: moved })));
  assert.equal(r.step.text, 'Edited Sketch 1: West, Zone 3 kept; Zone 5 added');
  assert.deepEqual(zones.list.map((z) => `${z.id} ${z.name}`), ['z1 Zone 1', 'z2 West', 'z3 Zone 3', 'z5 Zone 5', 'z4 Zone 4']);
  assert.deepEqual(zones.get('z2').outline, [[0, 0], [5, 0], [5, 10], [0, 10]], 'the new piece');
  assert.equal(zones.get('z2').area, 50);
  assert.deepEqual(zones.get('z3').only, ['m1/slab', 'm1/other'], 'its own Elements kept');
  assert.deepEqual(zones.get('z5').only, ['m1/slab'], 'a new one: the sketch\'s');
  assert.ok(zones.list.filter((z) => z.sketch === 'Sketch 1').every((z) => z.lines.length === 2), 'every piece the new lines');
  // saved and read: the lines and the Element drawn on with them
  const saved = JSON.parse(JSON.stringify(zones.save()));
  assert.deepEqual(new Zones(saved).save(), saved);
  // Undo: as it was
  zones.undo(r.step);
  assert.deepEqual(zones.list.map((z) => `${z.id} ${z.name}`), ['z1 Zone 1', 'z2 West', 'z3 Zone 3', 'z4 Zone 4']);
  assert.deepEqual(zones.get('z2').outline, [[0, 0], [4, 0], [4, 10], [0, 10]]);
  // a piece less than half where a Zone was is a new one; the Zone is removed
  r = zones.editSketch('Sketch 1', [rect(0, 1.5), rect(1.5, 10)]);
  assert.equal(r.step.text, 'Edited Sketch 1: Zone 3 kept; Zone 6 added; West removed');
  assert.deepEqual(zones.list.map((z) => z.id), ['z1', 'z3', 'z6', 'z4'], 'the new one where the sketch is');
  zones.undo(r.step);
  // Zone 3 cut in two halves: neither is mostly it
  r = zones.editSketch('Sketch 1', [rect(0, 4), rect(4, 7), rect(7, 10)]);
  assert.equal(r.step.text, 'Edited Sketch 1: West kept; Zone 7, Zone 8 added; Zone 3 removed');
  zones.undo(r.step);
  // none kept: the new ones where the sketch's first was
  r = zones.editSketch('Sketch 1', [{ ...rect(0, 10), outline: [[0, 20], [10, 20], [10, 30], [0, 30]] }, { ...rect(0, 10), outline: [[0, 40], [10, 40], [10, 50], [0, 50]] }]);
  assert.deepEqual(zones.list.map((z) => z.id), ['z1', 'z9', 'z10', 'z4']);
  assert.equal(r.step.text, 'Edited Sketch 1: Zone 9, Zone 10 added; West, Zone 3 removed');
  // no such sketch, or nothing drawn: no step
  assert.equal(zones.editSketch('Sketch 9', [rect(0, 1)]).step, null);
  assert.equal(zones.editSketch('Sketch 1', []).step, null);
  // lines without the Element drawn on: drawn in the open (on null), kept; damaged lines: none, nor the Element
  const one = (x) => new Zones({ zones: [{ ...rect(0, 4), ...x }] }).list[0];
  assert.deepEqual([one({ on: null }).lines.length, one({ on: null }).on], [1, null]);
  assert.deepEqual([one({ on: 7 }).lines.length, one({ on: 7 }).on], [1, null]);
  const curved = (along) => one({ lines: [{ points: [[0, 0], [1, 0], [2, 1]], closed: false, along }] }).lines;
  assert.deepEqual(curved([1]), [{ points: [[0, 0], [1, 0], [2, 1]], closed: false, along: [1] }], 'the points along a spline');
  for (const wrong of [undefined, 'x', [], [7, -1, 0.5, null, '1']]) assert.deepEqual(curved(wrong), [{ points: [[0, 0], [1, 0], [2, 1]], closed: false }]);
  assert.equal(one({ lines: [{ points: [[0, 0]] }, { points: 'x' }] }).on, undefined);
  assert.equal(one({ lines: [{ points: [[0, 0]] }, { points: 'x' }] }).lines, undefined);
  assert.deepEqual(one({ lines: [{ points: [[0, 0], [1, 'y']] }, { points: [[0, 0], [1, 1]], closed: true }] }).lines, [{ points: [[0, 0], [1, 1]], closed: false }], 'a damaged line left out, two points not closed');
  // its slivers joined (Join slivers): kept with the lines, saved and read; anything but true is none; no lines, no use for it
  assert.equal(one({ joined: true }).joined, true);
  assert.equal(new Zones(JSON.parse(JSON.stringify(new Zones({ zones: [{ ...rect(0, 4), joined: true }] }).save()))).list[0].joined, true);
  assert.deepEqual([one({ joined: 'yes' }).joined, one({}).joined], [undefined, undefined]);
  assert.equal(one({ joined: true, lines: 'x' }).joined, undefined);
});

test('all removed at once, one Undo; a sketch drawn again can divide other Elements from then on', () => {
  const s = new Zones(), piece = (x) => ({ kind: 'sketch', plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1] }, outline: [[x, 0], [x + 2, 0], [x + 2, 2], [x, 2]], holes: [], lines: [{ points: [[0, 0], [1, 1]], closed: false }] });
  assert.equal(s.clear().step, null);
  s.add([{ kind: 'heights', from: 0, to: 1 }, { ...piece(0), sketch: 'Sketch 1', only: ['m1/a'] }, { ...piece(3), sketch: 'Sketch 1', only: ['m1/a', 'm1/b'] }]);
  const list = s.list.map((z) => z.id), only = () => s.list.map((z) => z.only);
  assert.deepEqual([s.editSketch('Sketch 1', [piece(0), piece(3), piece(6)]) && only()], [[null, ['m1/a'], ['m1/a', 'm1/b'], ['m1/a']]], 'left out: as they do');
  const keys = ['m1/c'], step = s.editSketch('Sketch 1', [piece(0), piece(3)], keys).step;
  assert.deepEqual(only(), [null, ['m1/c'], ['m1/c']]);
  keys.push('m1/d');
  assert.deepEqual(only()[1], ['m1/c'], 'a list of its own');
  s.editSketch('Sketch 1', [piece(0), piece(3)], null);
  assert.deepEqual(only(), [null, null, null]);
  const all = s.clear();
  assert.deepEqual([all.step.text, s.list.length], ['Removed all 3 zones', 0]);
  s.undo(all.step);
  assert.deepEqual(s.list.map((z) => z.id).slice(0, 3), list);
  assert.ok(step);
  s.remove(list[1]);
  s.remove(list[2]);
  assert.equal(s.clear().step.text, 'Removed Zone 1');
});

test('a box Zone edited (Edit box): its box and turn change, the same Zone (id, name, place, Elements); nothing changed: no step; not a box: none; one Undo', () => {
  const zones = new Zones();
  zones.add([{ kind: 'heights', from: 0, to: 1 }]);
  zones.add([{ kind: 'box', min: [0, 0, 0], max: [4, 3, 2], angle: 0, only: ['m1/wall'] }]);
  zones.add([{ kind: 'heights', from: 5, to: 6 }]);
  zones.rename('z2', 'Pour A');
  const r = zones.editBox('z2', { min: [-1, 0, 0], max: [5, 3, 2], angle: Math.PI / 6 });
  assert.equal(r.step.text, "Edited Pour A's box");
  assert.deepEqual(zones.list.map((z) => `${z.id} ${z.name}`), ['z1 Zone 1', 'z2 Pour A', 'z3 Zone 3'], 'its place in the list');
  const z = zones.get('z2');
  assert.deepEqual([z.kind, z.min, z.max, z.angle, z.only], ['box', [-1, 0, 0], [5, 3, 2], Math.PI / 6, ['m1/wall']]);
  // the cells follow: a point 4.5 m along the turned x is in it now
  const c = Math.cos(Math.PI / 6), sn = Math.sin(Math.PI / 6);
  assert.ok(inside(zoneCells(z), [4.5 * c + 1 * sn, 1, -4.5 * sn + 1 * c]));
  // saved and read as it is
  const saved = JSON.parse(JSON.stringify(zones.save()));
  assert.deepEqual(new Zones(saved).save(), saved);
  // what it divides too: every one, or others; the same ones in another order: no step
  const all = zones.editBox('z2', { min: z.min, max: z.max, angle: z.angle }, null);
  assert.deepEqual([all.step.text, zones.get('z2').only], ["Edited Pour A's box", null]);
  zones.undo(all.step);
  const two = zones.editBox('z2', { min: z.min, max: z.max, angle: z.angle }, ['m1/wall', 'm2/slab', 'm1/wall']);
  assert.deepEqual(zones.get('z2').only, ['m1/wall', 'm2/slab']);
  assert.equal(zones.editBox('z2', { min: z.min, max: z.max, angle: z.angle }, ['m2/slab', 'm1/wall']).step, null);
  // saved with only some of the Files: the Elements of the others left out, the list here as it is
  assert.deepEqual(zones.save(new Set(['m1'])).zones[1].only, ['m1/wall']);
  assert.deepEqual(zones.save(new Set(['m3'])).zones.map((x) => x.only), [null, [], null], 'none left: none, not every one');
  assert.deepEqual(zones.get('z2').only, ['m1/wall', 'm2/slab']);
  zones.undo(two.step);
  // nothing changed (within a hair), not a box, no such Zone, a damaged box: no step
  assert.equal(zones.editBox('z2', { min: [-1, 0, 1e-12], max: [5, 3, 2], angle: Math.PI / 6 }).step, null);
  assert.equal(zones.editBox('z1', { min: [0, 0, 0], max: [1, 1, 1] }).step, null);
  assert.equal(zones.editBox('z9', { min: [0, 0, 0], max: [1, 1, 1] }).step, null);
  assert.equal(zones.editBox('z2', { min: [0, 0], max: [1, 1, 1] }).step, null);
  // Undo: the box as it was, the name kept
  zones.undo(r.step);
  assert.deepEqual([zones.get('z2').min, zones.get('z2').max, zones.get('z2').angle, zones.get('z2').name], [[0, 0, 0], [4, 3, 2], 0, 'Pour A']);
});

test('zoneTotals: what each Zone holds added up, each number in SI by the unit of its text; Volume the exporter\'s; mixed kinds said', async () => {
  const { zoneTotals, VOLUME_TOTAL } = await import('../src/zones.js');
  const d = (vol, params) => ({
    volume_m3: vol,
    params: Object.fromEntries(Object.entries(params).map(([k, [text]]) => [k, text])),
    paramNumbers: Object.fromEntries(Object.entries(params).map(([k, [, n]]) => [k, n])),
  });
  const items = [
    { zone: 'z1', d: d(2, { Volume: ['2.00 m³', 2], Area: ['10.00 m²', 10], Length: ['4000 mm', 4000], Mass: ['1.5 t', 1.5], Width: ['300 mm', 300], Mark: ['A1', NaN] }) },
    { zone: 'z1', d: d(1.5, { Area: ['500000 cm²', 500000], Length: ['2 m', 2], Mass: ['500 kg', 500] }) },
    { zone: 'z2', d: d(null, { Area: ['3 m²', 3], Perimeter: ['12 m', 12], 'Run length': ['1 m²', 1] }) },
    { zone: 'z2', d: d(0.25, { 'Run length': ['2 m', 2] }) },
    { zone: null, d: d(9, { Area: ['99 m²', 99] }) },
  ];
  const t = zoneTotals(items);
  assert.deepEqual([...t.keys()], ['z1', 'z2'], 'nothing for what is in no Zone');
  const z1 = t.get('z1'), z2 = t.get('z2');
  assert.equal(z1.n, 2);
  const si = (z, k) => z.sums.get(k) && [z.sums.get(k).kind, Number(z.sums.get(k).si.toPrecision(12))];
  assert.deepEqual(si(z1, VOLUME_TOTAL), ['volume', 3.5], 'the exporter\'s volumes; the parameter Volume (the same again) not added to them');
  assert.deepEqual(si(z1, 'Area'), ['area', 60]);
  assert.deepEqual(si(z1, 'Length'), ['length', 6], 'mm and m added up in metres');
  assert.deepEqual(si(z1, 'Mass'), ['weight', 2000]);
  assert.equal(z1.sums.get('Width'), undefined, 'a width does not add up');
  assert.equal(z1.sums.get(VOLUME_TOTAL).n, 2);
  assert.equal(z1.sums.get('Mark'), undefined);
  assert.deepEqual(si(z2, VOLUME_TOTAL), ['volume', 0.25], 'only those that have a volume');
  assert.deepEqual(si(z2, 'Perimeter'), ['length', 12]);
  assert.deepEqual(z2.sums.get('Run length'), { mixed: true, n: 2 }, 'm² on one, m on another: no sum');
  // again, after an own value was typed: the file's numbers are kept from before, the own ones read each time
  items[1].d.own = { Formwork: '12 m²' };
  assert.deepEqual(si(zoneTotals(items).get('z1'), 'Formwork'), ['area', 12]);
  items[1].d.own = { Formwork: '20 m²' };
  const again = zoneTotals(items).get('z1');
  assert.deepEqual([si(again, 'Formwork'), si(again, 'Area'), si(again, 'Mass')], [['area', 20], ['area', 60], ['weight', 2000]]);
});

/** An element, or a part, by its parameters: { name: [text, its exact number] }. */
const item = (zone, params, more = {}) => ({ zone, d: { params: Object.fromEntries(Object.entries(params).map(([k, [text]]) => [k, text])), paramNumbers: Object.fromEntries(Object.entries(params).filter(([, x]) => x.length > 1).map(([k, [, n]]) => [k, n])), ...more } });

test('zoneTotals: every unit shared between Parts is added up, in its own unit, by the exact numbers, with as many decimals as the texts have', async () => {
  const { zoneTotals } = await import('../src/zones.js');
  const UNITS = ['N', 'kN', 'MN', 'dN', 'lb', 'lbs', 'lbf', 'kip', 'kips', 'ton', 'tons', 'tonf', 'ft³', 'ft3', 'in³', 'yd³', 'CF', 'CY', 'gal', 'ft²', 'in²', 'yd²', 'SF', 'SY', 'acre', 'acres', 'km²', 'ft', 'in', 'yd', 'LF'];
  for (const unit of UNITS) {
    const d = { volume_m3: 1, params: { 'Load length': `12.5 ${unit}` }, paramNumbers: { 'Load length': 12.5 } };
    const parts = [0.4, 0.6].map((share) => ({ zone: 'z1', d: partData(d, { zone: 'A', share }) }));
    assert.deepEqual(parts.map((p) => p.d.shared), [['Load length'], ['Load length']], unit);
    assert.deepEqual(zoneTotals(parts).get('z1').sums.get('Load length'), { unit, sum: 12.5, places: 1, n: 2 }, unit);
  }
  // units of Settings by any name: in SI, as the others
  for (const [text, kind, si] of [['5 cm2', 'area', 5e-4], ['5 dm3', 'volume', 5e-3], ['5 tonnes', 'weight', 5000], ['5 l', 'volume', 5e-3]]) {
    const t = zoneTotals([item('z1', { Amount: [text, 5] })]).get('z1').sums.get('Amount');
    assert.deepEqual([t.kind, Number(t.si.toPrecision(12))], [kind, si], text);
  }
  const of = (...items) => zoneTotals(items).get('z1').sums.get('Load');
  assert.deepEqual(of(item('z1', { Load: ['12.50 kN', 12.4967] }), item('z1', { Load: ['3.1 kN', 3.1] })), { unit: 'kN', sum: 15.5967, places: 2, n: 2 });
  assert.deepEqual(of(item('z1', { Load: ['86 kN', 86.37] })), { unit: 'kN', sum: 86.37, places: 2, n: 1 }, 'a text rounded to a whole number, as in Quantities');
  assert.deepEqual(of(item('z1', { Load: ['1,234 lb', 1234] }), item('z1', { Load: ['766 lb', 766] })), { unit: 'lb', sum: 2000, places: 0, n: 2 }, 'thousands are no decimals');
  // what is in no Zone: not in the sum, but in the column of Quantities by zone: its decimals, and another unit there
  const beside = (zoned, ...others) => zoneTotals([zoned], () => others.map((x) => x.d)).get('z1').sums.get('Load');
  assert.deepEqual(beside(item('z1', { Load: ['88 kN', 87.7] }), item(null, { Load: ['12.3 kN', 12.3] })), { unit: 'kN', sum: 87.7, places: 1, n: 1 });
  assert.deepEqual(beside(item('z1', { Load: ['5 kN', 5] }), item(null, { Load: ['9 kg', 9] })), { mixed: true, n: 1 });
  assert.deepEqual(beside(item('z1', { Load: ['5 kN', 5] }), item(null, { Load: ['9 kN/m', 9] })), { mixed: true, n: 1 });
  assert.equal(beside({ zone: 'z1', d: { own: { Load: '5 kN' } } }, { d: { own: { Load: '2.125 kN' } } }).places, 3);
  // thousands and signs as files write them: shared between Parts, and added up
  for (const [text, n] of [['1’234 kN', 1234], ['1\u2009234 kN', 1234], ['−2.5 kN', -2.5], ['+5 kN', 5]]) {
    const d = partData({ params: { Load: text }, paramNumbers: { Load: n } }, { zone: 'A', share: 0.5 });
    assert.deepEqual([d.shared, d.paramNumbers.Load], [['Load'], n / 2], text);
    assert.equal(of(item('z1', { Load: [text, n] }), item('z1', { Load: ['5.5 kN', 5.5] })).sum, n + 5.5, text);
  }
  // an own number
  assert.deepEqual(of({ zone: 'z1', d: { params: {}, own: { Load: '5 kN' }, ownNumbers: { Load: 5 } } }, { zone: 'z1', d: { params: {}, own: { Load: '7.5 kN' } } }), { unit: 'kN', sum: 12.5, places: 1, n: 2, own: true });
});

test('zoneTotals: one unit written two ways is one; units that can\'t be added up under one name are said, in every Zone', async () => {
  const { zoneTotals } = await import('../src/zones.js');
  const load = (...items) => { const all = zoneTotals(items); return [...all.values()].map((z) => z.sums.get('Load')); };
  assert.deepEqual(load(item('z1', { Load: ['10 lbs', 10] }), item('z1', { Load: ['5 lb', 5] })), [{ unit: 'lb', sum: 15, places: 0, n: 2 }]);
  assert.deepEqual(load(item('z1', { Load: ['1 CF', 1] }), item('z1', { Load: ['2 ft3', 2] }), item('z1', { Load: ['3 ft³', 3] })), [{ unit: 'ft³', sum: 6, places: 0, n: 3 }]);
  assert.deepEqual(load(item('z1', { Load: ['1 m3', 1] }), item('z1', { Load: ['2 m³', 2] })), [{ kind: 'volume', si: 3, n: 2 }]);
  assert.deepEqual(load(item('z1', { Load: ['10 kN', 10] }), item('z1', { Load: ['5 kg', 5] })), [{ mixed: true, n: 2 }]);
  assert.deepEqual(load(item('z1', { Load: ['10 ft³', 10] }), item('z1', { Load: ['5 m³', 5] })), [{ mixed: true, n: 2 }]);
  // a number that does not add up beside them, or one without a unit
  for (const [a, b] of [['10 kN', '3 kN/m'], ['10 kN', '4'], ['10 kN', '4 daN'], ['5 m²', '3 m'], ['5 kg', '3 %']]) assert.deepEqual(load(item('z1', { Load: [a] }), item('z1', { Load: [b] })), [{ mixed: true, n: 1 }], `${a}, ${b}`);
  assert.deepEqual(load(item('z1', { Load: ['10 kN', 10] }), item('z1', { Load: ['25 x 40'] })), [{ unit: 'kN', sum: 10, places: 0, n: 1 }], 'a text is no number in another unit');
  assert.deepEqual(load(item('z1', { Load: ['10 kN', 10] }), item('z2', { Load: ['5 kg', 5] })), [{ mixed: true, n: 1 }, { mixed: true, n: 1 }], 'as the one column of Quantities by zone');
});

test('zoneTotals: the same total as the column of Quantities: a number a File has as text only, one that is the type\'s on some', async () => {
  const { zoneTotals } = await import('../src/zones.js'), { buildQto } = await import('../src/qto.js');
  const items = [item('z1', { Load: ['12.5 kN', 12.5], Rebar: ['100 kg', 100] }), item('z1', { Load: ['3.25 kN'], Rebar: ['50 kg'] }),
    item('z1', { Mark: ['A1'] }, { typeParams: { Load: '1.5 kN', Rebar: '8 kg', 'Type load': '9 kN' }, typeParamNumbers: { Load: 1.5, Rebar: 8, 'Type load': 9 } })];
  const { sums } = zoneTotals(items).get('z1');
  assert.deepEqual([sums.get('Load'), sums.get('Rebar').si, sums.get('Type load')], [{ unit: 'kN', sum: 17.25, places: 2, n: 3 }, 158, undefined]);
  const t = buildQto(items.map(({ d }) => ({ ...d, zone: 'Zone 1' })), { groupBy: ['Zone'], columns: [{ name: 'Load' }, { name: 'Rebar' }], count: false });
  assert.deepEqual([t.rows[0].cells, t.head[1].unit, t.head[1].places], [['Zone 1', 17.25, 158], 'kN', 2]);
});

test('an own number divided for good: the shares are it again together, to the last digit; one that takes all keeps it as typed; none for what does not add up', () => {
  assert.deepEqual(ownShares('Paint', '100 kg', 100, [60, 40]), [60, 40]);
  assert.deepEqual(ownShares('Paint', '100 kg', 100, [59.99999761, 40.00000238]), [60, 40], 'm² of single precision');
  assert.deepEqual(ownShares('Paint', '100 kg', 100, [1, 2, 0]), [33.3333, 66.6667, null]);
  assert.deepEqual(ownShares('Paint', '41.2345678 kg', 41.2345678, [0, 7]), [null, 41.2345678]);
  assert.deepEqual(ownShares('Primer', '0.05 m³', 0.05, [1, 1, 1]).sort(), [0.0166666, 0.0166667, 0.0166667]);
  for (const [of, v] of [[[3, 3.5, 3.5, 0.07], 1234567.89], [[1e-5, 10], 100], [[7, 11, 13, 17], 0.123456789]]) near(ownShares('Steel', `${v} t`, v, of).reduce((n, x) => n + x, 0), v, 1e-9 * v);
  assert.deepEqual([['Price', '12 €', 12], ['Waste', '10 %', 10], ['Coats', '2', 2], ['Cover', '0.05 m', 0.05]].map((x) => ownShares(...x, [1, 1])), [null, null, null, null]);
});
