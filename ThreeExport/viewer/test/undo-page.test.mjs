// The one Undo history with files in it, what comes back with a file, the keys after a tick or a slider,
// and a sketch that is not lost by the way: a tool changed, Measure opened, Delete pressed.
//   node build.mjs && node --test test/undo-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open } = pages('undo');
before(up);
after(down);

const WALLS = [{ id: 1, name: 'slab', at: [0, 0, 0], size: [10, 2, 10] }, { id: 2, name: 'wall', at: [20, 0, 0], size: [1, 4, 10] }];
const OTHER = [{ id: 9, name: 'block', category: 'Floors', at: [40, 0, 0], size: [2, 2, 2] }];
const files = (page) => page.evaluate(() => window.viewer.models().map((m) => m.name));
const hh = async (page) => { await page.keyboard.press('h'); await page.keyboard.press('h'); };

test('Ctrl+Z after a file is taken out, or replaced, brings it back; an own value typed before is taken back only after that, and said', async () => {
  const other = boxes('Other', OTHER), s = await open([boxes('Yard', WALLS), other]), { page } = s;
  await s.clickAt([5, 2, 5]);
  await s.own('Pour', 'P7');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await s.clickAt([20.5, 4, 5]);
  await hh(page);
  await s.card('files');
  await page.click('#fl-list li:nth-child(2) [data-a="remove"]');
  assert.deepEqual(await files(page), ['Yard']);
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => window.viewer.models().length === 2);
  assert.deepEqual([await files(page), await s.values()], [['Yard', 'Other'], { 'm1/u-1': { Pour: 'P7' } }]);
  assert.match(await page.textContent('#fl-note'), /^Put “Other” back\./);
  // replaced: the version before is back
  const next = boxes('Newer', [...OTHER, { id: 10, name: 'new', at: [50, 0, 0], size: [1, 1, 1] }]);
  const [pick] = await Promise.all([page.waitForEvent('filechooser'), page.click('#fl-list li:nth-child(2) [data-a="replace"]')]);
  await pick.setFiles(next);
  await page.waitForFunction(() => window.viewer.models()[1].name === 'Newer');
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => window.viewer.models()[1].name === 'Other');
  assert.deepEqual(await s.values(), { 'm1/u-1': { Pour: 'P7' } });
  // now the value; its place in the details is not open: said where the hint is
  await page.click('#fl-close');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await s.values(), {});
  assert.match(await page.textContent('#hint'), /^Undone: Pour = P7 on 1 element\.$/);
  // taken out and put back by its button: Ctrl+Z has nothing of that file to do
  await s.card('files');
  await page.click('#fl-list li:nth-child(2) [data-a="remove"]');
  await page.click('#fl-list [data-a="putback"]');
  await page.waitForFunction(() => window.viewer.models().length === 2);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  assert.deepEqual([await files(page), await page.evaluate(() => window.viewer.ownDefs())], [['Yard', 'Other'], []]);
  await s.close();
});

test('parts and areas hidden by hand, or isolated, stay so when their file is put back or replaced; Quantities count as before', async () => {
  const yard = boxes('Yard2', WALLS), s = await open([yard, boxes('Other2', OTHER)]), { page } = s;
  await s.heights(1, 5);
  await s.card('areas');
  await s.clickAt([20.5, 4, 5]);
  await page.click('#a-close');
  await page.waitForTimeout(350);
  await s.clickAt([5, 2, 5]);
  await hh(page);
  await s.clickAt([20.5, 4, 5]);
  await hh(page);
  const was = await s.looks(), total = (await s.table(['Category'], ['Volume (m³)'])).at(-1);
  assert.deepEqual([was['m1/u-1~z1'], was['m1/u-2~z1#a1'], total], ['hidden', 'hidden', ['Total', 148]]);
  await s.card('files');
  await page.click('#fl-list li:nth-child(1) [data-a="remove"]');
  await s.settled();
  await page.click('#fl-list [data-a="putback"]');
  await page.waitForFunction(() => window.viewer.models().length === 2);
  await s.settled();
  assert.deepEqual([await s.looks(), (await s.rows()).at(-1)], [was, total]);
  const [pick] = await Promise.all([page.waitForEvent('filechooser'), page.click('#fl-list li:nth-child(1) [data-a="replace"]')]);
  await pick.setFiles(yard);
  await page.waitForFunction(() => /^Replaced/.test(document.querySelector('#fl-note').textContent));
  await s.settled();
  assert.deepEqual([await s.looks(), (await s.rows()).at(-1)], [was, total]);
  // a part isolated alone
  await page.click('#vis-all');
  await page.click('#fl-close');
  await s.look([0, 0, 0], [10, 2, 10]);
  await s.clickAt([5, 2, 5]);
  await page.keyboard.press('h');
  await page.keyboard.press('i');
  assert.deepEqual((await s.rows()).at(-1), ['Total', 100]);
  await s.card('files');
  await page.click('#fl-list li:nth-child(1) [data-a="remove"]');
  await s.settled();
  await page.click('#fl-list [data-a="putback"]');
  await page.waitForFunction(() => window.viewer.models().length === 2);
  await s.settled();
  assert.deepEqual((await s.rows()).at(-1), ['Total', 100]);
  await s.close();
});

