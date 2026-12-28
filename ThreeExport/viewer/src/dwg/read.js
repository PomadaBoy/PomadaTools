// Reads a drawing (.dwg or .dxf) with acad-ts and walks its model space into items: one per
// entity, a block insert one item with everything in its block, a Civil 3D object one item for
// each layer its parts are drawn on (civil.js). An item has its layer, kind, colours and geometry
// in the drawing's world coordinates (doubles, in the drawing's units): triangles, line segments
// and points (geom.js Parts). What is not read is counted by kind. Pure: testable in Node.
import { IDENTITY, mul, translation, scaling, rotationZ, ocs, pushPoint, arcPoints, bulgeArc, bulgePoints, arcSegments, arcLength, reachOf, turned, ARC_MOST, Parts, hex } from './geom.js';
import { customItems } from './civil.js';
import { readAcis } from './acis.js';
import { meshAcis, volume6 } from './acismesh.js';
import { keepPropertySets, propertySets } from './propsets.js';
import { curvePoints, curveRange, curveThrough } from './nurbs.js';

/** $INSUNITS to metres; 0 (unitless) is not here: the page decides (metres unless chosen). */
export const UNIT_METRES = {
  1: 0.0254, 2: 0.3048, 3: 1609.344, 4: 0.001, 5: 0.01, 6: 1, 7: 1000, 8: 2.54e-8, 9: 2.54e-5,
  10: 0.9144, 11: 1e-10, 12: 1e-9, 13: 1e-6, 14: 0.1, 15: 10, 16: 100, 17: 1e9, 18: 1.495978707e11,
  19: 9.4607304725808e15, 20: 3.0856775814914e16, 21: 1200 / 3937, 22: 100 / 3937, 23: 3600 / 3937, 24: 6336000 / 3937,
};
export const UNIT_NAMES = {
  0: 'unitless', 1: 'in', 2: 'ft', 3: 'mi', 4: 'mm', 5: 'cm', 6: 'm', 7: 'km', 8: 'µin', 9: 'mil', 10: 'yd',
  11: 'Å', 12: 'nm', 13: 'µm', 14: 'dm', 15: 'dam', 16: 'hm', 17: 'Gm', 18: 'AU', 19: 'ly', 20: 'pc',
  21: 'US survey ft', 22: 'US survey in', 23: 'US survey yd', 24: 'US survey mi',
};

const ascii = (bytes, n) => String.fromCharCode(...bytes.subarray(0, n));

/** 'dwg', 'dxf' or null, from the file's first bytes. */
export function formatOf(bytes) {
  const head = ascii(bytes, Math.min(bytes.length, 22));
  if (/^AC10\d\d/.test(head)) return 'dwg';
  if (head.startsWith('AutoCAD Binary DXF')) return 'dxf';
  // ASCII DXF: group codes and values on lines, starting with "0" and SECTION (maybe a comment, 999)
  if (/^\s*(0|999)\r?\n/.test(ascii(bytes, Math.min(bytes.length, 8)))) return 'dxf';
  return null;
}

/**
 * Reads the drawing: { doc, format, damaged: how many of its objects could not be read }. acad:
 * the acad-ts module. Civil 3D and other custom objects are kept, with the shapes AutoCAD saved
 * with them (proxy graphics). Throws on a file that is not a drawing.
 */
export function readDrawing(acad, bytes) {
  const format = formatOf(bytes);
  if (!format) throw new Error('not a DWG or DXF file');
  fixManyShapes(acad);
  if (format === 'dxf') fixDxfReading(acad);
  else keepPropertySets(acad);
  const cfg = format === 'dwg' ? new acad.DwgReaderConfiguration() : new acad.DxfReaderConfiguration();
  cfg.ignoreProxyGraphics = false;
  cfg.keepUnknownEntities = true;
  cfg.failsafe = true;
  if (format === 'dwg') cfg.keepUnknownNonGraphicalObjects = true; // property sets are such
  // what it cannot read it leaves out and tells (as an error; its many warnings are no loss)
  let damaged = 0;
  const notify = (_, e) => { if (e?.notificationType === acad.NotificationType.Error) damaged++; };
  const doc = format === 'dwg'
    ? acad.DwgReader.readFromStreamWithConfig(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), cfg, notify)
    : acad.DxfReader.readFromStreamWithConfig(bytes, cfg, notify);
  return { doc, format, damaged };
}

/**
 * acad-ts 3.10 gives an object the shapes saved with it in one call, each shape an argument: tens
 * of thousands of them (a corridor's lines) are too many for a browser's worker, and the drawing
 * did not open ("Maximum call stack size exceeded"). They are added one after the other instead,
 * at the same moment: it is the last thing its _build does.
 */
