// A full face in place of its parts (areapanel.js; in Node: fullface.test.mjs): it takes only the m² it marks itself, others keep the rest. The Area
// that goes on, or the new one, has the sum of their own numbers (handedOn), so that Quantities say the same before, after and after Undo; what does not add up (a text,
// a date, a price, a percentage) is that of the Area that goes on, or of the biggest part. A slab's top, 10 x 10 m, with
// low walls across it.
//   node build.mjs && node --test test/fullface-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open, save } = pages('fullface');
before(up);
after(down);

const TOP = 2;   // m: the height of the slab's top
const slab = (id = 1, x = 0) => ({ id, name: `slab ${id}`, category: 'Floors', at: [x, 0, 0], size: [10, TOP, 10] });
/** A wall across the slab's top, from x on, 0.2 m thick. */
const wall = (id, x) => ({ id, name: `wall ${id}`, at: [x, TOP, 0], size: [0.2, 0.3, 10] });
const TWO = [slab(), wall(2, 5.8)];                 // parts of 58 and 40 m²
const THREE = [slab(), wall(2, 3), wall(3, 6)];     // of 30, 28 and 38

/** The Areas: name (and Zone) -> [m², the own value of each of these parameters]. */
const areas = (page, ...names) => page.evaluate((n) => Object.fromEntries(window.viewer.areas().map((a) => [`${a.id}${a.split ? ` ${a.zone || '-'}` : ''}`, [Math.round(a.net * 100) / 100, ...n.map((x) => a.own[x] ?? null)]])), names);
const undo = (page) => page.keyboard.press('Control+z');
const free = (page) => page.evaluate(() => document.activeElement?.blur());
const note = (page) => page.textContent('#a-note');
const total = async (s, name = 'Paint') => { const n = (await s.table(['Category'], [name], 'all')).at(-1)[1]; await s.page.click('#q-close'); return typeof n === 'number' ? Math.round(1000 * n) / 1000 : n; };
/** The page with these elements and the Areas card open, a click marking the part of a face Elements leave. */
async function start(name, els) {
  const s = await open([boxes(name, els)], { viewport: { width: 1500, height: 900 } });
  await s.look([0, 0, 0], [els.some((e) => e.at[0] > 10) ? 24 : 10, TOP, 10]);
  await s.card('areas');
  await s.page.click('#a-by [data-by="elements"]');
  return s;
}
/** A click on the slab's top at [x, z]. */
async function at(s, x, z = 5) {
  await s.page.waitForTimeout(420);
  await s.clickAt([x, TOP, z]);
}
/** The Area there selected. */
async function pick(s, x, z = 5) {
  await free(s.page);
  await s.page.keyboard.press('Escape');
  await at(s, x, z);
}
/** That one's Paint typed, in kg (made with it, the first time), and what else is given: name -> text. */
async function paint(s, x, kg, more = {}, z = 5) {
  await pick(s, x, z);
  for (const [name, text] of Object.entries({ Paint: kg, ...more })) {
    if (await s.page.locator(`.own tr[data-name="${name}"]`).count()) await s.type(name, text);
    else await s.own(name, text, { Paint: { kind: 'number', unit: 'kg' }, Primer: { kind: 'number', unit: 'm³' }, Price: { kind: 'number', unit: '€' }, Waste: { kind: 'number', unit: '%' }, Pour: { kind: 'date' } }[name] ?? {});
  }
  await free(s.page);
}
const full = (s) => s.page.click('#panel [data-area-act="full"]');
/** Two Zones over the slab's top, from 0 to 5 m along z and from there to 10. */
async function zones(s) {
  await s.card('zones');
  await s.page.click('#z-sketch');
  await at(s, 9, 9);
  await s.page.click('#z-form [data-tool="line"]');
  await at(s, 0, 5);
  await at(s, 10, 5);
  await s.page.keyboard.press('Enter');
  await s.page.click('#z-form [data-za="finish"]');
  await s.settled();
  await s.card('areas');
}
const kgOf = (list) => Object.values(list).map(([, t]) => (t == null ? null : Math.round(1000 * parseFloat(t)) / 1000)).sort((a, b) => a - b);