test('Undo beside a new own parameter leaves it when it has values since; Ctrl+Z takes them back one by one', async () => {
  const s = await open([boxes('Values', WALLS)]), { page } = s;
  await s.clickAt([5, 2, 5]);
  await s.own('Pour', null);
  await s.card('filter');
  await page.click('#f-set');
  await page.fill('#fs-in', 'P1');
  await page.click('#fs-go');
  const both = { 'm1/u-1': { Pour: 'P1' }, 'm1/u-2': { Pour: 'P1' } };
  assert.deepEqual(await s.values(), both);
  await page.click('#panel .own-note [data-own-act="undo"]');
  assert.deepEqual(await s.values(), both);
  assert.match(await page.textContent('#panel .own-note'), /^Pour has 2 values set since: undo those first, or delete it under Manage\. Undo$/);
  // right after a value was typed, with the keyboard still in its field
  await s.type('Pour', 'P2');
  assert.equal(await page.evaluate(() => document.activeElement.matches('.own-in')), true);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await s.values(), both);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await s.values(), {});
  await page.keyboard.press('Control+z');
  assert.deepEqual(await page.evaluate(() => window.viewer.ownDefs()), []);
  await s.close();
});

test('the keys work after a tick in the tree, in the legend, and after a slider', async () => {
  const s = await open([boxes('Keys', WALLS)]), { page } = s;
  const hidden = () => page.evaluate(() => window.viewer.state().hidden);
  await s.card('files');
  await page.click('#fl-tab-tree');
  await page.locator('#tree li input[data-a="vis"]').nth(1).click();   // the level's, with both walls
  assert.equal(await hidden(), 2);
  await page.keyboard.press('Control+z');
  assert.equal(await hidden(), 0);
  await s.card('colour');
  await page.click('#c-quick [data-field="Type"]');
  await page.locator('#c-legend input').first().click();
  assert.equal(await hidden(), 1);
  await page.keyboard.press('Control+z');
  assert.equal(await hidden(), 0);
  await s.clickAt([5, 2, 5]);
  await s.card('explode');
  await page.focus('#explode-amount');
  await page.keyboard.press('ArrowRight');   // the slider's own
  assert.equal(await page.inputValue('#explode-amount'), '1');
  await hh(page);
  assert.equal(await hidden(), 1);
  // a field typed in keeps them
  await s.card('filter');
  await page.fill('#f-search', '');
  await page.focus('#f-search');
  await page.keyboard.type('hr');
  assert.equal(await hidden(), 1);
  await s.close();
});

/** + Sketch on the slab's top, with a line across it at x, ended (or not). */
async function sketch(s, x, end = true) {
  await s.card('zones');
  await s.page.click('#z-sketch');
  await s.look([0, 0, 0], [10, 2, 10]);
  await s.clickAt([5, 2, 5]);
  await line(s, x, end);
}
async function line(s, x, end = true) {
  await s.clickAt([x, 2, 0]);
  await s.clickAt([x, 2, 10]);
  if (end) await s.page.keyboard.press('Enter');
}
const drawing = (page) => page.evaluate(() => { const k = window.viewer.sketch(); return k && { lines: k.lines.length, at: k.at.length, tool: k.tool, pieces: k.pieces.map((a) => Math.round(a)).sort((a, b) => a - b) }; });

test('a sketch: a line of two clicks stays when another tool is chosen, and a step back goes on with it', async () => {
  const s = await open([boxes('Sketch', WALLS)]), { page } = s;
  await sketch(s, 3, false);
  const half = { lines: 0, at: 2, tool: 'line', pieces: [30, 70] };
  assert.deepEqual(await drawing(page), half);
  await page.click('#z-form [data-tool="rect"]');
  assert.deepEqual(await drawing(page), { lines: 1, at: 0, tool: 'rect', pieces: [30, 70] });
  await page.keyboard.press('Control+z');
  assert.deepEqual(await drawing(page), half);
  await s.clickAt([5, 2, 9]);   // on with the line, its third point
  assert.equal((await drawing(page)).at, 3);
  await page.keyboard.press('Backspace');
  // a rectangle half drawn is gone back to as well
  await page.click('#z-form [data-tool="rect"]');
  await s.clickAt([5, 2, 2]);
  await s.clickAt([8, 2, 6]);
  assert.equal((await drawing(page)).lines, 2);
  await page.keyboard.press('Control+z');
  assert.deepEqual([(await drawing(page)).at, (await drawing(page)).tool], [1, 'rect']);
  await s.clickAt([9, 2, 8]);
  assert.equal((await drawing(page)).lines, 2);
  await page.click('#z-form [data-za="finish"]');
  await s.settled();
  assert.equal((await page.evaluate(() => window.viewer.zones().zones)).length, 3);
  await s.close();
});

