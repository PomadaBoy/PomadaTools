// Round bodies for the tests of Areas in Node (areas-card.mjs): a column, a wall round a quarter of a circle, in one or in pieces a slot left.
// The column: radius 0.5 m, 4 m high, its middle at x 2, z 3. The wall: 5 m to its outside, 0.3 m thick, 3 m high.
import { inBodies } from './areas-card.mjs';

export const N = 48, MANY = 24;   // strips of the column's round, and of the wall's quarter
/**
 * A round body about (x, z), from angle a to b in n strips, R to its outside, r to its inside (0: none), between two heights (numbers, or of [x, z] from its middle):
 * smooth: normals as Revit has them, turning along the curve; else an IFC's flat strips.
 */
export function round({ x = 0, z = 0, a = 0, b = 2 * Math.PI, n, R, r = 0, y0, y1, smooth = true }) {
  const pos = [], nor = [], idx = [], isWhole = Math.abs(b - a - 2 * Math.PI) < 1e-9, h = (y, p) => (typeof y === 'function' ? y(p) : y);
  const at = (i, d) => { const t = a + ((b - a) * (isWhole ? i % n : i)) / n; return [d * Math.cos(t), d * Math.sin(t)]; }, way = (i) => { const t = a + ((b - a) * i) / n; return [Math.cos(t), 0, Math.sin(t)]; };
  const push = (pts, ns) => { for (const [k, p] of pts.entries()) { idx.push(pos.length / 3); pos.push(p[0] + x, p[1], p[2] + z); nor.push(...ns[k]); } };
  const on = (p, y) => [p[0], h(y, p), p[1]], tri = (p, q, s) => { const u = q.map((v, i) => v - p[i]), w = s.map((v, i) => v - p[i]), c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...c); push([p, q, s], Array(3).fill(c.map((v) => v / l))); };
  for (let i = 0; i < n; i++) {
    for (const [d, side] of [[R, 1], ...(r ? [[r, -1]] : [])]) {
      const p = at(i, d), q = at(i + 1, d), [A, B, C, D] = [on(p, y0), on(q, y0), on(q, y1), on(p, y1)], [m, k] = [i, i + 1].map((j) => (smooth ? way(j) : way(i + 0.5)).map((v) => side * v));
      if (side > 0) push([A, C, B, A, D, C], [m, k, k, m, m, k]); else push([A, B, C, A, C, D], [m, k, k, m, k, m]);
    }
    const o = [at(i, R), at(i + 1, R)], s = r ? [at(i, r), at(i + 1, r)] : null;
    if (s) { tri(on(o[0], y1), on(s[0], y1), on(s[1], y1)); tri(on(o[0], y1), on(s[1], y1), on(o[1], y1)); tri(on(o[0], y0), on(s[1], y0), on(s[0], y0)); tri(on(o[0], y0), on(o[1], y0), on(s[1], y0)); } else { tri(on([0, 0], y1), on(o[1], y1), on(o[0], y1)); tri(on([0, 0], y0), on(o[0], y0), on(o[1], y0)); }
  }
  if (r && !isWhole) for (const [i, side] of [[0, 1], [n, -1]]) { const [o, s] = [at(i, R), at(i, r)], q = [on(s, y0), on(o, y0), on(o, y1), on(s, y1)]; if (side > 0) { tri(q[0], q[2], q[1]); tri(q[0], q[3], q[2]); } else { tri(q[0], q[1], q[2]); tri(q[0], q[2], q[3]); } }
  return { positions: Float32Array.from(pos), normals: Float32Array.from(nor), indices: Uint32Array.from(idx) };
}
export const element = (name, category, list) => (list.length > 1 ? inBodies(...list.map((solid) => ({ name, category, solid }))) : { name, category, solid: list[0] });
/** The column from height to height, one body for each two; more: another place, radius, ... */
export const column = (heights = [[0, 4]], more = {}) => element('column', 'Structural Columns', heights.map(([y0, y1]) => round({ x: 2, z: 3, n: N, R: 0.5, y0, y1, ...more })));
/** The wall in pieces: [strips from, to, height from, to] each. */
export const curvedWall = (pieces = [[0, MANY, 0, 3]], more = {}) => element('curved', 'Walls', pieces.map(([i, k, y0, y1]) => round({ a: (i * Math.PI) / 2 / MANY, b: (k * Math.PI) / 2 / MANY, n: k - i, R: 5, r: 4.7, y0, y1, ...more })));

