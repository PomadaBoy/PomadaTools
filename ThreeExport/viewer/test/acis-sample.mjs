// Small ACIS solids for the tests, written here in ACIS's text form (SAT, as ACIS 7 writes it),
// and the same in the binary form AutoCAD keeps (SAB, "ASM BinaryFile4"). Each solid is given
// by its faces: a surface, loops of edges (the face on their left, seen from outside), and each
// edge's curve, end points and range on the curve. Volumes to check them by are worked out here.

const n = (x) => String(+x.toPrecision(17));
const v3 = (p) => p.map(n).join(' ');

/**
 * SAT text of a solid. faces: [{ surface: [type, ...fields], reversed?, loops: [[[edgeName,
 * reversed], …]] }]; edges: { name: { from, to, t0, t1, curve: [type, ...fields] } }, from and to
 * points [x, y, z] (no curve: a tip, both ends the same point). Fields are written as given (strings), points with v3().
 */
export function satSolid({ faces, edges }) {
  const recs = [];
  const add = (r) => { recs.push(r); return recs.length - 1; };
  const body = add(null), lump = add(null), shell = add(null);
  const faceIds = faces.map(() => add(null));
  const edgeIds = {}, vertexOf = new Map();
  // a vertex for each distinct point
  const vertex = (p, edge) => {
    const k = v3(p);
    if (!vertexOf.has(k)) {
      const vi = add(null), pi = add(`point $-1 -1 $-1 ${v3(p)} #`);
      vertexOf.set(k, { vi, pi, edge });
    }
    return vertexOf.get(k).vi;
  };
  for (const name of Object.keys(edges)) edgeIds[name] = add(null);
  const coedges = []; // { id, loop, edge, reversed, next, prev }
  const loopsOf = faces.map((f, fi) => f.loops.map((loop) => {
    const lid = add(null);
    const cids = loop.map(([edge, reversed]) => {
      const id = add(null);
      coedges.push({ id, loop: lid, edge, reversed, face: fi });
      return id;
    });
    return { lid, cids };
  }));
  for (const [name, e] of Object.entries(edges)) {
    const id = edgeIds[name];
    const first = coedges.find((c) => c.edge === name);
    const v1 = vertex(e.from, id), v2 = vertex(e.to, id);
    const cu = e.curve ? add(`${e.curve[0]} $-1 -1 $-1 ${e.curve.slice(1).join(' ')} #`) : -1;
    recs[id] = `edge $-1 -1 $-1 $${v1} ${n(e.t0)} $${v2} ${n(e.t1)} $${first.id} $${cu} forward @7 unknown #`;
  }
  for (const { vi, pi, edge } of vertexOf.values()) recs[vi] = `vertex $-1 -1 $-1 $${edge} $${pi} #`;
  faces.forEach((f, fi) => {
    const loops = loopsOf[fi];
    loops.forEach(({ lid, cids }, li) => {
      const next = li + 1 < loops.length ? loops[li + 1].lid : -1;
      recs[lid] = `loop $-1 -1 $-1 $${next} $${cids[0]} $${faceIds[fi]} #`;
      cids.forEach((cid, k) => {
        const c = coedges.find((x) => x.id === cid);
        const partner = coedges.find((x) => x.edge === c.edge && x.id !== cid);
        recs[cid] = `coedge $-1 -1 $-1 $${cids[(k + 1) % cids.length]} $${cids[(k - 1 + cids.length) % cids.length]} $${partner ? partner.id : -1} $${edgeIds[c.edge]} ${c.reversed ? 'reversed' : 'forward'} $${lid} $-1 #`;
      });
    });
    const surf = add(`${f.surface[0]} $-1 -1 $-1 ${f.surface.slice(1).join(' ')} #`);
    recs[faceIds[fi]] = `face $-1 -1 $-1 $${fi + 1 < faces.length ? faceIds[fi + 1] : -1} $${loops.length ? loops[0].lid : -1} $${shell} $-1 $${surf} ${f.reversed ? 'reversed' : 'forward'} single #`;
  });
  recs[body] = `body $-1 -1 $-1 $${lump} $-1 $-1 #`;
  recs[lump] = `lump $-1 -1 $-1 $-1 $${shell} $${body} #`;
  recs[shell] = `shell $-1 -1 $-1 $-1 $-1 $${faceIds[0]} $-1 $${lump} #`;
  return `700 0 1 0\n@11 PB test SAT @8 ACIS 7.0 @24 Tue Dec 15 12:00:00 2026\n1 9.9999999999999995e-07 1e-10\n${recs.join('\n')}\nEnd-of-ACIS-data\n`;
}

/**
 * The SAT text as ACIS before version 7 wrote it (AutoCAD 2000 and older): no id and history
 * pointer after a record's attribute pointer, and no range on an edge's curve.
 */