function fixManyShapes(acad) {
  const proto = acad.CadEntityTemplate?.prototype;
  const build = proto?._build;
  if (!build || proto.pbManyShapes) return;
  proto._build = function (builder) {
    const graphics = this.proxyGraphics;
    this.proxyGraphics = null; // so that it adds none itself
    try { build.call(this, builder); } finally { this.proxyGraphics = graphics; }
    if (graphics == null || builder.ignoreProxyGraphics) return;
    for (const shape of acad.ProxyGeometryReader.readGeometries(graphics)) this.cadObject.proxyGeometries.push(shape);
  };
  proto.pbManyShapes = true;
}

/**
 * Three things acad-ts 3.10 gets wrong reading a DXF, put right before it reads one:
 * - it reads a point one coordinate at a time into the point a property already holds, and every
 *   block starts with one shared zero point as its base point, so each block got the base point
 *   read last: the property gets a point of its own before a coordinate is written;
 * - it reads a 16-bit number without its sign (-5 as 65531), so a layer switched off (its colour
 *   negative) came back on: a negative number stays negative;
 * - it passes over an entity's paper space mark (67), so in a DXF that does not say whose an
 *   entity is (older ones) paper space came into the model: a marked entity keeps pbPaper.
 */
function fixDxfReading(acad) {
  const proto = acad.DxfPropertyBase?.prototype;
  if (proto && !proto.pbOwnPoints) {
    const setValue = proto.setValue;
    proto.setValue = function (code, obj, value) {
      const name = this._propertyName;
      const cur = obj && name ? obj[name] : null;
      if (cur instanceof acad.XYZ) obj[name] = new acad.XYZ(cur.x, cur.y, cur.z);
      else if (cur instanceof acad.XY) obj[name] = new acad.XY(cur.x, cur.y);
      return setValue.call(this, code, obj, value);
    };
    proto.pbOwnPoints = true;
  }
  const reader = acad.DxfStreamReaderBase?.prototype;
  const short = reader && Object.getOwnPropertyDescriptor(reader, 'valueAsShort');
  if (short?.get && !reader.pbSignedShort) {
    Object.defineProperty(reader, 'valueAsShort', {
      configurable: true,
      get() {
        const n = Number(this.value);
        return n < 0 ? Math.max(-32768, Math.trunc(n)) : short.get.call(this);
      },
    });
    reader.pbSignedShort = true;
  }
  const section = acad.DxfSectionReaderBase?.prototype;
  if (section?.readCommonEntityCodes && !section.pbPaperMark) {
    const common = section.readCommonEntityCodes;
    section.readCommonEntityCodes = function (template, ...rest) {
      if (this._reader.code === 67 && Number(this._reader.value) === 1 && template?.cadObject) template.cadObject.pbPaper = true;
      return common.call(this, template, ...rest);
    };
    section.pbPaperMark = true;
  }
}

const iter = (c) => (c && typeof c[Symbol.iterator] === 'function' ? c : []);

// a geolocation's own coordinates: the drawing's x and y are the grid's, or a local grid's
const ON_GRID = 2, LOCAL_GRID = 1;

/**
 * Where the drawing's geolocation (the GEODATA on model space) puts it, as { shared: { origin,
 * basisX, basisY, basisZ } (metres: the drawing's coordinates to East, North, height, as a Revit
 * model's shared coordinates) }: as they are when it is drawn on the grid; from a point of it
 * and its north, in the drawing and on the grid, when that is local. { note } for a local one
 * given in latitude and longitude, which need the grid's projection. null without one. Heights
 * stay the drawing's.
 */
export function geolocationOf(doc, { unitlessMetres = 1 } = {}) {
  let geo = null;
  try {
    const d = doc.modelSpace?.xDictionary;
    for (const v of iter(typeof d?.values === 'function' ? d.values() : d)) {
      const o = Array.isArray(v) ? v[1] : v;
      if (o?.objectName === 'GEODATA') geo = o;
    }
  } catch { return null; } // no dictionary we can read
  if (geo?.coordinatesType === ON_GRID) return { shared: { origin: [0, 0, 0], basisX: [1, 0, 0], basisY: [0, 1, 0], basisZ: [0, 0, 1] } };
  if (geo?.coordinatesType !== LOCAL_GRID) return null;
  const at = geo.referencePoint, from = geo.designPoint, north = geo.northDirection;
  if (Math.abs(at.x) <= 180 && Math.abs(at.y) <= 90) {
    return { note: 'Its geolocation is a latitude and longitude, not a place on a grid: placed by its own coordinates' };
  }
  const metres = unitMetres(doc, unitlessMetres);
  // the grid's own unit: metres, unless its definition names feet
  const def = geo.coordinateSystemDefinition ?? '';
  const grid = !/uom="[^"]*(foot|feet)/i.test(def) ? 1 : /uom="[^"]*(us|survey)[^"]*(foot|feet)/i.test(def) ? 1200 / 3937 : 0.3048;
  const l = Math.hypot(north?.x ?? 0, north?.y ?? 0);
  // turned so its north runs along the grid's y
  const [c, s] = l > 0 ? [north.y / l, north.x / l] : [1, 0];
  const x = from.x * metres, y = from.y * metres;
  return { shared: { origin: [at.x * grid - (c * x - s * y), at.y * grid - (s * x + c * y), 0], basisX: [c, s, 0], basisY: [-s, c, 0], basisZ: [0, 0, 1] } };
}

