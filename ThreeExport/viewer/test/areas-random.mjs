// Random tests of Areas (issue 86): made-up slabs, columns and curved walls, a few things done to Areas on them, then newer versions of the file. Case i of
// a test is the same each time (dice). What is right needs no other copy of the code: the m² are worked out, or each place of the Element has to have the
// Area it had before, or the Element is compared with one that did not turn, or was so from the start.
// areasrandom.test.mjs runs a few cases of each with npm test, areas-long.mjs many; those that are wrong today are in areas-known.mjs, with their issue.
import { BY, inBodies, moved, rect, scene, slab, slabOf, wall, zone } from './areas-card.mjs';
import { MANY, N, column, element, round, shell } from './round-sample.mjs';
import { onTriangle } from '../src/faces.js';
import { known, listed } from './areas-known.mjs';
import { ALL, dice, goes, having, places, plate, put, round1, round2, same, solidOf, state } from './areas-tools.mjs';

const net = (o, id = null) => o.items.all.filter((a) => id == null || a.id === id).reduce((n, a) => n + a.m.net, 0);
const json = JSON.stringify, twice = (has) => has.some((ids) => ids.length > 1);
/** The key of an Area's own value, as set() takes it: a split one's is the whole Area's. */
const keyOf = (a) => (a.items[0].split ? `${a.of.key}#${a.id}` : a.items[0].key).replace(/^m1\//, '');
const idsOf = (o) => [...new Set(o.now().map(([id]) => id.split(' ')[0]))];
const TOP = [0, 0, 10, 10], inside = (v) => Math.min(10, round1(v));
const ZONES = [[[-1, 11, -1, 5]], [[-1, 4.3, -1, 11], [4.3, 7.1, -1, 11]], [[2, 8, 2, 8]]];
/** A slab's Zones ([x0, x1, z0, z1] each) and what stands on it, moved with it. */
const zonesAt = (list, [dx, dz] = [0, 0]) => list.map(([a, b, c, d]) => zone(a + dx, b + dx, c + dz, d + dz));
const standing = (s, walls, [dx, dz] = [0, 0]) => [s, ...moved(walls.map(wall), dx, 0, dz)];
const slabAt = ([dx, dz] = [0, 0], openings = []) => slabOf([dx, dz, 10 + dx, 10 + dz], openings.map(([a, b, c, d]) => [a + dx, b + dz, c + dx, d + dz]));
const under = (list) => ([x, z]) => list.some(([a, b, c, d]) => x > a - 0.02 && x < c + 0.02 && z > b - 0.02 && z < d + 0.02);

/** Where a slab's own [u, v] is when it is turned (degrees, the other way round than goes in areas-tools.mjs) and moved. */
const pose = ([deg, dx, dz]) => { const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180); return ([u, v]) => [dx + u * c + v * s, dz - u * s + v * c]; };
/** A wall across a slab at x, 0.2 m thick, that stands on it as at has it. */
const wallOn = (at, x, name = `wall ${x}`, from = 0, to = 10) => plate(at, [x, from, x + 0.2, to], [], { y0: 2, y1: 2.3, name, category: 'Walls' });
/** How far what is drawn on a slab goes along when its ends do ([x0, z0, x1, z1] before, now), by hand: as the end that went less; not where one stayed or they went apart (decided by the owner, issue 85). */
const wentWith = (was, now) => [0, 1].map((k) => { const a = now[k] - was[k], b = now[k + 2] - was[k + 2]; return a * b > 0 ? (Math.abs(a) < Math.abs(b) ? a : b) : 0; });

/** Round columns and quarter walls in layers (bodies one round the other), and pipes, any of their faces marked, on a Part or not; versions with slots or without, of other heights, drawn with other strips. The m² by hand. */
async function layers(i, { log, fault }) {
  const { rnd, pick } = dice(77 + (i >> 1) * 104729), Z = i % 2 ? [{ kind: 'heights', from: 0.5, to: 3.2 }] : [], [low, high] = i % 2 ? [0.5, 3.2] : [0, 9];
  const R = pick([0.1, 0.3, 0.5, 1, 3, 5]), isWall = R >= 1 && rnd() < 0.6, B = isWall ? Math.PI / 2 : 2 * Math.PI, smooth = rnd() < 0.5, rs = [isWall ? R - 0.3 : pick([0, R * 0.8, R - 0.003]), R];
  for (let k = pick([0, 1, 1, 2]); k > 0; k--) rs.push(rs.at(-1) + pick([0.001, 0.002, 0.005, 0.012, 0.02, 0.05, 0.15]));
  const n0 = pick([24, 48, 60]) / (isWall ? 2 : 1), make = (heights, n) => [element('x', 'Walls', rs.slice(1).flatMap((r1, k) => heights.map(([y0, y1]) => round({ a: 0, b: B, n, R: r1, r: rs[k], y0, y1, smooth }))))];
  // the face marked: a body's outside or its inside
  const j = Math.floor(rnd() * (rs.length - 1)), isIn = rs[j] > 0 && rnd() < 0.4, r = rs[isIn ? j : j + 1], across = (n) => n * 2 * r * Math.sin(B / n / 2);
  const right = (heights, n) => across(n) * heights.reduce((t, [a, b]) => t + Math.max(0, Math.min(b, high) - Math.max(a, low)), 0), isOff = (m2, by) => Math.abs(m2 - by) > 1e-3 * by + 1e-6;
  // (a layer thinner than the strips are off the round: other strips would tell nothing)
  const sag = R * (1 - Math.cos(B / (isWall ? 12 : 24) / 2)), isThin = rs.some((v, k) => k && v - rs[k - 1] > 0 && v - rs[k - 1] < 4 * sag + 0.002);
  const versions = Array.from({ length: 3 }, () => { const top = pick([4, 4, 3.8, 4.2]), heights = pick([[[0, top]], [[0, 1.9], [2.1, top]], [[0, 1.2], [1.25, 2.6], [2.7, top]]]); return [heights, rnd() < 0.8 || isThin ? n0 : pick([24, 48, 60]) / (isWall ? 2 : 1)]; });
  log(`${isWall ? 'wall' : 'round'}, ${smooth ? 'smooth' : 'strips'}, radii ${rs.map((v) => +v.toFixed(4))}, ${n0} strips, the ${isIn ? 'inside' : 'outside'} of body ${j}${Z.length ? ', on the Part from 0.5 to 3.2' : ''}`);
  const o = await scene(make([[0, 4]], n0), Z), t = (1.5 * B) / n0, d = r * Math.cos(B / n0 / 2), s = isIn ? -1 : 1, all = right([[0, 4]], n0);
  o.clickAt([d * Math.cos(t), 1, d * Math.sin(t)], [s * Math.cos(t), 0, s * Math.sin(t)], { on: 'x' });
  const first = net(o);
  if (isOff(first, all)) return fault('click', `${first}, right ${all}`);
  for (const [heights, n] of versions) {
    const v = make(heights, n), by = right(heights, n);
    await o.replace(v, Z);
    const m2 = net(o);
    log(`version ${json(heights)}, ${n} strips: ${m2.toFixed(3)}, right ${by.toFixed(3)}`);
    if (isOff(m2, by)) return fault(m2 > by ? 'too much' : 'too little');
    const again = net(await scene(v, Z, o.saved()));
    if (Math.abs(again - m2) > 1e-6) fault('opened again', `${again}`);
  }
  await o.replace(make([[0, 4]], n0), Z);
  if (Math.abs(net(o) - first) > 1e-6) fault('back', `${net(o)}, was ${first}`);
}

const STRIP = Math.PI / 2 / MANY, ROUND = (2 * Math.PI) / N /* the angle of a strip, of the wall and of the column */, STEP = 0.2, CURVED = [];
for (let k = 0; k < MANY; k++) for (let y = 0.0937; y < 3; y += STEP) for (const isIn of [false, true]) CURVED.push({ on: 'curved', k, y, isIn });
for (let k = 0; k < N; k += 3) for (let y = 0.0937; y < 4; y += STEP) CURVED.push({ on: 'column', k, y });
for (const p of CURVED) {   // where each is, and the way it faces
  const isWall = p.on === 'curved', w = isWall ? STRIP : ROUND, t = w * (p.k + 0.37), mid = w * (p.k + 0.5), d = ((isWall ? (p.isIn ? 4.7 : 5) : 0.5) * Math.cos(w / 2)) / Math.cos(t - mid), s = p.isIn ? -1 : 1;
  Object.assign(p, { q: [(isWall ? 0 : 2) + d * Math.cos(t), p.y, (isWall ? 0 : 3) + d * Math.sin(t)], n: [s * Math.cos(mid), 0, s * Math.sin(mid)] });
}
/** Which Areas have each of those places, the Elements moved by dx: of an Area only the triangles on the place's own strip are asked. */
function onCurved(o, dx) {
  const all = o.items.all.filter((a) => a.face.curved).map((a) => {
    const s = solidOf(a), isWall = a.of.d.type === 'curved', strips = new Map();
    for (const f of a.face.ids) {
      const [x, z] = [0, 2].map((i) => [0, 1, 2].reduce((t, k) => t + s.p[3 * s.t[3 * f + k] + i], 0) / 3), t = Math.atan2(z + a._c.z - (isWall ? 0 : 3), x + a._c.x - dx - (isWall ? 0 : 2)), k = Math.floor((t < 0 ? t + 2 * Math.PI : t) / (isWall ? STRIP : ROUND));
      strips.set(k, [...(strips.get(k) ?? []), f]);
    }
    return { a, s, strips };
  });
  return CURVED.map(({ on, k, q, n }) => all.filter(({ a, s, strips }) => a.of.d.type === on && strips.get(k)?.some((f) => onTriangle(s, f, [q[0] + dx - a._c.x, q[1] - a._c.y, q[2] - a._c.z], n, 1e-3))).map(({ a }) => a.id));
}
/** The m² of an Area's curved face, by its triangles. */
function byTriangles(a) {
  const s = solidOf(a), at = (f, k) => [0, 1, 2].map((i) => s.p[3 * s.t[3 * f + k] + i]);
  return a.face.ids.reduce((sum, f) => { const p = at(f, 0), u = at(f, 1).map((v, i) => v - p[i]), w = at(f, 2).map((v, i) => v - p[i]); return sum + Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2; }, 0);
}