export function olderSat(text) {
  const lines = text.split('\n');
  return lines.map((l, i) => {
    if (i === 0) return l.replace(/^700/, '400');
    if (i < 3) return l;
    return l.replace(/^(\S+) \$-1 -1 \$-1 /, '$1 $-1 ')
      .replace(/^edge \$-1 (\$\d+) \S+ (\$\d+) \S+ (.*) @7 unknown #$/, 'edge $-1 $1 $2 $3 #');
  }).join('\n');
}

/** The SAT text in the binary form: the same tokens, tagged (as AutoCAD 2013 on stores them). */
export function toSab(text) {
  const out = [];
  const u8 = (x) => out.push(x & 255);
  const i32 = (x) => { const b = Buffer.alloc(4); b.writeInt32LE(x); out.push(...b); };
  const f64 = (x) => { const b = Buffer.alloc(8); b.writeDoubleLE(x); out.push(...b); };
  const str = (tag, s) => { u8(tag); u8(s.length); out.push(...Buffer.from(s, 'latin1')); };
  out.push(...Buffer.from('ASM BinaryFile4', 'latin1'));
  i32(22300); i32(0); i32(1); i32(0);
  str(0x07, 'PB test'); str(0x07, 'ASM 230.7.0.65535 NT'); str(0x07, 'Tue Dec 15 12:00:00 2026');
  u8(0x06); f64(1); u8(0x06); f64(1e-6); u8(0x06); f64(1e-10);
  const LOGICAL = { forward: 0, reversed: 1, forward_v: 0, reversed_v: 1, single: 0, double: 1, I: 0, F: 1 };
  const lines = text.split('\n').slice(3).filter((l) => l && !l.startsWith('End-of'));
  for (const line of lines) {
    const toks = [];
    for (let i = 0; i < line.length;) {
      if (line[i] === ' ') { i++; continue; }
      if (line[i] === '@') { const j = line.indexOf(' ', i); const len = Number(line.slice(i + 1, j)); toks.push({ s: line.substr(j + 1, len) }); i = j + 1 + len; continue; }
      const j = line.indexOf(' ', i) < 0 ? line.length : line.indexOf(' ', i);
      toks.push(line.slice(i, j));
      i = j;
    }
    const [type, ...rest] = toks;
    const parts = type.split('-');
    parts.slice(0, -1).forEach((p) => str(0x0e, p));
    str(0x0d, parts[parts.length - 1]);
    for (const t of rest) {
      if (typeof t === 'object') str(0x07, t.s);
      else if (t === '#') u8(0x11);
      else if (t === '{') u8(0x0f);
      else if (t === '}') u8(0x10);
      else if (t[0] === '$') { u8(0x0c); i32(Number(t.slice(1))); }
      else if (t in LOGICAL) u8(LOGICAL[t] ? 0x0a : 0x0b);
      else if (!Number.isNaN(Number(t))) { u8(0x06); f64(Number(t)); }
      else str(0x0d, t);
    }
  }
  str(0x0d, 'End-of-ASM-data');
  return new Uint8Array(out);
}

const line = (a, b) => {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d);
  return { from: a, to: b, t0: 0, t1: l, curve: ['straight-curve', v3(a), v3(d.map((x) => x / l)), 'I I'] };
};
// a full circle about axis nrm through centre c, starting at c + major
const circle = (c, nrm, major) => {
  const p = c.map((x, i) => x + major[i]);
  return { from: p, to: p, t0: 0, t1: 2 * Math.PI, curve: ['ellipse-curve', v3(c), v3(nrm), v3(major), '1 I I'] };
};
const plane = (root, nrm) => ['plane-surface', v3(root), v3(nrm), v3(perp(nrm)), 'forward_v I I I I'];
const perp = (nrm) => (Math.abs(nrm[0]) < 0.9 ? [0, -nrm[2], nrm[1]] : [-nrm[1], nrm[0], 0]).map((x, _, a) => x / Math.hypot(...a));
const cylinder = (c, axis, major) => ['cone-surface', v3(c), v3(axis), v3(major), '1 I I 0 1 1 forward I I I I'];

/** A box a × b × c from the origin: volume abc. */
export function boxSat(a = 2, b = 3, c = 4) {
  const V = [[0, 0, 0], [a, 0, 0], [a, b, 0], [0, b, 0], [0, 0, c], [a, 0, c], [a, b, c], [0, b, c]];
  // each face's corners counter-clockwise seen from outside
  const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  const edges = {}, faces = [];
  for (const q of quads) {
    const loop = [];
    for (let i = 0; i < 4; i++) {
      const x = q[i], y = q[(i + 1) % 4];
      const name = `${Math.min(x, y)}-${Math.max(x, y)}`;
      if (!edges[name]) edges[name] = line(V[Math.min(x, y)], V[Math.max(x, y)]);
      loop.push([name, x > y]);
    }
    const [p, q1, q2] = [V[q[0]], V[q[1]], V[q[3]]];
    const u = q1.map((x, i) => x - p[i]), w = q2.map((x, i) => x - p[i]);
    const nrm = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    faces.push({ surface: plane(p, nrm.map((x) => x / Math.hypot(...nrm))), loops: [loop] });
  }
  return satSolid({ faces, edges });
}

