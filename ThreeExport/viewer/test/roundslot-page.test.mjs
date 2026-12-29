// A slot in a newer version right through a round column and a curved wall, in the page (issue 78; in Node: roundslot.test.mjs): the side of each stays one Area
// with both halves and its kg; a click on the other half is a click on it; Undo of Replace, saved and opened again, Quantities.
//   node build.mjs && node --test test/roundslot-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';
import { MANY, N, column, curvedWall } from './round-sample.mjs';

const { up, down, boxes, open, save } = pages('roundslot');
before(up);
after(down);

const areas = (page) => page.evaluate(() => Object.fromEntries(window.viewer.areas().map((a) => [a.id, [Math.round(a.net * 100) / 100, a.own.Paint ? parseFloat(a.own.Paint) : null]])));
/** A version of the file: the column (its middle at x 9, z 9) and the wall with these bodies. */
const version = (file, heights, pieces) => boxes('Round', [{ id: 1, name: 'column', category: 'Structural Columns', solid: column(heights, { x: 9, z: 9 }).solid, volume: null }, { id: 2, name: 'curved', solid: curvedWall(pieces).solid, volume: null }], { file });
const see = (s) => s.look([0, 0, 0], [9.5, 4, 9.5]);
/** A click on the column's side, or on the wall's outside, at a height, where they look to x and z alike. */
async function at(s, what, y) { await s.page.waitForTimeout(420); const r = (what === 'column' ? 0.5 * Math.cos(Math.PI / N) : 5 * Math.cos(Math.PI / 4 / MANY)) * Math.SQRT1_2, m = what === 'column' ? 9 : 0; await s.clickAt([m + r, y, m + r]); }
async function replace(s, file) {
  await s.card('files');
  await Promise.all([s.page.waitForEvent('filechooser').then((c) => c.setFiles(file)), s.page.locator('#fl-list li').first().locator('[data-a="replace"]').click()]);
  await s.page.waitForFunction(() => /^Replaced/.test(document.querySelector('#fl-note').textContent));
  await s.settled();
  await see(s);
}
async function undo(s) { await s.page.evaluate(() => document.activeElement?.blur()); await s.page.keyboard.press('Control+z'); await s.settled(); }

test('a round column and a curved wall slotted in a newer version: 12.56 to 11.93 m² and 23.56 to 21.99 m², the kg as before; the other half, Undo, saved and opened again', async () => {
  const s = await open([version('Round', [[0, 4]])], { viewport: { width: 1500, height: 900 } }), { page } = s;
  await see(s);
  await at(s, 'column', 1);
  await page.keyboard.press('Escape');
  await s.card('areas');
  if (await page.getAttribute('#a-mark', 'aria-pressed') !== 'true') await page.click('#a-mark');
  await at(s, 'column', 1); await at(s, 'wall', 1);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await at(s, 'column', 1); await s.own('Paint', '25', { kind: 'number', unit: 'kg' });
  const was = { A1: [12.56, 25], A2: [23.56, null] }, slotted = { A1: [11.93, 25], A2: [21.99, null] };   // 4 and 3.8 m of a round of 3.14 m; 3 and 2.8 m of a quarter of 7.85 m
  assert.deepEqual(await areas(page), was);
  await replace(s, version('Round v2', [[0, 1.9], [2.1, 4]], [[0, MANY, 0, 1.4], [0, MANY, 1.6, 3]]));
  assert.deepEqual(await areas(page), slotted);
  const row = (await s.table(['Category'], ['Net area', 'Paint'], 'all')).at(-1).slice(1).map((x) => Math.round(100 * x) / 100);
  await page.click('#q-close');
  assert.deepEqual(row, [33.92, 25]);
  const again = await open(null, { url: await save(page, 'Round saved.html') });
  assert.deepEqual(await areas(again.page), slotted, 'opened again');
  await again.close();
  // the upper half is the same Area: a click takes it off
  await s.card('areas');
  if (await page.getAttribute('#a-mark', 'aria-pressed') !== 'true') await page.click('#a-mark');
  await at(s, 'column', 3);
  assert.deepEqual(await areas(page), { A2: slotted.A2 });
  await undo(s);
  assert.deepEqual(await areas(page), slotted);
  await undo(s);
  assert.deepEqual(await areas(page), was, 'Undo of Replace');
  await s.close();
});
