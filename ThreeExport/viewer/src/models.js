// Several files in one scene. Each file's .glb has its own frame: Y up, metres, recentred
// (root extras revitOffsetMetres put it back, sharedCoordinates take it on to survey
// coordinates). The scene uses one frame for all, the first file's, so a single model is
// shown and measured exactly as before; every other file is placed in it by its survey
// coordinates when both have them (else by their own), plus a manual move.
// Pure: testable in Node.
import { Matrix4 } from 'three';

/** A file's glTF frame -> its own Z-up coordinates (Revit internal, IFC world), metres. */
export function worldMatrix(info) {
  const o = info?.revitOffsetMetres ?? [0, 0, 0];
  // the exporter writes Revit (x, y, z) as glTF (x, z, -y), recentred (geom.js toRevit)
  return new Matrix4().set(
    1, 0, 0, o[0],
    0, 0, -1, o[1],
    0, 1, 0, o[2],
    0, 0, 0, 1);
}

/** Whether a file knows its survey coordinates (East, North, height). */
export const hasSurvey = (info) => Array.isArray(info?.sharedCoordinates?.origin);

/** Z-up coordinates -> survey ones: origin + x·basisX + y·basisY + z·basisZ (geom.js toShared). */
export function surveyMatrix(info) {
  const sc = info.sharedCoordinates;
  const [x, y, z, o] = [sc.basisX, sc.basisY, sc.basisZ, sc.origin];
  return new Matrix4().set(
    x[0], y[0], z[0], o[0],
    x[1], y[1], z[1], o[1],
    x[2], y[2], z[2], o[2],
    0, 0, 0, 1);
}

/** How a file is placed: by survey coordinates when it and the scene both have them, else by its own. */
export const placedBy = (sceneInfo, info) => (hasSurvey(sceneInfo) && hasSurvey(info) ? 'survey' : 'own');

const isZero = (v) => !v || (v[0] === 0 && v[1] === 0 && v[2] === 0);

/**
 * A file's manual rotation: `deg` anticlockwise seen from above, about the vertical line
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
 * Where a file goes: its glTF frame -> the scene's. Both are taken to survey coordinates (or
 * both to their own), the file is rotated there by `turn` ({ deg, pivot }, see turnMatrix)
 * and moved by `move` (metres, in those coordinates), and brought back with the scene's map.
 * Matrix4 keeps doubles: survey coordinates are millions of metres, and the large
 * translations cancel to well under a micrometre.
 * The scene's own file, not moved, is exactly the identity.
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
 * Two points on a file onto the same two points on another (all [x, y, z] in the coordinates
 * of its move, where they are now): the file's new { move, deg } (its pivot stays) so that
 * a1 lands on b1 exactly and the plan direction a1 -> a2 runs along b1 -> b2. The rotation is
 * about the vertical only; `miss` is how far a2 ends up from b2 (the points' check).
 * Null when either pair is too close in plan to give a direction.
 */
export function alignTwoPoints({ move, deg, pivot }, a1, a2, b1, b2) {
  const la = Math.hypot(a2[0] - a1[0], a2[1] - a1[1]), lb = Math.hypot(b2[0] - b1[0], b2[1] - b1[1]);
  if (la < 0.01 || lb < 0.01) return null;
  const d = Math.atan2(b2[1] - b1[1], b2[0] - b1[0]) - Math.atan2(a2[1] - a1[1], a2[0] - a1[0]);
  const c = Math.cos(d), s = Math.sin(d);
  // every point x of the file goes to Rd (x - a1) + b1; with x = R (p - pivot) + pivot + move:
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

/** The frame a scene keeps when its files change: the parts of the first file's extras that place things. */
export function sceneFrame(info) {
  const out = {};
  for (const k of ['document', 'view', 'exportedAt', 'source', 'revitOffsetMetres', 'sharedCoordinates']) {
    if (info?.[k] !== undefined) out[k] = info[k];
  }
  return out;
}

/** A key for a new file that no file in `taken` has: m1, m2 ... */
export function newKey(taken) {
  const used = new Set(taken);
  let n = 1;
  while (used.has(`m${n}`)) n++;
  return `m${n}`;
}
