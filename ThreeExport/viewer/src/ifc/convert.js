// IFC -> .glb in the viewer's own format, with web-ifc. Runs in a worker in the page (worker.js)
// and in Node for the tests: it only needs an IfcAPI that is ready, web-ifc's constants, and a
// way to read the file in pieces (a 600 MB IFC is never held as one more copy).
//
// Every product with geometry becomes an element like a Revit one:
//   category   its IFC class (IfcBeam ...), as each file keeps its own names
//   type       its type object's name; type parameters once per type (root "types", typeRef)
//   level      the spatial structure it is in (storey, bridge part ...)
//   params     "Pset_WallCommon.IsExternal" -> text, every property and quantity set;
//              paramNumbers the same keys -> numbers in SI (metres, m², m³, kg)
//   volume_m3  the IFC's own volume quantity, else computed from the closed mesh
//              (volumeSource "IFC" or "computed")
// The root extras say where the model is: revitOffsetMetres (as the Revit exporter writes it:
// glTF -> the file's Z-up world coordinates) and sharedCoordinates (world -> survey) when the
// file knows its survey coordinates (IfcMapConversion, or a Revit export on shared coordinates).
import { unitFactors, unitFactor, withUnit, readValue, numberOf, QUANTITIES } from './units.js';
import { writeGlb } from './glbwrite.js';
import { solidVolume, OPEN_SHARE } from './solid.js';
import { alignmentAxis } from './alignment.js';

const clamp01 = (x) => Math.min(1, Math.max(0, Number(x) || 0));
const hex = (rgb) => rgb.map((c) => c.toString(16).padStart(2, '0')).join('');

/** The volume quantities that are an element's own, the best first; any other (OpeningVolume …) is a property like the rest. */
const OWN_VOLUMES = ['netvolume', 'grossvolume', 'volume'];
/**
 * A circle is drawn with this many straight pieces, its corners on it: the m³ of a round column and the m² of its ends are
 * 0.18 % less than the circle's (with web-ifc's own 11 they were 5 % less), those of its side 0.05 %. An arc gets as many, however
 * short. Not 58 or 64: web-ifc then takes ten times as long to cut round openings across a round column (0.13 s for each column).
 */
const PIECES = 60;
/**
 * But the time web-ifc takes to cut a slab with dozens of round openings grows far faster than their pieces do: an element with
 * more openings than MANY, round ones among them, is cut in a pass of its own, its openings joined into one first (JOIN: from
 * how many solids on) and its circles in COARSE pieces, unless it is round itself. A hole is 0.6 % smaller there, which is
 * nothing in the m³ of the slab. An element with straight openings only takes no longer than before, and stays out of it:
 * joined, web-ifc leaves cracks in some walls that it cuts well one opening at a time, and the m² of their faces change.
 */
const MANY = 12, COARSE = 32, JOIN = 2;
/** A quarter round of a steel section (a fillet, the edge of a flange), and of a rounded rectangle, which is as coarse as a round column. */
const FILLET = 6, CORNER = PIECES / 4;
/** A smaller volume (m³) is none: rounding. */
const NO_VOLUME = 1e-9;

/** Determinant of the 3×3 part of a column-major 4×4 matrix: how it scales volumes (negative: it mirrors). */
export const det3 = (m) => m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);

/**
 * Converts an IFC file. read(offset, size) -> Uint8Array; onProgress(text).
 * Returns { glb: Uint8Array, stats }.
 */
export function convertIfc(api, W, { read, name = 'IFC model', onProgress = () => {} }) {
  onProgress('Reading the file…');
  const open = (settings) => {
    const id = api.OpenModelFromCallback(read, { COORDINATE_TO_ORIGIN: true, ...settings });
    if (id < 0) throw new Error('web-ifc could not open this file');
    exactSections(api, W, id);
    wholeTurns(api, W, id);
    mirroredProfiles(api, W, id);
    reps = oneShape(api, W, id);
    return id;
  };
  let reps, id = open({ CIRCLE_SEGMENTS: PIECES + 1 });
  try {
    const { apart, links, cut, openings } = manyOpenings(api, W, id), shapes = { elements: new Map(), geometries: [], coord: null, cut, openings, made: new Set() };
    onProgress('Reading the geometry…');
    for (const rid of links) api.DeleteLine(id, rid);   // so this pass does not cut them (in memory only: the file stays as it is)
    readShapes(api, id, shapes, onProgress, apart);
    if (apart.size) {
      api.CloseModel(id);   // never two at once: each holds the file
      id = null;
      id = open({ CIRCLE_SEGMENTS: COARSE + 1, BOOLEAN_UNION_THRESHOLD: JOIN });
      onProgress('Cutting what has very many openings…');
      readShapes(api, id, shapes, onProgress, apart, true);
    }
    const out = convertOpen(api, W, id, name, { ...shapes, reps }, onProgress);
    out.stats.cutApart = apart.size;
    return out;
  } finally {
    if (id !== null) api.CloseModel(id);
  }
}

const ref = (r) => (r && typeof r === 'object' && r.type === 5 && typeof r.value === 'number' ? r.value : null);
const refs = (list) => (Array.isArray(list) ? list.map(ref).filter((x) => x != null) : ref(list) != null ? [ref(list)] : []);
/** A line of the file by its number, null when it can't be read; and the numbers of all lines of a type. */
const reader = (api, id) => ({
  line: (eid) => {
    if (eid == null) return null;
    try { return api.GetLine(id, eid); } catch { return null; }
  },
  idsOf: (type) => {
    if (type == null) return [];
    let v;
    try { v = api.GetLineIDsWithType(id, type); } catch { return []; }
    const out = new Array(v.size());
    for (let i = 0; i < out.length; i++) out[i] = v.get(i);
    return out;
  },
});

/**
 * The corners of a section, anticlockwise about its middle: [x, y, the radius there]. m: its sizes by the names the IFC has for them, 0 for one not given
 * (slope(name): of an angle, how much it rises a metre). As the standard's figures and the steel tables have them, a sloped flange has its thickness
 * halfway between its edge and the web's middle, that of a U at half its width, a sloped leg of an L or web of a T at half its length.
 */
