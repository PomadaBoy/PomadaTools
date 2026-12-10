// Own parameters (ownparams.js): kinds, names, values by Element key, the rows the viewer
// reads, Undo, and Save file's block.
import test from 'node:test';
import assert from 'node:assert/strict';
import { OwnParams, parseValue, valueText, formatNumber } from '../src/ownparams.js';

const num = (unit = '') => ({ name: 'Pour', kind: 'number', unit });
const list = (...values) => ({ name: 'Status', kind: 'list', list: values });
const ok = (r) => { assert.equal(r.error, undefined, r.error); return r.value; };

test('values of each kind: typed or imported, read back, shown', () => {
  assert.equal(ok(parseValue({ kind: 'text' }, '  wall north  ')), 'wall north');
  assert.equal(ok(parseValue({ kind: 'text' }, '   ')), null, 'empty clears');

  const m3 = num('m³');
  assert.equal(ok(parseValue(m3, '12,5')), 12.5);
  assert.equal(ok(parseValue(m3, '12.5 m³')), 12.5, 'its own unit may be typed');
  assert.equal(ok(parseValue(m3, '1 234,5')), 1234.5);
  assert.equal(ok(parseValue(m3, '1.234,5')), 1234.5);
  assert.equal(ok(parseValue(m3, '1,234.5')), 1234.5);
  assert.equal(ok(parseValue(m3, '-3')), -3);
  assert.equal(ok(parseValue(m3, 7)), 7);
  for (const bad of ['1.2.3', 'abc', '12 kg', '5x']) assert.ok(parseValue(m3, bad).error, bad);
  assert.equal(valueText(m3, 12.5), '12.5 m³');
  assert.equal(valueText(num(), 0.1 + 0.2), '0.3');
  assert.equal(formatNumber(1e-7), '0.0000001');
  assert.equal(formatNumber(123456789.123), '123456789.1');

  const yn = { kind: 'yesno' };
  for (const y of ['yes', 'Yes', 'TRUE', '1', 'da', 'x', true]) assert.equal(ok(parseValue(yn, y)), true, String(y));
  for (const n of ['no', 'N', 'false', '0', 'ne', false]) assert.equal(ok(parseValue(yn, n)), false, String(n));
  assert.ok(parseValue(yn, 'maybe').error);
  assert.equal(valueText(yn, true), 'Yes');
  assert.equal(valueText(yn, false), 'No');

  const st = list('Poured', 'Checked');
  assert.equal(ok(parseValue(st, 'poured')), 'Poured', 'the list\'s own spelling');
  assert.deepEqual(parseValue(st, 'Rejected'), { error: '"Rejected" is not in the list', add: 'Rejected' });

  const day = { kind: 'date' };
  assert.equal(ok(parseValue(day, '2026-12-10')), '2026-12-10');
  assert.equal(ok(parseValue(day, '10.12.2026')), '2026-12-10');
  assert.equal(ok(parseValue(day, '1. 2. 2027.')), '2027-02-01');
  assert.equal(ok(parseValue(day, 46000)), '2025-12-09', 'a spreadsheet\'s day number');
  assert.equal(ok(parseValue(day, new Date(2026, 11, 10))), '2026-12-10');
  for (const bad of ['2026-02-30', '12/10/2026', '46000', 'soon']) assert.ok(parseValue(day, bad).error, bad);
});

test('names: unique without case, never one a file has; a name that is free is suggested', () => {
  const p = new OwnParams();
  const fileHas = new Set(['status', 'comments', 'status (own)']);
  const taken = (n) => fileHas.has(n.toLocaleLowerCase());
  assert.equal(p.define({ name: ' ', kind: 'text' }).error, 'Give it a name');
  assert.deepEqual(p.define({ name: 'Status', kind: 'list', list: [] }, taken),
    { error: 'A file has a parameter "Status" already', suggest: 'Status (own 2)' });
  assert.equal(p.define({ name: 'Comments', kind: 'text' }, taken).suggest, 'Comments (own)');
  assert.ok(p.define({ name: 'Pour', kind: 'number', unit: 'm³' }, taken).step);
  assert.equal(p.define({ name: 'POUR', kind: 'text' }, taken).error, 'There is an own parameter "Pour" already');
  assert.equal(p.define({ name: 'Odd', kind: 'colour' }).error, 'Choose a kind');
  assert.equal(p.def('pour').name, 'Pour');
  // a list keeps its values once each, in order
  p.define({ name: 'Crew', kind: 'list', list: ['A', ' B ', 'a', '', 'C'] });
  assert.deepEqual(p.def('Crew').list, ['A', 'B', 'C']);
  assert.deepEqual(p.defs.map((d) => d.name), ['Pour', 'Crew']);
});

