// The switch for the densities, the warning beside a Mass that is not complete, and the level of beams and
// stairs of an export made before it had one. Opens dist/pb-viewer in headless Chromium on boxes whose
// volumes are known by heart. The sums and what is kept: amounts.test.mjs; the level alone: logic.test.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { pages } from './boxes-page.mjs';
import { downloaded } from './browser.mjs';

const { dir: OUT, up, down, boxes, open, save } = pages('massgap');
before(up);
after(down);

// Level 1: 5 walls of 2 m³, concrete; 10 beams of 0.5 m³ of Material A, which say their level as a parameter
// only; a stair the same way; a gutter Revit has no level for
const WALLS = [0, 1, 2, 3, 4].map((i) => ({ id: 1 + i, name: `Wall ${i}`, at: [i * 3, 0, 0], size: [2, 1, 1], level: 'Level 1' }));
const BEAMS = Array.from({ length: 10 }, (_, i) => ({ id: 11 + i, name: `Beam ${i}`, category: 'Structural Framing', material: 'Material A', at: [i * 1.5, 3, 0], size: [1, 0.5, 1], level: null, params: { 'Reference Level': 'Level 1' } }));
const MODEL = [...WALLS, ...BEAMS];
const STAIR = { id: 30, name: 'Stair', category: 'Stairs', at: [0, 0, 5], size: [1, 1, 1], level: null, params: { 'Base Level': 'Level 1', 'Top Level': 'Level 2' } };
const GUTTER = { id: 31, name: 'Gutter', category: 'Gutters', at: [4, 5, 5], size: [1, 1, 1], volume: null, level: null };
// one that says its own mass: 700 kg
const GIVEN = { id: 32, name: 'Given', category: 'Generic Models', material: 'Material A', at: [8, 0, 5], size: [1, 1, 1], level: 'Level 1', params: { Weight: '700 kg' }, numbers: { Weight: 700 } };

const MASS = 'Mass (kg)', WARN = 'Mass is not complete: 1 material has no density', OFF = /densities are off/i;
const text = async (page, sel) => ((await page.isVisible(sel)) ? (await page.textContent(sel)).trim() : null);
const settings = async (page, open = true) => { if ((await page.isVisible('#settings')) !== open) await page.click('#settings-toggle'); };
const turn = async (page, on) => { await settings(page); await page.setChecked('#set-dens', on); await settings(page, false); };
const inZone = (page) => page.$$eval('#panel .z-in table.key tr', (l) => Object.fromEntries(l.map((x) => [x.dataset.t, x.querySelector('td').textContent])));
const massRow = (page) => page.evaluate(() => document.querySelector('#panel table.key tr[data-f="Mass (kg)"] .val')?.textContent ?? null);
const active = (page) => page.evaluate(() => document.activeElement?.closest('#dens-list li')?.dataset.m ?? document.activeElement?.id ?? null);

test('beams and stairs of an older export have their level: 15 m³ on Level 1 in Quantities, and in the Tree, the Filter and the details; what has none stays without', async () => {
  const s = await open([boxes('Levels', [...MODEL, GUTTER])]), { page } = s;
  assert.deepEqual(await s.table(['Level'], ['Volume (m³)']), [['Level 1', 15], ['(none)', null], ['Total', 15]]);
  await page.click('#q-close');
  await s.card('files');
  await page.click('#fl-tab-tree');
  const tree = await page.textContent('#tree');
  assert.match(tree, /Level 1[\s\S]*\(no level\)/);
  assert.match(await page.locator('#tree li', { hasText: 'Level 1' }).last().textContent(), /15/, 'five walls and ten beams');
  await s.close();
  const t = await open([boxes('Stair', [...WALLS.slice(0, 1), STAIR])]);
  assert.deepEqual(await t.table(['Level'], ['Volume (m³)']), [['Level 1', 3], ['Total', 3]]);
  await t.close();
});