/** Areas of two types on a round column and on a curved wall with windows, on Parts, split or not; then slots, moved or not, and other slots. Place by place, and the m² by the triangles. */
async function slotsRound(i, { log, fault }) {
  const { rnd, pick, int } = dice(21 + i * 7919), band = (from, to) => ({ kind: 'heights', from, to });
  const smooth = rnd() < 0.5, zs = pick([[], [], [band(1.03, 2.02)], [band(-1, 1.52), band(1.52, 2.53)], [{ kind: 'box', min: [1, -1, 2.61], max: [6, 1.83, 9], angle: 0 }]]), split = zs.length > 0 && rnd() < 0.5;
  const windows = Array.from({ length: pick([0, 0, 1, 2]) }, (_, j) => { const a = 3 + j * 11 + int(0, 3), y = int(0, 7); return [a, a + int(1, 5), y * STEP, (y + int(2, 7)) * STEP]; });
  const slots = () => ({ level: rnd() < 0.8 ? [round1(int(1, 12) * STEP)] : [], up: rnd() < 0.35 ? [int(2, MANY - 3)] : [], wide: int(1, 2) * STEP });
  const LEVELS = Array.from({ length: 3 / STEP + 1 }, (_, k) => k * STEP), none = { level: [], up: [], wide: 0 };
  const make = ({ level, up, wide }, dx = 0) => {
    const ends = [0, ...level.flatMap((v) => [v, v + wide]), 4];
    return moved([shell(LEVELS, (k, y) => !windows.some(([a, b, c, d]) => k >= a && k < b && y > c && y < d) && !level.some((v) => y > v && y < v + wide) && !up.includes(k), smooth), column(Array.from({ length: ends.length / 2 }, (_, k) => [ends[2 * k], ends[2 * k + 1]]), { smooth })], dx);
  };
  const zones = (dx = 0) => zs.map((z) => (z.kind === 'box' ? { ...z, min: [z.min[0] + dx, z.min[1], z.min[2]], max: [z.max[0] + dx, z.max[1], z.max[2]] } : z));
  const o = await scene(make(none), zones());
  o.areas.addType('Two');
  log(`${smooth ? 'smooth' : 'strips'}, Zones ${json(zs)}${split ? ', split' : ''}, windows ${json(windows)}`);
  for (let c = int(1, 6); c > 0; c--) { const p = pick(CURVED); o.areas.active = pick(o.areas.types.slice(0, 1).concat(o.areas.types.at(-1))).id; o.clickAt(p.q, p.n, { on: p.on, split }); log(`click ${p.on} strip ${p.k} at ${p.y.toFixed(2)}${p.isIn ? ', inside' : ''}, ${o.areas.active}`); }
  if (!o.items.all.length) return false;
  for (const a of o.items.marks) o.set({ [keyOf(a)]: int(1, 50) });
  const s1 = slots(), s2 = slots(), dx = rnd() < 0.35 ? int(1, 60) / 10 : 0, was = onCurved(o, 0), first = state(o), kg = o.kg();
  const look = (what, s) => {
    const now = onCurved(o, dx), typeOf = (id) => o.areas.get(id).type;
    let lost = 0, strange = 0, two = 0;
    CURVED.forEach(({ on, k, y }, j) => {
      if ((on === 'curved' && s.up.includes(k)) || s.level.some((v) => y > v - 0.03 && y < v + s.wide + 0.03)) return;
      if (was[j].some((id) => !now[j].includes(id))) lost++;
      if (now[j].some((id) => !was[j].includes(id))) strange++;
      if (new Set(now[j].map(typeOf)).size < now[j].length) two++;
    });
    log(`${what} ${json(s)}, moved ${dx}: ${json(o.now())}, not counted ${o.lost()}`);
    if (two) fault('twice', `${two} places`);
    if (strange) fault('another Area', `${strange} places`);
    return lost;
  };
  await o.replace(make(s1, dx), zones(dx));
  const gone = look('slots', s1), then = state(o);
  if (gone) fault('lost', `${gone} places`);
  for (const a of o.items.all) if (a.face.curved && Math.abs(byTriangles(a) - a.m.net) > 1e-3) fault('m²', `${a.id}: ${a.m.net}, its triangles ${byTriangles(a)}`);
  if (!o.lost().length && Math.abs(o.kg() - kg) > 1e-3) fault('kg', `${kg} -> ${o.kg()}`);
  const again = state(await scene(make(s1, dx), zones(dx), o.saved()));
  if (!same(again, then)) fault('opened again', json(again));
  await o.replace(make(s2, dx), zones(dx)); look('then slots', s2);
  await o.replace(make(s1, dx), zones(dx)); if (!same(state(o), then)) fault('back', `to the first slots: ${json(state(o))}`);
  await o.replace(make(none), zones()); if (!same(state(o), first)) fault('back', json(state(o)));
}

/** A curved wall on a Part; windows that come with a newer version. The m² by counting cells: an Area keeps what is left of the cells it had. */
async function windows(i, { log, fault }) {
  const { rnd, int } = dice(31 + i * 104729), H = 0.5, K = 6, LEVELS = Array.from({ length: K + 1 }, (_, k) => k * H);
  const smooth = rnd() < 0.5, isIn = rnd() < 0.5, z0 = int(0, 3), z1 = int(z0 + 1, K), zs = [{ kind: 'heights', from: z0 * H, to: z1 * H }];
  const window = () => { const a = int(1, MANY - 4), y = int(0, K - 1); return [a, Math.min(MANY - 1, a + int(1, 6)), y, Math.min(K, y + int(1, K))]; }, there = (list) => (c, k) => !list.some(([a, b, y, z]) => c >= a && c < b && k >= y && k < z);
  const old = Array.from({ length: int(0, 2) }, window), more = Array.from({ length: int(1, 2) }, window), v1 = there(old), v2 = there([...old, ...more]), make = (f) => [shell(LEVELS, (c, y) => f(c, Math.floor(y / H)), smooth)];
  const d = isIn ? 4.7 : 5, s = isIn ? -1 : 1, size = 2 * d * Math.sin(STRIP / 2) * H;
  /** The cells of the side in the Zone that hang together with one. */
  const lotOf = (c, k) => { const got = new Set(), todo = [[c, k]]; while (todo.length) { const [a, b] = todo.pop(), key = `${a},${b}`; if (got.has(key) || a < 0 || a >= MANY || b < z0 || b >= z1 || !v1(a, b)) continue; got.add(key); todo.push([a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]); } return got; };
  const starts = [], lots = [];
  for (let t = rnd() < 0.5 ? 20 : 1; t > 0 && lots.length < 2; t--) { const c = int(0, MANY - 1), k = int(z0, z1 - 1); if (v1(c, k) && !lots.some((l) => l.has(`${c},${k}`))) { lots.push(lotOf(c, k)); starts.push([c, k]); } }
  if (!lots.length || (!smooth && lots.some((l) => new Set([...l].map((key) => key.split(',')[0])).size < 4))) return false;   // (fewer than four flat strips are no curve: a click marks one)
  log(`${smooth ? 'smooth' : 'strips'}, the ${isIn ? 'inside' : 'outside'}, a Zone from ${z0 * H} to ${z1 * H}; windows [strips, half metres] ${json(old)}, new ${json(more)}; clicks ${json(starts)}`);
  const o = await scene(make(v1), zs), ids = lots.map((_, j) => `a${j + 1}`), sizes = (x) => ids.map((id) => net(x, id)), isOff = (m2, by) => Math.abs(m2 - by) > 2e-3 * Math.max(1, by);
  for (const [c, k] of starts) { const t = STRIP * (c + 0.4), m = STRIP * (c + 0.5); o.clickAt([d * Math.cos(t), (k + 0.45) * H, d * Math.sin(t)], [s * Math.cos(m), 0, s * Math.sin(m)], { on: 'curved' }); }
  const check = (what, x, by) => { const m2 = sizes(x); m2.forEach((v, j) => { if (isOff(v, by[j])) fault(what ?? (v > by[j] ? 'too much' : 'too little'), `${ids[j]} ${v.toFixed(3)}, right ${by[j].toFixed(3)}`); }); return !m2.some((v, j) => isOff(v, by[j])); };
  const before = lots.map((l) => l.size * size), after = lots.map((l) => [...l].filter((key) => v2(...key.split(',').map(Number))).length * size);
  if (!check('click', o, before)) return;
  for (const a of o.items.marks) o.set({ [keyOf(a)]: 10 });
  await o.replace(make(v2));
  if (check(null, o, after)) {
    check('opened again', await scene(make(v2), zs, o.saved()), after);
    if (after.every((v) => v > 0.01) && Math.abs(o.kg() - 10 * ids.length) > 1e-6) fault('kg', `${o.kg()}`);
  }
  await o.replace(make(v1));
  check('back', o, before);
}

/** A round column drawn in two or three pieces whose points on the line between them are not the same; its side, and what a Zone has of it. m² and Perimeter by hand. */
async function seam(i, { log, fault }) {
  const { rnd, pick, tenth } = dice(91 + i * 104729), R = pick([0.15, 0.3, 0.5, 1]), n = pick([24, 48]), many = pick([2, 2, 3]), smooth = rnd() < 0.5, across = 2 * n * R * Math.sin(Math.PI / n);
  const points = () => [...new Set(Array.from({ length: Math.floor(rnd() * 3) }, () => tenth(0.3, 3.7)))].sort((a, b) => a - b), z0 = tenth(0.3, 2.4) + 0.03, z1 = Math.min(3.9, z0 + tenth(0.4, 1.8));
  const pieces = Array.from({ length: many }, () => [0, 0.1, ...points(), 3.9, 4]);   // (some points are in all: one side, then, on the whole Element)
  const pos = [], nor = [], idx = [], push = (p, q) => p.forEach((v, k) => { idx.push(pos.length / 3); pos.push(...v); nor.push(...q[k]); }), at = (t, y) => [R * Math.cos(t), y, R * Math.sin(t)], way = (t) => [Math.cos(t), 0, Math.sin(t)];
  pieces.forEach((hs, j) => {
    for (let k = 0; k < n / many; k++) {
      const a = 2 * Math.PI * (j / many + k / n), b = a + (2 * Math.PI) / n, [p, q] = smooth ? [way(a), way(b)] : [way((a + b) / 2), way((a + b) / 2)];
      for (let h = 0; h + 1 < hs.length; h++) { push([at(a, hs[h]), at(b, hs[h + 1]), at(b, hs[h])], [p, q, q]); push([at(a, hs[h]), at(a, hs[h + 1]), at(b, hs[h + 1])], [p, p, q]); }
      push([[0, 4, 0], at(b, 4), at(a, 4)], Array(3).fill([0, 1, 0])); push([[0, 0, 0], at(a, 0), at(b, 0)], Array(3).fill([0, -1, 0]));
    }
  });
  const solid = { name: 'c', category: 'Structural Columns', solid: { positions: Float32Array.from(pos), normals: Float32Array.from(nor), indices: Uint32Array.from(idx) } }, t = (3 * Math.PI) / n, d = R * Math.cos(Math.PI / n);
  log(`radius ${R}, ${n} strips, ${smooth ? 'smooth' : 'flat'}, points at ${json(pieces)}, a Zone from ${z0.toFixed(2)} to ${z1.toFixed(2)}`);
  for (const [what, zones, h] of [['whole side', [], 4], ['on a Part', [{ kind: 'heights', from: z0, to: z1 }], z1 - z0]]) {
    const o = await scene([solid], zones);
    o.clickAt([d * Math.cos(t), z0 + 0.11 * (z1 - z0), d * Math.sin(t)], way(t), { on: 'c' });
    if (Math.abs(net(o) - across * h) > 3e-3 * across * h) fault(`m², ${what}`, `${net(o).toFixed(3)}, right ${(across * h).toFixed(3)}`);
    const around = o.items.all[0]?.d.paramNumbers.Perimeter;
    if (!(Math.abs(around - 2 * across) < 0.01)) fault(`Perimeter, ${what}`, `${around?.toFixed(2)}, right ${(2 * across).toFixed(2)}`);
  }
}

