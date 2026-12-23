// Where things are (CONTEXT.md "Where things are"): every coordinate system the viewer uses,
// and the one way to go between them.
//
//   a File's glTF space    Y up, metres, recentred: what its .glb holds
//   its own coordinates    Z up: Revit internal for our exports, IFC world for IFC files
//                          (root extras revitOffsetMetres put the glTF space back there)
//   Survey coordinates     East, North, height (root extras sharedCoordinates map own ones there)
//   Scene coordinates      the space every File is placed in: the first File's glTF space, so a
//                          single model is shown and measured exactly as before. Positions, the
//                          laser and moves are read in the scene File's own or Survey coordinates
//   Drawn / As built       an Element is drawn at its as-built place plus its explode offset
//                          (in Scene coordinates); measurements are taken as built
//
// The maths is pure and testable in Node. Matrix4 keeps doubles: survey coordinates are
// millions of metres, and the large translations cancel to well under a micrometre.
import { Matrix3, Matrix4, Vector3 } from 'three';

// ---------- a File's own and Survey coordinates ----------

/**
 * Own coordinates (metres, Z up) of a point in a File's glTF space. The exporter writes Revit
 * (x, y, z) as glTF (x, z, -y), recentred: own = (x + o.x, -z + o.y, y + o.z).
 */
export function toRevit(p, o = [0, 0, 0]) {
  return [p.x + o[0], -p.z + o[1], p.y + o[2]];
}

/**
 * Survey coordinates of a point in own coordinates, with the map the exporter writes:
 * survey = origin + x·basisX + y·basisY + z·basisZ. null without one.
 */
export function toShared(r, sc) {
  if (!sc?.origin) return null;
  return [0, 1, 2].map((i) => sc.origin[i] + r[0] * sc.basisX[i] + r[1] * sc.basisY[i] + r[2] * sc.basisZ[i]);
}

/** Revit's axes in Scene coordinates: X east, Y north, Z up. */
export const REVIT_AXES = {
  X: new Vector3(1, 0, 0),
  Y: new Vector3(0, 0, -1),
  Z: new Vector3(0, 1, 0),
};

/** A File's glTF space -> its own coordinates (toRevit as a matrix). */
export function worldMatrix(info) {
  const o = info?.revitOffsetMetres ?? [0, 0, 0];
  return new Matrix4().set(
    1, 0, 0, o[0],
    0, 0, -1, o[1],
    0, 1, 0, o[2],
    0, 0, 0, 1);
}

/** Whether a File knows its Survey coordinates. */
export const hasSurvey = (info) => Array.isArray(info?.sharedCoordinates?.origin);

/** Own coordinates -> Survey ones (toShared as a matrix). */
export function surveyMatrix(info) {
  const sc = info.sharedCoordinates;
  const [x, y, z, o] = [sc.basisX, sc.basisY, sc.basisZ, sc.origin];
  return new Matrix4().set(
    x[0], y[0], z[0], o[0],
    x[1], y[1], z[1], o[1],
    x[2], y[2], z[2], o[2],
    0, 0, 0, 1);
}

// ---------- placing a File in the scene ----------

/** How a File is placed: by Survey coordinates when it and the scene both have them, else by its own. */
export const placedBy = (sceneInfo, info) => (hasSurvey(sceneInfo) && hasSurvey(info) ? 'survey' : 'own');

const isZero = (v) => !v || (v[0] === 0 && v[1] === 0 && v[2] === 0);

/**
 * A File's manual rotation: `deg` anticlockwise seen from above, about the vertical line
 * through `pivot` ([x, y], in the coordinates of its move). x' = R (x - pivot) + pivot.
 */
export function turnMatrix(deg, pivot) {
  if (!deg) return new Matrix4();
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const [px, py] = pivot ?? [0, 0];
  return new Matrix4().set(
    c, -s, 0, px - (c * px - s * py),
    s, c, 0, py - (s * px + c * py),
    0, 0, 1, 0,
    0, 0, 0, 1);
}

/**
 * Where a File goes: its glTF space -> Scene coordinates. Both are taken to Survey coordinates
 * (or both to their own), the File is rotated there by `turn` ({ deg, pivot }, see turnMatrix)
 * and moved by `move` (metres, in those coordinates), and brought back with the scene's map.
 * The scene's own File, not moved, is exactly the identity.
 */
export function placement(sceneInfo, info, move, turn = null) {
  const deg = turn?.deg || 0;
  if (info === sceneInfo && isZero(move) && !deg) return new Matrix4();
  const survey = placedBy(sceneInfo, info) === 'survey';
  const out = (i) => (survey ? surveyMatrix(i).multiply(worldMatrix(i)) : worldMatrix(i));
  const back = out(sceneInfo).invert();
  const shift = new Matrix4().makeTranslation(...(move ?? [0, 0, 0]));
  return back.multiply(shift).multiply(turnMatrix(deg, turn?.pivot)).multiply(out(info));
}

