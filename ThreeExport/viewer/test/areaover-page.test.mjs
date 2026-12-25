// One Area that comes over a part of another, in the page (in Node: areaover.test.mjs): Full face for a piece cut by lines,
// a shape drawn on the full face over a hidden wall, Split at zones switched off, a click at the foot of a hidden wall. The
// one that comes has the m² it marks, the others the rest with their share of the kg; Quantities count every m² once and
// the same kg before, after and after Undo; Save file, and a file saved when they counted twice. A slab's top, 10 x 10 m, with low walls across it.
//   node build.mjs && node --test test/areaover-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open, save } = pages('areaover');
before(up);
after(down);

const TOP = 2, slab = { id: 1, name: 'slab', category: 'Floors', at: [0, 0, 0], size: [10, TOP, 10] };   // m
/** A wall across the slab's top, from x on, 0.2 m thick. */
const wall = (id, x) => ({ id, name: `wall ${id}`, at: [x, TOP, 0], size: [0.2, 0.3, 10] });
const TWO = [slab, wall(2, 5.8)], BY = '#a-by [data-by="elements"]', FULL = '#a-by button:not([data-by="elements"])';   // parts of 58 and 40 m²

/** The page with these elements and the Areas card open, a click marking the part of a face Elements leave. */
async function start(name, els, zones = null) {
  const s = await open([boxes(name, els)], { viewport: { width: 1500, height: 900 } }), { page } = s;
  await s.look([0, 0, 0], [10, TOP, 10]);
  if (zones) await zones(s);
  await s.card('areas');
  await page.click(BY);
  return s;
}
const free = (page) => page.evaluate(() => document.activeElement?.blur());
const note = (page) => page.textContent('#a-note');
/** The Areas, name (and Zone) -> [m², kg of Paint]; those not counted, by name. */
const areas = (page) => page.evaluate(() => Object.fromEntries([...window.viewer.areas().map((a) => [`${a.id}${a.split ? ` ${a.zone ?? '-'}` : ''}`, [Math.round(a.net * 100) / 100, a.own.Paint ? parseFloat(a.own.Paint) : null]]), ...window.viewer.areasLost().map((id) => [id.toUpperCase(), 'not counted'])]));
/** A click on the slab's top at [x, z]. */
async function at(s, x, z, y = TOP) { await s.page.waitForTimeout(420); await s.clickAt([x, y, z]); }
/** The Area there selected. */
async function pick(s, x, z) { await free(s.page); await s.page.keyboard.press('Escape'); await s.page.keyboard.press('Escape'); await at(s, x, z); }
async function paint(s, x, z, kg) {
  await pick(s, x, z);
  if (await s.page.locator('.own tr[data-name="Paint"]').count()) await s.type('Paint', kg); else await s.own('Paint', kg, { kind: 'number', unit: 'kg' });
  await free(s.page);
}
/** The totals in Quantities: [m², kg]. */
async function total(s) {
  const row = (await s.table(['Category'], ['Net area', 'Paint'], 'all')).at(-1).slice(1).map((x) => (typeof x === 'number' ? Math.round(100 * x) / 100 : x));
  await s.page.click('#q-close');
  return row;
}
async function line(s, a, b) { await s.page.click('#z-form [data-tool="line"]'); await at(s, ...a); await at(s, ...b); await s.page.keyboard.press('Enter'); }
/** A rectangle from a corner, its size typed, the way to a point. */
async function rect(s, from, size, way) {
  await s.page.click('#z-form [data-tool="rect"]');
  await at(s, ...from);
  await s.page.mouse.move(...await s.page.evaluate((q) => window.viewer.project(q), [way[0], TOP, way[1]]));
  await s.page.keyboard.type(size);
  await s.page.keyboard.press('Enter');
}
async function finish(s) { await s.page.click('#z-form [data-za="finish"]'); await s.settled(); }
async function hide(s, x, z) { await at(s, x, z, TOP + 0.3); await s.page.keyboard.press('h'); await s.page.keyboard.press('h'); }
/** 58 and 40 m² on both sides of the wall, with as many kg. */
async function both(name) {
  const s = await start(name, TWO);
  await at(s, 2, 5.5);
  await at(s, 8, 5.5);
  await paint(s, 2, 5.5, '58');
  await paint(s, 8, 5.5, '40');
  return s;
}