const SECTIONS = {
  IFCISHAPEPROFILEDEF: (m) => iSection(m.OverallDepth, m.WebThickness, [m.OverallWidth, m.FlangeThickness, m.FilletRadius, m.FlangeEdgeRadius, m.slope('FlangeSlope')]),
  // (IFC2X3 has the bottom flange as an I's)
  IFCASYMMETRICISHAPEPROFILEDEF: (m) => iSection(m.OverallDepth, m.WebThickness,
    [m.BottomFlangeWidth || m.OverallWidth, m.BottomFlangeThickness || m.FlangeThickness, m.BottomFlangeFilletRadius || m.FilletRadius, m.BottomFlangeEdgeRadius, m.slope('BottomFlangeSlope')],
    [m.TopFlangeWidth, m.TopFlangeThickness || m.BottomFlangeThickness || m.FlangeThickness, m.TopFlangeFilletRadius, m.TopFlangeEdgeRadius, m.slope('TopFlangeSlope')]),
  IFCUSHAPEPROFILEDEF: (m) => {
    const x = m.FlangeWidth / 2, y = m.Depth / 2, k = m.slope('FlangeSlope'), web = m.WebThickness - x, edge = y - m.FlangeThickness + k * x, root = y - m.FlangeThickness + k * web;
    return [[-x, -y], [x, -y], [x, -edge, m.EdgeRadius], [web, -root, m.FilletRadius], [web, root, m.FilletRadius], [x, edge, m.EdgeRadius], [x, y], [-x, y]];
  },
  IFCLSHAPEPROFILEDEF: (m) => {
    const x = (m.Width || m.Depth) / 2, y = m.Depth / 2, t = m.Thickness, k = m.slope('LegSlope');
    const [xi, yi] = meeting([0, t - y], [1, -k], [t - x, 0], [-k, 1]);   // where the inner faces meet
    return [[-x, -y], [x, -y], [x, t - y - k * x, m.EdgeRadius], [xi, yi, m.FilletRadius], [t - x - k * y, y, m.EdgeRadius], [-x, y]];
  },
  IFCTSHAPEPROFILEDEF: (m) => {
    const x = m.FlangeWidth / 2, y = m.Depth / 2, s = m.WebThickness / 2, t = m.FlangeThickness, k = m.slope('FlangeSlope'), w = m.slope('WebSlope');
    const [xi, yi] = meeting([x / 2, y - t], [1, k], [s, 0], [w, 1]), foot = s - w * y, edge = y - t + (k * x) / 2;
    return [[foot, -y, m.WebEdgeRadius], [xi, yi, m.FilletRadius], [x, edge, m.FlangeEdgeRadius], [x, y], [-x, y], [-x, edge, m.FlangeEdgeRadius], [-xi, yi, m.FilletRadius], [-foot, -y, m.WebEdgeRadius]];
  },
  IFCCSHAPEPROFILEDEF: (m) => {
    const x = m.Width / 2, y = m.Depth / 2, t = m.WallThickness, lip = y - m.Girth, r = m.InternalFilletRadius, R = r && r + t;
    return [[-x, -y, R], [x, -y, R], [x, -lip], [x - t, -lip], [x - t, t - y, r], [t - x, t - y, r], [t - x, y - t, r], [x - t, y - t, r], [x - t, lip], [x, lip], [x, y, R], [-x, y, R]];
  },
  IFCZSHAPEPROFILEDEF: (m) => {
    const s = m.WebThickness / 2, x = m.FlangeWidth - s, y = m.Depth / 2, f = y - m.FlangeThickness;
    return [[-s, -y], [x, -y], [x, -f, m.EdgeRadius], [s, -f, m.FilletRadius], [s, y], [-x, y], [-x, f, m.EdgeRadius], [-s, f, m.FilletRadius]];
  },
  IFCROUNDEDRECTANGLEPROFILEDEF: (m) => { const x = m.XDim / 2, y = m.YDim / 2, r = m.RoundingRadius; return [[-x, -y, r], [x, -y, r], [x, y, r], [-x, y, r]]; },
};
/** Of an I: its height, its web, and its bottom and top flange, each [width, thickness, fillet, radius of its edges, slope]. */
function iSection(depth, web, bottom, top = bottom) {
  const s = web / 2, y = depth / 2, half = ([b, t, r, e, k], side) => [[b / 2, side * y], [b / 2, side * (y - t + (k * b) / 4), e], [s, side * (y - t - k * (b / 4 - s)), r]];
  const right = [...half(bottom, -1), ...half(top, 1).reverse()];
  return [...right, ...right.map(([x, v, r]) => [-x, v, r]).reverse()];
}
/** Where the line through p along d meets the one through q along e. */
function meeting(p, d, q, e) {
  const t = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / (d[0] * e[1] - d[1] * e[0]);
  return [p[0] + t * d[0], p[1] + t * d[1]];
}

/**
 * A section's outline from its corners, a round one in so many pieces a quarter round: its ends where the sides begin to turn, the points between a hair off the
 * circle, so that the area is that of the arc. null for corners that make no section: a radius that does not fit, a flange with nothing left at its edge.
 */
function outlineOf(corners, pieces) {
  const n = corners.length, at = corners.map((b, i) => {
    const a = corners[(i + n - 1) % n], c = corners[(i + 1) % n], u = unit([b[0] - a[0], b[1] - a[1]]), v = unit([c[0] - b[0], c[1] - b[1]]);
    const turn = u && v ? Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]) : NaN;
    return { b, u, v, turn, r: b[2] || 0, off: (b[2] || 0) * Math.tan(Math.abs(turn) / 2), side: Math.hypot(c[0] - b[0], c[1] - b[1]) };
  });
  // (each side as long as the two roundings at its ends need, and all of it once round, no more)
  if (!at.every((x, i) => Number.isFinite(x.off) && x.r >= 0 && x.off + at[(i + 1) % n].off <= x.side * (1 + 1e-6)) || Math.abs(at.reduce((t, x) => t + x.turn, 0) - 2 * Math.PI) > 1e-6) return null;
  const out = [], size = Math.max(...at.map((x) => x.side)), add = (q) => { const p = out.at(-1); if (!p || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6 * size) out.push(q); };
  for (const { b, u, v, turn, r, off } of at) {
    if (!(r > 0) || !(Math.abs(turn) > 1e-6)) { add([b[0], b[1]]); continue; }
    const way = Math.sign(turn), k = Math.max(2, Math.ceil((pieces * Math.abs(turn)) / (Math.PI / 2) - 1e-9)), d = Math.abs(turn) / k, from = [b[0] - off * u[0], b[1] - off * u[1]], c = [from[0] - way * r * u[1], from[1] + way * r * u[0]];
    // k triangles about the middle, the first and the last with a side r: together r² turn / 2
    const need = (r * r * Math.abs(turn)) / Math.sin(d), R = k === 2 ? need / (2 * r) : (Math.sqrt(r * r + (k - 2) * need) - r) / (k - 2);
    add(from);
    for (let i = 1; i < k; i++) { const s = Math.sin(i * d) * R, t = Math.cos(i * d) * R; add([c[0] + way * t * u[1] + s * u[0], c[1] - way * t * u[0] + s * u[1]]); }
    add([b[0] + off * v[0], b[1] + off * v[1]]);
  }
  if (Math.hypot(out[0][0] - out.at(-1)[0], out[0][1] - out.at(-1)[1]) <= 1e-6 * size) out.pop();
  return out;
}

/**
 * Steel sections and rounded rectangles as they are: web-ifc draws a fillet as a straight chamfer, which holds twice the steel, no slope, no round corner, and a Z
 * too narrow. Each is replaced by its own outline (in memory only: the file stays as it is), so its openings, its cuts, its m³ and m² and what is drawn all have it.
 * One with nothing round or sloped web-ifc has right, but a Z and an I with two flanges, which it does not know; those stay as they are.
 */
function exactSections(api, W, id) {
  const { line, idsOf } = reader(api, id), angleUnit = angleUnitOf(W, { line, idsOf }), outlines = new Map();   // a section's number -> its outline, in its own axes
  for (const [type, corners] of Object.entries(SECTIONS)) for (const pid of idsOf(W[type])) {
    const p = line(pid), size = (k) => { const v = numberOf(p[k]); return Number.isFinite(v) ? v : 0; };
    if (!p || (p.ProfileType?.value ?? p.ProfileType) !== 'AREA') continue;
    const m = new Proxy({}, { get: (_, k) => (k === 'slope' ? (name) => Math.tan(size(name) * (size(name) ? angleUnit() : 1)) : size(k)) }), its = corners(m);
    const isFlat = !its.some((c) => c[2] > 0) && !Object.keys(p).some((k) => /Slope$/.test(k) && size(k));
    if (isFlat && !/^IFC(Z|ASYMMETRICI)SHAPE/.test(type)) continue;
    const points = outlineOf(its, type === 'IFCROUNDEDRECTANGLEPROFILEDEF' ? CORNER : FILLET);
    if (points) outlines.set(pid, points);
  }
  // a shape from one section to another is laid from point to point: of those whose outlines have not as many points, all stay as they are
  const parentOf = (pid) => { for (let k = 0; k < 9; k++) { const p = outlines.has(pid) ? null : line(pid); if (ref(p?.ParentProfile) == null) return pid; pid = ref(p.ParentProfile); } return pid; };
  const together = [
    ...[W.IFCEXTRUDEDAREASOLIDTAPERED, W.IFCREVOLVEDAREASOLIDTAPERED].flatMap(idsOf).map(line).map((s) => [ref(s?.SweptArea), ref(s?.EndSweptArea)]),
    ...[W.IFCSECTIONEDSPINE, W.IFCSECTIONEDSOLIDHORIZONTAL, W.IFCSECTIONEDSURFACE].flatMap(idsOf).map(line).map((s) => refs(s?.CrossSections)),
  ].map((list) => list.map(parentOf));
  for (let before = -1; before !== outlines.size;) {
    before = outlines.size;
    for (const list of together) if (list.some((pid) => outlines.get(pid)?.length !== outlines.get(list[0])?.length)) for (const pid of list) outlines.delete(pid);
  }
  let last = api.GetMaxExpressID(id);
  const written = new Map();   // an outline -> its number: a file often has the same section again for every bar
  const write = (type, args) => { api.WriteRawLineData(id, { ID: ++last, type, arguments: args }); return { type: 5, value: last }; };
  for (const [pid, points] of outlines) {
    // its place: Position (IfcAxis2Placement2D)
    const place = line(ref(line(pid).Position)), o = (line(ref(place?.Location))?.Coordinates ?? []).map(numberOf), x = unit((line(ref(place?.RefDirection))?.DirectionRatios ?? []).map(numberOf).slice(0, 2)) ?? [1, 0];
    const placed = points.map(([a, b]) => [(o[0] || 0) + a * x[0] - b * x[1], (o[1] || 0) + a * x[1] + b * x[0]]), key = placed.join();
    if (!written.has(key)) {
      const made = placed.map((q) => write(W.IFCCARTESIANPOINT, [q.map((v) => ({ type: 4, internalValue: v }))]));
      written.set(key, write(W.IFCPOLYLINE, [[...made, made[0]]]));
    }
    const outline = written.get(key);
    // (a line keeps its type for good; one taken out first may come back under its number as another, and all that refer to it have that)
    const [area, name] = api.GetRawLineData(id, pid).arguments;
    api.DeleteLine(id, pid);
    api.WriteRawLineData(id, { ID: pid, type: W.IFCARBITRARYCLOSEDPROFILEDEF, arguments: [area, name, outline] });
  }
}

