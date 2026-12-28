// Zones (CONTEXT.md): pieces of space that divide Elements into Parts, like Revit's Parts. They
// are kept in Scene coordinates (Y up, metres), as the cuts are, in one list: where they
// overlap, the one higher in the list wins. Five kinds:
//   box       { min, max, angle }: a box in its own frame, turned by angle (radians,
//             anticlockwise seen from above) about the vertical through the viewer's origin,
//             as the Box cut turns (cuts.js): world = R(angle) * local
//   heights   { from, to }: everything between two heights
//   segment   { origin: [x, z], dir: [x, z] (level, unit), from, to }: between two planes square
//             to a line, at distances along it from origin; null: open on that side
//   sketch    { plane: { origin, u, v }, outline, holes, area, sketch, lines?, on? }: a piece
//             that lines drawn on a face made, or a shape drawn (sketch.js), cut straight
//             through, square to the plane; sketch: the name of the drawing it came from
//             ("Sketch 1"); lines: that drawing's lines ([{ points: [[x, y], ...], closed, along? }] on
//             the plane) and on: the Element drawn on (null: drawn in the open, on no face),
//             kept for Edit Sketch (none in files saved before); joined: true when its slivers
//             were joined to the pieces beside them (sketch.js joinSlivers), for Edit Sketch too
//   stations  { axis, from, to, path: [[x, z, heading], ...], width: [left, right] }: between two
//             stations of an alignment axis (its name), cut square to it in plan (stations.js);
//             path: its own stretch of the axis, from where it starts to where it ends; from,
//             to: the stations, null at an open end
// Each Zone also has { id, name, only }: only null divides every Element it crosses, or a list
// of Element keys (its own Elements). The cut itself is split.js; this is the list, which
// Zones each Element needs, and what a Part carries. Pure: testable in Node.
import { SHAVE } from './split.js';
import { fileOfKey } from './keys.js';
import { prismCells, prismWalls, faceEdges, arcStretches, cleanAlong, pieceArea, pieceOverlap } from './sketch.js';
import { bandOutline } from './stations.js';
import { numberOf } from './colour.js';
import { toSI, keptNumber, unitName, sumPlaces, isFraction } from './units.js';
import { fold, plural } from './text.js';
import { AREA_FIELD, SURFACE_FIELD, MASS_FIELD, areaOf, massOf } from './amounts.js';

export const SHOW_MODES = ['parts', 'original', 'both'];
export const SHOW_LABELS = { parts: 'Show Parts', original: 'Show Original', both: 'Show Both' };
const KINDS = ['box', 'heights', 'segment', 'sketch', 'stations'];
const PLAN = { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1] };   // (x, z) in plan: a band is a prism square to it
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const point3 = (p) => Array.isArray(p) && p.length === 3 && p.every(finite);
const point2 = (p) => Array.isArray(p) && p.length === 2 && p.every(finite);
const ring = (r) => Array.isArray(r) && r.length >= 3 && r.every(point2);

// ---------- the kinds as planes ----------
/** A Zone's cells: lists of planes { n, d } in Scene coordinates, inside where n·p <= d for all. */
export function zoneCells(z) {
  if (z.kind === 'box') {
    const c = Math.cos(z.angle ?? 0), s = Math.sin(z.angle ?? 0);
    const R = ([x, y, w]) => [x * c + w * s, y, -x * s + w * c];   // about +Y, as three.js turns
    const { min, max } = z;
    return [[
      { n: R([1, 0, 0]), d: max[0] }, { n: R([-1, 0, 0]), d: -min[0] },
      { n: [0, 1, 0], d: max[1] }, { n: [0, -1, 0], d: -min[1] },
      { n: R([0, 0, 1]), d: max[2] }, { n: R([0, 0, -1]), d: -min[2] },
    ]];
  }
  if (z.kind === 'heights') return [[{ n: [0, 1, 0], d: z.to }, { n: [0, -1, 0], d: -z.from }]];
  if (z.kind === 'segment') {
    const [ox, oz] = z.origin, [ux, uz] = z.dir;
    const at = ux * ox + uz * oz;
    const cell = [];
    if (z.to != null) cell.push({ n: [ux, 0, uz], d: at + z.to });
    if (z.from != null) cell.push({ n: [-ux, 0, -uz], d: -(at + z.from) });
    return [cell];
  }
  if (z.kind === 'sketch') return prismCells(z.plane, z.outline, z.holes);
  if (z.kind === 'stations') return prismCells(PLAN, bandOutline(z));
  return [];
}

const arcs = new WeakMap();
/** The stretches of a drawing's lines along an arc or a spline (sketch.js arcStretches), kept: all its Zones have the same lines. */
const arcsOf = (lines) => { if (!arcs.has(lines)) arcs.set(lines, arcStretches(lines)); return arcs.get(lines); };

/**
 * A Zone's walls (split.js cutByWalls), Scene coordinates: a sketch's piece's edges, a band's
 * sides and ends; null for the other kinds. A sketch's piece kept with its drawing's lines marks
 * the walls on the face's own edges (sketch.js faceEdges): they do not cut.
 */