/** A few things done to Areas on the slab's top, the same each time for one dice; between walls, on Parts, split. */
function doSome(o, { rnd, pick }, does, how, log) {
  const id = pick(idsOf(o)), rec = id && o.areas.get(id), x = round1(rnd() * 7), z = round1(rnd() * 7), ring = rect(x, z, inside(x + 1 + rnd() * 5), inside(z + 1 + rnd() * 5));
  const q = [round2(0.13 + rnd() * 9.7) + 0.003, round2(0.13 + rnd() * 9.7) + 0.003], line = rnd() < 0.5 ? [[0, round1(1 + rnd() * 8)], [10, round1(1 + rnd() * 8)]] : [[round1(1 + rnd() * 8), 0], [round1(1 + rnd() * 8), 10]], kg = 1 + Math.floor(rnd() * 50);
  if (!id && ['lines', 'full', 'off', 'set'].includes(does)) return null;
  const at = [round2((ring[0][0] + ring[1][0]) / 2) + 0.003, round2((ring[0][1] + ring[2][1]) / 2) + 0.003], its = rec?.shape ? ring : line;
  const run = { click: (y) => y.click(...q, how), draw: (y) => y.draw(at, [ring], how), lines: (y) => y.lines(id, [its]), full: (y) => y.full(id), off: (y) => { y.areas.remove([id]); y.update(); }, set: (y) => y.set({ [`slab#${id}`]: kg }) }[does];
  log(`${does} ${{ click: q, draw: json(ring), lines: `${id} ${json(its)}`, set: `${id} ${kg} kg` }[does] ?? id}: ${run(o) ?? ''}`);
  return run;
}

/** Whether two of the same slab, turned or not, have the same Areas at its places: '' for yes, else what is not. null: nothing more to learn from them: two pieces of one size have each other's name: which was first is by a hair, and by the way they are turned. All kg and those not counted are the same then too. */
function unlike([a, b], [hasA, hasB]) {
  const [x, y] = [a, b].map(state), sizes = (o) => o.now().map((r) => r[1]).sort((r, s) => r - s), pairs = new Map();
  if (same(x.slice(0, 2), y.slice(0, 2)) && same(x.slice(2), y.slice(2), 1e-3) && json(hasA) === json(hasB)) return '';
  const isOne = hasA.every((ids, k) => ids.length === hasB[k].length && (!ids.length || (pairs.get(ids[0]) ?? pairs.set(ids[0], hasB[k][0]).get(ids[0])) === hasB[k][0])) && new Set(pairs.values()).size === pairs.size;
  if (isOne && same(sizes(a), sizes(b)) && Math.abs(a.kg() - b.kg()) < 1e-2 && x[1].length === y[1].length) return null;
  return `${json(x)}\n  the twin ${json(y)}`;
}

/** Areas on a slab, then one or two slots right through it, moved with all that stands there or not. Place by place. */
async function slots(i, { log, fault }) {
  const d = dice(21 + i * 7919), { rnd, pick } = d, walls = pick([[], [], [5], [3, 7]]), zs = pick([[], [], [], ...ZONES]), how = { by: walls.length && rnd() < 0.75 ? 'elements' : null, split: zs.length > 0 && rnd() < 0.5 }, by = rnd() < 0.4 ? [round1(rnd() * 20 - 10), 0] : [0, 0];
  log(`walls ${walls}, Zones ${json(zs)}, ${json(how)}`);
  const o = await scene(standing(slab, walls), zonesAt(zs)), all = places(0.41, 0.43);
  for (const does of ['click', ...Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => pick(['click', 'click', 'draw', 'lines', 'full', 'off', 'set']))]) doSome(o, d, does, how, log);
  if (!o.items.all.length) return false;
  const cuts = (rnd() < 0.75 ? [round1(1 + rnd() * 6)] : [round1(1 + rnd() * 2), round1(5 + rnd() * 2)]).map((z) => [z, round1(z + 0.3 + rnd() * 1.6)]), ends = [0, ...cuts.flat(), 10], body = inBodies(...Array.from({ length: ends.length / 2 }, (_, k) => slabOf([0, ends[2 * k], 10, ends[2 * k + 1]])));
  const next = [moved(standing(body, walls), by[0]), zonesAt(zs, by)], inSlot = ([, z]) => cuts.some(([a, b]) => z > a - 0.02 && z < b + 0.02), was = having(o, all), first = state(o), kg = o.kg();
  await o.replace(...next);
  const now = having(o, all, ([x, z]) => [x + by[0], z]), then = state(o), left = all.map((_, k) => k).filter((k) => !inSlot(all[k]));
  log(`slots ${json(cuts)}, moved ${by[0]}: ${json(then.slice(0, 2))}, was ${json(first.slice(0, 2))}`);
  if (left.some((k) => now[k].length > 1)) fault('twice');
  if (left.some((k) => was[k].length && !now[k].length)) fault('lost');
  if (left.some((k) => now[k].length && now[k].join() !== was[k].join())) fault('another Area');
  const again = state(await scene(...next, o.saved()));
  if (!same(again, then, 0.06)) fault('opened again', json(again));
  if (!o.lost().length && Math.abs(kg - o.kg()) > 1e-3 && !zs.length) fault('kg', `${kg} -> ${o.kg()}`);
  await o.replace(standing(slab, walls), zonesAt(zs));
  if (!same(state(o), first)) fault('back', json(state(o)));
}

/** Areas on a slab, then one or two openings: about the middle of one, right across it, over its own point, anywhere; moved or not. Place by place; then Undo of the version, and of each thing done before it. */
async function openings(i, { log, fault }) {
  const d = dice(21 + i * 7919), { rnd, pick } = d, walls = pick([[], [], [5], [5.8], [3, 7]]), zs = pick([[], [], [], ...ZONES]), how = { by: walls.length && rnd() < 0.75 ? 'elements' : null, split: zs.length > 0 && rnd() < 0.6 };
  log(`walls ${walls}, Zones ${json(zs)}, ${json(how)}`);
  const before = [standing(slab, walls), zonesAt(zs)], o = await scene(...before), back = [], all = places(0.31, 0.33);
  for (const does of ['draw', ...Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => pick(['click', 'click', 'draw', 'lines', 'full', 'off', 'set']))]) { const { list } = o.areas, was = state(o); doSome(o, d, does, how, log); if (does === 'off' || does === 'set') back.length = 0; else if (o.areas.list !== list) back.push(was); }   // (those two are no steps here)
  if (!o.items.all.length) return false;
  const opening = () => {
    const a = pick(o.items.all), { min, max } = a.box0, w = max.x - min.x, h = max.z - min.z, f = pick([0.2, 0.5, 0.8, 0.95]) / 2, [cx, cz] = [(max.x + min.x) / 2, (max.z + min.z) / 2], where = rnd();
    if (rnd() < 0.55) { const t = 0.15 + rnd() * 0.6, u = t + 0.1 + rnd() * 0.25, m = 0.2 + rnd(); return rnd() < 0.5 ? [min.x + t * w, min.z - m, min.x + u * w, max.z + m] : [min.x - m, min.z + t * h, max.x + m, min.z + u * h]; }
    if (where < 0.65) return [cx - f * w, cz - f * h, cx + f * w, cz + f * h];
    const s = [0.2 + rnd() * 2, 0.2 + rnd() * 2], { p } = o.areas.get(a.id), x = rnd() * 7, z = rnd() * 7;
    return where < 0.85 ? [p[0] - s[0], -p[1] - s[1], p[0] + s[0], -p[1] + s[1]] : [x, z, x + 0.5 + rnd() * 3, z + 0.5 + rnd() * 3];
  };
  const holes = [];
  for (let k = rnd() < 0.3 ? 2 : 1; k > 0; k--) { const g = opening().map((v) => Math.min(9.9, Math.max(0.1, round2(v)))); if (g[2] - g[0] > 0.05 && g[3] - g[1] > 0.05 && holes.every((q) => g[0] > q[2] + 0.05 || g[2] < q[0] - 0.05 || g[1] > q[3] + 0.05 || g[3] < q[1] - 0.05)) holes.push(g); }
  if (!holes.length) return false;
  const inHole = under(holes);
  if (zs.length && !all.some((q) => !inHole(q) && zs.some(([a, b, c, e]) => q[0] > a && q[0] < b && q[1] > c && q[1] < e))) return false;   // (outside every Zone then, so not counted: issue 45)
  const by = rnd() < 0.5 ? [0, 0] : [round1(rnd() * 12 - 6), round1(rnd() * 12 - 6)], next = [standing(slabAt(by, holes), walls, by), zonesAt(zs, by)], was = having(o, all), first = state(o);
  await o.replace(...next);
  const then = state(o), now = having(o, all, ([x, z]) => [x + by[0], z + by[1]]), left = all.map((_, k) => k).filter((k) => !inHole(all[k]));
  log(`openings ${json(holes)}, moved ${by}: ${json(then.slice(0, 2))}, was ${json(first.slice(0, 2))}`);
  if (left.some((k) => now[k].length > 1 && now[k].length > was[k].length)) fault('twice');
  if (left.some((k) => now[k].some((id) => !was[k].includes(id)))) fault('another Area');
  if (left.some((k) => was[k].length && !now[k].length)) fault('lost');
  const again = state(await scene(...next, o.saved()))[0];
  if (!same(again, then[0])) fault('opened again', json(again));
  await o.replace(...before);
  if (!same(state(o), first)) return fault('back', json(state(o)));
  while (back.length) { const x = back.pop(); o.undo(); if (!same(state(o), x)) return fault('Undo', `${json(state(o))}, was ${json(x)}`); }
}

