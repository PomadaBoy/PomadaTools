// Civil 3D objects, and any other object of a program built on AutoCAD, read through the shapes
// AutoCAD saved with them (their proxy graphics): what the object's style drew when the drawing
// was saved. A Civil 3D surface shown as triangles comes as a mesh; one shown as contours as its
// contours. Each part of such an object names its own layer (a surface's triangles on one, its
// border on another), so an object becomes one item for each layer it is drawn on.
// Civil 3D's annotation (section and profile views, bands, labels, sheets, tables, quantity
// take-off sections) is 2D drawing in plan, often far from the model: skipped, counted.
// Pure: testable in Node.
import { mul, pushPoint, arc3d, arcAxes, arcLength, reachOf, turned, circleThrough, ocs, Parts, hex } from './geom.js';

// proxy graphics record types (acad-ts GraphicsType)
const G = {
  CIRCLE: 2, CIRCLE_3PT: 3, ARC: 4, ARC_3PT: 5, POLYLINE: 6, POLYGON: 7, MESH: 8, SHELL: 9,
  COLOUR: 14, LAYER: 16, TRUE_COLOUR: 22, PUSH: 29, PUSH2: 30, POP: 31, POLYLINE_NORMAL: 32,
};

const TEXTS = new Set([10, 11, 36, 38]);
const SHAPES = { [G.CIRCLE]: 1, [G.CIRCLE_3PT]: 1, [G.ARC]: 1, [G.ARC_3PT]: 1, [G.POLYGON]: 1, [G.MESH]: 1, [G.SHELL]: 1, [G.POLYLINE_NORMAL]: 1 };

const NAMES = {
  TIN_SURFACE: 'TIN surface', GRID_SURFACE: 'Grid surface', TIN_VOLUME_SURFACE: 'TIN volume surface',
  GRID_VOLUME_SURFACE: 'Grid volume surface', COGO_POINT: 'COGO point', FEATURE_LINE: 'Feature line',
  ALIGNMENT: 'Alignment', SAMPLE_LINE: 'Sample line', SAMPLE_LINE_GROUP: 'Sample line group', CORRIDOR: 'Corridor',
  PIPE: 'Pipe', STRUCTURE: 'Structure', PRESSURE_PIPE: 'Pressure pipe', PRESSURE_FITTING: 'Pressure fitting',
  PRESSURE_APPURTENANCE: 'Pressure appurtenance', SURVEY_FIGURE: 'Survey figure', PARCEL_SEGMENT: 'Parcel segment',
  GRAPH_SECTION_VIEW: 'Section view', GRAPH_PROFILE_VIEW: 'Profile view', SECTION: 'Section', PROFILE: 'Profile',
  SHEET: 'Sheet', QUANTITY_TAKEOFF_MATERIAL_SECTION: 'Material section',
};

