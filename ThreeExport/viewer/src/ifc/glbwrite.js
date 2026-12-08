// Writes a converted IFC model as a .glb in the layout the Revit exporter writes (GlbWriter.cs),
// so the viewer reads both the same way:
//   root node (extras) -> one node per category (IFC class) -> one node per element.
// A geometry used by several elements (an IFC mapped item: bolts, repeated beams) is written
// once: each use is a node with its own matrix pointing at the same mesh. Positions stay as
// web-ifc gives them, relative to their own placement: small numbers, float32 is plenty.
// Pure: testable in Node.

const ARRAY_BUFFER = 34962, ELEMENT_ARRAY_BUFFER = 34963;
const FLOAT = 5126, UNSIGNED_SHORT = 5123, UNSIGNED_INT = 5125;

/** sRGB 0..255 to linear 0..1, as glTF baseColorFactor wants (GlbWriter.ToLinear). */
export function toLinear(c) {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const isIdentity = (m) => !m || m.every((v, i) => Math.abs(v - IDENTITY[i]) < 1e-12);
const align4 = (n) => (n + 3) & ~3;

/**
 * scene: {
 *   name, rootExtras,
 *   elements:   [{ name, category, extras, parts: [{ geometry, material, matrix (16, column-major) | null }] }]
 *   geometries: [{ positions: Float32Array, normals: Float32Array, indices: Uint32Array }]
 *   materials:  [{ name, rgb: [r, g, b] (0..255), alpha }]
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
    const position = accessors.push({ bufferView: view(g.positions, ARRAY_BUFFER), componentType: FLOAT, count: n, type: 'VEC3', min, max }) - 1;
    const normal = accessors.push({ bufferView: view(g.normals, ARRAY_BUFFER), componentType: FLOAT, count: n, type: 'VEC3' }) - 1;
    // 65535 is the primitive-restart value for uint16, so it must not be an index
    const wide = n > 65535;
    const idx = wide ? g.indices : Uint16Array.from(g.indices);
    const indices = accessors.push({
      bufferView: view(idx, ELEMENT_ARRAY_BUFFER), componentType: wide ? UNSIGNED_INT : UNSIGNED_SHORT, count: g.indices.length, type: 'SCALAR',
    }) - 1;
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
    m = meshes.push({ primitives: [{ attributes: { POSITION: a.position, NORMAL: a.normal }, indices: a.indices, material: mi }] }) - 1;
    meshOf.set(key, m);
    return m;
  }

  const materials = scene.materials.map((m) => ({
    name: m.name,
    pbrMetallicRoughness: { baseColorFactor: [...m.rgb.map(toLinear), m.alpha], metallicFactor: 0, roughnessFactor: 0.85 },
    doubleSided: true,
    alphaMode: m.alpha < 1 ? 'BLEND' : 'OPAQUE',
    extras: { rgb: m.rgb },
  }));

  const rootChildren = [];
  nodes.push({ name: scene.name, children: rootChildren, extras: scene.rootExtras });
  const categories = new Map();
  let triangles = 0;
  for (const e of scene.elements) {
    const parts = e.parts.filter((p) => scene.geometries[p.geometry].indices.length >= 3);
    if (!parts.length) continue;
    let children = categories.get(e.category);
    if (!children) {
      children = [];
      categories.set(e.category, children);
      rootChildren.push(nodes.push({ name: e.category, children, extras: { kind: 'category' } }) - 1);
    }
    for (const p of parts) triangles += scene.geometries[p.geometry].indices.length / 3;
    const node = { name: e.name, extras: e.extras };
    if (parts.length === 1) {
      node.mesh = mesh(parts[0].geometry, parts[0].material);
      if (!isIdentity(parts[0].matrix)) node.matrix = [...parts[0].matrix];
    } else {
      node.children = parts.map((p) => {
        const child = { mesh: mesh(p.geometry, p.material) };
        if (!isIdentity(p.matrix)) child.matrix = [...p.matrix];
        return nodes.push(child) - 1;
      });
    }
    children.push(nodes.push(node) - 1);
  }

  const binPadded = align4(binLength);
  const gltf = {
    asset: { version: '2.0', generator: 'PB Viewer IFC import' },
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
  return { glb: out, stats: { elements: scene.elements.length, meshes: meshes.length, triangles, bytes: total } };
}
