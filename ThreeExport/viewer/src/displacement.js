// How an Element went (CONTEXT.md: Displacement): a newer Version does not say that one was moved, turned or made longer. It is worked out here from its points as they were and as they are,
// and what lay on a face of it (an Area's point, its lines, the way it faces) is brought along: areascene.js. Points only, no page and no three.js.
//
// An Element is given as a body: { key: the same in every Version, of: the Element, made: its shape, another object when that is made anew, parts: () => [{ pos: x, y, z, x, y, z, ..., matrix:
// 16 numbers, column by column }, ...], toOwn: (x, y, z) => where such a point is in its File's own coordinates, [x, y, z] }. All that is asked and answered is in those, z up, metres,
// so an Element stands the same wherever its File is moved.
//
// Outside, how one stood (standing) is a thing to keep and to give back, no more. What is in it is told at standing.

const AXES = [0, 1, 2], XYZ = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const OWN = '';   // a face's key for the axes of the File (standing)
const SAME = 1e-4, AT_END = 2e-3;   // metres: an Element's ends nearer than this to where they were are there still; a face this near to an end of it is on that end
const TURNED = 1e-3, MOST = 20000;   // metres: how far a point may be from where a turn puts it, and how far one goes at least; how many of an Element's points are kept
const rounded = (v, by) => Math.round(v * by) / by;
/** A box's ends from a point c, along the axes. */
const along = ({ min, max }, c) => ({ min: min.map((x, i) => x - c[i]), max: max.map((x, i) => x - c[i]) });
/** Whether all of an Element went the same way, as its two ends say (_boxOf). */
const isMoved = (a, b) => AXES.every((i) => Math.abs(b.min[i] - a.min[i] - (b.max[i] - a.max[i])) < SAME);
/** How one that stood as v was turned since (turnOf's; w: as it stands now), by what any two shapes it had in both say, the last ones first; false: it was not, null: it had no shape in both. */
function turnSince(v, w) {
  let its = null;
  for (const a of [...v.boxes].reverse()) for (const b of [...w.boxes].reverse()) { const turn = turnOf(a, b); if (turn) return turn; its ??= turn; }
  return its;
}
/** Whether an Element stands as it did (two of Displacements.standing's answers): not turned in place either, by its shapes or, where it had none in both, by all its turns. */
function isAlike(v, w) {
  if (v === w) return true;
  if (!AXES.every((i) => Math.abs(v.box.min[i] - w.box.min[i]) < SAME && Math.abs(v.box.max[i] - w.box.max[i]) < SAME)) return false;
  return (turnSince(v, w) ?? !v.rows.every((r, i) => r.every((x, k) => Math.abs(x - w.rows[i][k]) < TURNED))) === false;
}
/** The turn about the vertical that brings some points, [x, y, z] each about their middle, nearest to others, one by one: its rows. */
const turnAbout = (some, others) => {
  let c = 0, s = 0;
  some.forEach((p, i) => { const q = others[i]; c += p[0] * q[0] + p[1] * q[1]; s += p[0] * q[1] - p[1] * q[0]; });
  const l = Math.hypot(c, s) || 1;
  return [[c / l, -s / l, 0], [s / l, c / l, 0], [0, 0, 1]];
};
const putBy = (rows, p) => rows.map((r) => dot(r, p)), isPut = (rows, some, others) => some.every((p, i) => { const q = putBy(rows, p); return Math.hypot(q[0] - others[i][0], q[1] - others[i][1], q[2] - others[i][2]) < TURNED; });
/** Any turn that does it, by two points far from each other: its rows, or null. */
function turnBetween(some, others) {
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
  const most = (size) => some.reduce((best, p, i) => { const l = size(p); return l > best.l ? { l, i } : best; }, { l: 1e-6, i: -1 }).i, i = most((p) => Math.hypot(...p)), k = i < 0 ? -1 : most((p) => Math.hypot(...cross(some[i], p)));
  if (k < 0 || !(Math.hypot(...cross(others[i], others[k])) > 1e-9)) return null;
  const [a, b] = [some, others].map((l) => { const u = unit(l[i]), w = unit(cross(l[i], l[k])); return [u, w, cross(u, w)]; });
  return AXES.map((r) => AXES.map((c) => AXES.reduce((t, j) => t + b[j][r] * a[j][c], 0)));
}
/** The different points of an Element (_boxOf): { points, about their middle, which: of each of its points, as the File has them, the number of its corner, middle, spread }: the same also where its faces are made of other triangles. */
function cornersOf(box) {
  if (box.corners) return box.corners;
  const seen = new Map(), at = (v) => Math.round(v / TURNED), its = [];
  for (const p of box.points) { const k = p.map(at), keys = [0, 1, 2, 3, 4, 5, 6, 7].map((b) => k.map((v, i) => (b >> i) & 1 ? v + (p[i] / TURNED > v ? 1 : -1) : v).join()); let one = null; for (const x of keys) { one = seen.get(x)?.find((q) => Math.hypot(...q.map((v, i) => v - p[i])) < TURNED / 2); if (one) break; } if (!one) seen.set(keys[0], [...(seen.get(keys[0]) ?? []), one = p]); its.push(one); }
  const all = [...seen.values()].flat(), mid = AXES.map((i) => all.reduce((t, p) => t + p[i], 0) / all.length), points = all.map((p) => p.map((v, i) => v - mid[i]));
  const number = new Map(all.map((p, i) => [p, i]));
  return (box.corners = { points, which: its.map((p) => number.get(p)), middle: mid.map((v, i) => v + box.middle[i]), spread: points.reduce((t, p) => t + dot(p, p), 0) / points.length });
}
/** The smallest turn about the vertical that brings some points all onto others, in whatever order they are: its rows, or null. */
function smallestTurn(some, others) {
  const near = new Map(), cell = (p) => p.map((v) => Math.floor(v / (4 * TURNED))), key = (a, b, c) => `${a},${b},${c}`, offOf = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  /** The one of others nearest to p, as far as a turn may be off as it is tried. */
  const at = (p) => {
    const [x, y, z] = cell(p);
    let best = null;
    for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) for (const k of [-1, 0, 1]) for (const q of near.get(key(x + i, y + j, z + k)) ?? []) if (!best || offOf(p, q) < offOf(p, best)) best = q;
    return best && offOf(p, best) < 4 * TURNED ? best : null;
  };
  for (const q of others) if (!at(q) || offOf(at(q), q) > SAME) { const k = key(...cell(q)); near.set(k, [...(near.get(k) ?? []), q]); }
  const round = (p) => Math.hypot(p[0], p[1]), far = some.reduce((a, b) => (round(a) >= round(b) ? a : b)), turns = [];
  for (const q of [...near.values()].flat()) if (Math.abs(q[2] - far[2]) < TURNED && Math.abs(round(q) - round(far)) < TURNED) { const t = Math.atan2(far[0] * q[1] - far[1] * q[0], far[0] * q[0] + far[1] * q[1]); if (!turns.some((x) => Math.abs(x - t) < 1e-9)) turns.push(t); }
  for (const t of turns.sort((a, b) => Math.abs(a) - Math.abs(b) || b - a)) {
    const c = Math.cos(t), s = Math.sin(t), pairs = [];
    if (!some.every((p) => { const q = at([c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]]); if (q) pairs.push(q); return !!q; })) continue;
    const rows = turnAbout(some, pairs);
    if (isPut(rows, some, pairs)) return rows;
  }
  return null;
}
const turnsKnown = new WeakMap();   // a box (_boxOf) -> Map: another -> turnOf's answer
/**
 * How an Element that stood as a stands as b (_boxOf) when it was turned, no more: { rows: the turn's, from, to: its points' middle then and now }; false when it was not; null when it has another shape.
 * The points of a mesh are written in the same order each time a File is made, so each says where it went: also of a square turned by 90 degrees, one that looks as it did. Where that order is
 * another, or the triangles are, the smallest turn about the vertical that has the same look is taken: none for one that looks as it did.
 */
