// The split along an alignment axis (src/stations.js; zones.js kind 'stations'): the axis's way
// found from its points, stations and offsets of points, the Zones' bands cut square to the axis
// (through the centre on an arc), and the cut of an Element by them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignmentAxis, horizontalSegment } from '../src/ifc/alignment.js';
import { axisPlan, pointAt, stationOf, extentOf, splitStations, bandOutline, widthLimits, stationName, stationsOf, whyNotStations, MARGIN } from '../src/stations.js';
import { Zones, zoneCells, zoneWalls, zonesFor } from '../src/zones.js';
import { solidOf, divide, volume } from '../src/split.js';
import { ringArea } from '../src/sketch.js';

const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not ${b} (±${tol})`);
const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const inside = (cells, p) => cells.some((cell) => cell.every(({ n, d }) => n[0] * p[0] + n[1] * p[1] + n[2] * p[2] <= d + 1e-9));

// The test file's axis (test/ifc-sample.mjs), from its start: a line 100 m at 30°, an arc of
// R 200 m to the left 50 m, a clothoid 40 m from R 200 m to straight; flat. Its start is 1+000.
// In the Scene (Y up) the plan is (x, z) = (east, -north), so headings turn the other way.
const deg = Math.PI / 180;
const H = (() => {
  const line = { x: 0, y: 0, dir: 30 * deg, r0: 0, r1: 0, length: 100, type: 'LINE', start: 0 };
  const [ax, ay, ad] = horizontalSegment(line).at(100);
  const arc = { x: ax, y: ay, dir: ad, r0: 200, r1: 200, length: 50, type: 'CIRCULARARC', start: 100 };
  const [cx, cy, cd] = horizontalSegment(arc).at(50);
  const spiral = { x: cx, y: cy, dir: cd, r0: 200, r1: 0, length: 40, type: 'CLOTHOID', start: 150 };
  return [line, arc, spiral];
})();
const r4 = (v) => Math.round(v * 1e4) / 1e4;   // the file keeps 0.1 mm (ifc/convert.js)
const AX = (() => {
  const { points, along } = alignmentAxis(H, []);
  return { name: 'Road axis', ...axisPlan(points.map(([X, Y]) => [r4(X), r4(-Y)]), along.map((s) => 1000 + s)) };
})();
/** The exact heading in the Scene at station st. */
function headingAt(st) {
  const s = st - 1000;
  const h = H.findLast((x) => x.start <= s + 1e-9);
  return -horizontalSegment(h).at(s - h.start)[2];
}
// the arc's centre in the Scene, and the angle about it of a point
const CENTRE = (() => { const a = H[1]; return [a.x - 200 * Math.sin(a.dir), -(a.y + 200 * Math.cos(a.dir))]; })();
const angle = (p) => Math.atan2(p[1] - CENTRE[1], p[0] - CENTRE[0]);

test('the axis\'s way from its points: exact along the straight and the arc, square across at every station; a point\'s station and offset', () => {
  // the straight is one chord: its way is the chord's at both ends, so the arc starts exactly as it goes on
  assert.deepEqual(AX.stations.slice(0, 2), [1000, 1100]);
  let worst = 0;
  AX.path.forEach(([, , h], i) => {
    const st = AX.stations[i];
    const err = Math.abs(wrap(h - headingAt(st)));
    if (st <= 1150 - 1e-6) near(err, 0, 1e-4, `at ${st}`);   // the line and the arc (0.1 mm points)
    worst = Math.max(worst, err);
  });
  assert.ok(worst < 2e-3, `the clothoid's way within 2 mrad (${worst})`);
  // between points it turns evenly: on the arc the line across goes through the centre
  for (const st of [1100.5, 1113.3, 1127, 1149.9]) {
    const [x, z, h] = pointAt(AX, st);
    near(Math.abs(wrap(h - headingAt(st))), 0, 1e-4, `way at ${st}`);
    // the centre, 200 m off, lies on the line across: square to the way within 0.1 mrad (0.1 mm points)
    near((CENTRE[0] - x) * Math.cos(h) + (CENTRE[1] - z) * Math.sin(h), 0, 0.02, `across at ${st}`);
  }
  // on the straight, square to it
  const [x0, z0, h0] = pointAt(AX, 1050);
  near(h0, -30 * deg, 1e-6);
  near(Math.hypot(x0, z0), 50, 1e-4);
  // before the start and past the end: straight on
  const [xb, zb] = pointAt(AX, 990);
  near(xb, -10 * Math.cos(30 * deg), 1e-5);
  near(zb, 10 * Math.sin(30 * deg), 1e-5);
  // a point's station and offset, left positive (left of north-east is north-west: up the screen's z negative)
  const left = (st, off) => { const [x, z, h] = pointAt(AX, st); return [x + off * Math.sin(h), z - off * Math.cos(h)]; };
  for (const [st, off] of [[1050, 3], [1050, -4.5], [1125, 6], [1125, -6], [1170, 2], [995, 1], [1195, -1]]) {
    const r = stationOf(AX, left(st, off));
    near(r.station, st, st > 1100 ? 0.05 : 1e-4, `station of ${st}/${off}`);
    near(r.offset, off, st > 1190 ? 2e-3 : 1e-3, `offset of ${st}/${off}`);   // past the end: the clothoid's last way is within 2 mrad
  }
  // north-west of the start is left of the axis
  assert.ok(stationOf(AX, [-1, -1]).offset > 0);
});