/** Openings from wall to wall, or as wide as a Zone, over clicks, shapes and lines there; one more step after it, and Undo of that. Place by place. */
async function across(i, { log, fault }) {
  const { rnd, pick } = dice(61 + i * 7919), kind = i % 3, walls = kind === 1 ? [] : pick([[3, 7], [2, 6.5], [4]]), a = round1(0.5 + rnd() * 3), b = round1(a + 3 + rnd() * 3), zs = kind === 0 ? [] : [[a, b, -1, pick([11, 11, 8.3])]], how = { by: walls.length ? 'elements' : null, split: kind > 0 && rnd() < 0.3 };
  const before = [standing(slab, walls), zonesAt(zs)], o = await scene(...before), all = places(0.31, 0.33), mid = kind ? (a + b) / 2 : (walls[0] + (walls[1] ?? 10)) / 2;
  log(`walls ${walls}, Zones ${json(zs)}, ${json(how)}`);
  const throwOne = (does, isFirst) => { const x = round1(rnd() * 7), z = round1(rnd() * 7), s = round1(1 + rnd() * 8); return { does, q: isFirst ? [mid + 0.013, 0.13 + rnd() * 9.7] : [0.13 + rnd() * 9.7, 0.13 + rnd() * 9.7], ring: [x, z, inside(x + 1 + rnd() * 5), inside(z + 1 + rnd() * 5)], line: rnd() < 0.5 ? [[s, -1], [s, 11]] : [[-1, s], [11, s]] }; };
  const run = ({ does, q, ring, line }) => { const said = does === 'click' ? o.click(...q, how) : does === 'draw' ? o.draw([(ring[0] + ring[2]) / 2 + 0.013, (ring[1] + ring[3]) / 2 + 0.017], [rect(...ring)], how) : o.items.size ? o.lines(o.items.marks.at(-1).id, [line]) : ''; log(`${does} ${json({ click: q, draw: ring, lines: line }[does])}: ${said}`); };
  for (let k = 0, many = 1 + Math.floor(rnd() * 4); k < many; k++) run(throwOne(k ? pick(['click', 'draw', 'draw', 'lines']) : pick(['click', 'click', 'draw']), !k));
  if (!o.items.size) return false;
  o.set({ [keyOf(o.items.marks[0])]: 20 });
  const x0 = Math.max(0.05, (kind ? a : walls[0]) - pick([0, 0.3, 0.05])), x1 = Math.min(9.95, (kind ? b : walls[1] ?? 9.7) + pick([0.2, 0.3, 0.5])), z0 = round1(1 + rnd() * 6), by = rnd() < 0.5 ? [0, 0] : [round1(rnd() * 8 - 4), round1(rnd() * 8 - 4)];
  const holes = [[x0, z0, x1, round1(z0 + 0.4 + rnd() * 2)], ...(rnd() < 0.3 && z0 > 2 ? [[x0, 0.3, x1, 1.2]] : [])], next = [standing(slabAt(by, holes), walls, by), zonesAt(zs, by)], inHole = under(holes), at = ([x, z]) => [x + by[0], z + by[1]];
  const was = having(o, all), first = state(o), kg = o.kg();
  await o.replace(...next);
  const now = having(o, all, at), then = state(o), left = all.map((_, k) => k).filter((k) => !inHole(all[k]));
  log(`openings ${json(holes)}, moved ${by}: ${json(then.slice(0, 2))}, was ${json(first.slice(0, 2))}`);
  if (left.some((k) => now[k].length > 1 && now[k].length > was[k].length)) fault('twice');
  if (left.some((k) => now[k].length < 2 && now[k].join() !== was[k].join())) fault('another Area');
  if (Math.abs(o.kg() - kg) > 1e-3 && !o.lost().length) fault('kg', `${kg} -> ${o.kg()}`);
  const again = state(await scene(...next, o.saved()));
  if (!same(again, then)) fault('opened again', json(again));
  if (!by[0] && !by[1]) {
    const list = o.areas.list, does = pick(['draw', 'lines']);
    run(throwOne(does));
    if (o.areas.list !== list) {
      const later = having(o, all, at);
      if (does === 'draw' && all.some((_, k) => now[k].length && !later[k].length)) fault('lost by a shape');
      if (later.some((x, k) => x.length > 1 && now[k].length < 2)) fault('twice after a step');
      o.undo();
      if (!same(state(o), then)) fault('Undo', json(state(o)));
    }
  }
  await o.replace(...before);
  if (!same(state(o), first)) fault('back', json(state(o)));
}

/** A strip or a shape cut in two by an opening, then five steps with it: no place twice, none lost by a shape, the kg kept by steps that take nothing off; opened again after each; Undo of each, and of the version. */
async function after(i, { log, fault }) {
  const { rnd, pick } = dice(31 + i * 7919), walls = pick([[], [], [5.8], [3, 7]]), zs = pick([[], [], ZONES[0], ZONES[1]]), how = { by: walls.length && rnd() < 0.6 ? 'elements' : null, split: zs.length > 0 && rnd() < 0.7 };
  const before = [standing(slab, walls), zonesAt(zs)], o = await scene(...before), all = places(0.31, 0.33);
  const isStrip = rnd() < 0.5, u = round1(1 + rnd() * 5), w = round1(1.5 + rnd() * 2.5), x0 = round1(1 + rnd() * 2), its = [4.6, u + 0.1];
  if (isStrip) { o.click(5, 0.4, how); if (o.areas.list.length) o.lines('a1', [[[0, u], [10, u]], [[0, u + w], [10, u + w]]]); } else { o.draw(its, [rect(x0, u, round1(x0 + 4 + rnd() * 3), u + w)], how); if (rnd() < 0.7) o.click(0.3, 0.3, how); }
  const id0 = having(o, [its])[0].find((id) => isStrip || o.areas.get(id).shape);
  if (!id0) return false;
  if (rnd() < 0.7) o.set({ [`slab#${id0}`]: 20 });
  const other = rnd() < 0.4 && o.areas.list.find((a) => a.id !== id0);
  if (other) o.set({ [`slab#${other.id}`]: 7 });
  const h0 = round2(3.3 + rnd() * 1.2), by = rnd() < 0.5 ? [0, 0] : [round1(rnd() * 12 - 6), round1(rnd() * 12 - 6)], hole = [h0, Math.max(0.1, u - 0.3), round2(h0 + 0.3 + rnd()), Math.min(9.9, u + w + 0.4)], next = [standing(slabAt(by, [hole]), walls, by), zonesAt(zs, by)];
  const first = state(o), at = ([x, z]) => [x + by[0], z + by[1]], has = () => having(o, all, at), back = [];
  await o.replace(...next);
  log(`walls ${walls}, Zones ${json(zs)}, ${json(how)}: ${isStrip ? 'a strip' : 'a shape'} from z ${u} to ${round1(u + w)}, opening ${json(hole)}, moved ${by}: ${json(o.now())}`);
  if (!o.areas.list.some((a) => a.also)) return false;   // (not in two)
  if (twice(has())) return fault('twice');
  for (let k = 0; k < 5; k++) {
    const does = pick(['draw', 'draw', 'lines', 'full', 'by', 'whole', 'split', 'click', 'again']), ids = idsOf(o), id = rnd() < 0.6 && ids.includes(id0) ? id0 : pick(ids), rec = id && o.areas.get(id);
    if (!id) break;
    const x = round1(rnd() * 7), z = round1(rnd() * 7), ring = rect(x, z, round1(x + 0.7 + rnd() * 2.2), round1(z + 0.7 + rnd() * 2.2)), q = at([0.13 + rnd() * 9.7, 0.13 + rnd() * 9.7]), line = [[0, round1(1 + rnd() * 8)], [10, round1(1 + rnd() * 8)]].map(at);
    if ((does === 'by' && (!walls.length || rec.by)) || (['whole', 'split'].includes(does) && !zs.length) || (does === 'again' && !rec.cut)) continue;
    const was = state(o), list = o.areas.list, kg = o.kg(), had = has(), drawn = ring.map(at);
    const said = {
      draw: () => o.draw(at([(ring[0][0] + ring[1][0]) / 2 + 0.003, (ring[0][1] + ring[2][1]) / 2 + 0.003]), [drawn], how), lines: () => o.lines(id, [rec.shape ? drawn : line]), full: () => o.full(id), by: () => o.by(id), whole: () => o.whole(id), split: () => o.split(id), click: () => o.click(...q, how),
      again: () => o.lines(id, rec.cut.map((l) => l.points.map(([a, b]) => [a, -b]))),   // Finish with the lines as they are
    }[does](), now = has();
    log(`${does} ${id} ${does === 'draw' || (does === 'lines' && rec.shape) ? json(drawn) : does === 'lines' ? json(line) : does === 'click' ? q : ''}: ${said}\n      ${json(o.now())}, not counted ${o.lost()}`);
    if (twice(now) && !twice(had)) return fault(`twice (${does})`);
    if (does === 'again' && !same(state(o).slice(0, 2), was.slice(0, 2))) return fault('Finish with nothing changed', json(was[0]));
    if (does === 'draw' && had.some((x, s) => x.length && !now[s].length)) return fault('lost by a shape');
    if (['draw', 'full', 'split', 'again'].includes(does) && Math.abs(o.kg() - kg) > 1e-3) return fault(`kg (${does})`, `${kg} -> ${o.kg()}`);
    const again = state(await scene(...next, o.saved()));
    if (!same(again.slice(0, 2), state(o).slice(0, 2))) return fault(`opened again (${does})`, json(again.slice(0, 2)));
    if (o.areas.list !== list) back.push(was);
  }
  while (back.length) { const was = back.pop(); o.undo(); if (!same(was, state(o))) return fault('Undo', `${json(state(o))}, was ${json(was)}`); }
  await o.replace(...before);
  if (!same(first, state(o))) fault('back', json(state(o)));
}