function turnOf(a, b) {
  const known = turnsKnown.get(a) ?? new Map();
  if (!known.has(b)) known.set(b, turnFrom(a, b));
  turnsKnown.set(a, known);
  return known.get(b);
}
/** The same, worked out. */
function turnFrom(a, b) {
  const isLike = (p, q) => p.points.length === q.points.length && Math.abs(p.spread - q.spread) < 1e-4 * p.spread, answer = (rows, p, q) => (isPut(XYZ, p.points, p.points.map((x) => putBy(rows, x))) ? false : { rows, from: p.middle, to: q.middle });
  if (a.many === b.many && isLike(a, b)) {
    const by = turnAbout(a.points, b.points), any = isPut(by, a.points, b.points) ? by : turnBetween(a.points, b.points);
    if (any && isPut(any, a.points, b.points)) return answer(any, a, b);
  }
  if (Math.max(a.many, b.many) > MOST) return null;
  const [p, q] = [cornersOf(a), cornersOf(b)], rows = isLike(p, q) ? smallestTurn(p.points, q.points) : null;
  return rows && answer(rows, p, q);
}
// How much of the corners one way has to bring onto corners of now (of those it had, or of those it has now where these are fewer: openings closed):
const ENOUGH = 0.4;    // to be how it was turned (made longer at one end, half of them)
const MOSTLY = 0.6;    // to say so alone; with fewer all of it has to lie so too (liesSo)
const NEARLY = 0.75;   // the same of one with as many points as far from each other, which may be mirrored, and of one in the very same box
const ALL = 0.95;      // to be how it went where it was not turned and its ends say something else (a curved wall, longer), and to be turned by next to nothing (LITTLE)
const LEAD = 0.2;      // how much more a turn by a right angle has to bring there than no turn
const LITTLE = 0.1;    // m, and rad: a turn no greater, that takes no corner farther, is next to nothing: rather an opening that was moved
const NONE = [];
const PAIRS = 60, FEW = 500, TRIED = 2e5, WAYS = 60, PART = 32, CORNERS = 3200;   // pairs of old corners that are looked for among those of now; all of them, where they are no more than that; how much may be looked at for that; ways tried on all corners, and corners each is tried on first; Elements with more corners than that are not looked at so
const SAID = 0.2;   // of the pairs that say the way said most often: ways said less often than that are not tried
const ALIGNED = 0.005;   // rad: how near an Element has to lie to the way it would after a turn that few of its corners say
const CLEAR = 0.25, SURE = 0.75, SOME = 0.1, KEPT = 0.75;   // how much better one way has to keep the order of the points in the File than another (inOrder): to be taken before a smaller turn; to be sure that it was turned so; to be sure that it was not turned; and how well at least, to be turned in the very same box
/** How long the longest row in a list of numbers is that only goes up. */
function risesIn(list) {
  const ends = [];
  for (const v of list) { let a = 0, b = ends.length; while (a < b) { const m = (a + b) >> 1; if (ends[m] <= v) a = m + 1; else b = m; } ends[a] = v; }
  return ends.length;
}
/** Whether two shapes have too many points or corners for wentAs. */
const isTooMuch = (a, b) => Math.max(a.many, b.many) > MOST || Math.max(cornersOf(a).points.length, cornersOf(b).points.length) > CORNERS;
/**
 * How an Element went that stood as box a, has another shape now (b), and was turned or moved as well: the turn about the vertical, and the move with it, that bring the most of its old corners onto corners
 * it has now. Of turns as good as each other (a rectangle may be turned back to front) none at all, if that is one of them; else the one that clearly keeps the order of the points in the File, which a newer Version
 * has as before for all that did not change; else the smallest; of moves as good (it is longer) the shortest: with the end that moved least.
 * Returns { rows, from, to: turnOf's, share: how much of its corners that is (of those it has now, where they are fewer), 0 to 1, isTurned, isUnsure: another turn does it as well, and the order of the points does not clearly say which,
 * isAtNoEnd: neither of its ends is as it was, along one of its ways, isPointwise: each point is still where the one with its number was then, order: how well it keeps that order (inOrder), lead: how much better than any other turn that does it, agrees(move): whether any of its corners is on one of now when it just moved so }; null: nothing does it for enough of them.
 */
