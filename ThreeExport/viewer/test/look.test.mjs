// Unit tests for the Look (src/look.js): Hidden, Ghost or shown, and what is hidden by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Look } from '../src/look.js';

/**
 * n Elements of one File, all matching the filter, one mesh each; look: their Look, drawing
 * into `drawn` (mesh -> what it was last drawn as); frames(): how often it asked for a frame.
 */
function scene(n, options = {}) {
  const model = { key: 'm1', hidden: false };
  const els = Array.from({ length: n }, (_, i) => ({ i, key: `m1/${i}`, model, match: true, meshes: [{ name: `m${i}` }] }));
  const drawn = new Map();
  let frames = 0;
  const look = new Look(els, { draw: (m, l) => drawn.set(m, { ...l }), onDraw: () => { frames++; }, ...options });
  return { els, look, drawn, frames: () => frames };
}
const looks = (look, els) => els.map((e) => look.of(e));

test('nothing set: every Element shows in its own colour', () => {
  const { els, look, drawn } = scene(3);
  look.refresh();
  assert.deepEqual(looks(look, els), ['shown', 'shown', 'shown']);
  assert.deepEqual(drawn.get(els[0].meshes[0]), { visible: true, ghost: false, colour: null, alpha: 1, highlighted: false });
});

test("a Clash looked at colours its Elements' lines as their faces (a drawing's block has both)", () => {
  const { els, look, drawn } = scene(2);
  for (const e of els) e.lines = [{ name: `l${e.i}` }];
  look.setFocus(new Map([[els[0], { colour: '#e5484d', alpha: 0.5 }]]));
  look.refresh();
  for (const m of [...els[0].meshes, ...els[0].lines]) assert.deepEqual([drawn.get(m).colour, drawn.get(m).alpha], ['#e5484d', 0.5], m.name);
  for (const m of [...els[1].meshes, ...els[1].lines]) assert.equal(drawn.get(m).ghost, true, m.name);
});

test('Hide wins over the Ghost cube, also for an Element that is Left out too', () => {
  const { els, look } = scene(3);
  look.hide([els[0]]);
  look.leaveOut([els[0], els[1]]);
  look.setGhostCube(true);
  look.refresh();
  assert.deepEqual(looks(look, els), ['hidden', 'ghost', 'shown']);
});

test('a File switched off is Hidden, with the Ghost cube off and on, even when Left out', () => {
  const { els, look } = scene(2);
  els[0].model.hidden = true;
  look.refresh();
  assert.deepEqual(looks(look, els), ['hidden', 'hidden']);
  look.setGhostCube(true);
  look.isolate([]);
  look.refresh();
  assert.deepEqual(looks(look, els), ['hidden', 'hidden']);
});

test('Hide matching wins over isolated away', () => {
  const { els, look } = scene(2);
  els[1].match = false;
  look.setFilter({ active: true, mode: 'hide' });
  look.setGhostCube(true);
  look.isolate([]);
  look.refresh();
  assert.deepEqual(looks(look, els), ['hidden', 'ghost']);
});

test('the filter\'s Isolate leaves out what does not match: Hidden, or Ghosts with the cube on', () => {
  const { els, look } = scene(3);
  els[1].match = false;
  els[2].match = false;
  look.setFilter({ active: true, mode: 'isolate' });
  look.refresh();
  assert.deepEqual(looks(look, els), ['shown', 'hidden', 'hidden']);
  look.setGhostCube(true);
  look.refresh();
  assert.deepEqual(looks(look, els), ['shown', 'ghost', 'ghost']);
  look.setFilter({ active: false, mode: 'isolate' });
  look.refresh();
  assert.deepEqual(looks(look, els), ['shown', 'shown', 'shown']);
});

test('Hide matching hides what matches, also with the Ghost cube on', () => {
  const { els, look } = scene(3);
  els[1].match = false;
  els[2].match = false;
  look.setFilter({ active: true, mode: 'hide' });
  look.setGhostCube(true);
  look.refresh();
  assert.deepEqual(looks(look, els), ['hidden', 'shown', 'shown']);
});