/** An angle in degrees as -180 < a <= 180, rounded to 1e-9° (no 359.99999999 from sums). */
export function normDeg(a) {
  let d = ((Number(a) || 0) % 360 + 360) % 360;
  if (d > 180) d -= 360;
  return Math.round(d * 1e9) / 1e9 || 0;
}

/**
 * Two points on a File onto the same two points on another (all [x, y, z] in the coordinates
 * of its move, where they are now): the File's new { move, deg } (its pivot stays) so that
 * a1 lands on b1 exactly and the plan direction a1 -> a2 runs along b1 -> b2. The rotation is
 * about the vertical only; `miss` is how far a2 ends up from b2 (the points' check).
 * Null when either pair is too close in plan to give a direction.
 */
export function alignTwoPoints({ move, deg, pivot }, a1, a2, b1, b2) {
  const la = Math.hypot(a2[0] - a1[0], a2[1] - a1[1]), lb = Math.hypot(b2[0] - b1[0], b2[1] - b1[1]);
  if (la < 0.01 || lb < 0.01) return null;
  const d = Math.atan2(b2[1] - b1[1], b2[0] - b1[0]) - Math.atan2(a2[1] - a1[1], a2[0] - a1[0]);
  const c = Math.cos(d), s = Math.sin(d);
  // every point x of the File goes to Rd (x - a1) + b1; with x = R (p - pivot) + pivot + move:
  // R' = Rd R, move' = Rd (pivot + move - a1) + b1 - pivot (height: just b1 - a1)
  const qx = pivot[0] + move[0] - a1[0], qy = pivot[1] + move[1] - a1[1];
  const next = {
    deg: normDeg(deg + (d * 180) / Math.PI),
    move: [c * qx - s * qy + b1[0] - pivot[0], s * qx + c * qy + b1[1] - pivot[1], move[2] + b1[2] - a1[2]],
  };
  const ex = a2[0] - a1[0], ey = a2[1] - a1[1];
  const end = [c * ex - s * ey + b1[0], s * ex + c * ey + b1[1], a2[2] - a1[2] + b1[2]];
  next.miss = Math.hypot(end[0] - b2[0], end[1] - b2[1], end[2] - b2[2]);
  return next;
}

/** The frame a scene keeps when its Files change: the parts of the first File's extras that place things. */
export function sceneFrame(info) {
  const out = {};
  for (const k of ['document', 'view', 'exportedAt', 'source', 'revitOffsetMetres', 'sharedCoordinates']) {
    if (info?.[k] !== undefined) out[k] = info[k];
  }
  return out;
}

const placing = (info) => JSON.stringify([info?.revitOffsetMetres ?? [0, 0, 0], ...['origin', 'basisX', 'basisY', 'basisZ'].map((k) => info?.sharedCoordinates?.[k] ?? null)]);
/** Whether two frames (a File's root extras, a saved page's scene) put things at the same place. */
export const sameFrame = (a, b) => placing(a) === placing(b);

/**
 * The Files of a saved page brought into a scene with another frame: where each goes so that they
 * lie to each other as they did in their page, moved by hand or not. The page goes by its Survey
 * coordinates when it and the scene have them, else by its own; a page without them, in a scene
 * that has them, by the first of its Files that knows its own (one not moved, if there is one).
 * sceneInfo, pageInfo: the two frames; recs: { info, move, rotate, pivot } as the page had them;
 * middleOf(rec): the File's middle in its glTF space, which it turns about. Returns [[rec,
 * { move, rotate, pivot }]] for those that go elsewhere than by those numbers.
 */
export function keptTogether(sceneInfo, pageInfo, recs, middleOf) {
  const inPage = (r) => placement(pageInfo, r.info, r.move, { deg: r.rotate, pivot: r.pivot });
  const known = recs.filter((r) => hasSurvey(r.info));
  const guide = hasSurvey(sceneInfo) && !hasSurvey(pageInfo) ? known.find((r) => isZero(r.move) && !r.rotate) ?? known[0] : null;
  const page = guide ? placement(sceneInfo, guide.info).multiply(inPage(guide).invert()) : placement(sceneInfo, pageInfo);
  const out = [];
  for (const r of recs) {
    // the File's own numbers for that place: from its coordinates (Survey or own, as it is placed) to where it goes in them
    const survey = placedBy(sceneInfo, r.info) === 'survey', to = (i) => (survey ? surveyMatrix(i).multiply(worldMatrix(i)) : worldMatrix(i));
    const from = to(r.info), goal = to(sceneInfo).multiply(page).multiply(inPage(r));
    const a = middleOf(r).clone().applyMatrix4(from), b = middleOf(r).clone().applyMatrix4(goal);
    const turned = goal.multiply(from.invert()).elements, deg = normDeg((Math.atan2(turned[1], turned[0]) * 180) / Math.PI);
    const rotate = Math.abs(deg) < 1e-7 ? 0 : deg, move = b.sub(a).toArray().map((v) => (Math.abs(v) < 1e-6 ? 0 : v));
    if (rotate || r.rotate || move.some((v, k) => v !== (r.move?.[k] ?? 0))) out.push([r, { move, rotate, pivot: rotate ? [a.x, a.y] : null }]);
  }
  return out;
}

