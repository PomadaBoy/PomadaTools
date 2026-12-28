// A drawing (.dwg or .dxf) to a .glb in the viewer's format (ifc/glbwrite.js), the way the IFC
// converter does it: a root node with the drawing's info, one node per Category (the layer),
// one per Element (an entity; a block insert; a Civil 3D object once per layer it is drawn on).
// Triangles become meshes, lines and points glTF line and point primitives.
//
// Coordinates: the drawing's world (x East, y North, z up) in metres, minus revitOffsetMetres,
// turned to glTF's Y up as the Revit exporter does: glTF (x, y, z) = (X, Z, −Y). Each Element
// has its own origin, so float32 positions keep their precision in survey coordinates.
// The origin is in the middle of the work: the middle one of the Elements, each way, so a shape
// left far away does not move it (the page draws in float32, and is exact near the origin).
// A drawing with a geolocation, or that lies more than 10 km from its origin, has survey
// coordinates: its root says how they come from its own (sharedCoordinates: the identity, but for
// a geolocation of a local grid), so it is placed by them.
// Pure: testable in Node (acad is the acad-ts module).
import { readDrawing, walkDrawing, geolocationOf, UNIT_METRES } from './read.js';
import { writeGlb, POINTS, LINES } from '../ifc/glbwrite.js';
import { solidVolume } from '../ifc/solid.js';
import { solidOf, facingOut, volume } from '../split.js';

/** Units a drawing without units can be read in, to metres. */
export const UNITLESS = { m: 1, cm: 0.01, mm: 0.001, km: 1000, in: 0.0254, ft: 0.3048 };
/** How far from its origin a drawing is taken to be in survey coordinates. */
export const SURVEY_DISTANCE = 10_000;
// beyond these (metres), a shape is taken as a mistake in the drawing, not part of the model
const FAR_PLAN = 1e8, FAR_HEIGHT = 1e6;

// the foreground colour (7) has no colour of its own: dark lines on the light background, a
// light grey for faces; the viewer may change it with the theme (extras.foreground)
const FG_LINE = [64, 64, 64], FG_FACE = [205, 205, 205];

/**
 * Converts a drawing. bytes: its file (Uint8Array). options: { name, unitless ('m' by default),
 * onProgress(text) }. Returns { glb: Uint8Array, stats }.
 */
export function convertDrawing(acad, bytes, { name = 'Drawing', unitless = 'm', onProgress = () => {} } = {}) {
  onProgress('Reading the drawing');
  const { doc, format, damaged } = readDrawing(acad, bytes);
  onProgress('Converting');
  const unitlessMetres = UNITLESS[unitless] ?? 1;
  const walk = walkDrawing(doc, { unitlessMetres });
  const scene = drawingScene(walk, { name, format, unitless, damaged, geolocation: geolocationOf(doc, { unitlessMetres }) });
  onProgress('Writing the model');
  const { glb, stats } = writeGlb(scene);
  return { glb, stats: { ...stats, ...scene.stats } };
}

/**
 * The volume (m³) of an item's faces (metres) when they close: a polyface mesh, as Revit writes its solids
 * into a DWG, a mesh, a block of them; undefined for a surface, a region, a solid with a face left
 * out. Of several bodies each counts, whichever way its faces look, less the hollows: as the
 * Zones cut them (split.js), so an element's Parts add up to it.
 */
function meshVolume(parts) {
  const n = parts.reduce((k, p) => k + p.tri.length, 0);
  if (n < 36) return undefined;   // no body has less than four faces
  const tri = new Float64Array(n);
  let at = 0;
  for (const p of parts) { tri.set(p.tri, at); at += p.tri.length; }
  if (solidVolume(tri, Uint32Array.from({ length: n / 3 }, (_, i) => i)).hole > 1e-9) return undefined;
  const v = volume(facingOut(solidOf([{ positions: tri }])).s);
  return v > 1e-9 ? v : undefined;
}

