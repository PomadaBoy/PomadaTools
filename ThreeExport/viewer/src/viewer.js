// three.js viewer for a Revit 3D view exported by RevitThreeExport (C#).
// build.mjs bundles it with three.js into one HTML template that the DLL embeds;
// the exporter puts the .glb into <script id="model-glb"> as gzip + base64.
// The viewer also still reads the prototype's sources: plain base64 text, or
// data-src="model.glb" / a gzip-base64 .txt beside the page.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import { explodeOffsets } from './explode.js';
import {
  OPERATORS, FACETS, FIELDS, NONE, emptyFilter, filterActive, matches, searchText, facetValues,
  operatorNeedsValue, fieldValue,
} from './filter.js';
import { colourScheme, valueKey, SLOTS, BINS, MAX_VALUES, extraColour, cleanHex, parseColour, rgbText } from './colour.js';
import { PALETTE, PALETTE_COLUMNS } from './palette.js';
import { Cuts } from './cuts.js';
import { Measure } from './measure.js';
import { REVIT_AXES, snapNormal, nearestWithin, metres, toRevit, toShared, faceEdgeDirection, bestTurn, preciseBox } from './geom.js';
import { buildQto, cellText, toCsv, toSheet, compileFormula, AGGREGATES, VARIES } from './qto.js';
import { xlsx } from './xlsx.js';
import { ICONS, placeIcons } from './icons.js';
import { Batches, GHOST_COLOUR } from './batches.js';
import { lodReady, simplifyGeometry, LOD_MIN_TRIANGLES } from './lod.js';
import { savedViews, savedModels, modelTags, pageSource, pageParts, gzipBase64, offlinePage, modelsInPage } from './page.js';
import { placement, placedBy, hasSurvey, sceneFrame, newKey, normDeg, alignTwoPoints } from './models.js';
import { hasIfcEngine, ifcToGlb } from './ifc/engine.js';
import { buildTree, indexTree, pathTo, firstOpen } from './tree.js';
import { Axes } from './axes.js';
import { Look } from './look.js';
import { elementKeys, fileOfKey } from './keys.js';

const $ = (s) => document.querySelector(s);
const viewport = $('#viewport');
const statusEl = $('#status');
const statusText = $('#status-text');
const statusBar = $('#status-bar');
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.info.autoReset = false;   // a frame is two passes (model, overlay): counted together
let framesDrawn = 0;

// Frames are drawn only when something changed: a still model costs nothing (on a slow PC a
// frame of a big model takes a fifth of a second). invalidate(n): draw the next n frames.
let needsRender = 2;
const invalidate = (n = 1) => { needsRender = Math.max(needsRender, n); };
// a safety net: any input may change what is shown, so draw a couple of frames after it
for (const type of ['pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup', 'input', 'change', 'click']) {
  window.addEventListener(type, () => invalidate(2), { capture: true, passive: true });
}
window.addEventListener('pointermove', (ev) => { if (ev.buttons) invalidate(2); }, { capture: true, passive: true });
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.screenSpacePanning = true;

scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.9));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(0.6, 1, 0.4);
scene.add(sun);

// drawn after the model and never cut: the grid, cut frames and handles, measurements
const overlay = new THREE.Scene();
const noPlanes = [];
const marks = $('#marks');
let measure = null;      // set up after loading (needs the model's Revit offset)
const axes = new Axes(overlay, marks);   // IFC 4.3 alignment axes, with stations
const cuts = new Cuts(overlay, () => renderCuts());

function resize() {
  const w = viewport.clientWidth, h = viewport.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  measure?.setSize(w, h);
  axes.setSize(w, h);
  invalidate(2);
}
new ResizeObserver(resize).observe(viewport);

// the tools column sits under the header and above the hint: follow their heights
function trackHeight(el, cssVar) {
  const set = () => document.documentElement.style.setProperty(cssVar, `${el.offsetHeight}px`);
  new ResizeObserver(set).observe(el);
  set();
}
trackHeight($('#head'), '--head-h');
trackHeight($('#hint'), '--hint-h');
placeIcons();

// the model information folds away to the title; remembered, folded by default on phones
const HEAD_KEY = 'rte-head';
function setupHead() {
  const head = $('#head'), more = $('#head-more'), toggle = $('#head-toggle');
  let open = null;
  try { const v = localStorage.getItem(HEAD_KEY); if (v) open = v === 'open'; } catch { /* storage blocked */ }
  if (open == null) open = !matchMedia('(max-width: 640px)').matches;
  const set = (o, save) => {
    toggle.setAttribute('aria-expanded', String(o));
    more.hidden = !o;
    head.classList.toggle('collapsed', !o);
    if (save) try { localStorage.setItem(HEAD_KEY, o ? 'open' : 'closed'); } catch { /* storage blocked */ }
  };
  set(open, false);
  toggle.addEventListener('click', () => set(more.hidden, true));
}
setupHead();

// ---------- load model ----------
function fromBase64(b64) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(b64);
  const bin = atob(b64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// download with a progress bar; returns the raw bytes
async function download(src) {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`${src}: HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  const parts = [];
  const reader = res.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    const mb = (got / 1048576).toFixed(1);
    if (total) statusBar.style.width = `${Math.min(100, Math.round((got / total) * 100))}%`;
    statusText.textContent = total
      ? `Loading model… ${mb} of ${(total / 1048576).toFixed(1)} MB`
      : `Loading model… ${mb} MB`;
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// Model sources, from <script id="model-glb"> (and <script data-model> for more files, page.js):
//   data-encoding="gzip-base64"             gzipped .glb as base64: inline text (the Revit
//                                           exporter's offline file) or data-src (web page,
//                                           artifact hosts don't serve .glb)
//   data-src                                plain .glb beside the page
//   text content                            offline file, base64 .glb
/** A model's .glb from its base64 text, gzipped when gz. */
async function unpackModel(text, gz) {
  const bytes = fromBase64(text.trim());
  if (!gz) return bytes.buffer;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

async function modelBuffer(tag) {
  const { src, encoding } = tag.dataset;
  if (encoding === 'gzip-base64') {
    const text = src ? new TextDecoder().decode(await download(src)) : tag.textContent;
    tag.textContent = '';   // the text can be tens of MB; the bytes are kept instead
    statusText.textContent = 'Unpacking model…';
    const gz = fromBase64(text.trim());
    const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).arrayBuffer();
  }
  if (src) return (await download(src)).buffer;
  const bytes = fromBase64(tag.textContent.trim());
  tag.textContent = '';
  return bytes.buffer;
}

let model = null;        // the loaded files, one placed root each (not drawn itself: see batches)
let batches = null;      // what is drawn: the models' meshes in a few batched draw calls
let grid = null;
let docInfo = {};        // the scene's frame: the first file's root extras (document, view, revitOffsetMetres ...)
let modelRadius = 1;     // bounding radius: the largest explode displacement

/**
 * One record per loaded file, in scene order (models.js):
 *   key, name   stable id in the saved page, and what the reader sees
 *   root        its glTF scene, placed in the scene's frame (matrix = placement)
 *   info        its root extras; bytes: its .glb, for "Download .glb" and Save file
 *   move        manual move in metres (survey or own coordinates, see placedBy)
 *   rotate      manual rotation in degrees, anticlockwise seen from above, about the vertical
 *               through pivot ([x, y] in the move's coordinates; null while not rotated)
 *   inverse     placement's 3×3 inverse: explode offsets are in the scene's frame
 */
const models = [];
/**
 * Files taken out of the scene, which can be put back until the page closes, oldest first:
 * what putBack needs to bring one back as it was (removeModel).
 */
const removedFiles = [];

/**
 * One record per Revit element, independent of how it is drawn:
 *   obj     the element's node (three.js object, userData = metadata)
 *   d       metadata, text (lower-case search text)
 *   box0    world bounding box before any explode; center0 its centre; orig the node position
 *   offset  current explode offset (from -> to while animating)
 *   match   passes the filter. Hidden, Ghost or shown: look.of(e) (look.js)
 *   i       its place in `elements` now (changes when a file is removed); key: its Element key
 *           (keys.js), which saved views use
 */
const elements = [];
const byObject = new Map();
const byKey = new Map();

/** Puts a file's root where it belongs in the scene (its placement, manual rotation and move). */
function placeModel(rec) {
  const m = placement(docInfo, rec.info, rec.move, { deg: rec.rotate, pivot: rec.pivot });
  rec.root.matrixAutoUpdate = false;
  rec.root.matrix.copy(m);
  rec.placedBy = placedBy(docInfo, rec.info);
  const lin = new THREE.Matrix3().setFromMatrix4(m);
  rec.inverse = lin.equals(new THREE.Matrix3()) ? null : lin.invert();
  axes.follow(rec);
}

/** A file's glTF scene from its .glb. */
const parseModel = async (buf) => (await new GLTFLoader().parseAsync(buf, '')).scene;
/** The element nodes' metadata of a parsed file, in the order loadModel takes them. */
function elementData(root) {
  const out = [];
  root.traverse((o) => { if (o.userData?.id && o.userData?.category) out.push(o.userData); });
  return out;
}

/**
 * Adds a file to the scene: its elements go to the end of `elements`, its meshes into new
 * batches. meta: { key, name, move, rotate, pivot } from the page's files' block, or of a file
 * put back (scene: it set the scene's frame, and does again). The first file sets the
 * scene's frame unless the page brings one (a saved page whose first file was removed).
 * root: the .glb already parsed (parseModel).
 */
async function loadModel(buf, meta = {}, root = null) {
  root ??= await parseModel(buf);
  const info = root.children[0]?.userData ?? {};
  if (!model) {
    model = new THREE.Group();
    model.name = 'models';
    docInfo = savedModels?.scene && typeof savedModels.scene === 'object' ? savedModels.scene : info;
  }
  if (meta.scene) docInfo = info;   // the same numbers: the files already placed stay where they are
  // a file taken out keeps its entry while it can be put back
  const taken = [...models.map((r) => r.key), ...removedFiles.map((f) => f.key)];
  const key = typeof meta.key === 'string' && meta.key && !taken.includes(meta.key) ? meta.key : newKey(taken);
  const move = Array.isArray(meta.move) && meta.move.length === 3 && meta.move.every(Number.isFinite) ? meta.move : [0, 0, 0];
  // a rotation needs the line it turns about
  const pivot = Array.isArray(meta.pivot) && meta.pivot.length === 2 && meta.pivot.every(Number.isFinite) ? meta.pivot : null;
  const rotate = pivot && Number.isFinite(meta.rotate) ? normDeg(meta.rotate) : 0;
  const rec = {
    key, name: String(meta.name || info.document || (models.length ? `Model ${models.length + 1}` : 'Revit model')),
    source: info.source ?? 'revit',
    root, info, bytes: buf, move, rotate, pivot: rotate ? pivot : null, first: elements.length, count: 0,
  };
  placeModel(rec);
  model.add(root);
  // the glTF scenes are not drawn themselves: their meshes are drawn in batches (see batches.js)
  root.updateMatrixWorld(true);

  // type parameters are stored once per type (root "types"); elements name theirs by typeRef
  const types = info.types ?? null;
  root.traverse((o) => {
    if (!(o.userData?.id && o.userData?.category)) return;   // (as elementData)
    const t = types && o.userData.typeRef != null ? types[o.userData.typeRef] : null;
    if (t && !o.userData.typeParams) {
      o.userData.typeParams = t.params ?? {};
      o.userData.typeParamNumbers = t.numbers ?? {};
    }
    o.userData.file = rec.name;   // the File facet and field
    const e = {
      i: elements.length, obj: o, d: o.userData, text: searchText(o.userData), meshes: [], model: rec,
      // precise: a turned family instance's own box, turned, would be larger than the element
      box0: preciseBox(o, new THREE.Box3()), orig: o.position.clone(),
      offset: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(),
      match: true,
    };
    e.center0 = e.box0.getCenter(new THREE.Vector3());
    o.traverse((m) => { if (m.isMesh) e.meshes.push(m); });
    elements.push(e);
    byObject.set(o, e);
  });
  rec.count = elements.length - rec.first;
  const mine = elements.slice(rec.first);
  elementKeys(rec.key, mine.map((e) => e.d)).forEach((k, n) => { mine[n].key = k; byKey.set(k, mine[n]); });
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  batches ??= new Batches(scene);
  batches.build(meshes);
  models.push(rec);
  axes.add(rec);
  return rec;
}

/** After files are added: the scene's size, the header and the grid follow all of them. */
function sceneChanged() {
  const box = new THREE.Box3();
  for (const e of elements) box.union(e.box0);
  box.union(axes.box());
  if (box.isEmpty()) box.setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  modelRadius = Math.max(box.getBoundingSphere(new THREE.Sphere()).radius, 0.5);
  fillHeader(docInfo, size);

  const span = Math.max(size.x, size.z);
  // at most about 200 cells: files kilometres apart would otherwise make a grid of millions of lines
  const step = span > 200 ? [50, 100, 500, 1000, 5000, 1e4, 5e4, 1e5, 5e5].find((s) => (span * 1.4) / s <= 200) ?? 1e6 : 10;
  const cells = Math.ceil((span * 1.4) / step);
  gridSpec = { size: cells * step, cells, y: box.min.y - 0.01 };
  applyTheme();
}

async function init() {
  const tags = modelTags();
  setupDrop();
  let problems = [];
  if (!tags.length) problems = await startScreen();
  const listed = Array.isArray(savedModels?.models) ? savedModels.models : [];
  for (const [n, tag] of tags.entries()) {
    const buf = await modelBuffer(tag);
    statusText.textContent = tags.length > 1 ? `Preparing model ${n + 1} of ${tags.length}…` : 'Preparing model…';
    const meta = listed.find((m) => m && m.key === tag.dataset.key) ?? listed[n] ?? {};
    await loadModel(buf, meta);
  }
  sceneChanged();
  fit(model, false);
  setupTools();
  setupViews();
  statusEl.hidden = true;
  started = true;
  if (problems.length) {
    togglePanel($('#tb-files'), $('#files'), true);
    filesNote.textContent = problems.map((p) => `Could not open ${p}.`).join(' ');
  }
  buildBoundsTrees(buildLods);
}

// ---------- PB Viewer's own page: no model yet ----------
let dropTo = null;   // while the start screen shows: where dropped files go
let started = false; // the scene and its tools are set up

/**
 * Open files to start: picked or dropped, they become the scene's first files. Resolves once
 * one has loaded, with what could not be opened. On the hosted app, the page can also be
 * downloaded as one file that works with no internet.
 */
function startScreen() {
  statusEl.hidden = true;
  document.body.classList.add('empty');
  const start = $('#start'), note = $('#start-note'), input = $('#start-input');
  start.hidden = false;
  $('#start-offline').hidden = !/^https?:$/.test(location.protocol) || !offlinePage();
  $('#start-download').addEventListener('click', () => saveFile(new Blob([offlinePage()], { type: 'text/html' }), 'PB Viewer.html'));
  offerNewCopy();
  $('#start-open').addEventListener('click', () => input.click());
  return new Promise((resolve) => {
    let busy = false;
    const open = async (files) => {
      const list = [...files];
      if (!list.length || busy) return;
      busy = true;
      note.classList.remove('error');
      const problems = [];
      for (const f of list) {
        note.textContent = `Opening ${f.name}…`;
        try { await openFile(f, (t) => { note.textContent = t; }); } catch (err) {
          console.warn(err);
          problems.push(`${f.name}: ${err?.message ?? err}`);
        }
      }
      busy = false;
      if (!models.length) {
        note.textContent = problems.map((p) => `Could not open ${p}.`).join(' ');
        note.classList.toggle('error', problems.length > 0);
        return;
      }
      start.hidden = true;
      document.body.classList.remove('empty');
      dropTo = null;
      statusEl.hidden = false;
      statusText.textContent = 'Preparing model…';
      resolve(problems);
    };
    input.addEventListener('change', () => { open(input.files).finally(() => { input.value = ''; }); });
    dropTo = open;
  });
}

// where PB Viewer is published: its page, and version.json with the name of its build
const SITE = 'https://pomadaboy.github.io/pb-viewer/';
const buildOf = (html) => /<meta name="pb-viewer-build" content="([0-9a-f]{12})">/.exec(html.slice(0, html.indexOf('</head>')))?.[1];

/**
 * An offline copy (PB Viewer's page kept as a file) opened with internet: when the site has a
 * newer build, offer it, ready to save over this file. Quiet with no internet, or when this
 * copy is the newest. Nothing of the reader's is sent: it only reads the site.
 */
async function offerNewCopy() {
  const own = document.querySelector('meta[name="pb-viewer-build"]')?.content;
  if (location.protocol !== 'file:' || !own || !offlinePage()) return;
  let copy = null;
  try {
    const get = async (url) => {
      const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout?.(30000) });
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      return res;
    };
    const { build } = await (await get(`${SITE}version.json`)).json();
    if (typeof build !== 'string' || build === own) return;
    const page = await (await get(SITE)).text();
    // the page that goes with it (not one from half-way through a deploy)
    if (buildOf(page) !== build) return;
    copy = offlinePage(page);
  } catch (err) {
    console.info('PB Viewer: could not look for a newer build', err?.message ?? err);
    return;
  }
  if (!copy || $('#start').hidden) return;
  const note = $('#start-update');
  note.hidden = false;
  $('#start-update-save').addEventListener('click', async () => {
    const blob = new Blob([copy], { type: 'text/html' }), name = pageFileName();
    // where to: the reader can pick this file and replace it
    if (typeof window.showSaveFilePicker === 'function') {
      try {
        const handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: 'Web page', accept: { 'text/html': ['.html', '.htm'] } }] });
        const w = await handle.createWritable();
        await w.write(blob);
        await w.close();
      } catch (err) {
        if (err?.name === 'AbortError') return;
        saveFile(blob, name);   // not allowed here: download instead
      }
    } else {
      saveFile(blob, name);
    }
    note.textContent = 'Saved. Close this page and open the new copy.';
  });
}

/** Files dropped anywhere on the page: the start screen's, else added to the scene. */
function setupDrop() {
  const drop = $('#drop');
  let depth = 0;
  const hasFiles = (ev) => [...(ev.dataTransfer?.types ?? [])].includes('Files');
  window.addEventListener('dragenter', (ev) => { if (!hasFiles(ev)) return; ev.preventDefault(); depth++; drop.hidden = false; });
  window.addEventListener('dragover', (ev) => { if (!hasFiles(ev)) return; ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; });
  window.addEventListener('dragleave', (ev) => { if (!hasFiles(ev)) return; depth = Math.max(0, depth - 1); if (!depth) drop.hidden = true; });
  window.addEventListener('drop', (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    depth = 0;
    drop.hidden = true;
    if (dropTo) { dropTo(ev.dataTransfer.files); return; }
    if (!started) return;   // still loading the page's own models
    togglePanel($('#tb-files'), $('#files'), true);
    addFiles(ev.dataTransfer.files);
  });
}

function fillHeader(info, size) {
  const many = models.length > 1;
  const name = many ? models.map((r) => r.name).join(' + ') : (models[0]?.name ?? info.document ?? 'Revit model');
  $('#doc-title').textContent = name;
  const counts = {};
  for (const e of elements) counts[e.d.category] = (counts[e.d.category] ?? 0) + 1;
  const m = (v) => v.toLocaleString(undefined, { maximumFractionDigits: 1 });
  const ifc = /^ifc$/i.test(models[0]?.info.source ?? '');
  // one file: its own view and date (a newer version keeps the scene's frame, not its date)
  const own = models[0]?.info ?? info;
  const what = many ? `${models.length} files`
    : ifc ? `${own.schema ?? 'IFC'}${own.application ? ` from ${own.application}` : ''}`
      : `Revit view "${own.view ?? '?'}" · exported ${own.exportedAt ?? '?'}`;
  $('#doc-meta').textContent = `${what} · ${m(size.x)} × ${m(size.z)} m in plan, ${m(size.y)} m high`;
  $('#doc-cats').textContent = `${elements.length} elements: ` + Object.entries(counts)
    .sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${n}`).join(' · ');
}

