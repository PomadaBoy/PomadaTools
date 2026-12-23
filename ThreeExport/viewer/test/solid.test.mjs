// Unit tests for what an IFC shape's volume is (src/ifc/solid.js): solids, solids with a face or
// a crack missing, and sheets, which have none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solidVolume, OPEN_SHARE } from '../src/ifc/solid.js';

// a unit cube at (x, y, z), sized; its six faces of two triangles each, wound to look out
const CORNERS = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1];
const FACES = [[0, 2, 1, 0, 3, 2], [4, 5, 6, 4, 6, 7], [0, 1, 5, 0, 5, 4], [1, 2, 6, 1, 6, 5], [2, 3, 7, 2, 7, 6], [3, 0, 4, 3, 4, 7]];
const box = (size, at = [0, 0, 0]) => new Float32Array(CORNERS.map((v, i) => v * size[i % 3] + at[i % 3]));
const faces = (...left) => new Uint32Array(FACES.filter((_, i) => !left.includes(i)).flat());
/** The same triangles, each with vertices of its own, as web-ifc gives them. */
const loose = (p, ix) => [Float32Array.from([...ix].flatMap((i) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]])), Uint32Array.from(ix, (_, k) => k)];
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);

test('a closed solid: its volume, wherever it is, wound out or in, its corners shared or not', () => {
  const p = box([2, 3, 4]), ix = faces();
  for (const [q, i] of [[p, ix], loose(p, ix), [p, Uint32Array.from(ix).reverse()], [box([2, 3, 4], [500, -300, 80]), ix]]) {
    const s = solidVolume(q, i);
    near(s.volume, 24, 1e-3, 'volume');
    assert.equal(s.hole, 0);
  }
});

test('a wall without one end face, or without both: the volume it would have closed', () => {
  // 6 x 0.3 x 3 m, 500 m off its origin: measured from there, a missing face would change it
  const p = box([6, 0.3, 3], [500, 200, 10]);
  for (const missing of [[3], [3, 5]]) {
    const s = solidVolume(...loose(p, faces(...missing)));
    near(s.volume, 5.4, 1e-2, `without ${missing.length}`);
    near(s.hole, (missing.length * 0.9) / (2 * (6 * 0.3 + 6 * 3 + 0.3 * 3) - missing.length * 0.9), 1e-3, 'the hole');
    assert.ok(s.hole < OPEN_SHARE);
  }
  // a cube without a face is still told from a sheet
  assert.ok(solidVolume(box([1, 1, 1]), faces(1)).hole < OPEN_SHARE);
});

test('some faces wound the wrong way: the volume of the solid it is', () => {
  const p = box([6, 0.3, 3], [500, 200, 10]);
  const turn = (ix, ...which) => { const out = Uint32Array.from(ix); for (const t of which) [out[3 * t + 1], out[3 * t + 2]] = [out[3 * t + 2], out[3 * t + 1]]; return out; };
  for (const which of [[0], [4, 5], [0, 3, 6, 9, 11], [0, 1, 2, 3, 4, 5, 6]]) {
    const s = solidVolume(...loose(p, turn(faces(), ...which)));
    near(s.volume, 5.4, 1e-2, `${which.length} turned`);
    near(s.hole, 0, 1e-9, 'hole');
  }
  // and with an end face missing as well
  const s = solidVolume(p, turn(faces(3), 1, 4));
  near(s.volume, 5.4, 1e-2, 'an end face missing too');
  // two solids beside each other, one with a face turned
  const q = new Float32Array([...box([1, 1, 1]), ...box([1, 1, 1], [5, 0, 0])]);
  near(solidVolume(q, new Uint32Array([...faces(), ...turn(faces(), 7).map((i) => i + 8)])).volume, 2, 1e-6, 'two');
  // and touching along an edge, which four triangles then share
  const r = new Float32Array([...box([1, 1, 1]), ...box([1, 1, 1], [1, 1, 0])]);
  near(solidVolume(r, new Uint32Array([...faces(), ...turn(faces(), 7).map((i) => i + 8)])).volume, 2, 1e-6, 'two along an edge');
});

test('a sheet, a folded terrain, a box of two faces: open', () => {
  const p = box([10, 10, 5]);
  assert.ok(solidVolume(p, faces(0, 2, 3, 4, 5)).hole > OPEN_SHARE, 'one face');
  assert.ok(solidVolume(p, faces(0, 1, 4, 5)).hole > OPEN_SHARE, 'two that meet');
  const q = [], ix = [];
  for (let y = 0; y <= 4; y++) for (let x = 0; x <= 4; x++) q.push(x * 25, y * 25, 50 + ((x * y) % 3));
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const a = y * 5 + x; ix.push(a, a + 1, a + 6, a, a + 6, a + 5); }
  assert.ok(solidVolume(new Float32Array(q), new Uint32Array(ix)).hole > OPEN_SHARE, 'a terrain');
  assert.equal(solidVolume(new Float32Array(9), new Uint32Array(0)).volume, 0, 'nothing');
});

test('a corner on the middle of its neighbour\'s edge is no hole; in millimetres the same', () => {
  // the top of a cube in three triangles, one corner halfway along an edge its side has whole
  const p = new Float32Array([...box([1, 1, 1]), 0.5, 0, 1]);
  const ix = new Uint32Array([...FACES[0], 4, 8, 7, 8, 6, 7, 8, 5, 6, ...FACES.slice(2).flat()]);
  const s = solidVolume(p, ix);
  near(s.volume, 1, 1e-6, 'volume');
  near(s.hole, 0, 1e-9, 'hole');
  const mm = solidVolume(p.map((v) => v * 1000), ix, 0.001);
  near(mm.volume, 1e9, 1e3, 'mm³');
  near(mm.hole, 0, 1e-9, 'hole');
});
