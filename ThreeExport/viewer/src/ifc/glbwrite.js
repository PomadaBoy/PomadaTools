// Writes a converted IFC model or drawing as a .glb in the layout the Revit exporter writes
// (GlbWriter.cs), so the viewer reads them all the same way:
//   root node (extras) -> one node per category (IFC class) -> one node per element.
// A geometry used by several elements (an IFC mapped item: bolts, repeated beams) is written
// once: each use is a node with its own matrix pointing at the same mesh. Positions stay as
// web-ifc gives them, relative to their own placement: small numbers, float32 is plenty.
// A drawing's lines and points are glTF line and point primitives (mode 1 and 0): a geometry
// with mode 1 has index pairs, one with mode 0 no indices; neither has normals.
// Pure: testable in Node.

const ARRAY_BUFFER = 34962, ELEMENT_ARRAY_BUFFER = 34963;
const FLOAT = 5126, UNSIGNED_SHORT = 5123, UNSIGNED_INT = 5125;
export const POINTS = 0, LINES = 1, TRIANGLES = 4;
/** What a geometry draws: triangles (3 indices each), line segments (2) or points (vertices). */
const modeOf = (g) => g.mode ?? TRIANGLES;
const drawable = (g) => (modeOf(g) === POINTS ? g.positions.length >= 3 : (g.indices?.length ?? 0) >= (modeOf(g) === LINES ? 2 : 3));

