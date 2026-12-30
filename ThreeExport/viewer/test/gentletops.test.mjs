// Areas on tops that are only slightly curved (issue 92): bridge decks, roads, ramps. One click marks the whole top, every m² counts once, and lines, shapes, Elements
// and Zones work on it as on a flat one. In Node: faces.js by itself, and the card with a stand-in for the page (areas-card.mjs), on made-up decks (gentle-sample.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wholeFace } from '../src/faces.js';
import { isOnFace } from '../src/facecut.js';
import { to2 } from '../src/sketch.js';
import { solidOf } from '../src/split.js';
import { box } from './rooms-sample.mjs';
import { near, rect, scene, zone } from './areas-card.mjs';
import { dice } from './areas-tools.mjs';
import { arch, crossfall, crown, deck, even, sizeIn } from './gentle-sample.mjs';

const ALL = { by: null }, BY = { by: 'elements' };
const solidOn = (d) => solidOf([d.solid]);
const triOf = (s, f) => { const P = (i) => [s.p[3 * i], s.p[3 * i + 1], s.p[3 * i + 2]], [a, b, c] = [0, 1, 2].map((k) => P(s.t[3 * f + k])), u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]), m = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...m); return { f, n: m.map((v) => v / l), size: l / 2, at: a.map((v, i) => (v + b[i] + c[i]) / 3) }; };
/** Clicks on every triangle of a solid's top (side 1) or underside (-1; along 2: what looks along z) that no face has yet, in some order: { clicks, sum: their m², twice: m² that two of them have, top: its m² }. */
function clickAll(s, rnd, side = 1, along = 1) {
  const all = Array.from({ length: s.t.length / 3 }, (_, f) => triOf(s, f)).filter((x) => side * x.n[along] > 0.7), had = new Set(), out = { clicks: 0, sum: 0, twice: 0, top: all.reduce((t, x) => t + x.size, 0) };
  for (const x of all.map((x) => [rnd(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1])) {
    if (had.has(x.f) || x.size < 1e-9) continue;
    const face = wholeFace(s, x.at, x.n);
    out.clicks++; out.sum += face.area;
    for (const f of face.ids) { if (had.has(f)) out.twice += triOf(s, f).size; had.add(f); }
  }
  return out;
}

test('one click marks the whole top, however slightly it is curved, with smooth normals and with flat strips; its m² are right', () => {
  const rows = [   // what, its grid along and across, its height, m², clicks
    ['flat', 40, 1, () => 0.5, 400, 1],
    ['an arch of R 2000 in strips of 1 m', 40, 1, arch(2000), 400.01, 1],
    ['an arch of R 5000 in strips of 1 m', 40, 1, arch(5000), 400, 1],
    ['an arch of R 1000 in strips of 2 m', 20, 1, arch(1000), 400.03, 1],
    ['a crossfall from 0 to 1 % in a grid of 1 m', 40, 10, crossfall(0, 0.01), 400.01, 1],
    ['a crossfall from -2 to 2 %', 40, 10, crossfall(-0.02, 0.02), 400.03, 1],
    ['a crown of 2.5 %: two faces, as it always was', 40, 2, crown(0.025), 400.12, 2],
    ['a crown of 0.5 %: two', 40, 2, crown(0.005), 400, 2],
  ];
  for (const [what, nx, nz, h, m2, clicks] of rows) for (const smooth of what.includes('crown') ? [false] : [true, false]) {
    const { rnd } = dice(7), r = clickAll(solidOn(deck(even(40, nx), even(10, nz), h, { smooth })), rnd), said = `${what}, ${smooth ? 'smooth' : 'strips'}`;
    assert.deepEqual([r.clicks, r.twice, Math.round(100 * r.sum) / 100], [clicks, 0, m2], said);
    near(r.sum, r.top, said);
  }
});

test('every m² counts once, in whatever order one clicks: random tops and undersides, triangles of any size', () => {
  const { rnd, pick, int } = dice(92), cuts = (L, n) => [0, ...Array.from({ length: n }, () => rnd() * L), L].sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1] > 0.02);
  for (let k = 0; k < 150; k++) {
    const L = 10 + 80 * rnd(), W = 3 + 15 * rnd(), R = 100 * 200 ** rnd(), t = () => (rnd() - 0.5) * 0.08, [a, b, slope] = [t(), t(), t()], smooth = rnd() < 0.5, kind = pick(['arch', 'crossfall', 'both', 'bowl']);
    const h = { arch: (x) => 9 - (x - L / 2) ** 2 / 2 / R, crossfall: (x, z) => 9 + (a + ((b - a) * x) / L) * (z - W / 2), both: (x, z) => 9 + slope * x - (x - L / 2) ** 2 / 2 / R + (a + ((b - a) * x) / L) * (z - W / 2), bowl: (x, z) => 9 + slope * x + (x - L / 2) ** 2 / 2 / R + (z - W / 2) ** 2 / 3.4 / R }[kind];
    const d = deck(rnd() < 0.5 ? even(L, int(2, 60)) : cuts(L, int(2, 40)), rnd() < 0.5 ? even(W, int(1, 12)) : cuts(W, int(0, 11)), h, { smooth, deep: 1 }), s = solidOn(d);
    for (const side of [1, -1]) { const r = clickAll(s, rnd, side), said = `top ${k} (${kind}, ${smooth ? 'smooth' : 'strips'}, R ${R.toFixed(0)}, side ${side})`; assert.ok(r.twice < 1e-3, `${said}: ${r.twice} m² twice`); assert.ok(Math.abs(r.sum - r.top) < 0.01, `${said}: ${r.sum} of ${r.top}`); }
  }
});