test('values by Element key: each Element\'s row holds the texts Filter, Colour and Quantities read', () => {
  const p = new OwnParams();
  p.define({ name: 'Pour', kind: 'number', unit: 'm³' });
  p.define(list('Poured', 'Checked'));
  const row = p.row('m1/a');
  assert.equal(p.row('m1/a'), row, 'the same object for good');
  const step = p.set(['m1/a', 'm1/b', 'm1/a'], 'Pour', 12.5);
  assert.equal(step.text, 'Pour = 12.5 m³ on 2 elements');
  assert.deepEqual(row, { Pour: '12.5 m³' });
  assert.equal(p.get('m1/b', 'pour'), 12.5);
  assert.equal(p.set(['m1/a', 'm1/b'], 'Pour', 12.5), null, 'nothing changed: no step');
  assert.equal(p.count('Pour'), 2);
  // a value not in the list joins it
  const add = p.set(['m2/c'], 'Status', 'Rejected');
  assert.equal(add.added, 'Rejected');
  assert.deepEqual(p.def('Status').list, ['Poured', 'Checked', 'Rejected']);
  // clearing
  const clear = p.set(['m1/a'], 'Pour', null);
  assert.equal(clear.text, 'Cleared Pour on 1 element');
  assert.deepEqual(row, {});
  assert.equal(p.count(), 2, 'Elements with any value');
  assert.equal(p.count(null, ['m1/a', 'm2/c']), 1);
});

test('Undo takes back each change, newest first: values, a new one, unit and list, rename, delete', () => {
  const p = new OwnParams();
  const states = [p.save()];
  const steps = [];
  const did = (step) => { assert.ok(step); steps.push(step); states.push(JSON.parse(JSON.stringify(p.save()))); };
  did(p.define({ name: 'Pour', kind: 'number', unit: 'm³' }).step);
  did(p.define(list('Poured', 'Checked')).step);
  did(p.set(['k1', 'k2'], 'Pour', 3));
  did(p.set(['k2', 'k3'], 'Status', 'Checked'));
  did(p.set(['k1'], 'Status', 'Rejected'));
  const r1 = p.row('k1'), r2 = p.row('k2');
  assert.deepEqual(r1, { Pour: '3 m³', Status: 'Rejected' });
  // the unit: the texts follow
  did(p.update('Pour', { unit: 'm' }).step);
  assert.equal(r1.Pour, '3 m');
  // a list value taken out clears it where it was set
  const upd = p.update('Status', { list: ['Poured', 'Rejected'] });
  did(upd.step);
  assert.equal(upd.cleared, 2);
  assert.equal(r2.Status, undefined);
  assert.equal(r1.Status, 'Rejected');
  // rename keeps the values under the new name
  did(p.rename('Status', 'State').step);
  assert.deepEqual(r1, { Pour: '3 m', State: 'Rejected' });
  assert.equal(p.get('k1', 'State'), 'Rejected');
  // delete
  const del = p.remove('Pour').step;
  did(del);
  assert.equal(del.count, 2);
  assert.deepEqual(r1, { State: 'Rejected' });

  // back one step at a time: each lands where the step before it left things
  for (let i = steps.length - 1; i >= 0; i--) {
    p.undo(steps[i]);
    assert.deepEqual(p.save(), states[i], `after taking back step ${i + 1} (${steps[i].text})`);
  }
  assert.equal(p.save(), null);
  assert.deepEqual(r1, {});
  assert.deepEqual(r2, {});
});

