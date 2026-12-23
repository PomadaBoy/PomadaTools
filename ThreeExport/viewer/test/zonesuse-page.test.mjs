// Zones together with the rest of the page: Quantities by zone whatever is shown, a clash check of what
// the filter shows, the legend's and the filter's ticks when zones change, an element beside its own part.
//   node build.mjs && node --test test/zonesuse-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open } = pages('zonesuse');
before(up);
after(down);

// two walls the zone cuts in half (9 and 3.6 m³), a block of 2 m³ wholly in it
const PARTS = [{ id: 1, name: 'WallA', at: [0, 0, 0], size: [10, 3, 0.3] }, { id: 2, name: 'WallB', at: [0, 0, 5], size: [4, 3, 0.3] }, { id: 3, name: 'Low', category: 'Floors', at: [0, 0, 10], size: [2, 1, 1] }];

test('Quantities by zone hold all that is in a zone with Show Original on too: the volumes and the own values', async () => {
  const s = await open([boxes('Pours', PARTS)]), { page } = s;
  await s.heights(0, 1.5);
  await page.click('#z-list [data-za="values"]');
  await s.own('Steel', '830', { kind: 'number', unit: 'kg' });
  await page.click('#close');
  const byZone = [['Zone 1', 3, 8.3], ['(none)', 2, 6.3], ['Total', 5, 14.6]];
  for (const show of ['parts', 'original', 'both']) {
    await s.card('zones');
    await page.click(`#z-show [data-show="${show}"]`);
    await page.click('#z-qto');
    assert.deepEqual((await s.rows()).map((r) => r.slice(0, 3)), byZone, show);
    assert.match(await page.textContent('#q-count'), /^5 elements and parts$/, show);
    // the zone's own number is all of it, once
    assert.deepEqual(await s.table(['Category'], ['Steel']), [['Floors', 200], ['Walls', 630], ['Total', 830]], show);
  }
  // nothing asked of the parts: the elements, as shown
  await s.card('zones');
  await page.click('#z-show [data-show="original"]');
  assert.deepEqual(await s.table(['Category'], ['Volume (m³)']), [['Floors', 2], ['Walls', 12.6], ['Total', 14.6]]);
  assert.match(await page.textContent('#q-count'), /^3 elements$/);
  // Shown: the parts of an element that is hidden are not counted; a row's Isolate is the elements in it
  await s.look([0, 0, 0], [10, 3, 11]);
  await s.clickAt([5, 3, 0.15]);
  await page.keyboard.press('h');
  await page.keyboard.press('h');
  assert.deepEqual(await s.table(['Zone'], ['Volume (m³)']), [['Zone 1', 3.8], ['(none)', 1.8], ['Total', 5.6]]);
  await page.hover('#q-table tbody tr:first-child');
  await page.click('#q-table tbody tr:first-child [data-a="isolate"]');
  assert.deepEqual(await s.rows(), [['Zone 1', 3.8], ['(none)', 1.8], ['Total', 5.6]]);
  await s.close();
});

test('a clash check of what is shown looks at the elements whose parts the filter shows', async () => {
  const s = await open([boxes('Checks', [
    { id: 1, name: 'Wall', at: [0, 0, 0], size: [10, 3, 0.3] }, { id: 2, name: 'Pipe', category: 'Pipes', at: [5, 1, -1], size: [0.2, 0.2, 2] },
    { id: 3, name: 'Slab', category: 'Floors', at: [0, 2.8, 5], size: [10, 0.3, 5] }, { id: 4, name: 'Duct', category: 'Ducts', at: [5, 2.7, 6], size: [0.5, 0.5, 2] },
  ])]), { page } = s;
  await s.heights(0, 1.5);
  await s.card('filter');
  await page.click('#f-facets [data-facet="zone"] summary');
  await page.uncheck('#f-facets [data-facet="zone"] input[value="(none)"]');
  const check = async () => {
    await s.card('clashes');
    if (await page.isVisible('#cl-new')) await page.click('#cl-new');
    assert.match(await page.textContent('[data-side="a"]'), /2 of 4 elements/);
    await page.click('#cl-go');
    await page.waitForFunction(() => { const c = window.viewer.clashes(); return !c.running && c.checks.find((x) => x.id === c.current)?.run; });
    return page.evaluate(() => { const c = window.viewer.clashes(); return c.checks.find((x) => x.id === c.current).items.map((x) => [x.a, x.b, Number(x.value.toFixed(3))]); });
  };
  assert.deepEqual(await check(), [['m1/u-1', 'm1/u-2', 0.15]]);
  // by a value on the part
  await s.card('filter');
  await page.click('#f-clear');
  await page.keyboard.press('Escape');
  await s.look([0, 0, -1], [10, 3, 1]);
  await s.clickAt([2, 0.7, 0.3]);
  assert.equal(await page.evaluate(() => window.viewer.parts().find((p) => p.selected)?.key), 'm1/u-1~z1');
  await s.own('Pour', 'P1');
  await s.clickAt([5.1, 1.1, 1]);
  await s.type('Pour', 'P1');
  await s.card('filter');
  await page.click('#f-add');
  await page.fill('#f-rules .r-name', 'Pour');
  await page.fill('#f-rules .r-val', 'P1');
  await page.press('#f-search', 'Enter');
  assert.deepEqual(await check(), [['m1/u-1', 'm1/u-2', 0.15]]);
  await s.close();
});

