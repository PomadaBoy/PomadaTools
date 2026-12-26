// Quick on a big model: the table of Quantities and the colour legend built once for one change (an own value, a
// Density, a Zone, what is shown of what they cut), no Element cut again for a Zone's name, and a parameter's
// values looked through for dates once for each table. Counted (viewer.builds), not timed: a busy computer is
// slow at anything. And all of it right at once.
//   node build.mjs && node --test test/quick-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';
import { downloaded } from './browser.mjs';

const { up, down, boxes, open, save } = pages('quick');
before(up);
after(down);

// two walls a zone up to 1.5 m cuts in half (9 and 3.6 m³), a block of 2 m³ wholly in it
const PARTS = [{ id: 1, name: 'WallA', at: [0, 0, 0], size: [10, 3, 0.3] }, { id: 2, name: 'WallB', at: [0, 0, 5], size: [4, 3, 0.3] }, { id: 3, name: 'Low', category: 'Floors', at: [0, 0, 10], size: [2, 1, 1] }];

async function colourBy(s, field) {
  await s.card('colour');
  await s.page.fill('#c-field', field);
  await s.page.press('#c-field', 'Enter');
}
async function search(s, text) {
  await s.card('filter');
  await s.page.fill('#f-search', text);
  await s.page.press('#f-search', 'Enter');
  await s.page.waitForTimeout(200);   // (it filters once more a moment after the last key: not to be counted with what comes next)
}
/** A part (or an element) selected in the filter's list, by what its row says. */
async function pick(s, text) {
  await s.card('filter');
  await s.page.locator('#f-list button', { hasText: text }).first().click();
}

/**
 * Runs in the page: what was built since `was` (viewer.builds) and what shows now: { built: [tables, legends], rows: the
 * table's, drawn: whether the page has those, legend: [[row, how many, ticked]], found: how many the filter finds,
 * selected: how many are }.
 */
const shownSince = (was) => {
  const now = window.viewer.builds(), q = window.viewer.qto().rows.map((r) => r.cells.map((c) => (typeof c === 'number' ? Number(c.toFixed(6)) : c)));
  const drawn = [...document.querySelectorAll('#q-table [data-r] td:first-child')].map((td) => td.textContent);
  return {
    built: [now.tables - was.tables, now.legends - was.legends], rows: q, drawn: drawn.join() === q.map((r) => r[0]).join(),
    legend: [...document.querySelectorAll('#c-legend li')].map((li) => [li.querySelector('.v').textContent, Number(li.querySelector('.c').textContent), li.querySelector('input').checked]),
    found: document.querySelector('#f-count').textContent.match(/^\d+/)[0], selected: window.viewer.state().selection.length,
  };
};
/** act(arg) in the page, and what it shows (shownSince) the moment that is done, before anything else can run in it. */
const inPage = (page, act, arg = null) => page.evaluate(`(async () => { const was = window.viewer.builds(); await (${act})(${JSON.stringify(arg)}); return (${shownSince})(was); })()`);
/** Ctrl+Z, what it has cut waited for, and what the page shows then. */
const undone = (page) => inPage(page, async () => {
  document.activeElement?.blur();
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
  await window.viewer.recut();
});
const ticked = (l) => l.map(([row, n]) => [row, n, true]);   // the legend's rows, each ticked
/** A value typed into the field of an own parameter in the details (null: Ctrl+Z instead), and what the page shows then. */
const typed = (page, name, value) => (value === null ? undone(page) : inPage(page, ([name, value]) => {
  const field = document.querySelector(`#panel .own tr[data-name="${name}"] .own-in`);
  field.focus();
  field.value = value;
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}, [name, value]));

test('an own value typed, on a part and on a zone, and its Undo: the table and the legend built once, and right at once', async () => {
  const s = await open([boxes('Once', PARTS)]), { page } = s;
  await s.heights(0, 1.5);
  await pick(s, 'WallA · (no zone)');
  await s.own('Pour', 'P0');
  await s.table(['Pour'], ['Volume (m³)']);
  const drawn = true;
  assert.deepEqual(await typed(page, 'Pour', 'P1'), { built: [1, 0], rows: [['P1', 4.5], ['(none)', 10.1], ['Total', 14.6]], drawn, legend: [], found: '5', selected: 1 }, 'Quantities open');

  await colourBy(s, 'Pour');
  const two = { built: [1, 1], rows: [['P2', 4.5], ['(none)', 10.1], ['Total', 14.6]], drawn, legend: ticked([['P2', 1], ['(none)', 4]]), found: '5', selected: 1 };
  assert.deepEqual(await typed(page, 'Pour', 'P2'), two, 'and a colour');

  await search(s, 'wall');
  const walls = { ...two, rows: [['P2', 4.5], ['(none)', 8.1], ['Total', 12.6]], found: '4' };
  assert.deepEqual(await typed(page, 'Pour', 'P3'), { ...walls, rows: [['P3', 4.5], ...walls.rows.slice(1)], legend: ticked([['P3', 1], ['(none)', 4]]) }, 'and a search');
  assert.deepEqual(await typed(page, 'Pour', null), walls, 'its Undo');

  // on the zone: what is in it takes it
  await s.card('zones');
  await page.click('#z-list [data-za="values"]');
  assert.deepEqual(await typed(page, 'Pour', 'Z1'), { ...walls, rows: [['P2', 4.5], ['Z1', 6.3], ['(none)', 1.8], ['Total', 12.6]], legend: ticked([['P2', 1], ['Z1', 3], ['(none)', 1]]) }, 'on the zone');
  assert.deepEqual(await typed(page, 'Pour', null), walls, 'its Undo');
  await s.close();
});

