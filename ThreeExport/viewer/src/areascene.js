// The Areas in the scene (CONTEXT.md: Area): each one's face found again from where it was
// clicked (areas.js, faces.js) on the solid of its Element or Part as built, measured, and drawn
// as a thin sheet just in front of it. They hang under a group of their own, not in the File's
// scene, so measuring, sketching and the scene's size never see them; what clicks should hit them
// ask for `root` too.
//
// An Area is a record like an Element's, so the Look, the Selection, Filter, Colour by and
// Quantities take it as they take an Element: { key, area: true, id, type, of (its Element), on
// (that Element, or the Part it is on), face (faces.js), m (its m²: areas.js measured), d (areas.js areaData), obj (its group;
// obj.userData is d), meshes, model, offset (its Element's: they move together), box0, center0
// (as built), match }. Its Element gets e.areas: its Areas, or null. One cut by lines is a piece
// of its face (facecut.js: face.piece, face.whole) and has outline: [a LineSegments], its edges.
// One cut by Elements (by) is a part of its face too (covered.js), which lines may cut again:
// base is the face its lines are drawn on (that part, or the whole face), lined: whether they cut it.
// Where an opening that came with a newer Version divides its piece it is all of those (zonecut.js asOne); so it is where one divides the
// part itself, from one cover to another, or as wide as the Zone its Part is in: a Part's face in several lots has them as lots, parts of it.
// So has a face of an Element that a slot in a newer Version cut in halves right through it (_findHalves): one face still, for every Area on it. A curved one has them as halves (faces.js inHalves), and an Area those of them that were its (_halvesOf).
// On a Part a curved face's halves are what a point on it finds there (faces.js sidesOf): an Area has all of the side it is on, but what another of its type had of it (_onHalves).
//
// One split at the Zones is several records, one for each Part of its Element it is on (zonecut.js):
// split: true, zoneId (the Part's Zone, '' for none), on: that Part, key: pieceKey. What the records
// of an Area share is its mark: { id, type, of, on, face: before the Zones divide it, whole, base,
// ..., pieces: [{ zone, on, x, s, face }], those taken off too, or null, claim: the faces it marks, also where another Area has some of that,
// items: its records, with what it has }.
import * as THREE from 'three';
import { asBuiltSolid, numbers } from './partscene.js';
import { wholeFace, curvedFace, curvedHalves, curveOf, gentleFace, inHalves, sidesOf, lyingOn, onTriangle, trianglesOn, pickTriangles, REACH } from './faces.js';
import { Gentle, offOn, pointOn, sizeOn } from './gentle.js';
import { allOf, faceAxes, inFace, inRing, nearestOn, normalOf, pieceOverlap, ringArea, sketchPlane, to2, to3, triangles } from './sketch.js';
import { bodiesOf, CRACK, woundOut } from './split.js';
import { apart, apartOn, cutFace, edgesOf, endsAtEdge, cellsOf, inPiece, isBetween, isOnFace, middle, onToEdge, pieceAt, boxOf, boxOfPiece, slotsBetween } from './facecut.js';
import { OuterEdges, Regions, sides } from './regions.js';
import { coverOf, coverOfFaces, coveredArea, coversFaces, cutByCovers, reachOf, FRONT } from './covered.js';
import { addUp, asOne, joinedParts, LEAST, openingsAt, restOf, ringShares, splitFlat } from './zonecut.js';
import { Displacements } from './displacement.js';
import { areaKey, pieceKey, areaData, goesOn, goesUnder, measured, NEAR, oneIsOver } from './areas.js';

/** How far in front of its face an Area is drawn (metres). */
const LIFT = 0.002;
const SOLIDS = 40, KEEP = 150000;   // Elements' solids kept while the pointer goes over them, and their triangles