/** The file's unit of angles in radians, read when it is first asked for. */
function angleUnitOf(W, { line, idsOf }) {
  let angle = null;
  return () => (angle ??= unitFactors(refs(line(ref(line(idsOf(W.IFCPROJECT)[0])?.UnitsInContext))?.Units).map(line), line).PLANEANGLEUNIT ?? 1);
}

/**
 * Arcs all the way round, as an outline of one arc from 0 to 2π: web-ifc takes 2π off an end past it, and 2π as a file has it (6.28318530717959, or 360 degrees)
 * is a hair past it, so nothing was left of the arc, nor of the element. From an angle to that same one web-ifc draws the whole circle: they are made so (in memory only).
 */
function wholeTurns(api, W, id) {
  const { line, idsOf } = reader(api, id), angleUnit = angleUnitOf(W, { line, idsOf }), full = 2 * Math.PI, hair = 1e-9;
  const angleIn = (trims) => trims?.find?.((t) => t?.typecode === W.IFCPARAMETERVALUE);
  for (const cid of idsOf(W.IFCTRIMMEDCURVE)) {
    const raw = api.GetRawLineData(id, cid), [basis, from, to, sense] = raw?.arguments ?? [], a = angleIn(from), b = angleIn(to);
    if (!a || !b) continue;
    const [start, end] = [a, b].map((t) => Number(t.value));
    const past = Math.max(Math.abs(start), Math.abs(end)), back = sense?.value === false || sense?.value === 'F', round = back ? start - end : end - start;
    if (!(round >= 6) || ![W.IFCCIRCLE, W.IFCELLIPSE].includes(api.GetLineType(id, basis?.value))) continue;   // (6: as good as nothing is asked twice)
    if (round * angleUnit() < full - hair || past * angleUnit() < full - hair) continue;
    b.value = a.value;
    for (const k of [1, 2]) raw.arguments[k] = raw.arguments[k].map((t) => (t.typecode ? { type: 2, label: 'IFCPARAMETERVALUE', valueType: 4, internalValue: Number(t.value) } : t));   // (as web-ifc takes a value with its type; read it is text, which its build for a page does not take back)
    api.WriteRawLineData(id, raw);
  }
}

/**
 * A mirrored section (IfcMirroredProfileDef), of which web-ifc makes nothing: written as what the IFC says it stands for, its parent
 * turned over about the y axis (IfcDerivedProfileDef). In memory only.
 */
function mirroredProfiles(api, W, id) {
  let last = api.GetMaxExpressID(id), over = null;
  const write = (type, args) => { api.WriteRawLineData(id, { ID: ++last, type, arguments: args }); return { type: 5, value: last }; };
  const real = (v) => ({ type: 4, internalValue: v });
  for (const pid of reader(api, id).idsOf(W.IFCMIRROREDPROFILEDEF)) {
    const [area, name, parent, , label] = api.GetRawLineData(id, pid).arguments;
    over ??= write(W.IFCCARTESIANTRANSFORMATIONOPERATOR2D, [
      write(W.IFCDIRECTION, [[real(-1), real(0)]]), write(W.IFCDIRECTION, [[real(0), real(1)]]), write(W.IFCCARTESIANPOINT, [[real(0), real(0)]]), real(1)]);
    api.DeleteLine(id, pid);   // (a line keeps its type: exactSections)
    api.WriteRawLineData(id, { ID: pid, type: W.IFCDERIVEDPROFILEDEF, arguments: [area, name, parent, over, label] });
  }
}

/** A simpler body that stands in for the element's own, for programs that can't make that one. */
const SPARE = /^Body[- ]?FallBack$/i;
/**
 * An element, or an opening, may have more than one representation with a shape: beside its body the room to keep free around it (Clearance), what the other
 * names in BESIDE stand for, or a simpler spare body (Body-FallBack). web-ifc makes them all, and all would be counted: beside a body they are taken out of
 * its shape (in memory only: the file stays as it is). The spare body is the one that stays when there is no other, or when no solid can be made of the
 * other, and one of the spare. A shape that has neither a body nor a spare one stays as it is.
 * Returns what each representation (IfcShapeRepresentation) is: { items, lines: it has only lines, or is not the shape itself }.
 */
function oneShape(api, W, id) {
  const { idsOf } = reader(api, id), reps = new Map(), more = new Map(), textOf = (v) => String(v?.value ?? '');   // more: those that would be counted beside a body -> whether it is a spare one
  for (const rid of idsOf(W.IFCSHAPEREPRESENTATION)) {
    const [, name, type, items] = api.GetRawLineData(id, rid).arguments, beside = BESIDE.test(textOf(name)), lines = LINES.test(textOf(type)), spare = SPARE.test(textOf(name));
    reps.set(rid, { items: refs(items), lines: beside || lines });
    if (spare || (beside && !lines)) more.set(rid, spare);
  }
  if (!more.size) return reps;
  let placed = false;
  /** Of representations: 2 when there is a solid in them, 1 when there is some shape, else 0. */
  const madeOf = (list) => {
    if (!placed) { placeFirst(api, id); placed = true; }
    let best = 0;
    for (const rid of list) for (const x of reps.get(rid)?.items ?? []) for (const { hole, flat } of alone(api, id, x).values()) best = Math.max(best, hole <= OPEN_SHARE && !flat ? 2 : 1);
    return best;
  };
  for (const pid of idsOf(W.IFCPRODUCTDEFINITIONSHAPE)) {
    const raw = api.GetRawLineData(id, pid), [name, description, list] = raw.arguments, all = refs(list), spares = all.filter((r) => more.get(r));
    if (!all.some((r) => more.has(r))) continue;
    const bodies = all.filter((r) => !more.has(r) && reps.get(r)?.items.length && !reps.get(r).lines);
    if (!bodies.length && !spares.length) continue;
    const spare = spares.length > 0 && (!bodies.length || madeOf(bodies) < madeOf(spares)), stays = (r) => (more.has(r) ? spare && more.get(r) : !(spare && bodies.includes(r)));
    api.WriteRawLineData(id, { ...raw, arguments: [name, description, list.filter((r) => stays(ref(r)))] });
  }
  return reps;
}
/** web-ifc moves the model near the origin by the first shape it is asked for: an element of the file, before any item is made by itself (which stands nowhere). */
function placeFirst(api, id) {
  const { idsOf } = reader(api, id);
  let there = false;
  for (const { typeID, typeName } of api.GetAllTypesOfModel(id)) if (isDrawn(api, typeID, typeName)) for (const eid of idsOf(typeID)) {
    api.StreamMeshes(id, [eid], (mesh) => { there ||= mesh.geometries.size() > 0; });
    if (there) return;
  }
}