export function zoneWalls(z) {
  if (z.kind === 'sketch') return Array.isArray(z.lines) ? prismWalls(z.plane, z.outline, z.holes, faceEdges(z.outline, z.lines), arcsOf(z.lines)) : prismWalls(z.plane, z.outline, z.holes);
  return z.kind === 'stations' ? prismWalls(PLAN, bandOutline(z)) : null;
}

/**
 * Segments along the level line from point a to point b (Scene coordinates): cut every `every`
 * metres from a while short of b, or at the distances `at` from a. The first and the last are
 * open, so nothing past the ends is left out.
 */
export function splitAlong(a, b, { every = null, at = null } = {}) {
  const dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz);
  if (!(length > 1e-6)) throw new Error('Pick two points apart in plan');
  const dir = [dx / length, dz / length];
  let cuts;
  if (at) cuts = [...new Set(at.filter((x) => finite(x) && x > 0))].sort((p, q) => p - q);
  else {
    if (!(every > 0)) throw new Error('Cut every how far?');
    cuts = [];
    for (let k = 1; k * every < length - 1e-9 && cuts.length < 1000; k++) cuts.push(k * every);
  }
  const ends = [null, ...cuts, null];
  return ends.slice(0, -1).map((from, i) => ({ kind: 'segment', origin: [a[0], a[2]], dir, from, to: ends[i + 1] }));
}

// ---------- which Zones an Element needs ----------
/** Where a box ({ min, max }, Scene coordinates as built) is against cells: 'out', 'in' or 'cross'. */
export function boxAgainst(cells, { min, max }) {
  let crossing = false;
  for (const cell of cells) {
    let state = 'in';
    for (const { n, d } of cell) {
      // the box's corners nearest and furthest along n
      const lo = (n[0] >= 0 ? min[0] : max[0]) * n[0] + (n[1] >= 0 ? min[1] : max[1]) * n[1] + (n[2] >= 0 ? min[2] : max[2]) * n[2] - d;
      const hi = (n[0] >= 0 ? max[0] : min[0]) * n[0] + (n[1] >= 0 ? max[1] : min[1]) * n[1] + (n[2] >= 0 ? max[2] : min[2]) * n[2] - d;
      if (lo >= -SHAVE) { state = 'out'; break; }   // less than SHAVE into it, or past it: as divide cuts
      if (hi > SHAVE) state = 'cross';
    }
    if (state === 'in') return 'in';
    if (state === 'cross') crossing = true;
  }
  return crossing ? 'cross' : 'out';
}

/**
 * Whether a solid (split.js solidOf: p, t) at c (Scene coordinates as built: a point of it is at
 * c + its coordinates) reaches into a Zone's cells: one of its triangles has a part inside one,
 * more than SHAVE (1 mm) in. For a Zone that runs on without end (a sketch's prism, a band, a
 * segment), which a solid it crosses cannot hold whole; box, its box as built, says out or in at
 * once. A solid touching the Zone from outside does not reach in.
 */
export function solidMeets(cells, s, c = [0, 0, 0], box = null) {
  if (box) {
    const where = boxAgainst(cells, box);
    if (where !== 'cross') return where === 'in';
  }
  const { p, t } = s;
  let poly = [], next = [];
  for (const cell of cells) {
    for (let f = 0; f < t.length / 3; f++) {
      poly.length = 0;
      for (let j = 0; j < 3; j++) { const i = t[3 * f + j]; poly.push([c[0] + p[3 * i], c[1] + p[3 * i + 1], c[2] + p[3 * i + 2]]); }
      // the triangle clipped to the cell, SHAVE inside each of its planes
      for (const { n, d } of cell) {
        next = [];
        for (let k = 0; k < poly.length; k++) {
          const a = poly[k], b = poly[(k + 1) % poly.length];
          const da = n[0] * a[0] + n[1] * a[1] + n[2] * a[2] - d + SHAVE, db = n[0] * b[0] + n[1] * b[1] + n[2] * b[2] - d + SHAVE;
          if (da <= 0) next.push(a);
          if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
            const k2 = da / (da - db);
            next.push([a[0] + k2 * (b[0] - a[0]), a[1] + k2 * (b[1] - a[1]), a[2] + k2 * (b[2] - a[2])]);
          }
        }
        poly = next;
        if (poly.length < 3) break;
      }
      if (poly.length < 3) continue;
      // something of it left, not a sliver: its area
      let x = 0, y = 0, z = 0;
      for (let k = 1; k + 1 < poly.length; k++) {
        const u = [poly[k][0] - poly[0][0], poly[k][1] - poly[0][1], poly[k][2] - poly[0][2]];
        const v = [poly[k + 1][0] - poly[0][0], poly[k + 1][1] - poly[0][1], poly[k + 1][2] - poly[0][2]];
        x += u[1] * v[2] - u[2] * v[1]; y += u[2] * v[0] - u[0] * v[2]; z += u[0] * v[1] - u[1] * v[0];
      }
      if (Math.hypot(x, y, z) / 2 > 1e-9) return true;
    }
  }
  return false;
}

/**
 * The Zones an Element needs, from its box: { whole: id } when it lies wholly in one Zone
 * (null: in none), or { zones: [id, ...] } to cut it by, in order. zones: [{ id, cells, only
 * (a Set of keys, or null) }], in the list's order.
 */
