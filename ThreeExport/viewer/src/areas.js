// Areas (CONTEXT.md: Area, Area type): faces of Elements marked with a click, each an item of its
// own for formwork, paint, tiles: with its area, its own parameters, a row in Quantities. This is
// the list, its types and what each change is called; finding the faces is faces.js, the Areas in
// the scene areascene.js.
//
// What is kept is the click, not the number, so an Area is measured again when a newer Version
// of its File comes in:
//   { id: 'a1', type: 't1', on: Element key, part: null, or the id of the Zone whose Part was
//     clicked ('' for the rest, in no Zone), p, n: the point clicked and the way the face faces
//     there, c: the middle of the Element's box; all in the File's own coordinates (metres,
//     Z up: frames.js), so moving the File takes its Areas along; a newer Version with the Element
//     somewhere else: they go along with it (areascene.js _follow); cut: only when the face was cut
//     by lines, those lines ([{ points: [[x, y, z], ...], closed, along? }], File's coordinates too): the
//     Area is the piece of the face that p is in (facecut.js); also: only when it is in several pieces: an opening that came with
//     a newer Version cut it in two or more, or the part of the face it is (up to Elements, or on a Part), or a shape drawn across what cuts the face left it so, or a slot that came with one went right through its curved side: a point in each of the others, which are the Area's too; p moves to another point of the Area
//     when the model changed and the one clicked is covered or cut out (settle); shape: true when those lines are
//     shapes drawn on the face, of which only what is inside one was marked; by: 'elements' only when what
//     stands against the face cuts it (covered.js): the Area is then the part of it p is in,
//     lines cutting that part; split: true when the Zones divide it (zonecut.js): it is then an
//     item for each Zone it is in, on that Part of its Element (never with part); not: the Zones
//     (ids, '' for none) whose piece of it was taken off; under: the Areas (ids) that came over it:
//     what they mark of its face is theirs, the rest of it, on all sides of them, stays its }
// A type: { id: 't1', name, colour: '#rrggbb', transparency: only when it has some, percent
// (colour.js cleanTransparency), off: true when its Areas are not shown, min: only
// when openings smaller than that (m²) are not deducted from its Areas }.
// Pure: testable in Node.
import { cleanAlong } from './sketch.js';
import { fileOfKey } from './keys.js';
import { partKey, NO_ZONE } from './zones.js';
import { area as areaText, len as lenText, keptNumber } from './units.js';
import { cleanTransparency } from './colour.js';
import { andOf, fold, plural } from './text.js';

/** Colours for types, in the order they are given: none is the Selection's blue or the wall grey. */
export const AREA_COLOURS = ['#eda100', '#1baf7a', '#e87ba4', '#4a3aa7', '#eb6834', '#008300', '#e34948', '#0f9bb3'];
const STARTERS = ['Formwork', 'Paint'];
/** How far from a face an Element may stand and still cut it (metres), until another is typed; and the most. */
export const NEAR = 0.01, NEAR_MOST = 5;
/** The category of every Area, as Filter, Colour by and Quantities read it. */
export const AREA_CATEGORY = 'Areas';
/** An Area's own numbers (measured's, and the perimeter), as Quantities and Filter name them, in order. Not "Area": that is Revit's, on the Elements. */
export const AREA_NUMBERS = { net: 'Net area', openings: 'Openings', kept: 'Openings not deducted', covered: 'Covered by elements', coveredKept: 'Covered not deducted', gross: 'Gross area', perimeter: 'Perimeter' };
/** Those an Area has: what its type does not deduct only with a limit, what Elements cover only cut by them. */
const hasNumber = (a, type) => ({ net: true, openings: true, kept: !!type.min, covered: !!a.by, coveredKept: !!a.by && !!type.min, gross: true });

const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const point = (p) => (Array.isArray(p) && p.length === 3 && p.every(finite) ? [...p] : null);
const number = (id) => { const m = /^[at](\d+)$/.exec(String(id ?? '')); return m ? Number(m[1]) : 0; };
const nearOf = (v) => (finite(v) && v >= 0 && v <= NEAR_MOST ? v : null);
const limit = (v) => (finite(v) && v > 0 ? v : null);
/** { transparency }, or {} for a solid one. */
const seen = (v) => { const transparency = cleanTransparency(v); return transparency ? { transparency } : {}; };
const colour = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null);