test('Full face in the details: 60 and 40 kg become 100, m³ too; a text, a date, a price and a percentage stay; Quantities the same before, after, after Undo and done again', async () => {
  const s = await start('Two', TWO), { page } = s, names = ['Paint', 'Primer', 'Status', 'Pour', 'Price', 'Waste'];
  await at(s, 2);
  await at(s, 8);
  await paint(s, 2, '60', { Status: 'done', Pour: '24.12.2026', Price: '12.5', Waste: '10' });
  await paint(s, 8, '40', { Primer: '0.5', Status: 'open', Pour: '3.1.2027', Price: '14', Waste: '5' });
  const was = { A1: [58, '60 kg', null, 'done', '2026-12-24', '12.5 €', '10 %'], A2: [40, '40 kg', '0.5 m³', 'open', '2027-01-03', '14 €', '5 %'] };
  const now = { A1: [100, '100 kg', '0.5 m³', 'done', '2026-12-24', '12.5 €', '10 %'] };
  assert.deepEqual(await areas(page, ...names), was);
  const sums = async () => [await total(s), await total(s, 'Primer')];
  assert.deepEqual(await sums(), [100, 0.5]);
  await pick(s, 2);
  await full(s);
  assert.equal(await note(page), 'A1 is the full face; A2, a piece of it, removed. Undo');
  assert.deepEqual(await areas(page, ...names), now);
  assert.equal(await page.inputValue('.own tr[data-name="Paint"] .own-in'), '100', 'in the details at once');
  assert.deepEqual(await sums(), [100, 0.5]);
  await undo(page);
  assert.deepEqual(await areas(page, ...names), was);
  assert.deepEqual(await sums(), [100, 0.5]);
  await pick(s, 8);
  await full(s);
  assert.deepEqual(await areas(page, ...names), { A2: [100, '100 kg', ...was.A2.slice(2)] }, 'the other one goes on');
  assert.deepEqual(await sums(), [100, 0.5]);
  await s.close();
});

test('three parts, one without the number, and a number none of them has: the sum of the two, and empty, not 0; Save file opened again has it', async () => {
  const s = await start('Three', THREE), { page } = s;
  for (const x of [1.5, 4.5, 8]) await at(s, x);
  await paint(s, 1.5, '12.5', { Primer: '1' });
  await paint(s, 8, '7.25');
  await pick(s, 1.5);
  await s.type('Primer', '');
  await pick(s, 4.5);
  await full(s);
  assert.deepEqual(await areas(page, 'Paint', 'Primer'), { A2: [100, '19.75 kg', null] });
  assert.equal(await total(s), 19.75);
  const again = await open(null, { url: await save(page, 'three.html') });
  assert.deepEqual(await areas(again.page, 'Paint', 'Primer'), { A2: [100, '19.75 kg', null] });
  assert.equal(await total(again), 19.75);
  await again.close();
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [30, '12.5 kg'], A2: [28, null], A3: [38, '7.25 kg'] });
  await s.close();
});

test('only one of the parts has the number: the full face has that number, to the last digit', async () => {
  const s = await start('One', TWO), { page } = s;
  await at(s, 2);
  await at(s, 8);
  await paint(s, 8, '41.2345678');
  await pick(s, 2);
  await full(s);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [100, '41.2345678 kg'] });
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [58, null], A2: [40, '41.2345678 kg'] });
  await s.close();
});

test('a click with the switch on Full face: the new Area has the sum of the parts there, and the rest from the biggest', async () => {
  const s = await start('Click', THREE), { page } = s, names = ['Paint', 'Status', 'Price', 'Pour'];
  await at(s, 1.5);
  await at(s, 8);
  await paint(s, 1.5, '60', { Status: 'small', Price: '10', Pour: '24.12.2026' });
  await paint(s, 8, '40', { Status: 'big', Price: '20' });
  const was = { A1: [30, '60 kg', 'small', '10 €', '2026-12-24'], A2: [38, '40 kg', 'big', '20 €', null] };
  assert.deepEqual(await areas(page, ...names), was);
  await page.click('#a-by button:not([data-by="elements"])');
  await at(s, 4.5);
  assert.match(await note(page), /^Marked A3, Formwork, instead of A1 and A2: 100\.00 m²/);
  assert.deepEqual(await areas(page, ...names), { A3: [100, '100 kg', 'big', '20 €', null] });
  assert.equal(await total(s), 100);
  await undo(page);
  assert.deepEqual(await areas(page, ...names), was);
  assert.equal(await total(s), 100);
  await s.close();
});

