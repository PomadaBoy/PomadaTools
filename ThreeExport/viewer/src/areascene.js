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
import * as THREE from 'three';
import { asBuiltSolid, numbers } from './partscene.js';
import { wholeFace, REACH } from './faces.js';
import { inFace, normalOf, to2, to3, triangles } from './sketch.js';
import { cutFace, inPiece, pieceAt } from './facecut.js';
import { coverOf, coverOfFace, coversFaces, cutByCovers, FRONT } from './covered.js';
import { areaKey, areaData, areaName, measured, NEAR } from './areas.js';

/** How far in front of its face an Area is drawn (metres). */
const LIFT = 0.002;
const SOLIDS = 6;   // Elements' solids kept while the pointer goes over them

const HEAVY = 40000;   // triangles: about 0.15 s to make the solid

const OUTLINE = 0x1b222c;   // the edges of a piece: two beside each other have the same colour

const arr = (v) => [v.x, v.y, v.z];
const _p = new THREE.Vector3();
const boxOf = (x) => `${arr(x.box0.min)},${arr(x.box0.max)}`;

export class AreaItems {
  constructor() {
    this.byKey = new Map();
    this.lost = [];        // the Areas (areas.js) whose face is not there now, their File in the scene
    this.root = new THREE.Group();
    this.root.name = 'areas';
    this._solids = new Map();
    this._found = null;    // the face the pointer was over last
    this._cuts = new WeakMap();   // a face -> the pieces it is cut into, by the lines (lines -> pieces)
    this._covers = new WeakMap(); // a whole face -> what stands against it (_against)
    this._parts = new WeakMap();  // a whole face -> { key, r: covered.js cutByCovers }
    this._ids = new WeakMap();    // faces told apart in keys
    this._lastId = 0;
    /** What may stand against a face: list(): every Element; now(): a text that changes when one comes, goes or is moved. Set by the page. */
    this.around = { list: () => [], now: () => '' };
    this.changed = new Map();     // Areas (id) whose net area changed with the Files: { was, now }, m², until seen
    this._nets = new Map();
    this._scene = null;
  }

  /** Every Area in the scene, in the order they were marked. */
  get all() { return [...this.byKey.values()]; }
  get size() { return this.byKey.size; }

  /** The solid of an Element or Part as built, kept for the next question about it. */
  _solid(x) {
    const r = this._kept(x) ?? { at: boxOf(x), meshes: x.meshes, ...asBuiltSolid(x) };
    this._solids.delete(x);
    this._solids.set(x, r);
    if (this._solids.size > SOLIDS) this._solids.delete(this._solids.keys().next().value);
    return r;
  }

  _kept(x) {
    const r = this._solids.get(x);
    return r && r.at === boxOf(x) && r.meshes === x.meshes ? r : null;
  }

