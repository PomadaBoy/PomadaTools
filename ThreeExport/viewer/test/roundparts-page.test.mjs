// Parts of round faces in the page (issues 83 and 84; in Node: roundparts.test.mjs): a click marks all of the side in the Zone, though the file draws it in halves with other
// points between them, with the right Perimeter; a window as high as the Zone in a newer version leaves one Area on both sides of it, with its kg.
//   node build.mjs && node --test test/roundparts-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';
import { MANY, N, halved, shell } from './round-sample.mjs';

const { up, down, boxes, open, save } = pages('roundparts');
before(up);
after(down);

const moved = (x, by) => ({ ...x.solid, positions: x.solid.positions.map((v, i) => v + [by, 0, by][i % 3]) });
/** The column, its middle at x 9, z 9, one half with a point at 1.5 m more on the line between them; the wall, with a window or not. */
const version = (file, window) => boxes('Parts', [{ id: 1, name: 'column', category: 'Structural Columns', solid: moved(halved([[0, 0.5, 4], [0, 0.5, 1.5, 4]]), 9), volume: null },
  { id: 2, name: 'curved', solid: shell([0, 0.5, 2.5, 3], (k, y) => !(window && k >= 10 && k < 13 && y > 0.5 && y < 2.5)).solid, volume: null }], { file });
const areas = (page) => page.evaluate(() => window.viewer.areas().map((a) => [Math.round(a.net * 100) / 100, a.own.Paint ? parseFloat(a.own.Paint) : null]).sort((a, b) => a[0] - b[0]));
const see = (s) => s.look([0, 0, 0], [9.5, 4, 9.5]);
/** A click on the column's side, or on the wall's outside at a strip, at a height. */
async function at(s, what, y, strip = 17) { await s.page.waitForTimeout(420); const t = what === 'column' ? Math.PI / 4 : ((strip + 0.5) * Math.PI) / 2 / MANY, r = what === 'column' ? 0.5 * Math.cos(Math.PI / N) : 5 * Math.cos(Math.PI / 4 / MANY), m = what === 'column' ? 9 : 0; await s.clickAt([m + r * Math.cos(t), y, m + r * Math.sin(t)]); }

test('a Zone from 1 to 2 m: the column\'s side there 3.14 m², 6.28 m round; the wall\'s 7.85, with a window 6.87 m² and its kg; Undo, saved and opened again', async () => {
  const s = await open([version('Parts', false)], { viewport: { width: 1500, height: 900 } }), { page } = s;
  await see(s);
  await s.heights(1, 2);
  await page.keyboard.press('Escape');
  await s.card('areas');
  if (await page.getAttribute('#a-mark', 'aria-pressed') !== 'true') await page.click('#a-mark');
  await at(s, 'column', 1.2); await at(s, 'wall', 1.5);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await at(s, 'column', 1.2);
  assert.match(await page.textContent('#panel table.key', { timeout: 5000 }), /Perimeter\s*6[.]279 m/);
  await at(s, 'wall', 1.5); await s.own('Paint', '25', { kind: 'number', unit: 'kg' });
  const was = [[3.14, null], [7.85, 25]], cut = [[3.14, null], [6.87, 25]];
  assert.deepEqual(await areas(page), was);
  await s.card('files');
  await Promise.all([page.waitForEvent('filechooser').then((c) => c.setFiles(version('Parts v2', true))), page.locator('#fl-list li').first().locator('[data-a="replace"]').click()]);
  await page.waitForFunction(() => /^Replaced/.test(document.querySelector('#fl-note').textContent));
  await s.settled();
  assert.deepEqual(await areas(page), cut);
  const again = await open(null, { url: await save(page, 'Parts saved.html') });
  assert.deepEqual(await areas(again.page), cut, 'opened again');
  await again.close();
  await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Control+z'); await s.settled();
  assert.deepEqual(await areas(page), was, 'Undo of Replace');
  await s.close();
});