test('an own value the filter goes by: what no longer fits leaves the filter and the Selection, its row in the legend another; Undo brings it back', async () => {
  const s = await open([boxes('Leaves', PARTS)]), { page } = s;
  await s.heights(0, 1.5);
  await pick(s, 'WallB · (no zone)');
  await s.own('Pour', 'P1');
  await pick(s, 'WallA · (no zone)');
  await s.type('Pour', 'P1');
  await s.table(['Pour'], ['Volume (m³)']);
  await colourBy(s, 'Pour');
  const both = { built: [1, 1], rows: [['P1', 6.3], ['Total', 6.3]], drawn: true, legend: [['P1', 2, true], ['(none)', 3, true]], found: '2' };
  const one = { ...both, rows: [['P1', 1.8], ['Total', 1.8]], legend: [['P1', 1, true], ['P2', 1, true], ['(none)', 3, true]], found: '1', selected: 0 };
  const leave = async (how) => {
    await pick(s, 'WallA · (no zone)');
    assert.deepEqual(await typed(page, 'Pour', 'P2'), one, how);
    assert.ok(await page.isHidden('#panel'), `${how}: its details closed`);
    assert.deepEqual((await s.looks())['m1/u-1~'], 'hidden', how);
    assert.deepEqual(await typed(page, 'Pour', null), { ...both, selected: 0 }, `${how}: Undo`);
    assert.deepEqual((await s.looks())['m1/u-1~'], 'shown', how);
  };
  // a rule
  await s.card('filter');
  await page.click('#f-add');
  await page.fill('#f-rules .r-name', 'Pour');
  await page.fill('#f-rules .r-val', 'P1');
  await page.selectOption('#f-rules .r-op', 'contains');
  await page.waitForTimeout(200);   // (it filters a moment after the last key)
  await leave('a rule');
  // the search, which looks in every value
  await page.click('#f-rules .r-del');
  await search(s, 'p1');
  await leave('a search');
  await s.close();
});

/** What was built and cut since `was` (viewer.builds): { tables, legends, cuttings, divided }. */
const since = (now, was) => Object.fromEntries(['tables', 'legends', 'cuttings', 'divided'].map((k) => [k, now[k] - was[k]]));
const builds = (page) => page.evaluate(() => window.viewer.builds());
/** The first zone renamed (null: Ctrl+Z instead), and what that built and cut. */
async function renameFirst(page, name) {
  const was = await builds(page);
  await page.evaluate(async (name) => {
    if (name === null) { document.activeElement?.blur(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })); } else {
      const field = document.querySelector('#z-list .z-name');
      field.value = name;
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }
    await window.viewer.recut();
  }, name);
  return since(await builds(page), was);
}
/**
 * A click on what has the elements cut (button), and in the k-th pause of that cutting the zone called Zone 1
 * renamed, and taken away too (remove); all of it done, false when there is no such pause.
 */