  /** Whether the first question about x takes long (its solid not made yet, and big): not one to ask for a pointer passing over. */
  isHeavy(x) {
    if (this._kept(x)) return false;
    const n = x.meshes.reduce((t, m) => t + (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3, 0);
    return n > HEAVY;
  }

  /** The face at p (Vector3, as built) of x facing n: the way the reader sees it, or (an open shape seen from its back) the other way. */
  _find(x, p, n, reach = 0) {
    const { s, c } = this._solid(x);
    const at = [p.x - c.x, p.y - c.y, p.z - c.z], N = arr(n), back = N.map((v) => -v);
    const face = wholeFace(s, at, N, { reach });
    if (face) return { x, s, c, face, side: 1 };
    const behind = wholeFace(s, at, back, { reach });
    return behind && { x, s, c, face: behind, side: -1 };
  }

  /**
   * The whole face of x (an Element or a Part) at point, facing normal (Vector3s, as built), or
   * null: { x, s, c, face (faces.js wholeFace), side }. The last one is kept: the pointer
   * moving over the same face asks again and again.
   */
  faceAt(x, point, normal) {
    const { at } = this._solid(x);
    const key = `${at}|${arr(normal).map((v) => v.toFixed(5))}|${normal.dot(point).toFixed(5)}`;
    const last = this._found;
    if (last?.x === x && last.key === key && last.meshes === x.meshes) {
      // the same plane; on a flat face, the same face only where it is (another may lie in its plane)
      const { c, face } = last.r;
      if (face.curved || inFace(face.flat, to2(face.flat.plane, [point.x - c.x, point.y - c.y, point.z - c.z]), 1e-4)) return last.r;
    }
    const r = this._find(x, point, normal);
    this._found = r && { x, key, meshes: x.meshes, r };
    return r;
  }

  _id(o) {
    if (!this._ids.has(o)) this._ids.set(o, ++this._lastId);
    return this._ids.get(o);
  }

  /** The Elements that cover some of the flat face found on x (of any File, shown or not; not x's own), within near of it: covered.js covers, each with e. Kept with the face. */
  _against({ x, c, face, side }, near) {
    const key = `${near}|${this.around.now()}`, kept = this._covers.get(face);
    if (kept?.key === key) return kept.covers;
    const { plane } = face.flat, n = normalOf(plane), reach = Math.max(near, FRONT) + 0.001, out = [];
    const box = new THREE.Box3();
    for (const [x1, y1] of face.flat.edges) box.expandByPoint(_p.set(...to3(plane, [x1, y1])));
    box.translate(c).expandByScalar(reach);
    // the face's own extent on its plane: what stands beside it covers nothing
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [a, b] of face.flat.edges) { x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
    const host = x.of ?? x;
    for (const e of this.around.list()) {
      if (e === host || !e.meshes.length || !e.box0.intersectsBox(box) || !coversFaces(e.d.category)) continue;
      const tris = [];
      for (const m of e.meshes) {
        // on the face's plane, and how far in front of it, straight from the mesh's own numbers
        const M = m.matrixWorld.elements, o = [0, 1, 2].map((i) => M[12 + i] - e.offset.getComponent(i) - c.getComponent(i) - plane.origin[i]);
        const row = (d, s = 1) => [0, 1, 2].map((k) => s * (d[0] * M[4 * k] + d[1] * M[4 * k + 1] + d[2] * M[4 * k + 2])).concat(s * (d[0] * o[0] + d[1] * o[1] + d[2] * o[2]));
        const U = row(plane.u), V = row(plane.v), N = row(n, side);
        const pos = numbers(m.geometry.getAttribute('position')), index = m.geometry.index?.array, count = index ? index.length : pos.length / 3;
        const flip = (m.matrixWorld.determinant() < 0) !== (side < 0);   // mirrored, or the face seen from its back
        const at = new Float64Array(pos.length);
        for (let i = 0; i < pos.length; i += 3) {
          const a = pos[i], b = pos[i + 1], d = pos[i + 2];
          at[i] = U[0] * a + U[1] * b + U[2] * d + U[3];
          at[i + 1] = V[0] * a + V[1] * b + V[2] * d + V[3];
          at[i + 2] = N[0] * a + N[1] * b + N[2] * d + N[3];
        }
        for (let k = 0; k + 2 < count; k += 3) {
          const [i, j, l] = (index ? [index[k], index[k + 1], index[k + 2]] : [k, k + 1, k + 2]).map((v) => 3 * v);
          if (Math.max(at[i], at[j], at[l]) < x0 || Math.min(at[i], at[j], at[l]) > x1 || Math.max(at[i + 1], at[j + 1], at[l + 1]) < y0 || Math.min(at[i + 1], at[j + 1], at[l + 1]) > y1) continue;
          const [q, r] = flip ? [l, j] : [j, l];
          tris.push(at[i], at[i + 1], at[i + 2], at[q], at[q + 1], at[q + 2], at[r], at[r + 1], at[r + 2]);
        }
      }
      const cover = tris.length ? coverOf(Float64Array.from(tris), near) : null;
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
    const { x, c, face, side } = found, { plane } = face.flat, N = normalOf(plane).map((v) => side * v);
    const level = before.filter((b) => {
      if (b.on === x || !b.face.flat) return false;
      const m = normalOf(b.face.flat.plane).map((v) => b.side * v);
      if (1 - (m[0] * N[0] + m[1] * N[1] + m[2] * N[2]) > 1e-6) return false;
      const o = b.face.flat.plane.origin.map((v, i) => v + b.c.getComponent(i) - c.getComponent(i) - plane.origin[i]);
      return Math.abs(o[0] * N[0] + o[1] * N[1] + o[2] * N[2]) <= FRONT && b.on.box0.intersectsBox(x.box0);
    });
    const key = `${near}|${this.around.now()}|${level.map((b) => this._id(b.face))}`, kept = this._parts.get(face);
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

  /** The flat face found, as an Area on it or the pointer had it before; null when neither did. */
  _known({ face, side }, on, sig) {
    const a = this.all.find((x) => x.on === on && x._sig === sig && x._meshes === on.meshes && x.side === side && x.whole.id === face.id);
    if (a) return { x: on, s: a._s, c: a._c, face: a.whole, side };
    const f = this._found;
    return f && f.x === on && f.meshes === on.meshes && f.key.startsWith(`${sig}|`) && f.r.side === side && f.r.face.id === face.id ? f.r : null;
  }

  /** The Areas there of a type as _cutBy takes them. */
  _marked(type) {
    return this.all.filter((a) => a.type === type).map((a) => ({ on: a.on, face: a.face, c: a._c, side: a.side, a }));
  }

  /** The parts Elements cut a's whole face into, as if a was marked last: [face, ...], the biggest first. */
  partsOf(a, near = NEAR) {
    return a.whole.flat ? this._cutBy({ x: a.on, c: a._c, face: a.whole, side: a.side }, near, this._marked(a.type).filter((b) => b.a !== a)).parts : [a.whole];
  }

  /**
   * What a click at point (Vector3, as built) on the face found (faceAt) marks for that type:
   * { ...found, mark: the Area of the type there already, or null, face: the whole face, or the
   * piece there, cut: the lines (areas.js) Areas of the type there are cut by, or null, by:
   * 'elements' when it is the part Elements leave there, whole: the whole face, other: what the
   * other choice (all of it, or that part) would mark, or null when it is the same }. by and
   * near: the choice for a face with no Area of the type yet, and areas.js near. On a spot that is covered face
   * is null, and covered what covers it: { e: an Element } or { a: an Area }.
   */
  target(found, type, point, { by = null, near = NEAR } = {}) {
    const p = [point.x - found.c.x, point.y - found.c.y, point.z - found.c.z], whole = found.face;
    const here = this.all.filter((a) => a.type === type && a.on === found.x && a.face.id === whole.id);
    // each face has a plane of its own, about the point it was found by
    const at = (face) => to2(face.flat.plane, p), out = { ...found, whole, mark: null, cut: null, by: null, other: null };
    const mark = here.find((a) => !a.face.piece || inPiece(a.face.piece, at(a.face)));
    if (mark) return { ...out, mark, face: mark.face, cut: mark.cut, by: mark.by };
    for (const a of [...here].reverse()) {
      if (!a.lined || (a.by && !(a.base.piece ? inPiece(a.base.piece, at(a.base)) : true))) continue;
      const base = a.by ? a.base : whole, pieces = this._pieces(base, a.cutLines), i = pieceAt(pieces, at(base));
      if (i >= 0) return { ...out, face: pieces[i], cut: a.cut, by: a.by };
    }
    if (!whole.flat) return out;
    // a face with parts marked goes on in parts
    if (here.some((a) => a.by)) by = 'elements';
    const { parts, covers, coverAt } = this._cutBy(found, near, this._marked(type));
    const part = parts[0] === whole ? whole : parts[pieceAt(parts, at(whole))] ?? null;
    if (by !== 'elements') return { ...out, other: part && part !== whole ? part : null };
    if (!part) return { ...out, by, face: null, covered: covers[coverAt(at(whole))] ?? null, other: whole };
    return { ...out, by, face: part, other: part !== whole ? whole : null };
  }

  /** The Areas a's lines cut its face (or its part of it) into, a among them: those of its type cut by the same lines. */
  together(a) {
    const same = (x) => x.lined && x.type === a.type && x.on === a.on && x.face.id === a.face.id && x.cutKey === a.cutKey && x.by === a.by;
    return a.lined ? this.all.filter((x) => same(x) && (!a.by || !a.base.piece || inPiece(a.base.piece, to2(a.base.flat.plane, to3(x.face.flat.plane, x.face.at))))) : [a];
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
      const { plane } = face.flat, n = normalOf(plane).map((x) => side * x), { all, tris } = triangles(face.piece.outline, face.piece.holes);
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
    const next = new Map(), byElement = new Map();
    this.lost = [];
    const was = new Map(this.all.map((r) => [r.id, r]));
    // Element by Element, so each solid is made once
    const order = new Map(store.list.map((a, i) => [a, i]));
    const found = new Map();
    // what Areas cut by the same lines share: the face, the lines in the solid's frame; and which piece is taken
    const faces = new Map(), cuts = new Map(), taken = new Set();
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
        if (slot(a, on, old.cutKey, old.face.id, old._piece)) found.set(a, { old, on });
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
      if (slot(a, on, cutKey, r.face.id, to.piece)) found.set(a, { r: { ...r, face: to.face }, whole: r.face, base: r.face, on, sig, cutKey, piece: to.piece, lines: to.lines, by, p: at });
    }
    // then, in the order they were marked, those cut by Elements: what an Area before has of the same plane stays its
    const full = new Set();
    for (const [a, f] of found) if (!a.cut) full.add(`${f.on.key}\n${a.type}\n${(f.old ?? f.r).face.id}`);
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
          found.set(a, keep ? { old: t.old, on: t.on } : { r: { ...t.r, face: to.face }, whole: t.r.face, base, on: t.on, sig: t.sig, cutKey, piece: to.piece, lines: to.lines, by: t.by, p: t.p });
        }
      }
      const f = found.get(a);
      if (f) before.push({ type: a.type, on: f.on, face: (f.old ?? f.r).face, c: f.old?._c ?? f.r.c, side: (f.old ?? f.r).side, a: { id: a.id } });
    }
    for (const a of store.list) {
      const e = element(a.on), f = found.get(a);
      if (!f) { if (fileHere(a.on)) this.lost.push(a); continue; }   // its File taken out: back with it
      const key = areaKey(a), type = store.type(a.type);
      const rec = f.old ?? was.get(a.id) ?? { area: true, id: a.id, tone: null, colourEntries: null, match: true };
      const fresh = !!f.r || rec._colour !== type.colour;
      if (f.r) {
        rec.face = f.r.face;
        rec._sheet = AreaItems.sheet(f.r);
        rec._c = f.r.c;
        rec._src = this._material(f.r);
        rec._sig = f.sig;
        rec._meshes = f.on.meshes;
        // the lines it is cut by: as kept, in the solid's frame, and which piece it is
        Object.assign(rec, { cut: a.cut ?? null, cutKey: f.cutKey, cutLines: f.lines, side: f.r.side, _piece: f.piece, _p: a.p, _s: f.r.s });
        // the face its lines are drawn on, whether they cut it, and by what else it is cut
        Object.assign(rec, { whole: f.whole, base: f.base, lined: f.piece >= 0, by: a.by && f.whole.flat ? a.by : null, _by: f.by, _at: f.p });
      }
      Object.assign(rec, { key, type: a.type, of: e, on: f.on, model: e.model, offset: e.offset, absent: !!type.off });
      rec.m = measured(rec.face, type);
      rec.d = areaData(a, {
        type, face: rec.face, host: e.d, key, material: rec._src,
        zone: f.on.part ? f.on.d.zone : e.zone ? zoneName(e.zone) : '',
      });
      if (fresh) {
        if (rec.meshes) this._drop(rec, out);
        this._hang(rec, type.colour);
        out.made.push(rec);
      }
      rec.obj.userData = rec.d;
      next.set(key, rec);
      if (byElement.has(e)) byElement.get(e).push(rec); else byElement.set(e, [rec]);
    }
    const kept = new Set(next.values());
    for (const r of was.values()) {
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
    for (const r of next.values()) {
      const was = this._nets.get(r.id), now = r.m.net;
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
    if (rec.face.piece) {
      const n = normalOf(rec.face.flat.plane).map((x) => rec.side * x), ends = rec.face.border.flat();
      const edges = new THREE.BufferGeometry();
      edges.setAttribute('position', new THREE.Float32BufferAttribute(ends.flatMap((q) => q.map((x, i) => x + LIFT * n[i])), 3));
      edges.setAttribute('normal', new THREE.Float32BufferAttribute(ends.flatMap(() => n), 3));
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
