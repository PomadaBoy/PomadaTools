// A clash check's worker: it is sent Elements' shapes and pairs of them, and answers with what
// clash.js measures. It keeps the Bodies it made until told to let them go, so a slab against a
// thousand walls is made ready once. In: { kind, limit, add: [[number, meshes], ...], drop:
// [numbers], pairs: Uint32Array of numbers, two a pair }. Out: { done: pairs looked at, found:
// [[a, b, what measure() gave], ...] }, or { error }.
import { makeBody } from './body.js';
import { measure } from './clash.js';

/** The work itself: also run by the page where there are no workers. bodies: a Map it keeps. */
export function work(bodies, { kind, limit, add, drop, pairs }) {
  for (const n of drop) bodies.delete(n);
  for (const [n, meshes] of add) bodies.set(n, makeBody(meshes));
  const found = [];
  for (let k = 0; k < pairs.length; k += 2) {
    const a = bodies.get(pairs[k]), b = bodies.get(pairs[k + 1]), r = a && b && measure(a, b, kind, limit);
    if (r) found.push([pairs[k], pairs[k + 1], r]);
  }
  return { done: pairs.length / 2, found };
}

if (typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope) {
  const bodies = new Map();
  globalThis.onmessage = ({ data }) => {
    try { globalThis.postMessage(work(bodies, data)); } catch (err) { globalThis.postMessage({ error: String(err?.message ?? err) }); }
  };
}
