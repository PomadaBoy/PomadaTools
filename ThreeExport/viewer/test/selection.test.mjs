// The Selection (selection.js): a click selects one, Ctrl+click adds or takes out, Shift+click
// takes out; the one picked last is the current one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Selection, clickHow } from '../src/selection.js';

const [a, b, c] = [{ n: 'a' }, { n: 'b' }, { n: 'c' }];
const names = (s) => s.all.map((e) => e.n).join('');

test('the modifier keys: none selects one, Ctrl or Cmd adds or takes out, Shift takes out (also with Ctrl)', () => {
  assert.equal(clickHow({}), 'only');
  assert.equal(clickHow({ ctrlKey: true }), 'toggle');
  assert.equal(clickHow({ metaKey: true }), 'toggle');
  assert.equal(clickHow({ shiftKey: true }), 'remove');
  assert.equal(clickHow({ shiftKey: true, ctrlKey: true }), 'remove');
  assert.equal(clickHow(null), 'only');
});

test('a click selects one Element; a click on nothing clears; Ctrl+click adds, again takes out', () => {
  const s = new Selection();
  assert.deepEqual([s.size, s.current], [0, null]);
  assert.equal(s.click(a), true);
  assert.equal(s.click(b, 'toggle'), true);
  assert.equal(s.click(c, 'toggle'), true);
  assert.deepEqual([names(s), s.current], ['abc', c]);
  assert.equal(s.click(b, 'toggle'), true, 'Ctrl+click on a selected one takes it out');
  assert.deepEqual([names(s), s.current], ['ac', c]);
  assert.equal(s.click(c, 'toggle'), true, 'taking out the current one');
  assert.deepEqual([names(s), s.current], ['a', a], 'the one picked before it is current');
  assert.equal(s.click(b), true, 'a plain click selects only that one');
  assert.deepEqual([names(s), s.current], ['b', b]);
  assert.equal(s.click(null), true);
  assert.deepEqual([s.size, s.current], [0, null]);
  assert.equal(s.click(null), false, 'nothing to clear');
});

test('Ctrl+click or Shift+click on nothing keeps the Selection; Shift+click only takes out', () => {
  const s = new Selection();
  s.click(a); s.click(b, 'toggle');
  assert.equal(s.click(null, 'toggle'), false);
  assert.equal(s.click(null, 'remove'), false);
  assert.equal(names(s), 'ab');
  assert.equal(s.click(c, 'remove'), false, 'Shift+click on one not selected does nothing');
  assert.equal(names(s), 'ab');
  assert.equal(s.click(a, 'remove'), true);
  assert.deepEqual([names(s), s.current], ['b', b]);
  assert.equal(s.click(b, 'remove'), true);
  assert.deepEqual([s.size, s.current], [0, null]);
});

test('where each was clicked is kept; clicking the one selected Element again moves it and changes nothing else', () => {
  const s = new Selection();
  s.click(a, 'only', 'a1');
  assert.equal(s.click(a, 'only', 'a2'), false);
  assert.equal(s.at(a), 'a2');
  assert.equal(s.click(a, 'only'), false, 'from a list: where it was clicked stays');
  assert.equal(s.at(a), 'a2');
  s.click(b, 'toggle', 'b1');
  assert.deepEqual([s.at(a), s.at(b), s.at(c)], ['a2', 'b1', null]);
  assert.equal(s.click(a, 'only', 'a3'), true, 'a plain click on one of several selects only it');
  assert.deepEqual([names(s), s.at(a), s.at(b)], ['a', 'a3', null]);
});

test('focus makes a selected one current, the order and where it was clicked stay; drop takes one out', () => {
  const s = new Selection();
  s.click(a, 'only', 'a1'); s.click(b, 'toggle', 'b1'); s.click(c, 'toggle');
  assert.equal(s.focus(a), true);
  assert.deepEqual([names(s), s.current, s.at(a)], ['abc', a, 'a1']);
  assert.equal(s.focus(a), false, 'already current');
  assert.equal(s.focus({}), false, 'not selected');
  assert.equal(s.drop(b), true);
  assert.deepEqual([names(s), s.current], ['ac', a], 'not the current one: the current one stays');
  assert.equal(s.drop(b), false);
  assert.equal(s.drop(a), true);
  assert.deepEqual([names(s), s.current], ['c', c], 'the current one: the one picked last of the rest');
  s.click(b, 'toggle');
  s.focus(c);
  assert.equal(s.keep((e) => e !== c), true);
  assert.deepEqual([names(s), s.current], ['b', b]);
});

test('set takes a View\'s list (the last current, no repeats); keep drops what fails the test', () => {
  const s = new Selection();
  assert.equal(s.set([a, b, null, a, c]), true);
  assert.deepEqual([names(s), s.current, s.at(a)], ['abc', c, null]);
  assert.equal(s.set([a, b, c]), false, 'the same list in the same order');
  assert.equal(s.set([c, b, a]), true, 'another order: another current one');
  assert.equal(s.current, a);
  assert.equal(s.keep((e) => e !== a), true);
  assert.deepEqual([names(s), s.current], ['cb', b]);
  assert.equal(s.keep(() => true), false);
  assert.equal(s.keep((e) => e === c), true);
  assert.deepEqual([names(s), s.current], ['c', c]);
  assert.equal(s.set([]), true);
  assert.deepEqual([s.size, s.current], [0, null]);
  assert.equal(s.clear(), false);
});