test('Isolate by hand shows a hidden Element again; reveal adds to the isolated', () => {
  const { els, look } = scene(3);
  look.hide([els[1]]);
  look.isolate([els[0], els[1]]);
  look.refresh();
  assert.deepEqual(looks(look, els), ['shown', 'shown', 'hidden']);
  look.reveal([els[2]]);
  look.refresh();
  assert.deepEqual(looks(look, els), ['shown', 'shown', 'shown']);
  assert.equal(look.summary().isolated, 3);
});

test('an unticked legend row is Left out: Hidden, a Ghost with the cube on, back when ticked', () => {
  const { els, look } = scene(2);
  look.leaveOut([els[0]]);
  look.refresh();
  assert.deepEqual(looks(look, els), ['hidden', 'shown']);
  look.setGhostCube(true);
  look.refresh();
  assert.deepEqual(looks(look, els), ['ghost', 'shown']);
  look.reveal([els[0]]);
  look.refresh();
  assert.deepEqual(looks(look, els), ['shown', 'shown']);
});

test('no value for the colour: shown grey, a Ghost with the cube on', () => {
  const { els, look } = scene(3, { noColour: (e) => e.i === 2 });
  look.refresh();
  assert.deepEqual(looks(look, els), ['shown', 'shown', 'shown']);
  look.setGhostCube(true);
  look.refresh();
  assert.deepEqual(looks(look, els), ['shown', 'shown', 'ghost']);
});

test('the Ghost cube can start on', () => {
  const { els, look } = scene(2, { ghostCube: true });
  assert.equal(look.ghostCube, true);
  look.leaveOut([els[1]]);
  look.refresh();
  assert.deepEqual(looks(look, els), ['shown', 'ghost']);
});

test('refresh draws every Element as decided, and asks for one frame', () => {
  const { els, look, drawn, frames } = scene(3);
  look.setGhostCube(true);
  look.leaveOut([els[1]]);
  look.hide([els[2]]);
  look.refresh();
  assert.equal(frames(), 1);
  assert.deepEqual([...drawn.values()].map((d) => [d.visible, d.ghost]), [[true, false], [true, true], [false, false]]);
});

test('colour by parameter: each mesh its own colour; a Ghost has none', () => {
  const tones = new Map();
  const { els, look, drawn } = scene(2, { colourOf: (e, m) => tones.get(m) ?? null });
  const [a, b] = [{ name: 'a' }, { name: 'b' }];
  els[0].meshes = [a, b];
  tones.set(a, '#ff0000').set(b, '#00ff00').set(els[1].meshes[0], '#0000ff');
  look.refresh();
  assert.deepEqual([drawn.get(a).colour, drawn.get(b).colour], ['#ff0000', '#00ff00']);
  look.setGhostCube(true);
  look.leaveOut([els[1]]);
  look.refresh();
  assert.equal(drawn.get(els[1].meshes[0]).colour, null);
  tones.set(a, '#123456');
  look.recolour();
  assert.equal(drawn.get(a).colour, '#123456', 'a colour picked: drawn again');
});

test('a see-through colour: each mesh drawn as solid as alphaOf says; a Ghost, or colour by off, solid', () => {
  const alphas = new Map();
  const { els, look, drawn } = scene(3, {
    colourOf: () => '#ff0000',
    alphaOf: (e, m) => alphas.get(m) ?? 1,
  });
  const [a, b] = [{ name: 'a' }, { name: 'b' }];
  els[0].meshes = [a, b];
  alphas.set(a, 0.4).set(els[1].meshes[0], 0.1);
  look.refresh();
  assert.deepEqual([drawn.get(a).alpha, drawn.get(b).alpha, drawn.get(els[1].meshes[0]).alpha, drawn.get(els[2].meshes[0]).alpha], [0.4, 1, 0.1, 1]);
  // a Ghost is faint grey, not see-through in its colour
  look.setGhostCube(true);
  look.leaveOut([els[1]]);
  look.refresh();
  assert.deepEqual(drawn.get(els[1].meshes[0]), { visible: true, ghost: true, colour: null, alpha: 1, highlighted: false });
  // Highlighted: the alpha is still given; the draw adapter draws it as every Highlighted one
  look.setHighlighted([els[0]]);
  assert.deepEqual([drawn.get(a).highlighted, drawn.get(a).alpha], [true, 0.4]);
  alphas.set(a, 0.7);
  look.recolour();
  assert.equal(drawn.get(a).alpha, 0.7, 'a transparency picked: drawn again');
  // no alphaOf: everything solid
  const plain = scene(1);
  plain.look.refresh();
  assert.equal(plain.drawn.get(plain.els[0].meshes[0]).alpha, 1);
});

