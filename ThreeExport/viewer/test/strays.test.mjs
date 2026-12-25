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

/** 400 boxes of 2 m on a site of 200 x 200 m, its middle at (0, 0), and what is round them or stands there. */
const site = (...more) => [...Array.from({ length: 400 }, (_, i) => box((i % 20) * 10 - 99, Math.floor(i / 20) * 10 - 99, 2)), ...more];
/** From (x0, z0) to (x1, z1) in plan, from a to b in height. */
const block = (x0, z0, x1, z1, a, b) => ({ min: { x: x0, y: a, z: z0 }, max: { x: x1, y: b, z: z1 } });

test('a block round the middle that reaches far down or up is a stray, as one beside it; the file it came in opens on the others', () => {
  for (const [a, b] of [[-1_000_000, 10], [0, 1_000_000], [-9999, 4], [-9999, -9999]]) {
    assert.deepEqual(found(site(block(-90, -90, 90, 90, a, b))), [400], `round it, from ${a} to ${b}`);
    assert.deepEqual(found(site(block(60, 60, 90, 90, a, b))), [400], `beside it, from ${a} to ${b}`);
  }
  // beside it also one that reaches less far, as before: 900 m under a site of 200 m, 300 m under one of 20
  assert.deepEqual(found(site(block(60, 60, 90, 90, -900, 10))), [400]);
  const small = Array.from({ length: 100 }, (_, i) => box((i % 10) * 2, Math.floor(i / 10) * 2));
  assert.deepEqual(found([...small, block(14, 14, 18, 18, -300, 1)]), [100]);
  // with others far away already, and three of it; many of them are a part of the drawing
  assert.deepEqual(found(site(block(-90, -90, 90, 90, -1_000_000, 10), box(3000, 0))), [400, 401]);
  assert.deepEqual(found(site(...Array.from({ length: 3 }, () => block(-90, -90, 90, 90, -1_000_000, 10)))), [400, 401, 402]);
  assert.deepEqual(found(site(...Array.from({ length: 80 }, () => block(-90, -90, 90, 90, -1_000_000, 10)))), []);
  // a sheet drawn a thousand kilometres down
  assert.deepEqual(found(site(block(-90, -90, 90, 90, -1_000_000, -1_000_000))), [400]);
});

test('large in plan is no stray round the middle, at another height or over mountains too; nor is what is only tall, a mast or a shaft', () => {
  assert.deepEqual(found(site(block(-5000, -5000, 5000, 5000, 0, 0))), [], 'a border');
  assert.deepEqual(found(site(block(-400, -400, 400, 400, -1500, -1500))), [], 'a border at 0, the site 1500 m up');
  assert.deepEqual(found(site(block(-5000, -5000, 5000, 5000, -300, 1300))), [], 'the ground all round');
  assert.deepEqual(found(site(block(-100_000, 0, 100_000, 0, 0, 0))), [], 'an axis');
  assert.deepEqual(found(site(block(0, 0, 3, 3, 0, 600))), [], 'a mast in the middle');
  // small drawings: 10 m, what is tall in the middle or beside it
  const few = Array.from({ length: 9 }, (_, i) => box((i % 3) * 4, Math.floor(i / 3) * 4));
  for (const x of [4, 9]) for (const [a, b, what] of [[0, 120, 'a mast'], [-80, 0, 'a shaft']]) assert.deepEqual(found([...few, block(x, x, x + 1, x + 1, a, b)]), [], `${what} at ${x}`);
});

test('one block that holds nearly everything and reaches far down: the few others are what the view goes by', () => {
  const most = block(-500, -500, 500, 500, -1_000_000, 10), up = block(-500, -500, 500, 500, 0, 1_000_000);
  for (const b of [most, up]) {
    assert.deepEqual(found([b, box(20, 30)]), [0]);
    assert.deepEqual(found([box(20, 30), b, box(-100, 5)]), [1]);
    assert.deepEqual(found([b, ...row(6)]), [0]);
    assert.deepEqual(found([b, ...Array.from({ length: 5 }, () => box(7, 7, 0, -0.5))]), [0], 'the others at one point');
    assert.deepEqual(found([b, block(-600, -600, 600, 600, 0, 0), block(-900, 0, 900, 0, 0, 0)]), [0], 'the others round the middle too');
    assert.deepEqual(found([b]), [], 'there is nothing else');
  }
  assert.deepEqual(found([box(0, 0, 0, 0), block(0, 0, 0, 0, 0, 1500)]), [], 'a point, and a line of 1500 m');
});

test('all in one place: none', () => {
  assert.deepEqual(found(Array.from({ length: 20 }, () => box(0, 0))), []);
  assert.deepEqual(found([]), []);
});
