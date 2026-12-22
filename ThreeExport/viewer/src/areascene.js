// The Areas in the scene (CONTEXT.md: Area): each one's face found again from where it was
// clicked (areas.js, faces.js) on the solid of its Element or Part as built, measured, and drawn
// as a thin sheet just in front of it. They hang under a group of their own, not in the File's
// scene, so measuring, sketching and the scene's size never see them; what clicks should hit them
// ask for `root` too.
//
// An Area is a record like an Element's, so the Look, the Selection, Filter, Colour by and
// Quantities take it as they take an Element: { key, area: true, id, type, of (its Element), on
// (that Element, or the Part it is on), face (faces.js), m (its m²: areas.js measured), d (areas.js areaData), obj (its group;
// obj.userData is d), meshes, model, offset (its Element's: they move together), box0, center0
// (as built), match }. Its Element gets e.areas: its Areas, or null. One cut by lines is a piece
// of its face (facecut.js: face.piece, face.whole) and has outline: [a LineSegments], its edges.
// One cut by Elements (by) is a part of its face too (covered.js), which lines may cut again:
// base is the face its lines are drawn on (that part, or the whole face), lined: whether they cut it.
//
// One split at the Zones is several records, one for each Part of its Element it is on (zonecut.js):
// split: true, zoneId (the Part's Zone, '' for none), on: that Part, key: pieceKey. What the records
// of an Area share is its mark: { id, type, of, on, face: before the Zones divide it, whole, base,
// ..., pieces: [{ zone, on, x, s, face }], those taken off too, or null, items: its records }.
import * as THREE from 'three';
import { asBuiltSolid, numbers } from './partscene.js';
import { wholeFace, curvedFace, onTriangle, trianglesOn, pickTriangles, REACH } from './faces.js';
import { inFace, normalOf, to2, to3, triangles } from './sketch.js';
import { cutFace, inPiece, pieceAt, boxOf as boxOf2 } from './facecut.js';
import { coverOf, coverOfFace, coversFaces, cutByCovers, FRONT } from './covered.js';
import { addUp, openingsAt, ringShares, splitFlat } from './zonecut.js';
import { areaKey, pieceKey, areaData, areaName, measured, NEAR } from './areas.js';

/** How far in front of its face an Area is drawn (metres). */
const LIFT = 0.002;
const SOLIDS = 40, KEEP = 150000;   // Elements' solids kept while the pointer goes over them, and their triangles