function wentAs(a, b) {
  const [p, q] = [a, b].map((x) => { const c = cornersOf(x); return c.points.map((v) => v.map((w, i) => w + c.middle[i])); });
  if (isTooMuch(a, b) || p.length < 3) return null;
  const size = 8 * TURNED, near = new Map(), key = (x, y, z) => (x * 73856093) ^ (y * 19349663) ^ (z * 83492791), cell = (v) => Math.floor(v / size), levels = new Map(), level = (z) => Math.round(z / (4 * TURNED)), put = (map, k, i) => { const l = map.get(k); if (l) l.push(i); else map.set(k, [i]); };
  q.forEach((v, i) => { put(near, key(...v.map(cell)), i); put(levels, level(v[2]), i); });
  /** The corner of now at a point: its number, or -1. */
  const at = (x, y, z) => {
    const r = 2 * TURNED, x1 = cell(x + r), y1 = cell(y + r), z1 = cell(z + r);
    let best = -1, off = r * r;
    for (let i = cell(x - r); i <= x1; i++) for (let j = cell(y - r); j <= y1; j++) for (let k = cell(z - r); k <= z1; k++) {
      const some = near.get(key(i, j, k));
      if (some) for (const n of some) { const v = q[n], d = (v[0] - x) ** 2 + (v[1] - y) ** 2 + (v[2] - z) ** 2; if (d < off) { off = d; best = n; } }
    }
    return best;
  };
  const wide = p.reduce((m, v) => Math.max(m, Math.hypot(v[0] - p[0][0], v[1] - p[0][1])), 0), busiest = Math.max(...[...levels.values()].map((l) => l.length)), pairs = [];
  // (which pairs: thrown all over them, the same each time; of a few corners all)
  const every = (p.length * (p.length - 1)) / 2;
  if (every <= PAIRS || (every <= FEW && every * q.length * busiest <= 2 * TRIED)) p.forEach((v, i) => { for (let k = 0; k < i; k++) pairs.push([v, p[k]]); });
  else for (let k = 0, g = 0, most = Math.max(4, Math.min(PAIRS, Math.floor(TRIED / (q.length * busiest)))); k < 4 * most && pairs.length < most; k++) { g = (g + 0.754877666) % 1; const v = p[Math.floor(g * p.length)]; g = (g + 0.569840291) % 1; const w = p[Math.floor(g * p.length)]; if (Math.hypot(v[0] - w[0], v[1] - w[1]) > 0.2 * wide) pairs.push([v, w]); }
  const votes = new Map();
  let loud = 0;
  for (const [k, [A, B]] of pairs.entries()) {
    if (k === PAIRS / 3 && pairs.length < every && loud >= 0.4 * k) break;   // (clear already)
    const d = Math.hypot(B[0] - A[0], B[1] - A[1]), was = Math.atan2(B[1] - A[1], B[0] - A[0]), up = B[2] - A[2], [least, most] = [(d - TURNED) ** 2, (d + TURNED) ** 2];
    if (d < 10 * TURNED) continue;
    for (const x of q) for (const l of [-1, 0, 1]) for (const n of levels.get(level(x[2] + up) + l) ?? NONE) {
      const y = q[n], dx = y[0] - x[0], dy = y[1] - x[1], far = dx * dx + dy * dy;
      if (far < least || far > most || Math.abs(y[2] - x[2] - up) > TURNED) continue;
      const now = Math.atan2(dy, dx) - was, t = Math.atan2(Math.sin(now), Math.cos(now)), c = Math.cos(t), s = Math.sin(t), move = [x[0] - c * A[0] + s * A[1], x[1] - s * A[0] - c * A[1], x[2] - A[2]], key = Math.imul(Math.round(t * 1000), 83492791) ^ Math.imul(Math.round(move[0] * 100), 73856093) ^ Math.imul(Math.round(move[1] * 100), 19349663) ^ Math.imul(Math.round(move[2] * 100), 49979687), vote = votes.get(key);
      if (vote) loud = Math.max(loud, ++vote.n); else votes.set(key, { t, move, n: 1 });
    }
  }
  // (the corners of its outline count twice: an opening may be moved, and a square one looks the same after a turn of its own)
  const outlines = [p, q].map(outlineOf), isOuter = outlines.map((outline, k) => { const has = new Set(outline.map((v) => `${Math.round(v[0] / TURNED)},${Math.round(v[1] / TURNED)}`)); return [p, q][k].map((v) => has.has(`${Math.round(v[0] / TURNED)},${Math.round(v[1] / TURNED)}`)); });
  /** A way (rows, from, to) on all corners: what it brings where, how many of them, and how many of the outline's; no further when it can't be as many as least. */
  const tried = (rows, from, to, least = 0) => {
    const [[c, d], [s, e]] = rows, its = [];
    for (let i = 0, off = 0; i < p.length && off <= p.length - least; i++) { const v = p[i], x = v[0] - from[0], y = v[1] - from[1], j = at(c * x + d * y + to[0], s * x + e * y + to[1], v[2] - from[2] + to[2]); its.push(j); if (j < 0) off++; }
    return { rows, from, to, its, many: its.reduce((n, i) => n + (i >= 0), 0), outer: its.reduce((n, j, i) => n + (j >= 0 && isOuter[0][i] && isOuter[1][j] ? 1 : 0), 0) };
  };
  // (a way that brings many corners somewhere is said by as many of the pairs, so few of them are to be tried)
  const said = [...votes.values()].sort((x, y) => y.n - x.n), were = [], base = Math.min(p.length, q.length), enough = Math.max(3, ENOUGH * base), ways = [];
  // (no turn is always tried, with its middle and with each of its ends: one made 2 mm thicker is as near to all corners by its middle as one turned back to front)
  const [ea, eb] = [a, b].map((x) => [x.min, x.c, x.max]), moves = [0, 1, 2].flatMap((x) => [0, 1, 2].flatMap((y) => [0, 1, 2].map((z) => [eb[x][0] - ea[x][0], eb[y][1] - ea[y][1], eb[z][2] - ea[z][2]])));
  const unturned = moves.filter((m, i) => !moves.slice(0, i).some((x) => x.every((v, k) => Math.abs(v - m[k]) < TURNED / 10))).map((move) => ({ move, many: tried(XYZ, [0, 0, 0], move, enough).many })), mostStill = Math.max(...unturned.map((x) => x.many));
  const stills = unturned.filter((x) => x.many >= enough && x.many >= mostStill - 0.1 * base);
  for (const { move } of stills) said.unshift({ t: 0, move, n: Infinity });
  const loudest = said[stills.length]?.n ?? 0;
  const part = p.length > 2 * PART ? Array.from({ length: PART }, (_, k) => p[Math.floor((((k + 1) * 0.754877666) % 1) * p.length)]) : [];
  // (many say the same way, a little beside: tried once. Told by where it takes some corners far from each other)
  const some = [0, 1].flatMap((k) => [p.reduce((x, v) => (v[k] < x[k] ? v : x)), p.reduce((x, v) => (v[k] > x[k] ? v : x))]), isKnown = (takes) => were.some((x) => x.every((v, i) => Math.abs(v - takes[i]) < TURNED / 2));
  const starts = [];
  for (const { t, move, n } of said.slice(0, stills.length + Math.max(WAYS / 2, Math.min(WAYS, Math.floor(6e3 / p.length))))) {
    if (n < SAID * loudest) break;
    const c = Math.cos(t), s = Math.sin(t), takes = some.flatMap(([x, y, z]) => [c * x - s * y + move[0], s * x + c * y + move[1], z + move[2]]);
    if (isKnown(takes)) continue;
    were.push(takes);
    starts.push({ c, s, move, isStill: !t, many: part.reduce((m, [x, y, z]) => m + (at(c * x - s * y + move[0], s * x + c * y + move[1], z + move[2]) >= 0 ? 1 : 0), 0) });
  }
  // (of very many corners a part first: far fewer of those than another, or than enough, and it is none)
  const fewest = Math.max(0.4 * ENOUGH * part.length, 0.5 * Math.max(0, ...starts.map((x) => x.many)));
  for (const { c, s, move } of starts.filter((x) => x.isStill || x.many >= fewest)) {
    let way = tried([[c, -s, 0], [s, c, 0], [0, 0, 1]], [0, 0, 0], move, enough);
    for (let k = 0; k < 2 && way.many >= enough; k++) {   // (as near as all of those it brings somewhere say)
      const from = [0, 0, 0], to = [0, 0, 0], here = [], there = [];
      way.its.forEach((j, i) => { if (j >= 0) for (const x of AXES) { from[x] += p[i][x] / way.many; to[x] += q[j][x] / way.many; } });
      way.its.forEach((j, i) => { if (j >= 0) { here.push([p[i][0] - from[0], p[i][1] - from[1]]); there.push([q[j][0] - to[0], q[j][1] - to[1]]); } });
      const rows = turnAbout(here, there);
      way = tried(Math.abs(rows[1][0]) * wide < TURNED && rows[0][0] > 0 ? XYZ : rows, from, to, enough);
    }
    if (way.many < enough) continue;
    const by = Math.atan2(way.rows[1][0], way.rows[0][0]);
    ways.push({ ...way, by, turn: Math.abs(by), far: farBy(p, q, way) });
  }
  // (few corners: two points in plan are enough for that, top and bottom, and so far from each other two others may be as well. Then all of it has to lie so, too)
  const [here, there] = outlines.map(ownWays), quarter = (a) => Math.abs(a - Math.round(a / (Math.PI / 2)) * (Math.PI / 2)), liesSo = ({ by }) => here.some((u) => there.some((v) => quarter(Math.atan2(v[1], v[0]) - Math.atan2(u[1], u[0]) - by) < ALIGNED)), dropped = [];
  for (let i = ways.length - 1; i >= 0; i--) if (ways[i].rows !== XYZ && ((ways[i].many < MOSTLY * base && !liesSo(ways[i])) || (ways[i].many < ALL * base && ways[i].turn * wide < LITTLE && ways[i].turn < LITTLE))) dropped.push(...ways.splice(i, 1));
  if (!ways.length) return null;
  const isByQuarters = (w) => Math.abs(Math.sin(2 * w.by)) * wide < 4 * TURNED, still = Math.max(0, ...ways.filter((w) => w.rows === XYZ).map((w) => w.many));
  for (let i = ways.length - 1; i >= 0; i--) if (ways[i].rows !== XYZ && still > 0 && isByQuarters(ways[i]) && ways[i].many > still && ways[i].many < still + LEAD * base) ways.splice(i, 1);
  const count = (w) => w.many + w.outer, most = Math.max(...ways.map(count));
  // one for each turn, that with the shortest move
  const isSame = (v, w) => Math.abs(Math.atan2(Math.sin(v.by - w.by), Math.cos(v.by - w.by))) * wide < 4 * TURNED, good = [];
  for (const w of ways.filter((x) => count(x) === most).sort((x, y) => x.far - y.far)) if (!good.some((x) => isSame(x, w))) good.push(w);
  const least = Math.min(...good.map((w) => w.turn)), first = good.filter((w) => (w.turn - least) * wide < 4 * TURNED);
  const order = inOrder(a, b), pointwise = pointByPoint(a, b, good), by = new Map(good.map((w) => [w, order(w) + (w === pointwise ? 1 : 0)])), clearest = (list) => list.reduce((x, y) => (by.get(y) > by.get(x) ? y : x)), top = clearest(good), isStill = first[0].rows === XYZ;
  // (not turned, where that does it as well as any turn: a square that is longer has as many corners in common with itself turned)
  const best = !isStill && by.get(top) > by.get(clearest(first)) + CLEAR ? top : clearest(first), onto = new Set(best.its), others = good.filter((w) => w !== best && (isByQuarters({ by: w.by - best.by }) || (w.turn - best.turn) * wide < 4 * TURNED || ways.some((x) => isSame(x, w) && x.its.every((i) => i < 0 || onto.has(i)))));
  const isAt = (move) => p.some((v) => at(v[0] + move[0], v[1] + move[1], v[2] + move[2]) >= 0);
  // (others: a right angle away, a turn no greater, or on the same corners, as a rectangle back to front. A round further along itself is on others: which of its ends is longer, that is, and it is the one that moved least)
  // (a slab made longer and wider may have an end of one turned by a right angle, 6 x 4 to 8 x 6: not turned, but to be looked at. Turned and longer, it is shorter one way and longer the other, 6 x 4 to 4 x 8)
  if (!isStill && isByQuarters(best) && best.many < MOSTLY * base) { const [way] = here, [l, w] = [0, 1].map((k) => widthOf(q, way, k) - widthOf(p, way, k)); if (l * w >= 0 || Math.min(Math.abs(l), Math.abs(w)) < TURNED) return { isTurned: false, isUnsure: true, share: 0, lead: 0, order: 0, agrees: isAt }; }
  const leadOver = (list) => (list.length ? by.get(best) - by.get(clearest(list)) : Infinity), lead = leadOver(others), isSmallest = first.every((w) => isSame(w, best));
  // (the smallest turn has to be much better than another one up to a right angle; than one nearly back to front, 160 degrees where 20 do it as well, only better)
  const isUnsure = lead < (isStill ? SOME : isSmallest ? CLEAR : SURE) || (!isStill && leadOver(others.filter((w) => (w.turn - Math.PI / 2) * wide < 4 * TURNED)) < SURE) || (!isStill && dropped.some((w) => count(w) >= most && w.turn < best.turn && !isSame(w, best)));
  // (longer, it has two ends that were turned so: it went with the one that moved least, also when the other has more of the corners)
  const went = isStill ? best : [...ways.filter((w) => isSame(w, best) && w.outer > 0), ...withAnEnd(p, q, best, here[0], tried)].reduce((x, y) => (y.far < x.far - TURNED ? y : x), best);
  // (at neither of its ends along one of its ways: longer at both, or shorter there)
  const isAtNoEnd = best.rows !== XYZ && [[...here[0], 0], [-here[0][1], here[0][0], 0]].some((d) => {
    const way = went.rows.map((r) => dot(r, d)), ends = (l) => l.reduce(([x, y], v) => [Math.min(x, v), Math.max(y, v)], [Infinity, -Infinity]), [was, is] = [ends(p.map((v) => dot(d, v.map((x, i) => x - went.from[i])))), ends(q.map((v) => dot(way, v.map((x, i) => x - went.to[i]))))];
    return Math.min(Math.abs(is[0] - was[0]), Math.abs(is[1] - was[1])) > 10 * TURNED;
  });
  return { rows: went.rows, from: went.from, to: went.to, share: best.many / base, isTurned: best.rows !== XYZ, isUnsure, isAtNoEnd, lead, order: by.get(best), isPointwise: best === pointwise, agrees: isAt };
}
/** How far the corners p went that a way (wentAs) brings onto some of q, on average. */
const farBy = (p, q, { its, many }) => its.reduce((l, j, i) => (j < 0 ? l : l + Math.hypot(...AXES.map((x) => q[j][x] - p[i][x]))), 0) / many;
/** Ways that turn as this one does, each with one end of the corners p along every direction (along: one of them, in plan) where that end of q is, and all of that end's corners on some of q (along a direction it is as long as before there is no such end). */
function withAnEnd(p, q, { rows, from, to }, [x, y], tried) {
  const put = (v) => AXES.map((i) => dot(rows[i], v.map((w, k) => w - from[k])) + to[i]), turned = p.map(put), all = [[x, y, 0], [-y, x, 0], [0, 0, 1]].map((d) => {
    const w = rows.map((r) => dot(r, d)), [were, are] = [turned, q].map((l) => l.map((v) => dot(w, v))), [a, b] = [were, are].map((l) => [l.reduce((m, v) => Math.min(m, v)), l.reduce((m, v) => Math.max(m, v))]);
    return [0, 1].map((k) => ({ step: w.map((v) => v * (b[k] - a[k])), by: b[k] - a[k], at: were.flatMap((v, i) => (Math.abs(v - a[k]) < TURNED ? [i] : [])) })).filter((e, k, l) => !k || Math.abs(e.by - l[0].by) > TURNED).map((e, k, l) => (l.length > 1 ? e : { ...e, at: NONE }));
  });
  return all[0].flatMap((e) => all[1].flatMap((f) => all[2].map((g) => [e, f, g]))).flatMap((ends) => {
    const way = tried(rows, from, to.map((v, i) => v + ends.reduce((n, e) => n + e.step[i], 0)));
    return ends.every((e) => e.at.every((i) => way.its[i] >= 0)) ? [{ ...way, far: farBy(p, q, way) }] : [];
  });
}
/** How wide some points are in plan along a direction ([x, y]), or (k: 1) across it. */
function widthOf(points, [x, y], k) { let min = Infinity, max = -Infinity; for (const p of points) { const at = k ? p[1] * x - p[0] * y : p[0] * x + p[1] * y; min = Math.min(min, at); max = Math.max(max, at); } return max - min; }
/** The outline of some points in plan, without its dents: those of them that are its corners, one after the other. */
function outlineOf(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (list) => { const out = []; for (const p of list) { while (out.length > 1 && (out.at(-1)[0] - out.at(-2)[0]) * (p[1] - out.at(-2)[1]) - (out.at(-1)[1] - out.at(-2)[1]) * (p[0] - out.at(-2)[0]) <= 0) out.pop(); out.push(p); } return out; };
  return [...half(sorted).slice(0, -1), ...half(sorted.reverse()).slice(0, -1)];
}
/** The ways an Element with that outline lies in plan, [x, y]: along the edge that has the smallest box about it, or each of those (one with equal sides). */
function ownWays(outline) {
  const short = Math.min(50 * TURNED, 0.2 * widthOf(outline, [1, 0], 0), 0.2 * widthOf(outline, [1, 0], 1)), all = outline.flatMap((a, i) => { const b = outline[(i + 1) % outline.length], d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...d); if (l < short) return []; const way = d.map((v) => v / l); return [{ way, size: widthOf(outline, way, 0) * widthOf(outline, way, 1) }]; }), least = Math.min(...all.map((x) => x.size));
  return all.length ? all.filter((x) => x.size <= least * 1.001).map((x) => x.way) : [[1, 0]];
}
/** Which of some ways has each point of box a, as the File has them, near the one of b with the same number, and clearly nearer than by any other; in plan, as they are all turns about the vertical; null: none, or it has another number of points. (One made longer or thicker keeps its points.) */
function pointByPoint(a, b, ways) {
  if (a.many !== b.many) return null;
  const off = new Map(ways.map((w) => [w, a.points.reduce((n, p, i) => { const r = putBy(w.rows, p); return n + (r[0] - b.points[i][0]) ** 2 + (r[1] - b.points[i][1]) ** 2; }, 0)])), wide = a.points.reduce((n, p) => n + p[0] ** 2 + p[1] ** 2, 0), [first, second] = [...ways].sort((v, w) => off.get(v) - off.get(w));
  return off.get(first) < Math.min(second ? 0.25 * off.get(second) : Infinity, (second ? 0.2 : 1e-3) * wide) ? first : null;
}
/** Says how much of the order of the points of box a is that of b's in the File, 0 to 2, when it went one way (wentAs): of points that follow each other (its sides are written one after the other), and of its corners as they come. */
function inOrder(a, b) {
  const n = b.corners.points.length + 1, rows = (ids) => { const out = []; for (let i = 2; i < ids.length; i++) out.push(Math.min(ids[i - 2], ids[i - 1], ids[i]) < 0 ? -1 : (ids[i - 2] * n + ids[i - 1]) * n + ids[i]); return out; }, now = new Map();
  rows(b.corners.which).forEach((k, i) => { now.set(k, [i, ...(now.get(k) ?? NONE)]); });   // (the last one first: of those only one counts)
  return ({ its, many }) => risesIn(rows(a.corners.which.map((i) => its[i])).flatMap((k) => (k < 0 ? NONE : now.get(k) ?? NONE))) / Math.max(1, a.points.length - 2) + risesIn(its.filter((i) => i >= 0)) / many;
}
/** What a turn (turnOf's) does, as goingAlong; way(d): a direction then. */
function turning({ rows, from, to }) {
  const way = (d) => putBy(rows, d).map((v) => rounded(v, 1e9) + 0), point = (q) => putBy(rows, q.map((v, i) => v - from[i])).map((v, i) => v + to[i]);
  return { line: (q) => point(q).map((v) => rounded(v, 1e6)), point, way };
}
const turnedBack = ({ rows, from, to }) => ({ rows: AXES.map((i) => AXES.map((k) => rows[k][i])), from: to, to: from });
/** Three directions square to each other as the key of a face has them (Displacements.lying), with what the Element's ends are along each, [{ w, min, max }, ...]: { ways, min, max, face: that key }. */
function keyed(list) {
  const all = list.map(({ w, min, max }) => (w.find((q) => Math.abs(q) > 1e-6) < 0 ? { w: w.map((q) => -q), min: -max, max: -min } : { w, min, max })).map((x) => ({ ...x, key: x.w.map((q) => rounded(q, 1e4) + 0).join() })).sort((p, q) => (p.key < q.key ? -1 : 1));
  return { ways: all.map((x) => x.w), min: all.map((x) => x.min), max: all.map((x) => x.max), face: all.map((x) => x.key).join('|') };
}
/**
 * How far what is on a face of an Element goes along when a newer Version has that somewhere else, along three directions. from, to: where its ends were
 * and are along each ({ min, max }, three numbers each, from the same point): as far as both ends went, or the one that went less (it is longer, too), and not at
 * all where one end stayed, or they went apart.
 */