export function zonesFor(zones, box, key) {
  const cutBy = [];
  for (const z of zones) {
    if (z.only && !z.only.has(key)) continue;
    const where = boxAgainst(z.cells, box);
    if (where === 'out') continue;
    if (where === 'in') {
      if (!cutBy.length) return { whole: z.id };
      cutBy.push(z.id);   // what the Zones before it leave is all in this one
      break;
    }
    cutBy.push(z.id);
  }
  return cutBy.length ? { zones: cutBy } : { whole: null };
}

// ---------- the list ----------
/** A Zone as a page saved it, checked; null when it cannot be one. */
function cleanZone(z) {
  if (!z || !KINDS.includes(z.kind)) return null;
  const out = { id: typeof z.id === 'string' && /^z\d+$/.test(z.id) ? z.id : null, name: String(z.name ?? '').trim(), kind: z.kind };
  if (z.kind === 'box') {
    if (!point3(z.min) || !point3(z.max)) return null;
    Object.assign(out, { min: [...z.min], max: [...z.max], angle: finite(z.angle) ? z.angle : 0 });
  } else if (z.kind === 'heights') {
    if (!finite(z.from) || !finite(z.to)) return null;
    Object.assign(out, { from: Math.min(z.from, z.to), to: Math.max(z.from, z.to) });
  } else if (z.kind === 'segment') {
    const ok = Array.isArray(z.origin) && z.origin.length === 2 && z.origin.every(finite) && Array.isArray(z.dir) && z.dir.length === 2 && z.dir.every(finite);
    const l = ok ? Math.hypot(...z.dir) : 0;
    if (!(l > 0) || (z.from != null && !finite(z.from)) || (z.to != null && !finite(z.to))) return null;
    Object.assign(out, { origin: [...z.origin], dir: [z.dir[0] / l, z.dir[1] / l], from: z.from ?? null, to: z.to ?? null });
  } else if (z.kind === 'stations') {
    const path = Array.isArray(z.path) && z.path.every((q) => Array.isArray(q) && q.length === 3 && q.every(finite)) ? z.path : [];
    const width = Array.isArray(z.width) && z.width.length === 2 && z.width.every((w) => finite(w) && w > 0) ? z.width : null;
    if (path.length < 2 || !width || (z.from != null && !finite(z.from)) || (z.to != null && !finite(z.to))) return null;
    Object.assign(out, {
      axis: String(z.axis ?? '').trim() || 'Alignment', from: z.from ?? null, to: z.to ?? null,
      path: path.map((q) => [q[0], q[1], q[2]]), width: [width[0], width[1]],
    });
  } else {
    const pl = z.plane;
    if (!pl || !point3(pl.origin) || !point3(pl.u) || !point3(pl.v) || !ring(z.outline)) return null;
    const { u, v } = pl;
    const square = Math.abs(Math.hypot(...u) - 1) < 1e-6 && Math.abs(Math.hypot(...v) - 1) < 1e-6 && Math.abs(u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) < 1e-6;
    if (!square) return null;
    const outline = z.outline.map((q) => [q[0], q[1]]);
    const holes = (Array.isArray(z.holes) ? z.holes.filter(ring) : []).map((r) => r.map((q) => [q[0], q[1]]));
    Object.assign(out, {
      plane: { origin: [...pl.origin], u: [...u], v: [...v] }, outline, holes,
      area: finite(z.area) && z.area > 0 ? z.area : pieceArea(outline, holes),
      sketch: String(z.sketch ?? '').trim() || 'Sketch',
    });
    // the drawing's lines and the Element drawn on (null: none, drawn in the open), for Edit Sketch
    const lines = Array.isArray(z.lines)
      ? z.lines.filter((l) => Array.isArray(l?.points) && l.points.length >= 2 && l.points.every(point2))
        .map((l) => ({ points: l.points.map((q) => [q[0], q[1]]), closed: !!l.closed && l.points.length >= 3, ...cleanAlong(l.along, l.points.length) }))
      : [];
    if (lines.length) Object.assign(out, { lines, on: typeof z.on === 'string' && z.on ? z.on : null }, z.joined === true ? { joined: true } : {});
  }
  out.only = Array.isArray(z.only) ? z.only.filter((k) => typeof k === 'string') : null;
  return out;
}

const idNumber = (id) => Number(String(id).slice(1)) || 0;

/** Whether two boxes ({ min, max, angle }) are one, to a nanometre: one turned there and back is. */
export const sameBox = (a, b) => [0, 1, 2].every((k) => Math.abs(a.min[k] - b.min[k]) < 1e-9 && Math.abs(a.max[k] - b.max[k]) < 1e-9) &&
  Math.abs((a.angle ?? 0) - (b.angle ?? 0)) < 1e-9;

/** The Zones of the scene, in order, and the Parts visibility switch. Every change is one step for Undo. */
export class Zones {
  constructor(saved = null) {
    this.list = [];
    this.show = 'parts';
    this._next = 1;
    if (!saved) return;
    if (SHOW_MODES.includes(saved.show)) this.show = saved.show;
    const zones = (Array.isArray(saved.zones) ? saved.zones : []).map(cleanZone).filter(Boolean);
    this._next = Math.max(0, ...zones.map((z) => (z.id ? idNumber(z.id) : 0))) + 1;
    for (const z of zones) {
      if (!z.id || this.get(z.id)) z.id = `z${this._next++}`;
      if (!z.name || this.list.some((x) => fold(x.name) === fold(z.name))) z.name = this.nextName();
      this.list.push(z);
    }
  }