test('a mass that is not complete says so, in Quantities and in a zone\'s Values, by how many materials; a click opens the list at the first; gone with its density', async () => {
  const s = await open([boxes('Warn', MODEL)]), { page } = s;
  assert.deepEqual(await s.table(['Level'], ['Volume (m³)']), [['Level 1', 15], ['Total', 15]]);
  assert.equal(await text(page, '#q-mass'), null, 'no mass in the table');
  assert.deepEqual(await s.table(['Level'], [MASS]), [['Level 1', 25000], ['Total', 25000]]);
  assert.equal(await text(page, '#q-mass'), WARN);
  await page.click('#q-mass button');
  assert.deepEqual([await page.isVisible('#dens-list'), await active(page)], [true, 'Material A']);
  await settings(page, false);
  await page.click('#q-close');

  await s.heights(-1, 10);
  await page.click('#z-list [data-za="values"]');
  assert.equal((await inZone(page)).Mass, '25000 kg 10 of 15 have none');
  assert.equal(await text(page, '#panel .mass-warn'), WARN);
  await page.click('#panel .mass-warn');
  assert.equal(await active(page), 'Material A');
  await page.keyboard.type('1000');
  await page.keyboard.press('Enter');
  assert.deepEqual([(await inZone(page)).Mass, await text(page, '#panel .mass-warn')], ['30000 kg', null], '5 m³ of 1000 kg/m³ more, and no warning');
  await page.click('#tb-qto');
  assert.equal(await text(page, '#q-mass'), null);
  await s.close();
});

test('the densities switched off: only a given mass counts, and each place where one is missing says so; on again, with what was typed', async () => {
  const s = await open([boxes('Off', [...MODEL, GIVEN])]), { page } = s, all = 25000 + 700 + 5000;
  await settings(page);
  assert.equal(await page.isChecked('#set-dens'), true, 'on to begin with');
  await page.click('#densities summary');
  await page.fill('#dens-list li[data-m="Material A"] input', '1000');
  await page.press('#dens-list li[data-m="Material A"] input', 'Enter');
  await s.heights(-1, 10);
  assert.match(await page.textContent('#z-list .z-tot'), /Mass 30700 kg$/);
  await page.click('#z-list [data-za="values"]');
  assert.deepEqual(await s.table(['Category'], [MASS]), [['Generic Models', 700], ['Structural Framing', 5000], ['Walls', 25000], ['Total', all]]);

  await turn(page, false);
  assert.equal((await inZone(page)).Mass, '700 kg 15 of 16 have none: densities are off');
  assert.equal(await page.isVisible('#panel .mass-warn'), false);
  assert.match(await page.textContent('#z-list .z-tot'), /Mass 700 kg \(15 without: densities are off\)$/);
  assert.deepEqual(await s.rows(), [['Generic Models', 700], ['Structural Framing', null], ['Walls', null], ['Total', 700]]);
  assert.match(await text(page, '#q-mass'), OFF);
  assert.equal(await page.locator('#q-mass .mass-warn:not(.off)').count(), 0, 'said, but no warning');
  assert.match(await page.textContent('#q-cols .q-without'), OFF);
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#q-xlsx')]), xlsx = (await downloaded(file)).toString('utf8');
  assert.match(xlsx, /Densities are off: 15 of 16 have no mass from the file/);
  await page.click('#q-close');

  // the details, a rule, the colours
  await page.keyboard.press('Escape');
  await s.card('filter');
  await page.locator('#f-list button', { hasText: 'Wall 0' }).first().click();
  assert.equal(await massRow(page), 'none: densities are off');
  await page.locator('#f-list button', { hasText: 'Given' }).first().click();
  assert.equal(await massRow(page), '700 kg');
  await page.click('#f-add');
  await page.fill('#f-rules .r-name', MASS);
  await page.selectOption('#f-rules .r-op', 'has');
  await page.waitForFunction(() => /^1 of 16/.test(document.querySelector('#f-count').textContent));
  assert.match(await text(page, '#f-rules .r-off'), OFF);
  await page.click('#f-clear');
  await s.card('colour');
  await page.fill('#c-field', MASS);
  await page.press('#c-field', 'Enter');
  assert.match(await page.locator('#c-legend li', { hasText: '(none)' }).textContent(), OFF);

  // the list is grey, what was typed is in it
  await settings(page);
  const field = page.locator('#dens-list li[data-m="Material A"] input');
  assert.deepEqual([await field.isDisabled(), await field.inputValue(), await page.isVisible('#dens-off')], [true, '1000', true]);
  await page.setChecked('#set-dens', true);
  assert.deepEqual([await field.isDisabled(), await field.inputValue(), await page.isVisible('#dens-off')], [false, '1000', false]);
  assert.doesNotMatch(await page.textContent('#c-legend'), OFF);
  await settings(page, false);
  assert.match(await page.textContent('#z-list .z-tot'), /Mass 30700 kg$/);
  await s.close();
});

test('no mass is given at all, and the densities are off: the zone\'s row, its Values and Quantities say it in its place', async () => {
  const s = await open([boxes('None', WALLS)]), { page } = s;
  await s.heights(-1, 10);
  await turn(page, false);
  assert.match(await page.textContent('#z-list .z-tot'), /Mass none: densities are off$/);
  await page.click('#z-list [data-za="values"]');
  assert.equal((await inZone(page)).Mass, '– none has one: densities are off');
  await page.click('#z-qto');
  assert.ok((await page.evaluate(() => window.viewer.qto().head)).includes(MASS));
  assert.match(await text(page, '#q-mass'), /^Densities are off: 5 of 5 have no mass from the file/);
  await page.click('#q-mass button');
  assert.equal(await active(page), 'set-dens', 'the click goes to the switch');
  await s.close();
});