test('where Elements lie along the axis; stations named and typed', () => {
  const at = (st, off, y = 0) => { const [x, z, h] = pointAt(AX, st); return [x + off * Math.sin(h), y, z - off * Math.cos(h)]; };
  const boxOf = (...ps) => ({ min: [0, 1, 2].map((k) => Math.min(...ps.map((p) => p[k]))), max: [0, 1, 2].map((k) => Math.max(...ps.map((p) => p[k]))) });
  // a deck on the straight from 1+020 to 1+080, 4 m left and 3 m right: its box is wider (the axis runs at 30°)
  const deck = boxOf(at(1020, 4), at(1020, -3), at(1080, 4), at(1080, -3, 1));
  const e = extentOf(AX, [deck]);
  assert.ok(e.from < 1020 && e.from > 1010 && e.to > 1080 && e.to < 1090, JSON.stringify(e));
  assert.ok(e.left > 4 && e.right > 3);
  // how far each side: a speck 3 m left at 1+040 and one 2 m right at 1+060
  const speck = (p) => ({ min: p.map((v) => v - 1e-3), max: p.map((v) => v + 1e-3) });
  const two = extentOf(AX, [speck(at(1040, 3)), speck(at(1060, -2))]);
  near(two.left, 3, 0.01);
  near(two.right, 2, 0.01);
  near(two.from, 1040, 0.01);
  near(two.to, 1060, 0.01);
  assert.equal(extentOf(AX, []), null);
  assert.deepEqual([1260, 1287.5, 1287.25, 1287.0004, 1287.9996, -50, 3811.25].map(stationName), ['1+260', '1+287.5', '1+287.25', '1+287', '1+288', '-0+050', '3+811.25']);
  assert.deepEqual(stationsOf('1+260; 1+287.5'), [1260, 1287.5]);
  assert.deepEqual(stationsOf(' 1260 1287,5 '), [1260, 1287.5]);
  assert.deepEqual(stationsOf('1+260, 1+287,5'), [1260, 1287.5]);
  assert.deepEqual(stationsOf('-0+050'), [-50]);
  assert.equal(stationsOf('1+2x0'), null);
  assert.equal(stationsOf(''), null);
});

test('stations typed: in metres or with a length unit; one that could be two, or has two marks, is refused and it says how to write it', () => {
  assert.deepEqual(['1260 m; 1.3 km', '-50; .5', '1+260 300', '0 500', '1.500', '1+260; 1287,5 m'].map(stationsOf), [[1260, 1300], [-50, 0.5], [1260, 300], [0, 500], [1.5], [1260, 1287.5]]);
  assert.deepEqual(['1 500', '1 500,5', '1+260; 1 500', "1'500", '1.260,5', '1+260.5.2', '5 kg', '1e3'].map(stationsOf), Array(8).fill(null));
  assert.deepEqual(['1 500', '1.260,5', '12; x', '1+260; 1+287.5', '1+260,1+280', '1+260 m'].map(whyNotStations), ['“1 500” can be one number or two. Write 1500, or 1; 500', 'Two decimal signs. Write 1260.5', '', '', '', '']);
});

