// Zones along an axis over a lofted slab, cut 20 mm from one of its cross-sections (issue 101), in the page (in Node:
// crosssections.test.mjs): the m³ of each; Save file opened again; Replace with a newer version; Ctrl+Z.
//   node build.mjs && npm test -- test/crosssections-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open, save } = pages('crosssections');
before(up);
after(down);

/** A slab 4 m wide and 0.5 m thick with corners at these places along x: nothing joins them, as in a glb. */
function lofted(xs) {
  const positions = [], normals = [], indices = [];
  const quad = (n, ...q) => { const k = positions.length / 3; for (const p of q) { positions.push(...p); normals.push(...n); } indices.push(k, k + 1, k + 2, k, k + 2, k + 3); };
  for (let i = 0; i + 1 < xs.length; i++) {
    const [a, b] = [xs[i], xs[i + 1]];
    quad([0, 1, 0], [a, 0.5, 4], [b, 0.5, 4], [b, 0.5, 0], [a, 0.5, 0]);
    quad([0, -1, 0], [a, 0, 0], [b, 0, 0], [b, 0, 4], [a, 0, 4]);
    quad([0, 0, 1], [a, 0, 4], [b, 0, 4], [b, 0.5, 4], [a, 0.5, 4]);
    quad([0, 0, -1], [a, 0.5, 0], [b, 0.5, 0], [b, 0, 0], [a, 0, 0]);
  }
  const [a, b] = [xs[0], xs.at(-1)];
  quad([-1, 0, 0], [a, 0, 0], [a, 0, 4], [a, 0.5, 4], [a, 0.5, 0]);
  quad([1, 0, 0], [b, 0, 4], [b, 0, 0], [b, 0.5, 0], [b, 0.5, 4]);
  return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices: Uint32Array.from(indices) };
}
const version = (file, xs) => boxes('Road', [{ id: 1, name: 'slab', category: 'Floors', solid: lofted(xs), volume: 2 * xs.at(-1) }],
  { file, alignments: [{ name: 'Axis', station: 0, length: 30, points: [0, 0, 2, 15, 0, 2, 30, 0, 2], along: [0, 15, 30] }] });
/** The m³ of each Zone's Part, in the order along the slab. */
const parts = (page) => page.evaluate(() => window.viewer.parts().sort((a, b) => a.box[0][0] - b.box[0][0]).map((p) => Math.round(p.volume * 1e4) / 1e4));

test('stations 5, 10.02 and 15 over cross-sections at 0, 10 and 20 m: the m³ of each Zone; saved, opened again, replaced, undone', async () => {
  const s = await open([version('Road', [0, 10, 20])]), { page } = s, right = [10, 10.04, 9.96, 10];
  await s.card('zones');
  await page.click('#z-split');
  await page.selectOption('#z-axis', { label: 'Axis' });
  await page.check('input[name="z-how"][value="at"]');
  await page.fill('#z-st-at', '5; 10.02; 15');
  await page.click('#z-form button[type="submit"]');
  await s.settled();
  assert.deepEqual(await parts(page), right);
  const rows = await s.table(['Zone'], ['Volume (m³)']);
  assert.deepEqual(rows.map((r) => r.at(-1)).sort((a, b) => a - b), [9.96, 10, 10, 10.04, 40], 'Quantities');
  await page.click('#q-close');
  const saved = await save(page, 'saved.html');
  // a newer version, half a metre longer, its cross-section at 10.03
  await s.card('files');
  await Promise.all([page.waitForEvent('filechooser').then((c) => c.setFiles(version('Road 2', [0, 10.03, 20.5]))), page.locator('#fl-list li').first().locator('[data-a="replace"]').click()]);
  await page.waitForFunction(() => /^Replaced/.test(document.querySelector('#fl-note').textContent));
  await s.settled();
  assert.deepEqual(await parts(page), [10, 10.04, 9.96, 11], 'the newer version');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await s.settled();
  assert.deepEqual(await parts(page), right, 'Undo of Replace');
  await page.keyboard.press('Control+z');
  await s.settled();
  assert.deepEqual(await parts(page), [], 'Undo of the Zones');
  await s.close();
  const again = await open(null, { url: saved });
  await again.settled();
  assert.deepEqual(await parts(again.page), right, 'opened again');
  await again.close();
});
