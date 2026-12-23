// Unit tests for the clash checks (src/clashes.js): their Sides, what a run does to what was
// known, statuses and notes, what is left out, Undo, how they are saved; and a run (src/clashrun.js)
// as the page does it where there are no workers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkName, Clashes, grouped, hasBody, leavesOut, madeFrom, mixed, MOST, nearness, newSide, onSide, seen, sideText, usual } from '../src/clashes.js';
import { runCheck, workersFor } from '../src/clashrun.js';

const el = (file, id, category, more = {}) => ({ key: `${file}/${id}`, d: { id, category, ...more }, model: { key: file } });
const names = (a, b) => ({ a: { category: a, name: `${a} name` }, b: { category: b, name: `${b} name` } });
const hit = (a, b, value, cats = ['Walls', 'Floors']) => ({ a, b, value, at: [1, 2, 3], names: names(...cats) });
const FILES = new Map([['m1', 'x'], ['m2', 'y']]);
const run = (c, id, found, at = '2026-12-22T10:00:00Z', files = FILES) => c.take(id, found, { at, files });
const list = (c, id) => c.get(id).items.map((x) => [x.a, x.b, x.value, x.status]);

test('a Side: a File, a link in it, categories, Elements selected, what is shown; no spaces and grids', () => {
  const all = [el('m1', 1, 'Walls'), el('m1', 2, 'Floors'), el('m1', 3, 'Walls', { link: 'Arch.rvt' }), el('m2', 4, 'IfcWall'), el('m2', 5, 'IfcSpace'), el('m1', 6, 'Rooms')];
  const on = (more, passes) => onSide(newSide(more), all, passes).map((e) => e.d.id);
  assert.deepEqual(on({}), [1, 2, 3, 4]);
  assert.deepEqual(on({ file: 'm1' }), [1, 2, 3]);
  assert.deepEqual(on({ file: 'm1', link: '' }), [1, 2], 'without its links');
  assert.deepEqual(on({ file: 'm1', link: 'Arch.rvt' }), [3]);
  assert.deepEqual(on({ categories: ['Walls'] }), [1, 3]);
  assert.deepEqual(on({ categories: [] }), []);
  assert.deepEqual(on({ categories: ['IfcSpace'] }), [5], 'asked for by name');
  assert.deepEqual(on({ keys: ['m2/4', 'm1/6', 'm1/9'] }), [4, 6]);
  assert.deepEqual(on({ without: { keys: ['m1/2'], files: ['m2'] } }), [1, 3], 'what is shown: one hidden, a File switched off');
  assert.deepEqual(on({ filter: { search: 'x' } }, (f) => (e) => f.search === 'x' && e.d.id % 2 === 0), [2, 4]);
  assert.equal(hasBody('IfcSpace') || hasBody('Grids') || hasBody(' areas '), false);
  assert.equal(hasBody('IfcSlab') && hasBody('Topography') && hasBody('Areaways'), true);
  const files = new Map([['m1', 'Structure.ifc'], ['m2', 'Building.ifc']]);
  assert.equal(sideText(newSide({ file: 'm1', categories: ['Walls', 'Floors'] }), files), 'Structure: Walls, Floors');
  assert.equal(sideText(newSide({ file: 'm1', categories: ['A', 'B', 'C'] }), files), 'Structure: 3 categories');
  assert.equal(sideText(newSide({ keys: ['m1/1'] }), files), '1 element');
  assert.equal(checkName({ name: '', a: newSide({ file: 'm1' }), b: newSide({ file: 'm2' }) }, files), 'Structure × Building');
  assert.equal(checkName({ name: '', a: newSide({ file: 'm1' }), b: newSide({ file: 'm1' }) }, files), 'Structure, in itself');
  assert.deepEqual([sideText(newSide({ filter: {} })), sideText(newSide({ without: { keys: [], files: ['m1'] } }))], ['filter', 'shown']);
  assert.equal(checkName({ name: 'Mine', a: newSide(), b: newSide() }, files), 'Mine');
});

test('what always is in each other: bars in concrete, insulation on its pipe', () => {
  assert.equal(usual('Structural Rebar', 'Floors') && usual('IfcSlab', 'IfcReinforcingBar') && usual('IfcTendon', 'IfcBeam'), true);
  assert.equal(usual('Pipe Insulations', 'Pipes') && usual('Ducts', 'Duct Insulations'), true);
  assert.equal(usual('Structural Rebar', 'Structural Rebar'), false, 'bars in bars are a clash');
  assert.equal(usual('Pipe Insulations', 'Walls') || usual('Pipes', 'Walls') || usual('IfcCovering', 'IfcPipeSegment'), false);
});