test('split along the axis: round stations between the Elements, or stations typed; named by them; the ends open; as wide as the Elements', () => {
  const ext = { from: 1012.4, to: 1167.9, left: 6, right: 5.5 };
  const z = splitStations(AX, ext, { every: 20 });
  assert.deepEqual(z.map((x) => x.name), ['Before 1+020', '1+020 – 1+040', '1+040 – 1+060', '1+060 – 1+080', '1+080 – 1+100', '1+100 – 1+120', '1+120 – 1+140', '1+140 – 1+160', 'After 1+160']);
  assert.deepEqual(z.map((x) => [x.from, x.to]).slice(0, 2), [[null, 1020], [1020, 1040]]);
  assert.deepEqual(z.at(-1).to, null);
  assert.ok(z.every((x) => x.kind === 'stations' && x.axis === 'Road axis'));
  assert.deepEqual(z[0].width, [6 + MARGIN, 5.5 + MARGIN]);
  // each stretch starts where it starts: the open ends a metre past the Elements
  near(stationOf(AX, z[0].path[0]).station, 1012.4 - MARGIN, 1e-6);
  near(stationOf(AX, z.at(-1).path.at(-1)).station, 1167.9 + MARGIN, 0.05);
  // a stretch's ends are shared with the next one's exactly
  for (let i = 0; i + 1 < z.length; i++) assert.deepEqual(z[i].path.at(-1), z[i + 1].path[0]);
  // typed: in order, once each, anywhere on the axis
  const t = splitStations(AX, ext, { at: [1130, 1107.5, 1130] });
  assert.deepEqual(t.map((x) => x.name), ['Before 1+107.5', '1+107.5 – 1+130', 'After 1+130']);
  // a station off the axis; no station at all
  assert.throws(() => splitStations(AX, ext, { at: [1195] }), /1\+195 is not on Road axis: it runs from 1\+000 to 1\+190/);
  assert.throws(() => splitStations(AX, ext, { every: 500 }), /No station every 500 m between 1\+012\.4 and 1\+167\.9: cut more often/);
  assert.throws(() => splitStations(AX, ext, { every: 0 }), /Cut every how many metres/);
  // Elements past the axis's start: the first Zone goes on straight past it
  const past = splitStations(AX, { from: 990, to: 1010, left: 1, right: 1 }, { at: [1000] });
  near(stationOf(AX, past[0].path[0]).station, 989, 1e-4);
});

test('the bands: cut square to the axis, through the centre on the arc; side by side with no gap; nothing past their width', () => {
  const ext = { from: 1012.4, to: 1167.9, left: 6, right: 5.5 };
  const z = splitStations(AX, ext, { every: 20 });
  const cells = z.map(zoneCells);
  const at = (st, off) => { const [x, zz, h] = pointAt(AX, st); return [x + off * Math.sin(h), 3, zz - off * Math.cos(h)]; };
  const which = (p) => cells.map((c, i) => (inside(c, p) ? i : -1)).filter((i) => i >= 0);
  // a little before and after each cut, across the band: the one before, then the next
  for (const [k, st] of [1020, 1040, 1100, 1120, 1140, 1160].entries()) {
    const i = [1020, 1040, 1060, 1080, 1100, 1120, 1140, 1160].indexOf(st);
    for (const off of [-5.4, -2, 0, 3, 5.9]) {
      assert.deepEqual(which(at(st - 0.002, off)), [i], `before ${st} at ${off} (${k})`);
      assert.deepEqual(which(at(st + 0.002, off)), [i + 1], `after ${st} at ${off}`);
    }
  }
  // past the width each side: in none
  assert.deepEqual(which(at(1050, 7.1)), []);
  assert.deepEqual(which(at(1050, -6.6)), []);
  assert.deepEqual(which(at(1130, 6.9)), [6]);
  // on the arc the cut is radial: points on the line from the centre through 1+120, just either side
  const [x, zz] = pointAt(AX, 1120);
  const u = [x - CENTRE[0], zz - CENTRE[1]], l = Math.hypot(...u);
  const side = [-u[1] / l, u[0] / l];   // along the axis, one way or the other
  for (const r of [194.6, 197, 200, 203, 205.9]) {
    const p = [CENTRE[0] + (u[0] / l) * r, CENTRE[1] + (u[1] / l) * r];
    const a = which([p[0] + side[0] * 0.003, 0, p[1] + side[1] * 0.003]), b = which([p[0] - side[0] * 0.003, 0, p[1] - side[1] * 0.003]);
    assert.deepEqual([a, b].map((w) => w.length), [1, 1], `one band each side at r ${r}`);
    assert.deepEqual([...a, ...b].sort(), [5, 6], `1+100 – 1+120 and 1+120 – 1+140 meet on the radius at r ${r}`);
  }
  // samples over the Elements' ground: each in exactly one band
  for (let k = 0; k < 400; k++) {
    const st = 1012.5 + (155.3 * ((k * 0.618034) % 1)), off = -5.4 + 11.3 * ((k * 0.414214) % 1);
    assert.equal(which(at(st, off)).length, 1, `${st} ${off}`);
  }
  // the band's outline goes anticlockwise, turning either way, and its walls are its edges
  const ring = bandOutline(z[5]);
  assert.ok(ringArea(ring) > 0 && ringArea(bandOutline(z[1])) > 0);
  assert.equal(zoneWalls(z[5]).length, ring.length);
});

