// three.js viewer for a Revit 3D view exported by RevitThreeExport (C#).
// build.mjs bundles it with three.js into one HTML template that the DLL embeds;
// the exporter puts the .glb into <script id="model-glb"> as gzip + base64.
// The viewer also still reads the prototype's sources: plain base64 text, or
// data-src="model.glb" / a gzip-base64 .txt beside the page.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import { PHONE, SIDEWAYS } from './screens.js';
import { explodeOffsets } from './explode.js';
import {
  OPERATORS, FACETS, FIELDS, NONE, emptyFilter, filterActive, matches, searchText, facetValues,
  operatorNeedsValue, fieldValue, exactBeside, isDate, renameValue, ruleUnread, ruleNote, testRule,
} from './filter.js';
import { strays } from './strays.js';
import { colourScheme, valueKey, SLOTS, BINS, MAX_VALUES, extraColour, cleanHex, parseColour, rgbText, cleanTransparency, swatchBackground, pickRow, takePicked, givePicked, renamePicked, MAX_TRANSPARENCY } from './colour.js';
import { PALETTE, PALETTE_COLUMNS } from './palette.js';
import { Cuts, sideValues, normaliseAngle } from './cuts.js';
import { Measure } from './measure.js';
import { snapNormal, nearestWithin, faceUnder, faceEdgeDirection, alongFace, isOnFace, sectionOf, unite, outlineFrom, sidesOut, wallOut, thickOver, bestTurn, preciseBox } from './geom.js';
import * as U from './units.js';
import { Frames, REVIT_AXES, hasSurvey, sceneFrame, sameFrame, keptTogether, normDeg, alignTwoPoints, drawnBox } from './frames.js';
import { buildQto, isName, cellText, toCsv, toSheet, compileFormula, describeColumn, moveField, qtoSpec, countColumn, AGGREGATES, VARIES } from './qto.js';
import { xlsx } from './xlsx.js';
import { ICONS, placeIcons } from './icons.js';
import { Batches, GHOST_COLOUR } from './batches.js';
import { LineBatches, pickThreshold } from './lines.js';
import { lodReady, simplifyGeometry, LOD_MIN_TRIANGLES } from './lod.js';
import { savedViews, savedModels, savedParams, savedZones, savedAreas, savedClashes, savedDensities, modelTags, pageSource, pageParts, offlinePage, modelsInPage, gzip, gunzip, gunzipBlob, base64Of } from './page.js';
import { OwnParams, KINDS, KIND_LABELS, UNITS, renameIn, valueText, DATE_FORMATS, dateScale } from './ownparams.js';
import { readDate, dateFormat, timeOf, momentOf } from './dates.js';
import { readBook, sceneIndex, needsKey, rowsDiffer, planImport, applyImport, readsAs } from './ownimport.js';
import { paramsBook, readParamsBook, planParams, previewValues, applyParams } from './ownfile.js';
import { Zones, SHOW_MODES, SHOW_LABELS, splitAlong, NO_ZONE, ownShare, zoneShares, zoneTotals, TOTALS, VOLUME_TOTAL, AREA_TOTAL, MASS_TOTAL, zoneCells, solidMeets, boxAgainst, sameBox } from './zones.js';
import { zoneLength, faceArea } from './zonesize.js';
import { axisPlan, extentOf, splitStations, stationName, stationsOf, whyNotStations, bandOutline } from './stations.js';
import { Parts, asBuiltSolid, surfaceOf, mixOf } from './partscene.js';
import { areaKey, areaName } from './areas.js';
import { areaPanel } from './areapanel.js';
import { clashPanel } from './clashpanel.js';
import {
  faceOf, planeFace, sketchPlane, inFace, chainsOf, reachesFace, sketchPieces, to2, to3, normalOf, triangles, ringArea,
  faceAxes, gridLines, gridSnap, angleIn, snapDirection, nearestOn, lineHit, rayOut, rectangle,
  edgeChain, offsetLine, trimToFace, stretchOf, parallelGap, moveStretch, deleteStretch, labelPoint,
  isSliver, joinSlivers, SLIVER_WIDTH, alongArc, cornersBy, copyLine,
} from './sketch.js';
import { borderOn, pointOn, rayOn, sheetOn } from './gentle.js';
import { hasIfcEngine, ifcToGlb } from './ifc/engine.js';
import { hasDwgEngine, dwgToGlb, isDrawing } from './dwg/engine.js';
import { buildTree, indexTree, pathTo, firstOpen, levelIn } from './tree.js';
import { Axes } from './axes.js';
import { Look } from './look.js';
import { elementKeys, fileOfKey, newKey } from './keys.js';
import { ViewState, viewFeatures, measureOut, measureIn, moveMeasures } from './viewstate.js';
import { ClickModes } from './clickmode.js';
import { Selection, clickHow } from './selection.js';
import { fold, plural, nameOf } from './text.js';
import {
  NO_MATERIAL, SURFACE_FIELD, MASS_FIELD, massOf, massGap, massWarning, DENSITIES_OFF, offWord, materialsOf, densityOf, guessDensity, isSet, isDensity, MOST_DENSE, setDensity,
  densitiesOn, setDensitiesOn, loadDensities, keepDensities, keepSwitch, saveDensities,
} from './amounts.js';

const $ = (s) => document.querySelector(s);
const viewport = $('#viewport');
const statusEl = $('#status');
const statusText = $('#status-text');
const statusBar = $('#status-bar');
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.info.autoReset = false;   // a frame is two or three passes (model, Ghosts, overlay): counted together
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
controls.rotateSpeed = 0.7;   // a little slower than OrbitControls' own

scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.9));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(0.6, 1, 0.4);
scene.add(sun);

// drawn after the model and never cut: the grid, cut frames and handles, measurements
const overlay = new THREE.Scene();
const noPlanes = [];
const marks = $('#marks');   // the labels' layer, over the 3D view: positions in it are from the view's corner
const marksX = (ev) => ev.clientX - marks.getBoundingClientRect().left;
const marksY = (ev) => ev.clientY - marks.getBoundingClientRect().top;
let measure = null;      // set up after loading (needs the model's Revit offset)
const axes = new Axes(overlay, marks);   // IFC 4.3 alignment axes, with stations
const cuts = new Cuts(overlay, () => renderCuts());
// a box Zone's box being edited (Edit box): the Box cut's arrows, cutting nothing
const boxEdit = new Cuts(overlay, () => boxEditChanged());

let fitted = null;   // the whole model, when the camera was last fitted to it (loading, Fit model) and not moved since
function resize() {
  const w = viewport.clientWidth, h = viewport.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  measure?.setSize(w, h);
  axes.setSize(w, h);
  if (fitted && w && h) fit(fitted, !!flight, true);   // a panel docked beside the view: the model stays in it
  invalidate(2);
}
/** The camera at the view's size now: a panel may have docked beside it since the last resize was seen. */
function syncSize() {
  const w = viewport.clientWidth, h = viewport.clientHeight;
  if (w && h && Math.abs(camera.aspect - w / h) > 1e-9) resize();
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
trackHeight($('#side'), '--side-h');
trackHeight($('#tools'), '--tools-h');
placeIcons();

// the model information folds away to the title (on PCs a drop-down under it); remembered, folded at first
const HEAD_KEY = 'rte-head-info';
function setupHead() {
  const head = $('#head'), more = $('#head-more'), toggle = $('#head-toggle');
  let open = null;
  try { const v = localStorage.getItem(HEAD_KEY); if (v) open = v === 'open'; } catch { /* storage blocked */ }
  if (open == null) open = false;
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
    const mb = U.written(got / 1048576, 1);
    if (total) statusBar.style.width = `${Math.min(100, Math.round((got / total) * 100))}%`;
    statusText.textContent = total
      ? `Loading model… ${mb} of ${U.written(total / 1048576, 1)} MB`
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
/** A model's .glb from its base64 text, gzipped when gz: { glb, gz: the gzipped bytes (kept as they are) or null }. */
async function unpackModel(text, gz) {
  const bytes = fromBase64(text.trim());
  return gz ? { glb: await gunzip(bytes), gz: bytes } : { glb: bytes.buffer, gz: null };
}

/** A model element's .glb: { glb, gz: the page's gzipped bytes (kept as they are) or null }. */
async function modelBuffer(tag) {
  const { src, encoding } = tag.dataset;
  if (encoding === 'gzip-base64') {
    const text = src ? new TextDecoder().decode(await download(src)) : tag.textContent;
    tag.textContent = '';   // the text can be tens of MB; the bytes are kept instead
    statusText.textContent = 'Unpacking model…';
    const gz = fromBase64(text.trim());
    return { glb: await gunzip(gz), gz };
  }
  if (src) return { glb: (await download(src)).buffer, gz: null };
  const bytes = fromBase64(tag.textContent.trim());
  tag.textContent = '';
  return { glb: bytes.buffer, gz: null };
}

let model = null;        // the loaded files, one placed root each (not drawn itself: see batches)
let batches = null;      // what is drawn: the models' meshes in a few batched draw calls
let lineBatches = null;  // and a drawing's lines and points, in a few more (lines.js)
let grid = null;
// where things are (frames.js): frames.info is the scene's frame, the first file's root extras
// (document, view, revitOffsetMetres ...), or a saved page's
const frames = new Frames();
let modelRadius = 1;     // bounding radius: the largest explode displacement

/**
 * One record per loaded file, in scene order (placed by frames.js):
 *   key, name   stable id in the saved page, and what the reader sees
 *   root        its glTF scene, placed in the scene's frame (matrix = placement)
 *   info        its root extras
 *   packed      its .glb gzipped (a promise: packed while the page goes on), for Save file,
 *               Download .glb, Undo and Put back; the shapes are read from the .glb once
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
 *   stray   true for a Drawing's few Elements far away from all its others (strays.js)
 *   box0    world bounding box before any explode; center0 its centre; orig the node position
 *   offset  current explode offset (from -> to while animating)
 *   match   passes the filter. Hidden, Ghost or shown: look.of(e) (look.js)
 *   i       its place in `elements` now (changes when a file is removed); key: its Element key
 *           (keys.js), which saved views use
 */
const elements = [];
const byObject = new Map();
const byKey = new Map();

/** The name a file has without one from its page or its file name: its document's; n: how many are there before it. */
const ownName = (info, n = 0) => String(info.document || (n ? `File ${n + 1}` : 'Revit model'));

/** Puts a file's root where it belongs in the scene (its placement, manual rotation and move). */
function placeModel(rec) {
  frames.place(rec);
  axes.follow(rec);
}
/** A name no other File has, in the scene or taken out: "Bridge (2)" beside "Bridge", so that Filter, Colour by and Quantities tell them apart. */
function freeFileName(name) {
  const used = new Set([...models, ...removedFiles].map((r) => r.name));
  if (!used.has(name)) return name;
  let n = 2;
  while (used.has(`${name} (${n})`)) n++;
  return `${name} (${n})`;
}

/**
 * A file's glTF scene from its .glb. One of another program has no elements in it: then all of it is
 * one, so it can be hidden, clicked and taken out like any other.
 */
async function parseModel(buf) {
  const { scene: root } = await new GLTFLoader().parseAsync(buf, '');
  if (elementData(root).length || root.children[0]?.userData.elementCount != null) return root;
  const whole = new THREE.Group();
  whole.userData = { id: 1, category: 'Model', source: 'glTF', params: {} };
  if (root.children[0]?.name) whole.userData.type = root.children[0].name;
  whole.add(...root.children);
  root.add(whole);
  return root;
}
/** The element nodes' metadata of a parsed file, in the order loadModel takes them. */
function elementData(root) {
  const out = [];
  root.traverse((o) => { if (o.userData?.id && o.userData?.category) out.push(o.userData); });
  return out;
}

/**
 * Adds a file to the scene: its elements go to the end of `elements`, its meshes into new
 * batches. meta: { key, name, move, rotate, pivot } from the page's files' block, or of a file
 * put back (scene: it set the scene's frame, and does again), or of a saved page that was opened
 * (frame: that page's scene). The first file sets the scene's frame unless the page brings one
 * (a saved page whose first file was removed).
 * root: the .glb already parsed (parseModel). packed: the .glb gzipped (bytes or a promise of
 * them), when the source had it so; else it is packed here.
 */
async function loadModel(buf, meta = {}, root = null, packed = null) {
  root ??= await parseModel(buf);
  const info = root.children[0]?.userData ?? {};
  // a file taken out keeps its entry while it can be put back
  const taken = [...models.map((r) => r.key), ...removedFiles.map((f) => f.key)];
  const key = typeof meta.key === 'string' && meta.key && !taken.includes(meta.key) ? meta.key : newKey([...taken, ...clash.checks.files()]);
  const move = Array.isArray(meta.move) && meta.move.length === 3 && meta.move.every(Number.isFinite) ? meta.move : [0, 0, 0];
  // a rotation needs the line it turns about
  const pivot = Array.isArray(meta.pivot) && meta.pivot.length === 2 && meta.pivot.every(Number.isFinite) ? meta.pivot : null;
  const rotate = pivot && Number.isFinite(meta.rotate) ? normDeg(meta.rotate) : 0;
  // a drawing placed by survey or by its own coordinates, as picked in Files (placeDrawing)
  const placement = isDwg(info) && (meta.placement === 'survey' || meta.placement === 'own') ? meta.placement : null;
  if (placement) placeDrawing(info, placement);
  if (!model) {
    model = new THREE.Group();
    model.name = 'models';
    // a saved page's own frame (this page's, or that of the page opened): the file's, when it is the one that set it
    const kept = savedModels?.scene ?? meta.frame;
    frames.info = kept && typeof kept === 'object' && !sameFrame(kept, info) ? kept : info;
  }
  if (meta.scene) frames.info = info;   // the same numbers: the files already placed stay where they are
  const rec = {
    key, name: freeFileName(String(meta.name || ownName(info, models.length))),
    source: info.source ?? 'revit', placement,
    file: meta.file ?? null,   // a drawing's own file, while the page is open: read again in other units
    root, info, packed: packed ? Promise.resolve(packed) : gzip(buf), move, rotate, pivot: rotate ? pivot : null, first: elements.length, count: 0,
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
    if (!(o.userData.volume_m3 > 0)) delete o.userData.volume_m3;   // the Revit export writes 0 for none: none, not a number to add up
    if (/^revit$/i.test(rec.source)) o.userData.level = levelIn(o.userData);
    const e = {
      i: elements.length, obj: o, d: o.userData, text: searchText(o.userData), meshes: [], model: rec,
      // precise: a turned family instance's own box, turned, would be larger than the element
      box0: preciseBox(o, new THREE.Box3()), orig: o.position.clone(),
      offset: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(),
      match: true,
    };
    e.center0 = e.box0.getCenter(new THREE.Vector3());
    o.traverse((m) => {
      if (m.isMesh) e.meshes.push(m);
      else if (m.isLine || m.isPoints) (e.lines ??= []).push(m);   // a drawing's
    });
    // worked out from its shape when first asked for (amounts.js)
    const once = (work) => { let v, done = false; return { configurable: true, get: () => { if (!done) { v = work(); done = true; } return v; } }; };
    Object.defineProperties(o.userData, { surface_m2: once(() => surfaceOf(e)), mix: once(() => mixOf(e, meshMaterialName)) });
    elements.push(e);
    byObject.set(o, e);
  });
  rec.count = elements.length - rec.first;
  const mine = elements.slice(rec.first);
  if (isDwg(info)) for (const n of strays(mine.map((e) => e.box0))) mine[n].stray = true;
  elementKeys(rec.key, mine.map((e) => e.d)).forEach((k, n) => {
    const e = mine[n];
    e.key = k;
    byKey.set(k, e);
    // its Own parameters (ownparams.js): an Element of a newer Version has the values of the one it replaces
    e.d.own = ownParams.row(k);
    if (Object.keys(e.d.own).length) e.text = searchText(e.d);
  });
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  batches ??= new Batches(scene);
  batches.build(meshes);
  const lines = [];
  root.traverse((o) => { if (o.isLine || o.isPoints) lines.push(o); });
  if (lines.length) {
    lineBatches ??= new LineBatches(scene);
    lineBatches.setDark(darkTheme());
    lineBatches.build(lines);
  }
  models.push(rec);
  axes.add(rec);
  return rec;
}

/** The box of list's Elements (or Parts, Areas), boxOf(e) each; without a Drawing's strays (strays.js), unless there is nothing else. */
function boxAround(list, boxOf) {
  const box = new THREE.Box3();
  for (const e of list) if (!(e.of ?? e.on ?? e).stray) box.union(boxOf(e));
  if (box.isEmpty()) for (const e of list) box.union(boxOf(e));
  return box;
}

/** After files are added, moved, replaced or taken out: the scene's size, the header and the grid follow all of them. */
function sceneChanged() {
  const box = boxAround(elements, (e) => e.box0);
  box.union(axes.box());
  if (box.isEmpty()) box.setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  modelRadius = Math.max(box.getBoundingSphere(new THREE.Sphere()).radius, 0.5);
  box.getCenter(sceneMiddle);
  fillHeader(frames.info, size);

  const span = Math.max(size.x, size.z);
  // at most about 200 cells: files kilometres apart would otherwise make a grid of millions of lines
  const step = span > 200 ? [50, 100, 500, 1000, 5000, 1e4, 5e4, 1e5, 5e5].find((s) => (span * 1.4) / s <= 200) ?? 1e6 : 10;
  const cells = Math.ceil((span * 1.4) / step);
  gridSpec = { size: cells * step, cells, y: box.min.y - 0.01 };
  applyTheme();
  dropAlignOutline();   // of a File moved, replaced or taken out
  if (started) clash.refresh();
  if (started && zones.list.length) recut();
  else if (started) updateAreas({ data: false });   // what the callers do after
}

async function init() {
  const tags = modelTags();
  setupDrop();
  let problems = [], notes = [];
  if (!tags.length) ({ problems, notes } = await startScreen());
  const listed = Array.isArray(savedModels?.models) ? savedModels.models : [];
  for (const [n, tag] of tags.entries()) {
    const { glb, gz } = await modelBuffer(tag);
    statusText.textContent = tags.length > 1 ? `Preparing file ${n + 1} of ${tags.length}…` : 'Preparing model…';
    // (its entry, when it has no files' block: what is saved of it names it so)
    const meta = { key: newKey(models.map((r) => r.key)), ...(listed.find((m) => m && m.key === tag.dataset.key) ?? listed[n]) };
    startHidden(await loadModel(glb, meta, null, gz));   // a saved page's own state, if any, comes later (setupViews)
  }
  sceneChanged();
  fit(model, false);
  setupTools();
  if (zones.list.length) {
    statusText.textContent = 'Cutting the elements into parts…';
    await recut({ status: (t) => { statusText.textContent = t; } });
  } else if (areas.list.length) updateAreas({ now: true });
  setupViews();
  statusEl.hidden = true;
  started = true;
  if (problems.length || notes.length) {
    togglePanel($('#tb-files'), $('#files'), true);
    filesNote.textContent = [...problems.map((p) => `Could not open ${p}.`), ...notes].join(' ');
  }
  buildBoundsTrees(() => measureSurfaces(elements));
}

// ---------- PB Viewer's own page: no model yet ----------
let dropTo = null;   // while the start screen shows: where dropped files go
let started = false; // the scene and its tools are set up

/**
 * Open files to start: picked or dropped, they become the scene's first files. Resolves once
 * one has loaded, with what could not be opened, and what did not come along. On the hosted app, the page can also be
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
      const problems = [], notes = [];
      for (const f of list) {
        note.textContent = `Opening ${f.name}…`;
        try { notes.push(leftBehind(f, await openFile(f, (t) => { note.textContent = t; }))); } catch (err) {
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
      resolve({ problems, notes: notes.filter(Boolean) });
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
    const blob = new Blob([copy], { type: 'text/html' }), name = ownFileName();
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
    const all = [...ev.dataTransfer.files];
    const sheet = all.find(isSheetFile), rest = all.filter((f) => !isSheetFile(f));
    if (sheet) openImport(sheet);
    if (!rest.length) return;
    togglePanel($('#tb-files'), $('#files'), true);
    addFiles(rest);
  });
}

let headerArgs = null;   // fillHeader's, for the units changed
function fillHeader(info, size) {
  headerArgs = [info, size];
  const many = models.length > 1;
  const name = many ? models.map((r) => r.name).join(' + ') : (models[0]?.name ?? info.document ?? 'Revit model');
  $('#doc-title').textContent = name;
  $('#doc-title').title = name;   // folded, a long one is cut off
  const counts = {};
  for (const e of elements) counts[e.d.category] = (counts[e.d.category] ?? 0) + 1;
  const m = (v) => U.lenN(v, { rough: true }), unit = U.unitOf('length');
  const ifc = /^ifc$/i.test(models[0]?.info.source ?? '');
  const dwg = isDwg(models[0]?.info);
  // one file: its own view and date (a newer version keeps the scene's frame, not its date)
  const own = models[0]?.info ?? info;
  const what = many ? `${models.length} files`
    : ifc ? `${own.schema ?? 'IFC'}${own.application ? ` from ${own.application}` : ''}`
      : /^gltf$/i.test(own.source ?? '') ? 'a .glb of another program'
      : dwg ? `${String(own.format ?? 'dwg').toUpperCase()} drawing, ${own.unitless ? `no units, read in ${own.unitless}` : `in ${own.drawingUnits ?? '?'}`}`
      : `Revit view "${own.view ?? '?'}" · exported ${own.exportedAt ?? '?'}`;
  $('#doc-meta').textContent = `${what} · ${m(size.x)} × ${m(size.z)} ${unit} in plan, ${m(size.y)} ${unit} high`;
  $('#doc-cats').textContent = `${elements.length} elements: ` + Object.entries(counts)
    .sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${n}`).join(' · ');
}

// grid colours follow the page theme (tokens in the template)
let gridSpec = null;
let gridOn = true;     // Settings > Show the grid; views keep it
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
  grid.visible = gridOn;
  overlay.add(grid);
  if (colour.scheme) refreshColourTheme();
  lineBatches?.setDark(darkTheme());   // a drawing's foreground colour follows the theme
  invalidate(2);
}
/** The page is in its dark theme: picked in Settings, or the system's. */
function darkTheme() {
  const t = document.documentElement.getAttribute('data-theme');
  return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

/** Shows or hides the grid: Settings, and views. */
function showGrid(on) {
  gridOn = !!on;
  if (grid) grid.visible = gridOn;
  $('#set-grid').checked = gridOn;
  invalidate(2);
}

// ---------- Settings (the gear by Fit model): the grid, the theme and the units ----------
// The theme and the units are kept in this browser, for every PB Viewer page (units.js); the
// grid goes with the view, as before.
const THEME_KEY = 'rte-theme';
const UNIT_NAMES = { length: 'Length', area: 'Area', volume: 'Volume', weight: 'Weight' };

/** The theme: 'auto' (the system's), 'light' or 'dark'. */
function setTheme(t, save = true) {
  if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  else { t = 'auto'; document.documentElement.removeAttribute('data-theme'); }
  for (const b of document.querySelectorAll('#set-theme button')) b.setAttribute('aria-pressed', String(b.dataset.t === t));
  if (save) try { localStorage.setItem(THEME_KEY, t); } catch { /* private window */ }
}

/** The units' rows: each kind's unit and decimals. */
function renderUnits() {
  const decimals = (k) => Array.from({ length: U.MAX_DECIMALS + 1 }, (_, n) =>
    `<option value="${n}"${n === U.units[k].decimals ? ' selected' : ''}>${n} decimal${n === 1 ? '' : 's'}</option>`).join('');
  $('#set-units').innerHTML = U.KINDS.map((k) => `<span>${UNIT_NAMES[k]}</span>` +
    `<select class="field" data-kind="${k}" data-what="unit" aria-label="${UNIT_NAMES[k]} unit">${U.UNITS[k].map(([u]) =>
      `<option${u === U.units[k].unit ? ' selected' : ''}>${u}</option>`).join('')}</select>` +
    `<select class="field" data-kind="${k}" data-what="decimals" aria-label="${UNIT_NAMES[k]} decimals">${decimals(k)}</select>`).join('');
  $('#set-reset').disabled = U.atDefaults();
}

/** The units changed: everything that shows a length, area, volume or weight written again. */
function unitsChanged() {
  if (headerArgs) fillHeader(...headerArgs);
  renderCuts();
  renderZones();
  areaCard.render();
  renderFiles();
  clash.redraw();
  measure?.relabel();
  renderMeasures();
  if (selection.current && !panelZone) showPanel(selection.current.obj);   // (a Zone's Values: renderZones)
  if (filterActive(filter) && filter.rules.length) applyFilter();   // ("equals" finds what is shown)
  renderQtoSoon();
  if (colour.scheme?.bySettings) { colourElements(); look.recolour(); renderLegend(); }   // (what reads the same now has one row, so one colour)
  if (zoneForm?.kind === 'sketch' && zoneForm.face) drawSketch();
  invalidate();
}

// ---------- densities (Settings; amounts.js) ----------
let densitiesDirty = false;    // set since the page was opened or saved
/** The materials of the Elements with a volume, or whose Parts have one (measured, where the file gives none): name -> how many have it. */
function materialsNow() {
  const out = new Map();
  for (const e of elements) if (e.d.volume_m3 > 0 || e.parts?.some((p) => p.d.volume_m3 > 0)) for (const m of materialsOf(e.d)) out.set(m, (out.get(m) ?? 0) + 1);
  return out;
}
/** A material's row, its density still to be written in it. */
function densityRow(name) {
  const li = document.createElement('li');
  li.dataset.m = name;
  li.innerHTML = `<span class="dn">${esc(name)} <small></small></span>` +
    `<input class="field" inputmode="decimal" autocomplete="off" data-orig="" placeholder="${guessDensity(name) ?? 'none'}" aria-label="Density of ${esc(name)}"><span class="unit">kg/m³</span>`;
  return li;
}
/** The materials with their densities, those without one first. A material keeps its row, and with it what is typed there but not taken: a number not finished, a text refused. */
function renderDensities() {
  if (!$('#densities').open) return;
  const list = [...materialsNow()].sort(([a], [b]) => (densityOf(a) != null) - (densityOf(b) != null) || a.localeCompare(b));
  $('#dens-count').textContent = list.length ? plural(list.length, 'material') : elements.length ? 'nothing here has a volume' : 'no model yet';
  const on = densitiesOn();
  $('#densities').classList.toggle('off', !on);
  $('#dens-off').hidden = on;
  const host = $('#dens-list'), had = new Map([...host.children].map((li) => [li.dataset.m, li]));
  const rows = list.map(([name, n]) => {
    const li = had.get(name) ?? densityRow(name), field = li.querySelector('input'), set = isSet(name) ? U.exact(densityOf(name)) : '';
    li.classList.toggle('none', densityOf(name) == null);
    li.querySelector('small').textContent = plural(n, 'element');
    if (field.value === field.dataset.orig) field.value = set;
    field.dataset.orig = set;
    field.disabled = !on;
    return li;
  });
  // the row with the cursor is not moved, the others go round it: a field that is moved loses the cursor, and the browser no longer says that it was changed
  const at = rows.findIndex((li) => li.contains(document.activeElement));
  if (at < 0) host.replaceChildren(...rows);
  else {
    for (const li of [...host.children]) if (li !== rows[at]) li.remove();
    rows[at].before(...rows.slice(0, at));
    rows[at].after(...rows.slice(at + 1));
  }
  sayRefused();   // (its material may be gone)
}
/** Under the densities: why this field is refused, or else another that is still in red; nothing when none is. */
function sayRefused(field = null) {
  const said = (field ?? $('#dens-list [aria-invalid="true"]'))?.dataset.refused ?? '';
  noteIn($('#dens-note'), said, null, !!said);
}
function showSettings(open) {
  $('#settings').hidden = !open;
  $('#settings-toggle').setAttribute('aria-expanded', String(open));
}
/** Settings opened at the densities: at the first without one, of these materials when there are any; at the switch while that is off. */
function showDensities(names = []) {
  showSettings(true);
  $('#densities').open = true;
  renderDensities();
  $('#densities').scrollIntoView({ block: 'nearest' });
  const none = [...$('#dens-list').querySelectorAll('.none')];
  const field = densitiesOn() ? (none.find((li) => names.includes(li.dataset.m)) ?? none[0] ?? $('#dens-list')).querySelector('input') : $('#set-dens');
  field?.focus();
  field?.scrollIntoView({ block: 'nearest' });
}
/** What an element weighs is worked out otherwise now: everything that shows a mass, once. */
function massesChanged() {
  densitiesDirty = true;
  valuesChanged({ valuesStay: true });
  renderZones();
  renderMass();
  renderViews();
}
/** Settings > Work out the mass from densities. */
function switchDensities(on) {
  if (setDensitiesOn(on)) { keepSwitch(); massesChanged(); }
  showDensitiesSwitch();
}
function showDensitiesSwitch() {
  $('#set-dens').checked = densitiesOn();
  renderDensities();
}
/** A density typed: every mass is worked out again. One that is refused stays in its field, in red, and is said. */
function takeDensity(field) {
  const name = field.closest('li').dataset.m, text = field.value.trim(), value = text ? U.readDensity(text) : null, wrong = !!text && !isDensity(value);
  if (wrong) field.dataset.refused = `${name}: ${U.refused('density', text, value > 0 ? `A density is ${MOST_DENSE} kg/m³ at most.` : 'Type a density in kg/m³, as 2500.')}`;
  markUnread(field, wrong);
  sayRefused(wrong ? field : null);
  if (wrong || field.value === field.dataset.orig) return;
  if (!setDensity(name, value)) field.value = field.dataset.orig;   // the same number again
  else {
    keepDensities();
    massesChanged();
    // the row stays where it is, so Tab goes on to the next one
    field.value = field.dataset.orig = isSet(name) ? U.exact(densityOf(name)) : '';
    field.closest('li').classList.toggle('none', densityOf(name) == null);
  }
}

function setupSettings() {
  U.loadUnits();
  loadDensities(savedDensities, undefined, !!savedViews);
  $('#set-dens').checked = densitiesOn();
  let t = null;
  try { t = localStorage.getItem(THEME_KEY); } catch { /* storage blocked */ }
  if (t) setTheme(t, false);
  renderUnits();
  $('#settings-toggle').addEventListener('click', () => showSettings($('#settings').hidden));
  $('#set-grid').addEventListener('change', (ev) => {
    showGrid(ev.target.checked);
    ev.target.blur();   // the keys back to the model
  });
  $('#set-dens').addEventListener('change', (ev) => {
    switchDensities(ev.target.checked);
    ev.target.blur();
  });
  $('#set-theme').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-t]');
    if (b) setTheme(b.dataset.t);
  });
  $('#set-units').addEventListener('change', (ev) => {
    const k = ev.target.dataset.kind;
    if (!k) return;
    // a unit chosen starts with its own decimals: the same step where it can (3 of a metre, 0 of a millimetre)
    if (ev.target.dataset.what === 'unit') U.setUnit(k, ev.target.value);
    else U.setUnit(k, U.units[k].unit, Number(ev.target.value));
    U.saveUnits();
    renderUnits();
    unitsChanged();
  });
  $('#densities').addEventListener('toggle', renderDensities);
  $('#dens-list').addEventListener('change', (ev) => takeDensity(ev.target));
  $('#dens-list').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') ev.target.blur(); });
  $('#set-reset').addEventListener('click', () => {
    U.resetUnits();
    U.saveUnits();
    renderUnits();
    unitsChanged();
  });
}
setupSettings();

// ---------- camera fit ----------
/** Current bounds: for the model, the shown (not ghosted) elements where they are now. */
function boundsOf(obj) {
  if (obj.isBox3) return obj.clone();
  if (obj !== model) return byObject.has(obj) ? drawnBox(byObject.get(obj)) : new THREE.Box3().setFromObject(obj, true);
  const b = boxAround([...allItems()].filter((e) => look.of(e) === 'shown'), drawnBox);   // Parts too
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
/**
 * How near and how far the camera draws, before each frame: always as far as the whole scene,
 * exploded and with its grid, and from halfway to the nearest element, but not more than a
 * fiftieth of the way to what it looks at (the grid or an arrow may be nearer), nor less than a
 * thousandth or 5 cm. It follows the camera: zoomed to a bolt and out again, or to a saved view,
 * the model is all there; close to a pier of a bridge kilometres long, so is the pier. (The
 * farther off it begins, the better two faces close to each other are told apart far away.)
 */
const sceneMiddle = new THREE.Vector3();   // of its box, as modelRadius (sceneChanged)
/** How far the camera is from the nearest element's box, where it is drawn now: 0 inside one. */
function nearestElement() {
  const { x, y, z } = camera.position;
  let least = Infinity;
  for (const { box0: { min, max }, offset: o } of elements) {
    const dx = Math.max(min.x + o.x - x, 0, x - max.x - o.x), dy = Math.max(min.y + o.y - y, 0, y - max.y - o.y), dz = Math.max(min.z + o.z - z, 0, z - max.z - o.z);
    const d = dx * dx + dy * dy + dz * dz;
    if (d < least) least = d;
  }
  return Math.sqrt(least);
}
function setDepthRange() {
  const way = camera.position.distanceTo(controls.target);
  const near = Math.max(way / 1000, 0.05, Math.min(way / 50, nearestElement() / 2)), far = Math.max(way * 50, camera.position.distanceTo(sceneMiddle) + 4 * modelRadius);
  if (Math.abs(camera.near / near - 1) < 0.01 && Math.abs(camera.far / far - 1) < 0.01) return;
  camera.near = near;
  camera.far = far;
  camera.updateProjectionMatrix();
}

/**
 * The part of the view no panel covers, for what the camera is sent to: its middle (x, y: -1 to 1) and its share of the
 * view (w, h: to 1). Phones: under the open card, or the tools; least: at least so many px, though the card covers some of them.
 */
function freeShare(least = 0) {
  const a = freeArea(), r = viewport.getBoundingClientRect(), [W, H] = [r.width, r.height];
  if (isPhone()) {
    const over = document.querySelector('#side > .card:not(#tools):not([hidden])') ?? $('#tools');
    a.t = Math.max(a.t, Math.min(a.b - least, over.getBoundingClientRect().bottom - r.top + 8));
  }
  return { x: (a.l + a.r) / W - 1, y: 1 - (a.t + a.b) / H, w: (a.r - a.l) / W, h: (a.b - a.t) / H, px: a.b - a.t };
}
function fit(obj, animate = true, keepDir = false) {
  fitted = null;
  syncSize();
  fitted = obj === model ? model : null;   // zoomed to a part of it: that keeps its size on the screen
  const box = boundsOf(obj);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const r = Math.max(sphere.radius, 0.5);
  // fit inside the narrower of the vertical and horizontal fields of view (portrait phones)
  const up = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), side = up * camera.aspect;
  // phones: into what the panels leave of it, when that is enough to see something in
  const share = isPhone() && freeShare(), free = share && share.px >= 80 ? share : { x: 0, y: 0, w: 1, h: 1 };
  const dist = r / Math.sin(Math.atan(Math.min(up * free.h, side * free.w)));
  const dir = camera.position.clone().sub(controls.target);
  if ((!animate && !keepDir) || dir.lengthSq() < 1e-6) dir.set(-0.9, 0.75, 1.1);
  dir.normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(dir);
  if (right.lengthSq() < 1e-9) right.setFromMatrixColumn(camera.matrixWorld, 0);   // seen from right above
  const above = dir.clone().cross(right.normalize());
  const target = sphere.center.clone().addScaledVector(right, -free.x * side * dist).addScaledVector(above, -free.y * up * dist);
  orbit.beside = free.x || free.y ? { x: free.x, y: free.y } : null;
  const to = target.clone().add(dir.multiplyScalar(dist));
  if (!animate || reducedMotion()) {
    controls.target.copy(target);
    camera.position.copy(to);
    controls.update();
    invalidate(2);
    return;
  }
  startFlight(to, target);
}

/** Puts the camera at `toPos` looking at `toTgt`; animate: flies there. */
function flyTo(toPos, toTgt, animate = true) {
  fitted = orbit.beside = null;
  if (!animate || reducedMotion()) {
    flight = null;
    camera.position.copy(toPos);
    controls.target.copy(toTgt);
    controls.update();
  } else {
    startFlight(toPos, toTgt);
  }
}

/** The camera flies from where it is to `toPos`, looking at `toTgt`: half a second, however many frames the PC draws in it. */
function startFlight(toPos, toTgt) {
  flight = { start: performance.now(), duration: 500, fromPos: camera.position.clone(), fromTgt: controls.target.clone(), toPos, toTgt };
}

/** Moves the camera a step of its flight; true while it flies. */
function stepFlight(now) {
  const f = flight;
  if (!f) return false;
  const t = Math.min(Math.max((now - f.start) / f.duration, 0), 1);   // (a frame's time can be a little before the click that came in it)
  const k = ease(t);
  camera.position.lerpVectors(f.fromPos, f.toPos, k);
  controls.target.lerpVectors(f.fromTgt, f.toTgt, k);
  if (t >= 1) flight = null;
  return true;
}

/** Highlighted (look.js): the Selection and the elements of the take-off row clicked last. */
function highlight() {
  look.setHighlighted([...rowElements, ...selection.all]);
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

// The Surface of each Element, worked out while the browser is idle, before it is asked for (by a
// Zone round a big model, a column of Quantities); after the spatial index, then the lighter versions.
const surfaces = { pending: 0, done: 0 };
/** What an Element's shape has to be gone through for, kept once known: its Surface and, where its Mass needs it, how much of it is of each material (d.mix). */
const measureShape = (e) => { void e.d.surface_m2; massOf(e.d); };
function measureSurfaces(list) {
  surfaces.pending = list.length;
  whenIdle(list, (e, left) => {
    surfaces.pending = left;
    surfaces.done++;
    measureShape(e);
  }, () => buildLods(list));
}

// Lighter versions of the heaviest geometries, for drawing far away or while moving (lod.js);
// made while the browser is idle, after the spatial index and the surfaces.
const lod = { pending: 0, geometries: 0, done: false };
async function buildLods(list = elements) {
  lod.done = false;
  if (window.__rteNoLod || !(await lodReady())) { lod.done = true; return; }
  // what a geometry costs to draw: its triangles times the elements that share it
  const drawn = new Map(), scale = new Map();   // and how much it is enlarged where it is placed (an IFC in millimetres: 0.001)
  for (const e of list) for (const m of e.meshes) {
    if (!m.geometry.index) continue;
    drawn.set(m.geometry, (drawn.get(m.geometry) ?? 0) + m.geometry.index.count / 3);
    scale.set(m.geometry, Math.max(scale.get(m.geometry) ?? 0, m.matrixWorld.getMaxScaleOnAxis()));
  }
  const queue = [...drawn].filter(([g, n]) => n >= LOD_MIN_TRIANGLES && g.index.count >= 3 * 32)
    .sort((a, b) => b[1] - a[1]).map(([g]) => g);
  const lods = new Map();
  lod.pending = queue.length;
  whenIdle(queue, (g, left) => {
    const levels = simplifyGeometry(g, scale.get(g) || 1);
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
const selection = new Selection();   // the elements selected, one or several (selection.js)
const rowElements = new Set();     // elements of the take-off row clicked last, highlighted like a selection

function rayFrom(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  // a drawing's lines and points are hit within a few pixels: wide enough here, checked at each hit
  const far = camera.position.distanceTo(controls.target) + modelRadius;
  raycaster.params.Line.threshold = raycaster.params.Points.threshold = pickThreshold(camera, viewport.clientHeight, far, LINE_PICK_PX);
  return raycaster;
}

const LINE_PICK_PX = 6;   // how near a line or point a click hits it
/** A hit on a line or point: whether it is within LINE_PICK_PX of the click on screen. */
function nearLine(hit) {
  const off = raycaster.ray.distanceToPoint(hit.object.isPoints ? vertexOf(hit) : hit.point);
  return off <= pickThreshold(camera, viewport.clientHeight, hit.distance, LINE_PICK_PX);
}
/** The vertex a point hit is on, in the world. */
function vertexOf(hit) {
  return new THREE.Vector3().fromBufferAttribute(hit.object.geometry.attributes.position, hit.index).applyMatrix4(hit.object.matrixWorld);
}

/**
 * The first hit along the raycaster's ray on what can be seen: the raycaster also hits
 * hidden, ghosted and cut-away geometry, so skip those. min: ignore hits closer than this.
 * other: only another element than this one, and only its faces (what stands in a laser's way).
 * onAreas: the Areas too, which lie just in front of the faces (what measures and draws wants the faces).
 * among: only these Elements.
 */
function firstHit(min = 0, other = null, onAreas = false, among = elements) {
  let best = onAreas ? firstOf(raycaster.intersectObject(areaItems.root, true), min, other) : null, at = -1;
  // the nearest box first: an Element whose box begins behind what was hit is not asked
  for (const { e, t } of underRay(among)) {
    if (best && t > best.distance) break;
    const hit = firstOf(raycaster.intersectObject(e.obj, true), min, other);
    // two at one place: the first in the Files' order
    if (hit && (!best || hit.distance < best.distance || (hit.distance === best.distance && e.i < at))) { best = hit; at = e.i; }
  }
  return best;
}

/** Those of `among` shown, or cut into Parts, whose boxes the ray goes through: [{ e, t: where it goes in }], the nearest first. */
function underRay(among) {
  const { origin: o, direction: d } = raycaster.ray, out = [], wide = raycaster.params.Line.threshold;
  const ix = 1 / d.x, iy = 1 / d.y, iz = 1 / d.z, moved = !frames.raysAsBuilt;
  for (const e of among) {
    const { min, max } = e.box0, m = e.lines ? wide : 1e-3;   // a line is hit from beside it too
    const x = moved ? o.x - e.offset.x : o.x, y = moved ? o.y - e.offset.y : o.y, z = moved ? o.z - e.offset.z : o.z;
    const ax = (min.x - m - x) * ix, bx = (max.x + m - x) * ix, ay = (min.y - m - y) * iy, by = (max.y + m - y) * iy, az = (min.z - m - z) * iz, bz = (max.z + m - z) * iz;
    const from = Math.max(0, ax < bx ? ax : bx, ay < by ? ay : by, az < bz ? az : bz), to = Math.min(ax < bx ? bx : ax, ay < by ? by : ay, az < bz ? bz : az);
    // (not a number: along one of its sides, and on it: asked)
    if (!(from > to) && (e.parts || look.of(e) === 'shown')) out.push({ e, t: from || 0 });
  }
  return out.sort((a, b) => a.t - b.t || a.e.i - b.e.i);
}

/** The first of a ray's hits that counts (firstHit). */
function firstOf(hits, min, other) {
  for (const hit of hits) {
    if (hit.distance < min) continue;
    if (other && !hit.face) continue;
    if (!hit.face && (hit.object.isLine || hit.object.isPoints) && !nearLine(hit)) continue;
    let o = hit.object;
    while (o && !byObject.has(o)) o = o.parent;
    const e = o && byObject.get(o);
    if (other && e === other) continue;
    // cuts apply where the element is drawn: exploded, while rays are cast in the model as built
    const drawnAt = e && frames.raysAsBuilt ? frames.drawn(e, hit.point) : hit.point;
    if (e && look.of(e) === 'shown' && cuts.isKept(drawnAt)) {
      // the face normal in world space, towards the viewer
      const normal = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
      if (normal.dot(raycaster.ray.direction) > 0) normal.negate();
      return { e, obj: o, mesh: hit.object, face: hit.face, index: hit.index, point: hit.point.clone(), normal, distance: hit.distance };
    }
  }
  return null;
}

function elementAt(ev) {
  rayFrom(ev);
  const hit = firstHit(0, null, true);
  return hit && { obj: hit.obj, point: hit.point, normal: hit.normal };
}

/** Which points of a drawing's line only draw a curve in it (a spline), being no ends or corners: draws(id) (dwg/convert.js lineGeometry). */
const drawsCurve = (geometry) => { const from = geometry.userData.curve ?? Infinity; return (id) => id >= from; };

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
  } else if (hit.mesh.isPoints) {
    point = vertexOf(hit);   // a drawing's point: on it
    snapped = true;
  } else if (hit.mesh.isLine) {
    // a drawing's line: to the nearer end of the segment, within 12 pixels; on an arc or a spline to its ends
    const g = hit.mesh.geometry, pos = g.attributes.position;
    const id = (i) => (g.index ? g.index.getX(i) : i), at = (i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(hit.mesh.matrixWorld);
    const ends = hit.mesh.isLineSegments ? cornersBy(id, (i) => at(i).toArray(), (g.index ?? pos).count / 2, hit.index / 2, drawsCurve(g)).map((p) => new THREE.Vector3(...p))
      : [hit.index, hit.index + 1].map((i) => at(id(i)));
    const W = viewport.clientWidth, H = viewport.clientHeight;
    const screen = ends.map((c) => {
      if (!cuts.isKept(c)) return null;
      const v = c.clone().project(camera);
      return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H];
    });
    const r = renderer.domElement.getBoundingClientRect();
    const k = nearestWithin(screen, [ev.clientX - r.left, ev.clientY - r.top], 12);
    if (k >= 0) { point = ends[k]; snapped = true; }
  }
  return { ...hit, hit: hit.point, point, snapped, anchor: { e: hit.e, local: frames.built(hit.e, point) } };
}

/**
 * A click on an element, or on nothing (obj null), given to the Selection (selection.js): how is
 * 'only' (a plain click), 'toggle' (Ctrl) or 'remove' (Shift). point, normal: where it was
 * clicked, for the Hide / Isolate / Cut bar.
 */
function select(obj, point = null, normal = null, how = 'only') {
  const e = obj ? byObject.get(obj) : null;
  const at = e && point ? { point: frames.built(e, point), normal: normal ? normal.clone() : null } : null;
  if (selection.click(e, how, at)) {
    selectionChanged();
    targetToPivot();   // a click: the target to its depth (a view put back keeps its own)
  } else if (at && selection.current === e) showPick(e);   // the selected element clicked again: the bar moves there
}

/**
 * The Selection changed: the highlight, the inspect panel, the bar, the list and the tree show it.
 * valuesStay: a Zone, a Density or an Area changed, and what was selected went by it: a Zone's Values stay open.
 */
function selectionChanged({ valuesStay = false } = {}) {
  clearRow();
  highlight();
  const e = selection.current, stays = valuesStay && !!panelZone;
  // drawing, the bar over the face would take the clicks; choosing what a sketch cuts, the details too
  if (!stays) { if (e && !zoneForm?.picking) showPanel(e.obj); else hidePanel(); }
  if (e && !clickModes.is(sketchMode)) showPick(e); else hidePick();
  if (!stays) document.body.classList.toggle('inspecting', !!e && !panel.hidden);
  findPivot();
  markListSelection();
  markTreeSelection();
  if (!$('#zones').hidden) renderZones();   // its "only the selected" follows the Selection
}

/** The box around the Selection where it is drawn now. */
function selectionBox() {
  const box = new THREE.Box3();
  for (const e of selection.all) box.union(drawnBox(e));
  return box;
}

// Turning the view about the Selection: OrbitControls turns the camera about its target; with
// something selected, the same turn is moved to be about the Selection's middle (where it is
// drawn), which then stays where it is on the screen. Only the user's turns (from a drag's start
// until it has slowed to a stop), in every controls.update(), also those of OrbitControls' own
// pointer handlers; a view flown to or put back is left as it is. orbit.pivot: that middle, or
// null; found when the Selection changes and when a drag starts (explode may have moved it).
// orbit.beside: the place in the view (x, y: -1 to 1) of what was fitted beside a phone's panels, so not in the
// middle of it, until the camera is sent elsewhere: zoomed about, and turned about when nothing is selected.
const orbit = {
  pivot: null, beside: null, eye: new THREE.Vector3(), user: false, ended: true, tgt: new THREE.Vector3(), quat: new THREE.Quaternion(),
  turn: new THREE.Quaternion(), a: new THREE.Vector3(), b: new THREE.Vector3(),
};
function findPivot() {
  orbit.pivot = selection.size ? selectionBox().getCenter(new THREE.Vector3()) : clash.at?.clone() ?? null;
  if (orbit.pivot && !Number.isFinite(orbit.pivot.x)) orbit.pivot = null;
}
controls.addEventListener('start', () => { fitted = null; findPivot(); orbit.user = true; orbit.ended = false; });
controls.addEventListener('end', () => { orbit.ended = true; });
{
  const update = controls.update.bind(controls);
  controls.update = (...args) => {
    orbitBefore();
    const changed = update(...args);
    if (changed && orbit.user) orbitAboutPivot();
    else if (!changed && orbit.ended) orbit.user = false;   // stopped: the drag over, the turn slowed to nothing
    return changed;
  };
}

/** After a click: the target moved along the line of sight to the Selection's depth; the view stays as it is, and zooming steps by how far the Selection is. */
function targetToPivot() {
  if (!orbit.pivot || flight) return;
  const dir = camera.getWorldDirection(orbit.a);
  const depth = orbit.b.copy(orbit.pivot).sub(camera.position).dot(dir);
  if (!(depth > camera.near * 2)) return;
  controls.target.copy(camera.position).addScaledVector(dir, depth);
  controls.update();
}

/** Before controls.update(): where the camera was. */
function orbitBefore() {
  orbit.tgt.copy(controls.target);
  orbit.quat.copy(camera.quaternion);
  orbit.eye.copy(camera.position);
}
/** The point at orbit.beside, as deep as the target, before controls.update(). */
function besidePoint() {
  const up = orbit.eye.distanceTo(orbit.tgt) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  return new THREE.Vector3(orbit.beside.x * up * camera.aspect, orbit.beside.y * up, 0).applyQuaternion(orbit.quat).add(orbit.tgt);
}

/** After controls.update(): when it turned the camera by R about its target: moved by (P - target) - R (P - target), it has turned about P instead. */
function orbitAboutPivot() {
  const own = orbit.pivot && (selection.size || clash.at);
  if (flight || !(own || orbit.beside)) return;
  orbit.turn.copy(orbit.quat).invert().premultiply(camera.quaternion);
  if (1 - Math.abs(orbit.turn.w) < 1e-12) {   // no turn: a pan or a zoom
    if (!orbit.beside) return;
    // nearer or farther by k about the target: moved so that it is about the point beside the panels
    const k = camera.position.distanceTo(controls.target) / orbit.eye.distanceTo(orbit.tgt);
    orbit.a.copy(besidePoint()).sub(orbit.tgt).multiplyScalar(1 - k);
    camera.position.add(orbit.a);
    controls.target.add(orbit.a);
    return;
  }
  orbit.a.copy(own ? orbit.pivot : besidePoint()).sub(orbit.tgt);
  orbit.b.copy(orbit.a).applyQuaternion(orbit.turn);
  orbit.a.sub(orbit.b);
  camera.position.add(orbit.a);
  controls.target.add(orbit.a);
}

// Cut handles: grabbed before OrbitControls sees the pointer (capture on the parent). A
// section box's side dragged snaps (boxSnap; Shift: not); an arrow clicked without moving asks
// how far to move its side (openCutMove).
let cutPress = null;   // the arrow pressed: { x, y, moved }
let cutTool = null;    // whose arrow is dragged: the cuts, or the box Zone being edited (boxEdit)
/** The arrows' owners: the box Zone being edited first (its arrows over the Box cut's), then the cuts. */
const cutTools = () => (boxEdit.count ? [boxEdit, cuts] : [cuts]);
viewport.addEventListener('pointerdown', (ev) => {
  if (!model || ev.button !== 0) return;
  let h = null;
  cutTool = cutTools().find((t) => t.count && (h = t.handleAt(rayFrom(ev)))) ?? null;
  if (!h || !cutTool.beginDrag(h, raycaster.ray)) { cutTool = null; return; }
  closeCutMove();
  endAlign();
  cutPress = { x: ev.clientX, y: ev.clientY, moved: false };
  ev.stopPropagation();
  ev.preventDefault();
  viewport.setPointerCapture?.(ev.pointerId);
  viewport.classList.add('dragging');
}, { capture: true });
viewport.addEventListener('pointermove', (ev) => {
  if (cutTool?.drag) {
    if (!cutPress.moved && Math.hypot(ev.clientX - cutPress.x, ev.clientY - cutPress.y) < 3) return;   // a click's jitter
    cutPress.moved = true;
    const d = cutTool.drag;
    boxSnapped = null;
    cutTool.dragTo(rayFrom(ev).ray, d.handle.turn || ev.shiftKey ? null : (v, dd) => boxSnap(v, dd, ev));
    if (!boxSnapped) measure?.preview(null);
    boxDrag = d.handle.turn ? null : { v0: d.v0, v: d.handle.get(), side: d.handle.side };
    cutTipAt(ev);
    return;
  }
  if (!ev.buttons) hoverAt = ev;   // handled once per frame; not while orbiting
});
const endDrag = (ev, open = true) => {
  if (!cutTool?.drag) return;
  const tool = cutTool, h = tool.drag.handle, click = !cutPress?.moved;
  tool.endDrag();
  cutTool = null;
  cutPress = null;
  boxSnapped = boxDrag = null;
  showSnapEdge(null);
  cutTipAt(null);
  measure?.preview(null);
  viewport.releasePointerCapture?.(ev.pointerId);
  viewport.classList.remove('dragging');
  if (tool === boxEdit) boxRecord();
  if (open && click && !h.turn) openCutMove(h, ev, tool);
};
viewport.addEventListener('pointerup', (ev) => endDrag(ev));
viewport.addEventListener('pointercancel', (ev) => endDrag(ev, false));

// ---------- the section box's arrows: snapping while dragged, a distance typed after a click ----------
const BOX_SNAP_PX = 10;   // a zone's side this near on the screen takes the side dragged
const EDGE_PX = 12;       // an edge this near the pointer takes it (as a corner does)
const EDGE_SQUARE = 2e-3; // an edge this near square to the arrow (its cosine) runs across it
let boxSnapped = null;    // what the side dragged went to: { v, what, anchor?, corner? }
let boxDrag = null;       // the side dragged: { v0, v, side }, for the label by the pointer
let cutTip = null;        // that label
let cutMove = null;       // the field for how far an arrow's side moves: { el, handle }

/**
 * A section box's side dragged to v (its coordinate along the arrow; d: cuts.js's drag) goes to
 * the corner under the pointer, the level of a face under it square to the arrow, an edge of that
 * face square to the arrow within EDGE_PX of the pointer (a deck's end seen from above, a wall's
 * upright edge), or a zone's side square to the arrow (not the box Zone being edited's own): the
 * one where the side would be nearest where it is dragged, within BOX_SNAP_PX on the screen (so
 * dragging over the model does not stick to every face below); then { v, snug: true }: it clips
 * 1 mm past there, so a face on it stays drawn (cuts.js SNUG). Else it stays at v.
 */
function boxSnap(v, d, ev) {
  const dir = d.dir, at = (x) => d.origin.clone().addScaledVector(dir, x - d.v0);
  const W = viewport.clientWidth, H = viewport.clientHeight;
  const scr = (p) => { const q = p.project(camera); return [((q.x + 1) / 2) * W, ((1 - q.y) / 2) * H]; };
  const here = scr(at(v));
  const off = (x) => { const q = scr(at(x)); return Math.hypot(q[0] - here[0], q[1] - here[1]); };
  let best = null, near = BOX_SNAP_PX;
  const s = surfaceAt(ev);
  if (s && (s.snapped || Math.abs(s.normal.dot(dir)) > 1 - 1e-6)) {
    const x = s.point.dot(dir), px = off(x);
    if (px <= near) { near = px; best = { v: x, what: s.snapped ? 'a corner' : 'a face', anchor: s.anchor, corner: s.snapped }; }
  }
  if (s?.e && !s.snapped) {
    const r = renderer.domElement.getBoundingClientRect(), q = [ev.clientX - r.left, ev.clientY - r.top];
    for (const [a, b] of faceEdgesAt(s)) {
      const ab = b.clone().sub(a), len = ab.length();
      if (!(len > 1e-9) || Math.abs(ab.dot(dir)) > EDGE_SQUARE * len) continue;
      const pa = scr(a.clone()), pb = scr(b.clone()), dx = pb[0] - pa[0], dy = pb[1] - pa[1], l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((q[0] - pa[0]) * dx + (q[1] - pa[1]) * dy) / l2)) : 0;
      if (Math.hypot(q[0] - pa[0] - t * dx, q[1] - pa[1] - t * dy) > EDGE_PX) continue;
      const x = (a.dot(dir) + b.dot(dir)) / 2, px = off(x);
      if (px < near) {
        const point = a.clone().lerp(b, t);
        near = px;
        best = { v: x, what: 'an edge', anchor: { e: s.e, local: frames.built(s.e, point) }, edge: [a, b] };
      }
    }
  }
  const dv = dir.toArray();
  for (const z of zones.list) {
    if (zoneForm?.kind === 'box' && z.id === zoneForm.id) continue;   // the box being edited: its own sides move
    for (const x of sideValues(zoneCells(z), dv)) {
      const px = off(x);
      if (px < near) { near = px; best = { v: x, what: `${z.name}'s side` }; }
    }
  }
  boxSnapped = best;
  measure?.preview(best?.anchor ?? null, best?.corner);
  showSnapEdge(best?.edge ?? null);
  return best ? { v: best.v, snug: true } : v;
}

/**
 * The edges of the flat face under the pointer (surfaceAt's s), as drawn: [[a, b], ...]. The
 * Element's triangles in that plane joined to the one hit (as + Sketch takes a face; a Part: its
 * Element's), found once for each face.
 */
let faceEdgesKey = null, faceEdgesList = [];
function faceEdgesAt(s) {
  const key = faceKey(s);
  if (key === faceEdgesKey) return faceEdgesList;
  const { s: solid, c } = asBuiltSolid(s.e.part ? s.e.of : s.e);
  const face = faceOf(solid, frames.built(s.e, s.hit).sub(c).toArray(), s.normal.toArray());
  faceEdgesKey = key;
  faceEdgesList = (face?.edges ?? []).map((e) => [[e[0], e[1]], [e[2], e[3]]]
    .map((q) => frames.drawn(s.e, new THREE.Vector3(...to3(face.plane, q)).add(c))));
  return faceEdgesList;
}

/** The edge a side dragged snapped to, drawn orange over the model; null: none. */
let snapEdge = null;
/**
 * Which face a surface under the pointer is on, in a word: its Element and its plane, and the shape
 * it is of (a newer Version brings another under the same key) and where that is drawn (its File
 * moved, or Explode, along the face leaves the plane as it was).
 */
const faceKey = (s) => {
  const { uuid, matrixWorld } = (s.e.part ? s.e.of : s.e).obj;
  return `${s.e.key}|${uuid}|${matrixWorld.elements}|${s.normal.toArray().map((x) => x.toFixed(6))}|${s.normal.dot(s.hit).toFixed(6)}`;
};
/** Orange lines over everything, for what a side goes to: points two by two. */
function overLines(points) {
  const l = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xeb6834, depthTest: false, transparent: true }));
  l.geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  l.renderOrder = 11;
  overlay.add(l);
  return l;
}
function showSnapEdge(edge) {
  if (!edge) {
    if (snapEdge) { overlay.remove(snapEdge); snapEdge.geometry.dispose(); snapEdge = null; invalidate(); }
    return;
  }
  if (snapEdge) { overlay.remove(snapEdge); snapEdge.geometry.dispose(); }
  snapEdge = overLines([...edge[0].toArray(), ...edge[1].toArray()]);
  snapEdge.name = 'snapped edge';
  invalidate();
}

/** The label by the pointer while a side is dragged: how far it has moved out (− in), and what it went to. ev null: none. */
function cutTipAt(ev) {
  if (!cutTip) {
    cutTip = document.createElement('div');
    cutTip.className = 'mlabel live';
    cutTip.id = 'cut-tip';
    $('#marks').appendChild(cutTip);
  }
  const b = ev && boxDrag;
  cutTip.hidden = !b;
  if (!b) return;
  const by = (b.v - b.v0) * (b.side === 'max' ? 1 : -1);
  cutTip.textContent = `${by >= 0 ? '+' : '−'}${U.len(Math.abs(by))}${boxSnapped ? ` · to ${boxSnapped.what}` : ''}`;
  cutTip.style.transform = `translate(${Math.round(marksX(ev) + 16)}px, ${Math.round(marksY(ev) + 18)}px)`;
}

/** An arrow clicked (of tool: the cuts, or the box Zone being edited): a field by it for how far to move its side out (less than 0: in); Enter moves it, Esc or a click elsewhere closes it. */
function openCutMove(handle, ev, tool = cuts) {
  closeCutMove();
  const el = document.createElement('label');
  el.id = 'cut-move';
  const box = handle.item?.kind === 'box' && !handle.turn;
  el.innerHTML = `Move this side out by <input class="field narrow" inputmode="decimal" autocomplete="off" placeholder="${U.lenInput(0.5)}"` +
    ` aria-label="How far to move this side of the section box out (less than 0: in), in ${U.lengthWord()}"> ${U.unitOf('length')}` +
    (box ? ` <button type="button" class="ghost" data-a="align" title="${handle.axis === 'y'
      ? 'Click a level face: this side goes to its height'
      : 'Click a vertical face: the box turns about its centre so this side runs along it, and the side goes onto it'}">Align to a face</button>` +
      ` <button type="button" class="ghost" data-a="fit" title="Click an element: this side goes to where it ends along this arrow">Fit to an element</button>` : '') +
    '<span class="own-note error" role="status"></span>';
  document.body.appendChild(el);
  const px = Math.max(8, Math.min(ev.clientX + 12, innerWidth - el.offsetWidth - 8));
  const py = Math.max(8, Math.min(ev.clientY + 12, innerHeight - el.offsetHeight - 8));
  el.style.transform = `translate(${Math.round(px)}px, ${Math.round(py)}px)`;
  const field = el.querySelector('input');
  cutMove = { el, handle };
  field.addEventListener('keydown', (e) => {   // (the viewer's own keys leave a field alone)
    if (e.key === 'Escape') closeCutMove();
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const by = U.readLength(field.value);
    markUnread(field, by == null);
    if (by == null) { el.querySelector('.own-note').textContent = U.refused('length', field.value, `Type how far in ${U.lengthWord()}, as ${U.lenInput(2.5)}.`); field.select(); return; }
    tool.moveSide(handle, by);
    closeCutMove();
  });
  field.addEventListener('input', () => { markUnread(field, false); el.querySelector('.own-note').textContent = ''; });
  field.addEventListener('blur', () => setTimeout(() => { if (cutMove?.el === el) closeCutMove(); }, 0));
  for (const b of el.querySelectorAll('[data-a="align"], [data-a="fit"]')) {
    b.addEventListener('pointerdown', (e) => e.preventDefault());   // the field keeps the focus: the prompt stays for the click
    b.addEventListener('click', (e) => { e.preventDefault(); startAlign(tool, handle, e, b.dataset.a === 'fit' ? 'fit' : 'face'); });
  }
  field.focus();
}

// ---------- Align to a face: an arrow's side onto a face clicked (from the arrow's prompt) ----------
// And Fit to an element: the side to where the element clicked ends along the arrow.
// Not a Click mode: like dragging an arrow it works in every one (Edit box's too); the next click
// on the model is its, Esc leaves it.
const ALIGN_TOL = Math.sin(THREE.MathUtils.degToRad(1));   // a face this near vertical (or level) is
let cutAlign = null;   // waiting for the face: { tool, handle, outline, key, tip, kind: 'face' | 'fit', end }

/** Align to a face (kind 'face') or Fit to an element ('fit') started: the next click on the model does it; a note by the pointer says what it takes. */
function startAlign(tool, handle, ev, kind = 'face') {
  closeCutMove();
  endAlign();
  const tip = document.createElement('div');
  tip.className = 'mlabel live';
  tip.id = 'align-tip';
  $('#marks').appendChild(tip);
  cutAlign = { tool, handle, outline: null, key: null, tip, kind, end: null };
  alignTip(ev, null);
}
function endAlign() {
  if (!cutAlign) return;
  dropAlignOutline();
  if (cutAlign.kind === 'fit') measure?.preview(null);
  cutAlign.tip.remove();
  cutAlign = null;
  invalidate();
}
/** While Align waits: the outline of the face under the pointer taken away. The pointer's next move over the model draws it again, where the face is then. */
function dropAlignOutline() {
  if (!cutAlign) return;
  if (cutAlign.outline) { overlay.remove(cutAlign.outline); cutAlign.outline.geometry.dispose(); invalidate(); }
  cutAlign.outline = cutAlign.key = null;
}

/** The corner of an Element (or Part), as drawn, of which most(point) is the most: { point, most }; null without a shape. */
function cornerOf(e, most) {
  const p = new THREE.Vector3();
  let best = -Infinity, point = null;
  for (const m of pieces(e)) {
    const pos = m.geometry?.getAttribute('position');
    if (!pos) continue;
    m.updateWorldMatrix(true, false);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const x = most(p);
      if (x > best) { best = x; point = p.clone(); }
    }
  }
  return point && { point, most: best };
}
/**
 * Where an Element (or Part) ends along an arrow, as drawn: { v, point }, the furthest of its
 * points out along it (a max side) or back (a min side), and that point.
 */
function elementEnd(e, handle) {
  const dir = handle.dir(), sign = handle.side === 'max' ? 1 : -1, end = cornerOf(e, (p) => sign * p.dot(dir));
  return end && { v: sign * end.most, point: end.point };
}

/** Fit to an element: what the Element under the pointer does for the side waiting: { ok, why, v, point }. */
function fitFits(s) {
  const { handle, tool } = cutAlign;
  if (!s?.e) return { ok: false, why: 'Click an element' };
  const key = `${s.e.key}`;
  if (cutAlign.end?.key !== key) cutAlign.end = { key, at: elementEnd(s.e, handle) };
  const end = cutAlign.end.at;
  if (!end) return { ok: false, why: 'Click an element' };
  const b = tool.box.box, k = handle.axis, max = handle.side === 'max';
  if (max ? end.v <= b.min[k] : end.v >= b.max[k]) return { ok: false, why: 'It ends past the other side' };
  const by = (end.v - (max ? b.max[k] : b.min[k])) * (max ? 1 : -1);
  return { ok: true, why: `This side to where it ends: ${by >= 0 ? '+' : '−'}${U.len(Math.abs(by))}`, v: end.v, point: end.point, e: s.e };
}

/** What a face under the pointer does for the side waiting: { ok, why } (why: the note when it cannot). */
function alignFits(s) {
  if (cutAlign.kind === 'fit') return fitFits(s);
  const { handle, tool } = cutAlign;
  if (!s?.normal) return { ok: false, why: handle.axis === 'y' ? 'Click a level face' : 'Click a vertical face' };
  const n = s.normal.clone().normalize();
  if (handle.axis === 'y') {
    if (Math.abs(n.y) < Math.cos(Math.asin(ALIGN_TOL))) return { ok: false, why: 'Not level: click a level face' };
    const b = tool.box.box, y = s.hit.y;
    if (handle.side === 'max' ? y <= b.min.y : y >= b.max.y) return { ok: false, why: `${handle.side === 'max' ? 'Under the bottom' : 'Over the top'}: use the ${handle.side === 'max' ? 'bottom' : 'top'} arrow` };
    return { ok: true, why: 'This side to its height' };
  }
  if (Math.abs(n.y) > ALIGN_TOL) return { ok: false, why: 'Not vertical: the box turns only about the vertical' };
  return { ok: true, why: 'This side onto it' };
}

/** The note by the pointer; fits: alignFits's answer, or null (nothing under it yet). */
function alignTip(ev, fits) {
  const t = cutAlign.tip;
  t.textContent = `${(fits ?? (cutAlign.kind === 'fit' ? { why: 'Click an element: this side goes to where it ends' } : alignFits(null))).why} · Esc: leave`;
  if (ev) t.style.transform = `translate(${Math.round(marksX(ev) + 16)}px, ${Math.round(marksY(ev) + 18)}px)`;
}

/** The pointer over the model while Align waits: the face under it outlined (orange when it fits), the note. */
function alignHover(ev) {
  if (!cutAlign.tool.box) { endAlign(); return; }
  const s = surfaceAt(ev), fits = alignFits(s);
  alignTip(ev, fits);
  if (cutAlign.kind === 'fit') {
    // the point where it ends marked
    measure?.preview(fits.ok ? { e: fits.e, local: frames.built(fits.e, fits.point) } : null, true);
    invalidate();
    return;
  }
  const key = s?.e && fits.ok ? faceKey(s) : null;
  if (key === cutAlign.key) return;
  dropAlignOutline();
  cutAlign.key = key;
  if (key) {
    // the face: the element's triangles in that plane, joined to the one under the pointer (as + Sketch takes it)
    const edges = faceEdgesAt(s);
    if (edges.length) {
      cutAlign.outline = overLines(edges.flatMap(([a, b]) => [...a.toArray(), ...b.toArray()]));
    }
  }
  invalidate();
}

/** A click while Align waits: on a face that fits, the side goes onto it (and stays 1 mm past it); else the note says why. */
function alignClick(ev) {
  const s = surfaceAt(ev), fits = alignFits(s);
  if (!fits.ok) { alignTip(ev, fits); return; }
  const { tool, handle, kind } = cutAlign;
  endAlign();
  if (kind === 'fit') handle.set(fits.v, true);   // 1 mm past, as a side snapped
  else alignSide(tool, handle, s.normal, s.hit);
}

/**
 * The side of tool's box that handle moves, onto the face through `at` with `normal` (as drawn):
 * a top or bottom to its height; a side around, the box turned about its centre so that side runs
 * along the face, the turn that leaves the side facing it (the smaller one when the face is
 * across the centre), then the side onto it. It clips 1 mm past the face (cuts.js SNUG).
 */
function alignSide(tool, handle, normal, at) {
  if (handle.axis === 'y') { handle.set(at.y, true); return; }
  const b = tool.box, plan = (v) => Math.atan2(-v.z, v.x);   // an angle in plan, anticlockwise seen from above
  const out = handle.dir().clone().multiplyScalar(handle.side === 'max' ? 1 : -1);
  const centre = b.box.getCenter(new THREE.Vector3()).applyQuaternion(b.group.quaternion);
  let turn = normaliseAngle(plan(normal) - plan(out));
  if (turn > Math.PI / 2) turn -= Math.PI;
  else if (turn <= -Math.PI / 2) turn += Math.PI;
  // of the two turns that put the side along the face, the one where it faces the face
  const faces = (t) => out.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), t).dot(at.clone().sub(centre).setY(0));
  if (faces(turn) < -1e-9) turn = normaliseAngle(turn + Math.PI);
  tool.setBoxAngle(b.angle + turn);
  handle.set(at.dot(handle.dir()), true);
}
function closeCutMove() {
  cutMove?.el.remove();
  cutMove = null;
}
viewport.addEventListener('pointerleave', () => { hoverAt = null; clickModes.leave(); });

/**
 * Pointer moves: the cut-arrow cursor, then the Click mode's (the preview line of Measure and
 * Pick points). Until the spatial index is built a raycast on a big model can take tens of
 * milliseconds: at most one every 50 ms then. After one that took long the page has twice as
 * long for everything else before the next.
 */
let hoverAt = null, lastHover = 0, hoverTook = 0;
function hover() {
  if (!hoverAt || !model || cuts.drag) return;
  const now = performance.now();
  if (now - lastHover < Math.max(bvh.pending ? 50 : 0, hoverTook > 8 ? 2 * hoverTook : 0)) return;   // still searching every triangle, or slow: not every frame
  const ev = hoverAt;
  hoverAt = null;
  hoverNow(ev);
  lastHover = performance.now();
  hoverTook = Math.min(lastHover - now, 250);
}
function hoverNow(ev) {
  const onHandle = cutTools().some((t) => t.count > 0 && !!t.handleAt(rayFrom(ev)));
  viewport.classList.toggle('on-handle', onHandle);
  if (cutAlign) { alignHover(ev); return; }
  clickModes.hover(ev, onHandle);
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
    if (cutAlign) alignClick(ev);
    else clickModes.click(ev);
  }
  down = null;
});

// What a click on the model does (clickmode.js, words in CONTEXT.md): Select, the default, or
// Measure (its card open) or Pick points (placing a file), one at a time.
const selectMode = {
  name: 'select',
  click(ev) {
    const hit = elementAt(ev);
    // a finger tap is followed by a click at the same spot: it must not land on the panel or
    // buttons this tap is about to show there (on phones it hid or isolated the element)
    if (ev.pointerType !== 'mouse') swallowClicksUntil = performance.now() + 500;
    select(hit?.obj ?? null, hit?.point, hit?.normal, clickHow(ev));
  },
  escape() { clearRow(); select(null); },
};
const clickModes = new ClickModes(selectMode);
renderer.domElement.addEventListener('dblclick', (ev) => { if (!clickModes.dblclick(ev) && model) fit(model); });
$('#fit').addEventListener('click', () => model && fit(model));

// Revit's shortcuts for temporary hide / isolate: HH, HI, HC, IC, HR
let chord = null;
/** A field that takes what is typed: then the keys are its own. A tick, a slider or a button takes none of the viewer's. */
const typedIn = (el) => !!el.closest?.('textarea, select, input') && !el.matches('[type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="submit"]');
/** The card that lies over the rest, and how it closes: the Import preview, else Settings; null when neither is open. */
function cardOnTop() {
  if (!importCard.hidden) return { el: importCard, close: closeImport };
  return $('#settings').hidden ? null : { el: $('#settings'), close: () => showSettings(false) };
}
/** Ctrl+Z with such a card open: an import just made, whose note is in the card, is taken back; nothing else. */
function undoInCard() {
  if (!importCard.hidden && importing?.step && undoHistory.at(-1) === importing.step) undoLast();
}
/** Esc with the colour picker or a ▼ menu open closes that; false when neither is. */
function closePopup() {
  if (!cpick.hidden) closeColourPicker(true);
  else if (!pickMenu.hidden) closePickMenu(true);
  else return false;
  return true;
}
/**
 * Esc in a field without a use of its own for it. In one of the card on top, of a Zone's Values or of + Add,
 * what is typed is taken back and the field left. The card closes, unless that was all there was to do; a field
 * behind it keeps its text.
 */
function escapeField(ev, card) {
  const field = ev.target;
  if (!card && !(panelZone ? panel : panel.querySelector('.own-add'))?.contains(field)) return;
  ev.preventDefault();   // a search field would empty itself
  if (!card || card.el.contains(field)) {
    const was = field.dataset.orig ?? field.defaultValue, typed = was != null && field.value !== was;   // (null: a list to choose from)
    if (typed) field.value = was;
    field.blur();
    if (typed) return;
  }
  card?.close();
}
window.addEventListener('keydown', (ev) => {
  const card = cardOnTop();
  if (typedIn(ev.target)) {
    // (one that takes Esc itself has let go of the keyboard by now)
    if (ev.key === 'Escape' && document.activeElement === ev.target) escapeField(ev, card);
    return;
  }
  const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
  if (card) {
    chord = null;
    if (k === 'Escape') {
      if (card.el === importCard || !closePopup()) card.close();   // those open over Settings
      return;
    }
    // nothing behind the card is hidden, deleted or undone, in a sketch neither
    if ((ev.ctrlKey || ev.metaKey) && (k === 'z' || k === 'y')) {
      ev.preventDefault();   // (nor by the browser: what was typed in some field before)
      if (k === 'z' && !ev.shiftKey && !ev.altKey) undoInCard();
      return;
    }
    if (['h', 'i', 'Delete', 'Backspace'].includes(k)) return;
  }
  if (k === 'Escape' && cutAlign) { ev.preventDefault(); endAlign(); return; }   // Align to a face left, nothing else
  // keys the click mode that is on takes (a sketch: Enter, Backspace)
  if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && clickModes.key(ev)) { ev.preventDefault(); return; }
  if (ev.ctrlKey || ev.metaKey || ev.altKey) {
    // while sketching or editing a box, Ctrl+Z and Ctrl+Y (or Ctrl+Shift+Z) step through that
    const by = k === 'y' || ev.shiftKey ? 1 : -1;
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && (k === 'z' || k === 'y') && (sketchStep(by) || boxStep(by))) { ev.preventDefault(); return; }
    // (Ctrl+Shift+Z: nothing outside of those, not one more step back)
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && k === 'z' && model) { ev.preventDefault(); if (!ev.shiftKey) undoLast(); }
    return;
  }
  if (chord && performance.now() - chord.t < 1500) {
    const pair = chord.key + k;
    chord = null;
    const act = { hh: ['hide', 'element'], hi: ['isolate', 'element'], hc: ['hide', 'category'], ic: ['isolate', 'category'] }[pair];
    if (act && selection.size) { runScope(act[0], act[1], selection.all); return; }
    if (pair === 'hr') { showAll(); return; }
  }
  chord = null;
  // drawing a sketch or editing a box, Hide, Isolate and Delete are away, as the bar with them is
  const drawing = clickModes.is(sketchMode) || clickModes.is(boxEditMode);
  if ((k === 'h' || k === 'i') && model && !drawing) { chord = { key: k, t: performance.now() }; return; }
  if (k === 'Escape' && !closePopup()) {
    // a Zone's Values, unless a click mode is on (its own first) or Properties are folded away
    if (panelZone && clickModes.is(selectMode) && panel.getClientRects().length) closeZonePanel();
    else if (!(clickModes.is(selectMode) && !selection.size && clash.leave())) clickModes.escape();
  }
  if (k === 'f' && model) fit(selection.size ? selectionBox() : model);
  if (k === 'Delete' && !drawing && areaCard.selected().length) { ev.preventDefault(); areaCard.remove(areaCard.selected()); }
});

// ---------- inspect panel ----------
const panel = $('#panel');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Properties folded away (wide screens): the view takes its room; a tab on the right edge brings it back; kept in this browser
const PROPS_KEY = 'rte-props';
const PROPS_FOLD = '<button class="icon p-fold" type="button" data-a="props-off" title="Fold Properties away: more room for the view" aria-label="Fold Properties away">»</button>';
function setPropsOff(off, save = true) {
  document.body.classList.toggle('props-off', off);
  if (save) try { localStorage.setItem(PROPS_KEY, off ? 'off' : 'on'); } catch { /* storage blocked */ }
}
try { setPropsOff(localStorage.getItem(PROPS_KEY) === 'off', false); } catch { /* storage blocked */ }
document.addEventListener('click', (ev) => {
  if (ev.target.closest('[data-a="props-off"]')) setPropsOff(true);
  else if (ev.target.closest('#props-tab')) setPropsOff(false);
  else return;
  placePick();
});

// Hide, Isolate and Cut in Properties, on every screen
const SHEET_ACTIONS = '<div class="pactions">' + ['hide', 'isolate', 'cut'].map((a) => {
  const label = { hide: 'Hide', isolate: 'Isolate', cut: 'Cut' }[a];
  return `<div class="split"><button class="pk-main" type="button" data-act="${a}">${ICONS[a]}${label}</button>` +
    `<button class="pk-more" type="button" data-act="${a}" aria-haspopup="menu" aria-expanded="false" aria-label="More ways to ${a}">▼</button></div>`;
}).join('') + '</div>';
const ACTS = '<span class="acts">' +
  `<button type="button" data-a="copy" title="Copy value" aria-label="Copy value">${ICONS.copy}</button>` +
  `<button type="button" data-a="colour" title="Colour by this parameter" aria-label="Colour by this parameter">${ICONS.colour}</button>` +
  `<button type="button" data-a="filter" title="Filter on value" aria-label="Filter on value">${ICONS.filter}</button>` +
  `<button type="button" data-a="qto" title="Add to Quantities" aria-label="Add to Quantities">${ICONS.table}</button></span>`;

/** A property row. field: the name Filter and Colour use; raw: the value a filter rule compares. */
const propRow = (label, field, shown, raw = shown) =>
  `<tr data-f="${esc(field)}" data-v="${esc(raw)}"><th>${esc(label)}</th><td><span class="val">${esc(shown)}</span>${ACTS}</td></tr>`;

/** The materials a Revit element is drawn in, with their volumes when its export gives them; then those inside, not drawn. */
function swatches(obj) {
  const volumes = obj.userData.materialVolumes ?? {}, much = (name) => (volumes[name] > 0 ? ` · ${U.volume(volumes[name])}` : '');
  const seen = new Map();
  obj.traverse((m) => {
    if (!m.isMesh) return;
    const mat = m.material;
    if (!seen.has(mat.name)) seen.set(mat.name, mat.userData?.rgb ?? [160, 160, 160]);
  });
  return [...seen].map(([name, rgb]) =>
    `<li data-f="Material" data-v="${esc(name)}"><span class="sw" style="background:rgb(${rgb.join(',')})"></span>` +
    `<span class="val">${esc(name)}${much(name)}</span>${ACTS}</li>`).join('') +
    Object.keys(volumes).filter((name) => !seen.has(name)).map((name) =>
      `<li><span class="sw"></span><span class="val">${esc(name)}${much(name)} (inside)</span></li>`).join('');
}

/** A Part's numbers shared from its Element (zones.js partData), its type's too, are marked so. */
const sharedWord = (d) => (d.volumeSource === 'shared by area' ? 'shared by area' : 'shared'), sharedMark = (d) => ` (${sharedWord(d)})`;
/** How the details write a parameter's value: those of names, a Part's d.shared or d.sharedOfType, marked. */
const marking = (d, names) => (k, v) => (names?.includes(k) ? `${v}${sharedMark(d)}` : v);

function table(obj, text) {
  return Object.keys(obj ?? {}).sort((a, b) => a.localeCompare(b)).map((k) => propRow(k, k, text(k, obj[k]), obj[k])).join('');
}

/** IFC parameters ("Pset_WallCommon.IsExternal") in one fold per property set. */
function setFolds(params, label, text) {
  const groups = new Map();
  for (const k of Object.keys(params ?? {})) {
    const dot = k.indexOf('.');
    const g = dot > 0 ? k.slice(0, dot) : 'Other';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(k);
  }
  return [...groups].sort(([a], [b]) => (b === 'IFC') - (a === 'IFC') || a.localeCompare(b)).map(([g, keys]) =>
    `<details><summary>${esc(label)}${esc(g)} <span>${keys.length}</span></summary><table>${keys.sort((a, b) => a.localeCompare(b))
      .map((k) => propRow(k.slice(g.length + 1) || k, k, text(k, params[k]), params[k])).join('')}</table></details>`).join('');
}

/** Whether a Drawing's Element has property sets (Civil 3D's, or the user's): shown set by set, as an IFC element's. */
const hasPropertySets = (e) => isDwg(e?.model.info) && Object.keys(e.d.params ?? {}).some((k) => !/^(Drawing|Attributes)\./.test(k));

/** What the inspect panel calls an element: an IFC one by its name, a Revit one by its type. */
const elementName = (e) => (e.area ? `${e.d.type} · ${U.area(e.m.net)}` : nameOf(e.d, e.model.source) || 'Element') +
  (e.part || e.split ? ` · ${e.d.zone || NO_ZONE}` : '');

/** Several selected: their names (one: its properties below; ×: out of the Selection), their total volume, Copy IDs. */
function selectionList() {
  const list = selection.all;
  const measured = list.filter((e) => e.d.volume_m3 && !(e.part && selection.has(e.of)));   // a Part beside its Element (Show Both) is in it already
  const total = measured.reduce((t, e) => t + e.d.volume_m3, 0);
  const faces = list.filter((e) => e.area);
  const vol = (measured.length
    ? ` · ${U.volume(total)}${list.some((e) => !e.d.volume_m3) ? ` (${list.filter((e) => e.d.volume_m3).length} of them have a volume)` : ''}`
    : '') + (faces.length ? ` · ${U.area(faces.reduce((t, e) => t + e.m.net, 0))} net area` : '');
  return '<section class="msel" aria-label="Selected elements">' +
    `<div class="msel-head"><strong>${list.length} ${faces.length === list.length ? 'areas' : faces.length ? 'elements and areas' : 'elements'} selected</strong><span class="vol">${vol}</span>` +
    `<button id="copy-ids" class="ghost" type="button" title="Their IDs, for Revit's Select by ID${faces.length ? ' (an area: its element)' : ''}">${ICONS.copy}<span>Copy IDs</span></button></div>` +
    (faces.length ? areaCard.typeRow(faces) : '') +
    `<ul class="msel-list">${list.map((e) => {
      const name = esc(elementName(e));
      return `<li data-id="${esc(e.d.id)}" data-k="${esc(e.key)}"${e === selection.current ? ' aria-current="true"' : ''}>` +
        `<button type="button" class="msel-pick" title="Show its properties"><span class="cat">${esc(e.d.category)}</span><span class="nm">${name}</span><code>${esc(e.d.id)}</code></button>` +
        `<button type="button" class="icon msel-drop" title="Take it out of the selection" aria-label="Take ${name} out of the selection">×</button></li>`;
    }).join('')}</ul></section>`;
}

const VOLUME_SOURCES = { computed: ' (computed)', shared: ' (shared)', 'shared by area': ' (shared by area)' };
const surfaceText = (d) => (d.surface_m2 ? `${U.area(d.surface_m2)} (computed)` : null);
/** An element's mass and where it is from: "1250 kg (2500 kg/m³)", a Part's "(shared, 2500 kg/m³)"; one the file gives, or an own one: its number only, a share of it "(shared)". */
const massText = (m, shared) => { const from = [shared, m?.density != null && U.density(m.density)].filter(Boolean).join(', '); return m && `${U.weight(m.kg)}${from && ` (${from})`}`; };
/** Whether what x weighs (massOf) is its share of what something else does: 'shared' or 'shared by area' as its volume is, or its Zone's own number; '' for its own. */
function massShared(x, m) {
  const { d } = x, mark = sharedWord(d);
  if (m?.given == null) return m && d.share != null ? mark : '';
  if (!(m.given in (d.own ?? {}))) return d.shared?.includes(m.given) || d.sharedOfType?.includes(m.given) ? mark : '';
  const taken = d.ownNumbers?.[m.given] != null && takes(x, ownParams.def(m.given));
  return !taken || taken.share == null ? '' : taken.from ? 'shared' : mark;
}
const volumeText = (d) => (d.volume_m3 ? `${U.volume(d.volume_m3)}${VOLUME_SOURCES[d.volumeSource] ?? ''}` : null);

/** The Volume in the details; of a drawing's solid that has none: why, which Filter finds by its source. */
const volumeRow = (d) => (d.noVolume ? ['Volume', 'Volume source', FIELDS['Volume source'](d)] : ['Volume', 'Volume (m³)', volumeText(d), d.volume_m3]);

/** The Surface in the details, the same way. */
const surfaceRow = (d) => (d.noSurface ? ['Surface', 'Surface source', FIELDS['Surface source'](d)] : ['Surface', SURFACE_FIELD, surfaceText(d), d.surface_m2]);

/** An Area in the details panel: its numbers, its type, its own parameters, and the element it is on. */
function showAreaPanel(item) {
  const d = item.d, f = item.face, host = item.on.d;
  const rows = [
    ...areaCard.numberRows(item), ['Facing', 'Facing', f.facing],
    ['Level', 'Level', d.level], ['Zone', 'Zone', d.zone], ['Material', 'Material', d.materials[0]], ['File', 'File', models.length > 1 ? d.file : null],
  ].filter(([, , v]) => v != null && v !== '');
  const hostRows = [['Category', 'Host category', d.params['Host category']], ['Type', 'Host type', d.params['Host type']], ['ID', 'Host ID', d.params['Host ID']]].filter(([, , v]) => v);
  ownBeforePanel();
  panelZone = null;
  panel.innerHTML = `
    <header class="p-head">
      <div class="p-grip" aria-hidden="true"></div>
      <span class="chip">Area</span>
      ${PROPS_FOLD}<button class="icon p-close" id="close" type="button" title="Close (Esc)" aria-label="Close">×</button>
    </header>
    <div class="p-body">
    ${selection.size > 1 ? selectionList() : ''}
    <h2>${esc(elementName(item))}</h2>
    <div class="idrow">
      <span>Area</span><code>${esc(d.id)}</code>
      <button id="zoom" class="ghost" type="button">${ICONS.zoom}<span>Zoom to</span></button>
    </div>
    ${SHEET_ACTIONS}
    ${item.split && item.mark.items.length > 1 ? `<p class="note a-of">One of the ${item.mark.items.length} pieces of ${esc(areaName(item))}, split at the zones: ${esc(U.area(item.mark.items.reduce((t, x) => t + x.m.net, 0)))} in all.</p>` : ''}
    ${selection.size > 1 ? '' : areaCard.typeRow([item])}
    ${ownGroup()}
    <table class="key">${rows.map((r) => propRow(...r)).join('')}</table>
    <h3>On the ${item.on.part ? 'part' : 'element'}</h3>
    <table class="key">${hostRows.map((r) => propRow(...r)).join('')}</table>
    <div class="ctl-row"><button type="button" class="ghost" data-area-act="host"${look.of(item.on) === 'shown' ? '' : ' disabled'}>Select ${esc(host.type || host.name || host.category || 'it')}</button></div>
    </div>`;
  panel.hidden = false;
  ownShownKeys = selection.all.map((e) => e.key);
  sheetChanged();
  $('#close').onclick = () => select(null);
  $('#zoom').onclick = () => fit(item.obj);
  const copyIds = $('#copy-ids');
  if (copyIds) copyIds.onclick = () => copyRevitIds(copyIds, copyIds.querySelector('span'), selection.all, 'Copy IDs');
}

const isIfc = (item) => /^ifc$/i.test(item?.model.source ?? '');
/** What the details say of an Element or a Part above its parameters, what there is of it: [[label, field, shown, the raw value], ...]. */
function keyRows(d, item) {
  // a Part's Zone (none: the rest of a cut Element), or the Zone an Element lies wholly in
  const zoneRow = item?.part ? ['Zone', 'Zone', d.zone || '(none: the rest of the element)']
    : item?.zone ? ['Zone', 'Zone', zones.get(item.zone)?.name] : ['Zone', 'Zone', null];
  const mass = massOf(d), off = !mass && massGap([d]).off;
  const amounts = [surfaceRow(d), ['Mass', MASS_FIELD, off ? `none: ${DENSITIES_OFF}` : massText(mass, item ? massShared(item, mass) : ''), off ? '' : mass?.kg]];
  return (isIfc(item) ? [
    ['IFC class', 'Category', d.category], ['Name', 'IFC.Name', d.name], ['Type', 'Type', d.type], ['Level', 'Level', d.level],
    volumeRow(d), ...amounts, zoneRow,
    ['File', 'File', models.length > 1 ? d.file : null],
  ] : [
    ['Category', 'Category', d.category], ['Family', 'Family', d.family], ['Type', 'Type', d.type],
    ['Level', 'Level', d.level], ['Mark', 'Mark', d.mark], ['Comments', 'Comments', d.comments],
    volumeRow(d), ...amounts, zoneRow,
    ['Linked model', 'Link', d.link],
    ['File', 'File', models.length > 1 ? d.file : null],
  ]).filter(([, , v]) => v != null && v !== '');
}
/**
 * The Mass in the details as it is now, and nothing else in them: an own Mass or Weight was typed, cleared, imported or taken
 * back. A row that is there stays, with its new text: a click on its buttons may be what left the field.
 */
function renderMass() {
  const e = selection.current, body = e && !e.area && !panelZone && panel.querySelector('.p-body > table.key')?.tBodies[0];
  if (!body) return;
  const rows = keyRows(e.d, e), i = rows.findIndex(([, field]) => field === MASS_FIELD), was = [...body.rows].find((tr) => tr.dataset.f === MASS_FIELD);
  if (i < 0) { was?.remove(); return; }
  const [, , shown, raw] = rows[i];
  if (was) { was.dataset.v = raw; was.querySelector('.val').textContent = shown; return; }
  const made = document.createElement('tbody');
  made.innerHTML = propRow(...rows[i]);
  body.insertBefore(made.rows[0], body.rows[i] ?? null);
}

function showPanel(obj) {
  const d = obj.userData;
  const item = byObject.get(obj);
  if (item?.area) { showAreaPanel(item); return; }
  const ifc = isIfc(item);
  const nInst = Object.keys(d.params ?? {}).length, nType = Object.keys(d.typeParams ?? {}).length;
  const ofElement = marking(d, d.shared), ofType = marking(d, d.sharedOfType);
  // an IFC element is known by its GlobalId; a Revit one by its element ID
  const [idLabel, idValue] = ifc ? ['GlobalId', d.uniqueId] : ['Element ID', d.id];
  const materials = ifc
    ? (d.materials ?? []).map((m) => `<li data-f="Material" data-v="${esc(m)}"><span class="val">${esc(m)}</span>${ACTS}</li>`).join('')
    : swatches(obj);
  const several = selection.size > 1 ? selectionList() : '';
  ownBeforePanel();
  panelZone = null;
  const rows = keyRows(d, item);   // (with what was still being typed: a Mass)
  panel.innerHTML = `
    <header class="p-head">
      <div class="p-grip" aria-hidden="true"></div>
      <span class="chip">${esc(d.category)}${item?.part ? ' · Part' : ''}</span>
      ${PROPS_FOLD}<button class="icon p-close" id="close" type="button" title="Close (Esc)" aria-label="Close">×</button>
    </header>
    <div class="p-body">
    ${several}
    <h2>${esc(nameOf(d, item?.model.source) || 'Element')}</h2>
    <div class="idrow">
      <span>${idLabel}</span><code>${esc(idValue)}</code>
      <button id="copy" class="ghost" type="button">${ICONS.copy}<span>Copy</span></button>
      <button id="zoom" class="ghost" type="button">${ICONS.zoom}<span>Zoom to</span></button>
    </div>
    ${SHEET_ACTIONS}
    ${ownGroup()}
    <table class="key">${rows.map((r) => propRow(...r)).join('')}</table>
    ${materials ? `<h3>Materials</h3><ul class="mats">${materials}</ul>` : ''}
    ${ifc ? setFolds(d.params, '', ofElement) + setFolds(d.typeParams, 'Type: ', ofType) : `
    ${hasPropertySets(item) ? setFolds(d.params, '', ofElement) : `<details><summary>Instance parameters <span>${nInst}</span></summary><table>${table(d.params, ofElement)}</table></details>
    <details><summary>Type parameters <span>${nType}</span></summary><table>${table(d.typeParams, ofType)}</table></details>`}`}
    <p class="uid">${esc(ifc ? `${d.category} #${d.id}` : d.uniqueId)}</p>
    </div>`;
  panel.hidden = false;
  ownShownKeys = selection.all.map((e) => e.key);
  sheetChanged();
  $('#close').onclick = () => select(null);
  $('#zoom').onclick = () => fit(obj);
  const copyIds = $('#copy-ids');
  if (copyIds) copyIds.onclick = () => copyRevitIds(copyIds, copyIds.querySelector('span'), selection.all, 'Copy IDs');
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
  ownBeforePanel();
  panelZone = null;
  panel.hidden = true;
  ownMode = null;
  ownShownKeys = [];
  panel.innerHTML = '';
  panel.style.transform = '';
  sheetChanged();
}

// Phones: the inspect panel is a bottom sheet. Besides × (always in view), a swipe down on its
// header closes it, and so does the phone's Back button: each thing it shows has a history entry,
// a Zone's Values over an Element's details one of their own (added at the tap that opens them:
// a browser's Back passes over an entry the page adds by itself).
const isPhone = () => matchMedia(PHONE).matches;
/** A phone, upright or held sideways (small or large): its screen is small whichever way it is held, and a finger is on it. */
const onPhone = () => isPhone() || (Math.min(screen.width, screen.height) <= 500 && matchMedia('(any-pointer: coarse)').matches);
/** One panel at a time, Quantities too: there is no room for two. */
const onePanel = () => isPhone() || matchMedia(SIDEWAYS).matches;
const sheetEntries = [];   // the numbers of the entries added for what the sheet shows, the top one last
let entryNo = history.state?.rteSheet ?? 0;   // the last number given (one is there already when the page was loaded again)
/** The sheet shows something else, or nothing: an entry for each thing in it, and room for it beside the cards (body.sheet). */
function sheetChanged() {
  document.body.classList.toggle('sheet', !panel.hidden);
  if (panel.hidden) for (const k of ['--sheet-tall', '--split', '--qto-split']) stretched(k, null);   // they open as they do
  const want = panel.hidden ? 0 : panelZone && selection.current ? 2 : 1, over = sheetEntries.length - want;
  try {
    if (over > 0) {
      sheetEntries.length = want;   // first: the popstate that going back causes then closes nothing
      history.go(-over);
    } else if (onPhone()) {
      while (sheetEntries.length < want) { history.pushState({ rteSheet: entryNo + 1 }, ''); sheetEntries.push(++entryNo); }
    }
  } catch { /* not allowed here */ }
}
window.addEventListener('popstate', (ev) => {
  // the browser's Forward, to what was closed (its number is higher): it stays closed, back to where the sheet is
  if ((ev.state?.rteSheet ?? 0) > (sheetEntries.at(-1) ?? 0)) { history.back(); return; }
  const left = sheetEntries.indexOf(ev.state?.rteSheet) + 1, closed = sheetEntries.length - left;
  if (!closed) return;   // what the sheet shows has its entry: × or a swipe went back to it
  sheetEntries.length = left;
  if (closed > 1 && selection.current) select(null); else closeSheet();   // (several at once, from the browser's list: all of it)
});
/** A swipe down on the sheet, or Back: what × closes, a Zone's Values alone, else the details and with them the Selection. */
function closeSheet() {
  if (panelZone) closeZonePanel(); else select(null);
}

// Phones: panels are stretched with a finger, up to the whole page: the details by their header, a card by the grip on its
// lower edge, Quantities by theirs. The heights are variables the CSS (@media --phone) keeps inside the page; a card's
// stays for all cards while the page is open, those beside the details until these close.
/** A height the reader stretched something to (px; null: as it opens). */
function stretched(name, px) {
  if (px == null) document.body.style.removeProperty(name); else document.body.style.setProperty(name, `${Math.round(px)}px`);
}
/** A drag on el is the page's own: else the browser takes a flick for a scroll, and the next tap (on ×) only for its stop. */
function noFlick(el, now) { el.addEventListener('touchmove', (ev) => { if (now() && ev.cancelable) ev.preventDefault(); }, { passive: false }); }
/** grip dragged: start() gives what follows the finger, move(dy). done(): when it is let go. */
function dragged(grip, start, done = () => {}) {
  let on = false;
  noFlick(grip, () => on);
  grip.addEventListener('pointerdown', (ev) => {
    const move = ev.button === 0 && !ev.target.closest('button, input, label, select') && start(ev);
    if (!move) return;
    on = true;
    ev.preventDefault();   // (a mouse: no text is selected)
    grip.setPointerCapture?.(ev.pointerId);
    const y0 = ev.clientY, to = (e) => { if (e.pointerId === ev.pointerId) move(e.clientY - y0); };
    const up = (e) => {
      if (e.pointerId !== ev.pointerId) return;
      on = false;
      grip.removeEventListener('pointermove', to);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      done();
    };
    grip.addEventListener('pointermove', to);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  });
}
/** A card's grip: dy lower than it was. With the details open they give or take the room, down to their title. */
function stretchCard() {
  const card = document.querySelector('#side > .card:not(#tools):not([hidden])');
  if (!card) return null;
  const body = card.querySelector('.f-body, #cut-list') ?? card, h0 = card.offsetHeight, more = Math.max(0, body.scrollHeight - body.clientHeight);
  if (document.body.classList.contains('sheet')) {
    const room = panel.offsetHeight + h0, d0 = panel.offsetHeight;   // (a card with nothing more to show does not grow)
    return (dy) => stretched('--split', Math.max(74, Math.min(room - 96, d0 - Math.min(dy, more))));
  }
  const all = $('#side').getBoundingClientRect().bottom - card.getBoundingClientRect().top;   // as tall as it could be now
  return (dy) => stretched('--card-h', dy >= 0 && !more ? all : Math.max(96, h0 + dy));
}
{
  const grip = $('#side-grip');
  dragged(grip, stretchCard);
  grip.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
    ev.preventDefault();
    stretchCard()?.(ev.key === 'ArrowDown' ? 40 : -40);
  });
}
// the page got lower, as when a phone's keyboard comes up: what is typed in stays in sight in its panel
const keepTyped = () => { const f = document.activeElement; if (isPhone() && f?.matches('input, textarea, select') && f.closest('#side, #panel, #qto')) f.scrollIntoView({ block: 'nearest' }); };
window.addEventListener('resize', () => requestAnimationFrame(keepTyped));

let sheetDrag = null;
noFlick(panel, () => sheetDrag);
panel.addEventListener('pointerdown', (ev) => {
  if (!isPhone() || !ev.target.closest('.p-head') || ev.target.closest('button')) return;
  const h = panel.offsetHeight, tall = document.body.style.getPropertyValue('--sheet-tall');
  stretched('--sheet-tall', null);
  const least = panel.offsetHeight;   // as it opens
  if (tall) document.body.style.setProperty('--sheet-tall', tall);
  sheetDrag = { h, least, id: ev.pointerId, y: ev.clientY, t: performance.now(), dy: 0, last: ev.clientY, lastT: performance.now(), v: 0 };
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
  const dy = ev.clientY - g.y;
  // taller than it opens: up and down with the finger; from the height it opens with, down closes it
  stretched('--sheet-tall', g.h - dy > g.least ? g.h - dy : null);
  g.dy = g.h > g.least + 4 ? 0 : Math.max(0, dy);
  panel.style.transform = g.dy ? `translateY(${g.dy}px)` : '';
});
const endSheetDrag = (ev) => {
  const g = sheetDrag;
  if (!g || ev.pointerId !== g.id) return;
  sheetDrag = null;
  panel.releasePointerCapture?.(ev.pointerId);
  panel.classList.remove('dragging');
  if (ev.type === 'pointerup' && (g.dy > 70 || (g.dy > 20 && g.v > 0.5))) closeSheet();
  panel.style.transform = '';   // not far enough, or the details that were under a Zone's Values: into place
};
panel.addEventListener('pointerup', endSheetDrag);
panel.addEventListener('pointercancel', endSheetDrag);

// row actions; on touch screens a tap on the row shows them
panel.addEventListener('click', async (ev) => {
  // several selected: a name shows its properties, × takes it out
  const row = ev.target.closest('.msel-list li');
  if (row) {
    const b = ev.target.closest('button');
    const e = byKey.get(row.dataset.k);
    if (!b || !e || !(b.classList.contains('msel-drop') ? selection.drop(e) : selection.focus(e))) return;
    const keys = b === document.activeElement;
    selectionChanged();
    // the keyboard stays in the list: on this row, or on the first when it went
    if (keys) (panel.querySelector(`.msel-list li[data-k="${CSS.escape(e.key)}"] .msel-pick`) ?? panel.querySelector('.msel-pick') ?? $('#close'))?.focus();
    return;
  }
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
    const ok = await copyText(item.querySelector('.val')?.textContent ?? value);
    const icon = b.innerHTML;
    b.innerHTML = ok ? ICONS.check : icon;
    b.title = ok ? 'Copied' : 'Copy failed';
    setTimeout(() => { b.innerHTML = icon; b.title = 'Copy value'; }, 1400);
  } else if (b.dataset.a === 'colour') {
    colourBy(field);
  } else if (b.dataset.a === 'qto') {
    addToQto(field);
  } else {
    // an own parameter whose values differ on the Selection: the elements that have one
    filterOnValue(field, value, item.hasAttribute('data-varies'));
  }
});

// Own parameters in the details panel: fields, + Add, Manage (ownparams.js)
panel.addEventListener('keydown', (ev) => {
  const t = ev.target;
  if (ev.key === 'Escape' && t.matches?.('.own-in, .own-rename, .own-unit, .own-values, .own-format')) {
    ev.preventDefault();
    ev.stopPropagation();
    t.value = t.dataset.orig ?? t.defaultValue;
    t.removeAttribute('aria-invalid');
    t.blur();
  } else if (t.matches?.('.own-in, .own-rename, .own-unit')) {
    if (ev.key === 'Enter') { ev.preventDefault(); commitOwnInput(t); }
    // nothing typed in it: Ctrl+Z is the page's, as right after a value was taken with Enter; sketching or in Edit box
    // a step of that, or nothing when it has none (a sketch with no face clicked yet too)
    else if (ev.key.toLowerCase() === 'z' && (ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && t.value === shownIn(t)) {
      ev.preventDefault();
      if (cardOnTop()) undoInCard();
      else if (!sketchStep(-1) && !boxStep(-1) && !clickModes.is(sketchMode)) undoLast();
    }
    // and Ctrl+Y (Ctrl+Shift+Z) a step on in those; without them it is the field's, for what was typed and taken back there
    else if ((ev.key.toLowerCase() === 'y' || (ev.key.toLowerCase() === 'z' && ev.shiftKey)) && (ev.ctrlKey || ev.metaKey) && !ev.altKey && t.value === shownIn(t)) {
      if (!cardOnTop() && (sketchStep(1) || boxStep(1))) ev.preventDefault();
    }
  }
});
panel.addEventListener('change', (ev) => {
  const t = ev.target;
  if (ownDrawing && t.matches?.('.own-in')) return;   // typed in as the group is drawn again: it stays in the field (renderOwn), not taken yet
  if (t.matches?.('.own-pick')) pickedDate(t);
  else if (t.matches?.('.own-in, .own-rename, .own-unit, .own-values, .own-format')) {
    // typed text is taken when the field is left: the group is drawn again once focus has moved on
    ownLater = !t.matches('select, [type="date"]');
    try { commitOwnInput(t); } finally { ownLater = false; }
  }
  else if (t.matches?.('.own-add [name="kind"]')) {
    const form = t.closest('form');
    form.querySelector('[name="unit"]').hidden = t.value !== 'number';
    form.querySelector('[name="list"]').hidden = t.value !== 'list';
    form.querySelector('[name="format"]').hidden = t.value !== 'date';
  }
});
panel.addEventListener('submit', (ev) => {
  if (!ev.target.matches('.own-add')) return;
  ev.preventDefault();
  addOwn(ev.target);
});
panel.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-own-act]');
  if (!b || !panel.contains(b)) return;
  const act = b.dataset.ownAct;
  if (act === 'add' || act === 'manage') { ownMode = act; renderOwn(); panel.querySelector(act === 'add' ? '.own-add [name="name"]' : '.own-rename')?.focus(); }
  else if (act === 'cancel' || act === 'done') { ownMode = null; renderOwn(); }
  else if (act === 'clear') setOwn(ownShownKeys, b.closest('tr[data-name]').dataset.name, null);
  else if (act === 'delete') deleteOwn(b.closest('li[data-name]').dataset.name);
  else if (act === 'import') $('#oi-input').click();
  else if (act === 'export') exportOwn(!!panel.querySelector('#own-exp-values')?.checked);
  else if (b.closest('.own-note')) { const run = ownNoteRun; ownNoteRun = null; run?.(); }
});

/**
 * Copies the Revit IDs of list, comma-separated, for Revit's Select by ID: elements of linked
 * models (their IDs are the link's) and of IFC files (none of Revit's) are left out. label shows
 * how it went for a moment, then text again.
 */
async function copyRevitIds(btn, label, list, text) {
  list = [...new Set(list.map((e) => e.of ?? e))];   // a Part, an Area: its Element's ID, once
  const ids = list.filter((e) => !e.d.link && /^revit$/i.test(e.model.source)).map((e) => e.d.id);
  const skipped = list.length - ids.length;
  const ok = ids.length > 0 && await copyText(ids.join(','));
  label.textContent = !ids.length ? 'No IDs to copy' : ok ? `Copied ${ids.length} ID${ids.length === 1 ? '' : 's'}` : 'Copy failed';
  if (skipped) {
    btn.title = skipped === 1 ? '1 element from a linked model, an IFC file or a drawing was left out'
      : `${skipped} elements from linked models, IFC files or drawings were left out`;
  }
  setTimeout(() => { label.textContent = text; }, 1800);
}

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
function place(e) {
  frames.setNode(e, e.offset);   // what clicks hit
  for (const m of e.meshes) batches.move(m);
  if (e.lines) for (const m of e.lines) lineBatches.move(m);
  if (e.parts) for (const p of e.parts) for (const m of p.meshes) batches.move(m);   // they hang under its node
  if (e.areas) for (const a of e.areas) { areaItems.place(a); for (const m of a.meshes) batches.move(m); for (const m of a.outline ?? []) lineBatches.move(m); }
  moved = true;
}

/** Moves every element towards its explode target (animated unless reduced motion). */
function updateExplode(animate = true) {
  // an Element shown as its Parts moves too: they hang under its node
  const seen = (x) => look.of(x) !== 'hidden';
  const shown = (e) => seen(e) || !!e.parts?.some(seen) || !!e.areas?.some(seen);
  const items = elements.map((e) => ({ center: [e.center0.x, e.center0.y, e.center0.z], category: e.d.category, shown: shown(e), stray: e.stray }));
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

/** Explode by hand or put together, `pct` percent, and its slider with it. */
function setExplode(pct, animate = true) {
  explode.f = pct / 100;
  $('#explode-amount').value = String(pct);
  $('#explode-value').textContent = `${pct}%`;
  updateExplode(animate);
}

function setupExplode() {
  const amount = $('#explode-amount');
  const setAmount = (pct) => {
    if (pct) clash.exploded();
    setExplode(pct);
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
const byText = new Intl.Collator().compare, byNumbers = new Intl.Collator(undefined, { numeric: true }).compare;   // made once: localeCompare makes its own each time
const LIST_LIMIT = 300;
const canonicalName = new Map(); // lower-case parameter name -> name as written in the model
const knownNames = new Set();    // every name as written: two may differ in capitals only (MATERIAL, Material)
const resolveName = (n) => (knownNames.has(n) ? n : canonicalName.get(n.toLocaleLowerCase()) ?? n);

function debounce(fn, ms) {
  let t = 0;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/** Whether all the values of a parameter in list are dates (and there is one): a file's own text, 12.2026 and 01.2027, is no number to add up or to colour by size. */
function onlyDates(name, list) {
  timesBuilt.dates++;
  let any = false;
  for (const { d } of list) {
    if (isDate(d, name)) any = true;
    else if (valueKey(fieldValue(d, name)) !== NONE) return false;
  }
  return any;
}
const dated = new Map();   // a parameter's name -> whether elements have dates in it, until values change
function hasDates(name) {
  if (!dated.has(name)) dated.set(name, sceneItems().some((e) => isDate(e.d, name)));
  return dated.get(name);
}

/** What is wrong with a rule's value and how to write it (filter.js ruleNote); '' when nothing is. The values are looked through only when something may be. */
function noteOfRule(rule) {
  if (!ruleUnread(rule) && !ruleNote(rule)) return '';
  const name = resolveName(rule.name.trim()), hasText = (d, text) => [fieldValue(d, name)].flat().some((v) => fold(v) === fold(text));
  return ruleNote(rule, {
    dates: ownParams.def(name)?.kind === 'date' || hasDates(name),
    there: (text) => sceneItems().some(({ d }) => hasText(d, text)),
    more: (value) => sceneItems().some(({ d }) => !hasText(d, rule.value) && testRule(d, { name, op: 'eq', value })),
  });
}
/** The rules of a filter, a saved one too, that can't be read, in words: "Volume ≥ 1.234,5. Two decimal signs. Write 1234.5." */
const refusedRules = (f) => (f?.rules ?? []).map((r) => [r, noteOfRule(r)]).filter(([, note]) => note)
  .map(([r, note]) => `${r.name.trim()} ${OPERATORS.find((o) => o.id === r.op)?.label ?? ''} ${r.value}. ${note}`);

/** How many the filter finds, n of all in the scene, and how many of its rules can't be read: what its panel and the top bar say. */
let filterCount = { n: 0, all: 0, unread: 0 };
/** Which elements and Parts match the filter (e.match: each on its own values), and the counts of those in the scene. */
function countMatches() {
  const active = filterActive(filter);
  const notes = active ? filter.rules.map(noteOfRule) : [];
  document.querySelectorAll('#f-rules .rule').forEach((row, i) => { const p = row.querySelector('.r-unread'); p.textContent = notes[i] ?? ''; p.hidden = !notes[i]; });
  const byMass = filter.rules.map((r) => resolveName(r.name.trim()) === MASS_FIELD), off = byMass.includes(true) && !densitiesOn() && massGap(sceneItems().map((e) => e.d)).off;
  document.querySelectorAll('#f-rules .r-off').forEach((p, i) => { p.hidden = !(off && byMass[i]); });
  for (const e of allItems()) e.match = !active || matches(e, filter, resolveName);
  const shown = sceneItems();
  const n = shown.reduce((k, e) => k + (e.match ? 1 : 0), 0);
  filterCount = { n, all: shown.length, unread: notes.filter(Boolean).length };
  $('#f-count').textContent = active ? `${n} of ${shown.length} ${countedWord()}` : `${shown.length} ${countedWord()}`;
  const badge = $('#tb-filter-n');
  badge.hidden = !active;
  badge.textContent = String(n);
  setCount();
}
function applyFilter() {
  countMatches();
  applyVisibility();
}
const applyFilterSoon = debounce(applyFilter, 120);

// ---------- the Look: hidden, ghost or shown (look.js), with hide / isolate on top of the filter ----------
/** Coloured by a parameter, and the element (or Part) has no value for it (grey "(none)"). */
const colourless = (e) => !!colour.scheme &&
  (colour.byMesh ? pieces(e).every((m) => meshTone.get(m) === 'none') : e.tone === 'none');
/** Colour by parameter's colour for a mesh, or null when it is off (the mesh's own colour). */
const colourOf = (e, m) => (colour.scheme ? colour.tones[colour.byMesh ? meshTone.get(m) : e.tone] || '#a0a0a0' : null);
/** How solid that colour is: 1 - its Transparency (1 when it is solid); colour by parameter off: an Area as its type, all else solid. */
const alphaOf = (e, m) => (colour.scheme ? colour.alphas[colour.byMesh ? meshTone.get(m) : e.tone] ?? 1 : e.area ? 1 - (areas.type(e.type)?.transparency ?? 0) / 100 : 1);
const look = new Look(elements, {
  draw: (m, l) => (m.isMesh ? batches?.draw(m, l) : lineBatches?.draw(m, l)),
  onDraw: () => invalidate(),
  colourOf,
  alphaOf,
  noColour: colourless,
  ghostCube: (() => { try { return localStorage.getItem(GHOST_KEY) === '1'; } catch { return false; } })(),
  find: (key) => hereNow(key),
  findFile: (key) => fileOf(key) ?? axes.get(key) ?? null,
});

let visibilityDraws = 0;   // for the tests: showing a view draws once
const timesBuilt = { tables: 0, legends: 0, cuttings: 0, dates: 0 };   // for the tests too: how often the table of Quantities and the colour legend were built, the Elements gone through to be cut, and a parameter's values looked through for dates (onlyDates)
/**
 * Shows, hides and ghosts every element from the filter result, colour and the hand-made hide /
 * isolate. follow: Explode follows what is shown (false: the caller moves the elements). valuesStay:
 * as selectionChanged's.
 */
function applyVisibility({ follow = true, valuesStay = false } = {}) {
  visibilityDraws++;
  syncParts();
  look.setFilter({ active: filterActive(filter), mode: resultMode });
  look.refresh();
  if (selection.keep((e) => look.of(e) === 'shown')) selectionChanged({ valuesStay });   // hidden: no longer selected
  axes.update();
  renderList();
  renderVisibility();
  renderTree();
  syncLegend();
  renderQtoSoon();
  if (follow && explode.f > 0) updateExplode();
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
/** files: those switched off that are switched on with it (one step). */
function isolateElements(list, files = []) {
  look.isolate(list, files);
  applyVisibility();
  if (files.length) renderFiles();
}
/** A file ticked off or on in the Tree, or switched by its eye in Files. */
function switchFile(rec, off) {
  look.switchFile(rec, off);
  applyVisibility();
  renderFiles();
}
/** Makes hand-hidden elements visible again (the filter still applies). */
function revealElements(list) {
  look.reveal(list);
  applyVisibility();
}
function showAll() {
  clash.leave();
  if (look.showAll()) applyVisibility();
}
/**
 * What was hidden by hand on the Parts and Areas of a file put back or replaced, by key: they are made
 * after its elements, so they get it when they are there. turn: a new one each time, so a cutting that
 * was under way before does not end the waiting.
 */
let lookLater = null, laterTurn = 0;
function waitForParts(share) {
  if (!Object.values(share).some((list) => list.length)) return;
  lookLater = Object.fromEntries(Object.entries(share).map(([k, list]) => [k, [...(lookLater?.[k] ?? []), ...list]]));
  laterTurn++;
}
/** The Element, Part or Area with that key; null for none (one of an Element that went, not cut away yet, is none). */
const hereNow = (key) => { const x = byKey.get(key); return x && (!x.of || byKey.get(x.of.key) === x.of) ? x : null; };
/** After Parts and Areas were made: those waited for get their Look; done: no more will come. */
function giveLater(done) {
  if (!lookLater) return;
  const here = Object.fromEntries(Object.entries(lookLater).map(([k, list]) => [k, list.map(hereNow).filter(Boolean)]));
  if (Object.values(here).some((list) => list.length)) look.admit(here);
  lookLater = done ? null : Object.fromEntries(Object.entries(lookLater).map(([k, list]) => [k, list.filter((x) => !hereNow(x))]));
}
/** The Look's last step taken back and drawn, the eyes in Files with it when it switched a file. False when there was nothing to see. */
function undoLook() {
  const eyes = () => models.map((r) => !!r.hidden).join(), were = eyes();
  if (!look.undo()) return false;
  applyVisibility();
  if (eyes() !== were) renderFiles();
  return true;
}
/** The visibility bar's Undo: the last step of Hide, Isolate, a file or an alignment switched, or a view, since a file last went or was replaced; one with nothing to see is skipped (Ctrl+Z takes back the last change of any kind). */
function undoVisibility() {
  let done = false;
  while (!done && lookStepNow()) {
    undoHistory.splice(undoHistory.lastIndexOf(LOOK_STEP), 1);
    done = undoLook();
  }
}

// ---------- one Undo history: Hide / Isolate, a file switched and an alignment's tick (the Look's steps), own parameters, Zones, a drawing left, Areas, clashes and files ----------
const LOOK_STEP = 'look';
const undoHistory = [];
look.onStep = () => { undoHistory.push(LOOK_STEP); if (undoHistory.length > 200) undoHistory.shift(); };
/** A file taken out ('out') or replaced ('version'), as a step: Ctrl+Z puts it back, as the Undo in its note does. A step for each version replaced. */
const fileChanged = (kind, key) => { undoHistory.push({ kind, file: key }); };
/** That came back: its last step of that kind is no step any more. */
function fileBack(kind, key) {
  const at = undoHistory.findLastIndex((h) => h.file === key && h.kind === kind);
  if (at >= 0) undoHistory.splice(at, 1);
}
/** Whether the Look has a step made since a file last went or was replaced: the ones before are about what is not there now, for Ctrl+Z once that is back. */
const lookStepNow = () => look.summary().undo > 0 && undoHistory.lastIndexOf(LOOK_STEP) > undoHistory.findLastIndex((h) => h.file);
let fileUndo = null;   // a file on its way back, with its Parts: Ctrl+Z waits for them, not taking an older step
/** back: a file coming back (putBack, backToPrevious). */
function whileBack(back) {
  const now = fileUndo = back.then(() => recutting).finally(() => { if (fileUndo === now) fileUndo = null; });
}
/** What Ctrl+Z took back, said over the hint for a while when the card with its note is not open. */
let hintText = null, hintTimer = 0;
function sayUndone(note) {
  const el = $('#hint'), text = note?.textContent.trim();
  if (!text || note.offsetParent) return;
  hintText ??= el.innerHTML;
  clearTimeout(hintTimer);
  el.textContent = text;
  hintTimer = setTimeout(() => { el.innerHTML = hintText; hintText = null; }, 6000);
}
/** Ctrl+Z: the last change, whichever it was. A step of the Look with nothing to see (on Parts that are gone) is skipped, and one it does not keep any more is said; so is a sketch left whose Zones are gone. */
function undoLast() {
  if (cpTarget?.done) closeColourPicker();   // what is being picked is the last step
  if (fileUndo && undoHistory.length) sayUndone({ textContent: 'A file is still coming back: press Ctrl+Z again when it is there.', offsetParent: null });
  while (undoHistory.length && !fileUndo) {
    const h = undoHistory.pop();
    if (h === LOOK_STEP) {
      if (!look.summary().undo) {   // (it keeps its last ones only)
        undoHistory.splice(0, Infinity, ...undoHistory.filter((x) => x !== LOOK_STEP));
        sayUndone({ textContent: 'What was hidden or isolated before that is not kept any more. The next Ctrl+Z takes back the change before.', offsetParent: null });
        return;
      }
      if (undoLook()) return;
      continue;
    }
    if (h.file) {
      const out = h.kind === 'out', rec = fileOf(h.file);
      if (!(out ? removedFiles.some((f) => f.key === h.file) : rec?.previous)) continue;
      undoHistory.push(h);   // a step until it is back (fileBack)
      whileBack((out ? putBack(h.file) : backToPrevious(rec)).then(() => {
        if (undoHistory.at(-1) !== h) return;
        undoHistory.pop();   // it could not be read: said, and the next Ctrl+Z takes back the change before
        sayUndone({ textContent: filesNote.textContent, offsetParent: null });
      }));
      return;
    }
    if (h.left) { if (reopenSketch(h)) return; continue; }
    if (zoneSteps.has(h)) { undoZone(h); sayUndone($('#z-note')); return; }
    if (areaCard.undo(h)) { sayUndone($('#a-note')); return; }
    if (clash.undo(h)) { sayUndone($('#cl-note')); return; }
    sayUndone(undoOwn(h));
    return;
  }
}

// ---------- Own parameters (ownparams.js; CONTEXT.md, Own parameter) ----------
// Made, filled in and managed in the details panel; Filter, Colour by and Quantities read them
// from each Element's row like any parameter. Values are kept by Element key and saved by Save file.
const ownParams = new OwnParams(savedParams);
/** What has these keys, in words: "3 elements", "1 zone", "2 elements, 4 parts". */
ownParams.words = (keys) => {
  const n = { element: 0, part: 0, area: 0, zone: 0 };
  for (const k of keys) { const x = byKey.get(k); n[k.startsWith('zone:') ? 'zone' : x?.area ? 'area' : x?.part ? 'part' : 'element']++; }
  return Object.entries(n).filter(([, k]) => k).map(([word, k]) => plural(k, word)).join(', ') || 'no element';
};
let ownMode = null;          // the group shows: null, its fields; 'add', the form for a new one; 'manage'
let ownDirty = false;        // values or definitions changed since the page was opened or saved
let fileNames = new Set();   // the files' parameter and field names, without case: never an own parameter's
let ownRenamed = [];         // own parameters renamed because a file came with their name (for the files' note)
let ownShownKeys = [];       // the Elements the group was drawn for: a value typed goes to them
let ownNoteState = null;     // the line under the group: { text, error, label, act }
let ownNoteRun = null;       // what its button does
let ownLater = false;        // in a field's change on leaving it: draw the group once focus has moved
let ownDrawing = false, ownTimer = 0;
const takenByFile = (name) => fileNames.has(fold(name));

/** The keys the details panel's Own parameters group is for: the Zone it shows, or the Selection's. */
const ownKeys = () => (panelZone ? [zoneKey(panelZone)] : selection.all.map((e) => e.key));

/** The details panel's Own parameters group, for the Selection (or the Zone the panel shows). */
function ownGroup() {
  const keys = ownKeys();
  const defs = ownParams.defs;
  const mode = ownMode === 'manage' && !defs.length ? null : ownMode;
  let body;
  if (mode === 'add') body = ownAddForm();
  else if (mode === 'manage') body = ownManageList(defs);
  else if (defs.length) body = `<table class="own-fields">${defs.map((def, i) => ownRow(def, i, keys)).join('')}</table>`;
  else body = '<p class="note">Add parameters of your own, such as a status, a pour number or a date. Filter, Colour by and Quantities use them like any other.</p>';
  const head = mode ? '' : '<button type="button" class="ghost" data-own-act="add">+ Add</button>' +
    (defs.length ? '<button type="button" class="ghost" data-own-act="manage">Manage</button>' : '') +
    '<button type="button" class="ghost" data-own-act="import" title="Values from an Excel or CSV table, or own parameters exported from another model">Import…</button>';
  return `<section class="own" aria-label="Own parameters"><div class="own-head"><h3>Own parameters</h3>${head}</div>${body}` +
    `${ownNoteHtml()}</section>`;
}
function ownNoteHtml() {
  const n = ownNoteState;
  return `<p class="own-note${n?.error ? ' error' : ''}" role="status">${n ? esc(n.text) : ''}` +
    `${n?.label ? ` <button type="button" class="link" data-own-act="${n.act}">${esc(n.label)}</button>` : ''}</p>`;
}

/** A row's small buttons are for the mouse: Tab goes from field to field, past them. */
const pastTab = (buttons) => buttons.replaceAll('<button ', '<button tabindex="-1" ');
/** One field: the value the selected elements share, or empty with "varies". */
function ownRow(def, i, keys) {
  const vals = keys.map((k) => ownParams.get(k, def.name));
  // nothing of their own: what they take from their Zone or their Element (CONTEXT.md, Own parameter)
  const taken = vals.every((v) => v == null) ? inheritedOwn(keys, def) : null;
  const varies = !!taken?.varies || vals.some((v) => v !== vals[0]);
  const value = varies ? null : vals[0], from = varies ? null : taken;
  const set = vals.filter((v) => v != null).length;
  const id = `own-${i}`;
  const fromText = from ? `${from.text}${from.from}` : '';
  const ph = varies ? ' placeholder="varies"' : from ? ` placeholder="${esc(fromText)}"` : '';
  const text = (v) => esc(v == null ? '' : def.kind === 'number' ? U.exact(v) : v);
  let field;
  if (def.kind === 'yesno') {
    const now = value == null ? '' : value ? 'yes' : 'no';
    field = `<select id="${id}" class="field own-in" data-orig="${now}"><option value="">${varies ? 'varies' : esc(fromText)}</option>` +
      `<option value="yes"${now === 'yes' ? ' selected' : ''}>Yes</option><option value="no"${now === 'no' ? ' selected' : ''}>No</option></select>`;
  } else if (def.kind === 'date') {
    const shown = value == null ? '' : esc(valueText(def, value));
    field = `<input id="${id}" class="field own-in" autocomplete="off" value="${shown}" data-orig="${shown}" placeholder="${varies ? 'varies' : from ? esc(fromText) : esc(dateFormat(def.format).id)}">` +
      pastTab(calendar(def, id));
  } else {
    const list = def.kind === 'list' ? ` list="${id}-list"` : '';
    const mode = def.kind === 'number' ? ' inputmode="decimal"' : '';
    field = `<input id="${id}" class="field own-in"${list}${mode} autocomplete="off" value="${text(value)}" data-orig="${text(value)}"${ph}>` +
      (def.kind === 'list' ? `<datalist id="${id}-list">${def.list.map((v) => `<option value="${esc(v)}"></option>`).join('')}</datalist>` : '') +
      (def.kind === 'number' && def.unit ? `<span class="unit">${esc(def.unit)}</span>` : '');
  }
  const clear = set ? pastTab(`<button type="button" class="icon own-clear" data-own-act="clear" title="Clear" aria-label="Clear ${esc(def.name)}${keys.length > 1 ? ` on ${set} elements` : ''}">×</button>`) : '';
  field = field.replace(`id="${id}"`, `id="${id}" aria-label="${esc(def.name)}"`);
  const shared = value != null ? valueText(def, value) : from?.text ?? '';
  return `<tr data-name="${esc(def.name)}"${from ? ' data-from=""' : ''}><th data-f="${esc(def.name)}" data-v="${esc(shared)}"${varies ? ' data-varies=""' : ''}>` +
    `<span class="own-name">${esc(def.name)}</span>${pastTab(ACTS)}</th><td><div class="own-f">${field}${clear}</div></td></tr>`;
}

const unitOptions = () => `<datalist id="own-units">${UNITS.filter(Boolean).map((u) => `<option value="${esc(u)}"></option>`).join('')}</datalist>`;

function ownAddForm() {
  return '<form class="own-add">' +
    '<input id="own-new-name" class="field" name="name" placeholder="Name, e.g. Status" maxlength="60" autocomplete="off" aria-label="Name of the new parameter">' +
    `<select id="own-new-kind" class="field" name="kind" aria-label="Kind">${KINDS.map((k) => `<option value="${k}">${KIND_LABELS[k]}</option>`).join('')}</select>` +
    '<input class="field" name="unit" list="own-units" placeholder="Unit (optional), e.g. m³" maxlength="12" autocomplete="off" aria-label="Unit" hidden>' +
    '<textarea class="field" name="list" rows="3" placeholder="Values, one per line" aria-label="Values, one per line" hidden></textarea>' +
    `<select class="field" name="format" aria-label="Written as" hidden>${formatOptions()}</select>` +
    `${unitOptions()}<div class="ctl-row"><button type="submit" class="ghost">Add</button>` +
    '<button type="button" class="ghost" data-own-act="cancel">Cancel</button></div></form>';
}

function ownManageList(defs) {
  return `<ul class="own-manage">${defs.map((def, i) => {
    const n = ownParams.count(def.name);
    const extra = def.kind === 'number'
      ? `<input id="own-unit-${i}" class="field own-unit" list="own-units" value="${esc(def.unit ?? '')}" data-orig="${esc(def.unit ?? '')}" placeholder="Unit" maxlength="12" autocomplete="off" aria-label="Unit of ${esc(def.name)}">`
      : def.kind === 'date'
        ? `<select id="own-format-${i}" class="field own-format" data-orig="${def.format}" aria-label="${esc(def.name)} written as">${formatOptions(def.format)}</select>`
      : def.kind === 'list'
        ? `<textarea id="own-values-${i}" class="field own-values" rows="${Math.min(6, Math.max(2, def.list.length))}" aria-label="Values of ${esc(def.name)}, one per line">${esc(def.list.join('\n'))}</textarea>`
        : '';
    return `<li data-name="${esc(def.name)}"><div class="ctl-row">` +
      `<input id="own-name-${i}" class="field own-rename" value="${esc(def.name)}" data-orig="${esc(def.name)}" maxlength="60" autocomplete="off" aria-label="Name of ${esc(def.name)}">` +
      '<button type="button" class="ghost" data-own-act="delete">Delete</button></div>' +
      `<span class="own-kind">${KIND_LABELS[def.kind]} · ${n} value${n === 1 ? '' : 's'}</span>${extra}</li>`;
  }).join('')}</ul>${unitOptions()}<div class="ctl-row"><button type="button" class="ghost" data-own-act="done">Done</button></div>` +
    `<div class="ctl-row own-export"><button type="button" class="ghost" data-own-act="export" title="An Excel file of these parameters, to use them in another model">Export to Excel</button>${exportValuesBox()}</div>`;
}

/**
 * Draws the group again where it is (the rest of the panel stays), focus where it was. Never
 * inside another drawing: taking a focused field out makes it report a change.
 */
function renderOwn() {
  if (ownLater) { clearTimeout(ownTimer); ownTimer = setTimeout(renderOwn, 0); return; }
  clearTimeout(ownTimer);
  const el = panel.querySelector('.own');
  if (!el || ownDrawing) return;
  const now = el.contains(document.activeElement) ? document.activeElement : null, focused = now?.id ?? '';
  // what is typed and not taken yet stays: in the field with the focus, and in + Add's form
  const row = now?.matches('.own-in') ? now.closest('tr[data-name]')?.dataset.name : null, was = row != null && now.value !== shownIn(now) ? now.value : null;
  const marked = row != null && now.selectionStart != null ? [now.selectionStart, now.selectionEnd] : null;   // (all of it, right after Tab)
  const adding = [...el.querySelectorAll('.own-add [name]')].map((f) => [f.name, f.value]);
  // a button Tab went to from the field just left: the same one again
  const nameOfRow = (x) => x.closest('[data-name]')?.dataset.name ?? null, does = (b) => b.dataset.ownAct ?? b.dataset.a, button = now?.matches('button') ? { row: nameOfRow(now), does: does(now) } : null;
  ownDrawing = true;
  try { el.outerHTML = ownGroup(); } finally { ownDrawing = false; }
  for (const [name, value] of adding) { const f = panel.querySelector(`.own-add [name="${name}"]`); if (f) f.value = value; }
  if (adding.length) panel.querySelector('.own-add [name="kind"]')?.dispatchEvent(new Event('change', { bubbles: true }));
  const field = row != null ? [...panel.querySelectorAll('.own tr[data-name]')].find((tr) => tr.dataset.name === row)?.querySelector('.own-in') : null;
  if (field && was != null) {
    field.value = was;
    // put back by script, the browser doesn't see it as typed: taken when the field is left all the same
    field.addEventListener('blur', () => field.dispatchEvent(new Event('change', { bubbles: true })), { once: true });
  }
  (field ?? (focused ? document.getElementById(focused) : null))?.focus();
  if (button) [...panel.querySelectorAll('.own button')].find((b) => does(b) === button.does && nameOfRow(b) === button.row)?.focus({ preventScroll: true });
  if (field && marked) try { field.setSelectionRange(...marked); } catch { /* a list or a number's */ }
}
/** What a field showed before anything was typed: its value, a line's end left out as a field of one line does. */
const shownIn = (field) => (field.dataset.orig ?? '').replace(/[\r\n]/g, field.matches('textarea') ? '$&' : '');

/** A field still being typed in, before the panel shows something else: its value goes to the elements it was shown for. */
function ownBeforePanel() {
  const a = document.activeElement;
  if (a && panel.contains(a) && a.matches('.own-in, .own-rename, .own-unit, .own-values')) {
    ownDrawing = true;   // the panel is about to be drawn anew: not the group alone
    try { commitOwnInput(a); } finally { ownDrawing = false; }
  }
  if (ownKeys().join('\n') !== ownShownKeys.join('\n')) ownNoteState = null;
}

/**
 * The line under the group: text, and a button { label, act (its data-own-act), run } when given;
 * an error in red. The button works once.
 */
function ownNote(text, button = null, error = false) {
  ownNoteState = { text, error, label: button?.label ?? '', act: button?.act ?? '' };
  ownNoteRun = button?.run ?? null;
  const el = panel.querySelector('.own-note');
  if (el && !ownDrawing) el.outerHTML = ownNoteHtml();
}

/** A field, a name, a unit or a list in Manage was changed: takes it, or says why not. */
function commitOwnInput(t) {
  if (t.matches('.own-values')) {
    const name = t.closest('li[data-name]').dataset.name;
    const def = ownParams.def(name);
    if (!def || t.value.split('\n').map((v) => v.trim()).filter(Boolean).join('\n') === def.list.join('\n')) return;
    const r = ownParams.update(name, { list: t.value.split('\n') });
    t.dataset.orig = t.value;
    ownDone(r.step, null, true, r.cleared ? ` It was cleared on ${r.cleared} element${r.cleared === 1 ? '' : 's'}.` : '');
    return;
  }
  if (t.value === shownIn(t)) return;
  if (t.matches('.own-format')) {
    const r = ownParams.update(t.closest('li[data-name]').dataset.name, { format: t.value });
    if (r.error) { t.value = t.dataset.orig; ownNote(`${r.error}.`, null, true); return; }
    t.dataset.orig = t.value;
    ownDone(r.step, null, true, r.dropped ? ` The day was dropped from ${r.dropped} value${r.dropped === 1 ? '' : 's'}.` : '');
    return;
  }
  if (t.matches('.own-unit')) {
    const r = ownParams.update(t.closest('li[data-name]').dataset.name, { unit: t.value });
    t.dataset.orig = t.value;
    ownDone(r.step, null, true);
    return;
  }
  if (t.matches('.own-rename')) {
    const r = ownParams.rename(t.closest('li[data-name]').dataset.name, t.value, takenByFile);
    if (r.error) { t.setAttribute('aria-invalid', 'true'); ownError(r, t); return; }
    t.dataset.orig = t.value;
    if (!r.step) return;
    renameEverywhere(r.step.from, r.step.to);
    ownDone(r.step, [], true);
    return;
  }
  // a value
  const name = t.closest('tr[data-name]')?.dataset.name;
  const def = name && ownParams.def(name);
  if (!def) return;
  const keys = ownShownKeys;
  if (takeTyped(def, t.value, ownNote, (v) => { t.dataset.orig = t.value; setOwn(keys, def.name, v); })) t.dataset.orig = t.value; else t.setAttribute('aria-invalid', 'true');
}

/**
 * A value typed for def: read, and given to set (null for none). One not in a list yet is
 * offered to be added to it; what can't be read is said (say: text, button, error). False then.
 */
function takeTyped(def, text, say, set) {
  const r = ownParams.parse(def.name, text);
  if (r.add != null) say(`“${r.add}” is not in the list of ${def.name}.`, { label: 'Add it', act: 'add-value', run: () => set(r.add) });
  else if (r.error) { say(`${def.name}: ${r.error}.`, null, true); return false; } else set(r.value);
  return true;
}

/** Says why a name cannot be taken, offering one that can. */
function ownError(r, input) {
  ownNote(`${r.error}.`, r.suggest ? { label: `Use “${r.suggest}”`, act: 'use-name', run: () => { input.value = r.suggest; input.focus(); } } : null, true);
}

function addOwn(form) {
  const v = (n) => form.querySelector(`[name="${n}"]`).value;
  const r = ownParams.define({ name: v('name'), kind: v('kind'), unit: v('unit'), list: v('list').split('\n'), format: v('format') }, takenByFile);
  if (r.error) { ownError(r, form.querySelector('[name="name"]')); return; }
  ownMode = null;
  ownDone(r.step, [], true);
}

function deleteOwn(name) {
  const n = ownParams.count(name);
  if (!window.confirm(n ? `Delete ${name} and its ${n} value${n === 1 ? '' : 's'}?` : `Delete ${name}?`)) return;
  const r = ownParams.remove(name);
  if (r.step) ownDone(r.step, null, true);
}

/** Sets a value (null clears it) on the Elements with keys. */
function setOwn(keys, name, value) {
  const step = ownParams.set(keys, name, value);
  if (!step) { renderOwn(); return; }
  ownDone(step, keys, step.added != null);
}

/**
 * After a change: into the Undo history, everything that reads it drawn again, a note with Undo.
 * say(text, button, error) writes the note where the change was made (the details panel's group,
 * the filter's Set value, the import); Ctrl+Z's note goes there too.
 */
const stepSay = new WeakMap();
function ownDone(step, keys = null, defsChanged = false, more = '', say = ownNote) {
  if (!step) return;
  undoHistory.push(step);
  stepSay.set(step, say);
  ownChanged(keys, defsChanged);
  const undo = { label: 'Undo', act: 'undo', run: () => {
    // a new one that has values by now: they would go with it, for good
    const n = step.kind === 'define' ? ownParams.count(step.def.name) : 0;
    if (n) { say(`${step.def.name} has ${plural(n, 'value')} set since: undo ${n === 1 ? 'that' : 'those'} first, or delete it under Manage.`, undo); return; }
    const at = undoHistory.indexOf(step);
    if (at >= 0) undoHistory.splice(at, 1);
    undoOwn(step);
  } };
  say(`${step.text}.${more}`, undo);
}

/** Takes an own parameter change back. */
function undoOwn(step) {
  const names = ownParams.undo(step), say = (text) => {
    const to = stepSay.get(step) ?? ownNote;
    to(text);
    // where it is said, for Ctrl+Z to say it elsewhere when that is not open; the details' group may not be there at all
    const el = to === ownNote ? panel.querySelector('.own-note') : [$('#fs-note'), $('#oi-note')].find((x) => x?.textContent === text);
    return el?.textContent.trim() === text ? el : { textContent: text, offsetParent: null };
  };
  if (!names.length) return say(`${step.text}: changed again since, so there is nothing to take back.`);
  if (step.kind === 'rename') renameEverywhere(...names);
  ownChanged(step.kind === 'values' ? step.before.map(([k]) => k) : null, step.kind !== 'values' || step.added != null);
  return say(`Undone: ${step.text}.`);
}

/** A note in a <p> (the filter's, the import's): text, a button { label, run } working once, red for an error. */
function noteIn(el, text, button = null, error = false) {
  el.textContent = text;
  el.classList.toggle('error', error);
  if (!button) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'link';
  b.textContent = button.label;
  b.addEventListener('click', () => button.run(), { once: true });
  el.append(' ', b);
}

/** A field for a value of def, empty: text, a number (with its unit), yes / no, one of a list, a date. */
function ownField(def, id) {
  if (def.kind === 'yesno') return `<select id="${id}" class="field"><option value=""></option><option value="yes">Yes</option><option value="no">No</option></select>`;
  if (def.kind === 'date') return `<input id="${id}" class="field" autocomplete="off" placeholder="${esc(dateFormat(def.format).id)}">${calendar(def, id)}`;
  const list = def.kind === 'list' ? ` list="${id}-list"` : '';
  const mode = def.kind === 'number' ? ' inputmode="decimal"' : '';
  return `<input id="${id}" class="field"${list}${mode} autocomplete="off" placeholder="Value">` +
    (def.kind === 'list' ? `<datalist id="${id}-list">${def.list.map((v) => `<option value="${esc(v)}"></option>`).join('')}</datalist>` : '') +
    (def.kind === 'number' && def.unit ? `<span class="unit">${esc(def.unit)}</span>` : '');
}

// ---------- dates: written in the parameter's format (dates.js), or picked ----------
const formatOptions = (now = DATE_FORMATS[0].id) => DATE_FORMATS.map((f) =>
  `<option value="${f.id}"${f.id === now ? ' selected' : ''}>${f.label}${f.month ? ' (month)' : ''}</option>`).join('');
/** Whether the browser has a month picker (Firefox and Safari on a computer have none: the field is typed in). */
const MONTH_PICKER = (() => { const i = document.createElement('input'); i.setAttribute('type', 'month'); return i.type === 'month'; })();

/** The calendar button of the date field id: the browser's day or month picker, hidden under it. */
function calendar(def, id) {
  const month = dateFormat(def.format).month;
  if (month && !MONTH_PICKER) return '';
  return `<span class="own-cal"><input type="${month ? 'month' : 'date'}" class="own-pick" data-for="${id}" tabindex="-1" aria-hidden="true">` +
    `<button type="button" class="icon own-cal-b" title="Pick a ${month ? 'month' : 'day'}" aria-label="Pick a ${month ? 'month' : 'day'} for ${esc(def.name)}">${ICONS.calendar}</button></span>`;
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest?.('.own-cal-b');
  if (!b) return;
  const pick = b.parentElement.querySelector('.own-pick');
  // the picker opens on the value in the field
  const typed = readDate(document.getElementById(pick.dataset.for)?.value ?? '')?.key ?? '';
  pick.value = pick.type === 'month' ? typed.slice(0, 7) : typed.length === 10 ? typed : '';
  try { pick.showPicker(); } catch { pick.focus(); }
});
/** A day or month picked: written into its field in the format; in the details, taken at once. */
function pickedDate(pick) {
  const field = document.getElementById(pick.dataset.for);
  if (!field || !pick.value) return;
  const def = ownParams.def(field.closest('tr[data-name]')?.dataset.name ?? $('#fs-param')?.value ?? '');
  if (!def) return;
  field.value = valueText(def, pick.value);
  if (panel.contains(field)) commitOwnInput(field);
  else field.focus();
}

// ---------- the filter's Set value: one value on every matching Element ----------
const setForm = $('#f-set-form');
const matchingKeys = () => sceneItems().filter((e) => e.match).map((e) => e.key);

/** The form's parameter and value field (kept as they were when only the count changes). */
function renderSetForm() {
  const defs = ownParams.defs;
  const was = $('#fs-param')?.value;
  if (!defs.length) {
    $('#fs-body').innerHTML = '<p class="note">No own parameters yet: add one with + Add in the details of an element, or import a table.</p>';
  } else {
    const name = defs.some((d) => d.name === was) ? was : defs[0].name;
    $('#fs-body').innerHTML = '<div class="ctl-row fs-line">' +
      `<select id="fs-param" class="field" aria-label="Own parameter">${defs.map((d) => `<option${d.name === name ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select>` +
      `<span class="own-f">${ownField(ownParams.def(name), 'fs-in')}</span></div>` +
      '<div class="ctl-row"><button id="fs-go" type="submit" class="ghost"></button><button id="fs-clear" type="button" class="ghost"></button></div>';
  }
  setCount();
}
/** The count on the buttons: the elements the filter matches now. */
function setCount() {
  if (setForm.hidden) return;
  const n = sceneItems().reduce((k, e) => k + (e.match ? 1 : 0), 0);
  const go = $('#fs-go'), clear = $('#fs-clear');
  const words = n ? ownParams.words(matchingKeys()) : 'no element';
  if (go) { go.textContent = `Set on ${words}`; go.disabled = !n; }
  if (clear) { clear.textContent = `Clear on ${words}`; clear.disabled = !n; }
}
$('#f-set').addEventListener('click', (ev) => {
  const open = setForm.hidden;
  setForm.hidden = !open;
  ev.currentTarget.setAttribute('aria-expanded', String(open));
  if (open) { renderSetForm(); $('#fs-in')?.focus(); }
});
setForm.addEventListener('change', (ev) => {
  if (ev.target.matches('.own-pick')) { pickedDate(ev.target); return; }
  if (ev.target.id !== 'fs-param') return;
  renderSetForm();
  $('#fs-note').textContent = '';
});
setForm.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const def = ownParams.def($('#fs-param')?.value ?? '');
  const input = $('#fs-in');
  if (!def || !input) return;
  const say = (...a) => noteIn($('#fs-note'), ...a);
  if (!input.value.trim()) { say('Give a value (or Clear).', null, true); input.focus(); return; }
  // on those that match when it is taken: for one not in the list yet, when Add it is clicked
  if (!takeTyped(def, input.value, say, (v) => {
    setOwnOn(matchingKeys(), def.name, v, say);
    if (def.kind === 'number' && input.isConnected) input.value = U.exact(v);   // as it was read
  })) input.focus();
});
setForm.addEventListener('click', (ev) => {
  if (ev.target.closest('#fs-clear')) {
    const def = ownParams.def($('#fs-param')?.value ?? '');
    if (def) setOwnOn(matchingKeys(), def.name, null, (...a) => noteIn($('#fs-note'), ...a));
  } else if (ev.target.closest('#fs-import')) $('#oi-input').click();
});
function setOwnOn(keys, name, value, say) {
  const step = ownParams.set(keys, name, value);
  if (!step) { say(value == null ? `None of them has ${name}.` : `They all have this value already.`); return; }
  ownDone(step, keys, step.added != null, '', say);
}

// ---------- import: values from an Excel or CSV table (ownimport.js), a preview first ----------
const importCard = $('#own-import');
let importing = null;   // { name, plan, choices, done, step: what was imported, for Undo }
function closeImport() { importCard.hidden = true; importing = null; }
const isSheetFile = (f) => /\.(xlsx|csv)$/i.test(f.name);
$('#oi-input').addEventListener('change', (ev) => {
  const f = ev.target.files?.[0];
  ev.target.value = '';
  if (f) openImport(f);
});

// ---------- own parameters to another model: an Excel file (ownfile.js) ----------
/** The Elements, Parts and Areas in the scene, for the Values sheet. */
const sceneNow = () => [...elements, ...parts.byKey.values(), ...areaItems.all].map((e) => ({ key: e.key, id: e.d.id, uniqueId: e.d.uniqueId, file: models.length > 1 ? e.d.file : null }));
/** What a table of values can name: Elements (by key and IDs), Parts, Areas and Zones by key (a Part's IDs are its Element's), which Quantities writes as their Unique ID. */
const sceneIndexNow = () => sceneIndex([...elements.map((e) => ({ key: e.key, id: e.d.id, uniqueId: e.d.uniqueId, file: e.d.file })),
  ...[...parts.byKey.keys(), ...areaItems.byKey.keys(), ...zones.list.map((z) => zoneKey(z.id))].map((key) => ({ key, uniqueId: key }))]);
/** The Zones for the Zones sheet, and a Zone's key by its name (any case) when a file names it. */
const zonesNow = () => zones.list.map((z) => ({ key: zoneKey(z.id), name: z.name }));
const zoneKeyOf = (name) => { const z = zones.list.find((x) => fold(x.name) === fold(name)); return z ? zoneKey(z.id) : null; };
/** How many Elements, Parts, Areas and Zones in the scene have an own value. */
const valuedNow = () => ownParams.count(null, [...sceneNow().map((e) => e.key), ...zones.list.map((z) => zoneKey(z.id))]);
const valuedWord = (n) => {
  const more = [...(zones.list.length ? ['part', 'zone'] : []), ...(areaItems.size ? ['area'] : [])], last = more.pop();
  if (!last) return plural(n, 'element');
  return plural(n, `${['element', ...more].join(', ')} or ${last}`, `${['elements', ...more.map((w) => `${w}s`)].join(', ')} and ${last}s`);
};

function exportValuesBox() {
  const n = valuedNow();
  return `<label class="own-exp-v"><input type="checkbox" id="own-exp-values"${n ? '' : ' disabled'}>with the values of ${valuedWord(n)}</label>`;
}

/** Manage's Export to Excel: the definitions, and the values of the elements in the scene when asked. */
function exportOwn(values) {
  const n = ownParams.defs.length, k = values ? valuedNow() : 0;
  const sheets = paramsBook(ownParams, { title: ownInfo().document ?? '', elements: sceneNow(), values, zones: zonesNow() });
  const name = `${fileBase()}_own parameters.xlsx`;
  saveFile(new Blob([xlsx({ sheets })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name);
  ownNote(`Exported ${plural(n, 'own parameter')}${k ? ` and the values of ${valuedWord(k)}` : ''} to ${name}.`);
}

/** Why rows are unclear, by the ID of theirs that is not one element's alone (ownimport.js unclearBy): in words, how that comes, what would tell them apart. */
const UNCLEAR = {
  id: { what: 'an Element ID that more than one element has', how: ' (two files)', give: 'a Unique ID, or an Element key' },
  unique: { what: 'a Unique ID that more than one element has', how: ' (two versions of a file, or a link placed twice)', give: 'an Element key, as the Quantities file of every element has now' },
  key: { what: 'an Element key of another scene that more than one element here fits', how: '', give: 'the one from this scene' },
};
/** Said when some have several rows that differ (ownimport.js rowsDiffer). */
const twiceText = (n, what) => (n ? ` ${plural(n, what)} ${n === 1 ? 'is' : 'are'} in more than one row, with different values: the last row's are taken.` : '');
const unclearOf = (by) => Object.keys(UNCLEAR).filter((k) => by[k]).map((k) => ({ n: by[k], ...UNCLEAR[k] }));

function renderParamsImport() {
  const { plan, take, values, takeValues, done } = importing;
  let sum = `${plural(plan.defs.length, 'own parameter')} in the file.`;
  if (values) {
    sum += ` Values: ${plural(values.matched, 'row')} ${values.matched === 1 ? 'matches an element' : 'match elements'} of this model` +
      (values.notFound ? `, ${values.notFound} match none` : '') + (values.unclear ? `, ${values.unclear} unclear (${unclearOf(values.unclearBy).map((u) => u.what).join('; ')})` : '') + '.' + twiceText(values.twice, 'element');
    if (values.zones) {
      sum += ` Zones: ${plural(values.zones.matched, 'zone')} of this model by name` +
        (values.zones.notFound ? `, ${values.zones.notFound} not here` : '') + '.' + twiceText(values.zones.twice, 'zone');
    }
  }
  if (done) {
    $('#oi-body').innerHTML = `<p class="oi-sum">${esc(sum)}</p><p id="oi-note" class="own-note" role="status"></p>` +
      '<div class="ctl-row"><button type="button" class="ghost" data-oi="close">Close</button></div>';
    return;
  }
  const kindText = (d) => KIND_LABELS[d.kind] + (d.kind === 'number' && d.unit ? `, ${d.unit}` : '') +
    (d.kind === 'list' ? `, ${plural(d.list.length, 'value')}` : '') + (d.kind === 'date' ? `, ${dateFormat(d.format).label}` : '');
  const rows = plan.defs.map((d, i) => `<tr data-i="${i}"><td class="oi-c"><input type="checkbox" class="oi-take" aria-label="Take ${esc(d.file.name)}"` +
    `${take[i] ? ' checked' : ''}${d.action === 'skip' ? ' disabled' : ''}></td><th scope="row">${esc(d.file.name)}</th>` +
    `<td class="oi-kind">${esc(kindText(d.file))}</td><td class="oi-here">${esc(d.text)}</td></tr>`).join('');
  const taking = (i) => take[i] && plan.defs[i].action !== 'skip';
  const np = plan.defs.filter((d, i) => taking(i) && (d.action === 'new' || d.action === 'merge')).length;
  const nv = values && takeValues ? values.counts.reduce((n, c, i) => n + (taking(i) ? c : 0), 0) : 0;
  const go = np || nv ? `Import ${[np ? plural(np, 'parameter') : '', nv ? plural(nv, 'value') : ''].filter(Boolean).join(' and ')}` : 'Import';
  $('#oi-body').innerHTML = `<p class="oi-sum">${esc(sum)}</p>` +
    (plan.problems.length ? `<p class="own-note error">Left out: ${esc(plan.problems.join('; '))}.</p>` : '') +
    `<div class="oi-scroll"><table class="oi-cols oi-params"><thead><tr><th></th><th>Parameter</th><th>Kind</th><th>Here</th></tr></thead><tbody>${rows}</tbody></table></div>` +
    (values?.matched || values?.zones?.matched ? `<label class="oi-vals"><input type="checkbox" class="oi-values"${takeValues ? ' checked' : ''}>Take the values</label>` : '') +
    '<p id="oi-note" class="own-note" role="status"></p>' +
    `<div class="ctl-row"><button type="button" class="ghost" data-oi="go"${np || nv ? '' : ' disabled'}>${go}</button>` +
    '<button type="button" class="ghost" data-oi="close">Cancel</button></div>';
}

function goParams() {
  const { plan, take, takeValues, name } = importing;
  const r = applyParams(plan, take, { index: sceneIndexNow(), values: takeValues, zoneKeyOf }, ownParams, takenByFile, name);
  const said = (...a) => noteIn($('#oi-note'), ...a);
  const more = r.errors.map((e) => ` ${e}.`).join('');
  importing.done = true;
  renderImport();
  if (!r.step) { said(`Nothing changed: this model has these already.${more}`); return; }
  importing.step = r.step;
  ownDone(r.step, null, true, more, said);
}

async function openImport(file) {
  importing = null;
  importCard.hidden = false;
  $('#oi-file').textContent = file.name;
  $('#oi-body').innerHTML = `<p class="note">Reading ${esc(file.name)}…</p>`;
  let plan, params = null, as = '';
  try {
    const book = await readBook(file.name, new Uint8Array(await file.arrayBuffer()));
    if (book[0].as && !/^UTF/.test(book[0].as)) as = `Read as ${book[0].as}, as Excel writes a plain CSV: look whether the letters are right. `;
    // own parameters exported from a model, or a table of values
    params = readParamsBook(book);
    plan = params ? planParams(params, ownParams, takenByFile) : planImport(book[0].rows, sceneIndexNow(), ownParams, takenByFile);
  } catch (err) {
    console.warn(err);
    plan = { error: err?.message ?? String(err) };
  }
  if (plan.error) {
    $('#oi-body').innerHTML = `<p class="own-note error">${esc(plan.error)}.</p><div class="ctl-row"><button type="button" class="ghost" data-oi="close">Close</button></div>`;
    return;
  }
  if (params) {
    const values = previewValues(plan, sceneIndexNow(), ownParams, { zoneKeyOf });
    importing = { mode: 'params', name: file.name, plan, take: plan.defs.map((d) => d.action !== 'skip'), values, takeValues: !!(values?.matched || values?.zones?.matched), done: false };
  } else importing = { name: file.name, as, plan, choices: plan.columns.map((c) => ({ ...c })), done: false };
  renderImport();
}

/** What the preview says of a column of numbers (ownimport.js readsAs): cells that can't be read, or how those that could be thousands are read. */
function readsText(c, { unread, such, why, like }) {
  const itself = /\.csv$/i.test(importing.name) ? ', or import the Excel file (.xlsx) itself' : '';
  if (unread) return `${c.header}: ${plural(unread, 'value')} can’t be read, such as “${such}”: ${unread === 1 ? 'it stays' : 'they stay'} out. ${why}${itself && why !== 'Not a number' ? itself : ''}.`;
  const whole = U.exact(U.typed(like[0]).value * 1000);
  return `${c.header}: “${like[0]}” is read as ${like[1]}. If it is ${whole}, write ${whole}${itself}.`;
}
function renderImport() {
  if (importing.mode === 'params') { renderParamsImport(); return; }
  const { plan, choices, done } = importing;
  const m = plan.matched.length;
  let sum = `${importing.as}${plural(m, 'row')} ${m === 1 ? 'matches an element' : 'match elements'}.`;
  if (plan.notFound) sum += ` ${plural(plan.notFound, 'row')} ${plan.notFound === 1 ? 'matches' : 'match'} none.`;
  for (const { n, what, how, give } of unclearOf(plan.unclearBy)) sum += ` ${plural(n, 'row')} ${n === 1 ? 'has' : 'have'} ${what}${how}: give ${n === 1 ? 'it' : 'them'} ${give}.`;
  sum += twiceText(rowsDiffer(plan, choices.filter((c) => c.action !== 'skip')), 'element');
  if (done) {
    $('#oi-body').innerHTML = `<p class="oi-sum">${esc(sum)}</p><p id="oi-note" class="own-note" role="status"></p>` +
      '<div class="ctl-row"><button type="button" class="ghost" data-oi="close">Close</button></div>';
    return;
  }
  if (!m) {
    $('#oi-body').innerHTML = `<p class="oi-sum">${esc(sum)}</p><p class="note">The table needs the elements' Element key, Unique ID (GlobalId) or Element ID, as the Quantities file of every element has them.</p>` +
      '<div class="ctl-row"><button type="button" class="ghost" data-oi="close">Close</button></div>';
    return;
  }
  const defs = ownParams.defs;
  const rows = choices.map((c, i) => {
    const into = `<select class="field oi-into" aria-label="Into">` +
      `<option value="new"${c.action === 'new' ? ' selected' : ''}>New parameter</option>` +
      defs.map((d) => `<option value="=${esc(d.name)}"${c.action === 'existing' && c.name === d.name ? ' selected' : ''}>${esc(d.name)}</option>`).join('') +
      `<option value="skip"${c.action === 'skip' ? ' selected' : ''}>Leave out</option></select>`;
    let kind = '';
    if (c.action === 'new') {
      kind = `<select class="field oi-kind" aria-label="Kind">${KINDS.map((k) => `<option value="${k}"${k === c.kind ? ' selected' : ''}>${KIND_LABELS[k]}</option>`).join('')}</select>` +
        (c.kind === 'number' ? `<input class="field oi-unit" list="own-units" value="${esc(c.unit ?? '')}" placeholder="Unit" maxlength="12" autocomplete="off" aria-label="Unit">` : '') +
        (c.kind === 'date' ? `<select class="field oi-format" aria-label="Written as">${formatOptions(c.format)}</select>` : '');
    } else if (c.action === 'existing') {
      const d = ownParams.def(c.name);
      kind = `<span class="oi-why">${esc(KIND_LABELS[d.kind])}${d.unit ? `, ${esc(d.unit)}` : ''}${d.kind === 'date' ? `, ${esc(dateFormat(d.format).label)}` : ''}${d.kind === 'number' && U.unitScale(c.from, d.unit) !== 1 ? ` · ${U.unitScale(c.from, d.unit) == null ? `${esc(c.from)} can't be turned into it` : `turned from ${esc(c.from)}`}` : ''}</span>`;
    } else kind = `<span class="oi-why">${esc(c.reason ?? '')}</span>`;
    const name = c.action === 'new' ? `<input class="field oi-name" value="${esc(c.name)}" maxlength="60" autocomplete="off" aria-label="Name of the new parameter">` : '';
    return `<tr data-i="${i}"><th scope="row">${esc(c.header)}</th><td><div class="oi-f">${into}${name}</div></td><td><div class="oi-f">${kind}</div></td><td class="n"><span class="oi-num">${c.values}</span><span class="oi-vl"> ${c.values === 1 ? 'value' : 'values'}</span></td></tr>`;
  }).join('');
  const n = choices.reduce((k, c) => k + (c.action === 'skip' ? 0 : c.values), 0);
  $('#oi-body').innerHTML = `<p class="oi-sum">${esc(sum)} Empty cells leave values as they are.</p>` +
    (choices.length
      ? `<div class="oi-scroll"><table class="oi-cols"><thead><tr><th>Column</th><th>Into</th><th>Kind</th><th class="n">Values</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : '<p class="note">The table has no other columns to take values from.</p>') +
    choices.map((c) => [c, readsAs(plan, c)]).filter(([, r]) => r?.unread || r?.like).map(([c, r]) => `<p class="own-note oi-reads${r.unread ? ' error' : ''}">${esc(readsText(c, r))}</p>`).join('') +
    `${unitOptions()}<p id="oi-note" class="own-note" role="status"></p>` +
    `<div class="ctl-row"><button type="button" class="ghost" data-oi="go"${n ? '' : ' disabled'}>Import ${plural(n, 'value')}</button>` +
    '<button type="button" class="ghost" data-oi="close">Cancel</button></div>';
}

importCard.addEventListener('change', (ev) => {
  const t = ev.target, i = Number(t.closest('tr[data-i]')?.dataset.i);
  if (importing?.mode === 'params') {
    if (t.matches('.oi-take')) importing.take[i] = t.checked;
    else if (t.matches('.oi-values')) importing.takeValues = t.checked;
    renderImport();
    return;
  }
  const c = importing?.choices[i];
  if (!c) return;
  if (t.matches('.oi-name, .oi-unit')) t.defaultValue = t.value;   // taken: Esc goes back to it
  if (t.matches('.oi-into')) {
    if (t.value === 'skip') c.action = 'skip';
    else if (t.value === 'new') {
      const guess = importing.plan.columns[i];
      Object.assign(c, { action: 'new', kind: guess.action === 'new' ? guess.kind : 'text', unit: guess.action === 'new' ? guess.unit : '', format: guess.format });
      const free = ownParams.check(c.name, takenByFile);
      if (free.error) c.name = free.suggest ?? `${c.name} (own)`;
    } else {
      const d = ownParams.def(t.value.slice(1));
      Object.assign(c, { action: 'existing', name: d.name, kind: d.kind, unit: d.unit ?? '' });
    }
  } else if (t.matches('.oi-kind')) c.kind = t.value;
  else if (t.matches('.oi-format')) { c.format = t.value; return; }
  else if (t.matches('.oi-unit')) { c.unit = t.value.trim(); return; }
  else if (t.matches('.oi-name')) { c.name = t.value.trim(); return; }
  renderImport();
});
importCard.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-oi]');
  if (!b) return;
  if (b.dataset.oi === 'close') { closeImport(); return; }
  if (b.dataset.oi !== 'go' || !importing) return;
  if (importing.mode === 'params') { goParams(); return; }
  // the names typed but not yet left
  for (const el of importCard.querySelectorAll('.oi-name, .oi-unit')) {
    const c = importing.choices[Number(el.closest('tr[data-i]').dataset.i)];
    c[el.matches('.oi-name') ? 'name' : 'unit'] = el.value.trim();
  }
  const { plan, choices, name } = importing;
  const reads = new Map(choices.map((c) => [c.name, readsAs(plan, c)]));   // before they are taken: why some stay out
  const r = applyImport(plan, choices, ownParams, takenByFile, name);
  const said = (...a) => noteIn($('#oi-note'), ...a);
  let more = '';
  for (const c of r.columns) if (c.unread) { const such = reads.get(c.name)?.such; more += ` ${plural(c.unread, 'value')} in ${c.name} could not be read${such ? `, such as “${such}”` : ''}: left out.`; }
  for (const e of r.errors) more += ` ${e}.`;
  if (!r.step) {
    if (r.errors.length) { said(more.trim(), null, true); return; }
    importing.done = true;
    renderImport();
    said(`Nothing changed: the elements have these values already.${more}`);
    return;
  }
  importing.done = true;
  importing.step = r.step;
  renderImport();
  ownDone(r.step, null, true, more, said);
});
$('#oi-close').addEventListener('click', closeImport);

/**
 * What Filter, Colour by and Quantities read has other values (own ones, a mass): what the filter matches and the
 * colours first, then all of it drawn once, the table of Quantities with it. valuesStay: as selectionChanged's.
 */
function valuesChanged({ valuesStay = false } = {}) {
  const filtered = filterActive(filter), coloured = !!colourField();
  if (filtered) countMatches();
  if (coloured) colourElements();
  if (filtered || coloured) applyVisibility({ valuesStay }); else renderQtoSoon();
  if (coloured) renderLegend();
}

/**
 * Values or definitions changed: the search text of the Elements with keys (all: null), the
 * names offered, what the filter matches, Colour by and Quantities, the group, the Save note.
 */
function ownChanged(keys = null, defsChanged = false) {
  ownDirty = true;
  dated.clear();
  for (const e of keys ? keys.map((k) => byKey.get(k)).filter(Boolean) : [...elements, ...areaItems.all]) e.text = searchText(e.d);
  if (layered.size || parts.byKey.size) layerOwn();   // a Zone's or an Element's value reaches its Parts
  if (defsChanged) { refreshFilterData(); if (!setForm.hidden) renderSetForm(); }
  valuesChanged();
  renderMass();
  renderOwn();
  renderViews();
  if (zones.list.length) renderZones();   // what is in a Zone adds up otherwise now
}

/** A new name for an own parameter in what uses it: the filter, Colour by, Quantities, the Zones' Totals, saved views, clash checks. */
function renameEverywhere(from, to) {
  renameIn({ filter, colour, qto }, from, to);
  for (const v of views.list) if (renameIn(v.state, from, to)) views.dirty = true;
  if (clash.checks.eachFilter((f) => renameIn({ filter: f }, from, to))) clashesDirty = true;
  const picked = Object.keys(customColours).find((k) => fold(k) === fold(from));
  if (picked) { customColours[to] = customColours[picked]; delete customColours[picked]; rememberColours(); }
  const see = Object.keys(customTransparency).find((k) => fold(k) === fold(from));
  if (see) { customTransparency[to] = customTransparency[see]; delete customTransparency[see]; rememberTransparency(); }
  if (viewPicked && fold(viewPicked.field) === fold(from)) viewPicked.field = to;
  // the old name stays picked too (unlike a colour, a total missing is a number missing): another file
  // opened in this browser may have a parameter of it, and Mass is a total of its own besides
  if (totalsPicked.includes(from)) pickTotal(to, true);
  refreshFilterData();
  renderRules();
  $('#c-field').value = colour.field;
  renderViews();
}

/** A file came with the name of an own parameter: the own one takes another name. Words for the files' note. */
function resolveOwnClashes() {
  for (const def of ownParams.defs) {
    if (!takenByFile(def.name)) continue;
    const { suggest } = ownParams.check(def.name, takenByFile, ownParams.def(def.name));
    const r = ownParams.rename(def.name, suggest, takenByFile);
    if (!r.step) continue;
    renameEverywhere(r.step.from, r.step.to);
    ownChanged([], true);
    ownRenamed.push(`A file has a parameter “${r.step.from}”: your own one is now “${r.step.to}”.`);
  }
}
const takeOwnRenamed = () => { const t = ownRenamed.join(' '); ownRenamed = []; return t; };

/** For Colour by: a list's order, yes before no, dates as a range. */
function ownColourOpts(name) {
  const def = ownParams.def(name);
  if (!def) return { dates: onlyDates(name, countedItems()), text: isName(name) };
  return { text: def.kind !== 'number', order: def.kind === 'list' ? def.list : def.kind === 'yesno' ? ['Yes', 'No'] : null, dates: def.kind === 'date' ? dateScale(def) : null };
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
  $('#vis').hidden = !handMade && !active && !colour.scheme && !cuts.count && !look.focused;
  $('#vis-text').textContent = [
    look.focused && 'Clash: the rest as ghosts',
    active && `Filter: ${filterCount.n} of ${filterCount.all}${filterCount.unread ? `, ${filterCount.unread === 1 ? 'a rule' : `${filterCount.unread} rules`} can’t be read` : ''}`,
    colour.scheme && `Colour: ${resolveName(colour.field.trim())}`,
    v.isolated != null && `Isolated: ${n(v.isolated)}`,
    h && `Hidden: ${n(h)}`,
    look.ghostCube && v.offOnly && `Ghosts: ${n(v.offOnly)}`,
    cuts.count && `Cuts: ${cuts.count}`,
  ].filter(Boolean).join(' · ');
  $('#vis-cuts').hidden = !cuts.count;
  $('#vis-clash').hidden = !look.focused;
  $('#vis-ghost').setAttribute('aria-pressed', String(look.ghostCube));
  $('#vis-all').hidden = !handMade;
  $('#vis-undo').hidden = !handMade && !lookStepNow();
  $('#vis-undo').disabled = !lookStepNow();
}

/** Elements like e: the same element, type, family, category, level or file (with several files). */
const SCOPES = [
  { id: 'element', label: 'This element', like: (x, e) => x === e },
  { id: 'type', label: 'Same type', like: (x, e) => x.d.category === e.d.category && x.d.family === e.d.family && x.d.type === e.d.type },
  { id: 'family', label: 'Same family', like: (x, e) => x.d.category === e.d.category && x.d.family === e.d.family, when: (e) => !e.area },
  { id: 'category', label: 'Same category', like: (x, e) => x.d.category === e.d.category },
  { id: 'level', label: 'Same level', like: (x, e) => !!e.d.level && x.d.level === e.d.level, when: (e) => !!e.d.level },
  { id: 'file', label: 'Same file', like: (x, e) => x.model === e.model, when: () => models.length > 1 },
];
/** The elements (and Areas) like any of list: the elements themselves, or what shares a type, family, category, level or file with one of them. */
function alike(list, scope) {
  if (scope === 'element') return [...list];
  const { like } = SCOPES.find((s) => s.id === scope);
  return [...elements, ...areaItems.all].filter((x) => list.some((e) => like(x, e)));
}
const CUT_OPTIONS = [
  { id: 'plane', label: 'Add cut', title: 'A section plane on the clicked face; drag the arrow to move it' },
  { id: 'box', label: 'Box cut', title: 'A section box around this element, turned to fit it in plan; drag the arrows to resize it, the round arrow to turn it' },
];
/** Hide, Isolate or Cut on list (the Selection): Add cut on the face clicked last, Box cut around them all. */
function runScope(action, scope, list) {
  if (!list.length) return;
  if (action === 'cut') { if (scope === 'box') boxCut(list); else planeCut(selection.current ?? list[list.length - 1]); return; }
  const chosen = alike(list, scope);
  if (action === 'hide') hideElements(chosen); else isolateElements(chosen);
}

// ---------- Hide / Isolate: a bar at the clicked point (in the inspect sheet on phones) ----------
const pickBar = $('#pick'), pickDot = $('#pick-dot'), pickMenu = $('#pk-menu');
const pickAt = new THREE.Vector3();     // the clicked point, without the explode offset
const pickNdc = new THREE.Vector3();
let pickSize = null;

let pickNormal = null;                  // the clicked face's normal, towards the viewer
let pickAway = false;                   // the bubble put away while the right-click menu is open
/** The bar at where element e (of the Selection) was clicked, or at its middle. */
function showPick(e) {
  const at = selection.at(e);
  pickAt.copy(at ? at.point : e.center0);
  pickNormal = at?.normal ?? null;
  closePickMenu();
  pickBar.hidden = false;
  pickDot.hidden = false;
  pickSize = { w: pickBar.offsetWidth, h: pickBar.offsetHeight };
  placePick();
}
function hidePick() {
  pickAway = false;
  closePickMenu();
  pickBar.hidden = true;
  pickDot.hidden = true;
}

/**
 * Where the bar and dot may go, from the view's corner: the view, less the panels over it:
 * Properties (on the right; at the bottom on phones; folded away, its tab) and the panel on the
 * left (PCs, when the bar fits between them), each where it reaches down near y (the point's
 * height: the bar goes above it), and Quantities. tab: how far down the tab reaches, when it takes
 * some of it; else null.
 */
function freeArea(y = -Infinity) {
  const W = viewport.clientWidth, H = viewport.clientHeight, g = 8, v = viewport.getBoundingClientRect();
  const a = { l: g, t: g, r: W - g, b: H - g, tab: null };
  const near = (r) => y + v.top - (pickSize?.h ?? 0) - 24 < r.bottom;   // the bar, above the point, could meet it
  const p = panel.getBoundingClientRect(), tab = $('#props-tab').getBoundingClientRect();   // (no size: not drawn, hidden or folded away)
  if (tab.width && near(tab)) {
    a.r = Math.min(a.r, tab.left - v.left - g);
    a.tab = tab.bottom - v.top;
  }
  if (p.width) {
    if (p.left - v.left > W * 0.3) { if (near(p)) a.r = Math.min(a.r, p.left - v.left - g); } else a.b = Math.min(a.b, p.top - v.top - g);
  }
  if (!isPhone() && document.body.classList.contains('docked')) {
    const sd = $('#side').getBoundingClientRect(), l = sd.right - v.left + g;
    // no room for the bar between the two panels (a narrow screen): over the one on the left, not Properties
    if (near(sd) && a.r - l >= (pickSize?.w ?? 0)) a.l = Math.max(a.l, l);
  }
  if (!qtoEl.hidden) a.b = Math.min(a.b, qtoEl.getBoundingClientRect().top - v.top - g);
  return a;
}

/** Keeps the bar beside the clicked point as the camera moves; the dot only while the point is in view. */
function placePick() {
  const e = selection.current;
  if (pickBar.hidden || !e) return;
  pickNdc.copy(frames.drawn(e, pickAt)).project(camera);
  const W = viewport.clientWidth, H = viewport.clientHeight;
  const x = ((pickNdc.x + 1) / 2) * W, y = ((1 - pickNdc.y) / 2) * H;
  const a = freeArea(y), v = viewport.getBoundingClientRect();   // the dot and the bar are on the page; x, y from the view's corner
  const card = isPhone() && document.querySelector('#side > .card:not(#tools):not([hidden])');
  if (card) a.t = Math.max(a.t, card.getBoundingClientRect().bottom - v.top + 8);   // phones: nor over the open card (not freeArea's: a clash is fitted into what that leaves)
  const front = pickNdc.z < 1;
  const right = a.tab != null && y > a.tab + 8 ? W - 8 : a.r;   // the bar keeps clear of the tab; the dot, small, may be right below it
  const inside = front && x >= a.l && x <= right && y >= a.t && y <= a.b;
  pickDot.style.visibility = inside ? '' : 'hidden';
  if (inside) pickDot.style.transform = `translate(${x + v.left}px, ${y + v.top}px)`;
  if (!front || !pickSize.w) return;   // behind the camera, or the bar is not shown (phones)
  const { w, h } = pickSize;
  const px = Math.max(a.l, Math.min(x - w / 2, a.r - w));
  let py = y - h - 18;
  if (py < a.t) py = y + 18;
  py = Math.max(a.t, Math.min(py, a.b - h));
  pickBar.style.transform = `translate(${Math.round(px + v.left)}px, ${Math.round(py + v.top)}px)`;
}

/** The menu of a ▼ button: the Selection, or what shares a type, family, category, level or file with it. */
function openPickMenu(action, opener) {
  const list = selection.all;
  const verb = { hide: 'Hide', isolate: 'Isolate', cut: 'Cut' }[action];
  pickMenu.innerHTML = action === 'cut'
    ? CUT_OPTIONS.map((o) => `<button type="button" role="menuitem" data-scope="${o.id}" title="${esc(o.title)}"><span>${esc(o.label)}</span></button>`).join('')
    : SCOPES.filter((s) => !s.when || list.some(s.when)).map((s) => {
      const n = alike(list, s.id).length;
      // the value named when they all share it
      const values = new Set(list.map((e) => ({ type: e.d.type, family: e.d.family, category: e.d.category, level: e.d.level, file: e.model.name }[s.id])));
      const what = values.size === 1 ? [...values][0] : null;
      const label = s.id === 'element' && list.length > 1 ? 'These elements' : s.label;
      return `<button type="button" role="menuitem" data-scope="${s.id}" title="${esc(verb)}${what ? `: ${esc(what)}` : ''}">` +
        `<span>${esc(label)}</span><span class="n">${n}</span></button>`;
    }).join('');
  pickMenu.dataset.action = action;
  pickMenu.setAttribute('aria-label', `${verb}…`);
  for (const b of document.querySelectorAll('.pk-more')) b.setAttribute('aria-expanded', String(b === opener));
  pickMenu.hidden = false;
  // under the button, or above it when there is no room below; with room for neither under the top bar (a
  // phone held sideways), beside the bubble, or over the details' row; one taller than all the room scrolls
  const r = opener.closest('.pk-act, .split').getBoundingClientRect(), W = innerWidth, H = innerHeight;
  const minTop = isPhone() ? 8 : $('#head').getBoundingClientRect().bottom + 6;   // (upright it lies over the bar)
  pickMenu.style.maxHeight = `${H - 8 - minTop}px`;
  const mw = pickMenu.offsetWidth, mh = pickMenu.offsetHeight;
  let left = Math.max(8, Math.min(r.left, W - mw - 8)), top = r.bottom + 6 + mh <= H - 8 ? r.bottom + 6 : r.top - 6 - mh;
  if (top < minTop) {
    const by = opener.closest('#pick, .pactions').getBoundingClientRect();
    left = by.right + 6 + mw <= W - 8 ? by.right + 6 : Math.max(8, by.left - 6 - mw);
    top = Math.max(minTop, Math.min(r.top, H - 8 - mh));
  }
  pickMenu.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  pickMenu.querySelector('button')?.focus();
}
/** The right-click menu at (x, y): Zoom to, Hide and Isolate by what the Selection shares, Cut; Show all while something is hidden. */
function openContextMenu(x, y) {
  const list = selection.all;
  const scoped = (action) => SCOPES.filter((s) => !s.when || list.some(s.when)).map((s) =>
    `<button type="button" role="menuitem" data-act="${action}" data-scope="${s.id}"><span>${esc(s.id === 'element' && list.length > 1 ? 'These elements' : s.label)}</span>` +
    `<span class="n">${alike(list, s.id).length}</span></button>`).join('');
  const hidden = elements.some((e) => look.handHidden(e)) || areaItems.all.some((a) => look.handHidden(a));
  pickMenu.innerHTML = (list.length
    ? '<button type="button" role="menuitem" data-act="zoom" data-scope="zoom"><span>Zoom to</span></button>' +
      `<p class="pk-h">Hide</p>${scoped('hide')}<p class="pk-h">Isolate</p>${scoped('isolate')}<p class="pk-h">Cut</p>` +
      CUT_OPTIONS.map((o) => `<button type="button" role="menuitem" data-act="cut" data-scope="${o.id}" title="${esc(o.title)}"><span>${esc(o.label)}</span></button>`).join('')
    : '') +
    (hidden ? '<button type="button" role="menuitem" data-act="showall" data-scope="all"><span>Show all</span></button>' : '');
  if (!pickMenu.innerHTML) return;
  pickMenu.dataset.action = 'menu';
  pickMenu.setAttribute('aria-label', 'Selection');
  pickMenu.style.maxHeight = '';
  pickMenu.hidden = false;
  const mw = pickMenu.offsetWidth, mh = pickMenu.offsetHeight;
  pickMenu.style.transform = `translate(${Math.round(Math.max(8, Math.min(x, innerWidth - mw - 8)))}px, ${Math.round(Math.max(8, Math.min(y, innerHeight - mh - 8)))}px)`;
  pickMenu.querySelector('button')?.focus();
}
function closePickMenu(refocus = false) {
  if (pickMenu.hidden) return;
  const opener = document.querySelector('.pk-more[aria-expanded="true"]');
  pickMenu.hidden = true;
  for (const b of document.querySelectorAll('.pk-more')) b.setAttribute('aria-expanded', 'false');
  if (refocus) opener?.focus();
  // the right-click menu closed: the bubble back, where the element still selected was clicked
  if (pickAway) {
    pickAway = false;
    if (selection.current && clickModes.is(selectMode)) showPick(selection.current);
  }
}

function setupPick() {
  // the floating bar and the row in the inspect sheet share these handlers
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('.pk-main[data-act], .pk-more[data-act]');
    if (!b || !selection.size) return;
    if (b.classList.contains('pk-main')) runScope(b.dataset.act, b.dataset.act === 'cut' ? 'plane' : 'element', selection.all);
    else if (!pickMenu.hidden && b.getAttribute('aria-expanded') === 'true') closePickMenu();
    else openPickMenu(b.dataset.act, b);
  });
  $('#pk-close').addEventListener('click', () => select(null));
  pickMenu.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-scope]');
    const action = b?.dataset.act ?? pickMenu.dataset.action;   // the right-click menu's items say theirs
    if (!b || (action !== 'showall' && !selection.size)) return;
    closePickMenu();
    if (action === 'zoom') fit(selectionBox());
    else if (action === 'showall') showAll();
    else runScope(action, b.dataset.scope, selection.all);
  });
  // a right-click on the model (not the end of a right-drag that panned): the element under it
  // selected if it is not, and the menu at the pointer
  let rightDown = null;
  renderer.domElement.addEventListener('pointerdown', (ev) => { if (ev.button === 2) rightDown = [ev.clientX, ev.clientY]; });
  renderer.domElement.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    const moved = !rightDown || Math.hypot(ev.clientX - rightDown[0], ev.clientY - rightDown[1]) > 4;
    rightDown = null;
    if (moved || !model || !clickModes.is(selectMode)) return;
    const hit = elementAt(ev);
    if (hit && !selection.has(byObject.get(hit.obj))) select(hit.obj, hit.point, hit.normal);
    openContextMenu(ev.clientX, ev.clientY);
    // the menu alone: the bubble, with the same commands, away until it closes
    if (!pickMenu.hidden && !pickBar.hidden) { pickBar.hidden = true; pickDot.hidden = true; pickAway = true; }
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
  const shownItems = listOrder.filter((e) => e.match && inScene(e));
  // a Part by its key, named by its Zone: "Type · Zone 1"
  const items = shownItems.slice(0, LIST_LIMIT).map((e) =>
    `<li><button type="button" ${e.part || e.area ? `data-k="${esc(e.key)}"` : `data-i="${e.i}"`}${selection.has(e) ? ' aria-current="true"' : ''}${look.handHidden(e) ? ' class="off"' : ''}>` +
    `<span class="cat">${esc(e.d.category)}</span><span class="nm">${esc(isDwg(e.model.info) ? nameOf(e.d, 'dwg') : e.d.type || e.d.family || '')}${e.part ? ` · ${esc(e.d.zone || NO_ZONE)}` : e.area ? ` · ${esc(U.area(e.m.net))}${e.split ? ` · ${esc(e.d.zone || NO_ZONE)}` : ''}` : ''}</span>` +
    `<code>${esc(e.d.id)}</code></button></li>`);
  if (shownItems.length > LIST_LIMIT) {
    items.push(`<li class="more">…and ${shownItems.length - LIST_LIMIT} more. Narrow the filter to list them.</li>`);
  }
  if (!shownItems.length) items.push('<li class="more">No element matches.</li>');
  list.innerHTML = items.join('');
}

/** The element, Part or Area a button of the results list stands for. */
const listItem = (b) => (b.dataset.k ? byKey.get(b.dataset.k) : elements[Number(b.dataset.i)]);
function markListSelection() {
  for (const b of document.querySelectorAll('#f-list button[data-i], #f-list button[data-k]')) {
    if (selection.has(listItem(b))) b.setAttribute('aria-current', 'true');
    else b.removeAttribute('aria-current');
  }
}

/** Whether a facet is there to tick: File with several Files, Zone with Zones. */
const facetShown = (f) => (f.key === 'file' ? models.length > 1 : f.key === 'zone' ? !!zones.list.length : true);
/** What is unticked in a facet that isn't there any more counts for nothing: nobody could tick it again. */
function dropGoneTicks() {
  for (const f of FACETS) if (!facetShown(f)) filter.excluded[f.key].clear();
}
const zoneNames = new Map();   // a Zone's id -> its name, as the filters know it
const zonesGone = new Map();   // of those removed, for Undo: a Zone's id -> { name, picked: [{ of, had }] }, what was picked for it (pickedFor; of: null for this browser's)
const zonesOff = new Set();    // the ids of Zones that were unticked in the filter when they were removed
/** Zones renamed, removed (and Undo of that): what filters untick or ask for by their names goes with them, and the colours picked for them. */
function followZoneNames() {
  const off = filter.excluded.zone, here = new Set(zones.list.map((z) => z.id));
  // one removed: its tick and its colours with it, or another Zone given its name would be hidden, or have them
  for (const [id, name] of zoneNames) {
    if (here.has(id)) continue;
    if (off.delete(name)) zonesOff.add(id);
    zoneNames.delete(id);
    const picked = pickedFor('Zone').map((of, i) => ({ of: i ? of : null, had: takePicked(of, name) })).filter((x) => x.had);
    zonesGone.set(id, { name, picked });
    if (picked.length) pickedChanged(picked.map((x) => x.of));
  }
  const renamed = new Map();
  for (const z of zones.list) {
    const back = zonesGone.get(z.id), was = zoneNames.get(z.id) ?? back?.name;
    zonesGone.delete(z.id);
    if (back?.picked.length) {
      for (const { of, had } of back.picked) givePicked(of ?? pickedFor('Zone')[0], was, had);
      pickedChanged(back.picked.map((x) => x.of));
    }
    if (was != null && was !== z.name) { renameValueEverywhere('zone', was, z.name); renamed.set(was, z.name); }
    zoneNames.set(z.id, z.name);
  }
  if (renamed.size) renamePickedValues('Zone', renamed);
  for (const z of zones.list) if (zonesOff.delete(z.id)) off.add(z.name);   // back by Undo
}
/** Where colours and transparencies are picked for the values of field (colour.js takePicked): in this browser, first; in the View shown; in the saved ones. */
const pickedFor = (field) => [{ colours: (customColours[field] ??= {}), transparency: (customTransparency[field] ??= {}) },
  ...[viewPicked, ...views.list.map((v) => v.state.colour)].filter((c) => c && fold(c.field) === fold(field))];
/** What is picked in some of those changed. */
function pickedChanged(list) {
  rememberColours();
  rememberTransparency();
  if (views.list.some((v) => list.includes(v.state.colour))) views.dirty = true;
}
/** New names (old -> new) of values of field, a Zone's or a File's, in what is picked for them. */
function renamePickedValues(field, names) {
  const changed = pickedFor(field).filter((c) => renamePicked(c, names));
  if (changed.length) pickedChanged(changed);
}
/**
 * What was picked for the steps of a range when their names had numbers and dates written as the computer's region has them
 * ("1,500 – 2,000 kg"), kept in this browser or by the View shown: given to the steps as they are called now.
 */
function takeOldNames(s) {
  if (!s.nameNow) return;
  const field = colourField(), now = new Set(s.entries.flatMap((en) => en.names)), ofNow = ofView();
  const mine = { colours: customColours[field], transparency: customTransparency[field] };
  for (const picked of [mine, ofNow]) {
    const has = Object.keys({ ...picked?.colours, ...picked?.transparency });
    const names = has.filter((x) => !now.has(x)).map((x) => [x, s.nameNow(x)]).filter(([, to]) => to && !has.includes(to));
    if (names.length && renamePicked(picked, names) && picked === mine) { rememberColours(); rememberTransparency(); }
  }
}
/** A Zone's or a File's new name in the filter, the saved views' and the clash checks'. */
function renameValueEverywhere(facet, from, to) {
  if (renameValue(filter, facet, from, to)) renderRules();
  for (const v of views.list) if (renameValue(v.state.filter, facet, from, to)) views.dirty = true;
  if (clash.checks.eachFilter((f) => renameValue(f, facet, from, to))) clashesDirty = true;
}

function buildFacets() {
  const host = $('#f-facets');
  host.innerHTML = '';
  followZoneNames();
  dropGoneTicks();
  for (const f of FACETS) {
    if (!facetShown(f)) continue;
    const counts = new Map();
    for (const e of sceneItems()) for (const v of new Set(facetValues(e.d, f))) counts.set(v, (counts.get(v) ?? 0) + 1);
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
    const excluded = () => filter.excluded[f.key];   // (a View puts others in its place)
    const off = det.querySelector('.off');
    const sync = () => {
      for (const cb of det.querySelectorAll('input')) cb.checked = !excluded().has(cb.value);
      off.hidden = !excluded().size;
      off.textContent = `${excluded().size} off`;
    };
    det.addEventListener('change', (ev) => {
      const cb = ev.target;
      if (cb.checked) excluded().delete(cb.value); else excluded().add(cb.value);
      sync();
      applyFilter();
    });
    det.querySelector('[data-all]').onclick = () => { excluded().clear(); sync(); applyFilter(); };
    det.querySelector('[data-none]').onclick = () => { for (const v of values) excluded().add(v); sync(); applyFilter(); };
    det.sync = sync;
    sync();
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
      '<button type="button" class="icon r-del" title="Remove this rule" aria-label="Remove this rule">×</button>' +
      '<p class="note error r-unread" role="status" hidden></p>' +
      '<p class="note r-off" role="status" hidden>Densities are off: only a mass the file gives is found.</p>';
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

/** The results list made of these, in its order. */
function listInOrder(items) {
  listOrder = items.sort((a, b) =>
    byText(String(a.d.category), String(b.d.category)) ||
    byNumbers(String(a.d.type ?? ''), String(b.d.type ?? '')) ||
    (typeof a.d.id === 'number' && typeof b.d.id === 'number' ? a.d.id - b.d.id : byText(String(a.d.id), String(b.d.id))) ||
    // an Element's Parts after it, by Zone
    !!a.part - !!b.part || byNumbers(String(a.d.zone ?? ''), String(b.d.zone ?? '')));
}

/** Parameter names, the results list and the facets, from every element of every file. */
function refreshFilterData() {
  // parameter names for the rule autocomplete: every instance and type parameter, plus fields
  const names = new Set(Object.keys(FIELDS));
  if (models.length < 2) names.delete('File');
  if (!zones.list.length) names.delete('Zone');
  if (!elements.some((e) => e.d.volumeSource || e.d.noVolume)) names.delete('Volume source');
  if (!elements.some((e) => e.d.noSurface)) names.delete('Surface source');
  for (const e of [...elements, ...areaItems.all]) {
    for (const k of Object.keys(e.d.params ?? {})) names.add(k);
    for (const k of Object.keys(e.d.typeParams ?? {})) names.add(k);
  }
  // an own parameter may not take a file's name (every field counts, shown here or not)
  fileNames = new Set([...names, ...Object.keys(FIELDS)].map(fold));
  for (const def of ownParams.defs) names.add(def.name);
  const sorted = [...names].sort((a, b) => a.localeCompare(b));
  dated.clear();
  canonicalName.clear();
  knownNames.clear();
  for (const n of sorted) knownNames.add(n);
  for (const n of sorted) if (!canonicalName.has(n.toLocaleLowerCase())) canonicalName.set(n.toLocaleLowerCase(), n);
  renderDensities();
  $('#f-names').innerHTML = sorted.map((n) => `<option value="${esc(n)}"></option>`).join('');

  listInOrder([...allItems()]);
  buildFacets();
  $('#c-quick [data-field="File"]').hidden = models.length < 2;
  $('#c-quick [data-field="Zone"]').hidden = !zones.list.length;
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
    const b = ev.target.closest('button[data-i], button[data-k]');
    if (!b) return;
    const e = listItem(b);
    if (!e) return;
    const how = clickHow(ev);   // Ctrl+click adds, Shift+click takes out: the camera stays
    if (how !== 'remove' && look.handHidden(e)) revealElements([e]);   // picked from the list: show it again
    select(e.obj, null, null, how);
    if (how === 'only') fit(e.obj);
  });
  $('#f-copy').addEventListener('click', (ev) => {
    const btn = ev.currentTarget;
    copyRevitIds(btn, btn, sceneItems().filter((e) => e.match), 'Copy filtered IDs');
  });
  applyFilter();
}

// ---------- tools ----------
// opening the Measure panel starts measuring; closing it stops
const PANEL_HOOKS = {
  files: (open) => { if (open) markTreeSelection(); },
  clashes: (open) => clash.opened(open),
  measure: (open) => (open ? clickModes.start(measureMode) : clickModes.end(measureMode)),
  areas: (open) => areaCard.opened(open),
  qto: (open) => qtoOpened(open),
};
function setPanel(button, section, open) {
  const was = !section.hidden;
  section.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  if (was !== open) PANEL_HOOKS[section.id]?.(open);
}
/** Whether a card may open: it leaves a drawing, or Edit box, alone, or the reader lets that go. Measure and Areas take the clicks; one drawn on an Area is in that card, which another takes the place of (closed by hand: closeCard). */
function makesRoom(section) {
  if (!(clickModes.is(sketchMode) || clickModes.is(boxEditMode)) || !section.hidden) return true;
  const inAreas = zoneForm?.goal?.card === '#areas', docked = section !== qtoEl || onePanel();
  return !(section.id === 'measure' || section.id === 'areas' || (inAreas && docked)) || clickModes.makeRoom();
}
function togglePanel(button, section, open) {
  if (open && !makesRoom(section)) return;
  if (open) stretched('--sheet-tall', null);   // it is not opened under the details
  // one tool panel at a time in the dock (Quantities, along the bottom, apart); phones: one of any
  if (open) {
    const phone = onePanel();
    for (const b of document.querySelectorAll('.tool[aria-controls]')) {
      if (b === button) continue;
      const other = document.getElementById(b.getAttribute('aria-controls'));
      if (other && (phone || (other.parentElement === section.parentElement && other !== qtoEl))) setPanel(b, other, false);
    }
  }
  setPanel(button, section, open);
}
/**
 * A card closed by hand, with its × or its button on the rail: what clicks on the model do from it (a sketch
 * drawn, on an Area too, + Split's points picked, Edit box) ends as well, unless the reader keeps the lines
 * drawn or the box changed; then the card stays open.
 */
function closeCard(button, section) {
  const itsModes = { zones: [sketchMode, zonePickMode, boxEditMode], areas: [sketchMode] }[section.id];
  if (itsModes?.some((m) => clickModes.is(m)) && !clickModes.makeRoom()) return;
  togglePanel(button, section, false);
}

// the dock: open while a card shows in it (the 3D view makes room); its width dragged at its edge, kept in this browser
const DOCK_KEY = 'rte-dock-w';
function setupDock() {
  const side = $('#side'), grip = $('#dock-grip');
  const docked = () => document.body.classList.toggle('docked', !!side.querySelector(':scope > .card:not(#tools):not([hidden])'));
  new MutationObserver(docked).observe(side, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  docked();
  const set = (w, save) => {
    const px = Math.round(Math.max(260, Math.min(w, Math.max(260, innerWidth * 0.5))));
    document.body.style.setProperty('--dock-w', `${px}px`);
    if (save) try { localStorage.setItem(DOCK_KEY, String(px)); } catch { /* storage blocked */ }
  };
  try { const v = Number(localStorage.getItem(DOCK_KEY)); if (v > 0) set(v, false); } catch { /* storage blocked */ }
  let from = null;
  grip.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    from = { x: ev.clientX, w: side.offsetWidth };
    grip.setPointerCapture(ev.pointerId);
    grip.classList.add('dragging');
    ev.preventDefault();
  });
  grip.addEventListener('pointermove', (ev) => { if (from) set(from.w + ev.clientX - from.x, false); });
  const end = () => {
    if (!from) return;
    from = null;
    grip.classList.remove('dragging');
    set(side.offsetWidth, true);
  };
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
}

// ---------- cuts ----------
/** Add cut: a plane on the clicked face that keeps what is behind it; from the list, a plan cut through the middle. */
function planeCut(e) {
  const size = THREE.MathUtils.clamp(e.box0.getSize(new THREE.Vector3()).length() * 1.2, 1, modelRadius * 1.5);
  if (pickNormal) {
    const item = cuts.addPlane(frames.drawn(e, pickAt), snapNormal(pickNormal).negate(), size);
    cuts.setOffset(item, 0, true);   // on the face: it clips 1 mm past it, so the face stays drawn
  } else {
    cuts.addPlane(frames.drawn(e, e.center0), new THREE.Vector3(0, -1, 0), size);
  }
}

/** Box cut: a section box a little bigger than the elements, and the view fitted to it. */
function boxCut(list) {
  const { box, angle } = fittedBox(list);
  box.expandByScalar(Math.max(box.getSize(new THREE.Vector3()).length() * 0.05, 0.05));
  cuts.setBox(box, angle);
  fit(cuts.boxBounds());
}

/**
 * The box around elements where they are drawn now, turned about the vertical to fit them the
 * tightest in plan (a skewed beam or wall, a bridge deck). Elements that a box square to the
 * axes fits nearly as well (a column, a round pier) get that one: { box (in the turned frame), angle }.
 */
const TURN_GAIN = 0.97;   // turn only when the box's plan gets at least 3% smaller
function fittedBox(list) {
  const square = { box: new THREE.Box3(), angle: 0 };
  for (const e of list) square.box.union(drawnBox(e));
  const meshes = list.flatMap(pieces);
  let n = 0;
  for (const m of meshes) n += m.geometry.attributes.position.count;
  if (n < 3) return square;
  const world = new Float64Array(n * 3), plan = new Float64Array(n * 2);
  const v = new THREE.Vector3();
  let k = 0;
  for (const m of meshes) {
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

/** A field whose text can't be read, in red. */
const markUnread = (field, bad) => { if (bad) field.setAttribute('aria-invalid', 'true'); else field.removeAttribute('aria-invalid'); };
/** A turn being typed into field: tool's box (the cuts', or Edit box's) turned to it as soon as it is an angle; one that is refused is said in note. */
function turnTyped(field, tool, note) {
  const deg = U.readAngle(field.value), bad = deg == null && field.value.trim() !== '';
  markUnread(field, bad);
  noteIn(note, bad ? U.refused('angle', field.value, '') : '', null, bad);
  if (deg != null) tool.setBoxAngle(THREE.MathUtils.degToRad(deg));
}
/** Then taken (Enter, or the field left): it shows the turn as it was read, or what is no angle is said. */
function turnTaken(field, tool, note) {
  const text = field.value.trim();
  if (text && U.readAngle(text) == null) noteIn(note, U.refused('angle', text, 'Type the turn in degrees, as 12.5.'), null, true);
  else if (tool.box) field.value = degrees(tool.box.angle);
}
/** The arrow keys in it: a degree on or back. */
function turnKeys(ev) {
  const by = { ArrowUp: 1, ArrowDown: -1 }[ev.key], now = U.readAngle(ev.target.value);
  if (!by || now == null) return;
  ev.preventDefault();
  ev.target.value = U.written(now + by, 3, true);
  ev.target.dispatchEvent(new Event('input', { bubbles: true }));
}

/** A turn (radians) in degrees for the box's turn field, up to 3 decimals. */
const degrees = (a) => U.written(THREE.MathUtils.radToDeg(a), 3, true);

let cutsKey = '', cutsBefore = 0;
let cutTyped = null;   // the slider or the turn field being changed by hand now: it is not written over
function renderCuts() {
  invalidate(2);
  const size = $('#z-new-size');   // + Box's form
  if (size) size.textContent = cuts.box ? boxSize(cuts.box) : 'none, it was removed';
  const list = $('#cut-list'), n = cuts.count;
  // the Cuts panel opens when a cut is made while no other panel is open, and closes when the last goes
  if (n !== cutsBefore) {
    if (n > cutsBefore && !document.querySelector('#side > .card:not(#tools):not([hidden])')) togglePanel($('#tb-cuts'), $('#cuts'), true);
    else if (!n && !$('#cuts').hidden) togglePanel($('#tb-cuts'), $('#cuts'), false);
    cutsBefore = n;
    for (const [sel, show] of [['#cut-count', n], ['#tb-cuts-n', n], ['#cut-clear', n], ['#cut-list', n], ['#cut-empty', !n]]) $(sel).hidden = !show;
    $('#tb-cuts-n').textContent = String(n);
    renderVisibility();   // the top bar: how many, and Remove cuts
  }
  const key = cuts.items.map((i) => i.id).join(',') + (cuts.box ? ',box' : '');
  const range = Math.ceil(Math.max(modelRadius * 2, 1));   // whole metres: the 0.01 m steps count from it
  if (key !== cutsKey) {
    cutsKey = key;
    $('#cut-note').textContent = '';
    list.innerHTML = cuts.items.map((item, n) =>
      `<li data-id="${item.id}"><span class="cl">Cut ${n + 1}</span>` +
      `<input type="range" min="${-range}" max="${range}" step="0.01" value="${item.offset}" aria-label="Move cut ${n + 1}">` +
      `<output></output><button type="button" class="ghost" data-a="flip" title="Keep the other side">Flip</button>` +
      `<button type="button" class="icon" data-a="remove" title="Remove this cut" aria-label="Remove cut ${n + 1}">×</button></li>`).join('') +
      (cuts.box ? '<li data-id="box"><span class="cl">Box</span>' +
        '<label class="turn" title="Turn the box about the vertical, anticlockwise seen from above. Or drag the round arrow on its top corner; the straight arrows resize it: a side dragged goes to a corner or a face square to it under the pointer, or a zone\'s side, when it comes near (Shift: freely); an arrow clicked asks how far to move its side.">' +
        `${ICONS.turn}<input inputmode="decimal" autocomplete="off" data-turn aria-label="Turn the section box, degrees"><span>°</span></label>` +
        '<button type="button" class="ghost" data-a="fit">Zoom to</button>' +
        '<button type="button" class="icon" data-a="remove" title="Remove the section box" aria-label="Remove the section box">×</button></li>' : '');
  }
  for (const item of cuts.items) {
    const li = list.querySelector(`li[data-id="${item.id}"]`);
    const input = li.querySelector('input');
    if (cutTyped !== input) input.value = String(item.offset);
    // out + and in −, as by the pointer when its arrow is dragged
    li.querySelector('output').textContent = `${item.offset <= 0 ? '+' : '−'}${U.len(Math.abs(item.offset))}`;
  }
  if (cuts.box) {
    const turn = list.querySelector('li[data-id="box"] input');
    if (cutTyped !== turn) turn.value = degrees(cuts.box.angle);
  }
  $('#cut-count').textContent = n ? `${n}` : '';
}

function setupCuts() {
  const list = $('#cut-list');
  const itemOf = (li) => (li.dataset.id === 'box' ? cuts.box : cuts.items.find((i) => String(i.id) === li.dataset.id));
  list.addEventListener('input', (ev) => {
    const li = ev.target.closest('li');
    const item = li && itemOf(li);
    cutTyped = ev.target;
    if (item?.kind === 'plane') cuts.setOffset(item, Number(ev.target.value));
    else if (item?.kind === 'box') turnTyped(ev.target, cuts, $('#cut-note'));
    cutTyped = null;
  });
  list.addEventListener('change', (ev) => { if (ev.target.matches('[data-turn]')) turnTaken(ev.target, cuts, $('#cut-note')); });
  list.addEventListener('keydown', (ev) => { if (ev.target.matches('[data-turn]')) turnKeys(ev); });
  list.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-a]');
    const item = b && itemOf(b.closest('li'));
    if (!item) return;
    if (b.dataset.a === 'remove') cuts.remove(item);
    else if (b.dataset.a === 'flip') cuts.flip(item);
    else if (b.dataset.a === 'fit') fit(cuts.boxBounds());
  });
  $('#cut-clear').addEventListener('click', () => cuts.clear());
  $('#vis-cuts').addEventListener('click', () => cuts.clear());
  $('#vis-clash').addEventListener('click', () => clash.leave());
  $('#cut-close').addEventListener('click', () => togglePanel($('#tb-cuts'), $('#cuts'), false));
}

// ---------- measure ----------
const mState = { mode: 'distance', active: false, first: null, note: '' };
const MEASURE_NOTES = {
  distance: 'Click two points. A corner within a few pixels is snapped to.',
  distance2: 'Click the second point. Esc starts again.',
  laser: 'Click a surface: the laser measures along it to its edges or to the first element standing in the way, through the element (thickness) and out to the next surface.',
  point: 'Click a point for its coordinates: survey (East, North) when the scene has them, else the first file\'s own.',
};

/** The Measure Click mode: on while the Measure card is open (another mode closes the card). */
const measureMode = {
  name: 'measure',
  start() {
    mState.active = true;
    mState.first = null;
    mState.note = '';
    viewport.classList.add('measuring');
    syncMeasure();
  },
  end() {
    mState.active = false;
    mState.first = null;
    measure?.preview(null);
    viewport.classList.remove('measuring');
    syncMeasure();
    togglePanel($('#tb-measure'), $('#measure'), false);
  },
  click(ev) { if (measure) measureClick(ev); },
  hover(ev, onHandle) {
    if (!measure) return;
    const s = onHandle ? null : surfaceAt(ev);
    measure.preview(s?.anchor ?? null, s?.snapped, mState.first);
    invalidate();
  },
  leave() {
    if (!measure) return;
    measure.preview(null);
    invalidate();
  },
  escape: () => escapeMeasuring(),
};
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
const LASER_LIFT = 0.01;   // m above the clicked face: the ray along it that other elements stop
const LASER_PAST = 1;      // m past the edge of a rounded face that the laser goes straight on before it looks for the top again
const LASER_NOSE = 0.3;    // m: the element ends at what hangs there when no more of it than this goes on past it (a nose, a drip)
const LASER_EDGE = 1;      // m: what hangs from an underside or stands on a face at the element's edge, no wider and no deeper than this (a fascia, an edge beam, a parapet), is measured with it
const TOUCH = 0.002;       // m: bodies of an element this near to each other touch (as unite has it)
const LEVEL = Math.cos((15 * Math.PI) / 180);   // an underside about as level as this ends at a web (laserStop); that of stairs slopes more
const KERB = [0.03, 0.5];  // m: how high a kerb on a deck's edge is (a parapet there, up to LASER_EDGE), what is higher on a face stops the laser, and
const RIM = 0.08;          // m: how wide it is at least, and how thick the deck under it (laserOver)
const LASER_SKIN = 0.001;  // m under it: another that comes up to the face stops it too (a column in a wall), one cast deeper in doesn't

/** The triangle corners of several meshes in world space as one, for faceUnder (three reused vectors): a face may be in several materials, a mesh each. */
function meshCorners(meshes) {
  const parts = [], tmp = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let count = 0, vertices = 0;
  for (const { geometry: { attributes: { position }, index }, matrixWorld } of meshes) {
    parts.push({ position, index, matrixWorld, from: count, first: vertices });
    count += index ? index.count : position.count;
    vertices += position.count;
  }
  const all = new Uint32Array(count);
  for (const { index, from, first } of parts) for (let i = from, to = from + (index ? index.count : 0); i < to; i++) all[i] = first + index.array[i - from];
  for (const { position, index, from, first } of parts) if (!index) for (let i = 0; i < position.count; i++) all[from + i] = first + i;
  let k = 0;
  return {
    count, index: all, vertices,
    at: (i) => {
      while (i < parts[k].from) k--;
      while (parts[k + 1] && i >= parts[k + 1].from) k++;
      const { position, matrixWorld, first } = parts[k];
      return tmp[i % 3].fromBufferAttribute(position, all[i] - first).applyMatrix4(matrixWorld);
    },
  };
}

/**
 * 3-axis laser from a clicked surface, square to that surface and to the element:
 * - along it, both ways in two directions, to where it ends. On a floor, deck or footing:
 *   along the face's nearest long side and straight across from it (faceEdgeDirection: a skewed
 *   footing along its own sides, not the project grid; a road along the road, near a slanted end
 *   too); on a wall: along it and up it. These rays run half way into the element, so they leave
 *   it at its edges and don't graze small steps on the face, and curved faces don't end them
 *   early; what is cast in it (bars, a pipe) doesn't either. Where the face goes on past such an
 *   edge, a deck over its web, so do they (laserOver). An underside ends at a web that hangs
 *   from it (laserStop), a top at a wall of the element that stands on it, and the length of a wall at another one (wallOut). On a top that is a little rounded
 *   they follow it (laserWay). A cut ends them where it cuts. Rays just above the face
 *   (LASER_LIFT) and just under it stop each one sooner at another element standing in the way,
 *   as a laser on the surface would (a wall on a footing): to the element's own edges only where
 *   nothing stands on it, so with it isolated, all the way. Shown as one total each: length,
 *   width or height.
 * - through the element: its thickness there, through all of its bodies that touch (throughOf);
 * - straight out: the clear distance to the next surface in front.
 */
/**
 * The laser runs with the model put back as built (no explode offsets): what it hits and how
 * far, then as when nothing is exploded. Only the clicked copy moves; what is drawn (the
 * batches) stays exploded.
 */
function laser(s) {
  frames.asBuilt(elements, () => laserAsBuilt({ e: s.e, mesh: s.mesh, P: frames.built(s.e, s.hit), n: s.normal.clone().normalize() }));
}

/** The first face of one Element that a ray meets, whatever else is in or on it, cut away or not: a raycaster's hit, or null. */
function hitOf(e, from, dir) {
  raycaster.set(from, dir);
  return raycaster.intersectObject(e.obj, true).find((h) => h.face && h.distance >= 1e-4) ?? null;
}

/**
 * How far an element goes on from a point on its face, the way into it (dir): through bodies of it that touch or go into each other as if they were one.
 * { distance, point }, or null. A hollow ends it. One that is not closed there: to the first face met.
 */
function throughOf(e, from, dir) {
  const first = hitOf(e, from, dir);
  if (!first) return null;
  const back = e.box0.min.distanceTo(e.box0.max) + from.distanceTo(e.box0.getCenter(new THREE.Vector3())), N = new THREE.Vector3();
  /** Where the element ends past `from`, the faces counted in and out from outside it; null when they don't add up. again: two faces at one place, as where the line goes through the edge between two triangles. */
  const endOf = (aside) => {
    raycaster.set(from.clone().add(aside).addScaledVector(dir, -back), dir);
    const hits = raycaster.intersectObject(e.obj, true).filter((h) => h.face).map((h) => ({ d: h.distance - back, way: N.copy(h.face.normal).transformDirection(h.object.matrixWorld).dot(dir) < 0 ? 1 : -1 }));
    let depth = 0, end = null, again = false;
    for (const [i, { d, way }] of hits.entries()) {
      if (i && way === hits[i - 1].way && d - hits[i - 1].d < 1e-6) again = true;
      const was = depth;
      depth += way;
      if (end != null && d - end > TOUCH) break;
      if (!was) end = null; else if (!depth && d > 1e-4) end = d;
    }
    return { end: depth && end == null ? null : end, again };
  };
  let { end, again } = endOf(N.clone().set(0, 0, 0));
  if (again) {   // a hair beside it each triangle is met once
    const a = new THREE.Vector3().crossVectors(dir, Math.abs(dir.x) < 0.6 ? REVIT_AXES.X : REVIT_AXES.Z).normalize(), b = new THREE.Vector3().crossVectors(dir, a);
    for (const [x, y] of [[1.3, 0.7], [-1.3, -0.7], [-0.7, 1.3], [0.7, -1.3]]) {
      ({ end, again } = endOf(a.clone().multiplyScalar(x * 1e-4).addScaledVector(b, y * 1e-4)));
      if (end != null) break;
    }
  }
  if (end == null || end <= first.distance + 1e-3) return first;
  // where the line itself meets that face
  const last = hitOf(e, from.clone().addScaledVector(dir, end - 1e-3), dir), d = last && last.distance < TOUCH ? end - 1e-3 + last.distance : end;
  return { distance: d, point: from.clone().addScaledVector(dir, d) };
}

/**
 * Lasers taken again from where they were clicked, a File having moved: what stood in their way,
 * or across from them, may be elsewhere now. One whose face isn't there to click (hidden, cut
 * away, saved before its direction was kept) stays as it was.
 */
function retakeLasers(items) {
  if (!items.length) return;
  frames.asBuilt(elements, () => {
    for (const item of items) {
      const [{ e, local }] = item.anchors, n = item.info?.n && new THREE.Vector3().fromArray(item.info.n), at = measure.items.indexOf(item);
      if (!e || !n || look.of(e) !== 'shown' || !cuts.isKept(frames.drawn(e, local))) continue;
      const hit = hitOf(e, local.clone().addScaledVector(n, LASER_LIFT), n.clone().negate());
      if (!hit || Math.abs(hit.distance - LASER_LIFT) > 1e-3 || !laserAsBuilt({ e, mesh: hit.object, P: local.clone(), n })) continue;
      measure.replace(item, measure.items.at(-1));
    }
  });
  renderMeasures();
}

/**
 * One way of the laser along a face, from P: { d: how far, to: the point there, cut: whether a cut
 * ends it, bent: whether it followed the face }; null when the element has no end that way.
 *   straight(from, dir, m, far)   how far a straight line on the face (m: its normal there) goes
 *                                 before a cut or another element, at most far, and whether that
 *                                 is a cut: { d, cut }; Infinity when nothing is in the way
 * It is one straight line, half way into the element to where it leaves it. On a face that is a
 * little rounded (faceUnder: not flat) that would come out of the top or the bottom: there it goes
 * along the face to near its edge, and only from there straight on, under a kerb or past a joint;
 * where the element goes on for more than LASER_PAST, on from its top there. A flat piece of such a top (a
 * short one between two joints) is followed as well. Where the face goes on over the side that the line came
 * out of (a deck over its web), so does the line (laserOver): it is the clicked face that is measured.
 */
function laserWay(e, P, n, way, face, thickness, straight, follow = !!face && !face.flat) {
  let from = P, dir = way, m = n, inset = thickness != null ? thickness / 2 : 0.001, gone = 0;
  const point = (d) => from.clone().addScaledVector(dir, d), done = (d, cut = false) => ({ d: gone + d, to: point(d), cut, bent: follow });
  for (let joints = 0; ; joints++) {
    let left = 0, top = null, went = 0;   // what of the face is ahead of where the straight line starts; the face along it, and how far on it that is
    if (follow) {
      top = alongFace(face, dir);
      const { pieces, length } = top;
      left = Math.min(length, 2 * inset);   // (an end that leans is met half way down)
      let go = went = length - left;
      for (const x of pieces) {
        ({ from, dir } = x);
        m = n.clone().addScaledVector(dir, -n.dot(dir)).normalize();
        const d = Math.min(x.d, go), stop = straight(from, dir, m, d);
        if (stop.d < d) return done(stop.d, stop.cut);
        gone += d;
        go -= d;
        if (d < x.d) { from = point(d); break; }
      }
      // how thick it is here (from a little way in: the pieces are within a millimetre of the face, on either side)
      if (gone) inset = ((hitOf(e, from.clone().addScaledVector(m, -0.002), m.clone().negate())?.distance ?? 2 * inset - 0.002) + 0.002) / 2;
    }
    // half way in: square to the face; followed, straight down, as the ends of what rises and falls are upright
    const down = follow ? REVIT_AXES.Z.clone().multiplyScalar(-Math.sign(m.dot(REVIT_AXES.Z))) : m.clone().negate();
    const inside = from.clone().addScaledVector(down, inset);
    let hit = hitOf(e, inside, dir), far = hit?.distance;
    if (face && !hit) {   // it may start on a side itself, which it then doesn't meet (a web just there)
      const side = hitOf(e, inside.addScaledVector(dir, -0.001), dir);
      if (side?.distance <= 0.002) { hit = side; far = 0; }
    }
    if (!hit && !left) return null;
    if (face && hit) {
      top ??= alongFace(face, dir);
      ({ hit, far, inset } = laserOver(e, n, face, top, went, follow, { hit, far, inset, dir }));
      if (!far && !left) return null;   // clicked on the element's edge
    }
    // out of the top or the bottom: no end
    const out = hit && Math.abs(hit.face.normal.clone().transformDirection(hit.object.matrixWorld).dot(dir)) < 0.5;
    // a flat piece of a rounded top: the line went on past it and came out, or is no longer at the top's level where it ends
    if (!follow && face && hit && far > top.length + inset) {
      const end = point(far - 0.005), there = out ? null : face.on(end, 1.5 * inset);
      if (out || (there && there.p.distanceTo(end) > LASER_LIFT)) return laserWay(e, P, n, way, face, thickness, straight, true);
    }
    // the ray met the face's own edge, or missed it: that edge
    const edge = far === undefined || (follow && Math.abs(far - left) < inset / 5) ? left : far;
    // it goes on past a joint or under a kerb: on from its top there, about level with the face here (a surface it lies on is a whole thickness lower)
    let next = null;
    if (follow && hit && joints < 1000) for (let past = LASER_PAST; !next && left + past < edge; past *= 2) {
      const on = face.on(point(left + past), 1.5 * inset);
      if (on) next = { d: left + past, on };
    }
    const ends = next?.d ?? edge, stop = straight(from, dir, m, ends);
    if (stop.d <= ends) return done(stop.d, stop.cut);
    if (!next) return done(edge);
    gone += next.d;
    face = next.on;
    from = face.p;
    dir = dir.clone().addScaledVector(n, -dir.dot(n)).normalize();
    m = n;
  }
}

/** The place d metres on along a face (top: alongFace's), no farther than its end: the point there and the way it goes on. */
function placeOn({ pieces }, d) {
  let i = 0;
  for (; i < pieces.length - 1 && d > pieces[i].d; i++) d -= pieces[i].d;
  const { from, dir, d: most } = pieces[i];
  return { at: from.clone().addScaledVector(dir, Math.min(d, most)), dir };
}

/**
 * Where the element ends along a face, the line inside having come out of it (line: { hit, far: so many
 * metres on, inset: so deep under the face, dir }). There, when the face ends at the side it came out of: an
 * end that leans is met half way down, its upper edge chamfered or not. When the face goes on over that side,
 * over an overhang: on from there, half way into what is over it, until it is out of the end. top, went: the
 * face from P on (alongFace's), and how far along it the line started. Returns the line's last
 * { hit, far, inset }; hit null when it can't be followed: far is the face's own edge.
 */
function laserOver(e, n, face, top, went, follow, { hit, far, inset, dir }) {
  if (!top.pieces.length) return { hit, far, inset };   // clicked on its edge: no face that way
  const reach = top.length - went;
  /** The face x metres on from where the line started, its normal there and the way into it (as laserWay's). */
  const faceAt = (x) => {
    const place = placeOn(top, went + x), m = n.clone().addScaledVector(place.dir, -n.dot(place.dir)).normalize();
    return { ...place, m, down: follow ? REVIT_AXES.Z.clone().multiplyScalar(-Math.sign(m.dot(REVIT_AXES.Z))) : m.clone().negate() };
  };
  /** What is under a point of the face. */
  const under = (p, down) => hitOf(e, p.clone().addScaledVector(down, 0.002), down);
  /** The normal of what was hit, out of the element. */
  const outward = ({ face: { normal }, object }) => { const side = normal.clone().transformDirection(object.matrixWorld); return side.dot(dir) < 0 ? side.negate() : side; };
  /** Whether the element runs out to nothing at a side, as an end that leans does (a chamfer, a rim or a kerb on it or not); an overhang still has its edge there. */
  const isEnd = (hit, { at: over, m, down }) => {
    // out of the side, along the face: there the side, as if it went on, meets the face
    const side = outward(hit), past = (p) => p.clone().sub(hit.point).dot(side), out = side.clone().addScaledVector(m, -side.dot(m)).normalize();
    const d = -past(over) / out.dot(side), most = Math.max(LASER_LIFT, d / 20), near = (x, aside) => over.clone().addScaledVector(out, d + x).addScaledVector(m.clone().cross(out), aside);
    if (!Number.isFinite(d) || isOnFace(face, near(most, 0))) return false;
    const thin = 3 * LASER_LIFT * Math.max(1, Math.abs(side.dot(out) / side.dot(down)));
    // here, or beside it when another end comes just here
    return [0, 2 * d + 0.2, -2 * d - 0.2].some((aside) => {
      let on = -Math.max(d, LASER_LIFT), off = most;
      if (aside && (!isOnFace(face, near(on, aside)) || isOnFace(face, near(off, aside)))) return false;
      const isThere = (x) => { const low = under(near(x, aside), down); return !!low && past(low.point) <= most; };
      // where the element stops: at the edge just under the face, or, when it goes on lower than that (a chamfer, a rim), looked for
      const edge = hitOf(e, near(on, aside).addScaledVector(down, 0.002), out), at = edge ? Math.min(off, on + edge.distance) : on;
      if (edge && !isThere(at + LASER_LIFT / 5)) on = at;
      else for (on = at; off - on > LASER_LIFT / 20;) { const x = (on + off) / 2; if (isThere(x)) on = x; else off = x; }
      // a little way in from there: from its top (a chamfer, a rim) or, inside it, from the face's level to that side
      const low = under(near(on - LASER_LIFT / 5, aside), down), next = low && hitOf(e, low.point.clone().addScaledVector(down, 0.001), down);
      return !low || (next && Math.abs(past(next.point)) <= most ? next.distance : low.distance) <= thin;
    });
  };
  /**
   * The line on through what is over the side it came out of, past the face's end ({ at, m, down } of faceAt): { hit, inset }. null when
   * the face is an underside or has no kerb there, nothing is over that side that reaches from under the face's level up to it (a kerb on the edge of a slab), or only an end that leans.
   */
  const overWeb = (was, { at, m, down }, steep) => {
    if (n.dot(REVIT_AXES.Z) < 0) return null;
    const out = was.point.clone().addScaledVector(dir, 0.001).addScaledVector(down, 0.002), up = down.clone().negate(), deep = out.clone().sub(at).dot(m) / down.dot(m);
    const low = hitOf(e, out, up), high = low && low.distance < deep - LASER_LIFT && hitOf(e, low.point.clone().addScaledVector(up, 0.001), up);
    if (!high || low.distance + high.distance < deep - LASER_LIFT) return null;
    // the kerb, on the face's level: its outer edge is out over that side, as if the side went on up; at an end that leans it is there.
    // Or it ends before that side (a median), and over the side the deck's top is level with the face again
    const edge = hitOf(e, at.clone().addScaledVector(dir, 0.005).addScaledVector(up, 0.002), dir), past = edge?.point.clone().sub(was.point).dot(outward(was));
    if (!(edge?.distance >= RIM) || (steep && past <= LASER_LIFT && !(past < -LASER_LIFT && low.distance + high.distance < deep + LASER_LIFT))) return null;
    // a kerb or a parapet is low and no thin sheet, not a wall or the closed top of a panel, and what it stands on has an edge as thick as a slab's: stairs run out on a slope there
    const rim = edge.point.clone().addScaledVector(dir, -0.01), tall = hitOf(e, rim, up)?.distance;
    if (!(tall >= KERB[0] && (tall <= KERB[1] || (tall <= LASER_EDGE + 0.001 && edge.distance <= LASER_EDGE + 0.001)) && hitOf(e, rim, down)?.distance >= RIM)) return null;
    const inset = (deep - low.distance) / 2, hit = hitOf(e, out.addScaledVector(up, deep - inset), dir);
    return hit && { hit, inset };
  };
  for (let k = 0, last = false, web = false; hit && k < 100; k++) {
    let x = far + 0.001;
    if (far >= reach || isEnd(hit, faceAt(far))) {
      const side = outward(hit), end = faceAt(reach), out = side.dot(dir), steep = out >= 0.5;
      if (last || steep) {
        // where the face ends, out of a web under a kerb (upright, or leaning up to 45°: the underside of stairs isn't one): on through what goes on over it
        const more = (web || out >= 0.7) && (steep || !isEnd(hit, end)) && overWeb(hit, end, steep);
        if (!more) break;
        web = true;
        far += 0.001 + more.hit.distance;
        ({ hit, inset } = more);
        continue;
      }
      // past that, out of an overhang's sloping underside: once more from there
      if (far < reach || side.dot(end.down) <= 0 || isEnd(hit, end)) break;
      last = true;
      x = reach - 0.001;
    }
    const on = faceAt(x), low = x < reach ? under(on.at, on.down) : null;
    if (!low) return { hit: null, far: reach, inset };
    inset = (low.distance + 0.002) / 2;
    dir = on.dir;
    hit = hitOf(e, on.at.addScaledVector(on.down, inset), dir);
    far = hit ? x + hit.distance : reach;
  }
  return { hit, far, inset };
}

/**
 * Where an underside ends at what hangs from it, along dir from the clicked point P, sooner than `most`: a web, seen from under the overhang
 * beside it. { d: how far along the face, to: the point there }, or null. outline: the element's, that way (outlineFrom).
 * A web hangs down by more than the element is thick beside it, and the element goes on past it; at the element's edge it is one when it is
 * wider or deeper than LASER_EDGE (a wall). Ribs, steps, a drop panel, a fascia or an edge beam are gone past, as a kerb on a top is.
 */
function laserStop(e, P, n, dir, outline, most) {
  const up = n.clone().negate(), at = (x, y) => P.clone().addScaledVector(dir, x).addScaledVector(n, y);
  for (const side of sidesOut(outline)) {
    if (side.d >= most) return null;
    const thick = thickOver(outline, side.x - LASER_LIFT, side.y) ?? hitOf(e, at(side.x - LASER_LIFT, side.y - 0.002), up)?.distance + 0.002;
    if (!(side.down > thick + 0.003)) continue;   // (just as deep: not deeper)
    const { wide, deep, behind } = side.web(thick);
    if (wide > LASER_EDGE || deep > LASER_EDGE || behind > LASER_NOSE) return { d: side.d, to: at(side.x, side.y) };
  }
  return null;
}

/** Where a top, or a wall along it, ends at a wall of the element itself that stands on it, as laserStop says it for an underside. */
function laserWall(P, n, dir, outline, most) {
  const wall = wallOut(outline, { low: KERB[1], edge: LASER_EDGE, nose: LASER_NOSE });
  return wall && wall.d >= 0 && wall.d < most ? { d: wall.d, to: P.clone().addScaledVector(dir, wall.x).addScaledVector(n, wall.y) } : null;
}

/** The laser, in the model as built (see laser): P the clicked point, n the face's normal towards the viewer, mesh: of Element e, the one clicked. False when there is nothing to measure. */
function laserAsBuilt({ e, mesh, P, n }) {
  const up = REVIT_AXES.Z;
  const flat = Math.abs(n.dot(up)) > 0.7;          // floors, decks, footings, roofs
  let a, face = null;
  let read = null;
  const corners = () => (read ??= meshCorners(e.meshes.includes(mesh) ? e.meshes : [mesh]));
  if (flat) {
    face = faceUnder(corners(), n, P);
    a = faceEdgeDirection(face)
      ?? REVIT_AXES.X.clone().addScaledVector(n, -n.dot(REVIT_AXES.X)).normalize();
  } else {
    a = new THREE.Vector3().crossVectors(up, n).normalize();   // walls: along the face
  }
  const b = new THREE.Vector3().crossVectors(n, a).normalize();  // square to a, in the face
  const cast = (from, dir, other = null, far = modelRadius * 8, among = elements) => {
    raycaster.set(from, dir);
    raycaster.far = far;
    const h = firstHit(1e-4, other, false, among);
    raycaster.far = Infinity;
    return h;
  };
  const anchorAt = (p, e) => ({ e, local: p.clone() });   // points as built are already local
  const origin = anchorAt(P, e);
  const beams = [];

  // through the element, whatever is cast in it or lies on its other side
  const down = n.clone().negate(), back = throughOf(e, P, down), first = hitOf(e, P, down), uncut = cuts.reach(frames.drawn(e, P), down);
  const thickness = back && back.distance <= uncut ? back.distance : null, body = first && first.distance <= uncut ? first.distance : null;   // body: the one clicked alone
  if (thickness != null) {
    const to = anchorAt(back.point, e);
    beams.push({ label: 'thickness', colour: LASER.thickness, from: origin, to, d: thickness, at: [origin, to, 1] });
  }
  // straight out to the next surface
  const front = cast(P, n);
  if (front) beams.push({ label: 'clear', colour: LASER.clear, from: origin, to: anchorAt(front.point, front.e), d: front.distance });

  // along the face, one line and one total each way, on a rounded one drawn by way of P; at a cut, or another element in the way, it stops
  const straight = (from, dir, m, far, among) => {
    const until = cuts.reach(frames.drawn(e, from), dir);
    const d = Math.min(until, ...[LASER_LIFT, -LASER_SKIN].map((h) => cast(from.clone().addScaledVector(m, h), dir, e, far + 1e-6, among)?.distance ?? Infinity));
    return { d, cut: d === until && d < Infinity };
  };
  /** The elements that the upright plane of the laser along dir goes through: along a rounded face it is many short lines. */
  const onWay = (dir) => {
    const s = new THREE.Vector3().crossVectors(n, dir), at = P.dot(s), c = new THREE.Vector3();
    return elements.filter(({ box0 }) => {
      const { x, y, z } = box0.getSize(c), half = (Math.abs(s.x) * x + Math.abs(s.y) * y + Math.abs(s.z) * z) / 2;
      return Math.abs(box0.getCenter(c).dot(s) - at) <= half + 0.05;
    });
  };
  const { min, max } = e.box0, highest = Math.max(...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).sub(P).dot(n)));   // m over the face
  const along = [];
  for (const [dir, colour] of [[a, LASER.a], [b, LASER.b]]) {
    // what of the element stands on the face, or hangs from it. Not looked for: on a really round face, under one that slopes (as that of stairs),
    // up and down an upright side (the height of a web goes on beside the slab over it), where the element reaches no higher than a kerb over a flat face, and on an open surface (a terrain)
    const among = face ? onWay(dir) : elements, under = flat && n.dot(up) < 0, turns = [];
    const isAsked = flat ? face && !face.round && (!under || n.dot(up) < -LEVEL) : dir === a;
    const section = isAsked && (under || (first && (highest > KERB[1] || (face && !face.flat)))) ? unite(sectionOf(corners(), n, P, dir, turns), turns) : null;
    const half = (sign, follow) => {
      const way = dir.clone().multiplyScalar(sign), x = laserWay(e, P, n, way, face, body, (...line) => straight(...line, among), follow);
      const outline = section && outlineFrom(section, sign), most = x?.d ?? Infinity, stop = outline && (under ? laserStop(e, P, n, way, outline, most) : laserWall(P, n, way, outline, most));
      return stop ? { ...stop, cut: false, bent: !!x?.bent } : x;
    };
    let [plus, minus] = [half(1), half(-1)];
    // both the same way: on a slope a straight half is as much too long at one end as the other is too short
    if (plus?.bent !== minus?.bent) [plus, minus] = [half(1, true), half(-1, true)];
    const span = plus || minus ? (plus?.d ?? 0) + (minus?.d ?? 0) : null, end = (x) => (x ? anchorAt(x.to, e) : origin);
    along.push({ colour, plus: plus?.d ?? null, minus: minus?.d ?? null, span, cut: !!(plus?.cut || minus?.cut), bent: !!(plus?.bent || minus?.bent), from: end(minus), to: end(plus) });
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
    beams.push({ label: x.name, colour: x.colour, from: x.from, to: x.to, d: x.span, at: [origin, far, 0.5], ...(x.bent ? { bent: true } : {}) });
  }
  if (!beams.length) { mState.note = 'Nothing to measure from there.'; return false; }
  const info = {
    along: along.map(({ name, plus, minus, span, cut }) => ({ name, plus, minus, span, ...(cut ? { cut } : {}) })),
    thickness, clear: front ? front.distance : null, n: n.toArray(),
  };
  measure.addLaser(origin, beams, info);
  return true;
}

function renderMeasures() {
  const list = $('#m-list');
  list.innerHTML = measure.items.map((item, n) => {
    const { title, detail } = measure.describe(item);
    return `<li data-id="${item.id}"><span class="mn">${n + 1}</span><span class="mt"><b>${esc(title)}</b><span>${esc(detail)}</span></span>` +
      `<button type="button" class="icon" title="Remove" aria-label="Remove measurement ${n + 1}">×</button></li>`;
  }).join('');
  $('#m-clear').disabled = !measure.items.length;
  $('#m-axes').hidden = !measure.items.some((i) => i.kind === 'distance');
}

function setupMeasure() {
  measure = new Measure(overlay, marks, frames);
  measure.setSize(viewport.clientWidth, viewport.clientHeight);
  for (const b of document.querySelectorAll('#m-mode button')) {
    b.addEventListener('click', () => {
      mState.mode = b.dataset.mode;
      mState.first = null;
      mState.note = '';
      measure.preview(null);
      if (!clickModes.is(measureMode)) clickModes.start(measureMode); else syncMeasure();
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
// tones: tone -> '#rrggbb'; alphas: tone -> how solid, for the tones picked see-through.
// through: legend row -> its transparency in percent, for the rows that have one.
const colour = { field: '', kind: 'auto', scheme: null, byMesh: false, tones: {}, alphas: {}, through: new Map() };
const meshTone = new Map();
const TONES = [...Array.from({ length: SLOTS }, (_, i) => `s${i + 1}`), ...Array.from({ length: BINS }, (_, i) => `q${i + 1}`), 'other', 'none'];
const OTHER_LIST_LIMIT = 200;

function readTones() {
  const css = getComputedStyle(document.documentElement);
  return Object.fromEntries(TONES.map((t) => [t, css.getPropertyValue(`--cb-${t}`).trim()]));
}

// Colours picked in the legend: parameter -> { value: '#rrggbb' }. Remembered in this browser
// for every file (the same parameter and value get the same colour), and kept in saved views. The value is
// the row's names (colour.js colourScheme), not what it says: that follows the units of Settings.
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
/**
 * The colours and transparencies of the View shown last, for its parameter: { field, colours,
 * transparency }. They are shown instead of those kept in this browser until a parameter is chosen
 * by hand, and what was picked since the View was saved stays kept.
 */
let viewPicked = null;
const ofView = () => (viewPicked && viewPicked.field === colourField() ? viewPicked : null);
const pickedColours = () => (ofView() ? viewPicked.colours : customColours[colourField()] ?? {});
/** A View's colours, or transparencies: what, 'colours' or 'transparency'. */
function pickedByView(what, map) {
  if (!ofView()) viewPicked = { field: colourField(), colours: {}, transparency: {} };
  viewPicked[what] = map;
}
/** A parameter chosen by hand: as kept in this browser. */
function setColourField(field) {
  viewPicked = null;
  colour.field = field;
  colour.kind = 'auto';
}

// Transparency picked in the legend with the colour: parameter -> { value: percent }, 1 to 90 (as
// Revit's Surface Transparency; solid ones are not listed). Remembered and kept in saved views as
// the colours are. A row given only a transparency keeps the viewer's colour, which follows the theme.
const TRANSPARENCY_KEY = 'rte-transparency';
/** Only value -> percent, for the see-through ones; anything else is dropped. */
function cleanTransparencies(v) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [label, t] of Object.entries(v)) {
    const p = cleanTransparency(t);
    if (p) out[label] = p;
  }
  return out;
}
const customTransparency = (() => {
  try {
    const all = JSON.parse(localStorage.getItem(TRANSPARENCY_KEY) || '{}');
    const out = {};
    if (all && typeof all === 'object') for (const [field, map] of Object.entries(all)) out[field] = cleanTransparencies(map);
    return out;
  } catch { return {}; }
})();
function rememberTransparency() {
  try { localStorage.setItem(TRANSPARENCY_KEY, JSON.stringify(customTransparency)); } catch { /* private window */ }
}
const pickedTransparency = () => (ofView() ? viewPicked.transparency : customTransparency[colourField()] ?? {});
/** Legend row i's transparency in percent (0: solid). */
const transparencyOf = (i) => colour.through.get(i) ?? 0;
/** A colour or a transparency picked for the parameter coloured by: Reset colours shows. */
const anyPicked = () => Object.keys(pickedColours()).length > 0 || Object.keys(pickedTransparency()).length > 0;
/** A legend row's colour as its swatch shows it ('#rrggbb'). */
const toneHex = (en) => cleanHex(colour.tones[en.tone]) || '#a0a0a0';
/** What a legend swatch is called, for screen readers. */
const swatchLabel = (label, t) => `Colour of ${label}${t ? `, ${t} % transparent` : ''}`;

/** The rows' transparencies, and how solid each tone in use is (1 - its transparency): only the see-through ones. */
function buildAlphas() {
  const s = colour.scheme;
  colour.through = s ? s.pickedRows(pickedTransparency()) : new Map();
  return Object.fromEntries([...colour.through].map(([i, t]) => [s.entries[i].tone, 1 - t / 100]));
}

/** The colour of every tone in use: the page's palette, generated colours, then the picked ones. */
function buildTones() {
  const tones = readTones();
  const s = colour.scheme;
  if (!s) return tones;
  for (const en of s.entries) if (en.tone[0] === 'x') tones[en.tone] = extraColour(Number(en.tone.slice(1)) - 1);
  for (const [i, hex] of s.pickedRows(pickedColours())) tones[s.entries[i].tone] = hex;
  return tones;
}

/** A colour picked in the legend for entry i: shown at once, remembered. */
let colourFrame = 0;
function pickColour(i, hex) {
  const s = colour.scheme;
  const c = cleanHex(hex);
  if (!s || !s.entries[i] || !c) return;
  const field = colourField();
  pickRow(s, i, (customColours[field] ??= {}), c);
  if (ofView()) pickRow(s, i, viewPicked.colours, c);
  rememberColours();
  colour.tones[s.entries[i].tone] = c;
  $('#c-reset').hidden = false;
  const sw = document.querySelector(`#c-legend button[data-colour="${i}"]`);
  if (sw) sw.style.background = swatchBackground(c, transparencyOf(i));
  // the open picker follows, except the code box being typed in
  if (cpTarget?.entry === i) syncPicker(document.activeElement?.closest?.('#cpick .field') ?? null);
  recolourSoon();
}

/** A transparency picked in the legend for entry i, in percent (0: solid): shown at once, remembered. */
function pickTransparency(i, value) {
  const s = colour.scheme, en = s?.entries[i];
  if (!en) return;
  const t = cleanTransparency(value);
  const field = colourField();
  const map = (customTransparency[field] ??= {});
  pickRow(s, i, map, t);
  if (!Object.keys(map).length) delete customTransparency[field];
  if (ofView()) pickRow(s, i, viewPicked.transparency, t);
  rememberTransparency();
  colour.alphas = buildAlphas();
  $('#c-reset').hidden = !anyPicked();
  const sw = document.querySelector(`#c-legend button[data-colour="${i}"]`);
  if (sw) {
    sw.style.background = swatchBackground(toneHex(en), t);
    sw.setAttribute('aria-label', swatchLabel(en.label, t));
  }
  // the open picker follows, except the slider being dragged
  if (cpTarget?.entry === i) syncPicker(document.activeElement?.closest?.('#cp-alpha') ?? null);
  recolourSoon();
}

/** While the picker or the slider is dragged: one repaint per frame. */
function recolourSoon() {
  if (colourFrame) return;
  colourFrame = requestAnimationFrame(() => {
    colourFrame = 0;
    look.recolour();
  });
}

const meshMaterialName = (m) => m.material.name || 'Default';
/** What kind of number a field the viewer works out is ('volume', 'area', 'weight'), by its name; undefined for any other parameter. */
const kindWorkedOut = (name) => Object.values(TOTALS).find((t) => t.field === name)?.kind;
/** An Element's meshes, and a drawing's lines and points: what has a material. */
const pieces = (e) => (e.lines ? [...e.meshes, ...e.lines] : e.meshes);

/**
 * Each element's and Part's colour (or none) for Colour by, as it is set now. The legend counts
 * what Quantities count (countedItems): each once, a cut Element or its Parts.
 */
function colourElements() {
  const name = colour.field.trim() ? resolveName(colour.field.trim()) : '';
  meshTone.clear();
  if (!name) {
    colour.scheme = null;
    for (const e of allItems()) { e.tone = null; e.colourEntries = null; }
  } else {
    colour.byMesh = name === 'Material';
    const kind = kindWorkedOut(name), one = (v) => (Array.isArray(v) ? valueKey(v) : v);
    const keyOf = (e) => (colour.byMesh ? [...new Set(pieces(e).map(meshMaterialName))] : one(fieldValue(e.d, name)));
    const counted = countedItems();
    const s = colourScheme(counted.map(keyOf), colour.kind, { ...ownColourOpts(name), kind, exact: (i) => exactBeside(counted[i].d, name) });
    colour.scheme = s;
    takeOldNames(s);
    // a value only what is not counted has (a cut Element's, Show Parts) is grey
    const toneAt = (i) => (i >= 0 ? s.entries[i].tone : 'none');
    const all = allItems(), at = all === counted ? null : new Map(counted.map((e, i) => [e, i]));   // where one is among those counted: its value is read already
    for (let k = 0; k < all.length; k++) {
      const e = all[k], i = at ? at.get(e) : k;
      if (colour.byMesh) {
        for (const m of pieces(e)) meshTone.set(m, toneAt(s.entryOf(meshMaterialName(m))));
        e.tone = null;
        e.colourEntries = [...new Set(keyOf(e).map((k) => s.entryOf(k)))].filter((i) => i >= 0);
      } else {
        const idx = i === undefined ? s.entryOf(keyOf(e), () => exactBeside(e.d, name)) : s.rowAt(i);
        e.tone = toneAt(idx);
        e.colourEntries = idx >= 0 ? [idx] : [];
      }
    }
  }
  colour.tones = buildTones();
  colour.alphas = buildAlphas();
}
function applyColour() {
  colourElements();
  applyVisibility();   // draws the new colours; with the cube on, elements without a value are ghosts
  renderLegend();
}

/** Theme switched: the colours come from the page tokens, so draw them again. */
function refreshColourTheme() {
  colour.tones = buildTones();
  for (const b of document.querySelectorAll('#c-legend button[data-colour]')) {
    const en = colour.scheme?.entries[Number(b.dataset.colour)];
    if (en) b.style.background = swatchBackground(toneHex(en), transparencyOf(Number(b.dataset.colour)));
  }
  if (!cpick.hidden) syncPicker();
  look.recolour();
}

function renderLegend() {
  timesBuilt.legends++;
  if (cpTarget?.entry != null) closeColourPicker();   // its row may be gone
  const s = colour.scheme;
  const legend = $('#c-legend'), note = $('#c-note');
  const field = colourField();
  for (const b of document.querySelectorAll('#c-quick button')) b.setAttribute('aria-pressed', String(b.dataset.field === field));
  $('#c-reset').hidden = !s || !anyPicked();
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
  const how = 'Click a colour to change it or make it see-through; untick a row to hide those elements.';
  if (s.kind === 'range') {
    note.textContent = `Up to ${BINS} steps with about as many elements in each, light (small) to dark (large). ${how}`;
  } else {
    const other = s.entries.find((en) => en.tone === 'other');
    const nValues = valued.length - (other ? 1 : 0) + (other ? other.keys.length : 0);
    note.textContent = other
      ? `${nValues} values: the ${MAX_VALUES} most common have their own colour, the rest are grey. ${how}`
      : `${nValues} value${nValues === 1 ? '' : 's'}, each with its own colour. ${how}`;
  }
  const off = field === MASS_FIELD && !densitiesOn() && massGap(sceneItems().map((e) => e.d)).off > 0;
  legend.innerHTML = s.entries.map((en, i) => {
    let more = '';
    if (en.keys?.length) {
      const shown = en.keys.slice(0, OTHER_LIST_LIMIT).map((k) =>
        `<li><span class="v">${esc(k.label)}</span><span class="c">${k.count}</span></li>`).join('');
      const extra = en.keys.length > OTHER_LIST_LIMIT ? `<li>…and ${en.keys.length - OTHER_LIST_LIMIT} more</li>` : '';
      more = `<details><summary>${en.keys.length} value${en.keys.length === 1 ? '' : 's'}</summary><ul>${shown}${extra}</ul></details>`;
    }
    return `<li><label><input type="checkbox" checked data-entry="${i}">` +
      `<button type="button" class="sw" data-colour="${i}" style="background:${swatchBackground(toneHex(en), transparencyOf(i))}" ` +
      `title="Change the colour or its transparency" aria-label="${esc(swatchLabel(en.label, transparencyOf(i)))}" aria-haspopup="dialog" aria-expanded="false"></button>` +
      `<span class="v">${esc(en.label)}${off && en.tone === 'none' ? ` <small>${DENSITIES_OFF}</small>` : ''}</span>` +
      `<span class="c">${en.count}</span></label>${more}</li>`;
  }).join('');
  syncLegend();
}

/** Whether the legend's rows are values, each for its elements: not a range, whose steps move with them, nor materials, of which an element has several. */
const rowsAreValues = () => colour.scheme?.kind === 'values' && !colour.byMesh;
/** The names of the legend's rows x is in. */
const rowsOf = (x) => (x.colourEntries ?? []).map((i) => colour.scheme.entries[i]?.label).filter((l) => l != null);
/** The rows each of list that is in the scene is in, before the Zones' change is coloured: x -> names, a Zone renamed since by its new one; null when the rows are no values. */
function legendRows(list) {
  if (!rowsAreValues()) return null;
  const names = new Map(colourField() === 'Zone' ? zones.list.map((z) => [zoneNames.get(z.id), z.name]) : []);
  return new Map(list.filter((x) => look.knows(x)).map((x) => [x, rowsOf(x).map((l) => names.get(l) ?? l)]));
}

/** Legend ticks follow hide / isolate: a row is ticked while any of its elements may show. */
function syncLegend() {
  const s = colour.scheme;
  if (!s) return;
  const on = new Array(s.entries.length).fill(false);
  for (const e of sceneItems()) if (!look.handHidden(e)) for (const i of e.colourEntries ?? []) on[i] = true;
  for (const cb of document.querySelectorAll('#c-legend input[data-entry]')) cb.checked = on[Number(cb.dataset.entry)];
}

function colourBy(field) {
  setColourField(field);
  $('#c-field').value = field;
  togglePanel($('#tb-colour'), $('#colour'), true);
  applyColour();
}

function setupColour() {
  const input = $('#c-field');
  const known = (v) => canonicalName.has(v.trim().toLocaleLowerCase());
  // apply when the name is complete: a known parameter while typing, anything on Enter / leaving the box
  input.addEventListener('input', () => {
    if (!input.value.trim() || known(input.value)) { setColourField(input.value); applyColour(); }
  });
  input.addEventListener('change', () => {
    if (input.value !== colour.field) { setColourField(input.value); applyColour(); }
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
    viewPicked = null;
    delete customColours[colourField()];
    rememberColours();
    delete customTransparency[colourField()];
    rememberTransparency();
    applyColour();
  });
  // a legend swatch opens the colour picker (again: closes it)
  $('#c-legend').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-colour]');
    if (!b) return;
    ev.preventDefault();
    const i = Number(b.dataset.colour);
    if (cpTarget?.entry === i) closeColourPicker(true);
    else openColourPicker(legendRow(i));
  });
  setupColourPicker();
  $('#c-legend').addEventListener('change', (ev) => {
    const cb = ev.target.closest('input[data-entry]');
    if (!cb) return;
    const i = Number(cb.dataset.entry);
    const group = allItems().filter((e) => e.colourEntries?.includes(i));
    if (cb.checked) revealElements(group); else leaveOut(group);
  });
  renderLegend();
}

// ---------- the colour picker: of the legend's rows and of the types of Areas ----------
// Two tabs: Palette (print-ink colours, one click) and Custom (the browser's own picker, hex or RGB).
const cpick = $('#cpick');
/**
 * What is being coloured, null while the picker is closed: { label, colour(), transparency(),
 * pick(hex), fade(percent), opener(): the swatch that opened it, scroller: the card's part that
 * scrolls it away, entry: the legend's row or type: the Areas' type, done(): after it closes }.
 */
let cpTarget = null;
let cpScroll = 0;   // where the card was scrolled when the picker opened
const PALETTE_NAME = new Map(PALETTE.map((p) => [p.hex, p.name]));
const cpColour = () => cpTarget?.colour() ?? '#a0a0a0';

/** Row i of the legend, for the picker. */
const legendRow = (i) => ({
  entry: i, label: colour.scheme?.entries[i]?.label ?? '', scroller: $('#colour .f-body'),
  colour: () => { const en = colour.scheme?.entries[i]; return en ? toneHex(en) : '#a0a0a0'; }, transparency: () => transparencyOf(i),
  pick: (hex) => pickColour(i, hex), fade: (t) => pickTransparency(i, t),
  opener: () => document.querySelector(`#c-legend button[data-colour="${i}"]`),
});

/** The name, swatch and code under the tabs: the colour pointed at, else the row's own. */
function showCpInfo(hex) {
  $('#cp-sw').style.background = swatchBackground(hex, cpTarget?.transparency() ?? 0);
  $('#cp-name').textContent = PALETTE_NAME.get(hex) ?? 'Custom colour';
  $('#cp-code').textContent = `${hex}  ·  RGB ${rgbText(hex)}`;
}

/** Everything in the picker shows the row's colour and transparency; the box being typed in (or the slider dragged) is left alone. */
function syncPicker(typing = null) {
  const c = cpColour();
  const t = cpTarget?.transparency() ?? 0;
  const slider = $('#cp-alpha');
  if (slider !== typing) slider.value = String(t);
  slider.setAttribute('aria-valuetext', t ? `${t} % transparent` : 'solid');
  $('#cp-alpha-v').textContent = `${t} %`;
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

function openColourPicker(target) {
  closeColourPicker();   // of another
  const opener = target.opener();
  if (!opener) return;
  cpTarget = target;
  $('#cp-title').textContent = target.label;
  $('#cp-title').title = target.label;
  cpick.setAttribute('aria-label', `Colour of ${target.label}`);
  showCpTab('pal');
  syncPicker();
  opener.setAttribute('aria-expanded', 'true');
  cpick.hidden = false;
  // beside the swatch: below it, or above when there is no room below
  const r = opener.getBoundingClientRect();
  const w = cpick.offsetWidth, h = cpick.offsetHeight, W = innerWidth, H = innerHeight;
  const left = Math.max(8, Math.min(r.left - 6, W - w - 8));
  const least = matchMedia(SIDEWAYS).matches ? $('#head').getBoundingClientRect().bottom + 6 : 8;   // a small phone held sideways: not under the top bar
  const top = r.bottom + 6 + h <= H - 8 ? r.bottom + 6 : Math.max(least, Math.min(r.top - 6 - h, H - h - 8));
  cpick.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  cpScroll = target.scroller.scrollTop;
  $('#cp-grid').querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
  showCpInfo(cpColour());   // the row's colour, not the swatch that took the focus
}

function closeColourPicker(refocus = false) {
  if (cpick.hidden) return;
  cpick.hidden = true;
  const target = cpTarget;
  cpTarget = null;
  target.opener()?.setAttribute('aria-expanded', 'false');
  target.done?.();
  if (refocus) target.opener()?.focus({ preventScroll: true });
}

function setupColourPicker() {
  const grid = $('#cp-grid');
  grid.innerHTML = PALETTE.map((p) =>
    `<button type="button" data-hex="${p.hex}" style="background:${p.hex}" aria-label="${p.name}" aria-pressed="false" tabindex="-1"></button>`).join('');
  // one click: the colour, and the picker closes
  grid.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-hex]');
    if (!b) return;
    cpTarget?.pick(b.dataset.hex);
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
  $('#cp-input').addEventListener('input', () => cpTarget?.pick($('#cp-input').value));
  // Transparency, under both tabs: drawn as it is dragged
  $('#cp-alpha').max = String(MAX_TRANSPARENCY);
  $('#cp-alpha').addEventListener('input', () => cpTarget?.fade(Number($('#cp-alpha').value)));
  for (const [id, only] of [['#cp-hex', 'hex'], ['#cp-rgb', 'rgb']]) {
    const f = $(id);
    f.addEventListener('input', () => {
      const c = parseColour(f.value, only);
      f.toggleAttribute('aria-invalid', !c && f.value.trim() !== '');
      if (c && c !== cpColour()) cpTarget?.pick(c);
    });
    f.addEventListener('change', () => syncPicker());   // leaving the box: show the colour as it is
    f.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); syncPicker(); f.select(); } });
  }

  // Esc closes the picker only; a click elsewhere, the wheel or scrolling its card closes it too
  cpick.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { ev.stopPropagation(); closeColourPicker(true); }
  });
  document.addEventListener('pointerdown', (ev) => {
    if (!cpick.hidden && !cpick.contains(ev.target) && !ev.target.closest('#c-legend button.sw, #a-types .a-col')) closeColourPicker();
  });
  renderer.domElement.addEventListener('wheel', () => closeColourPicker(), { passive: true });
  // a tap may nudge the card; scrolled further, the swatch has moved away from the picker
  for (const el of [$('#colour .f-body'), $('#areas .f-body')]) {
    el.addEventListener('scroll', () => {
      if (cpTarget?.scroller === el && Math.abs(el.scrollTop - cpScroll) > 24) closeColourPicker();
    }, { passive: true });
  }
}

/** "Filter on value" in the inspect panel: one rule, field = value, in place of an earlier one for the field. */
function filterOnValue(field, value, any = false) {
  const rule = any ? { name: field, op: 'has', value: '' }
    : String(value ?? '').trim() === '' ? { name: field, op: 'hasnot', value: '' }
      : { name: field, op: 'eq', value: String(value) };
  const i = filter.rules.findIndex((r) => resolveName(r.name.trim()) === resolveName(field) && (r.op === 'eq' || r.op === 'hasnot' || r.op === 'has'));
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
  spec: { groupBy: ['Category', 'Type'], columns: [countColumn()], itemize: false, sort: null },
  scope: 'visible',          // visible | all
  height: null,              // px, after the reader resized the table
  table: null, items: [],    // the table shown and the elements it counts (members index items)
  highlighted: null,         // the row whose elements are highlighted
};
const QTO_ACTS =
  `<button type="button" data-a="isolate" title="Isolate these elements" aria-label="Isolate these elements">${ICONS.isolate}</button>` +
  `<button type="button" data-a="hide" title="Hide these elements" aria-label="Hide these elements">${ICONS.hide}</button>`;

// remembered per model in this browser (columns, grouping, height)
const qtoStore = () => `rte-qto:${frames.info.document ?? ''}`;
let qtoAsMade = null;      // the spec nobody has changed yet: its columns go by the files there are
/** table: what it groups by and shows was changed, not only its height or whom it counts. */
function saveQto(table = true) {
  if (table) qtoAsMade = null;
  try { localStorage.setItem(qtoStore(), JSON.stringify({ spec: qtoAsMade === qto.spec ? null : qto.spec, scope: qto.scope, height: qto.height })); } catch { /* not remembered */ }
}
function loadQto() {
  try {
    const s = JSON.parse(localStorage.getItem(qtoStore()) ?? 'null');
    if (!s) return false;
    qto.scope = s.scope === 'all' ? 'all' : 'visible';
    qto.height = Number(s.height) || null;
    const spec = qtoSpec(s.spec);   // saved before Count could move: Count first
    if (!spec) return false;
    qto.spec = spec;
    return true;
  } catch { return false; }
}

/**
 * The columns to start with: Count, and the file's Volume and Area. Where a volume isn't in the
 * parameter Volume (an IFC beside a Revit export), the volume every element may have, so the total has them all.
 */
function startColumns() {
  const known = (n) => canonicalName.has(n.toLocaleLowerCase()), volume = resolveName('Volume');
  const everywhere = known('Volume') && !elements.some((e) => e.d.volume_m3 > 0 && fieldValue(e.d, volume) == null);
  return [countColumn(), { name: everywhere ? volume : 'Volume (m³)', agg: 'sum' }, ...(known('Area') ? [{ name: resolveName('Area'), agg: 'sum' }] : [])];
}

/** What Quantities count, of what is there: the elements, the Areas, or both (spec.of; the choice shows only with Areas). */
const qtoOf = () => (areaItems.size ? qto.spec.of ?? 'both' : 'both');
/**
 * Whether the table asks for what a cut Element can't say and its Parts can: the Zone, or an own parameter
 * a Zone has a value of. Then they are counted with Show Original on too, or what is in a Zone
 * would be the whole Elements in it alone. (Else the Elements shown count, with their own values.)
 */
function byParts() {
  if (!parts.byKey.size) return false;
  const asks = (n) => { const name = resolveName(n); return name === 'Zone' || (!!ownParams.def(name) && zones.list.some((z) => ownParams.get(zoneKey(z.id), name) != null)); };
  return qto.spec.groupBy.some(asks) || qto.spec.columns.some((c) => (c.formula != null ? formulaNames(c.formula) : c.count ? [] : [c.name]).some(asks));
}
const formulaNames = (text) => { try { return compileFormula(text).refs; } catch { return []; } };
/** A Part counted though the whole Element is shown (Show Original). */
const behind = (e) => !!e.part && zones.show === 'original';
const qtoCounted = () => { const of = qtoOf(), all = countedItems(byParts()); return of === 'both' ? all : all.filter((e) => !!e.area === (of === 'areas')); };
const inQto = (e) => qto.scope === 'all' || look.of(behind(e) ? e.of : e) === 'shown';
/** What a row of the table stands for in the view: a Part behind its Element is that Element. */
const seenOf = (list) => [...new Set(list.map((e) => (behind(e) ? e.of : e)))];
const rowKey = (r) => `${r.kind}|${JSON.stringify(r.keys)}`;
/** For the table's files (qto.js forFile): which Element each of its elements is, when the IDs in a row are another's too (ownimport.js needsKey); else null. */
function qtoIds() {
  if (!qto.spec.itemize) return null;
  const index = sceneIndexNow(), many = models.length > 1;
  const unclear = qto.table.rows.some((r) => r.uid != null && needsKey(index, { id: qto.items[r.members[0]].d.id, uniqueId: r.uid }));
  return unclear ? (i) => ({ key: qto.items[i].key, file: many ? qto.items[i].d.file : null }) : null;
}
function renderQtoSoon() { if (!qtoEl.hidden) renderQto(); }

function qtoCell(v, h) {
  const cls = [h.numeric ? 'num' : '', v === VARIES ? 'vary' : '', v === NONE && h.kind === 'key' ? 'none' : ''].filter(Boolean).join(' ');
  return `<td${cls ? ` class="${cls}"` : ''}>${esc(cellText(v, h))}</td>`;
}

function renderQto() {
  if (qtoEl.hidden) return;
  timesBuilt.tables++;
  const counted = qtoCounted(), word = countedWord(qtoOf(), byParts());
  qto.items = counted.filter(inQto);
  if (qtoAsMade === qto.spec) qto.spec.columns = startColumns();
  const t = buildQto(qto.items.map((e) => e.d), qto.spec, { resolve: resolveName, convert: U.columnIn, isDate: (n) => (ownParams.def(n) ? ownParams.def(n).kind === 'date' : onlyDates(n, qto.items)), isText: (n) => (ownParams.def(n)?.kind ?? 'number') !== 'number' });
  qto.table = t;
  const n = qto.items.length;
  $('#q-count').textContent = n === counted.length ? `${n} ${word}` : `${n} of ${counted.length} ${word}`;
  renderQtoChips(t);
  const { by, dir } = qto.spec.sort ?? {};
  const countAt = qto.spec.columns.findIndex((c) => c.count);
  const head = '<thead><tr>' + t.head.map((h) => {
    const sort = h.key === by ? (dir === -1 ? 'descending' : 'ascending') : 'none';
    const n = Number(h.key.slice(1));
    const field = h.kind === 'key' && n < qto.spec.groupBy.length ? `group:${n}` : h.kind === 'value' ? `col:${n}`
      : h.kind === 'count' && countAt >= 0 ? `col:${countAt}` : null;
    const tip = (h.error ? `Formula error: ${h.error}` : h.formula ? `${h.name} = ${h.formula}` : h.agg ? `${AGG_LABEL[h.agg]} of ${h.name}` : `Sort by ${h.label}`) +
      (field ? ' · drag to move it' : '');
    return `<th scope="col" data-key="${h.key}"${field ? ` data-field="${field}"` : ''} aria-sort="${sort}"${h.numeric ? ' class="num"' : ''}>` +
      `<button type="button" title="${esc(tip)}">${esc(h.label)}</button></th>`;
  }).join('') + '<th class="q-acts"><span class="sr">Hide or isolate</span></th></tr></thead>';
  const row = (r, i) => `<tr class="q-${r.kind}${rowKey(r) === qto.highlighted ? ' on' : ''}" data-r="${i}" tabindex="0">` +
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
  renderQtoMass();
}
/** Whether the table has a mass in it: a column, a group, or a formula with it. */
function qtoHasMass() {
  const is = (name) => resolveName(name) === MASS_FIELD;
  const refs = (formula) => { try { return compileFormula(formula).refs; } catch { return []; } };
  return qto.spec.groupBy.some(is) || qto.spec.columns.some((c) => !c.count && (c.formula != null ? refs(c.formula).some(is) : is(c.name)));
}
/** What is said above the table, and in the Excel file, of a mass in it that is not complete: { text, off, materials }, or null. */
function qtoMassGap() {
  if (!qtoHasMass()) return null;
  const gap = massGap(qto.items.map((e) => e.d)), text = gap.off ? `Densities are off: ${gap.off} of ${qto.items.length} ${gap.off === 1 ? 'has' : 'have'} no mass from the file` : massWarning(gap);
  return text ? { ...gap, text } : null;
}
function renderQtoMass() {
  const host = $('#q-mass'), gap = qtoMassGap();
  host.hidden = !gap;
  host.innerHTML = gap ? massWarningButton(gap.text, gap.off > 0) : '';
  if (gap) host.firstElementChild.onclick = () => showDensities(gap.materials);
}

function renderQtoChips(t) {
  const off = densitiesOn() ? 0 : massGap(qto.items.map((e) => e.d)).off;
  const x = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  $('#q-groups').innerHTML = qto.spec.groupBy.map((g, i) =>
    `<span class="q-chip" data-field="group:${i}" tabindex="0" title="Drag to move it, or into Columns (Ctrl+← →: along)"><span>${esc(resolveName(g))}</span>` +
    `<button type="button" data-g="${i}" title="Stop grouping by ${esc(g)}" aria-label="Stop grouping by ${esc(g)}">${x}</button></span>`).join('');
  $('#q-cols').innerHTML = qto.spec.columns.map((c, i) => {
    if (c.count) {
      return `<span class="q-chip" data-field="col:${i}" tabindex="0" title="How many in each row. Drag to move it along the columns (Ctrl+← →)"><span>Count</span>` +
        `<button type="button" data-c="${i}" title="Remove the Count column" aria-label="Remove the Count column">${x}</button></span>`;
    }
    const h = t.head.find((k) => k.key === `c${i}`);
    const name = c.formula != null
      ? `<button type="button" class="link" data-edit="${i}" title="${esc(`${c.name} = ${c.formula}`)} (click to change)">${esc(c.name)} =</button>`
      : `<span>${esc(resolveName(c.name))}</span>`;
    const note = h?.error ? `<span class="q-warn" title="${esc(h.error)}">formula error</span>`
      : h?.mixedUnits ? '<span class="q-warn" title="The values have different units, so they are not added up">mixed units</span>'
        : h?.without ? `<span class="q-without" title="${esc(`${h.without} of ${qto.items.length} have no ${h.name}: they are not in its total`)}">${h.without} without${h.name === MASS_FIELD ? offWord(h.without, off) : ''}</span>` : '';
    const agg = h?.numeric
      ? `<select data-c="${i}" aria-label="${esc(c.name)}: total as">${AGGREGATES.map((a) =>
        `<option value="${a.id}"${a.id === (c.agg ?? 'sum') ? ' selected' : ''}>${a.label}</option>`).join('')}</select>`
      : '';
    return `<span class="q-chip" data-field="col:${i}" tabindex="0" title="Drag to move it, or into Group by (Ctrl+← →: along)">${name}${note}${agg}` +
      `<button type="button" data-c="${i}" title="Remove this column" aria-label="Remove the column ${esc(c.name)}">${x}</button></span>`;
  }).join('');
  $('#q-count-add').hidden = qto.spec.columns.some((c) => c.count);
  $('#q-itemize').checked = !!qto.spec.itemize;
  for (const b of document.querySelectorAll('#q-scope button')) b.setAttribute('aria-pressed', String(b.dataset.scope === qto.scope));
  $('#q-of').hidden = !areaItems.size;
  for (const b of document.querySelectorAll('#q-of button')) b.setAttribute('aria-pressed', String(b.dataset.of === qtoOf()));
}

/** A row clicked: one element is selected; a group is highlighted and zoomed to. Again: off. */
function showQtoRow(r) {
  const list = seenOf(r.members.map((m) => qto.items[m]));
  if (r.kind === 'item' && list.length === 1) {
    const e = list[0];
    if (look.handHidden(e)) revealElements([e]);
    select(e.obj);
    fit(e.obj);
    return;
  }
  const key = rowKey(r);
  if (qto.highlighted === key) { clearRow(); return; }
  select(null);
  clearRow();
  for (const e of list) rowElements.add(e);
  qto.highlighted = key;
  highlight();
  showRow();
  const box = new THREE.Box3();
  for (const e of list) if (look.of(e) === 'shown') box.union(drawnBox(e));
  if (!box.isEmpty()) fit(box);
}
function clearRow() {
  if (!rowElements.size && !qto.highlighted) return;
  rowElements.clear();
  qto.highlighted = null;
  highlight();
  showRow();
}
function showRow() {
  for (const tr of qtoEl.querySelectorAll('tr[data-r]')) {
    tr.classList.toggle('on', !!qto.table && rowKey(qto.table.rows[Number(tr.dataset.r)]) === qto.highlighted);
  }
}

/**
 * Add to Quantities from a property row: a number becomes a column (its sum), anything else a
 * grouping. There already: the table is only opened.
 */
function addToQto(field) {
  const name = resolveName(field);
  const def = ownParams.def(name);
  const every = [...elements, ...areaItems.all], numeric = name === MASS_FIELD || (def ? def.kind === 'number' : describeColumn(every.map((e) => e.d), name, onlyDates(name, every)).numeric);   // (a mass is one with the densities off too, when none is given)
  const same = (n) => resolveName(n) === name;
  let changed = false;
  if (numeric) {
    if (!qto.spec.columns.some((c) => c.formula == null && !c.count && same(c.name))) { qto.spec.columns.push({ name, agg: 'sum' }); changed = true; }
  } else if (!qto.spec.groupBy.some(same)) { qto.spec.groupBy.push(name); changed = true; }
  if (changed) { qto.spec.sort = null; saveQto(); }
  if (qtoEl.hidden) togglePanel($('#tb-qto'), qtoEl, true);
  else if (changed) renderQto();
}

function qtoOpened(open) {
  document.body.classList.toggle('qto-open', open);
  if (open) renderQto();
  else { clearRow(); $('#q-fform').hidden = true; }
}

function setQtoHeight(h) {
  if (isPhone()) {
    const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap')) || 14;
    h = Math.round(Math.max(150, Math.min(qtoEl.getBoundingClientRect().bottom - top, h)));
    stretched(document.body.classList.contains('sheet') ? '--qto-split' : '--qto-tall', h);   // (above the details: until they close)
    return;
  }
  qto.height = Math.round(Math.max(150, Math.min(innerHeight - 120, h)));
  qtoEl.style.height = `${qto.height}px`;
}

/** Lines above the table in the Excel file: what was counted, from which model. */
function qtoMeta() {
  const n = qto.items.length, of = qtoCounted().length, what = countedWord(qtoOf(), byParts());
  // one file: its own; several: each that has one, with the file's name
  const each = (k) => models.filter((r) => r.info[k]).map((r) => (models.length > 1 ? `${r.name}: ${r.info[k]}` : r.info[k])).join('; ');
  const which = qto.scope === 'all' || n === of ? `All ${n} ${what}` : `${n} of ${of}: the ${what} shown in the viewer (not those left out, hidden or ghosts)`;
  const meta = [
    [models.length > 1 ? 'Models' : 'Model', models.length > 1 ? models.map((r) => r.name).join(', ') : ownInfo().document ?? ''], ['Revit view', each('view')], ['Exported from Revit', each('exportedAt')],
    ['Table made', momentOf(new Date())], ['Elements', which],
    ['Grouped by', qto.spec.groupBy.map(resolveName).join(', ') || '(not grouped)'],
  ];
  const formulas = qto.spec.columns.filter((c) => c.formula != null);
  if (formulas.length) meta.push(['Formulas', formulas.map((c) => `${c.name} = ${c.formula}`).join('; ')]);
  const without = qto.table.head.filter((h) => h.without);
  if (without.length) meta.push(['Not in a total', without.map((h) => `${h.name}: ${h.without} of ${n} have none`).join('; ')]);
  const gap = qtoMassGap();
  if (gap) meta.push(['Mass', gap.materials.length ? `${gap.text}: ${gap.materials.join(', ')}` : gap.text]);
  return meta;
}

/** Where a chip or a header stands: { list: 'group' | 'col', i }; null for none (Count, Element ID). */
function qtoField(el) {
  const f = el?.closest?.('[data-field]');
  if (!f) return null;
  const [list, i] = f.dataset.field.split(':');
  return { list, i: Number(i) };
}

/**
 * Quantities: a Group by or a column dragged by its chip or its header to another place, or into
 * the other row (qto.js moveField): over a chip or a header, before or after it by its middle;
 * over Count, its left half the Group bys' end and its right half the columns' start; past a
 * row's last chip, its end. A bar shows where it goes; Esc leaves it. A drag starts after 5 px,
 * so a click still sorts, removes or edits. Ctrl+← and Ctrl+→ move the chip focused. apply():
 * the spec changed (saved, drawn).
 */
function setupQtoDrag(apply) {
  const bar = $('#q-bar'), table = $('#q-table');
  let drag = null;         // { from, src, x, y, on, to, ghost, mark, cancelled: Esc pressed (it ends with the button let go) }
  let swallow = false;     // the click a drag ends with does nothing else
  const lines = () => [[$('#q-groups').parentElement, 'group'], [$('#q-cols').parentElement, 'col']];
  /** Where the pointer drops it: { to: { list, i }, x, top, height } for the bar; null: nowhere. */
  const whereTo = (x, y) => {
    for (const el of document.querySelectorAll('#q-bar .q-chip[data-field], #q-table thead th[data-field]')) {
      const r = el.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top - 4 || y > r.bottom + 4) continue;
      const after = x > r.left + r.width / 2, at = { x: after ? r.right : r.left, top: r.top, height: r.height };
      const f = qtoField(el);
      return { ...at, to: { list: f.list, i: after ? f.i + 1 : f.i } };
    }
    for (const [line, list] of lines()) {
      const r = line.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      const chips = line.querySelectorAll('.q-chip[data-field]');
      const last = chips[chips.length - 1]?.getBoundingClientRect() ?? line.querySelector('.q-lbl').getBoundingClientRect();
      return { to: { list, i: chips.length }, x: last.right + 3, top: last.top, height: last.height };
    }
    return null;
  };
  const unshow = () => {
    drag.ghost?.remove();
    drag.mark?.remove();
    drag.src.classList.remove('q-from');
    document.body.classList.remove('q-dragging');
  };
  const end = () => {
    if (!drag) return;
    unshow();
    if (drag.on) { swallow = true; setTimeout(() => { swallow = false; }, 0); }
    drag = null;
  };
  const down = (ev) => {
    if (ev.button !== 0 || drag) return;
    const src = ev.target.closest?.('[data-field]'), from = src && qtoField(src);
    if (!from || ev.target.closest('.q-chip select, .q-chip button[data-g], .q-chip button[data-c]')) return;   // its total and its remove: their own
    drag = { from, src, x: ev.clientX, y: ev.clientY, on: false, to: null };
  };
  bar.addEventListener('pointerdown', down);
  table.addEventListener('pointerdown', down);
  document.addEventListener('pointermove', (ev) => {
    if (!drag || drag.cancelled) return;
    if (!drag.on) {
      if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 5) return;
      drag.on = true;
      drag.src.classList.add('q-from');
      document.body.classList.add('q-dragging');
      drag.ghost = document.createElement('div');
      drag.ghost.id = 'q-ghost';
      drag.ghost.textContent = (drag.src.querySelector('button, span') ?? drag.src).textContent.replace(/ =$/, '');
      drag.mark = document.createElement('div');
      drag.mark.id = 'q-drop';
      document.body.append(drag.ghost, drag.mark);
    }
    ev.preventDefault();
    drag.ghost.style.transform = `translate(${Math.round(ev.clientX + 12)}px, ${Math.round(ev.clientY + 10)}px)`;
    let w = whereTo(ev.clientX, ev.clientY);
    const item = drag.from.list === 'col' ? qto.spec.columns[drag.from.i] : null;
    if (w?.to.list === 'group' && item && (item.count || item.formula != null)) w = null;   // no values to group by
    drag.to = w?.to ?? null;
    drag.mark.hidden = !w;
    if (w) Object.assign(drag.mark.style, { left: `${Math.round(w.x - 1)}px`, top: `${Math.round(w.top)}px`, height: `${Math.round(w.height)}px` });
  });
  document.addEventListener('pointerup', () => {
    if (!drag) return;
    const { on, from, to } = drag;
    end();
    if (!on || !to) return;
    const next = moveField(qto.spec, from, to);
    if (!next) return;
    qto.spec = next;
    apply();
  });
  document.addEventListener('pointercancel', end);
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || !drag?.on || drag.cancelled) return;
    ev.preventDefault();
    ev.stopPropagation();
    unshow();
    Object.assign(drag, { cancelled: true, to: null });
  }, true);
  for (const el of [bar, table]) el.addEventListener('click', (ev) => { if (swallow) { swallow = false; ev.stopPropagation(); ev.preventDefault(); } }, true);
  // Ctrl+← and Ctrl+→: the chip focused a place along its row
  bar.addEventListener('keydown', (ev) => {
    if (!ev.ctrlKey || (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight')) return;
    const chip = ev.target.closest?.('.q-chip[data-field]');
    if (!chip || ev.target !== chip) return;
    ev.preventDefault();
    ev.stopPropagation();
    const from = qtoField(chip), left = ev.key === 'ArrowLeft';
    const next = moveField(qto.spec, from, { list: from.list, i: left ? from.i - 1 : from.i + 2 });
    if (!next) return;
    qto.spec = next;
    apply();
    $(`#q-bar .q-chip[data-field="${from.list}:${left ? from.i - 1 : from.i + 1}"]`)?.focus();
  });
}

/** Quantities of the Areas alone, by these parameters, these numbers added up. */
function showQuantitiesOfAreas(groupBy, columns) {
  qto.spec = { groupBy, columns: [countColumn(), ...columns.map((name) => ({ name, agg: 'sum' }))], itemize: false, sort: null, of: 'areas' };
  saveQto();
  if (qtoEl.hidden) togglePanel($('#tb-qto'), qtoEl, true);
  renderQto();
}

/** A number's column beside another's, when that one is there and it is not. */
function addQtoColumn(name, after) {
  const list = qto.spec.columns, at = list.findIndex((c) => c.name === after && c.formula == null);
  if (at < 0 || list.some((c) => c.name === name)) return;
  list.splice(at + 1, 0, { name, agg: 'sum' });
  saveQto();
  if (!qtoEl.hidden) renderQto();
}

function setupQto() {
  for (const b of document.querySelectorAll('#q-of button')) {   // the elements, the areas or both
    b.addEventListener('click', () => {
      if (b.dataset.of === 'both') delete qto.spec.of; else qto.spec.of = b.dataset.of;
      saveQto();
      renderQto();
    });
  }
  if (!loadQto()) {
    qto.spec.columns = startColumns();
    qtoAsMade = qto.spec;
  }
  if (qto.height) qtoEl.style.height = `${qto.height}px`;
  trackHeight(qtoEl, '--qto-h');
  // grouping and columns: shown on wide screens; on phones the table needs the room
  const setupBtn = $('#q-setup'), bar = $('#q-bar');
  const showBar = (open) => { bar.hidden = !open; setupBtn.setAttribute('aria-expanded', String(open)); };
  showBar(!onePanel());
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
    if (!qto.spec.columns.some((c) => c.formula == null && !c.count && c.name === n)) qto.spec.columns.push({ name: n, agg: 'sum' });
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
    const [gone] = qto.spec.columns.splice(Number(b.dataset.c), 1);
    if (gone?.count) qto.spec.count = false;   // taken away, not first again next time
    changed(true);
  });
  $('#q-count-add').addEventListener('click', () => {
    qto.spec.columns.unshift(countColumn());
    delete qto.spec.count;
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
  setupQtoDrag(() => changed());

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
      const list = seenOf(r.members.map((m) => qto.items[m]));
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
    const sheet = toSheet(qto.table, `Quantities – ${ownInfo().document ?? 'model'}`, qtoMeta(), qtoIds());
    saveFile(new Blob([xlsx({ name: 'Quantities', ...sheet })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      `${fileBase()}_quantities.xlsx`);
  });
  $('#q-csv').addEventListener('click', () => {
    saveFile(new Blob([toCsv(qto.table, undefined, qtoIds())], { type: 'text/csv;charset=utf-8' }), `${fileBase()}_quantities.csv`);
  });

  // drag the top edge (or arrow keys on it) to make the table taller or lower
  const grip = $('#q-grip');
  const start = () => { const h0 = qtoEl.offsetHeight; return (dy) => setQtoHeight(h0 - dy); };
  dragged(grip, start, () => saveQto(false));
  dragged($('#qto .q-head'), () => (isPhone() ? start() : null), () => saveQto(false));   // a finger finds the header sooner
  grip.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
    ev.preventDefault();
    setQtoHeight(qtoEl.offsetHeight + (ev.key === 'ArrowUp' ? 40 : -40));
    saveQto(false);
  });
  $('#q-close').addEventListener('click', () => togglePanel($('#tb-qto'), qtoEl, false));
}

/** The first file's own root extras: what the scene is called by (a newer version keeps the scene's frame, not its name and date). */
const ownInfo = () => models[0]?.info ?? frames.info;
/** "<document>_<view>", safe as a file name; without a view (an IFC, a drawing) the document's name. */
const fileBase = () => [ownInfo().document ?? 'model', ownInfo().view].filter(Boolean).join('_').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_');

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

/** The .glb of each file (unpacked): the export's own name for one, the file names for several. */
async function downloadGlb() {
  const safe = (s) => s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_');
  const list = [...models];
  const blobs = await Promise.all(list.map(async (r) => new Blob([await gunzipBlob(await r.packed)], { type: 'model/gltf-binary' })));
  list.forEach((r, i) => saveFile(blobs[i], list.length > 1 ? `${safe(r.name)}.glb` : `${fileBase()}.glb`));
}

/**
 * The files' block for Save file: none for a plain export (one file, the scene's own, not
 * moved, under its own name), so such a page is written as the exporter wrote it. Its entry is m1
 * then: one that has another (it came beside a file since taken out) needs the block to keep it.
 */
function modelsMeta() {
  const [r] = models, plain = models.length === 1 && r.key === newKey([]) && r.info === frames.info && !isMoved(r) && !r.placement && r.name === ownName(r.info);
  if (plain) return null;
  return {
    version: 1, scene: sceneFrame(frames.info),
    models: models.map((r) => ({
      key: r.key, name: r.name, move: r.move, ...(r.rotate ? { rotate: r.rotate, pivot: r.pivot } : {}), ...(r.placement ? { placement: r.placement } : {}),
    })),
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

// What a view remembers, and how each feature saves and takes back its state: viewstate.js.
const viewState = new ViewState(viewFeatures({
  camera, controls, explode, filter, facets: FACETS, look, lookLater: waitForParts, colour, cuts, qto, models, axes, byKey,
  fly: flyTo,
  fitAll: (animate) => fit(model, animate),
  resultMode: { get: () => resultMode, set: (m) => { resultMode = m; } },
  pickedColours: { get: pickedColours, set: (c) => pickedByView('colours', cleanColours(c)) },
  pickedTransparency: { get: pickedTransparency, set: (t) => pickedByView('transparency', cleanTransparencies(t)) },
  measure: () => measure,
  measuresShown,
  qtoOpen: { get: () => !qtoEl.hidden, set: (open) => togglePanel($('#tb-qto'), qtoEl, open) },
  grid: { get: () => gridOn, set: showGrid },
  // Parts visibility, in a scene with Zones
  parts: { get: () => (zones.list.length ? zones.show : null), set: (mode) => setShow(mode, false) },
  clash: { get: () => clash.looked.get(), set: (x) => clash.looked.set(x), show: (x) => clash.looked.show(x) },
  // the current one last: it is current again when the view is shown
  selection: {
    get: () => (selection.current ? [...selection.all.filter((e) => e !== selection.current), selection.current] : []),
    set: (list) => { if (selection.set(list)) selectionChanged(); },
  },
}), { draw: drawView });

/** The measurements were replaced: a half-made one ends, the list shows them. */
function measuresShown() {
  if (mState.first) { mState.first = null; measure.preview(null); syncMeasure(); }
  renderMeasures();
}

/** After a view was taken (viewstate.js): its panels show it, and the scene is drawn once. changed: the features it set. */
function drawView(changed, { animate }) {
  if (changed.has('filter')) {
    dropGoneTicks();
    $('#f-search').value = filter.search;
    $('#f-combine').value = filter.combine;
    for (const det of document.querySelectorAll('#f-facets details')) det.sync();
    renderRules();
  }
  renderFilterMode();
  if (changed.has('colour')) $('#c-field').value = colour.field;
  if (changed.has('explode')) {
    const pct = Math.round(explode.f * 100);
    $('#explode-amount').value = String(pct);
    $('#explode-value').textContent = `${pct}%`;
    for (const b of document.querySelectorAll('#explode-mode button')) b.setAttribute('aria-pressed', String(b.dataset.mode === explode.mode));
  }
  countMatches();
  if (changed.has('colour')) colourElements();
  applyVisibility({ follow: false });   // the one draw
  if (changed.has('colour')) renderLegend();
  if (changed.has('explode') || explode.f > 0) updateExplode(animate);
  if (changed.has('files')) renderFiles();
  if (changed.has('measures')) retakeLasers(measure.items.filter((m) => m.stale));   // a File moved since the view was saved
  invalidate(2);
}

function renderViews() {
  const list = $('#v-list');
  list.innerHTML = views.list.map((v, i) =>
    `<li data-i="${i}"${i === views.current ? ' aria-current="true"' : ''}>` +
    `<button type="button" class="v-go" data-a="go" title="Show this view"><span class="v-name">${esc(v.name)}</span>` +
    `<span class="v-sum">${esc(viewState.describe(v.state))}</span></button>` +
    `<button type="button" class="ghost" data-a="update" title="Replace this view with what is shown now">Update</button>` +
    `<button type="button" class="icon" data-a="remove" title="Delete this view" aria-label="Delete ${esc(v.name)}">×</button></li>`).join('');
  const badge = $('#tb-views-n');
  badge.hidden = !views.list.length;
  badge.textContent = String(views.list.length);
  const note = $('#v-note');
  if (views.saving) note.textContent = 'Saving the file…';
  else if (views.dirty) note.textContent = 'These views are not in the file yet: Save file writes a copy of this page with them.';
  else if (ownDirty) note.textContent = 'The own parameters\' values are not in the file yet: Save file writes a copy of this page with them.';
  else if (zonesDirty) note.textContent = 'The zones are not in the file yet: Save file writes a copy of this page with them.';
  else if (areasDirty) note.textContent = 'The areas are not in the file yet: Save file writes a copy of this page with them.';
  else if (clashesDirty) note.textContent = 'The clash checks are not in the file yet: Save file writes a copy of this page with them.';
  else if (densitiesDirty) note.textContent = 'The densities are not in the file yet: Save file writes a copy of this page with them.';
  else if (views.savedAt) note.textContent = `Saved at ${views.savedAt}. The file opens as you left it, with these views.`;
  else note.textContent = 'Save file writes a copy of this page that opens as you leave it now: the same view, filter, colours, cuts and measurements, with the views listed here.';
  $('#v-file').disabled = views.saving;
  $('#tb-save').disabled = views.saving;
}

function saveView(name) {
  let n = views.list.length + 1;
  while (views.list.some((v) => v.name === `View ${n}`)) n++;   // without a name it never takes another's place
  const label = name.trim() || `View ${n}`;
  const i = views.list.findIndex((v) => v.name === label);
  const v = { name: label, state: viewState.capture() };
  if (i >= 0) views.list[i] = v; else views.list.push(v);
  views.current = i >= 0 ? i : views.list.length - 1;
  views.dirty = true;
  renderViews();
}

// this page is PB Viewer's own, with no file in it: a copy of it kept on a disk is no place to save a scene to
const appPage = !modelTags().length;
/** The name of the file this page is, or what the scene is called when it is none. */
function ownFileName() {
  const last = decodeURIComponent(location.pathname.split('/').pop() || '');
  return /\.html?$/i.test(last) ? last : `${fileBase()}.html`;
}
/** What to save the scene under: the same name (it replaces the file where the reader picks that); in PB Viewer's own page, what the scene is called. */
const pageFileName = () => (appPage ? `${fileBase()}.html` : ownFileName());

/** What was changed since the page was opened or saved, put out; again(): that is so still (the file could not be written). */
function takeUnsaved() {
  const was = [views.dirty, ownDirty, zonesDirty, areasDirty, clashesDirty, densitiesDirty];
  views.dirty = ownDirty = zonesDirty = areasDirty = clashesDirty = densitiesDirty = false;
  return () => {
    views.dirty ||= was[0]; ownDirty ||= was[1]; zonesDirty ||= was[2];
    areasDirty ||= was[3]; clashesDirty ||= was[4]; densitiesDirty ||= was[5];
  };
}

/** The files' .glb as text, once no cutting is under way (the Parts have own values, and may be hidden): file -> base64. */
async function packedFiles() {
  const out = new Map();
  for (;;) {
    const cut = recutting;
    await cut;
    for (const r of [...models]) if (!out.has(r)) out.set(r, await base64Of(await r.packed));
    if (recutting === cut && models.every((r) => out.has(r))) return out;   // (a file came or the zones changed meanwhile: again)
  }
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
  let unsaved = null;
  try {
    const packed = await packedFiles();
    // from here to the write nothing waits: what is written goes together, and what is changed while it is written is not in it
    // only the files in the scene: views here keep a file taken out, the saved page does not have it
    const present = new Set(models.map((r) => r.key));
    const data = {
      version: VIEW_VERSION, savedAt: new Date().toISOString(), start: viewState.capture(),
      views: views.list.map((v) => ({ ...v, state: viewState.only(v.state, present) })),
    };
    const list = models.map((r) => ({ key: r.key, base64: packed.get(r) }));
    const meta = modelsMeta();
    // own parameters: the values of the elements in the scene
    const params = ownParams.save(new Set([...byKey.keys(), ...zones.list.map((z) => zoneKey(z.id)), ...areas.list.flatMap(areaCard.keysOf)]));
    const blob = new Blob(pageParts(pageSource, data, meta ? list : list[0].base64, { meta, params, zones: zones.list.length ? zones.save(present) : null, areas: areas.save(present, zones.list.map((z) => z.id)), clashes: clash.save(), densities: saveDensities([...materialsNow().keys()]) }), { type: 'text/html' });
    unsaved = takeUnsaved();
    if (handle) {
      const w = await handle.createWritable();
      await w.write(blob);
      await w.close();
    } else {
      saveFile(blob, name);
    }
    views.savedAt = timeOf(new Date());
  } catch (err) {
    console.error(err);
    unsaved?.();
    $('#v-note').textContent = `Could not save the file: ${err?.message ?? err}`;
    views.saving = false;
    $('#v-file').disabled = false;
    $('#tb-save').disabled = false;
    togglePanel($('#tb-views'), $('#views'), true);   // where the note says why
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
    if (b.dataset.a === 'go') { views.current = i; viewState.apply(v.state); }
    else if (b.dataset.a === 'update') { v.state = viewState.capture(); views.current = i; views.dirty = true; }
    else if (b.dataset.a === 'remove') {
      views.list.splice(i, 1);
      views.current = views.current === i ? -1 : views.current > i ? views.current - 1 : views.current;
      views.dirty = true;
    }
    renderViews();
  });
  $('#v-home').addEventListener('click', () => { views.current = -1; viewState.apply(viewState.home()); renderViews(); });
  $('#v-file').addEventListener('click', saveWithViews);
  $('#tb-save').addEventListener('click', saveWithViews);
  $('#v-close').addEventListener('click', () => togglePanel($('#tb-views'), $('#views'), false));
  // the views live in the page until the file is saved
  window.addEventListener('beforeunload', (ev) => {
    if (!views.saving && !views.dirty && !ownDirty && !zonesDirty && !areasDirty && !clashesDirty && !densitiesDirty) return;
    ev.preventDefault();
    ev.returnValue = '';
  });
  if (!pageSource) { $('#v-file').hidden = true; $('#tb-save').hidden = true; }
  renderViews();
  // the file opens as it was left, with its views listed
  if (saved?.start) viewState.apply(saved.start, { animate: false, start: true });
  if (views.list.length) togglePanel($('#tb-views'), $('#views'), true);
}

// ---------- Zones and Parts (zones.js, partscene.js; CONTEXT.md: Zone, Part, Parts visibility) ----------
// The Zones card lists the Zones (the first wins where they overlap) and makes new ones: a box
// from the Box cut, a band between two heights, segments along a line picked by two points, or
// along an alignment axis between its stations.
// Every change is one step in the Undo history; the Elements are cut again (only those whose
// Zones changed) and drawn. Save file keeps the Zones, and the page cuts again when it opens.
const zones = new Zones(savedZones);
const parts = new Parts();
// the Areas card (areapanel.js; CONTEXT.md: Area, Area type): what it needs of the rest; the list, and those in the scene
const areaCard = areaPanel({
  esc, noteIn, look, selection, selectionChanged, frames, clickModes, zones, ownParams, overlay, viewport, panel, invalidate, nameOf: elementName, select, swatchLabel,
  itemAt: (ev) => byObject.get(elementAt(ev)?.obj),
  element: (key) => elements.find((e) => e.key === key),
  faceHit: (ev) => {
    rayFrom(ev);
    const hit = firstHit();
    return hit?.face ? { e: hit.e, at: frames.raysAsBuilt ? hit.point : frames.built(hit.e, hit.point), normal: hit.normal } : null;
  },
  pressed: () => !!down,
  tip: showTip,
  card: { open: () => { togglePanel($('#tb-areas'), $('#areas'), true); return !$('#areas').hidden; }, close: () => closeCard($('#tb-areas'), $('#areas')) },
  changed: () => { areasDirty = true; renderViews(); },
  update: updateAreas, whenPlaced: (run) => { whenPlaced.push(run); },
  step: (s) => { undoHistory.push(s); },
  dropStep: (s) => { const at = undoHistory.indexOf(s); if (at < 0) return []; undoHistory.splice(at, 1); return undoHistory.slice(at); },
  picker: { open: openColourPicker, close: closeColourPicker, sync: syncPicker, type: () => cpTarget?.type ?? null },
  quantities: { show: showQuantitiesOfAreas, add: addQtoColumn },
  sketch: {
    form: () => zoneForm,
    begin: (more) => { clickModes.end(sketchMode); select(null); zoneForm = { ...newSketch(), ...more }; clickModes.start(sketchMode); },
    changed: () => sketchChanged(), render: renderZoneForm, end: () => clickModes.end(sketchMode),
  },
}, savedAreas);
const { areas, items: areaItems } = areaCard;
areaItems.around = { list: () => elements, now: () => models.map((r) => `${r.root.uuid} ${r.root.matrixWorld.elements}`).join() };
areaItems.zonesOf = (e, c) => zones.list.filter((z) => !z.only || z.only.includes(e.key))
  .map((z) => ({ id: z.id, cells: zoneCells(z).map((cell) => cell.map(({ n, d }) => ({ n, d: d - n[0] * c.x - n[1] * c.y - n[2] * c.z }))) }));
// the Clashes card (clashpanel.js; CONTEXT.md: Clash check, Clash): what it needs of the rest
const clash = clashPanel({
  esc, noteIn, overlay, marks, camera, controls, elements, models, byKey, look, selection, nameOf: elementName, resolveName, onPhone,
  select: (e) => select(e.obj),
  unselect: () => { if (selection.clear()) selectionChanged(); },
  filterNow: () => (filterActive(filter) ? viewState.features.find((f) => f.name === 'filter').save().filter : null), refusedRules,
  isolated: () => look.summary().isolated != null,
  survey: (at) => { const own = frames.own(new THREE.Vector3(...at)); return frames.surveyOf(own) ?? own; },
  free: () => freeShare(100),
  fly: flyTo,
  apply: () => applyVisibility(),
  unexplode: () => {
    const was = Math.round(explode.f * 100);
    if (was) setExplode(0, false);
    return was;
  },
  explode: (pct) => setExplode(pct),
  invalidate,
  changed: () => { clashesDirty = true; renderViews(); },
  step: (s) => { undoHistory.push(s); },
  dropStep: (s) => { const at = undoHistory.indexOf(s); if (at >= 0) undoHistory.splice(at, 1); },
  saveFile, fileBase,
  card: (open) => togglePanel($('#tb-clashes'), $('#clashes'), open),
}, savedClashes);
let areasDirty = false;                  // Areas changed since the page was opened or saved
let clashesDirty = false;                // clash checks changed since the page was opened or saved
let cutting = false;                     // the Elements are being cut into Parts now (recut)
let zonesDirty = false;              // Zones changed since the page was opened or saved
let recutting = Promise.resolve();   // the cutting under way, and the new names shown after it (zoneRenamed)
let cutsAsked = 0;                   // cuttings asked for and not begun yet
let zoneForm = null;                 // the form under the + buttons: { kind: 'heights' | 'split' | 'sketch', ... }
                                     // split: { a, b } the two points, or { axis: { key, plan } } along an axis
let zoneShown = null;                // the Zone whose outline is drawn: its id
let zoneOutline = null;
// The labels, one for each Zone: { id, el, spots: [{ x, at, on }], size }: where it may go as built
// (at), each with the Part or Element it goes with (x) and the place there it stands on (on, see
// standsOn), the first of them that shows taken (labelSpot): a sketched Zone's in its piece, on the
// face drawn on; another kind's on top of each of its Parts and Elements, the largest in plan
// first. size: its [width, height] on screen, once shown.
let zoneLabels = [];
let zoneLabelsOn = true;             // Labels on the faces, in the Zones card
const LABEL_KEY = 'rte-zone-label';  // what they show, kept in this browser: area, length or volume
let zoneLabelWhat = (() => {
  try { const v = localStorage.getItem(LABEL_KEY); if (['area', 'length', 'volume'].includes(v)) return v; } catch { /* storage blocked */ }
  return 'area';
})();
const zoneSteps = new WeakSet();
const ZONE_LINE = 0x7048e8;

/** Parts visibility (and the filter, which Parts take from their Element): what is in the scene. */
function syncParts() {
  const mode = zones.show;
  for (const e of elements) e.absent = mode === 'parts' && !!e.parts;
  for (const p of parts.byKey.values()) p.absent = mode === 'original';
}

/**
 * Whether an element or Part is in the scene (Parts visibility): Show Parts, the Elements not
 * cut and the Parts; Show Original, the Elements; Show Both, all of them.
 */
const inScene = (e) => (e.area ? !e.absent : e.part ? zones.show !== 'original' : !(e.parts && zones.show === 'parts'));
/** Every Element, Part and Area. */
const allItems = () => (parts.byKey.size || areaItems.size ? [...elements, ...parts.byKey.values(), ...areaItems.all] : elements);
/** What is in the scene: what the Filter counts and lists. */
const sceneItems = () => (parts.byKey.size || areaItems.size ? allItems().filter(inScene) : elements);
/** What Quantities and Colour by count, each once (Show Both: the Parts, not the Elements they cut), and the Areas. cut: the Parts with Show Original on too. */
const countedItems = (cut = false) => {
  const list = parts.byKey.size && (cut || zones.show !== 'original') ? [...elements.filter((e) => !e.parts), ...parts.byKey.values()] : elements;
  return areaItems.size ? [...list, ...areaItems.all] : list;
};
/** What those are called; of: 'elements' or 'areas' when only they are meant. */
const countedWord = (of = 'both', cut = false) => {
  if (of === 'areas') return 'areas';
  const words = parts.byKey.size && (cut || zones.show !== 'original') ? ['elements', 'parts'] : ['elements'];
  if (areaItems.size && of === 'both') words.push('areas');
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0];
};

// ---------- own values on Parts and Zones (CONTEXT.md, Own parameter) ----------
// A Zone's values are kept by zoneKey(id). What a Part shows: its own, else its Zone's, else its
// Element's; an Element wholly in a Zone: its own, else the Zone's (d.own, what Filter, Colour by
// and Quantities read); a piece of a split Area: its own, else all of the Area's. Of a number that
// adds up each takes its share (500 kg: 200 and 300; d.ownNumbers has the exact ones), so that it
// counts once in a total. A cut Element shows only its own.
const zoneKey = (id) => `zone:${id}`;
let layered = new Set();   // what shows values it takes from a Zone or an Element
let zoneShare = new Map();   // a Part or an Element in a Zone -> its share of the Zone's own numbers (zones.js zoneShares)
/** The key of all of a split Area, for one of its pieces: values set on it before it was split are its pieces' too. */
const wholeKey = (a) => areaKey({ on: a.of.key, id: a.id });
let panelZone = null;      // the Zone whose values the details panel shows, or null
/** A value set on `key`, as one with this share of it takes it: { text, value, share: null when it takes all of it }, or null. */
function ofValue(key, def, share) {
  const value = ownParams.get(key, def.name);
  if (value == null) return null;
  const text = valueText(def, value), part = def.kind === 'number' ? ownShare(def.name, text, value, share) : null;
  return part ? { ...part, share } : { text, value, share: null };
}
/** What x takes for an own parameter it has no value of itself: ofValue's, with from (whose it is, for the details), or null. */
function takes(x, def) {
  if (x.split) {
    const all = x.mark.items.reduce((n, a) => n + a.m.net, 0), v = ofValue(wholeKey(x), def, all > 0 ? x.m.net / all : 1 / x.mark.items.length);
    return v && { ...v, from: `all of ${areaName(x)}` };
  }
  const z = x.zone ? ofValue(zoneKey(x.zone), def, zoneShare.get(x) ?? 0) : null;
  if (z) return z.share === 0 ? null : { ...z, from: zones.get(x.zone)?.name };   // (without a volume it has no share)
  const v = x.part ? ofValue(x.of.key, def, x.d.share) : null;
  return v && { ...v, from: '' };
}
/** d.own and d.ownNumbers of what may take values. */
function takeOwn(x, defs = ownParams.defs) {
  const own = ownParams.row(x.key), taken = {}, exact = {};
  for (const def of defs) {
    const v = def.name in own ? null : takes(x, def);
    if (!v) continue;
    taken[def.name] = v.text;
    if (v.share != null) exact[def.name] = v.value;
  }
  x.d.own = { ...taken, ...own };
  x.d.ownNumbers = exact;
  x.text = searchText(x.d);
}
function layerOwn() {
  const defs = ownParams.defs, inZones = new Map();
  for (const x of [...parts.byKey.values(), ...elements]) if (x.zone) { if (!inZones.has(x.zone)) inZones.set(x.zone, []); inZones.get(x.zone).push(x); }
  zoneShare = new Map([...inZones.values()].flatMap((list) => { const shares = zoneShares(list.map((x) => x.d)); return list.map((x, i) => [x, shares[i]]); }));
  const now = new Set([...parts.byKey.values(), ...elements.filter((e) => e.zone), ...areaItems.all.filter((a) => a.split)]);
  for (const x of now) takeOwn(x, defs);
  for (const x of layered) if (!now.has(x) && !x.part) { x.d.own = ownParams.row(x.key); delete x.d.ownNumbers; x.text = searchText(x.d); }
  layered = now;
}

/**
 * What the items with these keys take for a parameter, when they all take the same: { text, from:
 * ' · from Zone 1', ' (shared) · Zone 1' for a share of its number, ' (shared)' for one of its
 * Element's }; { varies: true } when they have different shares; else null.
 */
function inheritedOwn(keys, def) {
  let out = null, varies = false;
  for (const k of keys) {
    const x = byKey.get(k), v = x && takes(x, def);
    if (!v) return null;
    const shared = v.share != null, now = { text: v.text, shared, from: shared ? `${v.from ? ' (shared)' : sharedMark(x.d)}${v.from && ` · ${v.from}`}` : ` · from ${v.from || 'its element'}` };
    if (out && (out.text !== now.text || out.from !== now.from)) { if (!out.shared || !shared) return null; varies = true; }
    out = now;
  }
  return varies ? { varies } : out;
}

/** A Zone in the details panel: its own parameter values, which its Parts and the Elements wholly in it take. */
function showZonePanel(id) {
  const z = zones.get(id);
  if (!z) return;
  ownBeforePanel();
  if (panelZone !== id) ownNoteState = null;
  panelZone = id;
  panel.innerHTML = `
    <header class="p-head">
      <div class="p-grip" aria-hidden="true"></div>
      <span class="chip">Zone</span>
      ${PROPS_FOLD}<button class="icon p-close" id="close" type="button" title="Close (Esc)" aria-label="Close">×</button>
    </header>
    <div class="p-body">
    <h2>${esc(z.name)}</h2>
    <p class="note z-panel-what">${esc(zoneWhat(z))}.</p>
    <section class="z-in" aria-label="In this zone"></section>
    ${ownGroup()}
    <p class="note">What is in the zone takes these values where it has none of its own. A number that adds up, such as kg or m³, is all of the zone's: it is shared by volume. A price, a percentage or a height is the same on each.</p>
    </div>`;
  renderZoneTotals();
  panel.hidden = false;
  ownShownKeys = ownKeys();
  sheetChanged();
  $('#close').onclick = () => closeZonePanel();
}
/** The warning beside a mass that is not complete: a click opens the densities at the first that is missing. off: a quiet word that the densities are off; to the switch. */
const massWarningButton = (text, off = false) => `<button type="button" class="mass-warn${off ? ' off' : ''}" title="Open the densities">${off ? '' : ICONS.warning}<span>${esc(text)}</span></button>`;
/** What is in the Zone the details panel shows, added up in full: how much, and of how many it is not known. */
function renderZoneTotals({ byZone } = totalsNow()) {
  const el = panelZone && panel.querySelector('.z-in');
  if (!el) return;
  const z = byZone.get(panelZone), open = !!el.querySelector('details')?.open;
  if (!z) { el.innerHTML = '<p class="note">Nothing is in it.</p>'; return; }
  const n = { part: [...parts.byKey.values()].filter((p) => p.zone === panelZone).length };
  n.whole = z.n - n.part;
  const row = (name, t, some = '') => `<tr data-t="${esc(name)}"><th>${esc(name)}</th><td>${t ? esc(totalText(t)) : '–'}${some && ` <small>${some}</small>`}</td></tr>`;
  const without = (name) => { const k = z.n - (z.sums.get(name)?.n ?? 0); return k ? `${k === z.n ? 'none has one' : `${k} of ${z.n} ${k === 1 ? 'has' : 'have'} none`}${name === MASS_TOTAL ? offWord(k, z.gap.off) : ''}` : ''; };
  const warning = massWarning(z.gap);
  const names = [...z.sums.keys()].filter((k) => !(k in TOTALS)).sort((a, b) => a.localeCompare(b)), own = names.filter((k) => z.sums.get(k).own), rest = names.filter((k) => !z.sums.get(k).own);
  el.innerHTML = `<h3>In this zone: ${[n.part ? plural(n.part, 'part') : '', n.whole ? plural(n.whole, 'whole element') : ''].filter(Boolean).join(', ')}</h3>
    <table class="key">${Object.keys(TOTALS).map((k) => row(k, z.sums.get(k), without(k))).join('')}${own.map((k) => row(k, z.sums.get(k))).join('')}</table>
    ${warning ? massWarningButton(warning) : ''}
    <div class="ctl-row"><button type="button" class="link" data-z-dens>Densities…</button></div>
    ${rest.length ? `<details${open ? ' open' : ''}><summary>Other totals <span>${rest.length}</span></summary><table>${rest.map((k) => row(k, z.sums.get(k))).join('')}</table></details>` : ''}`;
  el.querySelector('[data-z-dens]').onclick = () => showDensities();
  const warned = el.querySelector('.mass-warn');
  if (warned) warned.onclick = () => showDensities(z.gap.materials);
}
function closeZonePanel() {
  ownBeforePanel();
  panelZone = null;
  if (selection.current) showPanel(selection.current.obj); else hidePanel();
  document.body.classList.toggle('inspecting', !panel.hidden);   // (what was selected may be gone since)
}

/** The Zones, or their names, are others: the cards, the scene (Quantities with it) and the details drawn again. */
function showZones() {
  renderZones();
  areaCard.render();
  applyVisibility({ valuesStay: true });
  if (selection.current && !panelZone) showPanel(selection.current.obj);   // a renamed Zone, a Part's new share (a Zone's Values: renderZones)
  invalidate(2);
}

/**
 * Cuts the Elements by the Zones again, then draws. One cutting at a time: a change made while
 * one runs is cut after it. status(text): where its progress is written.
 */
function recut({ status = null } = {}) {
  cutsAsked++;
  recutting = recutting.then(async () => {
    cutsAsked--;
    cutting = true;
    const turn = laterTurn;
    const busy = $('#z-busy');
    const say = status ?? ((t) => { busy.hidden = false; busy.textContent = t; });
    timesBuilt.cuttings++;
    const r = await parts.update(zones.list, elements, {
      pause: () => new Promise((res) => setTimeout(res)),
      progress: (n, of) => say(`Cutting the elements into parts… ${Math.round((100 * n) / of)}%`),
    });
    // the outside of what lies wholly in a Zone, for its totals: worked out once, with pauses in a big model
    const whole = elements.filter((e) => e.zone);
    for (let i = 0, at = performance.now(); i < whole.length; i++) {
      measureShape(whole[i]);
      if (performance.now() - at > 40) { say(`Measuring the surfaces… ${Math.round((100 * i) / whole.length)}%`); await new Promise((res) => setTimeout(res)); at = performance.now(); }
    }
    const fresh = r.made.filter((p) => p.colourEntries === undefined), rows = legendRows([...elements, ...parts.all, ...r.gone]);
    if (r.gone.length) {
      const gone = new Set(r.gone);
      for (const p of r.gone) { byObject.delete(p.obj); byKey.delete(p.key); }
      look.away(r.gone);
      if (selection.keep((x) => !gone.has(x))) selectionChanged({ valuesStay: true });
    }
    for (const p of r.made) { byObject.set(p.obj, p); byKey.set(p.key, p); }
    if (r.meshesOut.length) batches.remove(r.meshesOut);
    if (r.meshesIn.length) batches.build(r.meshesIn);
    cutting = false;
    placeAreas({ valuesStay: true });   // on the Parts as they are cut now
    look.setPartsAndAreas([...parts.all, ...areaItems.all]);
    giveLater(turn === laterTurn);
    // Filter, Colour by and Quantities read the Parts and the Zones' names (partscene.js)
    layerOwn();
    for (const e of elements) if (!layered.has(e)) e.text = searchText(e.d);
    refreshFilterData();
    countMatches();
    if (colourField()) colourElements();
    // (told by the legend rows they are in now)
    if (rows && rowsAreValues()) look.follow(rows, rowsOf, fresh); else look.cut(r.made);
    if (colourField()) renderLegend();
    busy.hidden = true;
    measureSketches();
    showZones();   // the table of Quantities with it
  }).catch((err) => {
    console.error(err);
    cutting = false;
    $('#z-busy').hidden = true;
    zoneNote(`Could not cut the elements: ${err?.message ?? err}`, null, true);
  });
  return recutting;
}

/**
 * A Zone has another name (or its old one back): what shows it or goes by it, with no Element cut again.
 * After the cutting under way, which may have begun with the name before.
 */
function zoneRenamed() {
  recutting = recutting.then(() => {
    if (cutsAsked) return;   // the Zones changed since too: the cutting for that shows the name with the rest
    const coloured = colourField() === 'Zone', rows = coloured && legendRows([...elements, ...parts.all]);
    for (const x of parts.rename(zones.list)) x.text = searchText(x.d);
    if (areas.list.length) {
      placeAreas({ valuesStay: true });   // their pieces have their Zones' names
      look.setPartsAndAreas([...parts.all, ...areaItems.all]);
    }
    dated.clear();   // (a name may be a date)
    listInOrder(listOrder);   // all but in order already: only an Element's Parts may change places
    buildFacets();   // and what is unticked or picked for the Zone goes by its new name (followZoneNames)
    countMatches();
    if (coloured) {
      colourElements();
      if (rows && rowsAreValues()) look.follow(rows, rowsOf, []);   // a row unticked stays so
      renderLegend();
    }
    showZones();
  }).catch((err) => {
    console.error(err);
    zoneNote(`Could not show the new name: ${err?.message ?? err}`, null, true);
  });
}

/** Shows the Parts, the original Elements or both. draw: false when a View draws afterwards (the table of Quantities is made with the drawing). */
function setShow(mode, draw = true) {
  if (!zones.setShow(mode)) return false;
  for (const b of document.querySelectorAll('#z-show button')) b.setAttribute('aria-pressed', String(b.dataset.show === zones.show));
  // what is in the scene and what is counted changed
  refreshFilterData();
  countMatches();
  if (colourField()) { colourElements(); renderLegend(); }
  if (draw) applyVisibility();
  return true;
}

// ---------- the note under the list, with Undo ----------
const zoneNote = (text, button = null, error = false) => noteIn($(zoneForm?.goal?.note ?? '#z-note'), text, button, error);

/** After a change (a step of zones.js), or its Undo: the Elements cut again, unless it was only a name. */
const cutOrRename = (step) => { if (step.kind === 'rename') zoneRenamed(); else recut(); };

/** After a change: into the Undo history, a note with Undo, and what the Zones cut follows. */
function zoneDone(step, more = '') {
  if (!step) return;
  zoneSteps.add(step);
  undoHistory.push(step);
  zonesDirty = true;
  renderViews();
  zoneNote(`${step.text}.${more}`, { label: 'Undo', run: () => {
    const at = undoHistory.indexOf(step);
    if (at >= 0) undoHistory.splice(at, 1);
    undoZone(step);
  } });
  cutOrRename(step);
}

function undoZone(step) {
  zones.undo(step);
  zonesDirty = true;
  renderViews();
  zoneNote(`Undone: ${step.text}.`);
  cutOrRename(step);
}

// ---------- heights as shown (Survey, or the scene File's own) and Scene y ----------
function heightShown(y) {
  const own = frames.own(new THREE.Vector3(0, y, 0));
  return (frames.surveyOf(own) ?? own)[2];
}
const sceneY = (h) => { const a = heightShown(0), b = heightShown(1); return (h - a) / (b - a); };
/** A height as shown, in the length unit, for a field and the list: "12.500". */
const heightText = (y) => U.lenN(heightShown(y));

/** The Element keys of the Selection (a Part, an Area: its Element's). */
const selectedKeys = () => [...new Set(selection.all.map((x) => (x.of ?? x).key))];

/** Shown (not Hidden, not a Ghost): the Element, or one of its Parts. */
const elementShown = (e) => look.of(e) === 'shown' || !!e.parts?.some((p) => look.of(p) === 'shown');

/** The Zones the form that is open edits: a sketch's, or the one whose box it is. */
const editedZones = (f) => (f?.edit ? zones.list.filter((z) => (f.kind === 'box' ? z.id === f.id : z.sketch === f.edit)) : []);
/** Whether clicks on the model are the form's (a sketch drawn, a box edited), not the Selection's: then + Select more is there. */
const clicksDraw = (f) => f?.kind === 'sketch' || f?.kind === 'box';

/**
 * What the Zones of the form that is open can divide (CONTEXT.md, Zone), a row of it to choose from
 * before Finish: [{ id, label, title, keys: the Elements (null: every one they cross; undefined: as
 * they are, a sketch edited), what: those in words, or null for every one }].
 */
function cutChoices(f) {
  const out = [], add = (id, label, keys, what, title) => out.push({ id, label, keys, what, title });
  const own = [...new Set(editedZones(f).map((z) => JSON.stringify(z.only)))];
  if (f?.edit && !['null', JSON.stringify([f.e?.key])].includes(own.join())) {
    const only = own.length === 1 ? JSON.parse(own[0]) : null;
    add('kept', only ? `As now (${only.length})` : 'As now', undefined, only ? `their ${plural(only.length, 'element')}` : 'what each does now', 'The elements they divide now');
  }
  if (f?.kind === 'sketch' && f.e) add('one', 'This element', [f.e.key], 'the element drawn on', 'Only the element drawn on');
  const keys = selectedKeys();
  add('sel', `Selected (${keys.length})`, keys, `the ${plural(keys.length, 'selected element')}`,
    clicksDraw(f) ? 'Only the elements selected: click more of them with + Select more' : 'Only the elements selected: click them in the model, Ctrl+click for more');
  const shown = elements.filter(elementShown);
  if (shown.length < elements.length) add('shown', `Shown (${shown.length})`, shown.map((e) => e.key), `the ${plural(shown.length, 'element')} shown`, 'Only what the filter, Hide and Isolate leave shown now');
  add('all', 'All', null, null, 'Every element they cross, in all files');
  return out;
}

/** The one chosen; until one is: the Selection's; else, when the filter, Hide, Isolate or a File switched off leaves some out, those shown; else the Element drawn on, or all. A sketch edited: as it is. */
function cutNow(f, choices = cutChoices(f)) {
  const is = (id) => choices.find((c) => c.id === id);
  if (f?.cuts && is(f.cuts)) return is(f.cuts);
  if (f?.edit) return is('kept') ?? (f.e && editedZones(f)[0]?.only ? is('one') : is('all'));
  return (selection.size ? is('sel') : is('shown') ?? is('one')) ?? is('all');
}

/** Whether another one is chosen than when what is edited (a box, a Sketch) was opened. */
const cutsChanged = (f) => !!(f?.edit && f.cuts) && cutNow(f).id !== cutNow({ ...f, cuts: null }).id;

/** The row of the form that chooses it. */
function cutRow(f) {
  const choices = cutChoices(f), now = cutNow(f, choices);
  return '<div class="ctl-row z-cut"><span>Cuts</span><div class="seg" role="group" aria-label="Which elements are cut">' +
    choices.map((c) => `<button type="button" data-cut="${c.id}" aria-pressed="${c === now}" title="${esc(c.title)}">${esc(c.label)}</button>`).join('') + '</div>' +
    (clicksDraw(f) && now.id === 'sel' ? `<button type="button" class="ghost" data-za="pick-cut" aria-pressed="${!!f.picking}">${f.picking ? 'Done' : '+ Select more'}</button>` : '') + '</div>' +
    (f.picking ? '<p class="note">Click elements to add them, or again to take them off. Enter, Esc or Done: back to ' + (f.kind === 'box' ? 'the box' : 'drawing') + '.</p>'
      : !clicksDraw(f) && now.id === 'sel' && !now.keys.length ? '<p class="note">Click what to cut in the model; Ctrl+click for more.</p>' : '');
}

/** A choice clicked. Selected with nothing selected yet, in a sketch: the element drawn on, and clicks add more; editing a box: clicks add them. */
function chooseCut(id) {
  const f = zoneForm;
  f.cuts = id;
  f.picking = id === 'sel' && clicksDraw(f) && !selection.size;
  if (f.picking && f.e && selection.set(f.e.absent && f.e.parts ? f.e.parts : [f.e])) selectionChanged();
  pickingChanged();
}

/** + Select more (of a sketch, a box edited) on or off: clicks on the model choose what is cut, then draw again. */
function pickingChanged() {
  if (zoneForm?.picking) { hidePanel(); document.body.classList.remove('inspecting'); }   // the model free to click
  drawSketchAim(null);
  showTip(null);
  measure?.preview(null);
  viewport.classList.remove('on-handle');
  renderZoneForm();
}
/** What a click there would choose: { x: what is there, e: its Element, has: whether it is chosen }, or null. */
function cutAt(ev) {
  const x = byObject.get(elementAt(ev)?.obj), e = x?.of ?? x;
  return e ? { x: x.area ? x.on : x, e, has: selection.all.some((y) => (y.of ?? y) === e) } : null;
}
function pickToCut(ev) {
  const at = cutAt(ev);
  if (!at) return;
  if (at.has) { for (const y of selection.all) if ((y.of ?? y) === at.e) selection.drop(y); } else selection.click(at.x, 'toggle');
  selectionChanged();
  hoverToCut(ev);
}
function hoverToCut(ev) {
  const at = cutAt(ev);
  showTip(at ? `${elementName(at.x)}\n${at.has ? 'click to leave it out' : 'click to cut it too'}` : '', ev);
}

function addZones(specs) {
  const only = cutNow(zoneForm);
  if (only.id === 'sel' && !only.keys.length) { zoneNote('Nothing is selected to cut: click it in the model, or choose All.', null, true); return; }
  const r = zones.add(specs.map((z) => ({ ...z, only: only.keys })));
  zoneForm = null;
  zoneDone(r.step, dividesText(r.added, only));
}

/** Those of the Zones that reach into none of the Elements they divide (any: into none at all): by the Elements' boxes, then by their triangles (zones.js solidMeets); a drawing's lines, never cut, when they lie in it. */
function crossNone(list, any = false) {
  let left = list.map((z) => ({ z, cells: zoneCells(z), only: z.only && !any ? new Set(z.only) : null }));
  for (const e of elements) {
    if (!left.length) break;
    const box = { min: e.box0.min.toArray(), max: e.box0.max.toArray() };
    let solid = null;
    left = left.filter(({ cells, only }) => {
      const where = only && !only.has(e.key) ? 'out' : boxAgainst(cells, box);
      if (where !== 'cross') return where === 'out';
      solid ??= asBuiltSolid(e);
      return !solidMeets(cells, solid.s, solid.c.toArray());
    });
  }
  return left.map(({ z }) => z);
}

/** What the Zones just made or changed divide, for their note: cuts (cutChoices'; what null: every one; none: not said), and which of them cross none of it. */
function dividesText(list, cuts = null) {
  const one = list.length === 1, off = crossNone(list), every = off.length === list.length;
  const what = cuts?.what ?? `every element ${one ? 'it crosses' : 'they cross'}`;
  const says = cuts && !(every && off.length) ? ` ${one ? 'It divides' : 'They divide'} ${what}.` : '';
  if (!off.length) return says;
  const names = off.length > 3 ? `${off.slice(0, 3).map((z) => z.name).join(', ')} and ${off.length - 3} more` : off.map((z) => z.name).join(', ');
  const many = off.length > 1, who = every ? (many ? 'They' : 'It') : names;
  if (!off[0].only) return `${says} ${who} ${many ? 'cross' : 'crosses'} no element.`;
  const nothing = crossNone(off, true).length === off.length;
  const them = every && cuts?.what ? cuts.what : off[0].only.length === 1 ? 'it' : 'any of them';
  return `${says} ${who} ${many ? 'do' : 'does'} not cross ${them}${nothing ? ', nor any other element' : `: every one, in ${many ? 'their' : 'its'} row, cuts what is there`}.`;
}

/** A row's every one, only the selected, + and − the selected. */
const divideOnly = (id, keys) => { const { step } = zones.setOnly(id, keys); zoneDone(step, dividesText([zones.get(id)])); };

/** Clear all: every Zone removed, once the question is answered; one Undo. */
function clearZones() {
  const n = zones.list.length, k = areas.list.filter((a) => a.part != null).length;
  if (!n) return;
  if (!window.confirm(`Remove ${n === 1 ? 'the zone' : `all ${n} zones`}? The elements are whole again${k ? `, and ${plural(k, 'area')} marked on their parts ${k === 1 ? 'is' : 'are'} no longer counted` : ''}. Undo brings ${n === 1 ? 'it' : 'them'} back.`)) return;
  zoneDone(zones.clear().step);
}

// ---------- the card ----------
const zoneBox = (z) => {
  const [w, h, d] = [0, 1, 2].map((i) => z.max[i] - z.min[i]);
  return `Box ${U.lenN(w)} × ${U.len(d)}, ${U.len(h)} high`;
};
/** The same of a box with arrows (cuts.js box): "Box 8.943 × 4.943 m, 3.943 m high". */
const boxSize = (b) => zoneBox({ min: b.box.min.toArray(), max: b.box.max.toArray() });
const areaText = (a) => U.area(a);
/** A sketched Zone's area: of the faces on the plane drawn on that are in it, once it is cut (measureSketches); as drawn until then, or where there is none. */
let sketchAreas = new Map();
const sketchArea = (z) => sketchAreas.get(z.id) || z.area;
function measureSketches() {
  const inZone = whatIsIn();
  sketchAreas = new Map(zones.list.filter((z) => z.kind === 'sketch').map((z) => [z.id, faceArea(z, inZone.get(z.id))]));
}
/** The Parts and the whole Elements in each Zone: id -> [record, ...]. */
function whatIsIn() {
  const inZone = new Map(zones.list.map((z) => [z.id, []]));
  for (const p of parts.byKey.values()) inZone.get(p.zone)?.push(p);
  for (const e of elements) if (e.zone) inZone.get(e.zone)?.push(e);
  return inZone;
}
function zoneWhat(z) {
  if (z.kind === 'box') return zoneBox(z);
  if (z.kind === 'heights') return `Heights ${heightText(z.from)} to ${heightText(z.to)} ${U.unitOf('length')}`;
  if (z.kind === 'sketch') return `A piece of ${z.sketch}, ${areaText(sketchArea(z))}`;
  if (z.kind === 'stations') {
    if (z.from == null) return `Along ${z.axis}, before station ${stationName(z.to)}`;
    return z.to == null ? `Along ${z.axis}, after station ${stationName(z.from)}` : `Along ${z.axis}, stations ${stationName(z.from)} to ${stationName(z.to)}`;
  }
  const at = (x, end) => (x == null ? end : U.len(x));
  return `Along a line, ${at(z.from, 'its start')} to ${at(z.to, 'its end')}`;
}

// ---------- each Zone's totals (zones.js zoneTotals), the ones picked kept in this browser ----------
const TOTALS_KEY = 'rte-zone-totals-2', TOTALS_WERE = 'rte-zone-totals';   // (before there were Surface and Mass)
let totalsPicked = (() => {
  try {
    const now = JSON.parse(localStorage.getItem(TOTALS_KEY) ?? 'null'), was = JSON.parse(localStorage.getItem(TOTALS_WERE) ?? 'null');
    if (Array.isArray(now)) return now.map(String);
    if (Array.isArray(was)) return [...new Set([...was.map(String), ...Object.keys(TOTALS).filter((k) => k !== VOLUME_TOTAL && k !== AREA_TOTAL)])];
  } catch { /* none kept */ }
  return Object.keys(TOTALS);
})();
/** Makes name one of the Totals each Zone shows, or (on: false) no longer one; kept in this browser. */
function pickTotal(name, on) {
  totalsPicked = totalsPicked.filter((x) => x !== name);
  if (on) totalsPicked.push(name);
  try { localStorage.setItem(TOTALS_KEY, JSON.stringify(totalsPicked)); } catch { /* private window */ }
}
/** A total (zones.js zoneTotals) as it reads: in the unit and decimals of Settings, or in the unit it is written in ("12.5 kN"). */
const totalText = (t) => (t.mixed ? 'in different units' : t.unit ? `${U.written(t.sum, t.places)} ${t.unit}` : U.shown(t.kind, t.si));

/** What the Zones hold, added up: zone id -> { n, sums, gap: why some have no mass (massGap) }, and the names any of them has: TOTALS first, then the own parameters'. */
function totalsNow() {
  const items = [];
  for (const p of parts.byKey.values()) if (p.zone) items.push({ zone: p.zone, d: p.d });
  for (const e of elements) if (e.zone) items.push({ zone: e.zone, d: e.d });
  const byZone = zoneTotals(items, () => [...parts.byKey.values(), ...elements.filter((e) => !e.parts)].filter((x) => !x.zone).map((x) => x.d));
  const names = new Map(), order = Object.keys(TOTALS);   // name -> where it goes
  for (const z of byZone.values()) for (const [k, { own }] of z.sums) names.set(k, k in TOTALS ? order.indexOf(k) : own ? order.length : order.length + 1);
  const inZone = new Map();
  for (const { zone, d } of items) { if (!inZone.has(zone)) inZone.set(zone, []); inZone.get(zone).push(d); }
  for (const [id, z] of byZone) {
    z.gap = massGap(inZone.get(id));
    if (z.gap.off) names.set(MASS_TOTAL, order.indexOf(MASS_TOTAL));   // (none has one: that is said in its place)
  }
  return { byZone, names: [...names].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([k]) => k) };
}

/** The Totals row: a box for each name any Zone has; Quantities by zone. */
function renderTotalsPick(names) {
  $('#z-totals-row').hidden = !zones.list.length || !names.length;
  const shown = names.filter((n) => totalsPicked.includes(n));
  $('#z-totals-what').textContent = shown.join(', ') || 'none';
  $('#z-totals-pick').innerHTML = names.map((n) =>
    `<label><input type="checkbox" value="${esc(n)}"${totalsPicked.includes(n) ? ' checked' : ''}> ${esc(n)}</label>`).join('');
}

/** Quantities grouped by Zone, a column for each total picked (one of TOTALS: its field). */
function quantitiesByZone() {
  const { names } = totalsNow();
  const cols = names.filter((n) => totalsPicked.includes(n)).map((n) => ({ name: TOTALS[n]?.field ?? n, agg: 'sum' }));
  qto.spec = { groupBy: ['Zone'], columns: [countColumn(), ...cols], itemize: false, sort: null, of: 'elements' };
  saveQto();
  if (qtoEl.hidden) togglePanel($('#tb-qto'), qtoEl, true);
  renderQto();
}

function renderZones() {
  const list = $('#z-list');
  const counts = new Map(zones.list.map((z) => [z.id, { parts: 0, whole: 0 }]));
  for (const p of parts.byKey.values()) if (p.zone) counts.get(p.zone) && counts.get(p.zone).parts++;
  for (const e of elements) if (e.zone && counts.get(e.zone)) counts.get(e.zone).whole++;
  const totals = totalsNow();
  renderTotalsPick(totals.names);
  list.innerHTML = zones.list.map((z, i) => {
    const c = counts.get(z.id);
    const n = [c.parts ? plural(c.parts, 'part') : '', c.whole ? `${plural(c.whole, 'whole element')}` : ''].filter(Boolean).join(', ') || 'nothing in it';
    const held = totals.byZone.get(z.id), sums = held?.sums, without = (k) => (k in TOTALS ? held.n - sums.get(k).n : 0);
    const off = (k) => k === MASS_TOTAL && held.gap.off > 0;
    const tot = sums ? totals.names.filter((k) => totalsPicked.includes(k) && (sums.has(k) || off(k)))
      .map((k) => (sums.has(k) ? `${k} ${totalText(sums.get(k))}${without(k) ? ` (${without(k)} without${off(k) ? offWord(without(k), held.gap.off) : ''})` : ''}` : `${k} none: ${DENSITIES_OFF}`)).join(' · ') : '';
    const which = z.only ? `only its ${plural(z.only.length, 'element')}` : 'every element it crosses';
    return `<li data-id="${z.id}"${z.id === zoneShown ? ' aria-current="true"' : ''}>` +
      `<input class="z-name" value="${esc(z.name)}" aria-label="Name of ${esc(z.name)}" maxlength="60" autocomplete="off">` +
      '<span class="z-acts">' +
      `<button type="button" class="link z-values" data-za="values" title="All that is in it added up, and its own parameter values" aria-label="Values of ${esc(z.name)}">Values</button>` +
      `<button type="button" class="icon" data-za="show" aria-pressed="${z.id === zoneShown}" title="Show its outline and select what is in it" aria-label="Show ${esc(z.name)}">${ICONS.zoom}</button>` +
      `<button type="button" class="icon" data-za="up" title="Up: it wins over the zone above where they overlap" aria-label="Move ${esc(z.name)} up"${i === 0 ? ' disabled' : ''}>↑</button>` +
      `<button type="button" class="icon" data-za="down" title="Down" aria-label="Move ${esc(z.name)} down"${i === zones.list.length - 1 ? ' disabled' : ''}>↓</button>` +
      `<button type="button" class="icon" data-za="remove" title="Remove this zone" aria-label="Remove ${esc(z.name)}">×</button></span>` +
      `<span class="z-what"><span>${esc(zoneWhat(z))}${z.lines ? ` <button type="button" class="link" data-za="edit" title="Draw ${esc(z.sketch)} again: its lines on the face; Finish cuts again">Edit sketch</button>` : ''}${z.kind === 'box' ? ' <button type="button" class="link" data-za="edit-box" title="Move, resize or turn its box with arrows, as the Box cut does; Finish cuts again">Edit box</button>' : ''}</span><span>${esc(n)}</span>${tot ? `<span class="z-tot">${esc(tot)}</span>` : ''}<span>Divides ${esc(which)}` +
      (z.only ? ' <button type="button" class="link" data-za="all">every one</button>' : '') +
      (selection.size && !z.only ? ' <button type="button" class="link" data-za="only">only the selected</button>' : '') +
      (selection.size && z.only ? ' <button type="button" class="link" data-za="add">+ the selected</button>' +
        ' <button type="button" class="link" data-za="drop">− the selected</button>' : '') +
      '</span></span></li>';
  }).join('');
  $('#z-list').hidden = !zones.list.length;
  $('#z-all-row').hidden = !zones.list.length;
  $('#z-count').textContent = plural(zones.list.length, 'zone');
  const badge = $('#tb-zones-n');
  badge.hidden = !zones.list.length;
  badge.textContent = String(zones.list.length);
  for (const b of document.querySelectorAll('#z-show button')) b.setAttribute('aria-pressed', String(b.dataset.show === zones.show));
  $('#z-show').hidden = !zones.list.length;
  renderZoneForm();
  drawZoneOutline();
  buildZoneLabels(totals);
  // the Zone in the details panel: renamed, moved, in other units, or gone
  if (panelZone) {
    const z = zones.get(panelZone);
    if (!z) closeZonePanel();
    else {
      panel.querySelector('.p-body h2').textContent = z.name;
      panel.querySelector('.z-panel-what').textContent = `${zoneWhat(z)}.`;
      renderZoneTotals(totals);
    }
  }
}

/** The form made again, with what was typed in + Heights and + Split (what is selected may change meanwhile). */
function renderZoneForm() {
  const form = $('#z-form'), of = zoneForm && zoneForm.kind !== 'sketch' ? `${zoneForm.kind} ${zoneForm.axis?.key ?? ''} ${!!zoneForm.b}` : '';
  const same = of && form.dataset.of === of, typed = same ? [...form.querySelectorAll('input[data-typed]')].map((x) => [x.id, x.value]) : [];
  const how = same ? form.querySelector('input[name="z-how"]:checked')?.value : null;
  makeZoneForm();
  form.dataset.of = of;
  for (const [id, value] of typed) { const x = document.getElementById(id); if (x) { x.value = value; x.dataset.typed = '1'; } }
  if (how) { const r = form.querySelector(`input[name="z-how"][value="${how}"]`); if (r) r.checked = true; }
}

function makeZoneForm() {
  const form = $('#z-form'), other = zoneForm?.goal?.card ?? null;
  // drawing on an Area, the form is in that card, which shows only that
  const home = $(`${other ?? '#zones'} .f-body`);
  if (form.parentElement !== home) { if (other) home.prepend(form); else $('#z-busy').before(form); }
  $('#areas').classList.toggle('sketching', other === '#areas');
  // drawing a sketch or editing a box, the card shows only its commands and, editing, its own zones (the CSS)
  const card = $('#zones'), drawing = !other && (zoneForm?.kind === 'sketch' || zoneForm?.kind === 'box'), was = card.classList.contains('sketching');
  card.classList.toggle('sketching', drawing);
  card.classList.toggle('sketch-edit', drawing && !!zoneForm.edit);
  const mine = (id) => (zoneForm.kind === 'box' ? id === zoneForm.id : zones.get(id)?.sketch === zoneForm.edit);
  for (const li of $('#z-list').children) li.classList.toggle('of-sketch', drawing && !!zoneForm.edit && mine(li.dataset.id));
  if (drawing && !was) card.querySelector('.f-body').scrollTop = 0;
  if (!zoneForm) { form.hidden = true; form.innerHTML = ''; return; }
  form.hidden = false;
  if (zoneForm.kind === 'sketch') { renderSketchForm(form); return; }
  if (zoneForm.kind === 'box') { renderBoxForm(form); return; }
  if (zoneForm.kind === 'new-box') {
    form.innerHTML = `<p class="note">The zone takes the Box cut's size: <span id="z-new-size">${cuts.box ? esc(boxSize(cuts.box)) : ''}</span>.</p>${cutRow(zoneForm)}` +
      '<div class="ctl-row"><button type="submit" class="ghost">Add zone</button><button type="button" class="ghost" data-za="cancel">Cancel</button></div>';
    return;
  }
  if (zoneForm.kind === 'heights') {
    const box = selection.size ? selectionBox() : sceneBox();
    form.innerHTML = '<div class="ctl-row"><label>From <input id="z-from" class="field" inputmode="decimal" autocomplete="off"></label>' +
      '<label>to <input id="z-to" class="field" inputmode="decimal" autocomplete="off"></label></div>' + cutRow(zoneForm) +
      '<div class="ctl-row"><button type="submit" class="ghost">Add zone</button><button type="button" class="ghost" data-za="cancel">Cancel</button></div>';
    $('#z-from').value = heightText(box.min.y);
    $('#z-to').value = heightText(box.max.y);
    return;
  }
  // along an alignment axis: every N m on round stations, or at stations
  if (zoneForm.axis) {
    const { plan } = zoneForm.axis, ext = axisExtent(plan);
    const span = `${stationName(plan.stations[0])} to ${stationName(plan.stations.at(-1))}`;
    const lie = ext.extent ? ` ${ext.what} lie from ${stationName(ext.extent.from)} to ${stationName(ext.extent.to)}.` : '';
    form.innerHTML = `<p class="note">Along ${esc(plan.name)}, ${span}, cut square to it.${esc(lie)}</p>` +
      '<div class="ctl-row"><label><input type="radio" name="z-how" value="every" checked> every</label> <input id="z-st-every" class="field" inputmode="decimal" autocomplete="off" aria-label="Every how many metres, on round stations"> m on round stations</div>' +
      '<div class="ctl-row"><label><input type="radio" name="z-how" value="at"> at stations</label> <input id="z-st-at" class="field wide" autocomplete="off" placeholder="1+260; 1+287.5" aria-label="At these stations"></div>' + cutRow(zoneForm) +
      '<div class="ctl-row"><button type="submit" class="ghost">Add zones</button><button type="button" class="ghost" data-za="cancel">Cancel</button></div>';
    const length = ext.extent ? ext.extent.to - ext.extent.from : plan.stations.at(-1) - plan.stations[0];
    $('#z-st-every').value = String([1000, 500, 250, 200, 100, 50, 25, 20, 10, 5, 2].find((x) => x <= length / 4) ?? 1);
    return;
  }
  // split along a line: the two points, then every N m or at distances
  if (!zoneForm.b) {
    const names = axes.items.map((it) => it.name);
    const options = axes.items.map((it) => `<option value="${esc(it.key)}">${esc(names.filter((x) => x === it.name).length > 1 ? `${it.name} · ${it.rec.name}` : it.name)}</option>`).join('');
    const along = !zoneForm.a && axes.items.length
      ? `<div class="ctl-row"><label>Or along an alignment axis <select id="z-axis" class="field"><option value="">Choose…</option>${options}</select></label></div>` : '';
    const click = axes.items.some((it) => it.group.visible) ? ', or click an alignment axis' : '';
    form.innerHTML = `<p class="note">${zoneForm.a ? 'Now the second point, along the line.' : `Click two points on the model: the line to cut along, from its start${click}.`} Esc cancels.</p>` +
      along + '<div class="ctl-row"><button type="button" class="ghost" data-za="cancel">Cancel</button></div>';
    return;
  }
  const length = Math.hypot(zoneForm.b.x - zoneForm.a.x, zoneForm.b.z - zoneForm.a.z);
  const unit = U.unitOf('length'), word = U.lengthWord();
  form.innerHTML = `<p class="note">The line is ${U.len(length)} long in plan.</p>` +
    `<div class="ctl-row"><label><input type="radio" name="z-how" value="every" checked> every</label> <input id="z-every" class="field" inputmode="decimal" autocomplete="off" aria-label="Every how far, in ${word}"> ${unit}</div>` +
    `<div class="ctl-row"><label><input type="radio" name="z-how" value="at"> at</label> <input id="z-at" class="field wide" autocomplete="off" placeholder="${[12, 24.5, 37].map(U.lenInput).join('; ')}" aria-label="At these distances from the start, in ${word}"> ${unit}</div>` + cutRow(zoneForm) +
    '<div class="ctl-row"><button type="submit" class="ghost">Add zones</button><button type="button" class="ghost" data-za="cancel">Cancel</button></div>';
  $('#z-every').value = U.lenInput(Math.max(1, Math.round(length / 4)));
}

/** The scene's box, as built, without a drawing's strays: what + Heights offers, and how far a Zone's outline goes. */
const sceneBox = () => boxAround(elements, (e) => e.box0);

/**
 * The labels again, after the Zones or their Parts changed: one for each Zone with something in
 * it. A sketched Zone cuts straight through, so its Parts may lie on several Elements, each
 * exploded its own way: its label goes with those at the face it was drawn on (the nearest to its
 * point). Another kind's goes on top of its largest Part or Element in plan (a deck's piece over
 * the piers under it), else the next largest shown.
 */
function buildZoneLabels({ byZone } = totalsNow()) {
  for (const l of zoneLabels) l.el.remove();
  zoneLabels = [];
  $('#z-labels-row').hidden = !zones.list.length;
  $('#z-labels-what').value = zoneLabelWhat;
  const inZone = whatIsIn();
  for (const z of zones.list) {
    const list = inZone.get(z.id), spots = labelSpots(z, list);
    if (!spots.length) continue;
    const el = document.createElement('div');
    el.className = 'zlabel';
    el.textContent = `${z.name}\n${zoneLabelText(z, byZone, list)}`;
    el.hidden = true;
    $('#marks').appendChild(el);
    zoneLabels.push({ id: z.id, el, spots, size: null });
  }
  placeZoneLabels();   // now, not at the next frame: no flicker
  invalidate();
}

/** Where a Zone's label may go, as built, each with the Part or Element it goes with (see zoneLabels). */
function labelSpots(z, list) {
  if (!list.length) return [];
  if (z.kind === 'sketch') {
    const q = labelPoint(z.outline, z.holes);
    if (!q) return [];
    const at = new THREE.Vector3(...to3(z.plane, q));
    const d = list.map((x) => x.box0.distanceToPoint(at)), near = d.reduce((a, b) => Math.min(a, b));   // (one after the other: there may be more than a function takes)
    return list.filter((_, i) => d[i] <= near + 0.01).map((x) => ({ x, at, on: at }));
  }
  const plan = (b) => (b.max.x - b.min.x) * (b.max.z - b.min.z);
  return [...list].sort((a, b) => plan(b.box0) - plan(a.box0))
    .map((x) => ({ x, at: x.box0.getCenter(new THREE.Vector3()).setY(x.box0.max.y) }));
}

/**
 * A Zone's label under its name. Area: a sketched piece's on the face (sketchArea), else what is in
 * the Zone added up (its Area values). Length: zonesize.js zoneLength (up between two heights: H).
 * Volume: what is in it added up. – for none.
 */
function zoneLabelText(z, totals, list) {
  const sum = (k) => totals?.get(z.id)?.sums.get(k);
  if (zoneLabelWhat === 'volume') {
    const v = sum(VOLUME_TOTAL);
    return v ? `V ${U.volume(v.si)}` : 'V –';
  }
  if (zoneLabelWhat === 'length') {
    const l = zoneLength(z, list);
    return `${z.kind === 'heights' ? 'H' : 'L'} ${l == null ? '–' : U.len(l)}`;
  }
  if (z.kind === 'sketch') return areaText(sketchArea(z));
  const a = sum(AREA_TOTAL);
  return a?.kind === 'area' ? U.area(a.si) : 'A –';
}

/**
 * The place a label's spot stands on, as built. A label not on a sketch's face is as high as the
 * highest of what it goes with: the place is straight under it (on a sloping deck, on a slab beside
 * its upstand), or the nearest corner when there is nothing (a deck curved in plan). Found when a
 * cut first asks for it.
 */
const labelRay = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
function standsOn(spot) {
  if (spot.on) return spot.on;
  const { x } = spot, at = frames.drawn(x, spot.at);
  labelRay.ray.origin.copy(at).y += 1;
  const point = labelRay.intersectObjects(x.meshes, false)[0]?.point ?? cornerOf(x, (p) => -p.distanceToSquared(at))?.point ?? at;
  return (spot.on = frames.built(x, point));
}

/** The spot a label (of zoneLabels) goes to now: the first whose Part or Element shows and whose place (standsOn) no cut takes away where it is drawn; none: undefined. */
const labelSpot = (l) => l.spots.find((s) => look.of(s.x) === 'shown'
  && (cuts.isBoxKept(frames.drawnBox(s.x)) ?? cuts.isKept(frames.drawn(s.x, standsOn(s)))));   // (most are cut away whole, or not at all: only the others are looked at closer)

/**
 * Every frame drawn: each label where what it goes with is drawn; hidden while none of its spots
 * shows (labelSpot), or Labels on the faces is off. Where labels would lie over one another, the Zone higher
 * in the list keeps its label (as it wins where Zones overlap); zoomed in, the others come back.
 */
const zoneLabelNdc = new THREE.Vector3();
function placeZoneLabels() {
  if (!zoneLabels.length) return;
  const r = renderer.domElement.getBoundingClientRect(), taken = [];
  for (const l of zoneLabels) {
    const s = zoneLabelsOn ? labelSpot(l) : null;
    let show = !!s;
    l.covered = false;
    if (show) {
      zoneLabelNdc.copy(frames.drawn(s.x, s.at)).project(camera);
      show = zoneLabelNdc.z < 1 && Math.abs(zoneLabelNdc.x) <= 1.05 && Math.abs(zoneLabelNdc.y) <= 1.05;
    }
    if (show) {
      const sx = ((zoneLabelNdc.x + 1) / 2) * r.width, sy = ((1 - zoneLabelNdc.y) / 2) * r.height;   // in #marks, over the view
      if (!l.size) { l.el.hidden = false; l.size = [l.el.offsetWidth, l.el.offsetHeight]; }
      const [w, h] = l.size, b = [sx - w / 2 - 2, sy - h / 2 - 2, sx + w / 2 + 2, sy + h / 2 + 2];
      l.covered = taken.some((t) => b[0] < t[2] && t[0] < b[2] && b[1] < t[3] && t[1] < b[3]);
      show = !l.covered;
      if (show) {
        taken.push(b);
        l.el.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px) translate(-50%, -50%)`;
      }
    }
    l.el.hidden = !show;
  }
}

/** A Zone along an axis drawn: its outline in plan at the scene's bottom and top, and its four corners up. */
function bandLines(z) {
  const B = sceneBox(), ring = bandOutline(z), pts = [];
  for (const y of [B.min.y, B.max.y]) ring.forEach((q, i) => { const n = ring[(i + 1) % ring.length]; pts.push(q[0], y, q[1], n[0], y, n[1]); });
  const half = ring.length / 2;
  for (const q of [ring[0], ring[half - 1], ring[half], ring[ring.length - 1]]) pts.push(q[0], B.min.y, q[1], q[0], B.max.y, q[1]);
  return pts;
}

/** The outline of the Zone shown: its box, or its band or segment where the scene is. */
function drawZoneOutline() {
  if (zoneOutline) { overlay.remove(zoneOutline); zoneOutline.geometry.dispose(); zoneOutline = null; }
  const z = zoneShown && zones.get(zoneShown);
  if (!z) { invalidate(); return; }
  if (z.kind === 'sketch' || z.kind === 'stations') {
    const pts = z.kind === 'stations' ? bandLines(z) : [];
    if (z.kind === 'sketch') for (const r of [z.outline, ...z.holes]) r.forEach((q, i) => pts.push(...to3(z.plane, q), ...to3(z.plane, r[(i + 1) % r.length])));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    zoneOutline = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: ZONE_LINE, depthTest: false, transparent: true, opacity: 0.9 }));
    zoneOutline.renderOrder = 9;
    overlay.add(zoneOutline);
    invalidate();
    return;
  }
  const B = sceneBox();
  let min, max, angle = 0;
  if (z.kind === 'box') ({ min, max, angle } = z);
  else if (z.kind === 'heights') {
    min = [B.min.x, Math.max(z.from, B.min.y - 1), B.min.z];
    max = [B.max.x, Math.min(z.to, B.max.y + 1), B.max.z];
  } else {
    // in the frame of the line: x along it, z across
    const [ux, uz] = z.dir, at = ux * z.origin[0] + uz * z.origin[1];
    angle = Math.atan2(-uz, ux);
    const corners = [];
    for (const x of [B.min.x, B.max.x]) for (const w of [B.min.z, B.max.z]) corners.push([ux * x + uz * w, -uz * x + ux * w]);
    const along = corners.map((c) => c[0] - at), across = corners.map((c) => c[1]);
    const lo = Math.min(...along), hi = Math.max(...along);
    min = [at + (z.from == null ? lo : Math.max(z.from, lo - 1)), B.min.y, Math.min(...across)];
    max = [at + (z.to == null ? hi : Math.min(z.to, hi + 1)), B.max.y, Math.max(...across)];
  }
  const size = [0, 1, 2].map((i) => Math.max(max[i] - min[i], 0.01));
  const centre = new THREE.Vector3(...[0, 1, 2].map((i) => (min[i] + max[i]) / 2)).applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
  zoneOutline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(...size)),
    new THREE.LineBasicMaterial({ color: ZONE_LINE, depthTest: false, transparent: true, opacity: 0.9 }));
  zoneOutline.position.copy(centre);
  zoneOutline.rotation.y = angle;
  zoneOutline.renderOrder = 9;
  overlay.add(zoneOutline);
  invalidate();
}

/** What is in a Zone: its Parts and the Elements wholly in it, as they are shown now. */
function inZone(id) {
  const show = zones.show;
  const list = [];
  for (const e of elements) if (e.zone === id && look.of(e) === 'shown') list.push(e);
  if (show !== 'original') for (const p of parts.byKey.values()) if (p.zone === id && look.of(p) === 'shown') list.push(p);
  return list;
}

// picking the two points of a split
const zonePickMode = {
  name: 'zone-points',
  start() { viewport.classList.add('picking'); },
  end() {
    viewport.classList.remove('picking', 'on-axis');
    measure?.preview(null);
    if (zoneForm?.kind === 'split' && !zoneForm.b && !zoneForm.axis) { zoneForm = null; renderZoneForm(); }
    invalidate();
  },
  click(ev) {
    const hit = zoneForm.a ? null : axisNear(ev);
    if (hit) { chooseAxis(hit.key); return; }
    const s = surfaceAt(ev);
    if (!s) return;
    if (!zoneForm.a) { zoneForm.a = s.anchor.local.clone(); zoneForm.first = s.anchor; renderZoneForm(); return; }
    const b = s.anchor.local.clone();
    if (Math.hypot(b.x - zoneForm.a.x, b.z - zoneForm.a.z) < 0.01) { zoneNote('Pick a second point away from the first, in plan.', null, true); return; }
    zoneForm.b = b;
    clickModes.end(zonePickMode);
    renderZoneForm();
    $('#z-every')?.focus();
  },
  hover(ev, onHandle) {
    const onAxis = !onHandle && !zoneForm?.a && !!axisNear(ev);
    viewport.classList.toggle('on-axis', onAxis);
    const s = onHandle || onAxis ? null : surfaceAt(ev);
    measure?.preview(s?.anchor ?? null, s?.snapped, zoneForm?.first ?? null);
    invalidate();
  },
  escape() { clickModes.end(zonePickMode); },
};

// ---------- the split along an alignment axis (stations.js) ----------
const AXIS_PICK = 8;   // px: a click this near an axis shown picks it

/** An axis (axes.js) in plan, in Scene coordinates, with its name and stations. */
function axisInPlan(it) {
  const m = it.rec.root.matrix, v = new THREE.Vector3(), pts = [];
  for (let i = 0; i < it.points.length; i += 3) {
    v.set(it.points[i], it.points[i + 1], it.points[i + 2]).applyMatrix4(m);
    pts.push([v.x, v.z]);
  }
  return { name: it.name, ...axisPlan(pts, it.along.map((x) => it.station + x)) };
}

/** Where the Elements a new Zone divides lie along an axis: { extent (stations.js extentOf), what: 'The 3 selected elements' }. */
function axisExtent(plan) {
  const only = cutNow(zoneForm);
  const list = only.keys ? only.keys.map((k) => byKey.get(k)).filter(Boolean) : elements;
  const extent = extentOf(plan, list.map((e) => ({ min: e.box0.min.toArray(), max: e.box0.max.toArray() })));
  const what = only.what ? only.what[0].toUpperCase() + only.what.slice(1) : 'The elements';
  return { extent, what };
}

/** The axis shown nearest the pointer, within AXIS_PICK px; null. */
function axisNear(ev) {
  if (!axes.items.length) return null;
  const r = renderer.domElement.getBoundingClientRect();
  return axes.at(camera, ev.clientX - r.left, ev.clientY - r.top, r.width, r.height, AXIS_PICK);
}

function chooseAxis(key) {
  const it = axes.get(key);
  if (!it) return;
  zoneForm = { kind: 'split', a: null, b: null, axis: { key, plan: axisInPlan(it) } };
  clickModes.end(zonePickMode);
  renderZoneForm();
  $('#z-st-every')?.focus();
}

// ---------- a sketch: lines drawn on a face (CONTEXT.md: Zone; sketch.js) ----------
// zoneForm { kind: 'sketch', e: the Element drawn on, face: sketch.js faceOf (its plane as
// built), axes: the face's own axes (faceAxes), lines: [{ points, closed, along? }] ended, at: the points
// of the line being drawn (a rectangle: its first corner), result: sketchPieces of them all,
// tool: 'line', 'rect', 'edge' (Pick edge), 'dwg' (Pick line: a drawing's) or 'modify', layerAll:
// Pick line takes every line on the layer, chains: a drawing's lines on the plane, kept by
// Element (sketch.js chainsOf), layers: a layer's, joined across its Elements (layerChains),
// rectX: the way a rectangle's sides run,
// offsetText: Pick edge's offset as typed, snapGrid, step: the grid's step (m; [x, y] when typed), ref: the
// edge or line the pointer passed over last ({ a, b, kind }), aim: the pointer's sketchPoint
// (Pick edge: its edgeAt), sel: the stretch Modify selected ({ line, k }), dim: its distance
// shown ({ at, text }), history: the steps for Ctrl+Z and Ctrl+Y ({ states, at }), cuts: which of
// cutChoices was chosen (none: cutNow says), picking: clicks choose what is cut now, not points,
// joined: its slivers joined to the pieces beside them (Join slivers; result: the pieces as
// joined, result.joined how many), slivers: how many of the pieces drawn are slivers, goal: what
// it is drawn for (zoneSketch below), which may keep more here (on an Area's face: area,
// areapanel.js goal) };
// e and face are null until a face is clicked. Drawing in the open (a click on no Element) e
// stays null and face is sketch.js planeFace, on the level of the grid.
let sketchDraw = null;          // the drawing in the overlay
let sketchGrid = null;          // the face's grid in the overlay: { group, step, around, show }
let sketchGridSet = null;       // the grid's spacing typed, [x, y] (m) along the face's axes; null: by the zoom
let sketchAim = null;           // the guide and the rectangle being drawn, in the overlay
let sketchTip = null;           // the label by the pointer: the angle, the snap, what is typed
const SKETCH_POINT = 10;        // px: the pointer goes to a point of the sketch this near
const SKETCH_LINE = 8;          // px: onto a line of the sketch or the face's edge this near
const SKETCH_ANGLE = (3 * Math.PI) / 180;   // a line's way snaps this near to along or square
const GRID_PX = 12;             // px: the grid's lines at least this far apart on the screen
const GRID_STEPS = [0.1, 1, 10, 100];
const GRID_LINES = 200;         // the grid drawn this many lines across around the view's centre, at most
const SKETCH_FILLS = [0x7048e8, 0x12b886, 0xf59f00, 0x1c7ed6, 0xe64980, 0x74b816];
const SLIVER_FILL = 0xe03131;   // a sliver, before Join slivers

const NO_OFFSET = new THREE.Vector3();
/** Where the sketch is drawn from where it is built: the explode offset of the Element drawn on; none in the open. */
const skOff = (f) => f.e?.offset ?? NO_OFFSET;
/** About how big the sketch is (m), for its dashes and guides: the face's size; in the open, a quarter of how far the view looks. */
function sketchSize(f) {
  return f.face.free ? Math.max(camera.position.distanceTo(controls.target) / 4, 0.01) : Math.sqrt(Math.max(f.face.area, 0.0001));
}
/**
 * What a sketch is for, its goal: here Zones; an Area's face has another (areapanel.js). prompt(f):
 * what to click first, pick(ev): that click, hover(ev, onHandle): the pointer before it (without:
 * as Measure's), card and note: where its form and what it says are (without: in the Zones' card),
 * word: what a piece becomes, corners: whether the face's own come before those of elements near
 * it, cut(f, lines): the pieces ({ pieces, lines, extensions, joined }), ok(f): whether Finish
 * makes something of them, text(f): what, rows(f): more of the form under Finish, looks(f, piece):
 * 'made', 'left' (it stays as it is) or 'none' (not drawn), finish(f), leave(): the pointer is
 * gone, ended(), keep(f): what it is drawn on, for the step a drawing left is (without: the Zones' own, sketchLeftStep).
 */
const zoneSketch = {
  word: 'zone',
  prompt: () => 'Click a flat face of an element to draw on, or empty space to draw in the open on the level of the grid (there the shapes drawn are the zones). Esc cancels.',
  pick: (ev) => pickSketchFace(ev),
  cut(f, lines) {
    const r = sketchPieces(f.face, lines);
    f.slivers = r.pieces.filter((x) => isSliver(x)).length;
    return f.joined && f.slivers ? { ...r, ...joinSlivers(r.pieces) } : { ...r, joined: 0 };
  },
  ok: (f) => { const p = f.result?.pieces ?? []; return p.length > 1 || p.some((x) => x.shape); },   // two pieces, or a closed shape's
  text: (f) => { const n = f.result.pieces.length; return zoneSketch.ok(f) ? (n > 1 ? `${n} pieces: each becomes a zone.` : '1 piece: it becomes a zone.')
    : f.face.free ? 'Draw a closed shape: a rectangle, or a line back to its first point.' : 'Draw a line across the face, or a closed shape on it or past it.'; },
  rows: (f) => cutRow(f),
  looks: () => 'made',
  finish: (f) => finishZones(f),
};
/** A sketch just begun: no face yet, no lines. */
const newSketch = () => ({ kind: 'sketch', goal: zoneSketch, e: null, face: null, axes: null, lines: [], at: [], result: null, tool: 'line', rectX: null, offsetText: '', snapGrid: false, step: null, ref: null, aim: null, sel: null, dim: null, history: null });

/** A sketch's stretches: [[a, b], ...]. */
function sketchPairs(points, closed = false) {
  const out = [];
  for (let i = 0; i + 1 < points.length; i++) out.push([points[i], points[i + 1]]);
  if (closed && points.length > 2) out.push([points.at(-1), points[0]]);
  return out;
}

/** The points of a sketch's line to go to: not those along an arc or a spline, its pieces' (sketch.js alongArc). */
const cornersOf = (l) => { const curved = alongArc(l.points, l.closed, l.along); return l.points.filter((_, i) => !curved[i]); };

/** Stretches of a sketch ([[a, b], ...] on its plane) as they run on its face: the numbers of a line's points. */
const sketchLines = (f, pairs) => new THREE.Float32BufferAttribute(borderOn(f.face, pairs, 0.005).flat(2), 3);

/** Where a point of the sketch ([x, y] on its plane) is on the canvas, px. */
function sketchScreen(q) {
  const f = zoneForm, r = renderer.domElement.getBoundingClientRect();
  const v = new THREE.Vector3(...pointOn(f.face, q)).add(skOff(f)).project(camera);
  return [((v.x + 1) / 2) * r.width, ((1 - v.y) / 2) * r.height];
}

/** The point of the sketch's plane under the pointer, [x, y]; null when the pointer is not over it. */
function planeHit(ev) {
  const f = zoneForm, { ray } = rayFrom(ev), o = ray.origin.clone().sub(skOff(f)), t = rayOn(f.face, o.toArray(), ray.direction.toArray());
  return t == null ? null : to2(f.face.plane, o.addScaledVector(ray.direction, t).toArray());
}

/** The face's edges and the sketch's stretches: [{ a, b, kind: 'edge' | 'line', i: the edge's index | line: the line's (-1: the one being drawn), k: the stretch's in it }]. */
function sketchSegments(f) {
  return [
    ...f.face.edges.map((e, i) => ({ a: [e[0], e[1]], b: [e[2], e[3]], kind: 'edge', i })),
    ...f.lines.flatMap((l, li) => sketchPairs(l.points, l.closed).map(([a, b], k) => ({ a, b, kind: 'line', line: li, k }))),
    ...sketchPairs(f.at).map(([a, b]) => ({ a, b, kind: 'line', line: -1 })),
  ];
}

/** Pick edge: the edge of the face (taken whole) or the line drawn under the pointer, and which side of it the offset goes: { q, on, chain: { points, closed }, side } ({ q, on: null } when none is near); null off the plane. */
function edgeAt(ev) {
  const f = zoneForm;
  const q = planeHit(ev);
  if (!q) return null;
  const r = renderer.domElement.getBoundingClientRect();
  const at = [ev.clientX - r.left, ev.clientY - r.top];
  const px = (p) => { const [x, y] = sketchScreen(p); return Math.hypot(x - at[0], y - at[1]); };
  let on = null, bestD = 2 * SKETCH_LINE;
  for (const sg of sketchSegments(f)) {
    if (sg.line === -1) continue;
    const d = px(nearestOn(q, sg.a, sg.b).at);
    if (d <= bestD) { bestD = d; on = sg; }
  }
  if (!on) return { q, on: null };
  const chain = on.kind === 'edge' ? edgeChain(f.face, on.i) : f.lines[on.line];
  // an edge's offset goes into the face; a line's, to the pointer's side of it
  const side = on.kind === 'edge' || (on.b[0] - on.a[0]) * (q[1] - on.a[1]) - (on.b[1] - on.a[1]) * (q[0] - on.a[0]) >= 0 ? 1 : -1;
  return { q, on, chain, side };
}

/** Modify: the point or the stretch of a line drawn under the pointer: { point: { line, i } } or { stretch: { line, k } }; null when none is near. */
function modifyAt(ev) {
  const f = zoneForm;
  const r = renderer.domElement.getBoundingClientRect();
  const at = [ev.clientX - r.left, ev.clientY - r.top];
  const px = (q) => { const [x, y] = sketchScreen(q); return Math.hypot(x - at[0], y - at[1]); };
  let best = null, bestD = SKETCH_POINT;
  f.lines.forEach((l, li) => cornersOf(l).forEach((q) => { const d = px(q); if (d <= bestD) { bestD = d; best = { point: { line: li, i: l.points.indexOf(q) } }; } }));
  if (best) return best;
  const q = planeHit(ev);
  if (!q) return null;
  bestD = SKETCH_LINE;
  for (const sg of sketchSegments(f)) {
    if (sg.kind !== 'line' || sg.line < 0) continue;
    const d = px(nearestOn(q, sg.a, sg.b).at);
    if (d <= bestD) { bestD = d; best = { stretch: { line: sg.line, k: sg.k } }; }
  }
  return best;
}

/** Modify: the selected stretch's distance to the nearest parallel edge or line beside it (sketch.js parallelGap); null when none. */
function sketchGap(f) {
  if (!f.sel) return null;
  const [a, b] = stretchOf(f.lines[f.sel.line], f.sel.k);
  return parallelGap(a, b, sketchSegments(f).filter((sg) => !(sg.kind === 'line' && sg.line === f.sel.line && sg.k === f.sel.k)));
}

/** Modify: the line selected moved square to itself so that its distance to the parallel edge or line shown is the one typed. */
function setSelGap(text) {
  const f = zoneForm, [v] = readTyped(f, text) ?? [];
  if (!f.sel) { zoneNote('Click a line to select it first.', null, true); return; }
  const g = sketchGap(f);
  if (!g) { zoneNote('No parallel edge or line beside it to measure from: drag it instead.', null, true); return; }
  if (v == null) { lengthWrong(U.refused('length', text, `Type the distance in ${U.lengthWord()}, as ${U.lenInput(2.5)}.`)); return; }
  const other = -g.d;   // where the parallel one is, along the stretch's left
  f.lines[f.sel.line] = moveStretch(f.lines[f.sel.line], f.sel.k, other - Math.sign(other) * v);
  sketchChanged();
}

/** Modify: Delete takes the stretch selected out of its line (as Revit deletes one sketch line). */
function deleteSelected() {
  const f = zoneForm;
  f.lines.splice(f.sel.line, 1, ...deleteStretch(f.lines[f.sel.line], f.sel.k));
  f.sel = null;
  sketchChanged();
}

/** The sketch's steps for Ctrl+Z and Ctrl+Y: its lines, the line being drawn and whether its slivers are joined, after each change. */
function sketchRecord(f) {
  const h = (f.history ??= { states: [], at: -1 });
  // with a line or a rectangle half drawn, its tool: a step back to there goes on with it
  const now = JSON.stringify({ lines: f.lines, at: f.at, joined: !!f.joined, ...(f.at.length ? { tool: f.tool, rectX: f.rectX } : {}) });
  if (h.states[h.at] === now) return;
  h.states.splice(h.at + 1);
  h.states.push(now);
  h.at = h.states.length - 1;
}

/** Ctrl+Z (by -1) or Ctrl+Y (by 1) while sketching: the sketch a step back or on (0: as its step now has it). true when the key is the sketch's. */
function sketchStep(by) {
  const f = zoneForm;
  if (f?.kind !== 'sketch' || !f.face || !clickModes.is(sketchMode)) return false;
  const h = f.history;
  if (!h || h.at + by < 0 || h.at + by >= h.states.length) return true;   // no step further: the key is still the sketch's
  h.at += by;
  const st = JSON.parse(h.states[h.at]);
  Object.assign(f, { lines: st.lines, at: st.at, joined: !!st.joined, sel: null, ...(st.tool ? { tool: st.tool, rectX: st.rectX } : {}) });
  sketchChanged(false);
  drawSketchAim(null);
  return true;
}

/** Modify's distance by the selected stretch, placed over the model every frame. */
let sketchDimLabel = null;
function placeSketchDim() {
  const f = zoneForm;
  const dim = f?.kind === 'sketch' && f.face && clickModes.is(sketchMode) ? f.dim : null;
  if (!sketchDimLabel) {
    if (!dim) return;
    sketchDimLabel = document.createElement('div');
    sketchDimLabel.className = 'mlabel';
    sketchDimLabel.id = 'sk-dim';
    sketchDimLabel.style.setProperty('--mc', '#eb6834');
    $('#marks').appendChild(sketchDimLabel);
  }
  sketchDimLabel.hidden = !dim;
  if (!dim) return;
  sketchDimLabel.textContent = dim.text;
  const [x, y] = sketchScreen(dim.at);   // in #marks, over the view
  sketchDimLabel.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
}

// Modify: a line or a point of the sketch dragged, grabbed before OrbitControls sees the pointer
// (as the cut arrows are); a press and release without moving selects the line.
let sketchDrag = null;
viewport.addEventListener('pointerdown', (ev) => {
  const f = zoneForm;
  if (ev.button !== 0 || f?.kind !== 'sketch' || !f.face || f.picking || f.tool !== 'modify' || !clickModes.is(sketchMode)) return;
  const m = modifyAt(ev), q = m && planeHit(ev);
  if (!q) return;
  const li = m.point?.line ?? m.stretch.line;
  sketchDrag = { m, li, from: q, x: ev.clientX, y: ev.clientY, line: JSON.parse(JSON.stringify(f.lines[li])), moved: false };
  ev.stopPropagation();
  ev.preventDefault();
  viewport.setPointerCapture?.(ev.pointerId);
}, { capture: true });
viewport.addEventListener('pointermove', (ev) => {
  const d = sketchDrag, f = zoneForm;
  if (!d || f?.kind !== 'sketch') return;
  if (!d.moved && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 4) return;
  if (!d.moved) { d.moved = true; viewport.classList.add('dragging'); }
  if (d.m.stretch) {
    const q = planeHit(ev);
    if (!q) return;
    const [a, b] = stretchOf(d.line, d.m.stretch.k);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!(L > 0)) return;
    let off = ((q[0] - d.from[0]) * -(b[1] - a[1]) + (q[1] - d.from[1]) * (b[0] - a[0])) / L;
    if (f.snapGrid && f.step) { const st = stepAlong(f, [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]); off = Math.round(off / st) * st; }
    f.lines[d.li] = moveStretch(d.line, d.m.stretch.k, off);
    f.sel = d.m.stretch;
  } else {
    const p = sketchPoint(ev, d.li);
    if (!p) return;
    const pts = d.line.points.map((x) => [...x]);
    pts[d.m.point.i] = [...p.q];
    f.lines[d.li] = { ...d.line, points: pts };
  }
  sketchChanged(false);
});
const endSketchDrag = (ev) => {
  const d = sketchDrag, f = zoneForm;
  if (!d) return;
  sketchDrag = null;
  viewport.releasePointerCapture?.(ev.pointerId);
  viewport.classList.remove('dragging');
  if (f?.kind !== 'sketch' || !f.face) return;
  if (d.moved) { sketchChanged(); return; }   // a step for Ctrl+Z
  f.sel = d.m.stretch ?? null;                // a click: the line under it selected
  drawSketch();
  renderZoneForm();
};
viewport.addEventListener('pointerup', endSketchDrag);
viewport.addEventListener('pointercancel', endSketchDrag);

/** Pick edge's offset as typed (in the length unit, or with its own), in metres: null when nothing or no length is typed. */
const offsetTyped = () => U.readLength(zoneForm?.offsetText ?? '');

/** The line Pick edge would add for pick at the offset typed (or d, in metres): { points, closed }; null when there is none (no offset, or off the face). */
function pickLine(f, pick, d = offsetTyped()) {
  if (!pick?.on || !d) return null;
  const pts = offsetLine(pick.chain.points, pick.side * d, pick.chain.closed);
  const { along } = pick.chain;
  if (pick.chain.closed || f.face.free) return { points: pts, closed: pick.chain.closed, ...(along && { along }) };
  const kept = trimToFace(f.face, pts);
  if (!kept) return null;
  const cut = along ? pts.indexOf(kept.find((q) => pts.includes(q))) - kept.findIndex((q) => pts.includes(q)) : 0;   // how many points were left off at its start
  return { points: kept, closed: false, ...(along && { along: along.map((i) => i - cut).filter((i) => i >= 0 && i < kept.length) }) };
}

/** A drawing's line ends this near (m) are one: well under anything drawn, well over the noise of its coordinates as stored (float32). */
const DRAWING_JOIN = 1e-4;

/** An Element's lines (a drawing's) laid on the sketch's plane, straight along its normal, joined end to end: [{ points, closed, along? }]; kept for the sketch. */
function drawingChains(f, e) {
  f.chains ??= new Map();
  let out = f.chains.get(e);
  if (out) return out;
  out = chainsOf(drawingSegs(f, e), DRAWING_JOIN);
  f.chains.set(e, out);
  return out;
}

/**
 * Every line on e's layer in its file (its Elements shown), laid on the sketch's plane and joined
 * end to end across them (a polyline drawn as many lines is one), those that come onto the face
 * (all of them with no face): [{ points, closed, along? }]; kept for the sketch while the same Elements show.
 */
function layerChains(f, e) {
  const on = elements.filter((x) => x.model === e.model && x.d.category === e.d.category && x.lines?.length && look.of(x) === 'shown');
  f.layers ??= new Map();
  const key = `${e.model?.key ?? ''}\n${e.d.category ?? ''}`, was = f.layers.get(key);
  if (was && was.on.length === on.length && was.on.every((x, i) => x === on[i])) return was.out;
  const out = chainsOf(on.flatMap((x) => drawingSegs(f, x)), DRAWING_JOIN).filter((c) => reachesFace(f.face, c));
  f.layers.set(key, { on, out });
  return out;
}

/** An Element's lines (a drawing's) laid on the sketch's plane, straight along its normal, as stretches (sketch.js chainsOf): [[a, b, whether each only draws a curve], ...]; kept for the sketch. */
function drawingSegs(f, e) {
  f.segs ??= new Map();
  let segs = f.segs.get(e);
  if (segs) return segs;
  segs = [];
  const pl = f.face.plane, v = new THREE.Vector3();
  for (const o of e.lines ?? []) {
    if (!o.isLine) continue;
    const pos = o.geometry.getAttribute('position'), idx = o.geometry.index;
    const n = idx ? idx.count : pos.count, at = (k) => (idx ? idx.getX(k) : k);
    const P = (k) => to2(pl, frames.built(e, v.fromBufferAttribute(pos, at(k)).applyMatrix4(o.matrixWorld)).toArray());
    const draws = drawsCurve(o.geometry);
    if (o.isLineSegments) for (let k = 0; k + 1 < n; k += 2) segs.push([P(k), P(k + 1), draws(at(k)), draws(at(k + 1))]);
    else {
      for (let k = 0; k + 1 < n; k++) segs.push([P(k), P(k + 1)]);
      if (o.isLineLoop && n > 2) segs.push([P(n - 1), P(0)]);
    }
  }
  f.segs.set(e, segs);
  return segs;
}

/**
 * Pick line: the line of a drawing under the pointer (within a few pixels, whatever is in front
 * of it), laid on the sketch's plane: { e, layer, chains: [{ points, closed }]: the one nearest
 * the pointer, or with Every line on its layer all the lines on that layer of its file that come
 * onto the face (layerChains) }; null when none is near.
 */
function drawingLineAt(ev) {
  const f = zoneForm;
  rayFrom(ev);
  for (const hit of raycaster.intersectObject(model, true)) {
    if (!hit.object.isLine || !nearLine(hit)) continue;
    let o = hit.object;
    while (o && !byObject.has(o)) o = o.parent;
    const e = o && byObject.get(o);
    if (!e || look.of(e) !== 'shown' || !cuts.isKept(hit.point)) continue;
    const layer = e.d.category || 'its layer';
    if (f.layerAll) return { e, layer, chains: layerChains(f, e) };
    const q = to2(f.face.plane, frames.built(e, hit.point).toArray());
    let best = null, near = Infinity;
    for (const c of drawingChains(f, e)) {
      for (const [a, b] of sketchPairs(c.points, c.closed)) {
        const d = nearestOn(q, a, b).d;
        if (d < near) { near = d; best = c; }
      }
    }
    return best ? { e, layer, chains: [best] } : null;
  }
  return null;
}

/** A click (or Enter) with Pick line: the drawing's line under the pointer (or every one on its layer) a line of the sketch each. */
function pickDrawingLine(pick) {
  const f = zoneForm;
  if (!pick) {
    const any = elements.some((e) => e.lines?.some((o) => o.isLine) && look.of(e) === 'shown');
    zoneNote(any ? 'Click a line of a drawing.' : 'Add a drawing (DWG or DXF) with Files first, then click its lines.', null, true);
    return;
  }
  if (!pick.chains.length) { zoneNote(`No line on ${pick.layer} comes onto the face.`, null, true); return; }
  f.lines.push(...pick.chains.map(copyLine));
  sketchChanged();
  drawSketchAim(pick);
  if (f.layerAll) zoneNote(`Added ${layerCount(pick.chains)} from ${pick.layer}.`);
}

/** A click (or Enter) with Pick edge: the line along the edge or line picked, at the offset typed. */
function pickEdge(pick) {
  const f = zoneForm;
  if (!pick?.on) { zoneNote('Click an edge of the face, or a line drawn.', null, true); return; }
  const d = offsetTyped();
  if (!d) { lengthWrong(U.refused('length', f.offsetText ?? '', `Type the offset first, in ${U.lengthWord()} (into the face).`)); $('#z-sk-len')?.focus(); return; }
  const line = pickLine(f, pick, d);
  if (!line) { lengthWrong('At that offset the line is off the face.'); return; }
  lengthRight();
  f.lines.push(line);
  sketchChanged();
  drawSketchAim(pick);
}

/** The way a segment runs, as a ref for snapDirection: { d, kind }; null when it has no length. */
function segmentWay(sg) {
  const dx = sg.b[0] - sg.a[0], dy = sg.b[1] - sg.a[1], l = Math.hypot(dx, dy);
  return l > 0 ? { d: [dx / l, dy / l], kind: sg.kind } : null;
}

/** The ways a line from `from` snaps to, the first winning a tie: the stretch before it, the edges and lines it starts on, the one passed over last, the face's axes. */
function sketchRefs(f, from) {
  const refs = [];
  if (f.at.length >= 2) refs.push(segmentWay({ a: f.at.at(-2), b: f.at.at(-1), kind: 'line' }));
  for (const sg of sketchSegments(f)) if (nearestOn(from, sg.a, sg.b).d <= 1e-6) refs.push(segmentWay(sg));
  if (f.ref) refs.push(segmentWay(f.ref));
  refs.push({ d: f.axes.x, kind: 'axis' });
  return refs.filter(Boolean);
}

/**
 * Where the pointer points on the face's plane, [x, y], made to go where it is near: a point
 * of the sketch (close: the first of the line being drawn, which it closes), a corner of the
 * model as Measure snaps; while a line is drawn, along or square to the stretch before, the
 * edge or line it starts on, the one passed over last or the face's axes (within 3°, Shift:
 * always), to where that way meets the edge or line under the pointer; else onto an edge or line,
 * or (Snap to the grid) the grid's nearest point. skip: a line left out (one being dragged).
 * Returns { q, snapped, close?, on: the edge or line under the pointer, guide?: { from, dir,
 * mark: '∥' | '⊥', kind } }; null when the pointer is not over the plane.
 */
function sketchPoint(ev, skip = -1) {
  const f = zoneForm, pl = f.face.plane;
  const r = renderer.domElement.getBoundingClientRect();
  const at = [ev.clientX - r.left, ev.clientY - r.top];
  const px = (q) => { const [x, y] = sketchScreen(q); return Math.hypot(x - at[0], y - at[1]); };
  let best = null, bestD = SKETCH_POINT;
  for (const q of [...f.at, ...f.lines.flatMap((l, li) => (li === skip ? [] : cornersOf(l)))]) { const d = px(q); if (d <= bestD) { bestD = d; best = q; } }
  if (best) return { q: best, snapped: true, close: f.tool === 'line' && f.at.length >= 3 && best === f.at[0], on: null };
  if (f.goal.corners) for (const e of f.face.edges) { const q = [e[0], e[1]], d = px(q); if (d <= bestD) { bestD = d; best = q; } }
  if (best) return { q: best, snapped: true, on: null };
  const s = surfaceAt(ev);
  const corner = s?.snapped ? to2(pl, s.anchor.local.toArray()) : null;
  if (corner && (!f.goal.corners || px(corner) <= 2 * SKETCH_POINT)) return { q: corner, snapped: true, on: null };
  const q = planeHit(ev);
  if (!q) return null;
  let on = null, onto = null;
  bestD = SKETCH_LINE;
  for (const sg of sketchSegments(f)) {
    if (skip >= 0 && sg.line === skip) continue;
    const c = nearestOn(q, sg.a, sg.b).at, d = px(c);
    if (d <= bestD) { bestD = d; onto = c; on = sg; }
  }
  if (on) f.ref = on;
  const from = f.tool === 'line' ? f.at.at(-1) : null;
  const g = from ? snapDirection(from, q, sketchRefs(f, from), SKETCH_ANGLE, ev.shiftKey) : null;
  if (g) {
    const guide = { from, dir: g.dir, mark: g.mark, kind: g.ref.kind };
    // where the way meets the edge or line under the pointer (not one it starts on)
    if (on && nearestOn(from, on.a, on.b).d > 1e-6) {
      const h = lineHit(from, g.dir, on.a, on.b);
      if (h && px(h) <= 2 * SKETCH_LINE) return { q: h, snapped: true, on, guide };
    }
    if (f.snapGrid && f.step) {
      const st = stepAlong(f, g.dir), t = Math.round(g.length / st) * st;
      return { q: [from[0] + t * g.dir[0], from[1] + t * g.dir[1]], snapped: true, on, guide };
    }
    return { q: g.q, snapped: false, on, guide };
  }
  if (onto) return { q: onto, snapped: true, on };
  if (f.snapGrid && f.step) return { q: gridSnap(f.axes, q, f.step), snapped: true, on: null };
  return { q, snapped: false, on: null };
}

/** The grid's step along way d (unit, on the face): its X spacing when d runs more along the face's x, else its Y. */
function stepAlong(f, d) {
  if (!Array.isArray(f.step)) return f.step;
  const ax = Math.abs(d[0] * f.axes.x[0] + d[1] * f.axes.x[1]), ay = Math.abs(d[0] * f.axes.y[0] + d[1] * f.axes.y[1]);
  return ax >= ay ? f.step[0] : f.step[1];
}

/** The grid's spacing as typed in the sketch form, [x, y] in metres (one alone is both); null when none is: by the zoom; undefined when one can't be read. */
function gridTyped() {
  const [tx, ty] = ['#z-sk-gx', '#z-sk-gy'].map((id) => $(id).value.trim());
  if (!tx && !ty) return null;
  const x = tx ? U.readLength(tx) : null, y = ty ? U.readLength(ty) : null;
  return (tx && !(x >= 0.001)) || (ty && !(y >= 0.001)) ? undefined : [x ?? y, y ?? x];
}
/** The grid's spacing typed taken, or none: by the zoom again. A spacing typed turns Snap to the grid on. */
function setSketchGrid() {
  const typed = gridTyped();
  if (typed === undefined) {
    const wrong = ['#z-sk-gx', '#z-sk-gy'].map((id) => $(id).value).find((text) => U.whyNot('length', text));
    lengthWrong(U.refused('length', wrong, `Type the grid's spacing in ${U.lengthWord()}, as ${U.lenInput(2.5)} (1 mm at least); empty: by the zoom.`), 'grid');
    return;
  }
  sketchGridSet = typed;
  for (const id of ['#z-sk-gx', '#z-sk-gy']) if ($(id).value.trim()) $(id).value = U.lenExact(U.readLength($(id).value));   // as it was read
  if (typed) zoneForm.snapGrid = true;
  // the form stays as it is (the other field may be next); the grid and its label on the next frame
  $('#z-sk-grid').checked = zoneForm.snapGrid;
  invalidate();
}

/**
 * The grid on the face: at the spacing typed, else for the zoom now (lines GRID_STEPS apart, the
 * smallest at least GRID_PX apart where the view's centre is); drawn again when that changes or
 * the view moves far. A spacing typed too fine for the zoom (under 4 px) snaps but is not drawn.
 */
function sketchGridFollow() {
  const f = zoneForm;
  if (f?.kind !== 'sketch' || !f.face) return;
  const c = to2(f.face.plane, controls.target.clone().sub(skOff(f)).toArray());
  const s0 = sketchScreen(c);
  const ppm = Math.min(...[f.axes.x, f.axes.y].map((d) => {
    const s1 = sketchScreen([c[0] + d[0], c[1] + d[1]]);
    return Math.hypot(s1[0] - s0[0], s1[1] - s0[1]);
  }));
  const step = sketchGridSet ?? (Number.isFinite(ppm) ? GRID_STEPS.find((x) => x * ppm >= GRID_PX) ?? null : null);
  const show = !sketchGridSet || Math.min(...sketchGridSet) * ppm >= 4;
  const reach = (Array.isArray(step) ? Math.max(...step) : step ?? 0) * GRID_LINES / 2;
  if (sketchGrid && String(step) === String(sketchGrid.step) && show === sketchGrid.show &&
    (!step || Math.hypot(c[0] - sketchGrid.around[0], c[1] - sketchGrid.around[1]) < reach / 4)) return;
  f.step = step;
  drawSketchGrid(f, step, c, reach, show);
}

/**
 * The sketch's materials, kept for the next redraw: three.js drops a material's shaders with the
 * last material using them, so a new one each redraw (every move of the pointer) compiled them
 * again. kind: 'line', 'dashed', 'fill' or 'points'.
 */
const sketchMats = new Map();
function sketchMat(kind, opts) {
  const key = kind + JSON.stringify(opts);
  let m = sketchMats.get(key);
  if (!m) {
    const Kind = { line: THREE.LineBasicMaterial, dashed: THREE.LineDashedMaterial, fill: THREE.MeshBasicMaterial, points: THREE.PointsMaterial }[kind];
    sketchMats.set(key, (m = new Kind(opts)));
  }
  return m;
}

/** Whether the Element drawn on is dark: the grid and the aids are drawn white on it. */
function darkFace(f) {
  const own = f.e?.meshes[0]?.material?.color;
  return own ? 0.2126 * own.r + 0.7152 * own.g + 0.0722 * own.b < 0.2 : false;
}

/** The grid drawn: its lines faint, every tenth stronger, over the pieces' shading and under the lines; white on a dark element. f null: none; show false: its label only. */
function drawSketchGrid(f, step = null, around = null, reach = Infinity, show = true) {
  if (sketchGrid) {
    overlay.remove(sketchGrid.group);
    sketchGrid.group.traverse((o) => o.geometry?.dispose());   // the materials are kept (sketchMat)
    sketchGrid = null;
  }
  if (!f) { invalidate(); return; }
  const group = new THREE.Group();
  group.position.copy(skOff(f));
  const g = step && show ? gridLines(f.face, f.axes, step, { around, reach }) : null;
  if (g) {
    const dark = darkFace(f);
    for (const [segs, opacity] of dark ? [[g.minor, 0.22], [g.major, 0.5]] : [[g.minor, 0.2], [g.major, 0.45]]) {
      if (!segs.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', sketchLines(f, segs));
      const m = new THREE.LineSegments(geo, sketchMat('line', { color: dark ? 0xffffff : ZONE_LINE, depthTest: false, transparent: true, opacity }));
      m.renderOrder = 9.5;   // the pieces' shading 9, the lines 10
      group.add(m);
    }
  }
  overlay.add(group);
  sketchGrid = { group, step, around, show };
  const label = $('#z-sk-step');
  if (label) label.textContent = gridText(step) + (show ? '' : ' (too fine to draw here)');
  invalidate();
}

/** The grid's step as the sketch form says it: "grid 0.1 m", "grid 100 mm", "grid 2.5 × 1 m"; '' for none. */
function gridText(step) {
  if (!step) return '';
  const t = (x) => U.lenN(x, { trim: true, decimals: 6 });
  const [x, y] = Array.isArray(step) ? step : [step, step];
  return `grid ${x === y ? t(x) : `${t(x)} × ${t(y)}`} ${U.unitOf('length')}`;
}

/** How many lines, and how many of them closed: "12 lines (2 closed)". */
const layerCount = (chains) => {
  const k = chains.filter((c) => c.closed).length;
  return `${plural(chains.length, 'line')}${k ? ` (${k} closed)` : ''}`;
};

/** The label by the pointer: the way's angle from the face's x and what it snaps to, a rectangle's size, what is typed. */
function sketchTipText(f, p) {
  if (f.tool === 'modify') return p?.point ? 'drag to move the point' : p?.stretch ? 'click to select, drag to move the line' : '';
  if (f.tool === 'dwg') {
    if (!p?.chains) return '';
    if (f.layerAll) return p.chains.length ? `${layerCount(p.chains)} on ${p.layer}` : `no line on ${p.layer} comes onto the face`;
    return `${p.layer}: ${p.chains[0].closed ? 'closed, a shape' : 'a line'}`;
  }
  if (f.tool === 'edge') {
    if (!p?.on) return '';
    const d = offsetTyped();
    return !d ? 'type the offset' : `offset ${U.len(d)}${pickLine(f, p) ? '' : ': off the face'}`;
  }
  const typed = $('#z-sk-len')?.value.trim() ?? '';
  const from = f.at.at(-1);
  let text = '';
  if (p && from && f.tool === 'rect') {
    const x = f.rectX, d = [p.q[0] - from[0], p.q[1] - from[1]];
    text = `${U.lenN(Math.abs(d[0] * x[0] + d[1] * x[1]))} × ${U.len(Math.abs(-d[0] * x[1] + d[1] * x[0]))}`;
  } else if (p && from) {
    const dir = p.guide?.dir ?? [p.q[0] - from[0], p.q[1] - from[1]];
    if (Math.hypot(...dir) > 1e-9) {
      text = U.angle(angleIn(f.axes, dir), 1);
      if (p.guide) text += `  ${p.guide.mark} ${{ edge: 'edge', line: 'line', axis: 'face' }[p.guide.kind]}`;
    }
  }
  if (typed) text += `${text ? '\n' : ''}${typed}${f.tool === 'rect' || /[a-z]$/i.test(typed) ? '' : ` ${U.unitOf('length')}`} ↵`;
  return text;
}

/** The guide (dashed, along the way a line snapped to) or the rectangle being drawn, and the label by the pointer. p null: none. */
function drawSketchAim(p, ev = null) {
  if (sketchAim) {
    overlay.remove(sketchAim);
    sketchAim.traverse((o) => o.geometry?.dispose());   // the materials are kept (sketchMat)
    sketchAim = null;
  }
  const f = zoneForm;
  const text = p && f?.face ? sketchTipText(f, p) : '';
  if (!sketchTip) {
    sketchTip = document.createElement('div');
    sketchTip.className = 'mlabel live';
    sketchTip.id = 'sk-tip';
    sketchTip.style.setProperty('--mc', '#7048e8');
    $('#marks').appendChild(sketchTip);
  }
  sketchTip.hidden = !text;
  sketchTip.textContent = text;
  if (text && ev) sketchTip.style.transform = `translate(${Math.round(marksX(ev) + 16)}px, ${Math.round(marksY(ev) + 18)}px)`;
  if (!p || !f?.face) { invalidate(); return; }
  const from = f.at.at(-1);
  let pts = null, dashed = false;
  if (f.tool === 'modify') { invalidate(); return; }
  if (f.tool === 'dwg') {
    if (!p.chains?.length) { invalidate(); return; }
    const pairs = p.chains.flatMap((c) => sketchPairs(c.points, c.closed));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', sketchLines(f, pairs));
    const m = new THREE.LineSegments(g, sketchMat('line', { color: 0xeb6834, depthTest: false, transparent: true, opacity: 1 }));
    m.renderOrder = 12;
    m.position.copy(skOff(f));
    overlay.add(m);
    sketchAim = m;
    invalidate();
    return;
  }
  if (f.tool === 'edge') {
    if (!p.on) { invalidate(); return; }
    const group = new THREE.Group();
    group.position.copy(skOff(f));
    const add = (ring, closed, material) => {
      const pairs = sketchPairs(ring, closed);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', sketchLines(f, pairs));
      const m = new THREE.LineSegments(g, material);
      if (material.isLineDashedMaterial) m.computeLineDistances();
      m.renderOrder = 12;
      group.add(m);
    };
    add(p.chain.points, p.chain.closed, sketchMat('line', { color: 0xeb6834, depthTest: false, transparent: true, opacity: 1 }));
    const line = pickLine(f, p);
    const size = sketchSize(f);
    if (line) add(line.points, line.closed, sketchMat('dashed', { color: darkFace(f) ? 0xffffff : ZONE_LINE, depthTest: false, transparent: true, opacity: 0.9, dashSize: size / 80, gapSize: size / 80 }));
    overlay.add(group);
    sketchAim = group;
    invalidate();
    return;
  }
  if (f.tool === 'rect' && from) {
    const ring = rectangle(from, p.q, f.rectX);
    pts = ring.map((q, i) => [q, ring[(i + 1) % 4]]);
  } else if (p.guide) {
    const { from: o, dir } = p.guide;
    const size = sketchSize(f);
    const end = rayOut(f.face, o, dir) ?? [o[0] + size * dir[0], o[1] + size * dir[1]];
    pts = [[o, end]];
    dashed = true;
  }
  if (!pts) { invalidate(); return; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', sketchLines(f, pts));
  const ink = { color: darkFace(f) ? 0xffffff : ZONE_LINE, depthTest: false, transparent: true, opacity: 0.85 };
  const size = sketchSize(f);
  const m = new THREE.LineSegments(g, dashed ? sketchMat('dashed', { ...ink, dashSize: size / 80, gapSize: size / 80 }) : sketchMat('line', ink));
  if (dashed) m.computeLineDistances();
  m.renderOrder = 12;
  m.position.copy(skOff(f));
  overlay.add(m);
  sketchAim = m;
  invalidate();
}

/** The sketch drawn: the face's edge, the pieces shaded in turn, the lines, the ends carried on dashed, the points. */
function drawSketch() {
  if (sketchDraw) {
    overlay.remove(sketchDraw);
    sketchDraw.traverse((o) => o.geometry?.dispose());   // the materials are kept (sketchMat)
    sketchDraw = null;
  }
  const f = zoneForm;
  if (f?.kind !== 'sketch' || !f.face) { placeSketchDim(); invalidate(); return; }
  const P = (q) => pointOn(f.face, q);
  const group = new THREE.Group();
  group.position.copy(skOff(f));
  const add = (o, order) => { o.renderOrder = order; group.add(o); };
  const slivers = [];   // their outlines, red over the lines: seen however thin they are
  f.result.pieces.forEach((piece, i) => {
    const looks = f.goal.looks(f, piece);
    if (looks === 'none') return;   // the face around an Area's shapes
    const mesh = piece.mesh ?? triangles(piece.outline, piece.holes);   // (mesh: of an Area's in several pieces)
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(sheetOn(f.face, mesh).flat(), 3));
    const sliver = f.slivers > 0 && !f.joined && isSliver(piece);   // red, to be joined or kept
    if (sliver) slivers.push(...[piece.outline, ...piece.holes].flatMap((ring) => sketchPairs(ring, true)));
    add(new THREE.Mesh(g, sketchMat('fill', sliver
      ? { color: SLIVER_FILL, transparent: true, opacity: 0.7, depthTest: false, side: THREE.DoubleSide }
      : looks === 'left' ? { color: 0x868e96, transparent: true, opacity: 0.35, depthTest: false, side: THREE.DoubleSide }   // not marked, stays so
      : { color: SKETCH_FILLS[i % SKETCH_FILLS.length], transparent: true, opacity: 0.25, depthTest: false, side: THREE.DoubleSide })), 9);
  });
  const lines = (pairs, material) => {
    if (!pairs.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', sketchLines(f, pairs));
    const m = new THREE.LineSegments(g, material);
    if (material.isLineDashedMaterial) m.computeLineDistances();
    add(m, 10);
  };
  // the face's edges in the Zones' colour; the lines, their ends carried on and their points white on a dark element
  const ink = { color: ZONE_LINE, depthTest: false, transparent: true };
  const drawn = { ...ink, color: darkFace(f) ? 0xffffff : ZONE_LINE };
  lines(f.face.edges.map((e) => [[e[0], e[1]], [e[2], e[3]]]), sketchMat('line', { ...ink, opacity: 1 }));
  lines(f.result.lines.flatMap((l) => sketchPairs(l.points, l.closed)), sketchMat('line', { ...drawn, opacity: 1 }));
  const size = sketchSize(f);
  lines(f.result.extensions, sketchMat('dashed', { ...drawn, opacity: 1, dashSize: size / 40, gapSize: size / 60 }));
  if (slivers.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', sketchLines(f, slivers));
    add(new THREE.LineSegments(g, sketchMat('line', { color: SLIVER_FILL, depthTest: false, transparent: true, opacity: 1 })), 11);
  }
  f.dim = null;
  if (f.sel) {
    const orange = { color: 0xeb6834, depthTest: false, transparent: true, opacity: 1 };
    lines([stretchOf(f.lines[f.sel.line], f.sel.k)], sketchMat('line', orange));
    const g = sketchGap(f);
    if (g) {
      lines([[g.at, g.to]], sketchMat('dashed', { ...orange, dashSize: size / 120, gapSize: size / 120 }));
      f.dim = { at: [(g.at[0] + g.to[0]) / 2, (g.at[1] + g.to[1]) / 2], text: U.len(Math.abs(g.d)), d: Math.abs(g.d) };
    }
  }
  const dots = [...f.lines.flatMap((l) => l.points), ...f.at];
  if (dots.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(dots.flatMap(P), 3));
    add(new THREE.Points(g, sketchMat('points', { ...drawn, size: 6, sizeAttenuation: false })), 11);
  }
  overlay.add(group);
  sketchDraw = group;
  placeSketchDim();   // the distance's label now; the frames keep it in place
  invalidate();
}

/** The form while drawing: what to do, how many pieces, Finish. */
/** The slivers among the pieces, red, and the button that joins them (or keeps them apart again); '' when there are none. */
function sliverRow(f) {
  const k = f.slivers ?? 0, j = f.result?.joined ?? 0;
  if (f.joined && j) {
    return `<div class="ctl-row" id="z-sk-slivers"><span class="note">${j === 1 ? '1 sliver joined to the piece beside it' : `${j} slivers joined, each to the piece beside it`}.</span>` +
      '<button type="button" class="ghost" data-za="slivers-apart" title="Each sliver a piece of its own again, so a zone">Keep apart</button></div>';
  }
  if (!k) return '';
  return `<div class="ctl-row" id="z-sk-slivers"><span class="note">${k === 1 ? '1 of them is a sliver' : `${k} of them are slivers`} (red): narrower than ${U.len(SLIVER_WIDTH)} on average, as lines drawn nearly on each other leave.</span>` +
    `<button type="button" class="ghost" data-za="join-slivers" title="Each sliver joined to the piece it shares its longest side with">Join ${k === 1 ? 'it' : 'them'}</button></div>`;
}

function renderSketchForm(form) {
  const f = zoneForm;
  if (!f.face) {
    form.innerHTML = `<p class="note">${f.goal.prompt(f)}</p><div class="ctl-row"><button type="button" class="ghost" data-za="cancel">Cancel</button></div>`;
    return;
  }
  const ok = f.goal.ok(f), rect = f.tool === 'rect', edge = f.tool === 'edge', mod = f.tool === 'modify', dwg = f.tool === 'dwg';
  const tool = (t, label) => `<button type="button" data-tool="${t}" aria-pressed="${f.tool === t}">${label}</button>`;
  const w = U.lengthWord(), size = `${U.lenInput(3)} × ${U.lenInput(2)}`;
  // what Finish makes, and Finish, first: in view without scrolling past the tools
  const finish = `<p class="note" id="z-sketch-n">${esc(f.goal.text(f))}</p>` +
    (sliverRow(f) +
      `<div class="ctl-row z-finish"><button type="button" class="ghost" data-za="finish"${ok ? '' : ' disabled'}>Finish</button>` +
        '<button type="button" class="ghost" data-za="cancel">Cancel</button></div>' +
      f.goal.rows(f));
  form.innerHTML = (f.edit ? `<p class="note"><strong>Editing ${esc(f.edit)}</strong>: Finish cuts again; a zone whose piece stays mostly the same keeps its name, values and hidden parts. Esc leaves it as it was.</p>` : '') +
    finish +
    `<div class="ctl-row"><div class="seg" role="group" aria-label="Draw">${tool('line', 'Line')}${tool('rect', 'Rectangle')}${tool('edge', 'Pick edge')}${tool('dwg', 'Pick line')}${tool('modify', 'Modify')}</div>` +
    (dwg ? `<label title="All the lines on the layer of the one clicked, in its file, that come onto the face: a closed one is a shape, an open one divides the face"><input type="checkbox" id="z-sk-layer"${f.layerAll ? ' checked' : ''}> Every line on its layer</label>` : `<label>${rect ? 'Size' : edge ? 'Offset' : mod ? 'Distance' : 'Length'} <input id="z-sk-len" class="field" inputmode="decimal" autocomplete="off" placeholder="${rect ? size : mod && f.dim ? U.lenN(f.dim.d) : U.unitOf('length')}"` +
    ` aria-label="${rect ? `The rectangle's size in ${w}, as ${size}` : edge ? `The offset from the edge picked, in ${w}` : mod ? `The selected line's distance to the parallel edge or line shown, in ${w}` : `The next stretch's length in ${w}`}"${mod && !f.sel ? ' disabled' : ''}></label>`) + '</div>' +
    `<p class="note">${rect
      ? 'Click a corner, then the one across; its sides run along the edge it starts on, else the face\'s axes. Or type its size (3 × 2), then Enter or click the way to go. '
      : dwg
        ? 'Click a line of a drawing (a DWG or DXF added with Files): it is laid on the plane, straight along its normal; a closed one (a closed polyline, a circle) is a shape, so a ' + f.goal.word + '. With Every line on its layer, all the lines of that layer in its file at once, those that come onto the face: an open one divides it, carried on to an edge or line where it stops short. '
      : edge
        ? 'Type the offset, then click an edge of the face (a curve is taken whole) or a line drawn: a line along it that far into the face (from a line drawn: on the side clicked). '
        : mod
          ? 'Click a line to select it: it shows its distance to the nearest parallel edge or line beside it. Type another and Enter, or drag the line, to move it square to itself; drag a point to move it; Delete removes the line selected. '
          : 'Click points; double-click or Enter ends a line, its first point again closes a shape. It snaps along or square to edges, lines and the face\'s axes (Shift: only those). Type a length, then Enter or click the way to go. '}` +
    'A line short of an edge is carried on to it (dashed). Backspace takes back a point; Esc drops the line, then the sketch. Ctrl+Z and Ctrl+Y step back and on.</p>' +
    `<div class="ctl-row"><label><input type="checkbox" id="z-sk-grid"${f.snapGrid ? ' checked' : ''}> Snap to the grid</label> <span class="note" id="z-sk-step">${gridText(f.step)}</span></div>` +
    `<div class="ctl-row" title="The grid's spacing along the face's x (0°: the way its edges run most) and y; empty: by the zoom. Kept for the next sketch."><span>Grid</span>` +
    ['x', 'y'].map((a, i) => `<label>${a.toUpperCase()} <input id="z-sk-g${a}" class="field narrow" inputmode="decimal" autocomplete="off" placeholder="auto"` +
      ` value="${sketchGridSet ? U.lenExact(sketchGridSet[i]) : ''}" aria-label="The grid's spacing along the face's ${a}, in ${w}"></label>`).join('') +
    `<span>${U.unitOf('length')}</span></div>`;
  if (edge) $('#z-sk-len').value = f.offsetText ?? '';
}

/** The lines or the face changed: the pieces again, drawn, the form, and a step for Ctrl+Z (record false: not, as while a drag is on its way). */
function sketchChanged(record = true) {
  const f = zoneForm;
  const l = f.sel && f.lines[f.sel.line];
  if (f.sel && !(l && f.sel.k < sketchPairs(l.points, l.closed).length)) f.sel = null;
  const lines = [...f.lines, ...(f.at.length >= 2 ? [{ points: f.at, closed: false }] : [])];
  f.slivers = 0;
  f.result = f.goal.cut(f, lines);
  if (record) sketchRecord(f);
  drawSketch();
  renderZoneForm();
}

/** Ends the line being drawn (a single point is dropped). */
function endSketchLine() {
  const f = zoneForm;
  if (f?.kind !== 'sketch' || !f.face) return;
  if (f.at.length >= 2) f.lines.push({ points: f.at, closed: false });
  f.at = [];
  sketchChanged();
}

// The red note about a length typed in the sketch's form: { text, of: 'length' (its field over the
// drawing: a size, an offset, a distance too) or 'grid' (its spacing) }, or null.
let lengthNote = null;
/** Says in red what is wrong with a length typed, or still missing for it. */
function lengthWrong(text, of = 'length') {
  lengthNote = { text, of };
  zoneNote(text, null, true);
}
/** A right length typed, or taken: that note goes, if it is still the one there. */
function lengthRight(of = 'length') {
  if (lengthNote?.of !== of) return;
  if ($(zoneForm?.goal?.note ?? '#z-note').textContent === lengthNote.text) zoneNote('');
  lengthNote = null;
}
/**
 * What is typed in the sketch's length field, in metres, for the tool that is on: [length], or a rectangle's
 * [width, height] ([side]: a square); null when it can't take it (Pick edge: an offset off the face, too).
 */
function readTyped(f, text) {
  const n = f.tool === 'rect' ? U.readSize(text) : [U.readLength(text)];
  const takes = { modify: (x) => x != null && x >= 0, edge: (x) => !!x && (!f.aim?.on || !!pickLine(f, f.aim, x)) }[f.tool] ?? ((x) => x > 0);
  return n?.every(takes) ? n : null;
}

/** The first click: the face to draw on, of the Element clicked (a Part: its Element's). */
function pickSketchFace(ev) {
  const s = surfaceAt(ev);
  if (!s) { pickOpenPlane(ev); return; }
  const e = s.e.part ? s.e.of : s.e;
  const { s: solid, c } = asBuiltSolid(e);
  const face = faceOf(solid, frames.built(s.e, s.hit).sub(c).toArray(), s.normal.toArray());
  if (!face?.tris.length) { zoneNote('No flat face of the element there (a cut face is none): click another.', null, true); return; }
  face.plane.origin = face.plane.origin.map((x, i) => x + c.getComponent(i));
  Object.assign(zoneForm, { e, face, axes: faceAxes(face), lines: [], at: [], ref: null, aim: null, sel: null, dim: null, history: null });
  measure?.preview(null);
  sketchChanged();
}

/** The first click on no Element: drawing in the open, on the level plane of the grid where the click meets it. */
function pickOpenPlane(ev) {
  const ray = rayFrom(ev).ray, y = grid?.position.y ?? 0;
  const t = Math.abs(ray.direction.y) > 1e-9 ? (y - ray.origin.y) / ray.direction.y : -1;
  if (!(t > 0)) { zoneNote('Click a flat face of an element, or empty space where the view looks down on the level of the grid.', null, true); return; }
  const face = planeFace(sketchPlane(ray.origin.clone().addScaledVector(ray.direction, t).toArray(), [0, 1, 0]));
  Object.assign(zoneForm, { e: null, face, axes: faceAxes(face), lines: [], at: [], ref: null, aim: null, sel: null, dim: null, history: null });
  measure?.preview(null);
  sketchChanged();
}

/**
 * A length typed (a rectangle: its size, or one side of a square): the next point at it, the
 * way p points from the last point. true when it took the click or Enter (placed, or a note why
 * not); false when nothing is typed, or no point is clicked yet (the click puts the first).
 */
function placeTyped(p) {
  const f = zoneForm, field = $('#z-sk-len');
  const text = field?.value.trim();
  if (!text) return false;
  const rect = f.tool === 'rect';
  const n = readTyped(f, text);
  if (!n) {
    const w = U.lengthWord();
    lengthWrong(U.refused(rect ? 'size' : 'length', text, rect ? `Type the rectangle's size in ${w}, as ${U.lenInput(3)} × ${U.lenInput(2)}.` : `Type the length in ${w}, as ${U.lenInput(2.5)}.`));
    return true;
  }
  const from = f.at.at(-1);
  if (!from) return false;
  if (!p) { lengthWrong('Point the way to go on the face, then Enter, or click there.'); return true; }
  if (rect) {
    const x = f.rectX, y = [-x[1], x[0]], d = [p.q[0] - from[0], p.q[1] - from[1]];
    const sx = d[0] * x[0] + d[1] * x[1] < 0 ? -1 : 1, sy = d[0] * y[0] + d[1] * y[1] < 0 ? -1 : 1;
    const [w, h = w] = n;
    f.lines.push({ points: rectangle(from, [from[0] + sx * w * x[0] + sy * h * y[0], from[1] + sx * w * x[1] + sy * h * y[1]], x), closed: true });
    f.at = [];
  } else {
    let dir = p.guide?.dir ?? [p.q[0] - from[0], p.q[1] - from[1]];
    const l = Math.hypot(...dir);
    if (!(l > 1e-9)) { lengthWrong('Point the way to go on the face, then Enter, or click there.'); return true; }
    dir = [dir[0] / l, dir[1] / l];
    f.at.push([from[0] + n[0] * dir[0], from[1] + n[0] * dir[1]]);
  }
  field.value = '';
  field.blur();
  lengthRight();
  sketchChanged();
  drawSketchAim(null);
  return true;
}

/** A click with the rectangle: its first corner, then the corner across. */
function rectClick(p) {
  const f = zoneForm;
  if (!f.at.length) {
    f.at = [[...p.q]];
    f.rectX = (p.on && segmentWay(p.on)?.d) || f.axes.x;
    sketchChanged();
    return;
  }
  const ring = rectangle(f.at[0], p.q, f.rectX);
  if (Math.abs(ringArea(ring)) < 1e-6) return;   // the same corner again: a double click's second
  f.lines.push({ points: ring, closed: true });
  f.at = [];
  sketchChanged();
}

function finishSketch() {
  if (zoneForm?.kind === 'sketch' && zoneForm.face) zoneForm.goal.finish(zoneForm);
}
/** Finish: each piece a Zone, dividing what is chosen in the form (cutNow). */
function finishZones(f) {
  const pieces = f.result.pieces;
  if (!f.goal.ok(f)) { zoneNote(f.face.free ? 'Draw a closed shape first.' : 'Draw a line across the face first.', null, true); return; }
  const cuts = cutNow(f);
  if (cuts.id === 'sel' && !cuts.keys.length) {
    f.cuts = 'sel';
    f.picking = true;
    pickingChanged();
    zoneNote('Nothing is selected to cut: click it in the model, then Finish.', null, true);
    return;
  }
  const pl = f.face.plane;
  const plane = { origin: [...pl.origin], u: [...pl.u], v: [...pl.v] };
  // the drawing's lines (the one being drawn too) and the Element drawn on, kept for Edit Sketch
  const lines = [...f.lines, ...(f.at.length >= 2 ? [{ points: f.at, closed: false }] : [])].map(copyLine);
  const spec = (x) => ({ kind: 'sketch', plane, outline: x.outline, holes: x.holes, area: x.area, lines, on: f.e?.key ?? null, ...(f.joined ? { joined: true } : {}) });
  if (f.edit) {
    clickModes.end(sketchMode);
    const r = zones.editSketch(f.edit, pieces.map(spec), f.cuts ? cuts.keys : undefined);
    if (!r.step) { zoneNote(`${f.edit} is not in the list any more.`, null, true); return; }
    zoneDone(r.step, dividesText(zones.list.filter((z) => z.sketch === f.edit), f.cuts && cuts.id !== 'kept' ? cuts : null));
    return;
  }
  const name = zones.nextSketch(), specs = pieces.map((x) => ({ ...spec(x), sketch: name, only: cuts.keys }));
  clickModes.end(sketchMode);
  const r = zones.add(specs);
  zoneDone(r.step, dividesText(r.added, cuts));   // one that crosses none of it is said, not asked about
}

/** The flat face of an Element that lies on a plane (in the Scene, as built) at its origin; null when there is none any more. */
function faceOn(e, pl) {
  const { s: solid, c } = asBuiltSolid(e), face = faceOf(solid, pl.origin.map((x, i) => x - c.getComponent(i)), normalOf(pl));
  if (!face?.tris.length) return null;
  face.plane.origin = face.plane.origin.map((x, i) => x + c.getComponent(i));
  return face;
}

/**
 * Edit Sketch: the drawing a sketched Zone came from, open again on its face with its lines
 * (Modify on, to move them); Finish cuts again (zones.js editSketch), Esc leaves it as it was. True
 * when it is open; a note says why not.
 */
function editSketchOf(name) {
  const z0 = zones.list.find((z) => z.sketch === name && z.lines);
  if (!z0) { zoneNote(`${name} was drawn before sketches kept their lines: draw it again with + Sketch.`, null, true); return; }
  const pl = z0.plane;
  let e = null, face;
  if (z0.on) {
    e = elements.find((x) => x.key === z0.on);
    if (!e) { zoneNote(`The element ${name} was drawn on is not in the scene.`, null, true); return; }
    face = faceOn(e, pl);
    if (!face) { zoneNote(`The face ${name} was drawn on is not on its element any more.`, null, true); return; }
  } else face = planeFace({ origin: [...pl.origin], u: [...pl.u], v: [...pl.v] });   // drawn in the open
  clickModes.end(sketchMode);
  zoneForm = {
    ...newSketch(), edit: name, e, face, axes: faceAxes(face), lines: z0.lines.map(copyLine),
    joined: !!z0.joined, tool: 'modify',
  };
  clickModes.start(sketchMode);
  sketchChanged();
  return true;
}

/** Whether a drawing is another now than when it was opened: its lines, all of them deleted too, or one half drawn. (One point alone is no line yet.) */
function linesChanged({ history: { states, at } }) {
  const now = JSON.parse(states[at]), lines = (st) => JSON.stringify([st.lines, st.joined]);
  return now.at.length > 1 || lines(now) !== lines(JSON.parse(states[0]));
}

/**
 * A drawing about to be left with Esc or Cancel (left): the step for Ctrl+Z to open it again with its lines, or
 * null when nothing is drawn in it, or it is as it was opened. A line half drawn counts, also one that the Esc
 * before took away: when that is all there was, the step is to where it was still there.
 * { left, history, cuts, tool, sketch: the one edited, else null and on: the key of the Element drawn on (null in
 * the open), plane: the drawing's in that one's File, area: what the Areas keep of theirs (goal.keep) }.
 */
function sketchLeftStep(f, left) {
  if (f?.kind !== 'sketch' || !f.face || !f.history) return null;
  const { states, at: k } = f.history;
  let at = linesChanged(f) ? k : -1;
  if (at < 0 && !JSON.parse(states[k]).at.length && k > 0 && JSON.parse(states[k - 1]).at.length > 1) at = k - 1;
  if (at < 0) return null;
  const step = { left, history: { states, at }, cuts: f.cuts, tool: f.tool, sketch: f.edit ?? null };
  if (f.edit) return step;
  return { ...step, on: f.e?.key ?? null, plane: planeIn(f.e?.model, f.face.plane), ...(f.goal.keep ? { area: f.goal.keep(f) } : {}) };
}
/** A plane in the Scene as a File's own coordinates have it, and back: a drawing goes with its File when that is moved. rec undefined (drawn in the open): as it is. */
function planeIn(rec, { origin, u, v }) {
  if (!rec) return { origin, u, v };
  const own = (n) => frames.toOwn(rec, new THREE.Vector3(...origin), new THREE.Vector3(...n));
  return { origin: own(u).p, u: own(u).n, v: own(v).n };
}
function planeFrom(rec, { origin, u, v }) {
  if (!rec) return { origin, u, v };
  const there = (n) => frames.fromOwn(rec, origin, n);
  return { origin: there(u).p.toArray(), u: there(u).n.toArray(), v: there(v).n.toArray() };
}
/** A drawing's steps ({ states, at }) as they are on another plane laid on the one they were drawn on; the same ones when it is the same. */
function stepsOn(history, from, to) {
  if (['origin', 'u', 'v'].every((k) => from[k].every((x, i) => Math.abs(x - to[k][i]) < 1e-7))) return history;
  const at = (q) => to2(to, to3(from, q)), zero = at([0, 0]), way = (d) => at(d).map((x, i) => x - zero[i]);
  return { at: history.at, states: history.states.map((s) => {
    const st = JSON.parse(s);
    return JSON.stringify({ ...st, lines: st.lines.map((l) => ({ ...l, points: l.points.map(at) })), at: st.at.map(at), ...(st.rectX ? { rectX: way(st.rectX) } : {}) });
  }) };
}
/** Ctrl+Z after that: it is open again, with those lines and its own steps; the Zones and the Areas are as they are. False when the Zones edited are not in the list any more. */
function reopenSketch(step) {
  const { sketch: edited, area, left } = step;
  if (edited && !zones.list.some((z) => z.sketch === edited)) return false;
  if (!area) togglePanel($('#tb-zones'), $('#zones'), true);
  const open = edited ? editSketchOf(edited) : area ? areaCard.drawAgain(area) : sketchAgain(step);
  if (!open) return true;   // what it was drawn on is gone (said in its card), or what is on is kept
  document.activeElement?.blur();   // a field of Properties: the keys are the sketch's now
  const plane = area ? areaCard.planeNow(area, zoneForm.e, step.plane) : step.plane;
  Object.assign(zoneForm, { cuts: step.cuts, ...(edited ? { history: step.history } : { history: stepsOn(step.history, planeFrom(zoneForm.e?.model, plane), zoneForm.face.plane), tool: step.tool }) });
  sketchStep(0);
  zoneNote(area ? `Undone: the lines left with ${left}. Finish keeps them.` : `Undone: ${edited ?? 'the sketch'} left with ${left}. Finish keeps its lines.`);
  return true;
}
/** A new Sketch left, open again on the face it was begun on, or in the open; false when that is gone: a note says so. */
function sketchAgain({ on, plane }) {
  const e = on ? elements.find((x) => x.key === on) : null;
  if (on && !e) { zoneNote('The element the sketch was drawn on is not in the scene.', null, true); return false; }
  const face = e ? faceOn(e, planeFrom(e.model, plane)) : planeFace(plane);
  if (!face) { zoneNote('The face the sketch was drawn on is not on its element any more.', null, true); return false; }
  clickModes.end(sketchMode);
  zoneForm = { ...newSketch(), e, face, axes: faceAxes(face) };
  clickModes.start(sketchMode);
  return true;
}

// ---------- Edit box: a box Zone's box moved, resized and turned with the Box cut's arrows ----------
/** Edit box: the Zone's box with arrows to drag (snapping as the Box cut's) and its turn; Finish cuts again, Esc leaves it as it was. */
function editBoxOf(id) {
  const z = zones.get(id);
  if (!z || z.kind !== 'box') return;
  clickModes.end(sketchMode);
  clickModes.end(zonePickMode);
  zoneForm = { kind: 'box', edit: z.name, id };
  if (zoneShown === id) zoneShown = null;   // its box with the arrows instead of its outline
  boxEdit.setBox(new THREE.Box3(new THREE.Vector3(...z.min), new THREE.Vector3(...z.max)), z.angle ?? 0, { color: ZONE_LINE });
  clickModes.start(boxEditMode);
  renderZones();
}

const boxEditMode = {
  name: 'box-edit',
  /** Another mode, or its card closed by hand, would lose what was changed: asked then. */
  mayEnd: () => !(boxChanged() || cutsChanged(zoneForm)) || window.confirm('Leave the box? What you changed in it is lost; Finish keeps it.'),
  start() { hidePick(); },   // a click on the model does nothing while the box is edited, but with + Select more
  click(ev) { if (zoneForm?.picking) pickToCut(ev); },
  hover(ev, onHandle) { if (zoneForm?.picking && !onHandle) hoverToCut(ev); else showTip(null); },
  leave() { showTip(null); },
  key(ev) {
    if (!zoneForm?.picking || ev.key !== 'Enter') return false;
    zoneForm.picking = false;
    pickingChanged();
    return true;
  },
  end() {
    showTip(null);
    closeCutMove();
    endAlign();
    boxEdit.removeBox();
    if (zoneForm?.kind === 'box') { zoneForm = null; renderZoneForm(); }
    if (selection.current) showPick(selection.current);
  },
  escape() {
    if (zoneForm?.picking) { zoneForm.picking = false; pickingChanged(); return; }
    clickModes.end(boxEditMode);
  },
};

/** The box as it is now, a step for Ctrl+Z when it differs from the last (not while a side is dragged or a turn typed: then once it is done). */
function boxRecord() {
  const f = zoneForm, b = boxEdit.box;
  if (f?.kind !== 'box' || !b) return;
  const h = f.history ??= { states: [], at: -1 }, now = JSON.stringify({ min: b.box.min.toArray(), max: b.box.max.toArray(), angle: b.angle, snug: boxEdit.boxSnug() });
  if (h.states[h.at] === now) return;
  h.states.splice(++h.at, Infinity, now);
}
/** Ctrl+Z (-1) and Ctrl+Y (1) while a box is edited: the box a change before or after. False when none is. */
function boxStep(by) {
  const f = zoneForm, h = f?.history;
  if (f?.kind !== 'box' || !h || !clickModes.is(boxEditMode)) return false;
  if (boxEdit.drag || h.at + by < 0 || h.at + by >= h.states.length) return true;   // no step further: the key is still the box's
  closeCutMove();
  endAlign();
  h.at += by;
  const { min, max, angle, snug } = JSON.parse(h.states[h.at]);
  boxEdit.setBox(new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)), angle, { color: ZONE_LINE, snug });
  return true;
}

/** Whether the box edited is another now than when it was opened (its steps don't have a turn still being typed). */
function boxChanged() {
  const f = zoneForm, b = boxEdit.box;
  if (f?.kind !== 'box' || !f.history || !b) return false;
  return !sameBox(JSON.parse(f.history.states[0]), { min: b.box.min.toArray(), max: b.box.max.toArray(), angle: b.angle });
}

/** The box being edited changed: its size and turn in the form; drawn again. */
function boxEditChanged() {
  invalidate(2);
  const b = boxEdit.box;
  if (!b || zoneForm?.kind !== 'box') return;
  const size = $('#z-box-size'), turn = $('#z-box-turn'), typing = turn && document.activeElement === turn;
  if (size) size.textContent = boxSize(b);
  if (turn && !typing) turn.value = degrees(b.angle);
  if (!boxEdit.drag && !typing) boxRecord();
}

/** The form while a box Zone is edited: Finish and Cancel first, its turn and size, how the arrows work. */
function renderBoxForm(form) {
  form.innerHTML = `<p class="note"><strong>Editing ${esc(zoneForm.edit)}</strong>: Finish cuts again; the zone keeps its name, values and hidden parts. Esc leaves it as it was.</p>` +
    '<div class="ctl-row z-finish"><button type="button" class="ghost" data-za="finish-box">Finish</button><button type="button" class="ghost" data-za="cancel">Cancel</button></div>' + cutRow(zoneForm) +
    '<div class="ctl-row"><label title="Turn the box about the vertical through its middle, anticlockwise seen from above">Turn <input id="z-box-turn" class="field narrow" inputmode="decimal" autocomplete="off" aria-label="Turn the zone\'s box, degrees"> °</label> <span class="note" id="z-box-size"></span></div><p class="own-note" id="z-box-note" role="status"></p>' +
    '<p class="note">Drag an orange arrow to move its side, the round arrow on the top corner to turn the box. A side dragged goes to a corner or a face square to it under the pointer, or another zone\'s side, when it comes near (Shift: freely); an arrow clicked asks how far to move its side. Ctrl+Z and Ctrl+Y step back and on.</p>';
  boxEditChanged();
}

/** Finish: the Zone takes the box as it is now and is cut again (one Undo). */
function finishBoxEdit() {
  const f = zoneForm, b = boxEdit.box;
  if (f?.kind !== 'box' || !b) return;
  const spec = { min: b.box.min.toArray(), max: b.box.max.toArray(), angle: b.angle }, cut = cutNow(f);
  if (cut.id === 'sel' && !cut.keys.length) {
    f.cuts = 'sel';
    f.picking = true;
    pickingChanged();
    zoneNote('Nothing is selected to cut: click it in the model, then Finish.', null, true);
    return;
  }
  clickModes.end(boxEditMode);
  if (!zones.get(f.id)) { zoneNote(`${f.edit} is not in the list any more.`, null, true); return; }
  const r = zones.editBox(f.id, spec, f.cuts ? cut.keys : undefined);
  if (!r.step) { zoneNote(`${f.edit}'s box is as it was.`); return; }
  zoneDone(r.step, ` It keeps its name, values and hidden parts.${dividesText([zones.get(f.id)], f.cuts && cut.id !== 'kept' ? cut : null)}`);
}

const sketchMode = {
  name: 'sketch',
  /** Another mode, or its card closed by hand, would lose the drawing: asked, when there is one (opened with lines, as Edit sketch and an Area's are: when they, or the choice under Cuts, were changed). */
  mayEnd() {
    const f = zoneForm;
    if (f?.kind !== 'sketch' || !f.history || !(linesChanged(f) || cutsChanged(f))) return true;
    const had = JSON.parse(f.history.states[0]).lines.length > 0;
    return window.confirm(had ? 'Leave the drawing? What you changed in it is lost; Finish keeps it.' : 'Leave the drawing? Its lines are lost; Finish keeps them.');
  },
  start() {
    viewport.classList.add('picking');
    hidePick();   // the bar over the face would take the clicks
  },
  end() {
    viewport.classList.remove('picking', 'on-handle');
    measure?.preview(null);
    showTip(null);
    if (zoneForm?.kind === 'sketch') {
      zoneForm.goal.ended?.();
      zoneForm = null;
      renderZoneForm();
    }
    drawSketch();
    drawSketchGrid(null);
    drawSketchAim(null);
    if (selection.current) {
      if (panel.hidden) { showPanel(selection.current.obj); document.body.classList.add('inspecting'); }
      showPick(selection.current);
    }
  },
  click(ev) {
    const f = zoneForm;
    if (f?.kind !== 'sketch') return;
    if (f.picking) { pickToCut(ev); return; }
    if (!f.face) { f.goal.pick(ev); return; }
    if (f.tool === 'edge') { pickEdge(edgeAt(ev)); return; }
    if (f.tool === 'dwg') { pickDrawingLine(drawingLineAt(ev)); return; }
    if (f.tool === 'modify') { f.sel = null; drawSketch(); renderZoneForm(); return; }   // a line or point pressed is taken by the drag above
    const p = sketchPoint(ev);
    if (!p) return;
    if (placeTyped(p)) return;   // a length typed: the point at it, the way clicked
    if (f.tool === 'rect') { rectClick(p); return; }
    if (p.close) {
      f.lines.push({ points: f.at, closed: true });
      f.at = [];
    } else {
      const last = f.at.at(-1);
      if (last && last[0] === p.q[0] && last[1] === p.q[1]) return;   // the same point again: a double click's second
      f.at.push([...p.q]);
    }
    sketchChanged();
  },
  dblclick() { if (zoneForm?.tool !== 'rect' && !zoneForm?.picking) endSketchLine(); },
  hover(ev, onHandle) {
    const f = zoneForm;
    if (f?.kind !== 'sketch') return;
    if (f.picking) { hoverToCut(ev); return; }
    if (!f.face && f.goal.hover) f.goal.hover(ev, onHandle);
    else if (!f.face || onHandle) {
      const s = onHandle ? null : surfaceAt(ev);
      measure?.preview(s?.anchor ?? null, s?.snapped);
      if (f.face) { f.aim = null; drawSketchAim(null); }
    } else if (f.tool === 'dwg') {
      const p = drawingLineAt(ev);
      f.aim = p;
      measure?.preview(null);
      drawSketchAim(p, ev);
    } else if (f.tool === 'edge') {
      const p = edgeAt(ev);
      f.aim = p;
      measure?.preview(null);
      drawSketchAim(p, ev);
    } else if (f.tool === 'modify') {
      const p = modifyAt(ev);
      f.aim = null;
      measure?.preview(null);
      viewport.classList.toggle('on-handle', !!p);
      drawSketchAim(p, ev);
    } else {
      const p = sketchPoint(ev), last = f.at.at(-1);
      f.aim = p;
      const anchor = (q) => ({ e: f.e, local: new THREE.Vector3(...pointOn(f.face, q)) });
      measure?.preview(p ? anchor(p.q) : null, p?.snapped, p && last && f.tool === 'line' ? anchor(last) : null);
      drawSketchAim(p, ev);
    }
    invalidate();
  },
  leave() { drawSketchAim(null); zoneForm?.goal?.leave?.(); showTip(null); },
  key(ev) {
    const f = zoneForm;
    if (!f?.face) return false;
    if (ev.key === 'Enter' && ev.target.closest?.('[data-za="finish"]')) return false;   // Tab went to it: the button's own press
    if (f.picking) {
      if (ev.key !== 'Enter') return false;
      f.picking = false;
      pickingChanged();
      return true;
    }
    // a length typed goes into the card's field, as Revit's temporary dimension takes it
    if (/^[0-9.,]$/.test(ev.key) && $('#z-sk-len')) {
      const field = $('#z-sk-len');
      field.focus();
      field.value += ev.key;
      field.dispatchEvent(new Event('input', { bubbles: true }));   // the label, Pick edge's offset
      return true;
    }
    if (ev.key === 'Enter') {
      if (f.tool === 'line') endSketchLine();
      else if (f.tool === 'edge') pickEdge(f.aim);
      else if (f.tool === 'dwg') pickDrawingLine(f.aim);
      return true;
    }
    if (f.tool === 'modify' && f.sel && (ev.key === 'Delete' || ev.key === 'Backspace')) { deleteSelected(); return true; }
    if (ev.key === 'Backspace') {
      if (f.at.length) f.at.pop();
      else if (f.lines.length) f.lines.pop();
      sketchChanged();
      return true;
    }
    return false;
  },
  escape() {
    const f = zoneForm;
    if (f?.picking) { f.picking = false; pickingChanged(); return; }
    if (f?.sel) { f.sel = null; drawSketch(); renderZoneForm(); return; }
    if (f?.face && f.at.length) { f.at = []; sketchChanged(); lengthRight(); measure?.preview(null); return; }   // (a length typed goes with the form made again)
    const left = sketchLeftStep(f, 'Esc');
    clickModes.end(sketchMode);
    if (left) undoHistory.push(left);
  },
};

const NO_BOX = 'Make a Box cut first: select elements, then Cut, then Box cut. Its size becomes the zone.';

function setupZones() {
  $('#z-close').addEventListener('click', () => closeCard($('#tb-zones'), $('#zones')));
  $('#z-show').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-show]');
    if (b) setShow(b.dataset.show);
  });
  $('#z-totals-pick').addEventListener('change', (ev) => {
    pickTotal(ev.target.value, ev.target.checked);
    renderZones();
  });
  $('#z-qto').addEventListener('click', quantitiesByZone);
  $('#z-clear').addEventListener('click', clearZones);
  $('#z-labels').addEventListener('change', (ev) => {
    zoneLabelsOn = ev.target.checked;
    ev.target.blur();   // the keys back to the model
    invalidate();
  });
  $('#z-labels-what').addEventListener('change', (ev) => {
    zoneLabelWhat = ev.target.value;
    try { localStorage.setItem(LABEL_KEY, zoneLabelWhat); } catch { /* private window */ }
    if (!zoneLabelsOn) { zoneLabelsOn = true; $('#z-labels').checked = true; }
    ev.target.blur();
    buildZoneLabels();
  });
  $('#z-box').addEventListener('click', () => {
    clickModes.end(zonePickMode);
    clickModes.end(sketchMode);
    zoneForm = cuts.box ? { kind: 'new-box' } : null;
    renderZoneForm();
    if (zoneForm) $('#z-form [type="submit"]').focus();
    else zoneNote(NO_BOX, null, true);
  });
  $('#z-heights').addEventListener('click', () => {
    clickModes.end(zonePickMode);
    clickModes.end(sketchMode);
    zoneForm = { kind: 'heights' };
    renderZoneForm();
    $('#z-from').focus();
  });
  $('#z-split').addEventListener('click', () => {
    zoneForm = { kind: 'split', a: null, b: null, axis: null };
    renderZoneForm();
    clickModes.start(zonePickMode);
  });
  $('#z-sketch').addEventListener('click', () => {
    clickModes.end(sketchMode);
    zoneForm = newSketch();
    renderZoneForm();
    clickModes.start(sketchMode);
  });
  $('#z-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (zoneForm?.kind === 'new-box') {
      const b = cuts.box;
      if (!b) { zoneNote(NO_BOX, null, true); return; }   // taken away meanwhile
      addZones([{ kind: 'box', min: b.box.min.toArray(), max: b.box.max.toArray(), angle: b.angle }]);
      return;
    }
    if (zoneForm?.kind === 'heights') {
      const from = U.readLength($('#z-from').value), to = U.readLength($('#z-to').value);
      if (from == null || to == null || from === to) {
        const wrong = [$('#z-from').value, $('#z-to').value].find((text) => U.whyNot('length', text));
        zoneNote(U.refused('length', wrong, `Type two different heights in ${U.lengthWord()}, as 0 and ${U.lenInput(2.5)}.`), null, true);
        return;
      }
      addZones([{ kind: 'heights', from: sceneY(Math.min(from, to)), to: sceneY(Math.max(from, to)) }]);
      return;
    }
    if (zoneForm?.kind === 'split' && zoneForm.axis) {
      const how = $('#z-form').querySelector('input[name="z-how"]:checked')?.value;
      const { plan } = zoneForm.axis, { extent } = axisExtent(plan);
      let specs;
      try {
        if (how === 'at') {
          const at = stationsOf($('#z-st-at').value);
          if (!at) { const why = whyNotStations($('#z-st-at').value); zoneNote(why ? `${why}.` : 'Type the stations to cut at, as 1+260; 1+287.5.', null, true); return; }
          specs = splitStations(plan, extent, { at });
        } else {
          const text = $('#z-st-every').value, every = U.readMetres(text);
          if (every == null) { zoneNote(U.refused('metres', text, 'Type every how many metres to cut, as 10.'), null, true); return; }
          specs = splitStations(plan, extent, { every });
        }
      } catch (err) { zoneNote(`${err.message}.`, null, true); return; }
      if (specs.length > 200) { zoneNote(`That makes ${specs.length} zones: cut less often.`, null, true); return; }
      addZones(specs);
      return;
    }
    if (zoneForm?.kind === 'split' && zoneForm.b) {
      const how = $('#z-form').querySelector('input[name="z-how"]:checked')?.value;
      let specs;
      try {
        if (how === 'at') {
          const at = U.readLengths($('#z-at').value);
          if (!at) { zoneNote(U.refused('lengths', $('#z-at').value, `Type the distances from the start in ${U.lengthWord()}, as ${[12, 24.5, 37].map(U.lenInput).join('; ')}.`), null, true); return; }
          specs = splitAlong(zoneForm.a.toArray(), zoneForm.b.toArray(), { at });
        } else {
          const text = $('#z-every').value, every = U.readLength(text);
          if (every == null) { zoneNote(U.refused('length', text, `Type every how far to cut, in ${U.lengthWord()}, as ${U.lenInput(2.5)}.`), null, true); return; }
          specs = splitAlong(zoneForm.a.toArray(), zoneForm.b.toArray(), { every });
        }
      } catch (err) { zoneNote(`${err.message}.`, null, true); return; }
      if (specs.length > 200) { zoneNote(`That makes ${specs.length} zones: cut less often.`, null, true); return; }
      addZones(specs);
    }
  });
  $('#z-form').addEventListener('input', (ev) => {
    if (zoneForm?.kind !== 'sketch') ev.target.dataset.typed = '1';   // kept when the form is made again
    // typing in a field chooses its way of cutting
    const how = { 'z-at': 'at', 'z-every': 'every', 'z-st-at': 'at', 'z-st-every': 'every' }[ev.target.id];
    if (how) {
      const r = $('#z-form').querySelector(`input[name="z-how"][value="${how}"]`);
      if (r) r.checked = true;
    }
  });
  $('#z-form').addEventListener('change', (ev) => {
    // Snap to the grid: the keys back to the model (Ctrl+Z, a length typed)
    if (ev.target.id === 'z-sk-grid' && zoneForm?.kind === 'sketch') { zoneForm.snapGrid = ev.target.checked; ev.target.blur(); }
    if (ev.target.id === 'z-sk-layer' && zoneForm?.kind === 'sketch') { zoneForm.layerAll = ev.target.checked; zoneForm.aim = null; drawSketchAim(null); ev.target.blur(); }
    if ((ev.target.id === 'z-sk-gx' || ev.target.id === 'z-sk-gy') && zoneForm?.kind === 'sketch') setSketchGrid();
    if (ev.target.id === 'z-sk-len' && zoneForm?.kind === 'sketch' && zoneForm.tool === 'edge' && offsetTyped() != null) ev.target.value = zoneForm.offsetText = U.lenExact(offsetTyped());   // it stays for the next edge
    if (ev.target.id === 'z-axis' && ev.target.value && zoneForm?.kind === 'split') chooseAxis(ev.target.value);
  });
  $('#z-form').addEventListener('input', (ev) => {
    if (zoneForm?.kind !== 'sketch') return;
    if ((ev.target.id === 'z-sk-gx' || ev.target.id === 'z-sk-gy') && gridTyped() !== undefined) lengthRight('grid');
    if (ev.target.id !== 'z-sk-len') return;
    if (zoneForm.tool === 'edge') zoneForm.offsetText = ev.target.value;
    if (readTyped(zoneForm, ev.target.value)) lengthRight();
    if (zoneForm.aim) drawSketchAim(zoneForm.aim);
  });
  $('#z-form').addEventListener('keydown', (ev) => {
    if (ev.target.id !== 'z-sk-len' || zoneForm?.kind !== 'sketch') return;
    if (ev.key === 'Enter') {
      ev.preventDefault();
      if (zoneForm.tool === 'edge') { ev.target.blur(); if (zoneForm.aim?.on) pickEdge(zoneForm.aim); }
      else if (zoneForm.tool === 'modify') { const text = ev.target.value; ev.target.value = ''; ev.target.blur(); setSelGap(text); }
      else if (!placeTyped(zoneForm.aim)) lengthWrong('Click the first point on the face, then type the length.');
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.target.value = '';
      if (zoneForm.tool === 'edge') zoneForm.offsetText = '';
      lengthRight();   // nothing wrong is left in it
      ev.target.blur();
      drawSketchAim(zoneForm.aim);
    }
  });
  $('#z-form').addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-tool]');
    if (t && zoneForm?.kind === 'sketch' && zoneForm.face) {
      // a line being drawn ends as it is, as Finish takes it; a rectangle's one corner goes
      if (zoneForm.at.length >= 2) zoneForm.lines.push({ points: zoneForm.at, closed: false });
      zoneForm.tool = t.dataset.tool;
      zoneForm.picking = false;
      zoneForm.at = [];
      zoneForm.aim = null;
      zoneForm.sel = null;
      viewport.classList.remove('on-handle');
      sketchChanged();
      drawSketchAim(null);
    }
    if (ev.target.closest('[data-za="finish"]')) finishSketch();
    const sl = ev.target.closest('[data-za="join-slivers"], [data-za="slivers-apart"]');
    if (sl && zoneForm?.kind === 'sketch' && zoneForm.face) { zoneForm.joined = sl.dataset.za === 'join-slivers'; sketchChanged(); }
    if (ev.target.closest('[data-za="finish-box"]')) finishBoxEdit();
    const c = ev.target.closest('[data-cut]');
    if (c && zoneForm) { chooseCut(c.dataset.cut); return; }
    if (ev.target.closest('[data-za="pick-cut"]') && clicksDraw(zoneForm)) { zoneForm.cuts = 'sel'; zoneForm.picking = !zoneForm.picking; pickingChanged(); return; }
    if (ev.target.closest('[data-za="cancel"]')) {
      const left = sketchLeftStep(zoneForm, 'Cancel');
      clickModes.end(zonePickMode);
      clickModes.end(sketchMode);
      clickModes.end(boxEditMode);
      zoneForm = null;
      renderZoneForm();
      if (left) undoHistory.push(left);
    }
  });
  $('#z-form').addEventListener('input', (ev) => {   // Edit box's turn, in degrees
    if (ev.target.id === 'z-box-turn') turnTyped(ev.target, boxEdit, $('#z-box-note'));
  });
  $('#z-form').addEventListener('keydown', (ev) => { if (ev.target.id === 'z-box-turn') turnKeys(ev); });
  $('#z-form').addEventListener('change', (ev) => { if (ev.target.id === 'z-box-turn') { turnTaken(ev.target, boxEdit, $('#z-box-note')); boxRecord(); } });
  const list = $('#z-list');
  list.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-za]');
    const id = b?.closest('li[data-id]')?.dataset.id;
    if (!id) return;
    const act = b.dataset.za;
    if (act === 'values') showZonePanel(id);
    else if (act === 'edit') editSketchOf(zones.get(id).sketch);
    else if (act === 'edit-box') editBoxOf(id);
    else if (act === 'up') zoneDone(zones.move(id, -1).step);
    else if (act === 'down') zoneDone(zones.move(id, 1).step);
    else if (act === 'remove') { if (zoneShown === id) zoneShown = null; zoneDone(zones.remove(id).step); }
    else if (act === 'all') divideOnly(id, null);
    else if (act === 'only') divideOnly(id, selectedKeys());
    else if (act === 'add' || act === 'drop') {
      const z = zones.get(id), picked = new Set(selectedKeys());
      const keys = act === 'add' ? [...new Set([...z.only, ...picked])] : z.only.filter((k) => !picked.has(k));
      if (keys.length === z.only.length) zoneNote(act === 'add' ? `The selected are in ${z.name} already.` : `None of the selected is in ${z.name}.`);
      else divideOnly(id, keys);
    }
    else if (act === 'show') {
      zoneShown = zoneShown === id ? null : id;
      renderZones();
      if (zoneShown) {
        const what = inZone(id);
        if (selection.set(what)) selectionChanged();
        zoneNote(what.length ? `${plural(what.length, 'part or element', 'parts and elements')} in ${zones.get(id).name}, selected.` : `Nothing shown is in ${zones.get(id).name}.`);
      }
    }
  });
  list.addEventListener('change', (ev) => {
    const input = ev.target.closest('.z-name');
    const id = input?.closest('li[data-id]')?.dataset.id;
    if (!id) return;
    const r = zones.rename(id, input.value);
    if (r.error) { input.value = zones.get(id)?.name ?? ''; zoneNote(`${r.error}.`, null, true); return; }
    zoneDone(r.step);
  });
  list.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target.matches('.z-name')) ev.target.blur();
  });
  renderZones();
}

// ---------- files: add, show / hide, move, remove ----------
// Files come in as our exports (.glb, or the .html with the model inside) and, with the IFC
// engine, as .ifc. Each is placed by survey coordinates when it and the scene have them
// (frames.js); one that is off can be moved and rotated by typed numbers, or by picking one
// point (moves) or two points (moves and rotates) on it and the same ones on another file.
const filesNote = $('#fl-note');
let moveOpen = null;     // the file whose move row is open
// picking points to place a file: { rec, pairs: 1 | 2, picks: [anchor...], first: the anchor
// the preview line starts at }; picks are the file's points, then the other file's
let moving = null;

const fileOf = (key) => models.find((r) => r.key === key);
const fmtMove = (v) => `${v.map((x) => (x >= 0 ? '+' : '−') + U.lenN(Math.abs(x))).join(' / ')} ${U.unitOf('length')}`;
const fmtDeg = (d) => `${d >= 0 ? '+' : '−'}${U.angle(Math.abs(d))}`;
const isMoved = (r) => r.move.some((v) => v !== 0) || !!r.rotate;
const placedText = (r) => [r.move.some((v) => v !== 0) ? `moved ${fmtMove(r.move)}` : '', r.rotate ? `rotated ${fmtDeg(r.rotate)}` : '']
  .filter(Boolean).join(', ');

function renderFiles() {
  const many = models.length > 1;
  const badge = $('#tb-files-n');
  badge.hidden = !many;
  badge.textContent = String(models.length);
  $('#fl-list').innerHTML = models.map((r) => {
    const own = r.info === frames.info;
    const mismatch = r.placedBy === 'own' && (hasSurvey(frames.info) || hasSurvey(r.info));
    const how = own && !isMoved(r) ? (hasSurvey(r.info) ? 'sets the scene: survey coordinates' : 'sets the scene: its own coordinates')
      : r.placedBy === 'survey' ? 'placed by survey coordinates'
        : mismatch ? 'no survey coordinates on both: check it lines up' : 'placed by its own coordinates';
    const moved = isMoved(r) ? ` · ${placedText(r)}` : '';
    const axes = r.placedBy === 'survey' ? ['East', 'North', 'Height'] : ['X', 'Y', 'Z'];
    const row = moveOpen === r.key ? `<div class="fl-move">${axes.map((a, k) =>
      `<label>${a} (${U.unitOf('length')})<input class="field" inputmode="decimal" autocomplete="off" data-axis="${k}" value="${U.exact(U.inUnit('length', r.move[k]), 12)}"></label>`).join('')}
      <label title="Anticlockwise seen from above, about the file's centre">Rotate (°)<input class="field" inputmode="decimal" autocomplete="off" data-rotate value="${U.exact(r.rotate)}"></label>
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
      `<button type="button" class="icon" data-a="replace" title="Replace with a newer version (.ifc, .dwg, .dxf, .glb or .html): views, hidden elements and measurements carry over" aria-label="Replace ${esc(r.name)}">${ICONS.replace}</button>` +
      (many ? `<button type="button" class="icon" data-a="remove" title="Take this file out of the scene" aria-label="Remove ${esc(r.name)}">×</button>` : '') +
      `</div>${isDwg(r.info) ? drawingRow(r) : lostRow(r)}${row}</li>`;
  }).join('') +
    // taken out: can be put back until the page closes
    removedFiles.map((f) => `<li data-out="${esc(f.key)}" class="out"><div class="fl-row">` +
      `<div class="fl-text"><span class="fl-name" title="${esc(f.name)}">${esc(f.name)}</span>` +
      `<span class="fl-sum">taken out · ${f.count} elements</span></div>` +
      `<button type="button" class="ghost" data-a="putback" title="Bring it back as it was">Put back</button></div></li>`).join('');
}

// ---------- drawings (.dwg, .dxf): their details in Files ----------
/** A drawing's File (.dwg, .dxf): by its root extras. */
function isDwg(info) { return /^dwg$/i.test(info?.source ?? ''); }
/**
 * What Files says of an IFC's elements that are left out, as no shape could be made of what the file has of them, of those that miss one of their bodies for
 * that, and of those with an opening or a cut of which none could be made: how many, and which (200 by name, the rest by class). Open to begin with; '' without any.
 */
function lostRow(r) {
  return lostList(r, 'withoutShape', (n) => `${plural(n, 'element')} left out: no shape could be made`)
    + lostList(r, 'bodiesMissing', (n) => `${plural(n, 'element')} ${n === 1 ? 'misses a part of its' : 'miss a part of their'} shape: it could not be made`,
      'What is missing is not in the Volume and the Surface worked out from the shape: they are too small.')
    + lostList(r, 'cutsMissing', (n) => `${plural(n, 'element')} ${n === 1 ? 'has' : 'have'} an opening or a cut that could not be made`,
      'Nothing was taken off for it: the Volume worked out from the shape is too large, and the Surface is not right.');
}
function lostList(r, which, title, more = '') {
  const lost = Array.isArray(r.info[which]) ? r.info[which] : [], key = `${r.key} ${which}`;
  if (!lost.length) return '';
  const SHOWN = 200, byClass = new Map();
  for (const e of lost) byClass.set(e.category, [...(byClass.get(e.category) ?? []), e]);
  let left = SHOWN;
  const rows = [...byClass].map(([category, list]) => {
    const some = list.slice(0, left);
    left -= some.length;
    return `<span><strong>${esc(category)} ${list.length}</strong>${some.length ? ': ' : ''}${some.map((e) => `<span title="GlobalId ${esc(e.uniqueId ?? '?')}">${esc(e.name ?? e.uniqueId ?? '?')}${e.why === 'lines' ? ' (only lines in the file)' : ''}</span>`).join(' · ')}` +
      `${some.length && some.length < list.length ? ` · and ${list.length - some.length} more` : ''}</span>`;   // (a class with none of them named has its number)
  });
  return `<details class="fl-dwg fl-lost" data-key="${esc(key)}"${(drawingOpen.get(key) ?? true) ? ' open' : ''}><summary class="warn">${title(lost.length)}</summary>` +
    `${more ? `<div class="fl-lost-more">${more}</div>` : ''}<div class="fl-lost-list">${rows.join('')}</div></details>`;
}

const drawingOpen = new Map();   // a drawing's details, or an IFC's lists of what is left out, in Files opened or closed by hand: file key (and which list) -> open
const UNITLESS_NAMES = { m: 'metres', cm: 'centimetres', mm: 'millimetres', km: 'kilometres', ft: 'feet', in: 'inches' };
const sumOf = (o) => Object.values(o ?? {}).reduce((a, n) => a + n, 0);

/**
 * A drawing's coordinates taken as survey coordinates (East, North, height: placed by them with
 * other files that have them) or as its own. The converter decides first (survey: a geolocation,
 * or far from the origin); Files can change it. Changes the File's root extras.
 */
function placeDrawing(info, how) {
  if (how === 'own' && info.sharedCoordinates) {
    info.pbSurvey = info.sharedCoordinates;
    delete info.sharedCoordinates;
  } else if (how === 'survey' && !info.sharedCoordinates) {
    info.sharedCoordinates = info.pbSurvey ?? {
      location: 'Drawing coordinates', from: 'Files: the drawing\u2019s coordinates are survey coordinates',
      origin: [0, 0, 0], basisX: [1, 0, 0], basisY: [0, 1, 0], basisZ: [0, 0, 1],
    };
  }
}

/** What Files says of a drawing's Elements far away from the others: '' without any. How far: to their farthest corner. */
function strayText(r) {
  const mine = elements.slice(r.first, r.first + r.count), far = mine.filter((e) => e.stray);
  if (!far.length) return '';
  const c = boxAround(mine, (e) => e.box0).getCenter(new THREE.Vector3());
  const m = far.reduce((most, { box0: { min, max } }) => Math.max(most, Math.hypot(...['x', 'y', 'z'].map((k) => Math.max(c[k] - min[k], max[k] - c[k])))), 0);
  const off = m < 1000 ? U.len(Math.round(m), { rough: true }) : `${Math.round(m / 1000)} km`;
  return far.length === 1 ? `1 element lies far from the others, ${off} away: the view leaves it out`
    : `${far.length} elements lie far from the others, up to ${off} away: the view leaves them out`;
}

/** A drawing's details under its row in Files: units, coordinates, what was left out, what lies far off, notes. */
function drawingRow(r) {
  const i = r.info;
  const left = Object.entries(i.skipped ?? {}).sort((a, b) => b[1] - a[1]);
  const notes = i.notes ?? [], stray = strayText(r);
  const summary = [`${String(i.format ?? 'dwg').toUpperCase()} drawing`, i.unitless ? 'no units' : `in ${i.drawingUnits ?? '?'}`,
    left.length ? `${sumOf(i.skipped)} left out` : '', notes.length ? `${notes.length} note${notes.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
  const units = i.unitless
    ? `<label>No units in the drawing: read in <select class="field" data-a="unitless"${r.file ? '' : ' disabled title="Add the drawing again to read it in other units"'}>` +
      Object.entries(UNITLESS_NAMES).map(([k, n]) => `<option value="${k}"${k === i.unitless ? ' selected' : ''}>${n}</option>`).join('') + '</select></label>'
    : `<span>Units: ${esc(i.drawingUnits ?? '?')}</span>`;
  const survey = `<label title="Survey coordinates place it with other files that have them (a Revit model's shared coordinates, an IFC's map)">` +
    `<input type="checkbox" data-a="survey"${hasSurvey(i) ? ' checked' : ''}> Its coordinates are survey coordinates (East, North)</label>`;
  // open to begin with when there are notes; as the reader left them after that
  return `<details class="fl-dwg"${(drawingOpen.get(r.key) ?? notes.length > 0) ? ' open' : ''}><summary>${esc(summary)}</summary>${units}${survey}` +
    (left.length ? `<span>Left out: ${left.map(([k, n]) => `${esc(k)} ${n}`).join(' · ')}</span>` : '') +
    (stray ? `<span>${esc(stray)}</span>` : '') +
    notes.map((t) => `<span class="warn">${esc(t)}</span>`).join('') + '</details>';
}

/** Reads a drawing without units again, its numbers in `unitless` ('m', 'mm'…): a newer version of it. */
async function rereadDrawing(rec, unitless) {
  const file = rec.file;
  if (!file || !UNITLESS_NAMES[unitless]) return;
  endPickMove();
  filesNote.textContent = `Reading ${file.name} in ${UNITLESS_NAMES[unitless]}…`;
  let glb;
  try {
    ({ glb } = await dwgToGlb(file, rec.name, (t) => { filesNote.textContent = `${file.name}: ${t}`; }, { unitless }));
  } catch (err) {
    console.warn(err);
    filesNote.textContent = `Could not read ${file.name}: ${err?.message ?? err}.`;
    renderFiles();
    return;
  }
  if (!models.includes(rec)) return;
  await swapVersion(rec, glb, rec.name, { file, read: `read in ${UNITLESS_NAMES[unitless]}` });
}

/** A drawing's coordinates switched between survey and its own: it (or, setting the scene, every file) is placed again. */
function setDrawingSurvey(rec, on) {
  const how = on ? 'survey' : 'own';
  const scene = rec.info === frames.info;
  placeDrawing(rec.info, how);
  rec.placement = how;
  for (const r of scene ? [...models] : [rec]) setMove(r, r.move, r.rotate, r.pivot, true);
  fit(model);
}

/** The middle of a file's box now, Scene coordinates; a drawing's strays left out (it turns about it). */
function fileMiddle(rec) {
  const box = boxAround(elementsOf(rec), (e) => e.box0);
  return box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3());
}
/** The file's plan centre now, in its move's coordinates: [x, y]. */
const fileCentre = (rec) => frames.moveCoords(fileMiddle(rec), rec).slice(0, 2);

/**
 * Moves a file to `move` (metres, from where its coordinates put it) and rotates it to `deg`
 * (about the vertical through its pivot, set to its centre when it starts rotating); its
 * elements and measurements go with it.
 */
function setMove(rec, move, deg = rec.rotate, pivot = rec.pivot, again = false) {
  const before = rec.root.matrix.clone();
  const turn = normDeg(deg);
  // the file turns about its centre: the pivot is where the centre would be without the move
  if (turn && !pivot) pivot = fileCentre(rec).map((v, k) => v - rec.move[k]);
  const turned = again || turn !== rec.rotate;   // again: placed another way (a drawing's survey switch)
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
  // the points measured on it go with it, in the saved views too; lasers are taken again (a view's when it is shown)
  const move1 = { key: rec.key, change: turned ? change : new THREE.Matrix4().makeTranslation(delta) };
  for (const s of views.list) if (moveMeasures(s.state.measures, move1)) views.dirty = true;
  if (measure?.items.length) {
    const kept = measure.items.map(measureOut);
    moveMeasures(kept, move1);
    measure.clear();
    for (const m of kept) measureIn(m, measure, byKey);
    retakeLasers(measure.items.filter((m) => m.stale));
    renderMeasures();
  }
  if (explode.f > 0) updateExplode(false);
  views.dirty = true;
  sceneChanged();
  renderFiles();
  renderViews();
  invalidate(2);
}

/** The Pick points Click mode: points on a file, then the same ones on another, to place it. */
const pickMode = {
  name: 'pick',
  start(rec, pairs) {
    moving = { rec, pairs, picks: [], first: null };
    viewport.classList.add('picking');
    filesNote.textContent = pairs === 1 ? `Click a point on “${rec.name}”, then the same point on another file. Esc cancels.`
      : `Click two points on “${rec.name}”, far apart, then the same two on another file, in the same order. Esc cancels.`;
  },
  end() {
    moving = null;
    viewport.classList.remove('picking');
    measure?.preview(null);
    filesNote.textContent = '';
    invalidate();
  },
  click: (ev) => pickMoveClick(ev),
  hover(ev, onHandle) {
    const s = onHandle ? null : surfaceAt(ev);
    measure?.preview(s?.anchor ?? null, s?.snapped, moving.first);
    invalidate();
  },
  escape: () => endPickMove(),
};

/** Starts picking points to place `rec` (again, when it was on: picking starts over). */
function startPickMove(rec, pairs = 1) {
  clickModes.end(pickMode);
  clickModes.start(pickMode, rec, pairs);
}

/** Ends picking points, if it was on; text: what the files card says then. */
function endPickMove(text = '') {
  if (clickModes.end(pickMode)) filesNote.textContent = text;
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
  const p = picks.map((a) => frames.moveCoords(a.local, rec));  if (pairs === 1) {
    const delta = p[1].map((v, k) => v - p[0][k]);
    setMove(rec, rec.move.map((v, k) => v + delta[k]));
    endPickMove(`Moved “${rec.name}” by ${fmtMove(delta)}.`);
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
  endPickMove(`Moved and rotated “${rec.name}” by ${fmtDeg(turnBy)}. The second points are ${U.len(next.miss)} apart` +
    (next.miss > 0.01 ? ': check the points (two different lengths?).' : '.'));
}

/** After files came, went or changed: everything that follows the elements in the scene. fresh: elements new to it. */
function filesChanged(fresh = []) {
  model.updateMatrixWorld(true);
  sceneChanged();
  if (!zones.list.length) lookLater = null;   // no Parts will come
  refreshFilterData();
  resolveOwnClashes();
  rebuildTree();
  applyFilter();
  if (colour.field.trim()) applyColour();
  if (explode.f > 0) updateExplode(false);
  views.dirty = true;
  renderFiles();
  renderViews();
  // the spatial index and lighter versions for the new meshes, while the browser is idle
  if (fresh.length) buildBoundsTrees(() => measureSurfaces(fresh), fresh);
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
 * Takes a file's elements, meshes, axes and measurements out of the scene, and the file out of
 * the list: where it was in the list. What was hidden by hand on the others stays; no steps back
 * (look.js). What was set up on it goes with viewState.take, taken before.
 */
function takeOut(rec) {
  const gone = elements.splice(rec.first, rec.count);
  for (const e of gone) { byObject.delete(e.obj); byKey.delete(e.key); }
  batches.remove(gone.flatMap((e) => e.meshes));
  lineBatches?.remove(gone.flatMap((e) => e.lines ?? []));
  model.remove(rec.root);
  axes.remove(rec);
  const at = models.indexOf(rec);
  models.splice(at, 1);
  renumber();
  if (moveOpen === rec.key) moveOpen = null;
  look.remove(gone);
  if (measure) {
    for (const item of measure.items.filter((i) => i.anchors.some((a) => a.e?.model === rec))) measure.remove(item);
    measuresShown();
  }
  return at;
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
 * keep its elements; the scene keeps its frame. Ctrl+Z puts it back.
 */
function removeModel(rec) {
  if (models.length < 2) return;
  endPickMove();
  select(null);
  clearRow();
  const share = viewState.take(rec.key);
  const at = takeOut(rec);
  removedFiles.push({
    key: rec.key, name: rec.name, packed: rec.packed, count: rec.count, at, scene: rec.info === frames.info,
    move: rec.move, rotate: rec.rotate, pivot: rec.pivot, placement: rec.placement, file: rec.file, hidden: !!rec.hidden, previous: rec.previous, share,
  });
  fileChanged('out', rec.key);
  filesChanged();
  noteWithUndo([`Took “${rec.name}” out of the scene.`, areaCard.news()].filter(Boolean).join(' '), () => whileBack(putBack(rec.key)));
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
    const gz = await f.packed;
    rec = await loadModel(await gunzip(gz), { key: f.key, name: f.name, move: f.move, rotate: f.rotate, pivot: f.pivot, placement: f.placement, file: f.file, scene: f.scene }, null, gz);
  } catch (err) {
    console.warn(err);
    removedFiles.splice(i, 0, f);
    filesNote.textContent = `Could not put back “${f.name}”: ${err?.message ?? err}`;
    return;
  }
  fileBack('out', key);
  rec.hidden = f.hidden;
  rec.previous = f.previous;
  moveTo(rec, f.at);
  viewState.give(f.share);
  filesChanged(elementsOf(rec));
  filesNote.textContent = [`Put “${f.name}” back.`, areaCard.news()].filter(Boolean).join(' ');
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
    // a drawing without units: in those the reader chose for this one
    found = await readFile(file, (t) => { filesNote.textContent = t; }, { unitless: rec.info.unitless });
  } catch (err) {
    console.warn(err);
    filesNote.textContent = `Could not open ${file.name}: ${err?.message ?? err}.`;
    return;
  }
  if (!models.includes(rec)) return;   // taken out or replaced while it was read
  if (!found.length) { filesNote.textContent = ''; return; }
  const pick = found.length === 1 ? found[0] : found.find(([, m]) => m.name === rec.name);
  if (!pick) {
    filesNote.textContent = `${file.name} holds ${found.length} files and none is called “${rec.name}”: nothing replaced. ` +
      'Add file brings them all in.';
    return;
  }
  await swapVersion(rec, pick[0], pick[1].name, { packed: pick[2], file: pick[1].file ?? null });
}

/**
 * Puts another version of a file in its place. The entry stays: its key, place in the list,
 * move, rotation and eye. What was set up on its elements (hidden, legend rows, isolated,
 * the selection) goes to the same elements in the new version, by Element key; measurements
 * stay where they were; filter, colours, cuts, explode and quantities stay as they are. It
 * takes the new version's name. Unless `back`, the version it replaced is kept until the page
 * closes, with the one before it and so on (previous), for Undo and "Back to the previous version", one at a time (what was
 * hidden or isolated on what the new one has not: the Look keeps it). Fewer than half of
 * the elements found in the new one: the reader is asked first. read: it is the same file read
 * otherwise, how, for the note ("read in feet").
 */
async function swapVersion(rec, bytes, name, { back = false, packed = null, file, read = '' } = {}) {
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
  const sel = selection.all.map((e) => e.key), partsWere = [...parts.byKey.values()].filter((p) => p.model === rec).map((p) => ({ key: p.key, of: p.of.key }));
  select(null);
  clearRow();
  const share = viewState.take(rec.key);
  const old = { packed: rec.packed, name: rec.name, scene: rec.info === frames.info, previous: rec.previous };
  const moveWasOpen = moveOpen === rec.key;
  const at = takeOut(rec);
  // back to the version that set the scene's frame: it sets it again (the same numbers)
  const next = await loadModel(bytes, {
    key: rec.key, name, move: rec.move, rotate: rec.rotate, pivot: rec.pivot, scene: back && rec.previous?.scene,
    // a drawing: how it is placed, and its file (none given: the one it had, unless going back)
    placement: rec.placement, file: file === undefined ? (back ? null : rec.file) : file,
  }, root, packed);
  next.hidden = rec.hidden;
  next.previous = back ? rec.previous.previous : old;
  (back ? fileBack : fileChanged)('version', next.key);
  moveTo(next, at);
  if (moveWasOpen) moveOpen = next.key;
  viewState.give(share);
  if (!back) startHidden(next, (e) => !was.has(e.key));   // (the others, and a version's that is back, are as they were)
  // the File facet names files: a value unticked stays unticked
  renameValueEverywhere('file', old.name, next.name);
  if (next.name !== old.name) renamePickedValues('File', new Map([[old.name, next.name]]));
  filesChanged(elementsOf(next));
  const again = sel.map((k) => byKey.get(k)).filter((e) => e && look.of(e) === 'shown');
  if (selection.set(again)) selectionChanged();
  // own values on elements and parts no longer there stay until the page closes (Back to the previous version), unsaved
  const nowKeys = new Set(now), lost = ownParams.count(null, [...was].filter((k) => !nowKeys.has(k)));
  const news = [takeOwnRenamed(), areaCard.news()].filter(Boolean).join(' ');
  /** The note, with these of its Parts no longer there; returns it as it stands. */
  const say = (partsGone) => {
    const lostParts = ownParams.count(null, partsGone.map((p) => p.key));
    const without = [lost ? (read ? plural(lost, 'element') : `${lost} of them`) : '', lostParts ? plural(lostParts, 'part') : ''].filter(Boolean).join(' and ');
    const counts = `${kept} kept, ${now.length - kept} new, ${was.size - kept} no longer there` +
      (without ? ` (${without} with own parameter values, which Save file leaves out)` : '');
    const end = `.${news ? ` ${news}` : ''}`;
    if (back) filesNote.textContent = `Back to “${name}”: ${counts}${end}`;
    else {
      noteWithUndo((read ? `“${name}” ${read}${without ? `: ${without} with own parameter values no longer there, which Save file leaves out` : ''}`
        : `Replaced “${old.name}” with “${name}”: ${counts}`) + end, () => whileBack(backToPrevious(next)));
    }
    return filesNote.textContent;
  };
  const gone = partsWere.filter((p) => !nowKeys.has(p.of)), said = say(gone);
  // an element that is still there may have lost some too: known once the Zones have cut it, and said unless the note says something else by then
  recutting.then(() => {
    const all = partsWere.filter((p) => !parts.byKey.has(p.key));
    if (all.length > gone.length && models.includes(next) && filesNote.textContent === said) say(all);
  });
}

/** Puts back the version a file replaced, the last one (what was done since goes with it, by key). */
async function backToPrevious(rec) {
  if (!models.includes(rec) || !rec.previous) return;
  endPickMove();
  const { packed, name } = rec.previous;
  await swapVersion(rec, await gunzip(await packed), name, { back: true, packed });
}

/** Models of an export or saved page (.html): its model elements, gzip + base64 or plain base64. */
async function pageModels(text, base) {
  const { meta, models: found, holds } = modelsInPage(text);
  const listed = Array.isArray(meta?.models) ? meta.models : [];
  const out = [];
  for (const [n, m] of found.entries()) {
    const info = listed[n] ?? {};
    const { glb, gz } = await unpackModel(m.base64, m.gz);
    out.push([glb, { name: info.name ?? (n ? `${base} (${n + 1})` : base), move: info.move, rotate: info.rotate, pivot: info.pivot, placement: info.placement, frame: meta?.scene ?? null, holds }, gz]);
  }
  if (!out.length) throw new Error('no model in this page');
  return out;
}

/**
 * Reads one file: the models in it as [.glb, meta, the .glb gzipped or null], not yet in the
 * scene. None: the reader said no (a big IFC on a phone).
 */
async function readFile(file, say, { unitless = 'm' } = {}) {
  const ext = (file.name.match(/\.([^.]+)$/)?.[1] ?? '').toLowerCase();
  const base = file.name.replace(/\.[^.]+$/, '');
  if (ext === 'glb') return [[await file.arrayBuffer(), { name: base }]];
  if (ext === 'html' || ext === 'htm') return pageModels(await file.text(), base);
  if (ext === 'ifc') {
    if (!hasIfcEngine()) throw new Error('this page has no IFC engine (an export made before it): open the IFC in PB Viewer');
    // a phone's browser gives a page far less memory than a PC's
    if (onPhone() && file.size > PHONE_IFC_BYTES &&
      !window.confirm(`${file.name} is ${Math.round(file.size / 1048576)} MB. A phone may run out of memory on an IFC this big. ` +
        'Better: open it on a PC and Save file there; that file opens here quickly. Try anyway?')) return [];
    const { glb } = await ifcToGlb(file, base, (t) => say(`${file.name}: ${t}`));
    say(`${file.name}: preparing the model…`);
    return [[glb, { name: base }]];
  }
  if (isDrawing(file.name)) {
    if (!hasDwgEngine()) throw new Error('this page has no drawing engine (an export made before it): open the drawing in PB Viewer');
    const { glb } = await dwgToGlb(file, base, (t) => say(`${file.name}: ${t}`), { unitless });
    say(`${file.name}: preparing the model…`);
    return [[glb, { name: base, file }]];
  }
  throw new Error('not a file the viewer opens (.ifc, .dwg, .dxf, .glb or .html)');
}

/** What a saved page opened inside this one holds that did not come along (openFile's recs.holds), for the reader; '' for none. */
const leftBehind = (file, { holds }) => (holds?.length
  ? `${file.name} also has ${holds.length > 1 ? `${holds.slice(0, -1).join(', ')} and ${holds.at(-1)}` : holds[0]}: only its files came in here. To work with the rest, open that file by itself (double-click it).` : '');

/** Opens one file: the files it adds to the scene; holds: what else a saved page has, which stays there. */
async function openFile(file, say = (t) => { filesNote.textContent = t; }) {
  const recs = [];
  let frame = null;   // a saved page's own
  for (const [buf, meta, gz] of await readFile(file, say)) { recs.push(startHidden(await loadModel(buf, meta, null, gz))); frame = meta.frame ?? null; recs.holds = meta.holds; }
  // a page's files stay as they were to each other: placed one by one, those moved by hand would not
  if (frame && !sameFrame(frame, frames.info)) {
    const middle = (r) => fileMiddle(r).applyMatrix4(r.root.matrix.clone().invert());
    for (const [r, at] of keptTogether(frames.info, frame, recs, middle)) setMove(r, at.move, at.rotate, at.pivot, true);
  }
  return recs;
}

/** A drawing's Elements on layers switched off or frozen start Hidden, as by Hide (Show all shows them): all, or those which() is true for. The file. */
function startHidden(rec, which = () => true) {
  const list = elementsOf(rec).filter((e) => e.d.hidden && which(e));
  if (list.length) look.startHidden(list);
  return rec;
}
const PHONE_IFC_BYTES = 100 * 1048576;

/** Adds files to the scene, one after another; then everything follows the new elements. */
async function addFiles(files) {
  const list = [...files];
  if (!list.length) return;
  endPickMove();
  const added = [], problems = [], notes = [];
  for (const f of list) {
    filesNote.textContent = `Opening ${f.name}…`;
    try {
      const recs = await openFile(f);
      added.push(...recs);
      notes.push(leftBehind(f, recs));
    } catch (err) {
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
  filesNote.textContent = [ok, ...problems.map((p) => `Could not open ${p}.`), ...notes, takeOwnRenamed(), areaCard.news()].filter(Boolean).join(' ');
}

/** Frames the given elements where they are drawn now. */
function zoomToElements(list) {
  const box = boxAround(list, drawnBox);
  if (!box.isEmpty()) fit(box);
}

// ---------- model tree: the Files card's second tab ----------
// Each file, then its IFC spatial structure, or its levels and categories, down to the elements
// (tree.js). A tick hides by hand like Hide (Undo and Show all work on it); a file's tick is its
// eye in Files, and a step of Undo. A branch can be isolated or zoomed to; picking an element in
// the model opens its branch here.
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
    else if (look.of(e) === 'shown' || e.parts?.some((p) => look.of(p) === 'shown')) seen++;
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
  return `<li data-k="${esc(n.key)}" class="${cls}" style="--lv:${level}"${n.e && selection.has(n.e) ? ' aria-current="true"' : ''}>` +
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
  // the selected elements' branches always show, even past the limit
  const keep = new Set();
  for (const e of selection.all) {
    const n = treeIdx.ofElement.get(e);
    if (n) for (const k of [...pathTo(treeIdx, n), n.key]) keep.add(k);
  }
  const rows = [];
  const walk = (nodes, level) => {
    const list = nodes.length > TREE_LIMIT ? [...nodes.slice(0, TREE_LIMIT), ...nodes.slice(TREE_LIMIT).filter((n) => keep.has(n.key))] : nodes;
    for (const n of list) {
      rows.push(treeRow(n, level));
      if (n.kids.length && treeOpen.has(n.key)) walk(n.kids, level + 1);
    }
    if (nodes.length > TREE_LIMIT) {
      rows.push(`<li class="t-more" style="--lv:${level}">…and ${nodes.length - TREE_LIMIT} more here. The filter finds them.</li>`);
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

/** The branch of the element picked last opens and its row comes into view. */
function markTreeSelection() {
  if (!treeShown()) return;
  const n = selection.current && treeIdx.ofElement.get(selection.current);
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
      else if (look.of(n.e) === 'shown') select(n.e.obj, null, null, clickHow(ev));
      else filesNote.textContent = `${n.label} is hidden. Tick it to show it.`;
    } else if (a === 'isolate') {
      isolateElements(n.els, [...new Set(n.els.map((e) => e.model))].filter((r) => r.hidden));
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
      if (a) look.switchFile(a, !cb.checked);
      views.dirty = true;
      applyVisibility();
    } else if (n.kind === 'file' && (n.rec.hidden || !cb.checked)) switchFile(n.rec, !cb.checked);
    else if (cb.checked) revealElements(n.els);   // a file that is on too: all of it was isolated away, or hidden by hand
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
    if (b?.dataset.a === 'putback') { whileBack(putBack(b.closest('li[data-out]')?.dataset.out)); return; }
    const rec = b && fileOf(b.closest('li[data-key]')?.dataset.key);
    if (!rec) return;
    const a = b.dataset.a;
    if (a === 'eye') switchFile(rec, !rec.hidden);
    else if (a === 'zoom') {
      zoomToElements(elements.slice(rec.first, rec.first + rec.count));
    } else if (a === 'move') {
      moveOpen = moveOpen === rec.key ? null : rec.key;
      renderFiles();
    } else if (a === 'apply') {
      const row = b.closest('.fl-move');
      // one not touched is exactly as it is, an empty one is 0; one that can't be read moves nothing
      const read = (x, now, how) => { const v = x.value === x.defaultValue ? now : x.value.trim() ? how(x.value) : 0; markUnread(x, v == null); return v; };
      const ats = [...row.querySelectorAll('input[data-axis]')], by = row.querySelector('input[data-rotate]');
      const v = ats.map((x, k) => read(x, rec.move[k], U.readLength)), turn = read(by, rec.rotate, U.readAngle);
      if (v.includes(null)) { filesNote.textContent = U.refused('length', ats[v.indexOf(null)].value, `Type how far to move it in ${U.lengthWord()}, as ${U.lenInput(2.5)}.`); return; }
      if (turn == null) { filesNote.textContent = U.refused('angle', by.value, 'Type the rotation in degrees, as 12.5.'); return; }
      setMove(rec, v, turn);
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
      whileBack(backToPrevious(rec));
    }
  });
  // a drawing's details: kept open or closed as the list is drawn again (toggle does not bubble)
  $('#fl-list').addEventListener('toggle', (ev) => {
    const key = ev.target.matches?.('details.fl-dwg') && ev.target.closest('[data-key]')?.dataset.key;
    if (key) drawingOpen.set(key, ev.target.open);
  }, true);
  // its units, and whether its coordinates are survey coordinates
  $('#fl-list').addEventListener('change', (ev) => {
    const t = ev.target;
    const rec = fileOf(t.closest('li[data-key]')?.dataset.key);
    if (!rec) return;
    if (t.dataset.a === 'unitless') rereadDrawing(rec, t.value);
    else if (t.dataset.a === 'survey') setDrawingSurvey(rec, t.checked);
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

// ---------- Areas in the scene (areascene.js; their card: areapanel.js; CONTEXT.md: Area, Area type) ----------
const whenPlaced = [];   // to run once the Areas are in the scene as the list has them (updateAreas placed)
/** The Areas made again from the list, in the batches and the indexes; what is drawn and counted follows after. valuesStay: as selectionChanged's. */
function placeAreas({ valuesStay = false } = {}) {
  for (const a of areaItems.all) { byObject.delete(a.obj); byKey.delete(a.key); }
  const drawn = areaItems.all.flatMap((a) => a.meshes), edges = areaItems.all.flatMap((a) => a.outline ?? []);
  const here = new Set(models.map((r) => r.key));
  const r = areaItems.update(areas, {
    element: (k) => { const e = byKey.get(k); return e && !e.of ? e : undefined; },
    toScene: (m, p, n) => frames.fromOwn(m, p, n),
    toOwn: (m, p, n) => frames.toOwn(m, p, n),
    zoneName: (id) => zones.get(id)?.name ?? '',
    fileHere: (k) => here.has(fileOfKey(k)),
  });
  for (const run of whenPlaced.splice(0)) run();
  const active = filterActive(filter);
  for (const a of areaItems.all) {
    byObject.set(a.obj, a);
    byKey.set(a.key, a);
    if (a.split) takeOwn(a); else { a.d.own = ownParams.row(a.key); a.text = searchText(a.d); }
    a.match = !active || matches(a, filter, resolveName);
  }
  // all of them in one batch again, not one more for each click
  if (r.made.length || r.gone.length) {
    if (drawn.length) batches.remove(drawn);
    const now = areaItems.all.flatMap((a) => a.meshes), nowEdges = areaItems.all.flatMap((a) => a.outline ?? []);
    if (now.length) batches.build(now);
    if (edges.length) lineBatches.remove(edges);
    if (nowEdges.length) (lineBatches ??= new LineBatches(scene)).build(nowEdges);
  }
  if (r.gone.length) {
    const gone = new Set(r.gone);
    look.forget(r.gone);
    for (const a of r.gone) rowElements.delete(a);
    if (selection.keep((x) => !gone.has(x))) selectionChanged({ valuesStay });
  }
  return r;
}

/**
 * After the list changed, or what it lies on: the Areas drawn at once; what reads them (Filter,
 * Colour by, Quantities, the lists) a moment later, so clicking face after face stays quick on a
 * big model. now: at once too; data: false: the caller does it; placed(): run once they are in the
 * scene, before their own values are read. While the Parts are being cut,
 * the end of that does all of it (recut). A Zone's Values stay open.
 */
function updateAreas({ now = false, data = true, placed = null } = {}) {
  if (placed) whenPlaced.push(placed);
  if (cutting || (!areas.list.length && areaItems.isIdle)) { areaCard.render(); return; }
  placeAreas({ valuesStay: true });
  look.setPartsAndAreas([...parts.all, ...areaItems.all]);
  giveLater(false);
  look.refreshThese(areaItems.all);
  areaCard.render();
  if (selection.current?.area && !panelZone) showPanel(selection.current.obj);   // its type, its numbers
  if (now) areaDataNow(); else if (data) areaDataSoon();
  invalidate(2);
}
function areaDataNow() {
  refreshFilterData();
  resolveOwnClashes();   // an own parameter called as one of the Areas' numbers
  countMatches();
  if (colourField()) { colourElements(); renderLegend(); }
  applyVisibility({ valuesStay: true });
}
const areaDataSoon = debounce(areaDataNow, 250);

/** The label by the pointer while a click marks a face, or chooses what is cut; none for no text. */
let pointerTip = null;
function showTip(text, ev = null, colour = null) {
  if (!pointerTip && !text) return;
  if (!pointerTip) {
    pointerTip = document.createElement('div');
    pointerTip.className = 'mlabel live';
    pointerTip.id = 'area-tip';
    $('#marks').appendChild(pointerTip);
  }
  pointerTip.hidden = !text;
  if (!text) return;
  pointerTip.textContent = text;
  if (colour) pointerTip.style.setProperty('--mc', colour); else pointerTip.style.removeProperty('--mc');
  if (ev) pointerTip.style.transform = `translate(${Math.round(marksX(ev) + 16)}px, ${Math.round(marksY(ev) + 18)}px)`;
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
  setupZones();
  areaCard.setup();
  for (const b of document.querySelectorAll('.tool[aria-controls]')) {   // the rail's and the top bar's (Quantities)
    const section = document.getElementById(b.getAttribute('aria-controls'));
    b.addEventListener('click', () => (section.hidden ? togglePanel(b, section, true) : closeCard(b, section)));
  }
  $('#f-close').addEventListener('click', () => togglePanel($('#tb-filter'), $('#filter'), false));
  $('#c-close').addEventListener('click', () => togglePanel($('#tb-colour'), $('#colour'), false));
  $('#m-close').addEventListener('click', () => togglePanel($('#tb-measure'), $('#measure'), false));
  $('#tb-download').addEventListener('click', downloadGlb);
  setupDock();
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
  if (stepFlight(now)) moving = true;
  if (controls.update() && cameraShiftPx() > 0.5) moving = true;
  if (cuts.drag || boxEdit.drag) moving = true;
  hover();
  sketchGridFollow();
  if (moving || moved) { invalidate(); setMoving(true, now); }
  else if (motion.active && now > motion.until) setMoving(false, now);
  if (needsRender <= 0) { motion.last = 0; return; }   // frame times count only for frames in a row
  needsRender--;
  if (motion.active) adaptResolution(now);
  setDepthRange();
  batches?.skipSmall(motion.active, camera, viewport.clientHeight);
  batches?.chooseLods(camera, viewport.clientHeight, window.__rteLodPx ?? (motion.active ? 3 : 1));
  placePick();
  placeSketchDim();
  placeZoneLabels();
  clash.place(viewport.clientWidth, viewport.clientHeight);
  if (measure) {
    if (moved) measure.refresh();
    measure.place(camera, viewport.clientWidth, viewport.clientHeight);
  }
  if (axes.items.length) axes.place(camera, viewport.clientWidth, viewport.clientHeight);
  moved = false;
  cuts.scaleHandles(camera, viewport.clientHeight);
  boxEdit.scaleHandles(camera, viewport.clientHeight);
  // the model with the cuts; then the grid, cut handles and measurements, uncut, on top
  renderer.info.reset();
  drawnCam.pos.copy(camera.position);
  drawnCam.quat.copy(camera.quaternion);
  renderer.clippingPlanes = cuts.planes;
  renderer.render(scene, camera);
  renderer.autoClear = false;
  batches?.drawSeeThrough(renderer, camera);
  batches?.drawGhosts(renderer, camera);
  batches?.drawHighlighted(renderer, camera);
  renderer.clippingPlanes = noPlanes;
  renderer.render(overlay, camera);
  renderer.autoClear = true;
  framesDrawn++;
});

// ---------- a small read-only API, for tests and the browser console ----------
const hookColour = new THREE.Color();
let readyResolve;
const ready = new Promise((r) => { readyResolve = r; });
/** A point of an Area where it is drawn now (its biggest triangle's middle), Scene coordinates. */
function drawnSpot(a) {
  const p = a.meshes[0].geometry.getAttribute('position');
  let best = null, most = -1;
  for (let i = 0; i < p.count; i += 3) {
    const [x, y, z] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, i + k));
    const size = y.clone().sub(x).cross(z.clone().sub(x)).length();
    if (size > most) { most = size; best = x.add(y).add(z).divideScalar(3); }
  }
  return best && best.applyMatrix4(a.obj.matrixWorld).toArray();
}

window.viewer = {
  ready,
  /** The Zones (zones.js save()), and the cutting under way: await viewer.recut() before reading the Parts. */
  zones: () => zones.save(),
  /** Where the point s metres along axis i is on the screen (client px). */
  axisPoint: (i, s) => {
    const it = axes.items[i], k = Math.max(1, it.along.findIndex((x) => x >= s));
    const t = (s - it.along[k - 1]) / (it.along[k] - it.along[k - 1] || 1);
    const v = new THREE.Vector3(...[0, 1, 2].map((j) => it.points[3 * (k - 1) + j] + (it.points[3 * k + j] - it.points[3 * (k - 1) + j]) * t));
    syncSize();
    v.applyMatrix4(it.group.matrixWorld).project(camera);
    const r = renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  },
  recut: () => recutting,
  /** The Areas in the scene, those whose face is gone, and what is kept (areas.js save()). */
  areas: () => areaItems.all.map((a) => ({
    key: a.key, id: a.d.id, of: a.of.key, on: a.on.key, type: a.d.type, zone: a.d.zone ?? null, look: look.of(a), selected: selection.has(a),
    net: a.m.net, openings: a.m.openings, kept: a.m.kept, covered: a.m.covered, coveredKept: a.m.coveredKept, facing: a.face.facing, curved: a.face.curved, piece: !!a.face.piece, by: a.by ?? null, lined: a.lined, shape: a.shape, split: a.split, inZone: a.zoneId,
    outline: (a.outline ?? []).map((m) => ({ ...lineBatches.drawnOf(m), first: lineBatches.firstOf(m) })), at: drawnSpot(a), params: a.d.params, own: { ...(a.d.own ?? {}) },
    box: (() => { const b = drawnBox(a); return [b.min.toArray(), b.max.toArray()]; })(), drawn: a.meshes.map((m) => batches.drawnOf(m)), colour: batches.colourOf(a.meshes[0]),
  })),
  areasLost: () => areaItems.lost.map((a) => a.id),
  /** The Clashes card: the form, the checks with what they found, the Clash looked at (clashpanel.js hook), and the colours what shows is drawn in while one is. */
  clashes: () => ({ ...clash.hook(), colours: Object.fromEntries(look.focused ? elements.filter((e) => e.meshes.length && look.of(e) === 'shown').map((e) => [e.d.type, batches.colourOf(e.meshes[0])]) : []) }),
  areasKept: () => areas.save(),
  areasChanged: () => [...areaItems.changed].map(([id, x]) => [id, x.was, x.now]),
  /** The Parts in the scene: key, Element key, Zone (id, name), volume, share, Look, meshes. */
  parts: () => parts.all.map((p) => ({
    key: p.key, of: p.of.key, zone: p.zone, name: p.d.zone, volume: p.d.volume_m3, share: p.d.share,
    source: p.d.volumeSource, look: look.of(p), meshes: p.meshes.length, params: p.d.params, selected: selection.has(p),
    own: { ...(p.d.own ?? {}) }, match: !!p.match,
    box: [p.box0.min.toArray(), p.box0.max.toArray()],
  })),
  /** Each Element's Zone (the one it lies wholly in), whether it is cut, and its Look. */
  zoneOf: () => elements.map((e) => ({ key: e.key, zone: e.zone ?? null, cut: !!e.parts, look: look.of(e) })),
  /**
   * The labels: each Zone's text, its point as built and drawn now (null: nothing it goes with
   * shows, or a cut takes its place away), whether it is shown and where (its middle, client px),
   * whether a label higher in the list covers it, and the Parts and Elements it may go with (the
   * first that shows taken).
   */
  zoneLabels: () => zoneLabels.map((l) => {
    const s = labelSpot(l);
    const r = l.el.hidden ? null : l.el.getBoundingClientRect();
    return {
      id: l.id, text: l.el.textContent, at: (s ?? l.spots[0]).at.toArray(), drawn: s ? frames.drawn(s.x, s.at).toArray() : null, shown: !l.el.hidden,
      covered: !!l.covered, screen: r && [r.left + r.width / 2, r.top + r.height / 2], on: l.spots.map((y) => y.x.key),
    };
  }),
  /** The sketch being drawn: the Element, its plane, the lines, the pieces' areas, the ends carried on; null when none. */
  sketch: () => (zoneForm?.kind === 'sketch' ? {
    on: clickModes.is(sketchMode), element: zoneForm.e?.key ?? null, plane: zoneForm.face?.plane ?? null, edit: zoneForm.edit ?? null,
    lines: zoneForm.lines.map((l) => ({ ...l })), at: zoneForm.at,
    tool: zoneForm.tool, axes: zoneForm.axes, step: zoneForm.step, snapGrid: zoneForm.snapGrid,
    aim: zoneForm.aim ? { q: zoneForm.aim.q, snapped: zoneForm.aim.snapped, mark: zoneForm.aim.guide?.mark ?? null, kind: zoneForm.aim.guide?.kind ?? null } : null,
    pick: zoneForm.tool === 'edge' && zoneForm.aim?.on ? {
      kind: zoneForm.aim.on.kind, points: zoneForm.aim.chain.points.length, closed: zoneForm.aim.chain.closed, side: zoneForm.aim.side,
      line: pickLine(zoneForm, zoneForm.aim)?.points ?? null,
    } : null,
    tip: sketchTip && !sketchTip.hidden ? sketchTip.textContent : null,
    sel: zoneForm.sel, dim: zoneForm.dim?.text ?? null, steps: zoneForm.history ? [zoneForm.history.at, zoneForm.history.states.length] : null,
    grid: sketchGrid?.group.children.reduce((n, m) => n + m.geometry.getAttribute('position').count / 2, 0) ?? 0,
    area: !!zoneForm.goal?.card, unmarked: zoneForm.result?.pieces?.filter((x) => zoneForm.goal.looks(zoneForm, x) !== 'made').length ?? 0, shape: !!zoneForm.area?.shape,
    pieces: zoneForm.result?.pieces.map((x) => x.area) ?? [], extensions: zoneForm.result?.extensions ?? [],
    free: !!zoneForm.face?.free, shapes: zoneForm.result?.pieces.map((x) => !!x.shape) ?? [],
    picked: zoneForm.tool === 'dwg' && zoneForm.aim ? { layer: zoneForm.aim.layer, chains: zoneForm.aim.chains.map((c) => [c.points.length, c.closed]) } : null,
    slivers: zoneForm.slivers ?? 0, joined: !!zoneForm.joined, joinedN: zoneForm.result?.joined ?? 0,
    cuts: zoneForm.goal?.card ? null : { id: cutNow(zoneForm).id, keys: cutNow(zoneForm).keys ?? null }, picking: !!zoneForm.picking,
  } : null),
  /** Screen position (client px) of a point [x, y] on the sketch's plane, where it is drawn now. */
  sketchAt(q) {
    syncSize();
    const r = renderer.domElement.getBoundingClientRect(), [x, y] = sketchScreen(q);
    return [r.left + x, r.top + y];
  },
  /**
   * The copies of the files' shapes in memory, in bytes: kept (the files' .glb as kept for Save
   * file and Download .glb; gzip: all of them gzipped), shapes (read from them, for clicking,
   * measuring and the spatial index), drawn (the batches, also on the graphics card), ghost
   * (a copy for Ghosts: none, they are drawn from the batches), index (the spatial index),
   * held (the .glb of versions and files kept for Undo and Put back).
   */
  async memory() {
    const seen = new Set();
    const size = (a) => { const b = a?.buffer ?? a; if (!b || seen.has(b)) return 0; seen.add(b); return b.byteLength; };
    const isGzip = (b) => { const u = new Uint8Array(b.buffer ?? b, b.byteOffset ?? 0, 2); return u[0] === 0x1f && u[1] === 0x8b; };
    const kept = await Promise.all(models.map((r) => r.packed));
    const before = (f) => (f.previous ? [f.previous.packed, ...before(f.previous)] : []);
    const held = await Promise.all([...models.flatMap(before), ...removedFiles.flatMap((f) => [f.packed, ...before(f)])]);
    const out = {
      kept: kept.reduce((n, b) => n + b.byteLength, 0), gzip: kept.every(isGzip),
      held: held.reduce((n, b) => n + b.byteLength, 0), heldGzip: held.every(isGzip),
      shapes: 0, ...batches.bytes, index: 0,
    };
    for (const g of new Set(batches.meshes.map((m) => m.geometry))) {
      for (const a of Object.values(g.attributes)) out.shapes += size(a.array);
      if (g.index) out.shapes += size(g.index.array);
      if (g.boundsTree) out.index += g.boundsTree._roots.reduce((n, r) => n + r.byteLength, 0) + (g.boundsTree._indirectBuffer?.byteLength ?? 0);
    }
    return out;
  },
  /** Frames drawn so far, and the draw calls and triangles of the last one. */
  stats: () => ({
    frames: framesDrawn, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
    depth: [camera.near, camera.far], pixelRatio: renderer.getPixelRatio(), geometries: renderer.info.memory.geometries,
    bvh: { ...bvh }, surfaces: { ...surfaces }, lod: { ...lod }, batches: batches?.info ?? null, gridCells: gridSpec?.cells ?? 0,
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
    placement: r.placement ?? null, unitless: r.info.unitless ?? null,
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
    id: e.d.id, key: e.key, model: e.model.key, category: e.d.category, type: e.d.type ?? null, link: e.d.link ?? null, match: e.match, shown: look.of(e) !== 'hidden', ghost: look.of(e) === 'ghost',
    own: { ...(e.d.own ?? {}) },
    position: e.obj.position.toArray(), original: e.orig.toArray(),
    tones: colour.scheme ? [...new Set(e.meshes.map((m) => (colour.byMesh ? meshTone.get(m) : e.tone)))] : null,
    // the colours drawn now (sRGB hex), one per mesh, before the Highlighted tint
    colours: e.meshes.map((m) => `#${(look.of(e) === 'ghost' ? hookColour.setHex(GHOST_COLOUR) : hookColour.set(colourOf(e, m) ?? m.material.color)).getHexString()}`),
    // how each mesh is drawn now: { pass: 'scene' | 'see-through' | 'ghost' | 'highlighted' | null, alpha }
    drawn: e.meshes.map((m) => batches.drawnOf(m)),
    // a drawing's lines and points, as the line batch draws them now: { colour, alpha }
    lines: (e.lines ?? []).map((m) => lineBatches.drawnOf(m)),
    box: (() => { const b = drawnBox(e); return [b.min.toArray(), b.max.toArray()]; })(),
  })),
  state: () => ({
    explode: { mode: explode.mode, amount: explode.f, animating: !!explode.anim },
    filterActive: filterActive(filter), resultMode: filterMode(), ghostRest: look.ghostCube,
    grid: !!grid?.visible,
    // the one picked last, and all of them in the order picked
    selected: selection.current ? selection.current.d.id : null,
    selection: selection.all.map((e) => e.d.id),
    // hidden: by Hide or in an unticked legend row (counted once)
    hidden: look.summary().hidden + look.summary().offOnly, off: look.summary().off,
    isolated: look.summary().isolated, undo: look.summary().undo,
    colour: colour.scheme ? {
      field: resolveName(colour.field.trim()), kind: colour.scheme.kind, canRange: colour.scheme.canRange,
      entries: colour.scheme.entries.map(({ label, tone, count }) => ({ label, tone, count })),
      tones: colour.tones, picked: { ...pickedColours() }, transparency: { ...pickedTransparency() }, alphas: { ...colour.alphas },
    } : null,
    cuts: {
      planes: cuts.items.map((i) => ({ offset: i.offset, normal: i.normal.toArray(), constant: i.plane.constant, snug: i.snug })),
      // the box in its own frame, and its turn in degrees (anticlockwise seen from above)
      box: cuts.box ? [cuts.box.box.min.toArray(), cuts.box.box.max.toArray()] : null,
      boxAngle: cuts.box ? THREE.MathUtils.radToDeg(cuts.box.angle) : null,
      boxPlanes: cuts.box ? cuts.box.planes.map((p) => ({ normal: p.normal.toArray(), constant: p.constant })) : null,
      boxSnug: cuts.boxSnug(),   // its sides snapped onto the model, clipping 1 mm past where they are
    },
    measure: { active: mState.active, mode: mState.mode, first: !!mState.first },
  }),
  /** The quantity take-off table as shown: head labels and rows (cells raw: numbers stay numbers). */
  qto: () => ({
    open: !qtoEl.hidden, scope: qto.scope, spec: JSON.parse(JSON.stringify(qto.spec)), highlighted: rowElements.size,
    head: qto.table?.head.map((h) => h.label) ?? [],
    rows: qto.table?.rows.map((r) => ({ kind: r.kind, n: r.members.length, cells: r.cells.map((v) => (v === VARIES ? 'varies' : v)) })) ?? [],
  }),
  /** Measurements in Revit metres. */
  measures: () => (measure ? measure.items.map((i) => ({
    kind: i.kind, d: i.d ?? null, delta: i.delta ?? null, at: i.at ?? null, origin: i.origin ?? null, info: i.info ?? null, survey: i.survey ?? null,
    points: i.anchors.map((a) => measure.own(a)), text: measure.describe(i),
  })) : []),
  /** The saved views (name, what they hold), the state as a view would save it, and the camera. */
  views: () => views.list.map((v) => ({ name: v.name, summary: viewState.describe(v.state) })),
  /** The saved views' states, as kept. */
  viewStates: () => JSON.parse(JSON.stringify(views.list.map((v) => v.state))),
  /** The Own parameters' definitions. */
  ownDefs: () => ownParams.defs,
  capture: () => JSON.parse(JSON.stringify(viewState.capture())),
  /** How many times the scene's Look was drawn (applyVisibility) since the page opened. */
  visibilityDraws: () => visibilityDraws,
  /** How many times since the page opened: tables, Quantities' table built; legends, the colour legend; cuttings, the Elements gone through to be cut; dates, a parameter's values looked through to tell whether it adds up or is dates (onlyDates); divided, an Element cut into Parts (each counted). */
  builds: () => ({ ...timesBuilt, divided: parts.divided }),
  camera: () => ({ position: camera.position.toArray(), target: controls.target.toArray() }),
  /** Frames a box given in viewer space (corners min, max), without animation. */
  fitBox(min, max) { fit(new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)), false); },
  /** Screen position (client px) of a point in viewer space, and the Revit coordinates of it. */
  project(p) {
    syncSize();
    camera.updateMatrixWorld();   // before the first frame too
    const v = new THREE.Vector3(...p).project(camera);
    const r = renderer.domElement.getBoundingClientRect();
    return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
  },
  toRevit: (p) => frames.own(new THREE.Vector3(...p)),
  /** Screen positions of the cut arrows: { kind: 'plane' | 'box', axis, side, at }. */
  handles() {
    syncSize();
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
    if (boxEdit.box) {
      for (const h of [...boxEdit.box.handles, boxEdit.box.turn]) {
        const { axis, side } = h.userData.grab.userData.handle;
        out.push({ kind: 'zone-box', axis, side, at: scr(h) });
      }
    }
    return out;
  },
  /** Align to a face waiting: the side ({ axis, side }), Edit box's or the Box cut's, and the note by the pointer; null when not. */
  align: () => (cutAlign ? { axis: cutAlign.handle.axis, side: cutAlign.handle.side, edit: cutAlign.tool === boxEdit, tip: cutAlign.tip.textContent, outline: !!cutAlign.outline?.parent, kind: cutAlign.kind } : null),
  /** The outline Align to a face draws round the face under the pointer: its points as drawn, two by two; null when none. */
  alignOutline: () => {
    const p = cutAlign?.outline?.geometry.getAttribute('position');
    return p ? Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i).toArray()) : null;
  },
  /** The edge a dragged side snapped to, as drawn ([[x, y, z], [x, y, z]]), or null. */
  snapEdge: () => (snapEdge ? [0, 1].map((i) => new THREE.Vector3().fromBufferAttribute(snapEdge.geometry.getAttribute('position'), i).toArray()) : null),
  /** The box Zone being edited (Edit box): its id and box now (in its own frame, the turn in degrees); null when none. */
  boxEdit: () => (zoneForm?.kind === 'box' && boxEdit.box ? {
    id: zoneForm.id, min: boxEdit.box.box.min.toArray(), max: boxEdit.box.box.max.toArray(), angle: THREE.MathUtils.radToDeg(boxEdit.box.angle),
  } : null),
  /** Screen position (client px) of an element's current centre. */
  screenPoint(id) {
    syncSize();
    const e = elements.find((x) => x.d.id === id);
    if (!e) return null;
    const c = frames.drawn(e, e.center0).project(camera);
    const r = renderer.domElement.getBoundingClientRect();
    return [r.left + ((c.x + 1) / 2) * r.width, r.top + ((1 - c.y) / 2) * r.height];
  },
};

// The page's typefaces, from Google Fonts when there is internet: asked for once the page is there, so a
// network that lets the request hang (a company's firewall) holds nothing up; without them the system's.
const FONTS = 'https://fonts.googleapis.com/css2?family=Barlow:wght@500;600;700&family=Inter:wght@400;500;600&family=IBM+Plex+Mono:wght@400;600&display=swap';
function askFonts() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = FONTS;
  document.head.appendChild(link);
}
if (document.readyState === 'complete') askFonts(); else window.addEventListener('load', askFonts, { once: true });

resize();
init().then(() => readyResolve(true)).catch((err) => {
  console.error(err);
  statusText.textContent = 'Could not load the model: ' + err.message;
  statusEl.classList.add('error');
  readyResolve(false);
});
