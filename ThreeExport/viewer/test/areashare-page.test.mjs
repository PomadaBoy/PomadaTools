// Own numbers of an Area cut with lines (areapanel.js sharedNumbers, zones.js ownShares): each piece its share by
// its m², so that Quantities add up to what was typed, before, after and after Undo; what does not add up
// (a text, a date, a price, a percentage) the same on each. The slab's top is 10 x 10 m.
//   node build.mjs && node --test test/areashare-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open, save } = pages('areashare');
before(up);
after(down);

const SLAB = [{ id: 1, name: 'slab', category: 'Floors', at: [0, 0, 0], size: [10, 2, 10] }, { id: 2, name: 'wall', at: [20, 0, 0], size: [1, 4, 10] }];
const TOP = 2;   // m: the height of the slab's top
/** The Areas: name -> [m², the own value of each of these parameters]. */
const areas = (page, ...names) => page.evaluate((n) => Object.fromEntries(window.viewer.areas().map((a) => [`${a.id}${a.split ? ` ${a.zone ?? '-'}` : ''}`, [Math.round(a.net * 100) / 100, ...n.map((x) => a.own[x] ?? null)]])), names);
const undo = (page) => page.keyboard.press('Control+z');
const finish = (page) => page.click('#z-form [data-za="finish"]');
/** The slab's top marked (Paint of 100 kg on it: value), selected. */
async function marked(name, { value = '100', split = false } = {}) {
  const s = await open([boxes(name, SLAB)], { viewport: { width: 1500, height: 900 } }), { page } = s;
  await s.look([0, 0, 0], [10, 2, 10]);
  if (split) {   // two zones, from 0 to 5 m along x and from there to 10
    await s.card('zones');
    await page.click('#z-sketch');
    await s.clickAt([5, TOP, 5]);
    await line(s, [5, 0], [5, 10]);
    await finish(page);
    await s.settled();
  }
  await s.card('areas');
  if (split) await page.click('#a-split');
  await s.clickAt([5, TOP, 5]);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(420);
  await s.clickAt([5, TOP, 5]);
  if (value != null) await s.own('Paint', value, { kind: 'number', unit: 'kg' });
  await page.evaluate(() => document.activeElement?.blur());
  return s;
}
/** With the Area at [x, z] selected and its lines open: a line across the slab's top. */
async function edit(s, x, z) {
  await s.page.keyboard.press('Escape');
  await s.page.waitForTimeout(420);
  await s.clickAt([x, TOP, z]);
  await s.page.click('#panel [data-area-act="cut"]');
}
async function line(s, [x0, z0], [x1, z1]) {
  await s.page.click('#z-form [data-tool="line"]');
  await s.page.waitForTimeout(420);
  await s.clickAt([x0, TOP, z0]);
  await s.clickAt([x1, TOP, z1]);
  await s.page.keyboard.press('Enter');
}
const total = async (s, name = 'Paint') => (await s.table(['Category'], [name], 'all')).at(-1)[1];
/** The same to a thousandth: what an Area split at the zones has is shared by m² of single precision. */
const about = async (s) => Math.round(1000 * await total(s)) / 1000;