/** A cylinder of radius r and height h on the origin, axis z: πr²h. */
export function cylinderSat(r = 1, h = 2) {
  const edges = { bottom: circle([0, 0, 0], [0, 0, 1], [r, 0, 0]), top: circle([0, 0, h], [0, 0, 1], [r, 0, 0]) };
  return satSolid({
    edges,
    faces: [
      { surface: plane([0, 0, 0], [0, 0, -1]), loops: [[['bottom', true]]] },
      { surface: plane([0, 0, h], [0, 0, 1]), loops: [[['top', false]]] },
      { surface: cylinder([0, 0, 0], [0, 0, 1], [r, 0, 0]), loops: [[['bottom', false]], [['top', true]]] },
    ],
  });
}

/**
 * A cone of base radius r on the origin, its tip at height h: πr²h / 3. narrowing: the sine's
 * sign. tip: its tip a loop of its own, an edge with no curve (as AutoCAD writes one).
 */
export function coneSat(r = 1, h = 2, narrowing = -1, tip = false) {
  const len = Math.hypot(r, h);
  return satSolid({
    edges: { base: circle([0, 0, 0], [0, 0, 1], [r, 0, 0]), ...(tip ? { tip: { from: [0, 0, h], to: [0, 0, h], t0: 0, t1: 0 } } : {}) },
    faces: [
      { surface: plane([0, 0, 0], [0, 0, -1]), loops: [[['base', true]]] },
      { surface: ['cone-surface', '0 0 0', '0 0 1', v3([r, 0, 0]), '1 I I', n((narrowing * r) / len), n(h / len), '1 forward I I I I'], loops: [[['base', false]], ...(tip ? [[['tip', false]]] : [])] },
    ],
  });
}

/** Half a cone (y ≥ 0), its tip an edge with no curve between its two straight sides: πr²h / 6. */
export function halfConeSat(r = 1, h = 2) {
  const A = [r, 0, 0], B = [-r, 0, 0], T = [0, 0, h], l = Math.hypot(r, h);
  return satSolid({
    edges: {
      arc: { ...circle([0, 0, 0], [0, 0, 1], A), to: B, t1: Math.PI }, chord: line(B, A), up: line(A, T), down: line(T, B),
      tip: { from: T, to: T, t0: 0, t1: 0 },
    },
    faces: [
      { surface: plane([0, 0, 0], [0, 0, -1]), loops: [[['arc', true], ['chord', true]]] },
      { surface: plane([0, 0, 0], [0, -1, 0]), loops: [[['chord', false], ['up', false], ['down', false]]] },
      { surface: ['cone-surface', '0 0 0', '0 0 1', v3(A), '1 I I', n(-r / l), n(h / l), '1 forward I I I I'], loops: [[['arc', false], ['down', true], ['tip', false], ['up', true]]] },
    ],
  });
}

/** The upper half of a ball of radius r on the origin: 2πr³ / 3. */
export function hemisphereSat(r = 1) {
  return satSolid({
    edges: { equator: circle([0, 0, 0], [0, 0, 1], [r, 0, 0]) },
    faces: [
      { surface: plane([0, 0, 0], [0, 0, -1]), loops: [[['equator', true]]] },
      { surface: ['sphere-surface', '0 0 0', n(r), '1 0 0', '0 0 1', 'forward_v I I I I'], loops: [[['equator', false]]] },
    ],
  });
}

/**
 * A block 2a × 2a × h standing on z = 0 round the z axis: its faces, with the edges they use put
 * into edges. holes: loops cut into its bottom and its top.
 */
function blockFaces(edges, a, h, holes = {}) {
  const V = [[-a, -a, 0], [a, -a, 0], [a, a, 0], [-a, a, 0], [-a, -a, h], [a, -a, h], [a, a, h], [-a, a, h]];
  const quad = (q) => q.map((x, i) => {
    const y = q[(i + 1) % 4], name = `${Math.min(x, y)}-${Math.max(x, y)}`;
    if (!edges[name]) edges[name] = line(V[Math.min(x, y)], V[Math.max(x, y)]);
    return [name, x > y];
  });
  const side = (q, nrm) => ({ surface: plane(V[q[0]], nrm), loops: [quad(q)] });
  return [
    { surface: plane([0, 0, 0], [0, 0, -1]), loops: [quad([0, 3, 2, 1]), ...(holes.bottom ?? [])] },
    { surface: plane([0, 0, h], [0, 0, 1]), loops: [quad([4, 5, 6, 7]), ...(holes.top ?? [])] },
    side([0, 1, 5, 4], [0, -1, 0]), side([1, 2, 6, 5], [1, 0, 0]), side([2, 3, 7, 6], [0, 1, 0]), side([3, 0, 4, 7], [-1, 0, 0]),
  ];
}

/** A block 2a × 2a × h with a round hole of radius r through it, along z: (4a² − πr²) h. */
export function holedBlockSat(a = 2, r = 1, h = 1) {
  const edges = { bottom: circle([0, 0, 0], [0, 0, 1], [r, 0, 0]), top: circle([0, 0, h], [0, 0, 1], [r, 0, 0]) };
  return satSolid({
    edges,
    faces: [
      ...blockFaces(edges, a, h, { bottom: [[['bottom', false]]], top: [[['top', true]]] }),
      { surface: cylinder([0, 0, 0], [0, 0, 1], [r, 0, 0]), reversed: true, loops: [[['bottom', true]], [['top', false]]] },
    ],
  });
}