test('a Revit Part and the Element it was made from, when both are there: left out with the usual ones', () => {
  const model = { key: 'm1' }, of = (category, more = {}, m = model) => ({ ...el('m1', category, category, more), model: m });
  const part = of('Parts', { params: { 'Original Category': 'Walls', 'Original Family': 'Basic Wall', 'Original Type': 'W200' } });
  const wall = (more, m) => of('Walls', { family: 'Basic Wall', type: 'W200', ...more }, m);
  assert.equal(madeFrom(part, wall()), true);
  assert.equal(madeFrom(part, wall({ type: 'W300' })) || madeFrom(part, of('Floors')) || madeFrom(part, wall({}, { key: 'm2' })) || madeFrom(part, wall({ link: 'x.rvt' })) || madeFrom(wall(), wall()), false);
  const c = new Clashes(), { check } = c.add({});
  assert.deepEqual([c.skips(check)(wall(), part), c.skips(check)(part, wall()), c.skips(check)(part, part)], [true, true, false]);
  c.edit(check.id, { usual: false });
  assert.equal(c.skips(check)(wall(), part), false);
});

test('a run again: new, then active; accepted stays, with its note; gone is resolved, back is new; the worst first', () => {
  const c = new Clashes(), { check } = c.add({ a: { file: 'm1' }, b: { file: 'm2' } }), id = check.id;
  assert.deepEqual(run(c, id, [hit('m1/1', 'm2/1', 0.02), hit('m1/2', 'm2/2', 0.1), hit('m1/3', 'm2/3', null)]), { found: 3, fresh: 3, back: 0, resolved: 0, more: 0 });
  assert.deepEqual(list(c, id), [['m1/3', 'm2/3', null, 'new'], ['m1/2', 'm2/2', 0.1, 'new'], ['m1/1', 'm2/1', 0.02, 'new']]);
  c.set(id, [check.items[1]], { status: 'accepted' });
  c.set(id, [check.items[1]], { note: 'agreed' });
  // the other way round is the same pair; one is deeper now, one gone, one new
  const r = run(c, id, [hit('m2/1', 'm1/1', 0.05), hit('m1/2', 'm2/2', 0.1), hit('m1/4', 'm2/4', 0.03)], '2026-12-23T10:00:00Z');
  assert.deepEqual(r, { found: 3, fresh: 1, back: 0, resolved: 1, more: 0 });
  assert.deepEqual(list(c, id), [['m1/2', 'm2/2', 0.1, 'accepted'], ['m2/1', 'm1/1', 0.05, 'active'], ['m1/4', 'm2/4', 0.03, 'new'], ['m1/3', 'm2/3', null, 'resolved']]);
  assert.deepEqual([check.items[0].note, check.items[1].since, check.items[2].since], ['agreed', '2026-12-22T10:00:00Z', '2026-12-23T10:00:00Z']);
  assert.deepEqual(c.counts(check), { new: 1, active: 1, accepted: 1, resolved: 1 });
  // back again
  assert.equal(run(c, id, [hit('m1/3', 'm2/3', null)]).back, 1);
  assert.equal(check.items.find((x) => x.a === 'm1/3').status, 'new');
});

test('a File not in the scene: its Clashes stay as they were; a check changed: those not found go, unless accepted or noted', () => {
  const c = new Clashes(), { check } = c.add({}), id = check.id;
  run(c, id, [hit('m1/1', 'm2/1', 0.02), hit('m1/2', 'm1/3', 0.02), hit('m1/4', 'm1/5', 0.015), hit('m1/6', 'm1/7', 0.012)]);
  run(c, id, [], undefined, new Map([['m1', 'x']]));
  assert.deepEqual(c.counts(check), { new: 1, active: 0, accepted: 0, resolved: 3 });
  assert.equal(check.items.find((x) => x.b === 'm2/1').status, 'new');
  run(c, id, [hit('m1/1', 'm2/1', 0.02), hit('m1/2', 'm1/3', 0.02), hit('m1/4', 'm1/5', 0.015), hit('m1/6', 'm1/7', 0.012)]);
  c.set(id, [check.items.find((x) => x.a === 'm1/4')], { status: 'accepted' });
  c.set(id, [check.items.find((x) => x.a === 'm1/6')], { note: 'look at it' });
  assert.equal(c.changed(check), false);
  c.edit(id, { limit: 0.05 });
  assert.equal(c.changed(check), true);
  assert.equal(run(c, id, []).resolved, 2);
  assert.deepEqual(check.items.map((x) => x.a).sort(), ['m1/4', 'm1/6']);
  assert.equal(c.changed(check), false);
});