test('the same on a side that is only slightly curved: each piece has what no bigger one has', () => {
  const { rnd, pick, int } = dice(5), stand = (list) => Float32Array.from(list, (_, i) => (i % 3 === 0 ? list[i] : i % 3 === 1 ? -list[i + 1] : list[i - 1]));
  for (let k = 0; k < 100; k++) {
    const L = 10 + 80 * rnd(), W = 3 + 15 * rnd(), R = 100 * 200 ** rnd(), t = () => (rnd() - 0.5) * 0.08, [a, b] = [t(), t()], smooth = rnd() < 0.5, kind = pick(['arch', 'crossfall', 'both']);
    const h = { arch: (x) => 9 - (x - L / 2) ** 2 / 2 / R, crossfall: (x, z) => 9 + (a + ((b - a) * x) / L) * (z - W / 2), both: (x, z) => 9 - (x - L / 2) ** 2 / 2 / R + (a + ((b - a) * x) / L) * (z - W / 2) }[kind];
    const { solid } = deck(even(L, int(2, 60)), even(W, int(1, 8)), h, { smooth }), r = clickAll(solidOf([{ positions: stand(solid.positions), normals: stand(solid.normals), indices: solid.indices }]), rnd, 1, 2), said = `side ${k} (${kind}, ${smooth ? 'smooth' : 'strips'}, R ${R.toFixed(0)})`;
    assert.ok(r.top > 0 && r.twice < 1e-3, `${said}: ${r.twice} m² twice`); assert.ok(Math.abs(r.sum - r.top) < 0.01, `${said}: ${r.sum} of ${r.top}`);
  }
});

// ---- on the card. The decks are 40 x 10 m
const ARCH = arch(400), kinds = [
  ['an arch, smooth', (more) => deck(even(40, 40), even(10, 1), ARCH, { smooth: true, ...more })],
  ['an arch, strips', (more) => deck(even(40, 40), even(10, 1), ARCH, { smooth: false, ...more })],
  ['a crossfall that changes', (more) => deck(even(40, 20), even(10, 5), crossfall(-0.03, 0.04), { smooth: false, ...more })],
];
const sorted = (o) => o.now().sort((a, b) => (a[0] < b[0] ? -1 : 1)), state = (o) => ({ now: sorted(o), lost: o.lost(), kept: o.kept(), changed: [...o.items.changed.keys()] });
const m2 = (o, id = null) => o.items.all.filter((a) => id == null || a.id === id).reduce((t, a) => t + a.m.net, 0);
/** A wall across the deck, standing on it from x to x + 0.4; its foot in the deck. */
const wallAt = (x, d) => ({ name: `wall ${x}`, category: 'Walls', solid: box(x, d.height(x, 5) - 0.4, -1, x + 0.4, 5, 11) });
/** What there is stays as it is: opened from its own file, and after a newer version of the deck and the one before again. */
async function stays(o, solids, zones, newer, said) {
  o.items.changed.clear();
  const was = state(o), sizes = o.items.all.map((a) => [a.key, a.m.net]).sort();
  const again = await scene(solids, zones, o.saved());
  assert.deepEqual(state(again), was, `${said}: opened again`);
  for (const [i, [key, net]] of again.items.all.map((a) => [a.key, a.m.net]).sort().entries()) { assert.equal(key, sizes[i][0], said); assert.ok(Math.abs(net - sizes[i][1]) < 1e-6, `${said}: opened again: ${sizes[i][1]} became ${net}`); }
  for (const x of [o, again]) { await x.replace(newer); x.items.changed.clear(); await x.replace(solids); x.items.changed.clear(); assert.deepEqual(state(x), was, `${said}: Undo of Replace`); }
}