const inPause = (page, k, button, name, remove = false) => page.evaluate(async ([k, button, name, remove]) => {
  const timer = window.setTimeout;
  let t = performance.now(), pauses = 0, done = false;
  const act = () => {
    const row = [...document.querySelectorAll('#z-list li')].find((li) => li.querySelector('.z-name').value === 'Zone 1'), field = row.querySelector('.z-name');
    field.value = name;
    field.dispatchEvent(new Event('change', { bubbles: true }));
    if (remove) row.querySelector('[data-za="remove"]').click();
    done = true;
  };
  performance.now = () => (t += 50);   // the clock 50 ms on each time it is looked at: the cutting pauses wherever it can
  window.setTimeout = (f, ms, ...more) => timer.call(window, ms !== undefined ? f : () => { if (pauses++ === k) act(); f(); }, ms, ...more);
  try {
    document.querySelector(button).click();
    for (let last = null; last !== window.viewer.recut();) await (last = window.viewer.recut());
  } finally { delete performance.now; window.setTimeout = timer; }
  return done;
}, [k, button, name, remove]);
/** Everywhere the page has the names of the zones (the rest of a cut element: '-'). */
const names = (page) => page.evaluate(() => {
  const texts = (q) => [...document.querySelectorAll(q)].map((x) => x.textContent), unique = (l) => [...new Set(l)].sort();
  return {
    parts: unique(window.viewer.parts().map((p) => p.name || '-')), areas: unique(window.viewer.areas().map((a) => a.zone || '-')),
    filter: texts('#f-facets [data-facet="zone"] .v'), list: unique(texts('#f-list .nm').map((t) => t.split(' · ').at(-1))),
    legend: texts('#c-legend .v'), table: window.viewer.qto().rows.map((r) => r.cells[0]), rows: texts('#q-table [data-r] td:first-child'),
    labels: window.viewer.zoneLabels().map((l) => l.text.split('\n')[0]),
    card: [...document.querySelectorAll('#z-list li')].map((li) => [li.querySelector('.z-name').value, li.querySelector('.z-name').getAttribute('aria-label'), li.querySelector('.z-values').getAttribute('aria-label')]),
    details: [document.querySelector('#panel h2')?.textContent, document.querySelector('#panel tr[data-f="Zone"] .val')?.textContent ?? null],
  };
});

test('a zone renamed, and its Undo: no element cut again, the table and the legend built once; its new name in every place', async () => {
  const s = await open([boxes('Names', PARTS)]), { page } = s;
  await s.heights(0, 1.5);
  // an area on the front of a wall, split at the zone
  await s.card('areas');
  if (!(await page.isChecked('#a-split'))) await page.click('#a-split');
  await s.look([0, 0, 0], [10, 3, 11]);
  await s.clickAt([5, 2.5, 0.3]);
  await page.waitForFunction(() => window.viewer.areas().length === 2);
  await page.keyboard.press('Escape');
  await s.settled();
  await colourBy(s, 'Zone');
  await s.table(['Zone'], ['Volume (m³)']);
  await pick(s, 'WallA · Zone 1');
  const all = (name) => ({
    parts: ['-', name], areas: ['-', name], filter: [name, '(none)'], list: ['(no zone)', 'Low', name].sort(), legend: [name, '(none)'],
    table: [name, '(none)', 'Total'], rows: [name, '(none)', 'Total'], labels: [name], card: [[name, `Name of ${name}`, `Values of ${name}`]], details: ['WallA', name],
  });
  assert.deepEqual(await names(page), all('Zone 1'));
  const numbers = await s.rows(), once = { tables: 1, legends: 1, cuttings: 0, divided: 0 };
  assert.deepEqual(await renameFirst(page, 'Pour A'), once);
  assert.deepEqual(await names(page), all('Pour A'));
  assert.deepEqual(await s.rows(), [['Pour A', ...numbers[0].slice(1)], ...numbers.slice(1)]);
  assert.deepEqual(await renameFirst(page, null), once, 'Undo');
  assert.deepEqual([await names(page), await s.rows()], [all('Zone 1'), numbers], 'Undo');

  // the zone's own Values open: its name there
  await s.card('zones');
  await page.click('#z-list [data-za="values"]');
  await renameFirst(page, 'Pour B');
  assert.deepEqual((await names(page)).details, ['Pour B', null]);
  await renameFirst(page, null);
  await page.click('#close');

  // a row for each element: a part's, and an area's piece's, say which zone
  await page.click('#q-itemize');
  const ids = async () => (await page.evaluate(() => window.viewer.qto().rows.filter((r) => r.kind === 'item').map((r) => r.cells[1]))).filter((x) => / · /.test(x) && !/no zone/.test(x)).sort();
  assert.deepEqual(await ids(), ['1 · Zone 1', '2 · Zone 1', 'A1 · Zone 1']);
  assert.deepEqual(await renameFirst(page, 'Pour A'), once);
  assert.deepEqual(await ids(), ['1 · Pour A', '2 · Pour A', 'A1 · Pour A']);
  await s.close();
});

