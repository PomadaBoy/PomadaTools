// The same thing said in two places of the page is said alike: how many the filter finds, in the Filter
// panel and in the top bar; a Zone's Values staying open while units, Densities and Zones change, with
// the new ones in them; a number of the type, shared by a Part, marked as the Element's own numbers are.
//   node build.mjs && node --test test/same-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open } = pages('same');
before(up);
after(down);

// two walls a zone up to 1.5 m cuts in half (9 and 3.6 m³), a block of 2 m³ wholly in it
const PARTS = [{ id: 1, name: 'WallA', at: [0, 0, 0], size: [10, 3, 0.3] }, { id: 2, name: 'WallB', at: [0, 0, 5], size: [4, 3, 0.3] }, { id: 3, name: 'Low', category: 'Floors', at: [0, 0, 10], size: [2, 1, 1] }];

// ---------- how many the filter finds ----------
/** What the Filter panel says, and what the top bar says of the filter: ['2 of 4 elements and parts', '2 of 4']. */
const counts = (page) => page.evaluate(() => [document.querySelector('#f-count').textContent, document.querySelector('#vis-text').textContent.match(/Filter: (\d+ of \d+)/)?.[1] ?? null]);
/** Both say n of all, of these words. */
async function finds(page, n, all, words, msg = words) { assert.deepEqual(await counts(page), [`${n} of ${all} ${words}`, `${n} of ${all}`], msg); }
/** The keys of all that matches the filter, in the scene or not. */
const matching = (page) => page.evaluate(() => [...window.viewer.elements(), ...window.viewer.parts(), ...window.viewer.areas()].filter((e) => e.match).map((e) => e.key).sort());
/** + Add rule, its parameter, operator and value. */
async function rule(page, name, op, value) {
  await page.click('#f-add');
  await page.fill('#f-rules .rule .r-name', name);
  await page.selectOption('#f-rules .rule .r-op', op);
  await page.fill('#f-rules .rule .r-val', value);
  await page.press('#f-rules .rule .r-val', 'Enter');
}
async function search(page, text) { await page.fill('#f-search', text); await page.press('#f-search', 'Enter'); }
/** A zone's tick taken out in the filter's Zone facet ('(none)': what is in no zone). */
async function untick(page, zone) {
  const facet = '#f-facets [data-facet="zone"]';
  if (!(await page.isVisible(`${facet} input`))) await page.click(`${facet} summary`);
  await page.uncheck(`${facet} input[value="${zone}"]`);
}
const show = async (s, mode) => { await s.card('zones'); await s.page.click(`#z-show [data-show="${mode}"]`); };

test('the top bar and the Filter panel count alike: without zones, and with them the parts in place of the elements that are cut', async () => {
  const s = await open([boxes('Counts', PARTS)]), { page } = s;
  await s.card('filter');
  await search(page, 'WallA');
  await finds(page, 1, 3, 'elements', 'without zones');
  await search(page, '');
  assert.deepEqual(await counts(page), ['3 elements', null], 'no filter: nothing of it in the top bar');

  await s.heights(0, 1.5);
  await s.card('filter');
  await untick(page, '(none)');
  const found = ['m1/u-1~z1', 'm1/u-2~z1', 'm1/u-3'];
  await finds(page, 3, 5, 'elements and parts', 'Show Parts');
  assert.deepEqual(await matching(page), found);
  await show(s, 'both');
  await finds(page, 3, 7, 'elements and parts', 'Show Both');
  await show(s, 'original');
  await finds(page, 1, 3, 'elements', 'Show Original');
  assert.deepEqual(await matching(page), found, 'what matches is the same whatever is shown');
  await show(s, 'parts');

  // the zones changed while the filter is on: one more cuts the walls into three, then there are none
  await s.heights(1.5, 2);
  await finds(page, 5, 7, 'elements and parts', 'two zones');
  page.once('dialog', (d) => d.accept());
  await page.click('#z-clear');
  await s.settled();
  assert.deepEqual(await counts(page), ['3 elements', null], 'no zones: nothing is unticked any more');
  await s.close();
});

test('the top bar and the Filter panel count alike: only elements that are cut, 2 of 4 and not 0 of 2', async () => {
  const s = await open([boxes('Halves', PARTS.slice(0, 2))]), { page } = s;
  await s.heights(0, 1.5);
  await s.card('filter');
  await untick(page, '(none)');
  await finds(page, 2, 4, 'elements and parts');
  await s.close();
});

