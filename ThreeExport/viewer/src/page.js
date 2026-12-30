// "Save file": the page writes a copy of itself with the saved views in it. An offline file
// can't change itself, so the copy is downloaded (or written where the reader picks).
//
// This module runs before the viewer touches the page (the bundle evaluates its imports
// first, and the app script is the page's last element): it reads the saved views and the
// files' block, and keeps the page's source without them and without the models' data,
// which can be tens of MB. When saving, the models go back in from the .glb bytes the viewer
// keeps anyway.
//
//   <script id="rte-views" type="application/json">{ version, savedAt, start, views }</script>
//   <script id="pb-models" type="application/json">{ version, scene, models: [{ key, name, move, rotate, pivot, placement }] }</script>
//   <script id="pb-params" type="application/json">{ version, defs, values }</script>   Own parameters (ownparams.js)
//   <script id="pb-zones" type="application/json">{ version, show, zones }</script>     Zones (zones.js)
//   <script id="pb-areas" type="application/json">{ version, active, types, areas }</script>   Areas (areas.js)
//   <script id="pb-clashes" type="application/json">{ version, current, checks }</script>   the clash checks (clashes.js)
//   <script id="pb-densities" type="application/json">{ version, values, on }</script> the materials' densities (amounts.js)
//   <script id="model-glb" type="application/octet-stream" data-encoding="gzip-base64" data-key="m1">…</script>
//   <script data-model type="application/octet-stream" data-encoding="gzip-base64" data-key="m2">…</script>
//
// A Revit export has one model and no files' block; a page with several files (or one that
// is not the scene's own) has the block, and one model element per file, in scene order.

import { plural } from './text.js';

// where the models were, while the page is kept: a name its own code does not contain
const MARK = `<!--rte-model-${Math.random().toString(36).slice(2)}-->`;