// grid colours follow the page theme (tokens in the template)
let gridSpec = null;
function applyTheme() {
  if (!gridSpec) return;
  const css = getComputedStyle(document.documentElement);
  const major = css.getPropertyValue('--grid-major').trim() || '#b9c0ca';
  const minor = css.getPropertyValue('--grid-minor').trim() || '#d5dae1';
  if (grid) { overlay.remove(grid); grid.geometry.dispose(); grid.material.dispose(); }
  grid = new THREE.GridHelper(gridSpec.size, gridSpec.cells, major, minor);
  grid.position.y = gridSpec.y;
  grid.material.transparent = true;
  grid.material.opacity = 0.85;
  overlay.add(grid);
  if (colour.scheme) refreshColourTheme();
  invalidate(2);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

// ---------- camera fit ----------
/** Current bounds: for the model, the shown (not ghosted) elements where they are now. */
function boundsOf(obj) {
  if (obj.isBox3) return obj.clone();
  if (obj !== model) return byObject.has(obj) ? byObject.get(obj).box0.clone().translate(byObject.get(obj).offset) : new THREE.Box3().setFromObject(obj, true);
  const b = new THREE.Box3();
  for (const e of elements) if (look.of(e) === 'shown') b.union(e.box0.clone().translate(e.offset));
  b.union(axes.box());
  if (b.isEmpty()) b.setFromObject(model);
  // with a section box, what is left of the model is inside it
  if (cuts.box) {
    const inside = b.clone().intersect(cuts.boxBounds());
    if (!inside.isEmpty()) return inside;
  }
  return b;
}

let flight = null;
function fit(obj, animate = true) {
  const box = boundsOf(obj);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const r = Math.max(sphere.radius, 0.5);
  // fit inside the narrower of the vertical and horizontal fields of view (portrait phones)
  const halfV = THREE.MathUtils.degToRad(camera.fov / 2);
  const halfH = Math.atan(Math.tan(halfV) * camera.aspect);
  const dist = r / Math.sin(Math.min(halfV, halfH));
  const dir = camera.position.clone().sub(controls.target);
  if (!animate || dir.lengthSq() < 1e-6) dir.set(-0.9, 0.75, 1.1);
  dir.normalize();
  camera.near = Math.max(dist / 1000, 0.05);
  camera.far = dist * 50;
  camera.updateProjectionMatrix();
  const to = sphere.center.clone().add(dir.multiplyScalar(dist));
  if (!animate || reducedMotion()) {
    controls.target.copy(sphere.center);
    camera.position.copy(to);
    controls.update();
    invalidate(2);
    return;
  }
  flight = { t: 0, fromPos: camera.position.clone(), fromTgt: controls.target.clone(), toPos: to, toTgt: sphere.center.clone() };
}

/** Highlighted (look.js): the selected element and the elements of the take-off row clicked last. */
function highlight() {
  const list = [...marked].map((i) => elements[i]);
  if (selected) list.push(byObject.get(selected));
  look.setHighlighted(list);
}

// ---------- picking ----------
// A spatial index (BVH) per geometry, built after loading while the browser is idle: a click
// or a measuring snap then tests a few dozen triangles instead of every one. The same
// triangles are tested, so the hits are the same; the index buffer is left as it is.
THREE.Mesh.prototype.raycast = acceleratedRaycast;
const bvh = { pending: 0, built: 0 };
const idleLater = window.requestIdleCallback
  ? (fn) => requestIdleCallback(fn, { timeout: 300 })
  : (fn) => setTimeout(() => fn({ timeRemaining: () => 10 }), 1);
/** Runs work(item) for each item while the browser is idle, then done(). */
function whenIdle(items, work, done) {
  const queue = [...items];
  const step = (deadline) => {
    do {
      const item = queue.shift();
      if (item === undefined) break;
      try { work(item, queue.length); } catch (err) { console.warn(err); }
    } while (queue.length && deadline.timeRemaining() > 4);
    if (queue.length) idleLater(step);
    else done?.();
  };
  idleLater(step);
}
function buildBoundsTrees(done, list = elements) {
  if (window.__rteNoBvh) { done?.(); return; }   // tests compare hits with and without the index
  const geos = new Set();
  for (const e of list) for (const m of e.meshes) if (m.geometry.index && m.geometry.index.count >= 96 && !m.geometry.boundsTree) geos.add(m.geometry);
  const queue = [...geos].sort((a, b) => b.index.count - a.index.count);   // the slowest to search first
  bvh.pending = queue.length;
  whenIdle(queue, (g, left) => {
    g.boundsTree = new MeshBVH(g, { indirect: true });
    bvh.built++;
    bvh.pending = left;
  }, () => { bvh.pending = 0; done?.(); });
}

// Lighter versions of the heaviest geometries, for drawing far away or while moving (lod.js);
// made while the browser is idle, after the spatial index.
const lod = { pending: 0, geometries: 0, done: false };
async function buildLods(list = elements) {
  lod.done = false;
  if (window.__rteNoLod || !(await lodReady())) { lod.done = true; return; }
  // what a geometry costs to draw: its triangles times the elements that share it
  const drawn = new Map();
  for (const e of list) for (const m of e.meshes) {
    if (m.geometry.index) drawn.set(m.geometry, (drawn.get(m.geometry) ?? 0) + m.geometry.index.count / 3);
  }
  const queue = [...drawn].filter(([g, n]) => n >= LOD_MIN_TRIANGLES && g.index.count >= 3 * 32)
    .sort((a, b) => b[1] - a[1]).map(([g]) => g);
  const lods = new Map();
  lod.pending = queue.length;
  whenIdle(queue, (g, left) => {
    const levels = simplifyGeometry(g);
    if (levels.length) lods.set(g, levels);
    lod.pending = left;
  }, () => {
    lod.pending = 0;
    if (lods.size) lod.geometries = batches.addLods(lods);
    lod.done = true;
    invalidate(2);
  });
}

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let selected = null;
const marked = new Set();     // elements of the take-off row clicked last, highlighted like a selection

function rayFrom(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  return raycaster;
}

/**
 * The first hit along the raycaster's ray on what can be seen: the raycaster also hits
 * hidden, ghosted and cut-away geometry, so skip those. min: ignore hits closer than this.
 */
function firstHit(min = 0) {
  for (const hit of raycaster.intersectObject(model, true)) {
    if (hit.distance < min) continue;
    let o = hit.object;
    while (o && !byObject.has(o)) o = o.parent;
    const e = o && byObject.get(o);
    // cuts apply where the element is drawn: exploded, while rays are cast in the model as built
    const drawnAt = e && asBuiltRays ? hit.point.clone().add(e.offset) : hit.point;
    if (e && look.of(e) === 'shown' && cuts.isKept(drawnAt)) {
      // the face normal in world space, towards the viewer
      const normal = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
      if (normal.dot(raycaster.ray.direction) > 0) normal.negate();
      return { e, obj: o, mesh: hit.object, face: hit.face, point: hit.point.clone(), normal, distance: hit.distance };
    }
  }
  return null;
}

function elementAt(ev) {
  rayFrom(ev);
  const hit = firstHit();
  return hit && { obj: hit.obj, point: hit.point, normal: hit.normal };
}

/** For measuring: the surface point under the pointer, or a corner of that face within 12 px. */
function surfaceAt(ev) {
  rayFrom(ev);
  const hit = firstHit();
  if (!hit) return null;
  let point = hit.point, snapped = false;
  if (hit.face) {
    const pos = hit.mesh.geometry.attributes.position;
    const corners = [hit.face.a, hit.face.b, hit.face.c].map((i) =>
      new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(hit.mesh.matrixWorld));
    const W = viewport.clientWidth, H = viewport.clientHeight;
    const screen = corners.map((c) => {
      if (!cuts.isKept(c)) return null;
      const v = c.clone().project(camera);
      return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H];
    });
    const r = renderer.domElement.getBoundingClientRect();
    const k = nearestWithin(screen, [ev.clientX - r.left, ev.clientY - r.top], 12);
    if (k >= 0) { point = corners[k]; snapped = true; }
  }
  return { ...hit, hit: hit.point, point, snapped, anchor: { e: hit.e, local: point.clone().sub(hit.e.offset) } };
}

/** Selects an element (or nothing). point, normal: where it was clicked, for the Hide / Isolate / Cut bar. */
function select(obj, point = null, normal = null) {
  if (obj !== selected) clearMarks();
  if (selected === obj) {
    if (obj && point) showPick(byObject.get(obj), point, normal);
    return;
  }
  selected = obj;
  highlight();
  if (obj) {
    const e = byObject.get(obj);
    showPanel(obj);
    showPick(e, point, normal);
  } else {
    hidePanel();
    hidePick();
  }
  document.body.classList.toggle('inspecting', !!obj);
  markListSelection();
  markTreeSelection();
}

// Cut handles: grabbed before OrbitControls sees the pointer (capture on the parent)
viewport.addEventListener('pointerdown', (ev) => {
  if (!model || ev.button !== 0 || !cuts.count) return;
  const h = cuts.handleAt(rayFrom(ev));
  if (!h || !cuts.beginDrag(h, raycaster.ray)) return;
  ev.stopPropagation();
  ev.preventDefault();
  viewport.setPointerCapture?.(ev.pointerId);
  viewport.classList.add('dragging');
}, { capture: true });
viewport.addEventListener('pointermove', (ev) => {
  if (cuts.drag) { cuts.dragTo(rayFrom(ev).ray); return; }
  if (!ev.buttons) hoverAt = ev;   // handled once per frame; not while orbiting
});
const endDrag = (ev) => {
  if (!cuts.drag) return;
  cuts.endDrag();
  viewport.releasePointerCapture?.(ev.pointerId);
  viewport.classList.remove('dragging');
};
viewport.addEventListener('pointerup', endDrag);
viewport.addEventListener('pointercancel', endDrag);
viewport.addEventListener('pointerleave', () => { hoverAt = null; if (measureMode()) { measure.preview(null); invalidate(); } });

/**
 * Pointer moves: handle cursor, and the measuring preview. Until the spatial index is built a
 * raycast on a big model can take tens of milliseconds: at most one every 50 ms then.
 */
let hoverAt = null, lastHover = 0;
function hover() {
  if (!hoverAt || !model || cuts.drag) return;
  const now = performance.now();
  if (bvh.pending && now - lastHover < 50) return;   // still searching every triangle: not every frame
  lastHover = now;
  const ev = hoverAt;
  hoverAt = null;
  const onHandle = cuts.count > 0 && !!cuts.handleAt(rayFrom(ev));
  viewport.classList.toggle('on-handle', onHandle);
  if (moving) {
    const s = onHandle ? null : surfaceAt(ev);
    measure?.preview(s?.anchor ?? null, s?.snapped, moving.first);
    invalidate();
  } else if (measureMode()) {
    const s = onHandle ? null : surfaceAt(ev);
    measure.preview(s?.anchor ?? null, s?.snapped, mState.first);
    invalidate();
  }
}

let down = null;
let swallowClicksUntil = 0;
document.addEventListener('click', (ev) => {
  if (!swallowClicksUntil) return;
  const swallow = performance.now() < swallowClicksUntil && ev.target !== renderer.domElement;
  swallowClicksUntil = 0;   // only the click that follows the tap
  if (swallow) { ev.preventDefault(); ev.stopPropagation(); }
}, true);
renderer.domElement.addEventListener('pointerdown', (ev) => { down = { x: ev.clientX, y: ev.clientY, t: performance.now() }; });
renderer.domElement.addEventListener('pointerup', (ev) => {
  if (!down || !model || ev.button !== 0) return;
  const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
  if (moved < 6 && performance.now() - down.t < 600) {
    if (moving) pickMoveClick(ev);
    else if (measureMode()) measureClick(ev);
    else {
      const hit = elementAt(ev);
      // a finger tap is followed by a click at the same spot: it must not land on the panel or
      // buttons this tap is about to show there (on phones it hid or isolated the element)
      if (ev.pointerType !== 'mouse') swallowClicksUntil = performance.now() + 500;
      select(hit?.obj ?? null, hit?.point, hit?.normal);
    }
  }
  down = null;
});
renderer.domElement.addEventListener('dblclick', () => model && fit(model));
$('#fit').addEventListener('click', () => model && fit(model));

// Revit's shortcuts for temporary hide / isolate: HH, HI, HC, IC, HR
let chord = null;
window.addEventListener('keydown', (ev) => {
  if (ev.target.closest?.('input, textarea, select')) return;
  const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
  if (ev.ctrlKey || ev.metaKey || ev.altKey) {
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && k === 'z' && model) { ev.preventDefault(); undoVisibility(); }
    return;
  }
  const e = selected && byObject.get(selected);
  if (chord && performance.now() - chord.t < 1500) {
    const pair = chord.key + k;
    chord = null;
    const act = { hh: ['hide', 'element'], hi: ['isolate', 'element'], hc: ['hide', 'category'], ic: ['isolate', 'category'] }[pair];
    if (act && e) { runScope(act[0], act[1], e); return; }
    if (pair === 'hr') { showAll(); return; }
  }
  chord = null;
  if ((k === 'h' || k === 'i') && model) { chord = { key: k, t: performance.now() }; return; }
  if (k === 'Escape') {
    if (!cpick.hidden) closeColourPicker(true);
    else if (!pickMenu.hidden) closePickMenu(true);
    else if (moving) endPickMove();
    else if (measureMode()) escapeMeasuring();
    else { clearMarks(); select(null); }
  }
  if (k === 'f' && model) fit(selected ?? model);
});

// ---------- inspect panel ----------
const panel = $('#panel');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// phones: Hide / Isolate in the inspect sheet (the floating bar has no room there)
const SHEET_ACTIONS = '<div class="pactions">' + ['hide', 'isolate', 'cut'].map((a) => {
  const label = { hide: 'Hide', isolate: 'Isolate', cut: 'Cut' }[a];
  return `<div class="split"><button class="pk-main" type="button" data-act="${a}">${ICONS[a]}${label}</button>` +
    `<button class="pk-more" type="button" data-act="${a}" aria-haspopup="menu" aria-expanded="false" aria-label="More ways to ${a}">▼</button></div>`;
}).join('') + '</div>';
const ACTS = '<span class="acts">' +
  `<button type="button" data-a="copy" title="Copy value" aria-label="Copy value">${ICONS.copy}</button>` +
  `<button type="button" data-a="colour" title="Colour by this parameter" aria-label="Colour by this parameter">${ICONS.colour}</button>` +
  `<button type="button" data-a="filter" title="Filter on value" aria-label="Filter on value">${ICONS.filter}</button></span>`;

/** A property row. field: the name Filter and Colour use; raw: the value a filter rule compares. */
const propRow = (label, field, shown, raw = shown) =>
  `<tr data-f="${esc(field)}" data-v="${esc(raw)}"><th>${esc(label)}</th><td><span class="val">${esc(shown)}</span>${ACTS}</td></tr>`;

function swatches(obj) {
  const seen = new Map();
  obj.traverse((m) => {
    if (!m.isMesh) return;
    const mat = m.material;
    if (!seen.has(mat.name)) seen.set(mat.name, mat.userData?.rgb ?? [160, 160, 160]);
  });
  return [...seen].map(([name, rgb]) =>
    `<li data-f="Material" data-v="${esc(name)}"><span class="sw" style="background:rgb(${rgb.join(',')})"></span>` +
    `<span class="val">${esc(name)}</span>${ACTS}</li>`).join('');
}

function table(obj) {
  return Object.keys(obj ?? {}).sort((a, b) => a.localeCompare(b)).map((k) => propRow(k, k, obj[k])).join('');
}

/** IFC parameters ("Pset_WallCommon.IsExternal") in one fold per property set. */
function setFolds(params, label = '') {
  const groups = new Map();
  for (const k of Object.keys(params ?? {})) {
    const dot = k.indexOf('.');
    const g = dot > 0 ? k.slice(0, dot) : 'Other';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(k);
  }
  return [...groups].sort(([a], [b]) => (b === 'IFC') - (a === 'IFC') || a.localeCompare(b)).map(([g, keys]) =>
    `<details><summary>${esc(label)}${esc(g)} <span>${keys.length}</span></summary><table>${keys.sort((a, b) => a.localeCompare(b))
      .map((k) => propRow(k.slice(g.length + 1) || k, k, params[k])).join('')}</table></details>`).join('');
}

const volumeText = (d) => (d.volume_m3 ? `${d.volume_m3.toLocaleString(undefined, { maximumFractionDigits: 3 })} m³${d.volumeSource === 'computed' ? ' (computed)' : ''}` : null);

