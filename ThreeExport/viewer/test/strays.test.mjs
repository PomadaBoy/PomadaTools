// Which Elements of a Drawing lie far away from all the others (src/strays.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strays } from '../src/strays.js';

/** A box of 1 m (or size) at (x, z), Y up. */
const box = (x, z, size = 1, y = 0) => ({ min: { x, y, z }, max: { x: x + size, y: y + 1, z: z + size } });
const row = (n) => Array.from({ length: n }, (_, i) => box(i * 10, (i % 3) * 10));
const found = (boxes) => [...strays(boxes)].sort((a, b) => a - b);

test('a few far away from all the others are strays; without any, none', () => {
  assert.deepEqual(found(row(30)), []);
  assert.deepEqual(found([box(3000, 0), ...row(30)]), [0]);
  assert.deepEqual(found([...row(30), box(3000, 0), box(-3_780_000, 1_145_000)]), [30, 31]);
  assert.deepEqual(found([...row(30), box(0, 0, 1, 40_000)]), [30], 'or far up');
});

test('the last one of a small drawing too; of three, or a tenth or more far away, none', () => {
  assert.deepEqual(found([...row(5), box(9000, 0)]), [5]);
  assert.deepEqual(found([box(0, 0), box(1, 0), box(9000, 0)]), []);
  assert.deepEqual(found([...row(30), ...row(8).map((b) => box(b.min.x + 9000, 0))]), [], 'a second part of the drawing');
});

test('a border round the rest, or an axis through its middle, is no stray, however large', () => {
  assert.deepEqual(found([...row(30), box(-2000, -2000, 4000)]), []);
  assert.deepEqual(found([...row(30), { min: { x: -5000, y: 0, z: -5000 }, max: { x: 5000, y: 0, z: 5000 } }]), []);
});

test('all in one place: none', () => {
  assert.deepEqual(found(Array.from({ length: 20 }, () => box(0, 0))), []);
  assert.deepEqual(found([]), []);
});