test('on a tight curve a band stays narrower than its radius, so its sides do not cross', () => {
  // a quarter circle of R 10 m turning right in the Scene, points every metre
  const pts = [], st = [];
  for (let i = 0; i <= 16; i++) { const a = (i / 16) * (Math.PI / 2); pts.push([10 * Math.sin(a), 10 - 10 * Math.cos(a)]); st.push(10 * a); }
  const ax = { name: 'Ramp', ...axisPlan(pts, st, 1.2) };
  near(ax.path[8][2], Math.PI / 4, 1e-9);
  const [l, r] = widthLimits(ax.path);
  assert.equal(l, Infinity);
  near(r, 10, 0.05);
  const z = splitStations(ax, { from: 0, to: 15.7, left: 3, right: 30 }, { at: [5] });
  near(z[0].width[0], 3 + MARGIN, 1e-12);
  near(z[0].width[1], 0.9 * r, 1e-9);
  // its outline is a simple ring, anticlockwise turning this way too: no edge crosses another
  const ring = bandOutline(z[1]);
  assert.ok(ringArea(ring) > 0);
  const cross = (a, b, c, d) => {
    const o = (p, q, s) => Math.sign((q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0]));
    return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
  };
  for (let i = 0; i < ring.length; i++) for (let j = i + 2; j < ring.length; j++) {
    if (i === 0 && j === ring.length - 1) continue;
    assert.ok(!cross(ring[i], ring[(i + 1) % ring.length], ring[j], ring[(j + 1) % ring.length]), `edges ${i} and ${j}`);
  }
});

