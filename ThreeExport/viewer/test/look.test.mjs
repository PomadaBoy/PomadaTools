// Unit tests for the Look (src/look.js): Hidden, Ghost or shown, and what is hidden by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Look } from '../src/look.js';

/** n Elements of one File, all matching the filter; look: their Look. */
function scene(n, options) {
  const model = { hidden: false };
  const els = Array.from({ length: n }, (_, i) => ({ i, model, match: true, shown: true, ghost: false }));
  return { els, look: new Look(els, options) };
}
const looks = (els) => els.map((e) => (!e.shown ? 'hidden' : e.ghost ? 'ghost' : 'shown'));

test('nothing set: every Element shows', () => {
  const { els, look } = scene(3);
  assert.deepEqual(look.refresh(), []);
  assert.deepEqual(looks(els), ['shown', 'shown', 'shown']);
});

test('Hide wins over the Ghost cube, also for an Element that is Left out too', () => {
  const { els, look } = scene(3);
  look.hide([els[0]]);
  look.leaveOut([els[0], els[1]]);
  look.setGhostCube(true);
  look.refresh();
  assert.deepEqual(looks(els), ['hidden', 'ghost', 'shown']);
});

test('a File switched off is Hidden, with the Ghost cube off and on, even when Left out', () => {
  const { els, look } = scene(2);
  els[0].model.hidden = true;
  look.refresh();
  assert.deepEqual(looks(els), ['hidden', 'hidden']);
  look.setGhostCube(true);
  look.isolate([]);
  look.refresh();
  assert.deepEqual(looks(els), ['hidden', 'hidden']);
});

test('Hide matching wins over isolated away', () => {
  const { els, look } = scene(2);
  els[1].match = false;
  look.setFilter({ active: true, mode: 'hide' });
  look.setGhostCube(true);
  look.isolate([]);
  look.refresh();
  assert.deepEqual(looks(els), ['hidden', 'ghost']);
});

test('the filter\'s Isolate leaves out what does not match: Hidden, or Ghosts with the cube on', () => {
  const { els, look } = scene(3);
  els[1].match = false;
  els[2].match = false;
  look.setFilter({ active: true, mode: 'isolate' });
  look.refresh();
  assert.deepEqual(looks(els), ['shown', 'hidden', 'hidden']);
  look.setGhostCube(true);
  look.refresh();
  assert.deepEqual(looks(els), ['shown', 'ghost', 'ghost']);
  look.setFilter({ active: false, mode: 'isolate' });
  look.refresh();
  assert.deepEqual(looks(els), ['shown', 'shown', 'shown']);
});

test('Hide matching hides what matches, also with the Ghost cube on', () => {
  const { els, look } = scene(3);
  els[1].match = false;
  els[2].match = false;
  look.setFilter({ active: true, mode: 'hide' });
  look.setGhostCube(true);
  look.refresh();
  assert.deepEqual(looks(els), ['hidden', 'shown', 'shown']);
});

test('Isolate by hand shows a hidden Element again; reveal adds to the isolated', () => {
  const { els, look } = scene(3);
  look.hide([els[1]]);
  look.isolate([els[0], els[1]]);
  look.refresh();
  assert.deepEqual(looks(els), ['shown', 'shown', 'hidden']);
  look.reveal([els[2]]);
  look.refresh();
  assert.deepEqual(looks(els), ['shown', 'shown', 'shown']);
  assert.equal(look.summary().isolated, 3);
});

test('an unticked legend row is Left out: Hidden, a Ghost with the cube on, back when ticked', () => {
  const { els, look } = scene(2);
  look.leaveOut([els[0]]);
  look.refresh();
  assert.deepEqual(looks(els), ['hidden', 'shown']);
  look.setGhostCube(true);
  look.refresh();
  assert.deepEqual(looks(els), ['ghost', 'shown']);
  look.reveal([els[0]]);
  look.refresh();
  assert.deepEqual(looks(els), ['shown', 'shown']);
});

test('no value for the colour: shown grey, a Ghost with the cube on', () => {
  const model = { hidden: false };
  const els = Array.from({ length: 3 }, (_, i) => ({ i, model, match: true, shown: true, ghost: false }));
  const look = new Look(els, { noColour: (e) => e === els[2] });
  look.refresh();
  assert.deepEqual(looks(els), ['shown', 'shown', 'shown']);
  look.setGhostCube(true);
  look.refresh();
  assert.deepEqual(looks(els), ['shown', 'shown', 'ghost']);
});