test('Full face for a piece cut by lines: 40, 34.8 and 24 m², the kg by m²; Undo; Save file opened again; its line moved after it; taken off', async () => {
  const s = await both('Lines'), { page } = s;
  await pick(s, 2, 5.5);
  await page.click('#panel [data-area-act="cut"]');
  await line(s, [0, 4], [5.8, 4]);
  await finish(s);
  const was = { A1: [34.8, 34.8], A3: [23.2, 23.2], A2: [40, 40] }, now = { A1: [34.8, 34.8], A3: [40, 39.2], A2: [24, 24] };
  assert.deepEqual([await areas(page), await total(s)], [was, [98, 98]]);
  await pick(s, 2, 2);
  await page.click('#panel [data-area-act="full"]');
  assert.equal(await note(page), 'A3 not cut by elements any more; A2 keeps 24.00 m². Undo');
  assert.deepEqual([await areas(page), await total(s)], [now, [98.8, 98]]);
  assert.match(await page.textContent('#a-types li[data-id="t1"] .a-sum'), /^3 · 98\.80 m²$/);
  await page.keyboard.press('Control+z');
  assert.deepEqual([await areas(page), await total(s)], [was, [98, 98]]);
  await pick(s, 2, 2);
  await page.click('#panel [data-area-act="full"]');
  const again = await open(null, { url: await save(page, 'lines.html') });
  assert.deepEqual([await areas(again.page), await total(again)], [now, [98.8, 98]]);
  await again.close();
  // its line at 5 m: 50, and the two others 29 and 20
  await pick(s, 2, 2);
  await page.click('#panel [data-area-act="cut"]');
  await page.click('#z-form [data-tool="modify"]');
  await at(s, 3, 4);
  await page.keyboard.press('Delete');
  await line(s, [0, 5], [10, 5]);
  await finish(s);
  assert.deepEqual(Object.values(await areas(page)).map((x) => x[0]), [29, 50, 20]);
  assert.deepEqual(await total(s), [99, 98]);
  await pick(s, 2, 2);
  await page.keyboard.press('Delete');
  assert.deepEqual(Object.values(await areas(page)).map((x) => x[0]), [34.8, 40], 'the others have their m² back');
  await s.close();
});

test('Draw on the full face, over a hidden wall: 6 m² for the shape, 54.4 and 38 for the Areas beside it, the kg by m²; the room marked after it; Undo', async () => {
  const s = await start('Shape', TWO, (x) => hide(x, 5.9, 9)), { page } = s;
  await at(s, 2, 5.5);
  await paint(s, 2, 5.5, '58');
  const draw = async () => {
    await page.click('#a-draw');
    await at(s, 5.9, 5);
    assert.equal(await note(page), 'wall 2 covers the face there. Draw on the full face');
    await page.click('#a-note button');
    await rect(s, [4, 4], '3x2', [7, 6]);
    assert.equal(await page.textContent('#z-sketch-n'), '1 shape: 6.00 m². It becomes an area.');
    await finish(s);
  };
  await draw();
  assert.equal(await note(page), 'Drew A2, Formwork: 6.00 m²; A1 keeps 54.40 m². Undo');
  assert.deepEqual([await areas(page), await total(s)], [{ A1: [54.4, 54.4], A2: [6, 3.6] }, [60.4, 58]]);
  // the room behind the wall, clicked now: the shape's stays the shape's
  if (await page.getAttribute('#a-mark', 'aria-pressed') !== 'true') await page.click('#a-mark');
  await at(s, 8.5, 8);
  assert.equal(await note(page), 'Marked A3, Formwork: 38.00 m² (full face 94.00 m²). Undo');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual([await areas(page), await total(s)], [{ A1: [58, 58] }, [58, 58]]);
  if (await page.getAttribute('#a-mark', 'aria-pressed') !== 'true') await page.click('#a-mark');
  await at(s, 8.5, 8);
  await paint(s, 8.5, 8, '40');
  await draw();
  assert.match(await note(page), /^Drew A\d, Formwork: 6\.00 m²; A1 keeps 54\.40 m² and A\d 38\.00 m²\. Undo$/);
  assert.deepEqual([Object.values(await areas(page)), await total(s)], [[[54.4, 54.4], [38, 38], [6, 5.6]], [98.4, 98]]);
  await s.close();
});