for (const [what, make] of kinds) {
  const d = make(), whole = sizeIn(d), steeper = make().height, newer = deck(even(44, 44), even(10, 5), (x, z) => steeper(x * 0.9, z) + 0.002 * z, { smooth: false });

  test(`${what}: the whole top with one click; saved and opened again; a longer deck, curved in another way, in a newer version`, async () => {
    for (const how of [ALL, BY]) for (const at of [[0.3, 0.4], [21, 5], [39.8, 9.9]]) {
      const o = await scene([d]);
      o.click(...at, how);
      near(m2(o), whole, what);
      assert.equal(o.items.all.length, 1);
      o.set({ 'slab#a1': 90 });
      await o.replace([newer]);
      near(m2(o), sizeIn(newer), `${what}: newer`);
      near(o.kg(), 90, what);
      await o.replace([d]);
      await stays(o, [d], [], [newer], what);
    }
  });

  test(`${what}: cut with lines, each piece has its real m², and together they are the whole top`, async () => {
    const o = await scene([d]);
    o.click(20, 5, ALL);
    o.set({ 'slab#a1': 100 });
    o.lines('a1', [[[15.3, -1], [15.3, 11]], [[15.3, 3.2], [41, 3.2]]]);
    const want = [[-1, -1, 15.3, 11], [15.3, -1, 41, 3.2], [15.3, 3.2, 41, 11]].map((r) => sizeIn(d, r)).sort((a, b) => a - b), has = o.items.all.map((a) => a.m.net).sort((a, b) => a - b);
    assert.equal(has.length, 3);
    has.forEach((v, i) => near(v, want[i], `${what}: piece ${i}`));
    near(m2(o), whole, what);
    near(o.kg(), 100, what);
    await stays(o, [d], [], [newer], `${what}, lines`);
    o.undo();
    near(m2(o), whole, `${what}: after Undo`);
    assert.equal(o.items.all.length, 1);
  });

  test(`${what}: shapes drawn on it, and the rest of the top beside them`, async () => {
    const o = await scene([d]);
    o.draw([5, 3], [rect(4.4, 2, 9.1, 6.3)], ALL);
    near(m2(o), sizeIn(d, [4.4, 2, 9.1, 6.3]), `${what}: a shape`);
    o.draw([30, 3], [rect(29, 2, 45, 6)], ALL);   // over the edge: what of it is on the top
    near(m2(o, 'a2'), sizeIn(d, [29, 2, 45, 6]), `${what}: a shape over the edge`);
    o.click(20, 8, ALL);
    near(m2(o), whole, `${what}: with the rest`);
    await stays(o, [d], [], [newer], `${what}, shapes`);
  });

  test(`${what}: cut by elements: a wall across it covers its m², each side of it is an Area of its own; the full face has both`, async () => {
    const all = [d, wallAt(12.3, d), wallAt(30, d)], o = await scene(all);
    o.click(5, 5, BY); o.click(20, 5, BY); o.click(35, 5, BY);
    const parts = [[-1, -1, 12.3, 11], [12.7, -1, 30, 11], [30.4, -1, 41, 11]].map((r) => sizeIn(d, r));
    parts.forEach((v, i) => near(m2(o, `a${i + 1}`), v, `${what}: part ${i + 1}`));
    await stays(o, all, [], [newer, wallAt(12.3, newer), wallAt(30, newer)], `${what}, by elements`);
    o.full('a1');
    assert.deepEqual(o.items.all.map((a) => a.id), ['a1']);
    near(m2(o), whole, `${what}: the full face`);
  });

  test(`${what}: split at the Zones, on the Part in one, and with a wall on it`, async () => {
    const Z = [zone(-1, 13.7, -1, 4.2), zone(13.7, 26, -1, 12)], want = [[-1, -1, 13.7, 4.2], [13.7, -1, 26, 11]].map((r) => sizeIn(d, r));
    const o = await scene([d], Z);
    o.click(3, 3, { by: null, split: true });
    near(m2(o), whole, `${what}: split`);
    const of = (x, i) => x.items.all.filter((a) => a.zoneId === `z${i}`).reduce((t, a) => t + a.m.net, 0);
    want.forEach((v, i) => near(of(o, i + 1), v, `${what}: zone ${i + 1}`));
    await stays(o, [d], Z, [newer], `${what}, split`);
    const p = await scene([d], Z);
    p.click(3, 3, ALL); p.click(20, 5, ALL); p.click(38, 5, ALL); p.click(3, 8, ALL);   // (beside zone 1, and past zone 2)
    near(m2(p, 'a1'), want[0], `${what}: on the Part of zone 1`); near(m2(p, 'a2'), want[1], `${what}: of zone 2`); near(m2(p), whole, `${what}: on all Parts`);
    await stays(p, [d], Z, [newer], `${what}, on Parts`);
    const w = await scene([d, wallAt(20, d)], Z);
    w.click(3, 3, { by: 'elements', split: true });
    near(m2(w), sizeIn(d, [-1, -1, 20, 11]), `${what}: up to the wall`);
    near(of(w, 2), sizeIn(d, [13.7, -1, 20, 11]), `${what}: up to the wall, zone 2`);
  });

  test(`${what}: with openings; one so small that the type does not take it off; openings that come with a newer version`, async () => {
    const xs = even(40, 40), zs = [0, 2, 2.4, 4, 7, 10], isIn = (x, z) => !(x > 10 && x < 11 && z > 2 && z < 2.4) && !(x > 20 && x < 24 && z > 4 && z < 7);
    const full = deck(xs, zs, d.height, { smooth: what.includes('smooth') }), open = deck(xs, zs, d.height, { smooth: what.includes('smooth'), isIn }), o = await scene([open]), all = sizeIn(open);
    o.click(30, 5, ALL);
    const [a] = o.items.all;
    near(a.m.net, all, what);
    const isAbout = (v, want, said) => assert.ok(Math.abs(v - want) < 0.01, `${said}: ${v}, not ${want}`);   // (what slopes how in a hole is nobody's to say: as the face does on the whole)
    isAbout(a.m.openings, sizeIn(full) - all, `${what}: its openings`);
    o.areas.editType('t1', { min: 1 }); o.update();
    isAbout(m2(o), all + sizeIn(full, [10, 2, 11, 2.4]), `${what}: those up to 1 m² not taken off`);
    o.areas.editType('t1', { min: 0 }); o.update();
    const n = await scene([full]);
    n.click(30, 5, ALL);
    near(m2(n), sizeIn(full), `${what}: before`);
    await stays(n, [full], [], [open], `${what}, openings`);
    await n.replace([open]);
    assert.ok(Math.abs(m2(n) - a.m.net) < 1e-6, `${what}: as if marked there`);
  });

  test(`${what}: moved and turned, by hand and in a newer version`, async () => {
    const o = await scene([d, wallAt(12.3, d)]);
    o.click(5, 5, BY); o.click(30, 5, BY);
    o.lines('a2', [[[22, -1], [22, 11]]]);
    const was = o.items.all.map((a) => [a.id, a.m.net]);
    await o.place([7, 1, -3], 30);
    assert.deepEqual(o.items.all.map((a) => a.id), was.map((x) => x[0]));
    o.items.all.forEach((a, i) => near(a.m.net, was[i][1], `${what}: moved by hand`));
    await o.place([0, 0, 0], 0);
    const on = (x) => ({ ...x, height: x.height && ((a, b) => x.height(a - 6, b - 2) + 1.5), solid: { ...x.solid, positions: Float32Array.from(x.solid.positions, (v, i) => v + [6, 1.5, 2][i % 3]) } });
    await o.replace([on(d), on(wallAt(12.3, d))]);
    assert.deepEqual([o.items.all.map((a) => a.id), o.lost()], [was.map((x) => x[0]), []]);
    o.items.all.forEach((a, i) => assert.ok(Math.abs(a.m.net - was[i][1]) < 1e-3, `${what}: moved in a newer version: ${was[i][1]} became ${a.m.net}`));
  });
}