test('what a File was when it ran: moved, or with other Elements in it, is said', () => {
  const c = new Clashes(), { check } = c.add({}), id = check.id;
  const since = (files) => { const { changed, added, gone } = c.since(check, new Map(files)); return [changed.join(), added.join(), gone.join()]; };
  assert.deepEqual(since(FILES), ['', '', ''], 'not run yet');
  c.take(id, [], { at: 'now', files: FILES, called: new Map([['m1', 'One.ifc'], ['m2', 'Two.ifc']]) });
  assert.deepEqual(since(FILES), ['', '', '']);
  assert.deepEqual(since([['m1', 'x'], ['m2', 'moved'], ['m3', 'z']]), ['m2', 'm3', '']);
  assert.deepEqual(since([['m1', 'x']]), ['', '', 'm2'], 'one taken out');
  // only those it looks at
  c.edit(id, { a: { file: 'm1' }, b: { keys: ['m2/7'] } });
  assert.deepEqual(since([['m1', 'moved'], ['m2', 'y'], ['m3', 'z']]), ['m1', '', '']);
  c.take(id, [], { at: 'now', files: new Map([['m1', 'x']]), called: new Map([['m1', 'One.ifc'], ['m9', 'Other.ifc']]) });
  assert.deepEqual([since([['m1', 'x']]), since(FILES)], [['', '', 'm2'], ['', 'm2', '']], 'not there when it ran, and back');
  assert.deepEqual(check.run.names, { m1: 'One.ifc' });
  // called as it was when it ran, once it is taken out
  c.edit(id, { b: { file: 'm3' } });
  assert.deepEqual([checkName(check, new Map([['m3', 'Three.ifc']])), checkName(new Clashes(JSON.parse(JSON.stringify(c.save()))).shown)], ['One × Three', 'One × m3']);
  // where it is and what is in it
  const rec = (x, count = 3) => ({ count, root: { matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1] } } });
  const as = (was, now) => { c.edit(id, { b: { file: 'm1' } }); c.take(id, [], { at: 'now', files: new Map([['m1', was]]) }); return since([['m1', now]])[0] === ''; };
  assert.deepEqual([as(seen(rec(0), 'a1'), seen(rec(0), 'a1')), as(seen(rec(0), 'a1'), seen(rec(0.001), 'a1')), as(seen(rec(0), 'a1'), seen(rec(0, 4), 'a1')), as(seen(rec(0), 'a1'), seen(rec(0), 'b2'))], [true, false, false, false]);
  assert.equal(as(seen(rec(0)), seen(rec(0), 'b2')), true, 'saved before its content was kept: not known');
});

test('two categories left out: now and in later runs; back in; bars in concrete by a switch', () => {
  const c = new Clashes(), { check } = c.add({}), id = check.id;
  run(c, id, [hit('m1/1', 'm1/2', 0.02), hit('m1/3', 'm1/4', 0.02, ['Floors', 'Walls']), hit('m1/5', 'm1/6', 0.02, ['Walls', 'Walls'])]);
  const { n, step } = c.leaveOut(id, { pair: ['Floors', 'Walls'] });
  assert.deepEqual([n, step.text, check.items.length], [2, 'Floors × Walls left out, 2 clashes', 1]);
  assert.equal(c.changed(check), false, 'the run is still what it asks');
  const skips = (a, b) => c.skips(check)(el('m1', 1, a), el('m1', 2, b));
  assert.deepEqual([skips('Walls', 'Floors'), skips('Floors', 'Walls'), skips('Walls', 'Walls'), skips('Structural Rebar', 'Walls')], [true, true, false, true]);
  step.undo();
  assert.deepEqual([check.items.length, check.skip.length, c.changed(check)], [3, 0, false]);
  c.leaveOut(id, { pair: ['Floors', 'Walls'] });
  c.edit(id, { skip: [] });
  assert.deepEqual([check.skip, c.changed(check)], [[], true]);
  c.edit(id, { usual: false });
  assert.equal(skips('Structural Rebar', 'Walls'), false);
});