const farOf = (from, to) => AXES.map((k) => { const a = to.min[k] - from.min[k], b = to.max[k] - from.max[k]; return a * b > 0 ? (Math.abs(a) < Math.abs(b) ? a : b) : 0; });
/**
 * The same as what it does. from: { ways: those directions, square to each other, [x, y, z] each, c: the point, min, max }, to: { min, max }, n: the way the face faces, far:
 * farOf's. Returns { line(q): where a point of its lines is then, point(q): where one of the face is: a face on an end of the Element is on that end still, way(d): a direction then }.
 */
function goingAlong({ ways, c, min, max }, to, n, far = farOf({ min, max }, to)) {
  const step = AXES.map((i) => rounded(ways.reduce((t, w, k) => t + far[k] * w[i], 0), 1e5)), k = ways.findIndex((w) => Math.abs(dot(w, n)) > 0.999);
  /** How much further a point goes along with the end its face is on. */
  const more = (q) => { const at = k < 0 ? 0 : dot(ways[k], q.map((v, i) => v - c[i])), end = ['max', 'min'].find((x) => k >= 0 && Math.abs(at - { min, max }[x][k]) < AT_END); return end ? to[end][k] - { min, max }[end][k] - far[k] : 0; };
  return {
    line: (q) => q.map((v, i) => rounded(v + step[i], 1e6)),   // as finely as drawn lines are kept (areapanel.js finish)
    point: (q) => { const m = more(q); return q.map((v, i) => v + step[i] + (m ? m * ways[k][i] : 0)); },
    way: (d) => d,
  };
}
/**
 * How far the ends of a body are from a point c along three directions (ways: [x, y, z] each, square to each other): { min, max, many, middle, spread }: min, max: a number for each; middle: that of its points,
 * along ways; many, spread: how many points it is made of, and how far they are from their middle (squared, m²): the same however it is moved or turned. points: a list that gets them, [x, y, z] each along ways, as the File has them one after the other, every so many of very many.
 */
