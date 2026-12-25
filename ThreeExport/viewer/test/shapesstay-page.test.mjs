// Shapes drawn on a face whose rest was clicked, in the page (in Node: shapesstay.test.mjs): one more shape, and Edit the
// shape on either Area, leave every Area not changed as it is; the text before Finish and the note say what changes; the
// totals in Quantities stay, in m² and kg; Undo; what was taken off stays off; Save file. A slab's top, 10 x 10 m.
//   node build.mjs && node --test test/shapesstay-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open, save } = pages('shapesstay');
before(up);
after(down);

const TOP = 2;   // m
const free = (page) => page.evaluate(() => document.activeElement?.blur());
const note = (page) => page.textContent('#a-note'), says = (page) => page.textContent('#z-sketch-n');
/** The Areas, name -> [m², kg of Paint]. */
const areas = (page) => page.evaluate(() => Object.fromEntries(window.viewer.areas().map((a) => [a.id, [Math.round(a.net * 100) / 100, a.own.Paint ? parseFloat(a.own.Paint) : null]])));
/** A click on the slab's top at [x, z]. */
async function at(s, x, z) { await s.page.waitForTimeout(420); await s.clickAt([x, TOP, z]); }
/** The Area there selected. */
async function pick(s, x, z) { await free(s.page); await s.page.keyboard.press('Escape'); await s.page.keyboard.press('Escape'); await at(s, x, z); }
/** The totals in Quantities: [m², kg]. */
async function total(s) {
  const row = (await s.table(['Category'], ['Net area', 'Paint'], 'all')).at(-1).slice(1).map((x) => (typeof x === 'number' ? Math.round(100 * x) / 100 : x));
  await s.page.click('#q-close');
  return row;
}
/** A rectangle from a corner, its size typed, the way to a point. */
async function rect(s, from, size, way) {
  await s.page.click('#z-form [data-tool="rect"]');
  await at(s, ...from);
  await s.page.mouse.move(...await s.page.evaluate((q) => window.viewer.project(q), [way[0], TOP, way[1]]));
  await s.page.keyboard.type(size);
  await s.page.keyboard.press('Enter');
}
async function finish(s) { await s.page.click('#z-form [data-za="finish"]'); await s.settled(); }
/** Draw a shape, on the face at a point: a rectangle. */
async function draw(s, x, z, ...shape) { await s.card('areas'); await s.page.click('#a-draw'); await at(s, x, z); await rect(s, ...shape); }
/** A shape of 4 m², A1, with 25 kg, and the rest of the face clicked, A2, 96 m² with as many. */
async function begun(name) {
  const s = await open([boxes(name, [{ id: 1, name: 'slab', category: 'Floors', at: [0, 0, 0], size: [10, TOP, 10] }])], { viewport: { width: 1500, height: 900 } }), { page } = s;
  await s.look([0, 0, 0], [10, TOP, 10]);
  await draw(s, 2, 2, [1, 1], '2x2', [3, 3]);
  assert.equal(await says(page), '1 shape: 4.00 m². It becomes an area.');
  await finish(s);
  assert.equal(await note(page), 'Drew A1, Formwork: 4.00 m². Undo');
  await pick(s, 2, 2);
  await s.own('Paint', '25', { kind: 'number', unit: 'kg' });
  await free(page);
  await s.card('areas');
  if (await page.getAttribute('#a-mark', 'aria-pressed') !== 'true') await page.click('#a-mark');
  await at(s, 6, 6);
  assert.match(await note(page), /^Marked A2, Formwork: 96\.00 m²/);
  await pick(s, 6, 6);
  await s.type('Paint', '96');
  await free(page);
  return s;
}
const WAS = { A1: [4, 25], A2: [96, 96] };