function showPanel(obj) {
  const d = obj.userData;
  const ifc = /^ifc$/i.test(byObject.get(obj)?.model.source ?? '');
  const rows = (ifc ? [
    ['IFC class', 'Category', d.category], ['Name', 'IFC.Name', d.name], ['Type', 'Type', d.type], ['Level', 'Level', d.level],
    ['Volume', 'Volume (m³)', volumeText(d), d.volume_m3],
    ['File', 'File', models.length > 1 ? d.file : null],
  ] : [
    ['Category', 'Category', d.category], ['Family', 'Family', d.family], ['Type', 'Type', d.type],
    ['Level', 'Level', d.level], ['Mark', 'Mark', d.mark], ['Comments', 'Comments', d.comments],
    ['Volume', 'Volume (m³)', volumeText(d), d.volume_m3],
    ['Linked model', 'Link', d.link],
    ['File', 'File', models.length > 1 ? d.file : null],
  ]).filter(([, , v]) => v != null && v !== '');
  const nInst = Object.keys(d.params ?? {}).length, nType = Object.keys(d.typeParams ?? {}).length;
  // an IFC element is known by its GlobalId; a Revit one by its element ID
  const [idLabel, idValue] = ifc ? ['GlobalId', d.uniqueId] : ['Element ID', d.id];
  const materials = ifc
    ? (d.materials ?? []).map((m) => `<li data-f="Material" data-v="${esc(m)}"><span class="val">${esc(m)}</span>${ACTS}</li>`).join('')
    : swatches(obj);
  panel.innerHTML = `
    <header class="p-head">
      <div class="p-grip" aria-hidden="true"></div>
      <span class="chip">${esc(d.category)}</span>
      <button class="icon p-close" id="close" type="button" title="Close (Esc)" aria-label="Close">×</button>
    </header>
    <div class="p-body">
    <h2>${esc((ifc ? d.name || d.type : d.type || d.family) || 'Element')}</h2>
    <div class="idrow">
      <span>${idLabel}</span><code>${esc(idValue)}</code>
      <button id="copy" class="ghost" type="button">${ICONS.copy}<span>Copy</span></button>
      <button id="zoom" class="ghost" type="button">${ICONS.zoom}<span>Zoom to</span></button>
    </div>
    ${SHEET_ACTIONS}
    <table class="key">${rows.map((r) => propRow(...r)).join('')}</table>
    ${materials ? `<h3>Materials</h3><ul class="mats">${materials}</ul>` : ''}
    ${ifc ? setFolds(d.params) + setFolds(d.typeParams, 'Type: ') : `
    <details><summary>Instance parameters <span>${nInst}</span></summary><table>${table(d.params)}</table></details>
    <details><summary>Type parameters <span>${nType}</span></summary><table>${table(d.typeParams)}</table></details>`}
    <p class="uid">${esc(ifc ? `${d.category} #${d.id}` : d.uniqueId)}</p>
    </div>`;
  panel.hidden = false;
  sheetOpened();
  $('#close').onclick = () => select(null);
  $('#zoom').onclick = () => fit(obj);
  $('#copy').onclick = async (ev) => {
    const label = ev.currentTarget.querySelector('span');
    if (await copyText(String(idValue))) label.textContent = 'Copied';
    else {
      const range = document.createRange();
      range.selectNodeContents(panel.querySelector('.idrow code'));
      getSelection().removeAllRanges(); getSelection().addRange(range);
      label.textContent = 'Selected';
    }
    setTimeout(() => { label.textContent = 'Copy'; }, 1400);
  };
}
function hidePanel() {
  panel.hidden = true;
  panel.innerHTML = '';
  panel.style.transform = '';
  sheetClosed();
}

// Phones: the inspect panel is a bottom sheet. Besides × (always in view), a swipe down on its
// header closes it, and so does the phone's Back button (opening the sheet adds a history entry).
const isPhone = () => matchMedia('(max-width: 640px)').matches;
let sheetEntry = false;   // a history entry was added for the open sheet
function sheetOpened() {
  if (sheetEntry || !isPhone()) return;
  try { history.pushState({ rteSheet: true }, ''); sheetEntry = true; } catch { /* not allowed here */ }
}
function sheetClosed() {
  if (!sheetEntry) return;
  sheetEntry = false;   // cleared first: the popstate that history.back() causes is then ignored
  try { history.back(); } catch { /* not allowed here */ }
}
window.addEventListener('popstate', () => {
  if (!sheetEntry) return;
  sheetEntry = false;
  select(null);
});

let sheetDrag = null;
panel.addEventListener('pointerdown', (ev) => {
  if (!isPhone() || !ev.target.closest('.p-head') || ev.target.closest('button')) return;
  sheetDrag = { id: ev.pointerId, y: ev.clientY, t: performance.now(), dy: 0, last: ev.clientY, lastT: performance.now(), v: 0 };
  panel.setPointerCapture?.(ev.pointerId);
  panel.classList.add('dragging');
});
panel.addEventListener('pointermove', (ev) => {
  const g = sheetDrag;
  if (!g || ev.pointerId !== g.id) return;
  const now = performance.now();
  // px per ms, downwards positive; at least a frame apart: moves that arrive bunched up are not a flick
  g.v = (ev.clientY - g.last) / Math.max(now - g.lastT, 16);
  g.last = ev.clientY;
  g.lastT = now;
  g.dy = Math.max(0, ev.clientY - g.y);
  panel.style.transform = g.dy ? `translateY(${g.dy}px)` : '';
});
const endSheetDrag = (ev) => {
  const g = sheetDrag;
  if (!g || ev.pointerId !== g.id) return;
  sheetDrag = null;
  panel.releasePointerCapture?.(ev.pointerId);
  panel.classList.remove('dragging');
  if (ev.type === 'pointerup' && (g.dy > 70 || (g.dy > 20 && g.v > 0.5))) { select(null); return; }
  panel.style.transform = '';   // not far enough: back into place
};
panel.addEventListener('pointerup', endSheetDrag);
panel.addEventListener('pointercancel', endSheetDrag);

// row actions; on touch screens a tap on the row shows them
panel.addEventListener('click', async (ev) => {
  const item = ev.target.closest('[data-f]');
  const b = ev.target.closest('.acts button');
  if (!item) return;
  if (!b) {
    const open = !item.classList.contains('open');
    for (const x of panel.querySelectorAll('.open')) x.classList.remove('open');
    item.classList.toggle('open', open);
    return;
  }
  const field = item.dataset.f, value = item.dataset.v;
  if (b.dataset.a === 'copy') {
    const ok = await copyText(item.querySelector('.val').textContent);
    const icon = b.innerHTML;
    b.innerHTML = ok ? ICONS.check : icon;
    b.title = ok ? 'Copied' : 'Copy failed';
    setTimeout(() => { b.innerHTML = icon; b.title = 'Copy value'; }, 1400);
  } else if (b.dataset.a === 'colour') {
    colourBy(field);
  } else {
    filterOnValue(field, value);
  }
});

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* try the old way */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;left:-9999px;top:0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

// ---------- explode ----------
const explode = { mode: 'centre', f: 0, anim: null };

let moved = false;        // explode moved elements this frame: measurements follow
const _local = new THREE.Vector3();
/** Puts the element's node (what clicks hit) at its explode offset `offset`. */
function setNode(e, offset) {
  // the offset is in the scene's frame; a file placed turned takes it in its own
  const inv = e.model.inverse;
  e.obj.position.copy(e.orig).add(inv ? _local.copy(offset).applyMatrix3(inv) : offset);
  e.obj.updateMatrixWorld(true);   // not in the drawn scene: picking and the batches need it now
}
function place(e) {
  setNode(e, e.offset);
  for (const m of e.meshes) batches.move(m);
  moved = true;
}

/** Moves every element towards its explode target (animated unless reduced motion). */
function updateExplode(animate = true) {
  const items = elements.map((e) => ({ center: [e.center0.x, e.center0.y, e.center0.z], category: e.d.category, shown: look.of(e) !== 'hidden' }));
  const targets = explodeOffsets(items, explode.mode, explode.f, modelRadius);
  elements.forEach((e, i) => { e.from.copy(e.offset); e.to.fromArray(targets[i]); });
  if (!animate || reducedMotion()) {
    for (const e of elements) { e.offset.copy(e.to); place(e); }
    explode.anim = null;
    return;
  }
  explode.anim = { start: performance.now(), duration: 450 };
}

/** Moves the elements a step of the explode animation; true while it runs. */
function stepExplode(now) {
  const a = explode.anim;
  if (!a) return false;
  const t = Math.min((now - a.start) / a.duration, 1);
  const k = ease(t);
  for (const e of elements) {
    if (t >= 1) e.offset.copy(e.to);   // exact end values: 0 % restores the original positions
    else e.offset.lerpVectors(e.from, e.to, k);
    place(e);
  }
  if (t >= 1) explode.anim = null;
  return true;
}

function setupExplode() {
  const amount = $('#explode-amount'), value = $('#explode-value');
  const setAmount = (pct) => {
    explode.f = pct / 100;
    amount.value = String(pct);
    value.textContent = `${pct}%`;
    updateExplode();
  };
  amount.addEventListener('input', () => setAmount(Number(amount.value)));
  $('#explode-reset').addEventListener('click', () => setAmount(0));
  for (const b of document.querySelectorAll('#explode-mode button')) {
    b.addEventListener('click', () => {
      explode.mode = b.dataset.mode;
      for (const x of document.querySelectorAll('#explode-mode button')) x.setAttribute('aria-pressed', String(x === b));
      updateExplode();
    });
  }
}

// ---------- filter ----------
const filter = emptyFilter();
let resultMode = 'isolate';     // isolate | hide (matching); the filter's "Ghost" is isolate with the Ghost cube on
// The Ghost cube in the visibility bar (look.js), remembered in this browser
const GHOST_KEY = 'rte-ghost';
let listOrder = [];              // elements sorted for the results list
const LIST_LIMIT = 300;
const canonicalName = new Map(); // lower-case parameter name -> name as written in the model
const resolveName = (n) => canonicalName.get(n.toLocaleLowerCase()) ?? n;

function debounce(fn, ms) {
  let t = 0;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

function applyFilter() {
  const active = filterActive(filter);
  let n = 0;
  for (const e of elements) {
    e.match = !active || matches(e, filter, resolveName);
    if (e.match) n++;
  }
  $('#f-count').textContent = active ? `${n} of ${elements.length} elements` : `${elements.length} elements`;
  const badge = $('#tb-filter-n');
  badge.hidden = !active;
  badge.textContent = String(n);
  applyVisibility();
}
const applyFilterSoon = debounce(applyFilter, 120);

// ---------- the Look: hidden, ghost or shown (look.js), with hide / isolate on top of the filter ----------
/** Coloured by a parameter, and the element has no value for it (grey "(none)"). */
const colourless = (e) => !!colour.scheme &&
  (colour.byMesh ? e.meshes.every((m) => meshTone.get(m) === 'none') : e.tone === 'none');
/** Colour by parameter's colour for a mesh, or null when it is off (the mesh's own colour). */
const colourOf = (e, m) => (colour.scheme ? colour.tones[colour.byMesh ? meshTone.get(m) : e.tone] || '#a0a0a0' : null);
const look = new Look(elements, {
  draw: (m, l) => batches?.draw(m, l),
  onDraw: () => invalidate(),
  colourOf,
  noColour: colourless,
  ghostCube: (() => { try { return localStorage.getItem(GHOST_KEY) === '1'; } catch { return false; } })(),
});

/** Shows, hides and ghosts every element from the filter result, colour and the hand-made hide / isolate. */
function applyVisibility() {
  look.setFilter({ active: filterActive(filter), mode: resultMode });
  look.refresh();
  if (selected) {
    const s = byObject.get(selected);
    if (look.of(s) !== 'shown') select(null);
  }
  axes.update();
  renderList();
  renderVisibility();
  renderTree();
  syncLegend();
  renderQtoSoon();
  if (explode.f > 0) updateExplode();
}

function hideElements(list) {
  look.hide(list);
  applyVisibility();
}
/** Unticked in the colour legend: hidden, or a ghost with the cube on. */
function leaveOut(list) {
  look.leaveOut(list);
  applyVisibility();
}
function isolateElements(list) {
  look.isolate(list);
  applyVisibility();
}
/** Makes hand-hidden elements visible again (the filter still applies). */
function revealElements(list) {
  look.reveal(list);
  applyVisibility();
}
function showAll() {
  if (look.showAll()) applyVisibility();
}
function undoVisibility() {
  if (look.undo()) applyVisibility();
}

function setGhostRest(on) {
  look.setGhostCube(on);
  try { localStorage.setItem(GHOST_KEY, on ? '1' : '0'); } catch { /* private window */ }
  renderFilterMode();
  applyVisibility();
}
/** The filter's Isolate / Ghost / Hide matching buttons: Ghost is Isolate with the cube on. */
const filterMode = () => (resultMode === 'isolate' && look.ghostCube ? 'ghost' : resultMode);
function renderFilterMode() {
  for (const b of document.querySelectorAll('#f-mode button')) b.setAttribute('aria-pressed', String(b.dataset.mode === filterMode()));
}

function renderVisibility() {
  const v = look.summary();
  const h = v.hidden + (look.ghostCube ? 0 : v.offOnly);
  const n = (k) => `${k} element${k === 1 ? '' : 's'}`;
  const handMade = v.hidden + v.off > 0 || v.isolated != null;
  const active = filterActive(filter);
  $('#vis').hidden = !handMade && !active && !colour.scheme;
  const matching = active ? elements.filter((e) => e.match).length : 0;
  $('#vis-text').textContent = [
    active && `Filter: ${matching} of ${elements.length}`,
    colour.scheme && `Colour: ${resolveName(colour.field.trim())}`,
    v.isolated != null && `Isolated: ${n(v.isolated)}`,
    h && `Hidden: ${n(h)}`,
    look.ghostCube && v.offOnly && `Transparent: ${n(v.offOnly)}`,
  ].filter(Boolean).join(' · ');
  $('#vis-ghost').setAttribute('aria-pressed', String(look.ghostCube));
  $('#vis-all').hidden = !handMade;
  $('#vis-undo').hidden = !handMade && !v.undo;
  $('#vis-undo').disabled = !v.undo;
}

/** Elements like e: the same element, type, family, category or level. */
const SCOPES = [
  { id: 'element', label: 'This element', like: (x, e) => x === e },
  { id: 'type', label: 'Same type', like: (x, e) => x.d.category === e.d.category && x.d.family === e.d.family && x.d.type === e.d.type },
  { id: 'family', label: 'Same family', like: (x, e) => x.d.category === e.d.category && x.d.family === e.d.family },
  { id: 'category', label: 'Same category', like: (x, e) => x.d.category === e.d.category },
  { id: 'level', label: 'Same level', like: (x, e) => !!e.d.level && x.d.level === e.d.level, when: (e) => !!e.d.level },
];
const alike = (e, scope) => elements.filter((x) => SCOPES.find((s) => s.id === scope).like(x, e));
const CUT_OPTIONS = [
  { id: 'plane', label: 'Add cut', title: 'A section plane on the clicked face; drag the arrow to move it' },
  { id: 'box', label: 'Box cut', title: 'A section box around this element, turned to fit it in plan; drag the arrows to resize it, the round arrow to turn it' },
];
function runScope(action, scope, e) {
  if (action === 'cut') { if (scope === 'box') boxCut(e); else planeCut(e); return; }
  const list = alike(e, scope);
  if (action === 'hide') hideElements(list); else isolateElements(list);
}

// ---------- Hide / Isolate: a bar at the clicked point (in the inspect sheet on phones) ----------
const pickBar = $('#pick'), pickDot = $('#pick-dot'), pickMenu = $('#pk-menu');
const pickAt = new THREE.Vector3();     // the clicked point, without the explode offset
const pickNdc = new THREE.Vector3();
let pickSize = null;

let pickNormal = null;                  // the clicked face's normal, towards the viewer
function showPick(e, point, normal = null) {
  pickAt.copy(point ? point.clone().sub(e.offset) : e.center0);
  pickNormal = point && normal ? normal.clone() : null;
  closePickMenu();
  pickBar.hidden = false;
  pickDot.hidden = false;
  pickSize = { w: pickBar.offsetWidth, h: pickBar.offsetHeight };
  placePick();
}
function hidePick() {
  closePickMenu();
  pickBar.hidden = true;
  pickDot.hidden = true;
}

/** Where the bar and dot may go: the window, less the inspect panel (right side, or bottom on phones). */
function freeArea() {
  const W = viewport.clientWidth, H = viewport.clientHeight, g = 8;
  const a = { l: g, t: g, r: W - g, b: H - g };
  if (!panel.hidden) {
    const p = panel.getBoundingClientRect();
    if (p.left > W * 0.3) a.r = p.left - g; else a.b = p.top - g;
  }
  if (!qtoEl.hidden) a.b = Math.min(a.b, qtoEl.getBoundingClientRect().top - g);
  return a;
}

/** Keeps the bar beside the clicked point as the camera moves; the dot only while the point is in view. */
function placePick() {
  if (pickBar.hidden || !selected) return;
  const e = byObject.get(selected);
  pickNdc.copy(pickAt).add(e.offset).project(camera);
  const W = viewport.clientWidth, H = viewport.clientHeight;
  const x = ((pickNdc.x + 1) / 2) * W, y = ((1 - pickNdc.y) / 2) * H;
  const a = freeArea();
  const front = pickNdc.z < 1;
  const inside = front && x >= a.l && x <= a.r && y >= a.t && y <= a.b;
  pickDot.style.visibility = inside ? '' : 'hidden';
  if (inside) pickDot.style.transform = `translate(${x}px, ${y}px)`;
  if (!front || !pickSize.w) return;   // behind the camera, or the bar is not shown (phones)
  const { w, h } = pickSize;
  const px = Math.max(a.l, Math.min(x - w / 2, a.r - w));
  let py = y - h - 18;
  if (py < a.t) py = y + 18;
  py = Math.max(a.t, Math.min(py, a.b - h));
  pickBar.style.transform = `translate(${Math.round(px)}px, ${Math.round(py)}px)`;
}

/** The menu of a ▼ button: this element, same type, family, category or level. */
function openPickMenu(action, opener) {
  const e = byObject.get(selected);
  const verb = { hide: 'Hide', isolate: 'Isolate', cut: 'Cut' }[action];
  pickMenu.innerHTML = action === 'cut'
    ? CUT_OPTIONS.map((o) => `<button type="button" role="menuitem" data-scope="${o.id}" title="${esc(o.title)}"><span>${esc(o.label)}</span></button>`).join('')
    : SCOPES.filter((s) => !s.when || s.when(e)).map((s) => {
      const n = s.id === 'element' ? 1 : alike(e, s.id).length;
      const what = { type: e.d.type, family: e.d.family, category: e.d.category, level: e.d.level }[s.id];
      return `<button type="button" role="menuitem" data-scope="${s.id}" title="${esc(verb)}${what ? `: ${esc(what)}` : ''}">` +
        `<span>${esc(s.label)}</span><span class="n">${n}</span></button>`;
    }).join('');
  pickMenu.dataset.action = action;
  pickMenu.setAttribute('aria-label', `${verb}…`);
  for (const b of document.querySelectorAll('.pk-more')) b.setAttribute('aria-expanded', String(b === opener));
  pickMenu.hidden = false;
  // under the button, or above it when there is no room below
  const r = opener.closest('.pk-act, .split').getBoundingClientRect();
  const mw = pickMenu.offsetWidth, mh = pickMenu.offsetHeight, W = innerWidth, H = innerHeight;
  const left = Math.max(8, Math.min(r.left, W - mw - 8));
  const top = r.bottom + 6 + mh <= H - 8 ? r.bottom + 6 : Math.max(8, r.top - 6 - mh);
  pickMenu.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  pickMenu.querySelector('button')?.focus();
}
function closePickMenu(refocus = false) {
  if (pickMenu.hidden) return;
  const opener = document.querySelector('.pk-more[aria-expanded="true"]');
  pickMenu.hidden = true;
  for (const b of document.querySelectorAll('.pk-more')) b.setAttribute('aria-expanded', 'false');
  if (refocus) opener?.focus();
}

function setupPick() {
  // the floating bar and the row in the inspect sheet share these handlers
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('.pk-main[data-act], .pk-more[data-act]');
    if (!b || !selected) return;
    if (b.classList.contains('pk-main')) runScope(b.dataset.act, b.dataset.act === 'cut' ? 'plane' : 'element', byObject.get(selected));
    else if (!pickMenu.hidden && b.getAttribute('aria-expanded') === 'true') closePickMenu();
    else openPickMenu(b.dataset.act, b);
  });
  $('#pk-close').addEventListener('click', () => select(null));
  pickMenu.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-scope]');
    if (!b || !selected) return;
    const action = pickMenu.dataset.action;
    closePickMenu();
    runScope(action, b.dataset.scope, byObject.get(selected));
  });
  pickMenu.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    ev.preventDefault();
    const items = [...pickMenu.querySelectorAll('button')];
    const i = items.indexOf(document.activeElement);
    items[(i + (ev.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  });
  // the menu stays where it opened: close it when the view moves or something else is clicked
  document.addEventListener('pointerdown', (ev) => {
    if (!pickMenu.hidden && !pickMenu.contains(ev.target) && !ev.target.closest('.pk-more')) closePickMenu();
  });
  renderer.domElement.addEventListener('wheel', () => closePickMenu(), { passive: true });
  $('#vis-undo').addEventListener('click', undoVisibility);
  $('#vis-all').addEventListener('click', showAll);
  $('#vis-ghost').addEventListener('click', () => setGhostRest(!look.ghostCube));
}

function renderList() {
  const list = $('#f-list');
  const shownItems = listOrder.filter((e) => e.match);
  const items = shownItems.slice(0, LIST_LIMIT).map((e) =>
    `<li><button type="button" data-i="${e.i}"${selected === e.obj ? ' aria-current="true"' : ''}${look.handHidden(e) ? ' class="off"' : ''}>` +
    `<span class="cat">${esc(e.d.category)}</span><span class="nm">${esc(e.d.type || e.d.family || '')}</span>` +
    `<code>${esc(e.d.id)}</code></button></li>`);
  if (shownItems.length > LIST_LIMIT) {
    items.push(`<li class="more">…and ${shownItems.length - LIST_LIMIT} more. Narrow the filter to list them.</li>`);
  }
  if (!shownItems.length) items.push('<li class="more">No element matches.</li>');
  list.innerHTML = items.join('');
}

function markListSelection() {
  for (const b of document.querySelectorAll('#f-list button[aria-current]')) b.removeAttribute('aria-current');
  if (!selected) return;
  const e = byObject.get(selected);
  document.querySelector(`#f-list button[data-i="${e.i}"]`)?.setAttribute('aria-current', 'true');
}

