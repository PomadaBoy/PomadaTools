// Reads a drawing (.dwg or .dxf) with acad-ts and walks its model space into items: one per
// entity, a block insert one item with everything in its block, a Civil 3D object one item for
// each layer its parts are drawn on (civil.js). An item has its layer, kind, colours and geometry
// in the drawing's world coordinates (doubles, in the drawing's units): triangles, line segments
// and points (geom.js Parts). What is not read is counted by kind. Pure: testable in Node.
import { IDENTITY, mul, translation, scaling, rotationZ, ocs, pushPoint, arcPoints, bulgePoints, Parts, hex } from './geom.js';
import { customItems } from './civil.js';
import { readAcis } from './acis.js';
import { meshAcis, volume6 } from './acismesh.js';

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
 * Reads the drawing. acad: the acad-ts module. Civil 3D and other custom objects are kept, with
 * the shapes AutoCAD saved with them (proxy graphics). Throws on a file that is not a drawing.
 */
export function readDrawing(acad, bytes, notify = () => {}) {
  const format = formatOf(bytes);
  if (!format) throw new Error('not a DWG or DXF file');
  if (format === 'dxf') fixDxfReading(acad);
  const cfg = format === 'dwg' ? new acad.DwgReaderConfiguration() : new acad.DxfReaderConfiguration();
  cfg.ignoreProxyGraphics = false;
  cfg.keepUnknownEntities = true;
  cfg.failsafe = true;
  const doc = format === 'dwg'
    ? acad.DwgReader.readFromStreamWithConfig(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), cfg, notify)
    : acad.DxfReader.readFromStreamWithConfig(bytes, cfg, notify);
  return { doc, format };
}

/**
 * Two things acad-ts 3.10 gets wrong reading a DXF, put right before it reads one:
 * - it reads a point one coordinate at a time into the point a property already holds, and every
 *   block starts with one shared zero point as its base point, so each block got the base point
 *   read last: the property gets a point of its own before a coordinate is written;
 * - it reads a 16-bit number without its sign (-5 as 65531), so a layer switched off (its colour
 *   negative) came back on: a negative number stays negative.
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
}

const iter = (c) => (c && typeof c[Symbol.iterator] === 'function' ? c : []);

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
 * parts: [{ rgb, fg, tri, seg, pts }], length, elevation?, attributes?, volume? (closed solids'
 * only, in drawing units) }. options: { unitlessMetres }: a unit's metres, without units.
 */
