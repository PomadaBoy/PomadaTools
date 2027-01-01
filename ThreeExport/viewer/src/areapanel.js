// The Areas card (CONTEXT.md: Area, Area type): faces of elements marked with a click, for formwork,
// paint and the like. Each is an item of its own: selected, hidden, coloured, filtered, counted in
// Quantities, with its own parameters. The card holds the types; while it marks, a click takes a
// whole face, or the part of it that Elements leave. Lines and shapes are drawn on one with the
// sketch of the Zones, which asks this module what that is for (goal). The list is areas.js, the
// faces faces.js, the Areas in the scene areascene.js; what they are drawn by, and what reads them
// (Filter, Colour by, Quantities), stays the viewer's.
import * as THREE from 'three';
import { AREA_NUMBERS, areaKey, areaName, Areas, backIn, goesUnder, limitText, measured, namesOf, notCut, notSplit, pieceKey } from './areas.js';
import { andOf, plural } from './text.js';
import { aboutNothing, AreaItems } from './areascene.js';
import { swatchBackground } from './colour.js';
import { cutFace, hadBefore, inPiece, matchPieces, matchShapes, middle, SEEN } from './facecut.js';
import { ICONS } from './icons.js';
import { valueText } from './ownparams.js';
import { sides } from './regions.js';
import { allOf, copyLine, faceAxes, nearestOn, normalOf, to2, to3 } from './sketch.js';
import { pointOn } from './gentle.js';
import * as U from './units.js';
import { asOne } from './zonecut.js';
import { NO_ZONE, ownAdds, ownShares } from './zones.js';

/**
 * v: what the card needs of the viewer: esc, noteIn, look, selection, selectionChanged(), frames,
 *   clickModes, zones (the store), ownParams, overlay, viewport, panel: the details panel's element,
 *   invalidate(), nameOf(item), select(obj or null), itemAt(ev): the item under the pointer, element(key), faceHit(ev):
 *   { e, at: the point as built, normal } of the face there, or null; pressed(): whether a button
 *   is down, tip(text, ev, colour): the label by the pointer, card: this one, { open(): whether it is open then, close(): by
 *   hand }, changed(): the Areas are not in the file yet, update({ now }): what is in the scene made
 *   again from the list (placed(): run when it is), whenPlaced(run): run once the Areas are in the scene next, step(step): into the Undo history, dropStep(step): out of it, the steps after it, swatchLabel(name,
 *   transparency), picker: the colour picker, { open(target), close(refocus), sync(typing), type(): the type it is open
 *   for }, quantities: { show(groupBy, columns): of the Areas alone, add(column, after) }, sketch:
 *   the Zones' sketch, { form(): it, or null, begin(more), changed(), render(), end() }
 * saved: areas.js save()'s.
 * Returns { areas: the store, items: AreaItems, mode, opened(open), setup(), render(), undo(step),
 *   drawAgain(kept): a drawing left, planeNow(kept, e, plane): where its plane is now, selected(), remove(list), keysOf(area), news(), typeRow(list), numberRows(item) }.
 */
