// Parts in the scene (CONTEXT.md: Zone, Part, Parts visibility). The Zones cut the Elements
// they cross (split.js, zones.js). A Part is drawn as a small group of meshes, one for each of
// its Element's meshes it has triangles of (so it keeps their materials), hung under the
// Element's node: it moves with Explode and with its File. Parts are kept by key (zones.js
// partKey): cut again after a change, a Part that is still there stays the same object, so
// what was hidden by hand or selected stays so; one that went (`gone` set) is that object again
// when its Zone is back (Undo). An Element is cut again only when the Zones it
// needs or where it is have changed.
//
// A Part is a record like an Element's, so the Look, the Selection and the inspect panel take
// it as they take an Element: { key, part: true, of (its Element), zone (id, or null), d (its
// data: zones.js partData), obj (its group; obj.userData is d), meshes, model, offset (its
// Element's: they move together), box0, center0 (as built), match }. Its Element gets
// e.parts: its Parts, or null when it is not cut; e.zone: the id of the Zone it lies wholly in,
// or null, and e.d.zone that Zone's name (what Filter, Colour by and Quantities read).
import * as THREE from 'three';
import { solidOf, divide, renderGroups, volume, isClosed, woundOut } from './split.js';
import { outsideArea } from './outside.js';
import { faceOf, normalOf, offFace } from './sketch.js';
import { zoneCells, zoneWalls, zonesFor, partData, partKey, NO_ZONE } from './zones.js';

const _t = new THREE.Matrix4();

/** A BufferAttribute's numbers in order (an interleaved one is copied out). */
export function numbers(attr) {
  if (!attr) return null;
  if (!attr.isInterleavedBufferAttribute) return attr.array;
  const out = new Float32Array(attr.count * 3);
  for (let i = 0; i < attr.count; i++) { out[3 * i] = attr.getX(i); out[3 * i + 1] = attr.getY(i); out[3 * i + 2] = attr.getZ(i); }
  return out;
}

/**
 * An Element's solid (split.js) in Scene coordinates as built, from its box centre c, so its
 * numbers stay small: { s, c }. A point of it is at c + its coordinates.
 */
export function asBuiltSolid(e) {
  const c = e.box0.getCenter(new THREE.Vector3());
  const o = e.offset;
  const t = new THREE.Matrix4().makeTranslation(-c.x - o.x, -c.y - o.y, -c.z - o.z);
  const s = solidOf(e.meshes.map((m) => ({
    positions: numbers(m.geometry.getAttribute('position')),
    normals: numbers(m.geometry.getAttribute('normal')),
    index: m.geometry.index?.array ?? null,
    matrix: new THREE.Matrix4().multiplyMatrices(t, m.matrixWorld).elements,
  })));
  return { s, c };
}

// The outside of a shape that several Elements have (a bolt, a precast stair, an IFC type placed many
// times): its first geometry -> which way it is placed (placedKey) -> m²
const sameShape = new WeakMap();
/**
 * What tells these meshes ({ g: geometry, M: its matrix from the middle of the Element's box }) from
 * others that begin with the same geometry. One in metres: nothing, every instance has the same outside.
 * More, or in cm: only one turned the same way is taken as the same. (Which faces lie against each other
 * is told to a millimetre, so the same shape turned otherwise can come out up to a thousandth apart.)
 */
const placedKey = (meshes) => (meshes.length === 1 && Math.abs(Math.abs(meshes[0].M.determinant()) - 1) < 1e-6 ? ''
  : meshes.map(({ g, M }) => `${g.id}:${M.elements.map((x) => Math.round(x * 1e9)).join(',')}`).join('|'));
/** The outside of an Element's shape, m² (outside.js), as built; undefined without a shape, or one a face is left out of (d.noSurface). */
export function surfaceOf(e) {
  if (!e.meshes.length || e.d.noSurface) return undefined;
  const box = e.box0.getCenter(new THREE.Vector3()), t = new THREE.Matrix4().makeTranslation(-box.x - e.offset.x, -box.y - e.offset.y, -box.z - e.offset.z);
  const meshes = e.meshes.map((m) => ({ g: m.geometry, M: new THREE.Matrix4().multiplyMatrices(t, m.matrixWorld) }));
  const key = placedKey(meshes);
  let known = sameShape.get(meshes[0].g);
  if (!known) sameShape.set(meshes[0].g, (known = new Map()));
  if (known.has(key)) return known.get(key);
  let points = 0, corners = 0;
  for (const x of meshes) {
    x.at = numbers(x.g.getAttribute('position'));
    x.index = x.g.index?.array ?? null;
    x.n = 3 * Math.floor((x.index ? x.index.length : x.at.length / 3) / 3);
    points += x.at.length; corners += x.n;
  }
  const p = new Float64Array(points), tris = new Uint32Array(corners);
  let i = 0, k = 0;
  for (const { g, M, at, index, n } of meshes) {
    const first = i / 3, flip = (M.determinant() < 0) === woundOut(at, numbers(g.getAttribute('normal')), index);   // as split.js solidOf: faces look out
    const m = M.elements;
    for (let j = 0; j < at.length; j += 3) {
      const x = at[j], y = at[j + 1], z = at[j + 2];
      for (let c = 0; c < 3; c++) p[i++] = m[c] * x + m[4 + c] * y + m[8 + c] * z + m[12 + c];
    }
    for (let j = 0; j < n; j += 3) for (let c = 0; c < 3; c++) { const q = j + (flip ? (3 - c) % 3 : c); tris[k++] = first + (index ? index[q] : q); }
  }
  const out = outsideArea({ p, t: tris }) || undefined;
  known.set(key, out);
  return out;
}