/**
 * A block 2a × 2a × h with half a ball of radius r on its top or, its face the other way round
 * (reversed), sunk into it: the rim runs the same way in both. 4a²h ± 2πr³ / 3.
 */
export function ballBlockSat(a = 2, h = 2, r = 1, sunk = true) {
  const edges = { rim: circle([0, 0, h], [0, 0, 1], [r, 0, 0]) };
  return satSolid({
    edges,
    faces: [
      ...blockFaces(edges, a, h, { top: [[['rim', true]]] }),
      { surface: ['sphere-surface', v3([0, 0, h]), n(r), '1 0 0', '0 0 1', 'forward_v I I I I'], reversed: sunk, loops: [[['rim', false]]] },
    ],
  });
}

/** A block 2a × 2a × h with a conical pit of radius r and depth d in its top: 4a²h − πr²d / 3. widening: the sine's sign. */
export function pitBlockSat(a = 2, h = 2, r = 1, d = 1.5, widening = 1) {
  const edges = { rim: circle([0, 0, h], [0, 0, 1], [r, 0, 0]) }, l = Math.hypot(r, d);
  return satSolid({
    edges,
    faces: [
      ...blockFaces(edges, a, h, { top: [[['rim', true]]] }),
      { surface: ['cone-surface', v3([0, 0, h]), '0 0 1', v3([r, 0, 0]), '1 I I', n((widening * r) / l), n(d / l), '1 forward I I I I'], reversed: true, loops: [[['rim', false]]] },
    ],
  });
}

const ball = (c, r) => ['sphere-surface', v3(c), n(r), '1 0 0', '0 0 1', 'forward_v I I I I'];
/** A whole ball of radius r: one face with no loops. 4πr³ / 3. */
export const ballSat = (r = 1) => satSolid({ edges: {}, faces: [{ surface: ball([1, 2, 3], r), loops: [] }] });

/** A whole ring, a tube of radius r round a circle of radius R: one face with no loops. 2π²Rr². */
export const ringSat = (R = 3, r = 1) => satSolid({ edges: {}, faces: [{ surface: ['torus-surface', '0 0 0', '0 0 1', n(R), n(r), '1 0 0', 'forward_v I I I I'], loops: [] }] });

/** A block 2a × 2a × h with a ball of radius r left empty inside it: 4a²h − 4πr³ / 3. */
export function hollowBlockSat(a = 2, h = 4, r = 1) {
  const edges = {};
  return satSolid({ edges, faces: [...blockFaces(edges, a, h), { surface: ball([0, 0, h / 2], r), reversed: true, loops: [] }] });
}

/** Half a torus (y ≥ 0) about the z axis: tube radius r round a circle of radius R: π²Rr². */
export function halfTorusSat(R = 3, r = 1) {
  const c0 = circle([R, 0, 0], [0, -1, 0], [r, 0, 0]), c1 = circle([-R, 0, 0], [0, -1, 0], [r, 0, 0]);
  return satSolid({
    edges: { c0, c1 },
    faces: [
      { surface: plane([R, 0, 0], [0, -1, 0]), loops: [[['c0', false]]] },
      { surface: plane([-R, 0, 0], [0, -1, 0]), loops: [[['c1', false]]] },
      { surface: ['torus-surface', '0 0 0', '0 0 1', n(R), n(r), '1 0 0', 'forward_v I I I I'], loops: [[['c0', true]], [['c1', true]]] },
    ],
  });
}

/**
 * A block a × b on the origin whose top is a Bézier patch: z[j][i] the heights of its control
 * points over a grid (i along x, j along y, degree z.length - 1 each way), all above 0. Its edges
 * at the top are Bézier curves (intcurves), the patch's own. Volume: ab times the mean of z.
 */