test('a file saved when each piece of such a top was a face of its own: it opens, each m² counts once, the kg are all there, and the card says which Areas changed', async () => {
  const d = deck(even(40, 40), even(10, 10), crossfall(0, 0.01), { smooth: false }), whole = sizeIn(d), at = [[2.3, 1.4], [20.3, 5.4], [37.3, 8.4]];
  // (points are kept in the File's own coordinates: x, -z, up)
  const spec = (id, [x, z], type = 't1') => ({ id, type, on: 'm1/slab', part: null, p: [x, -z, d.height(x, z)], n: [0, 0, 1], c: [20, -5, 0.525] });
  const file = (areas, version) => ({ areas: { version, active: 't1', types: [{ id: 't1', name: 'Formwork', colour: '#eda100' }, { id: 't2', name: 'Paint', colour: '#2a78d6' }], areas }, paint: { 'slab#a1': 10, 'slab#a2': 20, 'slab#a3': 30, 'slab#a4': 7 } });
  const o = await scene([d], [], file([...at.map((q, i) => spec(`a${i + 1}`, q)), spec('a4', at[0], 't2')], 2));
  near(m2(o, 'a1'), whole, 'the first has all of it'); near(m2(o, 'a4'), whole, 'one of another type too');
  assert.deepEqual([o.items.all.map((a) => a.id), o.lost().sort(), o.now().map((x) => x[2])], [['a1', 'a4'], ['a2', 'a3'], [60, 7]]);
  const told = o.items.asOne;
  assert.deepEqual([...told.keys()].sort(), ['a1', 'a2', 'a3', 'a4']);
  for (const [id, x] of told) assert.ok(x.was > 10 && x.was < 200, `${id} had ${x.was}`);   // a piece of the top then
  near(told.get('a1').now, whole, 'told'); assert.equal(told.get('a2').now, 0);
  // saved now it is a file of today: nothing to tell any more
  const again = await scene([d], [], o.saved());
  assert.equal(again.items.asOne.size, 0);
  assert.deepEqual(again.now(), o.now());
  // on tops that were one face then too, nothing changed and nothing is told
  for (const h of [() => 1, crown(0.025), arch(100)]) {
    const e = deck(even(40, 40), even(10, 2), h, { smooth: false }), x = await scene([e], [], file([{ ...spec('a1', [20.3, 2.4]), p: [20.3, -2.4, h(20.3, 2.4)] }], 2));
    assert.equal(x.items.all.length, 1);
    assert.deepEqual([x.items.asOne.size, x.items.changed.size, x.lost(), x.now()[0][2]], [0, 0, [], 10]);
  }
});