/** A band (a shape, or two lines) from edge to edge, one side of it taken off or not; then three versions, longer at either end or wider, with openings across the band, also over its old end; turned from the start. Each place, and the m², by hand: in the band, on the one side of it, or on the other. */
async function band(i, { log, fault }) {
  const { rnd, pick } = dice(41 + i * 7919), deg = pick([0, 0, 30, 45, -20, 70]), at = pose([deg, 0, 0]), W = pick([6, 8, 10]);
  const a = round1(1 + rnd() * (W - 4)), b = round1(a + 0.8 + rnd() * 1.6), isShape = rnd() < 0.7, past = isShape && rnd() < 0.25 ? 0.4 : 0, isOff = rnd() < 0.7, before = [plate(at, [0, 0, 10, W])], o = await scene(before);
  log(`turned ${deg}, 10 x ${W}, ${isShape ? 'a shape' : 'lines'} from ${a} to ${b}${past ? ', past the edges' : ''}${isOff ? ', the far side taken off' : ''}`);
  o.click(...at([5, 0.4]), ALL);
  if (isShape) o.draw(at([5, a + 0.1]), [rect(-past, a, 10 + past, b).map(at)], ALL); else o.lines('a1', [[[0, a], [10, a]].map(at), [[0, b], [10, b]].map(at)]);
  if (isOff) o.click(...at([5, W - 0.3]), ALL);
  const [near, its, far] = having(o, [[5, 0.4], [5, a + 0.1], [5, W - 0.3]], at).map((x) => x[0] ?? null);
  o.set({ [`slab#${its}`]: 9 });
  const first = state(o);
  let e = [0, 0, 10, W];
  for (let k = 0; k < 3; k++) {
    e = [rnd() < 0.4 ? round1(e[0] - rnd() * 2) : e[0], e[1], rnd() < 0.6 ? round1(e[2] + rnd() * 3) : e[2], rnd() < 0.2 ? round1(e[3] + rnd()) : e[3]];
    const holes = [1 + rnd() * 3, 5.5 + rnd() * 2, 9.4 + rnd() * 0.4].flatMap((x) => { const wide = 0.4 + rnd() * 0.8; return rnd() < 0.5 && x + wide < e[2] - 0.1 ? [[x, Math.max(e[1] + 0.05, a - 0.3 - rnd() * 0.5), x + wide, Math.min(e[3] - 0.05, b + 0.3 + rnd() * 0.5)]] : []; });
    const v = [plate(at, e, holes)], inHole = under(holes), all = places(0.37, 0.31, e).filter((q) => !inHole(q) && Math.abs(q[1] - a) > 0.02 && Math.abs(q[1] - b) > 0.02);
    await o.replace(v);
    log(`version ${e}, openings ${json(holes.map((h) => h.map(round2)))}: ${json(o.now())}, not counted ${o.lost()}`);
    const off = having(o, all, at).filter((ids, j) => { const should = all[j][1] < a ? near : all[j][1] < b ? its : far; return ids.length > 1 || (ids[0] ?? null) !== should; }).length;
    if (off) return fault('place', `${off} of ${all.length}; ${[near, its, far]}`);
    for (const [id, from, to] of [[near, e[1], a], [its, a, b], [far, b, e[3]]]) {
      const right = (e[2] - e[0]) * (to - from) - holes.reduce((n, [x0, z0, x1, z1]) => n + (x1 - x0) * Math.max(0, Math.min(z1, to) - Math.max(z0, from)), 0);
      if (id && Math.abs(net(o, id) - right) > 1e-3) fault('m²', `${id} ${net(o, id)}, right ${right}`);
    }
    if (Math.abs(o.kg() - 9) > 1e-3) fault('kg', `${o.kg()}`);
    const again = state(await scene(v, [], o.saved()));
    if (!same(again, state(o))) fault('opened again', json(again));
  }
  await o.replace(before);
  if (!same(state(o), first)) fault('back', json(state(o)));
}

/** A slab turned, walls with it, between steps and versions that make it longer or give it an opening, beside a twin that never turns: the same Areas, m², kg at the same places of it. */
async function turns(i, { log, fault }) {
  const { rnd, pick } = dice(71 + i * 7919), [W, H] = pick([[10, 8], [10, 10], [8, 8], [12, 5]]), walls = pick([[], [], [4], [3, 6.5]]), how = walls.length && rnd() < 0.7 ? BY : ALL, start = [pick([0, 0, 30]), 0, 0];
  let form = { ends: [0, 0, W, H], holes: [] }, now = start;
  const make = (p) => [plate(pose(p), form.ends, form.holes), ...walls.map((x) => wallOn(pose(p), x, `wall ${x}`, 0, H))], poses = () => [now, start], os = [await scene(make(start)), await scene(make(start))], before = [];
  const both = (run) => os.map((o, j) => run(o, pose(poses()[j])));
  log(`${W} x ${H}, turned ${start[0]}, walls ${walls}, ${json(how)}`);
  let undo = 0;   // (steps that can be taken back: on the page a version comes back before those under it)
  for (let k = 0; k < 12; k++) {
    const id = pick(os[1].areas.list.map((a) => a.id)), does = k < 2 ? pick(['click', 'draw']) : pick(['turn', 'turn', 'turn', 'longer', 'hole', 'click', 'draw', 'lines', 'undo', 'set', 'saved', 'full']), x = round1(0.2 + rnd() * (W - 3.2)), z = round1(0.2 + rnd() * (H - 3.2)), { ends } = form;
    const ring = rnd() < 0.25 ? rect(ends[0], z, ends[2], round1(z + 1.2)) : rect(x, z, round1(x + 0.8 + rnd() * 2), round1(z + 0.8 + rnd() * 2)), q = [x + 0.413, z + 0.377], line = [[ends[0], round1(1 + rnd() * (H - 2))], [ends[2], round1(1 + rnd() * (H - 2))]], kg = 1 + Math.floor(rnd() * 40);
    if (does === 'turn') {
      before.push([form, now]);
      const again = before.length > 2 && rnd() < 0.3 ? pick(before.slice(0, -1).filter(([f]) => f === form)) : null, was = now;
      now = again ? again[1] : [now[0] + pick([5, 20, 45, 90, 90, 180, -33]), round1(rnd() * 20 - 10), round1(rnd() * 20 - 10)];
      if (rnd() < 0.33) { const [p, r] = [pose(was), pose([now[0], 0, 0])].map((f) => f([W / 2, H / 2])); now = [now[0], p[0] - r[0], p[1] - r[1]]; }   // about its middle
      undo = 0;
      await os[0].replace(make(now));
      log(`turned to ${now.map((v) => +v.toFixed(3))}`);
    } else if (does === 'longer' || does === 'hole') {
      before.push([form, now]);
      form = does === 'hole' ? { ...form, holes: form.holes.length ? [] : [[x, z, round1(x + 0.7 + rnd()), round1(z + 0.7 + rnd())]] } : { ...form, ends: rnd() < 0.3 && ends[2] > W ? [0, 0, W, H] : [ends[0], ends[1], round1(ends[2] + 1 + rnd() * 2), ends[3]] };
      undo = 0;
      for (const [j, p] of poses().entries()) await os[j].replace(make(p));
      log(`${does}: ${json(form)}`);
    } else if (does === 'saved') { for (const [j, p] of poses().entries()) os[j] = await scene(make(p), [], os[j].saved()); undo = 0; log('opened again'); } else if (does === 'undo') { if (!undo) continue; undo--; for (const o of os) o.undo(); log('Undo'); } else {
      if (!id && ['lines', 'set', 'full'].includes(does)) continue;
      const { list } = os[1].areas, isShape = id && os[1].areas.get(id).shape;
      const said = both((o, t) => ({ click: () => o.click(...t(q), how), draw: () => o.draw(t(q), [ring.map(t)], how), lines: () => o.lines(id, [(isShape ? ring : line).map(t)]), full: () => o.full(id), set: () => o.set({ [`slab#${id}`]: kg }) })[does]());
      if (os[1].areas.list !== list) undo++;
      log(`${does} ${{ click: q, draw: json(ring), lines: `${id} ${json(isShape ? ring : line)}`, set: `${id} ${kg} kg` }[does] ?? id}: ${said[1] ?? ''}`);
    }
    const all = places(0.47, 0.43, form.ends), off = unlike(os, both((o, t) => having(o, all, t)));
    if (off) fault('not as the twin', off);
    if (off !== '') return;
  }
}

/** A slab with a shape, the rest of its top and one of its sides marked; turned (every other case by 90° or 180°), moved or not, and changed in one version, beside a twin changed the same way and not turned. */
async function changed(i, { log, fault }) {
  const { rnd, pick, tenth } = dice(17 + (i >> 1) * 104729), L = tenth(6, 12), W = tenth(4, 9), opening = () => { const x = tenth(0.5, L - 2), z = tenth(0.5, W - 2); return [x, z, x + tenth(0.4, 1.2), z + tenth(0.4, 1.2)]; };
  const old = rnd() < 0.4 ? [opening()] : [], what = pick(['an opening', 'two openings', 'a slot', 'longer', 'the opening gone']), more = opening(), cut = tenth(L / 2, L - 1.5), longer = tenth(0.5, 3);
  const v1 = slabOf([0, 0, L, W], old), v2 = {
    'an opening': () => slabOf([0, 0, L, W], [more]), 'two openings': () => slabOf([0, 0, L, W], [[0.3, 0.3, 0.9, 0.9], [L - 1.1, W - 1.3, L - 0.4, W - 0.4]]), 'a slot': () => inBodies(slabOf([0, 0, cut, W]), slabOf([cut + 0.5, 0, L, W])), longer: () => slabOf([0, 0, L + longer, W], old), 'the opening gone': () => slabOf([0, 0, L, W]),
  }[what]();
  const deg = i % 2 ? pick([90, 180, -90]) : tenth(3, 177) * pick([1, -1]), dx = pick([0, 0, tenth(-9, 9)]), [sx, sz] = [tenth(0.5, 2), tenth(0.5, 1.5)], ring = rect(sx, sz, sx + tenth(0.8, 2), sz + tenth(0.8, 2)), all = places(0.31, 0.29, [0, 0, L, W]);
  log(`${L} x ${W}, openings ${json(old)}, a shape ${json(ring)}; then ${what}${what === 'an opening' ? ` ${json(more)}` : what === 'a slot' ? ` at ${cut}` : what === 'longer' ? ` by ${longer}` : ''}, turned ${deg}, moved ${dx}`);
  const [twin, it] = await Promise.all([[0, 0], [deg, dx]].map(async ([by, along]) => {
    const o = await scene([v1]);
    o.draw([ring[0][0] + 0.11, ring[0][1] + 0.13], [ring], ALL); o.click(L - 0.21, W - 0.17, ALL); o.clickAt([L / 2 + 0.03, 1, 0], [0, 0, -1], ALL);
    await o.replace([put(v2, by, along)]);
    return { m2: Object.fromEntries(o.now().map(([id, m2]) => [id, m2])), lost: o.lost(), has: having(o, all, ([x, z]) => { const [X, , Z] = goes(by, along)([x, 2, z]); return [X, Z]; }).map(String) };
  }));
  const place = it.has.filter((ids, j) => ids !== twin.has[j]).length, said = `not turned ${json(twin.m2)}, turned ${json(it.m2)}, not counted ${it.lost}`;
  if (['a1', 'a2', 'a3'].some((id) => Math.abs((it.m2[id] ?? 0) - (twin.m2[id] ?? 0)) > 0.02)) fault('m²', said);
  if (place > 3) fault('place', `${place} of ${all.length}: ${said}`);   // (a few are on an edge, turned)
}

/**
 * Which sides of rectangles on the slab of 10 x 10 m go on to its edge when that is farther away (round their neighbours, not by the code that is tested): [[left, top, right, bottom], ...]. One from edge to edge: all of
 * its sides at an edge. One that hangs together with others: a side across from an edge that some of those have (end to end). And its sides in a stretch of the edge between two parts of the slab, or of one of
 * those, that nothing else keeps apart there: others, lines ([[a, b], ...]) or the end of the part (an L, a T, a shape over a band along the edge). whole: where the face begins and ends along x (a Part's, in a Zone); part: the same of the part of it up to a wall. On cells of
 * 10 cm: all that is drawn is in whole ones, but for the lines, which no way from cell to cell crosses.
 */
