// Moved to frames.js (where things are); re-exported here until the viewer imports it.
export { worldMatrix, hasSurvey, surveyMatrix, placedBy, turnMatrix, placement, normDeg, alignTwoPoints, sceneFrame } from './frames.js';

/** A key for a new file that no file in `taken` has: m1, m2 ... */
export function newKey(taken) {
  const used = new Set(taken);
  let n = 1;
  while (used.has(`m${n}`)) n++;
  return `m${n}`;
}