/**
 * How much of an Element's volume is of each of its materials, 0 to 1 by name (nameOf: a mesh's),
 * told by the solids drawn in each; null when a material's faces close no solid (the finish of a wall).
 */
export function mixOf(e, nameOf) {
  const by = new Map();
  for (const m of e.meshes) by.set(nameOf(m), [...(by.get(nameOf(m)) ?? []), m]);
  const each = [...by].map(([name, meshes]) => { const { s } = asBuiltSolid({ ...e, meshes }); return [name, isClosed(s) ? Math.abs(volume(s)) : 0]; });
  const all = each.reduce((n, [, v]) => n + v, 0);
  return each.length && each.every(([, v]) => v > 0) ? Object.fromEntries(each.map(([name, v]) => [name, v / all])) : null;
}

export class Parts {
  constructor() {
    this.byKey = new Map();      // part key -> Part
    this._cut = new Map();       // Element -> { sig, parts }
    this._gone = new Map();      // part key -> a Part no longer there, for when it is back
    this._elements = [];
    this.divided = 0;            // Elements divided since the page opened, each time counted (for the tests)
  }

  /** Every Part in the scene, Element by Element. */
  get all() { return [...this.byKey.values()]; }

  /**
   * Cuts the Elements by the Zones (`list`: zones.js Zones.list) again. pause(): awaited every
   * ~40 ms, so the page stays alive on a big model; progress(done, of) before it.
   * Returns { made: Parts new or with new meshes, gone: Parts no longer there, meshesIn: meshes
   * to draw, meshesOut: meshes to stop drawing }.
   */
  async update(list, elements, { pause = null, progress = null } = {}) {
    const zones = list.map((z) => ({
      id: z.id, name: z.name, cells: zoneCells(z), walls: zoneWalls(z), only: z.only ? new Set(z.only) : null, on: z.on ?? null, plane: z.plane ?? null,
      shape: JSON.stringify([z.kind, z.min, z.max, z.angle, z.from, z.to, z.origin, z.dir, z.plane, z.outline, z.holes, z.lines, z.on, z.path, z.width]),
    }));
    const byId = new Map(zones.map((z) => [z.id, z]));
    const out = { made: [], gone: [], meshesIn: [], meshesOut: [] };
    const present = new Set(elements);
    for (const [e, was] of this._cut) if (!present.has(e)) this._drop(e, was.parts, out);
    for (const [key, p] of this._gone) if (!present.has(p.of)) this._gone.delete(key);
    let t0 = performance.now();
    for (const [n, e] of elements.entries()) {
      if (pause && performance.now() - t0 > 40) {
        progress?.(n, elements.length);
        await pause();
        t0 = performance.now();
      }
      const b = e.box0;
      const box = { min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] };
      const need = zonesFor(zones, box, e.key);
      const was = this._cut.get(e);
      if (!need.zones) {
        e.zone = need.whole;
        if (was) this._drop(e, was.parts, out);
        e.parts = null;
        continue;
      }
      const sig = `${need.zones.map((id) => `${id}:${byId.get(id).shape}`).join('|')}@${box.min.join(',')},${box.max.join(',')}`;
      if (was?.sig === sig) { e.zone = was.whole; continue; }
      const r = this._divide(e, need.zones.map((id) => byId.get(id)));
      if (r.whole !== undefined) {
        e.zone = r.whole;
        if (was) this._drop(e, was.parts, out);
        e.parts = null;
        this._cut.set(e, { sig, parts: [], whole: r.whole });
        continue;
      }
      e.zone = undefined;
      const keep = new Map((was?.parts ?? []).map((p) => [p.key, p]));
      const parts = r.parts.map((made) => {
        const key = partKey(e.key, made.zone);
        const p = keep.get(key) ?? this._gone.get(key) ?? { key, part: true, of: e };
        if (keep.delete(key)) this._unhang(p, out);
        this._gone.delete(key);
        p.gone = false;
        this._hang(p, e, made, r.c, byId);
        this.byKey.set(key, p);
        out.made.push(p);
        out.meshesIn.push(...p.meshes);
        return p;
      });
      this._drop(e, [...keep.values()], out);
      e.parts = parts;
      this._cut.set(e, { sig, parts });
    }
    this._elements = elements;
    this.rename(list);
    return out;
  }

  /** Zones renamed: their Parts' Zone follows, and the Elements wholly in one, with nothing cut again. Returns those whose Zone has another name now. */
  rename(list) {
    const names = new Map(list.map((z) => [z.id, z.name])), changed = [];
    for (const p of this.byKey.values()) {
      const was = p.d.zone;
      p.d.zone = p.zone ? names.get(p.zone) ?? '' : '';
      p.d.item = `${p.of.d.id} · ${p.d.zone || NO_ZONE}`;
      if (p.d.zone !== was) changed.push(p);
    }
    for (const e of this._elements) {
      const was = e.d.zone;
      if (e.zone) e.d.zone = names.get(e.zone) ?? '';
      else delete e.d.zone;
      if (e.d.zone !== was) changed.push(e);
    }
    return changed;
  }

  /**
   * One Element's solid, as built, divided: { whole: id or null } or { parts, c }. The own edges
   * of a face a sketch is drawn on (zones.js zoneWalls marks them) are no cut for the Element drawn
   * on: what is past them goes with the pieces beside. For every other one they are where the Zone ends.
   */
  _divide(e, zones) {
    this.divided++;
    const { s, c } = asBuiltSolid(e);
    const at = (v) => v[0] * c.x + v[1] * c.y + v[2] * c.z;
    const faces = new Map();   // a sketch's plane -> how far a point is off the face drawn on
    const gapOf = ({ plane }) => {
      const key = JSON.stringify(plane);
      if (!faces.has(key)) {
        const about = { ...plane, origin: [plane.origin[0] - c.x, plane.origin[1] - c.y, plane.origin[2] - c.z] };
        const face = faceOf(s, about.origin, normalOf(plane));
        faces.set(key, face?.tris.length ? (q) => offFace(face, q) : null);
      }
      return faces.get(key);
    };
    const local = zones.map((z) => ({
      cells: z.cells.map((cell) => cell.map(({ n, d }) => ({ n, d: d - at(n) }))),
      walls: z.walls?.map(({ n, d, w, ta, tb, edge, arc }) => ({
        n, d: d - at(n), ...(arc && { arc }), ...(w ? { w, ta: ta - at(w), tb: tb - at(w) } : {}), ...(edge && z.on === e.key ? { edge } : {}),
      })) ?? null,
      gap: z.on === e.key && z.walls?.some((wall) => wall.edge) ? gapOf(z) : null,
    }));
    const r = divide(s, local);
    if (r.whole !== undefined) return { whole: r.whole >= 0 ? zones[r.whole].id : null };
    return {
      c,
      parts: r.parts.map((p) => ({ zone: p.zone >= 0 ? zones[p.zone].id : null, solid: p.solid, share: p.share, volume: p.volume, by: p.volume != null ? 'volume' : 'area' })),
    };
  }

  /** A Part's group of meshes under its Element's node, and its record filled in; made: what _divide gives for it. */
  _hang(p, e, made, c, byId) {
    const zone = made.zone ? byId.get(made.zone) : null;
    p.zone = made.zone;
    p.d = partData(e.d, { zone: zone?.name ?? '', share: made.share, volume: made.volume, by: made.by });
    p.d.rowKey = p.key;   // its own in a table of every element, where its Unique ID is its Element's
    p.d.surface_m2 = (!e.d.noSurface && outsideArea(made.solid)) || undefined;   // without its cut faces: the Parts' add up to the Element's
    Object.defineProperty(p.d, 'mix', { get: () => e.d.mix });
    const group = new THREE.Group();
    group.name = `Part ${p.key}`;
    group.userData = p.d;
    // group -> node, as built: its world is the solid's frame, moved by c
    _t.makeTranslation(-e.offset.x, -e.offset.y, -e.offset.z).multiply(e.obj.matrixWorld).invert();
    group.matrix.copy(_t).multiply(new THREE.Matrix4().makeTranslation(c.x, c.y, c.z));
    group.matrixAutoUpdate = false;
    p.meshes = renderGroups(made.solid).map((g) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3));
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      const from = e.meshes[g.src] ?? e.meshes[0];
      const mesh = new THREE.Mesh(geometry, from.material);
      mesh.userData.src = from;   // colour by material follows the Element's mesh
      group.add(mesh);
      return mesh;
    });
    e.obj.add(group);
    group.updateMatrixWorld(true);
    p.obj = group;
    p.model = e.model;
    p.offset = e.offset;
    p.match = e.match;
    const box = new THREE.Box3();
    const q = made.solid.p;
    for (let i = 0; i < q.length; i += 3) box.expandByPoint(new THREE.Vector3(q[i] + c.x, q[i + 1] + c.y, q[i + 2] + c.z));
    p.box0 = box;
    p.center0 = box.getCenter(new THREE.Vector3());
  }

  /** Takes a Part's meshes out of the scene (it is cut again, or gone). */
  _unhang(p, out) {
    p.obj.removeFromParent();
    for (const m of p.meshes) m.geometry.dispose();
    out.meshesOut.push(...p.meshes);
  }

  _drop(e, parts, out) {
    for (const p of parts) {
      if (this.byKey.get(p.key) !== p) continue;
      this._unhang(p, out);
      p.obj.clear();
      p.meshes = [];
      p.gone = true;
      this._gone.set(p.key, p);
      this.byKey.delete(p.key);
      out.gone.push(p);
    }
    this._cut.delete(e);
    e.parts = null;
  }
}
