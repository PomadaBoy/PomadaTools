// The ACIS data of a 3D solid, region or body (3DSOLID, REGION, BODY), read into its faces.
// AutoCAD keeps such a solid as exact surfaces trimmed by edges, in ACIS's text form (SAT: older
// drawings) or its binary form (SAB, and "ASM BinaryFile4" from AutoCAD 2013 on). This reads
// both into a body: faces, each with its surface and loops of edges, each edge with its curve,
// its end points and its range on the curve. acismesh.js meshes the body. Pure: testable in Node.
//
// A record is a type ("face", "plane-surface"), three fields every record has (attribute, id and
// one more pointer, from ACIS 7 on; none before) and its own fields. Pointers are record numbers.
// Curves between curved faces and spline surfaces keep their data in subtypes: { … } blocks,
// numbered in the order they open, which later ones reuse as { ref n }.

const MAGICS = ['ACIS BinaryFile', 'ASM BinaryFile4'];
const dec = new TextDecoder('latin1');

/** True for the binary form (SAB / ASM). */
export function isBinaryAcis(bytes) {
  const head = dec.decode(bytes.subarray(0, 15));
  return MAGICS.includes(head);
}

// Tokens: { k, v }. k: 'n' number, 'p' pointer, 'w' word, 's' string, 'b' logical, 'v' vector
// (3 numbers), '{' a subtype (v: its tokens).

/** The binary form's records: [{ type, toks }] and its subtypes in the order they open. */
function sabRecords(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = bytes.length;
  let i = 15 + 16; // magic, then version, records, entities and flags as plain 32-bit integers
  const str = (len) => { const s = dec.decode(bytes.subarray(i, i + len)); i += len; return s; };
  const records = [], subtypes = [];
  let toks = null, stack = [], type = '';
  const push = (t) => { if (toks) toks.push(t); };
  while (i < n) {
    const tag = bytes[i++];
    switch (tag) {
      case 0x02: push({ k: 'n', v: bytes[i++] }); break;
      case 0x03: push({ k: 'n', v: dv.getInt16(i, true) }); i += 2; break;
      case 0x04: case 0x15: push({ k: 'n', v: dv.getInt32(i, true) }); i += 4; break;
      case 0x05: push({ k: 'n', v: dv.getFloat32(i, true) }); i += 4; break;
      case 0x06: push({ k: 'n', v: dv.getFloat64(i, true) }); i += 8; break;
      case 0x07: { const len = bytes[i++]; push({ k: 's', v: str(len) }); break; }
      case 0x08: { const len = dv.getUint16(i, true); i += 2; push({ k: 's', v: str(len) }); break; }
      case 0x09: case 0x12: { const len = dv.getUint32(i, true); i += 4; push({ k: 's', v: str(len) }); break; }
      case 0x0a: push({ k: 'b', v: true }); break;
      case 0x0b: push({ k: 'b', v: false }); break;
      case 0x0c: push({ k: 'p', v: dv.getInt32(i, true) }); i += 4; break;
      case 0x0d: case 0x0e: {
        const name = str(bytes[i++]);
        if (!toks) {
          // a record starts: sub-idents (0x0e) and its ident (0x0d), e.g. "plane" "surface"
          type += tag === 0x0e ? `${name}-` : name;
          if (tag === 0x0d) {
            if (/^End-of-/.test(name)) return { records, subtypes };
            toks = [];
          }
        } else push({ k: 'w', v: name });
        break;
      }
      case 0x0f: {
        const sub = [];
        push({ k: '{', v: sub });
        subtypes.push(sub); // numbered as they open; a { ref n } gives its number back
        stack.push(toks);
        toks = sub;
        break;
      }
      case 0x10: {
        if (toks[0]?.k === 'w' && toks[0].v === 'ref' && subtypes[subtypes.length - 1] === toks) subtypes.pop();
        toks = stack.pop();
        break;
      }
      case 0x11:
        if (toks && !stack.length) { records.push({ type, toks }); toks = null; type = ''; }
        break;
      case 0x13: case 0x14:
        push({ k: 'v', v: [dv.getFloat64(i, true), dv.getFloat64(i + 8, true), dv.getFloat64(i + 16, true)] });
        i += 24;
        break;
      case 0x16: push({ k: 'n', v: dv.getFloat64(i, true) }); push({ k: 'n', v: dv.getFloat64(i + 8, true) }); i += 16; break;
      case 0x17: push({ k: 'n', v: Number(dv.getBigInt64(i, true)) }); i += 8; break;
      default:
        // the header (product, version, date, units, tolerances) comes before the first record
        if (!toks && !type) continue;
        throw new Error(`ACIS binary data: unknown tag ${tag} at ${i - 1}`);
    }
  }
  return { records, subtypes };
}

