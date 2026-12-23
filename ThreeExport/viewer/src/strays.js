// Which few Elements of a Drawing lie far away from all the others: a point left at 0,0, a survey
// mark three kilometres off. Drawings often have some, and a view that takes them in shows the
// rest as a dot, so the view, the grid and the like go by the others. Pure: testable in Node.

/** At most this share of the Elements are strays: more of them are a part of the drawing. */
const SHARE = 0.1;
/** How many times farther out than all the others a stray is. */
const FARTHER = 3;

const AXES = ['x', 'y', 'z'];

/**
 * The indexes of the strays among boxes ([{ min, max }], with x, y, z): those more than three
 * times as far from the middle one as any of the rest, all of them within the last tenth by
 * distance (the last one of fewer than ten). What reaches round the middle (a site's border, a
 * long axis through it) is none, however large.
 */
export function strays(boxes) {
  const out = new Set();
  const n = boxes.length;
  if (n < 4) return out;
  const middle = {};
  for (const k of AXES) middle[k] = boxes.map((b) => (b.min[k] + b.max[k]) / 2).sort((p, q) => p - q)[n >> 1];
  // how far its farthest corner is; 0 for one round the middle in plan (Y is up)
  const reach = (b) => (['x', 'z'].every((k) => b.min[k] <= middle[k] && b.max[k] >= middle[k]) ? 0
    : Math.hypot(...AXES.map((k) => Math.max(Math.abs(b.min[k] - middle[k]), Math.abs(b.max[k] - middle[k])))));
  const far = boxes.map((b, i) => ({ i, d: reach(b) })).sort((p, q) => p.d - q.d);
  for (let k = Math.min(n - 1, Math.ceil(n * (1 - SHARE))); k < n; k++) {
    if (far[k - 1].d > 0 && far[k].d > FARTHER * far[k - 1].d) {
      for (const f of far.slice(k)) out.add(f.i);
      break;
    }
  }
  return out;
}