test('one more shape after the rest was clicked: A1 stays, A2 has the rest, the totals in Quantities are the same; Undo; Save file opened again', async () => {
  const s = await begun('More'), { page } = s;
  assert.deepEqual([await areas(page), await total(s)], [WAS, [100, 121]]);
  await draw(s, 6, 6, [6, 6], '1x1', [7, 7]);
  assert.equal(await says(page), '1 shape: 1.00 m². It becomes an area. A2 keeps 95.00 m².');
  await finish(s);
  assert.equal(await note(page), 'Drew A3, Formwork: 1.00 m²; A2 keeps 95.00 m². Undo');
  const now = { A1: [4, 25], A2: [95, 95], A3: [1, 1] };
  assert.deepEqual([await areas(page), await total(s)], [now, [100, 121]]);
  assert.match(await page.textContent('#a-types li[data-id="t1"] .a-sum'), /^3 · 100\.00 m²$/);
  await free(page);
  await page.keyboard.press('Control+z');
  assert.deepEqual([await areas(page), await total(s)], [WAS, [100, 121]]);
  // again, saved, and one more in the copy
  await draw(s, 6, 6, [6, 6], '1x1', [7, 7]);
  await finish(s);
  const copy = await open(null, { url: await save(page, 'more.html'), viewport: { width: 1500, height: 900 } });
  await copy.look([0, 0, 0], [10, TOP, 10]);
  const kept = await areas(copy.page);
  assert.deepEqual(Object.values(kept), Object.values(now));
  await draw(copy, 5, 5, [8, 1], '1x2', [9, 3]);
  await finish(copy);
  assert.deepEqual(Object.values(await areas(copy.page)).map((x) => x[0]).sort((a, b) => a - b), [1, 2, 4, 93]);
  assert.deepEqual(await total(copy), [100, 121]);
  await copy.close();
  await s.close();
});

test('Edit the shape on A1 and on A2: a shape more; one made bigger; the shape taken off stays off', async () => {
  const s = await begun('Edit'), { page } = s;
  for (const [x, z] of [[2, 2], [5, 5]]) {
    await pick(s, x, z);
    assert.equal(await page.textContent('#panel [data-area-act="cut"]'), 'Edit the shape');
    await page.click('#panel [data-area-act="cut"]');
    assert.equal(await says(page), 'No area changes.');
    await rect(s, [6, 6], '1x1', [7, 7]);
    await finish(s);
    assert.match(await note(page), /^Drew A\d, Formwork: 1\.00 m²; A2 keeps 95\.00 m²\. Undo$/);
    assert.deepEqual(Object.entries(await areas(page)).map(([id, x]) => (id === 'A1' || id === 'A2' ? [id, ...x] : x)).sort(), [['A1', 4, 25], ['A2', 95, 95], [1, 1]].sort());
    await free(page);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await areas(page), WAS);
  }
  // A1 made bigger over A2: a shape round it in place of the first (its lines deleted)
  await pick(s, 2, 2);
  await page.click('#panel [data-area-act="cut"]');
  await page.click('#z-form [data-tool="modify"]');
  for (const side of [[1, 2.4], [2.4, 1], [3, 2.4], [2.4, 3]]) { await at(s, ...side); await page.keyboard.press('Delete'); }
  assert.equal(await says(page), 'A1 is removed. A2 has 100.00 m².');
  await rect(s, [1, 1], '3x3', [4, 4]);
  assert.equal(await says(page), 'A1 again: 9.00 m². A2 keeps 91.00 m².');
  await finish(s);
  assert.equal(await note(page), 'Drew A1 again: 9.00 m²; A2 keeps 91.00 m². Undo');
  assert.deepEqual([await areas(page), await total(s)], [{ A1: [9, 30], A2: [91, 91] }, [100, 121]]);
  await free(page);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await areas(page), WAS);
  // taken off: grey, and it stays so
  await pick(s, 2, 2);
  await page.keyboard.press('Delete');
  await draw(s, 6, 6, [6, 6], '1x1', [7, 7]);
  assert.equal(await says(page), '1 shape: 1.00 m². It becomes an area. A2 keeps 95.00 m². Grey: not marked, it stays so.');
  await finish(s);
  assert.deepEqual(Object.values(await areas(page)).sort((a, b) => a[0] - b[0]), [[1, 1], [95, 95]]);
  assert.deepEqual(await total(s), [96, 96]);
  await s.close();
});