/**
 * The text form's records. The header is three lines (version and counts; product, ACIS version
 * and date; units and tolerances; before ACIS 2 only the first), then records ending in "#",
 * maybe numbered ("-12 face …").
 */
function satRecords(text) {
  let i = 0;
  const n = text.length;
  // skip the header's lines
  const header = parseInt(text, 10) < 200 ? 1 : 3;
  for (let lines = 0; lines < header && i < n; i++) if (text[i] === '\n') lines++;
  const records = [], subtypes = [];
  let toks = null, stack = [], type = '';
  const isSpace = (c) => c === ' ' || c === '\n' || c === '\r' || c === '\t';
  while (i < n) {
    while (i < n && isSpace(text[i])) i++;
    if (i >= n) break;
    const c = text[i];
    if (c === '@') { // a string: @length text
      let j = i + 1;
      while (j < n && !isSpace(text[j])) j++;
      const len = Number(text.slice(i + 1, j));
      const s = text.substr(j + 1, len);
      i = j + 1 + len;
      if (toks) toks.push({ k: 's', v: s });
      continue;
    }
    let j = i;
    while (j < n && !isSpace(text[j])) j++;
    const w = text.slice(i, j);
    i = j;
    if (!toks) {
      if (/^-?\d+$/.test(w)) continue; // a record number
      if (/^End-of-/.test(w)) break;
      type = w;
      toks = [];
      continue;
    }
    if (w === '#') {
      if (!stack.length) { records.push({ type, toks }); toks = null; }
      continue;
    }
    if (w === '{') { const sub = []; toks.push({ k: '{', v: sub }); subtypes.push(sub); stack.push(toks); toks = sub; continue; }
    if (w === '}') {
      if (toks[0]?.k === 'w' && toks[0].v === 'ref' && subtypes[subtypes.length - 1] === toks) subtypes.pop();
      toks = stack.pop();
      continue;
    }
    if (w[0] === '$') { toks.push({ k: 'p', v: Number(w.slice(1)) }); continue; }
    const num = Number(w);
    if (w !== '' && !Number.isNaN(num) && /^[-+.\d]/.test(w)) { toks.push({ k: 'n', v: num }); continue; }
    toks.push({ k: 'w', v: w });
  }
  return { records, subtypes };
}

// The text form's words for a true logical (any other is false): the binary form writes true / false.
const TRUE_WORDS = new Set(['reversed', 'reversed_v', 'reverse_v', 'reversed_u', 'double', 'out', 'T', 'true']);

/** Reads a record's tokens in order. */
class Cursor {
  constructor(toks) { this.toks = toks; this.i = 0; }
  peek() { return this.toks[this.i]; }
  next() { return this.toks[this.i++]; }
  ptr() { const t = this.next(); return t?.k === 'p' ? t.v : -1; }
  num() {
    const t = this.next();
    if (t?.k === 'n') return t.v;
    if (t?.k === 'w' && t.v === 'I') return Infinity;
    return NaN;
  }
  /** A position or direction: one vector token, or three numbers. */
  vec() {
    const t = this.peek();
    if (t?.k === 'v') { this.i++; return t.v; }
    return [this.num(), this.num(), this.num()];
  }
  logical() {
    const t = this.next();
    if (t?.k === 'b') return t.v;
    if (t?.k === 'w') return TRUE_WORDS.has(t.v);
    if (t?.k === 'n') return t.v !== 0;
    return false;
  }
  /** One end of a range: null when unbounded (I, or false), else its number (F x, or true x). */
  bound() {
    const t = this.next();
    if (t?.k === 'b') return t.v ? this.num() : null;
    if (t?.k === 'w') return t.v === 'F' ? this.num() : null;
    if (t?.k === 'n') return t.v;
    return null;
  }
  optionalNum() { if (this.peek()?.k === 'n') this.i++; }
  sub() { const t = this.peek(); if (t?.k === '{') { this.i++; return t.v; } return null; }
}

/** The kind of a record: "face", "plane-surface" → its last part and its first, e.g. tcoedge → coedge. */
const baseOf = (type) => type.slice(type.lastIndexOf('-') + 1);
const firstOf = (type) => type.slice(0, type.indexOf('-') < 0 ? type.length : type.indexOf('-'));