  get(id) { return this.list.find((z) => z.id === id) ?? null; }

  /** The name a new Zone gets: Zone and the number its id gets, or more when that is taken. */
  nextName() {
    let n = this._next;
    while (this.list.some((z) => fold(z.name) === fold(`Zone ${n}`))) n++;
    return `Zone ${n}`;
  }

  /** name, or name (2), (3)… when another Zone is called that. */
  freeName(name) {
    let out = name;
    for (let k = 2; this.list.some((z) => fold(z.name) === fold(out)); k++) out = `${name} (${k})`;
    return out;
  }

  /** The name a new sketch gets: Sketch and one more than the highest in the list. */
  nextSketch() {
    const n = Math.max(0, ...this.list.map((z) => Number(/^Sketch (\d+)$/.exec(z.sketch ?? '')?.[1] ?? 0)));
    return `Sketch ${n + 1}`;
  }

  /** Adds Zones (kind and shape, and a name to take when it is free; the id is given) at the end of the list. */
  add(specs) {
    const added = [];
    for (const spec of specs) {
      const z = cleanZone({ ...spec, id: null, name: '' });
      if (!z) continue;
      const wanted = String(spec.name ?? '').trim().slice(0, 60);
      z.name = wanted ? this.freeName(wanted) : this.nextName();
      z.id = `z${this._next++}`;
      this.list.push(z);
      added.push(z);
    }
    if (!added.length) return { step: null, added };
    let text = added.length === 1 ? `Added ${added[0].name}` : `Added ${added[0].name.replace(/^Zone /, 'Zones ')} to ${added.at(-1).name.replace(/^Zone /, '')}`;
    const axes = [...new Set(added.map((z) => z.axis))];
    if (axes.length === 1 && axes[0]) text = `Added ${plural(added.length, 'zone')} along ${axes[0]}`;
    const sketches = [...new Set(added.map((z) => z.sketch))];
    if (sketches.length === 1 && sketches[0]) text += ` from ${sketches[0]}`;
    return { step: { kind: 'add', ids: added.map((z) => z.id), text }, added };
  }

  rename(id, name) {
    const z = this.get(id), next = String(name ?? '').trim();
    if (!z) return { error: 'No such Zone' };
    if (!next) return { error: 'Give it a name' };
    if (this.list.some((x) => x !== z && fold(x.name) === fold(next))) return { error: 'Another Zone is called that' };
    if (next === z.name) return { step: null };
    const before = z.name;
    z.name = next;
    return { step: { kind: 'rename', id, before, after: next, text: `Renamed ${before} to ${next}` } };
  }

  /** Moves a Zone by places in the list (negative: up, so it wins over those it passes). */
  move(id, by) {
    const i = this.list.findIndex((z) => z.id === id);
    if (i < 0) return { step: null };
    const j = Math.max(0, Math.min(this.list.length - 1, i + by));
    if (j === i) return { step: null };
    const [z] = this.list.splice(i, 1);
    this.list.splice(j, 0, z);
    return { step: { kind: 'move', id, from: i, to: j, text: `Moved ${z.name} ${j < i ? 'up' : 'down'}` } };
  }

  /** Which Elements a Zone divides: a list of Element keys, or null for every one it crosses. */
  setOnly(id, keys) {
    const z = this.get(id);
    if (!z) return { step: null };
    const before = z.only;
    z.only = keys ? [...new Set(keys)] : null;
    const text = z.only ? `${z.name} divides only its ${plural(z.only.length, 'element')}` : `${z.name} divides every element it crosses`;
    return { step: { kind: 'only', id, before, after: z.only, text } };
  }

  remove(id) {
    const i = this.list.findIndex((z) => z.id === id);
    if (i < 0) return { step: null };
    const [z] = this.list.splice(i, 1);
    return { step: { kind: 'remove', zone: z, at: i, text: `Removed ${z.name}` } };
  }

  /** Every Zone removed. */
  clear() {
    const before = [...this.list];
    if (!before.length) return { step: null };
    this.list = [];
    return { step: { kind: 'clear', before, text: before.length === 1 ? `Removed ${before[0].name}` : `Removed all ${before.length} zones` } };
  }