/** Lines a face is cut by, cleaned; null when there are none. */
function cleanCut(cut) {
  const out = (Array.isArray(cut) ? cut : [])
    .map((l) => ({ points: (Array.isArray(l?.points) ? l.points : []).map(point), closed: !!l?.closed, ...cleanAlong(l?.along, l?.points?.length) }))
    .filter((l) => l.points.length >= 2 && l.points.every(Boolean));
  return out.length ? out : null;
}

function cleanArea(a) {
  const p = point(a?.p), n = point(a?.n);
  if (!p || !n || typeof a.on !== 'string' || !fileOfKey(a.on)) return null;
  const cut = cleanCut(a.cut), also = (Array.isArray(a.also) ? a.also : []).map(point).filter(Boolean);
  return {
    id: number(a.id) && String(a.id)[0] === 'a' ? a.id : null, type: String(a.type ?? ''), on: a.on, part: typeof a.part === 'string' ? a.part : null,
    p, n, c: point(a.c) ?? p, ...(cut ? { cut } : {}), ...(cut && a.shape === true ? { shape: true } : {}), ...(also.length ? { also } : {}), ...(a.by === 'elements' ? { by: 'elements' } : {}),
    ...(a.split === true && typeof a.part !== 'string' ? { split: true, ...notIn(a.not) } : {}), ...underOf(a.under),
  };
}
/** The Areas that came over one, cleaned: { under }, or {} for none; is: which of them there are. */
const underOf = (list, is = () => true) => { const under = [...new Set((Array.isArray(list) ? list : []).filter((x) => typeof x === 'string' && /^a\d+$/.test(x) && is(x)))]; return under.length ? { under } : {}; };
/** The Zones an Area's pieces were taken off in, cleaned: { not }, or {} for none. */
const notIn = (list) => { const not = [...new Set((Array.isArray(list) ? list : []).filter((x) => typeof x === 'string' && /^(z\d+)?$/.test(x)))]; return not.length ? { not } : {}; };
/** "A1", "A1 and A4", "A1, A4 and A5"; many: how many. */
export const namesOf = (list) => (list.length > 4 ? plural(list.length, 'area')
  : andOf(list.map((a) => areaName(a))));

/** An Area's key: its Element's (or Part's) with its id, so own values and Views follow it as they follow an Element. */
export const areaKey = (a) => `${a.part == null ? a.on : partKey(a.on, a.part)}#${a.id}`;
/** The key of the piece of a split one in a Zone ('': in none). */
export const pieceKey = (a, zone) => `${partKey(a.on, zone)}#${a.id}`;
/** How an Area is named: "A12". */
export const areaName = (a) => a.id.toUpperCase();

// ---------- what becomes of an Area's record (never changed, always another) ----------
/** One that another (its id) has come over. */
export const goesUnder = (a, id) => ({ ...a, under: [...(a.under ?? []), id] });
/** Whether one of two came over the other. */
export const oneIsOver = (a, b) => !!a.under?.includes(b.id) || !!b.under?.includes(a.id);
/** One that Elements do not cut any more: over all that is on its face. */
export const notCut = ({ by: _, under: __, ...a }) => a;
/** One that the Zones do not divide any more. */
export const notSplit = ({ split: _, not: __, ...a }) => a;
/** One with its piece in a Zone there again. */
export const backIn = ({ not = [], ...a }, zone) => ({ ...a, ...notIn(not.filter((z) => z !== zone)) });
/** One that goes on with some of it: divided by the Zones (split) without its pieces in those of not, or whole. */
export const goesOn = (a, { split, not }) => ({ ...notSplit(a), ...(split ? { split: true, ...notIn(not) } : {}) });

