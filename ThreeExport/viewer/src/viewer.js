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
import { colourScheme, valueKey, SLOTS, BINS, MAX_VALUES, extraColour, cleanHex, parseColour, rgbText, cleanTransparency, swatchBackground, MAX_TRANSPARENCY } from './colour.js';
import { PALETTE, PALETTE_COLUMNS } from './palette.js';
import { Cuts, sideValues, normaliseAngle } from './cuts.js';
import { Measure } from './measure.js';
import { snapNormal, nearestWithin, faceEdgeDirection, bestTurn, preciseBox } from './geom.js';
import * as U from './units.js';
import { Frames, REVIT_AXES, hasSurvey, sceneFrame, normDeg, alignTwoPoints, drawnBox } from './frames.js';
import { buildQto, cellText, toCsv, toSheet, compileFormula, describeColumn, moveField, qtoSpec, countColumn, AGGREGATES, VARIES } from './qto.js';
import { xlsx } from './xlsx.js';
import { ICONS, placeIcons } from './icons.js';
import { Batches, GHOST_COLOUR } from './batches.js';
import { LineBatches, pickThreshold } from './lines.js';
import { lodReady, simplifyGeometry, LOD_MIN_TRIANGLES } from './lod.js';
import { savedViews, savedModels, savedParams, savedZones, savedAreas, savedClashes, modelTags, pageSource, pageParts, offlinePage, modelsInPage, gzip, gunzip, gunzipBlob, base64Of } from './page.js';
import { OwnParams, KINDS, KIND_LABELS, UNITS, renameIn, formatNumber, valueText, DATE_FORMATS, dateScale } from './ownparams.js';
import { readDate, dateFormat } from './dates.js';
import { readBook, sceneIndex, planImport, applyImport } from './ownimport.js';
import { paramsBook, readParamsBook, planParams, previewValues, applyParams } from './ownfile.js';
import { Zones, SHOW_MODES, SHOW_LABELS, splitAlong, NO_ZONE, zoneTotals, VOLUME_TOTAL, zoneCells, solidMeets } from './zones.js';
import { axisPlan, extentOf, splitStations, stationName, stationsOf, bandOutline } from './stations.js';
import { Parts, asBuiltSolid } from './partscene.js';
import { Areas, areaKey, areaName, limitText, measured, pieceKey } from './areas.js';
import { AreaItems } from './areascene.js';
import { clashPanel } from './clashpanel.js';
import { cutFace, matchPieces, matchShapes, pieceAt } from './facecut.js';
import {
  faceOf, planeFace, sketchPlane, inFace, chainsOf, reachesFace, sketchPieces, to2, to3, normalOf, triangles, ringArea,
  faceAxes, gridLines, gridSnap, angleIn, snapDirection, nearestOn, lineHit, rayOut, rectangle,
  edgeChain, offsetLine, trimToFace, stretchOf, parallelGap, moveStretch, deleteStretch, labelPoint, pieceLength,
  isSliver, joinSlivers, SLIVER_WIDTH,
} from './sketch.js';
import { hasIfcEngine, ifcToGlb } from './ifc/engine.js';
import { hasDwgEngine, dwgToGlb, isDrawing } from './dwg/engine.js';
import { buildTree, indexTree, pathTo, firstOpen } from './tree.js';
import { Axes } from './axes.js';
import { Look } from './look.js';
import { elementKeys, fileOfKey, newKey } from './keys.js';
import { ViewState, viewFeatures, measureOut, measureIn } from './viewstate.js';
import { ClickModes } from './clickmode.js';
import { Selection, clickHow } from './selection.js';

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
  frames.place(rec);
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
 * root: the .glb already parsed (parseModel). packed: the .glb gzipped (bytes or a promise of
 * them), when the source had it so; else it is packed here.
 */
async function loadModel(buf, meta = {}, root = null, packed = null) {
  root ??= await parseModel(buf);
  const info = root.children[0]?.userData ?? {};
  if (!model) {
    model = new THREE.Group();
    model.name = 'models';
    frames.info = savedModels?.scene && typeof savedModels.scene === 'object' ? savedModels.scene : info;
  }
  if (meta.scene) frames.info = info;   // the same numbers: the files already placed stay where they are
  // a file taken out keeps its entry while it can be put back
  const taken = [...models.map((r) => r.key), ...removedFiles.map((f) => f.key)];
  const key = typeof meta.key === 'string' && meta.key && !taken.includes(meta.key) ? meta.key : newKey(taken);
  const move = Array.isArray(meta.move) && meta.move.length === 3 && meta.move.every(Number.isFinite) ? meta.move : [0, 0, 0];
  // a rotation needs the line it turns about
  const pivot = Array.isArray(meta.pivot) && meta.pivot.length === 2 && meta.pivot.every(Number.isFinite) ? meta.pivot : null;
  const rotate = pivot && Number.isFinite(meta.rotate) ? normDeg(meta.rotate) : 0;
  // a drawing placed by survey or by its own coordinates, as picked in Files (placeDrawing)
  const placement = isDwg(info) && (meta.placement === 'survey' || meta.placement === 'own') ? meta.placement : null;
  if (placement) placeDrawing(info, placement);
  const rec = {
    key, name: String(meta.name || info.document || (models.length ? `Model ${models.length + 1}` : 'Revit model')),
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
    elements.push(e);
    byObject.set(o, e);
  });
  rec.count = elements.length - rec.first;
  const mine = elements.slice(rec.first);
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

/** After files are added: the scene's size, the header and the grid follow all of them. */
function sceneChanged() {
  const box = new THREE.Box3();
  for (const e of elements) box.union(e.box0);
  box.union(axes.box());
  if (box.isEmpty()) box.setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  modelRadius = Math.max(box.getBoundingSphere(new THREE.Sphere()).radius, 0.5);
  fillHeader(frames.info, size);

  const span = Math.max(size.x, size.z);
  // at most about 200 cells: files kilometres apart would otherwise make a grid of millions of lines
  const step = span > 200 ? [50, 100, 500, 1000, 5000, 1e4, 5e4, 1e5, 5e5].find((s) => (span * 1.4) / s <= 200) ?? 1e6 : 10;
  const cells = Math.ceil((span * 1.4) / step);
  gridSpec = { size: cells * step, cells, y: box.min.y - 0.01 };
  applyTheme();
  if (started) clash.refresh();
  if (started && zones.list.length) recut();
  else if (started) updateAreas({ data: false });   // what the callers do after
}

