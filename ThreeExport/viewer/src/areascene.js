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
import * as THREE from 'three';
import { asBuiltSolid } from './partscene.js';
import { wholeFace, REACH } from './faces.js';
import { inFace, normalOf, to2, to3, triangles } from './sketch.js';
import { cutFace, inPiece, pieceAt } from './facecut.js';
import { areaKey, areaData, measured } from './areas.js';

/** How far in front of its face an Area is drawn (metres). */
const LIFT = 0.002;
const SOLIDS = 6;   // Elements' solids kept while the pointer goes over them

const HEAVY = 40000;   // triangles: about 0.15 s to make the solid

const OUTLINE = 0x1b222c;   // the edges of a piece: two beside each other have the same colour

const arr = (v) => [v.x, v.y, v.z];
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

  /**
   * What a click at point (Vector3, as built) on the face found (faceAt) marks for that type:
   * { ...found, mark: the Area of the type there already, or null, face: the whole face, or the
   * piece there when Areas of the type are cut on it, cut: those lines (areas.js), or null }.
   */
  target(found, type, point) {
    const p = [point.x - found.c.x, point.y - found.c.y, point.z - found.c.z];
    const here = this.all.filter((a) => a.type === type && a.on === found.x && a.face.id === found.face.id);
    const at = (face) => to2(face.flat.plane, p);
    const mark = here.find((a) => !a.face.piece || inPiece(a.face.piece, at(a.face)));
    if (mark) return { ...found, mark, face: mark.face, cut: mark.cut };
    for (const a of here.reverse()) {
      const pieces = this._pieces(found.face, a.cutLines), i = pieceAt(pieces, at(found.face));
      if (i >= 0) return { ...found, mark: null, face: pieces[i], cut: a.cut };
    }
    return { ...found, mark: null, cut: null };
  }

  /** The Areas a's lines cut its face into, a among them: those of its type cut by the same lines. */
  together(a) {
    return a.face.piece ? this.all.filter((x) => x.type === a.type && x.on === a.on && x.face.id === a.face.id && x.cutKey === a.cutKey) : [a];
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
    const out = { made: [], gone: [], meshesIn: [], meshesOut: [] };
    const next = new Map(), byElement = new Map();
    this.lost = [];
    const was = new Map(this.all.map((r) => [r.id, r]));
    // Element by Element, so each solid is made once
    const order = new Map(store.list.map((a, i) => [a, i]));
    const found = new Map();
    // what Areas cut by the same lines share: the face, the lines in the solid's frame; and which piece is taken
    const faces = new Map(), cuts = new Map(), taken = new Set();
    const slot = (a, on, cutKey, face, i) => {
      const key = `${on.key}\n${a.type}\n${cutKey}\n${face}\n${i}`;
      if (cutKey && taken.has(key)) return false;
      taken.add(key);
      return true;
    };
    for (const a of [...store.list].sort((x, y) => (x.on < y.on ? -1 : x.on > y.on ? 1 : order.get(x) - order.get(y)))) {
      const e = element(a.on);
      if (!e) continue;
      // the Element clicked; its Part in that Zone, or all of it now it lies wholly in it
      const on = a.part == null ? e : e.parts ? e.parts.find((p) => (p.zone ?? '') === a.part) : a.part && e.zone === a.part ? e : null;
      if (!on) continue;
      const old = was.get(a.id);
      const sig = `${arr(on.box0.min)},${arr(on.box0.max)}`;
      if (old && old.on === on && old._meshes === on.meshes && old._sig === sig && old.cut === (a.cut ?? null) && (!a.cut || old._p === a.p)) {
        if (slot(a, on, old.cutKey, old.face.id, old._piece)) found.set(a, { old, on });
        continue;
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
      const cutKey = a.cut ? JSON.stringify(a.cut) : '';
      let piece = -1, lines = null;
      if (a.cut && r.face.flat) {
        const same = `${on.key}\n${r.side}\n${r.face.id}`, key = `${same}\n${arr(by)}\n${cutKey}`;
        if (faces.has(same)) r = faces.get(same); else faces.set(same, r);
        lines = cuts.get(key);
        if (!lines) cuts.set(key, lines = a.cut.map((l) => ({ closed: l.closed, points: l.points.map((q) => arr(toScene(e.model, q, a.n).p.add(by).sub(r.c))) })));
        const pieces = this._pieces(r.face, lines);
        if (pieces.length > 1) {
          piece = pieceAt(pieces, to2(r.face.flat.plane, arr(p.clone().sub(r.c))));
          if (piece < 0) continue;
          r = { ...r, face: pieces[piece] };
        }
      }
      if (slot(a, on, cutKey, r.face.id, piece)) found.set(a, { r, on, sig, cutKey, piece, lines });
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
        Object.assign(rec, { cut: a.cut ?? null, cutKey: f.cutKey, cutLines: f.lines, side: f.r.side, _piece: f.piece, _p: a.p });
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