function buildFacets() {
  const host = $('#f-facets');
  host.innerHTML = '';
  for (const f of FACETS) {
    if (f.key === 'file' && models.length < 2) continue;
    const counts = new Map();
    for (const e of elements) for (const v of new Set(facetValues(e.d, f))) counts.set(v, (counts.get(v) ?? 0) + 1);
    const values = [...counts.keys()].sort((a, b) =>
      (a === NONE) - (b === NONE) || a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    const det = document.createElement('details');
    det.className = 'facet';
    det.dataset.facet = f.key;
    det.innerHTML =
      `<summary>${esc(f.label)} <span>${values.length}</span><span class="off" hidden></span></summary>` +
      '<div class="fl-actions"><button type="button" class="link" data-all>All</button>' +
      '<button type="button" class="link" data-none>None</button></div>' +
      `<ul class="fl">${values.map((v) =>
        `<li><label><input type="checkbox" checked value="${esc(v)}"><span class="v">${esc(v)}</span>` +
        `<span class="c">${counts.get(v)}</span></label></li>`).join('')}</ul>`;
    const excluded = filter.excluded[f.key];
    const off = det.querySelector('.off');
    const sync = () => {
      for (const cb of det.querySelectorAll('input')) cb.checked = !excluded.has(cb.value);
      off.hidden = !excluded.size;
      off.textContent = `${excluded.size} off`;
    };
    det.addEventListener('change', (ev) => {
      const cb = ev.target;
      if (cb.checked) excluded.delete(cb.value); else excluded.add(cb.value);
      sync();
      applyFilter();
    });
    det.querySelector('[data-all]').onclick = () => { excluded.clear(); sync(); applyFilter(); };
    det.querySelector('[data-none]').onclick = () => { for (const v of values) excluded.add(v); sync(); applyFilter(); };
    det.sync = sync;
    host.appendChild(det);
  }
}

function renderRules() {
  const host = $('#f-rules');
  host.innerHTML = '';
  filter.rules.forEach((rule, idx) => {
    const row = document.createElement('div');
    row.className = 'rule';
    row.innerHTML =
      `<input class="field r-name" list="f-names" placeholder="Parameter, e.g. Volume" aria-label="Parameter" value="${esc(rule.name)}">` +
      `<select class="field r-op" aria-label="Operator">${OPERATORS.map((o) =>
        `<option value="${o.id}"${o.id === rule.op ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>` +
      `<input class="field r-val" placeholder="Value" aria-label="Value" value="${esc(rule.value)}">` +
      '<button type="button" class="icon r-del" title="Remove this rule" aria-label="Remove this rule">×</button>';
    const val = row.querySelector('.r-val');
    const syncValue = () => { val.disabled = !operatorNeedsValue(rule.op); };
    row.querySelector('.r-name').addEventListener('input', (ev) => { rule.name = ev.target.value; applyFilterSoon(); });
    row.querySelector('.r-op').addEventListener('change', (ev) => { rule.op = ev.target.value; syncValue(); applyFilter(); });
    val.addEventListener('input', () => { rule.value = val.value; applyFilterSoon(); });
    row.querySelector('.r-del').addEventListener('click', () => { filter.rules.splice(idx, 1); renderRules(); applyFilter(); });
    syncValue();
    host.appendChild(row);
  });
  $('#f-combine-wrap').hidden = filter.rules.length < 2;
}

/** Parameter names, the results list and the facets, from every element of every file. */
function refreshFilterData() {
  // parameter names for the rule autocomplete: every instance and type parameter, plus fields
  const names = new Set(Object.keys(FIELDS));
  if (models.length < 2) names.delete('File');
  if (!elements.some((e) => e.d.volumeSource)) names.delete('Volume source');
  for (const e of elements) {
    for (const k of Object.keys(e.d.params ?? {})) names.add(k);
    for (const k of Object.keys(e.d.typeParams ?? {})) names.add(k);
  }
  const sorted = [...names].sort((a, b) => a.localeCompare(b));
  canonicalName.clear();
  for (const n of sorted) if (!canonicalName.has(n.toLocaleLowerCase())) canonicalName.set(n.toLocaleLowerCase(), n);
  $('#f-names').innerHTML = sorted.map((n) => `<option value="${esc(n)}"></option>`).join('');

  listOrder = [...elements].sort((a, b) =>
    String(a.d.category).localeCompare(String(b.d.category)) ||
    String(a.d.type ?? '').localeCompare(String(b.d.type ?? ''), undefined, { numeric: true }) ||
    (typeof a.d.id === 'number' && typeof b.d.id === 'number' ? a.d.id - b.d.id : String(a.d.id).localeCompare(String(b.d.id))));
  buildFacets();
  for (const det of document.querySelectorAll('#f-facets details')) det.sync();
  $('#c-quick [data-field="File"]').hidden = models.length < 2;
}

function setupFilter() {
  refreshFilterData();
  renderRules();

  const search = $('#f-search');
  search.addEventListener('input', () => { filter.search = search.value; applyFilterSoon(); });
  search.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') applyFilter(); });
  for (const b of document.querySelectorAll('#f-mode button')) {
    b.addEventListener('click', () => {
      // Ghost is Isolate with the rest transparent: the same as the cube in the visibility bar
      resultMode = b.dataset.mode === 'hide' ? 'hide' : 'isolate';
      if (b.dataset.mode !== 'hide') look.setGhostCube(b.dataset.mode === 'ghost');
      try { localStorage.setItem(GHOST_KEY, look.ghostCube ? '1' : '0'); } catch { /* private window */ }
      renderFilterMode();
      applyFilter();
    });
  }
  renderFilterMode();
  $('#f-add').addEventListener('click', () => {
    filter.rules.push({ name: '', op: 'eq', value: '' });
    renderRules();
    $('#f-rules').lastElementChild?.querySelector('.r-name')?.focus();
  });
  $('#f-combine').addEventListener('change', (ev) => { filter.combine = ev.target.value; applyFilter(); });
  $('#f-clear').addEventListener('click', () => {
    const fresh = emptyFilter();
    filter.search = '';
    filter.rules = fresh.rules;
    filter.combine = 'and';
    for (const f of FACETS) filter.excluded[f.key].clear();
    search.value = '';
    $('#f-combine').value = 'and';
    for (const det of document.querySelectorAll('#f-facets details')) det.sync();
    renderRules();
    applyFilter();
  });
  $('#f-list').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-i]');
    if (!b) return;
    const e = elements[Number(b.dataset.i)];
    if (look.handHidden(e)) revealElements([e]);   // picked from the list: show it again
    select(e.obj);
    fit(e.obj);
  });
  $('#f-copy').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    const chosen = elements.filter((e) => e.match);
    // elements of linked models have IDs of the link document, IFC ones have none of Revit's:
    // Revit's Select by ID can't use them
    const ids = chosen.filter((e) => !e.d.link && !/^ifc$/i.test(e.model.source)).map((e) => e.d.id);
    const skipped = chosen.length - ids.length;
    const ok = ids.length > 0 && await copyText(ids.join(','));
    btn.textContent = !ids.length ? 'No IDs to copy' : ok ? `Copied ${ids.length} IDs` : 'Copy failed';
    btn.title = skipped ? `${skipped} elements from linked models or IFC files were left out` : btn.title;
    setTimeout(() => { btn.textContent = 'Copy filtered IDs'; }, 1800);
  });
  applyFilter();
}

// ---------- tools ----------
// opening the Measure panel starts measuring; closing it stops
const PANEL_HOOKS = {
  files: (open) => { if (open) markTreeSelection(); },
  measure: (open) => (open ? startMeasuring() : stopMeasuring()),
  qto: (open) => qtoOpened(open),
};
function setPanel(button, section, open) {
  const was = !section.hidden;
  section.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  if (was !== open) PANEL_HOOKS[section.id]?.(open);
}
function togglePanel(button, section, open = section.hidden) {
  // phones have room for one tool panel at a time
  if (open && matchMedia('(max-width: 640px)').matches) {
    for (const b of document.querySelectorAll('#tools .tool[aria-controls]')) {
      if (b !== button) setPanel(b, document.getElementById(b.getAttribute('aria-controls')), false);
    }
  }
  setPanel(button, section, open);
}

// ---------- cuts ----------
/** Add cut: a plane on the clicked face that keeps what is behind it; from the list, a plan cut through the middle. */
function planeCut(e) {
  const size = THREE.MathUtils.clamp(e.box0.getSize(new THREE.Vector3()).length() * 1.2, 1, modelRadius * 1.5);
  if (pickNormal) {
    cuts.addPlane(pickAt.clone().add(e.offset), snapNormal(pickNormal).negate(), size);
  } else {
    cuts.addPlane(e.center0.clone().add(e.offset), new THREE.Vector3(0, -1, 0), size);
  }
}

/** Box cut: a section box a little bigger than the element, and the view fitted to it. */
function boxCut(e) {
  const { box, angle } = fittedBox(e);
  box.expandByScalar(Math.max(box.getSize(new THREE.Vector3()).length() * 0.05, 0.05));
  cuts.setBox(box, angle);
  fit(cuts.boxBounds());
}

/**
 * The box around an element where it is drawn now, turned about the vertical to fit it the
 * tightest in plan (a skewed beam or wall, a bridge deck). An element that a box square to the
 * axes fits nearly as well (a column, a round pier) gets that one: { box (in the turned frame), angle }.
 */
const TURN_GAIN = 0.97;   // turn only when the box's plan gets at least 3% smaller
function fittedBox(e) {
  const square = { box: e.box0.clone().translate(e.offset), angle: 0 };
  let n = 0;
  for (const m of e.meshes) n += m.geometry.attributes.position.count;
  if (n < 3) return square;
  const world = new Float64Array(n * 3), plan = new Float64Array(n * 2);
  const v = new THREE.Vector3();
  let k = 0;
  for (const m of e.meshes) {
    m.updateWorldMatrix(true, false);
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++, k++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      world[3 * k] = v.x; world[3 * k + 1] = v.y; world[3 * k + 2] = v.z;
      plan[2 * k] = v.x; plan[2 * k + 1] = -v.z;   // Revit x, y: anticlockwise seen from above
    }
  }
  const t = bestTurn(plan);
  if (!(t.area < t.axisArea * TURN_GAIN)) return square;
  const back = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -t.angle);
  const box = new THREE.Box3();
  for (let i = 0; i < n; i++) box.expandByPoint(v.set(world[3 * i], world[3 * i + 1], world[3 * i + 2]).applyQuaternion(back));
  return { box, angle: t.angle };
}

/** Degrees with up to two decimals, for the box's turn field. */
const degrees = (a) => Math.round(THREE.MathUtils.radToDeg(a) * 100) / 100;

let cutsKey = '';
function renderCuts() {
  invalidate(2);
  const card = $('#cuts'), list = $('#cut-list');
  card.hidden = !cuts.count;
  const key = cuts.items.map((i) => i.id).join(',') + (cuts.box ? ',box' : '');
  const range = Math.ceil(Math.max(modelRadius * 2, 1));   // whole metres: the 0.01 m steps count from it
  if (key !== cutsKey) {
    cutsKey = key;
    list.innerHTML = cuts.items.map((item, n) =>
      `<li data-id="${item.id}"><span class="cl">Cut ${n + 1}</span>` +
      `<input type="range" min="${-range}" max="${range}" step="0.01" value="${item.offset}" aria-label="Move cut ${n + 1}">` +
      `<output></output><button type="button" class="ghost" data-a="flip" title="Keep the other side">Flip</button>` +
      `<button type="button" class="icon" data-a="remove" title="Remove this cut" aria-label="Remove cut ${n + 1}">×</button></li>`).join('') +
      (cuts.box ? '<li data-id="box"><span class="cl">Box</span>' +
        '<label class="turn" title="Turn the box about the vertical, anticlockwise seen from above. Or drag the round arrow on its top corner; the straight arrows resize it.">' +
        `${ICONS.turn}<input type="number" step="1" min="-180" max="180" aria-label="Turn the section box, degrees"><span>°</span></label>` +
        '<button type="button" class="ghost" data-a="fit">Zoom to</button>' +
        '<button type="button" class="icon" data-a="remove" title="Remove the section box" aria-label="Remove the section box">×</button></li>' : '');
  }
  for (const item of cuts.items) {
    const li = list.querySelector(`li[data-id="${item.id}"]`);
    const input = li.querySelector('input');
    if (document.activeElement !== input) input.value = String(item.offset);
    li.querySelector('output').textContent = `${item.offset >= 0 ? '+' : '−'}${metres(Math.abs(item.offset))} m`;
  }
  if (cuts.box) {
    const turn = list.querySelector('li[data-id="box"] input');
    if (document.activeElement !== turn) turn.value = String(degrees(cuts.box.angle));
  }
  $('#cut-count').textContent = cuts.count ? `${cuts.count}` : '';
}

function setupCuts() {
  const list = $('#cut-list');
  const itemOf = (li) => (li.dataset.id === 'box' ? cuts.box : cuts.items.find((i) => String(i.id) === li.dataset.id));
  list.addEventListener('input', (ev) => {
    const li = ev.target.closest('li');
    const item = li && itemOf(li);
    if (item?.kind === 'plane') cuts.setOffset(item, Number(ev.target.value));
    else if (item?.kind === 'box' && ev.target.value.trim() !== '') cuts.setBoxAngle(THREE.MathUtils.degToRad(Number(ev.target.value)));
  });
  list.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-a]');
    const item = b && itemOf(b.closest('li'));
    if (!item) return;
    if (b.dataset.a === 'remove') cuts.remove(item);
    else if (b.dataset.a === 'flip') cuts.flip(item);
    else if (b.dataset.a === 'fit') fit(cuts.boxBounds());
  });
  $('#cut-clear').addEventListener('click', () => cuts.clear());
}

// ---------- measure ----------
const mState = { mode: 'distance', active: false, first: null, note: '' };
const measureMode = () => mState.active && !!measure;
const MEASURE_NOTES = {
  distance: 'Click two points. A corner within a few pixels is snapped to.',
  distance2: 'Click the second point. Esc starts again.',
  laser: 'Click a surface: the laser measures along it to its edges, through the element (thickness) and out to the next surface.',
  point: 'Click a point for its coordinates: survey (East, North) when the model has them, else Revit internal.',
};

function startMeasuring() {
  mState.active = true;
  mState.first = null;
  mState.note = '';
  viewport.classList.add('measuring');
  syncMeasure();
}
function stopMeasuring() {
  mState.active = false;
  mState.first = null;
  measure?.preview(null);
  viewport.classList.remove('measuring');
  syncMeasure();
}
function escapeMeasuring() {
  if (mState.first) { mState.first = null; measure.preview(null); syncMeasure(); return; }
  togglePanel($('#tb-measure'), $('#measure'), false);
}

function syncMeasure() {
  for (const b of document.querySelectorAll('#m-mode button')) b.setAttribute('aria-pressed', String(mState.active && b.dataset.mode === mState.mode));
  const key = mState.mode === 'distance' && mState.first ? 'distance2' : mState.mode;
  $('#m-note').textContent = mState.note || MEASURE_NOTES[key];
}

function measureClick(ev) {
  const s = surfaceAt(ev);
  if (!s) return;
  mState.note = '';
  if (mState.mode === 'point') measure.addPoint(s.anchor);
  else if (mState.mode === 'distance') {
    if (!mState.first) { mState.first = s.anchor; syncMeasure(); return; }
    measure.addDistance(mState.first, s.anchor);
    mState.first = null;
    measure.preview(null);
  } else {
    laser(s);
  }
  syncMeasure();
  renderMeasures();
}

const LASER = { a: '#e34948', b: '#2a78d6', clear: '#008300', thickness: '#eda100' };

/** The triangle corners of a mesh in world space, for faceEdgeDirection (three reused vectors). */
function meshCorners(mesh) {
  const pos = mesh.geometry.attributes.position, idx = mesh.geometry.index;
  const tmp = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  return {
    count: idx ? idx.count : pos.count,
    at: (i) => tmp[i % 3].fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(mesh.matrixWorld),
  };
}

/**
 * 3-axis laser from a clicked surface, square to that surface and to the element:
 * - along it, both ways in two directions, to where it ends. On a floor, deck or footing:
 *   along the face's nearest edge and square to it (so a skewed footing is measured along its
 *   own sides, not the project grid); on a wall: along it and up it. These rays run half way
 *   into the element, so they leave it at its edges and don't graze small steps on the face,
 *   and curved faces don't end them early. Shown as one total each: length, width or height.
 * - through the element: its thickness there;
 * - straight out: the clear distance to the next surface in front.
 */
/**
 * Runs fn with the model put back as built (no explode offsets) for picking: what the laser
 * hits and how far, then as when nothing is exploded. Only the picked copy moves; what is
 * drawn (the batches) stays exploded.
 */
let asBuiltRays = false;
function asBuilt(fn) {
  const moved = elements.filter((e) => e.offset.lengthSq() > 0);
  if (!moved.length) return fn();
  for (const e of moved) { e.obj.position.copy(e.orig); e.obj.updateMatrixWorld(true); }
  asBuiltRays = true;
  try {
    return fn();
  } finally {
    asBuiltRays = false;
    for (const e of moved) setNode(e, e.offset);
  }
}

function laser(s) {
  asBuilt(() => laserAsBuilt(s));
}

/** The laser, in the model as built (see asBuilt): s is the clicked surface, where it is drawn. */
function laserAsBuilt(s) {
  const P = s.hit.clone().sub(s.e.offset);   // the clicked point, as built
  const n = s.normal.clone().normalize();          // the face normal, towards the viewer
  const up = REVIT_AXES.Z;
  const flat = Math.abs(n.dot(up)) > 0.7;          // floors, decks, footings, roofs
  let a;
  if (flat) {
    const corners = meshCorners(s.mesh);
    a = faceEdgeDirection(corners.at, corners.count, n, P)
      ?? REVIT_AXES.X.clone().addScaledVector(n, -n.dot(REVIT_AXES.X)).normalize();
  } else {
    a = new THREE.Vector3().crossVectors(up, n).normalize();   // walls: along the face
  }
  const b = new THREE.Vector3().crossVectors(n, a).normalize();  // square to a, in the face
  const cast = (from, dir) => {
    raycaster.set(from, dir);
    raycaster.far = modelRadius * 8;
    const h = firstHit(1e-4);
    raycaster.far = Infinity;
    return h;
  };
  const anchorAt = (p, e) => ({ e, local: p.clone() });   // points as built are already local
  const origin = anchorAt(P, s.e);
  const beams = [];

  // through the element: only the same element's other side counts as its thickness
  const back = cast(P, n.clone().negate());
  const thickness = back && back.e === s.e ? back.distance : null;
  if (thickness != null) {
    const to = anchorAt(back.point, back.e);
    beams.push({ label: 'thickness', colour: LASER.thickness, from: origin, to, d: thickness, at: [origin, to, 1] });
  }
  // straight out to the next surface
  const front = cast(P, n);
  if (front) beams.push({ label: 'clear', colour: LASER.clear, from: origin, to: anchorAt(front.point, front.e), d: front.distance });

  // along the face, half way into the element; drawn on the face, one line and one total each way
  const inset = thickness != null ? thickness / 2 : 0.001;
  const Q = P.clone().addScaledVector(n, -inset);
  const along = [];
  for (const [dir, colour] of [[a, LASER.a], [b, LASER.b]]) {
    const end = {}, half = {};
    for (const sign of [1, -1]) {
      const h = cast(Q, dir.clone().multiplyScalar(sign));
      half[sign] = h ? h.distance : null;
      end[sign] = h ? anchorAt(h.point.clone().addScaledVector(n, inset), s.e) : origin;
    }
    const span = half[1] != null || half[-1] != null ? (half[1] ?? 0) + (half[-1] ?? 0) : null;
    along.push({ dir, colour, plus: half[1], minus: half[-1], span, from: end[-1], to: end[1] });
  }
  // names: on a wall, length along it and height up it; on a floor, the longer one is the length
  if (flat) {
    along.sort((x, y) => (y.span ?? -1) - (x.span ?? -1));
    along[0].name = 'length';
    along[1].name = 'width';
  } else {
    along[0].name = 'length';
    along[1].name = 'height';
  }
  for (const x of along) {
    if (x.span == null) continue;
    // the total sits in the middle of the longer half, so the two labels don't meet where the lines cross
    const far = (x.plus ?? 0) >= (x.minus ?? 0) ? x.to : x.from;
    beams.push({ label: x.name, colour: x.colour, from: x.from, to: x.to, d: x.span, at: [origin, far, 0.5] });
  }
  if (!beams.length) { mState.note = 'Nothing to measure from there.'; return; }
  const info = {
    along: along.map(({ name, plus, minus, span }) => ({ name, plus, minus, span })),
    thickness, clear: front ? front.distance : null,
  };
  measure.addLaser(origin, beams, info);
}

function renderMeasures() {
  const list = $('#m-list');
  list.innerHTML = measure.items.map((item, n) => {
    const { title, detail } = measure.describe(item);
    return `<li data-id="${item.id}"><span class="mn">${n + 1}</span><span class="mt"><b>${esc(title)}</b><span>${esc(detail)}</span></span>` +
      `<button type="button" class="icon" title="Remove" aria-label="Remove measurement ${n + 1}">×</button></li>`;
  }).join('');
  $('#m-clear').disabled = !measure.items.length;
}

function setupMeasure() {
  measure = new Measure(overlay, marks, () => docInfo);
  measure.setSize(viewport.clientWidth, viewport.clientHeight);
  for (const b of document.querySelectorAll('#m-mode button')) {
    b.addEventListener('click', () => {
      mState.mode = b.dataset.mode;
      mState.first = null;
      mState.note = '';
      measure.preview(null);
      if (!mState.active) startMeasuring(); else syncMeasure();
    });
  }
  $('#m-list').addEventListener('click', (ev) => {
    const li = ev.target.closest('button') && ev.target.closest('li');
    const item = li && measure.items.find((i) => String(i.id) === li.dataset.id);
    if (item) { measure.remove(item); renderMeasures(); }
  });
  $('#m-clear').addEventListener('click', () => { measure.clear(); renderMeasures(); });
  renderMeasures();
  syncMeasure();
}

// ---------- colour by parameter ----------
// field: parameter name; kind: auto | values | range. Material colours each part of an
// element by its own material (meshTone); other fields colour the whole element (e.tone).
const colour = { field: '', kind: 'auto', scheme: null, byMesh: false, tones: {} };
const meshTone = new Map();
const TONES = [...Array.from({ length: SLOTS }, (_, i) => `s${i + 1}`), ...Array.from({ length: BINS }, (_, i) => `q${i + 1}`), 'other', 'none'];
const OTHER_LIST_LIMIT = 200;

function readTones() {
  const css = getComputedStyle(document.documentElement);
  return Object.fromEntries(TONES.map((t) => [t, css.getPropertyValue(`--cb-${t}`).trim()]));
}

// Colours picked in the legend: parameter -> { value: '#rrggbb' }. Remembered in this browser
// for every file (the same parameter and value get the same colour), and kept in saved views.
const COLOURS_KEY = 'rte-colours';
/** Only parameter -> { value: '#rrggbb' }; anything else is dropped. */
function cleanColours(v) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [label, hex] of Object.entries(v)) {
    const c = cleanHex(hex);
    if (c) out[label] = c;
  }
  return out;
}
const customColours = (() => {
  try {
    const all = JSON.parse(localStorage.getItem(COLOURS_KEY) || '{}');
    const out = {};
    if (all && typeof all === 'object') for (const [field, map] of Object.entries(all)) out[field] = cleanColours(map);
    return out;
  } catch { return {}; }
})();
function rememberColours() {
  try { localStorage.setItem(COLOURS_KEY, JSON.stringify(customColours)); } catch { /* private window */ }
}
const colourField = () => (colour.field.trim() ? resolveName(colour.field.trim()) : '');
const pickedColours = () => customColours[colourField()] ?? {};

/** The colour of every tone in use: the page's palette, generated colours, then the picked ones. */
function buildTones() {
  const tones = readTones();
  const s = colour.scheme;
  if (!s) return tones;
  const picked = pickedColours();
  for (const en of s.entries) {
    if (en.tone[0] === 'x') tones[en.tone] = extraColour(Number(en.tone.slice(1)) - 1);
    if (picked[en.label]) tones[en.tone] = picked[en.label];
  }
  return tones;
}

/** A colour picked in the legend for entry i: shown at once, remembered. */
let colourFrame = 0;
function pickColour(i, hex) {
  const s = colour.scheme;
  const c = cleanHex(hex);
  if (!s || !s.entries[i] || !c) return;
  const field = colourField();
  (customColours[field] ??= {})[s.entries[i].label] = c;
  rememberColours();
  colour.tones[s.entries[i].tone] = c;
  $('#c-reset').hidden = false;
  const sw = document.querySelector(`#c-legend button[data-colour="${i}"]`);
  if (sw) sw.style.background = c;
  // the open picker follows, except the code box being typed in
  if (cpEntry === i && !cpick.hidden) syncPicker(document.activeElement?.closest?.('#cpick .field') ?? null);
  // while the picker is dragged: one repaint per frame
  if (colourFrame) return;
  colourFrame = requestAnimationFrame(() => {
    colourFrame = 0;
    look.recolour();
  });
}

const meshMaterialName = (m) => m.material.name || 'Default';

function applyColour() {
  const name = colour.field.trim() ? resolveName(colour.field.trim()) : '';
  meshTone.clear();
  if (!name) {
    colour.scheme = null;
    for (const e of elements) { e.tone = null; e.colourEntries = null; }
  } else {
    colour.byMesh = name === 'Material';
    const items = elements.map((e) => colour.byMesh
      ? [...new Set(e.meshes.map(meshMaterialName))]
      : valueKey(fieldValue(e.d, name)));
    const s = colourScheme(items, colour.kind);
    colour.scheme = s;
    elements.forEach((e, i) => {
      if (colour.byMesh) {
        for (const m of e.meshes) meshTone.set(m, s.entries[s.entryOf(meshMaterialName(m))].tone);
        e.tone = null;
        e.colourEntries = [...new Set(items[i].map((k) => s.entryOf(k)))];
      } else {
        const idx = s.entryOf(items[i]);
        e.tone = s.entries[idx].tone;
        e.colourEntries = [idx];
      }
    });
  }
  colour.tones = buildTones();
  applyVisibility();   // draws the new colours; with the cube on, elements without a value are ghosts
  renderLegend();
}

/** Theme switched: the colours come from the page tokens, so draw them again. */
function refreshColourTheme() {
  colour.tones = buildTones();
  for (const b of document.querySelectorAll('#c-legend button[data-colour]')) {
    const en = colour.scheme?.entries[Number(b.dataset.colour)];
    if (en) b.style.background = colour.tones[en.tone];
  }
  if (!cpick.hidden) syncPicker();
  look.recolour();
}

function renderLegend() {
  closeColourPicker();   // its row may be gone
  const s = colour.scheme;
  const legend = $('#c-legend'), note = $('#c-note');
  const field = colourField();
  for (const b of document.querySelectorAll('#c-quick button')) b.setAttribute('aria-pressed', String(b.dataset.field === field));
  $('#c-reset').hidden = !s || !Object.keys(pickedColours()).length;
  $('#tb-colour-dot').hidden = !s;
  const kinds = document.querySelectorAll('#c-kind button');
  for (const b of kinds) {
    b.setAttribute('aria-pressed', String(!!s && b.dataset.kind === s.kind));
    b.disabled = !s || (b.dataset.kind === 'range' && !s.canRange);
  }
  if (!s) {
    legend.innerHTML = '';
    note.textContent = 'Pick a parameter: each value gets its own colour. Clicked properties have a colour button too.';
    return;
  }
  const valued = s.entries.filter((en) => en.tone !== 'none');
  const how = 'Click a colour to change it; untick a row to hide those elements.';
  if (s.kind === 'range') {
    note.textContent = `Up to ${BINS} steps with about as many elements in each, light (small) to dark (large). ${how}`;
  } else {
    const other = s.entries.find((en) => en.tone === 'other');
    const nValues = valued.length - (other ? 1 : 0) + (other ? other.keys.length : 0);
    note.textContent = other
      ? `${nValues} values: the ${MAX_VALUES} most common have their own colour, the rest are grey. ${how}`
      : `${nValues} value${nValues === 1 ? '' : 's'}, each with its own colour. ${how}`;
  }
  legend.innerHTML = s.entries.map((en, i) => {
    let more = '';
    if (en.keys?.length) {
      const shown = en.keys.slice(0, OTHER_LIST_LIMIT).map((k) =>
        `<li><span class="v">${esc(k.label)}</span><span class="c">${k.count}</span></li>`).join('');
      const extra = en.keys.length > OTHER_LIST_LIMIT ? `<li>…and ${en.keys.length - OTHER_LIST_LIMIT} more</li>` : '';
      more = `<details><summary>${en.keys.length} value${en.keys.length === 1 ? '' : 's'}</summary><ul>${shown}${extra}</ul></details>`;
    }
    return `<li><label><input type="checkbox" checked data-entry="${i}">` +
      `<button type="button" class="sw" data-colour="${i}" style="background:${cleanHex(colour.tones[en.tone]) || '#a0a0a0'}" ` +
      `title="Change the colour" aria-label="Colour of ${esc(en.label)}" aria-haspopup="dialog" aria-expanded="false"></button>` +
      `<span class="v">${esc(en.label)}</span>` +
      `<span class="c">${en.count}</span></label>${more}</li>`;
  }).join('');
  syncLegend();
}

/** Legend ticks follow hide / isolate: a row is ticked while any of its elements may show. */
function syncLegend() {
  const s = colour.scheme;
  if (!s) return;
  const on = new Array(s.entries.length).fill(false);
  for (const e of elements) if (!look.handHidden(e)) for (const i of e.colourEntries) on[i] = true;
  for (const cb of document.querySelectorAll('#c-legend input[data-entry]')) cb.checked = on[Number(cb.dataset.entry)];
}

function colourBy(field) {
  colour.field = field;
  colour.kind = 'auto';
  $('#c-field').value = field;
  togglePanel($('#tb-colour'), $('#colour'), true);
  applyColour();
}

function setupColour() {
  const input = $('#c-field');
  const known = (v) => canonicalName.has(v.trim().toLocaleLowerCase());
  // apply when the name is complete: a known parameter while typing, anything on Enter / leaving the box
  input.addEventListener('input', () => {
    if (!input.value.trim() || known(input.value)) { colour.field = input.value; colour.kind = 'auto'; applyColour(); }
  });
  input.addEventListener('change', () => {
    if (input.value !== colour.field) { colour.field = input.value; colour.kind = 'auto'; applyColour(); }
  });
  $('#c-quick').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-field]');
    if (b) colourBy(b.dataset.field);
  });
  for (const b of document.querySelectorAll('#c-kind button')) {
    b.addEventListener('click', () => { colour.kind = b.dataset.kind; applyColour(); });
  }
  $('#c-off').addEventListener('click', () => { colour.field = ''; input.value = ''; applyColour(); });
  $('#c-reset').addEventListener('click', () => {
    delete customColours[colourField()];
    rememberColours();
    applyColour();
  });
  // a legend swatch opens the colour picker (again: closes it)
  $('#c-legend').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-colour]');
    if (!b) return;
    ev.preventDefault();
    const i = Number(b.dataset.colour);
    if (!cpick.hidden && cpEntry === i) closeColourPicker(true);
    else openColourPicker(i, b);
  });
  setupColourPicker();
  $('#c-legend').addEventListener('change', (ev) => {
    const cb = ev.target.closest('input[data-entry]');
    if (!cb) return;
    const i = Number(cb.dataset.entry);
    const group = elements.filter((e) => e.colourEntries?.includes(i));
    if (cb.checked) revealElements(group); else leaveOut(group);
  });
  renderLegend();
}