test('the top bar and the Filter panel count alike with areas: whole, split at the zones, their type switched off', async () => {
  const s = await open([boxes('Faces', PARTS)]), { page } = s;
  await s.card('areas');
  await s.look([0, 0, 0], [10, 3, 11]);
  await s.clickAt([5, 2.5, 0.3]);
  await page.waitForFunction(() => window.viewer.areas().length === 1);
  await s.settled();
  await s.card('filter');
  await search(page, 'WallA');
  await finds(page, 2, 4, 'elements and areas', 'the wall and the area on it');

  await search(page, '');   // (a zone divides what is shown)
  await s.heights(0, 1.5);
  await s.card('areas');
  await page.keyboard.press('Escape');   // clicks select again
  await s.clickAt([5, 2.5, 0.3]);
  await page.click('#a-split-these');
  await page.waitForFunction(() => window.viewer.areas().length === 2);
  await page.keyboard.press('Escape');
  await s.settled();
  await s.card('filter');
  await untick(page, '(none)');
  await finds(page, 4, 7, 'elements, parts and areas', 'three in Zone 1, and the area\'s piece there');
  await show(s, 'original');
  await finds(page, 2, 5, 'elements and areas', 'Show Original');
  await show(s, 'both');
  await finds(page, 4, 9, 'elements, parts and areas', 'Show Both');

  // Formwork switched off: its areas are not in the scene
  await s.card('areas');
  await page.click('#a-types li:first-child [data-aa="show"]');
  await s.settled();
  await finds(page, 3, 7, 'elements, parts and areas', 'its type off');
  await s.close();
});

// ---------- a Zone's Values stay open ----------
const unit = async (page, kind, to) => {
  if (await page.isHidden('#settings')) await page.click('#settings-toggle');
  await page.selectOption(`#set-units select[data-kind="${kind}"][data-what="unit"]`, to);
};
const density = async (page, name, kg) => {
  if (await page.isHidden('#settings')) await page.click('#settings-toggle');
  if (!(await page.isVisible('#dens-list'))) await page.click('#densities summary');
  const f = page.locator(`#dens-list li[data-m="${name}"] input`);
  await f.fill(kg);
  await f.press('Enter');
};
/** The details panel: { chip, name, what: the zone in words, Volume, Mass }. */
const details = (page) => page.evaluate(() => {
  const at = (q) => document.querySelector(`#panel ${q}`)?.textContent ?? null;
  return { chip: at('.chip'), name: at('h2'), what: at('.z-panel-what'), volume: at('.z-in tr[data-t="Volume"] td'), mass: at('.z-in tr[data-t="Mass"] td') };
});
/** The Values of a zone opened, whatever is selected. */
async function openValues(s, name) {
  await s.card('zones');
  await s.page.click(`#z-list [aria-label="Values of ${name}"]`);
  assert.deepEqual([(await details(s.page)).chip, (await details(s.page)).name], ['Zone', name]);
}
/** What is selected: the keys of the parts and areas, else the IDs of the elements. */
const selected = (page) => page.evaluate(() => {
  const keys = [...window.viewer.parts(), ...window.viewer.areas()].filter((e) => e.selected).map((e) => e.key);
  return keys.length ? keys : window.viewer.state().selection.map(String);
});
async function pick(s, name) {
  await s.card('filter');
  await s.page.locator('#f-list button', { hasText: name }).first().click();
}