/** Round shapes; the attributes that lead from an element to one that goes all the way round, and those that lead to an arc as well. */
const ROUND = /^Ifc(Circle|CircleProfileDef|CircleHollowProfileDef|Ellipse|EllipseProfileDef|SweptDiskSolid|SweptDiskSolidPolygonal|RevolvedAreaSolid|RightCircularCylinder|RightCircularCone|Sphere)$/;
const INTO = ['Representation', 'Representations', 'Items', 'MappingSource', 'MappedRepresentation', 'SweptArea', 'ParentProfile', 'OuterCurve', 'FirstOperand', 'TreeRootExpression'];
const INTO_ARCS = [...INTO, 'Segments', 'ParentCurve', 'BasisCurve'];

/**
 * What is cut in the pass of its own. apart: the elements with very many openings, round ones among them, that are not round
 * themselves, with what they are made of (web-ifc cuts the layers of a wall by the wall's openings). links: the lines that say
 * those openings are theirs (IfcRelVoidsElement): without them the first pass leaves them uncut, which takes no time. cut: every element
 * with openings, with what it is made of; openings: each of these -> its openings.
 */
function manyOpenings(api, W, id) {
  const { line, idsOf } = reader(api, id), openingsOf = new Map(), parts = new Map(), apart = new Set(), links = [], cut = new Set(), openings = new Map();
  for (const rid of idsOf(W.IFCRELVOIDSELEMENT)) {
    const rel = line(rid), eid = ref(rel?.RelatingBuildingElement);
    if (eid != null) openingsOf.set(eid, [...(openingsOf.get(eid) ?? []), [rid, ref(rel.RelatedOpeningElement)]]);
  }
  if (!openingsOf.size) return { apart, links, cut, openings };
  for (const rid of idsOf(W.IFCRELAGGREGATES)) {
    const rel = line(rid), whole = ref(rel?.RelatingObject);
    if (whole != null) parts.set(whole, [...(parts.get(whole) ?? []), ...refs(rel.RelatedObjects)]);
  }
  const withParts = (eid) => { const all = new Set([eid]); for (const x of all) for (const y of parts.get(x) ?? []) all.add(y); return all; };
  for (const [eid, list] of openingsOf) for (const x of withParts(eid)) { cut.add(x); openings.set(x, [...(openings.get(x) ?? []), ...list.map(([, opening]) => opening)]); }
  const round = (eid, into, depth = 0) => {
    const l = depth < 20 ? line(eid) : null;
    if (!l) return false;
    const segments = Array.isArray(l.Segments) ? l.Segments : [];
    if (segments.length === 1) into = INTO_ARCS;   // an outline of one arc goes all the way round
    // (an IfcIndexedPolyCurve's Segments are lists of points, an arc's of three)
    return ROUND.test(api.GetNameFromTypeCode(l.type)) || (into === INTO_ARCS && segments.some((x) => x?.value?.length === 3))
      || into.some((k) => refs(l[k]).some((x) => round(x, into, depth + 1)));
  };
  for (const [eid, list] of openingsOf) {
    if (list.length <= MANY) continue;
    const all = withParts(eid);
    if (!list.some(([, opening]) => round(opening, INTO_ARCS)) || [...all].some((x) => round(x, INTO))) continue;
    for (const x of all) apart.add(x);
    links.push(...list.map(([rid]) => rid));
  }
  return { apart, links, cut, openings };
}

/**
 * The shapes of the elements into `shapes`: elements (expressID -> { id, parts }), geometries (one part per placed geometry; one
 * used again is kept once), made, the numbers of the bodies it made triangles of, and coord, how web-ifc moved the model near the origin. Those in `apart` get only their place in the
 * order; again: now these, alone. web-ifc moves the model by the first shape it reads, so they are moved to match the others.
 * web-ifc gives a shape that several elements share one number, though each has it cut by openings of its own (shapes.cut): of those one is
 * kept again only when it is the very same.
 */
function readShapes(api, id, shapes, onProgress, apart, again = false) {
  const { elements, geometries, cut, made } = shapes, geoIndex = new Map(), cutIndex = new Map(), read = [];
  let count = 0;
  /** A number for a shape by all that is in it: nearly always another for another shape (same says whether it is). */
  const hashOf = ({ buffer }, indices) => { let h = indices.length; for (const list of [new Uint32Array(buffer), indices]) for (let i = 0; i < list.length; i++) h = Math.imul(h ^ list[i], 16777619) + (h >>> 15) | 0; return h; };
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const take = (mesh) => {
    const pgs = mesh.geometries;
    let e = elements.get(mesh.expressID);
    if (!e) { e = { id: mesh.expressID, parts: [] }; elements.set(mesh.expressID, e); }
    if (!again && apart.has(mesh.expressID)) return;
    for (let i = 0; i < pgs.size(); i++) {
      const pg = pgs.get(i);
      const isCut = cut.has(mesh.expressID);
      let gi = isCut ? undefined : geoIndex.get(pg.geometryExpressID);
      if (gi === undefined) {
        const g = api.GetGeometry(id, pg.geometryExpressID);
        const v = api.GetVertexArray(g.GetVertexData(), g.GetVertexDataSize());
        const ix = api.GetIndexArray(g.GetIndexData(), g.GetIndexDataSize());
        const n = v.length / 6;
        const positions = new Float32Array(n * 3), normals = new Float32Array(n * 3);
        for (let k = 0; k < n; k++) {
          positions[3 * k] = v[6 * k]; positions[3 * k + 1] = v[6 * k + 1]; positions[3 * k + 2] = v[6 * k + 2];
          normals[3 * k] = v[6 * k + 3]; normals[3 * k + 1] = v[6 * k + 4]; normals[3 * k + 2] = v[6 * k + 5];
        }
        const indices = Uint32Array.from(ix);   // out of web-ifc's memory
        if (typeof g.delete === 'function') g.delete();
        const key = isCut ? `${pg.geometryExpressID} ${hashOf(positions, indices)}` : null, others = cutIndex.get(key) ?? [];
        gi = others.find((k) => same(geometries[k].indices, indices) && same(geometries[k].positions, positions));
        gi ??= geometries.push({ positions, normals, indices }) - 1;
        if (indices.length) made.add(pg.geometryExpressID);
        if (!isCut) geoIndex.set(pg.geometryExpressID, gi); else if (!others.includes(gi)) cutIndex.set(key, [...others, gi]);
      }
      const c = pg.color, part = {
        geometry: gi, rgb: [c.x, c.y, c.z].map((x) => Math.round(clamp01(x) * 255)), alpha: clamp01(c.w),
        matrix: Array.from(pg.flatTransformation),
      };
      e.parts.push(part);
      read.push(part);
    }
    if (++count % 2000 === 0) onProgress(`Reading the geometry: ${count} elements…`);
  };
  if (again) api.StreamMeshes(id, [...apart], take); else api.StreamAllMeshes(id, take);
  const coord = Array.from(api.GetCoordinationMatrix(id));
  if (shapes.coord) for (const { matrix } of read) for (const k of [12, 13, 14]) matrix[k] += shapes.coord[k] - coord[k];
  shapes.coord ??= coord;
}

