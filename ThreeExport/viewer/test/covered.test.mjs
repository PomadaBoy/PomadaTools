// A face cut by what stands against it (src/covered.js, src/regions.js): walls, beams and columns
// against a wall, near it or through it; which spots count as openings; faces in one plane.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wholeFace } from '../src/faces.js';
import { cutFace, pieceAt } from '../src/facecut.js';
import { solidOf } from '../src/split.js';
import { normalOf, pieceArea, ringArea, to2, to3 } from '../src/sketch.js';
import { Regions } from '../src/regions.js';
import { coverOf, coverOfFaces, coversFaces, cutByCovers } from '../src/covered.js';
import { ROOMS, box, prism, rect } from './rooms-sample.mjs';

const near = (a, b, tol = 1e-4, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not ${b}`);
const round = (x) => +x.toFixed(4);
const sides = (r) => r.map((a, i) => [a, r[(i + 1) % r.length]]);
const room = (name) => ROOMS.find((e) => e.name === name).solid;

/** The face of a solid at a point, facing n. */
const faceAt = (g, point, n) => wholeFace(solidOf([{ positions: g.positions, index: g.indices }]), point, n);
/** What a solid covers of a face, near metres away or less. */
function cover(face, g, near_ = 0.01) {
  const { plane } = face.flat, n = normalOf(plane), out = new Float64Array(g.indices.length * 3);
  g.indices.forEach((v, i) => {
    const p = [0, 1, 2].map((k) => g.positions[3 * v + k]), d = p.map((x, k) => x - plane.origin[k]);
    out.set([...to2(plane, p), d[0] * n[0] + d[1] * n[1] + d[2] * n[2]], 3 * i);
  });
  return coverOf(out, near_);
}
const cutBy = (face, solids, near_ = 0.01) => cutByCovers(face, solids.map((g) => cover(face, g, near_)).filter(Boolean), near_);
/** What a part is drawn as is as big as it says, with the spots and openings in it. */
function whole(r) {
  for (const { piece, area, gaps, openings } of r.parts) {
    if (!piece) continue;
    near(Math.abs(ringArea(piece.outline)) - piece.holes.reduce((t, h) => t + Math.abs(ringArea(h)), 0), area, 1e-4, 'the outline');
    near(gaps.reduce((t, g) => t + pieceArea(g, g.holes), 0), openings, 1e-4, 'the openings');
  }
}
/** Each part: its area and its openings, [part of it, how big all of it is], smallest first. */
const told = (r) => (whole(r), r.parts).map((x) => [round(x.area), x.opens.map((o) => [round(o.area), round(o.of)]).sort((a, b) => a[0] - b[0])]);

test('regions: lines that cross, end on each other, lie twice; loose ends; joined again', () => {
  const r = new Regions([...sides(rect(0, 0, 4, 2)), [[2, 0], [2, 2]], [[2, 2], [2, 0]], [[2, 1], [4, 1]], [[1, 0.5], [1, 1.5]], [[0.5, 0], [0.5, 0.4]], ...sides(rect(1.2, 0.5, 1.6, 1))]);
  assert.deepEqual(r.list.map((x) => round(x.area)).sort(), [0.2, 2, 2, 3.8]);
  const big = r.list.findIndex((x) => round(x.area) === 3.8);
  assert.equal(r.list[big].holes.length, 1);
  const [left] = r.join((_, i) => i === big);
  assert.deepEqual([round(left.area), left.outline.length, left.holes.length], [3.8, 4, 1]);
  const [all, ...no] = r.join(() => true);
  assert.deepEqual([round(all.area), all.outline.length, all.holes.length, no.length], [8, 4, 0, 0]);
  // two that touch at a corner only stay two
  const x = new Regions([...sides(rect(0, 0, 2, 2)), [[1, 0], [1, 2]], [[0, 1], [2, 1]]]);
  assert.deepEqual(x.join((q) => (q.mid[0] < 1) === (q.mid[1] < 1)).map((p) => round(p.area)), [1, 1]);
  assert.equal(x.join((q) => !(q.mid[0] < 1 && q.mid[1] < 1))[0].outline.length, 6);
});

test('a wall that runs past a partition: a part on each side of it; a beam’s end under its top is an opening', () => {
  const face = faceAt(room('Long wall'), [0.5, 0.5, 0], [0, 0, 1]);
  near(face.area, 31.8);
  const r = cutBy(face, ['Partition', 'Beam'].map(room));
  // 6.8 x 3 less the big window; 5 x 3 less the small one and the beam's end
  assert.deepEqual(told(r), [[17.4, [[3, 3]]], [13.65, [[0.15, 0.15], [1.2, 1.2]]]]);
  const [right, left] = r.parts;
  near(right.area + right.openings, 6.8 * 3);
  near(left.area + left.openings, 15);
  assert.equal(left.whole, face);
  assert.equal(left.id, face.id);
  near(left.flat.area, left.area);
  near(left.flat.tris.reduce((t, q) => t + ((q[2] - q[0]) * (q[5] - q[1]) - (q[3] - q[1]) * (q[4] - q[0])) / 2, 0), left.area);
  // which part a point is in, and what hides the others
  const at = (x, y) => to2(face.flat.plane, [x, y, 0]);
  assert.deepEqual([at(4.9, 1), at(5.3, 1), at(5.1, 1), at(3, 2.8)].map((q) => pieceAt(r.parts, q)), [1, 0, -1, -1]);
  assert.deepEqual([at(4.9, 1), at(5.1, 1), at(3, 2.8)].map(r.coverAt), [-1, 0, 1]);
  assert.equal(pieceAt(r.parts, left.at), 1);
  // nothing there: the face itself
  assert.deepEqual(cutBy(face, [room('Wall across')]).parts, [face]);
  assert.deepEqual(cutByCovers(face, []).parts, [face]);
});

test('how near: a column 8 mm in front counts from 8 mm on, a sheet thinner than that too', () => {
  const face = faceAt(room('Long wall'), [0.5, 0.5, 0], [0, 0, 1]), column = room('Column');
  assert.equal(cutBy(face, [column], 0.007).parts.length, 1);
  assert.deepEqual(told(cutBy(face, [column], 0.01)).map((x) => x[0]), [18.3, 12.6].map((x, i) => round(i ? 5.2 * 3 - 3 : 6.5 * 3 - 1.2)));
  const sheet = box(0, 0, 0.002, 1, 3, 0.005);
  near(cutBy(face, [sheet], 0.01).parts[0].area, 28.8);
  assert.equal(cutBy(face, [sheet], 0.001).parts[0], face);
  assert.equal(cutBy(face, [box(0, 0, 0.5, 12, 3, 0.6)], 0.01).parts[0], face, 'half a metre in front: no cover');
  assert.equal(cutBy(face, [box(0, 0, -0.3, 12, 3, 0.1)], 0.01).parts.length, 0, 'all of it covered');
});

test('spots: in the middle, over a window, at an edge, along an edge, in a corner; a wall lower than the face', () => {
  const plain = faceAt(box(0, 0, -0.2, 6, 3, 0), [1, 1, 0], [0, 0, 1]);
  const spots = (...b) => told(cutBy(plain, b));
  assert.deepEqual(spots(box(2, 1, 0, 2.5, 1.5, 1)), [[17.75, [[0.25, 0.25]]]], 'in the middle');
  assert.deepEqual(spots(box(2, 0, 0, 2.2, 2, 1)), [[17.6, [[0.4, 0.4]]]], 'a low wall: the face goes on at both sides');
  assert.deepEqual(spots(box(0, 2.8, 0, 6, 3, 1)), [[16.8, []]], 'a slab along the top: no opening');
  assert.deepEqual(spots(box(0, 2, 0, 1, 3, 1)), [[17, []]], 'in a corner: no opening');
  assert.deepEqual(spots(box(2, 1, 0, 2.5, 1.5, 1), box(2.5, 1, 0, 3, 1.5, 1)), [[17.5, [[0.5, 0.5]]]], 'two side by side are one');
  assert.deepEqual(spots(box(2, 1, 0, 2.5, 1.5, 1), box(2.501, 1, 0, 3, 1.5, 1)), [[17.5, [[0.5, 0.5]]]], 'a millimetre between them: one too');
  assert.deepEqual(spots(box(2, 2, 0, 3, 3, 1), box(2.4, 1, 0, 2.6, 2, 1)), [[16.8, [[1.2, 1.2]]]], 'a bite with a step in it');
  // a beam's end half over a window (1 to 2, 1 to 2): the window stays one of 1 m²
  const w = faceAt(prism(rect(0, 0, 6, 3), [rect(1, 1, 2, 2)], -0.2, 0), [0.5, 0.5, 0], [0, 0, 1]);
  assert.deepEqual(told(cutBy(w, [box(1.5, 1.5, -0.2, 2.5, 2.5, 1)])), [[16.25, [[0.75, 0.75], [1, 1]]]]);
  assert.equal(cutBy(w, [box(1, 1, -0.1, 2, 2, 1)]).parts[0], w, 'only in the window: the face itself');
  assert.deepEqual(told(cutBy(w, [box(1.4, 1.4, -0.2, 1.6, 1.6, 1), box(4, 1, 0, 4.5, 1.5, 1)])), [[16.75, [[0.25, 0.25], [1, 1]]]], 'a post in the window: the window is one of 1 m² still');
  // a partition through the middle of it: each side has its half, of one of 1 m²
  assert.deepEqual(told(cutBy(w, [box(1.4, 0, 0, 1.6, 3, 1)])), [[12.8, [[0.4, 1]]], [3.8, [[0.4, 1]]]]);
});

test('slits: a partition a little short of its slab, or in two lengths, divides the wall still; a narrow face is no slit', () => {
  const plain = faceAt(box(0, 0, -0.2, 6, 3, 0), [1, 1, 0], [0, 0, 1]), slab = box(0, 2.8, 0, 6, 3, 1);
  const areas = (near_, ...b) => told(cutBy(plain, b, near_)).map((x) => x[0]);
  assert.deepEqual(areas(0.01, slab, box(2, 0, 0, 2.2, 2.795, 1)), [10.64, 5.6], '5 mm under the slab');
  assert.deepEqual(areas(0.01, box(2, 0, 0, 2.2, 2.995, 1)), [11.4, 6], '5 mm under the wall’s own top');
  assert.deepEqual(areas(0.01, box(2, 0, 0, 2.2, 1.5, 1), box(2, 1.506, 0, 2.2, 3, 1)), [11.4, 6]);
  assert.deepEqual(areas(0.001, slab, box(2, 0, 0, 2.2, 2.795, 1)).length, 1, 'touching only: the slit is one');
  assert.deepEqual(areas(0.3, slab, box(2, 0, 0, 2.2, 2.7, 1)), [round(16.8 - 0.54)], 'ten centimetres are no slit, however far asked for');
  // the edge of a plate 12 mm thick, another plate welded on it
  const edge = faceAt(box(0, 0, -0.2, 2, 0.012, 0), [0.1, 0.006, 0], [0, 0, 1]);
  assert.deepEqual(told(cutBy(edge, [box(1, -1, 0, 1.01, 1, 0.3)])).map((x) => x[0]), [0.012, 0.0119]);
});

test('a wall with a door cut by partitions; a notch in a slab is no opening', () => {
  const doored = faceAt(prism([[0, 0], [4, 0], [4, 2], [5, 2], [5, 0], [8, 0], [8, 3], [0, 3]], [], -0.2, 0), [1, 1, 0], [0, 0, 1]);
  assert.deepEqual(told(cutBy(doored, [box(2, 0, 0, 2.2, 3, 1)])), [[15.4, [[2, 2]]], [6, []]]);
  assert.deepEqual(told(cutBy(doored, [box(4.4, 0, 0, 4.6, 3, 1)])), [[9.4, [[0.8, 2]]], [12.4, [[0.8, 2]]]].sort((a, b) => b[1] - a[1]).sort((a, b) => b[0] - a[0]));
  // a slab from above, a notch in its side, a wall standing on it
  const slab = prism([[0, 0], [2, 0], [2, 1], [3, 1], [3, 0], [6, 0], [6, 4], [0, 4]], [], 0, 0.2);
  const top = faceAt(slab, [1, 1, 0.2], [0, 0, 1]);
  near(top.openings, 1, 1e-6);   // upright here, so its notch is a door
  const flat = { ...top, gaps: [], opens: [], openings: 0 };
  assert.deepEqual(told(cutBy(flat, [box(4, 1, 0.2, 5, 3, 1)])), [[21, [[2, 2]]]]);
});

test('a round column on a slab, a sloped beam against a wall, a body inside out or open', () => {
  const plain = faceAt(box(0, 0, -0.2, 6, 3, 0), [0.1, 0.1, 0], [0, 0, 1]);
  const round_ = Array.from({ length: 48 }, (_, i) => [3 + 0.3 * Math.cos((i * Math.PI) / 24), 1.5 + 0.3 * Math.sin((i * Math.PI) / 24)]);
  const size = 24 * 0.09 * Math.sin(Math.PI / 24);
  const [part] = cutBy(plain, [prism(round_, [], 0, 3)]).parts;
  near(part.area, 18 - size);
  near(part.openings, size);
  // drawn finely, its corners in pairs a hair apart, as IFC cylinders have them
  const fine = Array.from({ length: 400 }, (_, i) => { const a = (Math.floor(i / 2) * Math.PI) / 100 + (i % 2) * 1.4e-4; return [3 + 0.35 * Math.cos(a), 1.5 + 0.35 * Math.sin(a)]; });
  const dense = cutBy(plain, [prism(fine, [], 0, 3)]);
  assert.deepEqual(told(dense).map((x) => [x[0], x[1].length]), [[round(18 - Math.abs(ringArea(fine))), 1]]);
  assert.ok(dense.parts[0].piece.holes[0].length > 100, 'as round as it is');
  // leaning away: covered where it is at the face, or near it (10 mm out it is 10 mm to the right)
  const lean = box(2, 1, 0, 3, 2, 1);
  for (let i = 0; i < lean.positions.length; i += 3) lean.positions[i] += lean.positions[i + 2];
  near(cutBy(plain, [lean], 0.001).parts[0].area, 17, 2e-3);
  near(cutBy(plain, [lean], 0.05).parts[0].area, 17, 2e-3, 'its slanted side is not near the face');
  // inside out: the same; an open sheet above it covers nothing
  const flip = (g) => ({ ...g, indices: g.indices.map((_, i) => g.indices[i - (i % 3) + [0, 2, 1][i % 3]]) });
  near(cutBy(plain, [flip(box(2, 1, -0.1, 3, 2, 1))]).parts[0].area, 17);
  for (const g of [box(1, 1, 2, 3, 2, 2.1), flip(box(1, 1, 2, 3, 2, 2.1))]) {
    const top = { ...g, indices: g.indices.slice(0, 3) };
    assert.equal(cutBy(plain, [top]).parts[0], plain);
  }
  // two bodies of one Element: one in the other, or partly in it; a body with an open sheet far above all of the face
  const both = (a, b) => ({ positions: new Float32Array([...a.positions, ...b.positions]), indices: Uint32Array.from([...a.indices, ...b.indices.map((i) => i + a.positions.length / 3)]) });
  const one = box(2, 1, -0.1, 3, 2, 1), over = box(-10, -10, 2, 30, 30, 2.1);
  near(cutBy(plain, [both(one, box(2.2, 1.2, -0.05, 2.8, 1.8, 0.5))]).parts[0].area, 17);
  near(cutBy(plain, [both(one, box(2.5, 1, -0.05, 3.5, 2, 0.5))]).parts[0].area, 16.5);
  for (const sheet of [{ ...over, indices: over.indices.slice(0, 3) }, flip({ ...over, indices: over.indices.slice(0, 3) })]) near(cutBy(plain, [both(one, sheet)]).parts[0].area, 17);
});

test('two walls that cross, their tops in one plane: the one marked first keeps the corner', () => {
  const along = faceAt(room('Wall along'), [15, 3, 0.1], [0, 1, 0]), across = faceAt(room('Wall across'), [17.1, 3, 1], [0, 1, 0]);
  near(across.area, 1.2);
  const A = along.flat.plane, B = across.flat.plane;
  const other = coverOfFaces([along], (q) => to2(A, to3(B, q)), (q) => to2(B, to3(A, q)));
  const r = cutByCovers(across, [other]);
  assert.deepEqual(told(r), [[0.6, []], [0.51, []]]);
  // and one that is a part itself
  const part = coverOfFaces([r.parts[0]], (q) => q, (q) => q);
  assert.deepEqual([part.has(r.parts[0].at), part.has(r.parts[1].at)], [true, false]);
  near(cutByCovers(across, [part]).parts[0].area, 0.6);
});

test('lines on a part: cut as a whole face is, openings by their whole size', () => {
  const w = faceAt(prism(rect(0, 0, 6, 3), [rect(1, 1, 3, 2)], -0.2, 0), [0.5, 0.5, 0], [0, 0, 1]);
  const { parts: [right, left] } = cutBy(w, [box(2, 0, 0, 2.2, 3, 1)]);
  assert.deepEqual([[round(left.area), left.opens.map((o) => round(o.of))], [round(right.area), right.opens.map((o) => round(o.of))]], [[5, [2]], [10.6, [2]]]);
  const y = (x, h) => to2(w.flat.plane, [x, h, 0]);
  const cut = cutFace(left, [{ points: [y(0, 1.5), y(2, 1.5)], closed: false }]);
  assert.deepEqual(cut.pieces.map((x) => [round(x.area), x.opens.map((o) => [round(o.area), round(o.of)])]), [[2.5, [[0.5, 2]]], [2.5, [[0.5, 2]]]]);
  assert.equal(cut.pieces[0].whole, left);
});

test('walls in a ring on a slab: the room inside is a part of its own; a line across all of it', () => {
  const plain = faceAt(box(0, 0, -0.2, 6, 3, 0), [0.1, 0.1, 0], [0, 0, 1]);
  const r = cutBy(plain, [box(2, 1, 0, 4, 1.1, 1), box(2, 1.9, 0, 4, 2, 1), box(2, 1.1, 0, 2.1, 1.9, 1), box(3.9, 1.1, 0, 4, 1.9, 1)]);
  assert.deepEqual(told(r), [[16, [[0.56, 0.56]]], [1.44, []]]);
  const cut = cutFace(r.parts[0], [{ points: [[3, 0], [3, 3]].map(([x, y]) => to2(plain.flat.plane, [x, y, 0])), closed: false }]);
  assert.deepEqual(cut.pieces.map((x) => [round(x.area), round(x.openings), x.opens.map((o) => round(o.of))]), Array(2).fill([8, 0.28, [0.56]]));
});

test('which categories cut a face', () => {
  for (const c of ['Walls', 'Floors', 'Ceilings', 'Roofs', 'Structural Columns', 'Columns', 'Structural Framing', 'Structural Foundations', 'Stairs', 'Generic Models', 'IfcWall', 'IfcSlab', 'IfcBeam', 'IfcColumn', 'IfcPlate', 'IfcBuildingElementProxy', 'IfcCovering', 'S-BETON', 'A-WALL', 'A-FLOR', 'S-COLS', 'A-GENM', 'Case study', '']) assert.equal(coversFaces(c), true, c);
  for (const c of ['Doors', 'Windows', 'Furniture', 'Furniture Systems', 'Casework', 'Railings', 'Pipes', 'Pipe Fittings', 'Ducts', 'Duct Fittings', 'Flex Ducts', 'Cable Trays', 'Conduits', 'Plumbing Fixtures', 'Lighting Fixtures', 'Mechanical Equipment', 'Electrical Equipment', 'Structural Rebar', 'Curtain Panels', 'Topography', 'IfcDoor', 'IfcWindow', 'IfcFurnishingElement', 'IfcRailing', 'IfcFlowSegment', 'IfcPipeSegment', 'IfcReinforcingBar', 'IfcSpace', 'IfcOpeningElement', 'IfcSite', 'A-DOOR', 'A-GLAZ', 'A-FLOR-HRAL', 'I-FURN', 'P-PIPE', 'M-HVAC-DUCT', 'C-TOPO']) assert.equal(coversFaces(c), false, c);
});