export class Areas {
  constructor(saved = null) {
    this.list = [];
    this.types = [];
    this._next = 1;
    this._nextType = 1;
    for (const t of Array.isArray(saved?.types) ? saved.types : []) {
      const name = String(t?.name ?? '').trim().slice(0, 60);
      if (!name || !number(t.id) || this.type(t.id) || this.types.some((x) => fold(x.name) === fold(name))) continue;
      this.types.push({ id: t.id, name, colour: colour(t.colour) ?? this._colour(), ...seen(t.transparency), ...(t.off ? { off: true } : {}), ...(limit(t.min) ? { min: t.min } : {}) });
      this._nextType = Math.max(this._nextType, number(t.id) + 1);
    }
    if (!this.types.length) for (const name of STARTERS) this._newType(name);
    const list = (Array.isArray(saved?.areas) ? saved.areas : []).map(cleanArea).filter(Boolean);
    this._next = Math.max(0, ...list.map((a) => number(a.id))) + 1;
    for (const a of list) {
      if (!a.id || this.get(a.id)) a.id = `a${this._next++}`;
      if (!this.type(a.type)) a.type = this.types[0].id;
      this.list.push(a);
    }
    this.list = this._known(this.list);
    this.mayCountTwice = list.length > 0 && !(saved.version >= 2);    // from a file saved when two Areas could count the same m²
    this.apart = new Set(saved?.version >= 3 ? [] : this.list.map((a) => a.id));   // those from one saved when each piece of a slightly curved top was a face of its own, till they are in the scene (areascene.js _asOneNow)
    this.uncut = new Set(saved?.version >= 4 ? [] : this.list.filter((a) => a.by).map((a) => a.id));   // those cut by Elements from one saved when the other bodies of their own Element did not cut them, till they are in the scene (areascene.js _cutByOwn)
    this.active = this.type(saved?.active)?.id ?? this.types[0].id;   // the type clicks mark
    this.by = saved?.by === 'elements' ? 'elements' : null;           // what a click marks: the part of the face the Elements against it leave, or (null) all of it
    this.split = saved?.split === true;                               // whether the Zones divide what a click marks
    this.near = nearOf(saved?.near) ?? NEAR;                          // how far from the face those Elements may stand
  }

  get(id) { return this.list.find((a) => a.id === id) ?? null; }
  type(id) { return this.types.find((t) => t.id === id) ?? null; }

  _colour() {
    const used = this.types.map((t) => t.colour);
    return AREA_COLOURS.find((c) => !used.includes(c)) ?? AREA_COLOURS[this.types.length % AREA_COLOURS.length];
  }
  _newType(name) {
    const t = { id: `t${this._nextType++}`, name, colour: this._colour() };
    this.types.push(t);
    return t;
  }

  /** Areas with only those of this list as the ones that came over them. */
  _known(list) { const ids = new Set(list.map((a) => a.id)); return list.map(({ under, ...a }) => (under ? { ...a, ...underOf(under, (id) => id !== a.id && ids.has(id)) } : a)); }

  /** Runs change(), and gives the step that takes it back: the lists as they were (their records are replaced, never changed), and which type it left picked. */
  _step(text, change) {
    const before = { list: this.list, types: this.types, active: this.active, near: this.near };
    this.list = [...before.list];
    this.types = [...before.types];
    change();
    return { step: { kind: 'areas', before, text, active: this.active } };
  }

  /**
   * Marks a face, or with cut or by the piece of it p is in: { on, part, p, n, c, cut?, by? }, of
   * the type clicks mark now (or spec.type). instead: Areas (ids) that go in the same step; others: what
   * becomes of those that stay (_giveUp's), the new one called 'new' in its order.
   */
  add(spec, instead = [], others = {}) {
    const a = this.record(spec);
    if (!a) return { step: null, area: null };
    a.id = `a${this._next++}`;
    const gone = this.list.filter((x) => instead.includes(x.id));
    return { ...this._step(`Marked ${areaName(a)}, ${this.type(a.type).name}${gone.length ? `, instead of ${namesOf(gone)}` : ''}`, () => {
      this.list = [...this.list.filter((x) => !gone.includes(x)), a];
      const named = (id) => (id === 'new' ? a.id : id);
      this._giveUp({ ...others, order: others.order?.map(named), under: Object.fromEntries(Object.entries(others.under ?? {}).map(([id, list]) => [id, list.map(named)])) });
    }), area: a };
  }

  /** The record add() makes of a spec, without an id; null when it is none. */
  record(spec) {
    const a = cleanArea({ ...spec, id: null, type: spec.type ?? this.active });
    return a && this.type(a.type) ? a : null;
  }