export function splineTopSat(a, b, z) {
  const d = z.length - 1;
  const P = (i, j) => [(a * i) / d, (b * j) / d, z[j][i]];
  const V = [[0, 0, 0], [a, 0, 0], [a, b, 0], [0, b, 0], P(0, 0), P(d, 0), P(d, d), P(0, d)];
  const knots = `2 0 ${d} 1 ${d}`;
  const bezier = (pts) => ({
    from: pts[0], to: pts[d], t0: 0, t1: 1,
    curve: ['intcurve-curve', 'forward', '{', 'exact_int_cur', 'nubs', d, 'open', knots, ...pts.map(v3), '0', '}', 'I I'],
  });
  const row = (f) => Array.from({ length: d + 1 }, (_, k) => f(k));
  const edges = {
    '4-5': bezier(row((i) => P(i, 0))), '5-6': bezier(row((j) => P(d, j))),
    '6-7': bezier(row((i) => P(d - i, d))), '4-7': bezier(row((j) => P(0, j))),
  };
  const quad = (q) => q.map((x, k) => {
    const y = q[(k + 1) % 4], name = `${Math.min(x, y)}-${Math.max(x, y)}`;
    if (!edges[name]) edges[name] = line(V[Math.min(x, y)], V[Math.max(x, y)]);
    return [name, x > y];
  });
  const ctrl = [];
  for (let j = 0; j <= d; j++) for (let i = 0; i <= d; i++) ctrl.push(v3(P(i, j)));
  const patch = ['spline-surface', 'forward', '{', 'exact_spl_sur', 'full', 'nubs', d, d, 'open open none none', 2, 2, `0 ${d} 1 ${d}`, `0 ${d} 1 ${d}`, ...ctrl, '0', '}', 'I I I I'];
  return satSolid({
    edges,
    faces: [
      { surface: plane([0, 0, 0], [0, 0, -1]), loops: [quad([0, 3, 2, 1])] },
      { surface: patch, loops: [quad([4, 5, 6, 7])] },
      { surface: plane([0, 0, 0], [0, -1, 0]), loops: [quad([0, 1, 5, 4])] },
      { surface: plane([a, 0, 0], [1, 0, 0]), loops: [quad([1, 2, 6, 5])] },
      { surface: plane([0, b, 0], [0, 1, 0]), loops: [quad([2, 3, 7, 6])] },
      { surface: plane([0, 0, 0], [-1, 0, 0]), loops: [quad([3, 0, 4, 7])] },
    ],
  });
}

/** How much lies under the top of sliceSat's slice: straight from side to side, so its height halfway across, whose mean is that of its control heights. */
export const sliceVolume = ({ near, far, from = 0.5, w = 5 }) => { const s = (from + w / 2) / 6; return (w * 10 * near.reduce((t, z, j) => t + z + s * (far[j] - z), 0)) / near.length; };
/**
 * A slice w wide out of a block of 6 × 10 m with a bumpy loft on top, cut across it at x = from: the loft goes straight from the
 * heights `near` (control points of a Bézier curve along y, at x = 0) to `far` (at x = 6). Its two long edges go through so many points, as where a plane cuts a face.
 */
export function sliceSat({ near, far, from = 0.5, w = 5, points = 240, fit = 0.0003 }) {
  const d = near.length - 1, height = (x, y) => { let q = near.map((z, j) => z + (x / 6) * (far[j] - z)); while (q.length > 1) q = q.slice(1).map((z, j) => q[j] + (y / 10) * (z - q[j])); return q[0]; };
  const cut = (x) => { const pts = Array.from({ length: points }, (_, k) => { const y = (10 * k) / (points - 1); return [x, y, height(x, y)]; }), knots = pts.map((_, k) => `${n(k / (points - 1))} 1`).join(' '); return { from: pts[0], to: pts.at(-1), t0: 0, t1: 1, curve: ['intcurve-curve', 'forward', '{', 'int_int_cur', 'nubs', 1, 'open', points, knots, ...pts.map(v3), n(fit), '}', 'I I'] }; };
  const [a, b] = [from, from + w], P = [[a, 0, 0], [b, 0, 0], [b, 10, 0], [a, 10, 0], [a, 0, height(a, 0)], [b, 0, height(b, 0)], [b, 10, height(b, 10)], [a, 10, height(a, 10)]];
  const edges = { '4-7': cut(a), '5-6': cut(b) }, quad = (q) => q.map((x, k) => { const y = q[(k + 1) % 4], name = `${Math.min(x, y)}-${Math.max(x, y)}`; edges[name] ??= line(P[Math.min(x, y)], P[Math.max(x, y)]); return [name, x > y]; });
  const net = near.flatMap((z, j) => [[0, (10 * j) / d, z], [6, (10 * j) / d, far[j]]]);
  const top = ['spline-surface', 'forward', '{', 'skin_spl_sur', 'nubs', 1, d, '0 0 0 0', 2, 2, '0 1 1 1', `0 ${d} 1 ${d}`, ...net.map(v3), n(fit), '0 0 0 0 0 0 forward', '}', 'I I I I'];
  return satSolid({ edges, faces: [
    { surface: plane([0, 0, 0], [0, 0, -1]), loops: [quad([0, 3, 2, 1])] }, { surface: top, loops: [quad([4, 5, 6, 7])] },
    { surface: plane([0, 0, 0], [0, -1, 0]), loops: [quad([0, 1, 5, 4])] }, { surface: plane([b, 0, 0], [1, 0, 0]), loops: [quad([1, 2, 6, 5])] },
    { surface: plane([0, 10, 0], [0, 1, 0]), loops: [quad([2, 3, 7, 6])] }, { surface: plane([a, 0, 0], [-1, 0, 0]), loops: [quad([3, 0, 4, 7])] },
  ] });
}

