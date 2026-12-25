// Which few Elements of a Drawing lie far away from all the others: a point left at 0,0, a survey
// mark three kilometres off, a block with one point a thousand kilometres down. Drawings often have
// some, and a view that takes them in shows the rest as a dot, so the view, the grid and the like go
// by the others. Pure: testable in Node.

/** At most this share of the Elements are strays one way, and of the rest the other (see strays): more of them are a part of the drawing. */
const SHARE = 0.1;
/** How many times farther out than all the others a stray is. */
const FARTHER = 3;
/** Metres: what stands among the others and is no taller is a mast or a shaft. */
const MAST = 200;
/** Metres: nothing on a site is as tall, round the middle of the drawing neither. */
const TALL = 1000;
/** Metres: no site is as high up, for a border drawn at 0 round it. */
const DEEP = 5000;

const AXES = ['x', 'y', 'z'];

/**
 * The indexes of the strays among boxes ([{ min, max }], with x, y, z; Y is up): those more than
 * three times as far from the middle one as any of the rest, all of them within the last tenth by
 * distance (the last one of fewer than ten). What reaches round the middle in plan (a site's border,
 * a long axis through it) is none, however large, and a mast or a shaft is only as far as it is in
 * plan. Then those that reach more than three times as far up or down as any of the
 * rest goes any way: round the middle too, but only where nothing on a site would, and not where it
 * is about as large in plan (the ground of a region).
 */
export function strays(boxes) {
  const out = new Set(), n = boxes.length;
  if (n < 2) return out;
  const tall = (b) => b.max.y - b.min.y > TALL, low = boxes.filter((b) => !tall(b));
  const mid = (list, k) => list.map((b) => (b.min[k] + b.max[k]) / 2).sort((p, q) => p - q)[list.length >> 1];
  const middle = { x: mid(boxes, 'x'), y: mid(low.length ? low : boxes, 'y'), z: mid(boxes, 'z') };
  /** How far its farther side is along those axes; 0 for one with nothing in it. */
  const reach = (b, axes) => (b.max.x < b.min.x ? 0 : 1) && Math.hypot(...axes.map((k) => Math.max(Math.abs(b.min[k] - middle[k]), Math.abs(b.max[k] - middle[k]))));
  const deep = (b) => tall(b) || reach(b, ['y']) > DEEP;
  /** Whether it stands among the others, not all of it above or below them, and is no taller than a mast. */
  const mast = (b) => { const high = b.max.y - b.min.y; return high <= MAST && Math.max(b.min.y - middle.y, middle.y - b.max.y) <= high; };
  const round = (b) => ['x', 'z'].every((k) => b.min[k] <= middle[k] && b.max[k] >= middle[k]);

  /** Takes out the few of the rest whose far(b) is more than three times goes(b) of every nearer one. */
  const take = (far, goes) => {
    const rest = boxes.map((b, i) => ({ i, d: far(b), goes: goes(b) })).filter((o) => !out.has(o.i)).sort((p, q) => p.d - q.d);
    const last = Math.min(rest.length - 1, Math.ceil(rest.length * (1 - SHARE)));
    let most = 0;
    for (let k = 0; k < rest.length; k++) {
      if (k >= last && most > 0 && rest[k].d > FARTHER * most) {
        for (const o of rest.slice(k)) out.add(o.i);
        return;
      }
      most = Math.max(most, rest[k].goes);
    }
  };
  if (n >= 4) take((b) => (round(b) ? 0 : reach(b, mast(b) ? ['x', 'z'] : AXES)), (b) => (round(b) ? 0 : reach(b, AXES)));
  const wide = (b) => Math.hypot(b.max.x - b.min.x, b.max.z - b.min.z);
  const sheer = (b) => (deep(b) && (n >= 4 || (tall(b) && reach(b, ['y']) > DEEP)) && reach(b, ['y']) > FARTHER * wide(b) ? reach(b, ['y']) : 0);   // (of two or three only what is sure)
  take(sheer, (b) => Math.max(reach(b, AXES), 0.001));   // (the others may all be at one point)
  return out;
}