/** The drawing's unit in metres; unitless: what it is read in. */
function unitMetres(doc, unitlessMetres) {
  const insUnits = Number(doc.header?.insUnits ?? 0);
  return insUnits === 0 ? unitlessMetres : (UNIT_METRES[insUnits] ?? 1);
}

/** The foreground colour 7 (black or white by the background) and 0 have no fixed colour. */
export function colourOf(color) {
  if (!color) return { rgb: [255, 255, 255], fg: true };
  if (!color.isTrueColor && (color.index === 7 || color.index <= 0 || color.index > 255)) return { rgb: [255, 255, 255], fg: true };
  const rgb = color.getRgb();
  return { rgb: [rgb[0], rgb[1], rgb[2]], fg: false };
}

/** The layer table: name, colour, switched on, frozen; in the drawing's order. */
export function layerTable(doc) {
  return [...iter(doc.layers)].map((l) => ({
    name: l.name, ...colourOf(l.color), on: l.isOn !== false, frozen: !!(Number(l.layerFlags ?? 0) & 1), layer: l,
  }));
}

/** The readable kind of an entity, its Type. */
const KINDS = {
  LINE: 'Line', POINT: 'Point', CIRCLE: 'Circle', ARC: 'Arc', ELLIPSE: 'Ellipse', SPLINE: 'Spline',
  LWPOLYLINE: 'Polyline', '3DFACE': '3D face', SOLID: '2D solid', TRACE: 'Trace', MESH: 'Mesh', INSERT: 'Block',
  TEXT: 'Text', MTEXT: 'Text', ATTRIB: 'Text', ATTDEF: 'Text', HATCH: 'Hatch', DIMENSION: 'Dimension',
  LEADER: 'Leader', MULTILEADER: 'Leader', TOLERANCE: 'Tolerance', XLINE: 'Construction line', RAY: 'Ray',
  '3DSOLID': '3D solid', REGION: 'Region', BODY: 'Body', IMAGE: 'Image', WIPEOUT: 'Wipeout', OLE2FRAME: 'OLE object',
  VIEWPORT: 'Viewport', ACAD_TABLE: 'Table', SHAPE: 'Shape', PDFUNDERLAY: 'Underlay', DWFUNDERLAY: 'Underlay', DGNUNDERLAY: 'Underlay',
};
const POLYLINE_KINDS = { 15: 'Polyline', 16: '3D polyline', 29: 'Polyface mesh', 30: 'Polygon mesh' };
export function kindOf(e) {
  const n = e.objectName;
  if (n === 'POLYLINE') return POLYLINE_KINDS[e.objectType] ?? 'Polyline';
  return KINDS[n] ?? n;
}

/**
 * Walks model space. Returns { items, skipped: { kind: count }, notes: [text], layers, units:
 * { insUnits, name } }. Each item: { handle, key, kind, name, layer, family, block?, hidden,
 * parts: [{ rgb, fg, tri, seg, pts }], length, elevation?, attributes?, propertySets? ([{ name,
 * values: [[property, text or number]] }]), volume? (closed solids' only, in drawing units), noVolume?
 * (why a solid in it has none), noSurface? (why its faces are not all there), meshed? (faces that are no ACIS solid's: meshes, which may close) }. options: { unitlessMetres }: a unit's metres, without units.
 */