  /** Shapes drawn on a face, each an Area of its own, in one step: specs as add's, with cut and shape. Returns { step, areas }. */
  draw(specs) {
    const made = specs.map((x) => cleanArea({ ...x, id: null, type: x.type ?? this.active })).filter((a) => a && this.type(a.type));
    if (!made.length) return { step: null, areas: [] };
    for (const a of made) a.id = `a${this._next++}`;
    return { ...this._step(`Drew ${namesOf(made)}, ${this.type(made[0].type).name}`, () => { this.list = [...this.list, ...made]; }), areas: made };
  }

  remove(ids) {
    const gone = this.list.filter((a) => ids.includes(a.id));
    if (!gone.length) return { step: null };
    const what = gone.length === 1 ? `${areaName(gone[0])}, ${this.type(gone[0].type).name}` : plural(gone.length, 'area');
    return this._step(`Removed ${what}`, () => { this.list = this.list.filter((a) => !gone.includes(a)); });
  }

  /**
   * Pieces of split Areas taken off, and other Areas: [{ id, zone: the Zone's id, '' in none, null:
   * all of the Area, all: the Zones it has pieces in now }]. One with no piece left is gone.
   */
  takeOff(list) {
    const off = new Map();
    for (const x of list) {
      const a = this.get(x.id);
      if (!a) continue;
      const o = off.get(a) ?? { a, zones: new Set(), names: [], whole: false };
      if (x.zone == null || !a.split) o.whole = true; else { o.zones.add(x.zone); o.names.push(x.name ?? x.zone); }
      if (x.zone != null && (x.all ?? []).every((z) => o.zones.has(z))) o.whole = true;
      off.set(a, o);
    }
    const all = [...off.values()], some = all.filter((o) => !o.whole);
    if (!some.length) return this.remove(all.map((o) => o.a.id));
    const gone = all.filter((o) => o.whole).map((o) => o.a);
    const text = all.length === 1 ? `Removed ${areaName(some[0].a)} in ${some[0].names.join(' and ')}, ${this.type(some[0].a.type).name}`
      : `Removed ${plural(some.reduce((t, o) => t + o.zones.size, 0) + gone.length, 'area')}`;
    return this._step(text, () => {
      this.list = this.list.filter((a) => !gone.includes(a)).map((a) => { const o = off.get(a); return o ? { ...a, ...notIn([...(a.not ?? []), ...o.zones]) } : a; });
    });
  }

  /** A piece taken off, there again; name: its Zone's. others: what a full face takes in then (_giveUp's). */
  putBack(id, zone, name = '', others = {}) {
    const a = this.get(id);
    if (!a?.not?.includes(zone)) return { step: null };
    return this._step(`Marked ${areaName(a)}${name ? ` in ${name}` : ''} again, ${this.type(a.type).name}${this._othersText([a], others)}`, () => {
      this.list = this.list.map((x) => (x === a ? backIn(a, zone) : x));
      this._giveUp(others);
    });
  }

  /** What full faces (of: these Areas now) take in of the others there, for a step's text; others: _giveUp's. */
  _othersText(of, { drop = [], keep = {} }) {
    const gone = this.list.filter((a) => drop.includes(a.id)), by = new Map();
    for (const a of this.list) if (keep[a.id]?.names.length) { const zones = keep[a.id].names; by.set(andOf(zones), [...(by.get(andOf(zones)) ?? []), a]); }
    const kept = [...by].map(([zones, list]) => `; ${namesOf(list)} ${list.length > 1 ? 'keep their' : 'keeps its'} ${list.length > 1 || keep[list[0].id].names.length > 1 ? 'pieces' : 'piece'} in ${zones}`);
    return `${gone.length ? `; ${namesOf(gone)}, ${gone.length === 1 ? 'a piece' : 'pieces'} of ${of.length === 1 ? 'it' : 'them'}, removed` : ''}${kept.join('')}`;
  }
  /**
   * What others give up to a full face. drop: those (ids) with nothing left, that go; keep: those that have some of the
   * face still, where the full one has none: { id: { split, not: the Zones (ids) it has no piece in any more, names: those
   * it has one in still, by name } }; under: those a full face came over: { id: the Areas (ids) over it then }; order: the ids of the list then, null: as it is.
   */
  _giveUp({ drop = [], keep = {}, under = {}, order = null }) {
    this.list = this.list.filter((a) => !drop.includes(a.id)).map((a) => (keep[a.id] ? goesOn(a, keep[a.id]) : a)).map((a) => (under[a.id] ? { ...a, under: under[a.id] } : a));
    const at = new Map(order?.map((id, i) => [id, i]));
    if (order) this.list.sort((a, b) => at.get(a.id) - at.get(b.id));
  }

