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
import { unitFactors, unitFactor, readValue, numberOf, QUANTITIES } from './units.js';
import { writeGlb } from './glbwrite.js';

const clamp01 = (x) => Math.min(1, Math.max(0, Number(x) || 0));
const hex = (rgb) => rgb.map((c) => c.toString(16).padStart(2, '0')).join('');

/** Six times the signed volume of a closed triangle mesh, in doubles. */
export function signedVolume6(p, ix) {
  let v = 0;
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    const ax = p[a], ay = p[a + 1], az = p[a + 2], bx = p[b], by = p[b + 1], bz = p[b + 2], cx = p[c], cy = p[c + 1], cz = p[c + 2];
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return v;
}

/** Determinant of the 3×3 part of a column-major 4×4 matrix: how it scales volumes. */
export const det3 = (m) => m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);

/**
 * Converts an IFC file. read(offset, size) -> Uint8Array; onProgress(text).
 * Returns { glb: Uint8Array, stats }.
 */
export function convertIfc(api, W, { read, name = 'IFC model', onProgress = () => {} }) {
  onProgress('Reading the file…');
  const id = api.OpenModelFromCallback(read, { COORDINATE_TO_ORIGIN: true });
  if (id < 0) throw new Error('web-ifc could not open this file');
  try {
    return convertOpen(api, W, id, name, onProgress);
  } finally {
    api.CloseModel(id);
  }
}

function convertOpen(api, W, id, name, onProgress) {
  const line = (eid) => {
    if (eid == null) return null;
    try { return api.GetLine(id, eid); } catch { return null; }
  };
  const idsOf = (type) => {
    if (type == null) return [];
    let v;
    try { v = api.GetLineIDsWithType(id, type); } catch { return []; }
    const out = new Array(v.size());
    for (let i = 0; i < out.length; i++) out[i] = v.get(i);
    return out;
  };
  const ref = (r) => (r && typeof r === 'object' && r.type === 5 && typeof r.value === 'number' ? r.value : null);
  const refs = (list) => (Array.isArray(list) ? list.map(ref).filter((x) => x != null) : ref(list) != null ? [ref(list)] : []);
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

  // ---- geometry: one part per placed geometry; a geometry used again is kept once ----
  onProgress('Reading the geometry…');
  const elements = new Map();            // expressID -> { id, parts }
  const geometries = [], geoIndex = new Map(), volume6 = [];
  let count = 0, placed = 0;
  api.StreamAllMeshes(id, (mesh) => {
    const pgs = mesh.geometries;
    let e = elements.get(mesh.expressID);
    if (!e) { e = { id: mesh.expressID, parts: [] }; elements.set(mesh.expressID, e); }
    for (let i = 0; i < pgs.size(); i++) {
      const pg = pgs.get(i);
      let gi = geoIndex.get(pg.geometryExpressID);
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
        gi = geometries.push({ positions, normals, indices }) - 1;
        geoIndex.set(pg.geometryExpressID, gi);
        volume6[gi] = signedVolume6(positions, indices);
      }
      const c = pg.color;
      e.parts.push({
        geometry: gi, rgb: [c.x, c.y, c.z].map((x) => Math.round(clamp01(x) * 255)), alpha: clamp01(c.w),
        matrix: Array.from(pg.flatTransformation),
      });
      placed++;
    }
    if (++count % 2000 === 0) onProgress(`Reading the geometry: ${count.toLocaleString('en')} elements…`);
  });
  for (const [eid, e] of elements) if (!e.parts.length) elements.delete(eid);

  // ---- property and quantity sets, read once each ----
  onProgress('Reading the properties…');
  const setCache = new Map();
  function readSet(pid) {
    if (setCache.has(pid)) return setCache.get(pid);
    const ps = line(pid);
    const setName = text(ps?.Name) ?? classOf(ps) ?? 'Properties';
    const values = [];
    const addProp = (p, prefix) => {
      const cls = classOf(p);
      const propName = `${prefix}${text(p?.Name) ?? '?'}`;
      if (cls === 'IfcPropertySingleValue') {
        const unit = line(ref(p.Unit));
        const r = readValue(p.NominalValue, unit ? { ...factors, [unit.UnitType?.value]: unitFactor(unit, line) } : factors);
        values.push([propName, r.text, r.number]);
      } else if (cls === 'IfcPropertyEnumeratedValue') {
        values.push([propName, readValue(p.EnumerationValues ?? [], factors).text]);
      } else if (cls === 'IfcPropertyListValue') {
        values.push([propName, readValue(p.ListValues ?? [], factors).text]);
      } else if (cls === 'IfcPropertyBoundedValue') {
        const lo = readValue(p.LowerBoundValue, factors), hi = readValue(p.UpperBoundValue, factors);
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
        const r = readValue(q[spec[0]], factors, spec[1]);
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

  const setsOf = new Map();               // element -> property set ids
  for (const rid of idsOf(W.IFCRELDEFINESBYPROPERTIES)) {
    const rel = line(rid);
    const defs = refs(rel?.RelatingPropertyDefinition);
    for (const oid of refs(rel?.RelatedObjects)) {
      if (!elements.has(oid)) continue;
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
        const rank = k === 'NetVolume' ? 0 : k === 'GrossVolume' ? 1 : 2;
        if (!ifcVolume || rank < ifcVolume.rank) ifcVolume = { rank, v: n };
      }
    }
    if (ifcVolume) {
      d.volume_m3 = ifcVolume.v;
      d.volumeSource = 'IFC';
    } else {
      let v6 = 0;
      for (const p of e.parts) v6 += volume6[p.geometry] * det3(p.matrix);
      const v = Math.abs(v6) / 6;
      if (v > 0) { d.volume_m3 = v; d.volumeSource = 'computed'; computed++; }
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

  // ---- where it is: web-ifc moved it near the origin (COORDINATE_TO_ORIGIN); this puts it back ----
  const coord = Array.from(api.GetCoordinationMatrix(id));
  // glTF (x, y, z) -> world (x - tx, -(z - tz), y - ty): as the Revit exporter's offset (geom.js toRevit)
  const revitOffsetMetres = [-coord[12], coord[14], -coord[13]];
  const rootExtras = {
    source: 'IFC', document: name, schema, application: application ?? undefined,
    units: 'm', upAxis: 'Y', elementCount: out.length, revitOffsetMetres,
  };
  const survey = surveyOf(idsOf(W.IFCMAPCONVERSION).map(line)[0], line, text, factors, descriptions);
  if (survey) rootExtras.sharedCoordinates = survey;
  rootExtras.types = types;
  rootExtras.spatial = spatial;

  const { glb, stats } = writeGlb({ name, rootExtras, elements: out, geometries, materials });
  return {
    glb,
    stats: { ...stats, schema, application, products: out.length, geometries: geometries.length, placed, computedVolumes: computed, survey: survey?.from ?? null },
  };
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
