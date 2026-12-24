// The Zones' labels and the cuts: a label shows only while the place it stands on does. A section
// box or a cut that takes the place away hides it (or sends it to the next Part of its Zone whose
// place still shows), and brings it back when it is moved, turned or removed; a cut exactly on the
// face the label stands on leaves both. Drives dist/pb-viewer in headless Chromium.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';
import { plan, prism } from './rooms-sample.mjs';

const { up, down, boxes, open: openPage } = pages('cutlabels');
before(up);
after(down);

// a slab 10 x 8 m, its top at 3.3, over a smaller one, its top at 0.3
const FLOORS = [
  { id: '1', name: 'Slab', category: 'Floors', at: [0, 3, 0], size: [10, 0.3, 8] },
  { id: '2', name: 'Low', category: 'Floors', at: [1, 0, 1], size: [6, 0.3, 6] },
];
const TOP = [5, 3.3, 4], LOW = [4, 0.3, 4];   // the middles of their tops

async function open(name, els = FLOORS) {
  const s = await openPage([boxes(name, els)], { viewport: { width: 1500, height: 900 } }), { page } = s;
  const cuts = () => page.evaluate(() => window.viewer.state().cuts);
  const around = () => s.look([-4, -3, -4], [14, 6, 12]);
  return Object.assign(s, {
    cuts,
    /** The labels once the frame after a change is drawn: Zone's name -> where it stands as drawn, rounded; null: hidden. */
    labels: async () => {
      await page.waitForTimeout(150);
      return Object.fromEntries((await page.evaluate(() => window.viewer.zoneLabels()))
        .map((l) => [l.text.split('\n')[0], l.shown ? l.drawn.map((x) => Number(x.toFixed(3))) : null]));
    },
    /** A Box cut around what is at p (the slab), down to -1 so that both floors are in it; no panel over the view. */
    boxRound: async (p = [9.5, 3.3, 7.5]) => {
      await around();
      await s.boxCut(p);
      if (await page.isVisible('#cuts')) await page.click('#cut-close');
      await s.side('y', 'min', -1);
    },
    /** A side of the section box put at v (metres), seen from where all its arrows are in sight. */
    side: async (axis, side, v) => { await around(); await s.boxSide(axis, side, v); },
    /** The Cuts panel's slider of the one cut at v. */
    slide: async (v) => {
      await s.card('cuts');
      await page.locator('#cut-list input[type="range"]').evaluate((el, x) => { el.value = String(x); el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
    },
    explode: async (pct) => {
      await s.card('explode');
      await page.click('#explode-mode [data-mode="vertical"]');
      await page.fill('#explode-amount', String(pct));
    },
  });
}

test('a section box: a label goes with the place it stands on, and comes back when the side is moved, the box turned or removed; a side exactly on the face leaves it', async () => {
  const s = await open('Box'), { page, labels, side } = s;
  await s.heights(2, 4);     // Zone 1: the slab
  await s.heights(-1, 2);    // Zone 2: the low one
  await s.look([-4, -3, -4], [14, 6, 12]);
  const all = { 'Zone 1': TOP, 'Zone 2': LOW };
  assert.deepEqual(await labels(), all);
  await s.boxRound();
  assert.deepEqual(await labels(), all, 'the box around both');

  // the near end cut off, past the middle of both; then only as far as the low one's
  await side('x', 'min', 6);
  assert.deepEqual(await labels(), { 'Zone 1': null, 'Zone 2': null });
  assert.equal((await page.evaluate(() => window.viewer.zoneOf()))[0].look, 'shown', 'the slab still shows, the end of it');
  await side('x', 'min', 4.5);
  assert.deepEqual(await labels(), { 'Zone 1': TOP, 'Zone 2': null });
  await side('x', 'min', -1);
  assert.deepEqual(await labels(), all, 'moved back');

  // the top exactly on the slab's face: it stays; 1 cm under it: it goes
  await side('y', 'max', 3.3);
  assert.deepEqual((await s.cuts()).boxSnug, [], 'typed, not snapped');
  assert.deepEqual(await labels(), all, 'on the face the label stands on');
  await side('y', 'max', 3.29);
  assert.deepEqual(await labels(), { 'Zone 1': null, 'Zone 2': LOW });
  await side('y', 'max', 5);

  // a narrow box beside the middle, turned a quarter about its own: over the slab's label, and off it again
  await side('z', 'min', 4.5);
  await side('z', 'max', 5.5);
  assert.deepEqual(await labels(), { 'Zone 1': null, 'Zone 2': null });
  await s.card('cuts');
  const turn = page.locator('#cut-list li[data-id="box"] input');
  await turn.fill('90');
  assert.deepEqual(await labels(), { 'Zone 1': TOP, 'Zone 2': null }, 'turned: it runs along z through the slab\'s middle');
  await turn.fill('0');
  assert.deepEqual(await labels(), { 'Zone 1': null, 'Zone 2': null });
  await page.click('#vis-cuts');
  assert.deepEqual(await labels(), all, 'removed');
  await s.close();
});

test('a cut: moved past the label it goes, turned round it comes back; exactly on the face it stands on it stays', async () => {
  const s = await open('Plane', [FLOORS[0]]), { page, labels, slide } = s;
  await s.heights(2, 4);
  await s.look([-2, 0, -2], [12, 5, 10]);
  // on the end face in sight, x = 0: what is behind it is kept
  await s.clickAt([0, 3.15, 4]);
  await page.click('#pk-cut');
  await page.keyboard.press('Escape');
  assert.deepEqual((await s.cuts()).planes[0].normal.map((v) => Math.round(v) + 0), [1, 0, 0]);
  assert.deepEqual(await labels(), { 'Zone 1': TOP });
  await slide(6);
  assert.deepEqual(await labels(), { 'Zone 1': null });
  await page.click('#cut-list [data-a="flip"]');
  assert.deepEqual(await labels(), { 'Zone 1': TOP }, 'turned round');
  await page.click('#cut-list [data-a="flip"]');
  assert.deepEqual(await labels(), { 'Zone 1': null });
  await slide(4);
  assert.deepEqual(await labels(), { 'Zone 1': TOP }, 'moved back');
  await slide(6);
  await page.click('#cut-list [data-a="remove"]');
  assert.deepEqual(await labels(), { 'Zone 1': TOP }, 'removed');

  // on the face it stands on: as put there, turned round (that face is left either way), and by the slider at 0
  await s.look([-2, 0, -2], [12, 5, 10]);
  await s.clickAt([8, 3.3, 2]);
  await page.click('#pk-cut');
  await page.keyboard.press('Escape');
  assert.deepEqual((await s.cuts()).planes[0].normal.map((v) => Math.round(v) + 0), [0, -1, 0]);
  assert.deepEqual(await labels(), { 'Zone 1': TOP }, 'as put there');
  await page.click('#cut-list [data-a="flip"]');
  assert.deepEqual(await labels(), { 'Zone 1': TOP }, 'the other side kept');
  await page.click('#cut-list [data-a="flip"]');
  await slide(0.1);
  assert.deepEqual(await labels(), { 'Zone 1': null }, '10 cm into the slab');
  await slide(0);
  assert.deepEqual(await labels(), { 'Zone 1': TOP }, 'back on the face');
  await s.close();
});

test('a label cut away goes to the next Part of its Zone whose place still shows, and a hidden one keeps no other away', async () => {
  const s = await open('Next'), { page, labels, side } = s;
  await s.heights(-1, 4);   // Zone 1: both floors, its label on the slab
  await s.look([-4, -3, -4], [14, 6, 12]);
  assert.deepEqual(await labels(), { 'Zone 1': TOP });
  await s.boxRound();
  await side('y', 'max', 2);
  assert.deepEqual(await labels(), { 'Zone 1': LOW }, 'the slab cut off: on the low one');
  await side('x', 'min', 5);
  assert.deepEqual(await labels(), { 'Zone 1': null }, 'its middle too: nowhere');
  await side('y', 'max', 5);
  assert.deepEqual(await labels(), { 'Zone 1': TOP }, 'the slab back, its middle on the box\'s side');
  await page.click('#vis-cuts');
  await s.close();

  // two Zones, seen from so far that their labels lie over one another: the one higher in the list shows
  const t = await open('Over'), far = () => t.look([-150, -150, -150], [160, 160, 160]);
  await t.heights(2, 4);
  await t.heights(-1, 2);
  await t.boxRound();
  await far();
  let L = await t.labels();
  assert.deepEqual([L['Zone 1'], L['Zone 2']], [TOP, null]);
  assert.equal((await t.page.evaluate(() => window.viewer.zoneLabels()))[1].covered, true);
  await t.side('y', 'max', 2);
  await far();
  L = await t.labels();
  assert.deepEqual([L['Zone 1'], L['Zone 2']], [null, LOW], 'the slab cut off: the other one\'s shows');
  await t.close();
});

test('exploded, a label goes with the cut where the slab is drawn, not where it is built', async () => {
  const s = await open('Exploded'), { page, labels } = s;
  await s.heights(2, 4);
  await s.heights(-1, 2);
  await s.boxRound();           // up to about 4
  const top = (await s.cuts()).box[1][1];
  assert.ok(top > 3.3 && top < 5, `the box's top at ${top}`);
  assert.deepEqual(await labels(), { 'Zone 1': TOP, 'Zone 2': LOW });
  await s.explode(100);       // the slab goes up out of the box, the low one stays
  assert.deepEqual(await labels(), { 'Zone 1': null, 'Zone 2': LOW });
  const up = (await page.evaluate(() => window.viewer.elements())).find((e) => e.id === '1').box[1][1];
  assert.ok(up > top + 1, `drawn up to ${up}`);
  // the box's top up past it: back, where it is drawn; its bottom over where it is built: still there
  await page.click('#tb-explode');
  await s.side('y', 'max', Math.ceil(up));
  await s.side('y', 'min', 3.5);
  assert.deepEqual(await labels(), { 'Zone 1': [5, Number(up.toFixed(3)), 4], 'Zone 2': null });
  await s.explode(0);
  assert.deepEqual(await labels(), { 'Zone 1': null, 'Zone 2': null }, 'put together: both under the box');
  await s.close();
});

test('a sketch on a slab: each piece\'s label goes with its piece', async () => {
  const s = await open('Sketch', [FLOORS[0]]), { page, labels, side } = s;
  await s.look([-1, 0, -1], [11, 5, 9]);
  await s.card('zones');
  await page.click('#z-sketch');
  await s.clickAt([3, 3.3, 4]);
  const o = (await page.evaluate(() => window.viewer.sketch())).plane.origin;
  for (const [x, z] of [[4, -1], [4, 9]]) await page.mouse.click(...await page.evaluate((q) => window.viewer.sketchAt(q), [x - o[0], o[2] - z]));
  await page.keyboard.press('Enter');
  await page.click('#z-form [data-za="finish"]');
  await s.settled();
  const was = await labels();
  assert.deepEqual(Object.values(was).sort((a, b) => a[0] - b[0]), [[2, 3.3, 4], [7, 3.3, 4]], 'in the middle of each piece');
  const [small, big] = Object.keys(was).sort((a, b) => was[a][0] - was[b][0]);
  await s.boxRound();            // round the piece clicked: out over the other
  await side('x', 'min', -1);
  assert.deepEqual(await labels(), was);
  await side('x', 'max', 5);
  assert.deepEqual(await labels(), { ...was, [big]: null });
  await side('x', 'max', 11);
  await side('x', 'min', 5);
  assert.deepEqual(await labels(), { ...was, [small]: null });
  await page.click('#vis-cuts');
  assert.deepEqual(await labels(), was);
  await s.close();
});

test('a top that is not level, or not there under the label: the label goes by the place under it, not by its own height', async () => {
  // rising from 0.3 to 1.3 along x: the label is over the middle at 1.3, the face there at 0.8
  const s = await open('Slope', [{ id: '1', name: 'Ramp', category: 'Floors', solid: prism([[0, 0], [10, 0], [10, 1.3], [0, 0.3]], [], 0, 8), volume: 64 }]), { page, labels, side } = s;
  await s.heights(-1, 4);
  const over = { 'Zone 1': [5, 1.3, 4] }, none = { 'Zone 1': null };
  assert.deepEqual(await labels(), over);
  // a cut exactly on the sloping face, turned round too: the face is left, and the label
  await s.look([-2, -2, -2], [12, 4, 10]);
  await s.clickAt([7, 1, 6]);
  await page.click('#pk-cut');
  await page.keyboard.press('Escape');
  assert.ok(Math.abs((await s.cuts()).planes[0].normal[0]) > 0.05, 'along the slope');
  assert.deepEqual(await labels(), over, 'on the face');
  await s.card('cuts');
  await page.click('#cut-list [data-a="flip"]');
  assert.deepEqual(await labels(), over, 'turned round');
  await page.click('#vis-cuts');
  // a box's top just over the face in the middle, then under it; its bottom over it: only the high end is left
  await s.boxRound([2, 0.5, 6]);
  await side('y', 'max', 0.9);
  assert.deepEqual(await labels(), over);
  await side('y', 'max', 0.7);
  assert.deepEqual(await labels(), none);
  await side('y', 'max', 3);
  await side('y', 'min', 1);
  assert.deepEqual(await labels(), none, 'nothing left under it');
  await s.close();

  // an upstand along one end: the label is as high as that, the slab under it at 0.3
  const u = await open('Upstand', [{ id: '1', name: 'Slab', category: 'Floors', solid: prism([[0, 0], [10, 0], [10, 0.3], [1, 0.3], [1, 1.5], [0, 1.5]], [], 0, 8), volume: 33.6 }]);
  await u.heights(-1, 4);
  await u.boxRound([8, 0.3, 6]);
  await u.side('y', 'max', 0.5);
  assert.deepEqual(await u.labels(), { 'Zone 1': [5, 1.5, 4] }, 'the upstand cut off, the slab there');
  await u.side('y', 'max', 0.2);
  assert.deepEqual(await u.labels(), none);
  await u.close();

  // a slab with a notch where its middle would be: by the nearest corner of it, x = 3, z = 2
  const n = await open('Notch', [{ id: '1', name: 'Slab', category: 'Floors', solid: plan([[0, 8], [3, 8], [3, 2], [9, 2], [9, 8], [10, 8], [10, 0], [0, 0]], 0, 0.3), volume: 13.2 }]);
  await n.heights(-1, 4);
  const beside = { 'Zone 1': [5, 0.3, 4] };
  await n.boxRound([1.5, 0.3, 6]);
  assert.deepEqual(await n.labels(), beside);
  await n.side('x', 'min', 2.5);
  assert.deepEqual(await n.labels(), beside);
  await n.side('x', 'min', 3.5);
  await n.side('z', 'min', 2.5);
  assert.deepEqual(await n.labels(), none, 'the box over the notch, and the far arm');
  await n.close();
});