  /**
   * Areas (ids) of the step just made have come over others: list: the Areas then, those others with what they keep (areascene.js over);
   * drop: those (ids) with nothing left, not in it. instead: how the step's text names these: as those the new one is instead of.
   */
  giveWay(step, ids, { list, drop }, instead = false) {
    step.text += instead && drop.length ? `, instead of ${namesOf(this.list.filter((a) => drop.includes(a.id)))}` : this._othersText(ids, { drop });
    this.list = list;
  }

  /** Areas divided by the Zones they cross, or whole again. (One on a Part is in one Zone: it stays.) others: what a full face takes in then (_giveUp's). */
  setSplit(ids, on, others = {}) {
    const of = this.list.filter((a) => ids.includes(a.id) && !!a.split !== on && a.part == null && !others.drop?.includes(a.id));
    if (!of.length) return { step: null };
    return this._step(`${namesOf(of)} ${on ? 'split at the zones' : `${of.length === 1 ? 'is' : 'are'} whole again`}${this._othersText(of, others)}`, () => {
      this.list = this.list.map((a) => (of.includes(a) ? goesOn(a, { split: on }) : a));
      this._giveUp(others);
    });
  }

  /**
   * The Areas on one face (ids) become the pieces lines cut it into, or one whole again: pieces
   * [{ from: the id of the Area it was of, keep: it goes on as that one, p, also (above), back: also in the Zones its pieces were taken off in }], cut: the lines
   * (null: whole). An Area that goes on as none of them is gone. With from null and like, an id:
   * a shape new on the face, an Area like that one. Returns { step, added: [{ area, from: the
   * Area it is of, or null }], made: [{ area, piece: that of pieces }], all of them, shapes: for shapes what
   * became of each (again: of pieces: whether its shape was drawn again), records: { fresh: those new, again: those moved or
   * of another size, parted: [{ a, now: [those it is now, itself first] }], gone } }.
   */
  cut(ids, pieces, cut) {
    const of = this.list.filter((a) => ids.includes(a.id));
    const lines = cleanCut(cut), added = [], all = [], after = new Map(of.map((a) => [a.id, []]));
    // (isNew: a shape that was not there: nothing came over it yet, and no piece of it was taken off)
    const take = (a, id, { p, also, back }, isNew) => { const { cut: _, shape, under, not, also: __, ...rest } = a; return { ...rest, id, p: point(p) ?? a.p, ...(also ? { also } : {}), ...(not && !isNew && !back ? { not } : {}), ...(under && !isNew ? { under } : {}), ...(lines ? { cut: lines, ...(shape ? { shape } : {}) } : {}) }; };
    const mine = pieces.filter((x) => after.has(x.from ?? x.like));
    if (!of.length || !mine.length) return { step: null, added, made: all };
    for (const x of [...mine].sort((a, b) => !!b.keep - !!a.keep)) {   // the one going on first, then those new beside it
      const a = this.get(x.from ?? x.like), made = take(a, x.keep ? a.id : `a${this._next++}`, x, x.from == null);
      after.get(a.id).push(made);
      all.push({ area: made, piece: x });
      if (!x.keep) added.push({ area: made, from: x.from == null ? null : a });
    }
    const now = [...after.values()].flat(), shapes = of.some((a) => a.shape) ? this._shapesOf(of, all) : null;
    const text = !lines ? `${namesOf(now)} is the whole face again`
      : shapes ? this._shapesText(shapes) : of.some((a) => a.cut) ? `Cut ${namesOf(of)} again: now ${namesOf(now)}` : `Cut ${namesOf(of)} into ${namesOf(now)}`;
    // (what one of them came over, all of its pieces are over)
    const over = (x) => (x.under?.some((id) => after.has(id)) ? { ...x, under: x.under.flatMap((id) => after.get(id)?.map((m) => m.id) ?? [id]) } : x);
    return { ...this._step(text, () => { this.list = this.list.flatMap((a) => after.get(a.id) ?? [over(a)]); }), added, made: all, shapes };
  }
  /** What became of Areas (of) whose shapes were drawn again: cut's shapes. made: cut's. */
  _shapesOf(of, made) {
    const its = of.map((a) => ({ a, all: made.filter((m) => m.piece.from === a.id) }));
    return {
      fresh: made.filter((m) => m.piece.from == null).map((m) => m.area), again: its.filter(({ all: [m, ...more] }) => m && !more.length && m.piece.again).map((x) => x.a),
      parted: its.filter((x) => x.all.length > 1).map((x) => ({ a: x.a, now: x.all.map((m) => m.area) })), gone: its.filter((x) => !x.all.length).map((x) => x.a),
    };
  }
  /** That in words, the first that is not empty: what was drawn, else cut in pieces, else taken away. What more it did the note says (areapanel.js). */
  _shapesText({ fresh, again, parted, gone }) {
    if (fresh.length) return `Drew ${namesOf(fresh)}, ${this.type(fresh[0].type).name}${again.length ? `, and ${namesOf(again)} again` : ''}`;
    if (again.length) return `Drew ${namesOf(again)} again`;
    if (parted.length) return `Drew ${namesOf(parted.map((x) => x.a))} again: now ${namesOf(parted.flatMap((x) => x.now))}`;
    return gone.length ? `Removed ${namesOf(gone)}, ${this.type(gone[0].type).name}` : 'Drew the shapes again';
  }