function convertOpen(api, W, id, name, { elements, geometries, coord, made, openings, reps }, onProgress) {
  const { line, idsOf } = reader(api, id);
  const text = (v) => {
    const x = v && typeof v === 'object' ? v.value : v;
    return x == null || x === '' ? null : String(x);
  };
  const classOf = (l) => (l ? api.GetNameFromTypeCode(l.type) : null);
  const header = (h) => {
    try { return api.GetHeaderLine(id, h)?.arguments ?? []; } catch { return []; }
  };

  // ---- the file: schema, who made it, units ----
  const schema = api.GetModelSchema(id);
  const descriptions = (header(W.FILE_DESCRIPTION)[0] ?? []).map(text).filter(Boolean);
  const fileName = header(W.FILE_NAME);
  const application = text(fileName[5]) ?? text(fileName[4]);
  const project = line(idsOf(W.IFCPROJECT)[0]);
  const assignment = line(ref(project?.UnitsInContext));
  const factors = unitFactors(refs(assignment?.Units).map(line), line);

  // ---- geometry ----
  const solids = [];
  let placed = 0;
  for (const [eid, e] of elements) if (e.parts.some((p) => geometries[p.geometry].indices.length)) placed += e.parts.length; else elements.delete(eid);
  const withoutShape = lostOf(api, W, id, elements, { line, idsOf, text });
  /** The volume (m³) of an element's solids (solid.js): each part's as placed, mirrored or not; 0 when it has none, as a terrain or another open surface. */
  const volumeOf = (parts) => {
    let v = 0;
    for (const { geometry: gi, matrix } of parts) {
      const det = Math.abs(det3(matrix));
      const s = (solids[gi] ??= solidVolume(geometries[gi].positions, geometries[gi].indices, Math.cbrt(det) || 1));
      if (s.hole <= OPEN_SHARE) v += s.volume * det;
    }
    return v;
  };

  // ---- property and quantity sets, read once each ----
  onProgress('Reading the properties…');
  const setCache = new Map();
  /** The file's units, or for a value with a unit of its own (an IfcUnit's reference) that one. */
  const unitsOf = (own) => { const unit = line(ref(own)); return unit ? withUnit(factors, unit, line) : factors; };
  function readSet(pid) {
    if (setCache.has(pid)) return setCache.get(pid);
    const ps = line(pid);
    const setName = text(ps?.Name) ?? classOf(ps) ?? 'Properties';
    const values = [];
    const addProp = (p, prefix) => {
      const cls = classOf(p);
      const propName = `${prefix}${text(p?.Name) ?? '?'}`;
      if (cls === 'IfcPropertySingleValue') {
        const r = readValue(p.NominalValue, unitsOf(p.Unit));
        values.push([propName, r.text, r.number]);
      } else if (cls === 'IfcPropertyEnumeratedValue') {
        values.push([propName, readValue(p.EnumerationValues ?? [], unitsOf(line(ref(p.EnumerationReference))?.Unit)).text]);
      } else if (cls === 'IfcPropertyListValue') {
        values.push([propName, readValue(p.ListValues ?? [], unitsOf(p.Unit)).text]);
      } else if (cls === 'IfcPropertyBoundedValue') {
        const units = unitsOf(p.Unit), lo = readValue(p.LowerBoundValue, units), hi = readValue(p.UpperBoundValue, units);
        values.push([propName, [lo.text, hi.text].filter(Boolean).join(' – ')]);
      } else if (cls === 'IfcComplexProperty') {
        for (const sub of refs(p.HasProperties)) addProp(line(sub), `${propName}.`);
      }
    };
    let quantities = false;
    if (classOf(ps) === 'IfcElementQuantity') {
      quantities = true;
      for (const qid of refs(ps.Quantities)) {
        const q = line(qid);
        const cls = classOf(q);
        const spec = QUANTITIES[cls];
        if (!spec) continue;
        const r = readValue(q[spec[0]], unitsOf(q.Unit), spec[1]);
        values.push([text(q.Name) ?? '?', r.text, r.number, cls]);
      }
    } else {
      for (const pid2 of refs(ps?.HasProperties)) addProp(line(pid2), '');
    }
    const set = { name: setName, values, quantities };
    setCache.set(pid, set);
    return set;
  }
  const addSet = (target, set) => {
    for (const [k, t, n] of set.values) {
      const key = `${set.name}.${k}`;
      if (t !== '' && t != null) target.params[key] = t;
      if (Number.isFinite(n)) target.numbers[key] = n;
    }
  };

  const setsOf = new Map();               // element (or alignment referent) -> property set ids
  const referents = new Set(idsOf(W.IFCREFERENT));
  for (const rid of idsOf(W.IFCRELDEFINESBYPROPERTIES)) {
    const rel = line(rid);
    const defs = refs(rel?.RelatingPropertyDefinition);
    for (const oid of refs(rel?.RelatedObjects)) {
      if (!elements.has(oid) && !referents.has(oid)) continue;
      const list = setsOf.get(oid) ?? [];
      list.push(...defs);
      setsOf.set(oid, list);
    }
  }

  // ---- types: their properties once per type ----
  const typeOf = new Map(), types = {};
  for (const rid of idsOf(W.IFCRELDEFINESBYTYPE)) {
    const rel = line(rid);
    const tid = ref(rel?.RelatingType);
    if (tid == null) continue;
    for (const oid of refs(rel.RelatedObjects)) if (elements.has(oid)) typeOf.set(oid, tid);
    if (types[tid]) continue;
    const t = line(tid);
    const entry = { name: text(t?.Name), class: classOf(t), params: {}, numbers: {} };
    for (const pid of refs(t?.HasPropertySets)) addSet({ params: entry.params, numbers: entry.numbers }, readSet(pid));
    types[tid] = entry;
  }

  // ---- materials ----
  const materialCache = new Map();
  function materialNames(mid, depth = 0) {
    if (mid == null || depth > 6) return [];
    if (materialCache.has(mid)) return materialCache.get(mid);
    const m = line(mid);
    const cls = classOf(m);
    let out = [];
    const sub = (list) => list.flatMap((x) => materialNames(x, depth + 1));
    if (cls === 'IfcMaterial') out = [text(m.Name)].filter(Boolean);
    else if (cls === 'IfcMaterialLayerSetUsage') out = materialNames(ref(m.ForLayerSet), depth + 1);
    else if (cls === 'IfcMaterialLayerSet') out = sub(refs(m.MaterialLayers));
    else if (cls === 'IfcMaterialProfileSetUsage' || cls === 'IfcMaterialProfileSetUsageTapering') out = materialNames(ref(m.ForProfileSet), depth + 1);
    else if (cls === 'IfcMaterialProfileSet') out = sub(refs(m.MaterialProfiles));
    else if (cls === 'IfcMaterialConstituentSet') out = sub(refs(m.MaterialConstituents));
    else if (cls === 'IfcMaterialList') out = sub(refs(m.Materials));
    else if (cls === 'IfcMaterialLayer' || cls === 'IfcMaterialProfile' || cls === 'IfcMaterialConstituent') out = materialNames(ref(m.Material), depth + 1);
    out = [...new Set(out)];
    materialCache.set(mid, out);
    return out;
  }
  const materialsOf = new Map();
  for (const rid of idsOf(W.IFCRELASSOCIATESMATERIAL)) {
    const rel = line(rid);
    const names = materialNames(ref(rel?.RelatingMaterial));
    if (!names.length) continue;
    for (const oid of refs(rel.RelatedObjects)) materialsOf.set(oid, [...new Set([...(materialsOf.get(oid) ?? []), ...names])]);
  }

  // ---- spatial structure: what contains what (the model tree), and each element's level ----
  const parentOf = new Map(), containerOf = new Map(), nodes = new Map();
  const node = (nid) => {
    let n = nodes.get(nid);
    if (!n) { n = { children: [], elements: [] }; nodes.set(nid, n); }
    return n;
  };
  for (const rid of idsOf(W.IFCRELAGGREGATES)) {
    const rel = line(rid);
    const pid = ref(rel?.RelatingObject);
    if (pid == null) continue;
    for (const cid of refs(rel.RelatedObjects)) {
      parentOf.set(cid, pid);
      if (elements.has(cid)) node(pid).elements.push(cid); else node(pid).children.push(cid);
    }
  }
  for (const rid of idsOf(W.IFCRELCONTAINEDINSPATIALSTRUCTURE)) {
    const rel = line(rid);
    const sid = ref(rel?.RelatingStructure);
    if (sid == null) continue;
    for (const eid of refs(rel.RelatedElements)) {
      containerOf.set(eid, sid);
      if (elements.has(eid)) node(sid).elements.push(eid); else node(sid).children.push(eid);
    }
  }
  const names = new Map();
  const nameOf = (nid) => {
    if (!names.has(nid)) { const l = line(nid); names.set(nid, [classOf(l), text(l?.Name) ?? text(l?.LongName)]); }
    return names.get(nid);
  };
  const levelOf = (eid) => {
    for (let at = eid, n = 0; at != null && n < 20; at = parentOf.get(at), n++) {
      const c = containerOf.get(at);
      if (c != null) return nameOf(c)[1] ?? nameOf(c)[0];
    }
    return null;
  };
  const spatial = { roots: [], nodes: {} };
  for (const [nid, n] of nodes) {
    const [cls, nm] = nameOf(nid);
    spatial.nodes[nid] = [cls, nm, n.children, n.elements];
    if (!parentOf.has(nid) && !containerOf.has(nid)) spatial.roots.push(nid);
  }

  // ---- the elements ----
  onProgress('Writing the model…');
  const materials = [], materialIndex = new Map();
  const materialFor = (nm, rgb, alpha) => {
    const key = `${nm}|${rgb.join(',')}|${alpha}`;
    let i = materialIndex.get(key);
    if (i === undefined) { i = materials.push({ name: nm, rgb, alpha }) - 1; materialIndex.set(key, i); }
    return i;
  };
  const out = [];
  let computed = 0;
  for (const [eid, e] of elements) {
    const l = line(eid);
    e.shape = ref(l?.Representation);
    const cls = classOf(l) ?? 'IfcProduct';
    const d = { id: eid, uniqueId: text(l?.GlobalId), category: cls };
    const elName = text(l?.Name);
    if (elName) d.name = elName;
    const tid = typeOf.get(eid);
    const t = tid != null ? types[tid] : null;
    const typeName = t?.name ?? text(l?.ObjectType);
    if (typeName) d.type = typeName;
    const level = levelOf(eid);
    if (level) d.level = level;
    const mats = materialsOf.get(eid) ?? (tid != null ? materialsOf.get(tid) : null) ?? [];
    if (mats.length) d.materials = mats;
    const params = {}, numbers = {};
    const own = { 'IFC.GlobalId': d.uniqueId, 'IFC.Name': elName, 'IFC.ObjectType': text(l?.ObjectType), 'IFC.Tag': text(l?.Tag), 'IFC.Description': text(l?.Description), 'IFC.PredefinedType': text(l?.PredefinedType) };
    for (const [k, v] of Object.entries(own)) if (v) params[k] = v;
    let ifcVolume = null;
    for (const pid of setsOf.get(eid) ?? []) {
      const set = readSet(pid);
      addSet({ params, numbers }, set);
      if (!set.quantities) continue;
      for (const [k, , n, qcls] of set.values) {
        if (qcls !== 'IfcQuantityVolume' || !Number.isFinite(n)) continue;
        const rank = OWN_VOLUMES.indexOf(k.replace(/\s/g, '').toLowerCase());
        if (rank >= 0 && n > NO_VOLUME && (!ifcVolume || rank < ifcVolume.rank)) ifcVolume = { rank, v: n };
      }
    }
    if (ifcVolume) {
      d.volume_m3 = ifcVolume.v;
      d.volumeSource = 'IFC';
    } else {
      const v = volumeOf(e.parts);
      if (v > NO_VOLUME) { d.volume_m3 = v; d.volumeSource = 'computed'; computed++; }
    }
    d.params = params;
    d.paramNumbers = numbers;
    if (tid != null) d.typeRef = String(tid);
    const matName = mats.length === 1 ? mats[0] : null;
    out.push({
      name: elName ?? `${cls} #${eid}`, category: cls, extras: d,
      parts: e.parts.map((p) => ({ geometry: p.geometry, matrix: p.matrix, material: materialFor(matName ?? `IFC colour #${hex(p.rgb)}`, p.rgb, p.alpha) })),
    });
  }

  // ---- IFC 4.3 alignments: the axis, in the file's world coordinates (metres, Z up) ----
  onProgress('Reading the alignments…');
  const axes = readAlignments({ line, idsOf, ref, refs, text, classOf, readSet, setsOf, factors, W });

  // ---- where it is: web-ifc moved it near the origin (COORDINATE_TO_ORIGIN); this puts it back ----
  // a file with alignments and nothing else: no mesh told web-ifc where to move it, so we do
  if (!out.length && axes.length && coord.slice(12, 15).every((v) => v === 0)) {
    const [x, y, z] = axes[0].world.slice(0, 3);
    coord[12] = -Math.round(x); coord[13] = -Math.round(z); coord[14] = Math.round(y);
  }
  // glTF (x, y, z) -> world (x - tx, -(z - tz), y - ty): as the Revit exporter's offset (frames.js toRevit)
  const revitOffsetMetres = [-coord[12], coord[14], -coord[13]];
  const rootExtras = {
    source: 'IFC', document: name, schema, application: application ?? undefined,
    units: 'm', upAxis: 'Y', elementCount: out.length, revitOffsetMetres,
  };
  const survey = surveyOf(idsOf(W.IFCMAPCONVERSION).map(line)[0], line, text, factors, descriptions);
  if (survey) rootExtras.sharedCoordinates = survey;
  if (withoutShape.length) rootExtras.withoutShape = withoutShape;
  const { bodiesMissing, cutsMissing } = partlyMade(api, W, id, elements, made, openings, reps, { line, idsOf, text });
  if (bodiesMissing.length) rootExtras.bodiesMissing = bodiesMissing;
  if (cutsMissing.length) rootExtras.cutsMissing = cutsMissing;
  rootExtras.types = types;
  rootExtras.spatial = spatial;
  if (axes.length) {
    // in the model's glTF frame, as the meshes: world (X, Y, Z) -> web-ifc's Y up (X, Z, -Y), then moved
    const r4 = (v) => Math.round(v * 1e4) / 1e4;
    rootExtras.alignments = axes.map(({ world, ...a }) => {
      const points = new Array(world.length);
      for (let i = 0; i < world.length; i += 3) {
        const X = world[i], Y = world[i + 1], Z = world[i + 2];
        points[i] = r4(coord[0] * X + coord[4] * Z - coord[8] * Y + coord[12]);
        points[i + 1] = r4(coord[1] * X + coord[5] * Z - coord[9] * Y + coord[13]);
        points[i + 2] = r4(coord[2] * X + coord[6] * Z - coord[10] * Y + coord[14]);
      }
      return { ...a, points, along: a.along.map(r4) };
    });
  }

  const { glb, stats } = writeGlb({ name, rootExtras, elements: out, geometries, materials });
  return {
    glb,
    stats: {
      ...stats, schema, application, products: out.length, geometries: geometries.length, placed, computedVolumes: computed,
      survey: survey?.from ?? null, alignments: axes.length,
      withoutShape: withoutShape.length, bodiesMissing: bodiesMissing.length, cutsMissing: cutsMissing.length,
    },
  };
}

