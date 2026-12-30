// The model tree: each file, then
//   IFC files     their spatial structure, as the file has it (project > site > building >
//                 storey ...), then the elements by IFC class; an assembly (a curtain wall, a
//                 stair) keeps its parts under it; a site or a storey with a shape of its own (a
//                 terrain) holds what is in it like any other, and itself as an element
//   our exports   level (lowest first), then category
//   drawings      layer (.dwg, .dxf: an Element's category is its layer)
// Pure: built from the viewer's element records ({ d, model, box0 }) and the files' records.
//
// node: { key, kind: 'file' | 'space' | 'group' | 'element' | 'axis', label, sub, kids: node[], els: element[], e?, rec }
//   an IFC 4.3 alignment is an 'axis' row under its file (axis: its key in axes.js), with no elements
//   key   stable while the file is in the scene (expanded branches survive a rebuild); an element's by
//         its Element key: two links can hold the same ID
//   els   every element under it, itself included

import { stationName } from './stations.js';
import { axisKeys } from './keys.js';
import { nameOf } from './text.js';

const byText = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
const byLabel = (a, b) => byText(a.label, b.label) || byText(a.e?.d.id ?? '', b.e?.d.id ?? '');

export const NO_LEVEL = '(no level)';
/**
 * The level of a Revit export's Element, by its data: the one the export names; else, as exports made before
 * December 30, 2026 have none for beams and stairs, a beam's Reference Level or a stair's or a ramp's Base Level
 * among its parameters, as the exporter takes them now (not a railing's). null for none ("<None>" is none).
 */
export function levelIn(d) {
  if (d.level) return d.level;
  for (const name of ['Reference Level', ...(/^(stairs|ramps)$/i.test(d.category) ? ['Base Level'] : [])]) {
    const v = String((Object.hasOwn(d.params ?? {}, name) && d.params[name]) || '').trim();
    if (v && !/^(<.*>|none)$/i.test(v)) return v;
  }
  return null;
}
export const OUTSIDE = 'Not in the spatial structure';

// classes of the spatial structure (IFC2x3 to 4.3); anything else in it is an assembly of elements
const SPATIAL = /^Ifc(Project|Site|Building|BuildingStorey|Space|SpatialZone|ExternalSpatialElement|Facility|FacilityPart|FacilityPartCommon|Bridge|BridgePart|Road|RoadPart|Railway|RailwayPart|MarineFacility|MarinePart|Tunnel|TunnelPart)$/i;

/** The tree for the files in the scene, in their order. */
export function buildTree(models, elements) {
  return models.map((rec) => fileNode(rec, elements.slice(rec.first, rec.first + rec.count)));
}

function group(key, kind, label, sub, kids, rec, own = []) {
  return { key, kind, label, sub, kids, rec, els: [...own, ...kids.flatMap((k) => k.els)] };
}

function elementNode(rec, e, ifc) {
  const d = e.d;
  return { key: `e:${e.key}`, kind: 'element', label: nameOf(d, ifc ? 'IFC' : rec.info?.source) || (ifc ? `${d.category} #${d.id}` : String(d.category)), sub: ifc ? null : String(d.id), kids: [], els: [e], e, rec };
}

function fileNode(rec, list) {
  const ifc = !!rec.info?.spatial?.nodes;
  const all = rec.info?.alignments ?? [];
  const keys = axisKeys(rec.key, all);
  const axes = all.map((a, i) => (a.points?.length >= 6 ? {
    key: `x:${keys[i]}`, kind: 'axis', axis: keys[i], label: String(a.name ?? 'Alignment'),
    sub: `${stationName(a.station ?? 0)} – ${stationName((a.station ?? 0) + (a.length ?? 0))}`, kids: [], els: [], rec,
  } : null)).filter(Boolean);
  const dwg = /^dwg$/i.test(rec.info?.source ?? '');
  const kids = ifc ? ifcKids(rec, list) : dwg ? byCategory(`d:${rec.key}`, list.map((e) => elementNode(rec, e, false)), rec) : exportKids(rec, list);
  return group(`f:${rec.key}`, 'file', rec.name, null, [...axes, ...kids], rec);
}

/** Our exports: level, then category. Levels lowest first: by the middle of their elements' bottoms. */
function exportKids(rec, list) {
  const levels = new Map();
  for (const e of list) {
    const l = e.d.level ? String(e.d.level) : NO_LEVEL;
    if (!levels.has(l)) levels.set(l, []);
    levels.get(l).push(e);
  }
  const height = (els) => {
    const zs = els.map((e) => e.box0.min.y).filter(Number.isFinite).sort((a, b) => a - b);
    return zs.length ? zs[Math.floor(zs.length / 2)] : Infinity;
  };
  return [...levels].map(([name, els]) => ({ name, els, z: height(els) }))
    .sort((a, b) => (a.name === NO_LEVEL) - (b.name === NO_LEVEL) || a.z - b.z || byText(a.name, b.name))
    .map(({ name, els }) => {
      const key = `l:${rec.key}:${name}`;
      return group(key, 'space', name, null, byCategory(key, els.map((e) => elementNode(rec, e, false)), rec), rec);
    });
}