/** The readable kind of a custom object: AECC_TIN_SURFACE -> "TIN surface". */
export function customKind(objectName) {
  const n = String(objectName ?? 'ACAD_PROXY_ENTITY');
  if (n === 'ACAD_PROXY_ENTITY') return 'Proxy entity';
  const bare = n.replace(/^(AECC|AEC|AECB|ACPP|ACPI|AVE|AST)_/, '');
  if (NAMES[bare]) return NAMES[bare];
  const words = bare.toLowerCase().replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The program an object comes from, its Family. */
export function familyOf(objectName) {
  const n = String(objectName ?? '');
  if (n.startsWith('AECC_')) return 'Civil 3D';
  if (/^AEC[B]?_/.test(n)) return 'AutoCAD Architecture';
  if (/^(ACPP|ACPI)/.test(n)) return 'Plant 3D';
  return 'Custom object';
}

const ANNOTATION = [
  /^AECC_GRAPH_/, /VIEW/, /LABEL/, /BAND/, /TABLE/, /LEGEND/, /NOTE/, /^AECC_SHEET/, /^AECC_MATCH_?LINE/,
  /^AECC_QUANTITY_TAKEOFF/, /^AECC_SECTION(_|$)/, /^AECC_PROFILE(_|$)/, /^AECC_MASS_HAUL/, /^AECC_(SUB)?ASSEMBLY/,
];
/** Civil 3D annotation: 2D drawing in plan, skipped. */
export const isAnnotation = (objectName) => String(objectName ?? '').startsWith('AECC_') && ANNOTATION.some((re) => re.test(objectName));

/**
 * What stands in for an object in a drawing saved without its shapes (PROXYGRAPHICS off): 'name',
 * a frame round its class name at 0,0, or 'box', its extents' twelve edges and the name; null for
 * an object with shapes (those name their layer first).
 */
function standIn(shapes) {
  const lines = [];
  let named = false;
  for (const g of shapes) {
    if (g.graphicsType === G.POLYLINE) lines.push(g.points?.length);
    else if (TEXTS.has(g.graphicsType)) named = true;
    else if (g.graphicsType in SHAPES || g.graphicsType === G.LAYER) return null;
  }
  if (!named) return null;
  const like = lines.join();
  return like === '5' ? 'name' : like === '5,5,2,2,2,2' ? 'box' : null;
}

const isSurface = (kind) => /surface/i.test(kind);

/** The proxy graphics' 4×4 (AcGeMatrix3d, row-major) as our transform. */
const matrixOf = (m) => [m.m00, m.m01, m.m02, m.m03, m.m10, m.m11, m.m12, m.m13, m.m20, m.m21, m.m22, m.m23, m.m30 ?? 0, m.m31 ?? 0, m.m32 ?? 0, m.m33 ?? 1];

/** The number a shape's record holds: acad-ts leaves a true colour's in its bytes. */
const numberOf = (g) => (g.value ?? new DataView(g.data.buffer, g.data.byteOffset, g.data.byteLength).getUint32(0, true)) >>> 0;

/** An AcCmEntityColor (SubentTrueColor): 0xC0 by layer, 0xC1 by block, 0xC2 RGB, 0xC3 an index. */
function trueColour(v) {
  const method = (v >>> 24) & 0xff;
  if (method === 0xc2) return { rgb: [(v >>> 16) & 255, (v >>> 8) & 255, v & 255] };
  if (method === 0xc3) return { index: v & 0xff };
  if (method === 0xc1) return { index: 0 };
  return { index: 256 };
}

/**
 * The items of a custom object e, in world coordinates through ctx.m. env (read.js): layers (in
 * the drawing's order), skip(kind), notes, aci(index) -> rgb, layerFor, entityColour. Returns
 * [] for one that is skipped or has no shapes saved (counted).
 */
export function customItems(e, ctx, env) {
  const name = e.objectName ?? 'ACAD_PROXY_ENTITY';
  const kind = customKind(name);
  if (isAnnotation(name)) {
    env.skip(kind);
    return [];
  }
  const instead = standIn(e.proxyGeometries ?? []);
  if (instead) env.standIns++;
  if (instead === 'name') {
    env.skip(`${kind}, saved without shapes`);
    return [];
  }
  const handle = hex(e.handle);
  const own = env.layerFor(e, ctx, env);
  const objectColour = env.entityColour(e, ctx, env);
  let layer = own;
  let spec = { index: 256 }; // the colour set by the shapes: by layer until they say
  const colour = () => {
    if (spec.rgb) return { rgb: spec.rgb, fg: false };
    const i = spec.index;
    if (i === 256) return layer ? { rgb: layer.rgb, fg: layer.fg } : objectColour;
    if (i === 0) return objectColour;
    if (i === 7 || i < 0 || i > 255) return { rgb: [255, 255, 255], fg: true };
    return { rgb: env.aci(i), fg: false };
  };
  const byLayer = new Map();
  const target = () => {
    const key = layer?.name ?? '0';
    let t = byLayer.get(key);
    if (!t) byLayer.set(key, (t = { layer, parts: new Parts(), length: 0, mesh: false }));
    return t;
  };
  let m = ctx.m;
  const stack = [];
  const world = (list) => {
    const out = [];
    for (const p of list) pushPoint(out, m, p.x, p.y, p.z);
    return out;
  };

  /** Draws one shape, or takes what it sets for those after it. */
  const shape = (g) => {
    switch (g.graphicsType) {
      case G.LAYER: layer = env.layers[g.value] ?? own; break;
      case G.COLOUR: spec = { index: g.value }; break;
      case G.TRUE_COLOUR: spec = trueColour(numberOf(g)); break;
      case G.PUSH: case G.PUSH2: stack.push(m); m = mul(m, matrixOf(g.matrix)); break;
      case G.POP: m = stack.pop() ?? ctx.m; break;
      case G.POLYLINE: case G.POLYGON: case G.POLYLINE_NORMAL: {
        if (!g.points?.length) break;
        const t = target();
        if (g.points.length === 1) {
          const p = world(g.points);
          t.parts.point(colour(), p[0], p[1], p[2]);
        } else t.length += t.parts.polyline(colour(), world(g.points), g.graphicsType === G.POLYGON);
        break;
      }
      case G.SHELL: {
        const v = world(g.vertices ?? []);
        const t = target();
        const c = colour();
        const holes = new Set(g.holes ?? []);
        g.faces?.forEach((f, i) => {
          if (holes.has(i) || f.length < 3) return;
          const flat = [];
          for (const k of f) if (k >= 0 && k * 3 < v.length) flat.push(v[k * 3], v[k * 3 + 1], v[k * 3 + 2]);
          t.parts.polygon(c, flat);
        });
        t.mesh = true;
        break;
      }
      case G.MESH: {
        const R = g.rowCount, C = g.columnCount;
        const v = g.vertices ?? [];
        if (!(R >= 2 && C >= 2) || v.length < R * C) break;
        const t = target();
        const c = colour();
        for (let r = 0; r < R - 1; r++) {
          for (let k = 0; k < C - 1; k++) t.parts.polygon(c, world([v[r * C + k], v[(r + 1) * C + k], v[(r + 1) * C + k + 1], v[r * C + k + 1]]));
        }
        t.mesh = true;
        break;
      }
      case G.CIRCLE: case G.ARC: {
        const n = g.normal ?? { x: 0, y: 0, z: 1 };
        const o = ocs(n);
        const start = g.graphicsType === G.ARC ? [g.startVectorDirection.x, g.startVectorDirection.y, g.startVectorDirection.z] : [o[0], o[4], o[8]];
        const sweep = g.graphicsType === G.ARC ? g.sweepAngle : Math.PI * 2;
        addArc([g.center.x, g.center.y, g.center.z], [n.x, n.y, n.z], g.radius, start, sweep);
        break;
      }
      case G.CIRCLE_3PT: case G.ARC_3PT: {
        const c = circleThrough(g.point1, g.point2, g.point3);
        if (!c) break;
        addArc(c.centre, c.normal, c.radius, c.start, g.graphicsType === G.CIRCLE_3PT ? Math.PI * 2 : c.sweep);
        break;
      }
      default: break; // text, extents, markers, clips: not drawn
    }
  };
  for (const g of e.proxyGeometries ?? []) {
    try { shape(g); } catch {
      // cut short, in a damaged file; after a transform the rest of the object has no known place
      env.skip(`${kind}, a damaged shape`);
      if (g.graphicsType === G.PUSH || g.graphicsType === G.PUSH2) break;
    }
  }
  function addArc(centre, normal, radius, start, sweep) {
    const [x, y] = arcAxes(normal, start).map((a) => turned(m, a)), stretch = reachOf(x, y);
    const local = arc3d(centre, normal, radius, start, sweep, env.sagOf(radius * stretch, sweep) / stretch), out = [];
    for (let i = 0; i < local.length; i += 3) pushPoint(out, m, local[i], local[i + 1], local[i + 2]);
    const t = target();
    t.parts.polyline(colour(), out, false);
    t.length += radius * arcLength(x, y, 0, sweep);
  }

  const items = [];
  let mesh = false;
  for (const [layerName, t] of byLayer) {
    const parts = t.parts.list();
    if (!parts.length) continue;
    mesh ||= t.mesh;
    items.push({
      handle, key: `${handle}:${layerName}`, kind, name: `${kind} ${handle}`, layer: layerName, family: familyOf(name),
      hidden: !!t.layer && (!t.layer.on || t.layer.frozen), parts, length: t.length,
    });
  }
  if (!items.length) env.skip(`${kind}, saved without shapes`);
  else if (isSurface(kind) && !mesh && !ctx.inBlock && !instead) {
    env.notes.push(`${kind} ${handle}: contours only. Give it a style that shows triangles in Civil 3D and save the drawing again to see it as a surface.`);
  }
  return items;
}