const HEAVY = 40000;   // triangles: about 0.15 s to make the solid
const QUICK = 2500;    // about 10 ms: no more than that while the pointer moves
const FEW = 25;        // Elements against a face, and sides of it, that are cut in as little
const SIDES = 250;
const DETAIL = 8000;   // triangles of those Elements together
/** How many triangles an Element is drawn with. */
const trianglesOf = (x) => x.meshes.reduce((t, m) => t + (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3, 0);

const OUTLINE = 0x1b222c;   // the edges of a piece: two beside each other have the same colour

const arr = (v) => [v.x, v.y, v.z];
const _p = new THREE.Vector3();
const boxOf = (x) => `${arr(x.box0.min)},${arr(x.box0.max)}`;

/** Whether q (about the solid's middle), seen from where n points (null: from anywhere), is on the face r found on solid s. */
function isOn(s, { face, side }, q, n) {
  if (face.flat) {
    const { plane } = face.flat, N = normalOf(plane), d = q.map((v, i) => v - plane.origin[i]);
    return (!n || side * (N[0] * n[0] + N[1] * n[1] + N[2] * n[2]) > 0.9999) && Math.abs(d[0] * N[0] + d[1] * N[1] + d[2] * N[2]) < 1e-3 && (face.piece ? inPiece(face.piece, to2(plane, q)) : inFace(face.flat, to2(plane, q), 1e-4));
  }
  // a curved one: on one of its triangles
  const way = n && n.map((v) => side * v);
  return face.ids.some((f) => onTriangle(s, f, q, way));
}

const _ray = new THREE.Ray();
/** An Element's triangles straight in front of and behind a point q of a face, by its meshes' spatial indexes: covered.js column. */
function columnAt(local, q) {
  const out = { over: 0, under: 0, above: Infinity, below: -Infinity, leaves: false, enters: false };
  for (const { tree, back, dir, size } of local) for (const s of [1, -1]) {
    _ray.origin.set(q[0], q[1], FRONT).applyMatrix4(back);
    _ray.direction.copy(dir).multiplyScalar(s);
    for (const h of tree.raycast(_ray, THREE.DoubleSide)) {
      const t = h.distance * size, away = h.face.normal.dot(dir) > 0;   // it looks away from the face
      if (s > 0) { out.over++; if (FRONT + t < out.above) { out.above = FRONT + t; out.leaves = away; } } else { out.under++; if (FRONT - t > out.below) { out.below = FRONT - t; out.enters = !away; } }
    }
  }
  return out;
}

export class AreaItems {
  constructor() {
    this.byKey = new Map();
    this.lost = [];        // the Areas (areas.js) whose face is not there now, their File in the scene
    this.root = new THREE.Group();
    this.root.name = 'areas';
    this._solids = new Map();
    this._cuts = new WeakMap();   // a face -> the pieces it is cut into, by the lines (lines -> pieces)
    this._near = new WeakMap();   // a whole face -> the Elements beside it (_beside)
    this._covers = new WeakMap(); // a whole face -> what stands against it (_against)
    this._parts = new WeakMap();  // a whole face -> { key, r: covered.js cutByCovers }
    this._zones = new WeakMap();  // a face -> { parts, list: what of it is on each Part (_zoned) }
    this._ids = new WeakMap();    // faces told apart in keys
    this._lastId = 0;
    /** What may stand against a face: list(): every Element; now(): a text that changes when one comes, goes or is moved. Set by the page. */
    this.around = { list: () => [], now: () => '' };
    /** The Zones that divide an Element, in order: [{ id, cells: zones.js zoneCells, about c }]. Set by the page. */
    this.zonesOf = () => [];
    this._marks = new Map();      // Area id -> its mark
    this.changed = new Map();     // Areas (id) whose net area changed with the Files: { was, now }, m², until seen
    this._nets = new Map();
    this._scene = null;
  }

  /** Every Area in the scene, in the order they were marked; a split one as its pieces. */
  get all() { return [...this.byKey.values()]; }
  /** What was marked, each once however the Zones divide it: the marks (above). */
  get marks() { return [...this._marks.values()]; }
  get size() { return this.byKey.size; }

  /** The solid of an Element or Part as built, kept for the next question about it, with the faces found on it. */
  _solid(x) {
    const r = this._kept(x) ?? { at: boxOf(x), meshes: x.meshes, faces: [], ...asBuiltSolid(x) };
    this._solids.delete(x);
    this._solids.set(x, r);
    let n = 0;
    for (const k of this._solids.values()) n += k.s.t.length / 3;
    for (const [k, old] of this._solids) {
      if (old === r || (this._solids.size <= SOLIDS && n <= KEEP)) break;
      this._solids.delete(k);
      n -= old.s.t.length / 3;
    }
    return r;
  }

  _kept(x) {
    const r = this._solids.get(x);
    return r && r.at === boxOf(x) && r.meshes === x.meshes ? r : null;
  }

  /** Whether the first question about x takes long (its solid not made yet, and big): not one to ask for a pointer passing over; moving: nor one still on its way. */
  isHeavy(x, moving = false) {
    if (this._kept(x)) return false;
    return trianglesOf(x) > (moving ? QUICK : HEAVY);
  }

  /** Whether what cuts the face found (_cutBy, the same arguments) takes longer to work out than a moving pointer can wait. */
  isBusy(found, near, before) {
    const { face } = found;
    if (!face.flat || this._parts.get(face)?.key === this._cutKey(found, near, this._level(found, before))) return false;
    if (face.flat.edges.length > SIDES) return true;
    const beside = this._beside(found, near);
    return beside.length > FEW || beside.reduce((t, e) => t + trianglesOf(e), 0) > DETAIL;
  }

  /** The Elements whose boxes come near the flat face found, of the kinds that cut (not x's own). */
  _beside({ x, c, face }, near) {
    const key = `${near}|${this.around.now()}`, kept = this._near.get(face);
    if (kept?.key === key) return kept.list;
    const { plane, edges } = face.flat, box = new THREE.Box3(), host = x.of ?? x;
    for (const [a, b] of edges) box.expandByPoint(_p.set(...to3(plane, [a, b])));
    box.translate(c).expandByScalar(Math.max(near, FRONT) + 0.001);
    const list = this.around.list().filter((e) => e !== host && e.meshes.length && e.box0.intersectsBox(box) && coversFaces(e.d.category));
    this._near.set(face, { key, list });
    return list;
  }

  /** The face at p (Vector3, as built) of x facing n: the way the reader sees it, or (an open shape seen from its back) the other way. */
  _find(x, p, n, reach = 0) {
    const { s, c, faces } = this._solid(x);
    // one object for a face, however often it is found: what is worked out for it is kept with it
    const same = (r) => {
      const had = faces.find((f) => f.side === r.side && f.face.id === r.face.id);
      if (!had) { if (x.part && r.face.flat) this._openPart(r, p, n); faces.push(r); }
      return had ?? r;
    };
    const at = [p.x - c.x, p.y - c.y, p.z - c.z], N = arr(n), back = N.map((v) => -v);
    const face = wholeFace(s, at, N, { reach });
    if (face) return same({ x, s, c, face, side: 1 });
    const behind = wholeFace(s, at, back, { reach });
    return behind && same({ x, s, c, face: behind, side: -1 });
  }

  /**
   * The whole face of x (an Element or a Part) at point, facing normal (Vector3s, as built), or
   * null: { x, s, c, face (faces.js wholeFace), side }. Those found are kept with the solid: the
   * pointer moving over the same faces asks again and again.
   */
  faceAt(x, point, normal) {
    const { s, c, faces } = this._solid(x), q = [point.x - c.x, point.y - c.y, point.z - c.z], n = arr(normal);
    return faces.find((r) => isOn(s, r, q, n)) ?? this._find(x, point, normal);
  }

  /** The face of its Element that the face found on a Part (faceAt) is on, as faceAt gives it; the one found when that is on none (where the Element was cut). */
  hostFace(found, point, normal) {
    const { x } = found;
    return (x.part && this.faceAt(x.of, point, normal)) || found;
  }

  /** A Part's flat face just found, r: its openings are its Element's face's, as far as they are in its Zone. (By itself it would take a Zone in the middle of it for one, and half a window for none.) */
  _openPart(r, p, n) {
    const { x, face } = r, host = this.faceAt(x.of, p, n), its = host?.face.flat && this._zoned(host)?.find((z) => z.zone === (x.zone ?? ''));
    if (!its) return;
    // from its Element's plane to this one's, and back; where: the middle of its biggest triangle
    const from = host.face.flat.plane, to = face.flat.plane, d = [0, 1, 2].map((i) => host.c.getComponent(i) - r.c.getComponent(i));
    const lay = (ring) => ring.map((q) => to2(to, to3(from, q).map((v, i) => v + d[i]))), size = (t) => (t[2] - t[0]) * (t[5] - t[1]) - (t[3] - t[1]) * (t[4] - t[0]);
    const big = face.flat.tris.reduce((a, b) => (size(b) > size(a) ? b : a)), where = [(big[0] + big[2] + big[4]) / 3, (big[1] + big[3] + big[5]) / 3];
    const { gaps, ...sizes } = openingsAt(its.face, to2(from, to3(to, where).map((v, i) => v - d[i])));
    Object.assign(face, sizes, { gaps: gaps.map((g) => Object.assign(lay(g), { of: g.of, holes: g.holes.map(lay) })) });
  }

  /** The edges and the triangles a Part has in a plane (about c), facing as it does: zonecut.js splitFlat's part. */
  _lying(part, plane, c) {
    const n = normalOf(plane), tris = [], open = new Map(), key = (x, y) => `${Math.round(x * 1e5)},${Math.round(y * 1e5)}`;
    for (const m of part.meshes) {
      const M = m.matrixWorld.elements, o = [0, 1, 2].map((i) => M[12 + i] - part.offset.getComponent(i) - c.getComponent(i) - plane.origin[i]);
      const row = (d) => [0, 1, 2].map((k) => d[0] * M[4 * k] + d[1] * M[4 * k + 1] + d[2] * M[4 * k + 2]).concat(d[0] * o[0] + d[1] * o[1] + d[2] * o[2]);
      const U = row(plane.u), V = row(plane.v), N = row(n), pos = numbers(m.geometry.getAttribute('position')), index = m.geometry.index?.array, count = index ? index.length : pos.length / 3;
      const X = (R, i) => R[0] * pos[i] + R[1] * pos[i + 1] + R[2] * pos[i + 2] + R[3];
      for (let k = 0; k + 2 < count; k += 3) {
        const at = [0, 1, 2].map((j) => 3 * (index ? index[k + j] : k + j));
        if (at.some((i) => Math.abs(X(N, i)) > 1.01 * FRONT)) continue;   // as even as a flat face is (sketch.js faceOf)
        const [a, b, d] = at.map((i) => [X(U, i), X(V, i)]);
        if (!((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]) > 1e-12)) continue;   // none, or its back
        tris.push([a, b, d]);
        for (const [p, q] of [[a, b], [b, d], [d, a]]) {
          const i = key(...p), j = key(...q);
          if (i === j) continue;
          if (open.has(`${j}|${i}`)) open.delete(`${j}|${i}`); else open.set(`${i}|${j}`, [p, q]);
        }
      }
    }
    const boxes = tris.map(boxOf2), side = (p, a, b) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    return {
      id: part.zone ?? '', lines: [...open.values()],
      has: (q) => tris.some(([a, b, d], i) => { const x = boxes[i]; return q[0] >= x[0] && q[0] <= x[2] && q[1] >= x[1] && q[1] <= x[3] && side(q, a, b) >= 0 && side(q, b, d) >= 0 && side(q, d, a) >= 0; }),
    };
  }

  /**
   * What the Zones divide a face into (the face found on an Element that is cut: { x, s, c, face,
   * side }): [{ zone: the id, '' for none, on: that Part, x, s: what face.ids are of, face }], all
   * about c; null when its Element is not cut. Kept with the face.
   */
  _zoned({ x: e, s, c, face }) {
    if (!e.parts || e.part) return null;
    const kept = this._zones.get(face);
    if (kept?.parts === e.parts) return kept.list;
    const zones = this.zonesOf(e, c), partOf = new Map(e.parts.map((p) => [p.zone ?? '', p]));
    let list;
    if (face.flat) {
      list = splitFlat(face, e.parts.map((p) => this._lying(p, face.flat.plane, c)), zones).map((r) => ({ zone: r.id, on: partOf.get(r.id), x: e, s, face: r.face }));
    } else {
      list = [];
      for (const p of e.parts) {
        const { s: k, c: at } = this._solid(p), d = [0, 1, 2].map((i) => at.getComponent(i) - c.getComponent(i)), ids = trianglesOn(s, face.ids, k, d);
        if (!ids.length) continue;
        const solid = pickTriangles(k, ids, d);
        list.push({ zone: p.zone ?? '', on: p, x: p, s: solid, face: { ...curvedFace(solid, ids.map((_, i) => i)), id: face.id } });
      }
      addUp(list, face);
      // its holes: a Zone goes through one as it goes through the face
      const here = zones.filter((z) => list.some((r) => r.zone === z.id)), big = list.reduce((a, b) => (b.face.area > a.face.area ? b : a), list[0]), opens = new Map(list.map((r) => [r, []]));
      face.rings.forEach((ring, i) => { for (const h of ringShares(ring, here)) opens.get(list.find((r) => r.zone === h.id) ?? big)?.push({ area: h.area, of: face.opens[i].of }); });
      for (const [r, o] of opens) Object.assign(r.face, { opens: o, openings: o.reduce((t, h) => t + h.area, 0) });
    }
    this._zones.set(face, { parts: e.parts, list });
    return list;
  }

  /** What the Zones divide the face marked (target's answer, on an Element) into, as _zoned; null when they do not; quick: undefined when that is not worked out yet. */
  zonesOn(t, quick = false) {
    if (!t.face || t.x.part || !t.x.parts) return null;
    if (quick && this._zones.get(t.face)?.parts !== t.x.parts) return undefined;
    return this._zoned(t);
  }

  _id(o) {
    if (!this._ids.has(o)) this._ids.set(o, ++this._lastId);
    return this._ids.get(o);
  }

  /** An Element's box laid on a plane about c: [x0, y0, x1, y1]. */
  _extent(e, plane, c) {
    const { min, max } = e.box0, out = [Infinity, Infinity, -Infinity, -Infinity];
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
      const [a, b] = to2(plane, [x - c.x, y - c.y, z - c.z]);
      out[0] = Math.min(out[0], a - FRONT); out[1] = Math.min(out[1], b - FRONT); out[2] = Math.max(out[2], a + FRONT); out[3] = Math.max(out[3], b + FRONT);
    }
    return out;
  }

  /** The Elements that cover some of the flat face found on x (of any File, shown or not; not x's own), within near of it: covered.js covers, each with e. Kept with the face. */
  _against({ x, c, face, side }, near) {
    const key = `${near}|${this.around.now()}`, kept = this._covers.get(face);
    if (kept?.key === key) return kept.covers;
    const { plane } = face.flat, n = normalOf(plane), far = Math.max(near, FRONT), out = [];
    // the face's own extent on its plane: what stands beside it covers nothing
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [a, b] of face.flat.edges) { x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
    for (const e of this._beside({ x, c, face }, near)) {
      const tris = [], local = [];
      let from = 0;
      // the big ones first, with the page's spatial index: only what is near the face, the rest asked for where it is needed
      for (const m of [...e.meshes].sort((a, b) => !!b.geometry.boundsTree - !!a.geometry.boundsTree)) {
        // on the face's plane, and how far in front of it, straight from the mesh's own numbers
        const M = m.matrixWorld.elements, o = [0, 1, 2].map((i) => M[12 + i] - e.offset.getComponent(i) - c.getComponent(i) - plane.origin[i]);
        const row = (d, s = 1) => [0, 1, 2].map((k) => s * (d[0] * M[4 * k] + d[1] * M[4 * k + 1] + d[2] * M[4 * k + 2])).concat(s * (d[0] * o[0] + d[1] * o[1] + d[2] * o[2]));
        const U = row(plane.u), V = row(plane.v), N = row(n, side);
        const pos = numbers(m.geometry.getAttribute('position')), index = m.geometry.index?.array, count = index ? index.length : pos.length / 3;
        const flip = (m.matrixWorld.determinant() < 0) !== (side < 0);   // mirrored, or the face seen from its back
        const X = (R, i) => R[0] * pos[i] + R[1] * pos[i + 1] + R[2] * pos[i + 2] + R[3];
        const take = (k) => {
          const i = 3 * (index ? index[k] : k), j = 3 * (index ? index[k + 1] : k + 1), l = 3 * (index ? index[k + 2] : k + 2);
          const a = X(U, i), b = X(U, j), d = X(U, l);
          if ((a < x0 && b < x0 && d < x0) || (a > x1 && b > x1 && d > x1)) return;
          const a2 = X(V, i), b2 = X(V, j), d2 = X(V, l);
          if ((a2 < y0 && b2 < y0 && d2 < y0) || (a2 > y1 && b2 > y1 && d2 > y1)) return;
          if (flip) tris.push(a, a2, X(N, i), d, d2, X(N, l), b, b2, X(N, j)); else tris.push(a, a2, X(N, i), b, b2, X(N, j), d, d2, X(N, l));
        };
        const tree = m.geometry.boundsTree;
        if (!tree) { for (let k = 0; k + 2 < count; k += 3) take(k); continue; }
        const toFace = new THREE.Matrix4().set(...U, ...V, ...N, 0, 0, 0, 1), back = toFace.clone().invert();
        const slab = new THREE.Box3(new THREE.Vector3(x0, y0, -FRONT), new THREE.Vector3(x1, y1, far)), b = new THREE.Box3();
        tree.shapecast({
          intersectsBounds: (bounds) => b.copy(bounds).applyMatrix4(toFace).intersectsBox(slab),
          intersectsTriangle: (_, i) => { take(3 * i); return false; },
        });
        local.push({ tree, back, dir: new THREE.Vector3(0, 0, 1).transformDirection(back), size: 1 / new THREE.Vector3(0, 0, 1).applyMatrix4(back).sub(new THREE.Vector3().applyMatrix4(back)).length() });
        from = tris.length;
      }
      const cover = tris.length ? coverOf(Float64Array.from(tris), near, { column: local.length ? (q) => columnAt(local, q) : null, from, box: this._extent(e, plane, c) }) : null;
      if (cover) out.push(Object.assign(cover, { e }));
    }
    this._covers.set(face, { key, covers: out });
    return out;
  }

  /**
   * The flat face found on x cut by what stands against it and by the Areas before (those of the
   * type marked before it in the same plane, on other Elements: { on, face, c, side, a }), which
   * keep what two faces share. covered.js cutByCovers, with covers. Kept with the face.
   */
  _cutBy(found, near, before) {
    const { c, face } = found, { plane } = face.flat, level = this._level(found, before);
    const key = this._cutKey(found, near, level), kept = this._parts.get(face);
    if (kept?.key === key) return kept.r;
    const between = (from, a, to, b) => { const d = [0, 1, 2].map((i) => a.getComponent(i) - b.getComponent(i)); return (q) => to2(to, to3(from, q).map((v, i) => v + d[i])); };
    const covers = [...this._against(found, near), ...level.map((b) => {
      const other = b.face.flat.plane;
      return Object.assign(coverOfFace(b.face, between(plane, c, other, b.c), between(other, b.c, plane, c)), { a: b.a });
    })];
    const r = { ...cutByCovers(face, covers, near), covers };
    this._parts.set(face, { key, r });
    return r;
  }

  _cutKey(found, near, level) { return `${near}|${this.around.now()}|${level.map((b) => this._id(b.face))}`; }

  /** Those of the Areas before (_cutBy) in the plane of the face found, on other Elements. */
  _level({ x, c, face, side }, before) {
    const { plane } = face.flat, N = normalOf(plane).map((v) => side * v);
    return before.filter((b) => {
      if (b.on === x || !b.face.flat) return false;
      const m = normalOf(b.face.flat.plane).map((v) => b.side * v);
      if (1 - (m[0] * N[0] + m[1] * N[1] + m[2] * N[2]) > 1e-6) return false;
      const o = b.face.flat.plane.origin.map((v, i) => v + b.c.getComponent(i) - c.getComponent(i) - plane.origin[i]);
      return Math.abs(o[0] * N[0] + o[1] * N[1] + o[2] * N[2]) <= FRONT && b.on.box0.intersectsBox(x.box0);
    });
  }

  /** The flat face found, as an Area on it has it (its solid may have been made anew since); null when none does. */
  _known({ face, side }, on, sig) {
    const a = this.marks.find((x) => x.on === on && x._sig === sig && x._meshes === on.meshes && x.side === side && x.whole.id === face.id);
    return a ? { x: on, s: a._s, c: a._c, face: a.whole, side } : null;
  }

  /** The Areas there of a type as _cutBy takes them. */
  _marked(type) {
    return this.marks.filter((a) => a.type === type).map((a) => ({ on: a.on, face: a.face, c: a._c, side: a.side, a }));
  }

  /** The parts Elements cut a mark's whole face into, as if it was marked last: [face, ...], the biggest first. */
  partsOf(a, near = NEAR) {
    return a.whole.flat ? this._cutBy({ x: a.on, c: a._c, face: a.whole, side: a.side }, near, this._marked(a.type).filter((b) => b.a !== a)).parts : [a.whole];
  }

  /**
   * The part of its face, or with lines of its piece of it, a mark would be with Cut by elements: the
   * one its point is in, or where that is covered the biggest; null when all of it is covered.
   */
  cutOf(m, near = NEAR) {
    const { plane } = m.whole.flat, at = to2(plane, m._at), parts = this.partsOf(m, near);
    const mine = m.lined ? parts.flatMap((x) => this._pieces(x, m.cutLines)).filter((x) => inPiece(m.face.piece, x.at)) : parts;
    return mine[pieceAt(mine, at)] ?? mine.reduce((a, b) => (a && a.area >= b.area ? a : b), null);
  }

  /** The marks of its type on its face that one cut by Elements takes in when it is not cut by them any more: what is in all of the face, or with lines in its piece of that. */
  fullOf(m) {
    const { plane } = m.whole.flat, at = (x) => to2(plane, x._at), pieces = m.cutLines ? this._pieces(m.whole, m.cutLines) : [];
    const mine = pieces.length > 1 ? pieces[pieceAt(pieces, at(m))] : null;
    return this.marks.filter((x) => x !== m && x.type === m.type && x.on === m.on && x.whole.id === m.whole.id && (!mine || inPiece(mine.piece, at(x))));
  }

  /** Whether a mark has the point (Vector3, as built); n: the way the face there faces, null: any. */
  _holds(m, point, n = null) {
    return isOn(m._s, m, [point.x - m._c.x, point.y - m._c.y, point.z - m._c.z], n);
  }

  /**
   * What a click at point (Vector3, as built) on the face found (faceAt) marks for that type:
   * { ...found, mark: the Area of the type there already (its record: of a split one its piece
   * there), or null, face: the whole face, or the piece there, cut: the lines (areas.js) Areas of
   * the type there are cut by, or null (then like: the mark of one of them), by:
   * 'elements' when it is the part Elements leave there, whole: the whole face, other: what the
   * other choice (all of it, or that part) would mark, or null when it is the same, back: the piece
   * of a split Area there that was taken off ({ id, zone }), or null, instead: Areas (ids) on Parts
   * of the Element, on what a click marks }. by and near: the choice for a face with no Area of the
   * type yet, and areas.js near. On a spot that is covered face is null, and covered what covers it:
   * { e: an Element } or { a: an Area }.
   * quick: for a pointer on its way: null when the part takes long to work out, and later: true
   * when only `other` was left out.
   */
  target(found, type, point, { by = null, near = NEAR } = {}, quick = false) {
    const p = [point.x - found.c.x, point.y - found.c.y, point.z - found.c.z], whole = found.face, host = found.x.of ?? found.x;
    const same = this.marks.filter((a) => a.type === type && a.of === host), here = same.filter((a) => a.on === found.x && a.face.id === whole.id);
    // each face has a plane of its own, about the point it was found by
    const at = (face) => to2(face.flat.plane, p), out = { ...found, whole, mark: null, cut: null, like: null, by: null, other: null, back: null, instead: [] };
    // on this face; or, the Element cut into Parts, on all of it or on that Part
    const n = whole.flat ? normalOf(whole.flat.plane).map((v) => found.side * v) : null;
    const over = here.find((a) => !a.face.piece || inPiece(a.face.piece, at(a.face))) ?? same.find((a) => a.on !== found.x && (a.on === host || found.x === host) && this._holds(a, point, n));
    if (over) {
      const q = [point.x - over._c.x, point.y - over._c.y, point.z - over._c.z];
      const z = over.pieces && (over.pieces.find((x) => isOn(x.s, { face: x.face, side: over.side }, q, null)) ?? over.pieces[0]), item = over.items.find((x) => !z || x.zoneId === z.zone);
      const its = { s: z?.s ?? over._s, c: over._c, side: over.side, face: z?.face ?? over.face, cut: over.cut, by: over.by };
      return item ? { ...out, ...its, mark: item } : { ...out, ...its, back: { id: over.id, zone: z.zone } };
    }
    for (const a of [...here].reverse()) {
      if (!a.lined || (a.by && !(a.base.piece ? inPiece(a.base.piece, at(a.base)) : true))) continue;
      const base = a.by ? a.base : whole, pieces = this._pieces(base, a.cutLines), i = pieceAt(pieces, at(base));
      if (i >= 0) return { ...out, face: pieces[i], cut: a.cut, like: a, by: a.by };
    }
    // those on Parts go when all of it is marked
    const instead = (face) => (found.x !== host ? [] : same.filter((a) => a.on !== host && isOn(found.s, { face, side: found.side }, a._at.map((v, i) => v + a._c.getComponent(i) - found.c.getComponent(i)), n)).map((a) => a.id));
    if (!whole.flat) return { ...out, instead: instead(whole) };
    // a face with parts marked goes on in parts
    if (here.some((a) => a.by)) by = 'elements';
    const before = this._marked(type);
    if (quick && this.isBusy(found, near, before)) return by === 'elements' ? null : { ...out, instead: instead(whole), later: true };
    const { parts, covers, coverAt } = this._cutBy(found, near, before);
    const part = parts[0] === whole ? whole : parts[pieceAt(parts, at(whole))] ?? null;
    if (by !== 'elements') return { ...out, other: part && part !== whole ? part : null, instead: instead(whole) };
    if (!part) return { ...out, by, face: null, covered: covers[coverAt(at(whole))] ?? null, other: whole };
    return { ...out, by, face: part, other: part !== whole ? whole : null, instead: instead(part) };
  }

  /** The pieces a mark's lines cut its face (or its part of it) into, marked or not. */
  piecesOf(a) { return a.cutLines ? this._pieces(a.base, a.cutLines) : []; }

  /** The marks a's lines cut its face (or its part of it) into, a's own among them: those of its type cut by the same lines. a: a mark, or a record of one. */
  together(a) {
    const m = a.mark ?? a, same = (x) => x.lined && x.type === m.type && x.on === m.on && x.face.id === m.face.id && x.cutKey === m.cutKey && x.by === m.by;
    return m.lined ? this.marks.filter((x) => same(x) && (!m.by || !m.base.piece || inPiece(m.base.piece, to2(m.base.flat.plane, to3(x.face.flat.plane, x.face.at))))) : [m];
  }

  /** A flat face cut by lines ([{ points: [[x, y, z], ...], closed }], in the solid's frame), kept with the face. */
  _pieces(face, lines) {
    let by = this._cuts.get(face);
    if (!by) this._cuts.set(face, by = new Map());
    if (!by.has(lines)) by.set(lines, cutFace(face, lines.map((l) => ({ points: l.points.map((q) => to2(face.flat.plane, q)), closed: l.closed }))).pieces);
    return by.get(lines);
  }

  /** Points of a face's (or a piece's) triangles, in front of it by lift, about its solid's middle c: { positions, normals }. */
  static sheet({ s, face, side }, lift = LIFT) {
    if (face.piece) {
      const { plane } = face.flat, n = normalOf(plane).map((x) => side * x), { all, tris } = face.piece.mesh ?? triangles(face.piece.outline, face.piece.holes);
      const at = all.map((q) => to3(plane, q).map((x, i) => x + lift * n[i]));
      const corners = tris.flatMap(([a, b, c]) => (side > 0 ? [a, b, c] : [c, b, a]));
      return { positions: Float32Array.from(corners.flatMap((i) => at[i])), normals: Float32Array.from(corners.flatMap(() => n)) };
    }
    const positions = new Float32Array(face.ids.length * 9), normals = new Float32Array(face.ids.length * 9);
    face.ids.forEach((f, i) => {
      for (let k = 0; k < 3; k++) {
        const v = 3 * s.t[3 * f + (side > 0 ? k : 2 - k)], m = 9 * f + 3 * (side > 0 ? k : 2 - k), o = 9 * i + 3 * k;
        for (let j = 0; j < 3; j++) {
          normals[o + j] = side * s.n[m + j];
          positions[o + j] = s.p[v + j] + lift * normals[o + j];
        }
      }
    });
    return { positions, normals };
  }

  /**
   * The Areas of the list (areas.js Areas) made, changed and taken away. element(key): the Element
   * with that key, or undefined; toScene(model, p, n): a point and a direction ([x, y, z]) in a
   * File's own coordinates, in Scene ones (frames.js fromOwn); zoneName(id); fileHere(key): whether
   * that Element's File is in the scene. Returns { made, gone, meshesIn, meshesOut }.
   */
  update(store, { element, toScene, zoneName = () => '', fileHere = () => true }) {
    const scene = this.around.now();
    const out = { made: [], gone: [], meshesIn: [], meshesOut: [] };
    const next = new Map(), byElement = new Map(), was = this._marks;
    this.lost = [];
    // Element by Element, so each solid is made once
    const order = new Map(store.list.map((a, i) => [a, i]));
    const found = new Map();
    // what Areas cut by the same lines share: the face, the lines in the solid's frame; and which piece is taken
    const faces = new Map(), cuts = new Map(), taken = new Set();
    /** A mark made anew: r: _find's, base: the face its lines cut, to: lined's. */
    const mark = (a, { r, on, sig, by, p, cutKey }, base, to) => ({
      id: a.id, of: on.of ?? on, on, side: r.side, face: to.face, whole: r.face, base, lined: to.piece >= 0, cut: a.cut ?? null, shape: !!a.shape, cutKey, cutLines: to.lines, by: a.by && r.face.flat ? a.by : null,
      _c: r.c, _s: r.s, _sig: sig, _meshes: on.meshes, _piece: to.piece, _p: a.p, _by: by, _at: p,
    });
    const slot = (a, on, cutKey, face, i, part = '') => {
      const key = `${on.key}\n${a.type}\n${cutKey}\n${face}\n${part}\n${i}`;
      if ((cutKey || part) && taken.has(key)) return false;
      taken.add(key);
      return true;
    };
    const cutTo = new Map();   // those cut by Elements: their whole face, for the second round
    /** The piece of base a's lines leave p in: { piece: which, face, lines }; piece -1: they cut nothing; null: p in none. */
    const lined = (a, e, r, base, by, p, key) => {
      const at = `${key}\n${arr(by)}\n${a.cut ? JSON.stringify(a.cut) : ''}`;
      let lines = cuts.get(at);
      if (!lines) cuts.set(at, lines = a.cut.map((l) => ({ closed: l.closed, points: l.points.map((q) => arr(toScene(e.model, q, a.n).p.add(by).sub(r.c))) })));
      const pieces = this._pieces(base, lines);
      if (pieces.length < 2) return { piece: -1, face: base, lines };
      const piece = pieceAt(pieces, to2(base.flat.plane, p));
      return piece < 0 ? null : { piece, face: pieces[piece], lines };
    };
    for (const a of [...store.list].sort((x, y) => (x.on < y.on ? -1 : x.on > y.on ? 1 : order.get(x) - order.get(y)))) {
      const e = element(a.on);
      if (!e) continue;
      // the Element clicked; its Part in that Zone, or all of it now it lies wholly in it
      const on = a.part == null ? e : e.parts ? e.parts.find((p) => (p.zone ?? '') === a.part) : a.part && e.zone === a.part ? e : null;
      if (!on) continue;
      const old = was.get(a.id);
      const sig = `${arr(on.box0.min)},${arr(on.box0.max)}`;
      const same = old && old.on === on && old._meshes === on.meshes && old._sig === sig && old.cut === (a.cut ?? null) && (!(a.cut || a.by || old.by) || old._p === a.p);
      if (same && !a.by && !old.by) {
        if (slot(a, on, old.cutKey, old.face.id, old._piece)) found.set(a, old);
        continue;
      }
      if (same && old.whole.flat) {   // only what stands against it may have changed, or whether that cuts it
        const r = { x: on, c: old._c, s: old._s, face: old.whole, side: old.side };
        if (a.by) { cutTo.set(a, { r, on, sig, by: old._by, p: old._at, old }); continue; }
      }
      const { p, n } = toScene(e.model, a.p, a.n);
      let r = this._find(on, p, n, REACH);
      const by = new THREE.Vector3();
      if (!r) {
        // the Element moved: where the click was on it then
        if (on === e) by.copy(e.box0.getCenter(new THREE.Vector3())).sub(toScene(e.model, a.c, a.n).p);
        r = this._find(on, p.add(by), n, REACH);
      }
      if (!r) continue;
      const cutKey = a.cut ? JSON.stringify(a.cut) : '', at = arr(p.clone().sub(r.c)), key = `${on.key}\n${r.side}\n${r.face.id}`;
      let to = { piece: -1, face: r.face, lines: null };
      if ((a.cut || a.by) && r.face.flat) {
        // one face for all on it, the pointer's too: what stands against it is worked out once
        if (!faces.has(key)) faces.set(key, this._known(r, on, sig) ?? r);
        r = faces.get(key);
        if (a.by) { cutTo.set(a, { r, on, sig, by, p: at, old: null }); continue; }
        to = lined(a, e, r, r.face, by, at, key);
        if (!to) continue;
      }
      if (slot(a, on, cutKey, r.face.id, to.piece)) found.set(a, mark(a, { r, on, sig, by, p: at, cutKey }, r.face, to));
    }
    // then, in the order they were marked, those cut by Elements: what an Area before has of the same plane stays its
    const full = new Set();
    for (const [a, m] of found) if (!a.cut) full.add(`${m.on.key}\n${a.type}\n${m.face.id}`);
    const before = [];
    for (const a of store.list) {
      const t = cutTo.get(a), e = element(a.on);
      if (t && !full.has(`${t.on.key}\n${a.type}\n${t.r.face.id}`)) {
        const { parts } = this._cutBy(t.r, store.near, before.filter((b) => b.type === a.type));
        const i = parts[0] === t.r.face ? 0 : pieceAt(parts, to2(t.r.face.flat.plane, t.p)), base = parts[i];
        const cutKey = a.cut ? JSON.stringify(a.cut) : '';
        // the same part as before: nothing to do again
        const keep = base && t.old?.by && t.old.base === base && t.old.cutKey === cutKey;
        const to = !base ? null : keep ? { piece: t.old._piece } : a.cut ? lined(a, e, t.r, base, t.by, t.p, `${this._id(base)}`) : { piece: -1, face: base, lines: null };
        if (to && slot(a, t.on, cutKey, t.r.face.id, to.piece, `part ${i}`)) {
          found.set(a, keep ? t.old : mark(a, { ...t, cutKey }, base, to));
        }
      }
      const m = found.get(a);
      if (m) before.push({ type: a.type, on: m.on, face: m.face, c: m._c, side: m.side, a: { id: a.id } });
    }
    this._marks = new Map();
    for (const a of store.list) {
      const e = element(a.on), m = found.get(a);
      if (!m) { if (fileHere(a.on)) this.lost.push(a); continue; }   // its File taken out: back with it
      const type = store.type(a.type), pieces = a.split ? this._zoned({ x: m.on, s: m._s, c: m._c, face: m.face, side: m.side }) : null;
      Object.assign(m, { type: a.type, model: e.model, pieces, items: [] });
      this._marks.set(a.id, m);
      // (not cut, but wholly in a Zone it was taken off in: off there too)
      const off = a.split && a.not ? a.not : [], shown = pieces ? pieces.filter((x) => !off.includes(x.zone)) : m.on.zone && off.includes(m.on.zone) ? [] : [m];
      if (!shown.length) this.lost.push(a);   // every piece it has now was taken off
      for (const f of shown) {
        const key = pieces ? pieceKey(a, f.zone) : areaKey(a);
        const rec = this.byKey.get(key) ?? { area: true, id: a.id, tone: null, colourEntries: null, match: true };
        const fresh = rec._from !== f;
        if (fresh) {
          const solid = f === m ? { x: m.on, s: m._s, face: m.face } : f;
          rec._from = f;
          rec._sheet = AreaItems.sheet({ s: solid.s, face: f.face, side: m.side });
          rec._src = this._material(solid);
        }
        const { items: _, pieces: __, ...shared } = m;
        Object.assign(rec, shared, { mark: m, key, face: f.face, on: f.on, split: !!pieces, zoneId: pieces ? f.zone : null, offset: e.offset, absent: !!type.off });
        rec.m = measured(rec.face, type);
        rec.d = areaData(a, {
          type, face: rec.face, host: e.d, key, material: rec._src, piece: !!pieces,
          zone: f.on.part ? f.on.d.zone : e.zone ? zoneName(e.zone) : '',
        });
        if (fresh) {
          if (rec.meshes) this._drop(rec, out);
          this._hang(rec, type.colour);
          out.made.push(rec);
        } else AreaItems.paint(rec, type.colour);
        rec.obj.userData = rec.d;
        next.set(key, rec);
        m.items.push(rec);
        if (byElement.has(e)) byElement.get(e).push(rec); else byElement.set(e, [rec]);
      }
    }
    const kept = new Set(next.values()), had = this.all;
    for (const r of had) {
      if (r.of) r.of.areas = null;
      if (kept.has(r)) continue;
      this._drop(r, out);
      out.gone.push(r);
    }
    for (const [e, list] of byElement) e.areas = list;
    this.byKey = next;
    // the one marked last first: two on one face are drawn the later over the other, and clicks should take what is seen
    this.root.children.length = 0;
    for (const r of [...next.values()].reverse()) this.root.children.push(r.obj);
    out.meshesIn = out.made.flatMap((r) => r.meshes);
    // what the Files changed, coming, going or moving
    for (const r of this.marks) {
      const was = this._nets.get(r.id), now = r.items.reduce((t, x) => t + x.m.net, 0);
      if (this._scene != null && scene !== this._scene && was != null && Math.abs(was - now) > 0.005) {
        const first = this.changed.get(r.id)?.was ?? was;
        if (Math.abs(first - now) > 0.005) this.changed.set(r.id, { was: first, now }); else this.changed.delete(r.id);
      }
      this._nets.set(r.id, now);
    }
    for (const id of this.changed.keys()) if (!store.get(id)) this.changed.delete(id);
    this._scene = scene;
    return out;
  }

  /** The material most of the face has, by name. */
  _material({ x, s, face }) {
    const count = new Map();
    for (const f of face.ids) count.set(s.src[f], (count.get(s.src[f]) ?? 0) + 1);
    const [src] = [...count].reduce((a, b) => (b[1] > a[1] ? b : a));
    return (x.meshes[src] ?? x.meshes[0]).material?.name || null;
  }

  _hang(rec, colour) {
    const { positions, normals } = rec._sheet;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    // drawn over the face it lies on, however far away (batches.js)
    const material = new THREE.MeshStandardMaterial({ color: colour, side: THREE.DoubleSide, roughness: 0.85, metalness: 0, polygonOffset: true });
    material.name = rec._src ?? '';   // Colour by Material: the face's
    const mesh = new THREE.Mesh(geometry, material);
    const group = new THREE.Group();
    group.name = `Area ${rec.key}`;
    group.add(mesh);
    group.parent = this.root;
    rec.outline = null;
    if (rec.face.piece || (rec.split && rec.mark.pieces.length > 1)) {
      // the way the face looks there: a curved one's border has it
      const flat = rec.face.flat && normalOf(rec.face.flat.plane), ends = rec.face.border.flatMap((e) => { const n = (flat ?? e.n).map((x) => rec.side * x); return e.map((q) => ({ q, n })); });
      const edges = new THREE.BufferGeometry();
      edges.setAttribute('position', new THREE.Float32BufferAttribute(ends.flatMap(({ q, n }) => q.map((x, i) => x + LIFT * n[i])), 3));
      edges.setAttribute('normal', new THREE.Float32BufferAttribute(ends.flatMap((e) => e.n), 3));
      const line = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: OUTLINE }));
      line.material.userData.onFace = true;   // lines.js
      line.raycast = () => {};                // clicks take the sheet
      group.add(line);
      rec.outline = [line];
    }
    rec.obj = group;
    rec.meshes = [mesh];
    rec._colour = colour;
    rec.box0 = geometry.boundingBox.clone().translate(rec._c);
    rec.center0 = rec.box0.getCenter(new THREE.Vector3());
    this.place(rec);
  }

  /** An Area in another colour; the Look draws it so when it is asked again. */
  static paint(rec, colour) {
    if (rec._colour === colour) return;
    for (const m of rec.meshes) m.material.color.set(colour);
    rec._colour = colour;
  }

  /** An Area where its Element is drawn now (Explode). */
  place(rec) {
    rec.obj.position.copy(rec._c).add(rec.offset);
    rec.obj.updateMatrixWorld(true);
  }

  _drop(rec, out) {
    out.meshesOut.push(...rec.meshes);
    for (const m of [...rec.meshes, ...(rec.outline ?? [])]) { m.geometry.dispose(); m.material.dispose(); }
    rec.obj.parent = null;
  }
}