/**
 * The elements the file has something to draw of, and that have no shape: [{ category, name, uniqueId, why }], by class. why: 'lines' for one of which the
 * file has lines only, as an axis. Not among them: openings and others that take away, rooms, notes, grids, ports, alignments and what a calculation is made of
 * (none of them is drawn), and what is made of parts, which are drawn themselves.
 */
function lostOf(api, W, id, elements, { line, idsOf, text }) {
  const out = [], linesOnly = linesOnlyIn(text);
  const places = /^Ifc(Site|Building|BuildingStorey|Facility\w*|Bridge|BridgePart|Road|RoadPart|Railway|RailwayPart|MarineFacility|MarinePart)$/i;   // (web-ifc counts them as elements)
  const wholes = new Set(idsOf(W.IFCRELAGGREGATES).map((rid) => ref(line(rid)?.RelatingObject)));
  for (const { typeID, typeName } of api.GetAllTypesOfModel(id)) {
    if (!isDrawn(api, typeID, typeName)) continue;
    for (const eid of idsOf(typeID)) {
      if (elements.has(eid)) continue;
      const l = line(eid), shapes = refs(line(ref(l?.Representation))?.Representations).map(line).filter((r) => refs(r?.Items).length);
      const lines = shapes.every(linesOnly);
      if (!shapes.length || (lines && (places.test(typeName) || wholes.has(eid)))) continue;   // (a site has its border as a line, and no more; a roof of parts its axis)
      out.push({ category: api.GetNameFromTypeCode(typeID), name: text(l.Name) ?? undefined, uniqueId: text(l.GlobalId) ?? undefined, why: lines ? 'lines' : undefined });
    }
  }
  return out.sort(byName);
}
/** Whether a class is one of elements that are drawn, and that Files names when they have no shape: not what takes away, rooms, notes, grids, ports, alignments and what a calculation is made of. */
const isDrawn = (api, typeID, typeName) => !/Opening|Voiding|EarthworksCut|VirtualElement|Annotation|Grid|Port$|Space$|SpatialZone|ExternalSpatial|Alignment|Referent|Positioning|^IfcStructural/i.test(typeName)
  && (api.IsIfcElement(typeID) || /^IfcProxy$/i.test(typeName));
