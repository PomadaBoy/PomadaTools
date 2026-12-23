// Unit tests for where things are (src/frames.js): the scene's coordinates, placing Files,
// Drawn and As built. The placement maths itself is tested in models.test.mjs, with pages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Group, Object3D, Vector3 } from 'three';
import { Frames, placement, keptTogether, sameFrame, sceneFrame } from '../src/frames.js';

const close = (a, b, tol, msg) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= tol, `${msg}: ${a} vs ${b}`));

// the scene File: survey origin E 6 600 000, N 4 700 000, 100 m; recentred by (12, 8, 0)
const sceneInfo = {
  revitOffsetMetres: [12, 8, 0],
  sharedCoordinates: { origin: [6600000, 4700000, 100], basisX: [1, 0, 0], basisY: [0, 1, 0], basisZ: [0, 0, 1] },
};
// another File whose survey map turns it 90° (anticlockwise seen from above)
const turnedInfo = {
  revitOffsetMetres: [12, 8, 0],
  sharedCoordinates: { ...sceneInfo.sharedCoordinates, basisX: [0, 1, 0], basisY: [-1, 0, 0] },
};

/** A File placed in a scene: { info, move, rotate, pivot, root }. */
function file(frames, info, opts = {}) {
  const rec = { info, move: [0, 0, 0], rotate: 0, pivot: null, root: new Group(), ...opts };
  frames.place(rec);
  rec.root.updateMatrixWorld(true);
  return rec;
}
/** An Element of a File, as built at `at` in the File's glTF space. */
function element(rec, at) {
  const obj = new Object3D();
  obj.position.set(...at);
  rec.root.add(obj);
  obj.updateMatrixWorld(true);
  return { obj, orig: obj.position.clone(), offset: new Vector3(), model: rec };
}
const worldOf = (e) => e.obj.getWorldPosition(new Vector3()).toArray();

test('the scene File is placed exactly where it is; another is placed by survey coordinates', () => {
  const frames = new Frames(sceneInfo);
  assert.equal(frames.survey, true);
  const own = file(frames, sceneInfo);
  assert.deepEqual(own.root.matrix.elements, placement(sceneInfo, sceneInfo, [0, 0, 0]).elements);
  assert.equal(own.placedBy, 'survey');
  assert.equal(own.inverse, null, 'not turned: no inverse');
  const turned = file(frames, turnedInfo);
  assert.deepEqual(turned.root.matrix.elements, placement(sceneInfo, turnedInfo, [0, 0, 0]).elements);
  assert.ok(turned.inverse, 'turned: directions need its inverse');
  const plain = file(new Frames({}), { revitOffsetMetres: [5, 0, 0] });
  assert.equal(plain.placedBy, 'own');
});

test('a point in Scene coordinates in the scene File\'s own and Survey coordinates; the move\'s coordinates', () => {
  const frames = new Frames(sceneInfo);
  // glTF (x, y, z) -> Revit (x + 12, -z + 8, y)
  const own = frames.own(new Vector3(1, 2, 3));
  assert.deepEqual(own, [13, 5, 2]);
  assert.deepEqual(frames.surveyOf(own), [6600013, 4700005, 102]);
  assert.deepEqual(frames.moveCoords(new Vector3(1, 2, 3), { placedBy: 'survey' }), [6600013, 4700005, 102]);
  assert.deepEqual(frames.moveCoords(new Vector3(1, 2, 3), { placedBy: 'own' }), [13, 5, 2]);
  const none = new Frames({});
  assert.equal(none.survey, false);
  assert.equal(none.surveyOf([1, 2, 3]), null);
  assert.deepEqual(none.own(new Vector3(1, 2, 3)), [1, -3, 2]);
});

test('Drawn and As built: a point moves with its Element\'s explode offset; a free point stays', () => {
  const frames = new Frames(sceneInfo);
  const e = { offset: new Vector3(1, 2, 3) };
  const p = new Vector3(10, 20, 30);
  assert.deepEqual(frames.drawn(e, p).toArray(), [11, 22, 33]);
  assert.deepEqual(frames.built(e, frames.drawn(e, p)).toArray(), [10, 20, 30]);
  assert.deepEqual(frames.drawn(null, p).toArray(), [10, 20, 30]);
  assert.deepEqual(p.toArray(), [10, 20, 30], 'the point given is not changed');
});

test('an Element\'s node goes to its explode offset in Scene coordinates, in a turned File too', () => {
  const frames = new Frames(sceneInfo);
  for (const info of [sceneInfo, turnedInfo]) {
    const rec = file(frames, info, info === sceneInfo ? {} : { move: [3, 4, 0], rotate: 30, pivot: [6600010, 4700010] });
    frames.place(rec);
    rec.root.updateMatrixWorld(true);
    const e = element(rec, [7, 1, -2]);
    const built = worldOf(e);
    e.offset.set(5, -1, 2);
    frames.setNode(e, e.offset);
    close(worldOf(e), [built[0] + 5, built[1] - 1, built[2] + 2], 1e-9, 'drawn at as built + offset');
    frames.setNode(e, new Vector3());
    close(worldOf(e), built, 1e-9, 'offset 0: as built');
  }
});