test('the Ghost cube can start on', () => {
  const { els, look } = scene(2, { ghostCube: true });
  assert.equal(look.ghostCube, true);
  look.leaveOut([els[1]]);
  look.refresh();
  assert.deepEqual(looks(els), ['shown', 'ghost']);
});

test('refresh returns the Elements that became a Ghost or stopped being one', () => {
  const { els, look } = scene(3);
  look.setGhostCube(true);
  look.leaveOut([els[1]]);
  assert.deepEqual(look.refresh(), [els[1]]);
  assert.deepEqual(look.refresh(), []);
  look.hide([els[1]]);
  assert.deepEqual(look.refresh(), [els[1]], 'a Ghost that becomes Hidden is no longer a Ghost');
});

test('Undo takes back one step at a time, at most 50', () => {
  const { els, look } = scene(3);
  look.hide([els[0]]);
  look.leaveOut([els[1]]);
  assert.equal(look.undo(), true);
  look.refresh();
  assert.deepEqual(looks(els), ['hidden', 'shown', 'shown']);
  assert.equal(look.undo(), true);
  look.refresh();
  assert.deepEqual(looks(els), ['shown', 'shown', 'shown']);
  assert.equal(look.undo(), false);

  assert.equal(look.showAll(), false, 'nothing to show');
  assert.equal(look.summary().undo, 0, 'and no step to undo');

  for (let k = 0; k < 60; k++) look.hide([els[0]]);
  assert.equal(look.summary().undo, 50);
});

test('Show all clears everything hidden by hand, as one step', () => {
  const { els, look } = scene(3);
  look.hide([els[0]]);
  look.leaveOut([els[1]]);
  look.isolate([els[1], els[2]]);
  assert.equal(look.showAll(), true);
  look.refresh();
  assert.deepEqual(looks(els), ['shown', 'shown', 'shown']);
  assert.deepEqual(look.snapshot(), { hidden: [], off: [], isolated: null });
  look.undo();
  look.refresh();
  assert.deepEqual(looks(els), ['hidden', 'hidden', 'shown']);
});

test('summary counts for the visibility bar; handHidden', () => {
  const { els, look } = scene(4);
  look.hide([els[0], els[1]]);
  look.leaveOut([els[1], els[2]]);
  assert.deepEqual(look.summary(), { hidden: 2, off: 2, offOnly: 1, isolated: null, undo: 2 });
  assert.deepEqual(els.map((e) => look.handHidden(e)), [true, true, true, false]);
  look.isolate([els[0]]);
  assert.equal(look.handHidden(els[3]), true, 'isolated away');
  assert.equal(look.summary().isolated, 1);
});

test('a saved view keeps Element indexes in order; restoring drops bad ones and adds one step', () => {
  const a = scene(3);
  a.look.hide([a.els[2], a.els[0]]);
  assert.deepEqual(a.look.snapshot(), { hidden: [2, 0], off: [], isolated: null });

  const { els, look } = scene(3);
  const view = { hidden: [2, 0, 99, -1, 1.5, 'x'], off: [], isolated: [0, 2] };
  assert.equal(look.restore(view), true);
  look.refresh();
  assert.deepEqual(looks(els), ['hidden', 'hidden', 'hidden']);
  assert.deepEqual(look.snapshot(), { hidden: [2, 0], off: [], isolated: [0, 2] });
  assert.equal(look.summary().undo, 1);
  assert.equal(look.restore(view), false, 'the same again changes nothing');
  assert.equal(look.summary().undo, 1);
  assert.equal(look.restore({ camera: null }), false, 'a view without hidden, off or isolated');
  assert.equal(look.restore({ isolated: null }), true, 'isolated: null ends Isolate');
  assert.deepEqual(look.snapshot(), { hidden: [], off: [], isolated: null });
});

test('removing a File\'s Elements keeps the rest hidden by hand and drops the steps to undo', () => {
  const { els, look } = scene(4);
  look.hide([els[0], els[3]]);
  look.isolate([els[2], els[3]]);
  look.remove([els[2], els[3]]);
  assert.deepEqual(look.snapshot(), { hidden: [0], off: [], isolated: null }, 'only removed Elements were isolated: Isolate ends');
  assert.equal(look.summary().undo, 0);

  const b = scene(3);
  b.look.isolate([b.els[0], b.els[1]]);
  b.look.remove([b.els[0]]);
  assert.deepEqual(b.look.snapshot().isolated, [1]);

  const c = scene(2);
  c.look.isolate([]);
  c.look.remove([c.els[0]]);
  assert.deepEqual(c.look.snapshot().isolated, [], 'an empty Isolate stays');
});