test('a type left out, in any category, or one Element: its Clashes set aside, and back with their status and note; runs, Undo, saved', () => {
  const c = new Clashes(), { check } = c.add({}), id = check.id;
  const of = (a, b, value, p, q) => ({ a, b, value, at: [0, 0, 0], names: { a: p, b: q } }), wall = { category: 'Walls', name: 'W200' }, hi = { category: 'Roofs', name: 'HI' }, ifc = { category: 'IfcCovering', name: 'HI on the deck', type: 'HI' };
  const all = [of('m1/1', 'm1/2', 0.05, wall, hi), of('m1/3', 'm1/1', 0.04, ifc, wall), of('m1/1', 'm1/4', 0.03, wall, wall), of('m1/5', 'm1/4', 0.02, hi, wall)];
  run(c, id, all);
  c.set(id, [check.items[0]], { status: 'accepted' });
  c.set(id, [check.items[1]], { note: 'ask' });
  const { n, step } = c.leaveOut(id, { type: 'HI' });
  assert.deepEqual([n, step.text, check.items.map((x) => x.value), check.aside.length, c.changed(check), c.counts(check).new], [3, 'HI left out, 3 clashes', [0.03], 3, false, 1]);
  assert.deepEqual(c.leaveOut(id, { type: 'HI' }), { n: 0 }, 'left out already');
  const out = leavesOut(check.out), test = (key, type) => out({ key, d: { type } });
  assert.deepEqual([test('m1/9', 'HI'), test('m1/9', 'hi'), test('m1/9', undefined)], [true, false, false]);
  assert.equal(leavesOut([{ key: 'm1/2', category: 'Roofs', name: 'HI' }])({ key: 'm1/9', d: {} }), false, 'one with no type, when an Element is left out');
  // run again without them: they are not resolved; saved with the file
  assert.deepEqual(run(c, id, [all[2]]), { found: 1, fresh: 0, back: 0, resolved: 0, more: 0 });
  assert.deepEqual([check.items.length, check.aside.length], [1, 3]);
  const d = new Clashes(JSON.parse(JSON.stringify(c.save())));
  assert.deepEqual([d.shown.items.length, d.shown.aside.length, d.shown.out, d.changed(d.shown)], [1, 3, [{ type: 'HI' }], false]);
  for (const x of [c, d]) {
    // put back: there at once, as they were, and asked for by the next run
    const put = x.edit(id, { out: [] }).step, now = () => x.get(id).items.map((i) => [i.value, i.status, i.note]);
    assert.deepEqual([now(), x.changed(x.get(id))], [[[0.05, 'accepted', ''], [0.04, 'new', 'ask'], [0.03, 'active', ''], [0.02, 'new', '']], true]);
    put.undo();
    assert.deepEqual([now().length, x.changed(x.get(id))], [1, false]);
    x.edit(id, { out: [] });
    run(x, id, all);
    assert.deepEqual(now(), [[0.05, 'accepted', ''], [0.04, 'active', 'ask'], [0.03, 'active', ''], [0.02, 'active', '']]);
  }
  // one Element; another left out since: its own Undo puts back its own only
  const one = c.leaveOut(id, { key: 'm1/2', category: 'Roofs', name: 'HI' }).step, two = c.leaveOut(id, { pair: ['Walls', 'Walls'] }).step;
  assert.deepEqual([check.items.map((x) => x.value), one.text, check.out], [[0.04, 0.02], 'HI left out, 1 clash', [{ key: 'm1/2', category: 'Roofs', name: 'HI' }]]);
  one.undo();
  assert.deepEqual([check.items.map((x) => x.value), check.skip], [[0.05, 0.04, 0.02], [['Walls', 'Walls']]]);
  two.undo();
  assert.equal(check.items.length, 4);
  // a status given before it was left out, taken back meanwhile
  const given = c.set(id, [check.items[3]], { status: 'accepted' }).step;
  c.leaveOut(id, { type: 'HI' });
  given.undo();
  assert.equal(check.aside.find((x) => x.value === 0.02).status, 'active');
  // of another type in a newer version, and found: one Clash, no longer aside
  run(c, id, [all[2], of('m1/1', 'm1/2', 0.05, wall, { category: 'Roofs', name: 'HI 2' })]);
  assert.deepEqual([check.items.map((x) => [x.value, x.status]), check.aside.length], [[[0.05, 'accepted'], [0.03, 'active']], 2]);
  assert.deepEqual(new Clashes({ version: 1, checks: [{ id: 'c1', out: [null, 5, {}, { type: 'HI', key: 'x' }, { key: 7 }] }] }).shown.out, [{ type: 'HI' }, { key: '7', category: '', name: '' }]);
});

