// A whole clash check run: the pairs that may meet (clash.js candidates), shared out in portions
// among workers. The workers' script travels in the page's own (build.mjs puts it in
// CLASH_WORKER), so it runs offline and from a file too; where a page may start no worker, the
// page does the work itself, a portion at a time.
import { candidates } from './clash.js';
import { work } from './clashworker.js';

/* global CLASH_WORKER */
const SCRIPT = typeof CLASH_WORKER === 'string' ? CLASH_WORKER : null;
/**
 * A portion: this many pairs at most, fewer of detailed Elements (WORK: triangles of the simpler
 * one of each pair, which is what a pair takes; about a second's), so no worker is long on its
 * last one while the others wait; and Elements of this many triangles together, for the memory.
 */
const PAIRS = 400, WORK = 50000, TRIANGLES = 1.5e6;
/** The triangles a worker keeps ready, at most (about 150 bytes each). */
const KEEP = 400000;

/** How many workers: a core left for the page, no more than are of use, fewer where memory is short. */
export const workersFor = (cores = 4, small = false) => Math.max(1, Math.min(small ? 2 : 12, cores - 1));

/** Shapes as they are sent: copies, each once however many Elements share it (a view of a File's whole buffer would take all of it along). */
function packed(job) {
  const copies = new Map(), copy = (a) => {
    if (!a) return a;
    let c = copies.get(a);
    if (!c) copies.set(a, c = a.slice());
    return c;
  };
  job.add = job.add.map(([n, list]) => [n, list.map((m) => ({ positions: copy(m.positions), index: copy(m.index), matrix: m.matrix }))]);
  return [job, [job.pairs.buffer, ...[...copies.values()].map((c) => c.buffer)]];
}

let url = null;
function newWorker() {
  if (!SCRIPT || typeof Worker === 'undefined') return null;
  try {
    url ??= URL.createObjectURL(new Blob([SCRIPT], { type: 'text/javascript' }));
    return new Worker(url);
  } catch { return null; }
}

/**
 * Checks side A's Elements against side B's. boxes: every Element's box as built, [x0, y0, z0,
 * x1, y1, z1]; sideA, sideB: their numbers in it; meshes(n): an Element's (body.js makeBody), as
 * built; triangles(n): how many it has; skip(a, b): a pair left out, or null.
 * progress(done, of, found) now and then; signal: an AbortSignal that ends it.
 * Returns { found: [[a, b, what measure() gave], ...], pairs: how many were looked at }; null when ended.
 */
export async function runCheck({ boxes, sideA, sideB, kind, limit, meshes, triangles, skip = null, workers = 4, progress = () => {}, signal = null, pause = () => new Promise((r) => { setTimeout(r); }) }) {
  await pause();   // (the page shows it has begun)
  let pairs = candidates(boxes, sideA, sideB, kind, limit);
  if (skip) {
    const left = [];
    for (let k = 0; k < pairs.length; k += 2) if (!skip(pairs[k], pairs[k + 1])) left.push(pairs[k], pairs[k + 1]);
    pairs = Uint32Array.from(left);
  }
  const all = pairs.length / 2, found = [];
  let at = 0, done = 0;
  const next = () => {
    const from = at;
    let size = 0, much = 0;
    const seen = new Set();
    while (at < pairs.length && at - from < 2 * PAIRS && much < WORK && size < TRIANGLES) {
      const both = [triangles(pairs[at]), triangles(pairs[at + 1])];
      both.forEach((t, k) => { if (!seen.has(pairs[at + k])) { seen.add(pairs[at + k]); size += t; } });
      much += Math.min(...both);
      at += 2;
    }
    return pairs.slice(from, at);
  };
  // what a worker has ready, the oldest let go first
  const portion = (has) => {
    const list = next(), need = new Set(list), add = [], drop = [];
    for (const n of need) {
      if (has.delete(n)) has.set(n, triangles(n)); else { has.set(n, triangles(n)); add.push([n, meshes(n)]); }
    }
    let kept = 0;
    for (const t of has.values()) kept += t;
    for (const [n, t] of has) { if (kept <= KEEP) break; if (!need.has(n)) { has.delete(n); drop.push(n); kept -= t; } }
    return { kind, limit, add, drop, pairs: list };
  };
  const take = (r) => { done += r.done; for (const f of r.found) found.push(f); progress(done, all, found.length); };
  progress(0, all, 0);

  const pool = [];
  for (let k = 0; k < Math.min(workers, Math.ceil(all / 50)); k++) { const w = newWorker(); if (!w) break; pool.push(w); }
  if (pool.length) {
    try {
      await Promise.all(pool.map((w) => new Promise((resolve, reject) => {
        const has = new Map(), stop = () => resolve();
        signal?.addEventListener('abort', stop, { once: true });
        const go = () => { if (signal?.aborted || at >= pairs.length) resolve(); else w.postMessage(...packed(portion(has))); };
        w.onmessage = ({ data }) => { if (data.error) reject(new Error(data.error)); else { take(data); go(); } };
        w.onerror = (ev) => { ev.preventDefault?.(); reject(new Error(ev.message || 'a worker stopped (out of memory?)')); };
        go();
      })));
    } finally { for (const w of pool) w.terminate(); }
  } else {
    const bodies = new Map(), has = new Map();
    while (at < pairs.length && !signal?.aborted) { take(work(bodies, portion(has))); await pause(); }
  }
  return signal?.aborted ? null : { found, pairs: all };
}