// ---------- the legend's colour picker ----------
// Two tabs: Palette (print-ink colours, one click) and Custom (the browser's own picker, hex or RGB).
const cpick = $('#cpick');
let cpEntry = -1;   // the legend row being coloured
let cpScroll = 0;   // where the legend was scrolled when the picker opened
const PALETTE_NAME = new Map(PALETTE.map((p) => [p.hex, p.name]));
const cpColour = () => {
  const en = colour.scheme?.entries[cpEntry];
  return (en && cleanHex(colour.tones[en.tone])) || '#a0a0a0';
};

/** The name, swatch and code under the tabs: the colour pointed at, else the row's own. */
function showCpInfo(hex) {
  $('#cp-sw').style.background = hex;
  $('#cp-name').textContent = PALETTE_NAME.get(hex) ?? 'Custom colour';
  $('#cp-code').textContent = `${hex}  ·  RGB ${rgbText(hex)}`;
}

/** Everything in the picker shows the row's colour; the box being typed in is left alone. */
function syncPicker(typing = null) {
  const c = cpColour();
  let tabStop = null;
  for (const b of $('#cp-grid').children) {
    const on = b.dataset.hex === c;
    b.setAttribute('aria-pressed', String(on));
    if (on) tabStop = b;
  }
  for (const b of $('#cp-grid').children) b.tabIndex = b === (tabStop ?? $('#cp-grid').firstElementChild) ? 0 : -1;
  $('#cp-input').value = c;
  for (const [id, text] of [['#cp-hex', c], ['#cp-rgb', rgbText(c)]]) {
    const f = $(id);
    if (f === typing) continue;
    f.value = text;
    f.removeAttribute('aria-invalid');
  }
  showCpInfo(c);
}

function showCpTab(which, openNative = false) {
  const own = which === 'own';
  $('#cp-t-pal').setAttribute('aria-selected', String(!own));
  $('#cp-t-own').setAttribute('aria-selected', String(own));
  $('#cp-t-pal').tabIndex = own ? -1 : 0;
  $('#cp-t-own').tabIndex = own ? 0 : -1;
  $('#cp-pal').hidden = own;
  $('#cp-own').hidden = !own;
  cpick.dataset.tab = own ? 'own' : 'pal';
  // clicking Custom opens the browser's picker at once (it needs the click to be allowed to)
  if (own && openNative) try { $('#cp-input').showPicker(); } catch { /* click the swatch instead */ }
}

function openColourPicker(i, opener) {
  const en = colour.scheme?.entries[i];
  if (!en) return;
  cpEntry = i;
  $('#cp-title').textContent = en.label;
  $('#cp-title').title = en.label;
  cpick.setAttribute('aria-label', `Colour of ${en.label}`);
  showCpTab('pal');
  syncPicker();
  for (const b of document.querySelectorAll('#c-legend button.sw')) b.setAttribute('aria-expanded', String(b === opener));
  cpick.hidden = false;
  // beside the swatch: below it, or above when there is no room below
  const r = opener.getBoundingClientRect();
  const w = cpick.offsetWidth, h = cpick.offsetHeight, W = innerWidth, H = innerHeight;
  const left = Math.max(8, Math.min(r.left - 6, W - w - 8));
  const top = r.bottom + 6 + h <= H - 8 ? r.bottom + 6 : Math.max(8, Math.min(r.top - 6 - h, H - h - 8));
  cpick.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  cpScroll = $('#colour .f-body').scrollTop;
  $('#cp-grid').querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
  showCpInfo(cpColour());   // the row's colour, not the swatch that took the focus
}

function closeColourPicker(refocus = false) {
  if (cpick.hidden) return;
  cpick.hidden = true;
  const opener = document.querySelector('#c-legend button.sw[aria-expanded="true"]');
  opener?.setAttribute('aria-expanded', 'false');
  if (refocus) opener?.focus({ preventScroll: true });
  cpEntry = -1;
}

function setupColourPicker() {
  const grid = $('#cp-grid');
  grid.innerHTML = PALETTE.map((p) =>
    `<button type="button" data-hex="${p.hex}" style="background:${p.hex}" aria-label="${p.name}" aria-pressed="false" tabindex="-1"></button>`).join('');
  // one click: the colour, and the picker closes
  grid.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-hex]');
    if (!b) return;
    pickColour(cpEntry, b.dataset.hex);
    closeColourPicker(true);
  });
  // the name of the colour pointed at
  grid.addEventListener('pointerover', (ev) => { const b = ev.target.closest('button[data-hex]'); if (b) showCpInfo(b.dataset.hex); });
  grid.addEventListener('focusin', (ev) => { const b = ev.target.closest('button[data-hex]'); if (b) showCpInfo(b.dataset.hex); });
  grid.addEventListener('pointerleave', () => showCpInfo(cpColour()));
  // arrow keys move around the grid
  grid.addEventListener('keydown', (ev) => {
    const items = [...grid.children];
    const i = items.indexOf(document.activeElement);
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -PALETTE_COLUMNS, ArrowDown: PALETTE_COLUMNS }[ev.key];
    let j = step != null ? i + step : ev.key === 'Home' ? 0 : ev.key === 'End' ? items.length - 1 : null;
    if (j == null || i < 0) return;
    ev.preventDefault();
    j = Math.max(0, Math.min(items.length - 1, j));
    for (const b of items) b.tabIndex = b === items[j] ? 0 : -1;
    items[j].focus();
  });

  // tabs: click, or the arrow keys between them
  $('#cp-t-pal').addEventListener('click', () => showCpTab('pal'));
  $('#cp-t-own').addEventListener('click', () => showCpTab('own', true));
  for (const t of [$('#cp-t-pal'), $('#cp-t-own')]) {
    t.addEventListener('keydown', (ev) => {
      if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
      ev.preventDefault();
      const other = t.id === 'cp-t-pal' ? $('#cp-t-own') : $('#cp-t-pal');
      showCpTab(other.id === 'cp-t-own' ? 'own' : 'pal');
      other.focus();
    });
  }

  // Custom: the browser's picker follows the drag; the codes apply as soon as they are whole
  $('#cp-input').addEventListener('input', () => pickColour(cpEntry, $('#cp-input').value));
  for (const [id, only] of [['#cp-hex', 'hex'], ['#cp-rgb', 'rgb']]) {
    const f = $(id);
    f.addEventListener('input', () => {
      const c = parseColour(f.value, only);
      f.toggleAttribute('aria-invalid', !c && f.value.trim() !== '');
      if (c && c !== cpColour()) pickColour(cpEntry, c);
    });
    f.addEventListener('change', () => syncPicker());   // leaving the box: show the colour as it is
    f.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); syncPicker(); f.select(); } });
  }

  // Esc closes the picker only; a click elsewhere, the wheel or scrolling the legend closes it too
  cpick.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { ev.stopPropagation(); closeColourPicker(true); }
  });
  document.addEventListener('pointerdown', (ev) => {
    if (!cpick.hidden && !cpick.contains(ev.target) && !ev.target.closest('#c-legend button.sw')) closeColourPicker();
  });
  renderer.domElement.addEventListener('wheel', () => closeColourPicker(), { passive: true });
  // a tap may nudge the legend; scrolled further, the swatch has moved away from the picker
  $('#colour .f-body').addEventListener('scroll', (ev) => {
    if (Math.abs(ev.currentTarget.scrollTop - cpScroll) > 24) closeColourPicker();
  }, { passive: true });
}

/** "Filter on value" in the inspect panel: one rule, field = value, in place of an earlier one for the field. */
function filterOnValue(field, value) {
  const rule = String(value ?? '').trim() === ''
    ? { name: field, op: 'hasnot', value: '' }
    : { name: field, op: 'eq', value: String(value) };
  const key = field.toLocaleLowerCase();
  const i = filter.rules.findIndex((r) => r.name.trim().toLocaleLowerCase() === key && (r.op === 'eq' || r.op === 'hasnot'));
  if (i >= 0) filter.rules[i] = rule; else filter.rules.push(rule);
  renderRules();
  togglePanel($('#tb-filter'), $('#filter'), true);
  applyFilter();
}

// ---------- quantity take-off: a table along the bottom ----------
// Rows group the elements by parameters (Category, Type ...); columns total number
// parameters (the exporter's exact values) or show text; formula columns calculate from
// other parameters. It counts the elements shown now (filter, hide and isolate apply), or all.
const qtoEl = $('#qto');
const QTO_ROW_LIMIT = 1000;
const AGG_LABEL = Object.fromEntries(AGGREGATES.map((a) => [a.id, a.label]));
const qto = {
  spec: { groupBy: ['Category', 'Type'], columns: [], itemize: false, sort: null },
  scope: 'visible',          // visible | all
  height: null,              // px, after the reader resized the table
  table: null, items: [],    // the table shown and the elements it counts (members index items)
  markedKey: null,           // the row whose elements are highlighted
};
const QTO_ACTS =
  `<button type="button" data-a="isolate" title="Isolate these elements" aria-label="Isolate these elements">${ICONS.isolate}</button>` +
  `<button type="button" data-a="hide" title="Hide these elements" aria-label="Hide these elements">${ICONS.hide}</button>`;

// remembered per model in this browser (columns, grouping, height)
const qtoStore = () => `rte-qto:${docInfo.document ?? ''}`;
function saveQto() {
  try { localStorage.setItem(qtoStore(), JSON.stringify({ spec: qto.spec, scope: qto.scope, height: qto.height })); } catch { /* not remembered */ }
}
function loadQto() {
  try {
    const s = JSON.parse(localStorage.getItem(qtoStore()) ?? 'null');
    if (!s?.spec || !Array.isArray(s.spec.groupBy) || !Array.isArray(s.spec.columns)) return false;
    qto.spec = { groupBy: s.spec.groupBy.map(String), columns: s.spec.columns.filter((c) => c && c.name), itemize: !!s.spec.itemize, sort: s.spec.sort ?? null };
    qto.scope = s.scope === 'all' ? 'all' : 'visible';
    qto.height = Number(s.height) || null;
    return true;
  } catch { return false; }
}

const inQto = (e) => qto.scope === 'all' || look.of(e) === 'shown';
const rowKey = (r) => `${r.kind}|${JSON.stringify(r.keys)}`;
function renderQtoSoon() { if (!qtoEl.hidden) renderQto(); }

function qtoCell(v, h) {
  const cls = [h.numeric ? 'num' : '', v === VARIES ? 'vary' : '', v === NONE && h.kind === 'key' ? 'none' : ''].filter(Boolean).join(' ');
  return `<td${cls ? ` class="${cls}"` : ''}>${esc(cellText(v, h))}</td>`;
}

function renderQto() {
  if (qtoEl.hidden) return;
  qto.items = elements.filter(inQto);
  const t = buildQto(qto.items.map((e) => e.d), qto.spec, { resolve: resolveName });
  qto.table = t;
  const n = qto.items.length;
  $('#q-count').textContent = n === elements.length ? `${n} elements` : `${n} of ${elements.length} elements`;
  renderQtoChips(t);
  const { by, dir } = qto.spec.sort ?? {};
  const head = '<thead><tr>' + t.head.map((h) => {
    const sort = h.key === by ? (dir === -1 ? 'descending' : 'ascending') : 'none';
    const tip = h.error ? `Formula error: ${h.error}` : h.formula ? `${h.name} = ${h.formula}` : h.agg ? `${AGG_LABEL[h.agg]} of ${h.name}` : `Sort by ${h.label}`;
    return `<th scope="col" data-key="${h.key}" aria-sort="${sort}"${h.numeric ? ' class="num"' : ''}>` +
      `<button type="button" title="${esc(tip)}">${esc(h.label)}</button></th>`;
  }).join('') + '<th class="q-acts"><span class="sr">Hide or isolate</span></th></tr></thead>';
  const row = (r, i) => `<tr class="q-${r.kind}${rowKey(r) === qto.markedKey ? ' on' : ''}" data-r="${i}" tabindex="0">` +
    r.cells.map((v, c) => qtoCell(v, t.head[c])).join('') + `<td class="q-acts">${r.members.length ? QTO_ACTS : ''}</td></tr>`;
  const body = [], foot = [];
  t.rows.forEach((r, i) => {
    if (r.kind === 'total') foot.push(row(r, i));
    else if (body.length < QTO_ROW_LIMIT) body.push(row(r, i));
  });
  const shownRows = t.rows.filter((r) => r.kind !== 'total').length;
  const more = $('#q-more');
  more.hidden = shownRows <= QTO_ROW_LIMIT;
  more.textContent = `The first ${QTO_ROW_LIMIT} of ${shownRows} rows are shown here; the Excel and CSV files have them all.`;
  $('#q-table').innerHTML = `${head}<tbody>${body.join('')}</tbody><tfoot>${foot.join('')}</tfoot>`;
}

function renderQtoChips(t) {
  const x = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  $('#q-groups').innerHTML = qto.spec.groupBy.map((g, i) =>
    `<span class="q-chip"><span>${esc(resolveName(g))}</span>` +
    `<button type="button" data-g="${i}" title="Stop grouping by ${esc(g)}" aria-label="Stop grouping by ${esc(g)}">${x}</button></span>`).join('');
  $('#q-cols').innerHTML = qto.spec.columns.map((c, i) => {
    const h = t.head.find((k) => k.key === `c${i}`);
    const name = c.formula != null
      ? `<button type="button" class="link" data-edit="${i}" title="${esc(`${c.name} = ${c.formula}`)} (click to change)">${esc(c.name)} =</button>`
      : `<span>${esc(resolveName(c.name))}</span>`;
    const note = h?.error ? `<span class="q-warn" title="${esc(h.error)}">formula error</span>`
      : h?.mixedUnits ? '<span class="q-warn" title="The values have different units, so they are not added up">mixed units</span>' : '';
    const agg = h?.numeric
      ? `<select data-c="${i}" aria-label="${esc(c.name)}: total as">${AGGREGATES.map((a) =>
        `<option value="${a.id}"${a.id === (c.agg ?? 'sum') ? ' selected' : ''}>${a.label}</option>`).join('')}</select>`
      : '';
    return `<span class="q-chip">${name}${note}${agg}` +
      `<button type="button" data-c="${i}" title="Remove this column" aria-label="Remove the column ${esc(c.name)}">${x}</button></span>`;
  }).join('');
  $('#q-itemize').checked = !!qto.spec.itemize;
  for (const b of document.querySelectorAll('#q-scope button')) b.setAttribute('aria-pressed', String(b.dataset.scope === qto.scope));
}

/** A row clicked: one element is selected; a group is highlighted and zoomed to. Again: off. */
function showQtoRow(r) {
  const list = r.members.map((m) => qto.items[m]);
  if (r.kind === 'item' && list.length === 1) {
    const e = list[0];
    if (look.handHidden(e)) revealElements([e]);
    select(e.obj);
    fit(e.obj);
    return;
  }
  const key = rowKey(r);
  if (qto.markedKey === key) { clearMarks(); return; }
  select(null);
  clearMarks();
  for (const e of list) marked.add(e.i);
  qto.markedKey = key;
  highlight();
  markQtoRows();
  const box = new THREE.Box3();
  for (const e of list) if (look.of(e) === 'shown') box.union(e.box0.clone().translate(e.offset));
  if (!box.isEmpty()) fit(box);
}
function clearMarks() {
  if (!marked.size && !qto.markedKey) return;
  marked.clear();
  qto.markedKey = null;
  highlight();
  markQtoRows();
}
function markQtoRows() {
  for (const tr of qtoEl.querySelectorAll('tr[data-r]')) {
    tr.classList.toggle('on', !!qto.table && rowKey(qto.table.rows[Number(tr.dataset.r)]) === qto.markedKey);
  }
}

function qtoOpened(open) {
  document.body.classList.toggle('qto-open', open);
  if (open) renderQto();
  else { clearMarks(); $('#q-fform').hidden = true; }
}

function setQtoHeight(h) {
  qto.height = Math.round(Math.max(150, Math.min(innerHeight - 120, h)));
  qtoEl.style.height = `${qto.height}px`;
}

/** Lines above the table in the Excel file: what was counted, from which model. */
function qtoMeta() {
  const n = qto.items.length;
  const which = qto.scope === 'all' ? `All ${n} elements in the file`
    : n === elements.length ? `All ${n} elements` : `${n} of ${elements.length}: the elements shown in the viewer (filter, hide and isolate applied)`;
  const meta = [
    ['Model', docInfo.document ?? ''], ['Revit view', docInfo.view ?? ''], ['Exported from Revit', docInfo.exportedAt ?? ''],
    ['Table made', new Date().toLocaleString()], ['Elements', which],
    ['Grouped by', qto.spec.groupBy.map(resolveName).join(', ') || '(not grouped)'],
  ];
  const formulas = qto.spec.columns.filter((c) => c.formula != null);
  if (formulas.length) meta.push(['Formulas', formulas.map((c) => `${c.name} = ${c.formula}`).join('; ')]);
  return meta;
}

function setupQto() {
  if (!loadQto()) {
    const known = (n) => canonicalName.has(n.toLocaleLowerCase());
    qto.spec.columns = ['Volume', 'Area'].filter(known).map((name) => ({ name: resolveName(name), agg: 'sum' }));
    if (!qto.spec.columns.length) qto.spec.columns = [{ name: 'Volume (m³)', agg: 'sum' }];
  }
  if (qto.height) qtoEl.style.height = `${qto.height}px`;
  trackHeight(qtoEl, '--qto-h');
  // grouping and columns: shown on wide screens; on phones the table needs the room
  const setupBtn = $('#q-setup'), bar = $('#q-bar');
  const showBar = (open) => { bar.hidden = !open; setupBtn.setAttribute('aria-expanded', String(open)); };
  showBar(!matchMedia('(max-width: 640px)').matches);
  setupBtn.addEventListener('click', () => showBar(bar.hidden));
  const changed = (resetSort = false) => { if (resetSort) qto.spec.sort = null; saveQto(); renderQto(); };

  // add a parameter: picked from the list, or typed and Enter
  const known = (v) => canonicalName.has(v.trim().toLocaleLowerCase());
  const adder = (input, add) => {
    const take = (strict) => {
      const v = input.value.trim();
      if (!v) return;
      if (!known(v)) {
        if (strict) { input.setCustomValidity('Pick a parameter from the list'); input.reportValidity(); }
        return;
      }
      input.setCustomValidity('');
      input.value = '';
      add(resolveName(v));
      changed(true);
    };
    input.addEventListener('input', (ev) => { input.setCustomValidity(''); if (ev.inputType === 'insertReplacementText' || ev.inputType == null) take(false); });
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); take(true); } });
    input.addEventListener('change', () => take(false));
  };
  adder($('#q-group-add'), (n) => { if (!qto.spec.groupBy.includes(n)) qto.spec.groupBy.push(n); });
  adder($('#q-col-add'), (n) => {
    if (!qto.spec.columns.some((c) => c.formula == null && c.name === n)) qto.spec.columns.push({ name: n, agg: 'sum' });
  });
  $('#q-groups').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-g]');
    if (!b) return;
    qto.spec.groupBy.splice(Number(b.dataset.g), 1);
    changed(true);
  });
  $('#q-cols').addEventListener('click', (ev) => {
    const edit = ev.target.closest('button[data-edit]');
    if (edit) { openFormula(Number(edit.dataset.edit)); return; }
    const b = ev.target.closest('button[data-c]');
    if (!b) return;
    qto.spec.columns.splice(Number(b.dataset.c), 1);
    changed(true);
  });
  $('#q-cols').addEventListener('change', (ev) => {
    const sel = ev.target.closest('select[data-c]');
    if (!sel) return;
    qto.spec.columns[Number(sel.dataset.c)].agg = sel.value;
    changed();
  });

  // formula columns: [Parameter] names, numbers, + - * / ( )
  const form = $('#q-fform'), fname = $('#q-fname'), fexpr = $('#q-fexpr'), ferr = $('#q-ferr');
  let editing = -1;
  function openFormula(i) {
    editing = i;
    const c = qto.spec.columns[i];
    fname.value = c?.name ?? '';
    fexpr.value = c?.formula ?? '';
    ferr.textContent = '';
    form.querySelector('button[type="submit"]').textContent = i >= 0 ? 'Save' : 'Add';
    form.hidden = false;
    (i >= 0 ? fexpr : fname).focus();
  }
  $('#q-formula').addEventListener('click', () => openFormula(-1));
  $('#q-fcancel').addEventListener('click', () => { form.hidden = true; });
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const name = fname.value.trim(), formula = fexpr.value.trim();
    if (!name || !formula) { ferr.textContent = 'Give the column a name and a formula.'; return; }
    let refs;
    try { refs = compileFormula(formula).refs; } catch (err) { ferr.textContent = err.message; return; }
    const unknown = refs.filter((r) => !known(r));
    if (unknown.length) { ferr.textContent = `Not a parameter in this model: ${unknown.join(', ')}`; return; }
    const col = { name, formula, agg: qto.spec.columns[editing]?.agg ?? 'sum' };
    if (editing >= 0) qto.spec.columns[editing] = col; else qto.spec.columns.push(col);
    form.hidden = true;
    changed(editing < 0);
  });

  for (const b of document.querySelectorAll('#q-scope button')) {
    b.addEventListener('click', () => { qto.scope = b.dataset.scope; changed(); });
  }
  $('#q-itemize').addEventListener('change', (ev) => { qto.spec.itemize = ev.target.checked; changed(true); });

  // the table: sort by a header; a row shows its elements; Isolate / Hide at the row's end
  const table = $('#q-table');
  table.addEventListener('click', (ev) => {
    const th = ev.target.closest('thead th[data-key]');
    if (th) {
      const h = qto.table.head.find((k) => k.key === th.dataset.key);
      const s = qto.spec.sort;
      const first = h.numeric ? -1 : 1;   // biggest quantities first
      qto.spec.sort = s?.by !== h.key ? { by: h.key, dir: first } : s.dir === first ? { by: h.key, dir: -first } : null;
      changed();
      return;
    }
    const tr = ev.target.closest('tr[data-r]');
    if (!tr) return;
    const r = qto.table.rows[Number(tr.dataset.r)];
    const act = ev.target.closest('button[data-a]');
    if (act) {
      const list = r.members.map((m) => qto.items[m]);
      if (act.dataset.a === 'hide') hideElements(list); else isolateElements(list);
      return;
    }
    showQtoRow(r);
  });
  table.addEventListener('keydown', (ev) => {
    const tr = ev.target.closest?.('tr[data-r]');
    if (!tr || ev.target !== tr || (ev.key !== 'Enter' && ev.key !== ' ')) return;
    ev.preventDefault();
    showQtoRow(qto.table.rows[Number(tr.dataset.r)]);
  });

  $('#q-xlsx').addEventListener('click', () => {
    const sheet = toSheet(qto.table, `Quantities – ${docInfo.document ?? 'model'}`, qtoMeta());
    saveFile(new Blob([xlsx({ name: 'Quantities', ...sheet })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      `${fileBase()}_quantities.xlsx`);
  });
  $('#q-csv').addEventListener('click', () => {
    saveFile(new Blob([toCsv(qto.table)], { type: 'text/csv;charset=utf-8' }), `${fileBase()}_quantities.csv`);
  });

  // drag the top edge (or arrow keys on it) to make the table taller or lower
  const grip = $('#q-grip');
  grip.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    grip.setPointerCapture?.(ev.pointerId);
    const y0 = ev.clientY, h0 = qtoEl.offsetHeight;
    const move = (e) => setQtoHeight(h0 + (y0 - e.clientY));
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      saveQto();
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  });
  grip.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
    ev.preventDefault();
    setQtoHeight(qtoEl.offsetHeight + (ev.key === 'ArrowUp' ? 40 : -40));
    saveQto();
  });
  $('#q-close').addEventListener('click', () => togglePanel($('#tb-qto'), qtoEl, false));
}