test('a zone renamed: the search and the Files tree go by its new name; what was unticked in the filter and in the legend stays so, a picked colour too', async () => {
  const s = await open([boxes('Goes by', PARTS)]), { page } = s;
  await s.heights(0, 1.5);
  await s.table(['Zone'], ['Volume (m³)']);
  const found = () => page.textContent('#f-count'), rows = () => s.rows();
  await search(s, 'pour a');
  assert.match(await found(), /^0 of 5 /);
  await s.card('files');
  await page.click('#fl-tabs [data-tab="tree"]');
  const dim = () => page.$$eval('#fl-pane-tree li.dim .t-l', (l) => l.map((x) => x.textContent));
  assert.ok((await dim()).length, 'nothing of it shows');
  await renameFirst(page, 'Pour A');
  assert.match(await found(), /^3 of 5 /);
  assert.deepEqual([await dim(), await rows()], [[], [['Pour A', 8.3], ['Total', 8.3]]]);
  await renameFirst(page, null);
  assert.match(await found(), /^0 of 5 /);
  await search(s, '');

  // a wall's parts are listed by their zones' names
  await s.heights(2, 2.5);
  const walls = () => page.$$eval('#f-list .nm', (l) => l.map((x) => x.textContent).filter((x) => /^WallA/.test(x)));
  assert.deepEqual(await walls(), ['WallA · (no zone)', 'WallA · Zone 1', 'WallA · Zone 2']);
  await renameFirst(page, 'Zone 3');
  await s.card('filter');
  assert.deepEqual(await walls(), ['WallA · (no zone)', 'WallA · Zone 2', 'WallA · Zone 3']);
  await renameFirst(page, null);
  assert.deepEqual(await walls(), ['WallA · (no zone)', 'WallA · Zone 1', 'WallA · Zone 2']);
  // a name that is a date: a rule that compares it with none says so
  await page.click('#f-add');
  await page.fill('#f-rules .r-name', 'Zone');
  await page.fill('#f-rules .r-val', '10/12/2027');
  await page.press('#f-rules .r-val', 'Enter');
  await page.waitForTimeout(200);   // (it filters a moment after the last key)
  const unread = () => page.isVisible('#f-rules .r-unread');
  assert.equal(await unread(), false);
  await renameFirst(page, '12.2026');
  assert.equal(await unread(), true);
  await renameFirst(page, null);
  assert.equal(await unread(), false);
  await page.click('#f-rules .r-del');
  await page.evaluate(() => { document.activeElement?.blur(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })); });   // the second zone away
  await s.settled();

  // unticked in the filter
  const box = (name) => `#f-facets [data-facet="zone"] input[value="${name}"]`;
  await page.click('#f-facets [data-facet="zone"] summary');
  await page.uncheck(box('Zone 1'));
  assert.deepEqual(await rows(), [['(none)', 6.3], ['Total', 6.3]]);
  assert.deepEqual(await renameFirst(page, 'Pour A'), { tables: 1, legends: 0, cuttings: 0, divided: 0 }, 'no colour on: no legend');
  assert.deepEqual([await page.isChecked(box('Pour A')), await rows()], [false, [['(none)', 6.3], ['Total', 6.3]]]);
  await renameFirst(page, null);
  assert.equal(await page.isChecked(box('Zone 1')), false);
  await page.evaluate((q) => document.querySelector(q).click(), box('Zone 1'));

  // unticked in the legend, with a colour of its own
  await colourBy(s, 'Zone');
  await page.locator('#c-legend li', { hasText: 'Zone 1' }).locator('button[data-colour]').click();
  await page.click('#cp-grid button:nth-child(3)');   // (closes the picker)
  await page.locator('#c-legend li', { hasText: 'Zone 1' }).locator('input').uncheck();
  const colour = () => page.evaluate(() => window.viewer.state().colour.picked), hex = (await colour())['Zone 1'];
  const row = () => page.$$eval('#c-legend li', (l) => l.map((li) => [li.querySelector('.v').textContent, li.querySelector('input').checked]));
  await renameFirst(page, 'Pour A');
  assert.deepEqual([await row(), await colour(), await rows()], [[['Pour A', false], ['(none)', true]], { 'Pour A': hex }, [['(none)', 6.3], ['Total', 6.3]]]);
  await renameFirst(page, null);
  assert.deepEqual([await row(), await colour(), await rows()], [[['Zone 1', false], ['(none)', true]], { 'Zone 1': hex }, [['(none)', 6.3], ['Total', 6.3]]]);
  await s.close();
});

