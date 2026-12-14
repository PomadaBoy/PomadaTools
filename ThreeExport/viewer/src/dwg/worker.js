// The drawing engine's worker: acad-ts (MIT) and our converter (convert.js). The page sends
// { file, name, unitless }; the worker answers with progress lines and then
// { type: 'done', glb, stats } or { type: 'error', message }. One worker per file, as for IFC.
import * as acad from '@node-projects/acad-ts';
import { convertDrawing } from './convert.js';

self.onmessage = ({ data }) => {
  try {
    const bytes = new Uint8Array(new FileReaderSync().readAsArrayBuffer(data.file));
    const { glb, stats } = convertDrawing(acad, bytes, {
      name: data.name, unitless: data.unitless ?? 'm', onProgress: (text) => self.postMessage({ type: 'progress', text }),
    });
    self.postMessage({ type: 'done', glb: glb.buffer, stats }, [glb.buffer]);
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err?.message ?? err) });
  }
};
