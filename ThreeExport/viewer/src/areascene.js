// The Areas in the scene (CONTEXT.md: Area): each one's face found again from where it was
// clicked (areas.js, faces.js) on the solid of its Element or Part as built, measured, and drawn
// as a thin sheet just in front of it. They hang under a group of their own, not in the File's
// scene, so measuring, sketching and the scene's size never see them; what clicks should hit them
// ask for `root` too.
//
// An Area is a record like an Element's, so the Look, the Selection, Filter, Colour by and
// Quantities take it as they take an Element: { key, area: true, id, type, of (its Element), on
// (that Element, or the Part it is on), face (faces.js), d (areas.js areaData), obj (its group;
// obj.userData is d), meshes, model, offset (its Element's: they move together), box0, center0
// (as built), match }. Its Element gets e.areas: its Areas, or null.
import * as THREE from 'three';
import { asBuiltSolid } from './partscene.js';
import { wholeFace, REACH } from './faces.js';
import { inFace, to2 } from './sketch.js';
import { areaKey, areaData } from './areas.js';

/** How far in front of its face an Area is drawn (metres). */
const LIFT = 0.002;
const SOLIDS = 6;   // Elements' solids kept while the pointer goes over them

const HEAVY = 40000;   // triangles: about 0.15 s to make the solid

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

  /** The Area of that type on the face found (faceAt), or null. */
  on(found, type) {
    return this.all.find((a) => a.type === type && a.on === found.x && a.face.id === found.face.id) ?? null;
  }

  /** Points of a face's triangles, in front of it by lift, about its solid's middle c: { positions, normals }. */
  static sheet({ s, face, side }, lift = LIFT) {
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
    for (const a of [...store.list].sort((x, y) => (x.on < y.on ? -1 : x.on > y.on ? 1 : order.get(x) - order.get(y)))) {
      const e = element(a.on);
      if (!e) continue;
      // the Element clicked; its Part in that Zone, or all of it now it lies wholly in it
      const on = a.part == null ? e : e.parts ? e.parts.find((p) => (p.zone ?? '') === a.part) : a.part && e.zone === a.part ? e : null;
      if (!on) continue;
      const old = was.get(a.id);
      const sig = `${arr(on.box0.min)},${arr(on.box0.max)}`;
      if (old && old.on === on && old._meshes === on.meshes && old._sig === sig) { found.set(a, { old, on }); continue; }
      const { p, n } = toScene(e.model, a.p, a.n);
      let r = this._find(on, p, n, REACH);
      if (!r) {
        // the Element moved: where the click was on it then
        const c = toScene(e.model, a.c, a.n).p;
        r = this._find(on, p.add(on === e ? e.box0.getCenter(new THREE.Vector3()).sub(c) : new THREE.Vector3()), n, REACH);
      }
      if (r) found.set(a, { r, on, sig });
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
      }
      Object.assign(rec, { key, type: a.type, of: e, on: f.on, model: e.model, offset: e.offset, absent: !!type.off });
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
    for (const m of rec.meshes) { m.geometry.dispose(); m.material.dispose(); }
    rec.obj.parent = null;
  }
}