const HEAVY = 40000;   // triangles: about 0.15 s to make the solid
const QUICK = 2500;    // about 10 ms: no more than that while the pointer moves
const FEW = 25;        // Elements against a face, and sides of it, that are cut in as little
const SIDES = 250;
const DETAIL = 8000;   // triangles of those Elements together
const CUTS = 6;        // ways a face is cut kept with it: of each type, up to what stands against it, or only to other Areas
const SPOTS = 8;       // points of a face kept to find it again by
const STEPS = 20;      // points on the way from one lot of a face to another, asked for the Zone they are in
const HAIR = 1e-5;     // metres: a point this near beside a triangle is on it: half of what makes two points one (regions.js), so no point of what another Part has
/** How many triangles an Element is drawn with. */
export const trianglesOf = (x) => x.meshes.reduce((t, m) => t + (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3, 0);

const OUTLINE = 0x1b222c;   // the edges of a piece: two beside each other have the same colour

const arr = (v) => [v.x, v.y, v.z], V3 = (a) => new THREE.Vector3(...a);
/** How much of its face an Area has (AreaItems._lay), m², openings left out. */
const shownArea = (r, a) => (r.has.get(a)?.shown ?? []).reduce((t, f) => t + f.face.area, 0);
/** What a mark has (or some of what it marks: faces), as _shared, _rest and _left take others' faces: [{ face, c: the middle it is about }]. */
const facesOf = (m, faces = m.items.map((x) => x.face)) => faces.map((face) => ({ face, c: m._c }));
const TRIES = 9;   // rounds in which Areas that depend on each other come to rest: two or three as a rule
/** What endsAtEdge says of one line on two faces it cuts: an end that reaches the edge of both; of a closed one (one may have none of it) what goes on on either. */
const withBoth = (x, y, isClosed) => (x && y ? x.map((far, k) => (far == null || y[k] == null ? (isClosed ? far ?? y[k] : null) : Math.max(far, y[k]))) : isClosed ? x ?? y : null);
/** Whether those that mark some of one face (AreaItems._lay claims) are in parts of it, or pieces lines cut one of these into (or several, as one), that are apart as they are made. */
function areApart(list) {
  const at = new Map();
  return list.every((x) => {
    const there = [...new Set(x.parts.map((k) => at.get(k)).filter(Boolean))], [was] = there;
    if (x.of !== list[0].of || there.some((y) => !x.cutKey || y.cutKey !== x.cutKey || y.base !== x.m.base || x.piece < 0 || x.pieces.some((k) => y.pieces.has(k)))) return false;
    if (was) x.pieces.forEach((k) => was.pieces.add(k)); else { const its = { cutKey: x.cutKey, base: x.m.base, pieces: new Set(x.pieces) }; x.parts.forEach((k) => at.set(k, its)); }
    return true;
  });
}
/** An Element's shape as its File has it, as a text: the same when that same File is read again. */
const shapeOf = (e) => e.meshes.map((m) => { const pos = numbers(m.geometry.getAttribute('position')); let h = 0; for (let i = 0; i < pos.length; i++) h = (h * 31 + Math.round(pos[i] * 1e4)) | 0; return `${pos.length}:${h}`; }).join();
/** Edges or triangles of a flat face (four or six numbers each) laid from its own plane into another's that is the same plane. */
const layerOf = (from, plane) => (list) => list.map((v) => Array.from({ length: v.length / 2 }, (_, k) => to2(plane, to3(from, [v[2 * k], v[2 * k + 1]]))).flat());
/** What a flat face is made of: its lots (AreaItems._addLots), or itself. */
const lotsOfFace = (face) => face.lots ?? [face];
/** A flat face in several lots as a piece that is all of them; null for one in one. */
const lotsPiece = (face) => { const [first, ...also] = face.lots ? face.lots.map((x) => x.piece) : face.piece?.also ? allOf(face.piece).map(({ outline, holes }) => ({ outline, holes })) : []; return first ? { ...first, also } : null; };
/** A flat piece's outline and holes, and those of what of it is apart from that: [[outline, ...holes], ...]; and back. */
const lotsOfPiece = (piece) => allOf(piece).map((x) => [x.outline, ...x.holes]);
const pieceOfLots = (lots) => { const [first, ...also] = lots.map(([outline, ...holes]) => ({ outline, holes })); return also.length ? { ...first, also } : first; };
/** Of a flat face so many of its triangles at most are asked whose they are (_ownCovers). */
const ASKED = 200;
const _p = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
/**
 * A mesh laid on a plane about c, straight from its own numbers: { pos, index, count, u, v, n: at
 * the i-th number of pos, how far along the plane's u and v, and in front of it (side -1: seen from
 * the plane's back), rows: those as rows of a matrix }. offset: how far it is drawn from where it is built.
 */
function onPlane(m, offset, c, plane, side = 1) {
  const M = m.matrixWorld.elements, o = [0, 1, 2].map((i) => M[12 + i] - offset.getComponent(i) - c.getComponent(i) - plane.origin[i]);
  const row = (d) => [0, 1, 2].map((k) => d[0] * M[4 * k] + d[1] * M[4 * k + 1] + d[2] * M[4 * k + 2]).concat(d[0] * o[0] + d[1] * o[1] + d[2] * o[2]);
  const rows = [row(plane.u), row(plane.v), row(normalOf(plane).map((x) => side * x))], pos = numbers(m.geometry.getAttribute('position')), index = m.geometry.index?.array;
  const [u, v, n] = rows.map((R) => (i) => R[0] * pos[i] + R[1] * pos[i + 1] + R[2] * pos[i + 2] + R[3]);
  return { pos, index, count: index ? index.length : pos.length / 3, u, v, n, rows };
}

const _wound = new WeakMap();
/** split.js woundOut of a mesh's geometry, asked once. */
const isWoundOut = (g, positions, index) => {
  if (!_wound.has(g)) _wound.set(g, woundOut(positions, g.getAttribute('normal') ? numbers(g.getAttribute('normal')) : null, index ?? null));
  return _wound.get(g);
};
/** The Element an Element, or a Part, is of. */
const hostOf = (x) => x.of ?? x;
/** From the plane of one flat face, about a, to that of another, about b: of a gentle one (gentle.js) from where the face itself is. */
const between = (from, a, to, b) => { const d = [0, 1, 2].map((i) => a.getComponent(i) - b.getComponent(i)); return (q) => to2(to.plane, pointOn(from, q).map((v, i) => v + d[i])); };
/** Whether a line drawn ([[x, y], ...], closed: a ring) is between two points: the way from one to the other goes over it an odd number of times. */
function isAcross(points, closed, p, q) {
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0, ends = closed ? [...points, points[0]] : points;
  return ends.slice(1).reduce((is, b, i) => (side(ends[i], b, p) !== side(ends[i], b, q) && side(p, q, ends[i]) !== side(p, q, b) ? !is : is), false);
}
/** A point well inside a mark's face, or an item's, about its solid's middle. */
const inside = (x) => (x.face.at ? pointOn(x.face.flat, x.face.at) : x._at);
const AXES = [0, 1, 2], XYZ = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
/** A gentle face (gentle.js) looks so much up or down everywhere (the cosine: 11 degrees). */
const GENTLY = 0.98;
const SAME = 1e-4;   // metres: an edge no farther away than this is where it was
const rounded = (v, by) => Math.round(v * by) / by;
/** Whether the lines of two Areas are the same but for how they were rounded. */
const isSameCut = (cut, other) => cut.length === other.length && cut.every((l, i) => !!l.closed === !!other[i].closed && l.points.length === other[i].points.length && l.points.every((p, k) => p.every((v, j) => Math.abs(v - other[i].points[k][j]) < 1e-5)));
/** Where an Element or a Part stands, in a word: to tell when that changed. */
const placeOf = (x) => `${arr(x.box0.min)},${arr(x.box0.max)}`;

/** Whether q (about the solid's middle), seen from where n points (null: from anywhere), is on the face r found on solid s. */
function isOn(s, { face, side }, q, n) {
  if (face.flat) {
    const { plane } = face.flat, N = normalOf(plane), d = q.map((v, i) => v - plane.origin[i]);
    return (!n || side * (N[0] * n[0] + N[1] * n[1] + N[2] * n[2]) > (face.flat.gentle ? GENTLY : 0.9999)) && Math.abs(face.flat.gentle ? offOn(face.flat, q) : d[0] * N[0] + d[1] * N[1] + d[2] * N[2]) < 1e-3 && (face.piece ? inPiece(face.piece, to2(plane, q)) : inFace(face.flat, to2(plane, q), 1e-4));
  }
  // a curved one: on one of its triangles
  const way = n && n.map((v) => side * v);
  return face.ids.some((f) => onTriangle(s, f, q, way));
}

/** How long the sides of a ring ([[x, y, z], ...]) lie on a border's edges ([[a, b], ...]), metres. */
function alongBorder(ring, border) {
  const sub = (p, q) => p.map((v, i) => v - q[i]), dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  return ring.reduce((sum, a, i) => {
    const d = sub(ring[(i + 1) % ring.length], a), l = Math.hypot(...d);
    if (!(l > 1e-6)) return sum;
    const at = (q) => { const w = sub(q, a), t = dot(w, d) / l; return [t, Math.sqrt(Math.max(0, dot(w, w) - t * t))]; };
    for (const e of border) {
      const [t, off] = at(e[0]), [u, off2] = at(e[1]);
      if (off < 1e-3 && off2 < 1e-3) sum += Math.max(0, Math.min(l, Math.max(t, u)) - Math.max(0, Math.min(t, u)));
    }
    return sum;
  }, 0);
}

/** The half of the curved face found ({ s, face }) that a point on it is in; undefined: none. */
const halfWith = ({ s, face }, q) => [1e-3, 1e-2].map((tol) => face.halves.find((h) => h.ids.some((f) => onTriangle(s, f, q, null, tol)))).find(Boolean);

const _ray = new THREE.Ray();
/** An Element's triangles straight in front of and behind a point q of a face (rise: how high that is over its plane there), by its meshes' spatial indexes: covered.js column. */
function columnAt(local, q, rise = 0) {
  const out = { over: 0, under: 0, above: Infinity, below: -Infinity, leaves: false, enters: false };
  for (const { tree, back, dir, size, out: way } of local) for (const s of [1, -1]) {
    _ray.origin.set(q[0], q[1], FRONT + rise).applyMatrix4(back);
    _ray.direction.copy(dir).multiplyScalar(s);
    for (const h of tree.raycast(_ray, THREE.DoubleSide)) {
      const t = h.distance * size, away = (h.face.normal.dot(dir) > 0) === way;   // it looks away from the face
      if (s > 0) { out.over++; if (FRONT + t < out.above) { out.above = FRONT + t; out.leaves = away; } } else { out.under++; if (FRONT - t > out.below) { out.below = FRONT - t; out.enters = !away; } }
    }
  }
  return out;
}

/** A flat face about the middle c, as the sketch takes one: about nothing, as built. */
export const aboutNothing = (flat, c) => ({ ...flat, plane: { ...flat.plane, origin: flat.plane.origin.map((x, i) => x + c.getComponent(i)) } });

export class AreaItems {
  constructor() {
    this.byKey = new Map();
    this.lost = [];        // the Areas (areas.js) whose face is not there now, their File in the scene
    this.root = new THREE.Group();
    this.root.name = 'areas';
    this._solids = new Map();
    this._cuts = new WeakMap();   // a face -> cutFace's answers for it, by the lines (lines -> that)
    this._near = new WeakMap();   // a whole face -> the Elements beside it (_beside)
    this._covers = new WeakMap(); // a whole face -> what stands against it (_against)
    this._parts = new WeakMap();  // a whole face -> Map: key -> covered.js cutByCovers (_cutBy)
    this._joins = new WeakMap();  // the parts of a face -> Map: which of them -> those as one (_joined)
    this._zones = new WeakMap();  // a face -> { parts, list: what of it is on each Part (_zoned) }
    this._rests = new WeakMap();  // a face -> Map: beside which others -> what is left of it (_rest)
    this._lefts = new WeakMap();  // such a rest -> _left's answer with it
    this._boxes = new WeakMap();  // a face -> the box around it on its plane
    this._halves = new WeakMap(); // the meshes of an Element a newer Version cut in halves -> which of its faces were one: [[{ p, n }: a point on each, in its File's own coordinates, ...], ...], curved: of a curved one (_findHalves)
    this._halvesSeen = new Map(); // an Element in a shape, where it stood -> what _halves had of its curved faces then: a Version that is back has them again
    this._asked = new WeakMap();  // a record (areas.js) -> the meshes it was asked for
    this._alone = new WeakMap();  // a record -> the shapes of its Element (shapeOf) in which it was on one face only: that they had two is no slot of a newer Version
    this._unions = new WeakMap(); // the halves of a curved face -> Map: which of them -> those as one (_halvesAsOne)
    this._links = new WeakMap();  // a Part's curved face in halves -> { lots: of each its lot and its side (faces.js sidesOf), half: which half of its Element's face it is on, isBeside: which of them face each other (_facingLots) }
    this._hadIn = new Map();      // an Area (id) on a curved side of a Part -> Map: a Version of its Element with its Zones (_versionOf) -> a point in each of its halves there, or []: it has one. Back in it, it has those again, also when its own point went to another of them
    this._versionKeys = new WeakMap(); // the meshes of an Element -> { zones, key }: _versionOf
    this._curves = new WeakMap(); // a curve remembered (_remember) -> { s, curve: it laid into that solid (_curveIn) }
    this._back = new WeakMap();   // a record -> the meshes of its Element that are in such a shape again
    this._ids = new WeakMap();    // faces told apart in keys
    this._evens = new WeakMap();  // a gentle face (gentle.js) -> another -> whether they lie on each other (_isEven)
    this._lastId = 0;
    this.isApart = false;         // whether each piece of a slightly curved top is a face of its own, as it was in files from before (_asOneNow)
    this.isWhole = false;         // whether the other bodies of its own Element do not cut a face, as it was in files from before (_cutByOwn)
    /** What may stand against a face: list(): every Element; now(): a text that changes when one comes, goes or is moved. Set by the page. */
    this.around = { list: () => [], now: () => '' };
    /** The Zones that divide an Element, in order: [{ id, cells: zones.js zoneCells, about c }]. Set by the page. */
    this.zonesOf = () => [];
    this._from = null;            // what update was given last, for _lay: { store, element, toScene, toOwn }
    this._marks = new Map();      // Area id -> its mark
    this._were = new Map();       // Area id -> what it was last, to know it by when its point is covered or cut out (_remember); v: how its Element stood then (displacement.js standing); p: the Area's own point then; also: those in its other pieces; all: the whole face of its Element then, where it has only a part of it; on: the meshes of its Element then (_id); went: it went along since (_goneAlong): true, or 'turned'
    this._list = [];              // the records (areas.js) there were at the last update
    this._past = new WeakMap();   // a record that is not in the list any more (or has another point since) -> _were's of it then: Undo brings the very record back (_recall)
    this._ends = new WeakMap();   // the lines of a record (its cut) -> Map: its by -> { scene, bases: the faces they cut there (_id), own: endsAtEdge's, key: the Parts with Areas on that face (_id), at: own with what goes on because of those }
    this._drawn = new WeakMap();  // lines that went on to the edge (_goOn) -> { cut: as they were drawn, ends: which: [[line, 0 or 1 (or a shape's side, or a corner of it, counted on after those), how far they were carried on then: endsAtEdge's], ...] }
    this._displaced = new Displacements();   // how each Element with Areas stands, and went (displacement.js)
    this._ways = new WeakMap();   // a flat face -> the directions it lies in (standsBy)
    this._stood = new WeakMap();  // an Area's c (areas.js) -> { v: how its Element stands with it (displacement.js standing), face: standsBy's, once it was in the scene; when the Area went along to that (_goneAlong): was: what it was, { v, were, kept }, kept: what it is since, ps: the points it was found by (a Set) }; kept: its p, n, c, cut and also, the very arrays of its record: they tell it, so they are never copied
    this._then = new WeakMap();   // the p of an Area that went along -> what _stood has of it since
    this._placed = null;          // while update runs: Area (id) -> where its face is (_where's), for all times it is laid out then
    this._doubts = new Map();     // key of an Element -> displacement.js doubtOf's, as _follow saw it last
    this.toLook = new Set();      // Areas (id) that went along with an Element that was turned, where it can't be told for sure how, and that would be elsewhere by another turn: until seen
    this.changed = new Map();     // Areas (id) whose net area changed with the Files: { was, now }, m², until seen
    this.asOne = new Map();       // Areas (id) of a file from before whose m² are others since a slightly curved top is one face (_asOneNow): { was, now }, until seen
    this.ownBodies = new Map();   // Areas (id) of a file from before whose m² are others since the other bodies of their own Element cut them (_cutByOwn): { was, now }, until seen
    this._nets = new Map();
    this._scene = null;
  }

  /** Every Area in the scene, in the order of the list (as they were marked, but where a full face came before others: fullOf); a split one as its pieces. */
  get all() { return [...this.byKey.values()]; }
  /** What was marked, each once however the Zones divide it: the marks (above). */
  get marks() { return [...this._marks.values()]; }
  /** An Area's (its id), or undefined. */
  mark(id) { return this._marks.get(id); }
  get size() { return this.byKey.size; }
  /** Whether there is nothing to do for update: no Area in the scene, and there never was one that Undo may bring back. */
  get isIdle() { return !this.byKey.size && !this._displaced.size; }

  /** The solid of an Element or Part as built, kept for the next question about it, with the faces found on it. */
  _solid(x) {
    const r = this._kept(x) ?? { at: placeOf(x), meshes: x.meshes, faces: [], ...asBuiltSolid(x) };
    this._solids.delete(x);
    this._solids.set(x, r);
    let n = 0;
    for (const k of this._solids.values()) n += k.s.t.length / 3;
    for (const [k, old] of this._solids) {
      if (old === r || (this._solids.size <= SOLIDS && n <= KEEP)) break;
      this._solids.delete(k);
      n -= old.s.t.length / 3;
    }
    return r;
  }

  _kept(x) {
    const r = this._solids.get(x);
    return r && r.at === placeOf(x) && r.meshes === x.meshes ? r : null;
  }

  /** Whether the first question about x takes long (its solid not made yet, and big): not one to ask for a pointer passing over; moving: nor one still on its way. */
  isHeavy(x, moving = false) {
    if (this._kept(x)) return false;
    return trianglesOf(x) > (moving ? QUICK : HEAVY);
  }

  /** Whether what cuts the face found (_cutBy, the same arguments) takes longer to work out than a moving pointer can wait. */
  isBusy(found, near, before) {
    const { face } = found;
    if (!face.flat || this._parts.get(face)?.has(this._cutKey(near, this._level(found, before, near != null)))) return false;
    if (face.flat.edges.length > SIDES) return true;
    const x = hostOf(found.x), own = trianglesOf(x);
    if (own > DETAIL && !(this._kept(x)?.bodies?.length === 1)) return true;
    const beside = this._beside(found, near);
    return beside.length > FEW || beside.reduce((t, e) => t + trianglesOf(e), 0) > DETAIL;
  }

  /** A point (Vector3, as built) well inside a part of the flat face found, where a click finds this very face: another body of its Element may have one in the same plane there. */
  spotIn({ x, c, face, side }, part) {
    const { flat } = face, n = V3(normalOf(flat.plane)).multiplyScalar(side), at = (q) => new THREE.Vector3(...pointOn(flat, q)).add(c), isIts = (q) => this._find(x, at(q), n, REACH)?.face.id === face.id;   // (as _lay does)
    if (!part.piece || this._bodies(x).list.length < 2 || isIts(part.at)) return at(part.at);
    const { all, tris } = part.piece.mesh ?? triangles(part.piece.outline, part.piece.holes), some = tris.map((t) => t.map((i) => all[i])).sort((a, b) => ringArea(b) - ringArea(a)).slice(0, ASKED).map((T) => [0, 1].map((k) => (T[0][k] + T[1][k] + T[2][k]) / 3));
    return at(some.find(isIts) ?? part.at);
  }

  /** The Elements whose boxes come near the flat face found, of the kinds that cut (not x's own). */
  _beside({ x, c, face }, near) {
    const key = `${near}|${this.around.now()}`, kept = this._near.get(face);
    if (kept?.key === key) return kept.list;
    const { plane, edges, gentle } = face.flat, box = new THREE.Box3(), host = x.of ?? x;
    for (const [a, b] of edges) for (const h of gentle ? [gentle.low, gentle.high] : [0]) box.expandByPoint(_p.set(...to3(plane, [a, b])).addScaledVector(V3(normalOf(plane)), h));
    box.translate(c).expandByScalar(Math.max(near, FRONT) + 0.001);
    const list = this.around.list().filter((e) => e !== host && e.meshes.length && e.box0.intersectsBox(box) && coversFaces(e.d.category));
    this._near.set(face, { key, list });
    return list;
  }

  /** The face at p (Vector3, as built) of x facing n: the way the reader sees it, or (an open shape seen from its back) the other way. */
  _find(x, p, n, reach = 0) {
    const { s, c, faces } = this._solid(x);
    // one object for a face, however often it is found: what is worked out for it is kept with it
    const same = (r) => {
      const had = faces.find((f) => f.side === r.side && (f.face.id === r.face.id || ((f.face.lots || f.face.halves || f.face.flat?.gentle) && f.face.ids.includes(r.face.id))));
      if (!had) { if (x.part) this._openPart(r, p, n); else this._addHalves(r); faces.push(r); }
      return had ?? r;
    };
    const at = [p.x - c.x, p.y - c.y, p.z - c.z], N = arr(n), back = N.map((v) => -v);
    const face = wholeFace(s, at, N, { reach, apart: this.isApart });
    if (face) return same({ x, s, c, face, side: 1 });
    const behind = wholeFace(s, at, back, { reach, apart: this.isApart });
    return behind && same({ x, s, c, face: behind, side: -1 });
  }

  /**
   * The whole face of x (an Element or a Part) at point, facing normal (Vector3s, as built), or
   * null: { x, s, c, face (faces.js wholeFace), side }. Those found are kept with the solid: the
   * pointer moving over the same faces asks again and again.
   */
  faceAt(x, point, normal) {
    const { s, c, faces } = this._solid(x), q = [point.x - c.x, point.y - c.y, point.z - c.z], n = arr(normal);
    return faces.find((r) => isOn(s, r, q, n)) ?? this._find(x, point, normal);
  }

  /** The face of its Element that the face found on a Part (faceAt) is on, as faceAt gives it; the one found when that is on none (where the Element was cut). */
  hostFace(found, point, normal) {
    const { x } = found;
    return (x.part && this.faceAt(x.of, point, normal)) || found;
  }

  /** A Part's face just found, r: its openings are its Element's face's, as far as they are in its Zone. (By itself it would take a Zone in the middle of it for one, and half a window for none.) */
  _openPart(r, p, n) {
    const { x, s, c } = r;
    let { face } = r;
    const mid = face.flat ? null : this._middleOf(s, face.ids);   // (of a curved one a point on it: p may be beside a strip)
    const at = (h) => this.faceAt(x.of, V3(h.q).add(c), V3(h.n));
    let host = mid ? at(mid) : this.faceAt(x.of, p, n);
    if (!host && !mid) { const round = at(this._middleOf(s, face.ids)); if (round && (!round.face.flat || round.face.flat.gentle)) host = round; }   // (a strip or two of a curve are flat, p maybe beside them)
    const its = host && (host.face.halves || !host.face.flat || face.flat) && this._zoned(host)?.find((z) => z.zone === (x.zone ?? ''));
    if (!its) return;
    if (!host.face.flat) { this._openCurved(r, host, its); return; }
    if (host.face.flat.gentle) {   // all of it that is on the Part, also where that has only a flat bit of it
      const ids = this._lyingOnGentle(r, host);
      if (!ids.includes(face.id)) return;
      face = r.face = gentleFace(s, ids);
    }
    // from its Element's plane to this one's, and back; where: the middle of its biggest triangle
    const from = host.face.flat.plane, to = face.flat.plane, d = [0, 1, 2].map((i) => host.c.getComponent(i) - r.c.getComponent(i));
    const lay = (ring) => ring.map((q) => to2(to, to3(from, q).map((v, i) => v + d[i]))), size = (t) => (t[2] - t[0]) * (t[5] - t[1]) - (t[3] - t[1]) * (t[4] - t[0]);
    const big = face.flat.tris.reduce((a, b) => (size(b) > size(a) ? b : a)), where = [(big[0] + big[2] + big[4]) / 3, (big[1] + big[3] + big[5]) / 3];
    const of = its.face.lots ? { ...its.face, piece: lotsPiece(its.face) } : its.face;   // (all of it in that Zone, in lots)
    const { gaps, ...sizes } = openingsAt(of, to2(from, to3(to, where).map((v, i) => v - d[i])));
    Object.assign(face, sizes, { gaps: gaps.map((g) => Object.assign(lay(g), { of: g.of, holes: g.holes.map(lay) })) });
    if (of.piece?.also) this._addLots(r, of, lay, (q) => pointOn(host.face.flat, q).map((v, i) => v + d[i]));
  }

  /** The triangles of a Part (r: a face found on it) that are on the gentle face of its Element (host). */
  _lyingOnGentle({ s, c }, host) {
    const { flat } = host.face, d = AXES.map((i) => c.getComponent(i) - host.c.getComponent(i)), n = normalOf(flat.plane), out = [];
    for (let f = 0; f < s.t.length / 3; f++) {
      const T = [0, 1, 2].map((k) => AXES.map((i) => s.p[3 * s.t[3 * f + k] + i] + d[i])), [a, b, e] = T.map((q) => to2(flat.plane, q));
      if (!((b[0] - a[0]) * (e[1] - a[1]) - (b[1] - a[1]) * (e[0] - a[0]) > 1e-12)) continue;   // none, or its back
      if (T.some((q) => { const h = AXES.reduce((t, i) => t + (q[i] - flat.plane.origin[i]) * n[i], 0); return h < flat.gentle.low - FRONT || h > flat.gentle.high + FRONT; })) continue;
      if (flat.gentle.under([(a[0] + b[0] + e[0]) / 3, (a[1] + b[1] + e[1]) / 3]) && T.every((q) => Math.abs(offOn(flat, q)) <= 1.01 * FRONT)) out.push(f);
    }
    return out;
  }

  /**
   * A Part's face just found (r) with the others its Element's face has in its Zone (of: all of that; lay: a ring of it on r's plane, at: a point of it on the solid), one on each
   * side of an opening as wide as the Zone, as a rule: it is all of them then, with lots: each as covered.js cutByCovers has a part of a face.
   */
  _addLots({ s, face }, of, lay, at) {
    const { plane, gentle } = face.flat, cells = cellsOf(allOf(of.piece), [...(of.gaps ?? []), ...(of.slots ?? [])]), lots = [];
    allOf(of.piece).forEach(({ outline, holes }, i) => {
      const q = middle(of, { outline, holes, own: [] }), its = gentle && { outline: lay(outline), holes: holes.map(lay) }, on3 = gentle && gentle.tris.filter(({ at: [a, b, e] }) => inPiece(its, [(a[0] + b[0] + e[0]) / 3, (a[1] + b[1] + e[1]) / 3])).map((t) => t.f);
      const f = !gentle ? wholeFace(s, at(q), face.normal) : on3.length ? gentleFace(s, on3) : null;
      if (!f?.flat || lots.some((x) => x.ids[0] === f.ids[0])) return;
      const on = layerOf(f.flat.plane, plane), { gaps, ...sizes } = openingsAt(of, q);
      lots.push({ ...f, ...sizes, flat: { plane, area: f.area, edges: on(f.flat.edges), tris: on(f.flat.tris), gentle }, gaps: gaps.map((g) => Object.assign(lay(g), { of: g.of, holes: g.holes.map(lay) })), piece: { outline: lay(outline), holes: holes.map(lay) }, at: lay([q])[0], cell: cells[i] });
    });
    if (lots.length < 2 || !lots.some((x) => x.id === face.id)) return;
    this._inLots(face, lots, of.slots?.map(lay));
  }

  /** A flat face made all of these lots (parts of one: covered.js cutByCovers), on its plane. slots: what is between them that is no opening (facecut.js slotsBetween). */
  _inLots(face, lots, slots = null) {
    const { plane } = face.flat, { gentle } = lots[0].flat;
    const all = (k) => lots.flatMap((x) => x[k]), sum = (k) => lots.reduce((t, x) => t + x[k], 0), ids = all('ids').sort((a, b) => a - b);
    Object.assign(face, { ids, id: ids[0], area: sum('area'), openings: sum('openings'), opens: all('opens'), gaps: all('gaps'), border: all('border'), flat: { plane, area: sum('area'), edges: lots.flatMap((x) => x.flat.edges), tris: lots.flatMap((x) => x.flat.tris), gentle } });
    for (const x of lots) Object.assign(x, { id: face.id, whole: face });
    Object.defineProperty(face, 'lots', { value: lots });   // (not handed on to what is made of it)
    if (slots?.length) for (const x of [face, ...lots]) x.slots = slots;
  }

  /** A face of an Element just found (r) with those a slot divided from it (_findHalves): all of them, as lots. */
  _addHalves(r) {
    const { x, s, c, face } = r, all = this._halves.get(x.meshes), groups = face.flat && all?.filter((g) => !g.curved);
    if (all && this._addCurved(r, all.filter((g) => g.curved))) return;
    if (!groups?.length) return;
    const its = new Map([[face.id, face]]), N = normalOf(face.flat.plane);
    const at = groups.map((g) => g.map(({ p, n }) => { const q = this._from.toScene(x.model, p, n); return dot(arr(q.n), N) > (face.flat.gentle ? GENTLY : 0.999) ? wholeFace(s, arr(q.p.sub(c)), N) : null; }).filter((f) => f?.flat));
    for (let k = -1; k < its.size;) { k = its.size; for (const g of at) if (g.some((f) => its.has(f.id))) for (const f of g) if (!its.has(f.id)) its.set(f.id, f); }
    if (its.size < 2) return;
    // (one of them gentle: all of them, on one level plane)
    const found = [...its.values()].sort((a, b) => a.id - b.id), isGentle = found.some((f) => f.flat.gentle), list = isGentle ? found.map((f) => (f.flat.gentle ? f : gentleFace(s, f.ids))) : found;
    if (isGentle && !face.flat.gentle) Object.assign(face, list.find((f) => f.id === face.id));
    const { plane } = face.flat, gentle = isGentle ? new Gentle(s, list.flatMap((f) => f.ids), plane) : undefined, lots = list.map((f) => {
      const lay = (q) => to2(plane, to3(f.flat.plane, q)), on = layerOf(f.flat.plane, plane);
      const flat = { plane, area: f.flat.area, edges: on(f.flat.edges), tris: on(f.flat.tris), gentle }, all = new Regions(flat.edges.map((v) => [[v[0], v[1]], [v[2], v[3]]])), [{ outline, holes }] = all.join((r) => inFace(flat, r.mid)).sort((a, b) => b.area - a.area);
      return { ...f, flat, gaps: f.gaps.map((g) => Object.assign(g.map(lay), { of: gentle ? g.of ?? sizeOn(flat, g.map(lay)) : Math.abs(ringArea(g)), holes: [] })), piece: { outline, holes }, at: middle({ flat }, { outline, holes, own: [] }) };
    });
    // (one in a hole of another, a slot all round it: that is not open there)
    for (const y of lots) y.gaps.forEach((g, i) => {
      const in_ = lots.filter((o) => o !== y && inRing(o.at, g)), less = in_.reduce((t, o) => t + (gentle ? sizeOn(o.flat, o.piece.outline) : ringArea(o.piece.outline)), 0);
      if (!in_.length) return;
      g.holes = in_.map((o) => [...o.piece.outline].reverse());
      g.of -= less;
      y.opens = y.opens.map((o, k) => (k === i ? { ...o, area: g.of, of: g.of } : o));
      y.openings -= less;
    });
    const slots = slotsBetween(lots.map((y) => y.piece)), cells = cellsOf(lots.map((y) => y.piece), [...lots.flatMap((y) => y.gaps), ...slots]);
    lots.forEach((y, i) => { y.cell = cells[i]; });
    this._inLots(face, lots, slots);
  }

  /** The same for one of the halves of a curved face, which may be flat itself (a few strips of an IFC's): r has all of them then, and true is returned. */
  _addCurved(r, groups) {
    const { x, s, c, face } = r, its = new Map();
    const at = groups.map((g) => g.map(({ p, n }) => { const q = this._from.toScene(x.model, p, n); return wholeFace(s, arr(q.p.sub(c)), arr(q.n), { few: true }); }).filter(Boolean));
    for (let k = -1; k < its.size;) { k = its.size; for (const g of at) if (g.some((f) => its.has(f.id) || f.ids.includes(face.id))) for (const f of g) if (!its.has(f.id)) its.set(f.id, f); }
    if (its.size < 2) return false;
    const lots = [...its.values()].sort((a, b) => a.id - b.id);
    r.face = inHalves(s, curvedHalves(s, lots.map((f) => f.ids)), lots[0].id);
    return true;
  }

  /** Which of the halves of the curved face found (r) is at a point, facing so ([x, y, z] about the solid's middle), or straight in front of or behind it; -1: none. (An Element's half may be a few strips; on a Part each of those is one: sidesOf.) */
  _halfAt({ s, face }, q, n) {
    for (const way of [n, n.map((v) => -v)]) { const f = wholeFace(s, q, way, { reach: REACH, few: !this._links.has(face) }), ids = new Set(f?.ids), i = face.halves.findIndex((h) => h.ids.some((k) => ids.has(k))); if (i >= 0) return i; }
    return -1;
  }

  /** The same for an Area: the one it is found in (t: _where's r and spot). */
  _halfOf(a, { r, spot }) { const { p, n } = this._from.toScene(r.x.of?.model ?? r.x.model, a.p, (spot ?? a).n); return this._halfAt(r, arr((spot?.p ?? p).clone().sub(r.c)), arr(n)); }

  /** All of the side of a Part's curved face that one of its halves is on; that half itself of an Element's. */
  _sideOf({ s, face }, half) {
    const links = this._links.get(face), i = face.halves.indexOf(half);
    return links ? this._halvesAsOne(s, face, face.halves.flatMap((_, k) => (links.lots[k].side === links.lots[i].side ? [k] : []))) : half;
  }

  /** Some halves of a curved face (which, in order) as one, kept with them; the face itself for all, one for one. */
  _halvesAsOne(s, face, which) {
    const { halves } = face;
    if (which.length === halves.length) return face;
    if (which.length === 1) return halves[which[0]];
    const kept = this._unions.get(halves) ?? new Map(), key = which.join();
    if (!kept.has(key)) kept.set(key, inHalves(s, which.map((i) => halves[i]), face.id));
    this._unions.set(halves, kept);
    return kept.get(key);
  }

  /** A curve remembered (_remember) laid into the solid r ({ s, c }) of an Element, or of a Part of it, as it stands now: faces.js curveOf. */
  _curveIn(r, was, model) {
    const kept = this._curves.get(was);
    if (kept?.s === r.s) return kept.curve;
    const put = this._putBy(was), curve = curveOf(was.s, was.ids, (q) => arr(this._from.toScene(model, put(q), XYZ[2]).p.sub(r.c)));
    this._curves.set(was, { s: r.s, curve });
    return curve;
  }

  /**
   * Which other halves of its curved face (t.r) an Area has beside the one it is found in (i), as besides (_lay) of a flat one: with what it was known, those that are mostly of
   * that, and one all in what the face has more now, when it has every other (on a Part: when it faces one it has over a slot); else those it has a point in (also). Never one another Area is found in. isOthers(k): that.
   * t.sizes: of each that is not another's how much was its and how much was of the face, but not its (m²), where that is known; one it has a point in is all its.
   */
  _halvesOf(a, t, i, isOthers) {
    const { s, c, face } = t.r, { model } = hostOf(t.on), known = this._were.get(a.id), were = known?.curve && known.p === a.p && known.also === (a.also ?? null) ? known : null;
    const links = this._links.get(face), e = hostOf(t.on), had = links && known?.on !== this._id(e.meshes) ? this._hadIn.get(a.id)?.get(this._versionOf(e)) : null;
    if (!links && this._back.get(a) === e.meshes) return [];   // (it was on that one only, in this very shape)
    const points = (had ?? a.also ?? []).map((q) => arr(this._from.toScene(model, q, a.n).p.sub(c))), has = (k) => points.some((q) => face.halves[k].ids.some((f) => onTriangle(s, f, q)));
    const others = face.halves.map((_, k) => k).filter((k) => k !== i), free = others.filter((k) => !isOthers(k));
    if (!were || had) return free.filter(has);   // (had: back in a Version it was in, as by Undo of Replace)
    const m2 = (k, was) => lyingOn(s, face.halves[k].ids, this._curveIn(t.r, was, model)).area, size = t.sizes = new Map(free.map((k) => { const its = m2(k, were.curve); return [k, { its, not: were.curveOf ? m2(k, were.curveOf) - its : 0 }]; }));
    for (const k of free) if (has(k)) size.set(k, { its: Infinity, not: 0 });
    const mine = free.filter((k) => { const { its, not } = size.get(k); return its > LEAST && its >= not; }), more = free.filter((k) => !mine.includes(k) && size.get(k).its <= LEAST && size.get(k).not <= LEAST);
    if (!links) return more.length && others.every((k) => mine.includes(k) || more.includes(k)) ? others : mine;
    // (of a Part's only what faces one it has: the Zone reaches over the slot now; where no slot divides it there is none)
    const out = [i, ...mine], { isBeside } = links;
    if (!isBeside) return mine;
    for (const x of out) for (const k of more) if (!out.includes(k) && isBeside(x, k)) out.push(k);
    return out.slice(1);
  }

  /**
   * What an Area has of its curved face in halves: { base: those as one, its: which, also: its points in the others (areas.js), or null, own: on a Part with those, a point in the one it stands on }; null for none. at: _lay's.
   * On a Part it has all of a side it is on, but what another of its type has there: two are on one side in a file from before issue 83, when a click took only what hangs together by
   * the same points; each keeps that, with its kg. Of a side it is not found on it has nothing when more of that (without what another has) was not its.
   */
  _onHalves(a, t, at) {
    const { s, c, face } = t.r, { model } = hostOf(t.on);
    const half = (b, u) => (u.half ??= this._halfOf(b, u)), i = half(a, t);
    if (i < 0) return null;
    const links = this._links.get(face), all = [...at].filter(([b, u]) => b.type === a.type && u.on === t.on && u.r.face.id === face.id);
    const hasOf = (b, u) => (u.has ??= half(b, u) < 0 ? [] : [half(b, u), ...this._halvesOf(b, u, half(b, u), (k) => all.some(([d, w]) => d !== b && half(d, w) === k))]);
    let its = [...hasOf(a, t)], more = its.slice(1);
    if (links) {
      const sideOf = (k) => links.lots[k].side, sideIn = (list, k) => list.some((x) => sideOf(x) === sideOf(k)), isSaid = (list, k) => list.some((x) => sideOf(x) === sideOf(k) && links.lots[x].half === links.lots[k].half), which = face.halves.map((_, k) => k), known = [i];
      /** hasOf without the sides that were more no one's than its. */
      const ofSides = (b, u) => (u.sides ??= hasOf(b, u).filter((k) => {
        const free = which.filter((x) => sideOf(x) === sideOf(k) && !all.some(([d, w]) => d !== b && hasOf(d, w).includes(x))), m2 = (what) => free.reduce((n, x) => n + (u.sizes?.get(x)?.[what] ?? 0), 0);
        return sideOf(k) === sideOf(half(b, u)) || m2('its') >= m2('not');
      }));
      // each is one's: who is found there, or else has it, or else is on its side
      const ownerOf = (k) => (all.find(([b, u]) => half(b, u) === k) ?? all.find(([b, u]) => ofSides(b, u).includes(k)) ?? all.find(([b, u]) => sideIn(ofSides(b, u), k)))?.[0];
      its = which.filter((k) => k === i || ownerOf(k) === a);
      // its points, those needed to find the same in a file opened again: one says all of its side, where no other is, as far as that is on one half of the Element's face (which is
      // found in halves only by a point in each)
      more = its.filter((k) => { if (k === i || (isSaid(known, k) && !all.some(([b, u]) => b !== a && sideIn(ofSides(b, u), k)))) return false; known.push(k); return true; });
    }
    its.sort((x, y) => x - y);
    more.sort((x, y) => x - y);
    const had = (a.also ?? []).map((q) => ({ q, at: arr(this._from.toScene(model, q, a.n).p.sub(c)) }));
    const pointIn = (k) => this._from.toOwn(model, new THREE.Vector3(...this._middleOf(s, face.halves[k].ids).q).add(c), UP).p, also = more.map((k) => had.find((x) => face.halves[k].ids.some((f) => onTriangle(s, f, x.at)))?.q ?? pointIn(k));
    return { base: this._halvesAsOne(s, face, its), its, own: links && also.length ? pointIn(i) : null, also: !also.length ? null : also.length === a.also?.length && also.every((q, k) => q === a.also[k]) ? a.also : also };
  }

  /** The middle of the biggest of some triangles of a solid, and the way it faces: { q, n }. */
  _middleOf(s, ids) {
    let best = null, most = -1;
    for (const f of ids) {
      const [a, b, d] = [0, 1, 2].map((k) => AXES.map((i) => s.p[3 * s.t[3 * f + k] + i])), u = b.map((v, i) => v - a[i]), w = d.map((v, i) => v - a[i]), m = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...m);
      if (l > most) { most = l; best = { q: a.map((v, i) => (v + b[i] + d[i]) / 3), n: m.map((v) => v / l) }; }
    }
    return best;
  }

  /**
   * Which faces of an Element were one face of it until a slot in a newer Version went right through it (curved ones: _findCurved): those in one plane that lie in the face an
   * Area was on in the Version before (_were), or that it has a point in (also: of a file opened again). They are one still, in lots (_addHalves), so
   * its Areas go on in all of them. A slab that was two halves from the start stays two faces: no Area was ever on both.
   */
  _findHalves(list) {
    const { element, toScene, toOwn } = this._from;
    for (const a of list) {
      const e = element(a.on), were = this._were.get(a.id);
      if (!e?.meshes.length || this._asked.get(a) === e.meshes) continue;
      this._asked.set(a, e.meshes);
      const shape = shapeOf(e), alone = this._alone.get(a) ?? new Set();
      this._alone.set(a, alone);
      const place = `${e.key}\n${shape}\n${this.middleOf(e, toOwn).map((v) => rounded(v, 1e4))}`, seen = this._halvesSeen.get(place);
      if (seen && !this._halves.has(e.meshes)) this._setHalves(e, seen);
      if (!a.also && alone.has(shape)) { this._back.set(a, e.meshes); continue; }   // (back in a Version it was in, as by Undo of Replace)
      alone.add(shape);   // until halves of it are found, below
      if (!a.also && (!were || were.on === this._id(e.meshes))) continue;
      const t = this._where(a, e, toScene);
      // (a few strips left of an IFC's curve are flat, its other points are in no plane with them)
      const isRound = t && !t.r.face.flat?.gentle && !were?.top && (were?.curve || !t.r.face.flat || (!were && a.also.some((q) => { const { plane } = t.r.face.flat; return Math.abs(dot(arr(toScene(e.model, q, a.n).p.sub(t.r.c)).map((v, i) => v - plane.origin[i]), normalOf(plane))) > FRONT; })));
      if (isRound) { if (this._findCurved(a, e, were, t)) { alone.delete(shape); this._halvesSeen.set(place, (this._halves.get(e.meshes) ?? []).filter((g) => g.curved)); } continue; }
      if (!t) continue;
      const { s, c, face, side } = t.r, { plane } = face.flat, n = normalOf(plane), lay = (q) => to2(plane, arr(toScene(e.model, q, a.n).p.sub(c)));
      const was = were?.all ?? were?.base ?? were?.border, old = was ? this._borderOf(was).map((l) => l.map(lay)) : null, points = [...(a.also ?? []), ...(old ? [] : (were?.spots ?? []).map((x) => x.p))].map(lay);
      if (!old && !points.length) continue;
      const box = boxOf([...(old?.flat() ?? []), ...points]), mine = new Set(face.ids), halves = [];
      const isGentle = !!(face.flat.gentle || were?.top);
      for (const f of isGentle ? this._besideGentle(t.r, were?.top, e.model, (a.also ?? []).map((q) => arr(toScene(e.model, q, a.n).p.sub(c)))) : this._facing({ s, c }, _p.set(...to3(plane, [0, 0])).add(c).clone(), V3(n), FRONT)) {
        if (mine.has(f.f) || apart(box, boxOf(f.at.map((q) => to2(plane, q))), 0)) continue;
        const other = wholeFace(s, f.mid, n);
        if (!other?.flat || other.ids.some((k) => mine.has(k))) { mine.add(f.f); continue; }
        for (const k of other.ids) mine.add(k);
        const from = other.flat.plane, on = (q) => to2(from, to3(plane, q)), edges = old?.map((l) => l.map(on));
        const isHalf = points.some((q) => inFace(other.flat, on(q))) || (edges && coveredArea(other, { lines: edges, has: (q) => isBetween(edges, q) }) > Math.max(LEAST, other.area / 2));
        if (isHalf) halves.push(f.mid);
      }
      if (!halves.length) continue;
      alone.delete(shape);
      const N = V3(n), own = (q) => toOwn(e.model, V3(q).add(c), N), first = isGentle ? { mid: this._middleOf(s, face.ids).q } : this._facing({ s, c }, _p.set(...to3(plane, [0, 0])).add(c).clone(), N, FRONT).filter((f) => face.ids.includes(f.f)).reduce((x, y) => (x && x.size >= y.size ? x : y), null);
      this._setHalves(e, [...(this._halves.get(e.meshes) ?? []), [first.mid, ...halves].map(own)]);
    }
  }

  /** For _findHalves: the triangles that lie as a gentle face found (r) does on what it was (top: _remember's, or null), or that have one of some points (about the solid's middle): as _facing's. */
  _besideGentle(r, top, model, points) {
    const { s, face } = r, curve = top && this._curveIn(r, top, model), its = curve && lyingOn(s, face.ids, curve), mine = new Set(face.ids), out = [];
    for (let f = 0; f < s.t.length / 3; f++) {
      if (mine.has(f)) continue;
      const on = its?.area ? lyingOn(s, [f], curve) : null;
      if (!(on?.area > 0 && Math.abs(on.off - its.off) < 0.01) && !points.some((q) => onTriangle(s, f, q))) continue;
      const at = [0, 1, 2].map((k) => AXES.map((i) => s.p[3 * s.t[3 * f + k] + i]));
      out.push({ f, at, mid: AXES.map((i) => (at[0][i] + at[1][i] + at[2][i]) / 3) });
    }
    return out;
  }

  /**
   * _findHalves for an Area (a) on a curved face, or on a few flat strips left of one (t: where it is, were: what it was): the other faces that lie on what that was, mostly, or that it
   * has a point in, and as far in front of it as its own, everywhere (a column that is thicker now, but not one that is square). Two halves lie beside each other: one that is in front of
   * or behind another is a layer of its own, or a pipe's inside. Returns whether there are any.
   */
  _findCurved(a, e, were, t) {
    const { toScene, toOwn } = this._from, { s, c, face } = t.r, was = were?.curveAll ?? were?.curveOf ?? were?.curve, curve = was ? this._curveIn(t.r, was, e.model) : null;
    const points = (a.also ?? []).map((q) => arr(toScene(e.model, q, a.n).p.sub(c)));
    if (!curve && !points.length) return false;
    const spot = this._middleOf(s, face.ids), own = face.halves?.[this._halfOf(a, t)] ?? (face.flat ? wholeFace(s, spot.q, spot.n, { few: true }) : null) ?? face, seen = new Set(own.ids), found = [];
    // (a point is on the triangles nearest to it: a thin half has its end within a millimetre, a pipe its inside)
    const all = Array.from({ length: s.t.length / 3 }, (_, f) => f), hits = new Set(points.flatMap((q) => [1e-5, 1e-4, 1e-3].map((tol) => all.filter((f) => onTriangle(s, f, q, null, tol))).find((l) => l.length) ?? []));
    for (const f of all) {
      if (seen.has(f) || !(hits.has(f) || (curve && lyingOn(s, [f], curve).area > 0))) continue;
      const { q, n } = this._middleOf(s, [f]), other = wholeFace(s, q, n, { few: true });
      seen.add(f);
      if (!other || other.ids.some((k) => seen.has(k) && k !== f)) continue;
      for (const k of other.ids) seen.add(k);
      found.push({ face: other, curve: curveOf(s, other.ids), has: other.ids.some((k) => hits.has(k)) });
    }
    if (!found.length) return false;
    const mine = curveOf(s, own.ids), at = curve && lyingOn(s, own.ids, curve), halves = [];
    const isEven = (on, { sag }) => on.uneven < 2 * Math.max(curve.sag, sag) + FRONT;   // on another curve about the same middle
    for (const x of found) {
      const its = curve && lyingOn(s, x.face.ids, curve);
      x.off = its && at.area ? Math.abs(its.off - at.off) : 0;
      // (a point it had may lie on the end of a half now; drawn with other strips a curve is nearer to the round, or farther)
      x.isIt = mine.way * x.curve.way >= 0 && (!its ? x.has : its.area > LEAST && (x.has || (its.area > x.face.area / 2 && isEven(at, mine) && isEven(its, x.curve) && x.off < Math.abs(mine.sag - x.curve.sag) + FRONT)));
    }
    const isBeside = (x, y) => lyingOn(s, x.face.ids, y.curve, 0).area < x.face.area / 2 && lyingOn(s, y.face.ids, x.curve, 0).area < y.face.area / 2;
    for (const x of found.filter((y) => y.isIt).sort((y, z) => y.off - z.off || z.has - y.has)) if ([{ face: own, curve: mine }, ...halves].every((y) => isBeside(x, y))) halves.push(x);
    if (!halves.length) return false;
    if (face.halves && halves.every((h) => face.ids.includes(h.face.id))) return true;   // (known, by another Area on it)
    const N = [own, ...halves.map((h) => h.face)].map((h) => { const { q, n } = this._middleOf(s, h.ids); return toOwn(e.model, new THREE.Vector3(...q).add(c), V3(n)); });
    this._setHalves(e, [...(this._halves.get(e.meshes) ?? []), Object.assign(N, { curved: true })]);
    return true;
  }

  /** Which faces of an Element are one (_halves): those found on it are asked for anew. */
  _setHalves(e, groups) {
    this._halves.set(e.meshes, groups);
    for (const x of [e, ...(e.parts ?? [])]) { const kept = this._kept(x); if (kept) kept.faces.length = 0; }
  }

  /** An Element as its File has it, where it is there, and the Zones, as a text: the same when that Version is back. */
  _versionOf(e) {
    const zones = JSON.stringify(this.zonesOf(e, new THREE.Vector3())), kept = this._versionKeys.get(e.meshes);
    if (kept?.zones === zones) return kept.key;
    const key = `${shapeOf(e)}\n${this.middleOf(e, this._from.toOwn).map((v) => rounded(v, 1e4))}\n${zones}`;
    this._versionKeys.set(e.meshes, { zones, key });
    return key;
  }

  /** An Element or Part where it is and as it is, as a text: another when a slot was found in it. */
  _sigOf(x) { return `${placeOf(x)}|${this._halves.get(hostOf(x).meshes)?.length ?? ''}`; }

  /** The same for a curved one, or a strip of one: of what its Element's face has in the Zone (its: _zoned's), each lot with the openings that it borders most, of the side that borders them most. Of several lots it is all of those, as halves of its own: an Area has those that were its (_onHalves). */
  _openCurved(r, host, its) {
    const { s, face } = r, d = [0, 1, 2].map((i) => r.c.getComponent(i) - host.c.getComponent(i)), at = (v) => [0, 1, 2].map((i) => s.p[3 * v + i] + d[i]);
    const all = its.face.ids.map((_, i) => i), found = sidesOf(its.s, all), from = new Set(its.from);
    // (on the Part it may go on past the Element's face, over what is narrower there: it stays what it is on the Part)
    const isPast = face.ids.some((k) => !from.has(k)), isMore = isPast && found.every((x) => x.lot === found[0].lot), lots = isMore ? [all] : found.map((x) => x.ids);
    if (face.flat && !host.face.halves && (isMore || !found.some((x) => x.curved))) return;   // (all there is of it in the Zone is no curve)
    const f = face.ids[0], q = [0, 1, 2].map((i) => [0, 1, 2].reduce((t, k) => t + at(s.t[3 * f + k])[i], 0) / 3);
    const mine = lots.length < 2 ? 0 : lots.findIndex((ids) => ids.some((g) => onTriangle(its.s, g, q)));
    // (the same of a flat one that is bigger than the side it is on)
    if (face.flat && !host.face.halves && isPast && (mine < 0 || curvedFace(its.s, found.flatMap((x) => (x.side === found[mine].side ? x.ids : []))).area < face.area)) return;
    const borders = lots.map((ids) => curvedFace(its.s, ids).border), long = (ring) => borders.map((b) => alongBorder(ring, b));
    const of = its.face.opens.map((o, i) => {
      if (lots.length < 2) return { o, lot: 0 };
      const l = long(its.face.rings[i]), ofSide = found.map((x) => found.reduce((t, y, k) => (y.side === x.side ? t + l[k] : t), 0)), most = Math.max(...ofSide), there = l.map((v, k) => (ofSide[k] === most ? v : -1));
      return { o, lot: there.indexOf(Math.max(...there)) };
    });
    const setOpen = (x, lot) => { const own = of.filter((h) => h.lot === lot); Object.assign(x, { opens: own.map((h) => h.o), openings: own.reduce((t, h) => t + h.o.area, 0) }); };
    if (lots.length < 2 || mine < 0) { setOpen(face, mine); return; }
    const halves = curvedHalves(s, lots.map((ids) => ids.map((j) => its.from[j])));
    halves.forEach((h, k) => { setOpen(h, k); h.rings = []; });
    r.face = inHalves(s, halves, Math.min(...halves.map((h) => h.id)));
    if (host.face.halves) for (const x of found) { const { q } = this._middleOf(its.s, x.ids); x.half = host.face.halves.findIndex((h) => h.ids.some((k) => onTriangle(host.s, k, q))); }
    const sides = [...new Set(found.map((x) => x.side))], whole = sides.map((side) => found.flatMap((x) => (x.side === side ? x.ids : []))), isFacing = host.face.halves ? this._facingLots(host, its, whole.map((ids) => curvedFace(its.s, ids).border), sides.map((side) => new Set(found.filter((x) => x.side === side).map((x) => x.half)))) : null;
    this._links.set(r.face, { lots: found, isBeside: isFacing && ((x, y) => isFacing(sides.indexOf(found[x].side), sides.indexOf(found[y].side))) });
  }

  /**
   * Which sides (borders: of each) of a Part's curved face (its: _zoned's), its Element's being in halves (host; of: which of them each is on, a Set), face each other over a slot with no other Zone between: (a, b) => whether. Those of one
   * half, on both sides of an opening as wide as the Zone, do not; and of those only the one nearest to that of another half does, when that is the nearest to it too.
   */
  _facingLots(host, { zone }, borders, of) {
    const ways = new Map(), isOnOne = (a, b) => [...of[a]].some((h) => of[b].has(h));
    /** The shortest way from one to another: { d, p, q }. */
    const way = (a, b) => {
      const key = `${Math.min(a, b)},${Math.max(a, b)}`;
      if (!ways.has(key)) { let best = { d: Infinity }; for (const [p] of borders[a]) for (const [q] of borders[b]) { const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (d < best.d) best = { d, p, q }; } ways.set(key, best); }
      return ways.get(key);
    };
    const isNearest = (a, b) => of.every((_, k) => !isOnOne(k, b) || way(a, k).d >= way(a, b).d), zones = this.zonesOf(host.x, host.c), zoneAt = (q) => zones.find((z) => z.cells.some((cell) => cell.every(({ n, d }) => dot(n, q) <= d)))?.id ?? '';
    return (a, b) => { const { p, q } = way(a, b); return !isOnOne(a, b) && isNearest(a, b) && isNearest(b, a) && Array.from({ length: STEPS }, (_, i) => (i + 0.5) / STEPS).every((t) => zoneAt(p.map((v, i) => v + t * (q[i] - v))) === zone); };
  }

  /** The edges and the triangles a Part has in a plane (about c), or on the gentle face (gentle.js) laid on it, facing as it does: zonecut.js splitFlat's part. */
  _lying(part, plane, c, gentle = null) {
    const tris = [], edges = new OuterEdges();
    for (const m of part.meshes) {
      const { index, count, u, v, n } = onPlane(m, part.offset, c, plane);
      for (let k = 0; k + 2 < count; k += 3) {
        const at = [0, 1, 2].map((j) => 3 * (index ? index[k + j] : k + j));
        if (at.some((i) => (gentle ? n(i) < gentle.low - FRONT || n(i) > gentle.high + FRONT : Math.abs(n(i)) > 1.01 * FRONT))) continue;   // as even as a flat face is (sketch.js faceOf)
        const [a, b, d] = at.map((i) => [u(i), v(i)]);
        if (!((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]) > 1e-12)) continue;   // none, or its back
        if (gentle && [a, b, d].some((q, k) => Math.abs(n(at[k]) - gentle.rise(q)) > 1.01 * FRONT)) continue;
        tris.push([a, b, d]);
        edges.add([a, b, d]);
      }
    }
    // (a point asked for may lie right on the line between two triangles, by rounding outside of both)
    const boxes = tris.map(boxOf), isLeft = (p, a, b) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= -HAIR * Math.hypot(b[0] - a[0], b[1] - a[1]);
    return {
      id: part.zone ?? '', lines: edges.list,
      has: (q) => tris.some(([a, b, d], i) => { const x = boxes[i]; return q[0] >= x[0] - HAIR && q[0] <= x[2] + HAIR && q[1] >= x[1] - HAIR && q[1] <= x[3] + HAIR && isLeft(q, a, b) && isLeft(q, b, d) && isLeft(q, d, a); }),
    };
  }

  /**
   * What the Zones divide a face into (the face found on an Element that is cut: { x, s, c, face,
   * side }): [{ zone: the id, '' for none, on: that Part, x, s: what face.ids are of, face }], all
   * about c, from: which triangles of that Part a curved one's are; null when its Element is not cut. Kept with the face.
   */
  _zoned({ x: e, s, c, face }) {
    if (!e.parts || e.part) return null;
    const kept = this._zones.get(face);
    if (kept?.parts === e.parts) return kept.list;
    const zones = this.zonesOf(e, c), partOf = new Map(e.parts.map((p) => [p.zone ?? '', p]));
    let list;
    if (face.flat) {
      list = splitFlat(face, e.parts.map((p) => this._lying(p, face.flat.plane, c, face.flat.gentle)), zones).map((r) => ({ zone: r.id, on: partOf.get(r.id), x: e, s, face: r.face }));
    } else {
      list = [];
      for (const p of e.parts) {
        const { s: k, c: at } = this._solid(p), d = [0, 1, 2].map((i) => at.getComponent(i) - c.getComponent(i)), ids = trianglesOn(s, face.ids, k, d);
        if (!ids.length) continue;
        const solid = pickTriangles(k, ids, d);
        list.push({ zone: p.zone ?? '', on: p, x: p, s: solid, from: ids, face: { ...curvedFace(solid, ids.map((_, i) => i)), id: face.id } });
      }
      addUp(list, face);
      // its holes: a Zone goes through one as it goes through the face
      const here = zones.filter((z) => list.some((r) => r.zone === z.id)), big = list.reduce((a, b) => (b.face.area > a.face.area ? b : a), list[0]), opens = new Map(list.map((r) => [r, []]));
      face.rings.forEach((ring, i) => {
        const shares = ringShares(ring, here), { area, of } = face.opens[i], k = area / shares.reduce((t, h) => t + h.area, 0);
        for (const h of shares) opens.get(list.find((r) => r.zone === h.id) ?? big)?.push({ area: k * h.area, of, ring });
      });
      for (const [r, o] of opens) Object.assign(r.face, { opens: o.map(({ area, of }) => ({ area, of })), rings: o.map((h) => h.ring), openings: o.reduce((t, h) => t + h.area, 0) });
    }
    this._zones.set(face, { parts: e.parts, list });
    return list;
  }

  /** What the Zones divide the face marked (target's answer, on an Element) into, as _zoned; null when they do not; quick: undefined when that is not worked out yet. */
  zonesOn(t, quick = false) {
    if (!t.face || t.x.part || !t.x.parts) return null;
    if (quick && this._zones.get(t.face)?.parts !== t.x.parts) return undefined;
    return this._zoned(t);
  }

  _id(o) {
    if (!this._ids.has(o)) this._ids.set(o, ++this._lastId);
    return this._ids.get(o);
  }

  /** An Element's box laid on a plane about c: [x0, y0, x1, y1]. */
  _extent(e, plane, c) {
    const { min, max } = e.box0, out = [Infinity, Infinity, -Infinity, -Infinity];
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
      const [a, b] = to2(plane, [x - c.x, y - c.y, z - c.z]);
      out[0] = Math.min(out[0], a - FRONT); out[1] = Math.min(out[1], b - FRONT); out[2] = Math.max(out[2], a + FRONT); out[3] = Math.max(out[3], b + FRONT);
    }
    return out;
  }

  /** The bodies (split.js bodiesOf) the Element of x is made of, with its solid and the middle that is about: { s, c, list: [{ ids: its triangles, box }, ...] }. */
  _bodies(x) {
    const r = this._solid(hostOf(x));
    r.bodies ??= bodiesOf(r.s).map((ids) => {
      const box = new THREE.Box3();
      for (const f of ids) for (let j = 0; j < 3; j++) box.expandByPoint(_p.fromArray(r.s.p, 3 * r.s.t[3 * f + j]));
      return { ids, box };
    });
    return { s: r.s, c: r.c, list: r.bodies };
  }

  /**
   * What the other bodies of its own Element cover of the flat face found on x (a footing, where its pier stands on it), within near of it, as _against has the
   * other Elements: covers. A body covers nothing where the face is its own: what goes on from the face's edge and leans over it is no cover, nor is the other
   * side of a groove.
   */
  _ownCovers({ x, c, face, side }, near) {
    const { s, c: at, list } = this._bodies(x);
    if (list.length < 2) return [];
    const { plane, gentle, tris: flat } = face.flat, far = reachOf(near), n = normalOf(plane), reach = this._box(face), d = AXES.map((k) => at.getComponent(k) - c.getComponent(k));
    const around = new THREE.Box3();
    for (const a of [reach[0], reach[2]]) for (const b of [reach[1], reach[3]]) for (const h of gentle ? [gentle.low, gentle.high] : [0]) around.expandByPoint(_p.fromArray(to3(plane, [a, b]).map((v, k) => v + h * n[k] - d[k])));
    around.expandByScalar(far + FRONT);
    const beside = list.filter((b) => b.box.intersectsBox(around));
    // a corner on the plane, and how far in front of it
    const laid = new Map(), lay = (i) => {
      if (!laid.has(i)) { const q = AXES.map((k) => s.p[3 * i + k] + d[k]); laid.set(i, [...to2(plane, q), side * dot(AXES.map((k) => q[k] - plane.origin[k]), n)]); }
      return laid.get(i);
    };
    const order = side < 0 ? [0, 2, 1] : [0, 1, 2], bodies = [];
    if (beside.length < 2) return [];
    for (const { ids } of beside) {
      const box = [Infinity, Infinity, -Infinity, -Infinity];
      let tris = [];
      for (const f of ids) {
        const [u, v, w] = order.map((j) => lay(s.t[3 * f + j])), its = boxOf([u, v, w]);
        box.forEach((was, i) => { box[i] = i < 2 ? Math.min(was, its[i] - FRONT) : Math.max(was, its[i] + FRONT); });
        if (!apart(its, reach, 0)) tris.push(...u, ...v, ...w);
      }
      if (!tris.length) continue;
      if (gentle) tris = gentle.over(tris, far, side);   // as far as they are in front of the face itself
      // what of it is in the face's plane and looks the same way
      const own = [];
      for (let i = 0; i < tris.length; i += 9) {
        const T = [[tris[i], tris[i + 1]], [tris[i + 3], tris[i + 4]], [tris[i + 6], tris[i + 7]]];
        if (Math.max(Math.abs(tris[i + 2]), Math.abs(tris[i + 5]), Math.abs(tris[i + 8])) <= 1.01 * FRONT && ringArea(T) > 0) own.push(T);
      }
      bodies.push({ ids, tris, box, isOwn: (q) => own.some((T) => inRing(q, T)) });
    }
    if (bodies.length < 2) return [];
    // whose the face is, by where it is (it may be a Part's); where a Zone cut through a body it is no body's, and nothing covers that
    const spots = flat.filter((_, i) => i % Math.ceil(flat.length / ASKED) === 0).map((t) => [(t[0] + t[2] + t[4]) / 3, (t[1] + t[3] + t[5]) / 3]);
    if (!spots.every((q) => bodies.some((b) => b.isOwn(q)))) return [];
    const isAllIts = (ids) => { const its = new Set(ids); return !x.part && face.ids.every((f) => its.has(f)); };   // (a Part's: told by isOwn alone)
    return bodies.filter((b) => !isAllIts(b.ids)).map(({ tris, box, isOwn }) => {
      const cover = coverOf(Float64Array.from(tris), near, { box, isDeep: true });
      return { ...cover, e: hostOf(x), has: (q) => cover.has(q) && !isOwn(q) };
    });
  }

  /** What covers some of the flat face found on x, within near of it: the Elements (of any File, shown or not), and the other bodies of its own: covered.js covers, each with e. Kept with the face. */
  _against({ x, c, face, side }, near) {
    const key = `${near}|${this.around.now()}`, kept = this._covers.get(face);
    if (kept?.key === key) return kept.covers;
    const { plane, gentle } = face.flat, far = reachOf(near), out = [], [low, high] = !gentle ? [0, 0] : side > 0 ? [gentle.low, gentle.high] : [-gentle.high, -gentle.low];
    // the face's own extent on its plane: what stands beside it covers nothing
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [a, b] of face.flat.edges) { x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
    for (const e of this._beside({ x, c, face }, near)) {
      let tris = [], from = 0;
      const local = [];
      // the big ones first, with the page's spatial index: only what is near the face, the rest asked for where it is needed
      for (const m of [...e.meshes].sort((a, b) => !!b.geometry.boundsTree - !!a.geometry.boundsTree)) {
        const { pos, index, count, u, v, n, rows } = onPlane(m, e.offset, c, plane, side);
        const wound = isWoundOut(m.geometry, pos, index), flip = ((m.matrixWorld.determinant() < 0) === wound) !== (side < 0);   // mirrored, or the face seen from its back
        const take = (k) => {
          const i = 3 * (index ? index[k] : k), j = 3 * (index ? index[k + 1] : k + 1), l = 3 * (index ? index[k + 2] : k + 2);
          const a = u(i), b = u(j), d = u(l);
          if ((a < x0 && b < x0 && d < x0) || (a > x1 && b > x1 && d > x1)) return;
          const a2 = v(i), b2 = v(j), d2 = v(l);
          if ((a2 < y0 && b2 < y0 && d2 < y0) || (a2 > y1 && b2 > y1 && d2 > y1)) return;
          if (flip) tris.push(a, a2, n(i), d, d2, n(l), b, b2, n(j)); else tris.push(a, a2, n(i), b, b2, n(j), d, d2, n(l));
        };
        const tree = m.geometry.boundsTree;
        if (!tree) { for (let k = 0; k + 2 < count; k += 3) take(k); continue; }
        const toFace = new THREE.Matrix4().set(...rows.flat(), 0, 0, 0, 1), back = toFace.clone().invert();
        const slab = new THREE.Box3(new THREE.Vector3(x0, y0, low - FRONT), new THREE.Vector3(x1, y1, high + far)), b = new THREE.Box3();
        tree.shapecast({
          intersectsBounds: (bounds) => b.copy(bounds).applyMatrix4(toFace).intersectsBox(slab),
          intersectsTriangle: (_, i) => { take(3 * i); return false; },
        });
        local.push({ tree, back, out: wound, dir: new THREE.Vector3(0, 0, 1).transformDirection(back), size: 1 / new THREE.Vector3(0, 0, 1).applyMatrix4(back).sub(new THREE.Vector3().applyMatrix4(back)).length() });
        from = tris.length;
      }
      if (gentle) { const near_ = gentle.over(tris.slice(0, from), far, side); tris = near_.concat(gentle.over(tris.slice(from), far, side)); from = near_.length; }   // as far as they are in front of the face itself
      const cover = tris.length ? coverOf(Float64Array.from(tris), near, { column: local.length ? (q) => columnAt(local, q, gentle ? side * gentle.rise(q) : 0) : null, from, box: this._extent(e, plane, c) }) : null;
      if (cover) out.push(Object.assign(cover, { e }));
    }
    if (!this.isWhole) out.push(...this._ownCovers({ x, c, face, side }, near));
    this._covers.set(face, { key, covers: out });
    return out;
  }

  /**
   * The flat face found on x cut by what stands against it (near: null: nothing does) and by the
   * Areas before: those of the type marked before it, { on, faces: what they have, c, side, a },
   * which keep what two faces in one plane share. covered.js cutByCovers, with covers. Kept with
   * the face.
   */
  _cutBy(found, near, before) {
    const { x, c, face } = found, level = this._level(found, before, near != null), key = this._cutKey(near, level);
    let kept = this._parts.get(face);
    if (!kept) this._parts.set(face, kept = new Map());
    if (kept.has(key)) return kept.get(key);
    const covers = [...(near == null ? [] : this._against(found, near)), ...level.map((b) => {
      const { flat } = face, other = b.faces[0].flat;
      return Object.assign(coverOfFaces(b.faces, between(flat, c, other, b.c), between(other, b.c, flat, c)), { a: b.a, own: hostOf(b.on) === hostOf(x) });
    })];
    const cut = cutByCovers(face, covers, near ?? 0), r = { ...cut, parts: cut.parts[0] === face ? lotsOfFace(face) : cut.parts, covers };
    if (kept.size >= CUTS) kept.delete(kept.keys().next().value);
    kept.set(key, r);
    return r;
  }

  _cutKey(near, level) { return `${near}|${near == null ? '' : this.around.now()}|${level.map((b) => b.faces.map((f) => this._id(f)).join('+'))}`; }

  /** Those of the Areas before (_cutBy) in the plane of the face found, on other Elements, or on this one where that is cut into Parts: on one of them, or on all of it; isAll: on another face of x too, as two of its bodies have one in one plane. */
  _level({ x, c, face, side }, before, isAll = false) {
    const { plane } = face.flat, N = normalOf(plane).map((v) => side * v);
    return before.filter((b) => {
      // (two Parts of one Element share nothing)
      if ((b.on === x && !(isAll && !this.isWhole && b.whole && b.whole.id !== face.id)) || !b.faces[0]?.flat || (x.part && b.on.part && b.on.of === x.of)) return false;
      const m = normalOf(b.faces[0].flat.plane).map((v) => b.side * v), isGentle = face.flat.gentle || b.faces[0].flat.gentle;
      if (1 - (m[0] * N[0] + m[1] * N[1] + m[2] * N[2]) > (isGentle ? 1 - GENTLY : 1e-6)) return false;
      if (isGentle) return b.on.box0.intersectsBox(x.box0) && b.faces.some((f) => this._isEven(face.flat, c, f.flat, b.c));
      const o = b.faces[0].flat.plane.origin.map((v, i) => v + b.c.getComponent(i) - c.getComponent(i) - plane.origin[i]);
      return Math.abs(o[0] * N[0] + o[1] * N[1] + o[2] * N[2]) <= FRONT && b.on.box0.intersectsBox(x.box0);
    });
  }

  /** Whether two faces about a and b, at least one of them gentle, lie on each other wherever both are: asked at the middles of their triangles. */
  _isEven(f, a, g, b) {
    const [x, y] = [f.gentle ?? f, g.gentle ?? g], kept = this._evens.get(x) ?? new WeakMap();
    if (x === y) return true;
    this._evens.set(x, kept);
    if (!kept.has(y)) {
      const d = arr(b.clone().sub(a)), middles = (h) => (h.gentle ? h.gentle.tris.map(({ at }) => at) : h.tris.map((t) => [[t[0], t[1]], [t[2], t[3]], [t[4], t[5]]])).map((at) => pointOn(h, [0, 1].map((i) => (at[0][i] + at[1][i] + at[2][i]) / 3)));
      let isAny = false;
      const lies = (from, to, k) => middles(from).every((p) => { const q = p.map((v, i) => v + k * d[i]), at = to2(to.plane, q); if (!(to.gentle ? to.gentle.under(at) : inFace(to, at))) return true; isAny = true; return Math.abs(offOn(to, q)) <= FRONT; });
      kept.set(y, lies(g, f, 1) && lies(f, g, -1) && isAny);
    }
    return kept.get(y);
  }

  /** The flat face found, as an Area on it has it (its solid may have been made anew since); null when none does. */
  _known({ face, side }, on, sig) {
    const a = this.marks.find((x) => x.on === on && x._sig === sig && x._meshes === on.meshes && x.side === side && x.whole.id === face.id);
    return a ? { x: on, s: a._s, c: a._c, face: a.whole, side } : null;
  }

  /** The Areas there of a type as _cutBy takes them, each with what it marks (also what one that came over it has of that). */
  _marked(type) {
    return this.marks.filter((a) => a.type === type && a.items.length).map((a) => ({ on: a.on, faces: a.claim, c: a._c, side: a.side, whole: a.whole, a }));
  }

  /** Whether two marks lie on one face: the same of an Element or a Part, or one of them on a Part of the other's Element, in one plane. */
  _onOneFace(a, b) {
    if (hostOf(a.on) !== hostOf(b.on) || !a.whole.flat || !b.whole.flat) return false;
    if (a.on === b.on) return a.side === b.side && a.whole.id === b.whole.id;
    return this._level({ x: a.on, c: a._c, face: a.whole, side: a.side }, [{ on: b.on, faces: [b.whole], c: b._c, side: b.side }]).length > 0;
  }

  /** The box around a flat face, or a part of one, on its plane. */
  _box(face) {
    if (!this._boxes.has(face)) this._boxes.set(face, boxOf(edgesOf(face).flat()));
    return this._boxes.get(face);
  }

  /** Faces ([{ face, c: the middle it is about }]) as covers (covered.js coverOfFaces) of one in their plane, about c. */
  _covering(face, c, others) {
    const { plane } = face.flat, own = (q) => q;
    return others.map((h) => { const to = h.face.flat.plane; return to === plane ? coverOfFaces([h.face], own, own) : coverOfFaces([h.face], between(face.flat, c, h.face.flat, h.c), between(h.face.flat, h.c, face.flat, c)); });
  }

  /** Those of others ([{ face, c }]) that may have some of a flat face: not apart from it at a glance. */
  _notApart(face, others) { const box = this._box(face); return others.filter((h) => h.face.flat.plane !== face.flat.plane || !apart(box, this._box(h.face))); }

  /** How much of flat faces about c others ([{ face, c }]) in their plane have, m². */
  _shared(faces, c, others) {
    return faces.reduce((t, face) => t + this._notApart(face, others).reduce((n, h) => n + coveredArea(face, this._covering(face, c, [h])[0]), 0), 0);
  }

  /**
   * Which of these marks can be given a type, and which not: those on a face, or some of one, that
   * an Area of that type has already, so it would count twice. { free: [id, ...], taken: [{ m, by:
   * the mark there }] }.
   */
  freeFor(marks, type) {
    const there = this.marks.filter((x) => x.type === type), free = [], taken = [];
    for (const m of marks) {
      const by = m.type === type ? null : there.find((x) => x !== m && this._shares(m, x));
      if (by) taken.push({ m, by }); else { free.push(m.id); there.push(m); }
    }
    return { free, taken };
  }

  /** Whether two marks on one Element have some of the same face. */
  _shares(a, b) {
    if (a.of !== b.of || !a.face.flat !== !b.face.flat || !a.items.length || !b.items.length) return false;
    if (a.on === b.on && a.face === b.face) return true;
    if (!a.face.flat) return a.on === b.on ? ((its) => a.face.ids.some((f) => its.has(f)))(new Set(b.face.ids)) : [[a, b], [b, a]].some(([x, y]) => this._holds(x, _p.set(...y._at).add(y._c)));
    const of = (m) => ({ on: m.on, faces: m.items.map((x) => x.face), c: m._c, side: m.side });
    if (a.on !== b.on && !this._level({ x: a.on, c: a._c, face: a.face, side: a.side }, [of(b)]).length) return false;
    const [p, q] = [a.face.flat, b.face.flat];
    if (a.on === b.on && a.whole.id !== b.whole.id) return false;
    const cover = coverOfFaces(of(b).faces, between(p, a._c, q, b._c), between(q, b._c, p, a._c));
    return of(a).faces.some((f) => coveredArea(f, cover) > LEAST);
  }

  /** The parts Elements cut a mark's whole face into, as if it was marked last: [face, ...], the biggest first. */
  partsOf(a, near = NEAR) {
    return a.whole.flat ? this._cutBy({ x: a.on, c: a._c, face: a.whole, side: a.side }, near, this._marked(a.type).filter((b) => b.a !== a)).parts : [a.whole];
  }

  /**
   * The part of its face, or with lines of its piece of it, a mark would be with Cut by elements: the
   * one its point is in, with those of it that only an opening divides from that, or where that is covered the biggest; null when all of it is covered.
   */
  cutOf(m, near = NEAR) {
    const { plane } = m.whole.flat, at = to2(plane, m._at), parts = this.partsOf(m, near), bases = m.lined ? [...new Set(parts.map((x, i) => this._baseOf(m.whole, parts, i)))] : [];
    const mine = m.lined ? bases.flatMap((x) => this._pieces(x, m.cutLines)).filter((x) => inPiece(m.face.piece, x.at)) : parts;
    const one = (mine[0] === m.whole ? mine[0] : mine[pieceAt(mine, at)]) ?? mine.reduce((a, b) => (a && a.area >= b.area ? a : b), null);
    const its = one && (m.lined ? (x) => x.whole === one.whole : (x) => m._alsoNow && isOnFace(m.face, x.at));   // (of one with a point on each side of an opening both)
    return one && asOne([one, ...mine.filter((x) => x !== one && x.cell === one.cell && its(x))]);
  }

  /** What lines are drawn on of a flat face in parts: the part i, with those that only an opening divides from it. */
  _baseOf(whole, parts, i) {
    if (parts === whole.lots) return whole;
    return parts[0] === whole ? whole : this._joined(parts, parts.flatMap((x, k) => (x.cell === parts[i].cell ? [k] : [])));
  }

  /** Some parts of a face (which, from the first on) as one, kept with them. */
  _joined(parts, which) {
    if (which.length < 2) return parts[which[0]];
    if (which.length === parts.length && parts === parts[0].whole.lots) return parts[0].whole;
    const key = which.join(), kept = this._joins.get(parts) ?? new Map();
    if (!kept.has(key)) kept.set(key, joinedParts(which.map((k) => parts[k])));
    this._joins.set(parts, kept);
    return kept.get(key);
  }

  /**
   * What an Area takes in of the others of its type on its Element when it is not cut by Elements any more: what it marks itself then, all of
   * the face or with lines its piece of that, but not past an Area before that divides the face, nor in a Zone its piece was taken off in.
   * m: it (only its id counts), or several, each on another Element. next: the list (areas.js) with it so, now: as it is. Returns { took:
   * [{ id: an Area, to: the one that takes it in, left: null when nothing is left of it, or how it goes on: { split, not, zones: those (ids)
   * it has something in still, none when it lost nothing }, lost: the Zones it has nothing in any more }], list: next with that done, in
   * the order it is to be in (with under, areas.js), at: { id: the point (areas.js p) one of m is found by then, where that is another } }.
   */
  fullOf(m, next, now = this._from.store.list) {
    const ids = new Set([m].flat().map((x) => x.id)), isFull = (a) => ids.has(a.id), lay = (list, holds = false) => {
      const r = this._lay(list, this._from.store.near, undefined, holds), areas = new Map([...r.has.keys()].map((a) => [a.id, a]));
      return { ...r, of: (id) => areas.get(id), m2: (id) => (areas.has(id) ? shownArea(r, areas.get(id)) : 0) };
    };
    const was = lay(now), over = (x, y) => x - y > LEAST, same = (x, y) => !over(x, y) && !over(y, x);
    let list = next, then = lay(list);
    // what lines cut out of all of the Element, that one on a Part divides: it keeps all it does not take
    for (const a of list.filter((x) => isFull(x) && x.part != null)) {
      const y = then.claims.get(a), more = (x) => {
        const c = was.claims.get(now.find((o) => o.id === x.id)), had = c && was.has.get(c.a);
        return !!y && !!had && this._onOneFace(c.m, y.m) && over(was.m2(x.id) - then.m2(x.id), this._shared(had.shown.map((f) => f.face), c.m._c, facesOf(y.m, y.faces)));
      };
      const cut = new Set(list.filter((x) => !isFull(x) && x.part == null && x.cut && x.on === a.on && x.type === a.type && !oneIsOver(a, x) && more(x)));
      if (cut.size) { list = list.map((x) => (cut.has(x) ? goesUnder(x, a.id) : x)); then = lay(list); }
    }
    /** Another list instead, when what each Area has then (lay) is good. */
    const attempt = (other, good) => { const r = lay(other); if (!good(r)) return false; list = other; then = r; return true; };
    const swap = (a, rec) => list.map((x) => (x === a ? rec : x)), before = (a, x, rec = a) => list.flatMap((y) => (y === a ? [] : y === x ? [rec, x] : [y]));
    const without = (a, zone) => goesOn(a, { split: true, not: [...new Set([...(a.not ?? []), zone])] }), done = new Map();   // done: the records changed so (id) -> the full face it was for
    /** The Zones an Area shows something in. */
    const zonesIn = (r, a) => { const { pieces, shown } = r.has.get(a) ?? { shown: [] }; return !shown.length ? [] : pieces ? shown.map((f) => f.zone) : shown[0].zones ?? (this._zonesOf(r.found.get(a)) ?? []).map((f) => f.zone); };
    /** What Areas that are no full face have more than they had: they came into the place of one that goes, though no one marked it for them. */
    const grown = (r) => list.filter((x) => !isFull(x) && over(r.m2(x.id), was.m2(x.id))), growth = (r) => grown(r).reduce((t, x) => t + r.m2(x.id) - was.m2(x.id), 0), all = (r) => list.reduce((t, x) => t + r.m2(x.id), 0);
    const better = (r) => over(growth(then), growth(r)) && !over(all(then), all(r)) && list.every((x) => (isFull(x) ? over(r.m2(x.id), 0) : r.gave.has(x) || !over(Math.min(then.m2(x.id), was.m2(x.id)), r.m2(x.id))));
    for (const id of ids) {
      let a = list.find((x) => x.id === id);
      const beside = (x) => !isFull(x) && x.on === a.on && x.type === a.type;
      // the full face goes to the place in the list of the first that goes, before the one that would come into it
      const first = list.slice(0, list.indexOf(a)).find((x) => over(was.m2(x.id), 0) && !then.has.has(x) && then.faceKey.get(x) === then.faceKey.get(a));
      if (first && grown(then).length) attempt(before(a, first), (r) => over(r.m2(id), then.m2(id)) && list.every((x) => x === a || same(r.m2(x.id), then.m2(x.id)) || same(r.m2(x.id), was.m2(x.id))));
      // or the full face leaves the Zone of the one on a Part that would, to those that have it; or that one, on all of the Element, stays out of the full face's
      for (const x of grown(then).filter(beside)) {
        const zone = x.part ?? a.part, rec = x.part == null ? x : a;
        if (zone == null || rec.part != null || (rec === x && zonesIn(was, was.of(x.id)).includes(zone))) continue;
        const made = without(rec, zone);
        if (!attempt(swap(rec, made), better)) continue;
        done.set(rec.id, id);
        if (rec === a) a = made;
      }
      // one that a full face on a Part divides has only one side after it: before it, without its piece in that Zone, it has both; it goes there, or the full face after it
      if (a.part != null) for (const x of list.slice(list.indexOf(a) + 1).filter((y) => beside(y) && y.part == null && !y.cut)) {
        const m = was.found.get(was.of(x.id)), own = then.found.get(x)?.base;
        if (!m || !(then.parts.get(x) ?? []).some((p) => p !== own && p.piece && isOnFace(m.face, p.at))) continue;
        const rec = without(x, a.part), had = facesOf(m, was.has.get(was.of(x.id)).shown.map((f) => f.face));
        const good = (r) => over(r.m2(x.id), then.m2(x.id)) && r.has.get(rec).shown.every((f) => !this._left(f, r.found.get(rec), had)) && list.every((y) => y === x || same(r.m2(y.id), then.m2(y.id)) || same(r.m2(y.id), was.m2(y.id)));
        if (attempt(before(x, a, rec), good) || attempt(list.flatMap((y) => (y === a ? [] : y === x ? [rec, a] : [y])), good)) done.set(x.id, id);
      }
    }
    // or it goes under the full face: it keeps what it had, and nothing of what that marks
    for (const x of grown(then)) for (const a of list.filter((y) => isFull(y) && y.type === x.type && y.on === x.on && !oneIsOver(x, y))) {
      const least = (r) => over(growth(then), growth(r)) && !over(all(then), all(r)) && list.every((y) => (isFull(y) ? over(r.m2(y.id), 0) : y === x ? !over(was.m2(y.id), r.m2(y.id)) : !over(Math.min(then.m2(y.id), was.m2(y.id)), r.m2(y.id)) || r.gave.has(y)));
      attempt(swap(x, goesUnder(x, a.id)), least);
    }
    let took = [];
    const fulls = list.filter(isFull), sameFace = (a) => fulls.find((f) => then.faceKey.get(f) === then.faceKey.get(a));
    for (const a of list) {
      const less = over(was.m2(a.id), then.m2(a.id)), mine = !isFull(a) && then.gave.has(a) && less ? sameFace(a) : null;
      // (one on all of the Element that loses its piece in a Zone to a full face on the Part there)
      const to = mine?.id ?? done.get(a.id) ?? (!isFull(a) && less && a.part == null ? fulls.find((f) => f.part != null && f.on === a.on && f.type === a.type)?.id : null);
      if (to == null || (!then.has.has(a) && !mine)) continue;
      const zones = zonesIn(then, a), lost = less && !isFull(a) ? zonesIn(was, was.of(a.id)).filter((z) => !zones.includes(z)) : [], off = mine ? lost : [];
      took.push({ id: a.id, to, lost, left: then.has.has(a) ? { split: !!a.split || off.length > 0, not: [...new Set([...(a.not ?? []), ...off])], zones: less && !isFull(a) ? zones : [] } : null });
    }
    const at = Object.fromEntries([...then.settled].filter(([id]) => ids.has(id)).map(([id, t]) => [id, this._ownPoint(t, this._from.toOwn).p]));
    const listThen = (some) => { const x = new Map(some.map((t) => [t.id, t.left])); return list.flatMap((a) => (!x.has(a.id) ? [a] : x.get(a.id) ? [goesOn(a, x.get(a.id))] : [])); };
    // (where some of the face would be no one's without those with nothing left, they stay in the list, not counted)
    const kept = took.filter((t) => t.left);
    if (kept.length < took.length && over(all(lay(listThen(kept), true)), all(lay(listThen(took), true)))) took = kept;
    return { took, at, list: listThen(took) };
  }

  /**
   * Areas (ids) come over others of their type on their Element: a shape drawn on all of the face, a piece of it that Elements do not cut any
   * more, one whole again. Each has the m² it marks, the others keep the rest of what they had, on all sides (_lay: under). next: the list
   * (areas.js) with them as they are then, now: as it was; of: what they were (ids), none when they come over every one: beside one that they
   * shared m² with already it stays as it is who goes first (so it does with one that is over them in next); drawn: Map: one of ids -> the faces
   * drawn for it, [{ face, c }]: it takes no more than is in those. Returns { list: next with that done, drop: those (ids) with nothing left, not
   * in it, those of ids too that another of them has all of, took: [{ id: an Area, by: the one that takes some of it, m2: how much both mark }] }.
   */
  comeOver(ids, next, now, { of = ids, drawn = new Map() } = {}) {
    const come = new Set(ids), place = (a) => `${a.type} ${a.on}`, those = next.filter((a) => come.has(a.id)), at = new Set(those.map(place)), took = [];
    let list = next;
    // (the very first ones: nothing was in the scene yet)
    if (!this._from || !next.some((a) => at.has(place(a)) && (!come.has(a.id) || those.some((b) => b !== a && place(b) === place(a))))) return { list, drop: [], took };
    const around = this._around(those), { near } = this._from.store;
    const lay = (some, first) => { const r = this._lay(some.filter(around), near, first); return { ...r, by: new Map([...r.claims.values()].map((x) => [x.a.id, x])) }; };
    const was = lay(now), had = was.by, marks = lay(next, come).by, old = of.length ? lay(now, new Set(of)).by : had;   // marks, old: with nothing of others in their way
    const faces = (x, some = x.faces) => facesOf(x.m, some), shown = (r, x) => (x && r.has.get(x.a)?.shown.map((f) => f.face)) || [], size = (r, x) => (x ? shownArea(r, x.a) : 0);
    /** How much of some faces of x others of y ([{ face, c }]) have, m². */
    const shared = (x, some, y, others) => (x && y && this._onOneFace(x.m, y.m) ? this._shared(some, x.m._c, others) : 0);
    let comers = those.map((a) => marks.get(a.id)).filter(Boolean);
    const takes = (y) => drawn.get(y.a.id) ?? faces(y);
    const rec = (id) => list.find((a) => a.id === id), isLinked = (a, b) => oneIsOver(rec(a), rec(b));
    const put = (id, by) => { list = list.map((a) => (a.id === id ? goesUnder(a, by) : a)); };
    const take = (id, by) => { list = list.map((a) => { if (a.id !== id) return a; const { under, ...rest } = a, some = under.filter((x) => x !== by); return some.length ? { ...rest, under: some } : rest; }); };

    // over whom each comes
    const order = new Map(now.map((a, i) => [a.id, i])), divided = [];
    for (const y of comers) for (const a of next) {
      const x = had.get(a.id), isUnder = !!a.under?.includes(y.a.id);
      if (come.has(a.id) || place(a) !== place(y.a) || !x || y.a.under?.includes(a.id)) continue;
      const m2 = shared(x, x.faces, y, takes(y));
      if (!(m2 > LEAST) || (!isUnder && of.some((id) => old.has(id) && shared(x, x.faces, old.get(id), faces(old.get(id))) > LEAST))) continue;
      took.push({ id: a.id, by: y.a.id, m2 });
      if (isUnder) continue;
      put(a.id, y.a.id);
      if (a.part !== y.a.part && order.get(y.a.id) < order.get(a.id)) divided.push([a.id, y.a.id]);
    }
    if (divided.length) {   // (one marked after it, on another Part or on all of the Element: still divided by it where it had a side again else that it never had)
      const r = lay(list), other = divided.filter(([id]) => size(r, r.by.get(id)) - size(was, had.get(id)) > LEAST);
      for (const [id, by] of other) take(id, by);
      // (but not where that would take a side from it that it had)
      const its = (q, id) => { const x = q.by.get(id), w = had.get(id); return x ? this._shared(shown(q, x), x.m._c, faces(w, shown(was, w))) : 0; }, then = other.length ? lay(list) : r;
      for (const [id, by] of other) if (its(r, id) - its(then, id) > LEAST) put(id, by);
    }
    // (of two that come, on a Part and on all of the Element, the first has what both mark)
    comers.forEach((y, k) => { for (const z of comers.slice(0, k)) if (z.a.part !== y.a.part && this._onOneFace(y.m, z.m) && !isLinked(y.a.id, z.a.id)) put(y.a.id, z.a.id); });

    /** What is not right yet put so, by who is under whom; false when nothing is. r: lay(list). */
    const settle = (r) => {
      const before = list, others = list.filter((a) => !come.has(a.id) && had.has(a.id) && at.has(place(a)));
      for (const a of others) {
        const x = had.get(a.id), mine = shown(was, x), x2 = r.by.get(a.id), more = size(r, x2) - size(was, x);
        if (more < -LEAST) {   // it loses more than they take: divided by one of them, or by one that has nothing drawn over it, which goes under it
          const its = comers.filter((y) => y.a.type === a.type).map((y) => ({ y, m2: shared(x, mine, y, takes(y)) }));
          if (-more - its.reduce((n, t) => n + t.m2, 0) > LEAST) for (const { y, m2 } of its) {
            if (isLinked(a.id, y.a.id) || !(y.a.part !== a.part || shared(x, mine, y, faces(y)) > LEAST)) continue;
            if (m2 > LEAST) put(a.id, y.a.id); else put(y.a.id, a.id);
          }
          // (or by another of them that marks more now: under one that comes, it is not divided by that any more)
          const marksOf = (z) => z?.faces.reduce((n, f) => n + f.area, 0) ?? 0;
          if (-more - its.reduce((n, t) => n + t.m2, 0) > LEAST) for (const b of others) if (b.part !== a.part && place(b) === place(a) && !isLinked(a.id, b.id) && marksOf(r.by.get(b.id)) - marksOf(had.get(b.id)) > LEAST) put(a.id, b.id);
        } else if (more > LEAST) for (const b of list) {   // it has more than before, in the place of one that went or on a side it did not have: that stays another's
          const y = (come.has(b.id) ? marks : had).get(b.id);
          if (b.id !== a.id && place(b) === place(a) && y && !isLinked(a.id, b.id) && shared(x2, x2.faces, y, come.has(b.id) ? takes(y) : faces(y, shown(was, y))) > LEAST) put(a.id, b.id);
        }
      }
      for (const y of comers) {   // some of what it marks is no one's: divided by one marked before it, it keeps all that one does not have
        const theirs = [...r.by.values()].filter((x) => x.a.type === y.a.type && this._onOneFace(y.m, x.m)).flatMap((x) => faces(x, shown(r, x))), free = y.faces.map((f) => this._rest(f, y.m._c, theirs)).filter(Boolean);
        if (!(this._shared(free, y.m._c, takes(y)) > LEAST)) continue;
        for (const a of list.slice(0, list.findIndex((b) => b.id === y.a.id))) {
          const x = r.by.get(a.id);
          if (!come.has(a.id) && x && place(a) === place(y.a) && a.part !== y.a.part && !isLinked(a.id, y.a.id) && this._onOneFace(y.m, x.m)) put(y.a.id, a.id);
        }
      }
      return list !== before;
    };
    const settled = () => { let r = lay(list); for (let k = 0; k < TRIES && settle(r); k++) r = lay(list); return r; };
    const then = settled(), drop = list.filter((a) => (come.has(a.id) || took.some((t) => t.id === a.id)) && size(was, had.get(a.id)) > LEAST && !(size(then, then.by.get(a.id)) > LEAST)).map((a) => a.id);
    if (drop.length) {   // they come into the place in the list of the first that goes: what that one divided, they divide now
      const first = list.findIndex((a) => drop.includes(a.id)), late = list.filter((a, i) => come.has(a.id) && !drop.includes(a.id) && i > first);
      list = list.flatMap((a, i) => (late.includes(a) ? [] : i === first ? [...late, a] : [a])).filter((a) => !drop.includes(a.id));
      comers = comers.filter((y) => !drop.includes(y.a.id));
      settled();
    }
    return { list, drop, took };
  }

  /**
   * Which Areas a change leaves nothing of though no one came over them: what was between one and another on their face is gone (a shape moved away, an
   * Area taken off), so both are in one piece of it now, and that counts once. next: the list (areas.js) then, now: as it was; changed: those (ids)
   * that were changed themselves. Returns a Map: the id of one -> that of the one that has the piece.
   */
  joined(next, now, changed) {
    const into = new Map(), place = (a) => `${a.type} ${a.on}`, of = next.concat(now).filter((a) => changed.includes(a.id));
    if (!this._from || !of.length) return into;
    const around = this._around(of), others = next.filter((a) => !changed.includes(a.id) && around(a)), count = new Map();
    for (const a of others) count.set(place(a), (count.get(place(a)) ?? 0) + 1);
    if (![...count.values()].some((n) => n > 1)) return into;
    const lay = (list) => { const r = this._lay(list.filter(around), this._from.store.near); return { ...r, by: new Map([...r.claims.values()].map((x) => [x.a.id, x])) }; };
    const was = lay(now), then = lay(next), size = (r, id) => (r.by.has(id) ? shownArea(r, r.by.get(id).a) : 0), both = (r, a, b) => { const x = r.by.get(a.id), y = r.by.get(b.id); return x && y && this._onOneFace(x.m, y.m) ? this._shared(x.faces, x.m._c, facesOf(y.m, y.faces)) : 0; };
    for (const a of others) {
      if (!(size(was, a.id) > LEAST) || size(then, a.id) > LEAST) continue;
      const by = others.find((b) => b !== a && place(b) === place(a) && size(was, b.id) > LEAST && size(then, b.id) > LEAST && both(then, a, b) > LEAST && !(both(was, a, b) > LEAST));
      if (by) into.set(a.id, by.id);
    }
    if (!into.size) return into;
    // (not one that only a changed one lies over, where its point is: under that it has its own piece still)
    const two = new Set([...into.keys(), ...into.values()]), under = lay(next.map((a) => (two.has(a.id) ? of.filter((b) => next.includes(b) && place(b) === place(a) && !oneIsOver(a, b)).reduce((x, b) => goesUnder(x, b.id), a) : a)));
    for (const id of [...into.keys()]) if (size(under, id) > LEAST) into.delete(id);
    return into;
  }

  /** Whether an Area may have to do with some (records): of their types, on their Elements, on those these touch, or on what those touch. */
  _around(some) {
    const { store, element } = this._from, types = new Set(some.map((a) => a.type)), all = new Map(store.list.concat(some).map((a) => [a.on, element(a.on)])), on = new Set(some.map((a) => a.on));
    for (let k = 0; k < 2; k++) {
      const boxes = [...on].map((key) => all.get(key)?.box0).filter(Boolean);
      for (const [key, e] of all) if (e && boxes.some((b) => b.intersectsBox(e.box0))) on.add(key);
    }
    return (a) => types.has(a.type) && on.has(a.on);
  }

  /** How much of what an item was ({ mark, face }, then) an Area (its id) has now, m². */
  sharedWith({ mark, face }, id) {
    const m = this.mark(id);
    return m && face.flat && m.type === mark.type && this._onOneFace(mark, m) ? this._shared([face], mark._c, facesOf(m)) : 0;
  }

  /**
   * Areas of a file saved when each piece of a slightly curved top (gentle.js) was a face of its own (areas.js apart), now that their Elements are here: what
   * they had then goes to asOne, where that is another number now. On one face now, a shape, then what lines cut out, then a part by Elements stays with what it
   * marks beside those on what were other pieces: it came over them. laid: _lay's answer; returns that, or a new one.
   */
  _asOneNow(store, laid) {
    const here = store.list.filter((a) => store.apart.has(a.id) && this._from.element(a.on)), { near } = store, m2 = (r, a) => this._netIn(r, a);
    for (const a of here) store.apart.delete(a.id);
    const tops = new Set([...laid.claims.values()].filter((x) => x.m.whole.flat?.gentle).map((x) => x.a.on)), list = here.filter((a) => tops.has(a.on)), first = laid, isOn = (a) => !first.claims.has(a) || first.claims.get(a).m.whole.flat?.gentle;
    if (!list.length) return laid;
    const then = Object.assign(new AreaItems(), { around: this.around, zonesOf: this.zonesOf, isApart: true, isWhole: true, _from: this._from })._lay(list, near), level = (a) => (a.shape ? 3 : a.cut ? 2 : a.by ? 1 : 0);
    /** Those that came over an Area then: on another piece of the same top (an Area on a Part, and one on all of the Element too), if is says so. */
    const under = (a, is) => { const its = list.filter((b) => b !== a && b.type === a.type && b.on === a.on && dot(a.n, b.n) > 0 && isOn(b) && then.faceKey.get(b) !== then.faceKey.get(a) && is(b)).map((b) => b.id); return its.length ? [[a.id, { under: [...new Set([...(store.get(a.id).under ?? []), ...its])] }]] : []; };
    const over = new Map(list.filter(isOn).flatMap((a) => under(a, (b) => level(b) > level(a))));
    if (over.size) { store.settle(over); laid = this._lay(store.list, near); }
    // one whose point another has now: what is left beside those before it
    const none = new Map(list.flatMap((a, i) => (laid.claims.has(store.get(a.id)) || !(m2(then, a) > 0) ? [] : under(a, (b) => level(b) > level(a) || (level(b) === level(a) && list.indexOf(b) < i)))));
    if (none.size) { store.settle(none); laid = this._lay(store.list, near); }
    for (const a of list) { const was = m2(then, a), now = m2(laid, store.get(a.id)); if (Math.abs(was - now) > 0.005) this.asOne.set(a.id, { was, now }); }
    return laid;
  }

  /** The net m² of an Area (a record) in _lay's answer. */
  _netIn(laid, a) { return (laid.has.get(a)?.shown ?? []).reduce((t, f) => t + measured(f.face, this._from.store.type(a.type)).net, 0); }

  /**
   * Areas of a file saved when the other bodies of their own Element did not cut them (areas.js uncut), now that their Elements are here: what they had then goes
   * to ownBodies, where that is another number now. Those are kept in mind as they were then (_remember), so each is found again as after a newer Version in
   * which the other bodies came. laid: _lay's answer; returns that, or a new one.
   */
  _cutByOwn(store, laid) {
    const { element, toOwn } = this._from, here = store.list.filter((a) => store.uncut.has(a.id) && element(a.on)), ids = new Set(here.map((a) => a.on));
    for (const a of here) store.uncut.delete(a.id);
    if (![...ids].some((id) => this._bodies(element(id)).list.length > 1)) return laid;
    const then = Object.assign(new AreaItems(), { around: this.around, zonesOf: this.zonesOf, isWhole: true, _from: this._from })._lay(store.list, store.near), isSame = (was, a) => Math.abs(was - this._netIn(laid, a)) <= 0.005;
    const had = new Map(store.list.filter((a) => ids.has(a.on)).map((a) => [a.id, this._netIn(then, a)])), others = here.filter((a) => had.get(a.id) > 0 && !isSame(had.get(a.id), a));
    for (const a of others) { const e = element(a.on); this._were.set(a.id, { ...this._remember(then.claims.get(a).m, toOwn), v: this._stood.get(a.c)?.v, p: a.p, on: this._id(e.meshes) }); }
    if (others.length) laid = this._lay(store.list, store.near);
    // one that is not found, or where nothing of it is shown (its piece in that Zone was taken off): the part, or of one with lines the piece of it, that has most of what it showed
    const at = new Map();
    for (const a of others.filter((x) => !(this._netIn(laid, x) > 0))) {
      const { m } = then.claims.get(a), was = facesOf(m, then.has.get(a).shown.map((f) => f.face)), parts = this.partsOf(m, store.near);
      const some = m.lined ? [...new Set(parts.map((_, i) => this._baseOf(m.whole, parts, i)))].flatMap((x) => this._pieces(x, m.cutLines)).filter((x) => x.piece && inPiece(m.face.piece, x.at)) : parts;
      const [most, part] = some.map((x) => [this._shared([x], m._c, was), x]).reduce((x, y) => (y[0] > x[0] ? y : x), [LEAST, null]);
      if (part && most > LEAST) at.set(a.id, { p: toOwn(m.of.model, this.spotIn({ x: m.on, c: m._c, face: m.whole, side: m.side }, part), V3(a.n)).p });
    }
    if (at.size) { store.settle(at); laid = this._lay(store.list, store.near); }
    for (const [id, was] of had) { const a = store.get(id); if (!isSame(was, a)) this.ownBodies.set(id, { was, now: this._netIn(laid, a) }); }
    return laid;
  }

  /**
   * The Areas with nothing left, which a file from before counted beside those that have their m²: [{ mark, pieces: [{ zone (null: not split), on, face }] }]. all: one saved when any two
   * could count the same (areas.js mayCountTwice); else only those that had some on a slightly curved top (asOne).
   */
  countedTwice(all = true) {
    const { list, near } = this._from.store, r = this._lay(list, near), same = (x, y) => y.of === x.of && y.parts.some((k) => x.parts.includes(k)) && y.cutKey === x.cutKey && y.piece === x.piece;
    // (one under a full face, or in the very same part as another, was not counted then either)
    return [...r.claims.values()].filter((x) => x.all.shown.length && !r.has.has(x.a) && (this.asOne.has(x.a.id) || (all && !x.line?.slice(0, x.k).some((y) => r.has.has(y.a) && (!y.rank || same(x, y))))))
      .map((x) => ({ mark: { ...x.m, type: x.a.type }, pieces: x.all.shown.map((f) => ({ zone: x.all.pieces ? f.zone : null, on: f.on, face: f.face })) }));
  }

  /** What the Zones divide a mark's face into, as _zoned. */
  _zonesOf(m) { return this._zoned({ x: m.on, s: m._s, c: m._c, face: m.face, side: m.side }); }

  /**
   * What is left of f, one of those that a mark m shows (_has), beside faces in its plane ([{ face, c: the middle it is about }]): f itself,
   * or what they do not have of it, as one: { zone, on, x, s, face, zones: the Zones (ids) it is in }, or null for nothing.
   */
  _left(f, m, others) {
    const face = this._rest(f.face, m._c, others), kept = face && this._lefts.get(face);
    if (!face || face === f.face) return face && f;
    if (kept?.on === f.on && kept.zone === (f.zone ?? null)) return kept;
    const zones = f === m ? this._zonesOf(m) : null, left = { zone: f.zone ?? null, on: f.on, x: f === m ? m.on : f.x, s: f === m ? m._s : f.s, face, zones: zones ? zones.filter((z) => this._rest(z.face, m._c, others)).map((z) => z.zone) : [f.zone ?? null] };
    this._lefts.set(face, left);
    return left;
  }

  /** What of a face about c others in its plane ([{ face, c }]) do not have (zonecut.js restOf); null for nothing. A curved one is no part of its face, any other has all of it; but of one in halves those that no other has are left. */
  _rest(face, c, others) {
    if (!others.length) return face;
    if (!face.flat) {
      const free = face.halves?.filter((h) => !others.some((o) => !o.face.halves || o.face.halves.includes(h)));
      if (!free?.length || free.length === face.halves.length) return free?.length ? face : null;
      return this._halvesAsOne(face.solid, face, free.map((h) => face.halves.indexOf(h)));
    }
    const some = this._notApart(face, others), key = some.map((h) => this._id(h.face)).join();
    if (!some.length) return face;
    if (!this._rests.has(face)) this._rests.set(face, new Map());
    const kept = this._rests.get(face);
    if (!kept.has(key)) kept.set(key, restOf(face, this._covering(face, c, some)));
    return kept.get(key);
  }

  /** What of a flat face about c some marks do not have, as one face; null for nothing. */
  _free(face, c, marks) { return this._rest(face, c, marks.flatMap((m) => facesOf(m))); }

  /**
   * What of a flat face about c, in the plane of a mark's, is on the mark's side of what cuts that (its base), as one face: the face itself for all of it, null for nothing.
   * In several lots only those it has some of, where it has some of any: the others are not marked, and stay so.
   */
  onSideOf(m, face, c) {
    const rest = this._rest(face, c, [{ face: m.base, c: m._c }]), all = !rest ? face : rest === face ? null : this._rest(face, c, [{ face: rest, c }]);
    if (!all?.piece?.also || !m.face.piece) return all;
    const to = between(m.face.flat, m._c, all.flat, c), its = lotsOfPiece(m.face.piece).map(([outline, ...holes]) => ({ outline: outline.map(to), holes: holes.map((h) => h.map(to)) }));
    const lots = allOf(all.piece).map(({ outline, holes }) => ({ outline, holes })), off = lots.filter((x) => its.reduce((t, y) => t + pieceOverlap(x, y), 0) <= LEAST);
    return !off.length || off.length === lots.length ? all : this._rest(all, c, off.map((x) => ({ face: { ...all, piece: { ...x, mesh: triangles(x.outline, x.holes) }, gaps: [], opens: [], openings: 0 }, c })));
  }

  /** The marks that have some of what these mark: they go before them. */
  _ahead(marks) {
    const some = (a, m) => m.type === a.type && this._onOneFace(m, a) && this._shared(m.claim, m._c, facesOf(a)) > LEAST;
    return this.marks.filter((a) => a.items.length && !marks.includes(a) && marks.some((m) => some(a, m)));
  }

  /**
   * What to draw on for an Area whose lines (or shapes) are drawn, or drawn anew: { face: a flat
   * one as sketch.js has it, about nothing: its whole face, or the part of it Elements leave,
   * whole: that with its openings, c: the middle it is about, lines: those there now on its plane,
   * was: the Areas they make of it, [{ id, piece, loose: of one in several pieces: whether more than an opening is between them }], old: for shapes, every piece they make (those that only an opening divides as one), with
   * the id of the Area that has it, or null, and shapes: those of the lines it is inside (facecut.js matchPieces, matchShapes), less: null, or less(face): what of a piece of it is not
   * another's that goes before a, null for nothing }.
   */
  toDraw(a) {
    const whole = a.base, c = a._c, there = this.together(a), { plane } = whole.flat;
    // (of shapes that are not cut by Elements, those of the same drawing that are too)
    if (a.shape && a.lined && !a.by) there.push(...this.marks.filter((x) => x.by && x.lined && x.items.length && x.type === a.type && x.on === a.on && x.face.id === a.face.id && x.cutKey === a.cutKey));
    const lines = (a.lined || a.shape ? a.cutLines : []).map((l) => ({ ...l, points: l.points.map((q) => to2(plane, q)) }));
    // (by where each is: one marked later has the same lines, but its face is another object)
    const spots = there.map((y) => (y.lined ? to2(plane, to3(y.face.flat.plane, y.face.at)) : null));
    // (one in several pieces: those as one; of one cut by Elements, on another face then, those its points are in)
    const pieces = a.shape ? this.piecesOf(a) : [], isLoose = (y) => { const all = y._pieces.length > 1 ? this.piecesOf(y) : [], [k] = y._pieces; return y._pieces.some((i) => all[i]?.cell !== all[k]?.cell); }, its = (y) => { const at = [y.face.at, ...(y.face.ats ?? [])].map((q) => to2(plane, to3(y.face.flat.plane, q))); return pieces.flatMap((x, i) => (at.some((q) => inPiece(x.piece, q)) ? [i] : [])); };
    const several = there.filter((y) => y._pieces.length > 1).map((y) => (y.base === a.base ? { of: y._pieces, face: y.face, loose: isLoose(y) } : { of: its(y) })).filter((y) => y.of.length > 1);
    const faces = [...pieces.filter((_, i) => !several.some((y) => y.of.includes(i))), ...several.map((y) => ({ ...(y.face ?? asOne(y.of.map((i) => pieces[i]))), loose: y.loose }))];
    const old = a.shape ? faces.map((x) => ({ ...x, id: there.find((_, i) => !spots[i] || inPiece(x.piece, spots[i]))?.id ?? null, shapes: lines.filter((l) => l.closed && inRing(x.at, l.points)) })) : null;
    const ahead = this._ahead(there), less = ahead.length ? (face) => this._free(face, c, ahead) : null;
    return { less, face: aboutNothing(whole.flat, c), whole, c, lines, was: there.map((x) => ({ id: x.id, piece: x.lined ? x.face.piece : lotsPiece(x.face), loose: isLoose(x) })), old };
  }

  /**
   * Marks to be the part of their face that Elements leave: { ids: of those that can be, at:
   * { id: the point such a one is found by from then on, in its File's own coordinates }, also:
   * { id: those in its other pieces (areas.js), when it has them }, none: the marks covered all over, free: those of ids that nothing stands against }. toOwn: update's.
   */
  byElements(marks, near, toOwn) {
    const ids = [], at = {}, also = {}, none = [], free = [];
    for (const m of marks.filter((x) => !x.by && x.whole.flat)) {
      const part = this.cutOf(m, near), { plane } = m.whole.flat;
      if (!part) { none.push(m); continue; }
      const parts = this.partsOf(m, near);
      if (parts[0] === m.whole || parts === m.whole.lots) free.push(m);
      const on = (p) => toOwn(m.model, p, new THREE.Vector3(...normalOf(plane))).p, own = (q) => on(new THREE.Vector3(...pointOn(m.whole.flat, q)).add(m._c));
      if (part.piece) { at[m.id] = on(this.spotIn({ x: m.on, c: m._c, face: m.whole, side: m.side }, part)); also[m.id] = part.ats?.map(own) ?? null; }
      ids.push(m.id);
    }
    return { ids, at, also, none, free };
  }

  /** Whether a mark has the point (Vector3, as built); n: the way the face there faces, null: any. */
  _holds(m, point, n = null) {
    return isOn(m._s, m, [point.x - m._c.x, point.y - m._c.y, point.z - m._c.z], n);
  }

  /** Whether a mark has the place an item (a record, also one not in the scene any more) is at. */
  hasPlaceOf(m, x) { return this._holds(m, _p.set(...inside(x)).add(x._c)); }

  /**
   * What an Area is kept in mind by, for when the point it is found by is covered or cut out in a
   * newer Version, or by something put there: { spots: other points of its face, [{ p, n }], rings:
   * the outline and the holes of the piece of a flat one it is (lotsOfPiece), or null for all of it }, in its File's own
   * coordinates, where its own point is kept; border: null, or of all of a flat one its edges (_borderOf), but not of
   * one with very many: its spots are all over it; base: of a piece those of what it is a piece of (the whole face, or of one with lines its part up to the Elements), or null; all: of one on a Part those of its Element's face, of one with lines and Cut by elements those of the whole face; also: its points in its other pieces then (areas.js), or null.
   * curve: of a curved one its triangles, { s, ids, at, x, y, went } (_putBy), curveOf: those of all of the face (of a Part's all its lots), where it has only some of that, curveAll: of one on a Part those of its Element's face. top: of one on a gentle face (gentle.js) those of all of that.
   */
  _remember(m, toOwn) {
    const { face, _s: s, _c: c } = m, own = (q, n, about = c) => toOwn(m.of.model, new THREE.Vector3(...q).add(about), new THREE.Vector3(...n));
    const mesh = face.piece && (face.piece.mesh ??= triangles(face.piece.outline, face.piece.holes)), plane = face.flat?.plane, count = mesh ? mesh.tris.length : face.ids.length;
    const corner = (i, k) => { if (mesh) return pointOn(face.flat, mesh.all[mesh.tris[i][k]]); const v = 3 * s.t[3 * face.ids[i] + k]; return [s.p[v], s.p[v + 1], s.p[v + 2]]; };
    /** A triangle's middle, and square to it, as long as twice its area. */
    const tri = (i) => {
      const [p, q, r] = [0, 1, 2].map((k) => corner(i, k)), u = q.map((v, j) => v - p[j]), w = r.map((v, j) => v - p[j]);
      return { p: p.map((v, j) => (v + q[j] + r[j]) / 3), n: [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]].map((v) => m.side * v) };
    };
    // the middles of the biggest triangle, and of some all over it
    let big = 0, most = 0;
    for (let i = 0; i < count; i++) { const size = Math.hypot(...tri(i).n); if (size > most) { most = size; big = i; } }
    const some = Array.from({ length: SPOTS - 1 }, (_, i) => Math.floor(((i + 0.5) * count) / (SPOTS - 1)));
    const spots = [...new Set([big, ...some])].map(tri).filter((t) => Math.hypot(...t.n) > 1e-9).map((t) => own(t.p, t.n));
    const n = plane && normalOf(plane);
    const borderOf = (of, about) => { const { p: at, n: x } = own([0, 0, 0], XYZ[0], about), { n: y } = own([0, 0, 0], XYZ[1]); return { edges: of.border, at, x, y, went: [] }; };
    const curved = (of, k, about) => { const { p: at, n: x } = own([0, 0, 0], XYZ[0], about), { n: y } = own([0, 0, 0], XYZ[1]); return { s: k, ids: of.ids, at, x, y, went: [] }; };
    const round = !plane && m.on.part ? (({ q, n: way }) => this.faceAt(m.of, new THREE.Vector3(...q).add(c), V3(way)))(this._middleOf(s, face.ids)) : null, its = round && this._zoned(round)?.find((z) => z.zone === (m.on.zone ?? ''))?.from;   // its: all the lots of the Part
    const host = plane && m.on.part ? this.faceAt(m.of, V3(m._at).add(c), V3(n).multiplyScalar(m.side)) : plane && m.lined && m.base !== m.whole ? { face: m.whole, c } : null;
    return {
      spots, rings: face.piece ? lotsOfPiece(face.piece).map((lot) => lot.map((ring) => ring.map((q) => own(pointOn(face.flat, q), n).p))) : null,
      border: plane && !face.piece && face.border.length <= SIDES ? borderOf(face) : null, base: face.piece ? borderOf(m.lined ? m.base : m.whole) : null, also: m._alsoNow,
      all: host?.face.flat && host.face.border.length <= SIDES ? borderOf(host.face, host.c) : null,
      curve: plane ? null : curved(face, s), curveOf: plane || (m.whole === face && !its) ? null : curved(its ? { ids: its } : m.whole, s), curveAll: round && !round.face.flat ? curved(round.face, round.s, round.c) : null, top: face.flat?.gentle ? curved(face.flat.gentle, s) : null,
    };
  }

  /** The edges of a face _remember kept (border, base), [[p, q], ...] in its File's own coordinates: laid there from its solid's (at: that one's middle, x and y: the ways of its first two axes), then as far as they went along (went: goneSince's line, one after the other). */
  _borderOf(was) { const put = this._putBy(was); return was.edges.map((e) => e.map(put)); }
  /** Where a point of the solid something was remembered with (border, base, curve, ...) is in its File's own coordinates. */
  _putBy({ at, x, y, went }) {
    const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    return (q) => went.reduce((p, line) => line(p), at.map((v, i) => v + q[0] * x[i] + q[1] * y[i] + q[2] * z[i]));
  }

  /** What an Area was (_were) is kept with its record when that leaves the list, and is there again when that comes back, unless what is known of it is from the Version there is and that is not. */
  _recall(list) {
    if (list === this._list) return;
    const now = new Set(list), had = new Set(this._list);
    for (const a of this._list) if (!now.has(a) && this._were.has(a.id)) this._past.set(a, this._were.get(a.id));
    for (const a of list) {
      const was = had.has(a) ? null : this._past.get(a), here = this._displaced.last(a.on), isOfNow = (x) => !!x?.v && !!here && this._displaced.isSame(x.v, here);
      if (was && (isOfNow(was) || !isOfNow(this._were.get(a.id)))) this._were.set(a.id, was);
    }
  }

  /** An Element as displacement.js takes one. toOwn: update's. */
  _body(e, toOwn) {
    const parts = () => e.meshes.map((m) => ({ pos: numbers(m.geometry.getAttribute('position')), matrix: m.matrixWorld.elements }));
    return { key: e.key, of: e, made: e.meshes, parts, toOwn: (x, y, z) => toOwn(e.model, new THREE.Vector3(x, y, z).sub(e.offset), UP).p };
  }

  /** The middle of an Element's shape as built, in its File's own coordinates: an Area's c (areas.js). */
  middleOf(e, toOwn) { return this._displaced.middle(this._body(e, toOwn)); }

  /** How an Element stands now, and which way a flat face of it (about nothing, or its solid's middle) lies: { v, face } (displacement.js standing, lying), for goneSince later. */
  standsBy(e, flat, toOwn) {
    if (!this._ways.has(flat)) {
      const { u, v: up } = flat.plane, { x, y } = faceAxes(flat);
      this._ways.set(flat, [normalOf(flat.plane), ...[x, y].map((a) => u.map((_, i) => a[0] * u[i] + a[1] * up[i]))].map((d) => toOwn(e.model, new THREE.Vector3(), new THREE.Vector3(...d)).n));
    }
    const body = this._body(e, toOwn);
    return { v: this._displaced.standing(body), face: this._displaced.lying(body, this._ways.get(flat)) };
  }

  /** How what is on a face of an Element (e) that stood so (standsBy's) went along since: displacement.js since. n: the way the face faces. */
  goneSince(stood, e, n, toOwn) { return this._displaced.since(stood, this._body(e, toOwn), n); }

  /**
   * The Areas (areas.js) on Elements that a newer Version has somewhere else, or longer, go along with them: from then on their points and lines are
   * kept as if the Element had always been there, and so is all that is made of them later. Not a step: the Version before, put back, takes them back
   * the same way.
   */
  _follow(store) {
    const { element, toScene, toOwn } = this._from, displaced = this._displaced, went = new Map(), strange = new Map(), cuts = new Map();
    for (const key of displaced.keys()) { const e = element(key); if (e?.meshes.length) displaced.standing(this._body(e, toOwn)); }   // (also those whose Areas are not in the list now)
    this._recall(store.list);
    const doubts = new Map([...displaced.keys()].map((key) => [key, displaced.doubtOf(displaced.last(key))])), had = this._doubts;
    this._doubts = doubts;
    for (const a of store.list) {
      const e = element(a.on);
      if (!e?.meshes.length) continue;
      const v = displaced.standing(this._body(e, toOwn)), stood = this._stood.get(a.c);
      if (stood) { if (!displaced.isSame(stood.v, v)) went.set(a, { e, v, stood, goes: () => this.goneSince(stood, e, a.n, toOwn) }); else this._doubt(a, had.get(a.on), doubts.get(a.on)); }
      else if (displaced.isAt(v, a.c)) this._stood.set(a.c, { v });
      else { const key = a.cut ? `${a.on} ${a.c}` : a.id; if (strange.has(key)) strange.get(key).push({ a, e, v }); else strange.set(key, [{ a, e, v }]); }
    }
    // (one never seen on its Element where that was: it stays while its point is on it still, else it goes as far as the middle; those with lines all alike)
    for (const its of strange.values()) {
      const stays = its.every(({ a, e }) => { const { p, n } = toScene(e.model, a.p, a.n); return !!this._find(e, p, n, REACH); });
      for (const { a, e, v } of its) went.set(a, { e, v, stood: null, goes: () => displaced.sinceAt(a.c, this._body(e, toOwn), a.n, stays) });
    }
    if (!went.size) return;
    const gone = new Map([...went].map(([a, x]) => [a, this._goneAlong(a, x, cuts)])), lines = new Map(), last = [];
    // (the pieces of a face have the same lines still, where one was taken along another way than the others and they were rounded so: as those have them that have theirs back)
    const isNew = (kept) => this._stood.get(kept.c)?.kept === kept, known = (on) => lines.get(on) ?? lines.set(on, []).get(on);
    for (const [a, kept] of gone) if (kept.cut) { if (isNew(kept)) last.push([a, kept]); else known(a.on).push(kept.cut); }
    for (const [a, kept] of last) { const its = known(a.on); if (its.includes(kept.cut)) continue; const same = its.find((cut) => isSameCut(cut, kept.cut)); if (same) kept.cut = same; else its.push(kept.cut); }
    store.settle(new Map([...gone].map(([a, kept]) => [a.id, kept])));
  }

  /** An Area (a) on an Element that stands where it stood, before and now (doubtOf's): to be looked at when it may have been turned there. */
  _doubt(a, before, now) {
    if ((before ?? null) === (now ?? null)) return;
    if (now) this._toLookAt(a); else this.toLook.delete(a.id);
  }
  /** Puts an Area into toLook, but not all of a top or bottom: it is that however it was turned. */
  _toLookAt(a) { if (a.cut || Math.abs(a.n[2]) < 0.999) this.toLook.add(a.id); }

  /**
   * Turned and longer: a side goes with one end of its Element or with the other, and on steps those are different faces. by: how far from where it goes (point) the other end takes it, when it is on a face of its Element only
   * so; isElse: whether it may be on more than one.
   */
  _withItsEnd(a, e, { point, withEnds }, way) {
    const at = withEnds(a.p);
    if (!at.length) return {};
    const here = point(a.p), on = (q) => { const { p, n } = this._from.toScene(e.model, q, way(a.n)); return this._find(e, p, n); }, found = at.map((q) => ({ q, r: on(q) })).filter((x) => x.r), isElse = new Set(found.map((x) => x.r)).size > 1;
    return { by: found.length && !isElse && !on(here) ? found[0].q.map((x, i) => x - here[i]) : null, isElse };
  }

  /** What becomes of an Area's p, n, c, cut and also (areas.js) as its Element (e) stands now (v: displacement.js standing's): { p, n, c, cut, also }. stood: _stood's of it, or null; goes(): goneSince's. cuts: Map: the lines of each face as they are then, so its pieces still have the same. */
  _goneAlong(a, { e, v, stood, goes: went }, cuts) {
    const { isSame } = this._displaced, past = this._past.get(a);
    if (this._were.has(a.id)) this._past.set(a, this._were.get(a.id));
    // a Version it was in before, and nothing done to it since: as it was
    for (let kept = a, x = stood; x?.was?.v && x.ps.has(kept.p) && x.kept.cut === kept.cut; x = this._stood.get(kept.c)) {
      ({ kept } = x.was);
      if (!isSame(x.was.v, v)) continue;
      if (x.was.were) this._were.set(a.id, x.was.were);
      this.toLook.delete(a.id);
      return kept;
    }
    // it went there before (that Version again, or Undo of a step from before it): as it was there last
    const first = this._then.get(a.p);
    let now = first?.was.kept.c === a.c && first.was.kept.cut === a.cut ? first : null;
    while (now && !isSame(now.v, v)) now = this._then.get(now.kept.p);
    const last = this._were.get(a.id), were = [last, a.cut && past?.p === a.p ? past : null].find((x) => x && x.v === stood?.v) ?? null, {   // (past: back with Undo of a step from before this Version)
      way, sure, isDoubtful, isAtNoEnd, asFar, ...goes } = went(), how = sure ? true : 'turned', { by, isElse } = a.cut || Math.abs(a.n[2]) > 0.999 ? {} : this._withItsEnd(a, e, goes, way), [line, point] = [goes.line, goes.point].map((f) => (by ? (q) => f(q).map((x, i) => x + by[i]) : f));
    if (isDoubtful || isElse || (isAtNoEnd && a.cut)) this._toLookAt(a);
    if (!now) {
      if (a.cut && !cuts.has(a.cut)) {   // (the pieces of a face have the same lines still, those read from a file too)
        const key = `${e.key}\n${JSON.stringify(a.cut)}`;
        if (!cuts.has(key)) cuts.set(key, this._alongWith(a.cut, line, sure));
        cuts.set(a.cut, cuts.get(key));
      }
      const kept = { p: point(a.p), n: way(a.n), c: [...this._displaced.middleOf(v)], ...(a.cut ? { cut: cuts.get(a.cut) } : {}), also: a.also?.map(point) ?? null };
      now = { v, face: stood?.face, was: { v: stood?.v, were, kept: { p: a.p, n: a.n, c: a.c, ...(a.cut ? { cut: a.cut } : {}), also: a.also ?? null } }, kept, ps: new Set([kept.p]) };
      this._stood.set(kept.c, now);
      this._then.set(a.p, now);
    }
    // (a face is found by any point on it: also by one as far along the Element as its own was)
    const { kept } = now, there = asFar(a.p), others = there ? [{ p: there, n: way(a.n) }] : [];
    if (were) {
      this._were.set(a.id, { spots: [...were.spots.map((s) => ({ p: point(s.p), n: way(s.n) })), ...others], rings: were.rings && were.rings.map((lot) => lot.map((r) => r.map(line))), ...Object.fromEntries(['border', 'base', 'all', 'curve', 'curveOf', 'curveAll', 'top'].map((k) => [k, were[k] && { ...were[k], went: [...were[k].went, line] }])), v: now.v, p: were.p === a.p ? kept.p : null, also: were.also === (a.also ?? null) ? kept.also : were.also, went: how });   // (p: null: it became another piece since, not counted: that outline is not its)
    } else if (last?.v && isSame(last.v, v)) { if (last.p !== kept.p) this._were.set(a.id, { ...last, p: null, went: how }); }   // what it was in this Version later: points of its face
    else this._were.set(a.id, { spots: others, v: now.v, p: null, went: how });
    return kept;
  }

  /** _atEdge for each Area with lines. found: _lay's; scene: now. */
  _allAtEdge(found, scene) {
    const parts = new Map();
    for (const [a, m] of found) if (a.part != null && m.whole.flat) { if (parts.has(a.on)) parts.get(a.on).push(m); else parts.set(a.on, [m]); }
    for (const [a, m] of found) if (m.cutLines) this._atEdge(a, m, scene, new Map(a.part == null ? (parts.get(a.on) ?? []).filter((x) => this._onOneFace(m, x)).map((x) => [x.whole, x]) : []));
  }

  /**
   * An Area on a Part has no lines of its own where it is beside shapes on all of the Element: it has what those leave. One of those that went on to the edge (_goOn) may have nothing marked in its new end; so that this Area
   * does not go round through that, and have what is past it too, it gets the lines of that shape. Whether any did. laid: _lay's answer.
   */
  _besideEnds(store, laid) {
    const some = [...laid.found].filter(([a, m]) => a.cut && a.part == null && this._drawn.has(a.cut) && m.whole.flat), put = new Map();
    if (!some.length) return false;
    const m2 = (face, ring) => allOf(face.piece).reduce((t, x) => t + pieceOverlap(x, { outline: ring, holes: [] }), 0);
    for (const [b, m] of laid.found) {
      if (b.cut || b.part == null || !m.whole.flat || !m.face.piece) continue;
      const lines = new Map();
      for (const cut of new Set(some.flatMap(([a, o]) => (a.on === b.on && a.type === b.type && this._onOneFace(o, m) ? [a.cut] : [])))) {
        const { cut: drawn, ends } = this._drawn.get(cut), on = (list) => this._inSolid(b, m.of, m._c, list).map((l) => l.points.map((q) => to2(m.whole.flat.plane, q)));
        for (const i of new Set(ends.map(([line]) => line))) {
          if (!cut[i].closed || lines.has(JSON.stringify(cut[i]))) continue;
          const [now, was] = on([cut[i], drawn[i]]);
          if (m2(m.face, now) > LEAST && !(m2(m.face, was) > LEAST)) lines.set(JSON.stringify(cut[i]), { now: cut[i], was: drawn[i], ends: ends.filter(([line]) => line === i) });
        }
      }
      if (!lines.size) continue;
      const its = [...lines.values()], cut = its.map((x) => x.now);
      this._drawn.set(cut, { cut: its.map((x) => x.was), ends: its.flatMap((x, k) => x.ends.map(([, end, far]) => [k, end, far])) });
      put.set(b.id, { cut });
    }
    if (put.size) store.settle(put);
    return put.size > 0;
  }

  /** An Area's lines (its cut) where they went along with its Element (line, sure: goneSince's), with what is known of them. */
  _alongWith(cut, line, sure) {
    const now = cut.map((l) => ({ ...l, points: l.points.map(line) })), ends = this._ends.get(cut), drawn = this._drawn.get(cut);
    if (ends && sure) this._ends.set(now, ends);
    if (drawn && sure) this._drawn.set(now, { ...drawn, cut: this._alongWith(drawn.cut, line, sure) });
    return now;
  }

  /** The lines of an Area (cut: its own, or others in its place) in the frame of the solid of its Element (of), whose middle is c. */
  _inSolid(a, of, c, cut) { return cut.map((l) => ({ ...l, points: l.points.map((q) => arr(this._from.toScene(of.model, q, a.n).p.sub(c))) })); }

  /** The same on the face they cut of its mark m, [{ points: [[x, y], ...], closed }] (its own: the mark has them in that frame). */
  _linesOn(a, m, cut) { return (cut === m.cut && m.cutLines ? m.cutLines : this._inSolid(a, m.of, m._c, cut)).map((l) => ({ ...l, points: l.points.map((q) => to2(m.base.flat.plane, q)) })); }

  /** What Elements leave of the face an Area's lines cut, where it is up to them (its mark: m; not what other Areas have there: that is nothing the lines end at). */
  _upTo(m) {
    if (!m.by) return m.whole;
    const { parts } = this._cutBy({ x: m.on, c: m._c, face: m.whole, side: m.side }, this._from.store.near, []), i = parts[0]?.piece ? pieceAt(parts, to2(m.whole.flat.plane, m._at)) : -1;
    return i < 0 ? m.whole : this._baseOf(m.whole, parts, i);
  }

  /**
   * Keeps which ends of the lines of an Area (its mark: m), and which sides of a shape from edge to edge, reach the edge of the face they cut (_ends); where they cut more than one: on each. onParts: the marks of the Areas on
   * Parts on that face, of an Area on all of the Element: a shape may keep two parts of one of those apart, too. scene: now.
   */
  _atEdge(a, m, scene, onParts) {
    if (!m.cutLines) return;
    const by = this._ends.get(a.cut) ?? new Map(), was = by.get(m.by), base = this._id(m.base), key = [...onParts.keys()].map((x) => this._id(x)).sort().join();
    if (was?.bases.has(base) && was.key === key) return;
    const had = was?.scene === scene || was?.bases.has(base) ? was : null, lines = this._linesOn(a, m, a.cut), at = had?.bases.has(base) ? had.own : endsAtEdge(m.base, lines, this._cut(m.base, m.cutLines).extensions, m.whole, this._upTo(m));
    const own = !had || at === had.own ? at : at.map((x, i) => withBoth(x, had.own[i], a.cut[i].closed));
    const all = [...onParts].reduce((t, [face, x]) => apartOn(face, this._inSolid(a, m.of, x._c, a.cut).map((l) => ({ ...l, points: l.points.map((q) => to2(face.flat.plane, q)) })), m.whole, lines, t), own);
    this._ends.set(a.cut, new Map(by).set(m.by, { scene, bases: new Set([...(had?.bases ?? []), base]), key, own, at: all }));
  }

  /**
   * Lines whose ends reached the edge of the face they cut (_ends), and that is farther away now: they go on to it, for every Area with them, also over a shape
   * drawn there or an opening; so does a shape from edge to edge; and they are as drawn again when the edge is back there. The store gets them (not a step), and laid (_lay's answer) too, its
   * pieces being the same; or, when they cut it another way now, true is returned: all is to be laid again. scene: now.
   */
  _goOn(store, laid, scene) {
    const { toOwn } = this._from, keyOf = (on, by, cut) => `${on}\n${by ?? ''}\n${cut}`, now = new Map(), seen = new Set(), went = new Set();
    let isElse = false;
    for (const [a, m] of laid.found) {
      const ends = m !== this._marks.get(a.id) && m.cutLines ? this._ends.get(a.cut)?.get(m.by) : null, key = ends && keyOf(a.on, m.by, m.cutKey), base = ends && this._id(m.base);
      if (!ends || ends.bases.has(base) || seen.has(`${key}\n${base}`)) continue;
      seen.add(`${key}\n${base}`);
      let cut = now.get(key) ?? a.cut;
      const was = this._drawn.get(cut), withFar = (at, list) => at.map((x, i) => x && x.map((far, k) => list.find(([line, end]) => line === i && end === k)?.[2] ?? far));
      let { at: far } = ends, more = onToEdge(m.base, this._linesOn(a, m, cut), ends.at, m.whole);
      // (that Version again: what went on in it is where it was then, and no farther)
      const version = was || more.length ? this._versionOf(m.of) : null;
      if (was && was.version === version) more = more.filter((x) => !was.ends.some(([i, k]) => x.line === i && x.end === k));
      if (was && !was.ends.some(([i, k]) => more.some((x) => x.line === i && x.end === k))) {
        const lines = this._linesOn(a, m, was.cut), at = endsAtEdge(m.base, lines, lines.every((l) => l.closed) ? [] : cutFace(m.base, lines).extensions, m.whole, this._upTo(m));   // (only an open line is carried on)
        if (was.ends.every(([i, k, far]) => at[i]?.[k] != null && at[i][k] <= far + SAME)) { ({ cut } = was); isElse = true; far = withFar(far, was.ends); more = onToEdge(m.base, lines, ends.at, m.whole).filter((x) => !was.ends.some(([i, k]) => x.line === i && x.end === k)); }
      }
      if (more.length) {
        let next = cut.map((l) => ({ ...l, points: [...l.points] }));
        for (const { line, put } of more) for (const [k, to] of put) next[line].points[k] = toOwn(m.of.model, new THREE.Vector3(...to3(m.base.flat.plane, to)).add(m._c), new THREE.Vector3(...a.n)).p.map((v) => rounded(v, 1e6));
        const { cut: drawn, ends: had } = this._drawn.get(cut) ?? { cut, ends: [] };
        // (those of another piece that went on before, and were turned since: rounded another way, but the same lines)
        next = store.list.find((b) => b.on === a.on && b.cut && b.cut !== cut && isSameCut(b.cut, next))?.cut ?? next;
        this._drawn.set(next, { version, cut: drawn, ends: [...had, ...more.filter((x) => !had.some(([i, k]) => x.line === i && x.end === k)).map(({ line, end }) => [line, end, far[line][end]])] });
        far = withFar(far, more.map(({ line, end }) => [line, end, 0]));
        cut = next;
        isElse ||= more.some((x) => x.isElse);
      }
      if (cut !== a.cut) { now.set(key, cut); went.add(a.on); }
      this._ends.set(cut, new Map(this._ends.get(cut)).set(m.by, { scene, bases: new Set([base]), key: null, own: far.map((x, i) => (ends.own[i] ? x : null)), at: far }));   // (key: what Parts say is looked at anew)
    }
    if (!now.size) return false;
    const lines = new Map(), keys = new Map([...now.values()].map((cut) => [cut, JSON.stringify(cut)]));
    const its = store.list.flatMap((a) => { const cut = a.cut && went.has(a.on) && now.get(keyOf(a.on, a.by, laid.found.get(a)?.cutKey ?? JSON.stringify(a.cut))); return cut ? [[a, cut]] : []; });
    store.settle(new Map(its.map(([a, cut]) => [a.id, { cut }])));
    for (const [a, cut] of its) {
      const kept = this._stood.get(a.c)?.kept, m = laid.found.get(a);
      if (kept?.cut === a.cut) kept.cut = cut;
      if (isElse || !m) continue;
      const cutKey = keys.get(cut), key = `${this._id(m.base)}\n${cutKey}`, by = this._cuts.get(m.base);
      if (!lines.has(key)) { lines.set(key, this._inSolid(a, m.of, m._c, cut)); by.set(lines.get(key), by.get(m.cutLines)); }   // (the same pieces)
      Object.assign(m, { cut, cutKey, cutLines: lines.get(key) });
      for (const x of [laid.found, laid.has, laid.claims]) x.set(store.get(a.id), x.get(a));
    }
    return isElse;
  }

  /** The triangles of x (or of its _solid) that face so (n), no farther than most (m) in front of or behind a point (Vector3s, as built): [{ f: which, at: its corners, mid: its middle, about its solid's, size: m², off: how far }]. */
  _facing(x, point, n, most, cos = 0.9999) {
    const { s, c } = x.s ? x : this._solid(x), q = [point.x - c.x, point.y - c.y, point.z - c.z], N = arr(n), at = (f, k) => AXES.map((i) => s.p[3 * s.t[3 * f + k] + i]), out = [];
    for (let f = 0; f < s.t.length / 3; f++) {
      const a = at(f, 0), off = Math.abs(dot(q.map((v, i) => v - a[i]), N));
      if (off > most) continue;
      const b = at(f, 1), d = at(f, 2), u = b.map((v, i) => v - a[i]), w = d.map((v, i) => v - a[i]), m = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...m);
      if (l > 0 && dot(m, N) > cos * l) out.push({ f, at: [a, b, d], mid: a.map((v, i) => (v + b[i] + d[i]) / 3), size: l / 2, off });
    }
    return out;
  }

  /** The triangles of x that lie on what a gentle face was (top: _remember's), as _facing's. */
  _onTop(x, top, model) {
    const kept = this._solid(x), { s } = kept, curve = this._curveIn(kept, top, model), out = [];
    for (let f = 0; f < s.t.length / 3; f++) {
      const on = lyingOn(s, [f], curve);
      if (!(on.area > 0)) continue;
      const at = [0, 1, 2].map((k) => AXES.map((i) => s.p[3 * s.t[3 * f + k] + i]));
      out.push({ f, at, mid: AXES.map((i) => (at[0][i] + at[1][i] + at[2][i]) / 3), size: on.area, off: Math.abs(on.off) });
    }
    return out;
  }

  /** Of the triangles of x that face so (n) and lie in the plane of a point (Vector3s, as built), or nearly, the middle of the one nearest to it; null for none. */
  _nearestOn(x, point, n, isGentle = false) {
    const { c } = this._solid(x), q = arr(point.clone().sub(c)), far = (t) => Math.hypot(...t.mid.map((v, i) => v - q[i]));
    const best = (isGentle ? this._facing(x, point, n, Infinity, GENTLY) : this._facing(x, point, n, 0.01)).reduce((a, b) => (a && far(a) <= far(b) ? a : b), null);
    return best && new THREE.Vector3(...best.mid).add(c);
  }

  /**
   * What x still has of the flat face, or the piece of one, that an Area was (were: _remember's), when no point it is remembered by is on it any more:
   * the middle of the biggest triangle that is in what it was, else of the one with most of that; null for none. point, n: as _facing's; lay(q): a point of were in Scene coordinates; on: the triangles asked instead of _facing's.
   */
  _leftOf(x, were, point, n, lay, on = null) {
    const kept = this._solid(x);
    if (kept.without?.has(were)) return null;   // (asked before)
    const edges = were.rings ? were.rings.flat().flatMap(sides) : were.border ? this._borderOf(were.border) : null;
    const { c } = kept, plane = sketchPlane(arr(point.clone().sub(c)), arr(n)), at = (q) => to2(plane, arr(lay(q).sub(c))), old = edges?.map((e) => e.map(at)) ?? null, box = old ? boxOf(old.flat()) : [-Infinity, -Infinity, Infinity, Infinity];
    const near = (on ?? this._facing(x, point, n, REACH)).map((t) => ({ ...t, outline: t.at.map((q) => to2(plane, q)) })).filter((t) => !apart(box, boxOf(t.outline), 0));
    const most = (list) => { const least = list.reduce((m, t) => Math.min(m, t.off), Infinity); return list.filter((t) => t.off < least + 0.01).reduce((a, b) => (a && a.size >= b.size ? a : b), null); };   // (in the plane nearest to its own)
    let best = most(near.filter((t) => !old || isBetween(old, to2(plane, t.mid))));
    if (!best && were.rings) { const was = pieceOfLots(were.rings.map((lot) => lot.map((r) => r.map(at)))); best = most(near.map((t) => ({ ...t, size: pieceOverlap(t, was) })).filter((t) => t.size > LEAST)); }
    if (!best) (kept.without ??= new WeakSet()).add(were);
    return best && new THREE.Vector3(...best.mid).add(c);
  }

  /**
   * Where an Area's face is now: { r: _find's, p: the point it is kept by, spot: null, or another
   * point it was found by, { p, n } } (Vector3s; n as kept); null when it is no longer there.
   */
  _where(a, on, toScene) {
    const { model } = hostOf(on), at = toScene(model, a.p, a.n).p, were = this._were.get(a.id);
    for (const spot of [null, ...(were?.spots ?? [])]) {
      const { p, n } = toScene(model, (spot ?? a).p, (spot ?? a).n), r = this._find(on, p, n, REACH);
      if (r) return { r, p: at, spot: spot && { p, n: spot.n } };
    }
    if (were?.rings || were?.border || were?.top) {   // an opening where all of them were: what is left of it beside that
      const { n } = toScene(model, a.p, a.n), p = this._leftOf(on, were, at, were.top ? V3(XYZ[1]).multiplyScalar(Math.sign(n.y) || 1) : n, (q) => toScene(model, q, a.n).p, were.top ? this._onTop(on, were.top, model) : null), r = p && this._find(on, p, n, REACH);
      if (r) return { r, p: at, spot: { p, n: a.n } };
    }
    if (were?.curve) {   // the same for a curved one: the biggest triangle on what it was, of those nearest to that
      const kept = this._solid(on), curve = this._curveIn(kept, were.curve, model), there = Array.from({ length: kept.s.t.length / 3 }, (_, f) => ({ f, ...lyingOn(kept.s, [f], curve) })).filter((x) => x.area > 0), least = Math.min(...there.map((x) => Math.abs(x.off)));
      const best = there.filter((x) => Math.abs(x.off) < least + 0.01).reduce((x, y) => (x && x.area >= y.area ? x : y), null);
      if (best) { const { q, n } = this._middleOf(kept.s, [best.f]), p = new THREE.Vector3(...q).add(kept.c), r = this._find(on, p, V3(n)); if (r) return { r, p: at, spot: { p, n: this._from.toOwn(model, p, V3(n)).n } }; }
    }
    if (were?.went === 'turned' && !on.part) {   // the Element has the same faces still: where it is nearest to its point on this one
      const n = toScene(model, a.p, a.n).n, p = this._nearestOn(on, at, n, !!were.top), r = p && this._find(on, p, n, REACH);
      return r ? { r, p: at, spot: { p, n: a.n } } : null;
    }
    if (!were?.went || !on.part) return null;
    // it went along with its Element out of the Zone its Part is in: what that has now of the same face
    for (const spot of [a, ...were.spots]) {
      const { p, n } = toScene(model, spot.p, spot.n), host = this._find(on.of, p, n, REACH), its = host && this._zoned(host)?.find((z) => z.zone === (on.zone ?? ''));
      if (!its) continue;
      const { face, s } = its, q = face.at ? pointOn(face.flat, face.at) : AXES.map((i) => AXES.reduce((t, k) => t + s.p[3 * s.t[3 * face.ids[0] + k] + i], 0) / 3), there = new THREE.Vector3(...q).add(host.c), r = this._find(on, there, n, REACH);
      if (r) return { r, p: at, spot: { p: there, n: spot.n } };
    }
    return null;
  }

  /**
   * Which of the pieces of its face an Area is, -1: none. q: its point, on their plane: the piece
   * it is in; else what is round an opening or a covered spot there now; else what is mostly what
   * the Area was (was(): that as a piece, null: all of the face, undefined: not known), the most
   * of it; full: of a full face any that has some of that. free(i): not one that another Area is found in.
   * went: whether its Element is somewhere else, and what stands against it maybe not, so that its point may be in another's: first the one with most of what it was.
   * isOff: whether its point says nothing: only that one, where what it was is known.
   */
  _pick(pieces, q, was, free, full = false, went = false, isOff = false) {
    const its = went || isOff ? was() : null;
    if (its) {
      const box = boxOfPiece(its), has = pieces.map((x) => (apart(box, this._box(x)) ? 0 : pieceOverlap(x.piece, its))), most = has.reduce((t, x) => Math.max(t, x), 0);
      if (most > LEAST) return has.indexOf(most);
      if (isOff) return -1;
    }
    const i = pieceAt(pieces, q);
    if (i >= 0) return i;
    const round = pieces.findIndex((x, k) => x.gaps?.some((g) => inRing(q, g)) && free(k));
    if (round >= 0) return round;
    const old = was();
    let best = -1, most = 0;
    if (old !== undefined) pieces.forEach((x, k) => {
      const over = old ? pieceOverlap(x.piece, old) : x.area;
      if (over > most && over > (full ? LEAST : x.area / 2) && free(k)) { most = over; best = k; }
    });
    return best;
  }

  /**
   * What a click at point (Vector3, as built) on the face found (faceAt) marks for that type:
   * { ...found, mark: the Area of the type there already (its record: of a split one its piece
   * there), or null, face: the whole face, or the piece there, cut: the lines (areas.js) Areas of
   * the type there are cut by, or null (then like: the mark of one of them, again: whether one has that piece already), by:
   * 'elements' when it is the part Elements leave there, whole: the whole face (of a Part's in several lots, _addLots, the one clicked), other: what the
   * other choice (all of it, or that part) would mark, or null when it is the same, back: the piece
   * of a split Area there that was taken off ({ id, zone }), or null, instead: Areas (ids) that all
   * of the face takes the place of: on Parts of the Element, or those in what of it is marked }. by and near:
   * the choice for a face with no Area of the type yet, and areas.js near. What the Element's
   * Areas on its Parts have (or, on a Part, those on all of it) is not marked again. On a spot
   * that is covered face is null, and covered what covers it: { e: an Element } or { a: an Area }.
   * toDraw: for a shape to be drawn there: beside the Areas there are, instead of none.
   * quick: for a pointer on its way: null when the part takes long to work out, and later: true
   * when only `other` was left out.
   */
  target(found, type, point, { by = null, near = NEAR, toDraw = false } = {}, quick = false) {
    const p = [point.x - found.c.x, point.y - found.c.y, point.z - found.c.z], whole = found.face, host = hostOf(found.x);
    /** All of the face there: of one in lots the one clicked. */
    const lot = whole.lots ? whole.lots[pieceAt(whole.lots, to2(whole.flat.plane, p))] ?? whole.lots[0] : whole.halves ? halfWith(found, p) ?? whole.halves[0] : whole, side = whole.halves ? this._sideOf(found, lot) : lot;
    const same = this.marks.filter((a) => a.type === type && a.of === host), here = same.filter((a) => a.on === found.x && a.face.id === whole.id);
    // each face has a plane of its own, about the point it was found by
    const at = (face) => to2(face.flat.plane, p), out = { ...found, whole: side, mark: null, cut: null, like: null, by: null, other: null, back: null, instead: [] };
    // on this face; or, the Element cut into Parts, on all of it or on that Part
    const n = whole.flat ? normalOf(whole.flat.plane).map((v) => found.side * v) : null;
    const hits = here.filter((a) => (a.face.flat ? !a.face.piece || inPiece(a.face.piece, at(a.face)) : !whole.halves || a.face.halves.some((h) => lot.ids.includes(h.ids[0])))), others = () => same.filter((a) => a.on !== found.x && (a.on === host || found.x === host) && this._holds(a, point, n));
    /** What a mark has there: { z: the piece in that Zone, or null, item: its record, or undefined: taken off, or another's }. */
    const there = (a) => {
      const q = [point.x - a._c.x, point.y - a._c.y, point.z - a._c.z];
      const z = a.pieces && (a.pieces.find((x) => isOn(x.s, { face: x.face, side: a.side }, q, null)) ?? a.pieces[0]), item = a.items.find((x) => !z || x.zoneId === z.zone);
      return { z, item: item && item.face !== (z?.face ?? a.face) && !isOn(a._s, { face: item.face, side: a.side }, q, null) ? undefined : item };
    };
    // one that has it, before one whose piece there was taken off: of those the full face
    let over = hits.find((a) => there(a).item);
    if (!over) { hits.push(...others()); over = hits.find((a) => there(a).item) ?? hits.find((a) => a.pieces && !a.by) ?? hits.find((a) => a.pieces); }
    if (over) {
      const { z, item } = there(over);
      const its = { s: z?.s ?? over._s, c: over._c, side: over.side, face: z?.face ?? over.face, cut: over.cut, by: over.by };
      return item ? { ...out, ...its, mark: item } : { ...out, ...its, back: { id: over.id, zone: z.zone } };
    }
    // (what others of the type have on the face, theirs also then)
    const onIt = whole.flat ? same.filter((a) => a.items.length && this._onOneFace({ on: found.x, whole, _c: found.c, side: found.side }, a)) : [], free = (face) => (toDraw ? face : this._free(face, found.c, onIt) ?? face);
    let piece = null;   // of all of the face, by lines
    for (const a of [...here].reverse()) {
      if (!a.lined || (a.base.piece && !inPiece(a.base.piece, at(a.base)))) continue;
      const base = a.base.piece ? a.base : whole, pieces = this._pieces(base, a.cutLines), i = pieceAt(pieces, at(base));
      if (i < 0) continue;
      // (a click for a part by Elements marks what is free of one, not a piece of all of the face that would come over others there)
      if (by === 'elements' && !a.by && !toDraw && onIt.some((x) => x.by || x.on !== a.on || x.cutKey !== a.cutKey)) { piece ??= pieces[i]; continue; }
      // (by a hair beside one of them, on its edge: that piece again)
      const again = here.some((x) => x.lined && x.cutKey === a.cutKey && x.by === a.by && inPiece(pieces[i].piece, x.face.at));
      return { ...out, face: a.by && !again ? free(pieces[i]) : pieces[i], cut: a.cut, like: a, by: a.by, again };
    }
    // those on Parts go when all of it is marked
    const instead = (face) => (found.x !== host || toDraw ? [] : same.filter((a) => a.on !== host && isOn(found.s, { face, side: found.side }, a._at.map((v, i) => v + a._c.getComponent(i) - found.c.getComponent(i)), n)).map((a) => a.id));
    if (!whole.flat) return { ...out, face: side, instead: instead(side) };
    // shapes on a face with parts marked go on in those parts; a click on all of it takes the place of those, and of full faces that have some of it, in what it marks
    // (one that others came over by what it has still)
    const onFace = (face, a, x) => isOnFace(face, to2(whole.flat.plane, inside(x).map((v, i) => v + a._c.getComponent(i) - found.c.getComponent(i)))), isLess = (a) => a.items.some((x) => !a.claim.includes(x.face));
    const parts = here.filter((a) => a.by), within = (face) => here.filter((a) => face && (a.by || !a.lined) && (isLess(a) ? a.items.some((x) => onFace(face, a, x)) : onFace(face, a, a))).map((a) => a.id);
    if (toDraw && parts.length) by = 'elements';
    const before = this._marked(type), part = (r) => (r.parts[0] === whole ? whole : r.parts[pieceAt(r.parts, at(whole))] ?? null);
    // all of it, but for what is marked: on a Part, by Areas on all of the Element; for a shape, by those on its Parts
    const own = toDraw || found.x !== host ? before.filter((b) => hostOf(b.on) === host && b.on !== found.x) : [];
    if (quick && own.length && whole.flat.edges.length > SIDES) return null;
    const left = own.length ? this._cutBy(found, null, own) : null, full = left ? part(left) : lot;
    const all = { ...out, face: full, covered: full ? null : left.covers[left.coverAt(at(whole))] ?? null, instead: [...instead(lot), ...within(full)] };
    if (quick && this.isBusy(found, near, before)) return by === 'elements' ? null : { ...all, later: true };
    const cut = this._cutBy(found, near, before), room = part(cut), mine = room && free(room), differs = mine && full && mine !== full && Math.abs(mine.area - full.area) > LEAST;
    if (by !== 'elements') return { ...all, other: differs ? mine : null };
    if (!mine) return { ...out, by, face: null, covered: cut.covers[cut.coverAt(at(whole))] ?? null, other: lot };
    return { ...out, by, face: mine, other: differs ? piece ?? full : null, instead: instead(mine) };
  }

  /** The pieces a mark's lines cut its face (or its part of it) into, marked or not. */
  piecesOf(a) { return a.cutLines ? this._pieces(a.base, a.cutLines) : []; }

  /** The marks a's lines cut its face (or its part of it) into, a's own among them: those of its type cut by the same lines. a: a mark, or a record of one. */
  together(a) {
    const m = a.mark ?? a, same = (x) => x.lined && x.type === m.type && x.on === m.on && x.face.id === m.face.id && x.cutKey === m.cutKey && x.by === m.by;
    return m.lined ? this.marks.filter((x) => same(x) && (!m.base.piece || inPiece(m.base.piece, to2(m.base.flat.plane, to3(x.face.flat.plane, x.face.at))))) : [m];
  }

  /** A flat face cut by lines ([{ points: [[x, y, z], ...], closed }], in the solid's frame): cutFace's answer, kept with the face. */
  _cut(face, lines) {
    let by = this._cuts.get(face);
    if (!by) this._cuts.set(face, by = new Map());
    if (!by.has(lines)) by.set(lines, cutFace(face, lines.map((l) => ({ points: l.points.map((q) => to2(face.flat.plane, q)), closed: l.closed }))));
    return by.get(lines);
  }
  _pieces(face, lines) { return this._cut(face, lines).pieces; }
  /** Some of those pieces (which: the first the one it is about) as one, kept with them. */
  _several(face, lines, which) {
    const cut = this._cut(face, lines), key = which.join(), kept = cut.several ??= new Map();
    if (!kept.has(key)) kept.set(key, asOne(which.map((i) => cut.pieces[i])));
    return kept.get(key);
  }

  /** Points of a face's (or a piece's) triangles, in front of it by lift, about its solid's middle c: { positions, normals }. */
  static sheet({ s, face, side }, lift = LIFT) {
    if (face.piece && face.flat.gentle) {   // right on it, triangle by triangle
      const its = face.flat.gentle.sheet(face.piece.mesh ?? triangles(face.piece.outline, face.piece.holes)), { gentle } = face.flat, way = side * Math.sign(normalOf(gentle.plane)[1] || 1);
      const corners = its.flatMap(({ at, f }) => { const n = AXES.map((i) => side * (gentle.s.n[9 * f + i] + gentle.s.n[9 * f + 3 + i] + gentle.s.n[9 * f + 6 + i]) / 3); return (side > 0 ? at : [...at].reverse()).map((q) => ({ q: q.map((v, i) => v + (i === 1 ? way * lift : 0)), n })); });
      return { positions: Float32Array.from(corners.flatMap((x) => x.q)), normals: Float32Array.from(corners.flatMap((x) => x.n)) };
    }
    if (face.piece) {
      const { plane } = face.flat, n = normalOf(plane).map((x) => side * x), { all, tris } = face.piece.mesh ?? triangles(face.piece.outline, face.piece.holes);
      const at = all.map((q) => to3(plane, q).map((x, i) => x + lift * n[i]));
      const corners = tris.flatMap(([a, b, c]) => (side > 0 ? [a, b, c] : [c, b, a]));
      return { positions: Float32Array.from(corners.flatMap((i) => at[i])), normals: Float32Array.from(corners.flatMap(() => n)) };
    }
    const positions = new Float32Array(face.ids.length * 9), normals = new Float32Array(face.ids.length * 9);
    face.ids.forEach((f, i) => {
      for (let k = 0; k < 3; k++) {
        const v = 3 * s.t[3 * f + (side > 0 ? k : 2 - k)], m = 9 * f + 3 * (side > 0 ? k : 2 - k), o = 9 * i + 3 * k;
        for (let j = 0; j < 3; j++) {
          normals[o + j] = side * s.n[m + j];
          positions[o + j] = s.p[v + j] + lift * normals[o + j];
        }
      }
    });
    return { positions, normals };
  }

  /**
   * What each Area of a list (areas.js) has of its face, the scene as it is now and left so; near: areas.js near. first: Areas (ids, a Set) that
   * others on their Element do not divide, as if they had come over all of them; holds: whether one with nothing left divides others' faces still
   * where that would be no one's else (not to see what comes into its place when it goes). Returns { found: Map: the Area -> its mark (above),
   * has: Map: it -> { pieces, shown } (_has; shown: less of a piece, _left, where another has the rest), gave: a Set of those that left some to
   * another, parts: Map: it -> what its face is cut into, claims: Map: it -> what it marks, also where another has it: { a: it, m: its mark, all: _has's,
   * faces: those of all.shown, ... }, those with nothing left too, settled: Map: the id -> where it is found now, for those found by
   * another point, faceKey: Map: it -> a text, the same for all of its type on its face }.
   */
  _lay(list, near, first = new Set(), holds = true) {
    // Element by Element, so each solid is made once
    const { element, toScene } = this._from, was = this._marks, order = new Map(list.map((a, i) => [a, i]));
    // what Areas cut by the same lines share: the face, the lines in the solid's frame
    const faces = new Map(), cuts = new Map();
    const at = new Map();        // where each is: { r, p (q: before it was settled), spot: _where's (p on the solid), on, sig, old: its mark, when nothing about it changed }
    const settled = new Map();   // Areas (id) found by another point: that one, on the solid
    /** A mark made anew: base: the face its lines cut, to: lined's. */
    const mark = (a, { r, on, sig, p }, cutKey, base, to) => ({
      id: a.id, of: hostOf(on), on, side: r.side, face: to.face, whole: r.face, base, lined: to.piece >= 0, cut: a.cut ?? null, shape: !!a.shape, cutKey, cutLines: to.lines, by: a.by && r.face.flat ? a.by : null,
      _c: r.c, _s: r.s, _sig: sig, _meshes: on.meshes, _piece: to.piece, _pieces: to.pieces ?? [to.piece], _p: a.p, _at: p, _also: a.also ?? null, _alsoNow: to.also ?? null, _own: to.own ?? null,
    });
    const full = new Map();      // full faces -> what each marked when it was laid last
    /** A point of an Area's File on a plane about its solid's middle. */
    const laidOn = (a, t, plane, q) => to2(plane, arr(toScene(hostOf(t.on).model, q, a.n).p.sub(t.r.c)));
    /** What an Area was last, as a piece on a plane about its solid's middle; null: all of the face, undefined: not known. */
    const outlineOf = (a, t, plane) => {
      const were = this._were.get(a.id);
      return were && (were.rings && pieceOfLots(were.rings.map((lot) => lot.map((r) => r.map((q) => laidOn(a, t, plane, q))))));
    };
    /** One of the pieces of its face for an Area (_pick); others: whether two Areas may be in one of them; isFull: whether it is a full face; mayBe(piece): of one with lines that went along with its Element, off its face or out of its Zone: whether it can be that, the nearest then. */
    const pick = (a, t, pieces, { plane, gentle }, others, isFull = false, mayBe = null) => {
      const on = (q) => to2(plane, q), known = this._were.get(a.id), isIts = !!known && known.p === a.p, isElse = isIts && !!known.went && (others || t.p !== t.q || !!t.on.part);
      // (of one with lines, whose point is cut out, or that has the one of the part round it since: what the lines give it, no other piece of that part)
      const isMoved = !others && t.p !== t.q, own = on(isMoved ? t.q : t.p), isOff = isIts && !!a.cut && (isMoved || (!!t.spot && pieceAt(pieces, own) < 0));
      let i = this._pick(pieces, own, () => outlineOf(a, t, plane), (k) => others || ![...at].some(([b, u]) => b !== a && b.type === a.type && u.on === t.on && u.r.face.id === t.r.face.id && (b.by ?? null) === (a.by ?? null) && pieceAt(pieces, on(u.p)) === k), isFull, isElse, isOff);
      if (i < 0 && isFull && full.has(a)) i = this._pick(pieces, on(t.p), () => full.get(a).piece ?? null, () => true, true);
      if (i < 0 && (known?.went ? mayBe || t.on.part : isMoved && !isIts)) { const some = mayBe ? pieces.filter((x) => mayBe(x)) : pieces; i = pieces.indexOf(some[pieceAt(some, own, Infinity)]); }
      if (i >= 0 && (t.spot || pieceAt(pieces, on(t.p)) !== i)) { t.p = arr(this.spotIn({ ...t.r, x: t.on }, pieces[i]).sub(t.r.c)); settled.set(a.id, t); }
      return i;
    };
    /**
     * Which other pieces of its face an Area has beside the one it is found in (i): an opening that came with a newer Version cut what it was in two, or
     * more, or what cuts the face is between them. As a rule []. With what it was known, those that are mostly of that; and, of those that no line divides from
     * that one, one all in what the face has more now, unless another in between was not its; else (a file just opened, or drawn again) those it has a point in.
     * Never one another Area is found in. pieces: those its lines cut, or without any the parts of the face (then none that something covers divides from it).
     */
    const besides = (a, t, pieces, i, plane) => {
      const known = this._were.get(a.id), were = known?.p === a.p && known.also === (a.also ?? null) && (!a.cut || (known.rings && known.base)) ? known : null, key = JSON.stringify(a.cut), isBeside = (x) => x.cell === pieces[i].cell;
      const box = were?.rings && a.cut ? boxOf(were.rings.flat(2).map((q) => laidOn(a, t, plane, q))) : null, isNear = (x) => isBeside(x) || (a.cut ? !!box && !apart(box, this._box(x), 0) : pieces === t.r.face.lots);
      const some = were || a.also ? pieces.flatMap((x, k) => (k !== i && (!were || isNear(x)) ? [k] : [])) : [];
      if (!some.length) return some;
      const isOthers = (k) => [...at].some(([b, u]) => b !== a && !b.cut === !a.cut && b.type === a.type && u.on === t.on && u.r.face.id === t.r.face.id && (b.by ?? null) === (a.by ?? null) && inPiece(pieces[k].piece, to2(plane, u.p)) && JSON.stringify(b.cut) === key);
      const points = were && (a.cut || a.by) ? [] : (a.also ?? []).map((q) => laidOn(a, t, plane, q)), has = (k) => points.some((q) => inPiece(pieces[k].piece, q)) && !isOthers(k);
      if (!were) return some.filter(has);
      const free = some.filter((k) => !isOthers(k));
      if (!were.rings && !were.border) return free.filter((k) => isBeside(pieces[k]));   // (it was all of the face, one with very many edges)
      const on = (edges) => edges.map((e) => e.map((q) => laidOn(a, t, plane, q))), was = on(were.rings ? were.rings.flat().flatMap(sides) : this._borderOf(were.border)), face = were.rings ? on(this._borderOf(were.base)) : was, m2 = (k, lines, has) => {
        const x = pieces[k], box = boxOfPiece(x.piece), some = lines.filter((e) => !apart(boxOf(e), box)), its = edgesOf(x);
        // (none goes through it, only along its edges: all of it or nothing)
        if (some.every((e) => its.some(([p, q]) => e.every((r) => nearestOn(r, p, q).d <= CRACK)))) return has(x.at) ? x.area : 0;
        return coveredArea(x, { lines: some, has });
      };
      /** isBetween for what is in piece k: without the edges no way from there to the right meets. */
      const between = (k, edges) => { const box = boxOfPiece(pieces[k].piece), some = edges.filter(([p, q]) => Math.max(p[0], q[0]) >= box[0] && Math.max(p[1], q[1]) >= box[1] && Math.min(p[1], q[1]) <= box[3]); return (q) => isBetween(some, q); };
      const its = new Map(free.map((k) => [k, m2(k, was, between(k, was))])), not = new Map(free.map((k) => [k, (([ofFace, ofIts]) => m2(k, [...was, ...face], (q) => ofFace(q) && !ofIts(q)))([between(k, face), between(k, was)])])), isNew = (k) => its.get(k) <= LEAST && not.get(k) <= LEAST;
      // (a full face that was a part of it by Elements before: every lot it had a piece in)
      const mine = free.filter((k) => (its.get(k) > LEAST && its.get(k) >= not.get(k)) || has(k)), near = some.filter((k) => isBeside(pieces[k])), more = near.filter((k) => free.includes(k) && !mine.includes(k) && isNew(k));
      return more.length && near.every((k) => mine.includes(k) || more.includes(k)) ? free.filter((k) => mine.includes(k) || more.includes(k)) : mine;
    };
    /** The piece of base a's lines leave it in: { piece: which, face, lines, pieces: that one and those besides, also: areas.js }; piece -1: they cut nothing; null: none is it. */
    const lined = (a, t, base, key) => {
      const which = `${key}\n${JSON.stringify(a.cut)}`;
      let lines = cuts.get(which);
      if (!lines) cuts.set(which, lines = this._inSolid(a, hostOf(t.on), t.r.c, a.cut));
      const pieces = this._pieces(base, lines);
      // (what went along out of its Zone does not become a piece on the other side of a line, or the one round a shape: that it was not)
      const { plane } = base.flat, isBeside = (x) => !lines.some((l) => isAcross(l.points.map((q) => to2(plane, q)), l.closed, to2(plane, t.q), x.at));
      // (all of a shape, or of the inside of a closed line, covered: what is left is the face round it, which that Area never marked)
      const inShape = (q) => lines.some((l) => l.closed && inRing(q, l.points.map((v) => to2(plane, v)))), isRound = (x) => inShape(to2(plane, t.q)) && !inShape(x.at ?? to2(plane, t.p));
      if (pieces.length < 2 && isRound(pieces[0])) return null;
      if (pieces.length < 2) return t.spot && this._were.get(a.id)?.went && !isBeside(pieces[0]) ? null : { piece: -1, face: base, lines };
      const piece = pick(a, t, pieces, base.flat, false, false, isBeside);
      if (piece < 0 || isRound(pieces[piece])) return null;
      const more = besides(a, t, pieces, piece, plane);
      return more.length ? { piece, face: this._several(base, lines, [piece, ...more]), lines, pieces: [piece, ...more], also: alsoIn(a, t, pieces, more, base.flat) } : { piece, face: pieces[piece], lines };
    };
    /** An Area's points in those pieces: its own, very array too when they are those it has, else one well inside. */
    const alsoIn = (a, t, pieces, more, { plane, gentle }) => {
      const had = (a.also ?? []).map((q) => ({ q, at: laidOn(a, t, plane, q) })), also = more.map((k) => had.find((x) => inPiece(pieces[k].piece, x.at))?.q ?? this._from.toOwn(hostOf(t.on).model, new THREE.Vector3(...pointOn({ plane, gentle }, pieces[k].at)).add(t.r.c), UP).p);
      return also.length === a.also?.length && also.every((q, i) => q === a.also[i]) ? a.also : also;
    };
    for (const a of [...list].sort((x, y) => (x.on < y.on ? -1 : x.on > y.on ? 1 : order.get(x) - order.get(y)))) {
      const e = element(a.on);
      if (!e) continue;
      // the Element clicked; its Part in that Zone, or all of it now it lies wholly in it
      const on = a.part == null ? e : e.parts ? e.parts.find((p) => (p.zone ?? '') === a.part) : a.part && e.zone === a.part ? e : null;
      if (!on) continue;
      const old = was.get(a.id);
      const sig = this._sigOf(on);
      const same = old && old.on === on && old._meshes === on.meshes && old._sig === sig && old.cut === (a.cut ?? null) && old._p === a.p && old._also === (a.also ?? null);
      if (same) {   // only what stands against it may have changed, or whether that cuts it
        at.set(a, { r: { x: on, c: old._c, s: old._s, face: old.whole, side: old.side }, on, sig, p: old._at, spot: null, old });
        continue;
      }
      const had = this._placed?.get(a.id), t = had && had.on === on && had.sig === sig && had.p === a.p ? had.t : this._where(a, on, toScene);
      this._placed?.set(a.id, { on, sig, p: a.p, t });
      if (!t) continue;
      // one face for all on it, the pointer's too: what cuts it is worked out once
      const key = `${on.key}\n${t.r.side}\n${t.r.face.id}`;
      if (!faces.has(key)) faces.set(key, this._known(t.r, on, sig) ?? t.r);
      const r = faces.get(key);
      at.set(a, { r, on, sig, p: arr(t.p.clone().sub(r.c)), spot: t.spot, old: null });
    }
    for (const [a, t] of at) { t.q = t.p; t.faceKey = `${t.on.key}\n${a.type}\n${t.r.side}\n${t.r.face.id}`; }   // faceKey: one for all of a type on it
    const cutBy = (a, r) => (a.by && r.face.flat ? a.by : null), some = list.some((a) => a.under);
    /** What each has, when those of none (Areas with nothing left) divide no other's face. Returns { claims, has, gave, parts, divide: those (ids) that divide another's }. */
    const lay = (none) => {
      // first, in the order of the list, what each marks (its claim): what an Area before marks of the same plane, on another Element or Part, stays its
      const claims = new Map(), parts = new Map(), divide = new Set(), before = new Map(), marked = (key) => before.get(key) ?? before.set(key, []).get(key);   // by type, and by type and Element
      settled.clear();
      for (const t of at.values()) t.p = t.q;
      for (const a of list) {
        const t = at.get(a), whole = t?.r.face, by = t && cutBy(a, t.r), cut = whole?.flat && a.cut ? a.cut : null;
        if (!t) continue;
        let own = by ? marked(a.type) : whole.flat ? this._level(t.r, marked(`${a.type} ${a.on}`)) : [];
        // (one that came over it, or that it came over, divides no face: of the two one has all it marks, the other what is left, below)
        if (some || first.has(a.id)) own = own.filter((b) => !(first.has(a.id) && hostOf(b.on) === hostOf(t.on)) && !oneIsOver(a, b.a));
        const cuts = by || own.length ? this._cutBy(t.r, by ? near : null, own) : { parts: whole.halves ?? lotsOfFace(whole), covers: [] }, pieces = cuts.parts, round = whole.halves ? this._onHalves(a, t, at) : null;   // round: of a curved one in halves
        for (const c of cuts.covers) if (c.a) divide.add(c.a.id);
        parts.set(a, pieces);
        const i = round ? round.its[0] : whole.halves ? -1 : pieces[0] === whole ? 0 : pick(a, t, pieces, whole.flat, true, !by && !cut), cutKey = cut ? JSON.stringify(cut) : '';
        if (!pieces[i]) continue;
        // (with lines all that only an opening divides, which those go over; else the part it is in, with those that were its before an opening came between)
        const more = pieces.length > 1 && !cut && !round ? besides(a, t, pieces, i, whole.flat.plane) : [], base = cut ? this._baseOf(whole, pieces, i) : round ? round.base : this._joined(pieces, [i, ...more].sort((x, y) => x - y));
        const its = round ? round.its : pieces.flatMap((x, k) => (k === i || more.includes(k) || (cut && (base === whole || x.cell === pieces[i].cell)) ? [k] : []));
        // the same part as before: nothing to do again
        const keep = t.old && t.old.base === base && t.old.cutKey === cutKey && t.old.by === by, to = keep ? { piece: t.old._piece } : cut ? lined(a, t, base, this._id(base)) : { piece: -1, face: base, lines: null, own: round?.own, also: round ? round.also : more.length ? alsoIn(a, t, pieces, more, whole.flat) : pieces[0] === whole && !by && a.part == null ? a.also ?? null : null };   // (one made the full face has them still, for when it is cut by Elements again)
        if (!to) continue;
        if (t.spot && (round || pieces[0] === whole) && to.piece < 0) { t.p = arr(t.spot.p.clone().sub(t.r.c)); settled.set(a.id, t); }   // (no piece of it: that has a point of its own, pick)
        const m = keep ? t.old : mark(a, t, cutKey, base, to), all = this._has(a, m), faces = all.shown.map((f) => f.face);
        claims.set(a, { a, m, all, faces, of: pieces[0] === whole ? whole : pieces, parts: its, cutKey, piece: to.piece, pieces: m._pieces, rank: by ? (cut ? 2 : 3) : cut ? 1 : 0, line: null, k: 0 });
        if (!by && !cut) full.set(a, m.face);
        if (none.has(a)) continue;
        const it = { on: m.on, faces, c: m._c, side: m.side, whole: m.whole, a: { id: a.id, under: a.under } };
        marked(a.type).push(it);
        marked(`${a.type} ${a.on}`).push(it);
      }
      // who has what two of a type on one face both mark: of those that came over each other the last; else a full face, then what lines cut out of one (shapes too),
      // then the parts by Elements, pieces of them before whole ones; else the one marked first
      const faces = new Map(), byId = new Map();
      for (const x of claims.values()) { const key = at.get(x.a).faceKey; if (faces.has(key)) faces.get(key).push(x); else faces.set(key, [x]); byId.set(x.a.id, x); }
      for (const g of faces.values()) {
        if (g.length < 2 || areApart(g)) continue;
        const ids = new Set(g.map((x) => x.a.id)), line = [], seen = new Set();
        const put = (x) => { if (seen.has(x)) return; seen.add(x); for (const id of x.a.under ?? []) if (ids.has(id)) put(byId.get(id)); line.push(x); };
        [...g].sort((x, y) => x.rank - y.rank || order.get(x.a) - order.get(y.a)).forEach(put);
        line.forEach((x, k) => { x.line = line; x.k = k; });
      }
      const has = new Map(), gave = new Set();
      /** What one has of what it marks: that without what those before it have. */
      const shownOf = (x) => {
        if (has.has(x.a)) return has.get(x.a).shown;
        has.set(x.a, x.all);   // (until it is known)
        const others = [], take = (y) => { for (const f of shownOf(y)) others.push({ face: f.face, c: y.m._c }); };
        for (let k = 0; k < x.k; k++) if (x.m.face.flat || x.parts.some((p) => x.line[k].parts.includes(p))) take(x.line[k]);   // (halves of a curved one: only who has one of them too)
        for (const id of x.a.under ?? []) { const y = byId.get(id); if (y && y.a.type === x.a.type && y.m.on !== x.m.on && this._onOneFace(x.m, y.m)) take(y); }
        const shown = others.length ? x.all.shown.map((f) => this._left(f, x.m, others)).filter(Boolean) : x.all.shown;
        if (shown.length < x.all.shown.length || shown.some((f, k) => f !== x.all.shown[k])) gave.add(x.a);
        has.set(x.a, { pieces: x.all.pieces, shown });
        return shown;
      };
      for (const x of claims.values()) shownOf(x);
      return { claims, has, gave, parts, divide };
    };
    // one with nothing left divides no other's face; but where it would have something then, it does: else that would be no one's
    let none = new Set(), r = lay(none);
    const stay = new Set(), isNone = (x) => !x || (x.all.shown.length > 0 && !r.has.get(x.a).shown.length);
    for (let k = 0; k < TRIES; k++) {
      if (holds) for (const a of none) if (!isNone(r.claims.get(a))) stay.add(a);
      const now = new Set([...r.claims.values()].filter((x) => isNone(x) && !stay.has(x.a) && (none.has(x.a) || r.divide.has(x.a.id))).map((x) => x.a));
      if (now.size === none.size && [...now].every((a) => none.has(a))) break;
      none = now;
      r = lay(none);
    }
    const found = new Map(), has = new Map();
    for (const [a, x] of r.claims) {
      const had = r.has.get(a);
      if (x.all.shown.length && (none.has(a) || !had.shown.length)) continue;   // all of it is another's
      found.set(a, x.m);
      has.set(a, had);
    }
    return { found, has, gave: r.gave, parts: r.parts, claims: r.claims, settled, faceKey: new Map([...at].map(([a, t]) => [a, t.faceKey])) };
  }

  /**
   * The Areas of the list (areas.js Areas) made, changed and taken away. element(key): the Element
   * with that key, or undefined; toScene(model, p, n): a point and a direction ([x, y, z]) in a
   * File's own coordinates, in Scene ones (frames.js fromOwn), toOwn(model, p, n): the other way;
   * zoneName(id); fileHere(key): whether that Element's File is in the scene. Returns { made, gone,
   * meshesIn, meshesOut }.
   */
  update(store, { element, toScene, toOwn, zoneName = () => '', fileHere = () => true }) {
    const scene = this.around.now();
    const out = { made: [], gone: [], meshesIn: [], meshesOut: [] };
    const next = new Map(), byElement = new Map(), was = this._marks;
    this.lost = [];
    this._from = { store, element, toScene, toOwn };
    this._follow(store);
    this._findHalves(store.list);
    this._placed = new Map();
    let laid = this._lay(store.list, store.near);
    if (store.uncut?.size) laid = this._cutByOwn(store, laid);
    // (again where one went on: what another Area is on may reach the edge only then)
    for (let k = 0; k < TRIES && this._goOn(store, laid, scene); k++) laid = this._lay(store.list, store.near);
    if (this._besideEnds(store, laid)) laid = this._lay(store.list, store.near);
    if (store.apart?.size) { laid = this._asOneNow(store, laid); for (const id of this.asOne.keys()) this.ownBodies.delete(id); }   // (told once)
    this._placed = null;
    const { found, has, claims, settled } = laid;
    this._marks = new Map();
    for (const a of store.list) {
      const e = element(a.on), m = found.get(a);
      if (!m) { if (fileHere(a.on)) this.lost.push(a); continue; }   // its File taken out: back with it
      const type = store.type(a.type), { pieces, shown } = has.get(a);
      Object.assign(m, { type: a.type, model: e.model, pieces, claim: claims.get(a).faces, items: [] });
      this._marks.set(a.id, m);
      if (m.whole.flat && m !== was.get(a.id)) { const stood = this._stood.get(a.c); if (stood) stood.face = this.standsBy(e, m.whole.flat, toOwn).face; }
      if (!this._were.has(a.id) || m !== was.get(a.id)) this._were.set(a.id, { ...this._remember(m, toOwn), v: this._stood.get(a.c)?.v, p: a.p, on: this._id(e.meshes) });
      if (this._links.has(m.whole)) { if (!this._hadIn.has(a.id)) this._hadIn.set(a.id, new Map()); this._hadIn.get(a.id).set(this._versionOf(e), m._alsoNow ? [m._own, ...m._alsoNow] : []); }
      if (!shown.length) this.lost.push(a);   // every piece it has now was taken off
      for (const f of shown) {
        const key = pieces ? pieceKey(a, f.zone) : areaKey(a);
        const rec = this.byKey.get(key) ?? { area: true, id: a.id, tone: null, colourEntries: null, match: true };
        const fresh = rec._from !== f;
        if (fresh) {
          const solid = f === m ? { x: m.on, s: m._s, face: m.face } : f;
          rec._from = f;
          rec._sheet = AreaItems.sheet({ s: solid.s, face: f.face, side: m.side });
          rec._src = this._material(solid);
        }
        const { items: _, pieces: __, ...shared } = m;
        Object.assign(rec, shared, { mark: m, key, face: f.face, on: f.on, split: !!pieces, zoneId: pieces ? f.zone : null, offset: e.offset, absent: !!type.off });
        rec.m = measured(rec.face, type);
        rec.d = areaData(a, {
          type, face: rec.face, host: e.d, key, material: rec._src, piece: !!pieces,
          zone: f.on.part ? f.on.d.zone : e.zone ? zoneName(e.zone) : '',
        });
        if (fresh) {
          if (rec.meshes) this._drop(rec, out);
          this._hang(rec, type.colour);
          out.made.push(rec);
        } else AreaItems.paint(rec, type.colour);
        rec.obj.userData = rec.d;
        next.set(key, rec);
        m.items.push(rec);
        if (byElement.has(e)) byElement.get(e).push(rec); else byElement.set(e, [rec]);
      }
    }
    this._allAtEdge(found, scene);
    const kept = new Set(next.values()), had = this.all;
    for (const r of had) {
      if (r.of) r.of.areas = null;
      if (kept.has(r)) continue;
      this._drop(r, out);
      out.gone.push(r);
    }
    for (const [e, list] of byElement) e.areas = list;
    this.byKey = next;
    // the one marked last first: two on one face are drawn the later over the other, and clicks should take what is seen
    this.root.children.length = 0;
    for (const r of [...next.values()].reverse()) this.root.children.push(r.obj);
    out.meshesIn = out.made.flatMap((r) => r.meshes);
    // what the Files changed, coming, going or moving
    for (const r of this.marks) {
      const was = this._nets.get(r.id), now = r.items.reduce((t, x) => t + x.m.net, 0);
      if (this._scene != null && scene !== this._scene && was != null && Math.abs(was - now) > 0.005) {
        const first = this.changed.get(r.id)?.was ?? was;
        if (Math.abs(first - now) > 0.005) this.changed.set(r.id, { was: first, now }); else this.changed.delete(r.id);
      }
      this._nets.set(r.id, now);
    }
    for (const list of [this.changed, this.asOne, this.ownBodies, this.toLook, this._were]) for (const id of list.keys()) if (!store.get(id)) list.delete(id);
    const own = new Map([...settled].filter(([id]) => this._marks.has(id)).map(([id, t]) => [id, this._ownPoint(t, toOwn)]));
    for (const m of this.marks) if (m._alsoNow !== m._also) own.set(m.id, { ...own.get(m.id), also: m._alsoNow });
    if (own.size) {
      // (what is remembered of it by the point it had is remembered by this one then)
      for (const [id, { p = store.get(id).p, also }] of own) {
        const { c, p: was } = store.get(id), { ps, kept } = this._stood.get(c) ?? {}, were = this._were.get(id);
        if (ps?.has(was)) ps.add(p);
        if (kept?.p === was) { kept.p = p; if (also !== undefined) kept.also = also; }
        if (were?.p === was) { this._past.set(store.get(id), { ...were, also: store.get(id).also ?? null }); were.p = p; if (also !== undefined) were.also = also; }
      }
      store.settle(own);
      for (const id of own.keys()) { const m = this._marks.get(id); m._p = store.get(id).p; m._also = m._alsoNow; }
    }
    this._scene = scene;
    this._list = store.list;
    return out;
  }

  /** What of its face a mark is, by a (its record): { pieces: _zoned's when it is split at the Zones, else null, shown: those not taken off, or the mark itself }. */
  _has(a, m) {
    const pieces = a.split ? this._zonesOf(m) : null, off = a.split && a.not ? a.not : [];
    // (not cut, but wholly in a Zone it was taken off in: off there too)
    return { pieces, shown: pieces ? pieces.filter((x) => !off.includes(x.zone)) : m.on.zone && off.includes(m.on.zone) ? [] : [m] };
  }

  /** The point an Area is found by now, to be kept. */
  _ownPoint({ r, on, p, spot }, toOwn) {
    const n = r.face.flat ? normalOf(r.face.flat.plane).map((v) => r.side * v) : [0, 0, 1], own = toOwn(hostOf(on).model, new THREE.Vector3(...p).add(r.c), new THREE.Vector3(...n));
    return r.face.flat ? own : { p: own.p, n: spot.n };
  }

  /** The material most of the face has, by name. */
  _material({ x, s, face }) {
    const count = new Map();
    for (const f of face.ids) count.set(s.src[f], (count.get(s.src[f]) ?? 0) + 1);
    const [src] = [...count].reduce((a, b) => (b[1] > a[1] ? b : a));
    return (x.meshes[src] ?? x.meshes[0]).material?.name || null;
  }

  _hang(rec, colour) {
    const { positions, normals } = rec._sheet;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    // drawn over the face it lies on, however far away (batches.js)
    const material = new THREE.MeshStandardMaterial({ color: colour, side: THREE.DoubleSide, roughness: 0.85, metalness: 0, polygonOffset: true });
    material.name = rec._src ?? '';   // Colour by Material: the face's
    const mesh = new THREE.Mesh(geometry, material);
    const group = new THREE.Group();
    group.name = `Area ${rec.key}`;
    group.add(mesh);
    group.parent = this.root;
    rec.outline = null;
    if (rec.face.piece || (rec.split && rec.mark.pieces.length > 1)) {
      // the way the face looks there: a curved one's border has it
      const flat = rec.face.flat && normalOf(rec.face.flat.plane), ends = rec.face.border.flatMap((e) => { const n = (flat ?? e.n).map((x) => rec.side * x); return e.map((q) => ({ q, n })); });
      const edges = new THREE.BufferGeometry();
      edges.setAttribute('position', new THREE.Float32BufferAttribute(ends.flatMap(({ q, n }) => q.map((x, i) => x + LIFT * n[i])), 3));
      edges.setAttribute('normal', new THREE.Float32BufferAttribute(ends.flatMap((e) => e.n), 3));
      const line = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: OUTLINE }));
      line.material.userData.onFace = true;   // lines.js
      line.raycast = () => {};                // clicks take the sheet
      group.add(line);
      rec.outline = [line];
    }
    rec.obj = group;
    rec.meshes = [mesh];
    rec._colour = colour;
    rec.box0 = geometry.boundingBox.clone().translate(rec._c);
    rec.center0 = rec.box0.getCenter(new THREE.Vector3());
    this.place(rec);
  }

  /** An Area in another colour; the Look draws it so when it is asked again. */
  static paint(rec, colour) {
    if (rec._colour === colour) return;
    for (const m of rec.meshes) m.material.color.set(colour);
    rec._colour = colour;
  }

  /** An Area where its Element is drawn now (Explode). */
  place(rec) {
    rec.obj.position.copy(rec._c).add(rec.offset);
    rec.obj.updateMatrixWorld(true);
  }

  _drop(rec, out) {
    out.meshesOut.push(...rec.meshes);
    for (const m of [...rec.meshes, ...(rec.outline ?? [])]) { m.geometry.dispose(); m.material.dispose(); }
    rec.obj.parent = null;
  }
}
