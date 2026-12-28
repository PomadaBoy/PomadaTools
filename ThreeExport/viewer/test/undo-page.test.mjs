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
  // now what was hidden before both, then the value; its place in the details is not open: said where the hint is
  await page.click('#fl-close');
  const hidden = async () => Object.values(await s.looks()).filter((l) => l === 'hidden').length;
  assert.equal(await hidden(), 1);
  await page.keyboard.press('Control+z');
  assert.deepEqual([await hidden(), await s.values()], [0, { 'm1/u-1': { Pour: 'P7' } }]);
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

/** The element at a point hidden, by the bubble's button (no keys in a hurry, as HH needs). */
async function hideAt(s, p) {
  await s.clickAt(p);
  await s.page.click('#pick .pk-main[data-act="hide"]');
}
/** The Tree open in Files; tick(name): a click on a file's tick there. */
async function openTree(s) {
  await s.card('files');
  await s.page.click('#fl-tab-tree');
  return (name) => s.page.click(`#tree li.t-file input[aria-label="Show ${name}"]`);
}
/** Which files are switched on, and how many elements are hidden by hand. */
const onNow = (page) => page.evaluate(() => [window.viewer.models().map((m) => !m.hidden), window.viewer.state().hidden]);

test('a file ticked off or on in the Tree is one step: Ctrl+Z, and Undo in the top bar, take it back in its order with Hide and own values', async () => {
  const s = await open([boxes('Tick', WALLS), boxes('Tick2', OTHER)]), { page } = s;
  const tick = await openTree(s);
  await hideAt(s, [5, 2, 5]);
  await tick('Tick2');
  assert.deepEqual(await onNow(page), [[true, false], 1]);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await onNow(page), [[true, true], 1], 'the file first: it was the last change');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await onNow(page), [[true, true], 0]);
  // off, a value typed, on again, an element hidden: back one by one
  await tick('Tick2');
  await s.clickAt([20.5, 4, 5]);
  await s.own('Pour', 'P7');
  await tick('Tick2');
  await hideAt(s, [5, 2, 5]);
  assert.deepEqual(await onNow(page), [[true, true], 1]);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await onNow(page), [[true, true], 0]);
  await page.keyboard.press('Control+z');
  assert.deepEqual([await onNow(page), await s.values()], [[[true, false], 0], { 'm1/u-2': { Pour: 'P7' } }]);
  await page.keyboard.press('Control+z');
  assert.deepEqual([await onNow(page), await s.values()], [[[true, false], 0], {}]);
  await page.keyboard.press('Control+z');   // the parameter
  await page.keyboard.press('Control+z');
  assert.deepEqual(await onNow(page), [[true, true], 0]);
  // the top bar's Undo, and the eye in Files
  await hideAt(s, [5, 2, 5]);
  await tick('Tick2');
  await page.click('#fl-tab-files');
  const eye = () => page.getAttribute('#fl-list li[data-key="m2"] [data-a="eye"]', 'aria-pressed');
  assert.equal(await eye(), 'false');
  await page.click('#vis-undo');
  assert.deepEqual([await onNow(page), await eye()], [[[true, true], 1], 'true']);
  await page.click('#vis-undo');
  assert.deepEqual(await onNow(page), [[true, true], 0]);
  await s.close();
});

test('Isolate in the Tree on a file that is off: Undo switches it off again; on a file that is on, it stays on', async () => {
  const s = await open([boxes('Iso', WALLS), boxes('Iso2', OTHER)]), { page } = s;
  const tick = await openTree(s);
  const isolate = async (name) => { const row = `#tree li.t-file:has(input[aria-label="Show ${name}"])`; await page.hover(row); await page.click(`${row} [data-a="isolate"]`); };
  const now = async () => [(await onNow(page))[0], await page.evaluate(() => window.viewer.state().isolated)];
  await tick('Iso2');
  await isolate('Iso2');
  assert.deepEqual(await now(), [[true, true], 1]);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await now(), [[true, false], null]);
  await page.keyboard.press('Control+z');   // the tick
  assert.deepEqual(await now(), [[true, true], null]);
  await isolate('Iso2');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await now(), [[true, true], null]);
  await s.close();
});