test('an element without a volume, cut by a zone: its parts have one, so its material is in the list the warning opens; with the densities off only what is missing by that counts', async () => {
  const s = await open([boxes('Parts', [WALLS[0], { ...WALLS[1], id: 40, name: 'Cut', material: 'Stuff Q', volume: null }, { ...GUTTER, material: 'Stuff Q' }])]), { page } = s;
  await s.heights(-1, 0.5);
  await page.click('#z-list [data-za="values"]');
  await page.click('#panel .mass-warn');
  assert.equal(await active(page), 'Stuff Q');
  await page.keyboard.type('1000');
  await page.keyboard.press('Enter');
  assert.deepEqual([(await inZone(page)).Mass, await text(page, '#panel .mass-warn')], ['3500 kg', null], '1 m³ of each');
  await settings(page, false);
  await s.close();
  const t = await open([boxes('Few', [WALLS[0], GIVEN, GUTTER])]);
  await t.table(['Category'], [MASS]);
  await turn(t.page, false);
  assert.equal(await t.page.textContent('#q-cols .q-without'), '2 without, 1 as densities are off');
  await t.close();
});

test('the switch by Save file and in the browser: off in the saved page for someone else; a page saved with it on has it on', async () => {
  const s = await open([boxes('Kept', WALLS)]), { page } = s;
  const on = await save(page, 'on.html');
  await turn(page, false);
  await s.card('views');
  assert.match(await page.textContent('#v-note'), /densities are not in the file yet/);
  const off = await save(page, 'off.html');
  await page.reload();   // the page without a file
  await page.waitForFunction(() => window.viewer);
  assert.equal(await page.isChecked('#set-dens'), false, 'kept in the browser');
  const again = await s.context.newPage();
  await again.goto(pathToFileURL(on).href);
  assert.equal(await again.evaluate(() => window.viewer.ready), true);
  assert.equal(await again.isChecked('#set-dens'), true, 'saved with it on, in a browser that has it off');
  await s.close();
  const other = await open(null, { url: off });
  assert.equal(await other.page.isChecked('#set-dens'), false);
  assert.deepEqual(await other.table(['Level'], [MASS]), [['Level 1', null], ['Total', null]]);
  await other.close();
});

test('nothing with a volume in the scene: the list of densities says so', async () => {
  const s = await open([boxes('Lines', [{ ...WALLS[0], volume: null }])]), { page } = s;
  await settings(page);
  await page.click('#densities summary');
  await page.waitForFunction(() => document.querySelector('#dens-count').textContent);
  assert.equal(await page.textContent('#dens-count'), 'nothing here has a volume');
  await s.close();
});

for (const [name, viewport] of [['upright', { width: 390, height: 800 }], ['held sideways', { width: 740, height: 340 }]]) {
  test(`a phone ${name}: the warning in Quantities and in a zone's Values, and the switch, can be tapped`, async () => {
    const s = await open([boxes('Phone', MODEL)], { viewport, mobile: true }), { page } = s;
    const inside = async (sel) => { const b = await page.locator(sel).boundingBox(); assert.ok(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= viewport.width + 1 && b.y + b.height <= viewport.height + 1, `${sel}: ${JSON.stringify(b)}`); };
    await page.tap('#tb-qto');
    if (await page.isHidden('#q-bar')) await page.tap('#q-setup');
    await s.table(['Level'], [MASS]);
    await page.screenshot({ path: path.join(OUT, `qto-${viewport.width}.png`) });
    await inside('#q-mass button');
    await page.tap('#q-mass button');
    assert.equal(await active(page), 'Material A');
    await inside('#dens-list li[data-m="Material A"] input');
    await page.locator('#set-dens').scrollIntoViewIfNeeded();
    await page.tap('#set-dens');
    assert.equal(await page.isChecked('#set-dens'), false);
    await page.tap('#set-dens');
    await page.tap('#settings-toggle');
    await page.tap('#q-close');
    await s.heights(-1, 10);
    await page.tap('#z-list [data-za="values"]');
    await page.locator('#panel .mass-warn').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, `zone-${viewport.width}.png`) });
    await page.tap('#panel .mass-warn');
    assert.equal(await active(page), 'Material A');
    await s.close();
  });
}