// ---------- lofts ----------
/** Cubic Bézier arcs, end to end, near an ellipse from t0 to t1: their control points. Not on it: a quarter bulges out by 0.027% of the radius. */
function nearArc({ c, m, k }, t0, t1, arcs) {
  const at = (t) => c.map((x, i) => x + Math.cos(t) * m[i] + Math.sin(t) * k[i]), along = (t) => c.map((_, i) => -Math.sin(t) * m[i] + Math.cos(t) * k[i]);
  const d = (t1 - t0) / arcs, f = (4 / 3) * Math.tan(d / 4), out = [at(t0)];
  for (let i = 0; i < arcs; i++) {
    const a = t0 + i * d, b = a + d;
    out.push(at(a).map((x, j) => x + f * along(a)[j]), at(b).map((x, j) => x - f * along(b)[j]), at(b));
  }
  return out;
}
/**
 * A lofted surface as AutoCAD keeps one: its two sections, then a B-spline near it (cubic round the
 * sections, straight from one to the other) and how near, fit. sections: ellipses { c, nrm, m, k } (k: the short axis).
 * kind: how it says it was made; move: the B-spline put beside it; keep(fields): what is left of its data;
 * turned: its u from section to section and its v round them; seam: where round them it starts (a whole round).
 */
function loftSurface(sections, t1, arcs, { fit = 0.0003, kind = 'skin_spl_sur', move = [0, 0, 0], keep = (x) => x, turned = false, seam = 0 } = {}) {
  const rows = sections.map((s) => nearArc(s, seam, seam + t1, arcs)), net = turned ? rows[0].flatMap((_, i) => rows.map((r) => r[i])) : rows.flat();
  const ctrl = net.map((p) => v3(p.map((x, i) => x + move[i])));
  const section = ({ c, nrm, m, k }) => ['-1 -1 -1 -1 0 1 1', 'ellipse', v3(c), v3(nrm), v3(m), n(Math.hypot(...k) / Math.hypot(...m)), `F 0 F ${n(t1)}`,
    `null_surface nullbs forward 213 1 0 0 1 0 ${n(t1)} forward null_curve 0 -1 0 0 0 0 @8 null_law null_pcurve`];
  const knots = Array.from({ length: arcs + 1 }, (_, i) => `${n(i / arcs)} 3`).join(' ');
  const spline = turned ? ['nubs', 1, 3, '0 0 0 0', 2, arcs + 1, '0 1 1 1', knots, ...ctrl] : ['nubs', 3, 1, '0 0 0 0', arcs + 1, 2, knots, '0 1 1 1', ...ctrl];
  return ['spline-surface', 'forward', '{', ...keep([kind, '22800 forward forward forward', 2, ...sections.flatMap(section), '0 0', ...spline, n(fit), '0 0 0 0 0 0 forward']), '}', 'I I I I'];
}

/** A vault lofted from one half ellipse (a wide each way, b high) to another, l further along x, flat below: half of loftVolume. past: how many times as far the loft goes as the solid (cut off across it).
 * rough: its two round edges approximated, as where two surfaces cross: { off: how far over the loft their tops are, fit: how exact they say they are }. */
export function vaultSat({ from = [1, 1], to = [2, 1.5], l = 5, arcs = 2, past = 1, rough = null, ...how } = {}) {
  const section = ([a, b], x) => ({ c: [x, 0, 0], nrm: [1, 0, 0], m: [0, a, 0], k: [0, 0, b] });
  const near = ([a, b], x) => {
    const pts = nearArc({ c: [x, 0, 0], m: [0, a, 0], k: [0, 0, b] }, 0, Math.PI, 2).map((p, i) => (i > 1 && i < 5 ? [p[0], p[1], p[2] + rough.off] : p));   // (the middle one of the seven is the top)
    return { from: [x, a, 0], to: [x, -a, 0], t0: 0, t1: 1, curve: ['intcurve-curve', 'forward', '{', 'int_int_cur', 'nubs', 3, 'open', 3, '0 3 0.5 3 1 3', ...pts.map(v3), n(rough.fit), '}', 'I I'] };
  };
  const arc = ([a, b], x) => rough ? near([a, b], x) : ({ from: [x, a, 0], to: [x, -a, 0], t0: 0, t1: Math.PI, curve: ['ellipse-curve', v3([x, 0, 0]), '1 0 0', v3([0, a, 0]), n(b / a), 'I I'] });
  const A0 = [0, -from[0], 0], B0 = [0, from[0], 0], A1 = [l, -to[0], 0], B1 = [l, to[0], 0];
  return satSolid({
    edges: { arc0: arc(from, 0), arc1: arc(to, l), chord0: line(A0, B0), chord1: line(A1, B1), left: line(A0, A1), right: line(B0, B1) },
    faces: [
      { surface: plane([0, 0, 0], [0, 0, -1]), loops: [[['chord0', false], ['right', false], ['chord1', true], ['left', true]]] },
      { surface: plane([0, 0, 0], [-1, 0, 0]), loops: [[['chord0', true], ['arc0', true]]] },
      { surface: plane([l, 0, 0], [1, 0, 0]), loops: [[['chord1', false], ['arc1', false]]] },
      { surface: loftSurface([section(from, 0), section(to.map((x, i) => from[i] + past * (x - from[i])), past * l)], Math.PI, arcs, how), loops: [[['arc0', false], ['left', false], ['arc1', true], ['right', true]]] },
    ],
  });
}
/** Half a cone lofted from half an ellipse (a wide each way, b high) to a point, or to so narrow an end (tip: its half width) that it is one: a third of its half cylinder. */
export function tipSat({ a = 2, b = 1.5, l = 5, arcs = 2, tip = 0, ...how } = {}) {
  const T = [l, 0, 0], A = [0, -a, 0], B = [0, a, 0], none = tip || 1e-300;
  const arc = { from: B, to: A, t0: 0, t1: Math.PI, curve: ['ellipse-curve', '0 0 0', '1 0 0', v3([0, a, 0]), n(b / a), 'I I'] };
  const sections = [{ c: [0, 0, 0], nrm: [1, 0, 0], m: [0, a, 0], k: [0, 0, b] }, { c: T, nrm: [1, 0, 0], m: [0, none, 0], k: [0, 0, none] }];
  return satSolid({
    edges: { arc, chord: line(A, B), left: line(A, T), right: line(B, T) },
    faces: [
      { surface: plane([0, 0, 0], [0, 0, -1]), loops: [[['chord', false], ['right', false], ['left', true]]] },
      { surface: plane([0, 0, 0], [-1, 0, 0]), loops: [[['chord', true], ['arc', true]]] },
      { surface: loftSurface(sections, Math.PI, arcs, how), loops: [[['arc', false], ['left', false], ['right', true]]] },
    ],
  });
}