test('100 kg on 100 m², cut into 60 and 40 m²: 60 and 40 kg; Quantities says 100 before, after and after Undo; a text, a date, a price and a percentage are the same on each', async () => {
  const s = await marked('Share'), { page } = s;
  await s.own('Status', 'done');
  await s.own('Pour', '24.12.2026', { kind: 'date' });
  await s.own('Price', '12.5', { kind: 'number', unit: '€' });
  await s.own('Waste', '10', { kind: 'number', unit: '%' });
  await s.own('Primer', '0.5', { kind: 'number', unit: 'm³' });
  const names = ['Paint', 'Primer', 'Status', 'Pour', 'Price', 'Waste'], same = ['done', '2026-12-24', '12.5 €', '10 %'];
  const whole = { A1: [100, '100 kg', '0.5 m³', ...same] };
  assert.deepEqual(await areas(page, ...names), whole);
  assert.equal(await total(s), 100);
  await page.click('#q-close');
  await edit(s, 5, 5);
  await line(s, [4, 0], [4, 10]);
  await finish(page);
  assert.deepEqual(await areas(page, ...names), { A1: [60, '60 kg', '0.3 m³', ...same], A2: [40, '40 kg', '0.2 m³', ...same] });
  assert.deepEqual([await total(s), await total(s, 'Primer')], [100, 0.5]);
  await page.click('#q-close');
  await undo(page);
  assert.deepEqual(await areas(page, ...names), whole);
  assert.equal(await total(s), 100);
  await s.close();
});

test('a piece cut again shares its own number again, the other keeps its own to the last digit; Undo back step by step', async () => {
  const s = await marked('Again'), { page } = s;
  await edit(s, 5, 5);
  await line(s, [4, 0], [4, 10]);
  await finish(page);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(420);
  await s.clickAt([2, TOP, 5]);
  await s.type('Paint', '41.2345678');
  await page.evaluate(() => document.activeElement?.blur());
  // the 60 m² cut into 45 and 15: of its 60 kg
  await edit(s, 8, 2);
  await line(s, [4, 7.5], [10, 7.5]);
  await finish(page);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [45, '45 kg'], A3: [15, '15 kg'], A2: [40, '41.2345678 kg'] });
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [60, '60 kg'], A2: [40, '41.2345678 kg'] });
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [60, '60 kg'], A2: [40, '40 kg'] });
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [100, '100 kg'] });
  await s.close();
});

test('the lines moved, or taken away: each piece takes the kg of the m² it gets, and one whole Area has all of them again', async () => {
  const s = await marked('Moved'), { page } = s;
  await edit(s, 5, 5);
  await line(s, [4, 0], [4, 10]);
  await finish(page);
  // another line instead of the first: 50 and 50
  await edit(s, 8, 5);
  await page.keyboard.press('Backspace');
  await line(s, [5, 0], [5, 10]);
  await finish(page);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [50, '50 kg'], A2: [50, '50 kg'] });
  // none
  await edit(s, 8, 5);
  await page.keyboard.press('Backspace');
  await finish(page);
  assert.deepEqual(Object.values(await areas(page, 'Paint')), [[100, '100 kg']]);
  assert.equal(await total(s), 100);
  await page.click('#q-close');
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [50, '50 kg'], A2: [50, '50 kg'] });
  await undo(page);
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [100, '100 kg'] });
  await s.close();
});

test('three pieces of a number that three does not divide add up to it exactly; Save file keeps them; the Undo under the card gives all of it back, whatever was typed since', async () => {
  const s = await marked('Thirds'), { page } = s;
  await edit(s, 5, 5);
  await line(s, [3, 0], [3, 10]);
  await line(s, [6.5, 0], [6.5, 10]);
  await finish(page);
  const got = Object.values(await areas(page, 'Paint')), kg = got.map(([, t]) => Number(t.replace(' kg', '')));
  assert.deepEqual([got.map(([m2]) => m2).sort((a, b) => a - b), kg.sort((a, b) => a - b)], [[30, 35, 35], [30, 35, 35]]);
  // by a skew line: not round any more
  await edit(s, 5, 5);
  await line(s, [3, 1], [6.5, 6]);
  await finish(page);
  const parts = Object.values(await areas(page, 'Paint'));
  assert.equal(parts.length, 4);
  assert.equal(await total(s), 100);
  await page.click('#q-close');
  for (const [m2, text] of parts) assert.ok(Math.abs(parseFloat(text) - m2) < 0.006, `${text} on ${m2} m²`);
  const again = await open(null, { url: await save(page, 'thirds.html') });
  assert.deepEqual(Object.values(await areas(again.page, 'Paint')), parts);
  await again.close();
  await undo(page);
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [100, '100 kg'] });
  // cut once more, a piece's number typed over, and the note's Undo
  await edit(s, 5, 5);
  await line(s, [4, 0], [4, 10]);
  await finish(page);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(420);
  await s.clickAt([8, TOP, 5]);
  await s.type('Paint', '70');
  await page.click('#a-note button');
  assert.deepEqual(await areas(page, 'Paint'), { A1: [100, '100 kg'] });
  await s.close();
});