  /**
   * Areas now the part of their face that the Elements against it leave (by 'elements'), or all
   * of it (null). at: { id: the point it is found by from now on }, also: { id: those in its other pieces then, or null }; others: what those that are all
   * of a face now take in (_giveUp's), with at.
   */
  setBy(ids, by, { at = {}, also: more = {}, ...others } = {}) {
    const of = this.list.filter((a) => ids.includes(a.id) && (a.by ?? null) !== by && !others.drop?.includes(a.id));
    if (!of.length) return { step: null };
    const text = `${namesOf(of)} ${by ? 'cut by elements' : of.some((a) => a.cut) ? 'not cut by elements any more' : of.length === 1 ? 'is the full face' : 'are the full faces'}${this._othersText(of, others)}`;
    return this._step(text, () => {
      this.list = this.list.map((a) => {
        if (!of.includes(a)) return a;
        const { also, ...rest } = notCut(a), its = a.id in more ? more[a.id] : also;
        return { ...rest, p: point(at[a.id]) ?? a.p, ...(its ? { also: its } : {}), ...(by ? { by } : {}) };
      });
      this._giveUp(others);
    });
  }

  /** Areas found by another point of theirs from now on (areascene.js update: the model changed, and their own is covered or cut out), or gone along with their Element (_follow). at: Map id -> what is another then: p, n, c, cut, also (null: none). Not a step. */
  settle(at) { this.list = this.list.map((a) => { if (!at.has(a.id)) return a; const { also, ...rest } = { ...a, ...at.get(a.id) }; return also ? { ...rest, also } : rest; }); }

  /** How far from a face an Element may stand and still cut it (metres), for every Area cut by Elements. */
  setNear(m) {
    if (nearOf(m) == null) return { error: `Type a distance up to ${lenText(NEAR_MOST, { trim: true })}` };
    if (m === this.near) return { step: null };
    return this._step(`Elements up to ${lenText(m, { trim: true, decimals: 6 })} away cut a face`, () => { this.near = m; });
  }

  /** Areas given another type. */
  setType(ids, typeId) {
    const t = this.type(typeId), of = this.list.filter((a) => ids.includes(a.id) && a.type !== typeId);
    if (!t || !of.length) return { step: null };
    return this._step(`${of.length === 1 ? areaName(of[0]) : plural(of.length, 'area')} now ${t.name}`, () => {
      this.list = this.list.map((a) => (of.includes(a) ? { ...a, type: typeId } : a));
    });
  }