test('a zone\'s Values stay open, an element selected: a unit and a density changed, any zone renamed or moved, Undo; the new ones are in them at once', async () => {
  const s = await open([boxes('Stay', PARTS)]), { page } = s;
  await s.heights(0, 1.5);
  await s.heights(1.5, 2);
  await pick(s, 'Low');
  await openValues(s, 'Zone 1');
  const first = { chip: 'Zone', name: 'Zone 1', what: 'Heights 0.000 to 1.500 m.', volume: '8.3 m³', mass: '20750 kg' };
  assert.deepEqual(await details(page), first);

  await unit(page, 'length', 'mm');
  assert.deepEqual(await details(page), { ...first, what: 'Heights 0 to 1500 mm.' }, 'a length');
  await unit(page, 'volume', 'dm³');
  await unit(page, 'weight', 't');
  const now = { ...first, what: 'Heights 0 to 1500 mm.', volume: '8300 dm³', mass: '20.75 t' };
  assert.deepEqual(await details(page), now, 'a volume and a weight');
  await density(page, 'Concrete', '2000');
  assert.deepEqual(await details(page), { ...now, mass: '16.6 t' }, 'a density');
  await page.click('#set-reset');
  const m = { ...first, mass: '16600 kg' };
  assert.deepEqual(await details(page), m, 'the units as they were');
  await page.click('#settings-toggle');

  await s.rename('Zone 2', 'Pour 2');
  assert.deepEqual(await details(page), m, 'another zone renamed');
  await s.rename('Zone 1', 'Pour 1');
  assert.deepEqual(await details(page), { ...m, name: 'Pour 1' });
  await page.click('#z-list [aria-label="Move Pour 1 down"]');
  await s.settled();
  assert.deepEqual(await details(page), { ...m, name: 'Pour 1' }, 'moved in the list');
  await page.keyboard.press('Control+z');
  await s.settled();
  await page.keyboard.press('Control+z');
  await s.settled();
  assert.deepEqual(await details(page), m, 'and its name taken back');
  assert.deepEqual(await selected(page), ['3'], 'the element is selected all along');

  // closed: the element's details, in their place again
  await page.click('#close');
  assert.deepEqual([(await details(page)).chip, (await details(page)).name], ['Floors', 'Low']);
  // and those are written again as before
  await unit(page, 'volume', 'dm³');
  assert.match(await page.textContent('#panel tr[data-f="Volume (m³)"] .val'), /^2000 dm³/);
  await page.click('#settings-toggle');
  // the zone whose Values are open removed: there is nothing to show of it
  await openValues(s, 'Zone 1');
  await page.click('#z-list [aria-label="Remove Zone 1"]');
  await s.settled();
  assert.equal((await details(page)).name, 'Low');
  await s.close();
});

test('a zone\'s Values stay open when what is selected goes: a part, an area\'s piece the zones no longer make once one is moved; one the filter leaves out after a density', async () => {
  const s = await open([boxes('Goes', PARTS)]), { page } = s;
  // Zone 2 lies in Zone 1: only over it in the list it has anything
  await s.heights(0, 1.5);
  await s.heights(0.5, 1);
  await s.card('areas');
  await page.click('#a-split');
  await s.look([0, 0, 0], [10, 3, 11]);
  await s.clickAt([5, 2.5, 0.3]);
  await page.waitForFunction(() => window.viewer.areas().length === 2);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await s.settled();
  const move = async (way) => { await s.card('zones'); await page.click(`#z-list [aria-label="Move Zone 2 ${way}"]`); await s.settled(); };
  for (const [what, at] of [['a part', null], ['a piece of an area', [5, 0.75, 0.3]]]) {
    await move('up');
    if (at) { await s.look([0, 0, 0], [10, 3, 11]); await page.waitForTimeout(420); await s.clickAt(at); } else await pick(s, 'WallA · Zone 2');
    const [key] = await selected(page);
    assert.ok(at ? await page.evaluate((k) => window.viewer.areas().find((a) => a.key === k)?.zone === 'Zone 2', key) : key === 'm1/u-1~z2', `${what} is selected: ${key}`);
    await openValues(s, 'Zone 1');
    assert.equal((await details(page)).volume, '5.2 m³', 'without what is in Zone 2');
    await move('down');
    assert.deepEqual(await selected(page), [], `${what} is no longer there`);
    assert.deepEqual([(await details(page)).name, (await details(page)).volume], ['Zone 1', '8.3 m³'], what);
    assert.ok(await page.isVisible('#panel'));
    // closed: no details at all, and the page is laid out for none
    if (at) await page.click('#close');
    else { await page.click('#z-list [aria-label="Remove Zone 1"]'); await s.settled(); }
    assert.deepEqual([await page.isVisible('#panel'), await page.evaluate(() => document.body.classList.contains('inspecting'))], [false, false], `${what}: closed`);
    if (!at) { await page.keyboard.press('Control+z'); await s.settled(); }
  }

  // a filter on the mass: with a density typed the selected one is left out, and no longer selected
  await s.card('filter');
  await rule(page, 'Mass (kg)', 'gt', '4000');
  await pick(s, 'Low');
  assert.deepEqual(await selected(page), ['3']);
  await openValues(s, 'Zone 1');
  await density(page, 'Concrete', '1000');
  await s.settled();
  assert.deepEqual(await selected(page), [], 'it is left out now');
  const after = await details(page);
  assert.deepEqual([after.name, after.mass], ['Zone 1', '8300 kg']);
  // a click on the model is the reader's own choice: its details, as before
  await page.click('#settings-toggle');
  await s.card('filter');
  await page.click('#f-clear');
  await s.look([0, 0, 0], [10, 3, 11]);
  await s.clickAt([1, 1, 10.5]);
  assert.equal((await details(page)).name, 'Low');
  await s.close();
});