test('a zone renamed while the elements are being cut, wherever the cutting pauses: the right name, the right parts, its ticks and its colour', async () => {
  const s = await open([boxes('Meanwhile', PARTS)]), { page } = s;
  await s.heights(0, 1.5);
  await s.table(['Zone'], ['Volume (m³)']);
  await colourBy(s, 'Zone');
  await page.locator('#c-legend li', { hasText: 'Zone 1' }).locator('button[data-colour]').click();
  await page.click('#cp-grid button:nth-child(3)');
  await page.locator('#c-legend li', { hasText: 'Zone 1' }).locator('input').uncheck();
  const now = async () => ({
    ...(await page.evaluate(() => ({
      parts: window.viewer.parts().map((p) => `${p.key} ${p.name || '-'} ${p.volume.toFixed(2)} ${p.look}`).sort(), whole: window.viewer.zoneOf().filter((e) => !e.cut).map((e) => [e.key, e.zone, e.look]),
      legend: [...document.querySelectorAll('#c-legend li')].map((li) => [li.querySelector('.v').textContent, li.querySelector('input').checked]), picked: window.viewer.state().colour.picked,
      filter: [...document.querySelectorAll('#f-facets [data-facet="zone"] .v')].map((x) => x.textContent), labels: window.viewer.zoneLabels().map((l) => l.text.split('\n')[0]),
    }))), rows: await s.rows(),
  });
  const before = await now(), [[, hex]] = Object.entries(before.picked);
  let k = 0;
  for (; ; k++) {
    await s.card('zones');
    await page.click('#z-heights');
    await page.fill('#z-from', '2');
    await page.fill('#z-to', '2.5');
    const was = await builds(page);
    if (!(await inPause(page, k, '#z-form button[type="submit"]', 'Pour A'))) break;
    const { cuttings, divided } = since(await builds(page), was);
    assert.deepEqual([cuttings, divided], [1, 2], 'cut once, for the zone added: the two walls');
    const next = `Zone ${k + 2}`, id = `z${k + 2}`;   // (one taken back does not give its number to the next)
    assert.deepEqual(await now(), {
      parts: ['m1/u-1~ - 3.00 shown', 'm1/u-1~z1 Pour A 4.50 hidden', `m1/u-1~${id} ${next} 1.50 shown`, 'm1/u-2~ - 1.20 shown', 'm1/u-2~z1 Pour A 1.80 hidden', `m1/u-2~${id} ${next} 0.60 shown`],
      whole: [['m1/u-3', 'z1', 'hidden']], legend: [['Pour A', false], [next, true], ['(none)', true]], picked: { 'Pour A': hex },
      filter: ['Pour A', next, '(none)'], labels: ['Pour A', next], rows: [[next, 2.1], ['(none)', 4.2], ['Total', 6.3]],
    }, `renamed in pause ${k + 1}`);
    for (let i = 0; i < 2; i++) await renameFirst(page, null);   // the name, then the zone
    assert.deepEqual(await now(), before, `pause ${k + 1}: both taken back`);
  }
  assert.ok(k >= 4, `${k} pauses: at each element, and where the surfaces are measured`);
  await s.close();
});

test('a zone renamed and taken away in the last pause of a cutting: with Undo its parts are back as they were, left out by its row in the legend', async () => {
  const HIGH = { id: 4, name: 'High', category: 'Floors', at: [0, 2.1, 10], size: [2, 0.3, 1] };   // wholly in the second zone: its surface is measured, in a pause of its own
  const s = await open([boxes('Last pause', [...PARTS.slice(0, 2), HIGH])]), { page } = s;
  await s.heights(0, 1.5);
  await s.heights(2, 2.5);
  await colourBy(s, 'Zone');
  await page.locator('#c-legend li', { hasText: 'Zone 1' }).locator('input').uncheck();
  const off = async () => Object.entries(await s.looks()).filter(([, l]) => l === 'hidden').map(([k]) => k).sort(), row = () => page.$$eval('#c-legend li', (l) => l.map((li) => [li.querySelector('.v').textContent, li.querySelector('input').checked]));
  const ones = ['m1/u-1~z1', 'm1/u-2~z1'];
  assert.deepEqual(await off(), ones);
  await s.card('zones');
  assert.ok(await inPause(page, 3, '#z-list li:nth-child(2) [data-za="up"]', 'Pour A', true), 'three elements, then the surfaces');
  assert.deepEqual([await off(), await row()], [[], [['Zone 2', true], ['(none)', true]]]);
  await renameFirst(page, null);   // (Ctrl+Z)
  assert.deepEqual([await off(), await row()], [ones, [['Pour A', false], ['Zone 2', true], ['(none)', true]]], 'the zone back');
  await renameFirst(page, null);
  assert.deepEqual([await off(), await row()], [ones, [['Zone 1', false], ['Zone 2', true], ['(none)', true]]], 'its name back');
  await s.close();
});

// ---------- a density, the Zones cut, and what is shown of what they cut ----------
/** A density typed in Settings, or its field emptied (''): the guess again. */
async function density(page, material, value) {
  await page.click('#settings-toggle');
  await page.evaluate(() => { document.querySelector('#densities').open = true; });
  await page.waitForSelector('#dens-list li');
  const r = await inPage(page, ([m, v]) => {
    const field = document.querySelector(`#dens-list li[data-m="${m}"] input`);
    field.value = v;
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }, [material, value]);
  await page.click('#settings-toggle');
  return r;
}
/** A button pressed, what it has cut waited for, and what the page shows then. */
const pressed = (page, button) => inPage(page, async (q) => { document.querySelector(q).click(); await window.viewer.recut(); }, button);
/** + Heights from a to b, of every element: what the page shows once it is cut. */
async function band(s, a, b) {
  await s.card('zones');
  await s.page.click('#z-heights');
  await s.page.click('#z-form [data-cut="all"]');
  await s.page.fill('#z-from', String(a));
  await s.page.fill('#z-to', String(b));
  return pressed(s.page, '#z-form button[type="submit"]');
}