/** What bulletSat holds: its base, 1.2 w k, times the length of a shape whose width goes as (1 - v)² + 2 g v (1 - v). */
export const bulletVolume = ({ w = 2, k = 2, l = 5, g = 1.2 } = {}) => 1.2 * w * k * l * (1 / 5 + g / 5 + (2 * g * g) / 15);
/** Half a bullet, flat below: a bow (a cubic, 2 w wide) that gets smaller in a curve (g: how full; 0.5: a cone) to a point l up. Its two side edges are curves that go into the point. */
export function bulletSat({ w = 2, k = 2, l = 5, g = 1.2, exact = false, turned = false } = {}) {
  const bow = (f, z) => [[w * f, 0, z], [w * f, k * f, z], [-w * f, k * f, z], [-w * f, 0, z]], rows = [bow(1, 0), bow(g, l / 2), bow(0, l)], T = [0, 0, l];
  const bezier = (c) => ({ from: c[0], to: c.at(-1), t0: 0, t1: 1, curve: ['intcurve-curve', 'forward', '{', 'exact_int_cur', 'nubs', c.length - 1, 'open', `2 0 ${c.length - 1} 1 ${c.length - 1}`, ...c.map(v3), '0', '}', 'I I'] });
  const side = (i) => bezier([rows[0][i], rows[1][i], T]), net = turned ? rows[0].flatMap((_, i) => rows.map((r) => r[i])) : rows.flat(), degrees = turned ? [2, 3] : [3, 2], ends = degrees.map((d) => `0 ${d} 1 ${d}`);
  const its = exact ? ['exact_spl_sur', 'full', 'nubs', ...degrees, 'open open none none', 2, 2, ...ends, ...net.map(v3), '0'] : ['skin_spl_sur', 'nubs', ...degrees, '0 0 0 0', 2, 2, ...ends, ...net.map(v3), '1e-6', '0 0 0 0 0 0 forward'];
  return satSolid({
    edges: { bow: bezier(rows[0]), chord: line(rows[0][3], rows[0][0]), right: side(0), left: side(3) },
    faces: [
      { surface: plane([0, 0, 0], [0, 0, -1]), loops: [[['bow', true], ['chord', true]]] },
      { surface: plane([0, 0, 0], [0, -1, 0]), loops: [[['chord', false], ['right', false], ['left', true]]] },
      { surface: ['spline-surface', turned ? 'reversed' : 'forward', '{', ...its, '}', 'I I I I'], loops: [[['bow', false], ['left', false], ['right', true]]] },
    ],
  });
}
/** What bowsSat holds: at each height the width there times the mean of the bow's control heights there, whose mean over the height is Simpson's. */
export const bowsVolume = ({ from, to, l = 5, share = 1 }) => {
  const mean = (y) => y.reduce((t, x) => t + x, 0) / y.length, at = (s) => (from.w + s * (to.w - from.w)) * (mean(from.y) + s * (mean(to.y) - mean(from.y)));
  return (l * share * (at(0) + 4 * at(share / 2) + at(share))) / 6;
};
/**
 * A solid flat at y = 0 whose round side is one exact B-spline that goes straight from a bow at z = 0 to another at z = l, cut across at `share` of
 * that. A bow { w, x, y }: w wide, its middle at x, a Bézier curve over control points as far apart as each other, y high (0 at both ends). { w: 0, y all 0 }: a point.
 * at: where in the drawing its (0, 0, 0) is; turn: by how much it is turned about z there.
 */