test('split at the zones and cut with lines: what is typed on all of it and what is typed on one zone\'s piece are each shared, and add up', async () => {
  const s = await marked('Zoned', { split: true, value: null }), { page } = s;
  // on all of it, typed while it is whole, then split
  await page.click('#a-split-these');
  await s.own('Paint', '100', { kind: 'number', unit: 'kg' });
  await page.click('#a-split-these');
  assert.deepEqual(Object.values(await areas(page, 'Paint')), [[50, '50 kg'], [50, '50 kg']]);
  // and one of its own on a zone's piece
  await page.keyboard.press('Escape');
  await page.waitForTimeout(420);
  await s.clickAt([2, TOP, 5]);
  await s.type('Paint', '30');
  await page.evaluate(() => document.activeElement?.blur());
  const was = await areas(page, 'Paint');
  assert.deepEqual(Object.values(was).map(([, kg]) => kg).sort(), ['30 kg', '50 kg']);
  assert.equal(await about(s), 80);
  await page.click('#q-close');
  // across both: 40 and 60 m² of all of it
  await edit(s, 2, 5);
  await line(s, [0, 4], [10, 4]);
  await finish(page);
  const now = Object.entries(await areas(page, 'Paint')).map(([k, v]) => [k.split(' ')[0], ...v]).sort((a, b) => b[1] - a[1] || parseFloat(a[2]) - parseFloat(b[2]));
  assert.deepEqual(now, [['A1', 30, '18 kg'], ['A1', 30, '30 kg'], ['A2', 20, '12 kg'], ['A2', 20, '20 kg']]);
  assert.equal(await about(s), 80);
  await page.click('#q-close');
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint'), was);
  await s.close();
});

/** The kg of the pieces, the smallest first. */
const kgOf = async (page) => Object.values(await areas(page, 'Paint')).map(([, t]) => (t == null ? null : parseFloat(t))).sort((a, b) => a - b);
/** All of the top 100 kg, then split at the two zones: 50 and 50. */
async function halves(name) {
  const s = await marked(name, { split: true, value: null });
  await s.page.click('#a-split-these');
  await s.own('Paint', '100', { kind: 'number', unit: 'kg' });
  await s.page.click('#a-split-these');
  await free(s.page);
  return s;
}
const free = (page) => page.evaluate(() => document.activeElement?.blur());
async function pick(s, x, z) {
  await s.page.keyboard.press('Escape');
  await s.page.waitForTimeout(420);
  await s.clickAt([x, TOP, z]);
}

test('split at the zones, one zone\'s piece taken off, then cut: by the m² that are left, the total the same; a line in the part taken off takes nothing away', async () => {
  const s = await halves('Off'), { page } = s;
  await pick(s, 8, 5);
  await page.keyboard.press('Delete');
  assert.deepEqual(await kgOf(page), [100], 'the piece left shows all of it');
  await edit(s, 2, 5);
  await line(s, [2.5, 0], [2.5, 10]);
  await finish(page);
  assert.deepEqual([Object.values(await areas(page)).map(([m2]) => m2), await kgOf(page)], [[25, 25], [50, 50]]);
  await undo(page);
  await edit(s, 2, 5);
  await line(s, [7.5, 0], [7.5, 10]);
  await finish(page);
  assert.equal(await about(s), 100);
  await s.close();
});