export function walkDrawing(doc, { unitlessMetres = 1 } = {}) {
  const env = drawingEnv(doc, { unitlessMetres });
  const { layers, layerByName, skipped, notes } = env;
  const skip = env.skip;
  const items = [];
  const setsOf = propertySets(doc), unread = new Map(); // a set's name -> how many could not be read
  /** e's items, each with its property sets. */
  const add = (e, list) => {
    if (!list.length) return;
    const { sets, unread: names } = setsOf(e);
    for (const n of names) unread.set(n, (unread.get(n) ?? 0) + 1);
    for (const it of list) items.push(sets.length ? { ...it, propertySets: sets } : it);
  };

  for (const e of iter(doc.modelSpace?.entities)) {
    if (e.isInvisible || e.pbPaper) continue;
    const layer = layerByName.get(e.layer?.name) ?? null;
    const hidden = !!layer && (!layer.on || layer.frozen);
    if (isCustom(e)) {
      add(e, customItems(e, MODEL, env).map((it) => ({ ...it, hidden: it.hidden || hidden })));
      continue;
    }
    const kind = kindOf(e);
    const handle = hex(e.handle);
    const item = {
      handle, key: handle, kind, name: `${kind} ${handle}`, layer: e.layer?.name ?? '0', family: '', hidden,
      parts: new Parts(), length: 0,
    };
    if (e.objectName === 'INSERT') {
      const name = e.block?.name ?? '';
      Object.assign(item, { name: name || item.name, block: name, family: name });
      const attributes = {};
      for (const a of iter(e.attributes)) if (a.tag) attributes[a.tag] = a.value ?? '';
      if (Object.keys(attributes).length) item.attributes = attributes;
    }
    const counted = e.objectName === 'INSERT' ? { ...skipped } : null;
    let drew = tryDraw(e, MODEL, item, env);
    if (!drew && env.leftOff) { // a block with everything in it on layers switched off: Hidden, as they are
      for (const k of Object.keys(skipped)) if (counted[k]) skipped[k] = counted[k]; else delete skipped[k];
      drew = tryDraw(e, { ...MODEL, off: true }, item, env);
      item.hidden = true;
    }
    env.leftOff = false;
    if (!drew) {
      skip(kind);
      continue;
    }
    if (Number.isNaN(item.elevation)) delete item.elevation;
    item.parts = item.parts.list();
    if (!item.parts.length) continue;
    // a volume only when all its faces are closed solids'
    const tris = item.parts.reduce((n, p) => n + p.tri.length, 0);
    item.meshed = tris > 0 && item.volumeOpen === undefined && item.solidTris === undefined;   // no ACIS solid in it: its meshes may close (convert.js)
    if (!(item.volume > 0) || item.volumeOpen || tris !== item.solidTris) delete item.volume;
    if (item.unread) item.noVolume = UNREAD;
    if (item.faceMissing) item.noSurface = UNREAD;
    delete item.volumeOpen; delete item.solidTris; delete item.unread; delete item.faceMissing;
    add(e, [item]);
  }
  if (env.coarse) {
    const n = env.coarse;
    notes.push(`${n} curve${n > 1 ? 's are' : ' is'} too large, or too many, to be drawn to 1 mm: ${n > 1 ? 'they lie' : 'it lies'} farther beside ${n > 1 ? 'their curves' : 'its curve'}.`);
  }
  if (env.standIns) {
    const n = env.standIns;
    notes.push(`${n} Civil 3D object${n > 1 ? 's were' : ' was'} saved as a box or a name only, without ${n > 1 ? 'their shapes' : 'its shape'}. In Civil 3D type PROXYGRAPHICS, enter 1, and save the drawing again to see ${n > 1 ? 'them' : 'it'}.`);
  }
  if (unread.size) {
    const n = [...unread.values()].reduce((a, b) => a + b, 0), names = [...unread].map(([name, k]) => `${name} ${k}`).join(', ');
    notes.push(`${n} property set${n > 1 ? 's' : ''} could not be read for certain, so ${n > 1 ? 'their' : 'its'} values are left out: ${names}`);
  }
  const units = { insUnits: Number(doc.header?.insUnits ?? 0), name: UNIT_NAMES[Number(doc.header?.insUnits ?? 0)] ?? 'unitless' };
  return { items, skipped, notes, layers: layers.map(({ layer, ...l }) => l), units };
}

/** Model space's context: no transform, no insert's layer or colour. */
export const MODEL = Object.freeze({ m: IDENTITY, layer: null, colour: null, depth: 0, inBlock: false });

/** How many segments a drawing's arcs may have in all beyond 64 a full circle, its splines beyond those of splinePoints: past that (a damaged drawing) they get no more than those. */
const ARCS_MOST = 2e6;

/**
 * What the walk and civil.js share: the layers (in the drawing's order, and by name), what was
 * skipped and noted, the colour index's colours, and how layers and colours resolve, and how far
 * a solid's triangles may stray from its faces (sag, 1 mm in the drawing's units), and how far an arc's
 * segments from it (sagOf: the same, while there are not too many; coarse: how many stray farther) and a spline's (alongCurve).
 */
export function drawingEnv(doc, { unitlessMetres = 1 } = {}) {
  const layers = layerTable(doc);
  const skipped = {};
  // the AutoCAD colour index's colours, from acad-ts (for the colours in Civil 3D objects' shapes)
  const Color = layers[0]?.layer?.color?.constructor;
  const sag = 0.001 / unitMetres(doc, unitlessMetres);
  let left = ARCS_MOST;
  return {
    doc, layers, layerByName: new Map(layers.map((l) => [l.name, l])), skipped, notes: [], notedXrefs: new Set(),
    sag, leftOff: false, standIns: 0, coarse: 0,
    /** For an arc of this radius (its longest half diameter) in the world, and this sweep. */
    sagOf(reach, sweep) {
      const n = arcSegments(sweep, reach, sag), more = n - arcSegments(sweep);
      if (!more) return Infinity;
      if (n === ARC_MOST || more > left) this.coarse++;
      if (more > left) return Infinity;
      left -= more;
      return sag;
    },
    /** A spline's points and length (nurbs.js curvePoints), n of them or more. */
    alongCurve(bs, n) {
      const r = curvePoints(bs, n, sag, Math.max(ARC_MOST, SPLINE_MOST * bs.n), left);
      if (r.coarse) this.coarse++;
      left -= r.more;
      return r;
    },
    skip: (kind, n = 1) => { skipped[kind] = (skipped[kind] ?? 0) + n; },
    aci: (i) => (Color?.getIndexRGB ? Color.getIndexRGB(i).slice(0, 3) : [255, 255, 255]),
    layerFor, entityColour,
  };
}