// ---------- Drawn and As built ----------

/** Where a point as built on Element e (none: a free point) is drawn now: plus its explode offset. */
export const drawnPoint = (e, p) => (e ? p.clone().add(e.offset) : p.clone());
/** Where a point drawn on Element e is as built. */
export const builtPoint = (e, p) => (e ? p.clone().sub(e.offset) : p.clone());
/** Where an Element's box (box0, as built) is drawn now. */
export const drawnBox = (e) => e.box0.clone().translate(e.offset);

// ---------- the scene: what the viewer asks ----------

const IDENTITY3 = new Matrix3();
const _v = new Vector3();

/**
 * The scene's frame and everything placed in it. Files are records { info, move, rotate,
 * pivot, root } (the viewer's); Elements are records { obj, orig, offset, model } whose node
 * `obj` is what clicks hit, `orig` its position as built in its File's glTF space, and
 * `offset` its explode offset in Scene coordinates.
 */
export class Frames {
  constructor(info = {}) {
    this.info = info;     // the scene's frame: the first File's root extras, or a saved page's
    this._asBuilt = false;
  }

  /** Whether the scene has Survey coordinates. */
  get survey() { return hasSurvey(this.info); }

  /**
   * Places a File: its root's matrix (manual move and rotation included), how it is placed
   * ('survey' or 'own'), and the 3×3 inverse that takes Scene directions into its glTF space
   * (null when it is not turned).
   */
  place(rec) {
    const m = placement(this.info, rec.info, rec.move, { deg: rec.rotate, pivot: rec.pivot });
    rec.root.matrixAutoUpdate = false;
    rec.root.matrix.copy(m);
    rec.placedBy = placedBy(this.info, rec.info);
    const lin = new Matrix3().setFromMatrix4(m);
    rec.inverse = lin.equals(IDENTITY3) ? null : lin.invert();
  }

  /** A point in Scene coordinates in the scene File's own coordinates (Revit internal, IFC world). */
  own(p) { return toRevit(p, this.info.revitOffsetMetres ?? [0, 0, 0]); }

  /** Survey coordinates of a point in the scene File's own coordinates, or null without them. */
  surveyOf(own) { return toShared(own, this.info.sharedCoordinates); }

  /** The coordinates a File's move and rotation are in, of a point in Scene coordinates. */
  moveCoords(p, rec) {
    const r = this.own(p);
    return rec.placedBy === 'survey' ? this.surveyOf(r) : r;
  }

  /**
   * A point and a direction (Vector3s) in Scene coordinates, in a File's own: what stays the same
   * when the File is moved, and in a newer Version of it. { p, n } as [x, y, z].
   */
  toOwn(rec, p, n) {
    const back = rec.root.matrix.clone().invert();
    const d = n.clone().transformDirection(back);
    return { p: toRevit(p.clone().applyMatrix4(back), rec.info.revitOffsetMetres ?? [0, 0, 0]), n: [d.x, -d.z, d.y] };
  }
  /** Back: { p, n } ([x, y, z]) in a File's own coordinates, as Vector3s in Scene ones. */
  fromOwn(rec, p, n) {
    const o = rec.info.revitOffsetMetres ?? [0, 0, 0];
    return {
      p: new Vector3(p[0] - o[0], p[2] - o[2], -(p[1] - o[1])).applyMatrix4(rec.root.matrix),
      n: new Vector3(n[0], n[2], -n[1]).transformDirection(rec.root.matrix),
    };
  }

  // ---------- Drawn and As built ----------

  /** Where a point as built on Element e (none: a free point) is drawn now. */
  drawn(e, p) { return drawnPoint(e, p); }

  /** Where a point drawn on Element e is as built. */
  built(e, p) { return builtPoint(e, p); }

  /** Where an Element's box is drawn now. */
  drawnBox(e) { return drawnBox(e); }

  /** Puts an Element's node at explode offset `offset` (Scene coordinates; a turned File takes it in its own). */
  setNode(e, offset) {
    const inv = e.model.inverse;
    e.obj.position.copy(e.orig).add(inv ? _v.copy(offset).applyMatrix3(inv) : offset);
    e.obj.updateMatrixWorld(true);
  }

  /**
   * Runs fn with the nodes of `elements` as built (no explode offsets), so what rays hit is
   * where things really are; then puts them back where they are drawn. Returns fn's result.
   */
  asBuilt(elements, fn) {
    const moved = elements.filter((e) => e.offset.lengthSq() > 0);
    if (!moved.length) return fn();
    const zero = new Vector3();
    for (const e of moved) this.setNode(e, zero);
    this._asBuilt = true;
    try {
      return fn();
    } finally {
      this._asBuilt = false;
      for (const e of moved) this.setNode(e, e.offset);
    }
  }

  /** True while asBuilt runs: a ray's hit points are as built, not drawn. */
  get raysAsBuilt() { return this._asBuilt; }
}