function goingOn(rects, whole = [0, 10], part = whole, lines = []) {
  const N = 100, [from, to] = part, wide = N / (to - from), cells = rects.map((r) => r.map((v, k) => Math.min(N, Math.max(0, Math.round(k % 2 ? v * 10 : (v - from) * wide))))), touch = rects.map((r) => [r[0] <= whole[0], r[1] <= 0, r[2] >= whole[1], r[3] >= 10]);
  const isAcross = touch.map((t) => (t[0] && t[2]) || (t[1] && t[3])), out = touch.map((t, i) => t.map((x) => x && isAcross[i])), all = rects.map((_, i) => i), alone = all.filter((i) => !isAcross[i]);
  const joined = (list, i) => { const its = new Set([i]); for (const a of its) for (const b of list) { const w = Math.min(rects[a][2], rects[b][2]) - Math.max(rects[a][0], rects[b][0]), h = Math.min(rects[a][3], rects[b][3]) - Math.max(rects[a][1], rects[b][1]); if (w > -1e-6 && h > -1e-6 && w + h > 1e-6) its.add(b); } return [...its]; };
  const has = (i, x, z) => x >= cells[i][0] && x < cells[i][2] && z >= cells[i][1] && z < cells[i][3];
  const at = ([x, z]) => [from + (x + 0.5137) / wide, (z + 0.4871) / 10], side = ([a, b], q) => (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]), isCrossed = (p, q) => lines.some((l) => side(l, p) * side(l, q) < 0 && side([p, q], l[0]) * side([p, q], l[1]) <= 0);
  // end to end: whether some have cells at the edge across
  for (const i of alone) { const its = joined(alone, i); if (its.length > 1) for (const k of [0, 1, 2, 3]) if (touch[i][k] && its.some((j) => touch[j][(k + 2) % 4])) out[i][k] = true; }
  // the cells round the part, one after the other: [x, z, which side they are at], those in the corners at both
  const steps = [...Array(N).keys()], round = [...steps.map((k) => [k, 0, 1]), ...steps.map((k) => [N - 1, k, 2]), ...steps.map((k) => [N - 1 - k, N - 1, 3]), ...steps.map((k) => [0, N - 1 - k, 0])];
  const isEdge = [part[0] <= whole[0], true, part[1] >= whole[1], true], done = new Set();
  for (const i of all) {
    if (done.has(i)) continue;
    const its = joined(all, i);
    its.forEach((j) => done.add(j));
    if (its.every((j) => rects[j][2] <= from || rects[j][0] >= to)) continue;
    // the parts all of them and the lines cut it into, as far as they are at its edge
    const no = new Int32Array(N * N), over = (x, z) => its.filter((j) => has(j, x, z)).join(), isIn = (x, z) => x >= 0 && z >= 0 && x < N && z < N;
    let n = 0;
    for (const [x, z] of round) if (!no[x * N + z]) { const todo = [[x, z]], own = over(x, z); no[x * N + z] = ++n; while (todo.length) { const [a, b] = todo.pop(); for (const [c, d] of [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]]) if (isIn(c, d) && !no[c * N + d] && over(c, d) === own && !isCrossed(at([a, b]), at([c, d]))) { no[c * N + d] = n; todo.push([c, d]); } } }
    /** Whether a line ends between two cells of a stretch: it goes on by itself. */
    const isHeld = (run) => lines.some((l) => l.some((q) => run.some(([x, z, o]) => { const [u, v] = [(q[0] - from) * wide, q[1] * 10]; return (o % 2 ? Math.abs(v - (o === 1 ? 0 : N)) < 0.1 && u >= x - 0.01 && u <= x + 1.01 : isEdge[o] && Math.abs(u - (o ? N : 0)) < 0.1 && v >= z - 0.01 && v <= z + 1.01); })));
    // two of them that would meet past the old edge, as nothing that goes on there lies between: what is there goes on
    for (let isMore = true; isMore;) {
      isMore = false;
      const past = round.map(([x, z, o]) => its.filter((j) => has(j, x, z) && out[j][o]).join()), isDone = round.map(([x, z], k) => past[k] === over(x, z)), first = isDone.indexOf(true);
      for (let k = first, last = first; first >= 0 && k <= first + round.length; k++) {
        const m = k % round.length;
        if (!isDone[m] && past[m] === past[last % round.length]) continue;
        if (isDone[m] && past[m] === past[last % round.length] && k > last + 1) {
          const run = Array.from({ length: k - last - 1 }, (_, i_) => round[(last + 1 + i_) % round.length]), [a, b] = [round[last % round.length], round[m]];
          if (no[a[0] * N + a[1]] !== no[b[0] * N + b[1]] && !isHeld(run)) for (const j of its) for (const o of [0, 1, 2, 3]) if (isEdge[o] && touch[j][o] && !out[j][o] && run.some(([x, z, c]) => c === o && has(j, x, z))) { out[j][o] = true; isMore = true; }
        }
        for (last = k; !isDone[last % round.length] && last < first + round.length;) last++;
        k = last;
      }
    }
  }
  return out;
}

/** Lines from edge to edge, bands, corners and shapes on a slab, on Parts and between Elements; then longer at any of its edges, and moved: as on a slab that was so long from the start, its lines and bands drawn on to its edge. */
async function longer(i, { log, fault }) {
  const { rnd, pick, tenth } = dice(13 + i * 7919), grow = [0, 0, 0, 0].map(() => (rnd() < 0.4 ? tenth(0.5, 3) : 0));
  if (!grow.some(Boolean)) grow[2] = 1;
  const go = rnd() < 0.4 ? [tenth(-8, 8), tenth(-8, 8)] : [0, 0], end = [go[0] - grow[0], go[1] - grow[1], 10 + go[0] + grow[2], 10 + go[1] + grow[3]];
  // far: how far what is drawn goes; room: the newer slab, as seen from the older one
  const far = wentWith(TOP, end), room = [end[0] - far[0], end[1] - far[1], end[2] - far[0], end[3] - far[1]];
  const edge = () => { const s = tenth(0.4, 9.6); return pick([[0, s], [10, s], [s, 0], [s, 10]]); }, isOn = (v) => v === 0 || v === 10, isAlong = (a, b) => [0, 1].some((k) => a[k] === b[k] && isOn(a[k]));
  const line = () => { for (;;) { const a = edge(), b = edge(); if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) > 3 && !isAlong(a, b)) return rnd() < 0.5 ? [a, isOn(a[0]) ? [10 - a[0], a[1]] : [a[0], 10 - a[1]]] : [a, b]; } };
  const lines = Array.from({ length: rnd() < 0.5 ? 1 : 2 }, line), wallAt = rnd() < 0.25 ? tenth(2, 8) : null, zones = rnd() < 0.25 ? [[-1, 5, -4, 14]] : [], how = { by: wallAt != null && rnd() < 0.5 ? 'elements' : null, split: zones.length > 0 && rnd() < 0.6 };
  const past = () => (rnd() < 0.2 ? 0.3 : 0), spot = () => [tenth(0.3, 9.7) + 0.013, tenth(0.3, 9.7) + 0.017];
  const band = () => { const s = tenth(0.5, 7), w = tenth(0.6, 2.4), k = rnd(), [a, b] = k < 0.6 ? [s, round1(s + w)] : k < 0.8 ? [-past(), w] : [round1(10 - w), 10 + past()]; return rnd() < 0.5 ? [-past(), a, 10 + past(), b] : [a, -past(), b, 10 + past()]; };
  const corner = () => { const w = tenth(1, 4), h = tenth(1, 4), p = rnd() < 0.5, q = rnd() < 0.5; return [p ? 0 : round1(10 - w), q ? 0 : round1(10 - h), p ? w : 10, q ? h : 10]; };
  const at = ([x, z]) => { const [w, h] = [tenth(0.6, 2), tenth(0.6, 2)], out = rnd() < 0.15 ? 0.3 : 0, side = (v, s) => (v === 0 ? [-out, 2 * s] : v === 10 ? [10 - 2 * s, 10 + out] : [Math.max(0, v - s), Math.min(10, v + s)]).map(round1), [x0, x1] = side(x, w), [z0, z1] = side(z, h); return [x0, z0, x1, z1]; };
  const steps = [['click', spot()], ...(rnd() < 0.5 ? [['lines', lines]] : []), ['draw', rnd() < 0.75 ? band() : corner()]];
  for (let k = 1 + Math.floor(rnd() * 5); k > 0; k--) { const a = rnd(); steps.push(a < 0.55 ? ['draw', rnd() < 0.3 ? band() : at(rnd() < 0.8 ? pick(lines.flat()) : edge())] : a < 0.85 ? ['click', spot()] : ['undo']); }
  const later = Array.from({ length: Math.floor(rnd() * 3) }, () => (rnd() < 0.4 ? ['draw', at(rnd() < 0.5 ? pick(lines.flat()) : edge())] : ['click', spot()]));
  /** The end b of a line from a, on to the longer slab's edge. */
  const onTo = (a, b) => { const d = [b[0] - a[0], b[1] - a[1]], t = Math.min(...[0, 1].filter((k) => Math.abs(d[k]) > 1e-9).map((k) => (room[d[k] > 0 ? k + 2 : k] - b[k]) / d[k])); return t > 0 ? [b[0] + t * d[0], b[1] + t * d[1]] : b; };
  /** One step; isRef: on the slab that was so long from the start. */
  const ons = new Map();   // what is drawn -> which of its sides go on, with what the Areas there are have drawn beside it (what was taken off with all its Areas is not there)
  const isDrawn = (x, l) => l.closed && [x[0], x[1], x[2], x[3]].every((v, k) => Math.abs(v - Math[k < 2 ? 'min' : 'max'](...l.points.map((p) => (k % 2 ? -p[1] : p[0])))) < 1e-3);
  const run = (o, [does, x], [dx, dz], isRef, isLater = false) => {
    const there = ([a, b]) => [a + dx, b + dz];
    if (does === 'undo') return o.undo();
    if (does === 'click') return o.click(...there(x), how);
    if (does === 'lines') return o.areas.list.length ? o.lines('a1', x.map(([a, b]) => (isRef ? [onTo(b, a), onTo(a, b)] : [a, b]).map(there))) : '';
    const goes = isRef && !isLater ? ons.get(x) : null, r = x.map((v, k) => (goes?.[k] ? Math[k < 2 ? 'min' : 'max'](v, room[k]) : v));
    return o.draw(there([Math.min(9.99, Math.max(0.01, x[0] + 0.093)), Math.min(9.99, Math.max(0.01, x[1] + 0.087))]), [rect(...r).map(there)], how);
  };
  const solids = (ends, [dx, dz]) => [slabOf(ends), ...(wallAt == null ? [] : [wallOn(([x, z]) => [x + dx, z + dz], wallAt, 'wall', -4, 14)])];
  const now = [solids(TOP, [0, 0]), zonesAt(zones)], next = [solids(end, far), zonesAt(zones, far)], o = await scene(...now), ref = await scene(...next), all = places(0.37, 0.39, room);
  log(`the slab from ${TOP} to ${end.map(round1)}${wallAt == null ? '' : `, a wall at ${wallAt}`}, Zones ${json(zones)}, ${json(how)}`);
  for (const s of steps) log(`${s[0]} ${json(s[1] ?? '')}: ${run(o, s, [0, 0], false)}`);
  for (const { cut, part, by } of o.areas.list) {
    if (!cut) continue;
    const whole = part == null ? [0, 10] : part ? [0, 5] : [5, 10], open = cut.filter((l) => !l.closed).flatMap((l) => l.points.slice(1).map((q, k) => [l.points[k], q].map((p) => [p[0], -p[1]])));
    const parts = by && wallAt != null ? [[whole[0], Math.min(whole[1], wallAt)], [Math.max(whole[0], round1(wallAt + 0.2)), whole[1]]].filter(([u, v]) => v - u > 0.01) : [whole], its = steps.filter(([does, x]) => does === 'draw' && cut.some((l) => isDrawn(x, l)) && x[0] < whole[1] && x[2] > whole[0]).map(([, x]) => x);
    for (const its_ of parts) goingOn(its, whole, its_, open).forEach((on, i) => ons.set(its[i], on.map((v, k) => v || !!ons.get(its[i])?.[k])));
  }
  for (const s of steps) run(ref, s, far, true);
  /** How many places are not in the same piece as on that slab, whatever the pieces are called there; the m² that are too much. A piece there that is all beside the older slab may be anyone's here, or no one's. */
  const compare = (isBefore = false) => {
    const [A, B] = [o, ref].map((x) => having(x, all, ([u, v]) => (isBefore && x === o ? [u, v] : [u + far[0], v + far[1]]))), isOld = ([u, v]) => u > 0 && u < 10 && v > 0 && v < 10, inOld = new Set(B.flatMap((ids, k) => (isOld(all[k]) ? ids : []))), pairs = new Map(), to = new Map(), of = new Map();
    let off = 0, more = 0, beside = 0;
    A.forEach((ids, k) => {
      const its = B[k];
      if (isBefore && !isOld(all[k])) return;
      if (ids.length < 2 && its.length === 1 && !inOld.has(its[0])) { beside++; return; }
      if (ids.length !== its.length) { off++; if (ids.length > its.length) more++; } else if (ids.length) pairs.set(`${its[0]}>${ids[0]}`, (pairs.get(`${its[0]}>${ids[0]}`) ?? 0) + 1);
    });
    for (const [key, n] of [...pairs].sort((x, y) => y[1] - x[1])) { const [b, a] = key.split('>'); if (to.has(b) || of.has(a)) off += n; else { to.set(b, a); of.set(a, b); } }
    return { off, more, beside };
  };
  if (compare(true).off) return false;   // (a step went another way there: a corner that is none on the longer one)
  const first = state(o), sum = (x) => x.now().reduce((n, [, m2]) => n + m2, 0);
  await o.replace(...next);
  const got = state(o), { off, more, beside } = compare(), isClear = !off && !beside && !o.lost().length;
  log(`longer: ${json(got.slice(0, 2))}, so long from the start: ${json(state(ref).slice(0, 2))}`);
  if (off) fault(more ? 'too much' : 'place', `${off} of ${all.length} places, ${(sum(o) - sum(ref)).toFixed(2)} m² too much`);
  const again = state(await scene(...next, o.saved()));
  if (!same(again.slice(0, 2), got.slice(0, 2), 0.031)) fault('opened again', json(again.slice(0, 2)));
  let taken = 0;
  for (const s of later) { const { list } = o.areas; log(`later ${s[0]} ${json(s[1])}: ${run(o, s, far, false)}`); run(ref, s, far, true, true); if (o.areas.list !== list) taken++; if (isClear && compare().off) { fault('later'); break; } }
  for (; taken; taken--) o.undo();
  if (!same(state(o).slice(0, 2), got.slice(0, 2), 0.031)) fault('Undo', json(state(o).slice(0, 2)));
  await o.replace(...now);
  if (!same(state(o).slice(0, 2), first.slice(0, 2), 0.031)) fault('back', json(state(o).slice(0, 2)));
}

