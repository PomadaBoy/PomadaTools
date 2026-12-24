// Section cuts: planes ("Add cut") and one section box ("Box cut"). The model is drawn
// with renderer.clippingPlanes = cuts.planes; the frames and arrow handles live in the
// overlay scene, which is drawn afterwards without clipping.
//
// The section box can turn about the vertical, like Revit's: box.box is its extent in its
// own frame, turned by box.angle (radians, anticlockwise seen from above) about the viewer's
// origin; in the scene: R(angle) * local.
import * as THREE from 'three';
import { axisParam, boxKeptBy, keptBy } from './geom.js';

const HANDLE = 0xeb6834;     // orange arrows: stand out on grey concrete and on the colour palette
const LINE = 0x1f6feb;
const MIN_BOX = 0.05;        // the box never gets thinner than 5 cm
/**
 * A side or a plane snapped onto the model (a face, a corner, a zone's side) clips this much
 * (m) outside where it sits: a face lying on it is drawn, not lost to rounding (half its pixels
 * clipped). Its numbers stay where it sits.
 */
export const SNUG = 0.001;
const Y = new THREE.Vector3(0, 1, 0);
const DEG = Math.PI / 180;

/**
 * Where planes ({ n, d }: n·p = d; a Zone's cells, zones.js zoneCells) square to dir (a unit
 * vector, as an arrow of the section box points) sit along it: the values p·dir of their
 * points, each once. The box's sides are p·dir in its turned frame, so a side set to one of
 * these lies in that plane.
 */
export function sideValues(cells, dir) {
  const out = [];
  for (const cell of cells) {
    for (const { n, d } of cell) {
      const k = n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2];
      if (Math.abs(Math.abs(k) - 1) > 1e-9) continue;
      const v = d / k;
      if (!out.some((x) => Math.abs(x - v) < 1e-9)) out.push(v);
    }
  }
  return out;
}

/** An angle in (-180, 180] degrees, in radians. */
export function normaliseAngle(a) {
  const t = a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));
  return t <= -Math.PI + 1e-12 ? t + 2 * Math.PI : t;
}