test('a distance: in each other, touching (what reads as 0 mm) or apart; two open surfaces that cross are in each other', () => {
  assert.deepEqual([-0.334, -1e-6, 0, 3e-6, 0.00049, 0.0006, 0.03].map((value) => nearness({ value })), ['overlap', 'overlap', 'touch', 'touch', 'touch', 'gap', 'gap']);
  assert.equal(nearness({ value: 0, crosses: true }), 'overlap');
  const c = new Clashes(), { check } = c.add({ kind: 'distance' });
  run(c, check.id, [{ ...hit('m1/1', 'm1/2', 0), crosses: true }, hit('m1/1', 'm1/3', 0)]);
  assert.deepEqual(new Clashes(JSON.parse(JSON.stringify(c.save()))).shown.items.map(nearness).sort(), ['overlap', 'touch']);
});

test('a name in a Side\'s filter is another now: no other question, so the last run is still what the check asks', () => {
  const c = new Clashes(), { check } = c.add({ a: { filter: { rules: [{ name: 'Pour', op: 'eq', value: '1' }] } }, b: { file: 'm2' } });
  run(c, check.id, []);
  const rename = (f) => { const r = f.rules.find((x) => x.name === 'Pour'); if (r) r.name = 'Pour no.'; return !!r; };
  assert.deepEqual([c.eachFilter(rename), check.a.filter.rules[0].name, c.changed(check), c.eachFilter(rename)], [true, 'Pour no.', false, false]);
  c.edit(check.id, { limit: 0.5 });
  c.eachFilter((f) => { f.search = 'x'; return true; });
  assert.equal(c.changed(check), true, 'changed otherwise since');
});

test('Undo of each change; nothing changed is no step', () => {
  const c = new Clashes(), one = c.add({ name: ' First ' }), two = c.add({ kind: 'height', limit: 4.5 });
  assert.deepEqual([one.check.name, two.check.kind, two.check.limit, c.shown.id], ['First', 'height', 4.5, 'c2']);
  two.step.undo();
  assert.deepEqual([c.list.length, c.shown.id], [1, 'c1']);
  assert.deepEqual(c.edit('c1', { name: 'First', kind: 'overlap' }), {});
  const e = c.edit('c1', { kind: 'distance', limit: 0.05, a: { file: 'm1' } });
  assert.deepEqual([one.check.kind, one.check.a.file], ['distance', 'm1']);
  e.step.undo();
  assert.deepEqual([one.check.kind, one.check.limit, one.check.a.file], ['overlap', 0.01, null]);
  assert.deepEqual(c.edit('c1', { limit: -1, kind: 'other' }), {}, 'no limit, no kind');
  run(c, 'c1', [hit('m1/1', 'm2/1', 0.02), hit('m1/2', 'm2/2', 0.03)]);
  const s = c.set('c1', one.check.items, { status: 'accepted' });
  assert.equal(s.step.text, 'Accepted: 2 clashes');
  assert.deepEqual(c.set('c1', one.check.items, { status: 'accepted' }), {});
  s.step.undo();
  assert.equal(c.counts(one.check).new, 2);
  const gone = c.remove('c1');
  assert.deepEqual([c.list.length, c.shown], [0, null]);
  gone.step.undo();
  assert.deepEqual([c.shown.id, c.shown.items.length], ['c1', 2]);
});