/** "<document>_<view>", safe as a file name. */
const fileBase = () => `${docInfo.document ?? 'model'}_${docInfo.view ?? 'view'}`.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_');

function saveFile(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** The .glb of each file: the export's own name for one, the file names for several. */
function downloadGlb() {
  const safe = (s) => s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_');
  for (const r of models) {
    saveFile(new Blob([r.bytes], { type: 'model/gltf-binary' }), models.length > 1 ? `${safe(r.name)}.glb` : `${fileBase()}.glb`);
  }
}

/**
 * The files' block for Save file: none for a plain export (one file, the scene's own, not
 * moved), so such a page is written as the exporter wrote it.
 */
function modelsMeta() {
  const plain = models.length === 1 && models[0].info === docInfo && !isMoved(models[0]);
  if (plain) return null;
  return {
    version: 1, scene: sceneFrame(docInfo),
    models: models.map((r) => ({ key: r.key, name: r.name, move: r.move, ...(r.rotate ? { rotate: r.rotate, pivot: r.pivot } : {}) })),
  };
}

// ---------- views: saved views, and the file that opens as it was left ----------
// A view is everything the reader set up: camera, explode, filter, cube, colour, hide /
// isolate, cuts, measurements, the selection and the quantities table. Elements are named by
// their Element key (keys.js); an element a view names that is not in the scene is skipped.
// Version 1 views (until 2026-12-09) named them by index; only pages saved by that viewer
// have them, and they open with it. "Save file" writes a copy of the page with the views and
// with the state as it is now, which the copy opens with (page.js).
const VIEW_VERSION = 2;
const views = { list: [], current: -1, dirty: false, savedAt: null, saving: false };

/** The elements a view names by key that are in the scene, in its order. */
const fromKeys = (list) => (Array.isArray(list) ? list.map((k) => (typeof k === 'string' ? byKey.get(k) : null)).filter(Boolean) : []);
const anchorOut = (a) => ({ k: a.e ? a.e.key : null, p: a.local.toArray() });
const anchorIn = (o) => ({ e: typeof o.k === 'string' ? byKey.get(o.k) ?? null : null, local: new THREE.Vector3().fromArray(o.p) });

function measureOut(item) {
  const out = { kind: item.kind, anchors: item.anchors.map(anchorOut) };
  if (item.kind === 'laser') {
    const k = (a) => item.anchors.indexOf(a);
    out.beams = item.beams.map((b) => ({
      label: b.label, colour: b.colour, d: b.d, from: k(b.from), to: k(b.to), at: b.at ? [k(b.at[0]), k(b.at[1]), b.at[2]] : null,
    }));
    out.info = item.info;
  }
  return out;
}

function measureIn(m) {
  const a = (m.anchors ?? []).map(anchorIn);
  if (m.kind === 'distance' && a.length === 2) measure.addDistance(a[0], a[1]);
  else if (m.kind === 'point' && a.length === 1) measure.addPoint(a[0]);
  else if (m.kind === 'laser' && a.length && Array.isArray(m.beams)) {
    const beams = m.beams.filter((b) => a[b.from] && a[b.to]).map((b) => ({
      label: b.label, colour: b.colour, d: b.d, from: a[b.from], to: a[b.to],
      at: b.at && a[b.at[0]] && a[b.at[1]] ? [a[b.at[0]], a[b.at[1]], b.at[2]] : undefined,
    }));
    measure.addLaser(a[0], beams, m.info ?? null);
  }
}

/** What is shown now, as plain data. */
function captureState() {
  return {
    camera: { position: camera.position.toArray(), target: controls.target.toArray() },
    explode: { mode: explode.mode, amount: explode.f },
    filter: {
      search: filter.search, combine: filter.combine, mode: resultMode,
      rules: filter.rules.map((r) => ({ name: r.name, op: r.op, value: r.value })),
      excluded: Object.fromEntries(FACETS.map((f) => [f.key, [...filter.excluded[f.key]]])),
    },
    ghostRest: look.ghostCube,
    colour: colour.field.trim() ? { field: colour.field.trim(), kind: colour.kind, colours: { ...pickedColours() } } : null,
    ...(({ hidden, off, isolated }) => ({
      hidden: hidden.map((e) => e.key), off: off.map((e) => e.key), isolated: isolated && isolated.map((e) => e.key),
    }))(look.snapshot()),
    cuts: {
      planes: cuts.items.map((i) => ({ base: i.base.toArray(), normal: i.normal.toArray(), offset: i.offset, size: i.size })),
      box: cuts.box ? { min: cuts.box.box.min.toArray(), max: cuts.box.box.max.toArray(), angle: cuts.box.angle } : null,
    },
    measures: measure ? measure.items.map(measureOut) : [],
    selected: selected ? byObject.get(selected).key : null,
    ...(models.length > 1 ? { files: { hidden: models.filter((r) => r.hidden).map((r) => r.key) } } : {}),
    ...(axes.items.some((a) => !a.on) ? { axes: { off: axes.items.filter((a) => !a.on).map((a) => a.key) } } : {}),
    qto: { open: !qtoEl.hidden, spec: JSON.parse(JSON.stringify(qto.spec)), scope: qto.scope },
  };
}

/** The whole model: nothing filtered, coloured, hidden, cut or measured, fitted in view. */
const homeState = () => ({
  camera: null, explode: { mode: explode.mode, amount: 0 },
  filter: { search: '', combine: 'and', mode: resultMode, rules: [], excluded: {} },
  colour: null, hidden: [], off: [], isolated: null, cuts: { planes: [], box: null }, measures: [], selected: null,
});

const finite = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);

/** Shows a captured state; parts it does not have stay as they are. animate: fly the camera there. */
function applyState(s, { animate = true } = {}) {
  if (!s || typeof s !== 'object') return;
  select(null);
  // filter, cube and hide / isolate first: colour and explode follow what is shown
  if (s.filter) {
    const f = s.filter;
    filter.search = String(f.search ?? '');
    filter.combine = f.combine === 'or' ? 'or' : 'and';
    filter.rules = Array.isArray(f.rules) ? f.rules.map((r) => ({ name: String(r.name ?? ''), op: String(r.op ?? 'eq'), value: String(r.value ?? '') })) : [];
    for (const facet of FACETS) filter.excluded[facet.key] = new Set((f.excluded?.[facet.key] ?? []).map(String));
    resultMode = f.mode === 'hide' ? 'hide' : 'isolate';
    if (f.mode === 'ghost') look.setGhostCube(true);
    $('#f-search').value = filter.search;
    $('#f-combine').value = filter.combine;
    for (const det of document.querySelectorAll('#f-facets details')) det.sync();
    renderRules();
  }
  if (typeof s.ghostRest === 'boolean') look.setGhostCube(s.ghostRest);
  renderFilterMode();
  if (s.hidden || s.off || 'isolated' in s) {
    // isolated, but none of them in the scene: Isolate is off rather than everything hidden
    const iso = Array.isArray(s.isolated) ? fromKeys(s.isolated) : null;
    // a step to undo only when the view changes what is hidden or isolated
    look.restore({ hidden: fromKeys(s.hidden), off: fromKeys(s.off), isolated: iso && (iso.length || !s.isolated.length) ? iso : null });
  }
  applyFilter();
  if ('colour' in s) {
    colour.field = s.colour?.field ? String(s.colour.field) : '';
    colour.kind = ['values', 'range'].includes(s.colour?.kind) ? s.colour.kind : 'auto';
    $('#c-field').value = colour.field;
    // the colours as they were when the view was saved (not remembered in this browser)
    if (colour.field.trim()) customColours[colourField()] = cleanColours(s.colour?.colours);
    applyColour();
  }
  if (s.explode) {
    explode.mode = ['centre', 'vertical', 'category'].includes(s.explode.mode) ? s.explode.mode : 'centre';
    explode.f = THREE.MathUtils.clamp(Number(s.explode.amount) || 0, 0, 1);
    const pct = Math.round(explode.f * 100);
    $('#explode-amount').value = String(pct);
    $('#explode-value').textContent = `${pct}%`;
    for (const b of document.querySelectorAll('#explode-mode button')) b.setAttribute('aria-pressed', String(b.dataset.mode === explode.mode));
    updateExplode(animate);
  }
  if (s.cuts) {
    cuts.clear();
    for (const p of s.cuts.planes ?? []) {
      if (!finite(p.base, 3) || !finite(p.normal, 3)) continue;
      const item = cuts.addPlane(new THREE.Vector3().fromArray(p.base), new THREE.Vector3().fromArray(p.normal), Number(p.size) || 1);
      cuts.setOffset(item, Number(p.offset) || 0);
    }
    const b = s.cuts.box;
    if (b && finite(b.min, 3) && finite(b.max, 3)) {
      cuts.setBox(new THREE.Box3(new THREE.Vector3().fromArray(b.min), new THREE.Vector3().fromArray(b.max)), Number(b.angle) || 0);
    }
  }
  if (s.measures && measure) {
    if (mState.first) { mState.first = null; measure.preview(null); syncMeasure(); }
    measure.clear();
    for (const m of s.measures) measureIn(m);
    renderMeasures();
  }
  if (s.qto?.spec && Array.isArray(s.qto.spec.groupBy) && Array.isArray(s.qto.spec.columns)) {
    qto.spec = {
      groupBy: s.qto.spec.groupBy.map(String), columns: s.qto.spec.columns.filter((c) => c && c.name),
      itemize: !!s.qto.spec.itemize, sort: s.qto.spec.sort ?? null,
    };
    qto.scope = s.qto.scope === 'all' ? 'all' : 'visible';
    togglePanel($('#tb-qto'), qtoEl, !!s.qto.open);
    renderQtoSoon();
  }
  // the camera last: fitting the whole model uses what is shown
  if (s.camera && finite(s.camera.position, 3) && finite(s.camera.target, 3)) {
    const toPos = new THREE.Vector3().fromArray(s.camera.position), toTgt = new THREE.Vector3().fromArray(s.camera.target);
    if (!animate || reducedMotion()) {
      flight = null;
      camera.position.copy(toPos);
      controls.target.copy(toTgt);
      controls.update();
    } else {
      flight = { t: 0, fromPos: camera.position.clone(), fromTgt: controls.target.clone(), toPos, toTgt };
    }
  } else if (s.camera === null) {
    fit(model, animate);
  }
  if (Array.isArray(s.files?.hidden)) {
    for (const r of models) r.hidden = s.files.hidden.includes(r.key);
    applyVisibility();
    renderFiles();
  }
  const axesOff = Array.isArray(s.axes?.off) ? s.axes.off : [];
  for (const a of axes.items) a.on = !axesOff.includes(a.key);
  axes.update();
  renderTree();
  const e = typeof s.selected === 'string' ? byKey.get(s.selected) : null;
  if (e && look.of(e) === 'shown') select(e.obj);
  invalidate(2);
}

/** A few words on what a view holds, for the list. */
function viewSummary(s) {
  const parts = [];
  const f = s.filter;
  if (f && (f.search?.trim() || f.rules?.some((r) => r.name) || Object.values(f.excluded ?? {}).some((v) => v.length))) parts.push('filter');
  if (s.colour) parts.push(`colour: ${s.colour.field}`);
  if (s.isolated) parts.push('isolated');
  if (s.hidden?.length || s.off?.length) parts.push('hidden');
  const nc = (s.cuts?.planes?.length ?? 0) + (s.cuts?.box ? 1 : 0);
  if (nc) parts.push(s.cuts.box ? (nc > 1 ? `box + ${nc - 1} cut${nc > 2 ? 's' : ''}` : 'box') : `${nc} cut${nc > 1 ? 's' : ''}`);
  if (s.explode?.amount > 0) parts.push('exploded');
  if (s.measures?.length) parts.push(`${s.measures.length} measure${s.measures.length > 1 ? 's' : ''}`);
  if (s.qto?.open) parts.push('quantities');
  return parts.join(' · ') || 'camera only';
}

function renderViews() {
  const list = $('#v-list');
  list.innerHTML = views.list.map((v, i) =>
    `<li data-i="${i}"${i === views.current ? ' aria-current="true"' : ''}>` +
    `<button type="button" class="v-go" data-a="go" title="Show this view"><span class="v-name">${esc(v.name)}</span>` +
    `<span class="v-sum">${esc(viewSummary(v.state))}</span></button>` +
    `<button type="button" class="ghost" data-a="update" title="Replace this view with what is shown now">Update</button>` +
    `<button type="button" class="icon" data-a="remove" title="Delete this view" aria-label="Delete ${esc(v.name)}">×</button></li>`).join('');
  const badge = $('#tb-views-n');
  badge.hidden = !views.list.length;
  badge.textContent = String(views.list.length);
  const note = $('#v-note');
  if (views.saving) note.textContent = 'Saving the file…';
  else if (views.dirty) note.textContent = 'These views are not in the file yet: Save file writes a copy of this page with them.';
  else if (views.savedAt) note.textContent = `Saved at ${views.savedAt}. The file opens as you left it, with these views.`;
  else note.textContent = 'Save file writes a copy of this page that opens as you leave it now: the same view, filter, colours, cuts and measurements, with the views listed here.';
  $('#v-file').disabled = views.saving;
}

function saveView(name) {
  const label = name.trim() || `View ${views.list.length + 1}`;
  const i = views.list.findIndex((v) => v.name === label);
  const v = { name: label, state: captureState() };
  if (i >= 0) views.list[i] = v; else views.list.push(v);
  views.current = i >= 0 ? i : views.list.length - 1;
  views.dirty = true;
  renderViews();
}

/** The file's name, to save the copy under (the same name replaces it where the reader picks that). */
function pageFileName() {
  const last = decodeURIComponent(location.pathname.split('/').pop() || '');
  return /\.html?$/i.test(last) ? last : `${fileBase()}.html`;
}

async function saveWithViews() {
  if (views.saving || !pageSource || !models.length) return;
  const name = pageFileName();
  // ask where first: the browser lets a page do that only right after the click
  let handle = null;
  if (typeof window.showSaveFilePicker === 'function') {
    try {
      handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: 'Web page', accept: { 'text/html': ['.html', '.htm'] } }] });
    } catch (err) {
      if (err?.name === 'AbortError') return;
      handle = null;   // not allowed here: download instead
    }
  }
  views.saving = true;
  renderViews();
  try {
    // only the files in the scene: views here keep a file taken out, the saved page does not have it
    const present = new Set(models.map((r) => r.key));
    const data = {
      version: VIEW_VERSION, savedAt: new Date().toISOString(), start: captureState(),
      views: views.list.map((v) => ({ ...v, state: onlyFiles(v.state, present) })),
    };
    const list = [];
    for (const r of models) list.push({ key: r.key, base64: await gzipBase64(r.bytes) });
    const meta = modelsMeta();
    const blob = new Blob(pageParts(pageSource, data, meta ? list : list[0].base64, { meta }), { type: 'text/html' });
    if (handle) {
      const w = await handle.createWritable();
      await w.write(blob);
      await w.close();
    } else {
      saveFile(blob, name);
    }
    views.dirty = false;
    views.savedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch (err) {
    console.error(err);
    $('#v-note').textContent = `Could not save the file: ${err?.message ?? err}`;
    views.saving = false;
    $('#v-file').disabled = false;
    return;
  }
  views.saving = false;
  renderViews();
}

function setupViews() {
  const saved = savedViews;
  if (saved && Array.isArray(saved.views)) {
    views.list = saved.views.filter((v) => v && typeof v.name === 'string' && v.state && typeof v.state === 'object');
  }
  $('#v-add').addEventListener('submit', (ev) => {
    ev.preventDefault();
    saveView($('#v-name').value);
    $('#v-name').value = '';
  });
  $('#v-list').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-a]');
    const li = b?.closest('li[data-i]');
    if (!li) return;
    const i = Number(li.dataset.i), v = views.list[i];
    if (!v) return;
    if (b.dataset.a === 'go') { views.current = i; applyState(v.state); }
    else if (b.dataset.a === 'update') { v.state = captureState(); views.current = i; views.dirty = true; }
    else if (b.dataset.a === 'remove') {
      views.list.splice(i, 1);
      views.current = views.current === i ? -1 : views.current > i ? views.current - 1 : views.current;
      views.dirty = true;
    }
    renderViews();
  });
  $('#v-home').addEventListener('click', () => { views.current = -1; applyState(homeState()); renderViews(); });
  $('#v-file').addEventListener('click', saveWithViews);
  $('#v-close').addEventListener('click', () => togglePanel($('#tb-views'), $('#views'), false));
  // the views live in the page until the file is saved
  window.addEventListener('beforeunload', (ev) => {
    if (!views.dirty) return;
    ev.preventDefault();
    ev.returnValue = '';
  });
  if (!pageSource) $('#v-file').hidden = true;
  renderViews();
  // the file opens as it was left, with its views listed
  if (saved?.start) applyState(saved.start, { animate: false });
  if (views.list.length) togglePanel($('#tb-views'), $('#views'), true);
}

// ---------- files: add, show / hide, move, remove ----------
// Files come in as our exports (.glb, or the .html with the model inside) and, with the IFC
// engine, as .ifc. Each is placed by survey coordinates when it and the scene have them
// (models.js); one that is off can be moved and rotated by typed numbers, or by picking one
// point (moves) or two points (moves and rotates) on it and the same ones on another file.
const filesNote = $('#fl-note');
let moveOpen = null;     // the file whose move row is open
// picking points to place a file: { rec, pairs: 1 | 2, picks: [anchor...], first: the anchor
// the preview line starts at }; picks are the file's points, then the other file's
let moving = null;

const fileOf = (key) => models.find((r) => r.key === key);
const fmtMove = (v) => v.map((x) => (x >= 0 ? '+' : '−') + metres(Math.abs(x))).join(' / ');
const fmtDeg = (d) => `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(3)}°`;
const isMoved = (r) => r.move.some((v) => v !== 0) || !!r.rotate;
const placedText = (r) => [r.move.some((v) => v !== 0) ? `moved ${fmtMove(r.move)} m` : '', r.rotate ? `rotated ${fmtDeg(r.rotate)}` : '']
  .filter(Boolean).join(', ');

function renderFiles() {
  const many = models.length > 1;
  const badge = $('#tb-files-n');
  badge.hidden = !many;
  badge.textContent = String(models.length);
  $('#fl-list').innerHTML = models.map((r) => {
    const own = r.info === docInfo;
    const mismatch = r.placedBy === 'own' && (hasSurvey(docInfo) || hasSurvey(r.info));
    const how = own && !isMoved(r) ? (hasSurvey(r.info) ? 'sets the scene: survey coordinates' : 'sets the scene: its own coordinates')
      : r.placedBy === 'survey' ? 'placed by survey coordinates'
        : mismatch ? 'no survey coordinates on both: check it lines up' : 'placed by its own coordinates';
    const moved = isMoved(r) ? ` · ${placedText(r)}` : '';
    const axes = r.placedBy === 'survey' ? ['East', 'North', 'Height'] : ['X', 'Y', 'Z'];
    const row = moveOpen === r.key ? `<div class="fl-move">${axes.map((a, k) =>
      `<label>${a} (m)<input class="field" type="number" step="0.001" data-axis="${k}" value="${r.move[k]}"></label>`).join('')}
      <label title="Anticlockwise seen from above, about the file's centre">Rotate (°)<input class="field" type="number" step="0.01" data-rotate value="${r.rotate}"></label>
      <div class="ctl-row">
        <button type="button" class="ghost" data-a="apply" title="Move and rotate it by the numbers above">Apply</button>
        <button type="button" class="ghost" data-a="pick" title="Moves it: click a point on this file, then the same point on another file">Pick 1 point</button>
        <button type="button" class="ghost" data-a="pick2" title="Moves and rotates it: click two points on this file, then the same two points on another file">Pick 2 points</button>
        <button type="button" class="ghost" data-a="reset"${isMoved(r) ? '' : ' disabled'}>Reset</button>
      </div></div>` : '';
    return `<li data-key="${esc(r.key)}"${r.hidden ? ' class="off"' : ''}><div class="fl-row">` +
      `<div class="fl-text"><span class="fl-name" title="${esc(r.name)}">${esc(r.name)}</span>` +
      `<span class="fl-sum${mismatch ? ' warn' : ''}" title="${esc(`${r.count} elements · ${how}${moved}`)}">${r.count} elements · ${how}${moved}</span>` +
      (r.previous ? `<span><button type="button" class="link" data-a="back" title="${esc(`Put back “${r.previous.name}”, the version this one replaced`)}">Back to the previous version</button></span>` : '') +
      '</div>' +
      `<button type="button" class="icon" data-a="eye" aria-pressed="${!r.hidden}" title="${r.hidden ? 'Show' : 'Hide'} this file">${r.hidden ? ICONS.hide : ICONS.eye}</button>` +
      `<button type="button" class="icon" data-a="zoom" title="Zoom to this file">${ICONS.zoom}</button>` +
      `<button type="button" class="icon" data-a="move" aria-expanded="${moveOpen === r.key}" title="Move this file">${ICONS.move}</button>` +
      `<button type="button" class="icon" data-a="replace" title="Replace with a newer version (.ifc, .glb or .html): views, hidden elements and measurements carry over" aria-label="Replace ${esc(r.name)}">${ICONS.replace}</button>` +
      (many ? `<button type="button" class="icon" data-a="remove" title="Take this file out of the scene" aria-label="Remove ${esc(r.name)}">×</button>` : '') +
      `</div>${row}</li>`;
  }).join('') +
    // taken out: can be put back until the page closes
    removedFiles.map((f) => `<li data-out="${esc(f.key)}" class="out"><div class="fl-row">` +
      `<div class="fl-text"><span class="fl-name" title="${esc(f.name)}">${esc(f.name)}</span>` +
      `<span class="fl-sum">taken out · ${f.count} elements</span></div>` +
      `<button type="button" class="ghost" data-a="putback" title="Bring it back as it was">Put back</button></div></li>`).join('');
}