function endsOf({ parts, toOwn }, ways, c, points = null) {
  const at = (x, y, z) => { const p = toOwn(x, y, z); return ways.map((w) => dot(w, p.map((v, i) => v - c[i]))); }, o = at(0, 0, 0), axes = XYZ.map((v) => at(...v).map((x, i) => x - o[i]));
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], sum = [0, 0, 0], squares = [0, 0, 0], all = parts();
  let many = 0;
  const every = Math.ceil(all.reduce((n, { pos }) => n + pos.length / 3, 0) / MOST);
  for (const { pos, matrix: M } of all) {
    const [X, Y, Z] = AXES.map((i) => [0, 4, 8, 12].map((k) => axes[0][i] * M[k] + axes[1][i] * M[k + 1] + axes[2][i] * M[k + 2]));
    if (points) for (let k = (every - (many % every)) % every; k < pos.length / 3; k += every) points.push([X, Y, Z].map((a, i) => a[0] * pos[3 * k] + a[1] * pos[3 * k + 1] + a[2] * pos[3 * k + 2] + a[3] + o[i]));
    for (const i of AXES) {
      const [x, y, z, d] = [X, Y, Z][i];
      for (let k = 0; k < pos.length; k += 3) { const v = x * pos[k] + y * pos[k + 1] + z * pos[k + 2] + d + o[i]; if (v < min[i]) min[i] = v; if (v > max[i]) max[i] = v; sum[i] += v; squares[i] += v * v; }
    }
    many += pos.length / 3;
  }
  return { min, max, many, middle: sum.map((v) => v / many), spread: AXES.reduce((t, i) => t + squares[i] / many - (sum[i] / many) ** 2, 0) };
}