/** By class and name, as Files lists them. */
const byName = (a, b) => { const [x, y] = [a, b].map((e) => `${e.category} ${e.name ?? ''}`); return x < y ? -1 : x > y ? 1 : 0; };
/** The names of representations that are not the shape itself (a clearance), and the types of those that have only lines and the like. */
const BESIDE = /^(Axis|FootPrint|Box|Annotation|Reference|CoG|Profile|Clearance|Lighting)$/i;
const LINES = /^(Point|PointCloud|Curve|Curve2D|Curve3D|Segment|GeometricCurveSet|Annotation2D|BoundingBox|LightSource)$/i;
/** What tells whether a representation is one of these. */
const linesOnlyIn = (text) => (r) => BESIDE.test(text(r?.RepresentationIdentifier) ?? '') || LINES.test(text(r?.RepresentationType) ?? '');

/** A mesh (positions, indices) as a body: { flat, hole }, the hole worked out when it is asked for. */
function bodyOf(p, ix) {
  const box = [0, 1, 2].map((c) => { let lo = Infinity, hi = -Infinity; for (let k = c; k < p.length; k += 3) { if (p[k] < lo) lo = p[k]; if (p[k] > hi) hi = p[k]; } return hi - lo; });
  const holds = (volume, surface) => volume > 1e-6 * surface * Math.hypot(...box);
  let V = 0, S = 0, solid = null;
  for (let t = 0; t < ix.length; t += 3) {
    const [a, b, c] = [3 * ix[t], 3 * ix[t + 1], 3 * ix[t + 2]], ax = p[a] - p[0], ay = p[a + 1] - p[1], az = p[a + 2] - p[2];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    V += ax * x + ay * y + az * z; S += Math.hypot(x, y, z);
  }
  const it = () => (solid ??= solidVolume(p, ix));
  return { flat: !holds(Math.abs(V) / 6, S / 2) && !holds(it().volume, S / 2), get hole() { return it().hole; } };   // (as wound first, which is quick: with some faces the wrong way round it may come to nothing)
}
/** The bodies there are when an item is made by itself: its number -> { hole (solid.js), flat: it holds nothing, its thickness is rounding }. (Not of a shell: only of the model it is in.) */
function alone(api, id, item) {
  const there = new Map();
  try {
    const mesh = api.GetFlatMesh(id, item), placed = mesh.geometries;
    for (let i = 0; i < placed.size(); i++) {
      const { geometryExpressID } = placed.get(i), g = api.GetGeometry(id, geometryExpressID);
      if (g.GetIndexDataSize() > 0) {
        const v = api.GetVertexArray(g.GetVertexData(), g.GetVertexDataSize()), p = new Float32Array(v.length / 2);
        for (let k = 0; k < p.length; k += 3) { p[k] = v[2 * k]; p[k + 1] = v[2 * k + 1]; p[k + 2] = v[2 * k + 2]; }
        there.set(geometryExpressID, bodyOf(p, Uint32Array.from(api.GetIndexArray(g.GetIndexData(), g.GetIndexDataSize()))));
      }
      g.delete?.();
    }
    mesh.delete?.();
  } catch { /* nothing of it */ }
  return there;
}

/** The items of a representation that are a body or a surface (lines, points, texts and half spaces are not). */
const BODY = /^Ifc(\w*AreaSolid(Tapered)?|SweptDiskSolid(Polygonal)?|SectionedSolid\w*|CsgSolid|\w+Brep(WithVoids)?|\w+FaceSet|TriangulatedIrregularNetwork|(Open|Closed)Shell|\w+BasedSurfaceModel|Boolean(Clipping)?Result|Block|Sphere|RightCircular(Cone|Cylinder)|RectangularPyramid|SectionedSpine|SectionedSurface|CurveBounded(Plane|Surface)|RectangularTrimmedSurface|SurfaceOf\w+|(Rational)?BSplineSurface\w*)$/;
/** Those that are only made of others: where these are. */
const MADE_OF = { IfcShellBasedSurfaceModel: 'SbsmBoundary', IfcFaceBasedSurfaceModel: 'FbsmFaces', IfcCsgSolid: 'TreeRootExpression', IfcGeometricSet: 'Elements' };
/** What is wrong with a body of which not everything could be made: it lacks something, or has too much, as what should be taken off it could not be made. */
const LESS = 1, MORE = 2;
/** The same of what is taken off another body. */
const taken = (faults) => (faults & LESS ? MORE : 0) | (faults & MORE ? LESS : 0);
/**
 * The elements that are there, but not as the file has them, as no shape could be made of one of their bodies at least (bodiesMissing), or of an opening or of
 * what a cut takes off (cutsMissing): each [{ category, name, uniqueId }], by class.
 * elements: id → { shape: the id of its IfcProductDefinitionShape }. made: the bodies web-ifc placed somewhere. One that it did not place may have been taken away whole, by an opening or in a clipping: it is made
 * once more, by itself, to tell; so is what is taken off, which web-ifc never places. Of joined bodies (a union) and of cuts web-ifc says nothing when one can't be made, so those are looked at one by one.
 */