test('split at the zones, the line taken away or moved with a number typed on one zone\'s piece: nothing is hidden, the total stays', async () => {
  const s = await halves('Hide'), { page } = s;
  await edit(s, 2, 5);
  await line(s, [0, 4], [10, 4]);
  await finish(page);
  assert.deepEqual(await kgOf(page), [20, 20, 30, 30]);
  await pick(s, 2, 8);
  await s.type('Paint', '45');
  await free(page);
  assert.equal(await about(s), 115);
  await page.click('#q-close');
  await edit(s, 2, 8);
  await page.keyboard.press('Backspace');
  await finish(page);
  assert.deepEqual([await kgOf(page), await about(s)], [[50, 65], 115], '45 and the 20 beside it');
  await page.click('#q-close');
  await undo(page);
  assert.deepEqual(await kgOf(page), [20, 20, 30, 45]);
  await edit(s, 2, 8);
  await page.keyboard.press('Backspace');
  await line(s, [0, 6], [10, 6]);
  await finish(page);
  assert.equal(await about(s), 115);
  await s.close();
});

test('the note\'s Undo after more was done: the number typed back, or the parameter deleted; Ctrl+Z goes on with all 100 kg', async () => {
  const s = await marked('Order'), { page } = s;
  const cutIt = async () => { await edit(s, 5, 5); await line(s, [4, 0], [4, 10]); await finish(page); };
  await cutIt();
  await pick(s, 8, 5);
  await s.type('Paint', '100');
  await free(page);
  await page.click('#a-note button');
  assert.deepEqual(await areas(page, 'Paint'), { A1: [100, '100 kg'] });
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [100, '100 kg'] });
  await cutIt();
  await pick(s, 8, 5);
  page.once('dialog', (d) => d.accept());
  await page.click('#panel [data-own-act="manage"]');
  await page.click('#panel [data-own-act="delete"]');
  await page.click('#a-note button');
  await free(page);
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [100, '100 kg'] });
  assert.equal(await total(s), 100);
  await s.close();
});

test('a shape cut in two shares its number; moved or made bigger it keeps it; a new one beside it has none', async () => {
  const s = await open([boxes('Shape', SLAB)], { viewport: { width: 1500, height: 900 } }), { page } = s;
  await s.look([0, 0, 0], [10, 2, 10]);
  await s.card('areas');
  await page.click('#a-draw');
  await s.clickAt([5, TOP, 5]);
  await page.waitForTimeout(420);
  await s.clickAt([1, TOP, 1]);
  await s.clickAt([5, TOP, 6]);
  await finish(page);
  await page.waitForTimeout(420);
  await s.clickAt([3, TOP, 3]);
  await s.own('Paint', '80', { kind: 'number', unit: 'kg' });
  await page.evaluate(() => document.activeElement?.blur());
  assert.deepEqual(await areas(page, 'Paint'), { A1: [20, '80 kg'] });
  // cut in two, and another shape beside it
  await edit(s, 3, 3);
  await line(s, [1, 2], [5, 2]);
  await page.click('#z-form [data-tool="rect"]');
  await page.waitForTimeout(420);
  await s.clickAt([7, TOP, 1]);
  await s.clickAt([9, TOP, 3]);
  await finish(page);
  assert.deepEqual(Object.values(await areas(page, 'Paint')).sort((a, b) => b[0] - a[0] || (b[1] ?? '').length - (a[1] ?? '').length), [[16, '64 kg'], [4, '16 kg'], [4, null]]);
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [20, '80 kg'] });
  // drawn anew, bigger, over its place
  await edit(s, 3, 3);
  await page.keyboard.press('Backspace');
  await page.click('#z-form [data-tool="rect"]');
  await page.waitForTimeout(420);
  await s.clickAt([1, TOP, 1]);
  await s.clickAt([7, TOP, 8]);
  await finish(page);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [42, '80 kg'] });
  await s.close();
});