/** How one is turned (rows) that was turned so, and then so again (by). */
const turnedOn = (by, rows) => AXES.map((i) => AXES.map((k) => dot(by[i], rows.map((r) => r[k]))));
/** The faces of one that stood so (last), turned (turnOf's), put into v. Returns Map: the key of a face -> what that is then. */
function turnFaces(last, turn, v) {
  const { way, point } = turning(turn), keys = new Map();
  for (const [face, from] of last.faces) if (face !== OWN) { const { face: key, ...its } = keyed(from.ways.map((w, k) => ({ w: way(w), min: from.min[k], max: from.max[k] }))); keys.set(face, key); v.faces.set(key, { ...its, c: point(from.c) }); }
  return keys;
}
/** One that stood so (last) as it stands turned (turnOf's), no more: in no Version, but between two (Displacements.standing's: isBetween). */
function turnedAs(last, turn) {
  const { point } = turning(turn), was = last.boxes.at(-1), points = was.points.map((p) => putBy(turn.rows, p)), middle = point(was.middle), ends = (f) => AXES.map((i) => points.reduce((m, p) => f(m, p[i]), f === Math.min ? Infinity : -Infinity) + middle[i]), min = ends(Math.min), max = ends(Math.max);
  const box = { min, max, many: was.many, middle, spread: was.spread, points, c: min.map((v, i) => (v + max[i]) / 2) };
  return { box, boxes: [box], rows: turnedOn(turn.rows, last.rows), faces: new Map([[OWN, { ways: XYZ, c: box.c, ...along(box, box.c) }]]), past: [...last.past, last], to: null, isBetween: true };
}

/** How the Elements that were asked about stand and went. */
export class Displacements {
  constructor() {
    this._boxes = new WeakMap();   // an Element -> { made, box: _boxOf's answer }
    this._versions = new Map();    // the key of an Element -> how it stands: standing's answer
    this._lying = new WeakMap();   // three directions (lying) -> { ways, face: their key }
  }