/** Civil 3D, AEC and other objects of programs built on AutoCAD, and proxies (acad-ts gives MESH and some more of AutoCAD's own the same type). */
const isCustom = (e) => ((e.objectType === 0 || e.objectType === -999) && !KINDS[e.objectName]) || e.objectName === 'ACAD_PROXY_ENTITY';

/** The layer an entity is drawn on: one on layer 0 inside a block takes the insert's layer. */
function layerFor(e, ctx, env) {
  const own = env.layerByName.get(e.layer?.name) ?? null;
  return own && own.name === '0' && ctx.layer ? ctx.layer : own ?? ctx.layer;
}

/** The entity's colour: ByLayer from its layer, ByBlock from the insert. */
export function entityColour(e, ctx, env) {
  const c = e.color;
  if (!c || c.isByLayer) {
    const l = layerFor(e, ctx, env);
    return l ? { rgb: l.rgb, fg: l.fg } : { rgb: [255, 255, 255], fg: true };
  }
  if (c.isByBlock) return ctx.colour ?? { rgb: [255, 255, 255], fg: true };
  return colourOf(c);
}

const pts = (list) => { const out = []; for (const p of list) out.push(p.x ?? 0, p.y ?? 0, p.z ?? 0); return out; };
function transformFlat(m, flat) {
  if (m === IDENTITY) return flat;
  const out = [];
  for (let i = 0; i < flat.length; i += 3) pushPoint(out, m, flat[i], flat[i + 1], flat[i + 2]);
  return out;
}

/** draw, false for an entity with something missing or wrong in it: one of those does not stop the drawing. */
function tryDraw(e, ctx, item, env) {
  try { return draw(e, ctx, item, env); } catch { return false; }
}

/** The most segments a spline gets, for each of its control points; ARC_MOST for one of few. */
const SPLINE_MOST = 64;

/** A spline's curve in the world, through m: by its control points, else through its fit points (nurbs.js); null when it has neither, whole. */
function splineCurve(e, m) {
  const c = e.controlPoints ?? [], fit = e.fitPoints ?? [], knots = e.knots ?? [], degree = e.degree;
  if (degree > 0 && c.length > degree && knots.length === c.length + degree + 1) {
    const w = e.weights?.length === c.length ? e.weights : null, at = transformFlat(m, pts(c));
    return { degree, knots, n: c.length, ctrl: c.flatMap((_, i) => [at[3 * i], at[3 * i + 1], at[3 * i + 2], w ? w[i] : 1]) };
  }
  if (c.length || fit.length < 2) return null;
  const way = (v) => (v ? turned(m, [v.x ?? 0, v.y ?? 0, v.z ?? 0]) : null);
  // (KnotParametrization: 1 the root of the chord, 2 all alike, else the chord)
  const step = e.knotParametrization === 1 ? Math.sqrt : e.knotParametrization === 2 ? () => 1 : undefined;
  return curveThrough(transformFlat(m, pts(fit)), { step, start: way(e.startTangent), end: way(e.endTangent), closed: e.isClosed || e.isPeriodic });
}

/**
 * The points a spline is drawn through (flat xyz, in the world through m), which of them are corners (null: they are points of its own, no curve), and its length: 8 for each control point, 16 to
 * 512, and as many more as keep it within 1 mm of its curve (env.alongCurve); the last is the first again when it is closed.
 */
function splinePoints(e, m, env) {
  const c = e.controlPoints ?? [], fit = e.fitPoints ?? [], n = Math.min(512, Math.max(16, c.length * 8, fit.length * 4));
  const bs = splineCurve(e, m), [a, b] = bs ? curveRange(bs) : [0, 0];
  let flat = [], length = null, corners = null;
  if (b > a) ({ flat, length, corners } = env.alongCurve(bs, n));
  else if (!bs) {
    const r = e.tryPolygonalVertexes?.(n);
    if (r?.success) flat = transformFlat(m, pts(r.points));
  }
  if (!flat.length) flat = transformFlat(m, pts(fit.length ? fit : c));
  if ((e.isClosed || e.isPeriodic) && flat.length > 6) {
    const from = (i) => Math.hypot(flat[i] - flat[0], flat[i + 1] - flat[1], flat[i + 2] - flat[2]), last = flat.length - 3;
    let size = 0;
    for (let i = 3; i < flat.length; i += 3) size = Math.max(size, from(i));
    if (from(last) <= 1e-9 * size) flat.length = last; else if (length != null) length += from(last);
    flat.push(flat[0], flat[1], flat[2]);
  }
  return { flat, corners, length };
}