  /** A new type, the one clicks mark from now on; without a name: "Type 3". */
  addType(name = '') {
    let wanted = String(name).trim().slice(0, 60);
    if (wanted && this.types.some((t) => fold(t.name) === fold(wanted))) return { error: 'Another type is called that' };
    for (let n = this.types.length + 1; !wanted; n++) if (!this.types.some((t) => fold(t.name) === `type ${n}`)) wanted = `Type ${n}`;
    let made = null;
    const r = this._step(`Added the type ${wanted}`, () => { made = this._newType(wanted); this.active = made.id; });
    return { ...r, type: made };
  }

  /** A type drawn in a colour or a transparency (percent) while they are being picked: not a step, editType is, after that. */
  paint(id, { colour: c, transparency = undefined }) {
    const t = this.type(id);
    if (!t) return false;
    const { transparency: was, ...rest } = t;
    this.types = this.types.map((x) => (x === t ? { ...rest, colour: colour(c) ?? t.colour, ...seen(transparency === undefined ? was : transparency) } : x));
    return true;
  }

  /** A type's name, colour, transparency (percent, 0: solid), or min: the size (m²) from which openings are deducted from its Areas (null: every one). */
  editType(id, { name, colour: c, transparency, min }) {
    const t = this.type(id);
    if (!t) return { error: 'No such type' };
    const next = { ...t };
    if (name !== undefined) {
      next.name = String(name).trim().slice(0, 60);
      if (!next.name) return { error: 'Give it a name' };
      if (this.types.some((x) => x !== t && fold(x.name) === fold(next.name))) return { error: 'Another type is called that' };
    }
    if (c !== undefined) next.colour = colour(c) ?? t.colour;
    if (transparency !== undefined) { delete next.transparency; Object.assign(next, seen(transparency)); }
    const faded = next.transparency !== t.transparency, how = next.transparency ? `${next.transparency} % transparent` : 'solid';
    if (min !== undefined) { delete next.min; if (limit(min)) next.min = min; }
    if (next.name === t.name && next.colour === t.colour && !faded && next.min === t.min) return { step: null };
    const text = next.name !== t.name ? `Renamed ${t.name} to ${next.name}` : next.colour !== t.colour ? `Another colour for ${t.name}${faded ? `, ${how}` : ''}` : faded ? `${t.name} ${how}`
      : next.min ? `${t.name}: openings under ${limitText(next)} not deducted` : `${t.name}: every opening deducted`;
    return this._step(text, () => { this.types = this.types.map((x) => (x === t ? next : x)); });
  }

  /** Removes a type and its Areas; the last one stays. */
  removeType(id) {
    const t = this.type(id);
    if (!t) return { step: null };
    if (this.types.length === 1) return { error: 'One type has to stay' };
    const n = this.list.filter((a) => a.type === id).length;
    return this._step(`Removed ${t.name}${n ? ` and its ${plural(n, 'area')}` : ''}`, () => {
      this.types = this.types.filter((x) => x !== t);
      this.list = this.list.filter((a) => a.type !== id);
      if (this.active === id) this.active = this.types[0].id;
    });
  }

  /** Whether a click marks what the Elements against a face leave of it ('elements') or all of it (null). Not a step. */
  cutBy(by) {
    if (this.by === by) return false;
    this.by = by;
    return true;
  }

  /** Whether the Zones divide what a click marks, or a shape drawn. Not a step. */
  splitBy(on) {
    if (this.split === !!on) return false;
    this.split = !!on;
    return true;
  }

  /** Which type clicks mark. Not a step. */
  use(id) {
    if (!this.type(id) || this.active === id) return false;
    this.active = id;
    return true;
  }

  /** Shows a type's Areas, or not. Not a step. */
  show(id, on) {
    const t = this.type(id);
    if (!t || !t.off === on) return false;
    const { off: _, ...rest } = t;
    this.types = this.types.map((x) => (x !== t ? x : { ...rest, ...(on ? {} : { off: true }) }));
    return true;
  }

  /** Takes the last step back (steps are taken back in order); types shown or not stay so, and the type picked since. */
  undo(step) {
    if (step?.kind !== 'areas') return;
    const off = new Set(this.types.filter((t) => t.off).map((t) => t.id));
    this.list = step.before.list;
    this.types = step.before.types.map(({ off: _, ...t }) => (off.has(t.id) ? { ...t, off: true } : t));
    if (this.active === step.active || !this.type(this.active)) this.active = step.before.active;
    this.near = step.before.near;
  }