test('together with the cut: a slab on the arc divided by bands, its Parts between their stations and adding up', () => {
  const z = splitStations(AX, { from: 1108, to: 1142, left: 5, right: 5 }, { at: [1120, 1130] });
  const list = z.map((x, i) => ({ id: `z${i + 1}`, cells: zoneCells(x), walls: zoneWalls(x), only: null }));
  // an 8 m wide, 0.5 m thick slab along the chord from 1+110 to 1+140
  const [ax0, az0] = pointAt(AX, 1110), [ax1, az1] = pointAt(AX, 1140);
  const d = [ax1 - ax0, az1 - az0], L = Math.hypot(...d), u = [d[0] / L, d[1] / L], n = [u[1], -u[0]];
  const c = (along, across, y) => [ax0 + u[0] * along + n[0] * across, y, az0 + u[1] * along + n[1] * across];
  const corners = [c(0, -4, 0), c(L, -4, 0), c(L, 4, 0), c(0, 4, 0), c(0, -4, 0.5), c(L, -4, 0.5), c(L, 4, 0.5), c(0, 4, 0.5)];
  const positions = new Float64Array(corners.flat());
  // anticlockwise from outside whichever way the slab runs: check the sign and turn it if need be
  let index = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
  let s = solidOf([{ positions, index: new Uint32Array(index) }]);
  if (volume(s) < 0) { index = index.map((_, k) => index[k - (k % 3) + [0, 2, 1][k % 3]]); s = solidOf([{ positions, index: new Uint32Array(index) }]); }
  near(volume(s), L * 8 * 0.5, 1e-6);
  const bb = { min: [0, 1, 2].map((k) => Math.min(...corners.map((p) => p[k]))), max: [0, 1, 2].map((k) => Math.max(...corners.map((p) => p[k]))) };
  const need = zonesFor(list, bb, 'm1/slab');
  assert.deepEqual(need, { zones: ['z1', 'z2', 'z3'] });
  const r = divide(s, need.zones.map((id) => list.find((x) => x.id === id)));
  assert.deepEqual(r.parts.map((p) => p.zone), [0, 1, 2]);
  near(r.parts.reduce((a, p) => a + p.volume, 0), volume(s), 1e-6);
  // each Part lies between its stations: by its angle about the arc's centre (the cuts are radial)
  const limits = [[null, 1120], [1120, 1130], [1130, null]].map(([a, b]) => [a, b].map((x) => (x == null ? null : angle(pointAt(AX, x)))));
  const turnsUp = limits[1][1] > limits[1][0];
  r.parts.forEach((p, k) => {
    const [a, b] = limits[k];
    for (let v = 0; v < p.solid.p.length; v += 3) {
      const t = angle([p.solid.p[v], p.solid.p[v + 2]]);
      if (a != null) assert.ok(turnsUp ? t >= a - 1e-6 : t <= a + 1e-6, `part ${k} starts at its station`);
      if (b != null) assert.ok(turnsUp ? t <= b + 1e-6 : t >= b - 1e-6, `part ${k} ends at its station`);
    }
  });
  // the middle Part: 10 m of the slab between two radii through the arc
  assert.ok(r.parts[1].volume > 0.9 * 10 * 8 * 0.5 && r.parts[1].volume < 1.1 * 10 * 8 * 0.5, `${r.parts[1].volume}`);
});

test('in the list: named by their stations (another of that name gets (2)), one Undo, saved and read; damaged ones skipped', () => {
  const zones = new Zones();
  const specs = splitStations(AX, { from: 1012, to: 1068, left: 4, right: 4 }, { every: 20 });
  const r = zones.add(specs.map((x) => ({ ...x, only: ['m1/1', 'm1/2'] })));
  assert.deepEqual(zones.list.map((x) => x.name), ['Before 1+020', '1+020 – 1+040', '1+040 – 1+060', 'After 1+060']);
  assert.equal(r.step.text, 'Added 4 zones along Road axis');
  assert.deepEqual(zones.list[0].only, ['m1/1', 'm1/2']);
  zones.add([specs[1]]);
  assert.equal(zones.list.at(-1).name, '1+020 – 1+040 (2)');
  zones.undo(r.step);
  assert.deepEqual(zones.list.map((x) => x.name), ['1+020 – 1+040 (2)']);
  zones.add(specs);
  const again = new Zones(JSON.parse(JSON.stringify(zones.save())));
  assert.deepEqual(again.list.map((x) => [x.name, x.kind, x.axis, x.from, x.to]), zones.list.map((x) => [x.name, x.kind, x.axis, x.from, x.to]));
  assert.deepEqual(again.list[2].path, zones.list[2].path);
  assert.deepEqual(zoneCells(again.list[2]), zoneCells(zones.list[2]));
  // a name given by hand stays: Zones are renamed as any
  const kept = new Zones({ zones: [{ ...specs[0], id: 'z4', name: 'Pour 1' }] });
  assert.equal(kept.list[0].name, 'Pour 1');
  const bad = new Zones({
    zones: [
      { ...specs[1], id: 'z1', width: [0, 4] },
      { ...specs[1], id: 'z2', path: [[0, 0, 0]] },
      { ...specs[1], id: 'z3', from: 'x' },
      { ...specs[1], id: 'z4', path: [[0, 0, 0], [1, 'a', 0]] },
      { ...specs[1], id: 'z5', axis: '' },
    ],
  });
  assert.deepEqual(bad.list.map((x) => [x.id, x.axis]), [['z5', 'Alignment']]);
});