/** JSON that can sit inside a <script> element: no "</script>" or "<!--" in it. */
export function jsonForScript(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/** The saved views block of a page, as an element's HTML. */
export const viewsTag = (data) => `<script id="rte-views" type="application/json">${jsonForScript(data)}</script>`;

/** The files' block (names, placement, scene frame), as an element's HTML. */
export const modelsTag = (meta) => `<script id="pb-models" type="application/json">${jsonForScript(meta)}</script>`;

/** The Own parameters' block, as an element's HTML. */
export const paramsTag = (data) => `<script id="pb-params" type="application/json">${jsonForScript(data)}</script>`;
export const zonesTag = (data) => `<script id="pb-zones" type="application/json">${jsonForScript(data)}</script>`;
export const areasTag = (data) => `<script id="pb-areas" type="application/json">${jsonForScript(data)}</script>`;
export const clashesTag = (data) => `<script id="pb-clashes" type="application/json">${jsonForScript(data)}</script>`;
export const densitiesTag = (data) => `<script id="pb-densities" type="application/json">${jsonForScript(data)}</script>`;

/**
 * The page's source with the saved views and the models put back where the first model was.
 * source: the page without them (MARK where the models were); models: the gzipped .glb as
 * base64 (one model), or [{ base64, key }] in scene order. opts: { mark, meta, params, zones, areas, clashes, densities }
 * (meta: the files' block; params: the Own parameters' block, zones: the Zones' block, areas: the Areas', clashes: the clash checks', densities: the materials', or null), or the mark alone. Returns Blob parts, so the models' text is not copied into
 * one more big string.
 */
export function pageParts(source, data, models, opts = {}) {
  const { mark = MARK, meta = null, params = null, zones = null, areas = null, clashes = null, densities = null } = typeof opts === 'string' ? { mark: opts } : opts;
  const at = source.indexOf(mark);
  if (at < 0) throw new Error('the page has no place for the model');
  const list = typeof models === 'string' ? [{ base64: models }] : models;
  const parts = [source.slice(0, at), viewsTag(data)];
  if (meta) parts.push(modelsTag(meta));
  if (params) parts.push(paramsTag(params));
  if (zones) parts.push(zonesTag(zones));
  if (areas) parts.push(areasTag(areas));
  if (clashes) parts.push(clashesTag(clashes));
  if (densities) parts.push(densitiesTag(densities));
  list.forEach((m, i) => {
    const key = m.key ? ` data-key="${String(m.key).replace(/[^\w-]/g, '')}"` : '';
    parts.push(`<script${i === 0 ? ' id="model-glb"' : ' data-model'} type="application/octet-stream" data-encoding="gzip-base64"${key}>`,
      m.base64, '</script>');
  });
  parts.push(source.slice(at + mark.length));
  return parts;
}

/** A JSON block of the page, read once, then taken out of it; null if missing or damaged. */
function takeBlock(id) {
  if (typeof document === 'undefined') return null;
  const el = document.getElementById(id);
  if (!el) return null;
  let data = null;
  try { data = JSON.parse(el.textContent); } catch { /* damaged: as if missing */ }
  el.remove();
  return data && typeof data === 'object' ? data : null;
}

/** The views saved in this file, or null. */
export const savedViews = takeBlock('rte-views');

/** The files' block of this page (scene frame, names, moves), or null for a plain export. */
export const savedModels = takeBlock('pb-models');

/** The Own parameters saved in this file, or null. */
export const savedParams = takeBlock('pb-params');

/** The Zones saved in this file, or null. */
export const savedZones = takeBlock('pb-zones');

/** The Areas saved in this file, or null. */
export const savedAreas = takeBlock('pb-areas');

/** The clash checks saved in this file, or null. */
export const savedClashes = takeBlock('pb-clashes');

/** The materials' densities saved in this file, or null. */
export const savedDensities = takeBlock('pb-densities');

/** The page's model elements, in scene order: the first is #model-glb. */
export const modelTags = () => (typeof document === 'undefined' ? []
  : [...document.querySelectorAll('script#model-glb, script[data-model]')]);

/**
 * The models in another page's text (an export or a saved file opened with Add file), in scene
 * order: { meta: its files' block or null, models: [{ base64, gz }], holds: what else was made in it,
 * in words ("2 zones", "own parameters"), which does not come along }. Script bodies are found
 * with indexOf, never a pattern: a model is tens of MB of text, and a regular expression over
 * that runs out of stack. Skipping each body also keeps the page's own code (which spells these
 * tags out) from being read as data.
 */
export function modelsInPage(text) {
  let meta = null;
  const models = [], blocks = new Map();
  const open = /<script\b([^>]*)>/g;
  for (let m; (m = open.exec(text));) {
    const attrs = m[1], start = open.lastIndex;
    const end = text.indexOf('</script>', start);
    if (end < 0) break;
    open.lastIndex = end + 9;
    if (/\bid="pb-models"/.test(attrs)) {
      try { meta = JSON.parse(text.slice(start, end)); } catch { meta = null; }
      continue;
    }
    const block = /\bid="(rte-views|pb-(?:params|zones|areas|clashes|densities))"/.exec(attrs)?.[1];
    if (block) {
      try { blocks.set(block, JSON.parse(text.slice(start, end))); } catch { /* damaged: as if missing */ }
      continue;
    }
    if (!/\bid="model-glb"|\bdata-model\b/.test(attrs) || /\bdata-src=/.test(attrs)) continue;
    // an empty tag (the model is a file next to the page) or the template's placeholder
    const head = text.slice(start, Math.min(end, start + 256)).trim();
    if (head.length < 16 || /[^A-Za-z0-9+/=\s]/.test(head)) continue;
    models.push({ base64: text.slice(start, end), gz: /\bdata-encoding="gzip-base64"/.test(attrs) });
  }
  return { meta: meta && typeof meta === 'object' ? meta : null, models, holds: holdsOf(blocks) };
}
/** What a saved page's blocks hold, in words: [] for a plain export. */
function holdsOf(blocks) {
  const many = (id, list, one) => { const x = blocks.get(id)?.[list], n = Array.isArray(x) ? x.length : 0; return n ? [plural(n, one)] : []; };
  return [
    ...many('pb-zones', 'zones', 'zone'), ...many('pb-areas', 'areas', 'area'), ...many('pb-params', 'defs', 'own parameter'), ...many('rte-views', 'views', 'view'),
    ...many('pb-clashes', 'checks', 'clash check'), ...(Object.keys(blocks.get('pb-densities')?.values ?? {}).length || blocks.get('pb-densities')?.on === false ? ['densities'] : []),
  ];
}

/** In PB Viewer's own page (no model yet), where the models of a saved copy go. */
export const EMPTY_MARK = 'pb-models-here';

/** The page's EMPTY_MARK comment, or null. */
function emptyMark() {
  if (typeof document === 'undefined') return null;
  const walk = document.createTreeWalker(document.body ?? document.documentElement, NodeFilter.SHOW_COMMENT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.data.trim() === EMPTY_MARK) return n;
  return null;
}

/**
 * The page as loaded, without its blocks and models, with MARK in place of the models (in
 * PB Viewer's own page: in place of its EMPTY_MARK); null if it has neither.
 */
export const pageSource = (() => {
  const tags = modelTags();
  if (!tags.length) {
    const empty = emptyMark();
    if (!empty) return null;
    const mark = document.createComment(MARK.slice(4, -3));
    empty.replaceWith(mark);
    const html = `<!doctype html>\n${document.documentElement.outerHTML}`;
    mark.replaceWith(empty);
    return html;
  }
  const mark = document.createComment(MARK.slice(4, -3));
  const places = tags.map((t) => [t, t.parentNode, t.nextSibling]);
  tags[0].replaceWith(mark);
  for (const t of tags.slice(1)) t.remove();
  const html = `<!doctype html>\n${document.documentElement.outerHTML}`;
  // back where they were, for the viewer to read
  for (const [t, parent, next] of places.slice(1).reverse()) parent.insertBefore(t, next);
  mark.replaceWith(tags[0]);
  return html;
})();

/**
 * PB Viewer's page as one file to keep: no model, no saved views, and without what only the
 * hosted app needs (elements marked data-app: its manifest, its offline worker). null when
 * this page is not PB Viewer's own.
 */
export function offlinePage(source = pageSource) {
  if (!source || modelTags().length) return null;
  return source.replace(MARK, `<!--${EMPTY_MARK}-->`)
    .replace(/<link\b[^>]*\bdata-app\b[^>]*>\n?/g, '')
    .replace(/<script\b[^>]*\bdata-app\b[^>]*>[\s\S]*?<\/script>\n?/g, '');
}

// A file's .glb is kept gzipped (about a fifth of its size, often less): Save file writes it as
// it is, Download .glb, Undo and Put back unpack it. All with the browser's own code.
/** The bytes, gzipped. */
export async function gzip(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}
/** Gzipped bytes unpacked, as a Blob (not held in the page's memory). */
export const gunzipBlob = (gz) => new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).blob();
/** Gzipped bytes unpacked. */
export const gunzip = async (gz) => (await gunzipBlob(gz)).arrayBuffer();

/** base64 of bytes (fast for tens of MB). */
export async function base64Of(bytes) {
  const url = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(new Blob([bytes]));
  });
  return url.slice(url.indexOf(',') + 1);
}