test('a zone\'s Values stay open with an area selected, and when a box zone is turned', async () => {
  const s = await open([boxes('Turned', PARTS)]), { page } = s;
  await s.look([0, 0, 0], [10, 3, 11]);
  await s.clickAt([1, 1, 10.5]);
  await page.click('.pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  await s.card('zones');
  await page.click('#z-box');
  await page.click('#z-form button[type="submit"]');
  await s.settled();
  await page.click('#vis-cuts');
  await s.card('areas');
  await s.look([0, 0, 0], [10, 3, 11]);
  await s.clickAt([5, 2.5, 0.3]);
  await page.waitForFunction(() => window.viewer.areas().length === 1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(420);   // two clicks at one place within that are a double click
  await s.clickAt([5, 2.5, 0.3]);
  const [area] = await selected(page);
  assert.ok(await page.evaluate((k) => window.viewer.areas().some((a) => a.key === k), area), 'the area is selected');
  await openValues(s, 'Zone 1');
  const was = await details(page);
  await s.rename('Zone 1', 'Corner');
  assert.deepEqual(await details(page), { ...was, name: 'Corner' });
  await page.click('#z-list [data-za="edit-box"]');
  await page.click('#z-box-turn', { clickCount: 3 });
  await page.keyboard.type('30');
  await page.keyboard.press('Enter');
  await page.click('#z-form [data-za="finish-box"]');
  await s.settled();
  const now = await details(page);
  assert.deepEqual([now.chip, now.name], ['Zone', 'Corner']);
  assert.notEqual(now.volume, was.volume, 'less of the block is in it, turned');
  assert.deepEqual(await selected(page), [area]);
  await s.close();
});

test('a zone\'s Values stay open when an Area changes: the limit for openings, its type, its mark taken back; closed, the Area\'s details are as they are now', async () => {
  const s = await open([boxes('Areas', PARTS)]), { page } = s;
  await s.heights(0, 1.5);
  await s.card('areas');
  await s.look([0, 0, 0], [10, 3, 11]);
  await s.clickAt([5, 2.5, 0.3]);
  await page.waitForFunction(() => window.viewer.areas().length === 1);
  await page.fill('#a-types li[data-id="t1"] .a-min', '2.5');
  await page.press('#a-types li[data-id="t1"] .a-min', 'Enter');
  const pickArea = async () => {
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Escape');
    await page.waitForTimeout(420);
    await s.clickAt([5, 2.5, 0.3]);
    assert.equal((await details(page)).chip, 'Area');
  };
  await pickArea();
  await page.selectOption('#a-type', 't2');
  const [area] = await selected(page);
  await openValues(s, 'Zone 1');
  const was = await details(page);
  const undo = async () => { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Control+z'); await page.waitForTimeout(400); };   // (what reads the Areas follows a moment later)
  await undo();
  assert.deepEqual([await details(page), await selected(page)], [was, [area]], 'its type');
  await undo();
  assert.deepEqual([await details(page), await selected(page)], [was, [area]], 'the limit');
  await page.click('#close');
  assert.deepEqual([(await details(page)).chip, /^Formwork/.test((await details(page)).name), await page.$$eval('#panel tr[data-f="Openings not deducted"]', (l) => l.length)], ['Area', true, 0]);
  // the Area itself gone: the Values stay, and closed there are no details
  await openValues(s, 'Zone 1');
  await undo();
  assert.deepEqual([await details(page), await selected(page)], [was, []], 'its mark');
  await page.click('#close');
  assert.deepEqual([await page.isVisible('#panel'), await page.evaluate(() => document.body.classList.contains('inspecting'))], [false, false]);
  await s.close();
});

test('a zone\'s Values stay open when a zone moved takes what is selected out of the filter', async () => {
  const s = await open([boxes('Filtered', PARTS)]), { page } = s;
  // the block lies wholly in both: it is in the one higher in the list
  await s.heights(0, 1.5);
  await s.heights(0, 1.2);
  await s.card('filter');
  await rule(page, 'Zone', 'eq', 'Zone 1');
  await pick(s, 'Low');
  assert.deepEqual(await selected(page), ['3']);
  await openValues(s, 'Zone 1');
  await page.click('#z-list [aria-label="Move Zone 2 up"]');
  await s.settled();
  assert.deepEqual(await selected(page), [], 'in Zone 2 now: left out');
  assert.equal((await details(page)).name, 'Zone 1');
  await s.close();
});

test('a zone\'s Values stay open when a density taken away makes what is selected a ghost: no mass to colour it by', async () => {
  const s = await open([boxes('Ghosts', PARTS.map((e) => (e.name === 'Low' ? { ...e, material: 'HI' } : e)))]), { page } = s;
  await s.heights(0, 1.5);
  await density(page, 'HI', '1000');
  await page.click('#settings-toggle');
  await s.card('colour');
  await page.fill('#c-field', 'Mass (kg)');
  await page.press('#c-field', 'Enter');
  await page.click('#vis-ghost');
  await pick(s, 'Low');
  await openValues(s, 'Zone 1');
  assert.equal((await details(page)).mass, '17750 kg');
  await density(page, 'HI', '');
  assert.deepEqual(await selected(page), []);
  assert.deepEqual([(await details(page)).name, (await details(page)).mass], ['Zone 1', '15750 kg 1 of 3 has none']);
  await s.close();
});

// ---------- a type's number on a Part ----------
// a quarter of a post in the zone; its type weighs 100 kg and is 300 mm wide; its own Load is a text, its type's a number
const TYPES = [{ params: { Weight: '100 kg', Width: '300 mm', Load: '8 kg' }, numbers: { Weight: 100, Width: 300, Load: 8 } }];
const POST = { id: 5, name: 'Post', category: 'Structural Columns', at: [0, 0, 0], size: [1, 4, 1], typeRef: 0, params: { Rebar: '40 kg', Load: 'see type' }, numbers: { Rebar: 40 } };
/** What the details say in the folds whose heading starts so: { name: text }. */
const inFold = (page, fold) => page.$$eval('#panel details', (l, f) => Object.fromEntries(l.filter((d) => d.querySelector('summary').textContent.startsWith(f))
  .flatMap((d) => [...d.querySelectorAll('tr')].map((r) => [r.querySelector('th').textContent, r.querySelector('.val').textContent]))), fold);

for (const [source, ofElement, ofType, names] of [['Revit', 'Instance parameters', 'Type parameters', (k) => k], ['IFC', 'Pset_Post', 'Type: Pset_Post', (k) => `Pset_Post.${k}`]]) {
  test(`a number of the type on a part says it is shared, as the element's own do (${source}); one that is not shared does not; nor does the element`, async () => {
    const named = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [names(k), v]));
    const types = TYPES.map((t) => ({ params: named(t.params), numbers: named(t.numbers) }));
    const els = [POST, { ...POST, id: 6, name: 'Shell', at: [5, 0, 0], open: true }, { ...POST, id: 7, name: 'Stub', at: [10, 0, 0], size: [1, 1, 1] }].map((e) => ({ ...e, params: named(e.params), numbers: named(e.numbers) }));
    const s = await open([boxes(`Types ${source}`, els, { types, source })]), { page } = s;
    await pick(s, 'Post');
    assert.deepEqual(await inFold(page, ofType), { Weight: '100 kg', Width: '300 mm', Load: '8 kg' }, 'not cut: no mark');
    await page.keyboard.press('Escape');   // nothing selected: the zone divides all it crosses
    await s.heights(-1, 1);
    await pick(s, 'Post · Zone 1');
    assert.deepEqual(await inFold(page, ofElement), { Rebar: '10 kg (shared)', Load: 'see type' });
    assert.deepEqual(await inFold(page, ofType), { Weight: '25 kg (shared)', Width: '300 mm', Load: '2 kg (shared)' });
    // copied, filtered and coloured by: the number alone, as an own one of the element
    assert.equal(await page.getAttribute(`#panel tr[data-f="${names('Weight')}"]`, 'data-v'), '25 kg');
    // not closed: by the surface, and said so
    await pick(s, 'Shell · Zone 1');
    const [own, type] = [await inFold(page, ofElement), await inFold(page, ofType)];
    assert.match(own.Rebar, /^[\d.]+ kg \(shared by area\)$/);
    assert.match(type.Weight, /^[\d.]+ kg \(shared by area\)$/);
    assert.equal(type.Width, '300 mm');
    // wholly in the zone: all of it
    await pick(s, 'Stub');
    assert.deepEqual(await inFold(page, ofType), { Weight: '100 kg', Width: '300 mm', Load: '8 kg' });
    await s.close();
  });
}