/** The scene writeGlb writes, from walkDrawing's result. damaged, geolocation: as read.js gives them. */
export function drawingScene(walk, { name, format = 'dwg', unitless = 'm', damaged = 0, geolocation = null }) {
  const insUnits = walk.units.insUnits;
  const scale = insUnits === 0 ? (UNITLESS[unitless] ?? 1) : (UNIT_METRES[insUnits] ?? 1);
  const skipped = { ...walk.skipped };
  const count = (kind, n = 1) => { skipped[kind] = (skipped[kind] ?? 0) + n; };
  if (damaged) count('Damaged, could not be read', damaged);

  // the items in metres, those far outside dropped; the middle of each
  const items = [];
  const middles = [[], [], []];
  for (const it of walk.items) {
    let bad = false;
    const parts = it.parts.map((p) => {
      const out = { ...p };
      for (const k of ['tri', 'seg', 'pts']) {
        const a = p[k];
        const b = new Float64Array(a.length);
        for (let i = 0; i < a.length; i += 3) {
          const x = a[i] * scale, y = a[i + 1] * scale, z = a[i + 2] * scale;
          if (!(Math.abs(x) < FAR_PLAN && Math.abs(y) < FAR_PLAN && Math.abs(z) < FAR_HEIGHT)) bad = true;
          b[i] = x; b[i + 1] = y; b[i + 2] = z;
        }
        out[k] = b;
      }
      return out;
    });
    if (bad) {
      count('Far outside the model');
      continue;
    }
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of parts) {
      for (const a of [p.tri, p.seg, p.pts]) {
        for (let i = 0; i < a.length; i += 3) {
          for (let k = 0; k < 3; k++) { const v = a[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
        }
      }
    }
    for (let k = 0; k < 3; k++) middles[k].push((lo[k] + hi[k]) / 2);
    items.push({
      ...it, parts, length: (it.length ?? 0) * scale, elevation: it.elevation === undefined ? undefined : it.elevation * scale,
      volume: it.volume === undefined ? (it.meshed ? meshVolume(parts) : undefined) : it.volume * scale ** 3,
    });
  }
  const empty = !items.length;
  const centre = middles.map((m) => (empty ? 0 : Math.round(m.sort((a, b) => a - b)[m.length >> 1])));
  const shared = geolocation?.shared;
  const survey = !empty && (!!shared || Math.hypot(centre[0], centre[1]) > SURVEY_DISTANCE);
  const notes = [...walk.notes];
  if (geolocation?.note && !survey) notes.push(geolocation.note);

  // materials, one per colour (the foreground one twice: for lines and for faces)
  const materials = [];
  const materialOf = new Map();
  const material = (p, face) => {
    const rgb = p.fg ? (face ? FG_FACE : FG_LINE) : p.rgb;
    const key = p.fg ? (face ? 'fg-face' : 'fg-line') : rgb.join(',');
    let i = materialOf.get(key);
    if (i === undefined) {
      i = materials.push({
        name: p.fg ? 'Foreground' : `RGB ${rgb.join(' ')}`, rgb, alpha: 1, extras: p.fg ? { foreground: true } : undefined,
      }) - 1;
      materialOf.set(key, i);
    }
    return i;
  };

  const geometries = [];
  const elements = [];
  const layerCount = new Map();
  for (const it of items) {
    // the Element's origin: the lowest corner of its box, in glTF's frame
    const o = elementOrigin(it.parts, centre);
    const parts = [];
    // (a triangle with no area, a line with no length: nothing left of it)
    const add = (p, face, g) => { if (g.positions.length) parts.push({ geometry: geometries.push(g) - 1, material: material(p, face), matrix: at(o) }); };
    for (const p of it.parts) {
      add(p, true, meshGeometry(p.tri, centre, o));
      add(p, false, lineGeometry(p.seg, centre, o, p.curves));
      add(p, false, pointGeometry(p.pts, centre, o));
    }
    if (!parts.length) { count('Without length or area'); continue; }
    layerCount.set(it.layer, (layerCount.get(it.layer) ?? 0) + 1);
    elements.push({ name: it.name, category: it.layer, extras: extrasOf(it), parts });
  }

  const layerInfo = new Map(walk.layers.map((l) => [l.name, l]));
  const layers = [...layerCount].map(([n, count]) => {
    const l = layerInfo.get(n);
    return { name: n, rgb: l && !l.fg ? l.rgb : null, on: l ? l.on : true, frozen: l ? l.frozen : false, elements: count };
  });
  const rootExtras = {
    source: 'DWG', format, document: name, units: 'm', upAxis: 'Y', elementCount: elements.length,
    drawingUnits: walk.units.name, unitScale: scale, revitOffsetMetres: centre, layers,
  };
  if (insUnits === 0) rootExtras.unitless = unitless;
  if (survey) {
    rootExtras.sharedCoordinates = {
      location: 'Drawing coordinates', from: shared ? 'DWG geolocation' : 'DWG coordinates (far from the origin)',
      ...(shared ?? { origin: [0, 0, 0], basisX: [1, 0, 0], basisY: [0, 1, 0], basisZ: [0, 0, 1] }),
    };
  }
  const without = elements.filter((e) => e.extras.noVolume).length;
  if (without) {
    notes.push(without === 1 ? '1 element has no volume: a face of its solid could not be read for certain. In Filter, Volume source finds it.'
      : `${without} elements have no volume: a face of the solid in each could not be read for certain. In Filter, Volume source finds them.`);
  }
  const bare = elements.filter((e) => e.extras.noSurface).length;
  if (bare) {
    notes.push(bare === 1 ? '1 element has no Surface: a face of it is left out. In Filter, Surface source finds it.'
      : `${bare} elements have no Surface: a face of each is left out. In Filter, Surface source finds them.`);
  }
  if (!elements.length) notes.push(damaged ? 'Nothing to show was found in it: the file is damaged.' : 'Nothing to show was found in its model space.');
  if (Object.keys(skipped).length) rootExtras.skipped = skipped;
  if (notes.length) rootExtras.notes = notes;
  return {
    name, rootExtras, elements, geometries, materials, generator: 'PB Viewer drawing import', packed: true,
    stats: { format, layers: layers.length, survey, units: walk.units.name, skipped, notes },
  };
}

/**
 * The Element's metadata, as an IFC element's: its handle is id, its key (the handle, and the
 * layer for a Civil 3D object's part) uniqueId, its layer category, its kind type.
 */
function extrasOf(it) {
  const params = {};
  const numbers = {};
  if (it.block) params['Drawing.Block'] = it.block;
  if (it.length > 0) { params['Drawing.Length'] = `${round(it.length, 3)} m`; numbers['Drawing.Length'] = round(it.length, 6); }
  if (it.elevation !== undefined) { params['Drawing.Elevation'] = `${round(it.elevation, 3)} m`; numbers['Drawing.Elevation'] = round(it.elevation, 6); }
  for (const [tag, value] of Object.entries(it.attributes ?? {})) params[`Attributes.${tag}`] = value;
  // "Set.Property", as an IFC element's (a point would end the set's name early)
  for (const { name, values } of it.propertySets ?? []) {
    for (const [property, value] of values) {
      const key = `${name.replaceAll('.', ' ')}.${property}`;
      params[key] = typeof value === 'number' ? String(round(value, 6)) : value;
      if (typeof value === 'number') numbers[key] = value;
    }
  }
  const extras = { id: it.handle, uniqueId: it.key, category: it.layer, type: it.kind };
  if (it.family) extras.family = it.family;
  if (it.block) extras.block = it.block;
  if (Object.keys(params).length) extras.params = params;
  if (Object.keys(numbers).length) extras.paramNumbers = numbers;
  if (it.hidden) extras.hidden = true;
  // a closed solid's volume, as an IFC element's computed one
  if (it.volume > 0) { extras.volume_m3 = round(it.volume, 6); extras.volumeSource = 'computed'; } else if (it.noVolume) extras.noVolume = it.noVolume;
  if (it.noSurface) extras.noSurface = it.noSurface;
  return extras;
}

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
const at = (o) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, o[0], o[1], o[2], 1];