export function walkDrawing(doc, { unitlessMetres = 1 } = {}) {
  const env = drawingEnv(doc, { unitlessMetres });
  const { layers, layerByName, skipped, notes } = env;
  const skip = env.skip;
  const items = [];

  for (const e of iter(doc.modelSpace?.entities)) {
    if (e.isInvisible) continue;
    const layer = layerByName.get(e.layer?.name) ?? null;
    const hidden = !!layer && (!layer.on || layer.frozen);
    if (isCustom(e)) {
      for (const it of customItems(e, MODEL, env)) items.push({ ...it, hidden: it.hidden || hidden });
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
    if (!draw(e, MODEL, item, env)) {
      skip(kind);
      continue;
    }
    item.parts = item.parts.list();
    if (!item.parts.length) continue;
    // a volume only when all its faces are closed solids'
    const tris = item.parts.reduce((n, p) => n + p.tri.length, 0);
    if (!(item.volume > 0) || item.volumeOpen || tris !== item.solidTris) delete item.volume;
    delete item.volumeOpen; delete item.solidTris;
    items.push(item);
  }
  const units = { insUnits: Number(doc.header?.insUnits ?? 0), name: UNIT_NAMES[Number(doc.header?.insUnits ?? 0)] ?? 'unitless' };
  return { items, skipped, notes, layers: layers.map(({ layer, ...l }) => l), units };
}

/** Model space's context: no transform, no insert's layer or colour. */
export const MODEL = Object.freeze({ m: IDENTITY, layer: null, colour: null, depth: 0, inBlock: false });

/**
 * What the walk and civil.js share: the layers (in the drawing's order, and by name), what was
 * skipped and noted, the colour index's colours, and how layers and colours resolve, and how far
 * a solid's triangles may stray from its faces (sag, 1 mm in the drawing's units).
 */
export function drawingEnv(doc, { unitlessMetres = 1 } = {}) {
  const layers = layerTable(doc);
  const skipped = {};
  // the AutoCAD colour index's colours, from acad-ts (for the colours in Civil 3D objects' shapes)
  const Color = layers[0]?.layer?.color?.constructor;
  const insUnits = Number(doc.header?.insUnits ?? 0);
  const metres = insUnits === 0 ? unitlessMetres : (UNIT_METRES[insUnits] ?? 1);
  return {
    doc, layers, layerByName: new Map(layers.map((l) => [l.name, l])), skipped, notes: [], notedXrefs: new Set(),
    sag: 0.001 / metres,
    skip: (kind, n = 1) => { skipped[kind] = (skipped[kind] ?? 0) + n; },
    aci: (i) => (Color?.getIndexRGB ? Color.getIndexRGB(i).slice(0, 3) : [255, 255, 255]),
    layerFor, entityColour,
  };
}

/** Civil 3D, AEC and other objects of programs built on AutoCAD, and proxies. */
const isCustom = (e) => e.objectType === 0 || e.objectType === -999 || e.objectName === 'ACAD_PROXY_ENTITY';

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
      const flat2 = arcPoints(e.center.x, e.center.y, e.radius, full ? 0 : e.startAngle, sweep);
      const flat = [];
      const o = mul(m, ocs(e.normal));
      for (let i = 0; i < flat2.length; i += 2) pushPoint(flat, o, flat2[i], flat2[i + 1], e.center.z ?? 0);
      item.length += parts.polyline(colour, flat, false);
      return true;
    }
    case 'ELLIPSE': {
      const c = e.center, M = e.majorAxisEndPoint, ratio = e.radiusRatio;
      const n = e.normal ?? { x: 0, y: 0, z: 1 };
      const minor = [(n.y * M.z - n.z * M.y) * ratio, (n.z * M.x - n.x * M.z) * ratio, (n.x * M.y - n.y * M.x) * ratio];
      let t0 = e.startParameter ?? 0, t1 = e.endParameter ?? Math.PI * 2;
      if (t1 <= t0) t1 += Math.PI * 2;
      const k = Math.max(8, Math.ceil(((t1 - t0) / (Math.PI * 2)) * 64));
      const flat = [];
      for (let i = 0; i <= k; i++) {
        const t = t0 + ((t1 - t0) * i) / k, a = Math.cos(t), b = Math.sin(t);
        flat.push(c.x + a * M.x + b * minor[0], c.y + a * M.y + b * minor[1], c.z + a * M.z + b * minor[2]);
      }
      line(flat);
      return true;
    }
    case 'SPLINE': {
      const n = Math.min(512, Math.max(16, (e.controlPoints?.length ?? 0) * 8, (e.fitPoints?.length ?? 0) * 4));
      let points = null;
      try {
        const r = e.tryPolygonalVertexes ? e.tryPolygonalVertexes(n) : { success: true, points: e.polygonalVertexes(n) };
        if (r?.success) points = r.points;
      } catch { points = null; }
      points ??= e.fitPoints?.length ? e.fitPoints : e.controlPoints;
      if (!points?.length) return false;
      line(pts(points));
      return true;
    }
    case 'LWPOLYLINE': {
      const v = e.vertices ?? [];
      if (!v.length) return false;
      const z = e.elevation ?? 0;
      const flat2 = [v[0].location.x, v[0].location.y];
      const n = v.length, closed = e.isClosed;
      for (let i = 0; i < n - 1 + (closed ? 1 : 0); i++) {
        const a = v[i].location, b = v[(i + 1) % n].location;
        flat2.push(...bulgePoints(a.x, a.y, b.x, b.y, v[i].bulge));
      }
      const flat = [];
      const o = mul(m, ocs(e.normal));
      for (let i = 0; i < flat2.length; i += 2) pushPoint(flat, o, flat2[i], flat2[i + 1], z);
      if (n === 1) { parts.point(colour, flat[0], flat[1], flat[2]); return true; }
      item.length += parts.polyline(colour, flat, false);
      if (isFlat(e.normal)) item.elevation = z;
      return true;
    }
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
    default: { // 2D polyline: in its plane at its elevation, with bulges
      const v = drawnVertices(e);
      if (!v.length) return false;
      const z = e.elevation || v[0].location.z || 0;
      const n = v.length, closed = e.isClosed;
      const flat2 = [v[0].location.x, v[0].location.y];
      for (let i = 0; i < n - 1 + (closed ? 1 : 0); i++) {
        const a = v[i].location, b = v[(i + 1) % n].location;
        flat2.push(...bulgePoints(a.x, a.y, b.x, b.y, v[i].bulge));
      }
      const flat = [];
      const o = mul(m, ocs(e.normal));
      for (let i = 0; i < flat2.length; i += 2) pushPoint(flat, o, flat2[i], flat2[i + 1], z);
      if (n === 1) { parts.point(colour, flat[0], flat[1], flat[2]); return true; }
      item.length += parts.polyline(colour, flat, false);
      if (isFlat(e.normal)) item.elevation = z;
      return true;
    }
  }
}

