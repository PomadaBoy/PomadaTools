// Click modes (clickmode.js): one at a time, starting one ends the other, the pointer and
// Escape go to the one that is on, and Select comes back when a mode ends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ClickModes } from '../src/clickmode.js';

/** A mode that writes what happens to it in `log`. */
const mode = (name, log, extra = {}) => ({
  name,
  start: (...args) => log.push(`${name} start ${args.join(' ')}`.trim()),
  end: () => log.push(`${name} end`),
  click: (ev) => log.push(`${name} click ${ev}`),
  hover: (ev, onHandle) => log.push(`${name} hover ${ev} ${onHandle}`),
  escape: () => log.push(`${name} escape`),
  ...extra,
});

test('Select is on at first; the pointer and Escape go to it', () => {
  const log = [];
  const select = mode('select', log);
  const modes = new ClickModes(select);
  assert.equal(modes.on, select);
  modes.click('a');
  modes.hover('b', false);
  modes.leave();   // Select has no leave: nothing
  modes.escape();
  assert.deepEqual(log, ['select click a', 'select hover b false', 'select escape']);
  assert.equal(modes.end(select), false, 'Select never ends');
  assert.equal(modes.on, select);
});

test('one at a time: starting a mode ends the one that was on; ending it brings Select back', () => {
  const log = [];
  const select = mode('select', log), measure = mode('measure', log), pick = mode('pick', log);
  const modes = new ClickModes(select);
  modes.start(measure);
  modes.click(1);
  modes.start(pick, 'm2', 2);
  modes.click(2);
  assert.ok(modes.is(pick) && !modes.is(measure));
  assert.equal(modes.end(pick), true);
  modes.click(3);
  assert.equal(modes.on, select);
  assert.deepEqual(log, ['measure start', 'measure click 1', 'measure end', 'pick start m2 2', 'pick click 2', 'pick end', 'select click 3']);
});

test('starting the mode that is on does nothing; ending one that is off does nothing', () => {
  const log = [];
  const select = mode('select', log), measure = mode('measure', log), pick = mode('pick', log);
  const modes = new ClickModes(select);
  modes.start(measure);
  modes.start(measure);
  assert.equal(modes.end(pick), false);
  assert.deepEqual(log, ['measure start']);
  assert.ok(modes.is(measure));
});

test('a mode that ends itself from its own end (closing its card) is off already: no second end', () => {
  const log = [];
  const select = mode('select', log);
  let modes;
  // Measure's end closes the Measure card, whose hook ends Measure again
  const measure = mode('measure', log, { end: () => { log.push('measure end'); log.push(`again ${modes.end(measure)}`); } });
  const pick = mode('pick', log);
  modes = new ClickModes(select);
  modes.start(measure);
  modes.start(pick);
  assert.deepEqual(log, ['measure start', 'measure end', 'again false', 'pick start']);
  assert.ok(modes.is(pick));
});

test('Escape goes to the mode that is on, which may end itself', () => {
  const log = [];
  const select = mode('select', log);
  let modes;
  const pick = mode('pick', log, { escape: () => { log.push('pick escape'); modes.end(pick); } });
  modes = new ClickModes(select);
  modes.start(pick);
  modes.escape();
  modes.escape();
  assert.deepEqual(log, ['pick start', 'pick escape', 'pick end', 'select escape']);
});

test('a double click and keys go to the mode that is on when it takes them; otherwise the viewer does its own', () => {
  const log = [];
  const select = mode('select', log);
  const sketch = mode('sketch', log, {
    dblclick: (ev) => log.push(`sketch dblclick ${ev}`),
    key: (ev) => ev === 'Enter',
  });
  const modes = new ClickModes(select);
  assert.equal(modes.dblclick('d'), false, 'Select leaves a double click to the view');
  assert.equal(modes.key('Enter'), false);
  modes.start(sketch);
  assert.equal(modes.dblclick('d'), true);
  assert.equal(modes.key('Enter'), true);
  assert.equal(modes.key('x'), false);
  assert.deepEqual(log, ['sketch start', 'sketch dblclick d']);
});

test('a mode that may not end keeps another from starting; ended by hand it ends all the same', () => {
  const said = [], select = { name: 'select' };
  let may = false;
  const draw = { name: 'draw', start: () => said.push('draw'), end: () => said.push('draw ends'), mayEnd: () => { said.push('asked'); return may; } }, measure = { name: 'measure', start: () => said.push('measure') };
  const modes = new ClickModes(select);
  assert.equal(modes.start(draw), true);
  assert.deepEqual([modes.start(measure), modes.makeRoom(), modes.is(draw)], [false, false, true]);
  assert.equal(modes.start(draw), true, 'on already');
  may = true;
  assert.deepEqual([modes.start(measure), modes.is(measure)], [true, true]);
  assert.deepEqual(said, ['draw', 'asked', 'asked', 'asked', 'draw ends', 'measure']);
  modes.start(draw);
  may = false;
  assert.deepEqual([modes.end(draw), modes.is(select)], [true, true]);
});