test('a file ticked off in the Tree and switched on by its eye in Files: two steps, taken back one by one', async () => {
  const s = await open([boxes('Eye', WALLS), boxes('Eye2', OTHER)]), { page } = s;
  const tick = await openTree(s);
  const eye = async () => { await page.click('#fl-tab-files'); await page.click('#fl-list li[data-key="m2"] [data-a="eye"]'); await page.click('#fl-tab-tree'); };
  for (const undo of [() => page.keyboard.press('Control+z'), () => page.click('#vis-undo')]) {
    await hideAt(s, [5, 2, 5]);
    await tick('Eye2');
    await eye();
    assert.deepEqual(await onNow(page), [[true, true], 1]);
    await undo();
    assert.deepEqual(await onNow(page), [[true, false], 1], 'the eye');
    await undo();
    assert.deepEqual(await onNow(page), [[true, true], 1], 'the tick');
    await undo();
    assert.deepEqual(await onNow(page), [[true, true], 0]);
  }
  await s.close();
});

test('Ctrl+Shift+Z changes nothing outside a sketch; in a sketch, and in Edit box, it steps on as before', async () => {
  const s = await open([boxes('Shift', WALLS)]), { page } = s;
  const hidden = () => page.evaluate(() => window.viewer.state().hidden);
  const zones = () => page.evaluate(() => window.viewer.zones().zones.length);
  await s.heights(1, 5);
  await s.clickAt([20.5, 4, 5]);
  await s.own('Pour', 'P7');
  await hideAt(s, [5, 2, 5]);
  const was = [await hidden(), await s.values(), await zones()];
  assert.deepEqual([was[0], was[2]], [1, 1]);
  for (let i = 0; i < 4; i++) await page.keyboard.press('Control+Shift+z');
  await s.settled();
  assert.deepEqual([await hidden(), await s.values(), await zones()], was);
  await page.keyboard.press('Control+z');   // the hide is still the last change
  assert.deepEqual([await hidden(), await s.values(), await zones()], [0, was[1], 1]);
  await page.keyboard.press('Control+Shift+z');   // nor does it bring it back
  assert.equal(await hidden(), 0);
  // in a sketch: a step on
  await sketch(s, 3);
  assert.equal((await drawing(page)).lines, 1);
  await page.keyboard.press('Control+z');
  assert.deepEqual([(await drawing(page)).lines, (await drawing(page)).at], [0, 2]);
  await page.keyboard.press('Control+Shift+z');
  assert.deepEqual([(await drawing(page)).lines, (await drawing(page)).at], [1, 0]);
  await page.keyboard.press('Control+Shift+z');   // none further: nothing
  assert.deepEqual([(await drawing(page)).lines, await zones()], [1, 1]);
  await page.click('#z-form [data-za="cancel"]');
  // in Edit box as well
  await page.click('#z-list li [data-za="remove"]');
  await s.settled();
  await s.look([0, 0, 0], [21, 4, 10]);
  await s.clickAt([5, 2, 5]);
  await page.click('.pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  await s.card('zones');
  await page.click('#z-box');
  await page.click('#z-form button[type="submit"]');
  await s.settled();
  await page.click('#z-list [data-za="edit-box"]');
  const turn = () => page.evaluate(() => Math.round(window.viewer.boxEdit().angle * 1000) / 1000);
  const first = await turn();
  await page.click('#z-box-turn', { clickCount: 3 });
  await page.keyboard.type('12.5');
  await page.keyboard.press('Enter');
  await page.evaluate(() => document.activeElement.blur());
  assert.equal(await turn(), 12.5);
  await page.keyboard.press('Control+z');
  assert.equal(await turn(), first);
  await page.keyboard.press('Control+Shift+z');
  assert.equal(await turn(), 12.5);
  await s.close();
});

/** Edit sketch by the first zone, the Line tool on. */
async function editSketch(s) {
  await s.card('zones');
  await s.page.click('#z-list li:first-child [data-za="edit"]');
  await s.look([0, 0, 0], [10, 2, 10]);
  await s.page.click('#z-form [data-tool="line"]');
}
const areasOf = (page) => page.evaluate(() => window.viewer.zones().zones.map((z) => Math.round(z.area)).sort((a, b) => a - b));

test('Edit sketch left with Esc: Ctrl+Z opens it again with the lines changed, the zones untouched; its own steps go on, Finish cuts', async () => {
  const s = await open([boxes('Left', WALLS)]), { page } = s;
  await sketch(s, 3);
  await page.click('#z-form [data-za="finish"]');
  await s.settled();
  assert.deepEqual(await areasOf(page), [30, 70]);
  await editSketch(s);
  await line(s, 6);
  assert.deepEqual((await drawing(page)).pieces, [30, 30, 40]);
  await page.keyboard.press('Escape');
  assert.equal(await drawing(page), null);
  // the Zones card closed meanwhile: it opens, Finish is there
  await page.click('#z-close');
  await page.keyboard.press('Control+z');
  await s.settled();
  assert.deepEqual([(await drawing(page)).lines, (await drawing(page)).pieces, await areasOf(page)], [2, [30, 30, 40], [30, 70]]);
  assert.equal(await page.isVisible('#z-form [data-za="finish"]'), true);
  assert.match(await page.textContent('#z-form'), /Editing Sketch 1/);
  assert.equal(await page.textContent('#z-note'), 'Undone: Sketch 1 left with Esc. Finish keeps its lines.');
  // its own steps are there, back and on
  await page.keyboard.press('Control+z');
  assert.deepEqual((await drawing(page)).at, 2);
  await page.keyboard.press('Control+y');
  assert.equal((await drawing(page)).lines, 2);
  // left once more: the same again
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  assert.deepEqual((await drawing(page)).pieces, [30, 30, 40]);
  await page.click('#z-form [data-za="finish"]');
  await s.settled();
  assert.deepEqual(await areasOf(page), [30, 30, 40]);
  // now the edit, then the sketch: nothing of what was left is in the way
  await page.keyboard.press('Control+z');
  await s.settled();
  assert.deepEqual([await areasOf(page), await drawing(page)], [[30, 70], null]);
  await page.keyboard.press('Control+z');
  await s.settled();
  assert.deepEqual([await areasOf(page), await drawing(page)], [[], null]);
  await s.close();
});

test('Edit sketch left with Esc: a line of two clicks, dropped by the first Esc, comes back too; nothing changed in it, or stepped back to the start, is no step', async () => {
  const s = await open([boxes('Left2', WALLS)]), { page } = s;
  const esc = () => page.keyboard.press('Escape');
  const undone = async () => { await page.keyboard.press('Control+z'); await s.settled(); return [await drawing(page), await areasOf(page)]; };
  await sketch(s, 3);
  await page.click('#z-form [data-za="finish"]');
  await s.settled();
  await editSketch(s);
  await line(s, 6, false);
  await esc();
  assert.deepEqual([(await drawing(page)).lines, (await drawing(page)).at], [1, 0], 'the line dropped');
  await esc();
  assert.equal(await drawing(page), null);
  const [back, areas] = await undone();
  assert.deepEqual([back, areas], [{ lines: 1, at: 2, tool: 'line', pieces: [30, 30, 40] }, [30, 70]]);
  // stepped back to the start in it: nothing is left to bring back, so the sketch's own step is next
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual([(await drawing(page)).lines, (await drawing(page)).at], [1, 0]);
  await esc();
  assert.equal(await drawing(page), null);
  assert.deepEqual(await undone(), [null, []]);
  // only one point clicked, or a line drawn and taken out again: the same
  const point = async () => { await s.clickAt([6, 2, 5]); await esc(); };
  const drawnAndOut = async () => { await line(s, 6); await page.keyboard.press('Backspace'); };
  for (const what of [point, drawnAndOut]) {
    await sketch(s, 4);
    await page.click('#z-form [data-za="finish"]');
    await s.settled();
    await editSketch(s);
    await what();
    assert.deepEqual([(await drawing(page)).lines, (await drawing(page)).at], [1, 0]);
    await esc();
    assert.deepEqual([await drawing(page), await areasOf(page)], [null, [40, 60]]);
    assert.deepEqual(await undone(), [null, []]);
  }
  await s.close();
});

test('Edit sketch left with Esc and brought back from a field of Properties with nothing typed in it: the next Ctrl+Z is the sketch\'s, not the zones\'', async () => {
  const s = await open([boxes('Left4', WALLS)]), { page } = s;
  await s.clickAt([20.5, 4, 5]);
  await s.own('Pour', null);
  await page.keyboard.press('Escape');   // Properties closed: it would cover the slab's corner
  await sketch(s, 3);
  await page.click('#z-form [data-za="finish"]');
  await s.settled();
  await editSketch(s);
  await line(s, 6);
  await page.keyboard.press('Escape');
  await s.look([0, 0, 0], [21, 4, 10]);
  await s.clickAt([20.5, 4, 5]);
  await page.click('.own tr[data-name="Pour"] .own-in');
  await page.keyboard.press('Control+z');
  assert.equal((await drawing(page)).lines, 2);
  await page.keyboard.press('Control+z');
  await s.settled();
  assert.deepEqual([(await drawing(page)).lines, (await drawing(page)).at, await areasOf(page)], [1, 2, [30, 70]]);
  await s.close();
});

test('Edit sketch left with Esc, then its zones taken away by the Undo in their note: Ctrl+Z goes on to the step before', async () => {
  const s = await open([boxes('Left3', WALLS)]), { page } = s;
  await hideAt(s, [20.5, 4, 5]);
  await sketch(s, 3);
  await page.click('#z-form [data-za="finish"]');
  await s.settled();
  await editSketch(s);
  await line(s, 6);
  await page.keyboard.press('Escape');
  await page.click('#z-note button');
  await s.settled();
  assert.deepEqual(await areasOf(page), []);
  await page.keyboard.press('Control+z');
  assert.deepEqual([await drawing(page), await page.evaluate(() => window.viewer.state().hidden)], [null, 0]);
  await s.close();
});

/** An own parameter's field in Properties. */
const ownField = (page, name) => page.locator(`#panel .own tr[data-name="${name}"] .own-in`);
const hasKeyboard = (field) => field.evaluate((f) => f === document.activeElement);
/** What Ctrl+Z must leave alone in a sketch and in Edit box: own values, the zones, what is hidden. */
const kept = async (s) => [await s.values(), await s.page.evaluate(() => window.viewer.zones().zones.map((z) => z.name)), await s.page.evaluate(() => window.viewer.state().hidden)];

test('Ctrl+Z in an own parameter\'s field while a sketch is drawn: the sketch a step back, nothing when it has none left; what is typed there first, alone', async () => {
  const s = await open([boxes('Field', WALLS)], { viewport: { width: 1600, height: 850 } }), { page } = s;
  const undo = () => page.keyboard.press('Control+z'), field = ownField(page, 'Pour');
  const drawn = async () => { const d = await drawing(page); return d && [d.lines, d.at]; };
  await s.heights(2.5, 3.5);   // cuts the wall only
  await hideAt(s, [20.5, 4, 5]);
  await s.clickAt([5, 2, 5]);
  await s.own('Pour', 'P1');
  const was = await kept(s);
  assert.deepEqual([was[0], was[1].length, was[2]], [{ 'm1/u-1': { Pour: 'P1' } }, 1, 1]);
  // no face clicked yet: a sketch without a step
  await s.card('zones');
  await page.click('#z-sketch');
  await field.click();
  for (let i = 0; i < 3; i++) await undo();
  await s.settled();
  assert.deepEqual([await page.evaluate(() => window.viewer.sketch().on), await kept(s)], [true, was]);
  await s.look([0, 0, 0], [10, 2, 10]);
  await s.clickAt([5, 2, 5]);
  await line(s, 3);
  assert.deepEqual(await drawn(), [1, 0]);
  await field.click();
  for (const step of [[0, 2], [0, 1], [0, 0]]) {
    await undo();
    assert.deepEqual([await drawn(), await kept(s)], [step, was]);
  }
  for (let i = 0; i < 4; i++) await undo();   // no step left: nothing, however often
  await s.settled();
  assert.deepEqual([await drawn(), await kept(s), await hasKeyboard(field)], [[0, 0], was, true]);
  // something typed: the field's own, then the sketch's
  await line(s, 6);
  await field.click();
  await page.keyboard.press('End');
  await page.keyboard.type('x');
  assert.equal(await field.inputValue(), 'P1x');
  await undo();
  assert.deepEqual([await field.inputValue(), await drawn(), await kept(s)], ['P1', [1, 0], was]);
  await undo();
  assert.deepEqual([await field.inputValue(), await drawn(), await kept(s)], ['P1', [0, 2], was]);
  // the sketch left with that line in it: Ctrl+Z in the field brings it back; left with nothing in it, it takes back the last change, as before
  await page.click('#z-form [data-za="cancel"]');
  assert.equal(await drawn(), null);
  await field.click();
  await undo();
  assert.deepEqual([await drawn(), await kept(s)], [[0, 2], was]);
  for (let i = 0; i < 2; i++) await undo();
  await page.click('#z-form [data-za="cancel"]');
  await s.clickAt([5, 2, 5]);
  await field.click();
  await undo();
  assert.deepEqual([await drawn(), await kept(s)], [null, [{}, was[1], was[2]]]);
  await s.close();
});

test('Ctrl+Z in an own parameter\'s field in Edit box: the box a step back, nothing when it has none left; what is typed there first, alone', async () => {
  const s = await open([boxes('Field2', WALLS)], { viewport: { width: 1600, height: 850 } }), { page } = s;
  const undo = () => page.keyboard.press('Control+z'), field = ownField(page, 'Pour');
  const turn = () => page.evaluate(() => { const b = window.viewer.boxEdit(); return b && Math.round(b.angle * 1000) / 1000; });
  const turnTo = async (text) => { await page.click('#z-box-turn', { clickCount: 3 }); await page.keyboard.type(text); await page.keyboard.press('Enter'); };
  await hideAt(s, [20.5, 4, 5]);
  await s.clickAt([5, 2, 5]);
  await page.click('.pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  await s.card('zones');
  await page.click('#z-box');
  await page.click('#z-form button[type="submit"]');
  await s.settled();
  await s.own('Pour', 'P1');
  const was = await kept(s);
  assert.deepEqual([Object.values(was[0]), was[1].length, was[2]], [[{ Pour: 'P1' }], 1, 1]);
  await page.click('#z-list [data-za="edit-box"]');
  assert.equal(await turn(), 0);
  await turnTo('10');
  await turnTo('12.5');
  assert.equal(await turn(), 12.5);
  await field.click();
  for (const step of [10, 0]) {
    await undo();
    assert.deepEqual([await turn(), await kept(s)], [step, was]);
  }
  for (let i = 0; i < 4; i++) await undo();   // no step left: nothing, however often
  await s.settled();
  assert.deepEqual([await turn(), await kept(s), await hasKeyboard(field)], [0, was, true]);
  // something typed: the field's own, then the box's
  await turnTo('7.5');
  await field.click();
  await page.keyboard.press('End');
  await page.keyboard.type('x');
  assert.equal(await field.inputValue(), 'P1x');
  await undo();
  assert.deepEqual([await field.inputValue(), await turn(), await kept(s)], ['P1', 7.5, was]);
  await undo();
  assert.deepEqual([await field.inputValue(), await turn(), await kept(s)], ['P1', 0, was]);
  // the box left: the last change, as before
  await page.click('#z-form [data-za="cancel"]');
  assert.equal(await turn(), null);
  await field.click();
  await undo();
  assert.deepEqual(await kept(s), [{}, was[1], was[2]]);
  await s.close();
});