test('a density typed, and taken away again: the table and the legend built once, and right at once', async () => {
  const s = await open([boxes('Density', [...PARTS.slice(0, 2), { ...PARTS[2], material: 'Steel' }])]), { page } = s, drawn = true;
  await s.table(['Category'], ['Mass (kg)']);
  assert.deepEqual(await density(page, 'Concrete', '2400'), { built: [1, 0], rows: [['Floors', 15700], ['Walls', 30240], ['Total', 45940]], drawn, legend: [], found: '3', selected: 0 }, 'Quantities open');
  await colourBy(s, 'Mass (kg)');
  assert.deepEqual(await density(page, 'Concrete', '2000'), { built: [1, 1], rows: [['Floors', 15700], ['Walls', 25200], ['Total', 40900]], drawn, legend: ticked([['7200 kg', 1], ['15700 kg', 1], ['18000 kg', 1]]), found: '3', selected: 0 }, 'and a colour');
  // a rule that goes by it: what no longer fits leaves the filter, the table and the Selection
  await s.card('filter');
  await page.click('#f-add');
  await page.fill('#f-rules .r-name', 'Mass (kg)');
  await page.selectOption('#f-rules .r-op', 'gt');
  await page.fill('#f-rules .r-val', '10000');
  await page.waitForTimeout(200);   // (it filters a moment after the last key)
  await pick(s, 'WallA');
  assert.deepEqual(await density(page, 'Concrete', '1000'), { built: [1, 1], rows: [['Floors', 15700], ['Total', 15700]], drawn, legend: ticked([['3600 kg', 1], ['9000 kg', 1], ['15700 kg', 1]]), found: '1', selected: 0 }, 'and a rule');
  assert.ok(await page.isHidden('#panel'), 'its details closed');
  assert.deepEqual(await density(page, 'Concrete', ''), { built: [1, 1], rows: [['Floors', 15700], ['Walls', 22500], ['Total', 38200]], drawn, legend: ticked([['9000 kg', 1], ['15700 kg', 1], ['22500 kg', 1]]), found: '2', selected: 0 }, 'its field emptied: the guess again');
  // cut by a zone whose Values are open: they stay, with the new mass
  await page.click('#f-rules .r-del');
  await band(s, 0, 1.5);
  await page.click('#z-list [data-za="values"]');
  await s.table(['Zone'], ['Mass (kg)']);
  const { built, rows } = await density(page, 'Concrete', '2000');
  assert.deepEqual([built, rows], [[1, 1], [['Zone 1', 28300], ['(none)', 12600], ['Total', 40900]]], 'cut by a zone');
  for (const q of ['#z-list .z-tot', '#panel .z-in tr[data-t="Mass"]']) assert.match(await page.textContent(q), /28300 kg/, q);
  await s.close();
});