/** sRGB 0..255 to linear 0..1, as glTF baseColorFactor wants (GlbWriter.ToLinear). */
export function toLinear(c) {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const isIdentity = (m) => !m || m.every((v, i) => Math.abs(v - IDENTITY[i]) < 1e-12);
/** A node's transform: none, the matrix, or (short: a drawing's Elements) a translation when that is all it is. */
function place(node, m, short) {
  if (isIdentity(m)) return;
  if (short && m.every((v, i) => i >= 12 || Math.abs(v - IDENTITY[i]) < 1e-15) && m[15] === 1) node.translation = [m[12], m[13], m[14]];
  else node.matrix = [...m];
}
const align4 = (n) => (n + 3) & ~3;
/** A float32 value as the shortest decimal that reads back as the same float32 (min / max in the JSON). */
export function f32(v) {
  for (let p = 1; p < 10; p++) {
    const s = Number(v.toPrecision(p));
    if (Math.fround(s) === v) return s;
  }
  return v;
}

/**
 * scene: {
 *   name, rootExtras,
 *   elements:   [{ name, category, extras, parts: [{ geometry, material, matrix (16, column-major) | null }] }]
 *   geometries: [{ positions: Float32Array, normals: Float32Array, indices: Uint32Array, mode? }]
 *               (mode LINES: indices in pairs, no normals; POINTS: no indices, no normals. curve, of a drawing's lines with a
 *               spline in them: from which point on they only draw it, being no ends or corners; the primitive's extras)
 *   materials:  [{ name, rgb: [r, g, b] (0..255), alpha, extras? }]
 *   generator?: the glTF asset's generator
 * }
 * Returns the .glb bytes.
 */
export function writeGlb(scene) {
  const nodes = [], meshes = [], accessors = [], bufferViews = [], chunks = [];
  let binLength = 0;
  const view = (data, target) => {
    binLength = align4(binLength);
    bufferViews.push({ buffer: 0, byteOffset: binLength, byteLength: data.byteLength, target });
    chunks.push([binLength, data]);
    binLength += data.byteLength;
    return bufferViews.length - 1;
  };
  // scene.packed (a drawing): every vec3 in one buffer view (stride 12) and every index list in
  // another, so tens of thousands of small Elements do not each carry buffer views of their own
  // (an accessor's byteOffset says where its data starts; the views are laid out at the end);
  // an Element's node has a translation, not a matrix, when that is all it is; and min / max are
  // written as their shortest float32 decimals. An IFC's .glb is written as before.
  const packs = { vertex: { chunks: [], length: 0 }, index: { chunks: [], length: 0 } };
  const packedView = (data, target) => {
    const pack = target === ARRAY_BUFFER ? packs.vertex : packs.index;
    pack.length = align4(pack.length);
    const at = pack.length;
    pack.chunks.push([at, data]);
    pack.length += data.byteLength;
    return { bufferView: target === ARRAY_BUFFER ? 0 : 1, byteOffset: at };
  };
  const source = (data, target) => (scene.packed ? packedView(data, target) : { bufferView: view(data, target) });
  if (scene.packed) {
    bufferViews.push({ buffer: 0, byteOffset: 0, byteLength: 0, byteStride: 12, target: ARRAY_BUFFER });
    bufferViews.push({ buffer: 0, byteOffset: 0, byteLength: 0, target: ELEMENT_ARRAY_BUFFER });
  }

  // accessors per geometry, made the first time a mesh needs them
  const geoAccessors = new Map();
  function accessorsOf(gi) {
    let a = geoAccessors.get(gi);
    if (a) return a;
    const g = scene.geometries[gi];
    const n = g.positions.length / 3;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < g.positions.length; i++) {
      const v = g.positions[i], k = i % 3;
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
    const position = accessors.push({
      ...source(g.positions, ARRAY_BUFFER), componentType: FLOAT, count: n, type: 'VEC3',
      min: scene.packed ? min.map(f32) : min, max: scene.packed ? max.map(f32) : max,
    }) - 1;
    const normal = g.normals ? accessors.push({ ...source(g.normals, ARRAY_BUFFER), componentType: FLOAT, count: n, type: 'VEC3' }) - 1 : undefined;
    let indices;
    if (modeOf(g) !== POINTS) {
      // 65535 is the primitive-restart value for uint16, so it must not be an index
      const wide = n > 65535;
      const idx = wide ? g.indices : Uint16Array.from(g.indices);
      indices = accessors.push({
        ...source(idx, ELEMENT_ARRAY_BUFFER), componentType: wide ? UNSIGNED_INT : UNSIGNED_SHORT, count: g.indices.length, type: 'SCALAR',
      }) - 1;
    }
    a = { position, normal, indices };
    geoAccessors.set(gi, a);
    return a;
  }

  // one mesh per geometry and material
  const meshOf = new Map();
  function mesh(gi, mi) {
    const key = `${gi}|${mi}`;
    let m = meshOf.get(key);
    if (m !== undefined) return m;
    const a = accessorsOf(gi);
    const mode = modeOf(scene.geometries[gi]);
    const primitive = { attributes: { POSITION: a.position }, material: mi };
    if (a.normal !== undefined) primitive.attributes.NORMAL = a.normal;
    if (a.indices !== undefined) primitive.indices = a.indices;
    if (mode !== TRIANGLES) primitive.mode = mode;
    if (scene.geometries[gi].curve !== undefined) primitive.extras = { curve: scene.geometries[gi].curve };
    m = meshes.push({ primitives: [primitive] }) - 1;
    meshOf.set(key, m);
    return m;
  }

  const materials = scene.materials.map((m) => ({
    name: m.name,
    pbrMetallicRoughness: { baseColorFactor: [...m.rgb.map(toLinear), m.alpha], metallicFactor: 0, roughnessFactor: 0.85 },
    doubleSided: true,
    alphaMode: m.alpha < 1 ? 'BLEND' : 'OPAQUE',
    extras: { rgb: m.rgb, ...m.extras },
  }));

  const rootChildren = [];
  nodes.push({ name: scene.name, children: rootChildren, extras: scene.rootExtras });
  const categories = new Map();
  let triangles = 0, segments = 0, points = 0;
  for (const e of scene.elements) {
    const parts = e.parts.filter((p) => drawable(scene.geometries[p.geometry]));
    if (!parts.length) continue;
    let children = categories.get(e.category);
    if (!children) {
      children = [];
      categories.set(e.category, children);
      rootChildren.push(nodes.push({ name: e.category, children, extras: { kind: 'category' } }) - 1);
    }
    for (const p of parts) {
      const g = scene.geometries[p.geometry];
      if (modeOf(g) === TRIANGLES) triangles += g.indices.length / 3;
      else if (modeOf(g) === LINES) segments += g.indices.length / 2;
      else points += g.positions.length / 3;
    }
    const node = { name: e.name, extras: e.extras };
    if (parts.length === 1) {
      node.mesh = mesh(parts[0].geometry, parts[0].material);
      place(node, parts[0].matrix, scene.packed);
    } else {
      node.children = parts.map((p) => {
        const child = { mesh: mesh(p.geometry, p.material) };
        place(child, p.matrix, scene.packed);
        return nodes.push(child) - 1;
      });
    }
    children.push(nodes.push(node) - 1);
  }

  if (scene.packed) {
    // the two packed views, now that their lengths are known, after any views of their own
    for (const [i, pack] of [[0, packs.vertex], [1, packs.index]]) {
      binLength = align4(binLength);
      bufferViews[i].byteOffset = binLength;
      bufferViews[i].byteLength = Math.max(4, align4(pack.length));
      for (const [at, data] of pack.chunks) chunks.push([binLength + at, data]);
      binLength += bufferViews[i].byteLength;
    }
  }
  const binPadded = align4(binLength);
  const gltf = {
    asset: { version: '2.0', generator: scene.generator ?? 'PB Viewer IFC import' },
    scene: 0,
    scenes: [{ name: scene.name, nodes: [0] }],
    nodes,
  };
  if (meshes.length) Object.assign(gltf, { meshes, materials, accessors, bufferViews, buffers: [{ byteLength: binPadded }] });

  const json = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonPadded = align4(json.length);
  const total = 12 + 8 + jsonPadded + (meshes.length ? 8 + binPadded : 0);
  if (total > 0xffffffff) throw new Error('the model is larger than the 4 GB limit of a .glb');
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);   // "glTF"
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonPadded, true);
  dv.setUint32(16, 0x4e4f534a, true);  // "JSON"
  out.set(json, 20);
  out.fill(0x20, 20 + json.length, 20 + jsonPadded);
  if (meshes.length) {
    const bin = 20 + jsonPadded;
    dv.setUint32(bin, binPadded, true);
    dv.setUint32(bin + 4, 0x004e4942, true);   // "BIN\0"
    for (const [offset, data] of chunks) out.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), bin + 8 + offset);
  }
  return { glb: out, stats: { elements: scene.elements.length, meshes: meshes.length, triangles, segments, points, bytes: total } };
}
