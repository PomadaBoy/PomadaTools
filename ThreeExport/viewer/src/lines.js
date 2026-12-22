// Draws the lines and points of drawings (.dwg, .dxf: glTF line and point primitives) as the
// meshes are drawn in batches.js: the loaded glTF scene stays the logical model (clicks, boxes),
// and each file's lines go into one LineSegments and its points into one Points, so tens of
// thousands of contour lines are two draw calls. draw() is the Look's draw adapter for them:
// shown or not, its colour, Ghost (faint grey, see-through), Highlighted; move() follows where
// an element is drawn (explode, a file moved).
//
// The drawing's "foreground" colour (AutoCAD's colour 7: black on paper, white on a dark screen)
// follows the page's theme: dark on the light theme, light on the dark one.
import * as THREE from 'three';
import { GHOST_COLOUR } from './batches.js';

const HIGHLIGHT = new THREE.Color(0x1f6feb);
const GHOST = new THREE.Color(GHOST_COLOUR);
const GHOST_ALPHA = 0.25;
const FG = { light: new THREE.Color(0x404040), dark: new THREE.Color(0xd8d8d8) };
const _c = new THREE.Color();
const _v = new THREE.Vector3();

/** How many vertices an object's lines or points are drawn with: a line strip (glTF mode 3) becomes segments, each inner vertex twice. l: its vertexList. */
const drawnCount = (o, l, points) => (o.isLineSegments || points ? (l.order ? l.order.length : l.pos.count) : Math.max(0, (l.pos.count - 1) * 2));
/** What a line or point object of the logical model gives to a batch: its vertices, in order. */
function vertexList(o) {
  const pos = o.geometry.getAttribute('position');
  if (o.isLineSegments && o.geometry.index) {
    const idx = o.geometry.index.array;
    return { pos, order: idx };
  }
  return { pos, order: null };
}

export class LineBatches {
  /** scene: where the batches are added. */
  constructor(scene) {
    this.scene = scene;
    this.dark = false;
    this.slots = new Map();    // object -> { batch, start, count, own: THREE.Color, fg }
    this.batches = [];         // { object (LineSegments | Points), live }
  }

  /** Adds a file's line and point objects: one batch for its lines, one for its points; lines on a face (material.userData.onFace) one of their own. */
  build(objects) {
    const lines = objects.filter((o) => o.isLineSegments || (o.isLine && !o.isLineSegments));
    const points = objects.filter((o) => o.isPoints), onFace = (o) => !!o.material?.userData?.onFace;
    for (const list of [lines.filter((o) => !onFace(o)), lines.filter(onFace)]) if (list.length) this._fill(list, false);
    if (points.length) this._fill(points, true);
  }