  /** For Save file: { version (2 since no two Areas count the same m², 3 since a slightly curved top is one face, 4 since an Element's other bodies cut its faces too), active, by, split, near, types, areas }, the Areas on the Files in `present` (their keys); zones: the ids of the Zones there are, others are forgotten (a new Zone may get such an id); null when there is nothing to keep. */
  save(present = null, zones = null) {
    const there = (a) => { if (!a.not || !zones) return a; const { not, ...rest } = a; return { ...rest, ...notIn(not.filter((z) => !z || zones.includes(z))) }; };
    const areas = this._known(this.list.filter((a) => !present || present.has(fileOfKey(a.on))).map(there));
    const plain = this.types.length === STARTERS.length && this.types.every((t, i) => t.name === STARTERS[i] && t.colour === AREA_COLOURS[i] && !t.transparency && !t.min);
    if (!areas.length && plain && !this.by && !this.split && this.near === NEAR) return null;
    return { version: 4, active: this.active, ...(this.by ? { by: this.by } : {}), ...(this.split ? { split: true } : {}), ...(this.near !== NEAR ? { near: this.near } : {}), types: this.types.map((t) => ({ ...t })), areas: areas.map((a) => ({ ...a })) };
  }
}

/** The size a type's openings are deducted from, as shown: "2.5 m²". */
export const limitText = (type) => areaText(type.min, { trim: true, decimals: 6 });

/**
 * A face (faces.js wholeFace, or a piece of one) measured for a type (areas.js; null: none):
 * { net, openings: those deducted, kept: those too small for the type to be, covered: the spots in it
 * that Elements cover (cut by Elements: a column, a beam's end), coveredKept: those too small, gross },
 * m². One that two pieces share is as big as the whole of it. A spot that an Area before has (held)
 * is never too small: it would count twice. Net, openings and covered always make the gross.
 */
export function measured(face, type = null) {
  // a hair under: 2.5 m² in a File's single precision is 2.4999999
  const small = (o) => !!type?.min && !o.held && o.of < type.min - 1e-5, sum = (is) => face.opens.reduce((t, o) => (is(o) ? t + o.area : t), 0);
  const kept = sum((o) => !o.covered && small(o)), coveredKept = sum((o) => o.covered && small(o)), covered = sum((o) => o.covered && !small(o));
  return { net: face.area + kept + coveredKept, openings: Math.max(0, face.openings - kept - coveredKept - covered), kept, covered, coveredKept, gross: face.area + face.openings };
}

const m2 = (v) => `${keptNumber(v, v > 0 && v < 0.1 ? 4 : 2)} m²`;

/**
 * What an Area carries for the details panel, Filter, Colour by and Quantities, as an Element's
 * data. a: the Area; type: its type; face: faces.js wholeFace; host: its Element's data; key: its
 * own; zone: the Zone it is in, by name; piece: whether it is the piece of a split one there, by
 * that name (then item: how a list of single ones names it); material: the name of the face's material.
 */
export function areaData(a, { type, face, host, key, zone = '', piece = false, material = null }) {
  const perimeter = face.border.reduce((n, [p, q]) => n + Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), 0);
  const m = measured(face, type), params = {}, paramNumbers = {};
  for (const [k, has] of Object.entries(hasNumber(a, type))) if (has) { params[AREA_NUMBERS[k]] = m2(m[k]); paramNumbers[AREA_NUMBERS[k]] = m[k]; }
  params[AREA_NUMBERS.perimeter] = `${keptNumber(perimeter, 3)} m`;
  paramNumbers[AREA_NUMBERS.perimeter] = perimeter;
  params.Facing = face.facing;
  params['Host ID'] = String(host.id ?? '');
  if (host.category) params['Host category'] = host.category;
  const hostType = host.type || host.name || host.family;
  if (hostType) params['Host type'] = hostType;
  return {
    id: areaName(a), uniqueId: key, category: AREA_CATEGORY, type: type.name, level: host.level, file: host.file,
    materials: material ? [material] : [], params, paramNumbers, ...(zone ? { zone } : {}), ...(piece ? { item: `${areaName(a)} · ${zone || NO_ZONE}` } : {}),
  };
}