/** A double arrow along +Y, about 2 units long, with a bigger invisible sphere to grab it by. */
function arrow() {
  const mat = new THREE.MeshBasicMaterial({ color: HANDLE, depthTest: false, transparent: true });
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.2, 12), mat);
  const up = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.7, 20), mat);
  up.position.y = 0.95;
  const down = up.clone();
  down.rotation.z = Math.PI;
  down.position.y = -0.95;
  const grab = new THREE.Mesh(new THREE.SphereGeometry(1.15, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
  g.add(shaft, up, down, grab);
  g.renderOrder = 10;
  for (const m of [shaft, up, down]) m.renderOrder = 10;
  g.userData.grab = grab;
  return g;
}

/** A turn arrow lying flat: three quarters of a ring with a head at each end, and a grab sphere. */
function turnArrow() {
  const mat = new THREE.MeshBasicMaterial({ color: HANDLE, depthTest: false, transparent: true });
  const g = new THREE.Group();
  const flat = new THREE.Group();
  const R = 1.1, arc = Math.PI * 1.5;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(R, 0.1, 8, 40, arc), mat);
  const head = (a, sign) => {
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.66, 20), mat);
    c.position.set(R * Math.cos(a), R * Math.sin(a), 0);
    c.quaternion.setFromUnitVectors(Y, new THREE.Vector3(-Math.sin(a), Math.cos(a), 0).multiplyScalar(sign));
    return c;
  };
  flat.add(ring, head(0, -1), head(arc, 1));
  flat.rotation.x = -Math.PI / 2;   // the ring's plane (XY) becomes horizontal
  const grab = new THREE.Mesh(new THREE.SphereGeometry(1.5, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
  g.add(flat, grab);
  g.renderOrder = 10;
  flat.traverse((m) => { m.renderOrder = 10; });
  g.userData.grab = grab;
  return g;
}

export class Cuts {
  /** overlay: scene drawn without clipping; onChange(): called after every change */
  constructor(overlay, onChange) {
    this.overlay = overlay;
    this.onChange = onChange;
    this.planes = [];          // what the renderer clips with (planes first, then the box's six)
    this.items = [];           // plane cuts: { id, kind:'plane', normal, base, offset, snug, plane, group, frame, handle }
    this.box = null;           // { kind:'box', box, angle, snug: Set of sides ('y:max' ...), group, edges, handles:[...] }
    this.drag = null;
    this.nextId = 1;
  }

  get count() { return this.items.length + (this.box ? 1 : 0); }

  isKept(p) { return keptBy(this.planes, p); }
  /** Whether a box as drawn is all kept (true) or all cut away (false); null: a cut may go through it. */
  isBoxKept(box) { return boxKeptBy(this.planes, box); }

  /** How far a line from p goes (dir: a unit vector) until a cut: to the plane as it was put, not the hair it leaves (SNUG). Infinity when none is in its way. */
  reach(p, dir) {
    let t = Infinity;
    const until = (plane, snug) => {
      const k = plane.normal.dot(dir);
      if (k < -1e-9) t = Math.min(t, Math.max(0, (plane.distanceToPoint(p) - (snug ? SNUG : 0)) / -k));
    };
    for (const i of this.items) until(i.plane, i.snug);
    this.box?.planes.forEach((plane, i) => until(plane, this.box.snug.has(`${'xyz'[i >> 1]}:${i % 2 ? 'max' : 'min'}`)));
    return t;
  }

  /** A plane through `point` that keeps the side `keep` points to; size: width of the drawn frame. */
  addPlane(point, keep, size) {
    const normal = keep.clone().normalize();
    const group = new THREE.Group();
    const s = Math.max(size, 0.5);
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicMaterial({
      color: LINE, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false,
    }));
    const rim = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(s, s)),
      new THREE.LineBasicMaterial({ color: LINE, transparent: true, opacity: 0.7 }));
    const frame = new THREE.Group();
    frame.add(fill, rim);
    const handle = arrow();
    group.add(frame, handle);
    this.overlay.add(group);
    const item = {
      id: this.nextId++, kind: 'plane', normal, base: point.clone(), offset: 0, snug: false, size: s,
      plane: new THREE.Plane(), group, frame, handle,
    };
    handle.userData.grab.userData.handle = {
      item,
      origin: () => item.base.clone().addScaledVector(item.normal, item.offset),
      dir: () => item.normal,
      get: () => item.offset,
      set: (v, snug = false) => this.setOffset(item, v, snug),
    };
    this.items.push(item);
    this.placePlane(item);
    this.rebuild();
    return item;
  }

  placePlane(item) {
    const at = item.base.clone().addScaledVector(item.normal, item.offset);
    item.plane.setFromNormalAndCoplanarPoint(item.normal, at);
    if (item.snug) item.plane.constant += SNUG;
    // the frame lies in the plane (PlaneGeometry faces +Z); the arrow points along the normal
    item.frame.position.copy(at);
    item.frame.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), item.normal);
    item.handle.position.copy(at);
    item.handle.quaternion.setFromUnitVectors(Y, item.normal);
  }

  /** The plane moved to offset v along its normal; snug: snapped onto the model (SNUG). */
  setOffset(item, v, snug = false) {
    item.offset = v;
    item.snug = !!snug;
    this.placePlane(item);
    this.onChange();
  }

  /** Keeps the other side: the plane stays where it is. */
  flip(item) {
    item.normal.negate();
    item.offset = -item.offset;
    this.placePlane(item);
    this.onChange();
  }

  /**
   * The section box; replaces an earlier one. box: its extent in its own frame, turned by
   * angle (radians) about the vertical; with angle 0 it is a box square to the Scene's axes. color: its
   * edges' (a box Zone being edited draws its own); snug: its sides snapped onto the model
   * (['y:max', ...], SNUG).
   */
  setBox(box, angle = 0, { color = LINE, snug = [] } = {}) {
    if (this.box) this.removeBox(false);
    const group = new THREE.Group();
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.8 }));
    group.add(edges);
    const b = {
      kind: 'box', box: box.clone(), angle: normaliseAngle(angle), group, edges, handles: [], turn: null,
      planes: [], normals: [], snug: new Set(snug.filter((k) => /^[xyz]:(min|max)$/.test(k))),
    };
    group.quaternion.setFromAxisAngle(Y, b.angle);
    const toWorld = (v) => v.applyQuaternion(group.quaternion);
    for (const axis of ['x', 'y', 'z']) {
      for (const side of ['min', 'max']) {
        const h = arrow();
        const dir = new THREE.Vector3();
        dir[axis] = 1;
        h.quaternion.setFromUnitVectors(Y, dir);
        h.userData.grab.userData.handle = {
          item: b, axis, side,
          origin: () => toWorld(this.faceCentre(b, axis, side)),
          dir: () => toWorld(dir.clone()),
          get: () => b.box[side][axis],
          set: (v, snug = false) => {
            const other = b.box[side === 'min' ? 'max' : 'min'][axis];
            b.box[side][axis] = side === 'min' ? Math.min(v, other - MIN_BOX) : Math.max(v, other + MIN_BOX);
            if (snug) b.snug.add(`${axis}:${side}`);
            else b.snug.delete(`${axis}:${side}`);
            this.placeBox();
            this.onChange();
          },
        };
        b.handles.push(h);
        group.add(h);
      }
    }
    // the turn arrow at a top corner: turns the box about the vertical through its centre
    const turn = turnArrow();
    turn.userData.grab.userData.handle = {
      item: b, axis: 'turn', side: null, turn: true,
      centre: () => toWorld(b.box.getCenter(new THREE.Vector3())),
      height: () => turn.getWorldPosition(new THREE.Vector3()).y,
      get: () => b.angle,
      set: (a) => this.setBoxAngle(a),
    };
    b.turn = turn;
    group.add(turn);
    // keep x >= min.x, x <= max.x ... (in the box's frame) as six planes
    for (const axis of ['x', 'y', 'z']) {
      for (const sign of [1, -1]) {
        const n = new THREE.Vector3();
        n[axis] = sign;
        b.normals.push(n);
        b.planes.push(new THREE.Plane(n.clone(), 0));
      }
    }
    this.box = b;
    this.overlay.add(group);
    this.placeBox();
    this.rebuild();
    return b;
  }

  faceCentre(b, axis, side) {
    const c = b.box.getCenter(new THREE.Vector3());
    c[axis] = b.box[side][axis];
    return c;
  }

  placeBox() {
    const b = this.box;
    const size = b.box.getSize(new THREE.Vector3());
    b.group.quaternion.setFromAxisAngle(Y, b.angle);
    b.edges.position.copy(b.box.getCenter(new THREE.Vector3()));
    b.edges.scale.copy(size);
    // in the box's frame: min face x - min >= 0, max face -x + max >= 0. A point p of the scene has
    // x = (R^-1 p).ex = p.(R ex): the same constants, with the normals turned
    b.planes.forEach((pl, i) => pl.normal.copy(b.normals[i]).applyQuaternion(b.group.quaternion));
    let i = 0;
    for (const axis of ['x', 'y', 'z']) {
      b.planes[i++].constant = -b.box.min[axis] + (b.snug.has(`${axis}:min`) ? SNUG : 0);
      b.planes[i++].constant = b.box.max[axis] + (b.snug.has(`${axis}:max`) ? SNUG : 0);
    }
    b.handles.forEach((h) => {
      const { axis, side } = h.userData.grab.userData.handle;
      h.position.copy(this.faceCentre(b, axis, side));
    });
    b.turn.position.set(b.box.max.x, b.box.max.y, b.box.max.z);
    b.group.updateMatrixWorld(true);
  }

  /** Turns the section box to angle (radians) about the vertical through its centre (its four sides around are snapped no more; its top and bottom stay). */
  setBoxAngle(angle) {
    const b = this.box;
    if (!b || !Number.isFinite(angle)) return;
    const centre = b.box.getCenter(new THREE.Vector3()).applyQuaternion(b.group.quaternion);
    if (normaliseAngle(angle) !== b.angle) for (const k of ['x:min', 'x:max', 'z:min', 'z:max']) b.snug.delete(k);
    b.angle = normaliseAngle(angle);
    b.group.quaternion.setFromAxisAngle(Y, b.angle);
    // the same centre in the turned frame
    const local = centre.applyQuaternion(b.group.quaternion.clone().invert());
    b.box.translate(local.sub(b.box.getCenter(new THREE.Vector3())));
    this.placeBox();
    this.onChange();
  }

  /** The section box's bounds in Scene coordinates (around its eight corners), or null. */
  boxBounds() {
    const b = this.box;
    if (!b) return null;
    const out = new THREE.Box3();
    const q = new THREE.Quaternion().setFromAxisAngle(Y, b.angle);
    for (let k = 0; k < 8; k++) {
      out.expandByPoint(new THREE.Vector3(
        k & 1 ? b.box.max.x : b.box.min.x, k & 2 ? b.box.max.y : b.box.min.y, k & 4 ? b.box.max.z : b.box.min.z).applyQuaternion(q));
    }
    return out;
  }

  removeBox(notify = true) {
    if (!this.box) return;
    this.dispose(this.box.group);
    this.box = null;
    this.rebuild();
    if (notify) this.onChange();
  }

  remove(item) {
    if (item.kind === 'box') { this.removeBox(); return; }
    this.dispose(item.group);
    this.items = this.items.filter((x) => x !== item);
    this.rebuild();
    this.onChange();
  }

  clear() {
    for (const item of this.items) this.dispose(item.group);
    this.items = [];
    if (this.box) this.removeBox(false);
    this.rebuild();
    this.onChange();
  }

  dispose(group) {
    this.overlay.remove(group);
    group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  }

  /** The renderer keeps this array: change it in place. */
  rebuild() {
    this.planes.length = 0;
    for (const item of this.items) this.planes.push(item.plane);
    if (this.box) this.planes.push(...this.box.planes);
    this.onChange();
  }

  handleObjects() {
    const out = this.items.map((i) => i.handle);
    if (this.box) out.push(...this.box.handles, this.box.turn);
    return out;
  }

  /** The handle under the ray, or null. */
  handleAt(raycaster) {
    const grabs = this.handleObjects().map((h) => h.userData.grab);
    const hit = raycaster.intersectObjects(grabs, false)[0];
    return hit ? hit.object.userData.handle : null;
  }

  beginDrag(handle, ray) {
    if (handle.turn) {
      // turning: the angle of the pointer about the box's centre, on the ring's level
      const plane = new THREE.Plane(Y.clone(), -handle.height());
      const centre = handle.centre();
      const p = ray.intersectPlane(plane, new THREE.Vector3());
      if (!p) return false;
      this.drag = { handle, plane, centre, a0: handle.get(), phi0: Math.atan2(-(p.z - centre.z), p.x - centre.x) };
      return true;
    }
    const origin = handle.origin(), dir = handle.dir().clone();
    const t0 = axisParam(origin, dir, ray.origin, ray.direction);
    if (t0 == null) return false;
    this.drag = { handle, origin, dir, t0, v0: handle.get() };
    return true;
  }

  /**
   * The handle dragged on to where ray points. snap(v, drag): an arrow's side at v (its
   * coordinate along the arrow) may be put somewhere else (the viewer's snapping): a number, or
   * { v, snug: true } onto the model (SNUG); drag has { handle, origin, dir, v0 }: at the drag's
   * start the side's centre was at origin, at v0.
   */
  dragTo(ray, snap = null) {
    const d = this.drag;
    if (!d) return;
    if (d.handle.turn) {
      const p = ray.intersectPlane(d.plane, new THREE.Vector3());
      if (!p) return;
      // anticlockwise seen from above, in whole degrees from where the turn started
      const phi = Math.atan2(-(p.z - d.centre.z), p.x - d.centre.x);
      d.handle.set(d.a0 + Math.round(normaliseAngle(phi - d.phi0) / DEG) * DEG);
      return;
    }
    const t = axisParam(d.origin, d.dir, ray.origin, ray.direction);
    if (t == null) return;
    const v = d.v0 + (t - d.t0), to = snap ? snap(v, d) : v;
    // a snap onto the model: { v, snug: true }
    if (typeof to === 'number') d.handle.set(to);
    else d.handle.set(to.v, !!to.snug);
  }

  /** The section box's sides snapped onto the model (SNUG): ['y:max', ...]. */
  boxSnug() { return this.box ? [...this.box.snug].sort() : []; }

  /** An arrow's side moved by `by` (m) outwards (less than 0: in), as typed. */
  moveSide(handle, by) {
    if (!handle || handle.turn || !Number.isFinite(by)) return;
    handle.set(handle.get() + (handle.side === 'max' ? by : -by));
  }

  endDrag() { this.drag = null; }

  /** Handles keep the same size on screen. */
  scaleHandles(camera, viewHeight) {
    const k = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / Math.max(viewHeight, 1);
    for (const h of this.handleObjects()) {
      const world = h.getWorldPosition(new THREE.Vector3());
      h.scale.setScalar(Math.max(camera.position.distanceTo(world) * k * 13, 1e-3));   // about 26 px long
    }
  }
}