  _fill(objects, points) {
    let n = 0;
    const lists = objects.map((o) => {
      const l = vertexList(o);
      n += drawnCount(o, l, points);
      return l;
    });
    const position = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    const color = new THREE.BufferAttribute(new Float32Array(n * 4), 4);
    position.setUsage(THREE.DynamicDrawUsage);
    color.setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', position);
    geometry.setAttribute('color', color);
    const material = points
      ? new THREE.PointsMaterial({ size: 5, sizeAttenuation: false, vertexColors: true, transparent: true, alphaTest: 0.01 })
      : new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, alphaTest: 0.01 });
    material.name = points ? 'drawing points' : 'drawing lines';
    if (!points && objects[0].material?.userData?.onFace) {
      // in depth nearer than they are, to show over the Area they are the edges of, itself pulled in
      // front of its face (batches.js ON_FACE; that works on triangles only): as much as a few
      // pixels of a face so steep are apart in depth. Seen from behind the face they do not show.
      material.name = 'lines on a face';
      geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>
          vec3 faceWay = normalize(normalMatrix * normal);
          vec3 seenAlong = isOrthographic ? vec3(0.0, 0.0, -1.0) : normalize(mvPosition.xyz);
          float square = -dot(faceWay, seenAlong);
          if (square <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          else gl_Position = projectionMatrix * vec4(isOrthographic ? mvPosition.xyz + vec3(0.0, 0.0, 0.05) : mvPosition.xyz * (1.0 - 0.003 / max(square, 0.1)), 1.0);`);
      };
    }
    const object = points ? new THREE.Points(geometry, material) : new THREE.LineSegments(geometry, material);
    object.frustumCulled = false;   // its bounds go stale as elements move
    object.name = material.name;
    const batch = { object, live: objects.length, list: new Map() };
    let start = 0;
    objects.forEach((o, k) => {
      const l = lists[k];
      const count = drawnCount(o, l, points);
      const fg = !!o.material?.userData?.foreground;
      const s = { batch, start, count, own: o.material?.color?.clone() ?? new THREE.Color(0x808080), fg, list: l, strip: !o.isLineSegments && !points };
      this.slots.set(o, s);
      batch.list.set(o, s);
      this._place(o, s);
      this._paint(s, this._ownColour(s), 1);
      start += count;
    });
    geometry.computeBoundingSphere();
    this.scene.add(object);
    this.batches.push(batch);
  }

  _ownColour(s) { return s.fg ? (this.dark ? FG.dark : FG.light) : s.own; }

  /** Writes the object's vertices where it is in the world now. */
  _place(o, s) {
    o.updateWorldMatrix(true, false);
    const out = s.batch.object.geometry.getAttribute('position');
    const { pos, order } = s.list;
    let at = s.start;
    const put = (i) => {
      _v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      out.setXYZ(at++, _v.x, _v.y, _v.z);
    };
    if (s.strip) {
      for (let i = 0; i + 1 < pos.count; i++) { put(i); put(i + 1); }
    } else if (order) {
      for (let k = 0; k < order.length; k++) put(order[k]);
    } else {
      for (let i = 0; i < pos.count; i++) put(i);
    }
    out.needsUpdate = true;
    const ways = s.batch.object.geometry.getAttribute('normal'), own = o.geometry.getAttribute('normal');
    if (!ways || !own) return;
    for (let i = 0; i < own.count; i++) {
      _v.fromBufferAttribute(own, i).transformDirection(o.matrixWorld);
      ways.setXYZ(s.start + i, _v.x, _v.y, _v.z);
    }
    ways.needsUpdate = true;
  }

  _paint(s, colour, alpha) {
    const c = s.batch.object.geometry.getAttribute('color');
    for (let i = s.start; i < s.start + s.count; i++) c.setXYZW(i, colour.r, colour.g, colour.b, alpha);
    c.needsUpdate = true;
  }

  /**
   * Draws a line or point object as the Look decided: visible, ghost (faint grey), colour
   * ('#rrggbb' or null for its own), alpha (how solid that colour is), highlighted (tinted blue, solid).
   */
  draw(o, { visible, ghost, colour, alpha = 1, highlighted }) {
    const s = this.slots.get(o);
    if (!s) return;
    s.look = { visible, ghost, colour, alpha, highlighted };
    if (!visible) { this._paint(s, GHOST, 0); return; }
    if (ghost) { this._paint(s, GHOST, GHOST_ALPHA); return; }
    if (colour) _c.set(colour); else _c.copy(this._ownColour(s));
    if (highlighted) _c.lerp(HIGHLIGHT, 0.5);
    this._paint(s, _c, highlighted || !(alpha < 1) ? 1 : Math.max(0.02, alpha));
  }

  /** How an object is drawn now: { colour: '#rrggbb', alpha } (0: not shown), for tests. */
  drawnOf(o) {
    const s = this.slots.get(o);
    if (!s || !s.count) return null;
    const c = s.batch.object.geometry.getAttribute('color');
    _c.setRGB(c.getX(s.start), c.getY(s.start), c.getZ(s.start));
    return { colour: `#${_c.getHexString()}`, alpha: +c.getW(s.start).toFixed(3) };
  }

  /** Where an object's first vertex is drawn now, [x, y, z], for tests. */
  firstOf(o) {
    const s = this.slots.get(o), p = s?.batch.object.geometry.getAttribute('position');
    return p ? [p.getX(s.start), p.getY(s.start), p.getZ(s.start)] : null;
  }

  /** The object moved (explode, its file moved): its vertices follow. */
  move(o) {
    const s = this.slots.get(o);
    if (s) this._place(o, s);
  }

  /** The page's theme changed: the foreground colour follows it. */
  setDark(dark) {
    if (this.dark === !!dark) return;
    this.dark = !!dark;
    for (const [o, s] of this.slots) if (s.fg) this.draw(o, s.look ?? { visible: true, ghost: false, colour: null, alpha: 1, highlighted: false });
  }

  /** Takes objects out (a file removed): batches left with none are dropped. */
  remove(objects) {
    for (const o of objects) {
      const s = this.slots.get(o);
      if (!s) continue;
      this._paint(s, GHOST, 0);
      s.batch.live--;
      s.batch.list.delete(o);
      this.slots.delete(o);
    }
    this.batches = this.batches.filter((b) => {
      if (b.live > 0) return true;
      this.scene.remove(b.object);
      b.object.geometry.dispose();
      b.object.material.dispose();
      return false;
    });
  }

  /** Bytes the batches hold (each also on the graphics card). */
  get bytes() {
    let n = 0;
    for (const b of this.batches) for (const a of Object.values(b.object.geometry.attributes)) n += a.array.byteLength;
    return n;
  }

  get info() { return { batches: this.batches.length, objects: this.slots.size }; }
}

/** How far from a line or point a click still hits it, in world units at distance d: px pixels. */
export function pickThreshold(camera, heightPx, d, px = 6) {
  if (camera.isOrthographicCamera) return ((camera.top - camera.bottom) / camera.zoom / heightPx) * px;
  return ((2 * d * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / heightPx) * px;
}