  /** How many were asked how they stand, and their keys. */
  get size() { return this._versions.size; }
  keys() { return this._versions.keys(); }

  /** How the one with this key stood when that was asked last; undefined: never. */
  last(key) { return this._versions.get(key); }

  /** Of one that stands as v, where it stood before too, but has another shape: something (the same as long as that is so) when the order of its points is rather that of one turned where it stands, as a square may be; else null. */
  doubtOf(v) { return v.boxes.at(-1).doubt ?? null; }

  /** Whether one that stood as v and one that stands as w stand alike. */
  isSame(v, w) { return isAlike(v, w); }

  /** The middle of a body's box: what an Area keeps to say where its Element was (areas.js: c). */
  middle(body) { return this._boxOf(body).c; }

  /** The same of one that stood as v: as it was when it first stood so. */
  middleOf(v) { return v.box.c; }

  /** Whether that was at c. */
  isAt(v, c) { return v.box.c.every((x, i) => Math.abs(c[i] - x) < SAME); }

  /** The box around a body along the axes of its File: { min, max, c: its middle }, [x, y, z] each, with many, spread, middle and points (endsOf; about that middle here). */
  _boxOf(body) {
    const kept = this._boxes.get(body.of);
    if (kept?.made === body.made) return kept.box;
    const all = [], ends = endsOf(body, XYZ, [0, 0, 0], all), box = { ...ends, points: all.map((p) => p.map((v, i) => v - ends.middle[i])), c: ends.min.map((v, i) => (v + ends.max[i]) / 2) };
    this._boxes.set(body.of, { made: body.made, box });
    return box;
  }

  /**
   * How a body stands in the Version there is now: kept, one Version after the other, so it is to be asked in each. The very same answer while it stands so.
   *
   * In it: { box: its box, boxes: that, and those of other shapes it had since and stood as it does (an opening more), rows: how it is turned since the first (turnOf's), faces: Map: the directions of the faces
   * asked for (lying; OWN: the axes of the File) -> { ways, c, min, max }, goingAlong's from; past: those before it, to: null, or the
   * one after it: { v: this again, goes: Map: a face -> { to, far }: goingAlong's, isUnsure: whether it was turned and nothing tells how, isDoubtful: since's; turn: null, or how it was turned (turnOf's), keys: Map: the
   * key of a face -> what that is then; back: null, or, where it is as it was before a turn: those since, whose ways are gone back }. One that was turned or moved and changed as well (wentAs) has two steps for that, with one between them that was in no Version (isBetween: turnedAs): turned, and then by its ends. So all on one face go along the same way, one Version after
   * the other, also what is there again only later (Undo); and one that was there before has everything where it was.
   */
  standing(body) {
    const box = this._boxOf(body), last = this._versions.get(body.key);
    if (last?.boxes.includes(box)) return last;
    if (last && isAlike(last, { box, boxes: [box], rows: last.rows })) {
      const same = last.boxes.findIndex((x) => x.many === box.many && isPut(XYZ, x.points, box.points)), how = same < 0 ? wentAs(last.boxes.at(-1), box) : null;   // (made again as it was)
      // (in the very same box, and changed: not turned, unless its corners clearly say so, as those of an L)
      if (!(how?.isTurned && how.share >= NEARLY && how.order >= KEPT)) {
        box.doubt = same < 0 ? (how && !how.isTurned && how.lead < -SOME ? {} : last.boxes.at(-1).doubt) : last.boxes[same].doubt;
        if (same < 0) last.boxes.push(box); else last.boxes.push(...last.boxes.splice(same, 1).fill(box));
        return last;
      }
    }
    const v = { box, boxes: [box], rows: last?.rows ?? XYZ, faces: new Map([[OWN, { ways: XYZ, c: box.c, ...along(box, box.c) }]]), past: last ? [...last.past, last] : [], to: null };
    if (last) this._goes(last, v, body);
    this._versions.set(body.key, v);
    return v;
  }

  /** Says in last.to how a body went that stood so and now stands as v; what v has by that is put into it: how it is turned (rows), its faces. */
  _goes(last, v, body) {
    const { box } = v, made = turnSince(last, v), isAll = isMoved(last.box, box), by = box.c.map((x, i) => x - last.box.c[i]), goes = new Map();
    if (made) v.rows = turnedOn(made.rows, last.rows);
    const back = last.past.find((x) => !x.isBetween && isAlike(x, v)), since = back ? v.past.slice(v.past.indexOf(back), -1) : [], isBack = since.some((x) => x.to.turn || x.to.back);
    if (isBack) {
      for (const [face, from] of back.faces) v.faces.set(face, from);
      v.rows = back.rows;
      last.to = { v, goes, turn: null, keys: new Map(), back: since };
      return;
    }
    if (made) { last.to = { v, goes, turn: made, keys: turnFaces(last, made, v), back: null }; return; }
    // (another shape: turned or moved as well?)
    const isAsBig = box.many === last.box.many && Math.abs(box.spread - last.box.spread) < 1e-4 * last.box.spread, found = made == null && !back ? wentAs(last.boxes.at(-1), box) : null, how = isAsBig && found?.share < NEARLY && !found.isPointwise ? null : found;
    if (how?.isTurned || (how && how.share >= ALL && !how.agrees(farOf(last.box, box)))) {
      const between = turnedAs(last, how);
      last.to = { v: between, goes, turn: how, keys: turnFaces(last, how, between), back: null, isDoubtful: how.isUnsure, isAtNoEnd: how.isAtNoEnd };
      Object.assign(v, { rows: between.rows, past: [...v.past, between] });
      this._ends(between, v, body, {});
      return;
    }
    // (turned, not longer: as many points as far from each other; where nothing tells how, its ends say nothing, and all goes as far as its middle; made: false: not turned, to the millimetre)
    const isUnsure = (!how || how.share < ALL) && !isAll && isAsBig;
    this._ends(last, v, body, { back: back ? since : null, by, isAll, isUnsure });
    last.to.isDoubtful = (isUnsure && !how && made == null) || ((!!how?.isUnsure || (made == null && !back && isTooMuch(last.boxes.at(-1), box))) && last.to.goes.get(OWN).far.some((x) => Math.abs(x) > SAME));   // (one that stayed where it was is as it was)
  }