test('Measure, or Areas, asks before a drawing is lost; Delete and HH while drawing touch nothing else', async () => {
  const s = await open([boxes('Asks', WALLS)]), { page } = s;
  await s.card('areas');
  await s.clickAt([20.5, 4, 5]);
  await page.waitForTimeout(350);
  await page.click('#a-mark');      // Click faces off: the area selected
  await s.clickAt([20.5, 4, 5]);
  assert.equal(await page.evaluate(() => window.viewer.areas()[0].selected), true);
  await sketch(s, 3);
  await page.keyboard.press('Delete');
  await hh(page);
  assert.deepEqual([await page.evaluate(() => window.viewer.areas().length), await page.evaluate(() => window.viewer.state().hidden)], [1, 0]);
  const asked = [];
  let yes = false;
  page.on('dialog', (d) => { asked.push(d.message()); if (yes) d.accept(); else d.dismiss(); });
  for (const card of ['measure', 'areas']) {
    await page.click(`#tb-${card}`);
    assert.equal(await page.isHidden(`#${card}`), true);
    assert.equal(await page.isVisible('#zones'), true);
    assert.equal((await drawing(page)).lines, 1);
  }
  assert.deepEqual(asked, Array(2).fill('Leave the drawing? Its lines are lost; Finish keeps them.'));
  // another card leaves it alone, unasked
  await page.click('#tb-files');
  assert.equal((await drawing(page)).lines, 1);
  await page.click('#tb-zones');
  yes = true;
  await page.click('#tb-measure');
  assert.deepEqual([asked.length, await drawing(page), await page.isVisible('#measure')], [3, null, true]);
  // nothing drawn yet: nothing to ask
  await s.card('zones');
  await page.click('#z-sketch');
  await page.click('#tb-measure');
  assert.deepEqual([asked.length, await page.isVisible('#measure')], [3, true]);
  await s.close();
});

test('numbers typed with a comma, or with their unit: a file\'s move and rotation, the turn of a Box cut and of a box zone', async () => {
  const s = await open([boxes('Turn', WALLS), boxes('Turn2', OTHER)]), { page } = s;
  const placed = () => page.evaluate(() => { const m = window.viewer.models()[1]; return [...m.move, m.rotate]; });
  await s.card('files');
  await page.click('#fl-list li:nth-child(2) [data-a="move"]');
  const row = '#fl-list li:nth-child(2)';
  const type = async (sel, text) => { await page.click(`${row} ${sel}`, { clickCount: 3 }); await page.keyboard.type(text); };
  await type('[data-axis="0"]', '12,5');
  await type('[data-axis="1"]', '-2500 mm');
  await type('[data-rotate]', '7,25');
  await page.click(`${row} [data-a="apply"]`);
  assert.deepEqual(await placed(), [12.5, -2.5, 0, 7.25]);
  await type('[data-axis="0"]', 'twelve');
  await page.click(`${row} [data-a="apply"]`);
  assert.deepEqual(await placed(), [12.5, -2.5, 0, 7.25], 'not moved');
  assert.equal(await page.textContent('#fl-note'), 'Type how far to move it in metres, as 2.5.');
  await page.click(`${row} [data-a="reset"]`);
  // in millimetres: what is not touched stays exactly as it is
  await page.click('#settings-toggle');
  await page.selectOption('#set-units [data-kind="length"][data-what="unit"]', 'mm');
  await page.click('#settings-toggle');
  await type('[data-axis="0"]', '0,001234 m');
  await page.click(`${row} [data-a="apply"]`);
  assert.equal(await page.inputValue(`${row} [data-axis="0"]`), '1.234');
  await type('[data-axis="1"]', '2500');
  await page.click(`${row} [data-a="apply"]`);
  assert.deepEqual(await placed(), [0.001234, 2.5, 0, 0]);
  await page.click(`${row} [data-a="reset"]`);
  await s.clickAt([5, 2, 5]);
  await page.click('.pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  const turn = () => page.evaluate(() => Math.round(window.viewer.state().cuts.boxAngle * 1000) / 1000);
  await s.card('cuts');
  await page.click('#cut-list [data-turn]', { clickCount: 3 });
  await page.keyboard.type('12,5');
  assert.equal(await turn(), 12.5);
  await page.keyboard.press('ArrowUp');
  assert.equal(await turn(), 13.5);
  await s.card('zones');
  await page.click('#z-box');
  await page.click('#z-form button[type="submit"]');
  await s.settled();
  await page.click('#z-list [data-za="edit-box"]');
  await page.click('#z-box-turn', { clickCount: 3 });
  await page.keyboard.type('-7,5');
  assert.equal(await page.evaluate(() => Math.round(window.viewer.boxEdit().angle * 1000) / 1000), -7.5);
  await s.close();
});
