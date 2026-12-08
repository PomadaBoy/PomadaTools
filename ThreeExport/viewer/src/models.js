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
 * Where a file goes: its glTF frame -> the scene's. Both are taken to survey coordinates (or
 * both to their own), the file is moved there by `move` (metres, in those coordinates), and
 * brought back with the scene's map. Matrix4 keeps doubles: survey coordinates are millions
 * of metres, and the two large translations cancel to well under a micrometre.
 * The scene's own file, not moved, is exactly the identity.
 */
export function placement(sceneInfo, info, move) {
  if (info === sceneInfo && isZero(move)) return new Matrix4();
  const survey = placedBy(sceneInfo, info) === 'survey';
  const out = (i) => (survey ? surveyMatrix(i).multiply(worldMatrix(i)) : worldMatrix(i));
  const back = out(sceneInfo).invert();
  const shift = new Matrix4().makeTranslation(...(move ?? [0, 0, 0]));
  return back.multiply(shift).multiply(out(info));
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