/** One thing done to the Areas of a slab: how (as thrown), told in the slab's own places ([x, z]); at puts such a place where it is now. null: Cut by elements where nothing stands against that face, which throws (issue 45): there is nothing more to learn then. */
const doStep = (o, { what, id, q, ring, line, kg }, how, at) => ({
  click: () => o.click(...at(q), how), draw: () => o.draw(at(q), [ring.map(at)], how), lines: () => o.lines(id, [(o.areas.get(id).shape ? ring : line).map(at)]), full: () => o.full(id), whole: () => o.whole(id), split: () => o.split(id),
  by: () => { try { return o.by(id); } catch (e) { if (/reading 'outline'/.test(e.message)) return null; throw e; } },
  set: () => o.set({ [`slab${o.areas.get(id).part != null ? `~${o.areas.get(id).part}` : ''}#${id}`]: kg }),
})[what]();
const throwStep = ({ rnd, pick }, what, o) => { const x = round1(rnd() * 8), z = round1(rnd() * 8); return { what, id: pick(idsOf(o)), q: [0.0313 + rnd() * 9.9, 0.0333 + rnd() * 9.9], ring: rect(x, z, inside(x + 0.5 + rnd() * 4), inside(z + 0.5 + rnd() * 4)), line: [[0, round1(1 + rnd() * 8)], [10, round1(1 + rnd() * 8)]], kg: 1 + Math.floor(rnd() * 50) }; };
/** Whether a step can be done: on an Area, by Elements or Zones that are there. Cut by elements only for one still as it was clicked: which piece it keeps is by its point, and one made by lines has its point by a hair. */
const canDo = (o, { what, id }, walls, zs) => !((!id && ['lines', 'full', 'by', 'set', 'whole', 'split'].includes(what)) || (what === 'by' && (!walls.length || o.areas.get(id).cut)) || (['whole', 'split'].includes(what) && !zs.length));
const told = ({ what, id, q, ring, line, kg }) => `${what} ${id ?? ''} ${what === 'click' ? q.map(round2) : what === 'draw' ? `${q.map(round2)} ${json(ring)}` : what === 'lines' ? `${json(ring)} or ${json(line)}` : what === 'set' ? kg : ''}`;

/** A dozen steps with newer versions in between, all of it moved (slab, walls, Zones; an opening comes and goes), beside a twin that always stood there: the same after each. The slab is turned from the start, the twin is not. */
async function along(i, { log, fault }) {
  const d = dice(5 + i * 7919), { rnd, pick } = d, way = i % 4, walls = way & 1 ? pick([[5.8], [3, 7]]) : [], zs = way & 2 ? pick([...ZONES, [[-1, 7, 4, 11]]]) : [], split = zs.length > 0 && rnd() < 0.6, how = { by: walls.length && rnd() < 0.7 ? 'elements' : null, split };
  const deg = zs.length || rnd() < 0.5 ? 0 : pick([30, 45, 70, -20]);
  let by = [0, 0], hole = null;
  const at = (q) => pose([deg, 0, 0])([q[0] + by[0], q[1] + by[1]]), still = (q) => q, all = places(0.47, 0.53);
  const make = (f) => [plate(f, TOP, hole ? [hole] : []), ...walls.map((x) => wallOn(f, x))];
  const o = await scene(make(at), zonesAt(zs)), twin = await scene(make(still), zonesAt(zs));
  let undo = 0;
  const been = [[0, 0]], check = (what) => { const has = having(o, all, at), off = unlike([o, twin], [has, having(twin, all)]); if (off) fault('not as the twin', off); else if (twice(has)) fault('twice'); return off === ''; };
  log(`turned ${deg}, walls ${walls}, Zones ${json(zs)}, ${json(how)}`);
  for (const what of ['click', 'draw', 'click', 'version', ...Array.from({ length: 8 }, () => pick(['click', 'click', 'draw', 'draw', 'lines', 'lines', 'full', 'by', 'set', 'whole', 'split', 'version', 'version', 'undo', 'saved']))]) {
    if (what === 'version') {
      const far = () => round1(rnd() < 0.5 ? rnd() * 6 - 3 : rnd() * 60 - 30);
      by = rnd() < 0.3 ? pick(been) : [far(), far()]; been.push(by);
      hole = rnd() < 0.4 ? pick([[4, 4, 6, 6], [1, 6, 3, 7.5], [6.2, 0.5, 9.5, 3]]) : null;
      await o.replace(make(at), zonesAt(zs, by)); await twin.replace(make(still), zonesAt(zs)); undo = 0;
      log(`version moved ${by}, opening ${json(hole)}: ${json(o.now())}, not counted ${o.lost()}`);
      if (!check('version')) return;
    } else if (what === 'undo') { if (!undo) continue; undo--; o.undo(); twin.undo(); log('Undo'); if (!check('Undo')) return; } else if (what === 'saved') { const again = await scene(make(at), zonesAt(zs, by), o.saved()); if (!same(state(again), state(o))) return fault('opened again', json(state(again))); } else {
      const step = throwStep(d, what, twin), { list } = twin.areas;
      if (!canDo(o, step, walls, zs) || (hole && ['click', 'draw'].includes(what) && under([hole])(step.q))) continue;
      const there = doStep(o, step, how, at), said = doStep(twin, step, how, still);
      if (said === null || there === null) return;
      log(`${told(step)}: ${there}\n      the twin: ${said}\n      ${json(twin.now())}, not counted ${twin.lost()}`);
      if (twin.areas.list !== list) undo++;
      if (!check(what)) return;
    }
  }
}