test('Undo of a change made before the last run: the status and the note go back, what the run said stays', () => {
  const c = new Clashes(), { check } = c.add({}), id = check.id, one = hit('m1/1', 'm2/1', 0.02), two = hit('m1/2', 'm2/2', 0.03), of = (a) => check.items.find((x) => [x.a, x.b].includes(a));
  run(c, id, [one, two]);
  const both = c.set(id, check.items, { status: 'accepted' }).step, note = c.set(id, [of('m1/1')], { note: 'agreed' }).step;
  // found again (the other way round), the other one gone
  run(c, id, [hit('m2/1', 'm1/1', 0.02)]);
  assert.deepEqual([of('m1/1').status, of('m1/1').note, of('m1/2').status], ['accepted', 'agreed', 'resolved']);
  note.undo();
  assert.deepEqual([of('m1/1').status, of('m1/1').note], ['accepted', '']);
  both.undo();
  assert.deepEqual([of('m1/1').status, of('m1/2').status], ['active', 'resolved'], 'found before too; gone is gone');
  // one resolved, set to accepted, found by the next run: new again without that
  const back = c.set(id, [of('m1/2')], { status: 'accepted' }).step;
  run(c, id, [one, two]);
  assert.equal(of('m1/2').status, 'accepted');
  back.undo();
  assert.equal(of('m1/2').status, 'new');
  // a note changed since is not the one to take back
  const old = c.set(id, [of('m1/1')], { note: 'one' }).step;
  c.set(id, [of('m1/1')], { note: 'two' });
  old.undo();
  assert.equal(of('m1/1').note, 'two');
});

test('Undo of Leave out after a run: those taken off are back, and the run is not what the check asks', () => {
  const c = new Clashes(), { check } = c.add({}), id = check.id, walls = ['Walls', 'Walls'];
  const all = [hit('m1/1', 'm1/2', 0.02), hit('m1/3', 'm1/4', 0.05), hit('m1/5', 'm1/6', 0.03, walls)];
  run(c, id, all);
  c.set(id, [check.items.find((x) => x.a === 'm1/1')], { status: 'accepted' });
  const { step } = c.leaveOut(id, { pair: ['Walls', 'Floors'] });
  run(c, id, [all[2], hit('m1/7', 'm1/8', 0.04, walls)], '2026-12-23T10:00:00Z');
  assert.deepEqual([check.items.length, c.changed(check)], [2, false]);
  step.undo();
  assert.deepEqual(list(c, id), [['m1/3', 'm1/4', 0.05, 'new'], ['m1/7', 'm1/8', 0.04, 'new'], ['m1/5', 'm1/6', 0.03, 'active'], ['m1/1', 'm1/2', 0.02, 'accepted']], 'what the run found stays');
  assert.deepEqual([check.skip.length, c.changed(check), check.run.at], [0, true, '2026-12-23T10:00:00Z']);
});

test('a limit put up and down again: accepted is accepted still, what is noted keeps its status; resolved for real is new when it is back', () => {
  const c = new Clashes(), { check } = c.add({}), id = check.id, one = hit('m1/1', 'm2/1', 0.02), two = hit('m1/2', 'm2/2', 0.03), of = (a) => check.items.find((x) => x.a === a);
  run(c, id, [one, two]);
  c.set(id, [of('m1/1')], { status: 'accepted' });
  c.set(id, [of('m1/2')], { note: 'ask' });
  c.edit(id, { limit: 0.2 });
  run(c, id, []);
  assert.deepEqual([of('m1/1').status, of('m1/2').status], ['resolved', 'resolved']);
  run(c, id, []);
  // (through a saved file too)
  const d = new Clashes(JSON.parse(JSON.stringify(c.save())));
  for (const x of [c, d]) {
    x.edit(id, { limit: 0.01 });
    assert.deepEqual(run(x, id, [one, two]), { found: 2, fresh: 0, back: 0, resolved: 0, more: 0 });
    assert.deepEqual(x.get(id).items.map((i) => [i.a, i.status, i.note, i.since]), [['m1/2', 'active', 'ask', '2026-12-22T10:00:00Z'], ['m1/1', 'accepted', '', '2026-12-22T10:00:00Z']]);
  }
  run(c, id, []);
  assert.equal(run(c, id, [one, two]).back, 2);
  assert.deepEqual([of('m1/1').status, of('m1/2').status], ['new', 'new']);
});