async function init() {
  const tags = modelTags();
  setupDrop();
  let problems = [];
  if (!tags.length) problems = await startScreen();
  const listed = Array.isArray(savedModels?.models) ? savedModels.models : [];
  for (const [n, tag] of tags.entries()) {
    const { glb, gz } = await modelBuffer(tag);
    statusText.textContent = tags.length > 1 ? `Preparing model ${n + 1} of ${tags.length}…` : 'Preparing model…';
    const meta = listed.find((m) => m && m.key === tag.dataset.key) ?? listed[n] ?? {};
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
  renderAreas();
  renderFiles();
  clash.redraw();
  measure?.relabel();
  renderMeasures();
  if (selection.current) showPanel(selection.current.obj);
  renderQtoSoon();
  if (zoneForm?.kind === 'sketch' && zoneForm.face) drawSketch();
  invalidate();
}

function setupSettings() {
  U.loadUnits();
  let t = null;
  try { t = localStorage.getItem(THEME_KEY); } catch { /* storage blocked */ }
  if (t) setTheme(t, false);
  renderUnits();
  const toggle = $('#settings-toggle'), card = $('#settings');
  toggle.addEventListener('click', () => {
    card.hidden = !card.hidden;
    toggle.setAttribute('aria-expanded', String(!card.hidden));
  });
  $('#set-grid').addEventListener('change', (ev) => {
    showGrid(ev.target.checked);
    ev.target.blur();   // the keys back to the model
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
  const b = new THREE.Box3();
  for (const e of allItems()) if (look.of(e) === 'shown') b.union(drawnBox(e));   // Parts too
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
function fit(obj, animate = true, keepDir = false) {
  fitted = null;
  syncSize();
  fitted = obj === model ? model : null;   // zoomed to a part of it: that keeps its size on the screen
  const box = boundsOf(obj);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const r = Math.max(sphere.radius, 0.5);
  // fit inside the narrower of the vertical and horizontal fields of view (portrait phones)
  const halfV = THREE.MathUtils.degToRad(camera.fov / 2);
  const halfH = Math.atan(Math.tan(halfV) * camera.aspect);
  const dist = r / Math.sin(Math.min(halfV, halfH));
  const dir = camera.position.clone().sub(controls.target);
  if ((!animate && !keepDir) || dir.lengthSq() < 1e-6) dir.set(-0.9, 0.75, 1.1);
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

/** Puts the camera at `toPos` looking at `toTgt`; animate: flies there. */
function flyTo(toPos, toTgt, animate = true) {
  fitted = null;
  if (!animate || reducedMotion()) {
    flight = null;
    camera.position.copy(toPos);
    controls.target.copy(toTgt);
    controls.update();
  } else {
    flight = { t: 0, fromPos: camera.position.clone(), fromTgt: controls.target.clone(), toPos, toTgt };
  }
}

/** Highlighted (look.js): the Selection and the elements of the take-off row clicked last. */
function highlight() {
  look.setHighlighted([...marked, ...selection.all]);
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
const selection = new Selection();   // the elements selected, one or several (selection.js)
const marked = new Set();     // elements of the take-off row clicked last, highlighted like a selection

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
 */
function firstHit(min = 0, other = null, onAreas = false) {
  let best = onAreas ? firstOf(raycaster.intersectObject(areaItems.root, true), min, other) : null, at = -1;
  // the nearest box first: an Element whose box begins behind what was hit is not asked
  for (const { e, t } of underRay()) {
    if (best && t > best.distance) break;
    const hit = firstOf(raycaster.intersectObject(e.obj, true), min, other);
    // two at one place: the first in the Files' order
    if (hit && (!best || hit.distance < best.distance || (hit.distance === best.distance && e.i < at))) { best = hit; at = e.i; }
  }
  return best;
}

/** The Elements shown, or cut into Parts, whose boxes the ray goes through: [{ e, t: where it goes in }], the nearest first. */
function underRay() {
  const { origin: o, direction: d } = raycaster.ray, out = [], wide = raycaster.params.Line.threshold;
  const ix = 1 / d.x, iy = 1 / d.y, iz = 1 / d.z, moved = !frames.raysAsBuilt;
  for (const e of elements) {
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
    // a drawing's line: to the nearer end of the segment, within 12 pixels
    const g = hit.mesh.geometry, pos = g.attributes.position;
    const ends = [hit.index, hit.index + 1].map((i) => (g.index ? g.index.getX(i) : i))
      .map((i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(hit.mesh.matrixWorld));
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

/** The Selection changed: the highlight, the inspect panel, the bar, the list and the tree show it. */
function selectionChanged() {
  clearMarks();
  highlight();
  const e = selection.current;
  if (e) {
    // drawing, the bar over the face would take the clicks; choosing what a sketch cuts, the details too
    if (zoneForm?.picking) hidePanel(); else showPanel(e.obj);
    if (clickModes.is(sketchMode)) hidePick(); else showPick(e);
  } else {
    hidePanel();
    hidePick();
  }
  document.body.classList.toggle('inspecting', !!e && !panel.hidden);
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
const orbit = {
  pivot: null, user: false, ended: true, tgt: new THREE.Vector3(), quat: new THREE.Quaternion(),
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
}

/** After controls.update() turned the camera by R about its target: moved by (P - target) - R (P - target), it has turned about P instead. */
function orbitAboutPivot() {
  if (!orbit.pivot || flight || !(selection.size || clash.at)) return;
  orbit.turn.copy(orbit.quat).invert().premultiply(camera.quaternion);
  if (1 - Math.abs(orbit.turn.w) < 1e-12) return;   // no turn: a pan or a zoom
  orbit.a.copy(orbit.pivot).sub(orbit.tgt);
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
  const key = `${s.e.key}|${s.normal.toArray().map((x) => x.toFixed(6))}|${s.normal.dot(s.hit).toFixed(6)}`;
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
function showSnapEdge(edge) {
  if (!edge) {
    if (snapEdge) { overlay.remove(snapEdge); snapEdge.geometry.dispose(); snapEdge = null; invalidate(); }
    return;
  }
  if (!snapEdge) {
    snapEdge = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xeb6834, depthTest: false, transparent: true }));
    snapEdge.renderOrder = 11;
    snapEdge.name = 'snapped edge';
    overlay.add(snapEdge);
  }
  snapEdge.geometry.setAttribute('position', new THREE.Float32BufferAttribute([...edge[0].toArray(), ...edge[1].toArray()], 3));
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
      ` <button type="button" class="ghost" data-a="fit" title="Click an element: this side goes to where it ends along this arrow">Fit to an element</button>` : '');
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
    if (by == null) { field.select(); return; }
    tool.moveSide(handle, by);
    closeCutMove();
  });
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
  if (cutAlign.outline) { overlay.remove(cutAlign.outline); cutAlign.outline.geometry.dispose(); }
  if (cutAlign.kind === 'fit') measure?.preview(null);
  cutAlign.tip.remove();
  cutAlign = null;
  invalidate();
}

/**
 * Where an Element (or Part) ends along an arrow, as drawn: { v, point }, the furthest of its
 * points out along it (a max side) or back (a min side), and that point.
 */
function elementEnd(e, handle) {
  const dir = handle.dir(), sign = handle.side === 'max' ? 1 : -1, p = new THREE.Vector3();
  let best = -Infinity, point = null;
  for (const m of pieces(e)) {
    const pos = m.geometry?.getAttribute('position');
    if (!pos) continue;
    m.updateWorldMatrix(true, false);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const x = sign * p.dot(dir);
      if (x > best) { best = x; point = p.clone(); }
    }
  }
  return point ? { v: sign * best, point } : null;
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
  const key = s?.e && fits.ok ? `${s.e.key}|${s.normal.toArray().map((x) => x.toFixed(6))}|${s.normal.dot(s.hit).toFixed(6)}` : null;
  if (key === cutAlign.key) return;
  if (cutAlign.outline) { overlay.remove(cutAlign.outline); cutAlign.outline.geometry.dispose(); cutAlign.outline = null; }
  cutAlign.key = key;
  if (key) {
    // the face: the element's triangles in that plane, joined to the one under the pointer (as + Sketch takes it)
    const edges = faceEdgesAt(s);
    if (edges.length) {
      const pts = edges.flatMap(([a, b]) => [...a.toArray(), ...b.toArray()]);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      cutAlign.outline = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xeb6834, depthTest: false, transparent: true }));
      cutAlign.outline.renderOrder = 11;
      overlay.add(cutAlign.outline);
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
  escape() { clearMarks(); select(null); },
};
const clickModes = new ClickModes(selectMode);
renderer.domElement.addEventListener('dblclick', (ev) => { if (!clickModes.dblclick(ev) && model) fit(model); });
$('#fit').addEventListener('click', () => model && fit(model));

// Revit's shortcuts for temporary hide / isolate: HH, HI, HC, IC, HR
let chord = null;
window.addEventListener('keydown', (ev) => {
  if (ev.target.closest?.('input, textarea, select')) return;
  const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
  if (k === 'Escape' && cutAlign) { ev.preventDefault(); endAlign(); return; }   // Align to a face left, nothing else
  // keys the click mode that is on takes (a sketch: Enter, Backspace)
  if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && clickModes.key(ev)) { ev.preventDefault(); return; }
  if (ev.ctrlKey || ev.metaKey || ev.altKey) {
    // while sketching, Ctrl+Z and Ctrl+Y (or Ctrl+Shift+Z) step through the sketch
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && (k === 'z' || k === 'y') && sketchStep(k === 'y' || ev.shiftKey ? 1 : -1)) { ev.preventDefault(); return; }
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && k === 'z' && model) { ev.preventDefault(); undoLast(); }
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
  if ((k === 'h' || k === 'i') && model) { chord = { key: k, t: performance.now() }; return; }
  if (k === 'Escape') {
    if (!cpick.hidden) closeColourPicker(true);
    else if (!pickMenu.hidden) closePickMenu(true);
    else if (!(clickModes.is(selectMode) && !selection.size && clash.leave())) clickModes.escape();
  }
  if (k === 'f' && model) fit(selection.size ? selectionBox() : model);
  if (k === 'Delete' && selectedAreas().length) { ev.preventDefault(); removeAreas(selectedAreas()); }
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

/** A Part's numbers shared from its Element (zones.js partData) are marked so. */
const sharedMark = (d) => (d.volumeSource === 'shared by area' ? ' (shared by area)' : ' (shared)');
const sharedText = (d, k, v) => (d?.shared?.includes(k) ? `${v}${sharedMark(d)}` : v);

function table(obj, d = null) {
  return Object.keys(obj ?? {}).sort((a, b) => a.localeCompare(b)).map((k) => propRow(k, k, sharedText(d, k, obj[k]), obj[k])).join('');
}

/** IFC parameters ("Pset_WallCommon.IsExternal") in one fold per property set. */
function setFolds(params, label = '', d = null) {
  const groups = new Map();
  for (const k of Object.keys(params ?? {})) {
    const dot = k.indexOf('.');
    const g = dot > 0 ? k.slice(0, dot) : 'Other';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(k);
  }
  return [...groups].sort(([a], [b]) => (b === 'IFC') - (a === 'IFC') || a.localeCompare(b)).map(([g, keys]) =>
    `<details><summary>${esc(label)}${esc(g)} <span>${keys.length}</span></summary><table>${keys.sort((a, b) => a.localeCompare(b))
      .map((k) => propRow(k.slice(g.length + 1) || k, k, sharedText(d, k, params[k]), params[k])).join('')}</table></details>`).join('');
}

/** What the inspect panel calls an element: an IFC one by its name, a Revit one by its type. */
const elementName = (e) => (e.area ? `${e.d.type} · ${U.area(e.m.net)}` : (/^ifc$/i.test(e.model.source) ? e.d.name || e.d.type : e.d.type || e.d.family) || 'Element') +
  (e.part || e.split ? ` · ${e.d.zone || NO_ZONE}` : '');

/** Several selected: their names (one: its properties below; ×: out of the Selection), their total volume, Copy IDs. */
function selectionList() {
  const list = selection.all;
  const measured = list.filter((e) => e.d.volume_m3);
  const total = measured.reduce((t, e) => t + e.d.volume_m3, 0);
  const faces = list.filter((e) => e.area);
  const vol = (measured.length
    ? ` · ${U.volume(total)}${measured.length < list.length ? ` (${measured.length} of them have a volume)` : ''}`
    : '') + (faces.length ? ` · ${U.area(faces.reduce((t, e) => t + e.m.net, 0))} net area` : '');
  return '<section class="msel" aria-label="Selected elements">' +
    `<div class="msel-head"><strong>${list.length} ${faces.length === list.length ? 'areas' : faces.length ? 'elements and areas' : 'elements'} selected</strong><span class="vol">${vol}</span>` +
    `<button id="copy-ids" class="ghost" type="button" title="Their IDs, for Revit's Select by ID${faces.length ? ' (an area: its element)' : ''}">${ICONS.copy}<span>Copy IDs</span></button></div>` +
    (faces.length ? areaTypeRow(faces) : '') +
    `<ul class="msel-list">${list.map((e) => {
      const name = esc(elementName(e));
      return `<li data-id="${esc(e.d.id)}" data-k="${esc(e.key)}"${e === selection.current ? ' aria-current="true"' : ''}>` +
        `<button type="button" class="msel-pick" title="Show its properties"><span class="cat">${esc(e.d.category)}</span><span class="nm">${name}</span><code>${esc(e.d.id)}</code></button>` +
        `<button type="button" class="icon msel-drop" title="Take it out of the selection" aria-label="Take ${name} out of the selection">×</button></li>`;
    }).join('')}</ul></section>`;
}

const VOLUME_SOURCES = { computed: ' (computed)', shared: ' (shared)', 'shared by area': ' (shared by area)' };
const volumeText = (d) => (d.volume_m3 ? `${U.volume(d.volume_m3)}${VOLUME_SOURCES[d.volumeSource] ?? ''}` : null);

/** An Area's type to pick, for the Areas given (several: one for them all), and Remove. */
function areaTypeRow(list) {
  const ids = new Set(list.map((a) => a.type));
  return `<div class="ctl-row a-props"><label>Type <select id="a-type" class="field" aria-label="${list.length > 1 ? 'Type of the areas selected' : 'Type of this area'}">` +
    (ids.size > 1 ? '<option value="" selected>(several)</option>' : '') +
    areas.types.map((t) => `<option value="${t.id}"${ids.size === 1 && ids.has(t.id) ? ' selected' : ''}>${esc(t.name)}</option>`).join('') + '</select></label>' +
    (list.length === 1 ? `<button type="button" class="ghost" data-area-act="cut" ${list[0].face.curved ? 'disabled title="A curved face: lines cut flat faces only"'
      : 'title="Draw lines on it: each piece becomes an area of its own"'}>${list[0].shape ? 'Edit the shape' : list[0].lined ? 'Edit the lines' : 'Cut with lines'}</button>` : '') +
    `<button type="button" class="ghost" data-area-act="remove" title="Take ${list.length > 1 ? 'them' : 'it'} off (Delete)">Remove${list.length > 1 ? ` ${list.length} areas` : ''}</button></div>` + areaByRow(list);
}

/** All of the face or the part the elements against it leave, for the Areas given. */
function areaByRow(list) {
  const flat = list.filter((a) => a.whole.flat), on = flat.filter((a) => a.by).length;
  const b = (act, label, pressed, title) => `<button type="button" data-area-act="${act}" aria-pressed="${pressed}"${flat.length ? '' : ' disabled'} title="${title}">${label}</button>`;
  return `<div class="ctl-row a-props"><div class="seg" role="group" aria-label="How much of the face">` +
    b('full', 'Full face', flat.length > 0 ? on === 0 : true, flat.length ? 'All of the face, also where other elements stand against it' : 'A curved face is marked in full') +
    b('by', 'Cut by elements', flat.length > 0 && on === flat.length, flat.length ? 'Only the part of the face it was clicked in, up to the elements that stand against it' : 'Flat faces only') + '</div>' + areaSplitBox(list) + '</div>';
}

/** Split at zones, for the Areas given; none while there are no Zones and none of them is split. */
function areaSplitBox(list) {
  const kept = [...new Set(list.map((a) => a.id))].map((id) => areas.get(id)), can = kept.filter((a) => a.part == null);
  if (!zones.list.length && !kept.some((a) => a.split)) return '';
  return `<label title="${can.length ? 'Divided where a zone does: a piece for each zone, with its own m² and values. They follow the zones when those change' : 'Marked on a part: what of the face is in its zone'}">` +
    `<input type="checkbox" id="a-split-these"${can.length && can.every((a) => a.split) ? ' checked' : ''}${can.length ? '' : ' disabled'}> Split at zones</label>`;
}

/** An Area in the details panel: its numbers, its type, its own parameters, and the element it is on. */
function showAreaPanel(item) {
  const d = item.d, f = item.face, m = item.m, host = item.on.d;
  const rows = [
    ['Net area', 'Net area', U.area(m.net), d.params['Net area']], ['Openings', 'Openings', U.area(m.openings), d.params.Openings],
    ['Openings not deducted', 'Openings not deducted', d.params['Openings not deducted'] ? U.area(m.kept) : null, d.params['Openings not deducted']],
    ['Covered by elements', 'Covered by elements', d.params['Covered by elements'] ? U.area(m.covered) : null, d.params['Covered by elements']],
    ['Covered, not deducted', 'Covered not deducted', d.params['Covered not deducted'] ? U.area(m.coveredKept) : null, d.params['Covered not deducted']],
    ['Gross area', 'Gross area', U.area(m.gross), d.params['Gross area']],
    ['Perimeter', 'Perimeter', U.len(d.paramNumbers.Perimeter), d.params.Perimeter], ['Facing', 'Facing', f.facing],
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
    ${selection.size > 1 ? '' : areaTypeRow([item])}
    ${ownGroup()}
    <table class="key">${rows.map((r) => propRow(...r)).join('')}</table>
    <h3>On the ${item.on.part ? 'part' : 'element'}</h3>
    <table class="key">${hostRows.map((r) => propRow(...r)).join('')}</table>
    <div class="ctl-row"><button type="button" class="ghost" data-area-act="host"${look.of(item.on) === 'shown' ? '' : ' disabled'}>Select ${esc(host.type || host.name || host.category || 'it')}</button></div>
    </div>`;
  panel.hidden = false;
  ownShownKeys = selection.all.map((e) => e.key);
  sheetOpened();
  $('#close').onclick = () => select(null);
  $('#zoom').onclick = () => fit(item.obj);
  const copyIds = $('#copy-ids');
  if (copyIds) copyIds.onclick = () => copyRevitIds(copyIds, copyIds.querySelector('span'), selection.all, 'Copy IDs');
}

function showPanel(obj) {
  const d = obj.userData;
  const item = byObject.get(obj);
  if (item?.area) { showAreaPanel(item); return; }
  const ifc = /^ifc$/i.test(item?.model.source ?? '');
  // a Part's Zone (none: the rest of a cut Element), or the Zone an Element lies wholly in
  const zoneRow = item?.part ? ['Zone', 'Zone', d.zone || '(none: the rest of the element)']
    : item?.zone ? ['Zone', 'Zone', zones.get(item.zone)?.name] : ['Zone', 'Zone', null];
  const rows = (ifc ? [
    ['IFC class', 'Category', d.category], ['Name', 'IFC.Name', d.name], ['Type', 'Type', d.type], ['Level', 'Level', d.level],
    ['Volume', 'Volume (m³)', volumeText(d), d.volume_m3], zoneRow,
    ['File', 'File', models.length > 1 ? d.file : null],
  ] : [
    ['Category', 'Category', d.category], ['Family', 'Family', d.family], ['Type', 'Type', d.type],
    ['Level', 'Level', d.level], ['Mark', 'Mark', d.mark], ['Comments', 'Comments', d.comments],
    ['Volume', 'Volume (m³)', volumeText(d), d.volume_m3], zoneRow,
    ['Linked model', 'Link', d.link],
    ['File', 'File', models.length > 1 ? d.file : null],
  ]).filter(([, , v]) => v != null && v !== '');
  const nInst = Object.keys(d.params ?? {}).length, nType = Object.keys(d.typeParams ?? {}).length;
  // an IFC element is known by its GlobalId; a Revit one by its element ID
  const [idLabel, idValue] = ifc ? ['GlobalId', d.uniqueId] : ['Element ID', d.id];
  const materials = ifc
    ? (d.materials ?? []).map((m) => `<li data-f="Material" data-v="${esc(m)}"><span class="val">${esc(m)}</span>${ACTS}</li>`).join('')
    : swatches(obj);
  const several = selection.size > 1 ? selectionList() : '';
  ownBeforePanel();
  panelZone = null;
  panel.innerHTML = `
    <header class="p-head">
      <div class="p-grip" aria-hidden="true"></div>
      <span class="chip">${esc(d.category)}${item?.part ? ' · Part' : ''}</span>
      ${PROPS_FOLD}<button class="icon p-close" id="close" type="button" title="Close (Esc)" aria-label="Close">×</button>
    </header>
    <div class="p-body">
    ${several}
    <h2>${esc((ifc ? d.name || d.type : d.type || d.family) || 'Element')}</h2>
    <div class="idrow">
      <span>${idLabel}</span><code>${esc(idValue)}</code>
      <button id="copy" class="ghost" type="button">${ICONS.copy}<span>Copy</span></button>
      <button id="zoom" class="ghost" type="button">${ICONS.zoom}<span>Zoom to</span></button>
    </div>
    ${SHEET_ACTIONS}
    ${ownGroup()}
    <table class="key">${rows.map((r) => propRow(...r)).join('')}</table>
    ${materials ? `<h3>Materials</h3><ul class="mats">${materials}</ul>` : ''}
    ${ifc ? setFolds(d.params, '', d) + setFolds(d.typeParams, 'Type: ') : `
    <details><summary>Instance parameters <span>${nInst}</span></summary><table>${table(d.params, d)}</table></details>
    <details><summary>Type parameters <span>${nType}</span></summary><table>${table(d.typeParams)}</table></details>`}
    <p class="uid">${esc(ifc ? `${d.category} #${d.id}` : d.uniqueId)}</p>
    </div>`;
  panel.hidden = false;
  ownShownKeys = selection.all.map((e) => e.key);
  sheetOpened();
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
  if (t.matches?.('.own-in, .own-rename, .own-unit')) {
    if (ev.key === 'Enter') { ev.preventDefault(); commitOwnInput(t); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); t.value = t.dataset.orig ?? t.defaultValue; t.removeAttribute('aria-invalid'); t.blur(); }
  }
});
panel.addEventListener('change', (ev) => {
  const t = ev.target;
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
  const ids = list.filter((e) => !e.d.link && !/^ifc$/i.test(e.model.source)).map((e) => e.d.id);
  const skipped = list.length - ids.length;
  const ok = ids.length > 0 && await copyText(ids.join(','));
  label.textContent = !ids.length ? 'No IDs to copy' : ok ? `Copied ${ids.length} ID${ids.length === 1 ? '' : 's'}` : 'Copy failed';
  if (skipped) {
    btn.title = skipped === 1 ? '1 element from a linked model or an IFC file was left out'
      : `${skipped} elements from linked models or IFC files were left out`;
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
  const items = elements.map((e) => ({ center: [e.center0.x, e.center0.y, e.center0.z], category: e.d.category, shown: shown(e) }));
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

/** Which elements and Parts match the filter (e.match: each on its own values), and the counts of those in the scene. */
function countMatches() {
  const active = filterActive(filter);
  for (const e of allItems()) e.match = !active || matches(e, filter, resolveName);
  const shown = sceneItems();
  const n = shown.reduce((k, e) => k + (e.match ? 1 : 0), 0);
  $('#f-count').textContent = active ? `${n} of ${shown.length} ${piecesWord()}` : `${shown.length} ${piecesWord()}`;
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
});

let visibilityDraws = 0;   // for the tests: showing a view draws once
/**
 * Shows, hides and ghosts every element from the filter result, colour and the hand-made hide /
 * isolate. follow: Explode follows what is shown (false: the caller moves the elements).
 */
function applyVisibility({ follow = true } = {}) {
  visibilityDraws++;
  syncParts();
  look.setFilter({ active: filterActive(filter), mode: resultMode });
  look.refresh();
  if (selection.keep((e) => look.of(e) === 'shown')) selectionChanged();   // hidden: no longer selected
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
  clash.leave();
  if (look.showAll()) applyVisibility();
}
/** The visibility bar's Undo: the last Hide / Isolate step (Ctrl+Z takes back the last change of any kind). */
function undoVisibility() {
  const at = undoHistory.lastIndexOf(LOOK_STEP);
  if (at >= 0) undoHistory.splice(at, 1);
  if (look.undo()) applyVisibility();
}

// ---------- one Undo history: Hide / Isolate (the Look's steps) and Own parameters ----------
const LOOK_STEP = 'look';
const undoHistory = [];
look.onStep = () => { undoHistory.push(LOOK_STEP); if (undoHistory.length > 200) undoHistory.shift(); };
/** Ctrl+Z: the last change, whichever it was. A Hide / Isolate step the Look has dropped is skipped. */
function undoLast() {
  if (cpTarget?.done) closeColourPicker();   // what is being picked is the last step
  while (undoHistory.length) {
    const h = undoHistory.pop();
    if (h === LOOK_STEP) { if (look.undo()) { applyVisibility(); return; } continue; }
    if (zoneSteps.has(h)) { undoZone(h); return; }
    if (areaSteps.has(h)) { undoArea(h); return; }
    if (clash.undo(h)) return;
    undoOwn(h);
    return;
  }
}

// ---------- Own parameters (ownparams.js; CONTEXT.md, Own parameter) ----------
// Made, filled in and managed in the details panel; Filter, Colour by and Quantities read them
// from each Element's row like any parameter. Values are kept by Element key and saved by Save file.
const ownParams = new OwnParams(savedParams);
let ownMode = null;          // the group shows: null, its fields; 'add', the form for a new one; 'manage'
let ownDirty = false;        // values or definitions changed since the page was opened or saved
let fileNames = new Set();   // the files' parameter and field names, without case: never an own parameter's
let ownRenamed = [];         // own parameters renamed because a file came with their name (for the files' note)
let ownShownKeys = [];       // the Elements the group was drawn for: a value typed goes to them
let ownNoteState = null;     // the line under the group: { text, error, label, act }
let ownNoteRun = null;       // what its button does
let ownLater = false;        // in a field's change on leaving it: draw the group once focus has moved
let ownDrawing = false, ownTimer = 0;
const foldName = (n) => String(n ?? '').trim().toLocaleLowerCase();
const takenByFile = (name) => fileNames.has(foldName(name));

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

/** One field: the value the selected elements share, or empty with "varies". */
function ownRow(def, i, keys) {
  const vals = keys.map((k) => ownParams.get(k, def.name));
  const varies = vals.some((v) => v !== vals[0]);
  const value = varies ? null : vals[0];
  const set = vals.filter((v) => v != null).length;
  const id = `own-${i}`;
  // nothing of their own: what they take from their Zone or their Element (CONTEXT.md, Own parameter)
  const from = value == null && !varies ? inheritedOwn(keys, def.name) : null;
  const fromText = from ? `${valueText(def, from.value)} · ${from.from}` : '';
  const ph = varies ? ' placeholder="varies"' : from ? ` placeholder="${esc(fromText)}"` : '';
  const text = (v) => esc(v == null ? '' : def.kind === 'number' ? formatNumber(v) : v);
  let field;
  if (def.kind === 'yesno') {
    const now = value == null ? '' : value ? 'yes' : 'no';
    field = `<select id="${id}" class="field own-in" data-orig="${now}"><option value="">${varies ? 'varies' : esc(fromText)}</option>` +
      `<option value="yes"${now === 'yes' ? ' selected' : ''}>Yes</option><option value="no"${now === 'no' ? ' selected' : ''}>No</option></select>`;
  } else if (def.kind === 'date') {
    const shown = value == null ? '' : esc(valueText(def, value));
    field = `<input id="${id}" class="field own-in" autocomplete="off" value="${shown}" data-orig="${shown}" placeholder="${varies ? 'varies' : from ? esc(fromText) : esc(dateFormat(def.format).id)}">` +
      calendar(def, id);
  } else {
    const list = def.kind === 'list' ? ` list="${id}-list"` : '';
    const mode = def.kind === 'number' ? ' inputmode="decimal"' : '';
    field = `<input id="${id}" class="field own-in"${list}${mode} autocomplete="off" value="${text(value)}" data-orig="${text(value)}"${ph}>` +
      (def.kind === 'list' ? `<datalist id="${id}-list">${def.list.map((v) => `<option value="${esc(v)}"></option>`).join('')}</datalist>` : '') +
      (def.kind === 'number' && def.unit ? `<span class="unit">${esc(def.unit)}</span>` : '');
  }
  const clear = set ? `<button type="button" class="icon own-clear" data-own-act="clear" title="Clear" aria-label="Clear ${esc(def.name)}${keys.length > 1 ? ` on ${set} elements` : ''}">×</button>` : '';
  field = field.replace(`id="${id}"`, `id="${id}" aria-label="${esc(def.name)}"`);
  const shared = value != null ? valueText(def, value) : from ? valueText(def, from.value) : '';
  return `<tr data-name="${esc(def.name)}"${from ? ' data-from=""' : ''}><th data-f="${esc(def.name)}" data-v="${esc(shared)}"${varies ? ' data-varies=""' : ''}>` +
    `<span class="own-name">${esc(def.name)}</span>${ACTS}</th><td><div class="own-f">${field}${clear}</div></td></tr>`;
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
  const focused = el.contains(document.activeElement) ? document.activeElement.id : '';
  ownDrawing = true;
  try { el.outerHTML = ownGroup(); } finally { ownDrawing = false; }
  if (focused) document.getElementById(focused)?.focus();
}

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
  if (t.value === t.dataset.orig) return;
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
  const raw = def.kind === 'yesno' ? ({ yes: true, no: false }[t.value] ?? null) : t.value;
  const r = ownParams.parse(name, raw);
  if (r.add != null) {
    t.dataset.orig = t.value;
    ownNote(`“${r.add}” is not in the list of ${def.name}.`, { label: 'Add it', act: 'add-value', run: () => setOwn(keys, def.name, r.add) });
    return;
  }
  if (r.error) { t.setAttribute('aria-invalid', 'true'); ownNote(`${def.name}: ${r.error}.`, null, true); return; }
  t.dataset.orig = t.value;
  setOwn(keys, def.name, r.value);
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
  say(`${step.text}.${more}`, { label: 'Undo', act: 'undo', run: () => {
    const at = undoHistory.indexOf(step);
    if (at >= 0) undoHistory.splice(at, 1);
    undoOwn(step);
  } });
}

/** Takes an own parameter change back. */
function undoOwn(step) {
  ownParams.undo(step);
  if (step.kind === 'rename') renameEverywhere(step.to, step.from);
  ownChanged(step.kind === 'values' ? step.before.map(([k]) => k) : null, step.kind !== 'values' || step.added != null);
  (stepSay.get(step) ?? ownNote)(`Undone: ${step.text}.`);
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
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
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
  if (go) { go.textContent = `Set on ${plural(n, 'element')}`; go.disabled = !n; }
  if (clear) { clear.textContent = `Clear on ${plural(n, 'element')}`; clear.disabled = !n; }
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
  const keys = matchingKeys();
  const say = (...a) => noteIn($('#fs-note'), ...a);
  const raw = def.kind === 'yesno' ? ({ yes: true, no: false }[input.value] ?? null) : input.value;
  if (raw == null || raw === '') { say('Give a value (or Clear).', null, true); input.focus(); return; }
  const r = ownParams.parse(def.name, raw);
  if (r.add != null) {
    say(`“${r.add}” is not in the list of ${def.name}.`, { label: 'Add it', run: () => setOwnOn(keys, def.name, r.add, say) });
    return;
  }
  if (r.error) { say(`${def.name}: ${r.error}.`, null, true); input.focus(); return; }
  setOwnOn(keys, def.name, r.value, say);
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
let importing = null;   // { name, plan, choices, done }
const isSheetFile = (f) => /\.(xlsx|csv)$/i.test(f.name);
$('#oi-input').addEventListener('change', (ev) => {
  const f = ev.target.files?.[0];
  ev.target.value = '';
  if (f) openImport(f);
});

// ---------- own parameters to another model: an Excel file (ownfile.js) ----------
/** The Elements, Parts and Areas in the scene, for the Values sheet. */
const sceneNow = () => [...elements, ...parts.byKey.values(), ...areaItems.all].map((e) => ({ key: e.key, id: e.d.id, uniqueId: e.d.uniqueId }));
/** What a table of values can name: Elements (by key and IDs), Parts, Areas and Zones by key only (a Part's IDs are its Element's). */
const sceneIndexNow = () => sceneIndex([...elements.map((e) => ({ key: e.key, id: e.d.id, uniqueId: e.d.uniqueId })),
  ...[...parts.byKey.keys(), ...areaItems.byKey.keys(), ...zones.list.map((z) => zoneKey(z.id))].map((key) => ({ key }))]);
/** The Zones for the Zones sheet, and a Zone's key by its name (any case) when a file names it. */
const zonesNow = () => zones.list.map((z) => ({ key: zoneKey(z.id), name: z.name }));
const zoneKeyOf = (name) => { const z = zones.list.find((x) => foldName(x.name) === foldName(name)); return z ? zoneKey(z.id) : null; };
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
  const sheets = paramsBook(ownParams, { title: frames.info.document ?? '', elements: sceneNow(), values, zones: zonesNow() });
  const name = `${fileBase()}_own parameters.xlsx`;
  saveFile(new Blob([xlsx({ sheets })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name);
  ownNote(`Exported ${plural(n, 'own parameter')}${k ? ` and the values of ${valuedWord(k)}` : ''} to ${name}.`);
}

function renderParamsImport() {
  const { plan, take, values, takeValues, done } = importing;
  let sum = `${plural(plan.defs.length, 'own parameter')} in the file.`;
  if (values) {
    sum += ` Values: ${plural(values.matched, 'row')} ${values.matched === 1 ? 'matches an element' : 'match elements'} of this model` +
      (values.notFound ? `, ${values.notFound} match none` : '') + (values.unclear ? `, ${values.unclear} unclear (an Element ID two files share)` : '') + '.';
    if (values.zones) {
      sum += ` Zones: ${plural(values.zones.matched, 'zone')} of this model by name` +
        (values.zones.notFound ? `, ${values.zones.notFound} not here` : '') + '.';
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
  ownDone(r.step, null, true, more, said);
}

async function openImport(file) {
  importing = null;
  importCard.hidden = false;
  $('#oi-file').textContent = file.name;
  $('#oi-body').innerHTML = `<p class="note">Reading ${esc(file.name)}…</p>`;
  let plan, params = null;
  try {
    const book = await readBook(file.name, new Uint8Array(await file.arrayBuffer()));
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
  } else importing = { name: file.name, plan, choices: plan.columns.map((c) => ({ ...c })), done: false };
  renderImport();
}

function renderImport() {
  if (importing.mode === 'params') { renderParamsImport(); return; }
  const { plan, choices, done } = importing;
  const m = plan.matched.length;
  let sum = `${plural(m, 'row')} ${m === 1 ? 'matches an element' : 'match elements'}.`;
  if (plan.notFound) sum += ` ${plural(plan.notFound, 'row')} ${plan.notFound === 1 ? 'matches' : 'match'} none.`;
  if (plan.unclear) sum += ` ${plural(plan.unclear, 'row')} ${plan.unclear === 1 ? 'has' : 'have'} an Element ID that more than one element has (two files): give ${plan.unclear === 1 ? 'it' : 'them'} a Unique ID.`;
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
      kind = `<span class="oi-why">${esc(KIND_LABELS[d.kind])}${d.unit ? `, ${esc(d.unit)}` : ''}${d.kind === 'date' ? `, ${esc(dateFormat(d.format).label)}` : ''}</span>`;
    } else kind = `<span class="oi-why">${esc(c.reason ?? '')}</span>`;
    const name = c.action === 'new' ? `<input class="field oi-name" value="${esc(c.name)}" maxlength="60" autocomplete="off" aria-label="Name of the new parameter">` : '';
    return `<tr data-i="${i}"><th scope="row">${esc(c.header)}</th><td><div class="oi-f">${into}${name}</div></td><td><div class="oi-f">${kind}</div></td><td class="n"><span class="oi-num">${c.values}</span><span class="oi-vl"> ${c.values === 1 ? 'value' : 'values'}</span></td></tr>`;
  }).join('');
  const n = choices.reduce((k, c) => k + (c.action === 'skip' ? 0 : c.values), 0);
  $('#oi-body').innerHTML = `<p class="oi-sum">${esc(sum)} Empty cells leave values as they are.</p>` +
    (choices.length
      ? `<div class="oi-scroll"><table class="oi-cols"><thead><tr><th>Column</th><th>Into</th><th>Kind</th><th class="n">Values</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : '<p class="note">The table has no other columns to take values from.</p>') +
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
  if (b.dataset.oi === 'close') { importCard.hidden = true; importing = null; return; }
  if (b.dataset.oi !== 'go' || !importing) return;
  if (importing.mode === 'params') { goParams(); return; }
  // the names typed but not yet left
  for (const el of importCard.querySelectorAll('.oi-name, .oi-unit')) {
    const c = importing.choices[Number(el.closest('tr[data-i]').dataset.i)];
    c[el.matches('.oi-name') ? 'name' : 'unit'] = el.value.trim();
  }
  const { plan, choices, name } = importing;
  const r = applyImport(plan, choices, ownParams, takenByFile, name);
  const said = (...a) => noteIn($('#oi-note'), ...a);
  let more = '';
  for (const c of r.columns) if (c.unread) more += ` ${plural(c.unread, 'value')} in ${c.name} could not be read: left out.`;
  for (const e of r.errors) more += ` ${e}.`;
  if (!r.step) {
    if (r.errors.length) { said(more.trim(), null, true); return; }
    importing.done = true;
    renderImport();
    said(`Nothing changed: the elements have these values already.${more}`);
    return;
  }
  importing.done = true;
  renderImport();
  ownDone(r.step, null, true, more, said);
});
$('#oi-close').addEventListener('click', () => { importCard.hidden = true; importing = null; });

/**
 * Values or definitions changed: the search text of the Elements with keys (all: null), the
 * names offered, what the filter matches, Colour by and Quantities, the group, the Save note.
 */
function ownChanged(keys = null, defsChanged = false) {
  ownDirty = true;
  for (const e of keys ? keys.map((k) => byKey.get(k)).filter(Boolean) : [...elements, ...areaItems.all]) e.text = searchText(e.d);
  if (layered.size || parts.byKey.size) layerOwn();   // a Zone's or an Element's value reaches its Parts
  if (defsChanged) { refreshFilterData(); if (!setForm.hidden) renderSetForm(); }
  if (filterActive(filter)) applyFilter();
  if (colourField()) applyColour();
  renderQtoSoon();
  renderOwn();
  renderViews();
}

/** A new name for an own parameter in what uses it: the filter, Colour by, Quantities, saved views. */
function renameEverywhere(from, to) {
  renameIn({ filter, colour, qto }, from, to);
  for (const v of views.list) if (renameIn(v.state, from, to)) views.dirty = true;
  const picked = Object.keys(customColours).find((k) => foldName(k) === foldName(from));
  if (picked) { customColours[to] = customColours[picked]; delete customColours[picked]; rememberColours(); }
  const see = Object.keys(customTransparency).find((k) => foldName(k) === foldName(from));
  if (see) { customTransparency[to] = customTransparency[see]; delete customTransparency[see]; rememberTransparency(); }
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
  if (!def) return {};
  return { order: def.kind === 'list' ? def.list : def.kind === 'yesno' ? ['Yes', 'No'] : null, dates: def.kind === 'date' ? dateScale(def) : null };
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
  const filtered = active ? [...elements, ...areaItems.all] : [];
  $('#vis-text').textContent = [
    look.focused && 'Clash: the rest transparent',
    active && `Filter: ${filtered.filter((e) => e.match).length} of ${filtered.length}`,
    colour.scheme && `Colour: ${resolveName(colour.field.trim())}`,
    v.isolated != null && `Isolated: ${n(v.isolated)}`,
    h && `Hidden: ${n(h)}`,
    look.ghostCube && v.offOnly && `Transparent: ${n(v.offOnly)}`,
    cuts.count && `Cuts: ${cuts.count}`,
  ].filter(Boolean).join(' · ');
  $('#vis-cuts').hidden = !cuts.count;
  $('#vis-clash').hidden = !look.focused;
  $('#vis-ghost').setAttribute('aria-pressed', String(look.ghostCube));
  $('#vis-all').hidden = !handMade;
  $('#vis-undo').hidden = !handMade && !v.undo;
  $('#vis-undo').disabled = !v.undo;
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
 * Properties (on the right; at the bottom on phones) and the panel on the left (PCs, when the bar
 * fits between them), each where it reaches down near y (the point's height: the bar goes above
 * it), and Quantities.
 */
function freeArea(y = -Infinity) {
  const W = viewport.clientWidth, H = viewport.clientHeight, g = 8, v = viewport.getBoundingClientRect();
  const a = { l: g, t: g, r: W - g, b: H - g };
  const near = (r) => y + v.top - (pickSize?.h ?? 0) - 24 < r.bottom;   // the bar, above the point, could meet it
  if (!panel.hidden) {
    const p = panel.getBoundingClientRect();
    if (p.left - v.left > W * 0.3) { if (near(p)) a.r = Math.min(a.r, p.left - v.left - g); } else a.b = Math.min(a.b, p.top - v.top - g);
  }
  if (innerWidth > 640 && document.body.classList.contains('docked')) {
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
  const a = freeArea(y);
  const front = pickNdc.z < 1;
  const inside = front && x >= a.l && x <= a.r && y >= a.t && y <= a.b;
  pickDot.style.visibility = inside ? '' : 'hidden';
  const v = viewport.getBoundingClientRect();   // the dot and the bar are on the page; x, y from the view's corner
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
  // under the button, or above it when there is no room below
  const r = opener.closest('.pk-act, .split').getBoundingClientRect();
  const mw = pickMenu.offsetWidth, mh = pickMenu.offsetHeight, W = innerWidth, H = innerHeight;
  const left = Math.max(8, Math.min(r.left, W - mw - 8));
  const top = r.bottom + 6 + mh <= H - 8 ? r.bottom + 6 : Math.max(8, r.top - 6 - mh);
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
    `<span class="cat">${esc(e.d.category)}</span><span class="nm">${esc(e.d.type || e.d.family || '')}${e.part ? ` · ${esc(e.d.zone || NO_ZONE)}` : e.area ? ` · ${esc(U.area(e.m.net))}${e.split ? ` · ${esc(e.d.zone || NO_ZONE)}` : ''}` : ''}</span>` +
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

function buildFacets() {
  const host = $('#f-facets');
  host.innerHTML = '';
  for (const f of FACETS) {
    if (f.key === 'file' && models.length < 2) continue;
    if (f.key === 'zone' && !zones.list.length) continue;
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
  if (!zones.list.length) names.delete('Zone');
  if (!elements.some((e) => e.d.volumeSource)) names.delete('Volume source');
  for (const e of [...elements, ...areaItems.all]) {
    for (const k of Object.keys(e.d.params ?? {})) names.add(k);
    for (const k of Object.keys(e.d.typeParams ?? {})) names.add(k);
  }
  // an own parameter may not take a file's name (every field counts, shown here or not)
  fileNames = new Set([...names, ...Object.keys(FIELDS)].map(foldName));
  for (const def of ownParams.defs) names.add(def.name);
  const sorted = [...names].sort((a, b) => a.localeCompare(b));
  canonicalName.clear();
  for (const n of sorted) if (!canonicalName.has(n.toLocaleLowerCase())) canonicalName.set(n.toLocaleLowerCase(), n);
  $('#f-names').innerHTML = sorted.map((n) => `<option value="${esc(n)}"></option>`).join('');

  listOrder = [...allItems()].sort((a, b) =>
    String(a.d.category).localeCompare(String(b.d.category)) ||
    String(a.d.type ?? '').localeCompare(String(b.d.type ?? ''), undefined, { numeric: true }) ||
    (typeof a.d.id === 'number' && typeof b.d.id === 'number' ? a.d.id - b.d.id : String(a.d.id).localeCompare(String(b.d.id))) ||
    // an Element's Parts after it, by Zone
    !!a.part - !!b.part || String(a.d.zone ?? '').localeCompare(String(b.d.zone ?? ''), undefined, { numeric: true }));
  buildFacets();
  for (const det of document.querySelectorAll('#f-facets details')) det.sync();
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
  areas: (open) => {
    if (open) { clickModes.start(areaMode); return; }
    clickModes.end(areaMode);
    if (zoneForm?.area) clickModes.end(sketchMode);
  },
  qto: (open) => qtoOpened(open),
};
function setPanel(button, section, open) {
  const was = !section.hidden;
  section.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  if (was !== open) PANEL_HOOKS[section.id]?.(open);
}
function togglePanel(button, section, open = section.hidden) {
  // one tool panel at a time in the dock (Quantities, along the bottom, apart); phones: one of any
  if (open) {
    const phone = matchMedia('(max-width: 640px)').matches;
    for (const b of document.querySelectorAll('.tool[aria-controls]')) {
      if (b === button) continue;
      const other = document.getElementById(b.getAttribute('aria-controls'));
      if (other && (phone || (other.parentElement === section.parentElement && other !== qtoEl))) setPanel(b, other, false);
    }
  }
  setPanel(button, section, open);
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

/** Degrees with up to two decimals, for the box's turn field. */
const degrees = (a) => Math.round(THREE.MathUtils.radToDeg(a) * 100) / 100;

let cutsKey = '', cutsBefore = 0;
function renderCuts() {
  invalidate(2);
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
    list.innerHTML = cuts.items.map((item, n) =>
      `<li data-id="${item.id}"><span class="cl">Cut ${n + 1}</span>` +
      `<input type="range" min="${-range}" max="${range}" step="0.01" value="${item.offset}" aria-label="Move cut ${n + 1}">` +
      `<output></output><button type="button" class="ghost" data-a="flip" title="Keep the other side">Flip</button>` +
      `<button type="button" class="icon" data-a="remove" title="Remove this cut" aria-label="Remove cut ${n + 1}">×</button></li>`).join('') +
      (cuts.box ? '<li data-id="box"><span class="cl">Box</span>' +
        '<label class="turn" title="Turn the box about the vertical, anticlockwise seen from above. Or drag the round arrow on its top corner; the straight arrows resize it: a side dragged goes to a corner or a face square to it under the pointer, or a zone\'s side, when it comes near (Shift: freely); an arrow clicked asks how far to move its side.">' +
        `${ICONS.turn}<input type="number" step="1" min="-180" max="180" aria-label="Turn the section box, degrees"><span>°</span></label>` +
        '<button type="button" class="ghost" data-a="fit">Zoom to</button>' +
        '<button type="button" class="icon" data-a="remove" title="Remove the section box" aria-label="Remove the section box">×</button></li>' : '');
  }
  for (const item of cuts.items) {
    const li = list.querySelector(`li[data-id="${item.id}"]`);
    const input = li.querySelector('input');
    if (document.activeElement !== input) input.value = String(item.offset);
    li.querySelector('output').textContent = `${item.offset >= 0 ? '+' : '−'}${U.len(Math.abs(item.offset))}`;
  }
  if (cuts.box) {
    const turn = list.querySelector('li[data-id="box"] input');
    if (document.activeElement !== turn) turn.value = String(degrees(cuts.box.angle));
  }
  $('#cut-count').textContent = n ? `${n}` : '';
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
  point: 'Click a point for its coordinates: survey (East, North) when the model has them, else Revit internal.',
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
 *   and curved faces don't end them early. A second ray just above the face (LASER_LIFT) stops
 *   each one sooner at another element standing in the way, as a laser on the surface would (a
 *   wall on a footing): to the element's own edges only where nothing stands on it, so with it
 *   isolated, all the way. Shown as one total each: length, width or height.
 * - through the element: its thickness there;
 * - straight out: the clear distance to the next surface in front.
 */
/**
 * The laser runs with the model put back as built (no explode offsets): what it hits and how
 * far, then as when nothing is exploded. Only the clicked copy moves; what is drawn (the
 * batches) stays exploded.
 */
function laser(s) {
  frames.asBuilt(elements, () => laserAsBuilt(s));
}

/** The laser, in the model as built (see laser): s is the clicked surface, where it is drawn. */
function laserAsBuilt(s) {
  const P = frames.built(s.e, s.hit);   // the clicked point, as built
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
  const cast = (from, dir, other = null) => {
    raycaster.set(from, dir);
    raycaster.far = modelRadius * 8;
    const h = firstHit(1e-4, other);
    raycaster.far = Infinity;
    return h;
  };
  const lifted = P.clone().addScaledVector(n, LASER_LIFT);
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
      const way = dir.clone().multiplyScalar(sign);
      const h = cast(Q, way);
      half[sign] = h ? h.distance : null;
      // another element in the way before the edge: the laser stops at it
      const block = h ? cast(lifted, way, s.e) : null;
      if (block && block.distance < h.distance) half[sign] = block.distance;
      end[sign] = h ? anchorAt(P.clone().addScaledVector(way, half[sign]), s.e) : origin;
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
const colour = { field: '', kind: 'auto', scheme: null, byMesh: false, tones: {}, alphas: {} };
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
const pickedTransparency = () => customTransparency[colourField()] ?? {};
/** Legend row i's transparency in percent (0: solid). */
const transparencyOf = (i) => pickedTransparency()[colour.scheme?.entries[i]?.label] ?? 0;
/** A colour or a transparency picked for the parameter coloured by: Reset colours shows. */
const anyPicked = () => Object.keys(pickedColours()).length > 0 || Object.keys(pickedTransparency()).length > 0;
/** A legend row's colour as its swatch shows it ('#rrggbb'). */
const toneHex = (en) => cleanHex(colour.tones[en.tone]) || '#a0a0a0';
/** What a legend swatch is called, for screen readers. */
const swatchLabel = (label, t) => `Colour of ${label}${t ? `, ${t} % transparent` : ''}`;

/** How solid each tone in use is (1 - its transparency): only the see-through ones. */
function buildAlphas() {
  const out = {};
  const s = colour.scheme;
  if (!s) return out;
  const picked = pickedTransparency();
  for (const en of s.entries) if (picked[en.label]) out[en.tone] = 1 - picked[en.label] / 100;
  return out;
}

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
  if (sw) sw.style.background = swatchBackground(c, transparencyOf(i));
  // the open picker follows, except the code box being typed in
  if (cpTarget?.entry === i) syncPicker(document.activeElement?.closest?.('#cpick .field') ?? null);
  recolourSoon();
}

/** A transparency picked in the legend for entry i, in percent (0: solid): shown at once, remembered. */
function pickTransparency(i, value) {
  const en = colour.scheme?.entries[i];
  if (!en) return;
  const t = cleanTransparency(value);
  const field = colourField();
  const map = (customTransparency[field] ??= {});
  if (t) map[en.label] = t; else delete map[en.label];
  if (!Object.keys(map).length) delete customTransparency[field];
  rememberTransparency();
  if (t) colour.alphas[en.tone] = 1 - t / 100; else delete colour.alphas[en.tone];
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
/** An Element's meshes, and a drawing's lines and points: what has a material. */
const pieces = (e) => (e.lines ? [...e.meshes, ...e.lines] : e.meshes);

/**
 * Each element's and Part's colour (or none) for Colour by, as it is set now. The legend counts
 * what Quantities count (countedItems): a piece once, a cut Element or its Parts.
 */
function colourElements() {
  const name = colour.field.trim() ? resolveName(colour.field.trim()) : '';
  meshTone.clear();
  if (!name) {
    colour.scheme = null;
    for (const e of allItems()) { e.tone = null; e.colourEntries = null; }
  } else {
    colour.byMesh = name === 'Material';
    const keyOf = (e) => (colour.byMesh ? [...new Set(pieces(e).map(meshMaterialName))] : valueKey(fieldValue(e.d, name)));
    const s = colourScheme(countedItems().map(keyOf), colour.kind, undefined, ownColourOpts(name));
    colour.scheme = s;
    // a value only what is not counted has (a cut Element's, Show Parts) is grey
    const toneAt = (i) => (i >= 0 ? s.entries[i].tone : 'none');
    for (const e of allItems()) {
      if (colour.byMesh) {
        for (const m of pieces(e)) meshTone.set(m, toneAt(s.entryOf(meshMaterialName(m))));
        e.tone = null;
        e.colourEntries = [...new Set(keyOf(e).map((k) => s.entryOf(k)))].filter((i) => i >= 0);
      } else {
        const idx = s.entryOf(keyOf(e));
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
  for (const e of sceneItems()) if (!look.handHidden(e)) for (const i of e.colourEntries ?? []) on[i] = true;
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
  const top = r.bottom + 6 + h <= H - 8 ? r.bottom + 6 : Math.max(8, Math.min(r.top - 6 - h, H - h - 8));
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
  const key = field.toLocaleLowerCase();
  const i = filter.rules.findIndex((r) => r.name.trim().toLocaleLowerCase() === key && (r.op === 'eq' || r.op === 'hasnot' || r.op === 'has'));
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
  markedKey: null,           // the row whose elements are highlighted
};
const QTO_ACTS =
  `<button type="button" data-a="isolate" title="Isolate these elements" aria-label="Isolate these elements">${ICONS.isolate}</button>` +
  `<button type="button" data-a="hide" title="Hide these elements" aria-label="Hide these elements">${ICONS.hide}</button>`;

// remembered per model in this browser (columns, grouping, height)
const qtoStore = () => `rte-qto:${frames.info.document ?? ''}`;
function saveQto() {
  try { localStorage.setItem(qtoStore(), JSON.stringify({ spec: qto.spec, scope: qto.scope, height: qto.height })); } catch { /* not remembered */ }
}
function loadQto() {
  try {
    const s = JSON.parse(localStorage.getItem(qtoStore()) ?? 'null');
    const spec = qtoSpec(s?.spec);   // saved before Count could move: Count first
    if (!spec) return false;
    qto.spec = spec;
    qto.scope = s.scope === 'all' ? 'all' : 'visible';
    qto.height = Number(s.height) || null;
    return true;
  } catch { return false; }
}

/** What Quantities count, of what is there: the elements, the Areas, or both (spec.of; the choice shows only with Areas). */
const qtoOf = () => (areaItems.size ? qto.spec.of ?? 'both' : 'both');
const qtoCounted = () => { const of = qtoOf(); return of === 'both' ? countedItems() : countedItems().filter((e) => !!e.area === (of === 'areas')); };
const inQto = (e) => qto.scope === 'all' || look.of(e) === 'shown';
const rowKey = (r) => `${r.kind}|${JSON.stringify(r.keys)}`;
function renderQtoSoon() { if (!qtoEl.hidden) renderQto(); }

function qtoCell(v, h) {
  const cls = [h.numeric ? 'num' : '', v === VARIES ? 'vary' : '', v === NONE && h.kind === 'key' ? 'none' : ''].filter(Boolean).join(' ');
  return `<td${cls ? ` class="${cls}"` : ''}>${esc(cellText(v, h))}</td>`;
}

function renderQto() {
  if (qtoEl.hidden) return;
  const counted = qtoCounted(), word = piecesWord(qtoOf());
  qto.items = counted.filter(inQto);
  const t = buildQto(qto.items.map((e) => e.d), qto.spec, { resolve: resolveName, convert: U.columnIn });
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
      : h?.mixedUnits ? '<span class="q-warn" title="The values have different units, so they are not added up">mixed units</span>' : '';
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
  for (const e of list) marked.add(e);
  qto.markedKey = key;
  highlight();
  markQtoRows();
  const box = new THREE.Box3();
  for (const e of list) if (look.of(e) === 'shown') box.union(drawnBox(e));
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

/**
 * Add to Quantities from a property row: a number becomes a column (its sum), anything else a
 * grouping. There already: the table is only opened.
 */
function addToQto(field) {
  const name = resolveName(field);
  const def = ownParams.def(name);
  const numeric = def ? def.kind === 'number' : describeColumn([...elements, ...areaItems.all].map((e) => e.d), name).numeric;
  const same = (n) => resolveName(n).toLocaleLowerCase() === name.toLocaleLowerCase();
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
  else { clearMarks(); $('#q-fform').hidden = true; }
}

function setQtoHeight(h) {
  qto.height = Math.round(Math.max(150, Math.min(innerHeight - 120, h)));
  qtoEl.style.height = `${qto.height}px`;
}

/** Lines above the table in the Excel file: what was counted, from which model. */
function qtoMeta() {
  const n = qto.items.length, of = qtoCounted().length, what = piecesWord(qtoOf());
  const which = qto.scope === 'all' ? `All ${n} ${what} in the file`
    : n === of ? `All ${n} ${what}` : `${n} of ${of}: the ${what} shown in the viewer (filter, hide and isolate applied)`;
  const meta = [
    ['Model', frames.info.document ?? ''], ['Revit view', frames.info.view ?? ''], ['Exported from Revit', frames.info.exportedAt ?? ''],
    ['Table made', new Date().toLocaleString()], ['Elements', which],
    ['Grouped by', qto.spec.groupBy.map(resolveName).join(', ') || '(not grouped)'],
  ];
  const formulas = qto.spec.columns.filter((c) => c.formula != null);
  if (formulas.length) meta.push(['Formulas', formulas.map((c) => `${c.name} = ${c.formula}`).join('; ')]);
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

function setupQto() {
  if (!loadQto()) {
    const known = (n) => canonicalName.has(n.toLocaleLowerCase());
    const cols = ['Volume', 'Area'].filter(known).map((name) => ({ name: resolveName(name), agg: 'sum' }));
    qto.spec.columns = [countColumn(), ...(cols.length ? cols : [{ name: 'Volume (m³)', agg: 'sum' }])];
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
    const sheet = toSheet(qto.table, `Quantities – ${frames.info.document ?? 'model'}`, qtoMeta());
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
const fileBase = () => `${frames.info.document ?? 'model'}_${frames.info.view ?? 'view'}`.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_');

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
 * moved), so such a page is written as the exporter wrote it.
 */
function modelsMeta() {
  const plain = models.length === 1 && models[0].info === frames.info && !isMoved(models[0]) && !models[0].placement;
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
const viewState = new ViewState([{ name: 'clash', save: () => clash.feature.save(), set: (s) => clash.feature.set(s), show: (s) => clash.feature.show(s), describe: (s) => clash.feature.describe(s) }, ...viewFeatures({
  camera, controls, explode, filter, facets: FACETS, look, colour, cuts, qto, models, axes, byKey,
  fly: flyTo,
  fitAll: (animate) => fit(model, animate),
  resultMode: { get: () => resultMode, set: (m) => { resultMode = m; } },
  pickedColours: { get: pickedColours, set: (c) => { customColours[colourField()] = cleanColours(c); } },
  pickedTransparency: { get: pickedTransparency, set: (t) => { customTransparency[colourField()] = cleanTransparencies(t); } },
  measure: () => measure,
  measuresShown,
  qtoOpen: { get: () => !qtoEl.hidden, set: (open) => togglePanel($('#tb-qto'), qtoEl, open) },
  grid: { get: () => gridOn, set: showGrid },
  // Parts visibility, in a scene with Zones
  parts: { get: () => (zones.list.length ? zones.show : null), set: (mode) => setShow(mode, false) },
  // the current one last: it is current again when the view is shown
  selection: {
    get: () => (selection.current ? [...selection.all.filter((e) => e !== selection.current), selection.current] : []),
    set: (list) => { if (selection.set(list)) selectionChanged(); },
  },
})], { draw: drawView });

/** The measurements were replaced: a half-made one ends, the list shows them. */
function measuresShown() {
  if (mState.first) { mState.first = null; measure.preview(null); syncMeasure(); }
  renderMeasures();
}

/** After a view was taken (viewstate.js): its panels show it, and the scene is drawn once. changed: the features it set. */
function drawView(changed, { animate }) {
  if (changed.has('filter')) {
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
  else if (views.savedAt) note.textContent = `Saved at ${views.savedAt}. The file opens as you left it, with these views.`;
  else note.textContent = 'Save file writes a copy of this page that opens as you leave it now: the same view, filter, colours, cuts and measurements, with the views listed here.';
  $('#v-file').disabled = views.saving;
  $('#tb-save').disabled = views.saving;
}

function saveView(name) {
  const label = name.trim() || `View ${views.list.length + 1}`;
  const i = views.list.findIndex((v) => v.name === label);
  const v = { name: label, state: viewState.capture() };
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
      version: VIEW_VERSION, savedAt: new Date().toISOString(), start: viewState.capture(),
      views: views.list.map((v) => ({ ...v, state: viewState.only(v.state, present) })),
    };
    const list = [];
    for (const r of models) list.push({ key: r.key, base64: await base64Of(await r.packed) });
    const meta = modelsMeta();
    // own parameters: the values of the elements in the scene
    const params = ownParams.save(new Set([...byKey.keys(), ...zones.list.map((z) => zoneKey(z.id)), ...areas.list.flatMap(areaKeys)]));
    const blob = new Blob(pageParts(pageSource, data, meta ? list : list[0].base64, { meta, params, zones: zones.list.length ? zones.save() : null, areas: areas.save(present, zones.list.map((z) => z.id)), clashes: clash.save() }), { type: 'text/html' });
    if (handle) {
      const w = await handle.createWritable();
      await w.write(blob);
      await w.close();
    } else {
      saveFile(blob, name);
    }
    views.dirty = false;
    ownDirty = false;
    zonesDirty = false;
    areasDirty = false;
    clashesDirty = false;
    views.savedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch (err) {
    console.error(err);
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
    if (!views.dirty && !ownDirty && !zonesDirty && !areasDirty && !clashesDirty) return;
    ev.preventDefault();
    ev.returnValue = '';
  });
  if (!pageSource) { $('#v-file').hidden = true; $('#tb-save').hidden = true; }
  renderViews();
  // the file opens as it was left, with its views listed
  if (saved?.start) viewState.apply(saved.start, { animate: false });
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
const areas = new Areas(savedAreas);     // Areas (areas.js), and those in the scene: below setupZones
const areaItems = new AreaItems();
areaItems.around = { list: () => elements, now: () => models.map((r) => `${r.root.uuid} ${r.root.matrixWorld.elements}`).join() };
areaItems.zonesOf = (e, c) => zones.list.filter((z) => !z.only || z.only.includes(e.key))
  .map((z) => ({ id: z.id, cells: zoneCells(z).map((cell) => cell.map(({ n, d }) => ({ n, d: d - n[0] * c.x - n[1] * c.y - n[2] * c.z }))) }));
const areaSteps = new WeakSet();
// the Clashes card (clashpanel.js; CONTEXT.md: Clash check, Clash): what it needs of the rest
const clash = clashPanel({
  esc, noteIn, overlay, marks, camera, controls, elements, models, byKey, look, selection, nameOf: elementName, resolveName, isPhone,
  select: (e) => select(e.obj),
  unselect: () => { if (selection.clear()) selectionChanged(); },
  filterNow: () => (filterActive(filter) ? viewState.features.find((f) => f.name === 'filter').save().filter : null),
  handHidden: () => { const v = look.summary(); return v.hidden + v.off > 0 || v.isolated != null || models.some((r) => r.hidden); },
  survey: (at) => { const own = frames.own(new THREE.Vector3(...at)); return frames.surveyOf(own) ?? own; },
  free: () => {
    const a = freeArea(), r = viewport.getBoundingClientRect(), [W, H] = [r.width, r.height];
    if (isPhone()) a.t = Math.max(a.t, Math.min(a.b - 120, $('#side').getBoundingClientRect().bottom - r.top + 8));   // under the card
    return { x: (a.l + a.r) / W - 1, y: 1 - (a.t + a.b) / H, w: (a.r - a.l) / W, h: (a.b - a.t) / H };
  },
  fly: flyTo,
  apply: () => applyVisibility(),
  unexplode: () => {
    if (!(explode.f > 0)) return;
    explode.f = 0;
    $('#explode-amount').value = '0';
    $('#explode-value').textContent = '0%';
    updateExplode(false);
  },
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
let recutting = Promise.resolve();   // the cutting under way
let zoneForm = null;                 // the form under the + buttons: { kind: 'heights' | 'split' | 'sketch', ... }
                                     // split: { a, b } the two points, or { axis: { key, plan } } along an axis
let zoneShown = null;                // the Zone whose outline is drawn: its id
let zoneOutline = null;
// The labels, one for each Zone: { id, el, spots: [{ x, at }], size }: where it may go as built
// (at), each with the Part or Element it goes with (x), the first of them shown taken: a sketched
// Zone's in its piece, on the face drawn on; another kind's on top of each of its Parts and
// Elements, the largest in plan first. size: its [width, height] on screen, once shown.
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
/** What Quantities and Colour by count: each piece once (Show Both: the Parts, not the Elements they cut), and the Areas. */
const countedItems = () => {
  const list = parts.byKey.size && zones.show !== 'original' ? [...elements.filter((e) => !e.parts), ...parts.byKey.values()] : elements;
  return areaItems.size ? [...list, ...areaItems.all] : list;
};
/** What those are called; of: 'elements' or 'areas' when only they are meant. */
const piecesWord = (of = 'both') => {
  if (of === 'areas') return 'areas';
  const words = parts.byKey.size && zones.show !== 'original' ? ['elements', 'parts'] : ['elements'];
  if (areaItems.size && of === 'both') words.push('areas');
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0];
};

// ---------- own values on Parts and Zones (CONTEXT.md, Own parameter) ----------
// A Zone's values are kept by zoneKey(id). What a Part shows: its own, else its Zone's, else its
// Element's; an Element wholly in a Zone: its own, else the Zone's (d.own, what Filter, Colour by
// and Quantities read). A cut Element shows only its own.
const zoneKey = (id) => `zone:${id}`;
let layered = new Set();   // what shows values it takes from a Zone or an Element
/** The key of all of a split Area, for one of its pieces: values set on it before it was split are its pieces' too. */
const wholeKey = (a) => areaKey({ on: a.of.key, id: a.id });
let panelZone = null;      // the Zone whose values the details panel shows, or null
function layerOwn() {
  const now = new Set();
  const take = (x, rows) => { x.d.own = Object.assign({}, ...rows); x.text = searchText(x.d); now.add(x); };
  for (const p of parts.byKey.values()) take(p, [ownParams.row(p.of.key), p.zone ? ownParams.row(zoneKey(p.zone)) : {}, ownParams.row(p.key)]);
  for (const e of elements) if (e.zone) take(e, [ownParams.row(zoneKey(e.zone)), ownParams.row(e.key)]);
  for (const a of areaItems.all) if (a.split) take(a, [ownParams.row(wholeKey(a)), ownParams.row(a.key)]);
  for (const x of layered) if (!now.has(x) && !x.part) { x.d.own = ownParams.row(x.key); x.text = searchText(x.d); }
  layered = now;
}

/** What the items with these keys take for name, when they all take the same: { value, from: 'from Zone 1' }, or null. */
function inheritedOwn(keys, name) {
  let out = null;
  for (const k of keys) {
    const x = byKey.get(k);
    let v = null, from = null;
    if (x?.zone) { v = ownParams.get(zoneKey(x.zone), name); from = zones.get(x.zone)?.name; }
    if (v == null && x?.part) { v = ownParams.get(x.of.key, name); from = 'its element'; }
    if (x?.split) { v = ownParams.get(wholeKey(x), name); from = `all of ${areaName(x)}`; }
    if (v == null) return null;
    if (out && (out.value !== v || out.from !== `from ${from}`)) return null;
    out = { value: v, from: `from ${from}` };
  }
  return out;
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
    <p class="note z-panel-what">${esc(zoneWhat(z))}. Its parts take these values when they have none of their own, and so do the elements wholly in it.</p>
    ${ownGroup()}
    </div>`;
  panel.hidden = false;
  ownShownKeys = ownKeys();
  sheetOpened();
  $('#close').onclick = () => closeZonePanel();
}
function closeZonePanel() {
  ownBeforePanel();
  panelZone = null;
  if (selection.current) showPanel(selection.current.obj); else hidePanel();
}

/**
 * Cuts the Elements by the Zones again, then draws. One cutting at a time: a change made while
 * one runs is cut after it. status(text): where its progress is written.
 */
function recut({ status = null } = {}) {
  recutting = recutting.then(async () => {
    cutting = true;
    const busy = $('#z-busy');
    const say = status ?? ((t) => { busy.hidden = false; busy.textContent = t; });
    const r = await parts.update(zones.list, elements, {
      pause: () => new Promise((res) => setTimeout(res)),
      progress: (n, of) => say(`Cutting the elements into parts… ${Math.round((100 * n) / of)}%`),
    });
    if (r.gone.length) {
      const gone = new Set(r.gone);
      for (const p of r.gone) { byObject.delete(p.obj); byKey.delete(p.key); }
      look.remove(r.gone);
      if (selection.keep((x) => !gone.has(x))) selectionChanged();
    }
    for (const p of r.made) { byObject.set(p.obj, p); byKey.set(p.key, p); }
    if (r.meshesOut.length) batches.remove(r.meshesOut);
    if (r.meshesIn.length) batches.build(r.meshesIn);
    cutting = false;
    placeAreas();   // on the Parts as they are cut now
    look.setParts([...parts.all, ...areaItems.all]);
    // Filter, Colour by and Quantities read the Parts and the Zones' names (partscene.js)
    layerOwn();
    for (const e of elements) if (!layered.has(e)) e.text = searchText(e.d);
    refreshFilterData();
    countMatches();
    if (colourField()) { colourElements(); renderLegend(); }
    renderQtoSoon();
    busy.hidden = true;
    renderZones();
    renderAreas();
    applyVisibility();
    if (selection.current) showPanel(selection.current.obj);   // a renamed Zone, a Part's new share
    invalidate(2);
  }).catch((err) => {
    console.error(err);
    cutting = false;
    $('#z-busy').hidden = true;
    zoneNote(`Could not cut the elements: ${err?.message ?? err}`, null, true);
  });
  return recutting;
}

/** Shows the Parts, the original Elements or both. draw: false when a View draws afterwards. */
function setShow(mode, draw = true) {
  if (!zones.setShow(mode)) return false;
  for (const b of document.querySelectorAll('#z-show button')) b.setAttribute('aria-pressed', String(b.dataset.show === zones.show));
  // what is in the scene and what is counted changed
  refreshFilterData();
  countMatches();
  if (colourField()) { colourElements(); renderLegend(); }
  renderQtoSoon();
  if (draw) applyVisibility();
  return true;
}

// ---------- the note under the list, with Undo ----------
const zoneNote = (text, button = null, error = false) => noteIn($(zoneForm?.area ? '#a-note' : '#z-note'), text, button, error);

/** After a change: into the Undo history, a note with Undo, cut again. */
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
  recut();
}

function undoZone(step) {
  zones.undo(step);
  zonesDirty = true;
  renderViews();
  zoneNote(`Undone: ${step.text}.`);
  recut();
}

// ---------- heights as shown (Survey, or the scene File's own) and Scene y ----------
function heightShown(y) {
  const own = frames.own(new THREE.Vector3(0, y, 0));
  return (frames.surveyOf(own) ?? own)[2];
}
const sceneY = (h) => { const a = heightShown(0), b = heightShown(1); return (h - a) / (b - a); };
/** A height as shown, in the length unit, for a field and the list: "12.500" (no digit grouping). */
const heightText = (y) => U.inUnit('length', heightShown(y)).toFixed(U.units.length.decimals);

/** The Element keys of the Selection (a Part, an Area: its Element's). */
const selectedKeys = () => [...new Set(selection.all.map((x) => (x.of ?? x).key))];

/** Shown (not Hidden, not a Ghost): the Element, or one of its Parts. */
const elementShown = (e) => look.of(e) === 'shown' || !!e.parts?.some((p) => look.of(p) === 'shown');

/**
 * What the Zones of the form that is open can divide (CONTEXT.md, Zone), a row of it to choose from
 * before Finish: [{ id, label, title, keys: the Elements (null: every one they cross; undefined: as
 * they are, a sketch edited), what: those in words, or null for every one }].
 */
function cutChoices(f) {
  const out = [], add = (id, label, keys, what, title) => out.push({ id, label, keys, what, title });
  const own = f?.edit ? [...new Set(zones.list.filter((z) => z.sketch === f.edit).map((z) => JSON.stringify(z.only)))] : [];
  if (f?.edit && !['null', JSON.stringify([f.e?.key])].includes(own.join())) {
    const only = own.length === 1 ? JSON.parse(own[0]) : null;
    add('kept', only ? `As now (${only.length})` : 'As now', undefined, only ? `their ${plural(only.length, 'element')}` : 'what each does now', 'The elements they divide now');
  }
  if (f?.kind === 'sketch' && f.e) add('one', 'This element', [f.e.key], 'the element drawn on', 'Only the element drawn on');
  const keys = selectedKeys();
  add('sel', `Selected (${keys.length})`, keys, `the ${plural(keys.length, 'selected element')}`,
    f?.kind === 'sketch' ? 'Only the elements selected: click more of them with + Select more' : 'Only the elements selected: click them in the model, Ctrl+click for more');
  const shown = elements.filter(elementShown);
  if (shown.length < elements.length) add('shown', `Shown (${shown.length})`, shown.map((e) => e.key), `the ${plural(shown.length, 'element')} shown`, 'Only what the filter, Hide and Isolate leave shown now');
  add('all', 'All', null, null, 'Every element they cross, in all files');
  return out;
}

/** The one chosen; until one is: the Selection's; else, when the filter, Hide, Isolate or a File switched off leaves some out, those shown; else the Element drawn on, or all. A sketch edited: as it is. */
function cutNow(f, choices = cutChoices(f)) {
  const is = (id) => choices.find((c) => c.id === id);
  if (f?.cuts && is(f.cuts)) return is(f.cuts);
  if (f?.edit) return is('kept') ?? (f.e && zones.list.find((z) => z.sketch === f.edit)?.only ? is('one') : is('all'));
  return (selection.size ? is('sel') : is('shown') ?? is('one')) ?? is('all');
}

/** The row of the form that chooses it. */
function cutRow(f) {
  const choices = cutChoices(f), now = cutNow(f, choices);
  return '<div class="ctl-row z-cut"><span>Cuts</span><div class="seg" role="group" aria-label="Which elements are cut">' +
    choices.map((c) => `<button type="button" data-cut="${c.id}" aria-pressed="${c === now}" title="${esc(c.title)}">${esc(c.label)}</button>`).join('') + '</div>' +
    (f.kind === 'sketch' && now.id === 'sel' ? `<button type="button" class="ghost" data-za="pick-cut" aria-pressed="${!!f.picking}">${f.picking ? 'Done' : '+ Select more'}</button>` : '') + '</div>' +
    (f.picking ? '<p class="note">Click elements to add them, or again to take them off. Enter, Esc or Done: back to drawing.</p>'
      : f.kind !== 'sketch' && now.id === 'sel' && !now.keys.length ? '<p class="note">Click what to cut in the model; Ctrl+click for more.</p>' : '');
}

/** A choice clicked. Selected with nothing selected yet, in a sketch: the element drawn on, and clicks add more. */
function chooseCut(id) {
  const f = zoneForm;
  f.cuts = id;
  f.picking = id === 'sel' && f.kind === 'sketch' && !selection.size;
  if (f.picking && f.e && selection.set(f.e.absent && f.e.parts ? f.e.parts : [f.e])) selectionChanged();
  pickingChanged();
}

/** A sketch's + Select more on or off: clicks on the model choose what is cut, then draw again. */
function pickingChanged() {
  if (zoneForm?.picking) { hidePanel(); document.body.classList.remove('inspecting'); }   // the model free to click
  drawSketchAim(null);
  showAreaTip(null);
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
  showAreaTip(at ? `${elementName(at.x)}\n${at.has ? 'click to leave it out' : 'click to cut it too'}` : '', ev);
}

function addZones(specs) {
  const only = cutNow(zoneForm);
  if (only.id === 'sel' && !only.keys.length) { zoneNote('Nothing is selected to cut: click it in the model, or choose All.', null, true); return; }
  const r = zones.add(specs.map((z) => ({ ...z, only: only.keys })));
  zoneForm = null;
  const one = r.added.length === 1;
  zoneDone(r.step, ` ${one ? 'It divides' : 'They divide'} ${only.what ?? `every element ${one ? 'it crosses' : 'they cross'}`}.`);
}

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
const areaText = (a) => U.area(a);
function zoneWhat(z) {
  if (z.kind === 'box') return zoneBox(z);
  if (z.kind === 'heights') return `Heights ${heightText(z.from)} to ${heightText(z.to)} ${U.unitOf('length')}`;
  if (z.kind === 'sketch') return `A piece of ${z.sketch}, ${areaText(z.area)}`;
  if (z.kind === 'stations') {
    if (z.from == null) return `Along ${z.axis}, before station ${stationName(z.to)}`;
    return z.to == null ? `Along ${z.axis}, after station ${stationName(z.from)}` : `Along ${z.axis}, stations ${stationName(z.from)} to ${stationName(z.to)}`;
  }
  const at = (x, end) => (x == null ? end : U.len(x));
  return `Along a line, ${at(z.from, 'its start')} to ${at(z.to, 'its end')}`;
}

// ---------- each Zone's totals (zones.js zoneTotals), the ones picked kept in this browser ----------
const TOTALS_KEY = 'rte-zone-totals';
let totalsPicked = (() => {
  try { const v = JSON.parse(localStorage.getItem(TOTALS_KEY) ?? 'null'); if (Array.isArray(v)) return v.map(String); } catch { /* none kept */ }
  return [VOLUME_TOTAL, 'Area'];
})();
const TOTAL_FORMAT = { length: U.len, area: U.area, volume: U.volume, weight: U.weight };

/** What the Zones hold, added up: zone id -> { n, sums }, and the names any of them has (Volume first). */
function totalsNow() {
  const items = [];
  for (const p of parts.byKey.values()) if (p.zone) items.push({ zone: p.zone, d: p.d });
  for (const e of elements) if (e.zone) items.push({ zone: e.zone, d: e.d });
  const byZone = zoneTotals(items);
  const names = new Set();
  for (const z of byZone.values()) for (const k of z.sums.keys()) names.add(k);
  return { byZone, names: [...names].sort((a, b) => (b === VOLUME_TOTAL) - (a === VOLUME_TOTAL) || a.localeCompare(b)) };
}

/** The Totals row: a box for each name any Zone has; Quantities by zone. */
function renderTotalsPick(names) {
  $('#z-totals-row').hidden = !zones.list.length || !names.length;
  const shown = names.filter((n) => totalsPicked.includes(n));
  $('#z-totals-what').textContent = shown.join(', ') || 'none';
  $('#z-totals-pick').innerHTML = names.map((n) =>
    `<label><input type="checkbox" value="${esc(n)}"${totalsPicked.includes(n) ? ' checked' : ''}> ${esc(n)}</label>`).join('');
}

/** Quantities grouped by Zone, a column for each total picked (the volume: the exporter's field). */
function quantitiesByZone() {
  const { names } = totalsNow();
  const cols = names.filter((n) => totalsPicked.includes(n)).map((n) => ({ name: n === VOLUME_TOTAL ? 'Volume (m³)' : n, agg: 'sum' }));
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
    const sums = totals.byZone.get(z.id)?.sums;
    const tot = sums ? totals.names.filter((k) => totalsPicked.includes(k) && sums.has(k))
      .map((k) => `${k} ${TOTAL_FORMAT[sums.get(k).kind](sums.get(k).si)}`).join(' · ') : '';
    const which = z.only ? `only its ${plural(z.only.length, 'element')}` : 'every element it crosses';
    return `<li data-id="${z.id}"${z.id === zoneShown ? ' aria-current="true"' : ''}>` +
      `<input class="z-name" value="${esc(z.name)}" aria-label="Name of ${esc(z.name)}" maxlength="60" autocomplete="off">` +
      '<span class="z-acts">' +
      `<button type="button" class="link z-values" data-za="values" title="Its own parameter values, which its parts take" aria-label="Values of ${esc(z.name)}">Values</button>` +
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
  buildZoneLabels();
  // the Zone in the details panel: renamed, or gone
  if (panelZone) {
    const z = zones.get(panelZone);
    if (!z) closeZonePanel();
    else panel.querySelector('.p-body h2').textContent = z.name;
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
  const form = $('#z-form'), area = !!zoneForm?.area;
  // cutting an Area, the form is in its card, which shows only that
  const home = area ? $('#areas .f-body') : $('#zones .f-body');
  if (form.parentElement !== home) { if (area) home.prepend(form); else $('#z-busy').before(form); }
  $('#areas').classList.toggle('sketching', area);
  // drawing a sketch or editing a box, the card shows only its commands and, editing, its own zones (the CSS)
  const card = $('#zones'), drawing = !area && (zoneForm?.kind === 'sketch' || zoneForm?.kind === 'box'), was = card.classList.contains('sketching');
  card.classList.toggle('sketching', drawing);
  card.classList.toggle('sketch-edit', drawing && !!zoneForm.edit);
  const mine = (id) => (zoneForm.kind === 'box' ? id === zoneForm.id : zones.get(id)?.sketch === zoneForm.edit);
  for (const li of $('#z-list').children) li.classList.toggle('of-sketch', drawing && !!zoneForm.edit && mine(li.dataset.id));
  if (drawing && !was) card.querySelector('.f-body').scrollTop = 0;
  if (!zoneForm) { form.hidden = true; form.innerHTML = ''; return; }
  form.hidden = false;
  if (zoneForm.kind === 'sketch') { renderSketchForm(form); return; }
  if (zoneForm.kind === 'box') { renderBoxForm(form); return; }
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

/** The scene's box, as built. */
function sceneBox() {
  const box = new THREE.Box3();
  for (const e of elements) box.union(e.box0);
  return box;
}

/**
 * The labels again, after the Zones or their Parts changed: one for each Zone with something in
 * it. A sketched Zone cuts straight through, so its Parts may lie on several Elements, each
 * exploded its own way: its label goes with those at the face it was drawn on (the nearest to its
 * point). Another kind's goes on top of its largest Part or Element in plan (a deck's piece over
 * the piers under it), else the next largest shown.
 */
function buildZoneLabels() {
  for (const l of zoneLabels) l.el.remove();
  zoneLabels = [];
  $('#z-labels-row').hidden = !zones.list.length;
  $('#z-labels-what').value = zoneLabelWhat;
  const inZone = new Map(zones.list.map((z) => [z.id, []]));
  for (const p of parts.byKey.values()) inZone.get(p.zone)?.push(p);
  for (const e of elements) if (e.zone) inZone.get(e.zone)?.push(e);
  const totals = zoneLabelWhat === 'length' ? null : totalsNow().byZone;
  for (const z of zones.list) {
    const list = inZone.get(z.id), spots = labelSpots(z, list);
    if (!spots.length) continue;
    const el = document.createElement('div');
    el.className = 'zlabel';
    el.textContent = `${z.name}\n${zoneLabelText(z, totals, list)}`;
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
    const d = list.map((x) => x.box0.distanceToPoint(at)), near = Math.min(...d);
    return list.filter((_, i) => d[i] <= near + 0.01).map((x) => ({ x, at }));
  }
  const plan = (b) => (b.max.x - b.min.x) * (b.max.z - b.min.z);
  return [...list].sort((a, b) => plan(b.box0) - plan(a.box0))
    .map((x) => ({ x, at: x.box0.getCenter(new THREE.Vector3()).setY(x.box0.max.y) }));
}

/**
 * A Zone's label under its name. Area: a sketched piece's on the face, else what is in the Zone
 * added up (its Area values). Length: a sketched piece's (sketch.js pieceLength); else how far
 * what is in it reaches within the Zone: along its line or axis, the longer way in a box's plan,
 * or up between two heights (H). Volume: what is in it added up. – for none.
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
  if (z.kind === 'sketch') return areaText(z.area);
  const a = sum('Area');
  return a?.kind === 'area' ? U.area(a.si) : 'A –';
}

/** A Zone's length for its label (zoneLabelText), as built; null when nothing tells it. */
function zoneLength(z, list) {
  if (z.kind === 'sketch') return pieceLength(z.plane, z.outline);
  if (z.kind === 'stations') {
    let n = 0;
    for (let i = 1; i < z.path.length; i++) n += Math.hypot(z.path[i][0] - z.path[i - 1][0], z.path[i][1] - z.path[i - 1][1]);
    return n;
  }
  // how far the boxes of what is in it reach along f, kept between the Zone's ends (null: open)
  const reach = (f, lo, hi) => {
    let a = Infinity, b = -Infinity;
    for (const { box0: B } of list) {
      for (const x of [B.min.x, B.max.x]) for (const y of [B.min.y, B.max.y]) for (const w of [B.min.z, B.max.z]) {
        const t = f(x, y, w);
        if (t < a) a = t;
        if (t > b) b = t;
      }
    }
    const l = Math.min(hi ?? Infinity, b) - Math.max(lo ?? -Infinity, a);
    return Number.isFinite(l) && l > 0 ? l : null;
  };
  if (z.kind === 'heights') return reach((x, y) => y, z.from, z.to);
  if (z.kind === 'segment') {
    const [ox, oz] = z.origin, [ux, uz] = z.dir, at = ux * ox + uz * oz;
    return reach((x, y, w) => ux * x + uz * w - at, z.from, z.to);
  }
  if (z.kind === 'box') {
    // in the box's own frame: world = R(angle) * local, turned about +Y as three.js turns (zones.js)
    const c = Math.cos(z.angle ?? 0), sn = Math.sin(z.angle ?? 0);
    const lx = reach((x, y, w) => x * c - w * sn, z.min[0], z.max[0]), lz = reach((x, y, w) => x * sn + w * c, z.min[2], z.max[2]);
    return Math.max(lx ?? 0, lz ?? 0) || null;
  }
  return null;
}

/**
 * Every frame drawn: each label where what it goes with is drawn; hidden while none of that
 * shows, or Labels on the faces is off. Where labels would lie over one another, the Zone higher
 * in the list keeps its label (as it wins where Zones overlap); zoomed in, the others come back.
 */
const zoneLabelNdc = new THREE.Vector3();
function placeZoneLabels() {
  if (!zoneLabels.length) return;
  const r = renderer.domElement.getBoundingClientRect(), taken = [];
  for (const l of zoneLabels) {
    const s = zoneLabelsOn ? l.spots.find((y) => look.of(y.x) === 'shown') : null;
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
// built), axes: the face's own axes (faceAxes), lines: [{ points, closed }] ended, at: the points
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
// joined, result.joined how many), slivers: how many of the pieces drawn are slivers };
// area: cutting an Area instead of making Zones ({ whole: its whole face (faces.js), c: the middle
// of the solid that is about, was: the Areas on it, [{ id, piece }], cut: whether they were cut
// before }; an empty one until the Area is clicked): the form is in the Areas card then. Drawing
// shapes (Draw a shape), draw: true until the face is clicked, then shape: true and old: the pieces
// the lines there made (facecut.js matchShapes; none on a face with no Area of the type yet, which
// has spec: what an Area there keeps, areas.js);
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
/** Whether a piece of an Area's face is marked at Finish: of an Area there, or a shape new on it. */
const willMark = (x) => x.from != null || !!x.fresh;
/** Whether Finish makes zones: two pieces or more, or a closed shape's (an Area: two or more, or one whole again; shapes: one). */
const sketchOk = (f) => { const p = f.result?.pieces ?? []; return f.area?.shape ? p.some(willMark) : p.length > 1 || (f.area ? !!f.area.cut : p.some((x) => x.shape)); };
/** A sketch just begun: no face yet, no lines. */
const newSketch = () => ({ kind: 'sketch', e: null, face: null, axes: null, lines: [], at: [], result: null, tool: 'line', rectX: null, offsetText: '', snapGrid: false, step: null, ref: null, aim: null, sel: null, dim: null, history: null });

/** A sketch's stretches: [[a, b], ...]. */
function sketchPairs(points, closed = false) {
  const out = [];
  for (let i = 0; i + 1 < points.length; i++) out.push([points[i], points[i + 1]]);
  if (closed && points.length > 2) out.push([points.at(-1), points[0]]);
  return out;
}

/** Where a point of the sketch ([x, y] on its plane) is on the canvas, px. */
function sketchScreen(q) {
  const f = zoneForm, r = renderer.domElement.getBoundingClientRect();
  const v = new THREE.Vector3(...to3(f.face.plane, q)).add(skOff(f)).project(camera);
  return [((v.x + 1) / 2) * r.width, ((1 - v.y) / 2) * r.height];
}

/** The point of the sketch's plane under the pointer, [x, y]; null when the pointer is not over it. */
function planeHit(ev) {
  const f = zoneForm, pl = f.face.plane;
  const ray = rayFrom(ev).ray;
  const n = new THREE.Vector3(...normalOf(pl));
  const o = new THREE.Vector3(...pl.origin).add(skOff(f));
  const den = ray.direction.dot(n);
  if (Math.abs(den) < 1e-9) return null;
  const t = o.sub(ray.origin).dot(n) / den;
  if (t < 0) return null;
  return to2(pl, ray.origin.clone().addScaledVector(ray.direction, t).sub(skOff(f)).toArray());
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
  const chain = on.kind === 'edge' ? edgeChain(f.face, on.i) : { points: f.lines[on.line].points, closed: f.lines[on.line].closed };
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
  f.lines.forEach((l, li) => l.points.forEach((q, i) => { const d = px(q); if (d <= bestD) { bestD = d; best = { point: { line: li, i } }; } }));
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
  const f = zoneForm, v = U.readLength(text);
  if (!f.sel) { zoneNote('Click a line to select it first.', null, true); return; }
  const g = sketchGap(f);
  if (!g) { zoneNote('No parallel edge or line beside it to measure from: drag it instead.', null, true); return; }
  if (v == null || v < 0) { zoneNote(`Type the distance in ${U.lengthWord()}, as ${U.lenInput(2.5)}.`, null, true); return; }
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
  const now = JSON.stringify({ lines: f.lines, at: f.at, joined: !!f.joined });
  if (h.states[h.at] === now) return;
  h.states.splice(h.at + 1);
  h.states.push(now);
  h.at = h.states.length - 1;
}

/** Ctrl+Z (by -1) or Ctrl+Y (by 1) while sketching: the sketch a step back or on. true when the key is the sketch's. */
function sketchStep(by) {
  const f = zoneForm;
  if (f?.kind !== 'sketch' || !f.face || !clickModes.is(sketchMode)) return false;
  const h = f.history;
  if (!h || h.at + by < 0 || h.at + by >= h.states.length) return true;   // no step further: the key is still the sketch's
  h.at += by;
  const st = JSON.parse(h.states[h.at]);
  Object.assign(f, { lines: st.lines, at: st.at, joined: !!st.joined, sel: null });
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
    f.lines[d.li] = { points: pts, closed: d.line.closed };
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

/** The line Pick edge would add for pick at the offset typed: { points, closed }; null when there is none (no offset, or off the face). */
function pickLine(f, pick) {
  const d = offsetTyped();
  if (!pick?.on || !d) return null;
  const pts = offsetLine(pick.chain.points, pick.side * d, pick.chain.closed);
  if (pick.chain.closed) return { points: pts, closed: true };
  const kept = f.face.free ? pts : trimToFace(f.face, pts);
  return kept ? { points: kept, closed: false } : null;
}

/** A drawing's line ends this near (m) are one: well under anything drawn, well over the noise of its coordinates as stored (float32). */
const DRAWING_JOIN = 1e-4;

/** An Element's lines (a drawing's) laid on the sketch's plane, straight along its normal, joined end to end: [{ points, closed }]; kept for the sketch. */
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
 * (all of them with no face): [{ points, closed }]; kept for the sketch while the same Elements show.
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

/** An Element's lines (a drawing's) laid on the sketch's plane, straight along its normal, as stretches: [[a, b], ...]; kept for the sketch. */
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
    if (o.isLineSegments) for (let k = 0; k + 1 < n; k += 2) segs.push([P(k), P(k + 1)]);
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
  f.lines.push(...pick.chains.map((c) => ({ points: c.points.map((q) => [...q]), closed: c.closed })));
  sketchChanged();
  drawSketchAim(pick);
  if (f.layerAll) zoneNote(`Added ${layerCount(pick.chains)} from ${pick.layer}.`);
}

/** A click (or Enter) with Pick edge: the line along the edge or line picked, at the offset typed. */
function pickEdge(pick) {
  const f = zoneForm;
  if (!pick?.on) { zoneNote('Click an edge of the face, or a line drawn.', null, true); return; }
  const d = offsetTyped();
  if (!d) { zoneNote(`Type the offset first, in ${U.lengthWord()} (into the face).`, null, true); $('#z-sk-len')?.focus(); return; }
  const line = pickLine(f, pick);
  if (!line) { zoneNote('At that offset the line is off the face.', null, true); return; }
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
  for (const q of [...f.at, ...f.lines.flatMap((l, li) => (li === skip ? [] : l.points))]) { const d = px(q); if (d <= bestD) { bestD = d; best = q; } }
  if (best) return { q: best, snapped: true, close: f.tool === 'line' && f.at.length >= 3 && best === f.at[0], on: null };
  if (f.area) for (const e of f.face.edges) { const q = [e[0], e[1]], d = px(q); if (d <= bestD) { bestD = d; best = q; } }
  if (best) return { q: best, snapped: true, on: null };
  const s = surfaceAt(ev);
  const corner = s?.snapped ? to2(pl, s.anchor.local.toArray()) : null;
  if (corner && (!f.area || px(corner) <= 2 * SKETCH_POINT)) return { q: corner, snapped: true, on: null };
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

/** The grid's spacing typed in the sketch form (X and Y; one alone is both), or none: by the zoom again. A spacing typed turns Snap to the grid on. */
function setSketchGrid() {
  const tx = $('#z-sk-gx').value.trim(), ty = $('#z-sk-gy').value.trim();
  if (!tx && !ty) sketchGridSet = null;
  else {
    const x = tx ? U.readLength(tx) : null, y = ty ? U.readLength(ty) : null;
    if ((tx && !(x >= 0.001)) || (ty && !(y >= 0.001))) {
      zoneNote(`Type the grid's spacing in ${U.lengthWord()}, as ${U.lenInput(2.5)} (1 mm at least); empty: by the zoom.`, null, true);
      return;
    }
    sketchGridSet = [x ?? y, y ?? x];
    zoneForm.snapGrid = true;
  }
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
      geo.setAttribute('position', new THREE.Float32BufferAttribute(segs.flatMap(([a, b]) => [...to3(f.face.plane, a), ...to3(f.face.plane, b)]), 3));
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
      text = `${angleIn(f.axes, dir).toFixed(1)}°`;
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
  const pl = f.face.plane, from = f.at.at(-1);
  let pts = null, dashed = false;
  if (f.tool === 'modify') { invalidate(); return; }
  if (f.tool === 'dwg') {
    if (!p.chains?.length) { invalidate(); return; }
    const pairs = p.chains.flatMap((c) => sketchPairs(c.points, c.closed));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pairs.flatMap(([a, b]) => [...to3(pl, a), ...to3(pl, b)]), 3));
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
      g.setAttribute('position', new THREE.Float32BufferAttribute(pairs.flatMap(([a, b]) => [...to3(pl, a), ...to3(pl, b)]), 3));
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
    pts = ring.flatMap((q, i) => [q, ring[(i + 1) % 4]]);
  } else if (p.guide) {
    const { from: o, dir } = p.guide;
    const size = sketchSize(f);
    const end = rayOut(f.face, o, dir) ?? [o[0] + size * dir[0], o[1] + size * dir[1]];
    pts = [o, end];
    dashed = true;
  }
  if (!pts) { invalidate(); return; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap((q) => to3(pl, q)), 3));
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
  const pl = f.face.plane, P = (q) => to3(pl, q);
  const group = new THREE.Group();
  group.position.copy(skOff(f));
  const add = (o, order) => { o.renderOrder = order; group.add(o); };
  const slivers = [];   // their outlines, red over the lines: seen however thin they are
  f.result.pieces.forEach((piece, i) => {
    if (f.area?.shape && !piece.inside && !willMark(piece)) return;   // the face around the shapes
    const { all, tris } = triangles(piece.outline, piece.holes);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat().flatMap((k) => P(all[k])), 3));
    const sliver = !f.area && !f.joined && isSliver(piece);   // red, to be joined or kept
    if (sliver) slivers.push(...[piece.outline, ...piece.holes].flatMap((ring) => sketchPairs(ring, true)));
    add(new THREE.Mesh(g, sketchMat('fill', sliver
      ? { color: SLIVER_FILL, transparent: true, opacity: 0.7, depthTest: false, side: THREE.DoubleSide }
      : f.area && !willMark(piece) ? { color: 0x868e96, transparent: true, opacity: 0.35, depthTest: false, side: THREE.DoubleSide }   // not marked, stays so
      : { color: SKETCH_FILLS[i % SKETCH_FILLS.length], transparent: true, opacity: 0.25, depthTest: false, side: THREE.DoubleSide })), 9);
  });
  const lines = (pairs, material) => {
    if (!pairs.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pairs.flatMap(([a, b]) => [...P(a), ...P(b)]), 3));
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
    g.setAttribute('position', new THREE.Float32BufferAttribute(slivers.flatMap(([a, b]) => [...P(a), ...P(b)]), 3));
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
  if (f.area && !f.face) {
    form.innerHTML = `<p class="note">${f.area.draw ? 'Click the flat face to draw on: each shape you draw becomes an area of the type picked, and the rest of the face stays unmarked. Esc cancels.' : 'Click the area to cut. Esc cancels.'}</p>` +
      '<div class="ctl-row"><button type="button" class="ghost" data-za="cancel">Cancel</button></div>';
    return;
  }
  if (!f.face) {
    form.innerHTML = '<p class="note">Click a flat face of an element to draw on, or empty space to draw in the open on the level of the grid (there the shapes drawn are the zones). Esc cancels.</p>' +
      '<div class="ctl-row"><button type="button" class="ghost" data-za="cancel">Cancel</button></div>';
    return;
  }
  const n = f.result.pieces.length, ok = sketchOk(f), rect = f.tool === 'rect', edge = f.tool === 'edge', mod = f.tool === 'modify', dwg = f.tool === 'dwg';
  const tool = (t, label) => `<button type="button" data-tool="${t}" aria-pressed="${f.tool === t}">${label}</button>`;
  const w = U.lengthWord(), size = `${U.lenInput(3)} × ${U.lenInput(2)}`;
  // what Finish makes, and Finish, first: in view without scrolling past the tools
  const finish = `<p class="note" id="z-sketch-n">${f.area ? esc(areaCutText(f)) : ok ? (n > 1 ? `${n} pieces: each becomes a zone.` : '1 piece: it becomes a zone.')
      : f.face.free ? 'Draw a closed shape: a rectangle, or a line back to its first point.' : 'Draw a line across the face, or a closed shape on it or past it.'}</p>` +
    (sliverRow(f) +
      `<div class="ctl-row z-finish"><button type="button" class="ghost" data-za="finish"${ok ? '' : ' disabled'}>Finish</button>` +
        '<button type="button" class="ghost" data-za="cancel">Cancel</button></div>' +
      (f.area ? '' : cutRow(f)) + (f.area?.zoned ? `<div class="ctl-row"><label title="Zones divide this face: a shape across them becomes a piece for each zone"><input type="checkbox" id="z-sk-split"${areas.split ? ' checked' : ''}> Split at zones</label></div>` : ''));
  form.innerHTML = (f.edit ? `<p class="note"><strong>Editing ${esc(f.edit)}</strong>: Finish cuts again; a zone whose piece stays mostly the same keeps its name, values and hidden parts. Esc leaves it as it was.</p>` : '') +
    finish +
    `<div class="ctl-row"><div class="seg" role="group" aria-label="Draw">${tool('line', 'Line')}${tool('rect', 'Rectangle')}${tool('edge', 'Pick edge')}${tool('dwg', 'Pick line')}${tool('modify', 'Modify')}</div>` +
    (dwg ? `<label title="All the lines on the layer of the one clicked, in its file, that come onto the face: a closed one is a shape, an open one divides the face"><input type="checkbox" id="z-sk-layer"${f.layerAll ? ' checked' : ''}> Every line on its layer</label>` : `<label>${rect ? 'Size' : edge ? 'Offset' : mod ? 'Distance' : 'Length'} <input id="z-sk-len" class="field" inputmode="decimal" autocomplete="off" placeholder="${rect ? size : mod && f.dim ? U.lenN(f.dim.d) : U.unitOf('length')}"` +
    ` aria-label="${rect ? `The rectangle's size in ${w}, as ${size}` : edge ? `The offset from the edge picked, in ${w}` : mod ? `The selected line's distance to the parallel edge or line shown, in ${w}` : `The next stretch's length in ${w}`}"${mod && !f.sel ? ' disabled' : ''}></label>`) + '</div>' +
    `<p class="note">${rect
      ? 'Click a corner, then the one across; its sides run along the edge it starts on, else the face\'s axes. Or type its size (3 × 2), then Enter or click the way to go. '
      : dwg
        ? 'Click a line of a drawing (a DWG or DXF added with Files): it is laid on the plane, straight along its normal; a closed one (a closed polyline, a circle) is a shape, so a ' + (f.area ? 'piece' : 'zone') + '. With Every line on its layer, all the lines of that layer in its file at once, those that come onto the face: an open one divides it, carried on to an edge or line where it stops short. '
      : edge
        ? 'Type the offset, then click an edge of the face (a curve is taken whole) or a line drawn: a line along it that far into the face (from a line drawn: on the side clicked). '
        : mod
          ? 'Click a line to select it: it shows its distance to the nearest parallel edge or line beside it. Type another and Enter, or drag the line, to move it square to itself; drag a point to move it; Delete removes the line selected. '
          : 'Click points; double-click or Enter ends a line, its first point again closes a shape. It snaps along or square to edges, lines and the face\'s axes (Shift: only those). Type a length, then Enter or click the way to go. '}` +
    'A line short of an edge is carried on to it (dashed). Backspace takes back a point; Esc drops the line, then the sketch. Ctrl+Z and Ctrl+Y step back and on.</p>' +
    `<div class="ctl-row"><label><input type="checkbox" id="z-sk-grid"${f.snapGrid ? ' checked' : ''}> Snap to the grid</label> <span class="note" id="z-sk-step">${gridText(f.step)}</span></div>` +
    `<div class="ctl-row" title="The grid's spacing along the face's x (0°: the way its edges run most) and y; empty: by the zoom. Kept for the next sketch."><span>Grid</span>` +
    ['x', 'y'].map((a, i) => `<label>${a.toUpperCase()} <input id="z-sk-g${a}" class="field narrow" inputmode="decimal" autocomplete="off" placeholder="auto"` +
      ` value="${sketchGridSet ? U.lenInput(sketchGridSet[i]) : ''}" aria-label="The grid's spacing along the face's ${a}, in ${w}"></label>`).join('') +
    `<span>${U.unitOf('length')}</span></div>`;
  if (edge) $('#z-sk-len').value = f.offsetText ?? '';
}

/** For each of new Zones (specs), whether it reaches into one of the Elements with keys: by their boxes, then by their triangles (zones.js solidMeets). */
function zoneHits(specs, keys) {
  const mine = new Set(keys), cells = specs.map(zoneCells), hit = specs.map(() => false);
  for (const e of elements) {
    if (!mine.has(e.key) || !e.meshes?.length || hit.every(Boolean)) continue;
    const b = e.box0, box = { min: b.min.toArray(), max: b.max.toArray() };
    let solid = null;
    cells.forEach((c, i) => {
      if (hit[i]) return;
      if (!solid) { const a = asBuiltSolid(e); solid = { s: a.s, c: a.c.toArray() }; }
      hit[i] = solidMeets(c, solid.s, solid.c, box);
    });
  }
  return hit;
}

/** The lines or the face changed: the pieces again, drawn, the form, and a step for Ctrl+Z (record false: not, as while a drag is on its way). */
function sketchChanged(record = true) {
  const f = zoneForm;
  const l = f.sel && f.lines[f.sel.line];
  if (f.sel && !(l && f.sel.k < sketchPairs(l.points, l.closed).length)) f.sel = null;
  const lines = [...f.lines, ...(f.at.length >= 2 ? [{ points: f.at, closed: false }] : [])];
  if (f.area) {
    const r = cutFace(f.area.whole, lines), of = f.area.shape ? matchShapes(f.area.old, r.pieces) : matchPieces(f.area.was, r.pieces);
    f.slivers = 0;
    f.result = { ...r, joined: 0, pieces: r.pieces.map((x, i) => ({ ...x.piece, area: measured(x, f.area.type).net, at: x.at, inside: x.inside, ...of[i] })) };
  } else {
    const r = sketchPieces(f.face, lines);
    f.slivers = r.pieces.filter((x) => isSliver(x)).length;
    f.result = f.joined && f.slivers ? { ...r, ...joinSlivers(r.pieces) } : { ...r, joined: 0 };
  }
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
  const n = U.readLengths(text.replace(/[x×*]/gi, ' '));
  if (!n || n.some((x) => !(x > 0)) || n.length > (rect ? 2 : 1)) {
    const w = U.lengthWord();
    zoneNote(rect ? `Type the rectangle's size in ${w}, as ${U.lenInput(3)} × ${U.lenInput(2)}.` : `Type the length in ${w}, as ${U.lenInput(2.5)}.`, null, true);
    return true;
  }
  const from = f.at.at(-1);
  if (!from) return false;
  if (!p) { zoneNote('Point the way to go on the face, then Enter, or click there.', null, true); return true; }
  if (rect) {
    const x = f.rectX, y = [-x[1], x[0]], d = [p.q[0] - from[0], p.q[1] - from[1]];
    const sx = d[0] * x[0] + d[1] * x[1] < 0 ? -1 : 1, sy = d[0] * y[0] + d[1] * y[1] < 0 ? -1 : 1;
    const [w, h = w] = n;
    f.lines.push({ points: rectangle(from, [from[0] + sx * w * x[0] + sy * h * y[0], from[1] + sx * w * x[1] + sy * h * y[1]], x), closed: true });
    f.at = [];
  } else {
    let dir = p.guide?.dir ?? [p.q[0] - from[0], p.q[1] - from[1]];
    const l = Math.hypot(...dir);
    if (!(l > 1e-9)) { zoneNote('Point the way to go on the face, then Enter, or click there.', null, true); return true; }
    dir = [dir[0] / l, dir[1] / l];
    f.at.push([from[0] + n[0] * dir[0], from[1] + n[0] * dir[1]]);
  }
  field.value = '';
  field.blur();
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

/** Finish: each piece a Zone, dividing what is chosen in the form (cutNow). */
function finishSketch() {
  const f = zoneForm;
  if (f?.kind !== 'sketch' || !f.face) return;
  if (f.area) { finishAreaCut(); return; }
  const pieces = f.result.pieces;
  if (!sketchOk(f)) { zoneNote(f.face.free ? 'Draw a closed shape first.' : 'Draw a line across the face first.', null, true); return; }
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
  const lines = [...f.lines, ...(f.at.length >= 2 ? [{ points: f.at, closed: false }] : [])]
    .map((l) => ({ points: l.points.map((q) => [...q]), closed: !!l.closed }));
  const spec = (x) => ({ kind: 'sketch', plane, outline: x.outline, holes: x.holes, area: x.area, lines, on: f.e?.key ?? null, ...(f.joined ? { joined: true } : {}) });
  if (f.edit) {
    clickModes.end(sketchMode);
    const r = zones.editSketch(f.edit, pieces.map(spec), f.cuts ? cuts.keys : undefined);
    if (!r.step) { zoneNote(`${f.edit} is not in the list any more.`, null, true); return; }
    zoneDone(r.step, f.cuts && cuts.id !== 'kept' ? ` ${pieces.length === 1 ? 'It divides' : 'They divide'} ${cuts.what ?? `every element ${pieces.length === 1 ? 'it crosses' : 'they cross'}`}.` : '');
    return;
  }
  const name = zones.nextSketch(), specs = pieces.map((x) => ({ ...spec(x), sketch: name, only: cuts.keys }));
  // one that reaches none of what it is to cut is said, not asked about: All in its row makes it cut what it crosses
  const hit = cuts.keys ? zoneHits(specs, cuts.keys) : specs.map(() => true);
  clickModes.end(sketchMode);
  const r = zones.add(specs), one = specs.length === 1, off = r.added.filter((_, i) => !hit[i]).map((z) => z.name);
  zoneDone(r.step, ` ${one ? 'It divides' : 'They divide'} ${cuts.what ?? `every element ${one ? 'it crosses' : 'they cross'}`}.` +
    (off.length ? ` ${off.join(', ')} ${off.length === 1 ? 'does' : 'do'} not cross ${cuts.keys.length === 1 ? 'it' : 'any of them'}: every one, in ${off.length === 1 ? 'its' : 'their'} row, cuts what is there.` : ''));
}

/**
 * Edit Sketch: the drawing a sketched Zone came from, open again on its face with its lines
 * (Modify on, to move them); Finish cuts again (zones.js editSketch), Esc leaves it as it was.
 */
function editSketchOf(name) {
  const z0 = zones.list.find((z) => z.sketch === name && z.lines);
  if (!z0) { zoneNote(`${name} was drawn before sketches kept their lines: draw it again with + Sketch.`, null, true); return; }
  const pl = z0.plane;
  let e = null, face;
  if (z0.on) {
    e = elements.find((x) => x.key === z0.on);
    if (!e) { zoneNote(`The element ${name} was drawn on is not in the scene.`, null, true); return; }
    const { s: solid, c } = asBuiltSolid(e);
    face = faceOf(solid, pl.origin.map((x, i) => x - c.getComponent(i)), normalOf(pl));
    if (!face?.tris.length) { zoneNote(`The face ${name} was drawn on is not on its element any more.`, null, true); return; }
    face.plane.origin = face.plane.origin.map((x, i) => x + c.getComponent(i));
  } else face = planeFace({ origin: [...pl.origin], u: [...pl.u], v: [...pl.v] });   // drawn in the open
  clickModes.end(sketchMode);
  zoneForm = {
    kind: 'sketch', edit: name, e, face, axes: faceAxes(face), lines: z0.lines.map((l) => ({ points: l.points.map((q) => [...q]), closed: l.closed })),
    joined: !!z0.joined, at: [], result: null, tool: 'modify', rectX: null, offsetText: '', snapGrid: false, step: null, ref: null, aim: null, sel: null, dim: null, history: null,
  };
  clickModes.start(sketchMode);
  sketchChanged();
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
  start() { hidePick(); },   // a click on the model does nothing while the box is edited
  end() {
    closeCutMove();
    endAlign();
    boxEdit.removeBox();
    if (zoneForm?.kind === 'box') { zoneForm = null; renderZoneForm(); }
    if (selection.current) showPick(selection.current);
  },
  escape() { clickModes.end(boxEditMode); },
};

/** The box being edited changed: its size and turn in the form; drawn again. */
function boxEditChanged() {
  invalidate(2);
  const b = boxEdit.box;
  if (!b || zoneForm?.kind !== 'box') return;
  const size = $('#z-box-size'), turn = $('#z-box-turn');
  if (size) size.textContent = zoneBox({ min: b.box.min.toArray(), max: b.box.max.toArray() });
  if (turn && document.activeElement !== turn) turn.value = String(degrees(b.angle));
}

/** The form while a box Zone is edited: Finish and Cancel first, its turn and size, how the arrows work. */
function renderBoxForm(form) {
  form.innerHTML = `<p class="note"><strong>Editing ${esc(zoneForm.edit)}</strong>: Finish cuts again; the zone keeps its name, values and hidden parts. Esc leaves it as it was.</p>` +
    '<div class="ctl-row z-finish"><button type="button" class="ghost" data-za="finish-box">Finish</button><button type="button" class="ghost" data-za="cancel">Cancel</button></div>' +
    '<div class="ctl-row"><label title="Turn the box about the vertical through its middle, anticlockwise seen from above">Turn <input id="z-box-turn" class="field narrow" type="number" step="1" min="-180" max="180" aria-label="Turn the zone\'s box, degrees"> °</label> <span class="note" id="z-box-size"></span></div>' +
    '<p class="note">Drag an orange arrow to move its side, the round arrow on the top corner to turn the box. A side dragged goes to a corner or a face square to it under the pointer, or another zone\'s side, when it comes near (Shift: freely); an arrow clicked asks how far to move its side.</p>';
  boxEditChanged();
}

/** Finish: the Zone takes the box as it is now and is cut again (one Undo). */
function finishBoxEdit() {
  const f = zoneForm, b = boxEdit.box;
  if (f?.kind !== 'box' || !b) return;
  const spec = { min: b.box.min.toArray(), max: b.box.max.toArray(), angle: b.angle };
  clickModes.end(boxEditMode);
  const r = zones.editBox(f.id, spec);
  if (!r.step) { zoneNote(`${f.edit}'s box is as it was.`); return; }
  zoneDone(r.step, ' It keeps its name, values and hidden parts.');
}

const sketchMode = {
  name: 'sketch',
  start() {
    viewport.classList.add('picking');
    hidePick();   // the bar over the face would take the clicks
  },
  end() {
    viewport.classList.remove('picking', 'on-handle');
    measure?.preview(null);
    clearTimeout(areaRest);
    showAreaFace(null);
    showAreaTip(null);
    if (zoneForm?.kind === 'sketch') {
      if (zoneForm.area) areaNote(AREA_NOTES.off);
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
    if (!f.face && f.area) { if (f.area.draw) pickFaceToDraw(ev); else pickAreaToCut(ev); return; }
    if (!f.face) { pickSketchFace(ev); return; }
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
    if (!f.face && f.area?.draw) areaHover(ev, onHandle);
    else if (!f.face && f.area) {
      const a = onHandle ? null : byObject.get(elementAt(ev)?.obj);
      showAreaTip(a?.area ? `${elementName(a)}\n${a.face.curved ? 'curved: lines cut flat faces only' : 'click to cut it'}` : '', ev, a?.area ? areas.type(a.type).colour : null);
    } else if (!f.face || onHandle) {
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
      const anchor = (q) => ({ e: f.e, local: new THREE.Vector3(...to3(f.face.plane, q)) });
      measure?.preview(p ? anchor(p.q) : null, p?.snapped, p && last && f.tool === 'line' ? anchor(last) : null);
      drawSketchAim(p, ev);
    }
    invalidate();
  },
  leave() { drawSketchAim(null); clearTimeout(areaRest); showAreaFace(null); showAreaTip(null); },
  key(ev) {
    const f = zoneForm;
    if (!f?.face) return false;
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
    if (f?.face && f.at.length) { f.at = []; sketchChanged(); measure?.preview(null); return; }
    clickModes.end(sketchMode);
  },
};

const numberOf = (text) => { const x = Number(String(text).trim().replace(',', '.')); return String(text).trim() && Number.isFinite(x) ? x : null; };

function setupZones() {
  const card = $('#zones');
  $('#z-close').addEventListener('click', () => togglePanel($('#tb-zones'), card, false));
  $('#z-show').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-show]');
    if (b) setShow(b.dataset.show);
  });
  $('#z-totals-pick').addEventListener('change', (ev) => {
    const name = ev.target.value;
    totalsPicked = totalsPicked.filter((x) => x !== name);
    if (ev.target.checked) totalsPicked.push(name);
    try { localStorage.setItem(TOTALS_KEY, JSON.stringify(totalsPicked)); } catch { /* private window */ }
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
    clickModes.end(sketchMode);
    if (!cuts.box) {
      zoneNote('Make a Box cut first: select elements, then Cut, then Box cut. Its size becomes the zone.', null, true);
      return;
    }
    const b = cuts.box;
    addZones([{ kind: 'box', min: b.box.min.toArray(), max: b.box.max.toArray(), angle: b.angle }]);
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
    if (zoneForm?.kind === 'heights') {
      const from = U.readLength($('#z-from').value), to = U.readLength($('#z-to').value);
      if (from == null || to == null || from === to) { zoneNote('Type two different heights.', null, true); return; }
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
          if (!at) { zoneNote('Type the stations to cut at, as 1+260; 1+287.5.', null, true); return; }
          specs = splitStations(plan, extent, { at });
        } else {
          specs = splitStations(plan, extent, { every: numberOf($('#z-st-every').value) });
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
          if (!at) { zoneNote(`Type the distances from the start in ${U.lengthWord()}, as ${[12, 24.5, 37].map(U.lenInput).join('; ')}.`, null, true); return; }
          specs = splitAlong(zoneForm.a.toArray(), zoneForm.b.toArray(), { at });
        } else {
          specs = splitAlong(zoneForm.a.toArray(), zoneForm.b.toArray(), { every: U.readLength($('#z-every').value) });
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
    if (ev.target.id === 'z-sk-split') { if (areas.splitBy(ev.target.checked)) { areasDirty = true; renderViews(); renderAreas(); } ev.target.blur(); }
    if (ev.target.id === 'z-sk-layer' && zoneForm?.kind === 'sketch') { zoneForm.layerAll = ev.target.checked; zoneForm.aim = null; drawSketchAim(null); ev.target.blur(); }
    if ((ev.target.id === 'z-sk-gx' || ev.target.id === 'z-sk-gy') && zoneForm?.kind === 'sketch') setSketchGrid();
    if (ev.target.id === 'z-axis' && ev.target.value && zoneForm?.kind === 'split') chooseAxis(ev.target.value);
  });
  $('#z-form').addEventListener('input', (ev) => {
    if (ev.target.id !== 'z-sk-len' || zoneForm?.kind !== 'sketch') return;
    if (zoneForm.tool === 'edge') zoneForm.offsetText = ev.target.value;
    if (zoneForm.aim) drawSketchAim(zoneForm.aim);
  });
  $('#z-form').addEventListener('keydown', (ev) => {
    if (ev.target.id !== 'z-sk-len' || zoneForm?.kind !== 'sketch') return;
    if (ev.key === 'Enter') {
      ev.preventDefault();
      if (zoneForm.tool === 'edge') { ev.target.blur(); if (zoneForm.aim?.on) pickEdge(zoneForm.aim); }
      else if (zoneForm.tool === 'modify') { const text = ev.target.value; ev.target.value = ''; ev.target.blur(); setSelGap(text); }
      else if (!placeTyped(zoneForm.aim)) zoneNote('Click the first point on the face, then type the length.', null, true);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.target.value = '';
      if (zoneForm.tool === 'edge') zoneForm.offsetText = '';
      ev.target.blur();
      drawSketchAim(zoneForm.aim);
    }
  });
  $('#z-form').addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-tool]');
    if (t && zoneForm?.kind === 'sketch' && zoneForm.face) {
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
    if (ev.target.closest('[data-za="pick-cut"]') && zoneForm?.kind === 'sketch') { zoneForm.cuts = 'sel'; zoneForm.picking = !zoneForm.picking; pickingChanged(); return; }
    if (ev.target.closest('[data-za="cancel"]')) {
      clickModes.end(zonePickMode);
      clickModes.end(sketchMode);
      clickModes.end(boxEditMode);
      zoneForm = null;
      renderZoneForm();
    }
  });
  $('#z-form').addEventListener('input', (ev) => {   // Edit box's turn, in degrees
    if (ev.target.id === 'z-box-turn' && ev.target.value.trim() !== '') boxEdit.setBoxAngle(THREE.MathUtils.degToRad(Number(ev.target.value)));
  });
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
    else if (act === 'all') zoneDone(zones.setOnly(id, null).step);
    else if (act === 'only') zoneDone(zones.setOnly(id, selectedKeys()).step);
    else if (act === 'add' || act === 'drop') {
      const z = zones.get(id), picked = new Set(selectedKeys());
      const keys = act === 'add' ? [...new Set([...z.only, ...picked])] : z.only.filter((k) => !picked.has(k));
      if (keys.length === z.only.length) zoneNote(act === 'add' ? `The selected are in ${z.name} already.` : `None of the selected is in ${z.name}.`);
      else zoneDone(zones.setOnly(id, keys).step);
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
const fmtDeg = (d) => `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(3)}°`;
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
      `<label>${a} (${U.unitOf('length')})<input class="field" type="number" step="${10 ** -U.units.length.decimals}" data-axis="${k}" value="${+U.inUnit('length', r.move[k]).toPrecision(12)}"></label>`).join('')}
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
      `<button type="button" class="icon" data-a="replace" title="Replace with a newer version (.ifc, .dwg, .dxf, .glb or .html): views, hidden elements and measurements carry over" aria-label="Replace ${esc(r.name)}">${ICONS.replace}</button>` +
      (many ? `<button type="button" class="icon" data-a="remove" title="Take this file out of the scene" aria-label="Remove ${esc(r.name)}">×</button>` : '') +
      `</div>${isDwg(r.info) ? drawingRow(r) : ''}${row}</li>`;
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
const drawingOpen = new Map();   // a drawing's details in Files opened or closed by hand: file key -> open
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

/** A drawing's details under its row in Files: units, coordinates, what was left out, notes. */
function drawingRow(r) {
  const i = r.info;
  const left = Object.entries(i.skipped ?? {}).sort((a, b) => b[1] - a[1]);
  const notes = i.notes ?? [];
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
  await swapVersion(rec, glb, rec.name, { file });
  if (fileOf(rec.key)?.info.unitless === unitless) filesNote.textContent = `“${rec.name}” read in ${UNITLESS_NAMES[unitless]}.`;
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

/** The file's plan centre now, in its move's coordinates: [x, y]. */
function fileCentre(rec) {
  const box = new THREE.Box3();
  for (let i = rec.first; i < rec.first + rec.count; i++) box.union(elements[i].box0);
  const c = frames.moveCoords(box.getCenter(new THREE.Vector3()), rec);
  return [c[0], c[1]];
}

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
    for (const m of kept) measureIn(m, measure, byKey);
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
 * keep its elements; the scene keeps its frame. The steps of Ctrl+Z are dropped.
 */
function removeModel(rec) {
  if (models.length < 2) return;
  endPickMove();
  select(null);
  clearMarks();
  const share = viewState.take(rec.key);
  const at = takeOut(rec);
  removedFiles.push({
    key: rec.key, name: rec.name, packed: rec.packed, count: rec.count, at, scene: rec.info === frames.info,
    move: rec.move, rotate: rec.rotate, pivot: rec.pivot, hidden: !!rec.hidden, previous: rec.previous ?? null, share,
  });
  filesChanged();
  noteWithUndo([`Took “${rec.name}” out of the scene.`, areaNews()].filter(Boolean).join(' '), () => putBack(rec.key));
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
    rec = await loadModel(await gunzip(gz), { key: f.key, name: f.name, move: f.move, rotate: f.rotate, pivot: f.pivot, scene: f.scene }, null, gz);
  } catch (err) {
    console.warn(err);
    removedFiles.splice(i, 0, f);
    filesNote.textContent = `Could not put back “${f.name}”: ${err?.message ?? err}`;
    return;
  }
  rec.hidden = f.hidden;
  rec.previous = f.previous;
  moveTo(rec, f.at);
  viewState.give(f.share);
  filesChanged(elementsOf(rec));
  filesNote.textContent = [`Put “${f.name}” back.`, areaNews()].filter(Boolean).join(' ');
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
    filesNote.textContent = `${file.name} holds ${found.length} models and none is called “${rec.name}”: nothing replaced. ` +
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
 * closes, for Undo and "Back to the previous version" (one step per file); fewer than half of
 * the elements found in the new one: the reader is asked first. The steps of Ctrl+Z are dropped.
 */
async function swapVersion(rec, bytes, name, { back = false, packed = null, file } = {}) {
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
  const sel = selection.all.map((e) => e.key);
  select(null);
  clearMarks();
  const share = viewState.take(rec.key);
  const old = { packed: rec.packed, name: rec.name, scene: rec.info === frames.info };
  const moveWasOpen = moveOpen === rec.key;
  const at = takeOut(rec);
  // back to the version that set the scene's frame: it sets it again (the same numbers)
  const next = await loadModel(bytes, {
    key: rec.key, name, move: rec.move, rotate: rec.rotate, pivot: rec.pivot, scene: back && rec.previous?.scene,
    // a drawing: how it is placed, and its file (none given: the one it had, unless going back)
    placement: rec.placement, file: file === undefined ? (back ? null : rec.file) : file,
  }, root, packed);
  next.hidden = rec.hidden;
  next.previous = back ? null : old;
  moveTo(next, at);
  if (moveWasOpen) moveOpen = next.key;
  viewState.give(share);
  startHidden(next, (e) => !was.has(e.key));   // (the others are as they were)
  // the File facet names files: a value unticked stays unticked
  const off = filter.excluded.file;
  if (off?.delete(old.name)) off.add(name);
  filesChanged(elementsOf(next));
  const again = sel.map((k) => byKey.get(k)).filter((e) => e && look.of(e) === 'shown');
  if (selection.set(again)) selectionChanged();
  // own values on elements no longer there stay until the page closes (Back to the previous version), unsaved
  const nowKeys = new Set(now);
  const lost = ownParams.count(null, [...was].filter((k) => !nowKeys.has(k)));
  const counts = `${kept} kept, ${now.length - kept} new, ${was.size - kept} no longer there` +
    (lost ? ` (${lost} of them with own parameter values, which Save file leaves out)` : '');
  const renamed = [takeOwnRenamed(), areaNews()].filter(Boolean).join(' ');
  if (back) filesNote.textContent = `Back to “${name}”: ${counts}.${renamed ? ` ${renamed}` : ''}`;
  else noteWithUndo(`Replaced “${old.name}” with “${name}”: ${counts}.${renamed ? ` ${renamed}` : ''}`, () => backToPrevious(next));
}

/** Puts back the version a file replaced (what was done since goes with it, by key). */
async function backToPrevious(rec) {
  if (!models.includes(rec) || !rec.previous) return;
  endPickMove();
  const { packed, name } = rec.previous;
  await swapVersion(rec, await gunzip(await packed), name, { back: true, packed });
}

/** Models of an export or saved page (.html): its model elements, gzip + base64 or plain base64. */
async function pageModels(text, base) {
  const { meta, models: found } = modelsInPage(text);
  const listed = Array.isArray(meta?.models) ? meta.models : [];
  const out = [];
  for (const [n, m] of found.entries()) {
    const info = listed[n] ?? {};
    const { glb, gz } = await unpackModel(m.base64, m.gz);
    out.push([glb, { name: info.name ?? (n ? `${base} (${n + 1})` : base), move: info.move, rotate: info.rotate, pivot: info.pivot, placement: info.placement }, gz]);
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
    if (isPhone() && file.size > PHONE_IFC_BYTES &&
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

/** Opens one file: the files it adds to the scene. */
async function openFile(file, say = (t) => { filesNote.textContent = t; }) {
  const recs = [];
  for (const [buf, meta, gz] of await readFile(file, say)) recs.push(startHidden(await loadModel(buf, meta, null, gz)));
  return recs;
}

/** A drawing's Elements on layers switched off or frozen start Hidden, as by Hide (Show all shows them): all, or those which() is true for. The file. */
function startHidden(rec, which = () => true) {
  const list = elementsOf(rec).filter((e) => e.d.hidden && which(e));
  if (list.length) look.admit({ hidden: list });
  return rec;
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
  filesNote.textContent = [ok, ...problems.map((p) => `Could not open ${p}.`), takeOwnRenamed(), areaNews()].filter(Boolean).join(' ');
}

/** Frames the given elements where they are drawn now. */
function zoomToElements(list) {
  const box = new THREE.Box3();
  for (const e of list) box.union(drawnBox(e));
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
      const v = [...row.querySelectorAll('input[data-axis]')].map((x) => U.fromUnit('length', Number(x.value) || 0));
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
  // a drawing's details: kept open or closed as the list is drawn again (toggle does not bubble)
  $('#fl-list').addEventListener('toggle', (ev) => {
    const key = ev.target.matches?.('details.fl-dwg') && ev.target.closest('li[data-key]')?.dataset.key;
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

// ---------- Areas (areas.js, faces.js, areascene.js; CONTEXT.md: Area, Area type) ----------
// Faces of elements marked with a click, for formwork, paint and the like. Each is an item of its
// own: selected, hidden, coloured, filtered, counted in Quantities, with its own parameters. The
// card on the rail holds the types; while it marks (areaMode), a click takes a whole face.
const areaNote = (text, button = null, error = false) => noteIn($('#a-note'), text, button, error);
const AREA_NOTES = {
  on: 'Click a face: the whole face becomes an area of the type picked below. Click it again to take it off. Esc stops.',
  off: 'Click an area to see it. Click faces marks more.',
  parts: 'Click a face: the part of it that other elements leave free, up to them, becomes an area of the type picked below. Click it again to take it off. Esc stops.',
};
const areaNoteOn = () => AREA_NOTES[areas.by ? 'parts' : 'on'];

/** The Areas made again from the list, in the batches and the indexes; what is drawn and counted follows after. */
function placeAreas() {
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
  const active = filterActive(filter);
  for (const a of areaItems.all) {
    byObject.set(a.obj, a);
    byKey.set(a.key, a);
    a.d.own = a.split ? { ...ownParams.row(wholeKey(a)), ...ownParams.row(a.key) } : ownParams.row(a.key);
    a.text = searchText(a.d);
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
    for (const a of r.gone) marked.delete(a);
    if (selection.keep((x) => !gone.has(x))) selectionChanged();
  }
  return r;
}

/**
 * After the list changed, or what it lies on: the Areas drawn at once; what reads them (Filter,
 * Colour by, Quantities, the lists) a moment later, so clicking face after face stays quick on a
 * big model. now: at once too; data: false: the caller does it. While the Parts are being cut,
 * the end of that does all of it (recut).
 */
function updateAreas({ now = false, data = true } = {}) {
  if (cutting || (!areas.list.length && !areaItems.size)) { renderAreas(); return; }
  placeAreas();
  look.setParts([...parts.all, ...areaItems.all]);
  look.refreshThese(areaItems.all);
  renderAreas();
  if (selection.current?.area) showPanel(selection.current.obj);   // its type, its numbers
  if (now) areaDataNow(); else if (data) areaDataSoon();
  invalidate(2);
}
function areaDataNow() {
  refreshFilterData();
  resolveOwnClashes();   // an own parameter called as one of the Areas' numbers
  countMatches();
  if (colourField()) { colourElements(); renderLegend(); }
  applyVisibility();
}
const areaDataSoon = debounce(areaDataNow, 250);

/** After a change: into the Undo history, a note with Undo. */
function areaDone(r, more = '') {
  if (r.error) { areaNote(`${r.error}.`, null, true); return false; }
  const step = r.step;
  if (!step) return false;
  areaSteps.add(step);
  undoHistory.push(step);
  areasDirty = true;
  renderViews();
  updateAreas();
  areaNote(`${step.text}${typeof more === 'function' ? more() : more}.`, { label: 'Undo', run: () => {
    const at = undoHistory.indexOf(step);
    if (at >= 0) undoHistory.splice(at, 1);
    undoArea(step);
  } });
  return true;
}
function undoArea(step) {
  areas.undo(step);
  areasDirty = true;
  renderViews();
  updateAreas();
  areaNote(`Undone: ${step.text}.`);
}

const selectedAreas = () => selection.all.filter((e) => e.area);
/** Takes Areas off; of a split one only the pieces given. */
const removeAreas = (list) => areaDone(areas.takeOff(list.map((a) => ({ id: a.id, zone: a.split ? a.zoneId : null, name: zoneNamed(a.zoneId), all: a.split ? a.mark.items.map((x) => x.zoneId) : [] }))));

/** A Zone's name by its id; '' or null: of what is in none. */
const zoneNamed = (id) => zones.get(id)?.name ?? NO_ZONE;
/** Every key own values of an Area may be kept by: its own, and its pieces' in the Zones there are. */
const areaKeys = (a) => [areaKey(a), ...(a.split ? ['', ...zones.list.map((z) => z.id)].map((z) => pieceKey(a, z)) : [])];
/** How much of a face is in each Zone (AreaItems.zonesOn), in words: "Zone 1 5.20 m², Zone 2 3.10 m²"; '' when all of it is in one. */
function zonesText(list, type, sep = ', ', most = 4) {
  if (!(list?.length > 1)) return '';
  const some = list.slice(0, most).map((z) => `${zoneNamed(z.zone)} ${U.area(measured(z.face, type).net)}`);
  return [...some, ...(list.length > most ? [`${list.length - most} more`] : [])].join(sep);
}
/** The same for the Areas (ids) as they are now: ", by zone: ...", for a note; '' when none is split. */
function splitText(ids) {
  const texts = areaItems.marks.filter((m) => ids.includes(m.id)).map((m) => zonesText(m.items.map((x) => ({ zone: x.zoneId, face: x.face })), areas.type(m.type))).filter(Boolean);
  return texts.length ? `, by zone: ${texts.slice(0, 2).join('; ')}${texts.length > 2 ? '; …' : ''}` : '';
}

/** The whole face under the pointer (AreaItems.faceAt, with where it was clicked), or null. passing: 'heavy' on an element too big to work out for a pointer passing over; moving: 'wait' on one that takes longer than a pointer on its way should. */
function areaFaceAt(ev, passing = false, moving = false) {
  rayFrom(ev);
  const hit = firstHit();
  if (!hit?.face) return null;
  // a Part's face is looked at with its Element's
  const isHeavy = (quick) => areaItems.isHeavy(hit.e, quick) || (!!hit.e.part && areaItems.isHeavy(hit.e.of, quick));
  if (passing && isHeavy(false)) return 'heavy';
  if (moving && isHeavy(true)) return 'wait';
  const at = frames.raysAsBuilt ? hit.point : frames.built(hit.e, hit.point);
  let found = areaItems.faceAt(hit.e, at, hit.normal);
  // to be split at the Zones, or to draw on: all of the Element's face, not the Part's
  if (found && (areas.split || zoneForm?.area?.draw)) found = areaItems.hostFace(found, at, hit.normal);
  return found && { found, at, normal: hit.normal };
}

/** What of a face's openings, and of the spots Elements cover in it (areas.js measured), is deducted and what not, in words; '' without any. */
const openingsText = (m, type) => [m.openings > 0 ? `openings of ${U.area(m.openings)} deducted` : '',
  m.kept > 0 ? `${U.area(m.kept)} of openings under ${limitText(type)} not deducted` : '',
  m.covered > 0 ? `${U.area(m.covered)} covered by elements deducted` : '',
  m.coveredKept > 0 ? `${U.area(m.coveredKept)} covered in spots under ${limitText(type)} not deducted` : ''].filter(Boolean).join(', ');

/** What an Area on x (an Element or a Part) keeps of the point it is found by, facing normal (Vector3s, as built): areas.js. */
function areaSpec(x, at, normal) {
  const host = x.of ?? x;
  return { on: host.key, part: x.part ? x.zone ?? '' : null, ...frames.toOwn(x.model, at, normal), c: frames.toOwn(x.model, host.box0.getCenter(new THREE.Vector3()), normal).p };
}

/** The face found by areaFaceAt, or the part of it there, an Area of the type picked. t: AreaItems.target; instead: Areas (ids) it takes the place of. */
function markArea(f, t, instead = t.instead) {
  const { x, face } = t, type = areas.type(areas.active);
  areas.show(type.id, true);
  // a part is kept by a point well inside it: what stands against the face may move a little
  const at = !t.cut && face.at ? new THREE.Vector3(...to3(face.flat.plane, face.at)).add(f.found.c) : f.at;
  const r = areas.add({ ...areaSpec(x, at, f.normal), cut: t.cut, shape: !!t.like?.shape, by: t.by, split: areas.split }, instead);
  if (r.area?.split) for (const a of r.step.before.list) if (instead.includes(a.id) && a.part != null) ownParams.copy(areaKey(a), pieceKey(r.area, a.part));
  const m = measured(face, type), openings = openingsText(m, type);
  const more = t.by && t.other ? ` (full face ${U.area(measured(t.other, type).net)})` : areas.by && face.curved ? ' (a curved face is marked in full)' : '';
  areaDone(r, () => `: ${U.area(m.net)}${more}${openings ? `, ${openings}` : ''}${splitText([r.area.id])}`);
}

/** What covers a spot of a face (AreaItems.target covered), by name. */
const coverName = (c) => (c?.a ? areaName(c.a) : c?.e ? elementName(c.e) : 'Another element');

/** A click while marking: the face an Area of the type picked, or, one already, no longer. */
let areaClicked = null;
function areaClick(ev) {
  // the second click of a double click would take off what the first one marked
  const again = areaClicked && performance.now() - areaClicked.t < 400 && Math.hypot(ev.clientX - areaClicked.x, ev.clientY - areaClicked.y) < 6;
  areaClicked = { t: performance.now(), x: ev.clientX, y: ev.clientY };
  if (again) return;
  const f = areaFaceAt(ev);
  if (!f) { areaNote('No face there: click a face of an element.', null, true); return; }
  const t = areaItems.target(f.found, areas.active, f.at, areas);
  if (t.mark) removeAreas([t.mark]);
  else if (t.back) areaDone(areas.putBack(t.back.id, t.back.zone, zoneNamed(t.back.zone)));
  else if (t.face) markArea(f, t);
  else {
    // covered there, by one hidden or in the same plane: nothing to mark but all of the face
    areaNote(`${coverName(t.covered)} covers the face there.`, { label: 'Mark the full face', run: () => {
      const parts = areaItems.marks.filter((a) => a.type === areas.active && a.on === t.x && a.face.id === t.whole.id);
      markArea(f, { ...t, face: t.whole, by: null, other: null }, parts.map((a) => a.id));
    } }, true);
  }
  if (ev.pointerType === 'mouse') { const now = areaItems.target(f.found, areas.active, f.at, areas); showAreaFace(now, ev, false, zonesThere(now)); }
}
/** What the Zones will divide the face found into (AreaItems.zonesOn), when they are to: null when not, undefined when quick and not worked out yet. */
const zonesThere = (t, quick = false) => (areas.split && t && !t.mark && !t.back ? areaItems.zonesOn(t, quick) : null);

/** The label by the pointer while marking or picking the Area to cut; none for no text. */
let areaTip = null;
function showAreaTip(text, ev = null, colour = null) {
  if (!areaTip && !text) return;
  if (!areaTip) {
    areaTip = document.createElement('div');
    areaTip.className = 'mlabel live';
    areaTip.id = 'area-tip';
    $('#marks').appendChild(areaTip);
  }
  areaTip.hidden = !text;
  if (!text) return;
  areaTip.textContent = text;
  if (colour) areaTip.style.setProperty('--mc', colour); else areaTip.style.removeProperty('--mc');
  if (ev) areaTip.style.transform = `translate(${Math.round(marksX(ev) + 16)}px, ${Math.round(marksY(ev) + 18)}px)`;
}

/** The face, or the piece of one cut by lines (AreaItems.target), the pointer is over while marking: tinted and outlined in the type's colour (red: a click takes it off), its area by the pointer. null: none. */
let areaOver = null;   // { face, mark: its Area of the type picked, or null, type, group, parts }
function showAreaFace(found, ev = null, heavy = false, parts = null) {   // parts: zonesThere
  const mark = found?.mark ?? null;
  if (found && !found.face) {
    showAreaFace(null);
    showAreaTip(`${coverName(found.covered)} covers the face there`, ev);
    return;
  }
  if (areaOver && (areaOver.face !== found?.face || areaOver.mark !== mark || areaOver.type !== areas.type(areas.active) || (parts && areaOver.parts !== parts))) {
    overlay.remove(areaOver.group);
    areaOver.group.traverse((m) => { m.geometry?.dispose(); m.material?.dispose(); });
    areaOver = null;
    invalidate();
  }
  if (!found) { showAreaTip(heavy ? 'A big element: click to mark the face' : '', ev); return; }
  const drawing = !!zoneForm?.area?.draw;   // the click takes it to draw on (Draw a shape), and nothing off
  const type = areas.type(areas.active), color = mark && !drawing ? '#e34948' : type.colour;
  if (!areaOver) {
    const group = new THREE.Group();
    group.name = 'face to mark';
    const { positions } = AreaItems.sheet(found, 0.003);
    const fill = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(positions, 3)),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12 }));
    const edge = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute((parts?.length ? parts.flatMap((z) => z.face.border) : found.face.border).flat(2), 3)),
      new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true }));
    edge.renderOrder = 11;
    group.add(fill, edge);
    group.position.copy(found.c).add(found.x.offset);
    overlay.add(group);
    areaOver = { face: found.face, mark, type, group, parts };
    invalidate();
  }
  const m = measured(found.face, type), openings = openingsText(m, type);
  // both choices before the click, where they differ
  const other = found.other && `${found.by ? 'full face' : 'cut by elements'}: ${U.area(measured(found.other, type).net)}`;
  const byZone = zonesText(parts, type, '\n'), name = found.mark?.split || found.back ? `${type.name}, ${zoneNamed(found.back?.zone ?? mark.zoneId)}` : type.name;
  showAreaTip(`${U.area(m.net)}\n${byZone ? `${byZone}\n` : ''}${other ? `${other}\n` : ''}${openings ? `${openings}\n` : ''}` +
    (drawing ? (found.face.flat ? `${type.name}: click to draw on ${mark ? areaName(mark) : 'it'}` : 'curved: shapes go on flat faces only')
      : mark ? `${name}: click to take it off` : found.back ? `${name}: click to put it back` : name), ev, color);
}
/** The pointer passing over while marking: at once what is quick to work out, the rest when it has rested a moment. */
const AREA_REST = 120;   // ms
let areaRest = 0;
function areaHover(ev, onHandle, rested = false) {
  clearTimeout(areaRest);
  const f = onHandle ? null : areaFaceAt(ev, true, !rested);
  if (f === 'heavy') { showAreaFace(null, ev, true); return; }
  const t = f && f !== 'wait' ? areaItems.target(f.found, areas.active, f.at, { by: areas.by, near: areas.near, toDraw: !!zoneForm?.area?.draw }, !rested) : null;
  const parts = zonesThere(t, !rested);
  showAreaFace(t, ev, false, parts ?? null);
  if (f && (!t || t.later || parts === undefined) && !rested) areaRest = setTimeout(() => { if ((clickModes.is(areaMode) || zoneForm?.area?.draw) && !down) areaHover(ev, false, true); }, AREA_REST);
}

// ---------- an Area cut by lines ----------
/**
 * Cut with lines: the sketch tools (as + Sketch in Zones) on an Area's flat face, with the lines
 * it is cut by already; without one, the next click picks it. Finish: each piece an Area.
 */
function cutArea(a = null) {
  sketchInAreas({ area: {} });
  if (a) drawOnArea(a); else renderZoneForm();
  areaNote('');
}

/** The sketch's tools in the Areas card, for what the next click picks. */
function sketchInAreas(more) {
  if ($('#areas').hidden) togglePanel($('#tb-areas'), $('#areas'), true);
  clickModes.end(sketchMode);
  select(null);
  zoneForm = { ...newSketch(), ...more };
  clickModes.start(sketchMode);
}

/** Draw a shape: the same tools on a face with no Area yet; Finish: what is inside each closed shape is an Area of the type picked. */
function drawShape() {
  sketchInAreas({ tool: 'rect', area: { draw: true } });
  renderZoneForm();
  areaNote('');
}

/** The click that picks the face to draw a shape on. On one with an Area of the type there already: the drawing there, with its lines. */
function pickFaceToDraw(ev) {
  const f = areaFaceAt(ev);
  if (!f) { areaNote('No face there: click a flat face of an element.', null, true); return; }
  if (!f.found.face.flat) { areaNote('That face is curved: shapes go on flat faces only.', null, true); return; }
  const t = areaItems.target(f.found, areas.active, f.at, { by: areas.by, near: areas.near, toDraw: true }), there = t.mark ?? t.like;
  if (!there && !t.face) {
    areaNote(`${coverName(t.covered)} covers the face there.`, { label: 'Draw on the full face', run: () => { if (zoneForm?.area?.draw) drawOnFace(f, { ...t, face: t.whole, by: null }); } }, true);
    return;
  }
  clearTimeout(areaRest);
  showAreaFace(null);
  areaNote(there && !there.shape ? `${areaName(there)}, ${areas.type(there.type).name}, is there already: what you draw cuts it.` : '');
  if (there) drawOnArea(there, 'rect'); else drawOnFace(f, t);
}

/** A flat face about its solid's middle c, as the sketch takes one: about nothing, as built. */
const sketchFace = (flat, c) => ({ ...flat, plane: { ...flat.plane, origin: flat.plane.origin.map((x, i) => x + c.getComponent(i)) } });

/** The sketch on a face with no Area of the type (areaFaceAt, AreaItems.target), or the part of it Elements leave. */
function drawOnFace({ found: { x, c }, at, normal }, t) {
  const face = sketchFace(t.face.flat, c);
  Object.assign(zoneForm, {
    e: x.of ?? x, face, axes: faceAxes(face), lines: [],
    area: { whole: t.face, c, was: [], old: [], shape: true, cut: false, model: x.model, type: areas.type(areas.active), spec: { ...areaSpec(x, at, normal), by: t.by }, zoned: !x.part && !!x.parts },
  });
  sketchChanged();
}

/** The click that picks the Area to cut. */
function pickAreaToCut(ev) {
  const a = byObject.get(elementAt(ev)?.obj);
  if (!a?.area) { areaNote('No area there: click one marked before (Click faces marks them).', null, true); return; }
  if (a.face.curved) { areaNote('That one is on a curved face: lines cut flat faces only.', null, true); return; }
  showAreaTip(null);
  areaNote('');
  drawOnArea(a);
}

/** The sketch on an Area's whole face, or the part of it Elements leave, with the lines that cut it now. tool: to begin with (else Modify when there are lines). */
function drawOnArea(a, tool = null) {
  const whole = a.base, c = a._c, flat = whole.flat, face = sketchFace(flat, c);
  const there = areaItems.together(a), was = there.map((x) => ({ id: x.id, piece: x.lined ? x.face.piece : null }));
  // shapes: which of the pieces the lines made are marked
  const old = a.shape && areaItems.piecesOf(a).map((x) => ({ ...x, id: there.find((y) => !y.lined || y.face === x)?.id ?? null }));
  const lines = (a.lined || a.shape ? a.cutLines : []).map((l) => ({ points: l.points.map((q) => to2(flat.plane, q)), closed: l.closed }));
  Object.assign(zoneForm, {
    e: a.of, face, axes: faceAxes(face), lines, tool: tool ?? (lines.length ? 'modify' : 'line'),
    area: { whole, c, was, cut: a.lined, model: a.model, type: areas.type(a.type), ...(old ? { shape: true, old } : {}) },
  });
  sketchChanged();
}

/** Areas cut by what stands against their face (by 'elements'), each the part it was clicked in, or all of the face again (null). */
function setAreaBy(list, by) {
  const ids = [], at = {}, drop = [], none = [], marks = [...new Set(list.map((a) => a.mark))];
  if (by) {
    for (const a of marks.filter((x) => !x.by && x.whole.flat)) {
      const part = areaItems.cutOf(a, areas.near), plane = a.whole.flat.plane;
      if (!part) { none.push(a); continue; }
      if (part.piece) at[a.id] = frames.toOwn(a.model, new THREE.Vector3(...to3(plane, part.at)).add(a._c).sub(a._by), new THREE.Vector3(...normalOf(plane))).p;
      ids.push(a.id);
    }
  } else {
    // one full face for all of its parts; a piece cut by lines, or a shape, takes in only what is in it
    for (const a of marks.filter((x) => x.by)) {
      if (drop.includes(a.id)) continue;
      ids.push(a.id);
      drop.push(...areaItems.fullOf(a).map((x) => x.id));
    }
  }
  const left = none.length ? `${none.map((a) => areaName(a)).join(', ')} ${none.length === 1 ? 'is' : 'are'} covered all over: left as ${none.length === 1 ? 'it is' : 'they are'}` : '';
  const r = areas.setBy(ids, by, { at, drop });
  if (r.step) areaDone(r, left && `. ${left}`); else if (left) areaNote(`${left}.`, null, true);
}

/** Areas given another type, a split one with all its pieces; those on a face that one of that type has already stay as they are: it would count twice. */
function setAreaType(list, type) {
  const { free, taken } = areaItems.freeFor([...new Set(list.map((a) => a.mark))], type), names = (marks) => [...new Set(marks.map((m) => areaName(m)))].join(', ');
  const left = taken.length ? `${names(taken.map((x) => x.m))} ${taken.length === 1 ? 'stays as it is: its face is' : 'stay as they are: their faces are'} ${areas.type(type).name} already (${names(taken.map((x) => x.by))})` : '';
  const more = list.some((a) => a.split && free.includes(a.id) && a.mark.items.some((x) => !list.includes(x))) ? ', with all its pieces' : '';
  if (!areaDone(areas.setType(free, type), `${more}${left && `. ${left}`}`) && left) areaNote(`${left}.`, null, true);
}

/** Areas divided by the Zones, or whole again; the same ones stay selected, as they are then. */
function setAreaSplit(list, on) {
  const ids = [...new Set(list.map((a) => a.id))];
  if (!areaDone(areas.setSplit(ids, on), () => splitText(ids))) return;
  if (selection.set(areaItems.all.filter((a) => ids.includes(a.id) && look.of(a) === 'shown'))) selectionChanged();
}

/** What Finish makes of an Area's face: how many pieces and how big, the biggest first. */
function areaCutText(f) {
  const mine = f.result.pieces.filter(willMark).map((x) => x.area).sort((x, y) => y - x);
  const off = f.result.pieces.filter((x) => !willMark(x) && (!f.area.shape || x.inside)).length;
  if (f.area.shape && !mine.length) return 'Draw a closed shape: a rectangle, or lines back to their first point.';
  if (!f.area.shape && f.result.pieces.length < 2) return f.area.cut ? 'No line across it: Finish makes it one whole area again.' : 'Draw a line across the area, or a closed shape on it.';
  const some = mine.slice(0, 5).map((x) => U.area(x)), more = mine.length - some.length;
  const last = more ? `${more} smaller` : some.pop();
  return `${plural(mine.length, f.area.shape ? 'shape' : 'piece')}: ${some.length ? `${some.join(', ')} and ${last}` : last}. ${mine.length > 1 || !f.area.shape ? 'Each becomes an area of its own.' : 'It becomes an area.'}${off ? ` Grey: not marked, ${off === 1 ? 'it stays' : 'they stay'} so.` : ''}`;
}

/** Finish: the Areas on the face are its pieces now; the ones new take the type and own values of the one they were part of. */
function finishAreaCut() {
  const f = zoneForm;
  if (!sketchOk(f)) { areaNote(f.area.shape ? 'Draw a closed shape first.' : 'Draw a line across the area first.', null, true); return; }
  const { was, model: rec, shape, spec, type } = f.area, pl = f.face.plane, n = new THREE.Vector3(...normalOf(pl));
  // to a thousandth of a millimetre: enough, and short in the file
  const own = (q) => frames.toOwn(rec, new THREE.Vector3(...to3(pl, q)), n).p.map((x) => Math.round(x * 1e6) / 1e6);
  const drawn = [...f.lines, ...(f.at.length >= 2 ? [{ points: f.at, closed: false }] : [])];
  const cut = shape || f.result.pieces.length > 1 ? drawn.map((l) => ({ points: l.points.map(own), closed: !!l.closed })) : null;
  const made = f.result.pieces.filter(willMark);
  if (spec) {   // the first shapes on that face
    areas.show(type.id, true);
    clickModes.end(sketchMode);
    const r = areas.draw(made.map((x) => ({ ...spec, p: own(x.at), cut, shape: true, type: type.id, split: areas.split })));
    areaDone(r, () => `: ${made.map((x) => U.area(x.area)).join(', ')}${splitText(r.areas.map((a) => a.id))}`);
    return;
  }
  const pieces = made.map((x) => ({ from: x.from, keep: x.keep, p: own(x.at), ...(x.fresh ? { like: was[0].id } : {}) }));
  const r = areas.cut(was.map((x) => x.id), pieces, cut);
  clickModes.end(sketchMode);
  if (!r.step) { areaNote(pieces.length ? 'That area is not in the list any more.' : 'Nothing of it would be left marked: it stays as it was.', null, true); return; }
  for (const x of r.added) if (x.from) { const to = areaKeys(x.area); areaKeys(x.from).forEach((k, i) => ownParams.copy(k, to[i])); }
  areaDone(r, cut && !shape ? '. Click a piece to see it; Delete takes it off' : '');
}

/** The Areas Click mode: its card is open and Click faces is on. */
const areaMode = {
  name: 'areas',
  start() {
    select(null);
    viewport.classList.add('measuring');
    areaNote(areaNoteOn());
    renderAreas();
  },
  end() {
    viewport.classList.remove('measuring');
    clearTimeout(areaRest);
    showAreaFace(null);
    areaNote(AREA_NOTES.off);
    renderAreas();
  },
  click: (ev) => areaClick(ev),
  dblclick() {},   // two faces clicked fast: no zoom
  hover: areaHover,
  leave() { clearTimeout(areaRest); showAreaFace(null); },
  escape: () => clickModes.end(areaMode),
};

/**
 * A type of Areas, for the picker: drawn as it is picked, and one step for Undo when it closes,
 * however much the slider was dragged.
 */
let typesKept = false;   // the types' rows are up to date: not made again under a click on its way
let paintFrame = 0;
function typeColour(id) {
  const now = () => { const t = areas.type(id); return { colour: t?.colour ?? '#a0a0a0', transparency: t?.transparency ?? 0 }; }, start = now();
  const opener = () => document.querySelector(`#a-types li[data-id="${id}"] .a-col`);
  const put = (paint) => {
    if (!areas.paint(id, paint)) return;
    const { colour: c, transparency: t } = now(), b = opener();
    if (b) { b.style.background = swatchBackground(c, t); b.setAttribute('aria-label', swatchLabel(areas.type(id).name, t)); }
    syncPicker(document.activeElement?.closest?.('#cpick .field, #cp-alpha') ?? null);
    paintFrame ||= requestAnimationFrame(() => {
      paintFrame = 0;
      for (const a of areaItems.all) AreaItems.paint(a, areas.type(a.type).colour);
      look.refreshThese(areaItems.all);
    });
  };
  return {
    type: id, label: areas.type(id).name, scroller: $('#areas .f-body'), opener,
    colour: () => now().colour, transparency: () => now().transparency,
    pick: (hex) => put({ colour: hex }), fade: (t) => put({ transparency: t }),
    done() {
      const picked = now();
      if (!areas.paint(id, start)) return;   // as it was, or gone
      typesKept = true;
      areaDone(areas.editType(id, picked));
      typesKept = false;
    },
  };
}

function renderAreas() {
  const on = clickModes.is(areaMode);
  const badge = $('#tb-areas-n');
  badge.hidden = !areas.list.length;
  badge.textContent = String(areas.list.length);
  const b = $('#a-mark');
  b.setAttribute('aria-pressed', String(on));
  b.lastChild.textContent = on ? 'Clicking faces' : 'Click faces';
  const sums = new Map(areas.types.map((t) => [t.id, { n: 0, net: 0 }]));
  for (const m of areaItems.marks) { const x = sums.get(m.type); if (x && m.items.length) { x.n++; for (const a of m.items) x.net += a.m.net; } }
  const list = $('#a-types'), busy = document.activeElement?.closest?.('#a-types li')?.dataset.id, what = document.activeElement?.className;
  if (!typesKept) list.innerHTML = areas.types.map((t) => {
    const { n, net } = sums.get(t.id), name = esc(t.name);
    return `<li data-id="${t.id}"${t.id === areas.active ? ' aria-current="true"' : ''}>` +
      `<input type="radio" class="a-use" name="a-use" aria-label="Clicks mark ${name}" title="Clicks mark this type"${t.id === areas.active ? ' checked' : ''}>` +
      `<button type="button" class="a-col" style="background:${swatchBackground(t.colour, t.transparency)}" title="Change its colour in the model or its transparency"` +
      ` aria-label="${esc(swatchLabel(t.name, t.transparency))}" aria-haspopup="dialog" aria-expanded="${cpTarget?.type === t.id}"></button>` +
      `<input class="a-name" value="${name}" aria-label="Name of ${name}" maxlength="60" autocomplete="off">` +
      `<button type="button" class="link a-sum" data-aa="select" title="Select them"${n ? '' : ' disabled'}>${n ? `${n} · ${esc(U.area(net))}` : 'none yet'}</button>` +
      `<button type="button" class="icon" data-aa="show" aria-pressed="${!t.off}" title="${t.off ? 'Not shown: show them' : 'Shown: do not show them'}" aria-label="Show ${name}">${t.off ? ICONS.hide : ICONS.eye}</button>` +
      `<button type="button" class="icon" data-aa="remove" title="Remove this type and its areas" aria-label="Remove ${name}"${areas.types.length > 1 ? '' : ' disabled'}>×</button>` +
      // the size openings are deducted from: of the type picked, and wherever there is one
      (t.min || t.id === areas.active ? `<label class="a-lim" title="Openings smaller than this are not deducted from the areas of this type. Empty: every opening is deducted">Not deducted: openings under ` +
        `<input class="field a-min" inputmode="decimal" autocomplete="off" placeholder="–" value="${t.min ? U.areaInput(t.min) : ''}" aria-label="Openings under this size are not deducted from ${name}, in ${U.unitOf('area')}"> ${U.unitOf('area')}</label>` : '') + '</li>';
  }).join('');
  if (busy) list.querySelector(`li[data-id="${busy}"] .${CSS.escape(what.split(' ').at(-1) || 'a-name')}`)?.focus();
  for (const x of document.querySelectorAll('#a-by button')) x.setAttribute('aria-pressed', String((x.dataset.by || null) === areas.by));
  $('#a-split-row').hidden = !zones.list.length && !areas.split;
  $('#a-split').checked = areas.split;
  $('#a-near-row').hidden = !areas.by && !areas.list.some((a) => a.by);
  if (document.activeElement !== $('#a-near')) $('#a-near').value = nearInput();
  $('#a-near-u').textContent = `${U.unitOf('length')} away`;
  renderAreasChanged();
  $('#a-qto').hidden = !areaItems.size;
  $('#a-cut').disabled = !areaItems.size;
  const lost = $('#a-lost'), k = areaItems.lost.length;
  lost.hidden = !k;
  if (k) {
    noteIn(lost, `${k === 1 ? `${areaName(areaItems.lost[0])} is` : `${k} areas are`} not counted: ${k === 1 ? 'its face is' : 'their faces are'} no longer there, or counted by another area (the element or its zones changed).`,
      { label: k === 1 ? 'Remove it' : 'Remove them', run: () => areaDone(areas.remove(areaItems.lost.map((a) => a.id))) });
  }
}

const nearInput = () => String(Number(U.inUnit('length', areas.near).toPrecision(10)));

/** Which Areas a File that came, went or moved changed, until OK; the button on the rail shows it too. */
function renderAreasChanged() {
  const el = $('#a-changed'), list = areaItems.marks.filter((a) => a.items.length && areaItems.changed.has(a.id)), badge = $('#tb-areas-n');
  el.hidden = !list.length;
  badge.classList.toggle('news', !!list.length);
  badge.title = list.length ? `${plural(list.length, 'area')} changed with the model` : '';
  if (!list.length) return;
  const some = list.slice(0, 4).map((a) => { const x = areaItems.changed.get(a.id); return `${areaName(a)} ${U.area(x.was, { unit: false })} → ${U.area(x.now)}`; });
  noteIn(el, `Changed with the model: ${some.join(', ')}${list.length > 4 ? ` and ${list.length - 4} more` : ''}.`, { label: 'Select', run: () => {
    clickModes.end(areaMode);
    if (selection.set(list.flatMap((a) => a.items).filter((a) => look.of(a) === 'shown'))) selectionChanged();
    renderAreasChanged();
  } });
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.className = 'link';
  ok.textContent = 'OK';
  ok.addEventListener('click', () => { areaItems.changed.clear(); renderAreasChanged(); });
  el.append(' ', ok);
}
/** For the note in Files on what a File did: how many Areas it changed, once; '' for none. */
let areasTold = '';
function areaNews() {
  const now = [...areaItems.changed].map(([id, x]) => `${id} ${x.now}`).join(), n = areaItems.changed.size;
  if (now === areasTold) return '';
  areasTold = now;
  return n ? `${plural(n, 'area')} changed with it: see Areas.` : '';
}

/** Quantities of the Areas alone, a row for each type, and in it one for each Zone when some are split at them. */
function quantitiesOfAreas() {
  qto.spec = { groupBy: ['Type', ...(areaItems.all.some((a) => a.split) ? ['Zone'] : [])], columns: [countColumn(), ...['Net area', 'Openings', ...(areas.types.some((t) => t.min) ? ['Openings not deducted'] : []),
    ...['Covered by elements', 'Covered not deducted'].filter((name) => areaItems.all.some((a) => a.d.paramNumbers[name] > 0)), 'Gross area'].map((name) => ({ name, agg: 'sum' }))], itemize: false, sort: null, of: 'areas' };
  saveQto();
  if (qtoEl.hidden) togglePanel($('#tb-qto'), qtoEl, true);
  renderQto();
}

/** The first limit for openings typed: Quantities with the Areas' Openings in it also gets what is not deducted. */
function addKeptColumn() {
  const list = qto.spec.columns, at = list.findIndex((c) => c.name === 'Openings' && c.formula == null);
  if (at < 0 || list.some((c) => c.name === 'Openings not deducted')) return;
  list.splice(at + 1, 0, { name: 'Openings not deducted', agg: 'sum' });
  saveQto();
  if (!qtoEl.hidden) renderQto();
}

function setupAreas() {
  $('#a-close').addEventListener('click', () => togglePanel($('#tb-areas'), $('#areas'), false));
  $('#a-mark').addEventListener('click', () => { if (!clickModes.end(areaMode)) clickModes.start(areaMode); });
  $('#a-cut').addEventListener('click', () => {
    const one = selectedAreas();
    cutArea(one.length === 1 && !one[0].face.curved ? one[0] : null);
  });
  $('#a-draw').addEventListener('click', drawShape);
  $('#a-new').addEventListener('click', () => {
    const r = areas.addType();
    if (areaDone(r)) { const f = $(`#a-types li[data-id="${r.type.id}"] .a-name`); f?.focus(); f?.select(); }
  });
  $('#a-qto').addEventListener('click', quantitiesOfAreas);
  for (const b of document.querySelectorAll('#a-by button')) {
    b.addEventListener('click', () => {
      if (areas.cutBy(b.dataset.by || null)) areasDirty = true;
      if (!clickModes.is(areaMode)) clickModes.start(areaMode); else { areaNote(areaNoteOn()); renderAreas(); }
      renderViews();
    });
  }
  $('#a-split').addEventListener('change', (ev) => {
    if (areas.splitBy(ev.target.checked)) areasDirty = true;
    ev.target.blur();   // the keys back to the model
    if (!clickModes.is(areaMode)) clickModes.start(areaMode);
    renderViews();
  });
  const near = $('#a-near');
  near.addEventListener('change', () => {
    const m = U.readLength(near.value);
    areaDone(m == null ? { error: 'Type a distance such as 0.01, or 1 cm' } : areas.setNear(m));
    near.value = nearInput();
  });
  near.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') near.value = nearInput();
    if (ev.key === 'Enter' || ev.key === 'Escape') near.blur();
  });
  const list = $('#a-types'), idOf = (el) => el.closest('li[data-id]')?.dataset.id;
  list.addEventListener('change', (ev) => {
    const t = ev.target, id = idOf(t);
    if (t.matches('.a-use')) {
      if (areas.use(id)) areasDirty = true;
      if (!clickModes.is(areaMode)) clickModes.start(areaMode); else renderAreas();
    } else if (t.matches('.a-name') && !areaDone(areas.editType(id, { name: t.value }))) t.value = areas.type(id).name;
    else if (t.matches('.a-min')) {
      const min = t.value.trim() ? U.readArea(t.value) : null, was = areas.type(id).min;
      if (t.value.trim() && (min == null || min < 0)) areaNote('Type a size such as 2.5, or leave it empty: then every opening is deducted.', null, true);
      else {
        const first = !areas.types.some((x) => x.min);
        if (areaDone(areas.editType(id, { min })) && first) addKeptColumn();
      }
      if (areas.type(id).min === was) t.value = was ? U.areaInput(was) : '';
    }
  });
  list.addEventListener('keydown', (ev) => {
    if (!ev.target.matches('.a-name, .a-min')) return;
    if (ev.key === 'Enter') ev.target.blur();
    else if (ev.key === 'Escape') {
      const t = areas.type(idOf(ev.target));
      ev.target.value = ev.target.matches('.a-name') ? t.name : t.min ? U.areaInput(t.min) : '';
      ev.target.blur();
    }
  });
  list.addEventListener('click', (ev) => {
    const swatch = ev.target.closest('.a-col');
    if (swatch) {   // as the legend's: again, and the picker closes
      const type = idOf(swatch);
      if (cpTarget?.type === type) closeColourPicker(true); else openColourPicker(typeColour(type));
      return;
    }
    const b = ev.target.closest('button[data-aa]'), id = b && idOf(b);
    if (!id) return;
    if (b.dataset.aa === 'remove') areaDone(areas.removeType(id));
    else if (b.dataset.aa === 'show') { areas.show(id, !!areas.type(id).off); areasDirty = true; updateAreas(); }
    else {
      clickModes.end(areaMode);
      if (areas.show(id, true)) updateAreas({ now: true });
      const shown = areaItems.all.filter((a) => a.type === id && look.of(a) === 'shown');
      if (selection.set(shown)) selectionChanged();
    }
  });
  for (const b of document.querySelectorAll('#q-of button')) {
    b.addEventListener('click', () => {
      if (b.dataset.of === 'both') delete qto.spec.of; else qto.spec.of = b.dataset.of;
      saveQto();
      renderQto();
    });
  }
  // in the details panel: its type, Remove, its element
  panel.addEventListener('change', (ev) => {
    const list = selectedAreas();
    // of a split one: all of its pieces
    if (ev.target.id === 'a-type' && ev.target.value) {
      setAreaType(list, ev.target.value);
      const now = new Set(selectedAreas().map((a) => a.type)), box = $('#a-type');   // those that stayed
      if (box) box.value = now.size === 1 ? [...now][0] : '';
    }
    else if (ev.target.id === 'a-split-these') setAreaSplit(list, ev.target.checked);
  });
  panel.addEventListener('click', (ev) => {
    const act = ev.target.closest('[data-area-act]')?.dataset.areaAct;
    if (act === 'remove') removeAreas(selectedAreas());
    else if (act === 'full' || act === 'by') setAreaBy(selectedAreas(), act === 'by' ? 'elements' : null);
    else if (act === 'cut' && selection.current?.area) cutArea(selection.current);
    else if (act === 'host' && selection.current?.area) select(selection.current.on.obj);
  });
  renderAreas();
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
  setupAreas();
  for (const b of document.querySelectorAll('.tool[aria-controls]')) {   // the rail's and the top bar's (Quantities)
    const section = document.getElementById(b.getAttribute('aria-controls'));
    b.addEventListener('click', () => togglePanel(b, section));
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
  if (flight) {
    flight.t = Math.min(flight.t + 1 / 30, 1);
    const k = ease(flight.t);
    camera.position.lerpVectors(flight.fromPos, flight.toPos, k);
    controls.target.lerpVectors(flight.fromTgt, flight.toTgt, k);
    if (flight.t >= 1) flight = null;
    moving = true;
  }
  if (controls.update() && cameraShiftPx() > 0.5) moving = true;
  if (cuts.drag || boxEdit.drag) moving = true;
  hover();
  sketchGridFollow();
  if (moving || moved) { invalidate(); setMoving(true, now); }
  else if (motion.active && now > motion.until) setMoving(false, now);
  if (needsRender <= 0) { motion.last = 0; return; }   // frame times count only for frames in a row
  needsRender--;
  if (motion.active) adaptResolution(now);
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
   * shows), whether it is shown and where (its middle, client px), whether a label higher in the
   * list covers it, and the Parts and Elements it may go with (the first shown taken).
   */
  zoneLabels: () => zoneLabels.map((l) => {
    const s = l.spots.find((y) => look.of(y.x) === 'shown');
    const r = l.el.hidden ? null : l.el.getBoundingClientRect();
    return {
      id: l.id, text: l.el.textContent, at: (s ?? l.spots[0]).at.toArray(), drawn: s ? frames.drawn(s.x, s.at).toArray() : null, shown: !l.el.hidden,
      covered: !!l.covered, screen: r && [r.left + r.width / 2, r.top + r.height / 2], on: l.spots.map((y) => y.x.key),
    };
  }),
  /** The sketch being drawn: the Element, its plane, the lines, the pieces' areas, the ends carried on; null when none. */
  sketch: () => (zoneForm?.kind === 'sketch' ? {
    on: clickModes.is(sketchMode), element: zoneForm.e?.key ?? null, plane: zoneForm.face?.plane ?? null, edit: zoneForm.edit ?? null,
    lines: zoneForm.lines.map((l) => ({ points: l.points, closed: l.closed })), at: zoneForm.at,
    tool: zoneForm.tool, axes: zoneForm.axes, step: zoneForm.step, snapGrid: zoneForm.snapGrid,
    aim: zoneForm.aim ? { q: zoneForm.aim.q, snapped: zoneForm.aim.snapped, mark: zoneForm.aim.guide?.mark ?? null, kind: zoneForm.aim.guide?.kind ?? null } : null,
    pick: zoneForm.tool === 'edge' && zoneForm.aim?.on ? {
      kind: zoneForm.aim.on.kind, points: zoneForm.aim.chain.points.length, closed: zoneForm.aim.chain.closed, side: zoneForm.aim.side,
      line: pickLine(zoneForm, zoneForm.aim)?.points ?? null,
    } : null,
    tip: sketchTip && !sketchTip.hidden ? sketchTip.textContent : null,
    sel: zoneForm.sel, dim: zoneForm.dim?.text ?? null, steps: zoneForm.history ? [zoneForm.history.at, zoneForm.history.states.length] : null,
    grid: sketchGrid?.group.children.reduce((n, m) => n + m.geometry.getAttribute('position').count / 2, 0) ?? 0,
    area: !!zoneForm.area, unmarked: zoneForm.area ? zoneForm.result?.pieces.filter((x) => !willMark(x)).length ?? 0 : 0, shape: !!zoneForm.area?.shape,
    pieces: zoneForm.result?.pieces.map((x) => x.area) ?? [], extensions: zoneForm.result?.extensions ?? [],
    free: !!zoneForm.face?.free, shapes: zoneForm.result?.pieces.map((x) => !!x.shape) ?? [],
    picked: zoneForm.tool === 'dwg' && zoneForm.aim ? { layer: zoneForm.aim.layer, chains: zoneForm.aim.chains.map((c) => [c.points.length, c.closed]) } : null,
    slivers: zoneForm.slivers ?? 0, joined: !!zoneForm.joined, joinedN: zoneForm.result?.joined ?? 0,
    cuts: zoneForm.area ? null : { id: cutNow(zoneForm).id, keys: cutNow(zoneForm).keys ?? null }, picking: !!zoneForm.picking,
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
    const held = await Promise.all([...models.filter((r) => r.previous).map((r) => r.previous.packed), ...removedFiles.map((f) => f.packed)]);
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
  views: () => views.list.map((v) => ({ name: v.name, summary: viewState.describe(v.state) })),
  /** The saved views' states, as kept. */
  viewStates: () => JSON.parse(JSON.stringify(views.list.map((v) => v.state))),
  /** The Own parameters' definitions. */
  ownDefs: () => ownParams.defs,
  capture: () => JSON.parse(JSON.stringify(viewState.capture())),
  /** How many times the scene's Look was drawn (applyVisibility) since the page opened. */
  visibilityDraws: () => visibilityDraws,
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

resize();
init().then(() => readyResolve(true)).catch((err) => {
  console.error(err);
  statusText.textContent = 'Could not load the model: ' + err.message;
  statusEl.classList.add('error');
  readyResolve(false);
});
