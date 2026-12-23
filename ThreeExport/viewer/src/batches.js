// Draws the model in a few BatchedMeshes instead of one draw call per mesh: a steel model
// with 30,000 elements (bolts, nuts, plates) would otherwise cost 30,000 draw calls a frame.
//
// The loaded glTF scene stays as it is, the "logical" model: picking, measuring, bounding
// boxes and metadata keep using its meshes, which keep their own materials. It is not drawn
// itself. Instead every mesh is an instance in a batch. draw() is the Look's draw adapter
// (look.js): it sets a mesh's instance to what the Look decided (shown or not, its colour,
// Ghost, Highlighted). move() follows where the mesh is (explode moves the meshes).
//
// Ghosts have no copy of their own: drawGhosts() draws the same batches a second time, faint
// grey, with only their Ghost instances shown. Highlighted ones the same way, last, tinted blue
// and see-through (drawHighlighted): what is behind and inside the Selection shows through it.
// A colour with a Transparency (picked in the colour legend) is drawn the same way too, before
// the Ghosts (drawSeeThrough): each instance as solid as its colour's alpha says.
import * as THREE from 'three';

const HIGHLIGHT = new THREE.Color(0x1f6feb);
/** How a Ghost is drawn: faint grey, see-through, both sides. */
export const GHOST_COLOUR = 0xc3c8cf;
const GHOST_OPACITY = 0.1;
/** How see-through the Highlighted are (the Selection): what is behind them shows. */
export const HIGHLIGHT_OPACITY = 0.45;
/** What lies on a face (an Area) is pulled forward in depth: 2 mm apart is nothing to the depth buffer from afar. */
const ON_FACE = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 };
const _color = new THREE.Color();
const _rgba = new THREE.Vector4();
const _sphere = new THREE.Sphere();

/** position + normal + index of a geometry: what a batch needs, without any other attributes. */
function batchable(geometry) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', geometry.getAttribute('position'));
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  g.setAttribute('normal', geometry.getAttribute('normal'));
  if (geometry.index) g.setIndex(geometry.index);
  else g.setIndex([...Array(geometry.getAttribute('position').count).keys()]);
  return g;
}

/**
 * The same shape with its triangles wound the other way, for the meshes placed mirrored (an IFC's
 * mirrored window): the mirror turns them back, so the card still tells the outside from the
 * inside and lights the outside. (three.js minds the mirror of a plain mesh, not of an instance.)
 */
function mirrorOf(geometry) {
  const g = new THREE.BufferGeometry(), ix = geometry.index.array.slice();
  for (let t = 0; t + 2 < ix.length; t += 3) [ix[t + 1], ix[t + 2]] = [ix[t + 2], ix[t + 1]];
  for (const name of ['position', 'normal']) g.setAttribute(name, geometry.getAttribute(name));
  g.setIndex(new THREE.BufferAttribute(ix, 1));
  return g;
}