/** The slab alone moves in the newer versions, the Zones do not (cases 1, 5, 9 …), nor the walls (2, 6, …), or it gets longer too (3, 7, …). No place twice; without walls and Parts each place has the Area it had, none is gone, no kg lost; back where it was all is as it was there; moved by hand all stays; Undo of all of it, one by one. */
async function alone(i, { log, fault }) {
  const d = dice(5 + i * 7919), { rnd, pick } = d, way = ['plain', 'zones', 'walls', 'longer'][i % 4], walls = way === 'walls' ? pick([[5.8], [3, 7]]) : [], zs = way === 'zones' ? pick([...ZONES, [[-1, 7, 4, 11]]]) : [], split = zs.length > 0 && rnd() < 0.6, how = { by: walls.length && rnd() < 0.7 ? 'elements' : null, split };
  const deg = zs.length || rnd() < 0.5 ? 0 : pick([30, 45, 70, -20]), wide = zs.length > 0 && rnd() < 0.7, zones = zonesAt(zs.map(([a, b, c, e]) => (wide ? [a === -1 ? -60 : a, b === 11 ? 60 : b, c === -1 ? -60 : c, e === 11 ? 60 : e] : [a, b, c, e]))), turned = pose([deg, 0, 0]);
  let ends = TOP, off = [0, 0];   // where the slab is; how far what is drawn went
  const make = (e) => [plate(turned, e), ...walls.map((x) => wallOn(turned, x))], at = ([x, z]) => turned([x + off[0], z + off[1]]), all = places(0.47, 0.53), has = () => having(o, all, at).map(String);
  const o = await scene(make(ends), zones), back = [], been = new Map();
  log(`${way}, turned ${deg}, walls ${walls}, Zones ${json(zs)}${wide ? ' and wide' : ''}, ${json(how)}`);
  const undoOne = async () => { const b = back.pop(); if (b.ends) { await o.replace(make(b.ends), zones); ({ ends, off } = b); } else { o.undo(); been.clear(); } log(`Undo of ${b.what}`); if (!same(state(o), b.was)) { fault('Undo', `${json(state(o))}, was ${json(b.was)}`); return false; } return true; };
  for (const what of ['click', 'draw', 'click', 'version', ...Array.from({ length: 8 }, () => pick(['click', 'click', 'draw', 'draw', 'lines', 'lines', 'full', 'by', 'set', 'whole', 'split', 'version', 'version', 'undo', 'hand', 'saved']))]) {
    const was = state(o), far = () => round1(rnd() < 0.5 ? rnd() * 6 - 3 : rnd() * 60 - 30);
    if (what === 'version') {
      been.set(String(ends), { ends, off, was });
      const again = rnd() < 0.3 ? pick([...been.values()]) : null, grow = way === 'longer' && rnd() < 0.7 ? pick([[0, 0, 3, 0], [-4, 0, 0, 0], [0, 0, 0, 2.5], [-1, 0, 2, 0], [0, -2, 5, 0]]) : [0, 0, 0, 0], by = way === 'longer' && rnd() < 0.5 ? [0, 0] : [far(), far()];
      const now = again ? again.ends : ends.map((v, k) => round1(v + by[k % 2] + grow[k])), had = has(), kg = o.kg(), gone = o.lost().length;
      back.push({ what, was, ends, off });
      await o.replace(make(now), zones);
      const went = wentWith(ends, now);
      ends = now; off = again ? again.off : off.map((v, k) => v + went[k]);
      log(`version at ${now}: ${json(o.now())}, not counted ${o.lost()}`);
      const then = has();
      if (then.some((x) => x.includes(','))) return fault('twice');
      if (again && !same(state(o), again.was)) return fault('there again', `${json(state(o))}, was ${json(again.was)}`);
      // on a Part, not counted though its Zone (or what is in none) has some of the face that no other Area has
      if (zones.some(({ min, max }) => ends[0] < max[0] && ends[2] > min[0] && ends[1] < max[2] && ends[3] > min[2])) for (const a of o.areas.list) {
        if (a.part == null || a.cut || a.by || !o.lost().includes(a.id)) continue;
        const isIn = ([x, z], { min, max }, by) => x > min[0] + by && x < max[0] - by && z > min[2] + by && z < max[2] - by, its = a.part && zones[Number(a.part.slice(1)) - 1];
        const free = all.map(([x, z]) => [x + off[0], z + off[1]]).filter((q, k) => !then[k] && q[0] < ends[2] && q[1] < ends[3] && (its ? isIn(q, its, 0.02) : !zones.some((z) => isIn(q, z, -0.02))));
        if (free.length > 3) return fault('not counted on its Part', `${a.id}, ${free.length} places`);
      }
      if (walls.length || o.areas.list.some((a) => a.part != null || a.not)) continue;
      const isOne = way === 'longer' && o.lost().length > gone;   // (two pieces that are one on a longer slab)
      if (!isOne && o.lost().length > gone) return fault('not counted');
      if (then.some((x, k) => (isOne ? !x !== !had[k] : x !== had[k]))) return fault('another Area');
      if (!zs.length && !isOne && Math.abs(kg - o.kg()) > 1e-3) return fault('kg', `${kg} -> ${o.kg()}`);
    } else if (what === 'undo') { if (back.length && !(await undoOne())) return; } else if (what === 'hand') {
      if (zs.length || walls.length) continue;
      await o.place([far(), round1(rnd() * 4), far()], pick([0, 30, 90, -45])); if (!same(state(o), was)) return fault('moved by hand', json(state(o)));
      await o.place([0, 0, 0], 0); if (!same(state(o), was)) return fault('moved by hand and back', json(state(o)));
    } else if (what === 'saved') { const again = state(await scene(make(ends), zones, o.saved())); if (!same(again, was)) return fault('opened again', json(again)); } else {
      const step = throwStep(d, what, o), { list } = o.areas;
      if (!canDo(o, step, walls, zs)) continue;
      const said = doStep(o, step, how, at);
      if (said === null) return;
      log(`${told(step)}: ${said}\n      ${json(o.now())}, not counted ${o.lost()}`);
      if (what === 'set') { back.length = 0; been.clear(); } else if (o.areas.list !== list) { back.push({ what, was }); been.clear(); }
      if (has().some((x) => x.includes(','))) return fault(`twice (${what})`);
    }
  }
  while (back.length) if (!(await undoOne())) return;
}

/** The slab stays; the walls on it move or go in newer versions, between steps, Zones with or without: as on a twin that stood elsewhere from the start. No place twice, none under a wall for an Area cut by elements, no more m² than there are; the walls back, and the file opened again: the same. */
async function steps(i, { log, fault }) {
  const d = dice(9 + i * 7919), { rnd, pick } = d, zs = pick([[], [], ...ZONES]), how = { by: null, split: zs.length > 0 && rnd() < 0.6 }, there = zs.length ? pose([0, 7.3, -4.1]) : pose([30, 7.3, -4.1]), all = places(0.47, 0.53);
  let walls = pick([[], [5.8], [3, 7]]), done = 0;
  if (walls.length && rnd() < 0.7) how.by = 'elements';
  const make = (at, list) => [plate(at, TOP), ...list.map((x) => wallOn(at, x))], still = (q) => q, zones = [zonesAt(zs), zonesAt(zs, [7.3, -4.1])];
  let o = await scene(make(still, walls), zones[0]), twin = await scene(make(there, walls), zones[1]);
  log(`walls ${walls}, Zones ${json(zs)}, ${json(how)}`);
  for (let k = 0; k < 11; k++) {
    const what = pick(['click', 'click', 'draw', 'draw', 'lines', 'full', 'by', 'set', 'whole', 'split', 'version', 'undo', 'saved']);
    if (what === 'version') {
      const next = rnd() < 0.2 ? [] : walls.map((v) => round1(v + pick([0, 0.6, -1, 1.5]))), was = state(o), old = make(still, walls);
      walls = next;
      await o.replace(make(still, walls)); const then = state(o);
      await o.replace(old); if (!same(state(o), was)) return fault('back', `${json(state(o))}, was ${json(was)}`);
      await o.replace(make(still, walls)); if (!same(state(o), then)) return fault('there again', `${json(state(o))}, was ${json(then)}`);
      await twin.replace(make(there, walls)); done = 0;
      log(`version, walls ${walls}: ${json(o.now())}, not counted ${o.lost()}`);
    } else if (what === 'saved') {
      const was = state(o);
      [o, twin] = [await scene(make(still, walls), zones[0], o.saved()), await scene(make(there, walls), zones[1], twin.saved())]; done = 0;
      if (!same(state(o), was)) return fault('opened again', `${json(state(o))}, was ${json(was)}`);
    } else if (what === 'undo') { if (!done) continue; done--; o.undo(); twin.undo(); log('Undo'); } else {
      const step = throwStep(d, what, o), { list } = o.areas;
      if (!canDo(o, step, walls, zs)) continue;
      const said = doStep(o, step, how, still); doStep(twin, step, how, there);
      if (said === null) return;
      if (o.areas.list !== list) done++;
      log(`${told(step)}: ${said}\n      ${json(o.now())}, not counted ${o.lost()}`);
    }
    const has = having(o, all), off = unlike([o, twin], [has, having(twin, all, there)]);
    if (twice(has)) return fault('twice');
    if (off) return fault('not as the twin', off);
    if (off === null) return;
    if (all.some(([x], j) => walls.some((v) => x > v && x < v + 0.2) && has[j].some((id) => o.areas.get(id).by))) return fault('under a wall');
    if (net(o) > 100.001) return fault('too much', `${net(o)}`);
  }
}

/** Case i of one of them: { tried: whether there was anything to try, faults: [[kind, what]], log }. */
export async function runCase(name, i) {
  const log = [], faults = [];
  let tried = true;
  try { tried = (await RANDOM[name](i, { log: (line) => log.push(line), fault: (kind, what = '') => { faults.push([kind, what]); } })) !== false; } catch (e) { faults.push(['error', e.stack.split('\n').slice(0, 5).join('\n  ')]); }
  return { tried, faults, log };
}
/** The same as text, to look at it. */
export const said = (name, i, { faults, log }) => [`${name} ${i}: ${faults.map((f) => f.join(': ')).join('; ') || 'right'}`, ...log].join('\n    ');

/** Cases of one of them, from one number on, against the list of those known to be wrong (areas-known.mjs): { tried: how many had something to try, wrong: [[case, kind, text]] not on it, right: [[case, kind, issue]] on it that are right now, known: how many on it are wrong still, all: every one that is wrong }. */
export async function runCases(name, from, count) {
  const out = { tried: 0, wrong: [], right: [], known: 0, all: [] };
  for (let i = from; i < from + count; i++) {
    const r = await runCase(name, i), kinds = new Set(r.faults.map(([kind]) => kind));
    if (r.tried) out.tried++;
    for (const kind of kinds) { out.all.push([i, kind]); if (known(name, kind, i)) out.known++; else out.wrong.push([i, kind, said(name, i, r)]); }
    for (const [kind, issue] of listed(name, i)) if (!kinds.has(kind)) out.right.push([i, kind, issue]);
  }
  return out;
}

/** How many cases the long run has of each (areas-long.mjs): those the list in areas-known.mjs is for. */
export const LONG = { layers: 1200, slotsRound: 500, windows: 400, seam: 200, slots: 3000, openings: 3000, across: 3000, after: 2000, band: 2000, turns: 4000, changed: 300, longer: 4000, along: 4000, alone: 3000, steps: 4000 };
export const RANDOM = { layers, slotsRound, windows, seam, slots, openings, across, after, band, turns, changed, longer, along, alone, steps };
