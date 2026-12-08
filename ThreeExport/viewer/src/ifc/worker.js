// The IFC engine's worker: web-ifc (single-threaded: no special server headers, works from
// file://) and the converter. The page sends { wasm, file, name }; the worker answers with
// progress lines and then { type: 'done', glb } or { type: 'error', message }. One worker per
// file: closing it gives back the memory web-ifc took (it can be a gigabyte for a big IFC).
import * as WebIFC from 'web-ifc';
import { convertIfc } from './convert.js';

self.onmessage = async ({ data }) => {
  try {
    // the wasm comes from the page; fetched as a blob made here (a page's blob: URL is not
    // readable from a worker when the page is a file:// one)
    const wasmUrl = URL.createObjectURL(new Blob([data.wasm], { type: 'application/wasm' }));
    const api = new WebIFC.IfcAPI();
    await api.Init(() => wasmUrl, true);
    const file = data.file;
    const reader = new FileReaderSync();
    const read = (offset, size) => {
      const end = Math.min(offset + size, file.size);
      return offset >= end ? new Uint8Array(0) : new Uint8Array(reader.readAsArrayBuffer(file.slice(offset, end)));
    };
    const { glb, stats } = convertIfc(api, WebIFC, {
      read, name: data.name, onProgress: (text) => self.postMessage({ type: 'progress', text }),
    });
    self.postMessage({ type: 'done', glb: glb.buffer, stats }, [glb.buffer]);
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err?.message ?? err) });
  }
};