/**
 * A B-spline from a subtype's tokens, starting at its "nubs" / "nurbs" word: { degree, knots,
 * ctrl ([x, y, z, (w)] flat), rational } for a curve; with surface true, { du, dv, knotsU,
 * knotsV, nu, nv, ctrl, rational }, control points with u running fastest. ACIS writes knots as
 * values with multiplicities, the end ones degree times: the full vector gets one more at each end.
 */
function readBs(c, surface) {
  const head = c.next();
  if (head?.k !== 'w' || (head.v !== 'nubs' && head.v !== 'nurbs')) return null;
  const rational = head.v === 'nurbs';
  const knotsOf = (count, degree) => {
    const vals = [], mults = [];
    for (let k = 0; k < count; k++) { vals.push(c.num()); mults.push(c.num()); }
    const out = [];
    vals.forEach((v, k) => { for (let m = 0; m < mults[k]; m++) out.push(v); });
    if (mults[0] === degree) out.unshift(vals[0]);
    if (mults[mults.length - 1] === degree) out.push(vals[vals.length - 1]);
    return out;
  };
  const dim = rational ? 4 : 3;
  const readCtrl = (count) => {
    const ctrl = new Float64Array(count * 4);
    for (let k = 0; k < count; k++) {
      const t = c.peek();
      if (t?.k === 'v') { c.i++; ctrl.set(t.v, k * 4); ctrl[k * 4 + 3] = rational ? c.num() : 1; } else {
        for (let d = 0; d < dim; d++) ctrl[k * 4 + d] = c.num();
        if (!rational) ctrl[k * 4 + 3] = 1;
      }
    }
    return ctrl;
  };
  if (!surface) {
    const degree = c.num();
    c.next(); // open, closed or periodic
    const count = c.num();
    const knots = knotsOf(count, degree);
    const n = knots.length - degree - 1;
    if (!(n > degree) || n > 1e6) return null;
    return { degree, knots, ctrl: readCtrl(n), n, rational };
  }
  const du = c.num(), dv = c.num();
  for (let k = 0; k < 4; k++) c.next(); // open, closed or periodic, and singularities, each way
  const cu = c.num(), cv = c.num();
  const knotsU = knotsOf(cu, du), knotsV = knotsOf(cv, dv);
  const nu = knotsU.length - du - 1, nv = knotsV.length - dv - 1;
  if (!(nu > du && nv > dv) || nu * nv > 1e7) return null;
  return { du, dv, knotsU, knotsV, nu, nv, ctrl: readCtrl(nu * nv), rational };
}

/** The tokens of a subtype, following { ref n } to the one it reuses. */
function resolve(sub, subtypes) {
  for (let hops = 0; sub && hops < 8; hops++) {
    if (sub[0]?.k === 'w' && sub[0].v === 'ref') sub = subtypes[sub[1]?.v];
    else return sub;
  }
  return null;
}

/**
 * How many fields the records start with: an attribute pointer, and from ACIS 7 on an id and a
 * history pointer. Told by the body's record, which has three pointers of its own after them (its
 * lumps, wires and transform): a point's x would pass for an id.
 */
function leadOf(records) {
  const toks = records.find((r) => baseOf(r.type) === 'body')?.toks;
  if (!toks) return 3;
  if (toks[1]?.k !== 'n') return 1;
  return [2, 3, 4, 5].every((k) => toks[k]?.k === 'p') ? 3 : 2;
}

/**
 * Reads the ACIS data (Uint8Array, either form; or the text as a string). Returns { faces,
 * transform }: faces [{ surface, reversed, double, loops: [[{ edge, reversed }]] }], reversed when
 * the solid's outside is on the other side than the surface's normal (a hole's or a pocket's
 * side), edges shared by the coedges of the faces on either side; transform: the body's 4×4
 * matrix (row-major) or null. An edge's t0 and t1 are null in ACIS before 5, its curve null at a
 * tip.
 */
