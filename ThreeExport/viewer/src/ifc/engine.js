// The page's side of the IFC engine. The engine (worker.js bundled with web-ifc, and web-ifc's
// wasm) travels inside every page, gzip + base64 in two elements, so IFC files open with no
// internet. It is unpacked the first time an IFC file is added.
//   <script id="ifc-engine-js" type="application/octet-stream" data-encoding="gzip-base64">…</script>
//   <script id="ifc-engine-wasm" type="application/octet-stream" data-encoding="gzip-base64">…</script>

let parts = null;

/** The bytes of a gzip + base64 element (an engine's). */
export async function unpack(el) {
  const b64 = el.textContent.trim();
  const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(b64) : Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

/** Whether this page carries the IFC engine (exports made before it do not). */
export const hasIfcEngine = () => !!document.getElementById('ifc-engine-js') && !!document.getElementById('ifc-engine-wasm');

/**
 * Converts an IFC file to a .glb in the viewer's format, in a worker. onProgress(text).
 * Resolves to { glb: ArrayBuffer, stats }.
 */
export async function ifcToGlb(file, name, onProgress = () => {}) {
  parts ??= (async () => ({
    js: URL.createObjectURL(new Blob([await unpack(document.getElementById('ifc-engine-js'))], { type: 'text/javascript' })),
    wasm: await unpack(document.getElementById('ifc-engine-wasm')),
  }))();
  let p;
  try { p = await parts; } catch (err) { parts = null; throw err; }
  const worker = new Worker(p.js);
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') onProgress(data.text);
        else if (data.type === 'done') resolve({ glb: data.glb, stats: data.stats });
        else reject(new Error(data.message || 'the IFC engine failed'));
      };
      worker.onerror = (ev) => { ev.preventDefault?.(); reject(new Error(ev.message || 'the IFC engine stopped (out of memory?)')); };
      worker.postMessage({ wasm: p.wasm.slice(0), file, name });
    });
  } finally {
    worker.terminate();
  }
}