test('"Mark the full face" in the note, where a hidden wall covers it: the same', async () => {
  const s = await start('Covered', TWO), { page } = s;
  await at(s, 2);
  await at(s, 8);
  await paint(s, 2, '60', { Status: 'big' });
  await paint(s, 8, '40', { Status: 'small' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(420);
  await s.clickAt([5.9, TOP + 0.3, 5]);
  await page.click('#pick [data-act="hide"]');
  await page.click('#a-mark');
  await at(s, 5.9);
  assert.match(await note(page), /covers the face there\. Mark the full face$/);
  await page.click('#a-note button');
  assert.deepEqual(await areas(page, 'Paint', 'Status'), { A3: [100, '100 kg', 'big'] });
  assert.equal(await total(s), 100);
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint', 'Status'), { A1: [58, '60 kg', 'big'], A2: [40, '40 kg', 'small'] });
  await s.close();
});

test('parts of another type on the face stay as they are, and so do shapes drawn on it', async () => {
  const s = await start('Types', TWO), { page } = s;
  await at(s, 2);
  await at(s, 8);
  await page.check('#a-types li[data-id="t2"] .a-use');
  await at(s, 2);
  await at(s, 8);
  // (the type marked last is the one a click takes)
  await paint(s, 2, '7');
  await paint(s, 8, '5');
  await page.click('#a-types li[data-id="t2"] [data-aa="show"]');
  await paint(s, 2, '60');
  await paint(s, 8, '40');
  await full(s);
  await page.click('#a-types li[data-id="t2"] [data-aa="show"]');
  assert.deepEqual(await areas(page, 'Paint'), { A2: [100, '100 kg'], A3: [58, '7 kg'], A4: [40, '5 kg'] });
  assert.equal(await total(s), 112);
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [58, '60 kg'], A2: [40, '40 kg'], A3: [58, '7 kg'], A4: [40, '5 kg'] });
  await s.close();
});

test('shapes drawn: Full face for one leaves the other and its number, and so does a click on the rest of the face', async () => {
  const s = await start('Shapes', TWO), { page } = s;
  const shape = async ([x0, z0], [x1, z1]) => {
    await page.click('#a-draw');
    await at(s, 5, 9);
    await at(s, x0, z0);
    await at(s, x1, z1);
    await page.click('#z-form [data-za="finish"]');
  };
  await shape([1, 1], [3, 3]);
  await shape([1, 5], [4, 7]);
  await paint(s, 2, '8', {}, 2);
  await paint(s, 2, '9', {}, 6);
  const was = { A1: [4, '8 kg'], A2: [6, '9 kg'] };
  assert.deepEqual(await areas(page, 'Paint'), was);
  await full(s);
  assert.deepEqual(await areas(page, 'Paint'), was);
  assert.equal(await total(s), 17);
  await undo(page);
  // the rest of that part of the face: beside the shapes
  await page.click('#a-by button:not([data-by="elements"])');
  if (await page.getAttribute('#a-mark', 'aria-pressed') !== 'true') await page.click('#a-mark');
  await at(s, 5, 9);
  const now = await areas(page, 'Paint');
  assert.deepEqual([now.A1, now.A2, now.A3[1]], [was.A1, was.A2, null]);
  assert.equal(await total(s), 17);
  await s.close();
});

test('a shape in another part, taken in by Full face for a part: its number is in the sum', async () => {
  const s = await start('ShapeIn', TWO), { page } = s;
  await at(s, 2);
  await page.click('#a-draw');
  await at(s, 8, 9);
  await at(s, 7, 1);
  await at(s, 9, 4);
  await page.click('#z-form [data-za="finish"]');
  await paint(s, 2, '60');
  await paint(s, 8, '6', {}, 2);
  assert.equal(await total(s), 66);
  await pick(s, 2);
  await full(s);
  assert.deepEqual(await areas(page, 'Paint'), { A1: [100, '66 kg'] });
  assert.equal(await total(s), 66);
  await s.close();
});

