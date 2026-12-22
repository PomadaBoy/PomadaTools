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