export function areaPanel(v, saved) {
  const { esc, noteIn, look, selection, selectionChanged, frames, clickModes, zones, ownParams, overlay, viewport, invalidate, nameOf } = v;
  const $ = (s) => document.querySelector(s);
  const areas = new Areas(saved), items = new AreaItems(), steps = new WeakSet();

  // ---------- notes, and what a change does ----------
  const note = (text, button = null, error = false) => noteIn($('#a-note'), text, button, error);
  const NOTES = {
    on: 'Click a face: the whole face becomes an area of the type picked below. Click it again to take it off. Esc stops.',
    off: 'Click an area to see it. Click faces marks more.',
    cut: 'Click a face: the part of it that other elements leave free, up to them, becomes an area of the type picked below. Click it again to take it off. Esc stops.',
  };
  const noteOn = () => NOTES[areas.by ? 'cut' : 'on'];

  /** After a change: into the Undo history, a note with Undo. own(): the own values that go with it ([[key, name, value], ...]), asked when the scene has the change; or several, one after the other. */
  function done(r, more = '', own = null) {
    if (r.error) { note(`${r.error}.`, null, true); return false; }
    const step = r.step;
    if (!step) return false;
    steps.add(step);
    v.step(step);
    v.changed();
    // (while the Elements are being cut the scene comes after that: it may be taken back by then)
    // (the last given first in the step: Undo takes them back so)
    v.update(own ? { placed() { if (steps.has(step)) for (const give of [own].flat()) if (give) step.own = [...ownParams.give(give()), ...(step.own ?? [])]; } } : {});
    note(`${step.text}${typeof more === 'function' ? more() : more}.`, { label: 'Undo', run: () => undo(step, v.dropStep(step)) });
    return true;
  }
  /** A step taken back; false when it is none of the Areas'. since: the steps made after it that stay (by its note's Undo). */
  function undo(step, since = []) {
    if (!steps.delete(step)) return false;
    areas.undo(step);
    if (step.own) ownParams.takeBack(step.own, since);
    v.changed();
    v.update();
    note(`Undone: ${step.text}.`);
    return true;
  }

  const selected = () => selection.all.filter((e) => e.area);
  /** Takes Areas off; of a split one only the pieces given. */
  const remove = (list) => {
    const r = areas.takeOff(list.map((a) => ({ id: a.id, zone: a.split ? a.zoneId : null, name: zoneNamed(a.zoneId), all: a.split ? a.mark.items.map((x) => x.zoneId) : [] }))), one = joinUp(r.step, list.map((a) => a.id));
    return done(r, one.text, one.own);
  };

  /** A Zone's name by its id; '' or null: of what is in none. */
  const zoneNamed = (id) => zones.get(id)?.name ?? NO_ZONE;
  /** Every key own values of an Area may be kept by: its own, and its pieces' in the Zones there are. */
  const keysOf = (a) => [areaKey(a), ...(a.split ? zoneIds().map((z) => pieceKey(a, z)) : [])];
  /** The Zones there are, by id, '' for what is in none first. */
  const zoneIds = () => ['', ...zones.list.map((z) => z.id)];
  /** How much of a face is in each Zone (AreaItems.zonesOn), in words: "Zone 1 5.20 m², Zone 2 3.10 m²"; '' when all of it is in one. */
  function zonesText(list, type, sep = ', ', most = 4) {
    if (!(list?.length > 1)) return '';
    const some = list.slice(0, most).map((z) => `${zoneNamed(z.zone)} ${U.area(measured(z.face, type).net)}`);
    return [...some, ...(list.length > most ? [`${list.length - most} more`] : [])].join(sep);
  }
  /** The same for the Areas (ids) as they are now: ", by zone: ...", for a note; '' when none is split. */
  function splitText(ids) {
    const texts = items.marks.filter((m) => ids.includes(m.id)).map((m) => zonesText(m.items.map((x) => ({ zone: x.zoneId, face: x.face })), areas.type(m.type))).filter(Boolean);
    return texts.length ? `, by zone: ${texts.slice(0, 2).join('; ')}${texts.length > 2 ? '; …' : ''}` : '';
  }

  // ---------- marking ----------
  /** Whether the next click picks a face to draw a shape on. */
  const toDraw = () => !!v.sketch.form()?.area?.draw;

  /** The whole face under the pointer (AreaItems.faceAt, with where it was clicked), or null. passing: 'heavy' on an element too big to work out for a pointer passing over; moving: 'wait' on one that takes longer than a pointer on its way should. */
  function faceAt(ev, passing = false, moving = false) {
    const hit = v.faceHit(ev);
    if (!hit) return null;
    // a Part's face is looked at with its Element's
    const isHeavy = (quick) => items.isHeavy(hit.e, quick) || (!!hit.e.part && items.isHeavy(hit.e.of, quick));
    if (passing && isHeavy(false)) return 'heavy';
    if (moving && isHeavy(true)) return 'wait';
    let found = items.faceAt(hit.e, hit.at, hit.normal);
    // to be split at the Zones, or to draw on: all of the Element's face, not the Part's
    if (found && (areas.split || toDraw())) found = items.hostFace(found, hit.at, hit.normal);
    return found && { found, at: hit.at, normal: hit.normal };
  }

  /** What of a face's openings, and of the spots Elements cover in it (areas.js measured), is deducted and what not, in words; '' without any. */
  const openingsText = (m, type) => [m.openings > 0 ? `openings of ${U.area(m.openings)} deducted` : '',
    m.kept > 0 ? `${U.area(m.kept)} of openings under ${limitText(type)} not deducted` : '',
    m.covered > 0 ? `${U.area(m.covered)} covered by elements deducted` : '',
    m.coveredKept > 0 ? `${U.area(m.coveredKept)} covered in spots under ${limitText(type)} not deducted` : ''].filter(Boolean).join(', ');

  const toOwn = (m, p, n) => frames.toOwn(m, p, n);
  /** What an Area on x (an Element or a Part) keeps of the point it is found by, facing normal (Vector3s, as built): areas.js. */
  function specOf(x, at, normal) {
    const host = x.of ?? x;
    return { on: host.key, part: x.part ? x.zone ?? '' : null, ...frames.toOwn(x.model, at, normal), c: items.middleOf(host, toOwn) };
  }

  /** The face found by faceAt, or the part of it there, an Area of the type picked. t: AreaItems.target; instead: Areas (ids) it takes the place of. */
  function mark(f, t, instead = t.instead) {
    const { x, face } = t, type = areas.type(areas.active);
    areas.show(type.id, true);
    // a part is kept by a point well inside it: what stands against the face may move a little; a full face by the one clicked, which is its own whatever becomes of the others on it
    const at = t.by && !t.cut && face.at ? new THREE.Vector3(...pointOn(face.flat, face.at)).add(f.found.c) : f.at;
    const spec = { ...specOf(x, at, f.normal), cut: t.cut, shape: !!t.like?.shape, by: t.by, split: areas.split };
    // of the parts by elements on its face (not those on its Element's Parts) the ones it has the place of, once it is there
    const parts = instead.filter((id) => areas.get(id)?.by && areas.get(id).part === spec.part);
    let others = {};
    if (parts.length && (x.part || x.parts)) {
      const a = { ...areas.record(spec), id: 'new' };
      const { took, list, at: { new: p } } = items.fullOf(a, [...areas.list.filter((y) => parts.includes(y.id) || !instead.includes(y.id)), a]), gone = took.filter((y) => !y.left).map((y) => y.id);
      instead = instead.filter((id) => !parts.includes(id) || gone.includes(id));
      others = { order: list.map((y) => y.id), under: underNow(list), keep: Object.fromEntries(took.filter((y) => y.left).map((y) => [y.id, { ...y.left, names: [] }])) };
      if (p) spec.p = p;
    }
    const r = areas.add(spec, instead, others), before = itemsNow();
    let own = null, less = null;
    if (r.area && t.cut && !t.by && !t.again) {   // a piece lines cut out of all of the face: over what is marked there
      own = comeOver(r.step, [r.area.id], { of: [], made: [r.area], instead: true }).own;
      less = () => lessText(before, [r.area.id]);
    } else if (r.area && (instead.length || parts.length)) {   // in place of others: with their own values
      const was = r.step.before.list.filter((a) => instead.includes(a.id)), texts = ofBiggest(was, r.area);
      own = () => [...texts, ...handedOn(before, [r.area.id], new Map(was.map((a) => [a.id, r.area.id])))];
    }
    const more = t.by && t.other ? ` (full face ${U.area(measured(t.other, type).net)})` : areas.by && face.curved ? ' (a curved face is marked in full)' : '';
    done(r, () => {
      const m = measuredNow(r.area.id) ?? measured(face, type), openings = openingsText(m, type);   // (as it is there now)
      return `: ${U.area(m.net)}${more}${openings ? `, ${openings}` : ''}${splitText([r.area.id])}${less ? less() : ''}`;
    }, own);
  }

  /** What an Area in the scene measures, all its pieces together (areas.js measured); null when nothing of it is there. */
  const measuredNow = (id) => { const all = items.mark(id)?.items ?? []; return all.length ? Object.fromEntries(Object.keys(all[0].m).map((k) => [k, all.reduce((n, x) => n + x.m[k], 0)])) : null; };

  /** What covers a spot of a face of x (AreaItems.target covered), by name. */
  const coverName = (c, x) => (c?.a ? areaName(c.a) : c?.e ? (c.e === (x.of ?? x) ? 'This element itself' : nameOf(c.e)) : 'Another element');

  /** A click while marking: the face an Area of the type picked, or, one already, no longer. */
  let clicked = null;
  function click(ev) {
    // the second click of a double click would take off what the first one marked
    const again = clicked && performance.now() - clicked.t < 400 && Math.hypot(ev.clientX - clicked.x, ev.clientY - clicked.y) < 6;
    clicked = { t: performance.now(), x: ev.clientX, y: ev.clientY };
    if (again) return;
    const f = faceAt(ev);
    if (!f) { note('No face there: click a face of an element.', null, true); return; }
    const t = items.target(f.found, areas.active, f.at, areas);
    if (t.mark) remove([t.mark]);
    else if (t.back) putBack(t.back);
    else if (t.face) mark(f, t);
    else {
      // covered there, by one hidden or in the same plane: nothing to mark but all of the face, as with the switch on Full face
      note(`${coverName(t.covered, t.x)} covers the face there.`, { label: 'Mark the full face', run: () => {
        const full = items.target(f.found, areas.active, f.at, { near: areas.near });
        mark(f, { ...full, face: full.face ?? full.whole, other: null });
      } }, true);
    }
    if (ev.pointerType === 'mouse') { const now = items.target(f.found, areas.active, f.at, areas); showFace(now, ev, false, zonedThere(now)); }
  }
  /** What the Zones will divide the face found into (AreaItems.zonesOn), when they are to: null when not, undefined when quick and not worked out yet. */
  const zonedThere = (t, quick = false) => (areas.split && t && !t.mark && !t.back ? items.zonesOn(t, quick) : null);

  /** The face, or the piece of one cut by lines (AreaItems.target), the pointer is over while marking: tinted and outlined in the type's colour (red: a click takes it off), its area by the pointer. null: none. */
  let over = null;   // { face, mark: its Area of the type picked, or null, type, group, zoned }
  function showFace(found, ev = null, heavy = false, zoned = null) {   // zoned: zonedThere
    const mark = found?.mark ?? null;
    if (found && !found.face) {
      showFace(null);
      v.tip(`${coverName(found.covered, found.x)} covers the face there`, ev);
      return;
    }
    if (over && (over.face !== found?.face || over.mark !== mark || over.type !== areas.type(areas.active) || (zoned && over.zoned !== zoned))) {
      overlay.remove(over.group);
      over.group.traverse((m) => { m.geometry?.dispose(); m.material?.dispose(); });
      over = null;
      invalidate();
    }
    if (!found) { v.tip(heavy ? 'A big element: click to mark the face' : '', ev); return; }
    const drawing = toDraw();   // the click takes it to draw on (Draw a shape), and nothing off
    const type = areas.type(areas.active), color = mark && !drawing ? '#e34948' : type.colour;
    if (!over) {
      const group = new THREE.Group();
      group.name = 'face to mark';
      const { positions } = AreaItems.sheet(found, 0.003);
      const fill = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(positions, 3)),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12 }));
      const edge = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute((zoned?.length ? zoned.flatMap((z) => z.face.border) : found.face.border).flat(2), 3)),
        new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true }));
      edge.renderOrder = 11;
      group.add(fill, edge);
      group.position.copy(found.c).add(found.x.offset);
      overlay.add(group);
      over = { face: found.face, mark, type, group, zoned };
      invalidate();
    }
    const m = measured(found.face, type), openings = openingsText(m, type);
    // both choices before the click, where they differ
    const other = found.other && `${found.by ? 'full face' : 'cut by elements'}: ${U.area(measured(found.other, type).net)}`;
    const byZone = zonesText(zoned, type, '\n'), name = found.mark?.split || found.back ? `${type.name}, ${zoneNamed(found.back?.zone ?? mark.zoneId)}` : type.name;
    v.tip(`${U.area(m.net)}\n${byZone ? `${byZone}\n` : ''}${other ? `${other}\n` : ''}${openings ? `${openings}\n` : ''}` +
      (drawing ? (found.face.flat ? `${type.name}: click to draw on ${mark ? areaName(mark) : 'it'}` : 'curved: shapes go on flat faces only')
        : mark ? `${name}: click to take it off` : found.back ? `${name}: click to put it back` : name), ev, color);
  }
  /** The pointer passing over while marking: at once what is quick to work out, the rest when it has rested a moment. */
  const REST = 120;   // ms
  let rest = 0;
  function hover(ev, onHandle, rested = false) {
    clearTimeout(rest);
    const f = onHandle ? null : faceAt(ev, true, !rested);
    if (f === 'heavy') { showFace(null, ev, true); return; }
    const t = f && f !== 'wait' ? items.target(f.found, areas.active, f.at, { by: areas.by, near: areas.near, toDraw: toDraw() }, !rested) : null;
    const zoned = zonedThere(t, !rested);
    showFace(t, ev, false, zoned ?? null);
    if (f && (!t || t.later || zoned === undefined) && !rested) rest = setTimeout(() => { if ((clickModes.is(mode) || toDraw()) && !v.pressed()) hover(ev, false, true); }, REST);
  }

  // ---------- lines and shapes drawn on a face (the sketch of the Zones) ----------
  /**
   * Cut with lines: the sketch tools (as + Sketch in Zones) on an Area's flat face, with the lines
   * it is cut by already; without one, the next click picks it. Finish: each piece an Area.
   */
  function cut(a = null) {
    if (!begin({ area: {} })) return;
    if (a) drawOnArea(a); else v.sketch.render();
    note('');
  }

  /** The card open. False when it stays closed: the reader keeps what is drawn, or the box changed, in Zones. */
  const openCard = () => !$('#areas').hidden || v.card.open();

  /** The sketch's tools in the Areas card, for what the next click picks. False when the card stays closed. */
  function begin(more) {
    if (!openCard()) return false;
    v.sketch.begin({ goal, ...more });
    return true;
  }

  /** Draw a shape: the same tools on a face with no Area yet; Finish: what is inside each closed shape is an Area of the type picked. */
  function drawShape() {
    if (!begin({ tool: 'rect', area: { draw: true } })) return;
    v.sketch.render();
    note('');
  }

  /** The click that picks the face to draw a shape on. On one with an Area of the type there already: the drawing there, with its lines. */
  function pickFaceToDraw(ev) {
    const f = faceAt(ev);
    if (!f) { note('No face there: click a flat face of an element.', null, true); return; }
    if (!f.found.face.flat) { note('That face is curved: shapes go on flat faces only.', null, true); return; }
    const t = items.target(f.found, areas.active, f.at, { by: areas.by, near: areas.near, toDraw: true }), there = t.mark ?? t.like;
    if (!there && !t.face) {
      note(`${coverName(t.covered, t.x)} covers the face there.`, { label: 'Draw on the full face', run: () => { if (toDraw()) drawOnFace(f, { ...t, face: t.whole, by: null }); } }, true);
      return;
    }
    clearTimeout(rest);
    showFace(null);
    note(there && !there.shape ? `${areaName(there)}, ${areas.type(there.type).name}, is there already: what you draw cuts it.` : '');
    if (there) drawOnArea(there, 'rect'); else drawOnFace(f, t);
  }

  /** The sketch on a face with no Area of the type (faceAt, AreaItems.target), or the part of it Elements leave. */
  function drawOnFace({ found: { x, c }, at, normal }, t) {
    const face = aboutNothing(t.face.flat, c);
    Object.assign(v.sketch.form(), {
      e: x.of ?? x, face, axes: faceAxes(face), lines: [],
      area: { whole: t.face, c, was: [], old: [], shape: true, cut: false, model: x.model, type: areas.type(areas.active), spec: { ...specOf(x, at, normal), by: t.by }, zoned: !x.part && !!x.parts },
    });
    v.sketch.changed();
  }

  /** The click that picks the Area to cut. */
  function pickAreaToCut(ev) {
    const a = v.itemAt(ev);
    if (!a?.area) { note('No area there: click one marked before (Click faces marks them).', null, true); return; }
    if (a.face.curved) { note('That one is on a curved face: lines cut flat faces only.', null, true); return; }
    v.tip(null);
    note('');
    drawOnArea(a);
  }

  /** The sketch on an Area's whole face, or the part of it Elements leave, with the lines that cut it now. tool: to begin with (else Modify when there are lines). */
  function drawOnArea(a, tool = null) {
    const { face, whole, c, lines, was, old, less } = items.toDraw(a);
    Object.assign(v.sketch.form(), {
      e: a.of, face, axes: faceAxes(face), lines, tool: tool ?? (lines.length ? 'modify' : 'line'),
      area: { whole, c, was, less, cut: a.lined, model: a.model, type: areas.type(a.type), ...(old ? { shape: true, old } : {}) },
    });
    v.sketch.changed();
  }

  /** How what is on the face a drawing left was on went along since (displacement.js since), a newer Version having its Element (e) somewhere else; kept: goal.keep's. */
  const goneSince = ({ stood }, e) => items.goneSince(stood, e, stood.n, toOwn);
  /** A drawing left with Esc or Cancel, open again (kept: goal.keep's): on its Area, or on the face it was begun on. False when that is not there any more (a note says so), or the card stays closed. */
  function drawAgain(kept) {
    if (!openCard()) return false;
    const gone = () => { note('What it was drawn on is not there any more.', null, true); return false; };
    if (kept.ids) {
      const a = items.marks.find((m) => kept.ids.includes(m.id));
      if (!a?.base.flat) return gone();
      begin({ area: {} });
      drawOnArea(a);
      return true;
    }
    const { spec } = kept, e = v.element(spec.on), x = spec.part == null ? e : e?.parts?.find((p) => (p.zone ?? '') === spec.part);
    if (!x) return gone();
    const { point, way } = goneSince(kept, e), { p: at, n: normal } = frames.fromOwn(x.model, point(spec.p), way(spec.n)), found = items.faceAt(x, at, normal);
    if (!found?.face.flat) return gone();
    areas.use(kept.type);
    const t = items.target(found, areas.active, at, { by: spec.by ?? null, near: areas.near, toDraw: true }), there = t.mark ?? t.like;
    if (!there && !t.face) return gone();
    begin({ area: { draw: true } });
    if (there) drawOnArea(there); else drawOnFace({ found, at, normal }, t);
    return true;
  }

  /** The plane such a drawing was on ({ origin, u, v } in its File's own coordinates), where that is now. */
  const planeNow = (kept, e, plane) => { const { point, way } = goneSince(kept, e); return { ...plane, origin: point(plane.origin), u: way(plane.u), v: way(plane.v) }; };

  /** cutFace's answer with the pieces that only an opening divides as one again where an Area was in several (was: AreaItems.toDraw's; match: of pieces): it stays one Area; so it does with more than that between them (loose), unless a line cuts one of them. */
  function asTheyWere(r, was, match) {
    const several = new Map(was.filter((w) => w.id != null && w.piece?.also).map((w) => [w.id, w]));
    if (!several.size) return r;
    const of = match(r.pieces), lots = new Map(), its = (id) => r.pieces.filter((_, i) => of[i].from === id);
    const isWhole = new Map([...several].map(([id, w]) => [id, !!w.loose && allOf(w.piece).every(({ outline, holes }) => its(id).filter((x) => inPiece({ outline, holes }, x.at)).length < 2)]));
    const key = (x, i) => (several.has(of[i].from) ? `${of[i].from} ${isWhole.get(of[i].from) ? '' : x.cell}` : i);
    r.pieces.forEach((x, i) => { const k = key(x, i); if (lots.has(k)) lots.get(k).push(x); else lots.set(k, [x]); });
    return { ...r, pieces: [...lots.values()].map(asOne) };
  }

  /** Whether a piece of the face is marked at Finish: of an Area there, or a shape new on it. */
  const willMark = (x) => x.from != null || !!x.fresh;

  /** What Finish makes of an Area's face: how many pieces and how big, the biggest first; with shapes there already, those new and what becomes of the others. */
  function sketchText(f) {
    const mine = f.result.pieces.filter(willMark).map((x) => x.area).sort((x, y) => y - x);
    const off = f.result.pieces.filter((x) => !willMark(x) && (!f.area.shape || x.inside)).length;
    if (f.area.shape && !mine.length) return 'Draw a closed shape: a rectangle, or lines back to their first point.';
    if (f.area.shape && f.area.was.length) return shapesText(f, off);
    if (!f.area.shape && f.result.pieces.length < 2) return f.area.cut ? 'No line across it: Finish makes it one whole area again.' : 'Draw a line across the area, or a closed shape on it.';
    return `${piecesText(mine, f.area.shape)}${greyText(off)}`;
  }
  /** "2 shapes: 6.30 m² and 1.00 m². Each becomes an area of its own.": sizes, the biggest first. */
  function piecesText(sizes, shape) {
    const some = sizes.slice(0, 5).map((x) => U.area(x)), more = sizes.length - some.length;
    const last = more ? `${more} smaller` : some.pop();
    return `${plural(sizes.length, shape ? 'shape' : 'piece')}: ${some.length ? `${some.join(', ')} and ${last}` : last}. ${sizes.length > 1 || !shape ? 'Each becomes an area of its own.' : 'It becomes an area.'}`;
  }
  const greyText = (off) => (off ? ` Grey: not marked, ${off === 1 ? 'it stays' : 'they stay'} so.` : '');
  /** The same for shapes on a face with Areas of them already: "1 shape: 1.00 m². It becomes an area. A2 keeps 95.00 m².": an Area that stays as it is is not named. */
  function shapesText(f, off) {
    const fresh = [], of = new Map(f.area.was.map(({ id }) => [id, []]));
    for (const x of [...f.result.pieces].sort((a, b) => b.area - a.area)) if (x.fresh) fresh.push(x.area); else of.get(x.from)?.push(x);
    const others = [...of].flatMap(([id, its]) => {
      const [x] = its, name = areaName({ id });
      if (!x) return [`${name} is removed.`];
      // (with a piece in a Zone taken off it has not all of that, and which of them it has is seen then)
      if (areas.get(id)?.not) return x.same && its.length === 1 ? [] : [`${name} changes.`];
      if (its.length > 1) return [`${name} becomes ${its.length} areas: ${its.length > 4 ? `${U.area(x.area)} and smaller` : andOf(its.map((y) => U.area(y.area)))}.`];
      if (x.same) return [];
      return x.again ? [`${name} again: ${U.area(x.area)}.`] : x.less || x.more ? [`${name} ${x.less ? 'keeps' : 'has'} ${U.area(x.area)}.`] : [];
    });
    const most = others.length > 5 ? [...others.slice(0, 4), `${others.length - 4} more areas change.`] : others;
    return `${[...(fresh.length ? [piecesText(fresh, true)] : []), ...most].join(' ') || 'No area changes.'}${greyText(off)}`;
  }

  // ---------- own values of Areas that become others: a number that adds up (kg, m³) goes on, and counts once ----------
  /** The own parameters that are such a number. */
  const addingUp = () => ownParams.defs.filter((d) => d.kind === 'number' && ownAdds(d.name, valueText(d, 1)));
  const divided = (d, n, of) => ownShares(d.name, valueText(d, n), n, of);
  const anyOver0 = (list) => list.some((x) => x > 0);
  /** n added to what now has for key, when that is one of its keys. */
  const addTo = (now, key, n) => { if (n != null && now.has(key)) now.set(key, now.get(key) == null ? n : Number((now.get(key) + n).toPrecision(14))); };
  /** What the Zones divide a face on a mark's Element into (AreaItems.zonesOn). */
  const zonesOf = (mark, face) => items.zonesOn({ x: mark.on, s: mark._s, c: mark._c, side: mark.side, face });
  /** An item (record) as it is now, for when the scene has changed: whole: the key of all of its Area; zone: the Zone it is a piece in, or of the Part it lies on; null: neither. */
  const itemNow = (x) => ({ x, key: x.key, whole: x.split ? areaKey({ on: x.of.key, id: x.id }) : x.key, split: x.split, zone: x.split ? x.zoneId : x.on.part ? x.on.zone ?? '' : null, net: x.m.net, mark: x.mark, face: x.face });
  /** The m² of some of them; none: 0. */
  const netOf = (its = []) => its.reduce((n, x) => n + x.net, 0);
  /** Those of each Area in the scene, by its id. */
  function itemsNow() {
    const out = new Map();
    for (const x of items.all) { if (!out.has(x.id)) out.set(x.id, []); out.get(x.id).push(itemNow(x)); }
    return out;
  }
  /** What the items (itemNow) of one Area show of such a number, d: each with n (null: none), and mine: whether it is that piece's own. */
  function shownOf(d, its) {
    const net = its.map((x) => x.net), whole = its.length ? ownParams.get(its[0].whole, d.name) : null, each = whole != null && anyOver0(net) ? divided(d, whole, net) : null;
    return its.map((x, i) => { const mine = x.split ? ownParams.get(x.key, d.name) : null; return { ...x, mine: mine != null, n: mine ?? each?.[i] ?? null }; });
  }

  /**
   * Those numbers once Areas are all of a face in place of its parts (ids), so that Quantities add up to what they did:
   * [[key, name, value], ...] of those that change, null for none. before: itemsNow() then; into: an Area that went (its id), or an item of
   * one that goes on with less (its key) -> the one in its place.
   * That one has the sum of what it showed and of what is gone: those Areas, and what it leaves nothing of though it is
   * still in the list (one on a Part, or the piece of a split one in a Zone). Split at the Zones it has the sum on all of
   * it; but where one of the numbers was a piece's own, or lay on a Part, each Zone has what was in it.
   * keep: takeIn's: those that go on with less: a number on all of one is divided by m², a piece's own goes with that piece. Where several of
   * ids have the m² of one (comeOver: into null for one that went, keep over), each has the share of what it took; keep back: they only have
   * some of its m² again (givenBack), what is no one's leaves its number where it was.
   */
  function handedOn(before, ids, into, keep = {}) {
    const now = itemsNow(), left = (id) => (into.has(id) ? [] : now.get(id) ?? []), has = (its, x) => its.some((y) => y.key === x.key);
    const first = (id) => before.get(id) ?? left(id);   // (one that is new: as it is now)
    const gone = new Map(ids.filter((id) => left(id).length).map((id) => [id, []]));   // an Area, as a rule a full face -> the items of before, of others, it has the place of
    const changed = [...before].filter(([id, was]) => { const its = left(id); return gone.has(id) || was.length !== its.length || was.some((x, i) => x.key !== its[i].key || Math.abs(x.net - its[i].net) > 1e-6); })
      .filter(([id]) => into.has(id) || areas.get(id));   // (one taken off since is not this change's)
    const placeOf = ({ x }) => {
      for (const to of [into.get(x.key), into.get(x.id)]) if (gone.has(to)) return to;
      const alike = (list) => [...list].filter((id) => left(id).length && items.mark(id).type === x.type), there = (list) => list.find((id) => items.hasPlaceOf(items.mark(id), x));
      const full = alike(ids);
      return there(full) ?? there(alike(now.keys())) ?? full[0] ?? alike(now.keys()).find((id) => items.mark(id).of === x.of);   // (one marked before the full face may have it)
    };
    /** Who has what an item of before had: [[an Area's id, how much of it], ...]. */
    const takers = (x) => {
      const some = into.get(x.x.id) === null || keep[x.x.id]?.over ? ids.filter((id) => left(id).length).map((id) => [id, items.sharedWith(x, id)]).filter(([, m2]) => m2 > 0) : [];
      return some.length || keep[x.x.id]?.back ? some : [[placeOf(x), 1]];
    };
    const taken = new Map();   // the m² others have of an item of one that keeps the rest (its key)
    /** The m² of an item of before that its Area has still. */
    const m2Left = (id, x) => netOf(left(id).filter((y) => !x.split || y.key === x.key));
    for (const [id, was] of changed) if (!gone.has(id)) for (const x of was.filter((y) => (keep[id] ? y.net - m2Left(id, y) > 1e-6 : !has(left(id), y)))) {
      const some = takers(x), of = some.map(([, m2]) => m2);
      taken.set(x.key, of.reduce((n, m2) => n + m2, 0));
      some.forEach(([to], i) => {
        if (to && !gone.has(to)) gone.set(to, []);
        gone.get(to)?.push({ ...x, of, i });
      });
    }
    if (!gone.size) return [];
    return addingUp().flatMap((d) => {
      const out = new Map(), stay = new Set(), shown = new Map([...[...gone.keys()].map(first), ...changed.map(([, was]) => was)].flatMap((its) => shownOf(d, its).map((x) => [x.key, x])));
      // one that goes on with less beside the full face: that has the share of the m² it took
      for (const [id, was] of changed) {
        if (gone.has(id) || into.has(id) || !keep[id]) continue;
        const mine = was.some((x) => shown.get(x.key).mine), whole = was[0].whole;
        for (const key of [whole, ...(was[0].split ? was.map((x) => x.key) : pieceKeys(id))]) out.set(key, null);
        for (const x of was) {
          const it = shown.get(x.key), left_ = m2Left(id, x), lost = Math.max(0, x.net - left_), goes = keep[id].back ? Math.min(lost, taken.get(x.key) ?? 0) : lost;
          const [n, more] = it.n == null ? [null, null] : divided(d, it.n, [keep[id].back ? x.net - goes : left_, goes]);
          addTo(out, mine ? x.key : whole, n);
          shown.set(x.key, { ...it, n: more });
        }
      }
      // what others lost: a number on all of one stays on what is left of it, unless a piece has its own beside it
      for (const [id, was] of changed) {
        if (gone.has(id) || into.has(id) || keep[id]) continue;
        const its = left(id), whole = its.length > 0 && !was.some((x) => shown.get(x.key).mine);
        if (!whole) out.set(was[0].whole, null);
        for (const x of was) if (whole) stay.add(x.key); else out.set(x.key, has(its, x) ? shown.get(x.key).n : null);
        for (const x of its) if (x.split && !has(was, x)) out.set(x.key, null);
      }
      for (const [id, list] of gone) {
        const its = left(id), was = first(id), whole = areaKey(areas.get(id)), more = list.filter((x) => !gone.has(x.x.id));
        if (!more.length && was.every((x) => has(its, x))) continue;   // it took nothing's place
        /** What of an item's comes here: of one that several have the m² of its share. */
        const share = (x) => { const it = shown.get(x.key); return it.n == null || !(x.of?.length > 1) ? it : { ...it, n: divided(d, it.n, x.of)[x.i] }; };
        const all = [...was, ...more.filter((x) => !stay.has(x.key))].map(share).filter((x) => x.n != null);
        const byZone = its.some((x) => x.split) && all.some((x) => x.mine || (!x.split && x.zone != null));
        for (const key of [whole, ...was.map((x) => x.key), ...its.map((x) => x.key)]) out.set(key, null);
        for (const x of all) {
          let to = [{ key: whole, net: 1 }];
          if (byZone) {   // in its Zone, or by m² in those it reached into; where the full face has none of that, with the rest
            const there = x.zone != null ? [{ zone: x.zone, net: 1 }] : (zonesOf(x.mark, x.face) ?? []).map((z) => ({ zone: z.zone, net: measured(z.face, areas.type(x.x.type)).net }));
            to = there.flatMap(({ zone, net }) => its.filter((y) => y.zone === zone).map(({ key }) => ({ key, net })));
            if (!anyOver0(to.map((y) => y.net))) to = its;
          }
          divided(d, x.n, to.map((y) => y.net)).forEach((n, i) => addTo(out, to[i].key, n));
        }
      }
      return [...out].filter(([key, n]) => n !== ownParams.get(key, d.name)).map(([key, n]) => [key, d.name, n]);
    });
  }

  /**
   * The other own values (a text, a date, a price) a new Area takes of those it is in place of (was, still in the scene): the biggest
   * one's; split at the Zones, on each Part those of the biggest on it. As handedOn's. m2(a): how big one counts for that, else all it has.
   */
  function ofBiggest(was, area, m2 = null) {
    const adding = addingUp().map((d) => d.name), others = ownParams.defs.filter((d) => !adding.includes(d.name)), to = keysOf(area), out = new Map();
    const take = (from, key) => { for (const { name } of others) { const value = ownParams.get(from, name); if (value != null) out.set(`${key}\n${name}`, [key, name, value]); } };
    const sizeOf = m2 ?? ((a) => (items.mark(a.id)?.items ?? []).reduce((n, x) => n + x.m.net, 0)), biggest = (list, net) => list.reduce((a, b) => (a && net(a) >= net(b) ? a : b), null);
    const onParts = area.split ? was.filter((a) => a.part != null) : [], big = biggest(was.filter((a) => !onParts.includes(a)), sizeOf);
    if (big) {
      keysOf(big).slice(0, to.length).forEach((k, i) => take(k, to[i]));
      // (of one split at the Zones, into one that is not: what its biggest piece has of its own)
      const piece = area.split ? null : biggest(items.mark(big.id)?.items ?? [], (x) => x.m.net);
      if (piece) take(piece.key, to[0]);
    }
    for (const zone of new Set(onParts.map((a) => a.part))) take(areaKey(biggest(onParts.filter((a) => a.part === zone), sizeOf)), pieceKey(area, zone));
    return [...out.values()];
  }

  /**
   * The own numbers that add up (kg, m³) of Areas lines have just cut, for the pieces: { names: which parameters,
   * values: [[key, name, value], ...] (null: none), left }. Each piece takes, of every Area some of it was, the share its m² are
   * of that one's (zones.js ownShares): together they are what was there, also with the lines moved or taken away. A
   * shape's go on with it, wherever it is drawn now; but as many m² as it has less than it had, and others have now, take
   * their share along; left: those (ids) gone, whose numbers none of the pieces has. was: those Areas, still in the scene; made: areas.js cut's, each piece with drawn: the sketch's; had: hadBefore's of each.
   */
  function sharedNumbers(f, was, made, had) {
    const defs = addingUp().filter((d) => was.some((a) => keysOf(a).some((k) => ownParams.get(k, d.name) != null)));
    if (!defs.length) return { names: [], values: [], left: [] };
    const drawn = made.map((m) => m.piece.drawn);
    const mark = items.mark(was[0].id), zoned = [], sum = (list) => list.reduce((n, x) => n + x, 0);
    /** What the Zones divide a piece into (not where it was taken off): [{ zone, face }]; null when none does. */
    const cells = (i) => { const { split, not = [] } = made[i].area; return (split && mark ? zonesOf(mark, drawn[i].left ?? drawn[i].face) : null)?.filter((z) => !not.includes(z.zone)) ?? null; };
    /** The Zones a piece is an item of its own in, with its m² there; null when none divides it. */
    const inZones = (i) => (zoned[i] === undefined ? (zoned[i] = cells(i) && new Map(cells(i).map((z) => [z.zone, measured(z.face, f.area.type).net]))) : zoned[i]);
    /** The m² of a piece that count; zone: those in it. */
    const m2 = (i, zone = null) => (zone != null ? inZones(i)?.get(zone) ?? 0 : made[i].area.not && inZones(i) ? sum([...inZones(i).values()]) : drawn[i].area);
    const kept = new Map(), isOwn = (a, i) => drawn[i].from === a.id;
    /**
     * Of a shape, or the rest beside shapes: how the m² of the pieces that go on as Area a count (own), and those others take of it (its), so that together
     * they are what it had; took: those, of each piece: { all, or a Zone: m² }.
     */
    const ofShape = (a) => {
      if (!kept.has(a)) {
        const has = items.mark(a.id)?.items ?? [], net = sum(has.map((x) => x.m.net)), own = sum(drawn.map((_, i) => (isOwn(a, i) ? m2(i) : 0)));
        const took = drawn.map((x, i) => {
          if (isOwn(a, i) || !has.length || !had[i].some((h) => h.id === a.id)) return { all: 0 };
          const there = (cells(i) ?? [{ zone: 'all', face: x.left ?? x.face }]).map((z) => [z.zone, items.sharedWith({ mark, face: z.face }, a.id)]);
          return { all: sum(there.map((t) => t[1])), ...Object.fromEntries(there) };
        });
        // (one gone, with no one in its place, and another piece of its shape moved somewhere else: with that)
        if (!(own > 0) && !(sum(took.map((t) => t.all)) > 0)) {
          const shapesOf = (id) => f.area.old.find((x) => x.id === id)?.shapes ?? [], its = shapesOf(a.id);
          drawn.forEach((x, i) => { if (x.moved && shapesOf(x.from).some((l) => its.includes(l))) took[i] = { all: m2(i), ...Object.fromEntries(inZones(i) ?? []) }; });
        }
        const theirs = sum(took.map((t) => t.all)), goes = drawn.some((_, i) => isOwn(a, i)) ? Math.min(theirs, Math.max(0, net - own)) : theirs, some = goes > 1e-6 ? goes : 0;
        kept.set(a, { own: own > 0 ? (net - some) / own : 1, its: theirs > 0 ? some / theirs : 0, took });
      }
      return kept.get(a);
    };
    /** How many m² of a piece (zone: of it there) count for what Area a had. */
    const part = (a, i, zone = null) => (!f.area.shape ? (had[i].find((h) => h.id === a.id)?.part ?? 0) * m2(i, zone) : isOwn(a, i) ? ofShape(a).own * m2(i, zone) : ofShape(a).its * (ofShape(a).took[i][zone ?? 'all'] ?? 0));
    const goesOn = (a, i) => drawn[i].keep && drawn[i].from === a.id;
    /** The Areas that have pieces in common, with those: [{ of: Areas, on: which pieces }]. */
    const groups = () => was.reduce((list, a) => {
      const on = made.map((_, i) => i).filter((i) => part(a, i) > 0), mine = list.filter((g) => g.on.some((i) => on.includes(i)));
      return [...list.filter((g) => !mine.includes(g)), { of: [...mine.flatMap((g) => g.of), a], on: [...new Set([...mine.flatMap((g) => g.on), ...on])] }];
    }, []);
    const values = defs.flatMap((d) => {
      const now = new Map(made.flatMap((m) => keysOf(m.area).map((k) => [k, null]))), own = (key) => ownParams.get(key, d.name);
      const add = (key, n) => addTo(now, key, n), divide = (n, of) => divided(d, n, of);
      // what is set on all of an Area, and on its piece in a Zone, each divided on its own
      const slots = [null, ...zoneIds()];
      for (const a of was) keysOf(a).forEach((key, k) => {
        if (own(key) == null) return;
        const of = made.map((_, i) => part(a, i, slots[k]));
        // (in a Zone it is not in now, or its piece was taken off in: kept for it, with the piece that goes on)
        const each = anyOver0(of) && !(k && a.not?.includes(slots[k])) ? divide(own(key), of) : made.map((_, i) => (goesOn(a, i) ? own(key) : null));
        each.forEach((n, i) => add(keysOf(made[i].area)[k], n));
      });
      // a piece of several Areas, one with a number of its own in a Zone: that would hide what the others have there, so
      // each item gets what those it is made of show
      const shown = was.flatMap((a) => shownOf(d, (items.mark(a.id)?.items ?? []).map(itemNow)).map((x) => ({ ...x, a })));
      // (so does a shape moved out of the Zone its piece had the number in)
      const isOut = (x) => f.area.shape && x.mine && x.n != null && !made.some((_, i) => part(x.a, i, x.zone) > 0);
      for (const { of: some, on } of shown.some((x) => x.mine) ? groups() : []) {
        const its = shown.filter((x) => some.includes(x.a));
        if (!its.some(isOut) && !(its.some((x) => x.mine) && on.some((i) => some.filter((a) => part(a, i) > 0).length > 1))) continue;
        const to = on.flatMap((i) => (inZones(i) ? [...inZones(i)].map(([zone]) => ({ i, key: pieceKey(made[i].area, zone), zone })) : [{ i, key: areaKey(made[i].area), zone: null }]));
        for (const t of to) now.set(t.key, null);
        for (const { a, zone, n, key, mine } of its) {
          if (n == null) continue;
          if (f.area.shape && mine && now.has(key) && !to.some((t) => t.key === key)) now.set(key, null);
          // (its Zone taken off on the piece it is in now: with the rest of that)
          const all = to.map((t) => part(a, t.i, t.zone)), there = all.map((x, j) => (zone != null && to[j].zone != null && to[j].zone !== zone ? 0 : x)), of = anyOver0(there) ? there : all;
          if (anyOver0(of)) divide(n, of).forEach((x, j) => add(to[j].key, x));
        }
        // (one on all of an Area would show on a piece of it without one)
        for (const t of to) if (t.zone != null && now.get(t.key) == null) now.set(areaKey(made[t.i].area), null);
      }
      return [...now].map(([key, n]) => [key, d.name, n]);
    });
    return { names: defs.map((d) => d.name), values, left: f.area.shape ? was.filter((a) => !drawn.some((_, i) => isOwn(a, i)) && !ofShape(a).its).map((a) => a.id) : [] };
  }

  /**
   * The pieces of a drawing that are marked then. Of a shape's Area with pieces taken off in Zones only those it has some of: the one it has most of
   * goes on as it (not again: with what it had), and where it would have nothing of any, as a shape moved there, all of them (back).
   */
  function madeOf(f) {
    let made = f.result.pieces.filter(willMark);
    for (const { id } of f.area.shape ? f.area.was : []) {
      const not = areas.get(id)?.not, mark = items.mark(id), its = not ? made.filter((x) => x.from === id) : [], cells = its.map((x) => zonesOf(mark, x.left ?? x.face)?.filter((z) => !not.includes(z.zone)));
      if (!its.length || cells.some((c) => !c)) continue;
      const m2 = (list) => list.reduce((n, x) => n + x, 0), has = cells.map((c) => m2(c.map((z) => z.face.area))), most = Math.max(...has), had = m2(mark.items.map((x) => x.face.area));
      const isSame = (i) => m2(cells[i].map((z) => items.sharedWith({ mark, face: z.face }, id))) > Math.max(has[i], had) - SEEN;
      made = made.flatMap((x) => { const i = its.indexOf(x); return i < 0 ? [x] : most > 0 ? (has[i] > 0 ? [{ ...x, keep: i === has.indexOf(most), again: x.again && !isSame(i) }] : []) : [{ ...x, back: true }]; });
    }
    return made;
  }

  /**
   * Of a piece drawn on all of the face that is an Area's cut by Elements: what that has of it, on its own side of what cuts it (left, and area: how much);
   * the others as they are, and so all of one with nothing there (a shape moved past the wall); beside one that has something a piece with nothing is none: it was not marked.
   */
  function onItsSide(f, made) {
    const out = new Map(made.map((x) => [x, x]));
    for (const { id } of f.area.was) {
      const mark = items.mark(id), its = mark?.by && mark.base !== f.area.whole ? made.filter((x) => x.from === id) : [], has = its.map((x) => items.onSideOf(mark, x.left ?? x.face, f.area.c));
      if (!has.some(Boolean)) continue;
      const m2 = has.map((face) => (face ? measured(face, f.area.type).net : 0)), most = its.some((x, i) => x.keep && has[i]) ? -1 : m2.indexOf(Math.max(...m2));
      its.forEach((x, i) => out.set(x, has[i] && { ...x, ...(most < 0 ? {} : { keep: i === most }), ...(has[i] === (x.left ?? x.face) ? {} : { left: has[i], area: m2[i], sided: true }) }));
    }
    return [...out.values()].filter(Boolean);
  }

  /** Finish: the Areas on the face are its pieces now; the ones new take the type and own values of the one they were part of, of a number that adds up each its share (sharedNumbers). */
  function finish(f) {
    if (!goal.ok(f)) { note(f.area.shape ? 'Draw a closed shape first.' : 'Draw a line across the area first.', null, true); return; }
    const { was, model: rec, shape, spec, type } = f.area, pl = f.face.plane, n = new THREE.Vector3(...normalOf(pl));
    // to a thousandth of a millimetre: enough, and short in the file
    const own = (q) => frames.toOwn(rec, new THREE.Vector3(...pointOn(f.face, q)), n).p.map((x) => Math.round(x * 1e6) / 1e6);
    const drawn = [...f.lines, ...(f.at.length >= 2 ? [{ points: f.at, closed: false }] : [])];
    const cut = shape || f.result.pieces.length > 1 ? drawn.map((l) => ({ ...copyLine(l), points: l.points.map(own) })) : null;
    const made = onItsSide(f, madeOf(f));
    if (spec) {   // the first shapes on that face
      areas.show(type.id, true);
      v.sketch.end();
      const before = itemsNow(), r = areas.draw(made.map((x) => ({ ...spec, p: own(x.at), cut, shape: true, type: type.id, split: areas.split }))), ids = r.areas.map((a) => a.id);
      const over = r.step && comeOver(r.step, ids, { of: [], drawn: new Map(ids.map((id, i) => [id, [{ face: made[i].face, c: f.area.c }]])), made: r.areas });
      done(r, () => `: ${made.map((x) => U.area(x.area)).join(', ')}${splitText(ids)}${lessText(before, ids)}`, over?.own);
      return;
    }
    // (a shape new on the face is as the Area it has most of; drawn on all of the face not as one cut by Elements: it would have only what is on one side)
    const isBy = !!items.mark(was[0].id)?.by, had = hadBefore(f.area.old ?? was, made.map((x) => x.face)), mostly = (i) => had[i].reduce((a, b) => (!!areas.get(b.id)?.by === isBy && b.part > (a?.part ?? 0) ? b : a), null)?.id;
    /**
     * The points a piece is found by, the first its own: its middles. Of one with only what is on its side of what cuts it (onItsSide) one in each lot of that:
     * the middle where that is in it, of an Area that goes on as it else a point it had, well in the lot; else the lot's own middle.
     */
    const pointsOf = (x) => {
      const lots = allOf((x.sided ? x.left : x.face).piece ?? x).map(({ outline, holes }) => ({ outline, holes })), at = lots.map((lot, k) => (!x.sided ? (k ? x.face.ats[k - 1] : x.at) : [x.at, ...(x.face.ats ?? [])].find((q) => inPiece(lot, q)) ?? null));
      if (!x.sided) return at.map(own);
      const mark = items.mark(x.from), had = !x.keep || !mark.face.piece ? [] : [mark.face.at, ...(mark.face.ats ?? [])].map((q) => to2(pl, new THREE.Vector3(...to3(mark.face.flat.plane, q)).add(mark._c).toArray()));
      const isWellIn = ({ outline, holes }, q) => inPiece({ outline, holes }, q) && ![outline, ...holes].flatMap(sides).some(([a, b]) => nearestOn(q, a, b).d < 0.005);
      const its = lots.map((lot, k) => at[k] ?? had.find((q) => isWellIn(lot, q)) ?? null);
      return [...its.filter(Boolean), ...lots.filter((_, k) => !its[k]).map((lot) => middle(x.face, { ...lot, own: [] }))].map(own);
    };
    const pieces = made.map((x, i) => ({ from: x.from, keep: x.keep, again: x.again, back: x.back, ...(([p, ...also]) => ({ p, also: also.length ? also : undefined }))(pointsOf(x)), drawn: x, had: had[i], ...(x.fresh ? { like: mostly(i) ?? was[0].id } : {}) }));
    const there = was.map((x) => areas.get(x.id)).filter(Boolean), before = itemsNow(), r = areas.cut(was.map((x) => x.id), pieces, cut);
    v.sketch.end();
    if (!r.step) { note(pieces.length ? 'That area is not in the list any more.' : 'Nothing of it would be left marked: it stays as it was.', null, true); return; }
    const shared = sharedNumbers(f, there, r.made, r.made.map((x) => x.piece.had));
    for (const x of r.added) if (x.from) { const to = keysOf(x.area); keysOf(x.from).forEach((k, i) => ownParams.copy(k, to[i], shared.names)); }
    r.step.own = ownParams.give(shared.values);
    const ids = r.made.map((x) => x.area.id), drawnOn = new Map(r.made.map((x) => [x.area.id, [{ face: x.piece.drawn.left, c: f.area.c }]]));
    const took = r.made.flatMap(({ area, piece: { from, drawn: x, had: its } }) => (from ? [] : its.map((h) => ({ by: area.id, id: h.id, m2: h.part * x.area }))));
    const head = r.step.text, one = joinUp(r.step, [...ids, ...there.map((a) => a.id)]), over = comeOver(r.step, ids, { of: [], drawn: drawnOn, made: r.added.filter((x) => !x.from).map((x) => x.area), took, given: true });
    // (what others lose all of to a shape: after the m² of what was drawn)
    const more = shape ? r.step.text.slice(head.length) : '';
    if (shape) r.step.text = head;
    done(r, () => `${shape ? shapesNote(r.shapes, before, cut.length ? null : r.made[0].area, one.text + more) : `${one.text}${lessText(before, ids)}`}${cut && !shape ? '. Click a piece to see it; Delete takes it off' : ''}`, [one.own, over.own, givenBack(before, [...ids, ...there.map((a) => a.id)], shared.left, shape)]);
  }
  /**
   * What shapes drawn again did, for the note: ": 1.00 m²; A1 is now A1 and A4, 3.00 m² and 1.00 m²; A3 removed; A2 keeps 95.00 m²"; none that stays as
   * it is is named. shapes: areas.js cut's; before: itemsNow() then; whole: the Area that has all of the face again, or null; joined: joinUp's text.
   */
  function shapesNote({ fresh, again, parted, gone }, before, whole = null, joined = '') {
    const now = itemsNow(), m2 = (a) => netOf(now.get(a.id)), sizes = (list, and = andOf) => and(list.map((a) => U.area(m2(a)))), drawn = whole ? [whole] : [...fresh, ...again];
    const told = [...drawn, ...parted.map((x) => x.a)].map((a) => a.id), more = areas.list.filter((a) => before.has(a.id) && !told.includes(a.id) && m2(a) - netOf(before.get(a.id)) > SEEN);
    return [drawn.length ? `: ${sizes(drawn, (list) => list.join(', '))}${splitText(fresh.map((a) => a.id))}` : '',
      ...(!drawn.length ? [] : parted.length > 3 ? [`; ${parted.length} areas are in pieces now`] : parted.map(({ a, now: its }) => `; ${areaName(a)} is now ${namesOf(its)}, ${its.length > 4 ? `${U.area(its.reduce((n, x) => n + m2(x), 0))} together` : sizes(its)}`)),
      gone.length && told.length ? `; ${namesOf(gone)} removed` : '', joined, lessText(before, told),
      more.length > 4 ? `; ${more.length} areas have more now` : more.map((a) => `; ${areaName(a)} has ${U.area(m2(a))} now`).join('')].join('');
  }

  /**
   * What the sketch is for while it draws on an Area's face (viewer.js zoneSketch: for Zones). f:
   * the sketch, with area: { draw: the click to come picks a face to draw a shape on } or, once
   * there is a face, { whole: it, c: the middle it is about, was, old: AreaItems.toDraw's, shape:
   * whether what is drawn are shapes, cut: whether lines cut it already, model, type, spec: what a
   * new Area on it keeps (none: it has one), zoned: whether Zones divide it }.
   */
  const goal = {
    card: '#areas', note: '#a-note', word: 'piece', corners: true,
    prompt: (f) => (f.area.draw ? 'Click the flat face to draw on: each shape you draw becomes an area of the type picked, and the rest of the face stays unmarked. Esc cancels.' : 'Click the area to cut. Esc cancels.'),
    pick: (ev) => (toDraw() ? pickFaceToDraw(ev) : pickAreaToCut(ev)),
    hover(ev, onHandle) {
      if (toDraw()) { hover(ev, onHandle); return; }
      const a = onHandle ? null : v.itemAt(ev);
      v.tip(a?.area ? `${nameOf(a)}\n${a.face.curved ? 'curved: lines cut flat faces only' : 'click to cut it'}` : '', ev, a?.area ? areas.type(a.type).colour : null);
    },
    cut(f, lines) {
      const { whole, shape, old, was, less, type } = f.area, match = (some) => (shape ? matchShapes(old, some) : matchPieces(was, some)), r = asTheyWere(cutFace(whole, lines), old ?? was, match);
      /** Whether an Area's shape was drawn again: one of its lines is not there as it was. (One that only has less for another in it was not.) */
      const isAgain = (id) => old.find((x) => x.id === id).shapes.some((o) => !lines.some((l) => l.closed && l.points.length === o.points.length && l.points.every((q, k) => Math.hypot(q[0] - o.points[k][0], q[1] - o.points[k][1]) < 1e-6)));
      // what others have that go before it stays theirs, but not of a new shape: that comes over them. (A piece with nothing left is no one's here)
      const isNew = less && shape ? match(r.pieces).map((x) => x.fresh) : [], left = r.pieces.map((x, i) => (less && !isNew[i] ? less(x) : x)), some = r.pieces.filter((_, i) => left[i]), of = match(some);
      return { ...r, joined: 0, pieces: r.pieces.map((x, i) => {
        const m = of[some.indexOf(x)] ?? { from: null, keep: false };
        return { ...x.piece, area: measured(left[i] ?? x, type).net, at: x.at, inside: x.inside, face: x, left: left[i], ...m, again: !!shape && m.from != null && x.inside && !m.same && (m.moved || isAgain(m.from)) };
      }) };
    },
    // two pieces or more, or one whole again; of shapes one
    ok: (f) => { const p = f.result?.pieces ?? []; return f.area.shape ? p.some(willMark) : p.length > 1 || !!f.area.cut; },
    text: sketchText,
    rows: (f) => (f.area.zoned ? `<div class="ctl-row"><label title="Zones divide this face: a shape across them becomes a piece for each zone"><input type="checkbox" id="z-sk-split"${areas.split ? ' checked' : ''}> Split at zones</label></div>` : ''),
    looks: (f, x) => (willMark(x) ? 'made' : f.area.shape && !x.inside ? 'none' : 'left'),
    finish,
    keep: ({ e, face, area }) => ({ stood: { ...items.standsBy(e, face, toOwn), n: toOwn(e.model, new THREE.Vector3(), new THREE.Vector3(...normalOf(face.plane))).n }, ...(area.spec ? { spec: area.spec, type: area.type.id } : { ids: area.was.map((x) => x.id) }) }),
    leave: () => mode.leave(),
    ended() { mode.leave(); note(NOTES.off); },
  };

  // ---------- Areas changed ----------
  /** The keys of an Area's pieces in the Zones there are. */
  const pieceKeys = (id) => zoneIds().map((z) => pieceKey(areas.get(id), z));

  /** Of those of a list to be: which Areas are over them then, { id: [ids] }, where that is another than now. */
  const underNow = (list) => Object.fromEntries(list.filter((a) => a.under && a.under !== areas.get(a.id)?.under).map((a) => [a.id, a.under]));

  /**
   * What Areas that mark more of their face now take in of the others of their type on their Element, and no more than they mark (AreaItems.fullOf), one
   * after the other of those on one Element: { ids: the Areas that go on, drop: those (ids) with nothing left, keep, under, order, at: areas.js setBy's, some: whether there are any,
   * into: Map: one of drop, or the key of a piece that one of keep has no more -> the Area that has it now }. more(a): what one's record becomes.
   */
  function takeIn(marks, more) {
    const into = new Map(), keep = {}, at = {}, ids = [], faceOf = (m) => `${m.on.key}\n${m.type}\n${m.whole.id}`, count = new Map();
    for (const m of items.marks) count.set(faceOf(m), (count.get(faceOf(m)) ?? 0) + 1);
    let list = areas.list, under = {};
    for (let todo = [...marks]; todo.length;) {
      const hosts = new Set(), now = todo.filter((m) => !hosts.has(m.of) && hosts.add(m.of)), these = new Set(now.map((m) => m.id));
      // (what had come over one of them goes under it, when that is over all then: notCut)
      const above = list.filter((a) => these.has(a.id) && a.under && !more(a).under), over = (a) => above.filter((b) => b.under.includes(a.id)).map((b) => b.id);
      const next = list.map((a) => (these.has(a.id) ? more(a) : over(a).reduce(goesUnder, a)));
      ids.push(...these);
      const r = now.some((m) => count.get(faceOf(m)) > 1 || m.of.parts) ? items.fullOf(now, next, list) : { took: [], list: next, at: {} };
      Object.assign(at, r.at);
      for (const { id, to, left, lost } of r.took) {
        const a = areas.get(id);
        if (left) {
          keep[id] = { ...left, names: left.zones.length ? left.zones.map(zoneNamed) : keep[id]?.names ?? [] };
          for (const key of a.split ? lost.map((z) => pieceKey(a, z)) : left.zones.length ? [areaKey(a)] : []) into.set(key, to);
        } else { into.set(id, to); delete keep[id]; }
      }
      list = r.list;
      under = underNow(list);
      todo = todo.filter((m) => !these.has(m.id) && !into.has(m.id));
    }
    const last = (id) => (into.has(id) ? last(into.get(id)) : id);   // (one that took in others may go itself)
    for (const [k, id] of into) into.set(k, last(id));
    return { ids: ids.filter((id) => !into.has(id)), drop: areas.list.filter((a) => into.has(a.id)).map((a) => a.id), keep, under, order: list.map((a) => a.id), at, into, some: into.size > 0 };
  }
  /**
   * Areas (ids) that the step just made puts over others of their type on their Element (AreaItems.over), in the same step: a shape drawn on the full
   * face, a piece of it, one whole again. They have the m² they mark, the others the rest. of: over's; made: those of them that are new (records):
   * they take the texts of the one they have most of, also of those they took m² of already (took: [{ id, by, m2 }]); now, drawn: over's; instead: areas.js giveWay's; given: their own numbers are what they should be then; also, into,
   * keep: those that came with them as full faces, takeIn's; stay: the numbers of those with less stay theirs. Returns { own(): the own
   * values that go with it, for done(), or null when it takes nothing }.
   */
  function comeOver(step, ids, { of = ids, drawn, now = step.before.list, made = [], took = [], instead = false, given = false, stay = false, also = [], into = new Map(), keep = {} } = {}) {
    const was = step.before.list, r = items.comeOver(ids, areas.list, now, { of, drawn }), before = itemsNow(), isLeft = (id) => !r.drop.includes(id), mine = [...ids, ...also].filter(isLeft);
    const texts = made.flatMap((a) => { const m2 = (x) => [...r.took, ...took].reduce((n, t) => (t.by === a.id && t.id === x.id ? n + t.m2 : n), 0); return ofBiggest(was.filter((x) => m2(x) > 0), a, m2); });
    areas.giveWay(step, ids.filter(isLeft), r, instead);
    if (!r.took.length && !r.drop.length && ![...into.values()].includes(null)) return { own: texts.length ? () => texts : null };
    if (given) for (const id of ids) before.delete(id);
    return { own() {
      const then = itemsNow(), hosts = new Set(ids.map((id) => areas.get(id)?.on));
      const less = stay ? [] : [...before].filter(([id, its]) => !mine.includes(id) && hosts.has(its[0].x.of.key) && netOf(its) - netOf(then.get(id)) > 1e-6).map(([id]) => [id, { ...keep[id], over: true }]);
      return [...texts, ...handedOn(before, mine, new Map([...into, ...r.drop.map((id) => [id, null])]), { ...keep, ...Object.fromEntries(less) })];
    } };
  }
  /**
   * Areas (not of changed: ids) that the step just made leaves in one piece of their face with another, what was between them gone (AreaItems.joined): they are part of
   * that one now, which has their own numbers too. Returns { text: for the note, own(): for done(), or null }.
   */
  function joinUp(step, changed) {
    const into = step ? items.joined(areas.list, step.before.list, changed) : new Map(), to = [...new Set(into.values())];
    if (!into.size) return { text: '', own: null };
    const before = new Map([...itemsNow()].filter(([id]) => into.has(id) || to.includes(id))), text = to.map((id) => { const its = areas.list.filter((a) => into.get(a.id) === id); return `; ${namesOf(its)} ${its.length > 1 ? 'are' : 'is'} part of ${areaName({ id })} now`; }).join('');
    areas.list = areas.list.filter((a) => !into.has(a.id));
    return { text, own: () => handedOn(before, to, into) };
  }

  /** The own numbers, for done(), of Areas that have some m² again which these (ids) had come over and have given up (cut by Elements again, their lines moved): with their share of them, as they had given it. before: itemsNow() then; gone: those of these that are no more: with all of theirs; all: also those that none of these had come over (shapes). */
  const givenBack = (before, ids, gone = [], all = false) => () => {
    const more = [...itemsNow()].filter(([id, its]) => !ids.includes(id) && netOf(its) - netOf(before.get(id)) > 1e-6).map(([id]) => id), went = gone.filter((id) => before.get(id)?.some((x) => more.some((to) => items.sharedWith(x, to) > 1e-4)));
    const have = all ? more : more.filter((id) => areas.get(id)?.under?.some((x) => ids.includes(x)));
    return have.length ? handedOn(all ? new Map([...before].filter(([id]) => ids.includes(id) || have.includes(id))) : before, have, new Map(went.map((id) => [id, null])), Object.fromEntries(ids.map((id) => [id, { over: true, back: true }]))) : [];
  };
  /** Which Areas have less of their face now than before (itemsNow() then), but for these (ids), in words: "; A1 keeps 54.40 m² and A2 38.00 m²"; '' for none. */
  function lessText(before, ids) {
    const now = itemsNow(), less = [...before].filter(([id, was]) => !ids.includes(id) && areas.get(id) && netOf(was) - netOf(now.get(id)) > SEEN);
    if (less.length > 4) return `; ${less.length} areas keep less`;
    const each = less.map(([id], i) => `${areaName({ id })} ${i ? '' : 'keeps '}${U.area(netOf(now.get(id)))}`);
    return each.length ? `; ${andOf(each)}` : '';
  }

  /** The own values that go with takeIn's, for done(): the numbers (handedOn), and none of an earlier split on one that is split now. before: itemsNow() then; was: the list then. */
  const valuesThen = (before, was, { ids, keep, into }) => () => {
    const adding = addingUp().map((d) => d.name), split = Object.keys(keep).filter((id) => keep[id].split && areas.get(id) && !was.find((a) => a.id === id).split);
    const old = split.flatMap((id) => pieceKeys(id).flatMap((key) => ownParams.defs.filter((d) => !adding.includes(d.name) && ownParams.get(key, d.name) != null).map((d) => [key, d.name, null])));
    return [...handedOn(before, ids, into, keep), ...old];
  };

  /** Whether a mark is a full face. */
  const isFull = (m) => !m.by && !m.lined;

  /** A piece taken off, there again; on a full face it takes in what others have there. */
  function putBack({ id, zone }) {
    const m = items.mark(id), before = itemsNow(), was = areas.list, full = isFull(m), t = takeIn(full ? [m] : [], (a) => backIn(a, zone)), r = areas.putBack(id, zone, zoneNamed(zone), t);
    // (of any other the numbers there stay where they are: taken off and put back leaves them as they were)
    const back = r.step && !full ? comeOver(r.step, [id], { stay: true }) : null;
    done(r, () => (full ? '' : lessText(before, [id])), t.some ? valuesThen(before, was, t) : back?.own);
  }

  /** Areas cut by what stands against their face (by 'elements'), each the part it was clicked in, or all of the face again (null). */
  function setBy(list, by) {
    const marks = [...new Set(list.map((a) => a.mark))];
    let r, left = '', less = null, own = null;
    if (by) {
      const { ids: can, at, also, none, free } = items.byElements(marks, areas.near, (m, p, n) => frames.toOwn(m, p, n));
      if (none.length) left = `${none.map((a) => areaName(a)).join(', ')} ${none.length === 1 ? 'is' : 'are'} covered all over: left as ${none.length === 1 ? 'it is' : 'they are'}`;
      else if (free.length) left = `Nothing stands against ${free.map((a) => areaName(a)).join(', ')}: the same m²`;
      own = givenBack(itemsNow(), can);
      r = areas.setBy(can, by, { at, also });
    } else {
      // one full face for its parts, as far as it marks them; a piece cut by lines, or a shape, comes over what is in it
      const before = itemsNow(), was = areas.list, t = takeIn(marks.filter((x) => x.by && !x.lined), notCut), lined = marks.filter((x) => x.by && x.lined && !t.into.has(x.id)).map((x) => x.id);
      // (of two that are one piece of the face then, the first has it)
      const twins = lined.length > 1 ? items.comeOver(lined, was.map((a) => (lined.includes(a.id) ? notCut(a) : a)), was, { of: [] }).drop.filter((id) => lined.includes(id)) : [], pieces = lined.filter((id) => !twins.includes(id));
      r = areas.setBy([...t.ids, ...pieces], by, { ...t, drop: [...t.drop, ...twins] });
      own = valuesThen(before, was, t);
      if (r.step && pieces.length) {
        // (as they were, beside the full faces that come with them)
        const then = areas.list.map((a) => (pieces.includes(a.id) ? { ...a, by: 'elements', under: [...(was.find((x) => x.id === a.id).under ?? []), ...(a.under ?? [])] } : a));
        own = comeOver(r.step, pieces, { of: [], now: then, also: t.ids, keep: t.keep, into: new Map([...t.into, ...twins.map((id) => [id, null])]) }).own ?? own;
        less = () => lessText(before, [...t.ids, ...pieces, ...Object.keys(t.keep)]);
      }
    }
    if (r.step) done(r, () => `${less ? less() : ''}${left && `. ${left}`}`, own); else if (left) note(`${left}.`, null, true);
  }

  /** Areas given another type, a split one with all its pieces; those on a face that one of that type has already stay as they are: it would count twice. */
  function setType(list, type) {
    const { free, taken } = items.freeFor([...new Set(list.map((a) => a.mark))], type), names = (marks) => [...new Set(marks.map((m) => areaName(m)))].join(', ');
    const left = taken.length ? `${names(taken.map((x) => x.m))} ${taken.length === 1 ? 'stays as it is: its face is' : 'stay as they are: their faces are'} ${areas.type(type).name} already (${names(taken.map((x) => x.by))})` : '';
    const more = list.some((a) => a.split && free.includes(a.id) && a.mark.items.some((x) => !list.includes(x))) ? ', with all its pieces' : '';
    if (!done(areas.setType(free, type), `${more}${left && `. ${left}`}`) && left) note(`${left}.`, null, true);
  }

  /** Areas divided by the Zones, or whole again; the same ones stay selected, as they are then. */
  function setSplit(list, on) {
    const ids = [...new Set(list.map((a) => a.id))], before = itemsNow(), was = areas.list;
    // one with pieces taken off, whole again: a full face takes in what others have there, any other comes over it
    const back = on ? [] : [...new Set(list.map((a) => a.mark))].filter((m) => areas.get(m.id)?.not), t = takeIn(back.filter(isFull), notSplit), r = areas.setSplit(ids, on, t);
    const now = ids.filter((id) => areas.get(id) && !!was.find((a) => a.id === id).split !== !!areas.get(id).split), others = back.map((m) => m.id).filter((id) => now.includes(id) && !t.ids.includes(id));
    const over = r.step && others.length ? comeOver(r.step, others, { also: now.filter((id) => !others.includes(id)), into: t.into, keep: t.keep }) : null;
    const own = () => {
      const values = over?.own ? over.own() : valuesThen(before, was, { ...t, ids: now })(), out = new Map(values.map((x) => [`${x[0]}\n${x[1]}`, x])), then = itemsNow();
      const put = (key, name, n) => out.set(`${key}\n${name}`, [key, name, n]);
      // all of it has the sum of what its pieces had; that stays kept on them, and they have it again when it is split and still has that sum
      for (const id of now.filter((x) => areas.get(x))) for (const d of addingUp()) {
        const whole = areaKey(areas.get(id)), sum = !on && out.has(`${whole}\n${d.name}`) ? out.get(`${whole}\n${d.name}`)[2] : ownParams.get(whole, d.name);
        const each = on ? (then.get(id) ?? []).filter((x) => x.split).map((x) => ({ key: x.key, n: ownParams.get(x.key, d.name), mine: true })) : shownOf(d, before.get(id) ?? []);
        const isKept = sum != null && each.some((x) => x.mine && x.n != null) && Math.abs(each.reduce((n, x) => n + (x.n ?? 0), 0) - sum) <= 1e-9 * Math.max(1, Math.abs(sum));
        for (const key of pieceKeys(id)) put(key, d.name, isKept ? each.find((x) => x.key === key)?.n ?? null : null);
        if (on && isKept) put(whole, d.name, null);
      }
      return [...out.values()].filter(([key, name, n]) => n !== ownParams.get(key, name));
    };
    if (!done(r, () => `${splitText(ids)}${lessText(before, [...ids, ...Object.keys(t.keep)])}`, own)) return;
    if (selection.set(items.all.filter((a) => ids.includes(a.id) && look.of(a) === 'shown'))) selectionChanged();
  }

  // ---------- the card ----------
  /** The Areas Click mode: its card is open and Click faces is on: a click takes a whole face. */
  const mode = {
    name: 'areas',
    start() {
      v.select(null);
      viewport.classList.add('measuring');
      note(noteOn());
      render();
    },
    end() {
      viewport.classList.remove('measuring');
      clearTimeout(rest);
      showFace(null);
      note(NOTES.off);
      render();
    },
    click: (ev) => click(ev),
    dblclick() {},   // two faces clicked fast: no zoom
    hover,
    leave() { clearTimeout(rest); showFace(null); },
    escape: () => clickModes.end(mode),
  };

  /** The card opened or closed: marking, or drawing on an Area, goes with it. */
  function opened(open) {
    if (open) { clickModes.start(mode); return; }
    clickModes.end(mode);
    if (v.sketch.form()?.goal === goal) v.sketch.end();
  }

  /**
   * A type of Areas, for the picker: drawn as it is picked, and one step for Undo when it closes,
   * however much the slider was dragged.
   */
  let typesKept = false;   // the types' rows are up to date: not made again under a click on its way
  let paintFrame = 0;
  function typeColour(id) {
    const now = () => { const t = areas.type(id); return { colour: t?.colour ?? '#a0a0a0', transparency: t?.transparency ?? 0 }; }, start = now();
    const opener = () => document.querySelector(`#a-types li[data-id="${id}"] .a-col`);
    const put = (paint) => {
      if (!areas.paint(id, paint)) return;
      const { colour: c, transparency: t } = now(), b = opener();
      if (b) { b.style.background = swatchBackground(c, t); b.setAttribute('aria-label', v.swatchLabel(areas.type(id).name, t)); }
      v.picker.sync(document.activeElement?.closest?.('#cpick .field, #cp-alpha') ?? null);
      paintFrame ||= requestAnimationFrame(() => {
        paintFrame = 0;
        for (const a of items.all) AreaItems.paint(a, areas.type(a.type).colour);
        look.refreshThese(items.all);
      });
    };
    return {
      type: id, label: areas.type(id).name, scroller: $('#areas .f-body'), opener,
      colour: () => now().colour, transparency: () => now().transparency,
      pick: (hex) => put({ colour: hex }), fade: (t) => put({ transparency: t }),
      done() {
        const picked = now();
        if (!areas.paint(id, start)) return;   // as it was, or gone
        typesKept = true;
        done(areas.editType(id, picked));
        typesKept = false;
      },
    };
  }

  function render() {
    const on = clickModes.is(mode);
    const badge = $('#tb-areas-n');
    badge.hidden = !areas.list.length;
    badge.textContent = String(areas.list.length);
    const b = $('#a-mark');
    b.setAttribute('aria-pressed', String(on));
    b.lastChild.textContent = on ? 'Clicking faces' : 'Click faces';
    const sums = new Map(areas.types.map((t) => [t.id, { n: 0, net: 0 }]));
    for (const m of items.marks) { const x = sums.get(m.type); if (x && m.items.length) { x.n++; for (const a of m.items) x.net += a.m.net; } }
    const list = $('#a-types'), busy = document.activeElement?.closest?.('#a-types li')?.dataset.id, what = document.activeElement?.className;
    if (!typesKept) list.innerHTML = areas.types.map((t) => {
      const { n, net } = sums.get(t.id), name = esc(t.name);
      return `<li data-id="${t.id}"${t.id === areas.active ? ' aria-current="true"' : ''}>` +
        `<input type="radio" class="a-use" name="a-use" aria-label="Clicks mark ${name}" title="Clicks mark this type"${t.id === areas.active ? ' checked' : ''}>` +
        `<button type="button" class="a-col" style="background:${swatchBackground(t.colour, t.transparency)}" title="Change its colour in the model or its transparency"` +
        ` aria-label="${esc(v.swatchLabel(t.name, t.transparency))}" aria-haspopup="dialog" aria-expanded="${v.picker.type() === t.id}"></button>` +
        `<input class="a-name" value="${name}" aria-label="Name of ${name}" maxlength="60" autocomplete="off">` +
        `<button type="button" class="link a-sum" data-aa="select" title="Select them"${n ? '' : ' disabled'}>${n ? `${n} · ${esc(U.area(net))}` : 'none yet'}</button>` +
        `<button type="button" class="icon" data-aa="show" aria-pressed="${!t.off}" title="${t.off ? 'Not shown: show them' : 'Shown: do not show them'}" aria-label="Show ${name}">${t.off ? ICONS.hide : ICONS.eye}</button>` +
        `<button type="button" class="icon" data-aa="remove" title="Remove this type and its areas" aria-label="Remove ${name}"${areas.types.length > 1 ? '' : ' disabled'}>×</button>` +
        // the size openings are deducted from: of the type picked, and wherever there is one
        (t.min || t.id === areas.active ? `<label class="a-lim" title="Openings smaller than this are not deducted from the areas of this type. Empty: every opening is deducted">Not deducted: openings under ` +
          `<input class="field a-min" inputmode="decimal" autocomplete="off" placeholder="–" value="${t.min ? U.areaInput(t.min) : ''}" aria-label="Openings under this size are not deducted from ${name}, in ${U.unitOf('area')}"> ${U.unitOf('area')}</label>` : '') + '</li>';
    }).join('');
    if (busy) list.querySelector(`li[data-id="${busy}"] .${CSS.escape(what.split(' ').at(-1) || 'a-name')}`)?.focus();
    for (const x of document.querySelectorAll('#a-by button')) x.setAttribute('aria-pressed', String((x.dataset.by || null) === areas.by));
    $('#a-split-row').hidden = !zones.list.length && !areas.split;
    $('#a-split').checked = areas.split;
    $('#a-near-row').hidden = !areas.by && !areas.list.some((a) => a.by);
    if (document.activeElement !== $('#a-near')) $('#a-near').value = nearInput();
    $('#a-near-u').textContent = `${U.unitOf('length')} away`;
    renderChanged();
    $('#a-qto').hidden = !items.size;
    $('#a-cut').disabled = !items.size;
    const lost = $('#a-lost'), k = items.lost.length;
    lost.hidden = !k;
    if (k) {
      noteIn(lost, `${k === 1 ? `${areaName(items.lost[0])} is` : `${k} areas are`} not counted: ${k === 1 ? 'its face is' : 'their faces are'} no longer there, or counted by another area (the element or its zones changed).`,
        { label: k === 1 ? 'Remove it' : 'Remove them', run: () => done(areas.remove(items.lost.map((a) => a.id))) });
    }
  }

  const nearInput = () => U.lenExact(areas.near);

  /** What a newer Version did to the Areas, until OK: which ones changed, and which are to be looked at; the button on the rail shows it too. */
  function renderChanged() {
    const of = (its) => items.marks.filter((a) => a.items.length && its.has(a.id)), changed = of(items.changed), toLook = of(items.toLook), asOne = areas.list.filter((a) => items.asOne.has(a.id)).sort((a, b) => !!items.asOne.get(b.id).now - !!items.asOne.get(a.id).now), ownBodies = areas.list.filter((a) => items.ownBodies.has(a.id)), badge = $('#tb-areas-n');
    badge.classList.toggle('news', changed.length + toLook.length + asOne.length + ownBodies.length > 0);
    badge.title = [changed.length ? `${plural(changed.length, 'area')} changed with the model` : '', toLook.length ? `${plural(toLook.length, 'area')} to look at` : '', asOne.length ? `${plural(asOne.length, 'area')} changed on slightly curved tops` : '', ownBodies.length ? `${plural(ownBodies.length, 'area')} cut by the element’s own parts` : ''].filter(Boolean).join(', ');
    const names = (list, text) => `${list.slice(0, 4).map(text).join(', ')}${list.length > 4 ? ` and ${list.length - 4} more` : ''}`, isOne = toLook.length === 1;
    renderNews($('#a-tops'), asOne, items.asOne, () => `This file was saved before a slightly curved top (a deck, a road) was one face. So these areas changed: ${names(asOne, (a) => { const x = items.asOne.get(a.id); return `${areaName(a)} ${U.area(x.was, { unit: false })} → ${U.area(x.now)}`; })}. Each m² counts once: look whether they are what you want.`);
    renderNews($('#a-own'), ownBodies, items.ownBodies, () => `This file was saved when elements were not cut by their own other parts (a pier by its footing). So these areas changed: ${names(ownBodies, (a) => { const x = items.ownBodies.get(a.id); return `${areaName(a)} ${U.area(x.was, { unit: false })} → ${U.area(x.now)}`; })}.`);
    renderNews($('#a-changed'), changed, items.changed, () => `Changed with the model: ${names(changed, (a) => { const x = items.changed.get(a.id); return `${areaName(a)} ${U.area(x.was, { unit: false })} → ${U.area(x.now)}`; })}.`);
    renderNews($('#a-look'), toLook, items.toLook, () => `Look at ${names(toLook, areaName)}: ${isOne ? 'its element' : 'their elements'} changed in the newer version, and may have been turned as well, or turned another way. ${isOne ? 'It is' : 'They are'} counted, but may be at the wrong place.`);
  }
  /** One of those notes: el, the Areas (marks) it is about, what OK empties, what it says. */
  function renderNews(el, list, its, text) {
    el.hidden = !list.length;
    if (!list.length) return;
    noteIn(el, text(), { label: 'Select', run: () => {
      clickModes.end(mode);
      if (selection.set(list.flatMap((a) => items.mark(a.id)?.items ?? []).filter((a) => look.of(a) === 'shown'))) selectionChanged();
      renderChanged();
    } });
    const ok = document.createElement('button');
    ok.type = 'button';
    ok.className = 'link';
    ok.textContent = 'OK';
    ok.addEventListener('click', () => { its.clear(); renderChanged(); });
    el.append(' ', ok);
  }
  /** For the note in Files on what a File did: how many Areas it changed, and are to be looked at, once; '' for none. */
  let told = '';
  function news() {
    const now = [...[...items.changed].map(([id, x]) => `${id} ${x.now}`), '', ...items.toLook].join(), n = items.changed.size, k = items.toLook.size;
    if (now === told) return '';
    told = now;
    return n || k ? `${[n ? `${plural(n, 'area')} changed with it` : '', k ? `${plural(k, 'area')} to look at` : ''].filter(Boolean).join(', ')}: see Areas.` : '';
  }

  /** Quantities of the Areas alone, a row for each type, and in it one for each Zone when some are split at them. */
  function showQuantities() {
    const some = (k) => items.all.some((a) => a.m[k] > 0), columns = ['net', 'openings', ...(areas.types.some((t) => t.min) ? ['kept'] : []), ...['covered', 'coveredKept'].filter(some), 'gross'];
    v.quantities.show(['Type', ...(items.all.some((a) => a.split) ? ['Zone'] : [])], columns.map((k) => AREA_NUMBERS[k]));
  }

  /** In a file saved when two Areas could count the same m², or those on the pieces of one slightly curved top did: one with nothing left now gives its numbers to those that have its m², so that they add up to what they did. */
  function countOnce() {
    const twice = items.countedTwice(areas.mayCountTwice).map(({ mark, pieces }) => {
      const a = areas.get(mark.id), whole = areaKey(a), type = areas.type(a.type);
      return pieces.map(({ zone, on, face }) => ({ x: { id: a.id, type: a.type, of: mark.of, face, _c: mark._c, _at: mark._at }, key: zone == null ? whole : pieceKey(a, zone), whole, split: zone != null, zone: zone ?? (on.part ? on.zone ?? '' : null), net: measured(face, type).net, mark, face }));
    });
    if (twice.length) ownParams.give(handedOn(new Map([...itemsNow(), ...twice.map((its) => [its[0].x.id, its])]), items.marks.map((m) => m.id), new Map(twice.map((its) => [its[0].x.id, null]))));
  }

  /** The card's buttons and fields, and those of the details panel; once, when the page is ready. */
  function setup() {
    if (areas.apart.size) v.whenPlaced(countOnce);
    $('#a-close').addEventListener('click', v.card.close);
    $('#a-mark').addEventListener('click', () => { if (!clickModes.end(mode)) clickModes.start(mode); });
    $('#a-cut').addEventListener('click', () => {
      const one = selected();
      cut(one.length === 1 && !one[0].face.curved ? one[0] : null);
    });
    $('#a-draw').addEventListener('click', drawShape);
    $('#a-new').addEventListener('click', () => {
      const r = areas.addType();
      if (done(r)) { const f = $(`#a-types li[data-id="${r.type.id}"] .a-name`); f?.focus(); f?.select(); }
    });
    $('#a-qto').addEventListener('click', showQuantities);
    for (const b of document.querySelectorAll('#a-by button')) {
      b.addEventListener('click', () => {
        if (areas.cutBy(b.dataset.by || null)) v.changed();
        if (!clickModes.is(mode)) clickModes.start(mode); else { note(noteOn()); render(); }
      });
    }
    $('#a-split').addEventListener('change', (ev) => {
      if (areas.splitBy(ev.target.checked)) v.changed();
      ev.target.blur();   // the keys back to the model
      if (!clickModes.is(mode)) clickModes.start(mode);
    });
    const near = $('#a-near');
    near.addEventListener('change', () => {
      const m = U.readLength(near.value);
      done(m == null ? { error: U.whyNot('length', near.value) || 'Type a distance such as 0.01, or 1 cm' } : areas.setNear(m));
      near.value = nearInput();
    });
    near.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') near.value = nearInput();
      if (ev.key === 'Enter' || ev.key === 'Escape') near.blur();
    });
    const list = $('#a-types'), idOf = (el) => el.closest('li[data-id]')?.dataset.id;
    list.addEventListener('change', (ev) => {
      const t = ev.target, id = idOf(t);
      if (t.matches('.a-use')) {
        if (areas.use(id)) v.changed();
        if (!clickModes.is(mode)) clickModes.start(mode); else render();
      } else if (t.matches('.a-name') && !done(areas.editType(id, { name: t.value }))) t.value = areas.type(id).name;
      else if (t.matches('.a-min')) {
        const min = t.value.trim() ? U.readArea(t.value) : null, was = areas.type(id).min;
        if (t.value.trim() && (min == null || min < 0)) note(U.refused('area', t.value, 'Type a size such as 2.5, or leave it empty: then every opening is deducted.'), null, true);
        else {
          const first = !areas.types.some((x) => x.min);
          // the first limit: Quantities with the Areas' Openings in it also gets what is not deducted
          if (done(areas.editType(id, { min })) && first) v.quantities.add(AREA_NUMBERS.kept, AREA_NUMBERS.openings);
        }
        const now = areas.type(id).min;   // as it was read, or as it was
        t.value = now ? U.areaInput(now) : '';
      }
    });
    list.addEventListener('keydown', (ev) => {
      if (!ev.target.matches('.a-name, .a-min')) return;
      if (ev.key === 'Enter') ev.target.blur();
      else if (ev.key === 'Escape') {
        const t = areas.type(idOf(ev.target));
        ev.target.value = ev.target.matches('.a-name') ? t.name : t.min ? U.areaInput(t.min) : '';
        ev.target.blur();
      }
    });
    list.addEventListener('click', (ev) => {
      const swatch = ev.target.closest('.a-col');
      if (swatch) {   // as the legend's: again, and the picker closes
        const type = idOf(swatch);
        if (v.picker.type() === type) v.picker.close(true); else v.picker.open(typeColour(type));
        return;
      }
      const b = ev.target.closest('button[data-aa]'), id = b && idOf(b);
      if (!id) return;
      if (b.dataset.aa === 'remove') done(areas.removeType(id));
      else if (b.dataset.aa === 'show') { areas.show(id, !!areas.type(id).off); v.changed(); v.update(); }
      else {
        clickModes.end(mode);
        if (areas.show(id, true)) v.update({ now: true });
        const shown = items.all.filter((a) => a.type === id && look.of(a) === 'shown');
        if (selection.set(shown)) selectionChanged();
      }
    });
    $('#z-form').addEventListener('change', (ev) => {   // the sketch's form, on an Area's face
      if (ev.target.id !== 'z-sk-split') return;
      if (areas.splitBy(ev.target.checked)) { v.changed(); render(); }
      ev.target.blur();
    });
    // in the details panel: its type, Remove, its element
    v.panel.addEventListener('change', (ev) => {
      const list = selected();
      // of a split one: all of its pieces
      if (ev.target.id === 'a-type' && ev.target.value) {
        setType(list, ev.target.value);
        const now = new Set(selected().map((a) => a.type)), box = $('#a-type');   // those that stayed
        if (box) box.value = now.size === 1 ? [...now][0] : '';
      } else if (ev.target.id === 'a-split-these') setSplit(list, ev.target.checked);
    });
    v.panel.addEventListener('click', (ev) => {
      const act = ev.target.closest('[data-area-act]')?.dataset.areaAct;
      if (act === 'remove') remove(selected());
      else if (act === 'full' || act === 'by') setBy(selected(), act === 'by' ? 'elements' : null);
      else if (act === 'cut' && selection.current?.area) cut(selection.current);
      else if (act === 'host' && selection.current?.area) v.select(selection.current.on.obj);
    });
    render();
  }

  // ---------- in the details panel ----------
  /** An Area's type to pick, for the Areas given (several: one for them all), and Remove. */
  function typeRow(list) {
    const ids = new Set(list.map((a) => a.type));
    return `<div class="ctl-row a-props"><label>Type <select id="a-type" class="field" aria-label="${list.length > 1 ? 'Type of the areas selected' : 'Type of this area'}">` +
      (ids.size > 1 ? '<option value="" selected>(several)</option>' : '') +
      areas.types.map((t) => `<option value="${t.id}"${ids.size === 1 && ids.has(t.id) ? ' selected' : ''}>${esc(t.name)}</option>`).join('') + '</select></label>' +
      (list.length === 1 ? `<button type="button" class="ghost" data-area-act="cut" ${list[0].face.curved ? 'disabled title="A curved face: lines cut flat faces only"'
        : 'title="Draw lines on it: each piece becomes an area of its own"'}>${list[0].shape ? 'Edit the shape' : list[0].lined ? 'Edit the lines' : 'Cut with lines'}</button>` : '') +
      `<button type="button" class="ghost" data-area-act="remove" title="Take ${list.length > 1 ? 'them' : 'it'} off (Delete)">Remove${list.length > 1 ? ` ${list.length} areas` : ''}</button></div>` + byRow(list);
  }

  /** All of the face or the part the elements against it leave, for the Areas given. */
  function byRow(list) {
    const flat = list.filter((a) => a.whole.flat), on = flat.filter((a) => a.by).length;
    const b = (act, label, pressed, title) => `<button type="button" data-area-act="${act}" aria-pressed="${pressed}"${flat.length ? '' : ' disabled'} title="${title}">${label}</button>`;
    return `<div class="ctl-row a-props"><div class="seg" role="group" aria-label="How much of the face">` +
      b('full', 'Full face', flat.length > 0 ? on === 0 : true, flat.length ? 'All of the face, also where other elements stand against it' : 'A curved face is marked in full') +
      b('by', 'Cut by elements', flat.length > 0 && on === flat.length, flat.length ? 'Only the part of the face it was clicked in, up to the elements that stand against it' : 'Flat faces only') + '</div>' + splitBox(list) + '</div>';
  }

  /** Split at zones, for the Areas given; none while there are no Zones and none of them is split. */
  function splitBox(list) {
    const kept = [...new Set(list.map((a) => a.id))].map((id) => areas.get(id)), can = kept.filter((a) => a.part == null);
    if (!zones.list.length && !kept.some((a) => a.split)) return '';
    return `<label title="${can.length ? 'Divided where a zone does: a piece for each zone, with its own m² and values. They follow the zones when those change' : 'Marked on a part: what of the face is in its zone'}">` +
      `<input type="checkbox" id="a-split-these"${can.length && can.every((a) => a.split) ? ' checked' : ''}${can.length ? '' : ' disabled'}> Split at zones</label>`;
  }

  /** An Area's own numbers there: [label, the parameter, in the reader's units, as Filter has it]. */
  const numberRows = (item) => Object.entries(AREA_NUMBERS).filter(([, name]) => item.d.params[name] != null)
    .map(([k, name]) => [k === 'coveredKept' ? 'Covered, not deducted' : name, name, k === 'perimeter' ? U.len(item.d.paramNumbers[name]) : U.area(item.m[k]), item.d.params[name]]);

  return { areas, items, mode, opened, setup, render, undo, drawAgain, planeNow, selected, remove, keysOf, news, typeRow, numberRows };
}