/**
 * Adds e's geometry to item.parts, in world coordinates through ctx.m. Returns false for an
 * entity that is not drawn (text, hatches, dimensions…: counted by the caller).
 */
function draw(e, ctx, item, env) {
  const colour = entityColour(e, ctx, env);
  const parts = item.parts;
  const m = ctx.m;
  const line = (flat, closed) => { item.length += parts.polyline(colour, transformFlat(m, flat), closed); };
  const faces = (flat) => parts.polygon(colour, transformFlat(m, flat));
  switch (e.objectName) {
    case 'LINE': line(pts([e.startPoint, e.endPoint])); return true;
    case 'POINT': { const p = transformFlat(m, pts([e.location])); parts.point(colour, p[0], p[1], p[2]); return true; }
    case 'CIRCLE': case 'ARC': {
      const full = e.objectName === 'CIRCLE';
      let sweep = full ? Math.PI * 2 : e.endAngle - e.startAngle;
      if (!full && sweep <= 0) sweep += Math.PI * 2;
      const o = mul(m, ocs(e.normal)), x = turned(o, [1, 0, 0]), y = turned(o, [0, 1, 0]), stretch = reachOf(x, y), start = full ? 0 : e.startAngle;
      const flat2 = arcPoints(e.center.x, e.center.y, e.radius, start, sweep, env.sagOf(e.radius * stretch, sweep) / stretch);
      const flat = [];
      for (let i = 0; i < flat2.length; i += 2) pushPoint(flat, o, flat2[i], flat2[i + 1], e.center.z ?? 0);
      parts.polyline(colour, flat, false);
      item.length += e.radius * arcLength(x, y, start, sweep);
      return true;
    }
    case 'ELLIPSE': {
      const c = e.center, M = e.majorAxisEndPoint, ratio = e.radiusRatio;
      const n = e.normal ?? { x: 0, y: 0, z: 1 };
      const minor = [(n.y * M.z - n.z * M.y) * ratio, (n.z * M.x - n.x * M.z) * ratio, (n.x * M.y - n.y * M.x) * ratio];
      let t0 = e.startParameter ?? 0, t1 = e.endParameter ?? Math.PI * 2;
      if (t1 <= t0) t1 += Math.PI * 2;
      const a = turned(m, [M.x, M.y, M.z]), b = turned(m, minor), reach = reachOf(a, b);
      const k = Math.min(ARC_MOST, Math.max(8, Math.ceil(((t1 - t0) / (Math.PI * 2)) * 64), arcSegments(t1 - t0, reach, env.sagOf(reach, t1 - t0))));
      const flat = [];
      for (let i = 0; i <= k; i++) {
        const t = t0 + ((t1 - t0) * i) / k, cos = Math.cos(t), sin = Math.sin(t);
        flat.push(c.x + cos * M.x + sin * minor[0], c.y + cos * M.y + sin * minor[1], c.z + cos * M.z + sin * minor[2]);
      }
      parts.polyline(colour, transformFlat(m, flat), false);
      item.length += arcLength(a, b, t0, t1 - t0);
      return true;
    }
    case 'SPLINE': {
      const { flat, corners, length } = splinePoints(e, m, env);
      if (!flat.length) return false;
      const drawn = parts.polyline(colour, flat, false, corners);
      item.length += length ?? drawn;
      return true;
    }
    case 'LWPOLYLINE': return drawFlatPolyline(e, e.vertices ?? [], e.elevation ?? 0, m, item, colour, env);
    case 'POLYLINE': return drawPolyline(e, ctx, item, colour, env);
    case '3DFACE': {
      const c = [e.firstCorner, e.secondCorner, e.thirdCorner, e.fourthCorner];
      const same = (a, b) => a.x === b.x && a.y === b.y && a.z === b.z;
      faces(pts(same(c[2], c[3]) ? c.slice(0, 3) : c));
      return true;
    }
    case 'SOLID': case 'TRACE': {
      const c = [e.firstCorner, e.secondCorner, e.fourthCorner, e.thirdCorner];
      const same = (a, b) => a.x === b.x && a.y === b.y;
      const quad = same(c[2], c[3]) ? c.slice(0, 3) : c;
      const flat = [];
      const o = mul(m, ocs(e.normal));
      for (const p of quad) pushPoint(flat, o, p.x, p.y, p.z ?? 0);
      parts.polygon(colour, flat);
      return true;
    }
    case 'MESH': {
      const v = e.vertices ?? [];
      for (const f of e.faces ?? []) {
        if (f.length < 3) continue;
        const flat = [];
        for (const i of f) { const p = v[i]; if (p) flat.push(p.x, p.y, p.z); }
        faces(flat);
      }
      return true;
    }
    case 'INSERT': return drawInsert(e, ctx, item, colour, env);
    case '3DSOLID': case 'REGION': case 'BODY': return drawSolid(e, ctx, item, colour, env);
    default: return false;
  }
}

const isFlat = (n) => !n || (Math.abs(n.x ?? 0) < 1e-12 && Math.abs(n.y ?? 0) < 1e-12 && (n.z ?? 1) > 0);