test('split at the zones, a number of its own in one zone: each zone has what its pieces had, the total stays; whole numbers stay on all of the Area', async () => {
  const s = await start('Zones', TWO), { page } = s;
  await zones(s);
  await page.click('#a-split');
  await at(s, 2);
  await at(s, 8);
  // the numbers on all of each, then split
  for (const [x, kg] of [[2, '60'], [8, '40']]) {
    await pick(s, x);
    await page.click('#a-split-these');
    await paint(s, x, kg);
    await page.click('#a-split-these');
  }
  assert.deepEqual(kgOf(await areas(page, 'Paint')), [20, 20, 30, 30]);
  // without one of its own: 100 on all of it, by m² in the zones
  await full(s);
  assert.deepEqual(await areas(page, 'Paint').then((x) => Object.values(x)), [[50, '50 kg'], [50, '50 kg']]);
  assert.equal(await total(s), 100);
  await undo(page);
  assert.deepEqual(kgOf(await areas(page, 'Paint')), [20, 20, 30, 30]);
  // with one
  await paint(s, 2, '45', {}, 2);
  const was = await areas(page, 'Paint');
  assert.deepEqual([kgOf(was), await total(s)], [[20, 20, 30, 45], 115]);
  await pick(s, 8, 2);
  await full(s);
  assert.deepEqual([kgOf(await areas(page, 'Paint')), await total(s)], [[50, 65], 115]);
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint'), was);
  assert.equal(await total(s), 115);
  // into one that is not split
  await pick(s, 8);
  await page.click('#a-split-these');
  assert.equal(await total(s), 115);
  await pick(s, 8);
  await full(s);
  assert.deepEqual([await areas(page, 'Paint'), await total(s)], [{ A2: [100, '115 kg'] }, 115]);
  await undo(page);
  // and one that is not split into one that is
  await pick(s, 2, 8);
  await full(s);
  assert.deepEqual([Object.keys(await areas(page)).length, await total(s)], [2, 115]);
  const again = await open(null, { url: await save(page, 'zones.html') });
  assert.equal(await total(again), 115);
  await again.close();
  await s.close();
});

test('split at the zones, a zone taken off on the one that goes on, or a number left in a zone it is not in now: the total stays', async () => {
  const s = await start('Off', TWO), { page } = s;
  await zones(s);
  await page.click('#a-split');
  await at(s, 2);
  await at(s, 8);
  await paint(s, 2, '10', {}, 2);
  await paint(s, 2, '20', {}, 8);
  await paint(s, 8, '30', {}, 2);
  await paint(s, 8, '40', {}, 8);
  await pick(s, 2, 8);
  await page.keyboard.press('Delete');
  assert.deepEqual([kgOf(await areas(page, 'Paint')), await total(s)], [[10, 30, 40], 80]);
  await pick(s, 2, 2);
  await full(s);
  assert.match(await note(page), /^A1 is the full face; A2 keeps its piece in /);
  assert.deepEqual([kgOf(await areas(page, 'Paint')), await total(s)], [[40, 40], 80], 'the 10 and 30 of its zone; the 40 of the zone taken off stay where they are');
  await undo(page);
  assert.equal(await total(s), 80);
  // the one with nothing taken off goes on: the 20 that did not count still do not
  await pick(s, 8, 2);
  await full(s);
  assert.deepEqual([kgOf(await areas(page, 'Paint')), await total(s)], [[40, 40], 80]);
  await s.close();
});

test('a click for all of the element’s face instead of Areas on its Parts: whole, the sum; split at the zones, each zone the sum of those on its Part', async () => {
  const s = await start('Parts', THREE), { page } = s;
  await zones(s);
  // two on the Part of one zone, one on the other's
  await at(s, 1.5, 2);
  await at(s, 8, 2);
  await at(s, 8, 8);
  await paint(s, 1.5, '10', { Status: 'small' }, 2);
  await paint(s, 8, '20', { Status: 'big' }, 2);
  await paint(s, 8, '40', { Status: 'other' }, 8);
  const was = await areas(page, 'Paint', 'Status');
  assert.deepEqual(was, { A1: [15, '10 kg', 'small'], A2: [19, '20 kg', 'big'], A3: [19, '40 kg', 'other'] });
  assert.equal(await total(s), 70);
  await page.click('#a-by button:not([data-by="elements"])');
  await page.click('#a-split');
  await at(s, 4.5, 2);
  const now = Object.values(await areas(page, 'Paint', 'Status')).sort((a, b) => parseFloat(a[1]) - parseFloat(b[1]));
  assert.deepEqual(now, [[50, '30 kg', 'big'], [50, '40 kg', 'other']]);
  assert.equal(await total(s), 70);
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint', 'Status'), was);
  assert.equal(await total(s), 70);
  await s.close();
});