/** The wall in one shell, its cells (strip by height, between these levels) there where isIn(strip, the middle of its height) says so. seams: [[strip, from, to], ...]: from that strip on every other piece has a point more in the middle of its cells between these heights: no edge there is one of both sides of such a line. */
export function shell(levels, isIn, smooth = true, seams = []) {
  const pos = [], nor = [], idx = [], w = Math.PI / 2 / MANY, at = (i, d, y) => [d * Math.cos(w * i), y, d * Math.sin(w * i)], has = (i, k) => i >= 0 && i < MANY && k >= 0 && k + 1 < levels.length && isIn(i, (levels[k] + levels[k + 1]) / 2);
  /** Four corners, seen from the side n points to (one way for all, or one for each). */
  const quad = (p, n) => { const each = Array.isArray(n[0]) ? n : [n, n, n, n], u = p[1].map((v, i) => v - p[0][i]), v = p[2].map((x, i) => x - p[0][i]), c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], o = c.reduce((t, x, i) => t + x * each[0][i], 0) > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]; for (const k of o) { idx.push(pos.length / 3); pos.push(...p[k]); nor.push(...each[k]); } };
  for (let i = 0; i < MANY; i++) for (let k = 0; k + 1 < levels.length; k++) {
    if (!has(i, k)) continue;
    const [y0, y1] = [levels[k], levels[k + 1]], way = (j, s = 1) => { const t = w * (smooth ? j : i + 0.5); return [s * Math.cos(t), 0, s * Math.sin(t)]; };
    const mid = (y0 + y1) / 2, cells = seams.filter(([j, a, b]) => i >= j && mid > a && mid < b).length % 2 ? [[y0, mid], [mid, y1]] : [[y0, y1]];
    for (const [d, s] of [[5, 1], [4.7, -1]]) for (const [u, v] of cells) quad([at(i, d, u), at(i + 1, d, u), at(i + 1, d, v), at(i, d, v)], [way(i, s), way(i + 1, s), way(i + 1, s), way(i, s)]);
    for (const [j, s] of [[i, -1], [i + 1, 1]]) if (!has(i + s, k)) quad([at(j, 4.7, y0), at(j, 5, y0), at(j, 5, y1), at(j, 4.7, y1)], [-s * Math.sin(w * j), 0, s * Math.cos(w * j)]);
    for (const [y, s] of [[y0, -1], [y1, 1]]) if (!has(i, k + s)) quad([at(i, 4.7, y), at(i + 1, 4.7, y), at(i + 1, 5, y), at(i, 5, y)], [0, s, 0]);
  }
  return { name: 'curved', category: 'Walls', solid: { positions: Float32Array.from(pos), normals: Float32Array.from(nor), indices: Uint32Array.from(idx) } };
}

/** The round column (about x 0, z 0, 4 m high) in bodies side by side, whose points on the lines between them are not the same: the heights of each. gap: a slot right through it, between two heights. */
export function halved(heights, { smooth = true, R = 0.5, n = N, gap = null } = {}) {
  const pos = [], nor = [], idx = [], way = (t) => [Math.cos(t), 0, Math.sin(t)], at = (t, y) => [R * Math.cos(t), y, R * Math.sin(t)], push = (p, q) => p.forEach((v, k) => { idx.push(pos.length / 3); pos.push(...v); nor.push(...q[k]); });
  heights.forEach((hs, j) => {
    for (let k = 0; k < n / heights.length; k++) {
      const a = 2 * Math.PI * (j / heights.length + k / n), b = a + (2 * Math.PI) / n, [p, q] = smooth ? [way(a), way(b)] : [way((a + b) / 2), way((a + b) / 2)];
      for (const list of gap ? [[...hs.filter((y) => y < gap[0]), gap[0]], [gap[1], ...hs.filter((y) => y > gap[1])]] : [hs]) {
        for (let h = 0; h + 1 < list.length; h++) { push([at(a, list[h]), at(b, list[h + 1]), at(b, list[h])], [p, q, q]); push([at(a, list[h]), at(a, list[h + 1]), at(b, list[h + 1])], [p, p, q]); }
        push([[0, list.at(-1), 0], at(b, list.at(-1)), at(a, list.at(-1))], Array(3).fill([0, 1, 0])); push([[0, list[0], 0], at(a, list[0]), at(b, list[0])], Array(3).fill([0, -1, 0]));
      }
    }
  });
  return { name: 'column', category: 'Structural Columns', solid: { positions: Float32Array.from(pos), normals: Float32Array.from(nor), indices: Uint32Array.from(idx) } };
}