test('saved and read back: the checks, each Element once, points to 0.1 mm; damaged data is left out', () => {
  const c = new Clashes(), { check } = c.add({ name: 'Pipes', a: { file: 'm1', link: '', categories: ['Walls'] }, b: { filter: { search: 'a', files: ['m2'] }, without: { keys: ['m1/9'], files: [] } }, kind: 'distance', limit: 0.05 });
  run(c, check.id, [{ ...hit('m1/1', 'm2/1', 0.0123456), at: [1.23456, 2, 3], from: [1, 2, 3], to: [4, 5, 6] }, hit('m1/1', 'm2/2', 0)]);
  c.set(check.id, [check.items[0]], { status: 'accepted', note: '<b>ok</b>' });
  const data = JSON.parse(JSON.stringify(c.save()));
  assert.equal(data.checks[0].elements.length, 3);
  const d = new Clashes(data), back = d.shown;
  assert.deepEqual([back.name, back.a, back.b, back.kind, back.limit], ['Pipes', check.a, check.b, 'distance', 0.05]);
  assert.deepEqual(back.items.map((x) => [x.a, x.b, x.value, x.status, x.note, x.at, x.from ?? null]),
    [['m1/1', 'm2/2', 0, 'accepted', '<b>ok</b>', [1, 2, 3], null], ['m1/1', 'm2/1', 0.01235, 'new', '', [1.2346, 2, 3], [1, 2, 3]]]);
  assert.deepEqual(back.items[0].names, names('Walls', 'Floors'));
  assert.equal(d.changed(back), false, 'its run is still what it asks');
  assert.equal(d.add({}).check.id, 'c2');
  assert.equal(new Clashes().save(), null);
  // right through something thin: kept, and no more written than there is
  run(c, check.id, [{ ...hit('m1/1', 'm2/1', 0.0071), through: true }, hit('m1/1', 'm2/2', 0)]);
  const thin = JSON.parse(JSON.stringify(c.save()));
  assert.deepEqual(thin.checks[0].clashes.map((x) => x.length), [7, 10]);
  assert.deepEqual(new Clashes(thin).shown.items.map((x) => [x.value, x.through ?? false, x.from ?? null]), [[0, false, null], [0.0071, true, null]]);
  assert.equal(new Clashes({ version: 99, checks: data.checks }).list.length, 0);
  const bad = new Clashes({ version: 1, checks: [null, { id: 'c7', clashes: [[0, 9, 1, [0, 0, 0]], [0, 1, 'x', [0, 0, 0]], [0, 1, 1, [0, 0]], 5], elements: [['m1/1', 'W', 'n'], ['m1/2', 'W', 'n']] }] });
  assert.deepEqual([bad.list.length, bad.list[0].items.length, bad.add({}).check.id], [1, 0, 'c8']);
});

test('groups: by categories either way round, types, Elements, level, status; the biggest first', () => {
  const items = [hit('m1/1', 'm1/2', 1), hit('m1/3', 'm1/4', 1, ['Floors', 'Walls']), hit('m1/1', 'm1/5', 1, ['Walls', 'Doors'])].map((x, i) => ({ ...x, status: i ? 'new' : 'resolved' }));
  const of = (k) => ({ 'm1/1': { d: { level: 'L2', type: 'W200' } }, 'm1/4': { d: { level: 'L1' } } })[k];
  assert.deepEqual(grouped(items, 'categories', of).map((g) => [g.label, g.items.length]), [['Walls × Floors', 2], ['Walls × Doors', 1]]);
  assert.deepEqual(grouped(items, 'a', of).map((g) => [g.key, g.items.length]), [['m1/1', 2], ['m1/3', 1]]);
  assert.deepEqual(grouped(items, 'level', of).map((g) => [g.label, g.items.length]), [['L2', 2], ['L1', 1]]);
  assert.deepEqual(grouped(items, 'status', of).map((g) => [g.label, g.items.length]), [['New', 2], ['Resolved', 1]]);
  assert.equal(grouped(items, 'types', of)[0].label, 'W200 × Floors name');
  // by Element: each with all of its Clashes, whichever side of them it is
  const wall = [hit('m1/1', 'm1/2', 1), hit('m1/3', 'm1/1', 1), hit('m1/1', 'm1/4', 1), hit('m1/3', 'm1/4', 1)];
  assert.deepEqual(grouped(wall, 'element', of).map((g) => [g.key, g.items.length]), [['m1/1', 3], ['m1/3', 2], ['m1/4', 2], ['m1/2', 1]]);
  const check = (a, b, list) => ({ a: newSide(a), b: newSide(b), items: list });
  assert.deepEqual([mixed(check({ file: 'm1' }, { file: 'm1' }, [])), mixed(check({ file: 'm1' }, { file: 'm2' }, [hit('m1/1', 'm2/1', 1)])), mixed(check({ file: 'm1' }, {}, wall))], [true, false, true]);
});