test('a file from before with Areas that lines cut, or Elements, on such pieces: it opens, no m² twice', async () => {
  const d = deck(even(40, 40), even(10, 10), crossfall(0, 0.01), { smooth: false }), base = { type: 't1', on: 'm1/slab', part: null, n: [0, 0, 1], c: [20, -5, 0.525] }, P = (x, z) => [x, -z, d.height(x, z)];
  const line = [{ points: [P(12.5, -1), P(12.5, 11)], closed: false }], shape = [{ points: [P(30, 2), P(33, 2), P(33, 6), P(30, 6)], closed: true }];
  // (a piece marked whole comes first in the list: what was drawn on others keeps its own)
  const areas = [{ id: 'a5', ...base, p: P(20, 8) }, { id: 'a1', ...base, p: P(5, 5), cut: line }, { id: 'a2', ...base, p: P(20, 5), cut: line }, { id: 'a3', ...base, p: P(31, 4), cut: shape, shape: true }, { id: 'a4', ...base, p: P(38, 9), by: 'elements' }];
  const o = await scene([d, wallAt(25, d)], [], { areas: { version: 2, active: 't1', types: [{ id: 't1', name: 'Formwork', colour: '#eda100' }], areas }, paint: {} });
  near(m2(o, 'a1'), sizeIn(d, [-1, -1, 12.5, 11]), 'one side of the line'); near(m2(o, 'a3'), sizeIn(d, [30, 2, 33, 6]), 'the shape');
  near(m2(o), sizeIn(d), 'all together');
  const spots = even(39.8, 60).flatMap((x) => even(9.8, 14).map((z) => [x + 0.113, z + 0.117])).filter(([x, z]) => o.items.all.filter((a) => isOnFace(a.face, to2(a.face.flat.plane, [x - a._c.x, 0, z - a._c.z]))).length > 1);
  assert.deepEqual(spots, []);
});