/** World (metres, Z up) minus the centre, to glTF's Y up. */
function gl(a, i, c) { return [a[i] - c[0], a[i + 2] - c[2], -(a[i + 1] - c[1])]; }

function elementOrigin(parts, c) {
  const o = [Infinity, Infinity, Infinity];
  for (const p of parts) {
    for (const a of [p.tri, p.seg, p.pts]) {
      for (let i = 0; i < a.length; i += 3) {
        const v = gl(a, i, c);
        for (let k = 0; k < 3; k++) if (v[k] < o[k]) o[k] = v[k];
      }
    }
  }
  return o.map((v) => (Number.isFinite(v) ? Math.floor(v * 1000) / 1000 : 0));
}

const keyOf = (x, y, z) => `${Math.round(x * 1e5)},${Math.round(y * 1e5)},${Math.round(z * 1e5)}`;
/** A position in the Element's own frame, to 0.01 mm (no float noise in the .glb's bounds). */
const local = (v, o) => Math.round((v - o) * 1e5) / 1e5;

/**
 * Triangles (flat world xyz) as an indexed mesh, flat shaded: a vertex is shared by the triangles
 * that meet there with the same normal (a plane's or a TIN's faces keep their edges sharp).
 */
export function meshGeometry(tri, c, o) {
  const pos = [], nor = [], idx = [];
  const seen = new Map();
  for (let i = 0; i + 8 < tri.length; i += 9) {
    const a = gl(tri, i, c), b = gl(tri, i + 3, c), d = gl(tri, i + 6, c);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    if (!(l > 1e-12)) continue; // a triangle with no area
    n = n.map((x) => x / l);
    const nk = n.map((x) => Math.round(x * 1000)).join(',');
    for (const p of [a, b, d]) {
      const x = local(p[0], o[0]), y = local(p[1], o[1]), z = local(p[2], o[2]);
      const k = `${keyOf(x, y, z)}|${nk}`;
      let j = seen.get(k);
      if (j === undefined) {
        j = pos.length / 3;
        pos.push(x, y, z);
        nor.push(...n);
        seen.set(k, j);
      }
      idx.push(j);
    }
  }
  return { positions: Float32Array.from(pos), normals: Float32Array.from(nor), indices: Uint32Array.from(idx) };
}

