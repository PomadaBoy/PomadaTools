// The page's side of the drawing engine. The engine (worker.js bundled with acad-ts) travels
// inside every page, gzip + base64, as the IFC engine does, so .dwg and .dxf files open with no
// internet. It is unpacked the first time a drawing is added.
//   <script id="dwg-engine-js" type="application/octet-stream" data-encoding="gzip-base64">…</script>
import { unpack } from '../ifc/engine.js';

let script = null;

/** Whether this page carries the drawing engine (pages made before it do not). */
export const hasDwgEngine = () => !!document.getElementById('dwg-engine-js');

/** Whether a file is a drawing, by its name. */
export const isDrawing = (name) => /\.(dwg|dxf)$/i.test(name ?? '');

/**
 * Converts a drawing (.dwg or .dxf) to a .glb in the viewer's format, in a worker.
 * onProgress(text); unitless: what a drawing without units is read in ('m', 'cm', 'mm'…).
 * Resolves to { glb: ArrayBuffer, stats }.
 */
export async function dwgToGlb(file, name, onProgress = () => {}, { unitless = 'm' } = {}) {
  script ??= (async () => URL.createObjectURL(new Blob([await unpack(document.getElementById('dwg-engine-js'))], { type: 'text/javascript' })))();
  let url;
  try { url = await script; } catch (err) { script = null; throw err; }
  const worker = new Worker(url);
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') onProgress(data.text);
        else if (data.type === 'done') resolve({ glb: data.glb, stats: data.stats });
        else reject(new Error(data.message || 'the drawing engine failed'));
      };
      worker.onerror = (ev) => { ev.preventDefault?.(); reject(new Error(ev.message || 'the drawing engine stopped (out of memory?)')); };
      worker.postMessage({ file, name, unitless });
    });
  } finally {
    worker.terminate();
  }
}