  /**
   * A sketch drawn again (Edit Sketch): its Zones take the pieces of the new drawing (specs, as
   * for add; their sketch is `name`). A piece mostly where one of them was (over half of each in
   * the other) keeps that Zone: its id, name, place in the list and Elements, so its Parts keep
   * their names, own values and looks. Another piece is a new Zone after the sketch's last,
   * dividing the sketch's Elements; a Zone whose piece is gone is removed. only: the Elements all of
   * them divide from now on (null: every one they cross); left out: as they do.
   */
  editSketch(name, specs, only = undefined) {
    const old = this.list.filter((z) => z.sketch === name);
    const fresh = specs.map((x) => cleanZone({ ...x, id: null, name: '', sketch: name })).filter(Boolean);
    if (!old.length || !fresh.length) return { step: null };
    // over half of each in the other, those with the most in common first: one old Zone for a piece, one piece for an old Zone (of a
    // pit on their border each has some, which its area leaves out: more than one can be over half)
    const keeps = new Map(), taken = new Set();
    const pairs = old.flatMap((z) => fresh.map((f, i) => ({ z, i, o: pieceOverlap(f, z), least: Math.max(f.area, z.area) / 2 }))).filter((x) => x.o > x.least).sort((a, b) => b.o - a.o);
    for (const { z, i } of pairs) if (!keeps.has(z) && !taken.has(i)) { keeps.set(z, i); taken.add(i); }
    const divides = (z) => { const keys = only === undefined ? z.only : only; return keys && [...keys]; };
    const before = [...this.list];
    const at = before.indexOf(old[0]);   // none of the sketch's Zones before it
    this.list = before.flatMap((z) => {
      if (z.sketch !== name) return [z];
      return keeps.has(z) ? [{ ...fresh[keeps.get(z)], id: z.id, name: z.name, only: divides(z) }] : [];
    });
    // the new pieces after the sketch's last Zone, or where its first was
    const last = this.list.findLastIndex((z) => z.sketch === name);
    const added = fresh.filter((_, i) => !taken.has(i)).map((f) => {
      const z = { ...f, only: divides(old[0]) };
      z.name = this.nextName();
      z.id = `z${this._next++}`;
      return z;
    });
    this.list.splice(last >= 0 ? last + 1 : at, 0, ...added);
    const removed = old.filter((z) => !keeps.has(z));
    const names = (list, what) => (list.length ? `${list.map((z) => z.name).join(', ')} ${what}` : '');
    const what = [names(old.filter((z) => keeps.has(z)), 'kept'), names(added, 'added'), names(removed, 'removed')].filter(Boolean);
    const text = `Edited ${name}: ${what.join('; ')}`;
    return { step: { kind: 'sketch', before, after: [...this.list], text }, added, removed };
  }

  /**
   * A box Zone's box changed (Edit box): its extent in its own frame and its turn, as the Box
   * cut's. The same Zone (id, name, place in the list, Elements), so its Parts keep their names,
   * own values and looks where they stay. only: the Elements it divides from now on (null: every
   * one it crosses); left out: as it does. Nothing changed: no step.
   */
  editBox(id, { min, max, angle = 0 }, only = undefined) {
    const z = this.get(id);
    if (!z || z.kind !== 'box') return { step: null };
    const next = cleanZone({ ...z, min, max, angle, only: only === undefined ? z.only : only && [...new Set(only)] });
    if (!next) return { step: null };
    const keys = (x) => (x.only ? [...x.only].sort().join() : null);
    if (keys(next) === keys(z) && sameBox(next, z)) return { step: null };
    const before = [...this.list];
    this.list = before.map((x) => (x === z ? next : x));
    return { step: { kind: 'box', before, after: [...this.list], text: `Edited ${z.name}'s box` } };
  }

  /** The Parts visibility switch: 'parts', 'original' or 'both'. Part of a View, not an Undo step. */
  setShow(mode) {
    if (!SHOW_MODES.includes(mode) || mode === this.show) return false;
    this.show = mode;
    return true;
  }

  /** Takes a step back. */
  undo(step) {
    if (!step) return;
    if (step.kind === 'add') this.list = this.list.filter((z) => !step.ids.includes(z.id));
    else if (step.kind === 'rename') { const z = this.get(step.id); if (z) z.name = step.before; }
    else if (step.kind === 'move') {
      const i = this.list.findIndex((z) => z.id === step.id);
      if (i >= 0) { const [z] = this.list.splice(i, 1); this.list.splice(step.from, 0, z); }
    } else if (step.kind === 'only') { const z = this.get(step.id); if (z) z.only = step.before; }
    else if (step.kind === 'remove') this.list.splice(Math.min(step.at, this.list.length), 0, step.zone);
    else if (step.kind === 'sketch' || step.kind === 'box' || step.kind === 'clear') this.list = [...step.before];
  }

  /** For Save file: { version, show, zones }; present: the Files' keys that go into it (a Set), the Elements of others left out of what a Zone divides. */
  save(present = null) {
    const there = (k) => !present || present.has(fileOfKey(k));
    return { version: 1, show: this.show, zones: this.list.map((z) => ({ ...z, only: z.only ? z.only.filter(there) : null })) };
  }
}

// ---------- what a Part carries ----------
/** A Part's key: its Element's key and its Zone's id (nothing after the ~ for the rest, in no Zone). */
export const partKey = (elementKey, zoneId) => `${elementKey}~${zoneId ?? ''}`;