/**
 * A 3D solid, region or body: its ACIS data (acis.js) meshed (acismesh.js). Its faces that
 * could not be meshed are counted; a closed solid adds its volume to the item's.
 */
function drawSolid(e, ctx, item, colour, env) {
  let data = null;
  try { data = e.isBinaryAcisData ? e.acisData : (e.getAcisText?.() ?? e.acisData); } catch { data = null; }
  if (!data?.length) return false;
  let body, mesh;
  try {
    body = readAcis(data);
    mesh = meshAcis(body, { sag: env.sag });
  } catch { return false; }
  for (const [kind, n] of Object.entries(mesh.skipped)) env.skip(kind, n);
  if (!mesh.tri.length) return false;
  const m = body.transform ? mul(ctx.m, body.transform) : ctx.m;
  const t = item.parts.part(colour.rgb, colour.fg).tri;
  const flat = transformFlat(m, mesh.tri);
  const det = det3(m);
  // mirrored (a block inserted with a negative scale): each triangle turned back to face out
  if (det < 0) for (let i = 0; i < flat.length; i += 9) for (let k = 0; k < 3; k++) [flat[i + 3 + k], flat[i + 6 + k]] = [flat[i + 6 + k], flat[i + 3 + k]];
  for (let i = 0; i < flat.length; i++) t.push(flat[i]);
  if (mesh.closed && e.objectName !== 'REGION') {
    item.volume = (item.volume ?? 0) + Math.abs(((volume6(mesh.tri) + mesh.bulge6) / 6) * det);
    item.solidTris = (item.solidTris ?? 0) + flat.length;
  } else item.volumeOpen = true;
  return true;
}

/** How a row-major 4×4 matrix scales volumes. */
const det3 = (m) => m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]);

const MAX_DEPTH = 16;

/** A block insert: its block's entities through the insert's transform (rows and columns too). */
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
        layer, colour, depth: ctx.depth + 1, inBlock: true,
      };
      for (const x of iter(block.entities)) {
        if (x.isInvisible || x.objectName === 'ATTDEF') continue;
        const l = layerFor(x, sub, env);
        if (l && (!l.on || l.frozen) && l.name !== '0') continue;
        if (isCustom(x)) {
          for (const it of customItems(x, sub, env)) {
            for (const p of it.parts) mergePart(item.parts, p);
            item.length += it.length ?? 0;
            drew = true;
          }
          continue;
        }
        if (draw(x, sub, item, env)) drew = true;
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