test('no more Clashes than a check keeps: the worst of them', () => {
  const c = new Clashes(), { check } = c.add({});
  const r = run(c, check.id, Array.from({ length: MOST + 5 }, (_, i) => hit(`m1/a${i}`, `m1/b${i}`, (i + 1) / 1000)));
  assert.deepEqual([r.more, check.items.length, check.items[0].value, check.items.at(-1).value], [5, MOST, (MOST + 5) / 1000, 0.006]);
});

const FACES = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
/** n x n columns, and as many slabs of 1 m that each stand 20 mm in one; for runCheck. */
function site(n) {
  const boxes = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) boxes.push([3 * i, 0, 3 * j, 3 * i + 0.3, 3, 3 * j + 0.3]);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) boxes.push([3 * i + 0.28, 1, 3 * j, 3 * i + 1.28, 1.2, 3 * j + 0.3]);
  let made = 0;
  const meshes = (k) => {
    made++;
    const [a, b, c, x, y, z] = boxes[k];
    return [{ positions: Float32Array.from([a, b, c, x, b, c, x, y, c, a, y, c, a, b, z, x, b, z, x, y, z, a, y, z]), index: Uint16Array.from(FACES), matrix: null }];
  };
  const half = n * n, no = Array.from({ length: 2 * half }, (_, k) => k);
  return { boxes, meshes, made: () => made, A: no.slice(0, half), B: no.slice(half), half, triangles: () => 12 };
}

test('a run: every pair once, an Element made ready once, progress, pairs left out, stopped', async () => {
  const s = site(24), ask = { boxes: s.boxes, sideA: s.A, sideB: s.B, kind: 'overlap', limit: 0.01, meshes: s.meshes, triangles: s.triangles };
  const told = [];
  const r = await runCheck({ ...ask, progress: (...x) => told.push(x) });
  assert.deepEqual([r.pairs, r.found.length], [s.half, s.half]);
  assert.ok(r.found.every(([a, b, m]) => b === a + s.half && Math.abs(m.value - 0.02) < 1e-5));
  assert.equal(s.made(), 2 * s.half);
  assert.deepEqual([told[0], told.at(-1), told.length > 2], [[0, s.half, 0], [s.half, s.half, s.half], true]);
  // one slab under all the columns: made ready once, not for each portion
  const big = site(24);
  big.boxes.push([-1, -0.2, -1, 80, 0.05, 80]);
  const under = await runCheck({ ...ask, boxes: big.boxes, sideA: big.A, sideB: [2 * big.half], meshes: big.meshes });
  assert.deepEqual([under.found.length, big.made()], [big.half, big.half + 1]);
  const half = await runCheck({ ...ask, skip: (a) => a % 2 === 0 });
  assert.equal(half.pairs, s.half / 2);
  const abort = new AbortController();
  assert.equal(await runCheck({ ...ask, signal: abort.signal, progress: (n) => { if (n) abort.abort(); } }), null);
  assert.deepEqual([workersFor(1), workersFor(4), workersFor(24), workersFor(24, true)], [1, 3, 12, 2]);
});

test('the files the checks name, there or not: a saved page gives a file added none of their entries', () => {
  const checks = new Clashes({ version: 1, current: 'c1', checks: [
    { id: 'c1', a: { file: 'm1' }, b: { file: 'm4', filter: { files: ['m5'] }, without: { keys: ['m6/x'], files: ['m7'] } }, kind: 'overlap', limit: 0.01, out: [{ key: 'm8/y' }],
      run: { at: '', files: { m1: '', m2: '' }, names: {}, asked: '' }, elements: [['m1/a', 'Walls', 'W'], ['m3/b', 'Pipes', 'P']], clashes: [[0, 1, 0.1, [0, 0, 0], 2, '']] },
    { id: 'c2', a: { keys: ['m9/z'] }, b: {}, kind: 'overlap', limit: 0.01 },
  ] });
  assert.deepEqual([...checks.files()].sort(), ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9']);
  assert.deepEqual([...new Clashes().files()], []);
});