/** The scene's survey (or own Z-up) coordinates of a viewer point: where a move is measured. */
function moveFrame(p, rec) {
  const r = toRevit(p, docInfo.revitOffsetMetres ?? [0, 0, 0]);
  return rec.placedBy === 'survey' ? toShared(r, docInfo.sharedCoordinates) : r;
}

/** The file's plan centre now, in its move's coordinates: [x, y]. */
function fileCentre(rec) {
  const box = new THREE.Box3();
  for (let i = rec.first; i < rec.first + rec.count; i++) box.union(elements[i].box0);
  const c = moveFrame(box.getCenter(new THREE.Vector3()), rec);
  return [c[0], c[1]];
}

/**
 * Moves a file to `move` (metres, from where its coordinates put it) and rotates it to `deg`
 * (about the vertical through its pivot, set to its centre when it starts rotating); its
 * elements and measurements go with it.
 */
function setMove(rec, move, deg = rec.rotate, pivot = rec.pivot) {
  const before = rec.root.matrix.clone();
  const turn = normDeg(deg);
  // the file turns about its centre: the pivot is where the centre would be without the move
  if (turn && !pivot) pivot = fileCentre(rec).map((v, k) => v - rec.move[k]);
  const turned = turn !== rec.rotate;
  rec.move = move.map((v) => Number(v) || 0);
  rec.rotate = turn;
  rec.pivot = turn ? pivot : null;
  placeModel(rec);
  rec.root.updateMatrixWorld(true);
  const change = rec.root.matrix.clone().multiply(before.clone().invert());   // in the scene's frame
  const delta = new THREE.Vector3().setFromMatrixPosition(rec.root.matrix).sub(new THREE.Vector3().setFromMatrixPosition(before));
  const end = rec.first + rec.count;
  for (let i = rec.first; i < end; i++) {
    const e = elements[i];
    if (turned) {
      // a box turned is not the box of the element turned: measure it again where it is now
      e.obj.position.copy(e.orig);
      preciseBox(e.obj, e.box0);   // (updates the world matrices as it goes)
      e.box0.getCenter(e.center0);
    } else {
      // only the position changes: the placement turns the file the same way as before
      e.box0.translate(delta);
      e.center0.add(delta);
    }
    place(e);
  }
  if (measure?.items.length) {
    const kept = measure.items.map(measureOut);
    for (const m of kept) {
      for (const a of m.anchors) {
        if (fileOfKey(a.k) !== rec.key) continue;
        const p = new THREE.Vector3().fromArray(a.p);
        a.p = (turned ? p.applyMatrix4(change) : p.add(delta)).toArray();
      }
    }
    measure.clear();
    for (const m of kept) measureIn(m);
    renderMeasures();
  }
  if (explode.f > 0) updateExplode(false);
  views.dirty = true;
  sceneChanged();
  renderFiles();
  renderViews();
  invalidate(2);
}

function startPickMove(rec, pairs = 1) {
  if (measureMode()) togglePanel($('#tb-measure'), $('#measure'), false);
  moving = { rec, pairs, picks: [], first: null };
  viewport.classList.add('picking');
  filesNote.textContent = pairs === 1 ? `Click a point on “${rec.name}”, then the same point on another file. Esc cancels.`
    : `Click two points on “${rec.name}”, far apart, then the same two on another file, in the same order. Esc cancels.`;
}

function endPickMove(text = '') {
  if (!moving) return;
  moving = null;
  viewport.classList.remove('picking');
  measure?.preview(null);
  filesNote.textContent = text;
  invalidate();
}

function pickMoveClick(ev) {
  const s = surfaceAt(ev);
  if (!s) return;
  const { rec, pairs, picks } = moving;
  const own = picks.length < pairs;   // still picking on the file itself
  if (own && s.e.model !== rec) {
    filesNote.textContent = `That is “${s.e.model.name}”: click ${picks.length ? 'the second' : 'a'} point on “${rec.name}” first.`;
    return;
  }
  if (!own && s.e.model === rec) {
    filesNote.textContent = `That is on “${rec.name}” too: click the ${pairs === 1 ? '' : picks.length === pairs ? 'first ' : 'second '}point on another file.`;
    return;
  }
  picks.push(s.anchor);
  const n = picks.length;
  if (n < 2 * pairs) {
    // the preview line runs from the pair's first point
    moving.first = n === 1 || n === 3 ? s.anchor : null;
    filesNote.textContent = pairs === 1 ? 'Now click the same point on another file. Esc cancels.'
      : n === 1 ? `Now a second point on “${rec.name}”, far from the first. Esc cancels.`
        : n === 2 ? 'Now the first point on another file. Esc cancels.'
          : 'Now the second point on another file. Esc cancels.';
    return;
  }
  const p = picks.map((a) => moveFrame(a.local, rec));  if (pairs === 1) {
    const delta = p[1].map((v, k) => v - p[0][k]);
    setMove(rec, rec.move.map((v, k) => v + delta[k]));
    endPickMove(`Moved “${rec.name}” by ${fmtMove(delta)} m.`);
    return;
  }
  // the file's points are where it is now: rotation about its centre (its pivot) first
  const pivot = rec.pivot ?? fileCentre(rec).map((v, k) => v - rec.move[k]);
  const next = alignTwoPoints({ move: rec.move, deg: rec.rotate, pivot }, p[0], p[1], p[2], p[3]);
  if (!next) {
    endPickMove('The two points of a pair are too close together in plan to turn by: pick points further apart.');
    return;
  }
  const turnBy = normDeg(next.deg - rec.rotate);
  setMove(rec, next.move, next.deg, pivot);
  endPickMove(`Moved and rotated “${rec.name}” by ${fmtDeg(turnBy)}. The second points are ${metres(next.miss)} m apart` +
    (next.miss > 0.01 ? ': check the points (two different lengths?).' : '.'));
}

/**
 * A saved state with only the files in `present` (their entries): the elements, measurements,
 * hidden files and axes of the others left out. Views keep a file taken out while it can be
 * put back; Save file writes only the files in the scene.
 */
function onlyFiles(s, present) {
  if (!s || typeof s !== 'object') return s;
  const absent = (k) => { const f = fileOfKey(k); return f !== null && !present.has(f); };
  const out = JSON.parse(JSON.stringify(s));
  const list = (a) => (Array.isArray(a) ? a.filter((k) => !absent(k)) : a);
  out.hidden = list(out.hidden);
  out.off = list(out.off);
  if (Array.isArray(out.isolated)) {
    const kept = list(out.isolated);
    out.isolated = kept.length || !s.isolated.length ? kept : null;   // only absent files' elements were isolated
  }
  if (absent(out.selected)) out.selected = null;
  if (Array.isArray(out.measures)) out.measures = out.measures.filter((m) => !(m.anchors ?? []).some((a) => absent(a.k)));
  if (Array.isArray(out.files?.hidden)) out.files.hidden = out.files.hidden.filter((k) => present.has(k));
  if (Array.isArray(out.axes?.off)) out.axes.off = out.axes.off.filter((k) => present.has(String(k).split(':')[0]));
  return out;
}

/** After files came, went or changed: everything that follows the elements in the scene. fresh: elements new to it. */
function filesChanged(fresh = []) {
  model.updateMatrixWorld(true);
  sceneChanged();
  refreshFilterData();
  rebuildTree();
  applyFilter();
  if (colour.field.trim()) applyColour();
  if (explode.f > 0) updateExplode(false);
  views.dirty = true;
  renderFiles();
  renderViews();
  // the spatial index and lighter versions for the new meshes, while the browser is idle
  if (fresh.length) buildBoundsTrees(() => buildLods(fresh), fresh);
}

/** `first` of every file and `i` of every element, after files came or went. */
function renumber() {
  let at = 0;
  for (const r of models) { r.first = at; at += r.count; }
  elements.forEach((e, i) => { e.i = i; });
}

/** The elements of a file, in its order. */
const elementsOf = (rec) => elements.slice(rec.first, rec.first + rec.count);

/** Puts a file at place `at` in the list (its elements follow: each file's are together, in list order). */
function moveTo(rec, at) {
  const own = new Map(models.map((r) => [r, elementsOf(r)]));
  models.splice(models.indexOf(rec), 1);
  models.splice(Math.min(at, models.length), 0, rec);
  elements.length = 0;
  for (const r of models) for (const e of own.get(r)) elements.push(e);
  renumber();
}

/**
 * Takes a file's elements, meshes and axes out of the scene, and the file out of the list:
 * where it was in the list. What was hidden by hand on the others stays; no steps back (look.js).
 */
function takeOut(rec) {
  const gone = elements.splice(rec.first, rec.count);
  for (const e of gone) { byObject.delete(e.obj); byKey.delete(e.key); }
  batches.remove(gone.flatMap((e) => e.meshes));
  model.remove(rec.root);
  axes.remove(rec);
  const at = models.indexOf(rec);
  models.splice(at, 1);
  renumber();
  if (moveOpen === rec.key) moveOpen = null;
  look.remove(gone);
  return at;
}

/**
 * What was set up on a file's elements, by key, to bring it back with: hidden by hand, in
 * unticked legend rows, isolated (alone: only its elements were, so Isolate ends without
 * them), and its axes switched off.
 */
function setupOf(rec) {
  const mine = (e) => e.model === rec;
  const { hidden, off, isolated } = look.snapshot();
  return {
    hidden: hidden.filter(mine).map((e) => e.key),
    off: off.filter(mine).map((e) => e.key),
    isolated: (isolated ?? []).filter(mine).map((e) => e.key),
    alone: !!isolated?.length && isolated.every(mine),
    axesOff: axes.of(rec).filter((a) => !a.on).map((a) => a.key),
  };
}

/** Gives a file's elements (and axes) what setupOf took. Its isolated ones join Isolate if it is on, or was ended by them going. */
function giveSetup(set) {
  const iso = look.summary().isolated !== null || set.alone ? fromKeys(set.isolated) : [];
  look.admit({ hidden: fromKeys(set.hidden), off: fromKeys(set.off), isolated: iso });
  for (const a of axes.items) if (set.axesOff.includes(a.key)) a.on = false;
}

/** Measurements as saved data, split: those on the file with entry `key`, and the rest. */
function measuresBy(key) {
  const all = measure ? measure.items.map(measureOut) : [];
  const on = (m) => m.anchors.some((a) => fileOfKey(a.k) === key);
  return { theirs: all.filter(on), rest: all.filter((m) => !on(m)) };
}

/** Shows `list` (saved measurements) in place of those shown now. */
function setMeasures(list) {
  if (!measure) return;
  if (mState.first) { mState.first = null; measure.preview(null); syncMeasure(); }
  measure.clear();
  for (const m of list) measureIn(m);
  renderMeasures();
}

/** A line in the files card, with a link that takes back what it says (`undo`: what the link does). */
function noteWithUndo(text, undo) {
  filesNote.textContent = `${text} `;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'link';
  b.textContent = 'Undo';
  b.addEventListener('click', undo, { once: true });
  filesNote.appendChild(b);
}

/**
 * Takes a file out of the scene; it can be put back as it was until the page closes. Views
 * keep its elements; the scene keeps its frame. The steps of Ctrl+Z are dropped.
 */
function removeModel(rec) {
  if (models.length < 2) return;
  endPickMove();
  select(null);
  clearMarks();
  const setup = setupOf(rec);
  const { theirs, rest } = measuresBy(rec.key);
  const at = takeOut(rec);
  setMeasures(rest);
  removedFiles.push({
    key: rec.key, name: rec.name, bytes: rec.bytes, count: rec.count, at, scene: rec.info === docInfo,
    move: rec.move, rotate: rec.rotate, pivot: rec.pivot, hidden: !!rec.hidden, previous: rec.previous ?? null,
    setup, measures: theirs,
  });
  filesChanged();
  noteWithUndo(`Took “${rec.name}” out of the scene.`, () => putBack(rec.key));
}

/** Brings back a file taken out, as it was: its place in the list, name, move, eye, what was hidden on it, its measurements. */
async function putBack(key) {
  const i = removedFiles.findIndex((f) => f.key === key);
  if (i < 0) return;
  const [f] = removedFiles.splice(i, 1);
  endPickMove();
  filesNote.textContent = `Putting back “${f.name}”…`;
  let rec;
  try {
    rec = await loadModel(f.bytes, { key: f.key, name: f.name, move: f.move, rotate: f.rotate, pivot: f.pivot, scene: f.scene });
  } catch (err) {
    console.warn(err);
    removedFiles.splice(i, 0, f);
    filesNote.textContent = `Could not put back “${f.name}”: ${err?.message ?? err}`;
    return;
  }
  rec.hidden = f.hidden;
  rec.previous = f.previous;
  moveTo(rec, f.at);
  giveSetup(f.setup);
  setMeasures([...(measure ? measure.items.map(measureOut) : []), ...f.measures]);
  filesChanged(elementsOf(rec));
  filesNote.textContent = `Put “${f.name}” back.`;
}

/**
 * Replaces a file with a newer version of it: any .glb, .html or .ifc (from a page with
 * several models, the one of the same name). See swapVersion.
 */
async function replaceFile(rec, file) {
  endPickMove();
  filesNote.textContent = `Opening ${file.name}…`;
  let found;
  try {
    found = await readFile(file, (t) => { filesNote.textContent = t; });
  } catch (err) {
    console.warn(err);
    filesNote.textContent = `Could not open ${file.name}: ${err?.message ?? err}.`;
    return;
  }
  if (!models.includes(rec)) return;   // taken out or replaced while it was read
  if (!found.length) { filesNote.textContent = ''; return; }
  const pick = found.length === 1 ? found[0] : found.find(([, m]) => m.name === rec.name);
  if (!pick) {
    filesNote.textContent = `${file.name} holds ${found.length} models and none is called “${rec.name}”: nothing replaced. ` +
      'Add file brings them all in.';
    return;
  }
  await swapVersion(rec, pick[0], pick[1].name);
}

/**
 * Puts another version of a file in its place. The entry stays: its key, place in the list,
 * move, rotation and eye. What was set up on its elements (hidden, legend rows, isolated,
 * the selection) goes to the same elements in the new version, by Element key; measurements
 * stay where they were; filter, colours, cuts, explode and quantities stay as they are. It
 * takes the new version's name. Unless `back`, the version it replaced is kept until the page
 * closes, for Undo and "Back to the previous version" (one step per file); fewer than half of
 * the elements found in the new one: the reader is asked first. The steps of Ctrl+Z are dropped.
 */
async function swapVersion(rec, bytes, name, { back = false } = {}) {
  let root;
  try {
    root = await parseModel(bytes);
  } catch (err) {
    console.warn(err);
    filesNote.textContent = `Could not read “${name}”: ${err?.message ?? err}.`;
    return;
  }
  if (!models.includes(rec)) return;
  const was = new Set(elementsOf(rec).map((e) => e.key));
  const now = elementKeys(rec.key, elementData(root));
  const kept = now.filter((k) => was.has(k)).length;
  if (!back && was.size && kept < was.size / 2 &&
    !window.confirm(`Only ${kept} of the ${was.size} elements of “${rec.name}” are in “${name}”: it may be another model. Replace anyway?`)) {
    filesNote.textContent = `“${rec.name}” was not replaced.`;
    return;
  }
  const sel = selected ? byObject.get(selected)?.key : null;
  select(null);
  clearMarks();
  const setup = setupOf(rec);
  const measures = measure ? measure.items.map(measureOut) : [];
  const old = { bytes: rec.bytes, name: rec.name, scene: rec.info === docInfo };
  const moveWasOpen = moveOpen === rec.key;
  const at = takeOut(rec);
  // back to the version that set the scene's frame: it sets it again (the same numbers)
  const next = await loadModel(bytes, { key: rec.key, name, move: rec.move, rotate: rec.rotate, pivot: rec.pivot, scene: back && rec.previous?.scene }, root);
  next.hidden = rec.hidden;
  next.previous = back ? null : old;
  moveTo(next, at);
  if (moveWasOpen) moveOpen = next.key;
  giveSetup(setup);
  // the File facet names files: a value unticked stays unticked
  const off = filter.excluded.file;
  if (off?.delete(old.name)) off.add(name);
  setMeasures(measures);
  filesChanged(elementsOf(next));
  const e = sel && byKey.get(sel);
  if (e && look.of(e) === 'shown') select(e.obj);
  const counts = `${kept} kept, ${now.length - kept} new, ${was.size - kept} no longer there`;
  if (back) filesNote.textContent = `Back to “${name}”: ${counts}.`;
  else noteWithUndo(`Replaced “${old.name}” with “${name}”: ${counts}.`, () => backToPrevious(next));
}

/** Puts back the version a file replaced (what was done since goes with it, by key). */
function backToPrevious(rec) {
  if (!models.includes(rec) || !rec.previous) return;
  endPickMove();
  swapVersion(rec, rec.previous.bytes, rec.previous.name, { back: true });
}

/** Models of an export or saved page (.html): its model elements, gzip + base64 or plain base64. */
async function pageModels(text, base) {
  const { meta, models: found } = modelsInPage(text);
  const listed = Array.isArray(meta?.models) ? meta.models : [];
  const out = [];
  for (const [n, m] of found.entries()) {
    const info = listed[n] ?? {};
    out.push([await unpackModel(m.base64, m.gz),
      { name: info.name ?? (n ? `${base} (${n + 1})` : base), move: info.move, rotate: info.rotate, pivot: info.pivot }]);
  }
  if (!out.length) throw new Error('no model in this page');
  return out;
}

/**
 * Reads one file: the models in it as [.glb, meta], not yet in the scene. None: the reader
 * said no (a big IFC on a phone).
 */
async function readFile(file, say) {
  const ext = (file.name.match(/\.([^.]+)$/)?.[1] ?? '').toLowerCase();
  const base = file.name.replace(/\.[^.]+$/, '');
  if (ext === 'glb') return [[await file.arrayBuffer(), { name: base }]];
  if (ext === 'html' || ext === 'htm') return pageModels(await file.text(), base);
  if (ext === 'ifc') {
    if (!hasIfcEngine()) throw new Error('this page has no IFC engine (an export made before it): open the IFC in PB Viewer');
    // a phone's browser gives a page far less memory than a PC's
    if (isPhone() && file.size > PHONE_IFC_BYTES &&
      !window.confirm(`${file.name} is ${Math.round(file.size / 1048576)} MB. A phone may run out of memory on an IFC this big. ` +
        'Better: open it on a PC and Save file there; that file opens here quickly. Try anyway?')) return [];
    const { glb } = await ifcToGlb(file, base, (t) => say(`${file.name}: ${t}`));
    say(`${file.name}: preparing the model…`);
    return [[glb, { name: base }]];
  }
  throw new Error('not a file the viewer opens (.ifc, .glb or .html)');
}

/** Opens one file: the files it adds to the scene. */
async function openFile(file, say = (t) => { filesNote.textContent = t; }) {
  const recs = [];
  for (const [buf, meta] of await readFile(file, say)) recs.push(await loadModel(buf, meta));
  return recs;
}
const PHONE_IFC_BYTES = 100 * 1048576;

/** Adds files to the scene, one after another; then everything follows the new elements. */
async function addFiles(files) {
  const list = [...files];
  if (!list.length) return;
  endPickMove();
  const added = [], problems = [];
  for (const f of list) {
    filesNote.textContent = `Opening ${f.name}…`;
    try { added.push(...await openFile(f)); } catch (err) {
      console.warn(err);
      problems.push(`${f.name}: ${err?.message ?? err}`);
    }
  }
  if (added.length) {
    filesChanged(added.flatMap(elementsOf));
    fit(model);
  }
  renderFiles();
  const ok = added.length ? `Added ${added.map((r) => `“${r.name}”`).join(', ')}.` : '';
  filesNote.textContent = [ok, ...problems.map((p) => `Could not open ${p}.`)].filter(Boolean).join(' ');
}

/** Frames the given elements where they are drawn now. */
function zoomToElements(list) {
  const box = new THREE.Box3();
  for (const e of list) box.union(e.box0.clone().translate(e.offset));
  if (!box.isEmpty()) fit(box);
}

// ---------- model tree: the Files card's second tab ----------
// Each file, then its IFC spatial structure, or its levels and categories, down to the elements
// (tree.js). A tick hides by hand like Hide (Undo and Show all work on it); a file's tick is its
// eye in Files. A branch can be isolated or zoomed to; picking an element in the model opens
// its branch here.
const treeEl = $('#tree');
let tree = [];
let treeIdx = indexTree([]);
const treeOpen = new Set();     // keys of the open branches
const treeFiles = new Set();    // files the tree has seen: a new one opens its first levels
const TREE_LIMIT = 500;         // rows under one branch; for more, the filter finds them
const treeShown = () => !$('#files').hidden && !$('#fl-pane-tree').hidden;

function rebuildTree() {
  tree = buildTree(models, elements);
  treeIdx = indexTree(tree);
  for (const set of [treeOpen, treeFiles]) for (const k of [...set]) if (!treeIdx.byKey.has(k)) set.delete(k);
  for (const f of tree) {
    if (treeFiles.has(f.key)) continue;
    treeFiles.add(f.key);
    for (const k of firstOpen([f])) treeOpen.add(k);
  }
  renderTree();
}

/** A branch's tick: on, off or mixed (by hand or with its file); dim when nothing of it shows (the filter). */
function treeState(n) {
  let off = 0, seen = 0;
  for (const e of n.els) {
    if (e.model.hidden || look.handHidden(e)) off++;
    else if (look.of(e) === 'shown') seen++;
  }
  return { state: off === 0 ? 'on' : off === n.els.length ? 'off' : 'mixed', dim: seen === 0 && off < n.els.length };
}

