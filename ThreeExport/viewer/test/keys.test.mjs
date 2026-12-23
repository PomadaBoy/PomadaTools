// Unit tests for Element keys (src/keys.js): how saved views name elements.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elementKeys, fileOfKey, axisKeys } from '../src/keys.js';

const UID = '6a0e5c2b-1f3d-4b8e-9c7a-2d4e6f8a0b1c-0001a2b3';

test('a Revit element is named by its File and UniqueId; a linked one by its link instance too', () => {
  const keys = elementKeys('m1', [
    { id: 1, uniqueId: UID },
    { id: 1, uniqueId: UID, linkInstanceId: 500 },
    { id: 1, uniqueId: UID, linkInstanceId: 501 },
  ]);
  assert.deepEqual(keys, [`m1/${UID}`, `m1/L500/${UID}`, `m1/L501/${UID}`], 'the same link placed twice: two keys');
});

test('a link in a link: every instance on the way, so the same one in two placements of the outer link', () => {
  assert.deepEqual(elementKeys('m1', [
    { id: 1, uniqueId: UID, linkInstanceId: 500, linkPath: '900/500' },
    { id: 1, uniqueId: UID, linkInstanceId: 500, linkPath: '901/500' },
  ]), [`m1/L900/500/${UID}`, `m1/L901/500/${UID}`]);
  assert.equal(fileOfKey(`m1/L900/500/${UID}`), 'm1');
});

test('an IFC element is named by its GlobalId', () => {
  assert.deepEqual(elementKeys('m2', [{ id: 77, uniqueId: '2O2Fr$t4X7Zf8NOew3FLOH' }]), ['m2/2O2Fr$t4X7Zf8NOew3FLOH']);
});

test('no ID: the file\'s own number; an ID met again: #2, #3 in the File\'s order', () => {
  assert.deepEqual(elementKeys('m1', [
    { id: 42 }, { id: 43, uniqueId: '' }, { id: 44, uniqueId: null },
    { id: 1, uniqueId: 'A' }, { id: 2, uniqueId: 'A' }, { id: 3, uniqueId: 'B' }, { id: 4, uniqueId: 'A' },
  ]), ['m1/id:42', 'm1/id:43', 'm1/id:44', 'm1/A', 'm1/A#2', 'm1/B', 'm1/A#3']);
});

test('the same model in two Files gets different keys', () => {
  const data = [{ id: 1, uniqueId: UID }];
  assert.notEqual(elementKeys('m1', data)[0], elementKeys('m2', data)[0]);
});

test('a newer version keeps the keys of the elements still in it', () => {
  const old = elementKeys('m1', [{ id: 1, uniqueId: 'A' }, { id: 2, uniqueId: 'B' }, { id: 3, uniqueId: 'C' }]);
  const newer = elementKeys('m1', [{ id: 9, uniqueId: 'N' }, { id: 1, uniqueId: 'A' }, { id: 3, uniqueId: 'C' }]);
  assert.deepEqual(newer.filter((k) => old.includes(k)), ['m1/A', 'm1/C']);
});

test('fileOfKey gives the File entry', () => {
  assert.equal(fileOfKey(`m12/L500/${UID}`), 'm12');
  assert.equal(fileOfKey('m1/2O2Fr$t4X7Zf8NOew3FLOH#2'), 'm1');
  assert.equal(fileOfKey(3), null);
  assert.equal(fileOfKey('m1'), null);
  assert.equal(fileOfKey(null), null);
});

test('an alignment axis is named by its name, which a newer IFC keeps; the line number only when names repeat', () => {
  assert.deepEqual(axisKeys('m2', [{ id: 120, name: 'Road axis' }, { id: 300, name: 'Ramp' }]), ['m2:Road axis', 'm2:Ramp']);
  assert.deepEqual(axisKeys('m2', [{ id: 4500, name: 'Road axis' }]), ['m2:Road axis'], 'the same axis in a newer IFC');
  assert.deepEqual(axisKeys('m1', [{ id: 7, name: 'Axis' }, { id: 9, name: 'Axis' }, { name: 'Axis' }, {}]),
    ['m1:Axis#7', 'm1:Axis#9', 'm1:Axis#2', 'm1:Alignment']);
});