export class Batches {
  /** scene: where the batches are added (with the lights, and nothing else). */
  constructor(scene, { maxVertices = 4_000_000 } = {}) {
    this.scene = scene;
    this.maxVertices = maxVertices;
    this.slots = new Map();        // mesh -> { batch, id, visible, ghost, small }
    this.ghostMaterial = new THREE.MeshStandardMaterial({
      color: GHOST_COLOUR, transparent: true, opacity: GHOST_OPACITY, depthWrite: false, side: THREE.DoubleSide,
    });
    this.ghostMaterial.name = 'batch ghost';
    // plain grey: not the instances' own colours (colour by parameter, Highlighted)
    this.ghostMaterial.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '');
    };
    // the instances' own colours (tinted blue), see-through
    this.highlightMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff, transparent: true, opacity: HIGHLIGHT_OPACITY, depthWrite: false, roughness: 0.9, metalness: 0,
    });
    this.highlightMaterial.name = 'batch highlighted';
    this.highlightBoth = this.highlightMaterial.clone();   // for open shapes, drawn both sides
    this.highlightBoth.side = THREE.DoubleSide;
    // a see-through colour: each instance's own colour and alpha (in place of a glass's own opacity)
    this.seeMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff, transparent: true, opacity: 1, depthWrite: false, roughness: 0.85, metalness: 0,
    });
    this.seeMaterial.name = 'batch see-through';
    this.seeBoth = this.seeMaterial.clone();
    this.seeBoth.side = THREE.DoubleSide;
    this.onFace = new Map();       // the three above for Areas: drawn over the face they lie on
    this.meshes = [];
    this.batches = [];
    this.skipping = false;
    this.cache = new Map();        // geometry -> batchable copy of its attributes
    this.mirrors = new Map();      // geometry -> it wound the other way, for the meshes placed mirrored
    this.lods = [];                // { m, s, full, levels: [{ id, error }] } for meshes with lighter versions
  }

  /**
   * Puts every mesh into a batch, grouped by how see-through its material is; those that lie on
   * a face of another (Areas: a material with polygonOffset) apart, drawn over it. Called again
   * for each file added to the scene: its meshes get batches of their own.
   */
  build(meshes) {
    for (const m of meshes) this.meshes.push(m);
    const groups = new Map();
    for (const m of meshes) {
      const mat = m.material;
      const opacity = mat.transparent ? mat.opacity : 1;
      const key = `${opacity < 1 ? opacity.toFixed(3) : 'opaque'}${mat.polygonOffset ? ' on a face' : ''}`;
      if (!groups.has(key)) groups.set(key, { opacity, template: mat, meshes: [] });
      groups.get(key).meshes.push(m);
    }
    for (const g of groups.values()) {
      const material = new THREE.MeshStandardMaterial({
        color: 0xffffff, roughness: g.template.roughness ?? 0.85, metalness: g.template.metalness ?? 0,
        side: g.template.side, transparent: g.opacity < 1, opacity: g.opacity, depthWrite: g.opacity >= 1,
      });
      material.name = g.opacity < 1 ? `batch ${g.opacity}` : 'batch';
      if (g.template.polygonOffset) Object.assign(material, ON_FACE);
      for (const batch of this._fill(g.meshes, material, (m, slot) => {
        slot.batch.setColorAt(slot.id, m.material.color);
        this.slots.set(m, { ...slot, visible: true, ghost: false, small: false, alpha: 1 });
      })) {
        batch.sortObjects = g.opacity < 1;   // see-through: back to front
        this.batches.push(batch);
      }
    }
  }

  /** Batches holding the given meshes, chunked by vertex count; add(mesh, {batch, id}) for each. */
  _fill(meshes, material, add) {
    const out = [];
    let chunk = [], geos = new Set(), vertices = 0;
    const flush = () => {
      if (!chunk.length) return;
      let indices = 0;
      for (const geo of geos) indices += geo.index.count;
      const batch = new THREE.BatchedMesh(chunk.length, Math.max(vertices, 1), Math.max(indices, 1), material);
      batch.frustumCulled = false;            // its own bounds go stale as elements move
      batch.perObjectFrustumCulled = true;
      const ids = new Map();
      for (const geo of geos) ids.set(geo, batch.addGeometry(geo));
      batch.userData.geometryIds = ids;
      batch.userData.live = chunk.length;   // instances still in it: a file taken out empties its batches
      for (const m of chunk) {
        const id = batch.addInstance(ids.get(this._drawn(m)));
        batch.setMatrixAt(id, m.matrixWorld);
        add(m, { batch, id });
      }
      this.scene.add(batch);
      out.push(batch);
      chunk = [];
      geos = new Set();
      vertices = 0;
    };
    for (const m of meshes) {
      const geo = this._drawn(m), n = geo.getAttribute('position').count;
      if (!geos.has(geo) && vertices + n > this.maxVertices) flush();
      if (!geos.has(geo)) { geos.add(geo); vertices += n; }
      chunk.push(m);
    }
    flush();
    return out;
  }

  _batchable(geometry) {
    let g = this.cache.get(geometry);
    if (!g) { g = batchable(geometry); this.cache.set(geometry, g); }
    return g;
  }

  /** The shape a mesh is drawn with: its own, or wound the other way when it is placed mirrored. */
  _drawn(m) {
    const g = this._batchable(m.geometry);
    if (m.matrixWorld.determinant() >= 0) return g;
    let back = this.mirrors.get(m.geometry);
    if (!back) { back = mirrorOf(g); this.mirrors.set(m.geometry, back); }
    return back;
  }

  /** Shown in the scene: visible, not a Ghost, not Highlighted, not see-through (their own passes), not left out while moving. */
  _apply(s) {
    s.batch.setVisibleAt(s.id, s.visible && !s.ghost && !s.highlighted && !s.small && !(s.alpha < 1));
  }

  /** A pass's material for a batch drawn with `own` in the scene: pulled forward too when that is. */
  _passFor(material, own) {
    if (!own.polygonOffset) return material;
    let m = this.onFace.get(material);
    if (!m) {
      m = Object.assign(material.clone(), ON_FACE);
      m.onBeforeCompile = material.onBeforeCompile;   // clone() leaves it out
      this.onFace.set(material, m);
    }
    return m;
  }

  /** Drawn in the see-through pass: a colour with a Transparency, not a Ghost, not Highlighted. */
  static _seeThrough(s) { return s.visible && !s.ghost && !s.highlighted && !s.small && s.alpha < 1; }

  /** Drawn in the Ghost pass. */
  static _ghostly(s) { return s.visible && s.ghost && !s.small; }

  /** Drawn in the Highlighted pass: also while the view moves, small or not. */
  static _lit(s) { return s.visible && !s.ghost && !!s.highlighted; }

  /**
   * Draws the see-through colours, after the scene was drawn (renderer.autoClear off) and before
   * the Ghosts: the batches that have any, again, with only those instances shown, each as solid
   * as its alpha, back to front, writing no depth, so what is behind them shows; then as they
   * were. False when there is none.
   */
  drawSeeThrough(renderer, camera) {
    const see = new Set();
    for (const s of this.slots.values()) if (Batches._seeThrough(s)) see.add(s.batch);
    if (!see.size) return false;
    const was = this.batches.map((b) => [b, b.material, b.visible, b.sortObjects]);
    for (const [b, material] of was) {
      b.visible = see.has(b);
      b.material = this._passFor(material.side === THREE.DoubleSide ? this.seeBoth : this.seeMaterial, material);
      b.sortObjects = true;
    }
    for (const s of this.slots.values()) if (see.has(s.batch)) s.batch.setVisibleAt(s.id, Batches._seeThrough(s));
    renderer.render(this.scene, camera);
    for (const s of this.slots.values()) if (see.has(s.batch)) this._apply(s);
    for (const [b, material, visible, sort] of was) { b.material = material; b.visible = visible; b.sortObjects = sort; }
    return true;
  }

  /**
   * Draws the Ghosts, after the scene was drawn (renderer.autoClear off): the batches that have
   * any, again, faint grey, with only their Ghost instances shown; then as they were. False when
   * there is none.
   */
  drawGhosts(renderer, camera) {
    const ghostly = new Set();
    for (const s of this.slots.values()) if (Batches._ghostly(s)) ghostly.add(s.batch);
    if (!ghostly.size) return false;
    const was = this.batches.map((b) => [b, b.material, b.visible]);
    for (const [b, material] of was) { b.visible = ghostly.has(b); b.material = this._passFor(this.ghostMaterial, material); }
    for (const s of this.slots.values()) if (ghostly.has(s.batch)) s.batch.setVisibleAt(s.id, Batches._ghostly(s));
    renderer.render(this.scene, camera);
    for (const s of this.slots.values()) if (ghostly.has(s.batch)) this._apply(s);
    for (const [b, material, visible] of was) { b.material = material; b.visible = visible; }
    return true;
  }

  /**
   * Draws the Highlighted (the Selection), after the scene and the Ghosts: the batches that have
   * any, again, with only those instances shown, see-through and writing no depth, so what is
   * behind them shows; then as they were. False when there is none.
   */
  drawHighlighted(renderer, camera) {
    const lit = new Set();
    for (const s of this.slots.values()) if (Batches._lit(s)) lit.add(s.batch);
    if (!lit.size) return false;
    const was = this.batches.map((b) => [b, b.material, b.visible]);
    for (const [b, material] of was) {
      b.visible = lit.has(b);
      b.material = this._passFor(material.side === THREE.DoubleSide ? this.highlightBoth : this.highlightMaterial, material);
    }
    for (const s of this.slots.values()) if (lit.has(s.batch)) s.batch.setVisibleAt(s.id, Batches._lit(s));
    renderer.render(this.scene, camera);
    for (const s of this.slots.values()) if (lit.has(s.batch)) this._apply(s);
    for (const [b, material, visible] of was) { b.material = material; b.visible = visible; }
    return true;
  }

  /**
   * Draws a mesh as the Look decided. visible: shown at all; ghost: faint, in the Ghost pass;
   * colour: '#rrggbb', or null for the colour of the mesh's own material; alpha: how solid that
   * colour is (below 1: in the see-through pass); highlighted: tinted blue, as see-through as
   * every Highlighted one.
   */
  draw(m, { visible, ghost, colour, alpha = 1, highlighted }) {
    const s = this.slots.get(m);
    if (!s) return;
    s.visible = visible;
    s.ghost = ghost;
    s.highlighted = !ghost && !!highlighted;
    s.alpha = ghost || !(alpha < 1) ? 1 : Math.max(0, alpha);
    if (!s.ghost) {
      if (colour) _color.set(colour); else _color.copy(m.material.color);
      if (highlighted) _color.lerp(HIGHLIGHT, 0.5);
      s.batch.setColorAt(s.id, _rgba.set(_color.r, _color.g, _color.b, s.highlighted ? 1 : s.alpha));
    }
    this._apply(s);
  }

  /**
   * How a mesh is drawn now, for tests: the passes it is in ('scene', 'see-through', 'ghost' or
   * 'highlighted'; one, or null when it is not drawn; 'scene+see-through' would be drawn twice)
   * and the alpha of its colour; null for a mesh not in a batch.
   */
  drawnOf(m) {
    const s = this.slots.get(m);
    if (!s) return null;
    const passes = [];
    if (s.batch.getVisibleAt(s.id)) passes.push('scene');
    if (Batches._seeThrough(s)) passes.push('see-through');
    if (Batches._ghostly(s)) passes.push('ghost');
    if (Batches._lit(s)) passes.push('highlighted');
    return { pass: passes.join('+') || null, alpha: +s.batch.getColorAt(s.id, _rgba).w.toFixed(3) };
  }

  /** The colour a mesh is drawn in now ('#rrggbb'), for tests; null for one not in a batch. */
  colourOf(m) {
    const s = this.slots.get(m);
    if (!s) return null;
    s.batch.getColorAt(s.id, _rgba);
    return `#${_color.setRGB(_rgba.x, _rgba.y, _rgba.z).getHexString()}`;
  }

  /** Takes meshes out (a file removed from the scene); batches left empty are dropped. */
  remove(meshes) {
    const gone = new Set(meshes);
    const drop = (slots, m) => {
      const s = slots?.get(m);
      if (!s) return;
      s.batch.deleteInstance(s.id);
      s.batch.userData.live--;
      slots.delete(m);
    };
    for (const m of meshes) drop(this.slots, m);
    this.meshes = this.meshes.filter((m) => !gone.has(m));
    this.lods = this.lods.filter((l) => !gone.has(l.m));
    this.batches = this.batches.filter((b) => {
      if (b.userData.live > 0) return true;
      this.scene.remove(b);
      b.dispose();
      return false;
    });
    for (const g of new Set(meshes.map((m) => m.geometry))) { this.cache.delete(g); this.mirrors.delete(g); }
  }

  /** The mesh moved (explode): copy its world matrix. */
  move(m) {
    const s = this.slots.get(m);
    if (!s) return;
    s.batch.setMatrixAt(s.id, m.matrixWorld);
  }

  /**
   * While the view moves: leave out meshes smaller than minPx on screen (most bolts of a
   * steel model seen whole). on = false: draw them all again.
   */
  skipSmall(on, camera, heightPx, minPx = 1.5) {
    if (!on && !this.skipping) return;
    this.skipping = on;
    const k = on ? heightPx / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) : 0;
    const eye = camera.position;
    for (const [m, s] of this.slots) {
      let small = false;
      if (on) {
        const geo = m.geometry;
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        _sphere.copy(geo.boundingSphere).applyMatrix4(m.matrixWorld);
        const d = Math.max(_sphere.center.distanceTo(eye) - _sphere.radius, 1e-6);
        small = (_sphere.radius * k) / d < minPx;
      }
      if (small !== s.small) { s.small = small; this._apply(s); }
    }
  }

  /**
   * Adds lighter versions of geometries (lod.js) to the batches that draw them. lods: Map
   * geometry -> [{ geometry, error }], finest first. Each batch grows once, then chooseLods()
   * switches instances between the versions.
   */
  addLods(lods) {
    for (const batch of this.batches) {
      const ids = batch.userData.geometryIds;
      if (!ids) continue;
      let extraV = 0, extraI = 0;
      const here = [];
      // the shapes this batch draws of each geometry: as it is, and wound the other way
      for (const [geo, all] of lods) for (const drawn of [this.cache.get(geo), this.mirrors.get(geo)]) {
        if (!all.length || !drawn || !ids.has(drawn)) continue;
        const levels = drawn === this.mirrors.get(geo) ? all.map((l) => ({ ...l, geometry: mirrorOf(l.geometry) })) : all;
        here.push([drawn, levels]);
        for (const l of levels) { extraV += l.geometry.getAttribute('position').count; extraI += l.geometry.index.count; }
      }
      if (!here.length) continue;
      batch.setGeometrySize(batch._maxVertexCount + extraV, batch._maxIndexCount + extraI);
      const levelIds = new Map();
      for (const [geo, levels] of here) levelIds.set(geo, levels.map((l) => ({ id: batch.addGeometry(l.geometry), error: l.error })));
      for (const [m, s] of this.slots) {
        const geo = s.batch === batch ? this._drawn(m) : null;
        if (!levelIds.has(geo)) continue;
        this.lods.push({ m, s, full: ids.get(geo), levels: levelIds.get(geo), current: -1 });
      }
    }
    return this.lods.length;
  }

  /**
   * For each mesh with lighter versions: the lightest one whose error is under maxPx pixels on
   * screen at its distance, or the full mesh. True if any changed.
   */
  chooseLods(camera, heightPx, maxPx) {
    if (!this.lods.length) return false;
    const k = heightPx / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const eye = camera.position;
    let changed = false;
    for (const l of this.lods) {
      const geo = l.m.geometry;
      if (!geo.boundingSphere) geo.computeBoundingSphere();
      _sphere.copy(geo.boundingSphere).applyMatrix4(l.m.matrixWorld);
      const d = Math.max(_sphere.center.distanceTo(eye) - _sphere.radius, 1e-6);
      let pick = -1;
      for (let i = l.levels.length - 1; i >= 0; i--) {
        if ((l.levels[i].error * k) / d < maxPx) { pick = i; break; }
      }
      if (pick !== l.current) {
        l.current = pick;
        l.s.batch.setGeometryIdAt(l.s.id, pick < 0 ? l.full : l.levels[pick].id);
        changed = true;
      }
    }
    return changed;
  }

  /** Bytes of shapes the batches hold (each also on the graphics card): drawn, and a copy for Ghosts (none). */
  get bytes() {
    const out = { drawn: 0, ghost: 0 };
    for (const b of this.batches) {
      out.drawn += b.geometry.index?.array.byteLength ?? 0;
      for (const a of Object.values(b.geometry.attributes)) out.drawn += a.array.byteLength;
    }
    return out;
  }

  /** Draw calls the batches need at most, and how many meshes they hold. */
  get info() {
    const levels = this.lods.reduce((n, l) => n + (l.current >= 0 ? 1 : 0), 0);
    let ghost = false, highlighted = 0, inScene = 0, seeThrough = 0;
    for (const s of this.slots.values()) {
      if (Batches._ghostly(s)) ghost = true;
      if (Batches._lit(s)) highlighted++;
      if (Batches._seeThrough(s)) seeThrough++;
      if (s.highlighted && s.batch.getVisibleAt(s.id)) inScene++;
    }
    // highlighted: drawn in their see-through pass; litInScene: of them, also drawn opaque in the scene (none);
    // seeThrough: drawn in the pass of the see-through colours
    return { batches: this.batches.length, instances: this.slots.size, ghost, lods: this.lods.length, lighter: levels, highlighted, litInScene: inScene, seeThrough };
  }
}