  /** The same by its ends alone: each face goes as farOf says. isAll: all of it went the same way; back: where it is as it was: those since; isUnsure: _goes. */
  _ends(last, v, body, { back = null, by = v.box.c.map((x, i) => x - last.box.c[i]), isAll = isMoved(last.box, v.box), isUnsure = false }) {
    const { box } = v, goes = new Map();
    for (const [face, from] of last.faces) {
      const more = from.ways.map((w) => dot(w, by)), to = face === OWN ? along(box, from.c) : isAll ? { min: from.min.map((x, k) => x + more[k]), max: from.max.map((x, k) => x + more[k]) } : endsOf(body, from.ways, from.c);
      // (a face not known yet in one of the steps to be taken back: as far as the axes say)
      const far = back ? back.reduce((sum, x) => { const own = x.to.goes.get(OWN).far, f = x.to.goes.get(face)?.far ?? from.ways.map((w) => dot(w, own)); return sum.map((n, k) => n - f[k]); }, [0, 0, 0]) : isUnsure ? more : farOf(from, to);
      goes.set(face, { to, far });
      if (face !== OWN && !isUnsure) v.faces.set(face, { ways: from.ways, c: box.c, min: to.min.map((x, k) => x - more[k]), max: to.max.map((x, k) => x - more[k]) });
    }
    last.to = { v, goes, isUnsure, turn: null, keys: new Map(), back: null };
  }

  /** Which way a flat face of a body lies, for since: a key, the same for all of its faces that are square to each other. directions: a list of three square to each other, [x, y, z] each, the first the way it faces; the same list each time it is asked of that face. */
  lying(body, directions) {
    const v = this.standing(body);
    if (!this._lying.has(directions)) { const { ways, face } = keyed(directions.map((w) => ({ w }))); this._lying.set(directions, { ways, face }); }
    const { ways, face } = this._lying.get(directions);
    if (!v.faces.has(face)) v.faces.set(face, { ways, c: v.box.c, ...endsOf(body, ways, v.box.c) });
    return face;
  }

  /**
   * How what is on a face of a body went along since that stood as v (standing's; face: lying's, or undefined), one Version after the other. n: the way the face faces. Returns { point(q): where a point of
   * the face is then, line(q): one of the lines on it, way(d): a direction, sure: false when it was turned once and nothing tells how, isDoubtful: that, or it was changed as well and another turn does it too: to be looked at, isAtNoEnd: it was turned and neither of its ends is as it was, so nothing tells where on it lines belong, withEnds(q): of one turned and longer the points q may be at, by the end it goes with, asFar(q): a point as far along the box as q was, null
   * for one turned }.
   */
  since({ v, face }, body, n) {
    const now = this.standing(body), legs = [];
    let sure = true, isDoubtful = false, isAtNoEnd = false, isTurned = false, on = n, key = face, after = 0, ends = [];
    const turns = (turn, next) => { const leg = turning(turn); legs.push(leg); after = legs.length; ends = []; on = leg.way(on); key = next ?? key; isTurned = true; };
    /** Which of the faces known in x says how far this one goes (one not known then: as another that faces so). */
    const of = (x) => (x.to.goes.has(key) ? key : [...x.to.goes.keys()].find((k) => k !== OWN && x.faces.get(k).ways.some((w) => Math.abs(dot(w, on)) > 0.999)) ?? OWN);
    const forth = (x) => {
      sure &&= !x.to.isUnsure;
      isDoubtful ||= !!x.to.isDoubtful; isAtNoEnd ||= !!x.to.isAtNoEnd;
      if (x.to.back) for (const y of [...x.to.back].reverse()) back(y);
      else if (x.to.turn) turns(x.to.turn, x.to.keys.get(key));
      else { const it = of(x), from = x.faces.get(it), { to, far } = x.to.goes.get(it); legs.push(goingAlong(from, to, on, far)); ends.push([from, to]); }
    };
    const back = (x) => {
      sure &&= !x.to.isUnsure;
      isDoubtful ||= !!x.to.isDoubtful; isAtNoEnd ||= !!x.to.isAtNoEnd;
      if (x.to.back) x.to.back.forEach(forth);
      else if (x.to.turn) turns(turnedBack(x.to.turn), [...x.to.keys].find(([, k]) => k === key)?.[0]);
      else { const it = of(x), from = x.faces.get(it), { to, far } = x.to.goes.get(it); legs.push(goingAlong({ ...from, min: to.min, max: to.max }, from, on, far.map((f) => -f))); }
    };
    for (let x = v; x !== now && x.to; x = x.to.v) forth(x);
    const all = (what) => (q) => legs.reduce((p, l) => l[what](p), q);
    /** As far along it as a point was, between its two ends: along each of its ways. */
    const between = (q, [{ ways, c, min, max }, to]) => { const p = q.map((x, i) => x - c[i]), at = ways.map((w, k) => to.min[k] + ((dot(w, p) - min[k]) * (to.max[k] - to.min[k])) / Math.max(max[k] - min[k], 1e-9)); return q.map((_, i) => c[i] + ways.reduce((n, w, k) => n + w[i] * at[k], 0)); };
    // (of one turned a point is where the turn puts it, and then as far along)
    const asFar = (q) => (isTurned ? (ends.length ? ends.reduce(between, legs.slice(0, after).reduce((p, l) => l.point(p), q)) : null) : q.map((x, i) => now.box.min[i] + ((x - v.box.min[i]) * (now.box.max[i] - now.box.min[i])) / Math.max(v.box.max[i] - v.box.min[i], 1e-9)));
    /** Of one turned, then longer: where a point is when it goes with the one end or with the other, along each of its ways; none when both are the same. */
    const withEnds = (q) => {
      if (!isTurned || !ends.length) return [];
      const [{ ways, min, max }, to] = ends.at(-1);
      const all = ways.reduce((points, w, k) => { const by = [to.min[k] - min[k], to.max[k] - max[k]]; return points.flatMap((p) => (Math.abs(by[0] - by[1]) < TURNED ? by.slice(1) : by).map((far) => p.map((x, i) => x + far * w[i]))); }, [legs.slice(0, -1).reduce((p, l) => l.point(p), q)]);
      return all.length > 1 ? all : [];
    };
    return { line: all('line'), point: all('point'), way: all('way'), sure, isDoubtful, isAtNoEnd, asFar, withEnds };
  }

  /** The same for what was never seen while its body stood where it was, but for the middle of that (c). stays: it did not go along. */
  sinceAt(c, body, n, stays) {
    const to = stays ? c : this.standing(body).box.c;
    return { ...goingAlong({ ways: XYZ, c: [0, 0, 0], min: c, max: c }, { min: to, max: to }, n), sure: true, isDoubtful: false, isAtNoEnd: false, asFar: () => null, withEnds: () => [] };
  }
}