test('Split at zones switched off for an Area with a piece taken off: 28 m² again, the one there keeps both sides, 19.2; the kg stay', async () => {
  const s = await start('Zones', [slab, wall(2, 1.8), wall(3, 4.8)], async (x) => {
    await x.card('zones');
    await x.page.click('#z-sketch');
    await at(x, 9, 2);
    await rect(x, [0, 10], '6x6', [6, 4]);
    await finish(x);
  }), { page } = s;
  await page.click('#a-split');
  await at(s, 3.5, 2);
  await at(s, 3.5, 7);   // off in the Zone
  await page.click('#a-split');
  await page.click(FULL);
  await at(s, 5.5, 7);
  await paint(s, 3.5, 2, '11.2');
  await paint(s, 5.5, 7, '36');
  assert.deepEqual([Object.values(await areas(page)), await total(s)], [[[11.2, 11.2], [36, 36]], [47.2, 47.2]]);
  await pick(s, 3.5, 2);
  await page.click('#a-split-these');
  assert.equal(await note(page), 'A1 is whole again; A2 keeps 19.20 m². Undo');
  assert.deepEqual([await areas(page), await total(s)], [{ A1: [28, 28], A2: [19.2, 19.2] }, [47.2, 47.2]]);
  await free(page);
  await page.keyboard.press('Control+z');
  assert.deepEqual([Object.values(await areas(page)), await total(s)], [[[11.2, 11.2], [36, 36]], [47.2, 47.2]]);
  await s.close();
});

test('a click 3 mm beside a room, under a hidden wall, with an Area on a Zone’s Part marked in between: the room counts once', async () => {
  const s = await start('Foot', [slab, wall(2, 3), wall(3, 6)], async (x) => {
    await x.card('zones');
    await x.page.click('#z-sketch');
    await at(x, 9, 9);
    await line(x, [0, 5], [10, 5]);
    await finish(x);
    await hide(x, 3.1, 9);
  }), { page } = s;
  await page.click('#a-split');
  await at(s, 1.5, 2);
  await page.click('#a-split');
  await at(s, 8, 2);
  await page.click('#a-split');
  await s.look([2.95, TOP, 1.95], [3.05, TOP, 2.05]);
  await at(s, 3.003, 2);
  const now = await areas(page);
  assert.equal(now.A3, 'not counted');
  assert.deepEqual(Object.values(now).slice(0, 3).map((x) => x[0]), [15, 15, 19]);
  await s.close();
});

test('a file saved when m² counted twice: opened now they count once, the kg are all there', async () => {
  const s = await both('Old'), { page } = s;
  await pick(s, 2, 5.5);
  await page.click('#panel [data-area-act="cut"]');
  await line(s, [0, 4], [5.8, 4]);
  await finish(s);
  await pick(s, 2, 2);
  await page.click('#panel [data-area-act="full"]');
  const file = await save(page, 'old.html'), html = fs.readFileSync(file, 'utf8'), block = /(<script id="pb-areas"[^>]*>)([\s\S]*?)(<\/script>)/;
  const saved = JSON.parse(block.exec(html)[2]);
  assert.deepEqual([saved.version, saved.areas.map((a) => a.under ?? null)], [2, [null, null, ['a3']]]);
  // as it was saved then: no one over another
  const then = { ...saved, version: 1, areas: saved.areas.map(({ under, ...a }) => a) };
  fs.writeFileSync(file, html.replace(block, (_, a, b, c) => a + JSON.stringify(then) + c));
  const again = await open(null, { url: file });
  assert.deepEqual([await areas(again.page), await total(again)], [{ A1: [34.8, 34.8], A3: [40, 39.2], A2: [24, 24] }, [98.8, 98]]);
  await again.close();
  await s.close();
});
