// The edges of the face under the pointer, shown by Align to a face and taken by a side of the
// section box dragged: those of the face as it is now, also when its File was moved along it, was
// replaced by a newer version or the scene exploded since they were last asked for. The Element's
// key and the face's plane stay the same then. Drives dist/pb-viewer in headless Chromium.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open: openPage } = pages('faceedges');
before(up);
after(down);

const slab = (length, id = '1', x = 0) => ({ id, name: `Slab ${id}`, category: 'Floors', at: [x, 0, 0], size: [length, 0.3, 8] });
const ROW = '#fl-list li[data-key="m1"]';

async function open(name, els = [slab(10)]) {
  const s = await openPage([boxes(name, els)], { viewport: { width: 1500, height: 900 } }), { page } = s;
  const look = async () => { await s.look([-6, -2, -4], [18, 3, 12]); await page.waitForTimeout(450); };
  return Object.assign(s, {
    /** The file moved d metres along x, by its fields in Files. */
    move: async (d) => {
      await s.card('files');
      if (await page.isHidden(`${ROW} .fl-move`)) await page.click(`${ROW} [data-a="move"]`);
      await page.fill(`${ROW} .fl-move [data-axis="0"]`, String(d));
      await page.click(`${ROW} [data-a="apply"]`);
      await page.waitForTimeout(100);
    },
    /** The file replaced by the one at this path. */
    replace: async (file) => {
      await s.card('files');
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(`${ROW} [data-a="replace"]`)]);
      await chooser.setFiles(file);
      await page.waitForFunction(() => /^Replaced/.test(document.querySelector('#fl-note').textContent));
    },
    /** A Box cut around the slab, its far side out to x = 15. */
    boxRound: async () => {
      await look();
      await s.boxCut([2, 0.3, 4]);
      await look();
      await s.boxSide('x', 'max', 15);
    },
    /** The far side's arrow dragged in from past the slab to where it is over x: what the label says, the edge shown (its ends' x), where the side is. */
    drag: async (x) => {
      await look();
      const box = await s.boxNow(), mid = (k) => (box[0][k] + box[1][k]) / 2;
      const at = (v) => page.evaluate((p) => window.viewer.project(p), [v, mid(1), mid(2)]);
      await page.mouse.move(...await s.boxArrow('x', 'max'));
      await page.mouse.down();
      await page.mouse.move(...await at(x), { steps: 8 });
      const tip = await page.textContent('#cut-tip'), edge = await page.evaluate(() => window.viewer.snapEdge());
      await page.mouse.up();
      return { tip, edge: edge && edge.map((p) => Number(p[0].toFixed(4))), side: Number((await s.boxNow())[1][0].toFixed(5)) };
    },
    /** Align to a face, waiting, from the box's top arrow. */
    align: async () => {
      await look();
      await page.mouse.click(...await s.boxArrow('y', 'max'));
      await page.click('#cut-move [data-a="align"]');
    },
    /** The pointer onto a point of the model: from where to where the outline drawn then goes along x, or null. */
    outline: async (p) => {
      const [x, y] = await page.evaluate((q) => window.viewer.project(q), p);
      await page.mouse.move(x, y);
      await page.mouse.move(x + 1, y);
      await page.waitForTimeout(250);
      return s.outlined();
    },
    outlined: async () => {
      const l = await page.evaluate(() => window.viewer.alignOutline());
      return l && [Math.min(...l.map((q) => q[0])), Math.max(...l.map((q) => q[0]))].map((v) => Number(v.toFixed(4)));
    },
  });
}

test('a side of the section box dragged takes the edge of the face where it is now: its file moved along the face, then replaced by a shorter version', async () => {
  const s = await open('Drag');
  await s.boxRound();
  const first = await s.drag(10);
  assert.match(first.tip, / · to an edge$/);
  assert.deepEqual([first.edge, first.side], [[10, 10], 10]);
  // moved 3 m back along x: the slab from -3 to 7, its top in the same plane
  await s.move(-3);
  const moved = await s.drag(7);
  assert.match(moved.tip, / · to an edge$/, 'the edge where it was moved to');
  assert.deepEqual([moved.edge, moved.side], [[7, 7], 7]);
  // a newer version, 8 m long: from -3 to 5
  await s.replace(boxes('Drag v2', [slab(8)]));
  const newer = await s.drag(5);
  assert.match(newer.tip, / · to an edge$/, 'the newer version\'s edge');
  assert.deepEqual([newer.edge, newer.side], [[5, 5], 5]);
  await s.close();
});

test('Align to a face outlines the face where it is now: its file moved along the face, then replaced; what was outlined there before goes', async () => {
  const s = await open('Align');
  await s.boxRound();
  await s.align();
  assert.deepEqual(await s.outline([5, 0.3, 4]), [0, 10]);
  await s.move(2);
  assert.equal(await s.outlined(), null, 'moved: no outline left where the face was');
  assert.deepEqual(await s.outline([5, 0.3, 4]), [2, 12]);
  await s.replace(boxes('Align v2', [slab(6)]));
  assert.equal(await s.outlined(), null, 'replaced: none of the old version\'s');
  assert.deepEqual(await s.outline([5, 0.3, 4]), [2, 8]);
  await s.close();
});

test('exploded along the face, the edges are where it is drawn', async () => {
  // two slabs side by side, at one height: from the centre they go apart along x, their tops in one plane
  const s = await open('Exploded', [slab(4), slab(4, '2', 6)]), { page } = s;
  await s.boxRound();
  await s.align();
  assert.deepEqual(await s.outline([2, 0.3, 4]), [0, 4]);
  await s.card('explode');
  await page.click('#explode-mode [data-mode="centre"]');
  await page.fill('#explode-amount', '30');
  await page.click('#tb-explode');
  const [lo, hi] = (await page.evaluate(() => window.viewer.elements())).find((e) => e.id === '1').box.map((p) => Number(p[0].toFixed(4)));
  assert.ok(lo < -0.5 && lo > -4, `drawn from ${lo}`);
  assert.deepEqual(await s.outline([1, 0.3, 4]), [lo, hi]);
  await s.close();
});