/**
 * Line segments (flat world xyz, two points each) as indexed line segments, ends shared. curves (geom.js Parts): then
 * the points that only draw a curve come last, and curve says how many come before them.
 */
export function lineGeometry(seg, c, o, curves = null) {
  const pos = [], idx = [], own = [];
  const seen = new Map();
  let run = 0;
  /** Whether the e-th end (two a segment) is between two pieces of a curve. */
  const between = (e) => {
    while (run < curves.length && e > 2 * (curves[run] + curves[run + 1]) - 2) run += 2;
    return run < curves.length && e > 2 * curves[run];
  };
  for (let i = 0; i + 5 < seg.length; i += 6) {
    const ends = [gl(seg, i, c), gl(seg, i + 3, c)];
    if (ends[0][0] === ends[1][0] && ends[0][1] === ends[1][1] && ends[0][2] === ends[1][2]) continue;
    for (const p of ends) {
      const x = local(p[0], o[0]), y = local(p[1], o[1]), z = local(p[2], o[2]);
      const k = keyOf(x, y, z);
      let j = seen.get(k);
      if (j === undefined) { j = pos.length / 3; pos.push(x, y, z); seen.set(k, j); }
      if (curves && !between(i / 3 + (p === ends[1] ? 1 : 0))) own[j] = true;
      idx.push(j);
    }
  }
  const g = { positions: Float32Array.from(pos), indices: Uint32Array.from(idx), mode: LINES }, n = pos.length / 3;
  if (!curves) return g;
  const to = new Uint32Array(n);
  let at = 0;
  for (let j = 0; j < n; j++) if (own[j]) to[j] = at++;
  g.curve = at;
  for (let j = 0; j < n; j++) if (!own[j]) to[j] = at++;
  for (let j = 0; j < n; j++) for (let k = 0; k < 3; k++) g.positions[3 * to[j] + k] = pos[3 * j + k];
  for (let i = 0; i < idx.length; i++) g.indices[i] = to[idx[i]];
  return g;
}

export function pointGeometry(pts, c, o) {
  const pos = [];
  for (let i = 0; i + 2 < pts.length; i += 3) {
    const p = gl(pts, i, c);
    pos.push(local(p[0], o[0]), local(p[1], o[1]), local(p[2], o[2]));
  }
  return { positions: Float32Array.from(pos), mode: POINTS };
}