test('a zone added, moved, removed or its box turned, and the Undo of each: the table and the legend built once, and right once it is cut', async () => {
  const s = await open([boxes('Zones cut', PARTS)]), { page } = s, drawn = true;
  // by Zone, which can be chosen once there is one: that one taken back, so the next are Zone 2 and Zone 3
  await band(s, 0, 1);
  await s.table(['Zone'], ['Volume (m³)']);
  await colourBy(s, 'Zone');
  await search(s, 'wall');
  const none = { built: [1, 1], rows: [['(none)', 12.6], ['Total', 12.6]], drawn, legend: ticked([['(none)', 3]]), found: '2', selected: 0 };
  assert.deepEqual(await undone(page), none, 'none');
  await pick(s, 'WallA');
  const one = { ...none, rows: [['Zone 2', 6.3], ['(none)', 6.3], ['Total', 12.6]], legend: ticked([['Zone 2', 3], ['(none)', 2]]), found: '4' };
  const two = { ...none, rows: [['Zone 2', 6.3], ['Zone 3', 4.2], ['(none)', 2.1], ['Total', 12.6]], legend: ticked([['Zone 2', 3], ['Zone 3', 2], ['(none)', 2]]), found: '6' };
  assert.deepEqual(await band(s, 0, 1.5), one, 'added');
  assert.deepEqual(await band(s, 1, 2.5), two, 'a second: where both are it is the first\'s');
  assert.deepEqual(await pressed(page, '#z-list li:nth-child(2) [data-za="up"]'), { ...two, rows: [['Zone 2', 4.2], ['Zone 3', 6.3], ['(none)', 2.1], ['Total', 12.6]] }, 'moved up');
  assert.deepEqual(await undone(page), two, 'moved up: Undo');
  assert.deepEqual(await pressed(page, '#z-list li:nth-child(1) [data-za="remove"]'), { ...one, rows: [['Zone 3', 6.3], ['(none)', 6.3], ['Total', 12.6]], legend: ticked([['Zone 3', 2], ['(none)', 3]]) }, 'removed');
  assert.deepEqual(await undone(page), two, 'removed: Undo');
  assert.deepEqual(await undone(page), one, 'added: Undo');
  assert.deepEqual(await pressed(page, '#z-list [data-za="remove"]'), none, 'the last one: nothing is cut');
  assert.deepEqual(await undone(page), one, 'the last one: Undo');

  // a box round the long wall, turned: less of it is in it
  await search(s, '');
  await pressed(page, '#z-list [data-za="remove"]');
  await s.look([0, 0, 0], [10, 3, 11]);
  await s.boxCut([7, 2, 0.3]);
  await s.card('zones');
  await page.click('#z-box');
  const box = await pressed(page, '#z-form button[type="submit"]'), inIt = (r) => r.rows.find(([z]) => /^Zone/.test(z))?.[1];
  assert.deepEqual([box.built, inIt(box), box.rows.at(-1)], [[1, 1], 9, ['Total', 14.6]], '+ Box');
  await page.click('#z-list [data-za="edit-box"]');
  await page.fill('#z-box-turn', '30');
  await page.press('#z-box-turn', 'Enter');
  const turned = await pressed(page, '#z-form [data-za="finish-box"]');
  assert.deepEqual([turned.built, turned.rows.at(-1)], [[1, 1], ['Total', 14.6]], 'turned');
  assert.ok(inIt(turned) > 0.1 && inIt(turned) < 5, `${inIt(turned)} of 9 m³`);
  assert.deepEqual(await undone(page), box, 'turned: Undo');
  await s.close();
});

test('Show Original, Both and Parts: the table and the legend built once, and right at once', async () => {
  const s = await open([boxes('Show', PARTS)]), { page } = s, drawn = true;
  await band(s, 0, 1.5);
  await s.table(['Category'], ['Volume (m³)']);
  await page.click('#q-count-add');
  await colourBy(s, 'Category');
  await s.card('zones');
  const show = (mode) => pressed(page, `#z-show [data-show="${mode}"]`);
  const parts = { built: [1, 1], rows: [['Floors', 1, 2], ['Walls', 4, 12.6], ['Total', 5, 14.6]], drawn, legend: ticked([['Floors', 1], ['Walls', 4]]), found: '5', selected: 0 };
  const original = { ...parts, rows: [['Floors', 1, 2], ['Walls', 2, 12.6], ['Total', 3, 14.6]], legend: ticked([['Floors', 1], ['Walls', 2]]), found: '3' };
  assert.deepEqual(await show('original'), original);
  assert.deepEqual(await show('both'), { ...parts, found: '7' });
  assert.deepEqual(await show('parts'), parts);
  assert.deepEqual(await show('parts'), { ...parts, built: [0, 0] }, 'shown already');
  // by the zones: the parts are counted with the originals shown too; a search, so not all of it is
  await s.table(['Zone'], ['Volume (m³)']);
  await search(s, 'wall');
  await s.card('zones');
  for (const mode of ['original', 'both', 'parts']) {
    const { built, rows } = await show(mode);
    assert.deepEqual([built, rows], [[1, 1], [['Zone 1', 6.3], ['(none)', 6.3], ['Total', 12.6]]], mode);
  }
  await s.close();
});

// ---------- a formula with a parameter nobody counted has ----------
// How often a parameter's values are looked through for dates (viewer.builds: dates): once for each of the table.
// Asked for each element, a table of 20,000 boxes took half a minute.
const WITH_PARAMS = [
  { ...PARTS[0], params: { Month: '12.2026', Size: '3 m' }, numbers: { Size: 3 } }, { ...PARTS[1], params: { Month: '01.2027', Size: '200 mm' }, numbers: { Size: 200 } },
  { ...PARTS[2], params: { Rare: '5 kg' }, numbers: { Rare: 5 } },
];
/** How often act made the table, and how many parameters each looked through for dates: [tables, parameters]. */
async function datesAsked(page, act) {
  const was = await builds(page);
  await act();
  const now = await builds(page), tables = now.tables - was.tables;
  return [tables, (now.dates - was.dates) / tables];
}
/** A formula column, as typed into its form. */
async function formula({ page }, name, text) {
  await page.click('#q-formula');
  await page.fill('#q-fname', name);
  await page.fill('#q-fexpr', text);
  await page.click('#q-fform button[type="submit"]');
}
const total = async (s) => (await s.rows()).at(-1).slice(1);
const chip = (page, name) => page.locator('#q-cols .q-chip').filter({ has: page.locator('[data-edit]', { hasText: name }) });
async function csv(page) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#q-csv')]);
  return String(await downloaded(file)).replace('\uFEFF', '').trim().split('\r\n');
}