test('Undo of a delete puts it back in its place with its values; undo of rename moves them back', () => {
  const p = new OwnParams();
  p.define({ name: 'A', kind: 'text' });
  p.define({ name: 'B', kind: 'yesno' });
  p.define({ name: 'C', kind: 'date' });
  p.set(['k'], 'B', true);
  const row = p.row('k');
  const del = p.remove('B').step;
  assert.deepEqual(row, {});
  assert.deepEqual(p.undo(del), ['B']);
  assert.deepEqual(p.defs.map((d) => d.name), ['A', 'B', 'C']);
  assert.deepEqual(row, { B: 'Yes' });
  const ren = p.rename('B', 'Done').step;
  assert.deepEqual(row, { Done: 'Yes' });
  assert.deepEqual(p.undo(ren), ['Done', 'B']);
  assert.deepEqual(row, { B: 'Yes' });
  assert.equal(p.rename('B', 'b').step.to, 'b', 'its own name in another case is allowed');
  const def = p.define({ name: 'D', kind: 'text' }).step;
  p.set(['k'], 'D', 'x');
  p.undo(def);
  assert.equal(p.def('D'), null);
  assert.equal(row.D, undefined, 'a new one taken back takes its values with it');
});

test('Save file: definitions and the values of the Elements in the scene; read back the same', () => {
  const p = new OwnParams();
  p.define({ name: 'Pour', kind: 'number', unit: 'm³' });
  p.define(list('Poured', 'Checked'));
  p.define({ name: 'Done', kind: 'yesno' });
  p.define({ name: 'On', kind: 'date' });
  p.define({ name: 'Note', kind: 'text' });
  p.set(['m1/a'], 'Pour', 4.25);
  p.set(['m1/a', 'm2/b'], 'Status', 'Poured');
  p.set(['m2/b'], 'Done', false);
  p.set(['m2/b'], 'On', '2026-12-10');
  p.set(['m1/gone'], 'Note', 'from an older version');
  const all = p.save();
  assert.deepEqual(all.defs[0], { name: 'Pour', kind: 'number', unit: 'm³' });
  assert.deepEqual(all.values['m2/b'], { Status: 'Poured', Done: false, On: '2026-12-10' });
  // only the Elements in the scene
  const present = new Set(['m1/a', 'm2/b']);
  const saved = JSON.parse(JSON.stringify(p.save(present)));
  assert.deepEqual(Object.keys(saved.values).sort(), ['m1/a', 'm2/b']);
  const back = new OwnParams(saved);
  assert.deepEqual(back.save(), saved);
  assert.deepEqual(back.row('m1/a'), { Pour: '4.25 m³', Status: 'Poured' });
  assert.deepEqual(back.row('m2/b'), { Status: 'Poured', Done: 'No', On: '2026-12-10' });
  assert.equal(new OwnParams().save(), null, 'nothing to save without own parameters');
});

test('a damaged or hand-edited block: what makes sense is kept, the rest left out', () => {
  const p = new OwnParams({
    version: 1,
    defs: [
      { name: 'Pour', kind: 'number', unit: 'm³' }, { name: 'pour', kind: 'text' }, { name: '', kind: 'text' },
      { name: 'Colour', kind: 'colour' }, null, { name: 'Status', kind: 'list', list: ['Poured'] },
    ],
    values: {
      'm1/a': { Pour: '7,5', Status: 'Checked', Nope: 1 },
      'm1/b': { Pour: 'lots' },
      'm1/c': null,
    },
  });
  assert.deepEqual(p.defs.map((d) => d.name), ['Pour', 'Status']);
  assert.deepEqual(p.row('m1/a'), { Pour: '7.5 m³', Status: 'Checked' });
  assert.deepEqual(p.def('Status').list, ['Poured', 'Checked'], 'a saved value missing from its list joins it');
  assert.deepEqual(p.row('m1/b'), {});
  assert.equal(new OwnParams('nonsense').save(), null);
});