/** Nodes grouped by their category (IFC class), the groups by name. */
function byCategory(key, nodes, rec) {
  const cats = new Map();
  for (const n of nodes) {
    const c = String((n.e ? n.e.d.category : n.cls) ?? 'Other');
    if (!cats.has(c)) cats.set(c, []);
    cats.get(c).push(n);
  }
  return [...cats].sort(([a], [b]) => byText(a, b))
    .map(([c, kids]) => group(`${key}/${c}`, 'group', c, null, kids.sort(byLabel), rec));
}

/** IFC: the spatial structure from the file's root extras { roots, nodes: { id: [class, name, childIds, elementIds] } }. */
function ifcKids(rec, list) {
  const sp = rec.info.spatial;
  const byId = new Map(list.map((e) => [e.d.id, e]));
  const seen = new Set(), placed = new Set();

  // what a spatial node holds: spatial children in the file's order, then the rest by class, its own shape among them
  function contents(key, nid, childIds, elementIds) {
    const spaces = [], others = [], self = byId.get(nid);
    if (self && !placed.has(self)) { placed.add(self); others.push(elementNode(rec, self, true)); }
    for (const cid of childIds ?? []) {
      const n = sp.nodes[cid];
      if (!n || seen.has(cid)) continue;
      const node = SPATIAL.test(n[0]) ? space(cid) : assembly(cid);
      if (node) (SPATIAL.test(n[0]) ? spaces : others).push(node);
    }
    for (const id of elementIds ?? []) {
      const e = byId.get(id);
      if (!e || placed.has(e)) continue;
      const node = sp.nodes[id] && !seen.has(id) && SPATIAL.test(sp.nodes[id][0]) ? space(id) : null;
      if (node) spaces.push(node); else others.push(element(e));
    }
    return [...spaces, ...byCategory(key, others, rec)];
  }
  function space(nid) {
    seen.add(nid);
    const [cls, name, childIds, elementIds] = sp.nodes[nid];
    const key = `s:${rec.key}:${nid}`;
    const node = group(key, 'space', name || cls, name ? cls : null, contents(key, nid, childIds, elementIds), rec);
    return node.els.length ? node : null;
  }
  // an assembly without a shape of its own (a curtain wall, a stair): its parts under it
  function assembly(nid) {
    seen.add(nid);
    const [cls, name, childIds, elementIds] = sp.nodes[nid];
    const key = `a:${rec.key}:${nid}`;
    const parts = [...(childIds ?? []).filter((c) => sp.nodes[c] && !seen.has(c)).map(assembly), ...(elementIds ?? [])
      .map((id) => byId.get(id)).filter((e) => e && !placed.has(e)).map(element)].filter(Boolean);
    const node = group(key, 'group', name || `${cls} #${nid}`, name ? cls : null, parts.sort(byLabel), rec);
    node.cls = cls;
    return node.els.length ? node : null;
  }
  // an element; one with parts of its own (aggregated) has them under it
  function element(e) {
    placed.add(e);
    const node = elementNode(rec, e, true);
    const n = sp.nodes[e.d.id];
    if (n && !seen.has(e.d.id)) {
      seen.add(e.d.id);
      node.kids = [...(n[2] ?? []).filter((c) => sp.nodes[c] && !seen.has(c)).map(assembly), ...(n[3] ?? [])
        .map((id) => byId.get(id)).filter((p) => p && !placed.has(p)).map(element)].filter(Boolean).sort(byLabel);
      node.els = [e, ...node.kids.flatMap((k) => k.els)];
    }
    return node;
  }

  const roots = (sp.roots ?? []).filter((r) => sp.nodes[r]).map((r) => (SPATIAL.test(sp.nodes[r][0]) ? space(r) : assembly(r))).filter(Boolean);
  const rest = list.filter((e) => !placed.has(e));
  if (rest.length) {
    const key = `s:${rec.key}:outside`;
    roots.push(group(key, 'space', OUTSIDE, null, byCategory(key, rest.map(element), rec), rec));
  }
  return roots;
}

/** Every node by key, each node's parent, and the first node of each element. */
export function indexTree(tree) {
  const byKey = new Map(), parent = new Map(), ofElement = new Map();
  const walk = (nodes, up) => {
    for (const n of nodes) {
      byKey.set(n.key, n);
      if (up) parent.set(n.key, up);
      if (n.e && !ofElement.has(n.e)) ofElement.set(n.e, n);
      walk(n.kids, n);
    }
  };
  walk(tree, null);
  return { byKey, parent, ofElement };
}

/** The keys to open so a node shows: its ancestors. */
export function pathTo(index, node) {
  const keys = [];
  for (let p = index.parent.get(node.key); p; p = index.parent.get(p.key)) keys.unshift(p.key);
  return keys;
}

/** Keys opened at first: each file, and down any branch that has only one way to go (project > site > building). */
export function firstOpen(tree) {
  const keys = [];
  // (the elements outside the structure do not count as a way to go)
  const ways = (n) => n.kids.filter((k) => k.kind === 'space' && !k.key.endsWith(':outside'));
  for (const f of tree) {
    keys.push(f.key);
    for (let w = ways(f); w.length === 1; w = ways(w[0])) keys.push(w[0].key);
  }
  return keys;
}