export function bowsSat({ from, to, l = 5, share = 1, turned = false, at = [0, 0, 0], turn = 0 }) {
  const way = ([x, y, z]) => [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn), z], put = (p) => way(p).map((x, i) => x + at[i]);
  const d = from.y.length - 1, bow = ({ w, x = 0, y }, z) => y.map((h, k) => put([x + w / 2 - (w * k) / d, h, z])), low = bow(from, 0), top = bow(to, l), high = low.map((p, k) => p.map((x, i) => x + share * (top[k][i] - x)));
  const bezier = (c) => ({ from: c[0], to: c[d], t0: 0, t1: 1, curve: ['intcurve-curve', 'forward', '{', 'exact_int_cur', 'nubs', d, 'open', `2 0 ${d} 1 ${d}`, ...c.map(v3), '0', '}', 'I I'] });
  const net = turned ? low.flatMap((p, k) => [p, top[k]]) : [...low, ...top], degrees = turned ? [1, d] : [d, 1];
  return satSolid({
    edges: { low: bezier(low), high: bezier(high), front: line(low[d], low[0]), back: line(high[d], high[0]), right: line(low[0], high[0]), left: line(low[d], high[d]) },
    faces: [
      { surface: plane(put([0, 0, 0]), [0, 0, -1]), loops: [[['low', true], ['front', true]]] },
      { surface: plane(put([0, 0, l * share]), [0, 0, 1]), loops: [[['high', false], ['back', false]]] },
      { surface: plane(put([0, 0, 0]), way([0, -1, 0])), loops: [[['front', false], ['right', false], ['back', true], ['left', true]]] },
      { surface: ['spline-surface', turned ? 'reversed' : 'forward', '{', 'exact_spl_sur', 'full', 'nubs', ...degrees, 'open open none none', 2, 2, ...degrees.map((x) => `0 ${x} 1 ${x}`), ...net.map(v3), '0', '}', 'I I I I'], loops: [[['low', false], ['left', false], ['high', true], ['right', true]]] },
    ],
  });
}
/** A whole cone lofted from an ellipse (half axes a and b) to a point l higher: its side is one face all the way round, with one loop; vertex: the point is there as an edge without a curve, as ACIS may keep it. down: the point below the ellipse. */
export function spireSat({ a = 2, b = 1.5, l = 5, arcs = 4, vertex = false, down = false, ...how } = {}) {
  const z = down ? -l : l, T = [0, 0, z], base = { c: [0, 0, 0], nrm: [0, 0, 1], m: [a, 0, 0], k: [0, b, 0] }, none = 1e-300;
  const round = { from: [a, 0, 0], to: [a, 0, 0], t0: 0, t1: 2 * Math.PI, curve: ['ellipse-curve', '0 0 0', '0 0 1', v3([a, 0, 0]), n(b / a), 'I I'] };
  const side = loftSurface([base, { ...base, c: T, m: [none, 0, 0], k: [0, none, 0] }], 2 * Math.PI, arcs, how);
  if (down !== !!how.turned) side[1] = 'reversed';   // (its u × v points into the cone)
  return satSolid({
    edges: { round, ...(vertex && { tip: { from: T, to: T, t0: 0, t1: 0 } }) },
    faces: [
      { surface: plane([0, 0, 0], [0, 0, down ? 1 : -1]), loops: [[['round', !down]]] },
      { surface: side, loops: [[['round', down]], ...(vertex ? [[['tip', false]]] : [])] },
    ],
  });
}

/** What lies between two ellipses with half axes from and to, l apart, the second turned by `twist`: the whole of it. */
export const loftVolume = ({ from = [1, 1], to = [2, 1.5], l = 5, twist = 0 } = {}) => (Math.PI * l * (2 * from[0] * from[1] + (from[0] * to[1] + to[0] * from[1]) * Math.cos(twist) + 2 * to[0] * to[1])) / 6;

/** A pier lofted from one ellipse to another, l higher and turned by `twist`: its side is one face all the way round, with no edge up it. */
export function pierSat({ from = [1, 1], to = [2, 1.5], l = 5, arcs = 4, twist = 0, ...how } = {}) {
  const c = Math.cos(twist), s = Math.sin(twist), axis = (a, z) => (z ? [a * c, a * s, 0] : [a, 0, 0]);
  const section = ([a, b], z) => ({ c: [0, 0, z], nrm: [0, 0, 1], m: axis(a, z), k: z ? [-b * s, b * c, 0] : [0, b, 0] });
  const round = ([a, b], z) => { const m = axis(a, z), p = [m[0], m[1], z]; return { from: p, to: p, t0: 0, t1: 2 * Math.PI, curve: ['ellipse-curve', v3([0, 0, z]), '0 0 1', v3(m), n(b / a), 'I I'] }; };
  return satSolid({
    edges: { bottom: round(from, 0), top: round(to, l) },
    faces: [
      { surface: plane([0, 0, 0], [0, 0, -1]), loops: [[['bottom', true]]] },
      { surface: plane([0, 0, l], [0, 0, 1]), loops: [[['top', false]]] },
      { surface: loftSurface([section(from, 0), section(to, l)], 2 * Math.PI, arcs, how), loops: [[['bottom', false]], [['top', true]]] },
    ],
  });
}
