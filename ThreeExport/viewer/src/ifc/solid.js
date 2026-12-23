// The volume of a shape as web-ifc draws it, and how much of its surface is missing: what tells a
// solid from a sheet. A wall whose end face an exporter left out, or a solid with a hairline
// crack, still has a volume: its holes are closed with flat covers. So has one with some of its
// faces wound the wrong way: they are turned. A terrain or a loose surface is all hole, and has
// none. Pure: testable in Node (and without three.js, as it goes in the worker).

/** A shape whose holes are more than this share of its surface is a sheet, not a solid (a cube without a face: 0.2). */
export const OPEN_SHARE = 0.25;
/** Points closer than this (metres) are one. */
const WELD = 1e-6;

/** For each vertex the first one at its place, on a grid of `cell`. */
function weld(p, cell) {
  const n = p.length / 3, at = new Int32Array(p.length), same = new Uint32Array(n);
  for (let i = 0; i < p.length; i++) at[i] = Math.round((p[i] - p[i % 3]) / cell);
  let size = 16;
  while (size < 2 * n) size *= 2;
  const table = new Int32Array(size).fill(-1);
  for (let i = 0; i < n; i++) {
    const x = at[3 * i], y = at[3 * i + 1], z = at[3 * i + 2];
    let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
    h = (h ^ (h >>> 15)) & (size - 1);
    for (let j; (j = table[h]) >= 0; h = (h + 1) & (size - 1)) if (at[3 * j] === x && at[3 * j + 1] === y && at[3 * j + 2] === z) break;
    if (table[h] < 0) table[h] = i;
    same[i] = table[h];
  }
  return same;
}

/**
 * The triangles (three points each) all wound the same way: neighbours over an edge that two of
 * them share go along it in opposite ways. Of what hangs together the smaller part is turned.
 */
function wound(t, N) {
  const count = t.length / 3, over = new Map();   // edge -> its triangles, 2 k + 1 for one that has it from its higher point to its lower
  for (let i = 0; i < t.length; i++) {
    const a = t[i], b = t[i % 3 === 2 ? i - 2 : i + 1], key = a < b ? a * N + b : b * N + a, k = 2 * Math.floor(i / 3) + (a < b ? 0 : 1);
    const l = over.get(key);
    if (l) l.push(k); else over.set(key, [k]);
  }
  const next = Array.from({ length: count }, () => []);
  for (const l of over.values()) {
    if (l.length !== 2) continue;
    const [k, m] = [l[0] >> 1, l[1] >> 1], against = (l[0] & 1) === (l[1] & 1);
    next[k].push([m, against]); next[m].push([k, against]);
  }
  const turned = new Int8Array(count).fill(-1), out = t.slice();
  for (let s = 0; s < count; s++) {
    if (turned[s] >= 0) continue;
    const part = [s];
    turned[s] = 0;
    for (let i = 0; i < part.length; i++) for (const [m, against] of next[part[i]]) {
      if (turned[m] >= 0) continue;
      turned[m] = against ? 1 - turned[part[i]] : turned[part[i]];
      part.push(m);
    }
    const less = part.reduce((n, k) => n + turned[k], 0) * 2 <= part.length ? 1 : 0;
    for (const k of part) if (turned[k] === less) { out[3 * k + 1] = t[3 * k + 2]; out[3 * k + 2] = t[3 * k + 1]; }
  }
  return out;
}

/**
 * A triangle mesh (positions, indices; unit: metres in one of its units) as a solid:
 * { volume, hole }. volume: with its holes closed, in its own units, never negative (an exporter
 * may wind the faces inwards). hole: the area of the covers as a share of the surface there is;
 * 0 for a closed one. Where a corner lies on the middle of a neighbour's edge the cover is flat
 * and counts nothing.
 */
export function solidVolume(p, ix, unit = 1) {
  const same = weld(p, WELD / unit), N = p.length / 3, t = [];
  for (let k = 0; k + 2 < ix.length; k += 3) {
    const a = same[ix[k]], b = same[ix[k + 1]], c = same[ix[k + 2]];
    if (a !== b && b !== c && c !== a) t.push(a, b, c);
  }
  if (!t.length) return { volume: 0, hole: 1 };
  const s = closed(p, t, N);
  if (!s.against) return s;
  const again = closed(p, wound(t, N), N);
  return again.hole < s.hole ? again : s;
}

/** The solid of welded triangles as they are wound: { volume, hole, against: some go along an edge the same way }. */
function closed(p, ix, N) {
  const ox = p[3 * ix[0]], oy = p[3 * ix[0] + 1], oz = p[3 * ix[0] + 2];   // measured from a point of it: small numbers
  let V = 0, S = 0;
  /** Six times the volume under a triangle; its area vector (twice) in `n`. */
  const n = [0, 0, 0];
  const under = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    n[0] = uy * vz - uz * vy; n[1] = uz * vx - ux * vz; n[2] = ux * vy - uy * vx;
    return ax * n[0] + ay * n[1] + az * n[2];
  };
  const X = (i) => p[3 * i] - ox, Y = (i) => p[3 * i + 1] - oy, Z = (i) => p[3 * i + 2] - oz;
  // the edges without one going the other way
  const open = new Map();
  const edge = (a, b) => {
    const back = open.get(b * N + a);
    if (back) { if (back === 1) open.delete(b * N + a); else open.set(b * N + a, back - 1); } else open.set(a * N + b, (open.get(a * N + b) ?? 0) + 1);
  };
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t], b = ix[t + 1], c = ix[t + 2];
    V += under(X(a), Y(a), Z(a), X(b), Y(b), Z(b), X(c), Y(c), Z(c));
    S += Math.hypot(n[0], n[1], n[2]);
    edge(a, b); edge(b, c); edge(c, a);
  }
  if (!(S > 0)) return { volume: 0, hole: 1, against: false };
  if (!open.size) return { volume: Math.abs(V) / 6, hole: 0, against: false };
  let against = false;

  // each hole (its edges hang together) gets a cover: triangles from its edges to its middle
  const up = new Map();
  const top = (x) => { while (up.get(x) !== x) { up.set(x, up.get(up.get(x))); x = up.get(x); } return x; };
  const edges = [];
  for (const [key, k] of open) {
    const a = Math.floor(key / N), b = key - a * N;
    for (const x of [a, b]) if (!up.has(x)) up.set(x, x);
    up.set(top(a), top(b));
    edges.push([a, b, k]);
    if (k > 1) against = true;
  }
  const holes = new Map();
  for (const x of up.keys()) {
    const r = top(x);
    let h = holes.get(r);
    if (!h) holes.set(r, (h = { x: 0, y: 0, z: 0, n: 0, a: [0, 0, 0] }));
    h.x += X(x); h.y += Y(x); h.z += Z(x); h.n++;
  }
  for (const [a, b, k] of edges) {
    const h = holes.get(top(a));
    V += k * under(X(b), Y(b), Z(b), X(a), Y(a), Z(a), h.x / h.n, h.y / h.n, h.z / h.n);
    for (let c = 0; c < 3; c++) h.a[c] += k * n[c];
  }
  let cover = 0;
  for (const h of holes.values()) cover += Math.hypot(...h.a);
  return { volume: Math.abs(V) / 6, hole: cover / S, against };
}