test('Highlighted: only the Elements that change are drawn; a Ghost is never Highlighted', () => {
  const { els, look, drawn, frames } = scene(3);
  look.refresh();
  drawn.clear();
  look.setHighlighted([els[0]]);
  assert.deepEqual([...drawn.keys()], [els[0].meshes[0]]);
  assert.equal(drawn.get(els[0].meshes[0]).highlighted, true);
  assert.equal(frames(), 2);
  drawn.clear();
  look.setHighlighted([els[0]]);
  assert.equal(drawn.size, 0, 'the same again draws nothing');
  assert.equal(frames(), 2, 'and asks for no frame');
  look.setHighlighted([els[1]]);
  assert.deepEqual([drawn.get(els[0].meshes[0]).highlighted, drawn.get(els[1].meshes[0]).highlighted], [false, true]);
  look.setGhostCube(true);
  look.leaveOut([els[1]]);
  look.refresh();
  assert.deepEqual(drawn.get(els[1].meshes[0]), { visible: true, ghost: true, colour: null, alpha: 1, highlighted: false });
  look.reveal([els[1]]);
  look.refresh();
  assert.equal(drawn.get(els[1].meshes[0]).highlighted, true, 'Highlighted again when it is no longer a Ghost');
});

test('Undo takes back one step at a time, at most 50', () => {
  const { els, look } = scene(3);
  look.hide([els[0]]);
  look.leaveOut([els[1]]);
  assert.equal(look.undo(), true);
  look.refresh();
  assert.deepEqual(looks(look, els), ['hidden', 'shown', 'shown']);
  assert.equal(look.undo(), true);
  look.refresh();
  assert.deepEqual(looks(look, els), ['shown', 'shown', 'shown']);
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
  assert.deepEqual(looks(look, els), ['shown', 'shown', 'shown']);
  assert.deepEqual(look.snapshot(), { hidden: [], off: [], isolated: null });
  look.undo();
  look.refresh();
  assert.deepEqual(looks(look, els), ['hidden', 'hidden', 'shown']);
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

test('a saved view gets the Elements hidden by hand in order; restoring them is one step', () => {
  const a = scene(3);
  a.look.hide([a.els[2], a.els[0]]);
  assert.deepEqual(a.look.snapshot(), { hidden: [a.els[2], a.els[0]], off: [], isolated: null });

  const { els, look } = scene(3);
  const view = { hidden: [els[2], els[0]], off: [], isolated: [els[0], els[2]] };
  assert.equal(look.restore(view), true);
  look.refresh();
  assert.deepEqual(looks(look, els), ['hidden', 'hidden', 'hidden']);
  assert.deepEqual(look.snapshot(), view);
  assert.equal(look.summary().undo, 1);
  assert.equal(look.restore(view), false, 'the same again changes nothing');
  assert.equal(look.summary().undo, 1);
  assert.equal(look.restore({ isolated: null }), true, 'nothing hidden, Isolate off');
  assert.deepEqual(look.snapshot(), { hidden: [], off: [], isolated: null });
  look.undo();
  assert.deepEqual(look.snapshot(), view, 'Undo brings the view back');
});

test('removing a File\'s Elements keeps the rest hidden by hand, and the steps to undo', () => {
  const { els, look } = scene(4);
  look.hide([els[0], els[3]]);
  look.isolate([els[2], els[3]]);
  look.remove([els[2], els[3]]);
  assert.deepEqual(look.snapshot(), { hidden: [els[0]], off: [], isolated: null }, 'only removed Elements were isolated: Isolate ends');
  assert.equal(look.summary().undo, 2);
  assert.deepEqual([look.undo(), look.undo(), look.snapshot().hidden], [false, true, []], 'Isolate was only on what is not there: nothing to see');

  const b = scene(3);
  b.look.isolate([b.els[0], b.els[1]]);
  b.look.remove([b.els[0]]);
  assert.deepEqual(b.look.snapshot().isolated, [b.els[1]]);

  const c = scene(2);
  c.look.isolate([]);
  c.look.remove([c.els[0]]);
  assert.deepEqual(c.look.snapshot().isolated, [], 'an empty Isolate stays');
});

test('Parts whose Zone goes: the steps to undo stay, and they come back as they were; until then they do not count', () => {
  const { els, look } = scene(2);
  const part = (name) => ({ name, part: true, of: els[0], model: els[0].model, meshes: [{ name }] });
  const [a, b] = [part('a'), part('b')];
  const go = (...list) => { for (const p of list) { p.gone = true; p.meshes = []; } look.away(list); look.setPartsAndAreas([a, b].filter((p) => !p.gone)); look.refresh(); };
  const back = () => { for (const p of [a, b]) p.gone = false; look.setPartsAndAreas([a, b]); look.refresh(); };
  back();
  look.hide([els[1]]);      // before a Zone is changed
  look.hide([a]);
  go(a, b);
  assert.deepEqual(look.snapshot(), { hidden: [els[1]], off: [], isolated: null });
  assert.deepEqual([look.summary().hidden, look.summary().undo], [1, 2], 'the steps stay');
  back();
  assert.equal(look.of(a), 'hidden', 'its Zone back: hidden as it was');
  // the step about it while it is gone: nothing to see, said so (the next one is taken back instead)
  go(a, b);
  assert.equal(look.undo(), false);
  assert.equal(look.undo(), true);
  assert.deepEqual(look.snapshot().hidden, []);

  // only a Part isolated: Isolate is off while it is gone, on again with it
  back();
  look.isolate([b]);
  look.refresh();
  assert.deepEqual([look.of(els[1]), look.of(a), look.of(b)], ['hidden', 'hidden', 'shown']);
  go(a, b);
  assert.equal(look.of(els[1]), 'shown');
  assert.equal(look.summary().isolated, null);
  assert.equal(look.handHidden(els[1]), false);
  assert.equal(look.showAll(), false, 'nothing to show');
  back();
  assert.deepEqual([look.of(els[1]), look.of(b), look.summary().isolated], ['hidden', 'shown', 1]);

  // its Element taken out of the scene with its File: forgotten
  look.hide([a]);
  els.splice(0, 1);
  go(a, b);
  a.gone = b.gone = false;
  assert.deepEqual(look.snapshot(), { hidden: [], off: [], isolated: null });
});

test('Elements come back with what was hidden on them: isolated ones join Isolate or start it; no step to undo', () => {
  const { els, look } = scene(5);
  look.isolate([els[0], els[1]]);
  look.hide([els[0]]);
  look.admit({ hidden: [els[2]], off: [els[3]], isolated: [els[4]] });
  assert.deepEqual(look.snapshot(), { hidden: [els[0], els[2]], off: [els[3]], isolated: [els[0], els[1], els[4]] });
  assert.equal(look.summary().undo, 2, 'the steps stay');
  look.refresh();
  assert.deepEqual(looks(look, els), ['hidden', 'shown', 'hidden', 'hidden', 'shown']);
  // on a Layer that is off: hidden after a step back too
  look.startHidden([els[1]]);
  look.undo();
  assert.deepEqual(look.snapshot().hidden, [els[1]]);

  const b = scene(2);
  b.look.admit({ isolated: [b.els[1]] });
  assert.deepEqual(b.look.snapshot().isolated, [b.els[1]], 'Isolate was off: it starts with them');
  const c = scene(2);
  c.look.admit({ hidden: [c.els[0]], isolated: [] });
  assert.equal(c.look.snapshot().isolated, null, 'none isolated: Isolate stays off');
});

test('an Element added after the last refresh is shown until the next one', () => {
  const { els, look } = scene(1);
  look.isolate([els[0]]);
  look.refresh();
  els.push({ i: 1, model: els[0].model, match: true, meshes: [] });
  assert.equal(look.of(els[1]), 'shown');
  look.refresh();
  assert.equal(look.of(els[1]), 'hidden', 'isolated away');
});

test('Parts have a Look of their own; Parts visibility leaves out the cut Element or its Parts', () => {
  const { els, look, drawn } = scene(2);
  const parts = [0, 1].map((k) => ({ key: `p${k}`, part: true, of: els[0], model: els[0].model, match: true, meshes: [{ name: `p${k}` }] }));
  look.setPartsAndAreas(parts);
  // Show Parts: the cut Element is not in the scene, its Parts are
  els[0].absent = true;
  look.refresh();
  assert.deepEqual([...looks(look, els), ...looks(look, parts)], ['hidden', 'shown', 'shown', 'shown']);
  assert.equal(drawn.get(parts[1].meshes[0]).visible, true);
  // one Part hidden by hand: the other shows
  look.hide([parts[0]]);
  look.refresh();
  assert.deepEqual(looks(look, parts), ['hidden', 'shown']);
  // isolating one Part leaves the rest out, Parts and Elements alike (the one hidden by hand stays hidden)
  look.isolate([parts[1]]);
  look.setGhostCube(true);
  look.refresh();
  assert.deepEqual([...looks(look, els), ...looks(look, parts)], ['hidden', 'ghost', 'hidden', 'shown']);
  // Show Original: the Parts are not in the scene
  look.showAll();
  els[0].absent = false;
  for (const p of parts) p.absent = true;
  look.refresh();
  assert.deepEqual([...looks(look, els), ...looks(look, parts)], ['shown', 'shown', 'hidden', 'hidden']);
  // a File switched off takes its Parts with it
  for (const p of parts) p.absent = false;
  els[0].model.hidden = true;
  look.refresh();
  assert.deepEqual(looks(look, parts), ['hidden', 'hidden']);
  // an Element isolated isolates its Parts with it (cut after it was isolated, they show)
  els[0].model.hidden = false;
  els[0].absent = true;
  look.isolate([els[0]]);
  look.refresh();
  assert.deepEqual([...looks(look, els), ...looks(look, parts)], ['hidden', 'ghost', 'shown', 'shown']);
});

/** Element e cut into n Parts, Show Parts: in the scene in its place. */
function cutInto(look, e, n) {
  const parts = Array.from({ length: n }, (_, k) => ({ key: `${e.i}/${k}`, part: true, of: e, model: e.model, match: true, meshes: [{ name: `p${k}` }] }));
  e.parts = parts;
  e.absent = true;
  look.setPartsAndAreas([...look.partsAndAreas, ...parts]);
  look.cut(parts);
  look.refresh();
  return parts;
}

test('an Element hidden by Hide stays hidden when it is cut into Parts, and when it is whole again; Undo and Show all bring it back', () => {
  const { els, look } = scene(2);
  look.hide([els[0]]);
  const parts = cutInto(look, els[0], 2);
  const other = cutInto(look, els[1], 2);
  assert.deepEqual([...looks(look, parts), ...looks(look, other)], ['hidden', 'hidden', 'shown', 'shown']);
  assert.deepEqual(parts.map((p) => look.handHidden(p)), [true, true]);
  assert.equal(look.summary().hidden, 1, 'one Element, not its Parts too');
  look.setGhostCube(true);
  look.refresh();
  assert.deepEqual(looks(look, parts), ['hidden', 'hidden'], 'no Ghosts');
  // an Area on one of its Parts goes with it
  const area = { area: true, of: els[0], on: parts[0], model: els[0].model, match: true, meshes: [] };
  look.setPartsAndAreas([...look.partsAndAreas, area]);
  look.refresh();
  assert.equal(look.of(area), 'hidden');
  // Show Both: the Element and its Parts
  els[0].absent = false;
  look.refresh();
  assert.deepEqual([look.of(els[0]), ...looks(look, parts)], ['hidden', 'hidden', 'hidden']);
  // the Zone gone
  for (const p of parts) p.gone = true;
  look.away(parts);
  look.setPartsAndAreas(other);
  look.refresh();
  assert.equal(look.of(els[0]), 'hidden');
  // back, and Undo of the Hide
  for (const p of parts) p.gone = false;
  els[0].absent = true;
  look.setPartsAndAreas([...parts, ...other]);
  assert.equal(look.undo(), true);
  look.refresh();
  assert.deepEqual(looks(look, parts), ['shown', 'shown']);
  look.hide([els[0]]);
  assert.equal(look.showAll(), true);
  look.refresh();
  assert.deepEqual(looks(look, parts), ['shown', 'shown']);
});

test('one Part of a hidden Element shown again or isolated: the others stay hidden; the Element shown again: all of them', () => {
  const { els, look } = scene(1);
  look.hide([els[0]]);
  const parts = cutInto(look, els[0], 3);
  look.reveal([parts[1]]);
  look.refresh();
  assert.deepEqual(looks(look, parts), ['hidden', 'shown', 'hidden']);
  look.undo();
  look.refresh();
  assert.deepEqual(looks(look, parts), ['hidden', 'hidden', 'hidden']);
  look.reveal([parts[0], els[0], parts[1], parts[2]]);
  look.refresh();
  assert.deepEqual(looks(look, parts), ['shown', 'shown', 'shown']);
  look.undo();
  look.reveal([els[0]]);
  look.refresh();
  assert.deepEqual(looks(look, parts), ['shown', 'shown', 'shown']);
  look.undo();
  look.isolate([parts[2]]);
  look.refresh();
  assert.deepEqual(looks(look, parts), ['hidden', 'hidden', 'shown']);
});

test('an Element in an unticked legend row stays left out when it is cut, its Parts in another row show; one ticked since stays so when it is cut again', () => {
  const { els, look } = scene(2);
  for (const e of els) e.colourEntries = [0];
  look.hide([els[1]]);
  look.leaveOut([els[0]]);
  look.hide([]);   // a step after it: Undo of that leaves the Parts out too
  const parts = [0, 1].map((k) => ({ key: `p${k}`, part: true, of: els[0], model: els[0].model, match: true, meshes: [], colourEntries: [k] }));
  els[0].parts = parts;
  els[0].absent = true;
  look.setPartsAndAreas(parts);
  look.cut(parts);
  look.refresh();
  assert.deepEqual(looks(look, parts), ['hidden', 'shown']);
  look.undo();
  look.refresh();
  assert.deepEqual(looks(look, parts), ['hidden', 'shown']);
  look.reveal([parts[0]]);
  look.refresh();
  look.cut(parts);
  look.refresh();
  assert.deepEqual(looks(look, parts), ['shown', 'shown']);
  look.undo();
  look.undo();   // the untick itself
  look.refresh();
  assert.deepEqual([...looks(look, parts), look.of(els[1])], ['shown', 'shown', 'hidden']);
});

test('a Clash looked at: its two Elements show in their colours whatever hid them, the rest that shows is a Ghost, what is hidden stays so; and back', () => {
  const { els, look, drawn } = scene(6, { colourOf: () => '#123456', alphaOf: () => 0.5 });
  els[1].model = { hidden: true };
  look.hide([els[0], els[2]]);
  look.leaveOut([els[3]]);
  look.refresh();
  assert.deepEqual(looks(look, els), ['hidden', 'hidden', 'hidden', 'hidden', 'shown', 'shown']);
  look.setFocus(new Map([[els[0], { colour: '#ff0000', alpha: 1 }], [els[1], { colour: '#00ff00', alpha: 0.4 }]]));
  look.refresh();
  assert.equal(look.focused, true);
  assert.deepEqual(looks(look, els), ['shown', 'shown', 'hidden', 'hidden', 'ghost', 'ghost']);
  assert.deepEqual(drawn.get(els[0].meshes[0]), { visible: true, ghost: false, colour: '#ff0000', alpha: 1, highlighted: false });
  assert.deepEqual([drawn.get(els[1].meshes[0]).colour, drawn.get(els[1].meshes[0]).alpha, drawn.get(els[4].meshes[0]).colour], ['#00ff00', 0.4, null]);
  // selected, it is tinted as any other
  look.setHighlighted([els[0]]);
  assert.equal(drawn.get(els[0].meshes[0]).highlighted, true);
  look.setFocus(null);
  look.refresh();
  assert.deepEqual(looks(look, els), ['hidden', 'hidden', 'hidden', 'hidden', 'shown', 'shown']);
  assert.equal(drawn.get(els[4].meshes[0]).colour, '#123456');
});

test('a Clash looked at: the Parts of a cut Element have its colour, Areas are out of the way; an Element that goes ends it', () => {
  const { els, look, drawn } = scene(3);
  const part = { part: true, of: els[0], model: els[0].model, meshes: [{ name: 'p' }] }, area = { area: true, of: els[0], on: els[0], model: els[0].model, meshes: [{ name: 'a' }] };
  els[0].absent = true;   // Show Parts
  look.setPartsAndAreas([part, area]);
  look.setFocus(new Map([[els[0], { colour: '#ff0000', alpha: 1 }], [els[1], { colour: '#00ff00', alpha: 1 }]]));
  look.refresh();
  assert.deepEqual([look.of(els[0]), look.of(part), look.of(area), look.of(els[2])], ['hidden', 'shown', 'hidden', 'ghost']);
  assert.equal(drawn.get(part.meshes[0]).colour, '#ff0000');
  look.remove([els[1]]);
  assert.equal(look.focused, false);
});

test('the legend\'s rows change (coloured by Zone): what comes into an unticked row is left out, what goes out of it is not; a row that went unticked is so when it is back', () => {
  const { els: [a, b, c], look } = scene(3);
  const rowOf = new Map([[a, ['Zone 1']], [b, ['Zone 1']], [c, ['Zone 2']]]);
  /** The scene now, by row; then to: what is in which row after. gone: Parts that went; made: new ones. */
  const change = (to, { gone = [], made = [] } = {}) => {
    const rows = new Map([...rowOf].filter(([x]) => look.knows(x)));
    for (const [x, r] of to) rowOf.set(x, r);
    for (const x of gone) { x.gone = true; rowOf.delete(x); }
    look.follow(rows, (x) => rowOf.get(x) ?? [], made);
    look.refresh();
  };
  look.refresh();
  look.leaveOut([a, b]);   // the row Zone 1
  look.refresh();
  // b goes into Zone 2, c into Zone 1
  change([[b, ['Zone 2']], [c, ['Zone 1']]]);
  assert.deepEqual(looks(look, [a, b, c]), ['hidden', 'shown', 'hidden']);
  // a is cut: its Part in Zone 1 goes with it, the one in no zone does not
  const part = (x, r) => { const p = { of: x, part: true, model: x.model, match: true, meshes: [] }; rowOf.set(p, r); return p; };
  const p1 = part(a, ['Zone 1']), p0 = part(a, ['(none)']);
  look.setPartsAndAreas([p1, p0]);
  a.absent = true;
  change([[a, ['(none)']]], { made: [p1, p0] });
  assert.deepEqual(looks(look, [p1, p0, c]), ['hidden', 'shown', 'hidden']);
  // Zone 1 is removed: c and a are in no zone, and show; back by Undo, its row is unticked still
  look.setPartsAndAreas([]);
  a.absent = false;
  change([[a, ['(none)']], [c, ['(none)']]], { gone: [p1, p0] });
  assert.deepEqual(looks(look, [a, b, c]), ['shown', 'shown', 'shown']);
  change([[a, ['Zone 1']], [c, ['Zone 1']]]);
  assert.deepEqual(looks(look, [a, b, c]), ['hidden', 'shown', 'hidden']);
  look.showAll();
  look.refresh();
  change([[b, ['Zone 1']]]);
  assert.deepEqual(looks(look, [a, b, c]), ['shown', 'shown', 'shown']);
});

test('steps about a File that is replaced, or taken out: taken back when that version is there again, on its Elements, Parts and the File itself', () => {
  const { els, look } = scene(3), byKey = new Map(), v1 = els[0].model, other = { i: 3, key: 'm2/0', model: { key: 'm2', hidden: false }, match: true, meshes: [] };
  let file = v1;
  Object.assign(look, { _find: (k) => byKey.get(k) ?? null, _findFile: (k) => (k === file.key ? file : null) });
  els.push(other);
  const part = (e) => ({ key: `${e.key}~z1`, part: true, of: e, model: e.model, meshes: [] }), p1 = part(els[1]);
  look.setPartsAndAreas([p1]);
  look.hide([els[0], p1, other]);
  look.isolate([els[2]]);
  look.switchFile(v1, true);
  look.showAll();
  /** The same Elements, those of these numbers, in another version. */
  const version = (...n) => {
    look.remove(els.splice(0, els.length - 1));
    file = { key: 'm1', hidden: file.hidden };
    els.unshift(...n.map((i) => ({ i, key: `m1/${i}`, model: file, match: true, meshes: [] })));
    byKey.clear();
    for (const e of els) byKey.set(e.key, e);
    look.admit({});
    return els;
  };
  version(1);
  const back = version(0, 1, 2), p = part(back[1]);
  byKey.set(p.key, p);
  look.setPartsAndAreas([p]);
  look.undo();
  assert.deepEqual(look.snapshot(), { hidden: [back[0], p, other], off: [], isolated: [back[2]] });
  assert.deepEqual([file.hidden, look.undo(), file.hidden, v1.hidden], [true, true, false, true], 'the File there now is switched on');
  assert.deepEqual([look.undo(), look.snapshot().isolated, look.undo(), look.snapshot().hidden], [true, null, true, []]);
  // hidden, isolated and left out on what a version has not, kept until one has it; Show all since goes along
  look.hide([back[0]]);
  look.isolate([back[0], back[1]]);
  version(1);
  assert.deepEqual(look.snapshot(), { hidden: [], off: [], isolated: [els[0]] }, 'what is not there does not count');
  look.hide([other]);
  version(0, 1, 2);
  look.setPartsAndAreas([]);
  assert.deepEqual([look.snapshot().hidden, new Set(look.snapshot().isolated)], [[other], new Set([els[0], els[1]])], 'Isolate had shown it again');
  look.undo();
  assert.deepEqual(new Set(look.snapshot().isolated), new Set([els[0], els[1]]));
  look.hide([els[2]]);
  version(1);
  look.showAll();
  version(0, 1, 2);
  look.setPartsAndAreas([]);
  assert.deepEqual(look.snapshot(), { hidden: [], off: [], isolated: null });
  look.undo();
  assert.deepEqual([look.snapshot().hidden, look.snapshot().isolated.length], [[els[2]], 2]);
  look.undo();
  look.undo();
  look.undo();
  // only what is gone was isolated: Isolate is off, not everything hidden
  look.isolate([els[2]]);
  look.showAll();
  version(1);
  look.undo();
  assert.deepEqual(look.snapshot(), { hidden: [], off: [], isolated: null });
});

test('a File switched off or on by hand is a step in its order with Hide; one that is so already is none', () => {
  const { els, look } = scene(2);
  const model = els[0].model;
  let told = 0;
  look.onStep = () => { told++; };
  look.hide([els[0]]);
  assert.equal(look.switchFile(model, true), true);
  assert.equal(look.switchFile(model, true), false, 'off already');
  assert.deepEqual([model.hidden, told, look.summary().undo], [true, 2, 2]);
  look.refresh();
  assert.deepEqual(looks(look, els), ['hidden', 'hidden']);
  assert.equal(look.undo(), true);
  look.refresh();
  assert.deepEqual([model.hidden, ...looks(look, els)], [false, 'hidden', 'shown'], 'the File first, what is hidden stays');
  assert.equal(look.undo(), true);
  look.refresh();
  assert.deepEqual(looks(look, els), ['shown', 'shown']);
});

test('Isolate switching a File on with it is one step; Undo switches it off again', () => {
  const { els, look } = scene(2);
  const model = els[0].model;
  model.hidden = true;
  look.isolate([els[0]], [model]);
  look.refresh();
  assert.deepEqual([model.hidden, ...looks(look, els)], [false, 'shown', 'hidden']);
  assert.equal(look.undo(), true);
  assert.deepEqual([model.hidden, look.snapshot().isolated, look.undo()], [true, null, false]);
});

test('a File switched back elsewhere since: its step has nothing to undo, one that also isolated still has', () => {
  const { els, look } = scene(2);
  const model = els[0].model;
  look.switchFile(model, true);
  model.hidden = false;   // its eye in Files
  assert.equal(look.undo(), false);
  model.hidden = true;
  look.isolate([els[0]], [model]);
  model.hidden = true;
  assert.equal(look.undo(), true);
  assert.deepEqual([model.hidden, look.snapshot().isolated], [true, null]);
});

test('a view that switches Files too: one step with what it hides; Files alone are a step as well, and what is hidden stays', () => {
  const { look, els } = scene(3), f = els[0].model, axis = { on: true, get hidden() { return !this.on; }, set hidden(off) { this.on = !off; } };
  look.hide([els[1]]);
  const view = look.snapshot(), steps = look.summary().undo;
  assert.equal(look.restore(view, []), false, 'nothing of it is new');
  assert.equal(look.restore(view, [f, axis]), true);
  f.hidden = true;
  axis.on = false;
  assert.equal(look.summary().undo, steps + 1);
  assert.equal(look.undo(), true);
  assert.deepEqual([!!f.hidden, axis.on, look.summary().hidden], [false, true, 1]);
  assert.equal(look.restore({ hidden: [] }, [f]), true);
  f.hidden = true;
  look.undo();
  assert.deepEqual([!!f.hidden, look.summary().hidden, look.summary().undo], [false, 1, steps]);
});