test('any radius, strips of any width: one click marks the whole top, and a newer version with another radius has all of it too', async () => {
  for (const R of [200, 860, 2000, 10000, 50000]) for (const step of [1, 2, 5]) for (const smooth of [true, false]) {
    const d = deck(even(40, 40 / step), even(10, 3), arch(R), { smooth }), s = solidOn(d), r = clickAll(s, dice(3).rnd), said = `R ${R}, strips of ${step} m, ${smooth ? 'smooth' : 'strips'}`;
    assert.equal(r.clicks, 1, said); near(r.sum, sizeIn(d), said);
  }
  // where strips begin to be told apart (0.1 degrees from one to the next), on a slope
  for (let R = 560; R < 590; R += 1.7) { const d = deck(even(30, 30), even(10, 7), (x) => 2 + 0.0287 * x - (x - 15) ** 2 / 2 / R, { smooth: false }), r = clickAll(solidOn(d), dice(3).rnd); assert.equal(r.clicks, 1, `R ${R}`); near(r.sum, sizeIn(d), `R ${R}`); }
  const [a, b] = [1100, 950].map((R) => deck(even(40, 40), even(10, 1), arch(R), { smooth: false })), o = await scene([a]);
  o.click(20.4, 5, ALL);
  await o.replace([b]); near(m2(o), sizeIn(b), 'newer');
  near(m2(await scene([b], [], o.saved())), sizeIn(b), 'newer, opened again');
  await o.replace([a]); near(m2(o), sizeIn(a), 'back');
});

test('a big top bent both ways is found quickly', () => {
  const n = 100, d = deck(even(n, n), even(n, n), (x, z) => 9 + ((x - 50) ** 2 + (z - 50) ** 2) / 1400), s = solidOn(d), t = performance.now(), face = wholeFace(s, [50.3, 9, 50.2], [0, 1, 0]);
  near(face.area, sizeIn(d), 'all of it');
  assert.ok(performance.now() - t < 5000, `${performance.now() - t} ms`);   // (0.3 s as a rule; it took 56 s once)
});

test('Areas on Parts of a deck with a coarse grid that a newer version has a little higher', async () => {
  for (const smooth of [true, false]) {
    const make = (up) => deck(even(30, 60), even(10, 2), (x, z) => crossfall(-0.02, 0.02, 30)(x, z) + up, { smooth }), Z = [zone(-1, 19.24, -1, 6.71)], o = await scene([make(0)], Z);
    o.click(5, 3, ALL); o.click(25, 8, ALL);
    const was = o.items.all.map((a) => a.m.net), said = smooth ? 'smooth' : 'strips';
    near(was[0], sizeIn(make(0), [-1, -1, 19.24, 6.71]), said);
    await o.replace([make(0.1)]);
    o.items.all.forEach((a, i) => near(a.m.net, was[i], `${said}, ${a.id}`));
    assert.equal(o.items.changed.size, 0);
  }
});

