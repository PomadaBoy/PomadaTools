// More elements than a function takes as its arguments, in the page (the tables themselves: qto.test.mjs, with 130,000 and
// 300,000). The browser takes about 124,000 at once; here Math.min, Math.max and push refuse more than 1,000, so 1,500 boxes
// are enough: Quantities with Max, Min and Every element, the CSV and the Excel file, and a Zone drawn over all of them.
//   node build.mjs && node --test test/manyelements-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open, dir } = pages('manyelements');
before(up);
after(down);

const N = 1500, SIDE = 39, L = 2 * SIDE;   // boxes, in a row, and how long that is (m)

test('Max, Min and Every element of 1,500 where a function takes 1,000 values at once: right in the table, the CSV and Excel; a zone drawn over all has its label', async () => {
  const s = await open([boxes('Many', Array.from({ length: N }, (_, i) => ({ id: i + 1, name: 'Box', at: [(i % SIDE) * 2, 0, Math.floor(i / SIDE) * 2], size: [1, 1 + (i % 5), 1] })))]), { page } = s;
  await page.evaluate(() => {
    for (const [of, name] of [[Math, 'min'], [Math, 'max'], [Array.prototype, 'push']]) {
      const does = of[name];
      of[name] = function (...list) { if (list.length > 1000) throw new RangeError(`${name} of ${list.length} at once`); return does.apply(this, list); };
    }
  });
  const file = async (button, name) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(button)]); const p = path.join(dir, name); await d.saveAs(p); return fs.readFileSync(p, 'utf8').trim(); };
  const total = async () => (await s.rows()).at(-1), agg = async (how) => { await page.selectOption('#q-cols select', how); return total(); };
  assert.deepEqual((await s.table(['Type'], ['Volume (m³)'])).at(-1), ['Total', 3 * N]);
  assert.deepEqual(await agg('max'), ['Total', 5]);
  assert.match(await file('#q-csv', 'max.csv'), /\r\nTotal[,;]5$/);
  assert.match(await file('#q-xlsx', 'max.xlsx'), /Total<\/t><\/is><\/c><c r="B\d+" s="\d+"><v>5<\/v>/);
  assert.deepEqual(await agg('min'), ['Total', 1]);
  await agg('sum');
  await page.click('#q-itemize');
  assert.equal((await s.rows()).length, N + 2, 'a row each, the one group\'s subtotal and the total');
  await page.click('#q-groups [data-g]');
  assert.equal((await s.rows()).length, N + 1);
  assert.deepEqual(await total(), ['Total', 3 * N]);
  assert.equal((await file('#q-csv', 'each.csv')).split('\r\n').length, N + 2);
  await page.click('#q-close');
  // a rectangle over all of them, drawn in the open
  await s.look([-0.3 * L, 0, -0.3 * L], [1.3 * L, 6, 1.3 * L]);
  await s.card('zones');
  await page.click('#z-sketch');
  await s.clickAt([1.12 * L, 0, 1.12 * L]);
  await page.click('#z-form [data-tool="rect"]');
  await page.waitForTimeout(420);
  await s.clickAt([1.1 * L, 0, 1.1 * L]);
  await page.mouse.move(...await page.evaluate((q) => window.viewer.project(q), [0.8 * L, 0, 0.8 * L]));
  await page.keyboard.type('100x100');
  await page.keyboard.press('Enter');
  await page.click('#z-form [data-za="finish"]');
  await s.settled();
  assert.match(await page.textContent('#z-note'), /^Added Zone 1 from Sketch 1\./);
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.zlabel')].map((x) => x.textContent.split('\n')[0])), ['Zone 1']);
  assert.match(await page.textContent('#z-list'), /1500 whole elements/);
  await s.close();
});