test('Full face for one marked before another on a Part of the element, which has nothing left then: it has that one’s number', async () => {
  const s = await start('Squeezed', TWO), { page } = s;
  await zones(s);
  await page.click('#a-split');
  await at(s, 2, 2);
  await page.click('#a-split');
  await at(s, 8, 2);
  await paint(s, 2, '3.8', {}, 2);
  await paint(s, 8, '15.94', {}, 2);
  const was = await areas(page, 'Paint');
  assert.deepEqual([kgOf(was), await total(s)], [[null, 3.8, 15.94], 19.74]);
  await pick(s, 2, 2);
  await full(s);
  assert.equal(await note(page), 'A1 is the full face. Undo');
  assert.deepEqual([kgOf(await areas(page, 'Paint')), await total(s)], [[null, 19.74], 19.74]);
  await undo(page);
  assert.deepEqual([await areas(page, 'Paint'), await total(s)], [was, 19.74]);
  // the one on the Part goes on: marked after the other, it leaves it what it has
  await pick(s, 8, 2);
  await full(s);
  assert.deepEqual([kgOf(await areas(page, 'Paint')), await total(s)], [[null, 3.8, 15.94], 19.74]);
  await s.close();
});

test('Full face for one on a Part, and one split at the zones loses only its piece there: the number typed on that piece goes along', async () => {
  const s = await start('Piece', TWO), { page } = s;
  await zones(s);
  await at(s, 8, 2);
  await page.click('#a-split');
  await at(s, 2, 2);
  await paint(s, 8, '10', {}, 2);
  await paint(s, 2, '7.81', {}, 2);
  await paint(s, 2, '2', {}, 8);
  const was = await areas(page, 'Paint');
  assert.deepEqual([kgOf(was), await total(s)], [[2, 7.81, 10], 19.81]);
  await pick(s, 8, 2);
  await full(s);
  assert.deepEqual([kgOf(await areas(page, 'Paint')), await total(s)], [[2, 17.81], 19.81]);
  await undo(page);
  assert.deepEqual([await areas(page, 'Paint'), await total(s)], [was, 19.81]);
  await s.close();
});

/** All Areas' m² added up, as Quantities have it. */
const net = async (s) => { const n = (await s.table(['Category'], ['Net area'], 'all')).at(-1)[1]; await s.page.click('#q-close'); return Math.round(100 * n) / 100; };
const FULL = '#a-by button:not([data-by="elements"])';

test('a click with Full face where an Area split at the zones divides the face: the Area on the other side stays; 63 m² in Quantities, not 44', async () => {
  const s = await start('Sides', THREE), { page } = s;
  await zones(s);
  await page.click('#a-split');
  await at(s, 4.5);
  await page.click('#a-split');
  await at(s, 8, 2);
  await paint(s, 8, '19', {}, 2);
  const was = await areas(page, 'Paint');
  assert.deepEqual([Object.values(was).map((x) => x[0]).sort((a, b) => a - b), await net(s)], [[14, 14, 19], 47]);
  await page.click('#a-mark');
  await page.click(FULL);
  await at(s, 1.5, 2);
  assert.equal(await note(page), 'Marked A3, Formwork: 16.00 m². Undo');
  assert.deepEqual([await areas(page, 'Paint'), await net(s), await total(s)], [{ ...was, A3: [16, null] }, 63, 19]);
  await undo(page);
  assert.deepEqual([await areas(page, 'Paint'), await net(s)], [was, 47]);
  await s.close();
});