/** Vertices of a polyline that are drawn: not a spline's frame (flag 16). */
const drawnVertices = (e) => [...iter(e.vertices)].filter((v) => !(Number(v.flags ?? 0) & 16));

/**
 * A 2D polyline: in its plane at z, with bulges. The item's elevation is the world height it
 * stands at, when level; NaN once two in a block differ.
 */
function drawFlatPolyline(e, v, z, m, item, colour, env) {
  const n = v.length;
  if (!n) return false;
  const o = mul(m, ocs(e.normal)), x = turned(o, [1, 0, 0]), y = turned(o, [0, 1, 0]), stretch = reachOf(x, y);
  const flat2 = [v[0].location.x, v[0].location.y];
  for (let i = 0; i < n - 1 + (e.isClosed ? 1 : 0); i++) {
    const a = v[i].location, b = v[(i + 1) % n].location;
    const arc = bulgeArc(a.x, a.y, b.x, b.y, v[i].bulge);
    flat2.push(...bulgePoints(a.x, a.y, b.x, b.y, v[i].bulge, arc && env.sagOf(arc.r * stretch, arc.sweep) / stretch));
    item.length += arc ? arc.r * arcLength(x, y, arc.start, arc.sweep) : Math.hypot(...turned(o, [b.x - a.x, b.y - a.y, 0]));
  }
  const flat = [];
  for (let i = 0; i < flat2.length; i += 2) pushPoint(flat, o, flat2[i], flat2[i + 1], z);
  if (n === 1) { item.parts.point(colour, flat[0], flat[1], flat[2]); return true; }
  item.parts.polyline(colour, flat, false);
  if (isFlat(e.normal) && Math.abs(m[8]) < 1e-12 && Math.abs(m[9]) < 1e-12) {
    const h = flat[2];
    item.elevation = item.elevation === undefined || Math.abs(item.elevation - h) < 1e-9 * (1 + Math.abs(h)) ? h : NaN;
  }
  return true;
}

function drawPolyline(e, ctx, item, colour, env) {
  const m = ctx.m;
  const parts = item.parts;
  switch (e.objectType) {
    case 29: { // polyface mesh: vertices, then faces of 3 or 4 (1-based; negative: edge not shown)
      const v = [...iter(e.vertices)].map((x) => x.location);
      const flat = [];
      for (const f of iter(e.faces)) {
        const idx = [f.index1, f.index2, f.index3, f.index4].map((i) => Math.abs(i ?? 0)).filter((i) => i > 0 && i <= v.length);
        if (idx.length < 3) continue;
        flat.length = 0;
        for (const i of idx) pushPoint(flat, m, v[i - 1].x, v[i - 1].y, v[i - 1].z);
        parts.polygon(colour, flat);
      }
      return true;
    }
    case 30: { // polygon mesh: M × N vertices, closed in M and / or N
      const v = [...iter(e.vertices)].map((x) => x.location);
      const M = e.mVertexCount, N = e.nVertexCount;
      if (!(M >= 2 && N >= 2) || v.length < M * N) return false;
      const closedM = !!(Number(e.flags) & 1), closedN = !!(Number(e.flags) & 32);
      const at = (i, j) => v[(i % M) * N + (j % N)];
      for (let i = 0; i < M - 1 + (closedM ? 1 : 0); i++) {
        for (let j = 0; j < N - 1 + (closedN ? 1 : 0); j++) {
          const flat = [];
          for (const p of [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]) pushPoint(flat, m, p.x, p.y, p.z);
          parts.polygon(colour, flat);
        }
      }
      return true;
    }
    case 16: { // 3D polyline: world points
      const v = drawnVertices(e);
      if (!v.length) return false;
      const flat = [];
      for (const x of v) pushPoint(flat, m, x.location.x, x.location.y, x.location.z);
      if (v.length === 1) { parts.point(colour, flat[0], flat[1], flat[2]); return true; }
      item.length += parts.polyline(colour, flat, e.isClosed);
      return true;
    }
    default: { // 2D polyline, at its elevation
      const v = drawnVertices(e);
      return drawFlatPolyline(e, v, e.elevation || v[0]?.location.z || 0, m, item, colour, env);
    }
  }
}

/** Why an item with a solid that has a volume in the drawing has none here: never a guess instead. */
const UNREAD = 'a face of its solid could not be read for certain';

/**
 * A 3D solid, region or body: its ACIS data (acis.js) meshed (acismesh.js), to 1 mm as inserted.
 * Its faces that could not be meshed are counted; a closed solid adds its volume to the item's,
 * one that is not closed leaves the item without; unread: because a face could not be read for certain.
 * faceMissing: one of its faces is not drawn, so the item's surface is not all there.
 */
function drawSolid(e, ctx, item, colour, env) {
  const drew = meshSolid(e, ctx, item, colour, env);
  if (!drew) { item.volumeOpen = item.faceMissing = true; item.unread ||= e.objectName !== 'REGION'; }
  return drew;
}