export function readAcis(data) {
  const { records, subtypes } = typeof data === 'string' ? satRecords(data)
    : isBinaryAcis(data) ? sabRecords(data) : satRecords(dec.decode(data));
  const lead = leadOf(records);
  /** A record's own fields, after those every record starts with. */
  const fields = (r) => { const c = new Cursor(r.toks); c.i = lead; return c; };
  const cache = new Map();
  const memo = (i, make) => {
    if (cache.has(i)) return cache.get(i);
    const v = records[i] ? make(records[i]) : null;
    cache.set(i, v);
    return v;
  };
  const point = (i) => memo(i, (r) => (baseOf(r.type) === 'point' ? fields(r).vec() : null));
  const curve = (i) => memo(i, (r) => readCurve(r, fields(r), subtypes));
  const surface = (i) => memo(i, (r) => readSurface(r, fields(r), subtypes));

  const vertex = (i) => memo(i, (r) => {
    const c = fields(r);
    c.ptr(); // an edge
    c.optionalNum();
    return point(c.ptr());
  });
  const edge = (i) => memo(i, (r) => {
    const c = fields(r);
    const v1 = c.ptr();
    const t0 = c.peek()?.k === 'n' ? c.num() : null;
    const v2 = c.ptr();
    const t1 = c.peek()?.k === 'n' ? c.num() : null;
    c.ptr(); // a coedge
    const cu = c.ptr();
    const reversed = c.logical();
    return { start: vertex(v1), end: vertex(v2), t0, t1, reversed, curve: curve(cu) };
  });
  const coedge = (i) => {
    const r = records[i];
    if (!r || baseOf(r.type) !== 'coedge') return null;
    const c = fields(r);
    const next = c.ptr(); c.ptr(); c.ptr(); // previous, partner
    const ed = c.ptr();
    const reversed = c.logical();
    return { next, edge: edge(ed), reversed };
  };
  const loopOf = (first) => {
    const out = [];
    for (let i = first, guard = 0; i >= 0 && guard < 100000; guard++) {
      const ce = coedge(i);
      if (!ce || !ce.edge) return null;
      out.push({ edge: ce.edge, reversed: ce.reversed });
      i = ce.next;
      if (i === first) return out;
    }
    return out.length ? out : null;
  };

  const faces = [];
  let transform = null;
  records.forEach((r, i) => {
    const base = baseOf(r.type);
    if (base === 'body' && !transform) {
      const c = fields(r);
      c.ptr(); c.ptr();
      const tr = c.ptr();
      if (tr >= 0 && records[tr] && baseOf(records[tr].type) === 'transform') transform = readTransform(fields(records[tr]));
      return;
    }
    if (base !== 'face') return;
    const c = fields(r);
    c.ptr(); // the next face
    let lp = c.ptr();
    c.ptr(); c.ptr(); // shell, subshell
    const surf = c.ptr();
    const reversed = c.logical();
    const double = c.logical();
    const loops = [];
    for (let guard = 0; lp >= 0 && guard < 10000; guard++) {
      const lr = records[lp];
      if (!lr || baseOf(lr.type) !== 'loop') break;
      const lc = fields(lr);
      const next = lc.ptr();
      const loop = loopOf(lc.ptr());
      if (loop) loops.push(loop);
      lp = next;
    }
    faces.push({ surface: surface(surf), reversed, double, loops });
  });
  return { faces, transform };
}

/** A transform record: a 3×3 matrix (rows), a translation, a scale; as a row-major 4×4 (geom.js). */
function readTransform(c) {
  const nums = [];
  while (nums.length < 13 && c.peek()) {
    const t = c.next();
    if (t.k === 'v') nums.push(...t.v);
    else if (t.k === 'n') nums.push(t.v);
    else break;
  }
  if (nums.length < 12) return null;
  const s = nums.length > 12 && Number.isFinite(nums[12]) ? nums[12] : 1;
  const a = nums;
  // ACIS maps a point as a row vector: p' = (p · A) · scale + t
  return [
    a[0] * s, a[3] * s, a[6] * s, a[9],
    a[1] * s, a[4] * s, a[7] * s, a[10],
    a[2] * s, a[5] * s, a[8] * s, a[11],
    0, 0, 0, 1,
  ];
}

/** A curve: straight { root, dir }, ellipse { center, normal, major, ratio }, or a B-spline one. c: its fields. */
function readCurve(r, c, subtypes) {
  const kind = firstOf(r.type);
  if (baseOf(r.type) !== 'curve') return null;
  switch (kind) {
    case 'straight': return { kind, root: c.vec(), dir: c.vec() };
    case 'ellipse': return { kind, center: c.vec(), normal: c.vec(), major: c.vec(), ratio: c.num() };
    case 'intcurve': {
      const reversed = c.logical();
      const sub = resolve(c.sub(), subtypes);
      return bsCurve(sub, reversed) ?? { kind: 'unknown', name: subName(sub) };
    }
    default: return { kind: 'unknown', name: kind };
  }
}

const subName = (sub) => (sub?.[0]?.k === 'w' ? sub[0].v : '?');