test('Full face for one with its piece in a zone taken off: the other Area keeps its piece there, the note says which; 69 m² in Quantities, not 50; Undo, and Save file opened again', async () => {
  const s = await start('Kept', THREE), { page } = s;
  await zones(s);
  await page.click('#a-split');
  await at(s, 1.5, 2);
  await at(s, 8, 2);
  // 38 kg on all of the second one
  await pick(s, 8, 2);
  await page.click('#a-split-these');
  await paint(s, 8, '38', {}, 2);
  await page.click('#a-split-these');
  await pick(s, 1.5, 8);
  await page.keyboard.press('Delete');
  const was = await areas(page, 'Paint');
  assert.deepEqual([Object.values(was).map((x) => x[0]).sort((a, b) => a - b), await net(s), await total(s)], [[15, 19, 19], 53, 38]);
  const zone = Object.keys(was).find((k) => k.startsWith('A1')).slice(3), other = Object.keys(was).find((k) => k.startsWith('A2') && !k.endsWith(zone)).slice(3);
  await pick(s, 1.5, 2);
  await full(s);
  assert.equal(await note(page), `A1 is the full face; A2 keeps its piece in ${other}. Undo`);
  const now = { [`A1 ${zone}`]: [50, '19 kg'], [`A2 ${other}`]: [19, '19 kg'] };
  assert.deepEqual([await areas(page, 'Paint'), await net(s), await total(s)], [now, 69, 38]);
  const again = await open(null, { url: await save(page, 'kept.html') });
  assert.deepEqual([await areas(again.page, 'Paint'), await net(again), await total(again)], [now, 69, 38]);
  await again.close();
  // marking: a click on the piece kept takes that one off, not the full face's back
  await s.card('areas');
  if (await page.getAttribute('#a-mark', 'aria-pressed') !== 'true') await page.click('#a-mark');
  await at(s, 8, 8);
  assert.equal(await note(page), 'Removed A2, Formwork. Undo');
  await undo(page);
  await undo(page);
  assert.deepEqual([await areas(page, 'Paint'), await net(s), await total(s)], [was, 53, 38]);
  await s.close();
});

test('"Mark the full face" in the note where another Area divides the face: only that side, the other Area stays', async () => {
  const s = await start('CoveredSide', THREE), { page } = s;
  await zones(s);
  await page.click('#a-split');
  await at(s, 4.5);
  await page.click('#a-split');
  await at(s, 8, 2);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(420);
  await s.clickAt([3.1, TOP + 0.3, 2]);
  await page.click('#pick [data-act="hide"]');
  await page.click('#a-mark');
  await at(s, 3.1, 2);
  assert.match(await note(page), /covers the face there\. Mark the full face$/);
  await page.click('#a-note button');
  assert.equal(await note(page), 'Marked A3, Formwork: 16.00 m². Undo');
  assert.equal(await net(s), 63);
  await s.close();
});

test('several faces at once: each full face has the sum of its own parts', async () => {
  const s = await start('Several', [slab(1), wall(2, 5.8), slab(3, 14), wall(4, 17)]), { page } = s;
  for (const x of [2, 8, 15, 20]) await at(s, x);
  for (const [x, kg] of [[2, '1'], [8, '2'], [15, '4'], [20, '8']]) await paint(s, x, kg);
  await page.click('#a-types li[data-id="t1"] [data-aa="select"]');
  await full(s);
  assert.deepEqual(Object.values(await areas(page, 'Paint')), [[100, '3 kg'], [100, '12 kg']]);
  assert.equal(await total(s), 15);
  await undo(page);
  assert.deepEqual(kgOf(await areas(page, 'Paint')), [1, 2, 4, 8]);
  await s.close();
});

test('the note’s Undo after the sum was typed over: each part has its own number again, and Ctrl+Z goes on from there', async () => {
  const s = await start('Later', TWO), { page } = s;
  await at(s, 2);
  await at(s, 8);
  await paint(s, 2, '60');
  await paint(s, 8, '40');
  await pick(s, 2);
  await full(s);
  await s.type('Paint', '120');
  await free(page);
  await page.click('#a-note button');
  const was = { A1: [58, '60 kg'], A2: [40, '40 kg'] };
  assert.deepEqual(await areas(page, 'Paint'), was);
  assert.equal(await total(s), 100);
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint'), was);
  await undo(page);
  assert.deepEqual(await areas(page, 'Paint'), { ...was, A2: [40, null] });
  await s.close();
});