const VOLUME_UNITS = /^([cdm]?m[³3]|l|L|(ft|in|yd)[³3]|C[FY]|gal)$/;
const AREA_UNITS = /^([cdmk]?m[²2]|ha|(ft|in|yd)[²2]|S[FY]|acres?)$/;
const MASS_UNITS = /^(k?g|t|tonnes?|[kMd]?N|lbs?|lbf|kips?|tons?|tonf)$/;
const LENGTH_UNITS = /^([cdmk]?m|ft|in|yd|LF|['"′″])$/;
const ADDING_LENGTH = /length|perimeter|duljina|dužina|obim/i;

/** "1 250,5 m²" -> { num: "1250,5", unit: "m²" }: without what sets its thousands apart, a plain minus; null when it doesn't start with a number. */
function numberAndUnit(text) {
  const m = /^\s*([-+−]?[\d.,\s'’]*\d)\s*(\S.*)?$/.exec(String(text ?? ''));
  return m && { num: m[1].replace(/[\s'’+]/g, '').replace('−', '-'), unit: (m[2] ?? '').trim() };
}
/**
 * "12,50 m²" -> { unit: "m²", comma: true, decimals: 2 }; null when it is no number. Which of
 * "." and "," is the decimal point: the reading nearer the exact value v ("12.000 m³" next to 12
 * is twelve, next to 12000 twelve thousand).
 */
function splitText(text, v = null) {
  const parts = numberAndUnit(text);
  if (!parts) return null;
  const { num, unit } = parts;
  const read = (point) => {
    const at = num.lastIndexOf(point);
    const other = point === '.' ? ',' : '.';
    if (at >= 0 && num.indexOf(other, at) > at) return null;   // a decimal point is the last separator
    const whole = (at >= 0 ? num.slice(0, at) : num).split(other).join('');
    const frac = at >= 0 ? num.slice(at + 1) : '';
    if (at >= 0 && num.indexOf(point) !== at) return null;        // two decimal points
    return { value: Number(`${whole}.${frac || 0}`), decimals: frac.length, comma: point === ',' };
  };
  const ways = [read('.'), read(',')].filter((w) => w && Number.isFinite(w.value));
  if (!ways.length) return null;
  const best = finite(v) ? ways.reduce((a, b) => (Math.abs(b.value - v) < Math.abs(a.value - v) ? b : a)) : ways[0];
  return { unit, comma: best.comma, decimals: best.decimals };
}

/** Whether a number parameter in a unit adds up over Parts: a volume, an area, a mass or weight, or a length that is one (Length, Perimeter). */
const unitAdds = (name, unit) => VOLUME_UNITS.test(unit) || AREA_UNITS.test(unit) || MASS_UNITS.test(unit) || (LENGTH_UNITS.test(unit) && ADDING_LENGTH.test(name));
/** The same by its text. */
function adds(name, text) {
  const t = splitText(text);
  return !!t && unitAdds(name, t.unit);
}

// a length that is a size, the same on every Part: an own "Cover, m" is no length along the Element
const SIZE_LENGTH = /height|thick|width|depth|cover|level|elevation|diameter|radius|offset|spacing|visina|debljina|širina|sirina|dubina|zaštitni|zastitni|kota|prečnik|precnik|razmak/i;
/**
 * Whether an own number in a unit adds up: a volume, an area, a mass, and metres
 * unless the name says they are a size (Height, Cover); a length in another unit only when the
 * name says it is one. Not a price, a percentage or a number without a unit.
 */
const ownUnitAdds = (name, unit) => (unit === 'm' && !SIZE_LENGTH.test(name)) || unitAdds(name, unit);
/** The same by its text. */
export function ownAdds(name, text) {
  const t = splitText(text);
  return !!t && ownUnitAdds(name, t.unit);
}
/**
 * An own number of a cut Element, of a Zone or of a split Area (CONTEXT.md, Own parameter) as
 * one of its Parts, of what is in it or of its pieces takes it: its share of one that adds up,
 * { text, value }; null when each has all of it.
 */
export const ownShare = (name, text, value, share) => (ownAdds(name, text) ? { text: sharedText(text, value, value * share), value: value * share } : null);
/**
 * The same divided for good, each share kept as a number of its own (an Area cut by lines, a full face's in the Zones): of: how much each takes of it
 * (m², 0: nothing). Each share to six digits, the biggest what is left, so that together they are the number again; null
 * for one that takes nothing, and all of it, to the last digit, for one alone. null when each has all of it.
 */
export function ownShares(name, text, value, of) {
  if (!ownAdds(name, text)) return null;
  const all = of.reduce((n, m) => n + m, 0), big = of.indexOf(Math.max(...of));
  const out = of.map((m) => (m > 0 ? Number(ownShare(name, text, value, m / all).value.toPrecision(6)) : null));
  const rest = out.reduce((n, x, i) => (i === big ? n : n + (x ?? 0)), 0);
  out[big] = rest ? Number((value - rest).toPrecision(14)) : value;
  return out;
}
/** How much of a Zone's own number each thing in it takes, by volume: one without a volume none; all alike when none has one. ds: their data. */
export function zoneShares(ds) {
  const each = ds.map((d) => (finite(d.volume_m3) && d.volume_m3 > 0 ? d.volume_m3 : 0)), all = each.reduce((n, v) => n + v, 0);
  return each.map((v) => (all > 0 ? v / all : 1 / ds.length));
}

/** x written as text was: its decimals (more when they would round it off by more than 0.5 %), its separator and unit. */
function sharedText(text, v, x) {
  const t = splitText(text, v);
  let k = t.decimals;
  while (k < t.decimals + 6 && Math.abs(Number(keptNumber(x, k)) - x) > 0.005 * Math.abs(x)) k++;
  const s = keptNumber(x, k);
  return `${t.comma ? s.replace('.', ',') : s}${t.unit ? ` ${t.unit}` : ''}`;
}

/** The totals every Zone has: the exporter's volume of what is in it, the area its File gives, its outside and its mass (amounts.js); their kinds, and the field each is of. */
export const VOLUME_TOTAL = 'Volume', AREA_TOTAL = 'Area', SURFACE_TOTAL = 'Surface', MASS_TOTAL = 'Mass';
export const TOTALS = {
  [VOLUME_TOTAL]: { kind: 'volume', field: 'Volume (m³)', of: (d) => d.volume_m3 },
  [AREA_TOTAL]: { kind: 'area', field: AREA_FIELD, of: areaOf },
  [SURFACE_TOTAL]: { kind: 'area', field: SURFACE_FIELD, of: (d) => d.surface_m2 },
  [MASS_TOTAL]: { kind: 'weight', field: MASS_FIELD, of: (d) => massOf(d)?.kg },
};
const NAMED = new Set(Object.keys(TOTALS).map(fold));

const known = new Map();   // a name and a unit -> whatIs: the same few again and again in a model
/**
 * What a number under a name in a unit is, for the totals: { kind, size: one of its unit in SI } in a unit of Settings'
 * kinds, { is: its unit by one name (units.js unitName) } in another, { not: true } when it does not add up over
 * Parts; null when the name is one of TOTALS. own: an own parameter's.
 */
function whatIs(name, unit, own) {
  const key = `${own ? 'own' : ''}\0${name}\0${unit}`;
  let w = known.get(key);
  if (w !== undefined) return w;
  const is = unitName(unit), si = toSI(1, is);
  if (NAMED.has(fold(name))) w = null;
  else if (!(own ? ownUnitAdds : unitAdds)(name, unit)) w = { not: true };
  else w = si ? { is: si.kind, kind: si.kind, size: si.si } : { is };
  if (known.size > 5000) known.clear();
  known.set(key, w);
  return w;
}
/**
 * A number for the totals: { name, is: what it is in (its kind, or its unit by one name), v: in SI, or as it is }, with
 * { unit: as written, decimals: of its text } in a unit Settings do not have; { name, not: true } when it does not add up; null for none.
 */
function counted(name, text, v, own = false) {
  const t = finite(v) ? numberAndUnit(text) : null, w = t && whatIs(name, t.unit, own);
  if (!w) return null;
  if (w.not) return { name, not: true };
  if (/[.,].*[.,]/.test(t.num) && !splitText(text)) return null;   // a code: 5.1.3
  return w.kind ? { name, is: w.is, v: v * w.size } : { name, is: w.is, v, unit: t.unit, decimals: splitText(text, v).decimals };
}

const NONE_COUNTED = { sums: [], rest: [] };
const filed = new WeakMap();   // the params of an Element or a Part, or of its type -> filedNumbers: what a File says does not change
const inRest = new Set();      // the names some number that does not add up is under
/** The numbers a File gives (texts: its parameters; numbers: the exact ones beside them), as counted has them: { sums: those that add up over Parts, rest: the others }. */
function filedNumbers(texts, numbers) {
  if (!texts) return NONE_COUNTED;
  let out = filed.get(texts);
  if (!out) {
    out = { sums: [], rest: [] };
    for (const name of Object.keys(texts)) {
      const text = texts[name], exact = numbers?.[name];
      // (most texts start with a letter, past "9": no number)
      if (!finite(exact) && !(typeof text === 'string' && (text.charCodeAt(0) <= 57 || text[0] === '−'))) continue;
      const x = counted(name, text, finite(exact) ? exact : numberOf(String(text)));
      if (x) (x.not ? out.rest : out.sums).push(x);
      if (x?.not) inRest.add(name);
    }
    filed.set(texts, out);
  }
  return out;
}

/**
 * What each Zone holds, added up: its Parts and the Elements wholly in it. items: [{ zone (its
 * id), d (the Part's or the Element's data) }]; others(): the data of what is in no Zone, asked for only when a total
 * is in a unit Settings do not have. Returns Map zone id -> { n, sums }, sums: name -> a total, n: of how many of the
 * Zone's n: TOTALS, then each number that adds up over Parts (a volume, an area, a mass, a length such as Length or
 * Perimeter; see unitAdds; own: true for an own parameter's):
 *   { kind, si, n }            in SI by the unit its text is written in (units.js toSI)
 *   { unit, sum, places, n }   in a unit Settings do not have (kN, lb, ft³), the one its texts are written in, with
 *                              the decimals its column in Quantities by zone has
 *   { mixed: true, n }         under that name are units that can't be added up (kN and kg, m² here and m there, kN
 *                              and kN/m or none), in this Zone or another: no sum, as that column has none
 * A parameter named as one of TOTALS is that again and is left out. One that is the type's on some counts there too,
 * once an Element has it itself.
 */
export function zoneTotals(items, others = () => []) {
  const out = new Map(), names = new Map();   // names: over all Zones: { is, mixed, units: as written, decimals, fractional }
  const note = (all, x) => { all.units.add(x.unit); all.decimals = Math.max(all.decimals, x.decimals); all.fractional ||= isFraction(x.v); };
  const put = (z, name, is, v, x = null, own = false) => {
    let t = z.sums.get(name);
    if (!t) {
      let all = names.get(name);
      if (!all) names.set(name, (all = { is, mixed: false, units: new Set(), decimals: 0, fractional: false }));
      z.sums.set(name, (t = { all, v: 0, n: 0, own }));
    }
    t.v += v;
    t.n++;
    if (t.all.is !== is) t.all.mixed = true;
    if (x?.unit != null) note(t.all, x);
  };
  const given = Object.entries(TOTALS);
  const ownOf = (d) => Object.keys(d.own ?? {}).map((name) => counted(name, d.own[name], d.ownNumbers?.[name] ?? numberOf(d.own[name]), true)).filter((x) => x && !x.not);
  for (const { zone, d } of items) {
    if (!zone) continue;
    let z = out.get(zone);
    if (!z) out.set(zone, (z = { n: 0, sums: new Map() }));
    z.n++;
    for (const [name, { kind, of }] of given) { const v = of(d); if (finite(v) && v > 0) put(z, name, kind, v); }
    for (const x of filedNumbers(d.params, d.paramNumbers).sums) put(z, x.name, x.is, x.v, x);
    for (const x of ownOf(d)) put(z, x.name, x.is, x.v, x, true);
  }
  /** The type's numbers under names there is a total of, where the Element has none of its own by that name. */
  const ofType = (d, which, of) => { for (const x of filedNumbers(d.typeParams, d.typeParamNumbers)[which]) if (names.has(x.name) && !Object.hasOwn(d.params ?? {}, x.name)) of(x); };
  for (const { zone, d } of items) if (zone) ofType(d, 'sums', (x) => put(out.get(zone), x.name, x.is, x.v, x));
  // numbers under the same names that do not add up
  const spoils = (x) => { const all = names.get(x.name); if (all) all.mixed = true; };
  if ([...names.keys()].some((name) => inRest.has(name))) for (const { zone, d } of items) if (zone) { filedNumbers(d.params, d.paramNumbers).rest.forEach(spoils); ofType(d, 'rest', spoils); }
  // what is in no Zone: a row of its own in Quantities by zone, in the same columns
  const asWritten = new Map([...names].filter(([, all]) => all.units.size));
  const beside = (x) => { const all = asWritten.get(x.name); if (all) { if (all.is === x.is) note(all, x); else all.mixed = true; } };
  if (asWritten.size) for (const d of others()) {
    for (const which of ['sums', 'rest']) { filedNumbers(d.params, d.paramNumbers)[which].forEach(beside); ofType(d, which, beside); }
    ownOf(d).forEach(beside);
  }
  const told = ({ is, mixed, units, decimals, fractional }, v) => (mixed ? { mixed } : !units.size ? { kind: is, si: v }
    : { unit: units.size === 1 ? [...units][0] : is, sum: Number(v.toPrecision(12)), places: sumPlaces(decimals, fractional) });
  for (const { sums } of out.values()) for (const [name, { all, v, n, own }] of sums) sums.set(name, { ...told(all, v), n, ...(own ? { own } : {}) });
  return out;
}

/** A Part with no Zone (the rest of a cut Element), where a Part is named by its Zone. */
export const NO_ZONE = '(no zone)';

/**
 * A Part's data from its Element's (d): its Zone's name, its share of the Element (of the
 * volume; by: 'area' for a shape that is not closed), and the numbers that add up (volume,
 * area, mass, lengths that add up) shared; everything else as the Element has it. volume: the
 * Part's own, used when the Element has no volume of its own (none when it can't be told: d.noVolume). item: how a list of single
 * Parts names it, "843064 · Zone 1". A number of its type (a weight of each) is shared as one of
 * its own; so is one a file has as text only (exported before the exact numbers came). shared,
 * sharedOfType: the names of those shared, its own and its type's (one name can be in both).
 */
export function partData(d, { zone, share, volume = null, by = 'volume' }) {
  const share1 = (texts, exact) => {
    const params = { ...(texts ?? {}) }, numbers = { ...(exact ?? {}) }, shared = [];
    for (const [name, text] of Object.entries(params)) {
      if (!adds(name, text)) continue;
      const v = finite(numbers[name]) ? numbers[name] : numberOf(String(text));
      if (!finite(v)) continue;
      numbers[name] = v * share;
      params[name] = sharedText(text, v, v * share);
      shared.push(name);
    }
    return [params, numbers, shared];
  };
  const [params, paramNumbers, shared] = share1(d.params, d.paramNumbers), [typeParams, typeParamNumbers, sharedOfType] = share1(d.typeParams, d.typeParamNumbers);
  const own = finite(d.volume_m3) && d.volume_m3 > 0 ? d.volume_m3 * share : d.noVolume ? null : volume;
  return {
    ...d, params, paramNumbers, ...(d.typeParams ? { typeParams, typeParamNumbers } : {}), zone, share, shared, sharedOfType, item: `${d.id} · ${zone || NO_ZONE}`,
    volume_m3: own, volumeSource: by === 'area' ? 'shared by area' : 'shared',
    ...(d.materialVolumes ? { materialVolumes: Object.fromEntries(Object.entries(d.materialVolumes).map(([m, v]) => [m, v * share])) } : {}),
  };
}