function partlyMade(api, W, id, elements, made, openings, reps, { line, idsOf, text }) {
  const known = [new Map(), new Map()], operator = (l) => l?.Operator?.value;
  let deep = true;   // whether what is placed must be looked into
  /** LESS and MORE of an item, 0 for one made whole. off: it is taken off another: a half space may be (one without an outline can always be made), and one that holds nothing, as it is flat, is none. there: something of it is placed, so that much was made. */
  const faultsOf = (item, off = false, there = !off && made.has(item)) => {
    const seen = known[+off];
    if (seen.has(item)) return seen.get(item);
    seen.set(item, 0);   // (an item that leads back to itself)
    if (there && !deep) return 0;
    const cls = item == null ? '' : api.GetNameFromTypeCode(api.GetLineType(id, item)) ?? '', l = MADE_OF[cls] || /^Ifc(MappedItem|RepresentationMap|Boolean)/.test(cls) ? line(item) : null, all = (list) => list.reduce((f, x) => f | faultsOf(x, off), 0);
    const holds = (body) => body && !(off && body.flat);
    let faults = 0;
    if (cls === 'IfcMappedItem') faults = all([ref(l.MappingSource)]);
    else if (cls === 'IfcRepresentationMap') faults = all(refs(line(ref(l.MappedRepresentation))?.Items));
    else if (MADE_OF[cls]) {
      let its = null;
      for (const x of refs(l[MADE_OF[cls]])) { const f = faultsOf(x, off); faults |= f & LESS && holds((its ??= alone(api, id, item)).get(x)) ? f & MORE : f; }
    } else if (/^IfcBoolean/.test(cls)) {
      const [a, b] = [ref(l.FirstOperand), ref(l.SecondOperand)], part = (x) => faultsOf(x, off, !off && ((there && operator(l) !== 'UNION') || made.has(x)));
      faults = part(a) | (operator(l) === 'DIFFERENCE' ? taken(faultsOf(b, true)) : part(b));
    } else if (!there && (BODY.test(cls) || (off && /BoundedHalfSpace|BoxedHalfSpace/.test(cls))) && ![...alone(api, id, item).values()].some(holds)) faults = LESS;
    seen.set(item, faults);
    return faults;
  };
  deep = [W.IFCBOOLEANRESULT, W.IFCBOOLEANCLIPPINGRESULT].flatMap(idsOf).map(line).some((l) => operator(l) === 'UNION' || (operator(l) === 'DIFFERENCE' && faultsOf(ref(l.SecondOperand), true)));
  const inShape = (shape, off) => refs(line(shape)?.Representations).reduce((f, rid) => { const r = reps.get(rid); return r && !r.lines ? r.items.reduce((g, x) => g | faultsOf(x, off), f) : f; }, 0);
  const lists = [[LESS, []], [MORE, []]];
  for (const [eid, { shape }] of elements) {
    let faults = inShape(shape, false);
    for (const opening of openings.get(eid) ?? []) faults |= taken(inShape(ref(line(opening)?.Representation), true));
    const l = faults ? line(eid) : null;
    if (l) for (const [which, list] of lists) if (faults & which) list.push({ category: api.GetNameFromTypeCode(l.type), name: text(l.Name) ?? undefined, uniqueId: text(l.GlobalId) ?? undefined });
  }
  const [bodiesMissing, cutsMissing] = lists.map(([, list]) => list.sort(byName));
  return { bodiesMissing, cutsMissing };
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul = (a, b) => {   // column-major 4×4
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
};
const unit = (v) => { const l = Math.hypot(...v); return l > 1e-12 ? v.map((x) => x / l) : null; };

/**
 * IFC 4.3 alignments (IfcAlignment): the axis from the design parameters of its horizontal and
 * vertical layouts, in the file's world coordinates (metres, Z up), with distances along and the
 * station at the start (from a nested IfcReferent's Pset_Stationing.Station, else 0).
 * Returns [{ id, name, station, length, world: flat [X, Y, Z ...], along }].
 */
export function readAlignments({ line, idsOf, ref, refs, text, classOf, readSet, setsOf, factors, W }) {
  if (W.IFCALIGNMENT == null) return [];
  const L = factors.LENGTHUNIT ?? 1, A = factors.PLANEANGLEUNIT ?? 1;
  // what an object nests (in order) or aggregates
  const under = new Map();
  for (const type of [W.IFCRELNESTS, W.IFCRELAGGREGATES]) {
    for (const rid of idsOf(type)) {
      const rel = line(rid);
      const p = ref(rel?.RelatingObject);
      if (p != null) under.set(p, [...(under.get(p) ?? []), ...refs(rel.RelatedObjects)]);
    }
  }
  const coords = (pid) => (line(pid)?.Coordinates ?? []).map(numberOf);
  const direction = (pid) => {
    const v = (line(pid)?.DirectionRatios ?? []).map(numberOf);
    return v.length ? unit([v[0], v[1], v[2] ?? 0]) : null;
  };
  const axisPlacement = (a) => {
    const loc = coords(ref(a?.Location)).map((v) => v * L);
    const z = direction(ref(a?.Axis)) ?? [0, 0, 1];
    let x = direction(ref(a?.RefDirection)) ?? [1, 0, 0];
    const dot = x[0] * z[0] + x[1] * z[1] + x[2] * z[2];
    x = unit(x.map((v, k) => v - dot * z[k])) ?? (Math.abs(z[0]) < 0.9 ? unit([1 - z[0] * z[0], -z[0] * z[1], -z[0] * z[2]]) : [0, 1, 0]);
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    return [...x, 0, ...y, 0, ...z, 0, loc[0] || 0, loc[1] || 0, loc[2] || 0, 1];
  };
  // an IfcLocalPlacement chain; a linear or grid placement counts as at the origin
  const placement = (pid, depth = 0) => {
    const p = line(pid);
    if (!p || depth > 64 || classOf(p) !== 'IfcLocalPlacement') return IDENTITY;
    const parent = p.PlacementRelTo ? placement(ref(p.PlacementRelTo), depth + 1) : IDENTITY;
    return mul(parent, axisPlacement(line(ref(p.RelativePlacement))));
  };
  const stationOf = (rid) => {
    for (const pid of setsOf.get(rid) ?? []) {
      const set = readSet(pid);
      if (set.name !== 'Pset_Stationing') continue;
      const v = set.values.find(([k]) => k === 'Station');
      if (v && Number.isFinite(v[2])) return v[2];
    }
    return NaN;
  };
  const n = (v) => numberOf(v);
  const out = [];
  for (const aid of idsOf(W.IFCALIGNMENT)) {
    const al = line(aid);
    const kids = (under.get(aid) ?? []).map((k) => [k, line(k)]);
    const segments = (cls) => kids.filter(([, l]) => classOf(l) === cls)
      .flatMap(([k]) => (under.get(k) ?? []).map((s) => line(ref(line(s)?.DesignParameters))).filter(Boolean));
    const horizontal = [];
    let start = 0;
    for (const p of segments('IfcAlignmentHorizontal')) {
      const c = coords(ref(p.StartPoint));
      const length = n(p.SegmentLength) * L;
      if (!Number.isFinite(length)) continue;
      horizontal.push({
        x: (c[0] || 0) * L, y: (c[1] || 0) * L, dir: (n(p.StartDirection) || 0) * A,
        r0: (n(p.StartRadiusOfCurvature) || 0) * L, r1: (n(p.EndRadiusOfCurvature) || 0) * L, length, type: text(p.PredefinedType), start,
      });
      start += length;
    }
    if (!horizontal.length || !(start > 0)) continue;
    const vertical = segments('IfcAlignmentVertical').map((p) => ({
      start: n(p.StartDistAlong) * L, length: n(p.HorizontalLength) * L, height: n(p.StartHeight) * L,
      g0: n(p.StartGradient) || 0, g1: n(p.EndGradient) || 0, type: text(p.PredefinedType),
    })).filter((v) => Number.isFinite(v.start) && Number.isFinite(v.height) && Number.isFinite(v.length)).sort((a, b) => a.start - b.start);
    const { points, along } = alignmentAxis(horizontal, vertical);
    if (points.length < 2) continue;
    // the station at the start: a referent's station, less how far along it is
    let station = 0, nearest = Infinity;
    for (const [rid, r] of kids) {
      if (classOf(r) !== 'IfcReferent') continue;
      const st = stationOf(rid);
      if (!Number.isFinite(st)) continue;
      const lp = line(ref(r.ObjectPlacement));
      const loc = line(ref(line(ref(lp?.RelativePlacement))?.Location));
      const d = Number.isFinite(n(loc?.DistanceAlong)) ? n(loc.DistanceAlong) * L : 0;
      if (Math.abs(d) < nearest) { nearest = Math.abs(d); station = st - d; }
    }
    const m = placement(ref(al.ObjectPlacement));
    const world = new Array(points.length * 3);
    points.forEach(([x, y, z], i) => {
      world[3 * i] = m[0] * x + m[4] * y + m[8] * z + m[12];
      world[3 * i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      world[3 * i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    });
    out.push({ id: aid, name: text(al.Name) ?? `Alignment #${aid}`, station, length: start, world, along });
  }
  return out;
}

/**
 * The file's map: survey = origin + basis · world. From IfcMapConversion (IFC4 and later), in
 * metres; or, for a Revit export made on shared coordinates (said in its header), the world
 * coordinates are already the survey ones. null when the file does not say.
 */
export function surveyOf(map, line, text, factors, descriptions = []) {
  if (map && map.Eastings != null) {
    const crs = line(map.TargetCRS?.value);
    const mapUnit = crs?.MapUnit ? unitFactor(line(crs.MapUnit.value), line) : (factors.LENGTHUNIT ?? 1);
    const e = numberOf(map.Eastings) * mapUnit, n = numberOf(map.Northings) * mapUnit;
    const h = (numberOf(map.OrthogonalHeight) || 0) * mapUnit;
    let a = numberOf(map.XAxisAbscissa), o = numberOf(map.XAxisOrdinate);
    if (!Number.isFinite(a) || !Number.isFinite(o) || (a === 0 && o === 0)) { a = 1; o = 0; }
    const len = Math.hypot(a, o), cos = a / len, sin = o / len;
    const sc = numberOf(map.Scale);
    const s = Number.isFinite(sc) && sc > 0.5 && sc < 2 ? sc : 1;
    if (Number.isFinite(e) && Number.isFinite(n)) {
      return {
        location: text(crs?.Name) ?? 'Map coordinates', from: 'IfcMapConversion',
        origin: [e, n, h], basisX: [s * cos, s * sin, 0], basisY: [-s * sin, s * cos, 0], basisZ: [0, 0, 1],
      };
    }
  }
  if (descriptions.some((d) => /CoordinateBase:\s*Shared Coordinates/i.test(d))) {
    return { location: 'Revit shared coordinates', from: 'Revit IFC export', origin: [0, 0, 0], basisX: [1, 0, 0], basisY: [0, 1, 0], basisZ: [0, 0, 1] };
  }
  return null;
}
