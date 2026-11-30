// "Save file": the page writes a copy of itself with the saved views in it. An offline file
// can't change itself, so the copy is downloaded (or written where the reader picks).
//
// This module runs before the viewer touches the page (the bundle evaluates its imports
// first, and the app script is the page's last element): it reads the saved views and keeps
// the page's source without them and without the model's data, which can be tens of MB. When
// saving, the model goes back in from the .glb bytes the viewer keeps anyway.
//
//   <script id="rte-views" type="application/json">{ version, savedAt, start, views }</script>
//   <script id="model-glb" type="application/octet-stream" data-encoding="gzip-base64">…</script>

// where the model was, while the page is kept: a name its own code does not contain
const MARK = `<!--rte-model-${Math.random().toString(36).slice(2)}-->`;

/** JSON that can sit inside a <script> element: no "</script>" or "<!--" in it. */
export function jsonForScript(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/** The saved views block of a page, as an element's HTML. */
export const viewsTag = (data) => `<script id="rte-views" type="application/json">${jsonForScript(data)}</script>`;

/**
 * The page's source with the saved views and the model put back where the model was.
 * source: the page without them (MARK where the model was); base64: the gzipped .glb. Returns
 * Blob parts, so the model's text is not copied into one more big string.
 */
export function pageParts(source, data, base64, mark = MARK) {
  const at = source.indexOf(mark);
  if (at < 0) throw new Error('the page has no place for the model');
  return [
    source.slice(0, at),
    viewsTag(data),
    '<script id="model-glb" type="application/octet-stream" data-encoding="gzip-base64">', base64, '</script>',
    source.slice(at + mark.length),
  ];
}

/** The views saved in this file, or null. Read once, then taken out of the page. */
export const savedViews = (() => {
  if (typeof document === 'undefined') return null;
  const el = document.getElementById('rte-views');
  if (!el) return null;
  let data = null;
  try { data = JSON.parse(el.textContent); } catch { /* a damaged block: no views */ }
  el.remove();
  return data && typeof data === 'object' ? data : null;
})();

/** The page as loaded, without its saved views and with MARK in place of the model; null if it has no model element. */
export const pageSource = (() => {
  if (typeof document === 'undefined') return null;
  const tag = document.getElementById('model-glb');
  if (!tag) return null;
  const mark = document.createComment(MARK.slice(4, -3));
  tag.replaceWith(mark);
  const html = `<!doctype html>\n${document.documentElement.outerHTML}`;
  mark.replaceWith(tag);
  return html;
})();

/** gzip + base64 of bytes, with the browser's own code (fast for tens of MB). */
export async function gzipBase64(bytes) {
  const gz = await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  const url = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(gz);
  });
  return url.slice(url.indexOf(',') + 1);
}