test('asBuilt: rays meet the Elements as built; afterwards every node is back where it is drawn, in a turned File too', () => {
  const frames = new Frames(sceneInfo);
  const own = file(frames, sceneInfo);
  const turned = file(frames, turnedInfo);
  const els = [element(own, [1, 0, 0]), element(turned, [2, 0, 0]), element(turned, [3, 0, 0])];
  const built = els.map(worldOf);
  els[0].offset.set(0, 0, 4);
  els[1].offset.set(6, 0, 0);   // els[2] not exploded
  for (const e of els) frames.setNode(e, e.offset);
  const drawn = els.map(worldOf);
  close(drawn[1], [built[1][0] + 6, built[1][1], built[1][2]], 1e-9, 'the turned File is drawn exploded along Scene x');

  assert.equal(frames.raysAsBuilt, false);
  const seen = frames.asBuilt(els, () => {
    assert.equal(frames.raysAsBuilt, true);
    return els.map(worldOf);
  });
  els.forEach((e, i) => close(seen[i], built[i], 1e-9, `as built inside, element ${i}`));
  assert.equal(frames.raysAsBuilt, false);
  els.forEach((e, i) => close(worldOf(e), drawn[i], 1e-9, `back where drawn, element ${i}`));

  assert.throws(() => frames.asBuilt(els, () => { throw new Error('a laser that fails'); }), /fails/);
  els.forEach((e, i) => close(worldOf(e), drawn[i], 1e-9, `back where drawn after an error, element ${i}`));
  assert.equal(frames.raysAsBuilt, false);
});

test('a saved page\'s Files in a scene with another frame: they lie to each other as in their page, to 0.01 mm', () => {
  const map = (deg, e, n) => { const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180); return { origin: [6600000 + e, 4700000 + n, 100], basisX: [c, s, 0], basisY: [-s, c, 0], basisZ: [0, 0, 1] }; };
  const withSurvey = { revitOffsetMetres: [12, 8, 0], sharedCoordinates: map(20, 0, 0) }, other = { revitOffsetMetres: [-300, 40, 5], sharedCoordinates: map(-75, 900, -400) }, plain = { revitOffsetMetres: [1000, 2000, 3] };
  const still = { move: [0, 0, 0], rotate: 0, pivot: null };
  const files = [
    { info: withSurvey, ...still },
    { info: plain, move: [20, -3, 1.5], rotate: 33, pivot: [1010, 2020] },   // put there by hand
    { info: other, ...still },
    { info: other, move: [5, 6, 7], rotate: -10, pivot: [6600900, 4699600] },
  ];
  const middle = new Vector3(4, 2, -3), points = [middle, new Vector3(50, 1, 8), new Vector3(-20, 12, 30)];
  const scenes = { 'turned, by survey': { revitOffsetMetres: [70, -20, 1], sharedCoordinates: map(140, -250, 80) }, 'without survey': { revitOffsetMetres: [5, 5, 5] } };
  for (const [page, recs] of [[withSurvey, files], [plain, files.slice(1)], [plain, files.slice(1).reverse()], [plain, [files[1]]]]) for (const [what, scene] of Object.entries(scenes)) {
    const moved = new Map(keptTogether(scene, page, recs, () => middle));
    const inPage = [], inScene = [];
    for (const r of recs) {
      const to = moved.get(r) ?? r;
      const a = placement(page, r.info, r.move, { deg: r.rotate, pivot: r.pivot }), b = placement(scene, r.info, to.move, { deg: to.rotate, pivot: to.pivot });
      for (const p of points) { inPage.push(p.clone().applyMatrix4(a)); inScene.push(p.clone().applyMatrix4(b)); }
    }
    for (let i = 0; i < inPage.length; i++) for (let j = 0; j < i; j++) {
      const p = inPage[i].distanceTo(inPage[j]), q = inScene[i].distanceTo(inScene[j]);
      assert.ok(Math.abs(p - q) < 1e-5, `${what}, ${recs.length} files: ${q} instead of ${p}`);
      assert.ok(Math.abs((inPage[i].y - inPage[j].y) - (inScene[i].y - inScene[j].y)) < 1e-5, 'heights');
    }
    // by survey, the first File that knows its own is where the survey puts it, not moved
    if (what !== 'without survey' && recs.some((r) => r.info.sharedCoordinates)) assert.ok(recs.some((r) => r.info.sharedCoordinates && !moved.has(r)), what);
  }
  assert.ok(sameFrame(sceneFrame(withSurvey), JSON.parse(JSON.stringify(withSurvey))), 'as written in a page and read again');
  assert.ok(!sameFrame(withSurvey, other) && !sameFrame(withSurvey, plain));
});
