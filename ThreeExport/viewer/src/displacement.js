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
/** The different points of an Element (_boxOf): { points, about their middle, middle, spread }: the same also where its faces are made of other triangles. */
function cornersOf(box) {
  if (box.corners) return box.corners;
  const seen = new Map(), at = (v) => Math.round(v / TURNED);
  for (const p of box.points) { const k = p.map(at), keys = [0, 1, 2, 3, 4, 5, 6, 7].map((b) => k.map((v, i) => (b >> i) & 1 ? v + (p[i] / TURNED > v ? 1 : -1) : v).join()); if (!keys.some((x) => seen.get(x)?.some((q) => Math.hypot(...q.map((v, i) => v - p[i])) < TURNED / 2))) seen.set(keys[0], [...(seen.get(keys[0]) ?? []), p]); }
  const all = [...seen.values()].flat(), mid = AXES.map((i) => all.reduce((t, p) => t + p[i], 0) / all.length), points = all.map((p) => p.map((v, i) => v - mid[i]));
  return (box.corners = { points, middle: mid.map((v, i) => v + box.middle[i]), spread: points.reduce((t, p) => t + dot(p, p), 0) / points.length });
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
   * one after it: { v: this again, goes: Map: a face -> { to, far }: goingAlong's, isUnsure: whether it was turned and nothing tells how; turn: null, or how it was turned (turnOf's), keys: Map: the
   * key of a face -> what that is then; back: null, or, where it is as it was before a turn: those since, whose ways are gone back } }. So all on one face go along the same way, one Version after
   * the other, also what is there again only later (Undo); and one that was there before has everything where it was.
   */
  standing(body) {
    const box = this._boxOf(body), last = this._versions.get(body.key);
    if (last?.boxes.includes(box)) return last;
    if (last && isAlike(last, { box, boxes: [box], rows: last.rows })) {
      const same = last.boxes.findIndex((x) => x.many === box.many && isPut(XYZ, x.points, box.points));   // (made again as it was)
      if (same < 0) last.boxes.push(box); else last.boxes.push(...last.boxes.splice(same, 1).fill(box));
      return last;
    }
    const made = last && turnSince(last, { boxes: [box] }), v = { box, boxes: [box], rows: !last ? XYZ : made ? AXES.map((i) => AXES.map((k) => dot(made.rows[i], last.rows.map((r) => r[k])))) : last.rows, faces: new Map([[OWN, { ways: XYZ, c: box.c, ...along(box, box.c) }]]), past: last ? [...last.past, last] : [], to: null };
    if (last) {
      const isAll = isMoved(last.box, box), by = box.c.map((x, i) => x - last.box.c[i]), goes = new Map(), keys = new Map();
      const back = last.past.find((x) => isAlike(x, v)), since = back ? v.past.slice(v.past.indexOf(back), -1) : [], isBack = since.some((x) => x.to.turn || x.to.back), turn = isBack ? null : made || null;
      // (turned, not longer: as many points as far from each other; where nothing tells how, its ends say nothing, and all goes as far as its middle)
      const isUnsure = !isBack && !turn && !isAll && box.many === last.box.many && Math.abs(box.spread - last.box.spread) < 1e-4 * last.box.spread;
      if (isBack) { for (const [face, from] of back.faces) v.faces.set(face, from); v.rows = back.rows; }
      if (turn) {
        const { way, point } = turning(turn);
        for (const [face, from] of last.faces) if (face !== OWN) { const { face: key, ...its } = keyed(from.ways.map((w, k) => ({ w: way(w), min: from.min[k], max: from.max[k] }))); keys.set(face, key); v.faces.set(key, { ...its, c: point(from.c) }); }
      }
      if (!isBack && !turn) for (const [face, from] of last.faces) {
        const more = from.ways.map((w) => dot(w, by)), to = face === OWN ? along(box, from.c) : isAll ? { min: from.min.map((x, k) => x + more[k]), max: from.max.map((x, k) => x + more[k]) } : endsOf(body, from.ways, from.c);
        // (a face not known yet in one of the steps to be taken back: as far as the axes say)
        const far = back ? since.reduce((sum, x) => { const own = x.to.goes.get(OWN).far, f = x.to.goes.get(face)?.far ?? from.ways.map((w) => dot(w, own)); return sum.map((n, k) => n - f[k]); }, [0, 0, 0]) : isUnsure ? more : farOf(from, to);
        goes.set(face, { to, far });
        if (face !== OWN && !isUnsure) v.faces.set(face, { ways: from.ways, c: box.c, min: to.min.map((x, k) => x - more[k]), max: to.max.map((x, k) => x - more[k]) });
      }
      last.to = { v, goes, isUnsure, turn, keys, back: isBack ? since : null };
    }
    this._versions.set(body.key, v);
    return v;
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
   * the face is then, line(q): one of the lines on it, way(d): a direction, sure: false when it was turned once and nothing tells how, asFar(q): a point as far along the box as q was, null
   * for one turned }.
   */
  since({ v, face }, body, n) {
    const now = this.standing(body), legs = [];
    let sure = true, isTurned = false, on = n, key = face;
    const turns = (turn, next) => { const leg = turning(turn); legs.push(leg); on = leg.way(on); key = next ?? key; isTurned = true; };
    /** Which of the faces known in x says how far this one goes (one not known then: as another that faces so). */
    const of = (x) => (x.to.goes.has(key) ? key : [...x.to.goes.keys()].find((k) => k !== OWN && x.faces.get(k).ways.some((w) => Math.abs(dot(w, on)) > 0.999)) ?? OWN);
    const forth = (x) => {
      sure &&= !x.to.isUnsure;
      if (x.to.back) for (const y of [...x.to.back].reverse()) back(y);
      else if (x.to.turn) turns(x.to.turn, x.to.keys.get(key));
      else { const it = of(x), { to, far } = x.to.goes.get(it); legs.push(goingAlong(x.faces.get(it), to, on, far)); }
    };
    const back = (x) => {
      sure &&= !x.to.isUnsure;
      if (x.to.back) x.to.back.forEach(forth);
      else if (x.to.turn) turns(turnedBack(x.to.turn), [...x.to.keys].find(([, k]) => k === key)?.[0]);
      else { const it = of(x), from = x.faces.get(it), { to, far } = x.to.goes.get(it); legs.push(goingAlong({ ...from, min: to.min, max: to.max }, from, on, far.map((f) => -f))); }
    };
    for (let x = v; x !== now && x.to; x = x.to.v) forth(x);
    const all = (what) => (q) => legs.reduce((p, l) => l[what](p), q);
    // (of one turned a point is just where the turn puts it)
    const asFar = (q) => (isTurned ? null : q.map((x, i) => now.box.min[i] + ((x - v.box.min[i]) * (now.box.max[i] - now.box.min[i])) / Math.max(v.box.max[i] - v.box.min[i], 1e-9)));
    return { line: all('line'), point: all('point'), way: all('way'), sure, asFar };
  }

  /** The same for what was never seen while its body stood where it was, but for the middle of that (c). stays: it did not go along. */
  sinceAt(c, body, n, stays) {
    const to = stays ? c : this.standing(body).box.c;
    return { ...goingAlong({ ways: XYZ, c: [0, 0, 0], min: c, max: c }, { min: to, max: to }, n), sure: true, asFar: () => null };
  }
}