function meshSolid(e, ctx, item, colour, env) {
  let data = null;
  try { data = e.isBinaryAcisData ? e.acisData : (e.getAcisText?.() ?? e.acisData); } catch { data = null; }
  if (!data?.length) return false;
  let m, mesh;
  try {
    const body = readAcis(data);
    m = body.transform ? mul(ctx.m, body.transform) : ctx.m;
    mesh = meshAcis(body, { sag: env.sag / (stretchOf(m) || 1) });
  } catch { return false; }
  for (const [kind, n] of Object.entries(mesh.skipped)) env.skip(kind, n);
  if (!mesh.tri.length) return false;
  const t = item.parts.part(colour.rgb, colour.fg).tri;
  const flat = transformFlat(m, mesh.tri);
  const det = det3(m);
  // mirrored (a block inserted with a negative scale): each triangle turned back to face out
  if (det < 0) for (let i = 0; i < flat.length; i += 9) for (let k = 0; k < 3; k++) [flat[i + 3 + k], flat[i + 6 + k]] = [flat[i + 6 + k], flat[i + 3 + k]];
  for (let i = 0; i < flat.length; i++) t.push(flat[i]);
  if (Object.keys(mesh.skipped).length) item.faceMissing = true;
  if (e.objectName !== 'REGION' && (!mesh.sure || Object.keys(mesh.skipped).length)) item.unread = true;
  if (mesh.closed && mesh.sure && e.objectName !== 'REGION') {
    item.volume = (item.volume ?? 0) + Math.abs(((volume6(mesh.tri) + mesh.bulge6) / 6) * det);
    item.solidTris = (item.solidTris ?? 0) + flat.length;
  } else item.volumeOpen = true;
  return true;
}

/** How a row-major 4×4 matrix scales volumes. */
const det3 = (m) => m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]);

/** How much a transform lengthens the one of its axes it lengthens most. */
const stretchOf = (m) => Math.max(Math.hypot(m[0], m[4], m[8]), Math.hypot(m[1], m[5], m[9]), Math.hypot(m[2], m[6], m[10]));

const MAX_DEPTH = 16;

/**
 * A block insert: its block's entities through the insert's transform (rows and columns too).
 * Those on a layer of their own that is switched off or frozen are left out (env.leftOff says
 * there were some), unless ctx.off.
 */
function drawInsert(e, ctx, item, colour, env) {
  const block = e.block;
  if (!block || ctx.depth >= MAX_DEPTH) return false;
  const flags = Number(block.blockFlags ?? block.blockEntity?.flags ?? 0);
  if (flags & 12) {
    if (!env.notedXrefs.has(block.name)) {
      env.notedXrefs.add(block.name);
      env.notes.push(`Xref "${block.name}" is not in the drawing: open it as a file of its own`);
    }
    return false;
  }
  const base = block.blockEntity?.basePoint ?? { x: 0, y: 0, z: 0 };
  const ins = e.insertPoint ?? { x: 0, y: 0, z: 0 };
  const sx = e.xScale || 1, sy = e.yScale || 1, sz = e.zScale || 1;
  const placeOf = (dx, dy) => mul(
    mul(mul(ocs(e.normal), translation(ins.x, ins.y, ins.z ?? 0)), mul(rotationZ(e.rotation ?? 0), translation(dx, dy, 0))),
    mul(scaling(sx, sy, sz), translation(-base.x, -base.y, -(base.z ?? 0))),
  );
  const rows = Math.max(1, e.rowCount || 1), cols = Math.max(1, e.columnCount || 1);
  const layer = layerFor(e, ctx, env);
  let drew = false;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const sub = {
        m: mul(ctx.m, placeOf(c * (e.columnSpacing || 0), r * (e.rowSpacing || 0))),
        layer, colour, depth: ctx.depth + 1, inBlock: true, off: ctx.off,
      };
      for (const x of iter(block.entities)) {
        if (x.isInvisible || x.objectName === 'ATTDEF') continue;
        // (one on layer 0 is on the insert's: that one's switch is the Element's)
        const l = env.layerByName.get(x.layer?.name);
        if (l && (!l.on || l.frozen) && l.name !== '0' && !ctx.off) { env.leftOff = true; continue; }
        if (isCustom(x)) {
          for (const it of customItems(x, sub, env)) {
            if (it.hidden && it.layer !== layer?.name && !ctx.off) { env.leftOff = true; continue; }
            for (const p of it.parts) mergePart(item.parts, p);
            item.length += it.length ?? 0;
            drew = true;
          }
          continue;
        }
        if (tryDraw(x, sub, item, env)) drew = true;
        else env.skip(kindOf(x));
      }
    }
  }
  return drew;
}

function mergePart(parts, p) {
  const into = parts.part(p.rgb, p.fg);
  for (const k of ['tri', 'seg', 'pts']) for (const v of p[k]) into[k].push(v);
}