/** The B-spline an intcurve's subtype keeps: the curve itself, or its fitted approximation, and how near that says it is (fit; 0 when it does not). */
function bsCurve(sub, reversed) {
  if (!sub) return null;
  const at = sub.findIndex((t) => t.k === 'w' && (t.v === 'nubs' || t.v === 'nurbs' || t.v === 'nullbs'));
  if (at < 0 || sub[at].v === 'nullbs') return null;
  const c = new Cursor(sub);
  c.i = at;
  const bs = readBs(c, false);
  const fit = bs && c.peek()?.k === 'n' ? c.num() : 0;
  return bs ? { kind: 'bspline', reversed, bs, fit: fit > 0 && Number.isFinite(fit) ? fit : 0, name: subName(sub) } : null;
}

// Spline surfaces that are their B-spline (an "exact" one). The others are kept by how they were made.
const EXACT_SPLINES = new Set(['exact_spl_sur', 'exactsur']);

/**
 * The B-spline that a surface kept by how it was made (a loft: "skin", a sweep, an offset …) has beside
 * that: { bs, fit }, fit how far it may be from the surface itself. Whatever the kind, it is looked for in
 * one form, the one lofts have: the B-spline, then that number. null when it is not there (ACIS may leave it out), or when it can't be
 * told for certain: a number that makes no sense, or more than one of them.
 */
function fittedSpline(sub) {
  const found = [];
  const whole = (i, lo, hi) => sub[i]?.k === 'n' && Number.isInteger(sub[i].v) && sub[i].v >= lo && sub[i].v <= hi;
  sub?.forEach(({ k, v }, at) => {
    if (k !== 'w' || (v !== 'nubs' && v !== 'nurbs')) return;
    // degrees, four words on how it closes, how many knots each way, the knots with how often each comes
    if (!whole(at + 1, 1, 25) || !whole(at + 2, 1, 25) || !whole(at + 7, 2, sub.length) || !whole(at + 8, 2, sub.length)) return;
    let i = at + 9;
    for (const [count, degree] of [[sub[at + 7].v, sub[at + 1].v], [sub[at + 8].v, sub[at + 2].v]]) {
      for (let j = 0; j < count; j++, i += 2) if (sub[i]?.k !== 'n' || (j && !(sub[i].v > sub[i - 2].v)) || !whole(i + 1, 1, degree + 1)) return;
    }
    const c = new Cursor(sub);
    c.i = at;
    const bs = readBs(c, true), fit = c.peek()?.k === 'n' ? c.num() : NaN;
    if (bs && fit >= 0 && Number.isFinite(fit) && bs.ctrl.every((x, j) => Number.isFinite(x) && (j % 4 < 3 || x > 0))) found.push({ bs, fit });
  });
  return found.length === 1 ? found[0] : null;
}

/**
 * A surface: plane, cone (cylinders too), sphere, torus, or spline: its B-spline bs, with fit when that is
 * only near it (null: none to be had for certain). c: its fields.
 */
function readSurface(r, c, subtypes) {
  if (baseOf(r.type) !== 'surface') return null;
  const kind = firstOf(r.type);
  switch (kind) {
    case 'plane': return { kind, root: c.vec(), normal: c.vec() };
    case 'cone': {
      const center = c.vec(), normal = c.vec(), major = c.vec(), ratio = c.num();
      c.bound(); c.bound();
      const sin = c.num(), cos = c.num();
      return { kind, center, normal, major, ratio, sin, cos };
    }
    case 'sphere': {
      const center = c.vec(), radius = c.num(), origin = c.vec(), pole = c.vec();
      return { kind, center, radius, origin, pole };
    }
    case 'torus': {
      const center = c.vec(), normal = c.vec(), R = c.num(), r2 = c.num(), origin = c.vec();
      return { kind, center, normal, R, r: r2, origin };
    }
    case 'spline': {
      const reversed = c.logical();
      const sub = resolve(c.sub(), subtypes);
      const name = subName(sub);
      if (!EXACT_SPLINES.has(name)) return { kind, name, reversed, ...(fittedSpline(sub) ?? { bs: null }) };
      const at = sub.findIndex((t) => t.k === 'w' && (t.v === 'nubs' || t.v === 'nurbs'));
      let bs = null;
      if (at >= 0) { const sc = new Cursor(sub); sc.i = at; bs = readBs(sc, true); }
      return { kind, name, reversed, bs };
    }
    default: return { kind, name: kind };
  }
}
