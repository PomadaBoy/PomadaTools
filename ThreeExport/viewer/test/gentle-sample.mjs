// Slightly curved tops for the tests of Areas in Node (gentletops.test.mjs, with areas-card.mjs): made-up decks from [0, 0] to [L, W], their underside level at
// 0, their top so high at each point as a function says; and what of such a top is in a rectangle, by hand: each of its triangles cut at the rectangle's sides.

/** Places from 0 to L, n steps. */
export const even = (L, n) => Array.from({ length: n + 1 }, (_, i) => (L * i) / n);
/** Heights over 0.5 m ([x, z] => m). An arch of radius R, 40 m long; a crossfall from t0 to t1 on the way; a crown in the middle of 10 m. */
export const arch = (R, L = 40) => (x) => 0.5 + (x * (L - x)) / (2 * R);
export const crossfall = (t0, t1, L = 40, W = 10) => (x, z) => 1 + (t0 + ((t1 - t0) * x) / L) * (z - W / 2);
export const crown = (t, W = 10) => (x, z) => 1 - t * Math.abs(z - W / 2);

const cross = (a, b, c) => { const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]); return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; };
/**
 * A deck: lines of its grid across x and z, how high its top is (h), smooth: normals that turn with it, as Revit has them; else an IFC's flat triangles.
 * isIn(x, z): whether a cell of the grid (its middle) is there: else an opening. deep: how thick, m (the underside goes along with the top), null: level at 0.
 */
export function deck(xs, zs, h, { smooth = true, isIn = () => true, deep = null, name = 'slab', category = 'Floors' } = {}) {
  const pos = [], nor = [], idx = [], tops = [], nx = xs.length - 1, nz = zs.length - 1, low = (x, z) => (deep == null ? 0 : h(x, z) - deep);
  const has = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && isIn((xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2);
  const up = (x, z) => { const d = 1e-4, a = (h(x + d, z) - h(x - d, z)) / 2 / d, b = (h(x, z + d) - h(x, z - d)) / 2 / d, l = Math.hypot(a, b, 1); return [-a / l, 1 / l, -b / l]; };
  /** A triangle that looks to the side n does. */
  const add = (tri, n, normals = null) => {
    let c = cross(...tri), l = Math.hypot(...c);
    if (c.reduce((t, v, i) => t + v * n[i], 0) < 0) { tri = [tri[0], tri[2], tri[1]]; normals = normals && [normals[0], normals[2], normals[1]]; c = c.map((v) => -v); }
    tri.forEach((p, k) => { idx.push(pos.length / 3); pos.push(...p); nor.push(...(normals ? normals[k] : c.map((v) => v / l))); });
    return tri;
  };
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    if (!has(i, j)) continue;
    const q = [[xs[i], zs[j]], [xs[i + 1], zs[j]], [xs[i + 1], zs[j + 1]], [xs[i], zs[j + 1]]];
    for (const t of (i * 7 + j * 3) % 2 ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 3], [1, 2, 3]]) {
      const at = t.map((k) => q[k]);
      tops.push(add(at.map(([x, z]) => [x, h(x, z), z]), [0, 1, 0], smooth ? at.map(([x, z]) => up(x, z)) : null));
      add(at.map(([x, z]) => [x, low(x, z), z]), [0, -1, 0], smooth ? at.map(([x, z]) => (deep == null ? [0, -1, 0] : up(x, z).map((v) => -v))) : null);
    }
    for (const [a, b, n, k, m] of [[q[0], q[1], [0, 0, -1], i, j - 1], [q[2], q[3], [0, 0, 1], i, j + 1], [q[0], q[3], [-1, 0, 0], i - 1, j], [q[1], q[2], [1, 0, 0], i + 1, j]]) {
      if (has(k, m)) continue;
      const [A, B, C, D] = [[a[0], low(...a), a[1]], [b[0], low(...b), b[1]], [b[0], h(...b), b[1]], [a[0], h(...a), a[1]]];
      add([A, B, C], n); add([A, C, D], n);
    }
  }
  return { name, category, height: h, tops, solid: { positions: Float32Array.from(pos), normals: Float32Array.from(nor), indices: Uint32Array.from(idx) } };
}

/** How big what of a deck's top is over [x0, z0, x1, z1] really is, m². */
export function sizeIn({ tops }, [x0, z0, x1, z1] = [-1e3, -1e3, 1e3, 1e3]) {
  let sum = 0;
  for (const tri of tops) {
    let ring = tri;
    for (const [i, v, s] of [[0, x0, 1], [0, x1, -1], [2, z0, 1], [2, z1, -1]]) {
      ring = ring.flatMap((a, k) => {
        const b = ring[(k + 1) % ring.length], [d, e] = [s * (a[i] - v), s * (b[i] - v)], t = d / (d - e);
        return [...(d >= 0 ? [a] : []), ...((d > 0 && e < 0) || (d < 0 && e > 0) ? [a.map((x, m) => x + t * (b[m] - x))] : [])];
      });
    }
    for (let k = 1; k + 1 < ring.length; k++) sum += Math.hypot(...cross(ring[0], ring[k], ring[k + 1])) / 2;
  }
  return sum;
}