test('a row of the legend unticked, coloured by Zone: what is in that zone is left out however the zones change, and nothing else', async () => {
  const s = await open([boxes('Legend', PARTS)]), { page } = s;
  const total = async () => (await s.rows()).at(-1).at(-1), undo = async () => { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Control+z'); await s.settled(); };
  await s.heights(0, 1.5);
  await s.heights(0.5, 3);
  await s.card('colour');
  await page.click('#c-quick [data-field="Zone"]');
  await s.table([], ['Volume (m³)']);
  assert.equal(await total(), 14.6);
  await page.locator('#c-legend li', { hasText: 'Zone 1' }).locator('input').uncheck();
  assert.equal(await total(), 6.3);    // Zone 1 has 8.3: half of each wall and the block
  const off = async () => Object.entries(await s.looks()).filter(([, l]) => l === 'hidden').map(([k]) => k).sort();
  const one = ['m1/u-1~z1', 'm1/u-2~z1', 'm1/u-3'];
  assert.deepEqual(await off(), one);
  // another name: still off
  await s.rename('Zone 1', 'Pour A');
  assert.deepEqual(await off(), one);
  // moved down: Zone 2 has the half metre they share now, and half of the block
  await s.card('zones');
  await page.locator('#z-list li', { hasText: 'Heights' }).first().locator('[data-za="down"]').click();
  await s.settled();
  assert.deepEqual([await off(), await total()], [['m1/u-1~z1', 'm1/u-2~z1', 'm1/u-3~z1'], 11.5]);
  await undo();
  assert.deepEqual([await off(), await total()], [one, 6.3]);
  // removed: nothing is in that row any more
  await page.locator('#z-list li').first().locator('[data-za="remove"]').click();
  await s.settled();
  assert.deepEqual([await off(), await total()], [[], 14.6]);
  await undo();
  assert.deepEqual([await off(), await total()], [one, 6.3]);
  await s.close();
});

test('a zone unticked in the filter: its tick goes with it, comes back with Undo, and is never another zone\'s', async () => {
  const s = await open([boxes('Ticks', PARTS)]), { page } = s;
  const undo = async () => { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Control+z'); await s.settled(); };
  await s.heights(0, 1);
  await s.heights(1, 3);
  await s.rename('Zone 1', 'Pour B');
  await s.table(['Zone'], ['Volume (m³)']);
  await s.card('filter');
  await page.click('#f-facets [data-facet="zone"] summary');
  await page.uncheck('#f-facets [data-facet="zone"] input[value="Pour B"]');
  const left = [['Zone 2', 8.4], ['Total', 8.4]];
  assert.deepEqual(await s.rows(), left);
  await s.card('zones');
  await page.locator('#z-list li').first().locator('[data-za="remove"]').click();
  await s.settled();
  const all = [['Zone 2', 8.4], ['(none)', 6.2], ['Total', 14.6]];
  assert.deepEqual(await s.rows(), all);
  await s.rename('Zone 2', 'Pour B');
  assert.deepEqual(await s.rows(), [['Pour B', 8.4], ['(none)', 6.2], ['Total', 14.6]]);
  await undo();
  assert.deepEqual(await s.rows(), all);
  await undo();
  assert.deepEqual(await s.rows(), left);
  await s.card('filter');
  assert.equal(await page.isChecked('#f-facets [data-facet="zone"] input[value="Pour B"]'), false);
  await s.close();
});

test('an element and its own part selected together (Show Both): their volume once', async () => {
  const s = await open([boxes('Both', [{ id: 1, name: 'slab', at: [0, 0, 0], size: [10, 2, 10] }, { id: 2, name: 'wall', at: [20, 0, 0], size: [1, 4, 10] }])]), { page } = s;
  await s.heights(1, 5);
  await page.click('#z-show [data-show="both"]');
  await s.card('filter');
  const rows = page.locator('#f-list button', { hasText: 'slab' });
  assert.equal(await rows.count(), 3);
  for (let i = 0; i < 3; i++) await rows.nth(i).click({ modifiers: i ? ['Control'] : [] });
  assert.match(await page.textContent('#panel .msel-head'), /^3 elements selected · 200 m³Copy IDs$/);
  // two parts without their element: theirs
  await rows.nth(0).click({ modifiers: ['Shift'] });
  assert.match(await page.textContent('#panel .msel-head'), /^2 elements selected · 200 m³Copy IDs$/);
  await s.close();
});