test('a flat slab whose top lies in the flat stretch of a deck that bends further on: what both share counts once, whichever is marked first', async () => {
  const h = (x) => 1 + (x > 20 ? (x - 20) ** 2 / 4000 : 0), d = deck(even(40, 40), even(10, 1), h, { smooth: false }), flat = { ...deck(even(5, 5), even(5, 5), () => 1), name: 'plate' }, pos = Float32Array.from(flat.solid.positions, (v, i) => v + [6, 0, 2][i % 3]), plate = { ...flat, height: () => 1, solid: { ...flat.solid, positions: pos } };
  // (a Full face looks at no other Element, as between two flat ones)
  for (const [how, want] of [[ALL, sizeIn(d) + 25], [BY, sizeIn(d)]]) for (const first of [0, 1]) {
    const o = await scene([d, plate]), marks = [() => o.click(30, 5, how), () => o.click(8, 4, { ...how, on: 'plate' })];
    marks[first](); marks[1 - first]();
    near(m2(o), want, `${how.by ?? 'full'}, ${first ? 'the plate' : 'the deck'} first`);
  }
});

test('Cut by elements in the details of an Area that nothing stands against: it stays as it is', async () => {
  for (const h of [() => 1, arch(400)]) { const d = deck(even(40, 40), even(10, 1), h), o = await scene([d]); o.click(20, 5, ALL); o.by('a1'); near(m2(o), sizeIn(d), 'all of it'); assert.deepEqual(o.lost(), []); }
});

test('a file from before with Areas on Parts and split at the Zones: what was marked later has what is left, and all kg are there', async () => {
  const d = deck(even(30, 60), even(10, 10), crossfall(-0.01, 0.01, 30), { smooth: false }), Z = [zone(-1, 15.2, -1, 6.3)], P = (x, z) => [x, -z, d.height(x, z)], b = { type: 't1', on: 'm1/slab', part: null, n: [0, 0, 1], c: [15, -5, 0.55] }, types = [{ id: 't1', name: 'Formwork', colour: '#eda100' }];
  const o = await scene([d], Z, { areas: { version: 2, active: 't1', types, areas: [{ id: 'a1', ...b, part: '', p: P(25.2, 8.2) }, { id: 'a2', ...b, p: P(20.3, 5.2), split: true }] }, paint: { 'slab#a2': 20 } });
  near(m2(o), sizeIn(d), 'all of the top once'); near(m2(o, 'a2'), sizeIn(d, [-1, -1, 15.2, 6.3]), 'what is in the Zone'); near(o.kg(), 20, 'kg');
  // a shape on the Element, and all round it an Area on the Part
  const cut = [{ points: [P(20, 7), P(21, 7), P(21, 8), P(20, 8)], closed: true }], x = await scene([d], Z, { areas: { version: 2, active: 't1', types, areas: [{ id: 'a1', ...b, part: '', p: P(25.2, 8.2) }, { id: 'a2', ...b, p: P(20.4, 7.4), cut, shape: true }] }, paint: { 'slab#a2': 5 } });
  near(m2(x, 'a2'), sizeIn(d, [20, 7, 21, 8]), 'the shape'); near(m2(x, 'a1'), sizeIn(d) - sizeIn(d, [-1, -1, 15.2, 6.3]) - sizeIn(d, [20, 7, 21, 8]), 'round it'); near(x.kg(), 5, 'kg');
});

test('a top drawn smooth that lies within millimetres of one plane: lines work on it, also on a Part', async () => {
  const d = deck(even(30, 60), even(10, 2), (x, z) => 2 + (0.0100 + 0.0002 * x / 30) * (z - 5), { smooth: true });
  for (const Z of [[], [zone(-1, 14.3, -1, 6.3)]]) {
    const o = await scene([d], Z); o.click(20.3, 8.2, ALL);
    assert.ok(o.items.all.every((a) => a.face.flat), 'a face lines can be drawn on');
    const rect_ = [[20, 7], [21, 7], [21, 8], [20, 8]];
    o.draw([20.5, 7.5], [rect_], ALL);
    near(o.items.all.at(-1).m.net, sizeIn(d, [20, 7, 21, 8]), 'a shape on it');
    near(m2(o), Z.length ? sizeIn(d) - sizeIn(d, [-1, -1, 14.3, 6.3]) : sizeIn(d), 'each m² once');
  }
});