function treeRow(n, level) {
  if (n.kind === 'axis') return axisRow(n, level);
  const { state, dim } = treeState(n);
  const open = treeOpen.has(n.key);
  const fileOff = n.kind !== 'file' && n.rec.hidden;
  const what = n.kind === 'element' ? 'this element' : n.kind === 'file' ? 'this file' : 'these elements';
  const cls = [`t-${n.kind}`, state === 'off' || fileOff ? 'off' : dim ? 'dim' : ''].filter(Boolean).join(' ');
  const label = esc(n.label);
  return `<li data-k="${esc(n.key)}" class="${cls}" style="--lv:${level}"${n.e && selected === n.e.obj ? ' aria-current="true"' : ''}>` +
    (n.kids.length
      ? `<button type="button" class="t-tw" data-a="open" tabindex="-1" aria-expanded="${open}" aria-label="${open ? 'Close' : 'Open'} ${label}">${ICONS.chevron}</button>`
      : '<span class="t-tw"></span>') +
    `<input type="checkbox" data-a="vis"${state !== 'off' ? ' checked' : ''}${state === 'mixed' ? ' data-mixed' : ''}${fileOff ? ' disabled' : ''}` +
    ` title="Show or hide ${what}" aria-label="Show ${label}">` +
    `<button type="button" class="t-name" data-a="pick" title="${esc(n.sub ? `${n.label} · ${n.sub}` : n.label)}"><span class="t-l">${label}</span>` +
    `${n.sub ? `<span class="t-s">${esc(n.sub)}</span>` : ''}</button>` +
    (n.kind !== 'element' ? `<span class="t-c">${n.els.length}</span>` : '') +
    `<button type="button" class="icon t-act" data-a="isolate" title="Isolate ${what}" aria-label="Isolate ${label}">${ICONS.isolate}</button>` +
    `<button type="button" class="icon t-act" data-a="zoom" title="Zoom to ${what}" aria-label="Zoom to ${label}">${ICONS.zoom}</button></li>`;
}

/** An alignment's row: its tick shows or hides the axis and its stations. */
function axisRow(n, level) {
  const a = axes.get(n.axis);
  const fileOff = n.rec.hidden;
  const label = esc(n.label);
  return `<li data-k="${esc(n.key)}" class="t-axis${!a?.on || fileOff ? ' off' : ''}" style="--lv:${level}"><span class="t-tw"></span>` +
    `<input type="checkbox" data-a="vis"${a?.on ? ' checked' : ''}${fileOff ? ' disabled' : ''} title="Show or hide this alignment" aria-label="Show ${label}">` +
    `<button type="button" class="t-name" data-a="pick" title="${esc(`${n.label} · alignment ${n.sub}`)}"><span class="t-l">${label}</span>` +
    `<span class="t-s">${esc(n.sub)}</span></button>` +
    `<button type="button" class="icon t-act" data-a="zoom" title="Zoom to this alignment" aria-label="Zoom to ${label}">${ICONS.zoom}</button></li>`;
}

function zoomToAxis(n) {
  const a = axes.get(n.axis);
  if (!a) return;
  const box = new THREE.Box3().expandByObject(a.group);
  if (!box.isEmpty()) fit(box);
}

function renderTree() {
  if (!treeShown()) return;
  // the selected element's branch always shows, even past the limit
  const sel = selected && treeIdx.ofElement.get(byObject.get(selected));
  const keep = new Set(sel ? [...pathTo(treeIdx, sel), sel.key] : []);
  const rows = [];
  const walk = (nodes, level) => {
    const list = nodes.length > TREE_LIMIT ? [...nodes.slice(0, TREE_LIMIT), ...nodes.slice(TREE_LIMIT).filter((n) => keep.has(n.key))] : nodes;
    for (const n of list) {
      rows.push(treeRow(n, level));
      if (n.kids.length && treeOpen.has(n.key)) walk(n.kids, level + 1);
    }
    if (nodes.length > TREE_LIMIT) {
      rows.push(`<li class="t-more" style="--lv:${level}">…and ${(nodes.length - TREE_LIMIT).toLocaleString('en')} more here. The filter finds them.</li>`);
    }
  };
  walk(tree, 0);
  // keep the keyboard where it was
  const active = treeEl.contains(document.activeElement) ? document.activeElement : null;
  const back = active && [active.closest('li[data-k]')?.dataset.k, active.dataset.a];
  treeEl.innerHTML = rows.join('');
  for (const cb of treeEl.querySelectorAll('input[data-mixed]')) cb.indeterminate = true;
  if (back?.[0]) treeEl.querySelector(`li[data-k="${CSS.escape(back[0])}"] [data-a="${back[1]}"]`)?.focus({ preventScroll: true });
}

/** The selected element's branch opens and its row comes into view. */
function markTreeSelection() {
  if (!treeShown()) return;
  const n = selected && treeIdx.ofElement.get(byObject.get(selected));
  if (n) for (const k of pathTo(treeIdx, n)) treeOpen.add(k);
  renderTree();
  if (n) treeEl.querySelector(`li[data-k="${CSS.escape(n.key)}"]`)?.scrollIntoView({ block: 'nearest' });
}

function toggleBranch(n, open = !treeOpen.has(n.key)) {
  if (open) treeOpen.add(n.key); else treeOpen.delete(n.key);
  renderTree();
}

function showFilesTab(tab) {
  for (const b of document.querySelectorAll('#fl-tabs [data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  $('#fl-pane-files').hidden = tab !== 'files';
  $('#fl-pane-tree').hidden = tab !== 'tree';
  if (tab === 'tree') markTreeSelection();
}

function setupTree() {
  for (const b of document.querySelectorAll('#fl-tabs [data-tab]')) b.addEventListener('click', () => showFilesTab(b.dataset.tab));
  const nodeOf = (el) => treeIdx.byKey.get(el.closest('li[data-k]')?.dataset.k);
  treeEl.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-a]');
    const n = b && nodeOf(b);
    if (!n) return;
    const a = b.dataset.a;
    if (n.kind === 'axis') { if (a === 'pick' || a === 'zoom') zoomToAxis(n); return; }
    if (a === 'open') toggleBranch(n);
    else if (a === 'pick') {
      // an element: inspect it (when it shows); a branch: open or close it
      if (!n.e) toggleBranch(n);
      else if (look.of(n.e) === 'shown') select(n.e.obj);
      else filesNote.textContent = `${n.label} is hidden. Tick it to show it.`;
    } else if (a === 'isolate') {
      for (const r of new Set(n.els.map((e) => e.model))) r.hidden = false;
      isolateElements(n.els);
      renderFiles();
    } else if (a === 'zoom') zoomToElements(n.els);
  });
  treeEl.addEventListener('dblclick', (ev) => {
    const n = ev.target.closest('.t-name') && nodeOf(ev.target);
    if (n && n.kind !== 'axis') zoomToElements(n.els);
  });
  treeEl.addEventListener('change', (ev) => {
    const cb = ev.target.closest('input[data-a="vis"]');
    const n = cb && nodeOf(cb);
    if (!n) return;
    if (n.kind === 'axis') {
      const a = axes.get(n.axis);
      if (a) a.on = cb.checked;
      views.dirty = true;
      applyVisibility();
    } else if (n.kind === 'file') {
      n.rec.hidden = !cb.checked;
      applyVisibility();
      renderFiles();
    } else if (cb.checked) revealElements(n.els);
    else hideElements(n.els);
  });
  // arrows move between rows; right and left open and close a branch
  treeEl.addEventListener('keydown', (ev) => {
    const li = ev.target.closest('.t-name')?.closest('li[data-k]');
    const n = li && nodeOf(li);
    if (!n) return;
    const go = (row) => { ev.preventDefault(); row?.querySelector('.t-name')?.focus(); };
    if (ev.key === 'ArrowDown') go(li.nextElementSibling);
    else if (ev.key === 'ArrowUp') go(li.previousElementSibling);
    else if (ev.key === 'ArrowRight' && n.kids.length) {
      ev.preventDefault();
      if (treeOpen.has(n.key)) go(li.nextElementSibling); else toggleBranch(n, true);
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      const up = treeIdx.parent.get(n.key);
      if (n.kids.length && treeOpen.has(n.key)) toggleBranch(n, false);
      else if (up) go(treeEl.querySelector(`li[data-k="${CSS.escape(up.key)}"]`));
    }
  });
  rebuildTree();
}

function setupFiles() {
  setupTree();
  const input = $('#fl-input');
  $('#fl-add').addEventListener('click', () => input.click());
  input.addEventListener('change', () => { addFiles(input.files).finally(() => { input.value = ''; }); });
  $('#fl-close').addEventListener('click', () => togglePanel($('#tb-files'), $('#files'), false));
  $('#fl-list').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-a]');
    if (b?.dataset.a === 'putback') { putBack(b.closest('li[data-out]')?.dataset.out); return; }
    const rec = b && fileOf(b.closest('li[data-key]')?.dataset.key);
    if (!rec) return;
    const a = b.dataset.a;
    if (a === 'eye') {
      rec.hidden = !rec.hidden;
      applyVisibility();
      renderFiles();
    } else if (a === 'zoom') {
      zoomToElements(elements.slice(rec.first, rec.first + rec.count));
    } else if (a === 'move') {
      moveOpen = moveOpen === rec.key ? null : rec.key;
      renderFiles();
    } else if (a === 'apply') {
      const row = b.closest('.fl-move');
      const v = [...row.querySelectorAll('input[data-axis]')].map((x) => Number(x.value) || 0);
      setMove(rec, v, Number(row.querySelector('input[data-rotate]').value) || 0);
    } else if (a === 'reset') {
      setMove(rec, [0, 0, 0], 0);
    } else if (a === 'pick' || a === 'pick2') {
      startPickMove(rec, a === 'pick2' ? 2 : 1);
    } else if (a === 'remove') {
      removeModel(rec);
    } else if (a === 'replace') {
      replacing = rec;
      replaceInput.click();
    } else if (a === 'back') {
      backToPrevious(rec);
    }
  });
  const replaceInput = $('#fl-replace');
  let replacing = null;   // the file the picker replaces
  replaceInput.addEventListener('change', () => {
    const [file] = replaceInput.files;
    const rec = replacing;
    replacing = null;
    if (file && rec) replaceFile(rec, file).finally(() => { replaceInput.value = ''; });
    else replaceInput.value = '';
  });
  renderFiles();
}

function setupTools() {
  setupFiles();
  setupExplode();
  setupFilter();
  setupColour();
  setupPick();
  setupCuts();
  setupMeasure();
  setupQto();
  for (const b of document.querySelectorAll('#tools .tool[aria-controls]')) {
    const section = document.getElementById(b.getAttribute('aria-controls'));
    b.addEventListener('click', () => togglePanel(b, section));
  }
  $('#f-close').addEventListener('click', () => togglePanel($('#tb-filter'), $('#filter'), false));
  $('#c-close').addEventListener('click', () => togglePanel($('#tb-colour'), $('#colour'), false));
  $('#m-close').addEventListener('click', () => togglePanel($('#tb-measure'), $('#measure'), false));
  $('#tb-download').addEventListener('click', downloadGlb);
  $('#side').hidden = false;
}

// ---------- loop ----------
const ease = (t) => 1 - Math.pow(1 - t, 3);

// While the view moves on a slow machine, frames are drawn at a lower resolution (down to a
// pixel ratio of 0.6); once it is still, one sharp frame at full resolution follows.
const basePixelRatio = () => Math.min(window.devicePixelRatio || 1, 2);
const motion = { scale: 1, avg: 0, last: 0, until: 0, active: false };
function setMoving(on, now) {
  if (on) motion.until = now + 200;
  if (on === motion.active) return;
  motion.active = on;
  document.body.classList.toggle('moving', on);
  const ratio = on ? Math.max(0.6, basePixelRatio() * motion.scale) : basePixelRatio();
  if (Math.abs(renderer.getPixelRatio() - ratio) > 0.01) renderer.setPixelRatio(ratio);
  motion.last = 0;
  if (!on) invalidate();   // the sharp frame
}
/** After each frame drawn while moving: learn how fast frames are, and adapt the resolution. */
function adaptResolution(now) {
  if (motion.last) {
    const dt = now - motion.last;
    motion.avg = motion.avg ? motion.avg * 0.7 + dt * 0.3 : dt;
    let scale = motion.scale;
    if (motion.avg > 25 && basePixelRatio() * scale > 0.6) scale *= 0.85;
    else if (motion.avg < 12 && scale < 1) scale = Math.min(1, scale / 0.85);
    if (scale !== motion.scale) {
      motion.scale = scale;
      renderer.setPixelRatio(Math.max(0.6, basePixelRatio() * scale));
      motion.avg = 0;
    }
  }
  motion.last = now;
}

// The camera as last drawn: damping keeps moving it for a second or two after a drag, by
// amounts too small to see; those steps are not worth a frame.
const drawnCam = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
function cameraShiftPx() {
  const h = viewport.clientHeight, fov = THREE.MathUtils.degToRad(camera.fov);
  const turn = 2 * Math.acos(Math.min(1, Math.abs(camera.quaternion.dot(drawnCam.quat))));
  const dist = Math.max(camera.position.distanceTo(controls.target), 1e-6);
  const slide = camera.position.distanceTo(drawnCam.pos) / dist;
  return ((turn + slide) / fov) * h;
}

let lastTick = 0;
renderer.setAnimationLoop((t) => {
  const now = t ?? performance.now();
  // damping by time, not by frame: on a slow machine the view must not drift on for seconds
  const dt = lastTick ? Math.min(now - lastTick, 250) : 16.7;
  lastTick = now;
  controls.dampingFactor = 1 - Math.pow(1 - 0.12, dt / 16.7);
  let moving = stepExplode(now);
  if (flight) {
    flight.t = Math.min(flight.t + 1 / 30, 1);
    const k = ease(flight.t);
    camera.position.lerpVectors(flight.fromPos, flight.toPos, k);
    controls.target.lerpVectors(flight.fromTgt, flight.toTgt, k);
    if (flight.t >= 1) flight = null;
    moving = true;
  }
  if (controls.update() && cameraShiftPx() > 0.5) moving = true;
  if (cuts.drag) moving = true;
  hover();
  if (moving || moved) { invalidate(); setMoving(true, now); }
  else if (motion.active && now > motion.until) setMoving(false, now);
  if (needsRender <= 0) { motion.last = 0; return; }   // frame times count only for frames in a row
  needsRender--;
  if (motion.active) adaptResolution(now);
  batches?.skipSmall(motion.active, camera, viewport.clientHeight);
  batches?.chooseLods(camera, viewport.clientHeight, window.__rteLodPx ?? (motion.active ? 3 : 1));
  placePick();
  if (measure) {
    if (moved) measure.refresh();
    measure.place(camera, viewport.clientWidth, viewport.clientHeight);
  }
  if (axes.items.length) axes.place(camera, viewport.clientWidth, viewport.clientHeight);
  moved = false;
  cuts.scaleHandles(camera, viewport.clientHeight);
  // the model with the cuts; then the grid, cut handles and measurements, uncut, on top
  renderer.info.reset();
  drawnCam.pos.copy(camera.position);
  drawnCam.quat.copy(camera.quaternion);
  renderer.clippingPlanes = cuts.planes;
  renderer.render(scene, camera);
  renderer.autoClear = false;
  renderer.clippingPlanes = noPlanes;
  renderer.render(overlay, camera);
  renderer.autoClear = true;
  framesDrawn++;
});

// ---------- a small read-only API, for tests and the browser console ----------
const hookColour = new THREE.Color();
let readyResolve;
const ready = new Promise((r) => { readyResolve = r; });
window.viewer = {
  ready,
  /** Frames drawn so far, and the draw calls and triangles of the last one. */
  stats: () => ({
    frames: framesDrawn, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
    pixelRatio: renderer.getPixelRatio(), geometries: renderer.info.memory.geometries,
    bvh: { ...bvh }, lod: { ...lod }, batches: batches?.info ?? null, gridCells: gridSpec?.cells ?? 0,
  }),
  /** Where element i is drawn now, from its meshes as placed (explode, the file's placement): [min, max]. */
  drawnBox(i) {
    const e = elements[i];
    if (!e) return null;
    const b = new THREE.Box3().setFromObject(e.obj, true);
    return [b.min.toArray(), b.max.toArray()];
  },
  /** The loaded files, in scene order: key, name, how placed, their elements, placement matrix. */
  models: () => models.map((r) => ({
    key: r.key, name: r.name, source: r.source, placedBy: r.placedBy, move: [...r.move], rotate: r.rotate, pivot: r.pivot && [...r.pivot],
    first: r.first, count: r.count, matrix: r.root.matrix.toArray(), hidden: !!r.hidden, previous: r.previous?.name ?? null,
  })),
  /** Files taken out that can be put back: key, name, where they were in the list. */
  removed: () => removedFiles.map((f) => ({ key: f.key, name: f.name, at: f.at })),
  /** The alignment axes: name, stations, the labels and how many show. */
  axes: () => axes.list(),
  /** The model tree, depth first: key, label, kind, level, element count, open. */
  tree: () => {
    const out = [];
    const walk = (nodes, level) => nodes.forEach((n) => {
      out.push({ key: n.key, label: n.label, sub: n.sub, kind: n.kind, level, count: n.els.length, open: treeOpen.has(n.key) });
      walk(n.kids, level + 1);
    });
    walk(tree, 0);
    return out;
  },
  elements: () => elements.map((e) => ({
    id: e.d.id, key: e.key, model: e.model.key, category: e.d.category, link: e.d.link ?? null, match: e.match, shown: look.of(e) !== 'hidden', ghost: look.of(e) === 'ghost',
    position: e.obj.position.toArray(), original: e.orig.toArray(),
    tones: colour.scheme ? [...new Set(e.meshes.map((m) => (colour.byMesh ? meshTone.get(m) : e.tone)))] : null,
    // the colours drawn now (sRGB hex), one per mesh, before the Highlighted tint
    colours: e.meshes.map((m) => `#${(look.of(e) === 'ghost' ? hookColour.setHex(GHOST_COLOUR) : hookColour.set(colourOf(e, m) ?? m.material.color)).getHexString()}`),
    box: (() => { const b = e.box0.clone().translate(e.offset); return [b.min.toArray(), b.max.toArray()]; })(),
  })),
  state: () => ({
    explode: { mode: explode.mode, amount: explode.f, animating: !!explode.anim },
    filterActive: filterActive(filter), resultMode: filterMode(), ghostRest: look.ghostCube,
    selected: selected ? selected.userData.id : null,
    // hidden: by Hide or in an unticked legend row (counted once)
    hidden: look.summary().hidden + look.summary().offOnly, off: look.summary().off,
    isolated: look.summary().isolated, undo: look.summary().undo,
    colour: colour.scheme ? {
      field: resolveName(colour.field.trim()), kind: colour.scheme.kind, canRange: colour.scheme.canRange,
      entries: colour.scheme.entries.map(({ label, tone, count }) => ({ label, tone, count })),
      tones: colour.tones, picked: { ...pickedColours() },
    } : null,
    cuts: {
      planes: cuts.items.map((i) => ({ offset: i.offset, normal: i.normal.toArray(), constant: i.plane.constant })),
      // the box in its own frame, and its turn in degrees (anticlockwise seen from above)
      box: cuts.box ? [cuts.box.box.min.toArray(), cuts.box.box.max.toArray()] : null,
      boxAngle: cuts.box ? THREE.MathUtils.radToDeg(cuts.box.angle) : null,
      boxPlanes: cuts.box ? cuts.box.planes.map((p) => ({ normal: p.normal.toArray(), constant: p.constant })) : null,
    },
    measure: { active: mState.active, mode: mState.mode, first: !!mState.first },
  }),
  /** The quantity take-off table as shown: head labels and rows (cells raw: numbers stay numbers). */
  qto: () => ({
    open: !qtoEl.hidden, scope: qto.scope, spec: JSON.parse(JSON.stringify(qto.spec)), marked: marked.size,
    head: qto.table?.head.map((h) => h.label) ?? [],
    rows: qto.table?.rows.map((r) => ({ kind: r.kind, n: r.members.length, cells: r.cells.map((v) => (v === VARIES ? 'varies' : v)) })) ?? [],
  }),
  /** Measurements in Revit metres. */
  measures: () => (measure ? measure.items.map((i) => ({
    kind: i.kind, d: i.d ?? null, delta: i.delta ?? null, at: i.at ?? null, origin: i.origin ?? null, info: i.info ?? null, shared: i.shared ?? null,
    points: i.anchors.map((a) => measure.revit(a)), text: measure.describe(i),
  })) : []),
  /** The saved views (name, what they hold), the state as a view would save it, and the camera. */
  views: () => views.list.map((v) => ({ name: v.name, summary: viewSummary(v.state) })),
  capture: () => JSON.parse(JSON.stringify(captureState())),
  camera: () => ({ position: camera.position.toArray(), target: controls.target.toArray() }),
  /** Frames a box given in viewer space (corners min, max), without animation. */
  fitBox(min, max) { fit(new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)), false); },
  /** Screen position (client px) of a point in viewer space, and the Revit coordinates of it. */
  project(p) {
    const v = new THREE.Vector3(...p).project(camera);
    const r = renderer.domElement.getBoundingClientRect();
    return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
  },
  toRevit: (p) => toRevit(new THREE.Vector3(...p), docInfo.revitOffsetMetres),
  /** Screen positions of the cut arrows: { kind: 'plane' | 'box', axis, side, at }. */
  handles() {
    const out = [];
    const r = renderer.domElement.getBoundingClientRect();
    const scr = (h) => {
      const v = h.getWorldPosition(new THREE.Vector3()).project(camera);
      return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
    };
    cuts.items.forEach((i) => out.push({ kind: 'plane', at: scr(i.handle) }));
    if (cuts.box) {
      for (const h of [...cuts.box.handles, cuts.box.turn]) {
        const { axis, side } = h.userData.grab.userData.handle;
        out.push({ kind: 'box', axis, side, at: scr(h) });
      }
    }
    return out;
  },
  /** Screen position (client px) of an element's current centre. */
  screenPoint(id) {
    const e = elements.find((x) => x.d.id === id);
    if (!e) return null;
    const c = e.center0.clone().add(e.offset).project(camera);
    const r = renderer.domElement.getBoundingClientRect();
    return [r.left + ((c.x + 1) / 2) * r.width, r.top + ((1 - c.y) / 2) * r.height];
  },
};

resize();
init().then(() => readyResolve(true)).catch((err) => {
  console.error(err);
  statusText.textContent = 'Could not load the model: ' + err.message;
  statusEl.classList.add('error');
  readyResolve(false);
});