test('a formula with a parameter nobody has, or only what is filtered away: no value, and its dates looked for once; kept in the browser and in a saved file too', async () => {
  const file = boxes('Nobody', WITH_PARAMS), s = await open([file]), { page } = s;
  await s.table(['Category'], ['Volume (m³)']);
  assert.deepEqual(await datesAsked(page, () => formula(s, 'Links', '[Link] * 2')), [1, 2], 'Volume (m³) and Link');
  assert.deepEqual(await total(s), [14.6, null]);
  assert.equal(await chip(page, 'Links').locator('.q-without').textContent(), '3 without');
  // a second formula with it, and one with a parameter only the block has
  assert.deepEqual(await datesAsked(page, () => formula(s, 'Sum', '[Link] + [Rare]')), [1, 3]);
  assert.deepEqual(await datesAsked(page, () => formula(s, 'Heavy', '[Rare] * 2')), [1, 3]);
  assert.deepEqual(await total(s), [14.6, null, null, 10]);
  assert.equal((await datesAsked(page, () => search(s, 'wall')))[1], 3, 'the block filtered away');
  assert.deepEqual(await total(s), [12.6, null, null, null]);
  assert.deepEqual(await csv(page), ['Category,Volume (m³),Links,Sum,Heavy', 'Walls,12.6,,,', 'Total,12.6,,,']);
  await search(s, '');

  // dates are no numbers in a formula, a file's own and an own parameter's; metres and millimetres together are said
  await pick(s, 'WallA');
  await s.own('Poured', '10.12.2026', { kind: 'date' });
  assert.deepEqual(await datesAsked(page, () => formula(s, 'Late', '[Month] * 1')), [1, 4]);
  assert.deepEqual(await datesAsked(page, () => formula(s, 'Later', '[Poured] * 1 + [Link]')), [1, 4], 'an own parameter says what it is');
  await formula(s, 'Sizes', '[Size] * 2');
  const rows = await s.rows();
  assert.deepEqual(rows.at(-1), ['Total', 14.6, null, null, 10, null, null, null]);
  assert.match(await chip(page, 'Sizes').locator('.q-warn').getAttribute('title'), /^Size is in different units/);

  // cut by a zone, a row for each
  await s.heights(0, 1.5);
  assert.deepEqual(await datesAsked(page, () => page.click('#q-itemize')), [1, 5]);
  const each = await s.rows();
  assert.deepEqual([each.filter((r) => /^\d/.test(r[1])).length, each.at(-1).slice(2, 6)], [4, [14.6, null, null, 10]], 'the wall selected in two, the other and the block');
  await page.click('#q-itemize');

  // the same file opened again in this browser: the columns are there still, one with an own parameter that isn't
  const kept = await s.rows();
  const saved = await save(page, 'nobody-saved.html');
  await page.reload();
  await page.setInputFiles('#start-input', [file]);
  assert.equal(await page.evaluate(() => window.viewer.ready), true);
  await page.waitForSelector('#status', { state: 'hidden' });
  assert.deepEqual(await datesAsked(page, () => page.click('#tb-qto')), [1, 6]);
  assert.deepEqual([(await s.rows()).at(-1), kept.at(-1)], [rows.at(-1), rows.at(-1)]);
  await s.close();
  // and in the file saved, with Quantities open: right away
  const t = await open(null, { url: saved }), { tables, dates } = await builds(t.page);
  assert.ok(tables >= 1);
  assert.deepEqual([dates / tables, await t.rows()], [5, kept]);
  await t.close();
});

test('a formula with a number only the areas have: Elements, Areas and Both, its dates looked for once', async () => {
  const s = await open([boxes('Areas only', PARTS)]), { page } = s;
  await s.card('areas');
  await s.look([0, 0, 0], [10, 3, 11]);
  await s.clickAt([5, 2.5, 0.3]);
  await page.waitForFunction(() => window.viewer.areas().length === 1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);   // (what counts them follows a moment later)
  await s.table(['Category'], ['Volume (m³)']);
  await formula(s, 'Paint', '[Net area] * 2');
  assert.deepEqual(await total(s), [14.6, 60]);
  const of = (what) => datesAsked(page, () => page.click(`#q-of [data-of="${what}"]`));
  assert.deepEqual([await of('elements'), await total(s)], [[1, 2], [14.6, null]]);
  assert.deepEqual([await of('areas'), await total(s)], [[1, 2], [null, 60]]);
  assert.deepEqual([await of('both'), await total(s)], [[1, 2], [14.6, 60]]);
  await s.close();
});
