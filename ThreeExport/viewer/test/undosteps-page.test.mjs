// Steps of the one Undo history that were missing: the eye in Files, an alignment's tick, the Files and
// axes a View switches, a Sketch and an Area's lines left with Esc or Cancel; Ctrl+Y in an own parameter's
// field; and the Tree's tick of a File that is isolated away.
//   node build.mjs && node --test test/undosteps-page.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pages } from './boxes-page.mjs';

const { up, down, boxes, open, save } = pages('undosteps');
before(up);
after(down);

const SLAB = { id: 1, name: 'slab', at: [0, 0, 0], size: [10, 2, 10] }, WALL = { id: 2, name: 'wall', at: [20, 0, 0], size: [1, 4, 10] };
const YARD = [SLAB, WALL], OTHER = [{ id: 9, name: 'block', category: 'Floors', at: [40, 0, 0], size: [2, 2, 2] }];
/** An alignment 40 m long beside the slab, as the IFC import writes one into its file's extras. */
const road = (name = 'Road', z = -4) => ({ name, station: 0, length: 40, points: [0, 0, z, 20, 0, z, 40, 0, z], along: [0, 20, 40] });
const undo = (page) => page.keyboard.press('Control+z');
const free = (page) => page.evaluate(() => document.activeElement?.blur());
const esc = (page) => page.keyboard.press('Escape');
async function hideAt(s, p) {
  await s.clickAt(p);
  await s.page.keyboard.press('h');
  await s.page.keyboard.press('h');
}
/** Which Files are on, which alignments, and how many elements are hidden by hand. */
const now = (page) => page.evaluate(() => [window.viewer.models().map((m) => !m.hidden), window.viewer.axes().map((a) => a.shown), window.viewer.state().hidden]);
async function eye(s, key) {
  await s.card('files');
  await s.page.click('#fl-tab-files');
  await s.page.click(`#fl-list li[data-key="${key}"] [data-a="eye"]`);
}
async function tree(s) { await s.card('files'); await s.page.click('#fl-tab-tree'); }
const tickOf = (page, name) => page.locator(`#tree li input[aria-label="Show ${name}"]`);

// ---------- Files, alignments, Views ----------
test('the eye in Files is a step: Ctrl+Z switches the file on again before it takes back what was hidden before; so does Undo in the top bar', async () => {
  const s = await open([boxes('Eye', YARD), boxes('Eye2', OTHER)]), { page } = s;
  const pressed = () => page.getAttribute('#fl-list li[data-key="m2"] [data-a="eye"]', 'aria-pressed');
  for (const back of [() => undo(page), () => page.click('#vis-undo')]) {
    await hideAt(s, [5, 2, 5]);
    await eye(s, 'm2');
    assert.deepEqual([await now(page), await pressed()], [[[true, false], [], 1], 'false']);
    await back();
    assert.deepEqual([await now(page), await pressed()], [[[true, true], [], 1], 'true']);
    await back();
    assert.deepEqual(await now(page), [[true, true], [], 0]);
  }
  // off and on again: two steps, each taken back
  await eye(s, 'm2');
  await eye(s, 'm2');
  await undo(page);
  assert.deepEqual(await now(page), [[true, false], [], 0]);
  await undo(page);
  assert.deepEqual(await now(page), [[true, true], [], 0]);
  await s.close();
});

test('an alignment\'s tick in the Tree is a step, in its order with Hide and own values', async () => {
  const s = await open([boxes('Yard', YARD, { alignments: [road(), road('Ramp', -8)] })]), { page } = s;
  await hideAt(s, [5, 2, 5]);
  await tree(s);
  await tickOf(page, 'Road').click();
  assert.deepEqual(await now(page), [[true], [false, true], 1]);
  await s.clickAt([20.5, 4, 5]);
  await s.own('Pour', null);
  await free(page);
  await undo(page);
  assert.deepEqual([await now(page), await page.evaluate(() => window.viewer.ownDefs())], [[[true], [false, true], 1], []]);
  await undo(page);
  assert.deepEqual([await now(page), await tickOf(page, 'Road').isChecked()], [[[true], [true, true], 1], true]);
  await undo(page);
  assert.deepEqual(await now(page), [[true], [true, true], 0]);
  await s.close();
});

test('what a View switches, its Files and alignments with what it hides, is one step', async () => {
  const s = await open([boxes('View', YARD, { alignments: [road()] }), boxes('View2', OTHER)]), { page } = s;
  const show = () => page.click('#v-list li:first-child [data-a="go"]');
  const saveView = async (name) => { await s.card('views'); await page.fill('#v-name', name); await page.press('#v-name', 'Enter'); await free(page); };
  await eye(s, 'm2');
  await tree(s);
  await tickOf(page, 'Road').click();
  await saveView('Yard alone');
  // the file and the alignment on again, an element hidden, then the View
  await eye(s, 'm2');
  await tree(s);
  await tickOf(page, 'Road').click();
  await hideAt(s, [5, 2, 5]);
  assert.deepEqual(await now(page), [[true, true], [true], 1]);
  await s.card('views');
  await show();
  assert.deepEqual(await now(page), [[true, false], [false], 0]);
  await undo(page);
  assert.deepEqual(await now(page), [[true, true], [true], 1], 'all of it at once');
  assert.equal(await page.evaluate(() => document.querySelector('#fl-list li[data-key="m2"] [data-a="eye"]').getAttribute('aria-pressed')), 'true', 'its eye too');
  await undo(page);
  assert.deepEqual(await now(page), [[true, true], [true], 0], 'then the element hidden before it');
  // a View that switches only a file, and one that changes nothing
  await show();
  assert.deepEqual(await now(page), [[true, false], [false], 0]);
  await show();
  await undo(page);
  assert.deepEqual(await now(page), [[true, true], [true], 0]);
  await s.close();
});

test('a saved page opens with its files and alignments as they were left: that is no step', async () => {
  const s = await open([boxes('Kept', YARD, { alignments: [road()] }), boxes('Kept2', OTHER)]), { page } = s;
  await eye(s, 'm2');
  await tree(s);
  await tickOf(page, 'Road').click();
  const again = await open(null, { url: await save(page, 'kept.html') });
  assert.deepEqual(await now(again.page), [[true, false], [false], 0]);
  await undo(again.page);
  assert.deepEqual(await now(again.page), [[true, false], [false], 0]);
  await again.close();
  await s.close();
});

test('the Tree\'s tick of a File isolated away shows it beside what is isolated, as the ticks under it do; Ctrl+Z takes that back', async () => {
  const s = await open([boxes('Away', YARD), boxes('Away2', OTHER)]), { page } = s;
  const looks = () => page.evaluate(() => window.viewer.elements().map((e) => e.shown));
  await s.clickAt([20.5, 4, 5]);
  await page.keyboard.press('h');
  await page.keyboard.press('i');
  assert.deepEqual(await looks(), [false, true, false]);
  await tree(s);
  const tick = tickOf(page, 'Away2');
  assert.equal(await tick.isChecked(), false);
  await tick.click();
  assert.deepEqual([await looks(), await tick.isChecked(), await page.evaluate(() => window.viewer.state().isolated)], [[false, true, true], true, 2]);
  await undo(page);
  assert.deepEqual([await looks(), await tick.isChecked()], [[false, true, false], false]);
  // one switched off as well: on first, as before, then its elements
  await tick.click();
  await tick.click();
  assert.deepEqual([await looks(), await now(page)], [[false, true, false], [[true, false], [], 0]]);
  await tick.click();
  assert.deepEqual(await looks(), [false, true, true]);
  // hidden by hand, all of it: the same
  await page.click('#vis-all');
  await s.look([40, 0, 0], [42, 2, 2]);
  await hideAt(s, [41, 2, 1]);
  assert.deepEqual([await looks(), await tick.isChecked()], [[true, true, false], false]);
  await tick.click();
  assert.deepEqual([await looks(), await tick.isChecked()], [[true, true, true], true]);
  await s.close();
});

// ---------- drawings left ----------
const drawing = (page) => page.evaluate(() => { const k = window.viewer.sketch(); return k && { lines: k.lines.length, at: k.at.length, tool: k.tool, area: k.area, edit: k.edit, pieces: k.pieces.map((a) => Math.round(a)).sort((a, b) => a - b) }; });
const zonesOf = (page) => page.evaluate(() => window.viewer.zones().zones.map((z) => Math.round(z.area)).sort((a, b) => a - b));
const areasOf = (page) => page.evaluate(() => window.viewer.areas().map((a) => [a.id, Math.round(a.net)]));
const cancel = (page) => page.click('#z-form [data-za="cancel"]');
async function line(s, x, end = true) {
  await s.page.click('#z-form [data-tool="line"]');
  await s.page.waitForTimeout(420);
  await s.clickAt([x, 2, 0]);
  await s.clickAt([x, 2, 10]);
  if (end) await s.page.keyboard.press('Enter');
}
/** + Sketch on the slab's top with a line across it. */
async function sketch(s, x, end = true) {
  await s.card('zones');
  await s.page.click('#z-sketch');
  await s.look([0, 0, 0], [10, 2, 10]);
  await s.clickAt([5, 2, 5]);
  await line(s, x, end);
}
const LEAVE = [['Esc', async (page) => { await esc(page); }], ['Cancel', cancel]];

test('a new Sketch left with Esc or Cancel opens again with its lines on Ctrl+Z; its own steps go on, Finish makes its zones', async () => {
  const s = await open([boxes('New', YARD)]), { page } = s;
  await hideAt(s, [20.5, 4, 5]);
  for (const [how, leave] of LEAVE) {
    await sketch(s, 3);
    await line(s, 6);
    await leave(page);
    assert.equal(await drawing(page), null);
    await page.click('#z-close');
    await undo(page);
    assert.deepEqual(await drawing(page), { lines: 2, at: 0, tool: 'line', area: false, edit: null, pieces: [30, 30, 40] }, how);
    assert.equal(await page.textContent('#z-note'), `Undone: the sketch left with ${how}. Finish keeps its lines.`);
    await undo(page);
    assert.deepEqual([(await drawing(page)).lines, (await drawing(page)).at], [1, 2]);
    await page.keyboard.press('Control+y');
    assert.equal((await drawing(page)).lines, 2);
    await page.click('#z-form [data-za="finish"]');
    await s.settled();
    assert.deepEqual(await zonesOf(page), [30, 30, 40]);
    await undo(page);
    await s.settled();
    assert.deepEqual([await zonesOf(page), await drawing(page)], [[], null]);
  }
  // then the step before all of it
  await undo(page);
  assert.equal(await page.evaluate(() => window.viewer.state().hidden), 0);
  await s.close();
});

test('a new Sketch: a line of two clicks dropped by Esc, or there at Cancel, comes back; one in the open too; with nothing drawn there is no step', async () => {
  const s = await open([boxes('New2', YARD)]), { page } = s;
  const hidden = () => page.evaluate(() => window.viewer.state().hidden);
  await sketch(s, 3, false);
  await esc(page);
  await esc(page);
  await undo(page);
  assert.deepEqual([(await drawing(page)).lines, (await drawing(page)).at], [0, 2]);
  await cancel(page);
  await undo(page);
  assert.deepEqual([(await drawing(page)).lines, (await drawing(page)).at], [0, 2]);
  // stepped back to nothing in it: no step; nor for one point, or a face alone
  for (let i = 0; i < 2; i++) await undo(page);
  assert.deepEqual([(await drawing(page)).lines, (await drawing(page)).at], [0, 0]);
  await esc(page);
  await s.look([0, 0, 0], [21, 4, 10]);
  await hideAt(s, [20.5, 4, 5]);
  await s.card('zones');
  await page.click('#z-sketch');
  await s.look([0, 0, 0], [10, 2, 10]);
  await s.clickAt([5, 2, 5]);
  await s.clickAt([3, 2, 3]);
  await cancel(page);
  await page.click('#z-sketch');
  await esc(page);
  assert.equal(await hidden(), 1);
  await undo(page);
  assert.deepEqual([await drawing(page), await hidden()], [null, 0]);
  // in the open
  await page.click('#z-sketch');
  await s.look([0, 0, 0], [30, 4, 30]);
  await s.clickAt([15, 0, 15]);
  await page.click('#z-form [data-tool="rect"]');
  await page.waitForTimeout(420);
  await s.clickAt([12, 0, 14]);
  await s.clickAt([16, 0, 19]);
  const was = await drawing(page);
  assert.equal(was.lines, 1);
  await esc(page);
  await undo(page);
  assert.deepEqual(await drawing(page), was);
  await cancel(page);
  await s.close();
});

test('a new Sketch left, its File taken out and put back by Ctrl+Z, or moved and turned: the next opens it on the element where that is now', async () => {
  const s = await open([boxes('Gone', YARD), boxes('Gone2', OTHER)]), { page } = s;
  await sketch(s, 3);
  await esc(page);
  await s.card('files');
  await page.click('#fl-list li[data-key="m1"] [data-a="remove"]');
  await undo(page);
  await page.waitForFunction(() => window.viewer.models().length === 2);
  await undo(page);
  assert.deepEqual((await drawing(page)).pieces, [30, 70]);
  await esc(page);
  // moved: the lines go with it
  await s.card('files');
  await page.click('#fl-list li[data-key="m1"] [data-a="move"]');
  await page.fill('#fl-list li[data-key="m1"] input[data-axis="0"]', '5');
  await page.fill('#fl-list li[data-key="m1"] input[data-rotate]', '90');
  await page.click('#fl-list li[data-key="m1"] [data-a="apply"]');
  await free(page);
  await undo(page);
  const d = await drawing(page);
  assert.deepEqual([d.lines, d.pieces], [1, [30, 70]]);
  await cancel(page);
  await s.close();
});

test('Edit sketch left with Cancel opens again on Ctrl+Z, as with Esc: the zones stay', async () => {
  const s = await open([boxes('Edit', YARD)]), { page } = s;
  await sketch(s, 3);
  await page.click('#z-form [data-za="finish"]');
  await s.settled();
  await page.click('#z-list li:first-child [data-za="edit"]');
  await line(s, 6);
  await cancel(page);
  assert.equal(await drawing(page), null);
  await undo(page);
  await s.settled();
  assert.deepEqual([(await drawing(page)).pieces, (await drawing(page)).edit, await zonesOf(page)], [[30, 30, 40], 'Sketch 1', [30, 70]]);
  assert.equal(await page.textContent('#z-note'), 'Undone: Sketch 1 left with Cancel. Finish keeps its lines.');
  // as it was opened: no step, so the sketch itself is next
  await undo(page);
  await undo(page);
  await undo(page);
  await cancel(page);
  await undo(page);
  await s.settled();
  assert.deepEqual([await zonesOf(page), await drawing(page)], [[], null]);
  await s.close();
});

/** The slab's top marked with Click faces, then nothing on. */
async function marked(s) {
  await s.card('areas');
  await s.look([0, 0, 0], [10, 2, 10]);
  await s.clickAt([5, 2, 5]);
  await esc(s.page);
  await s.page.waitForTimeout(420);
}
test('an Area\'s lines left with Esc or Cancel open again on Ctrl+Z, new ones and edited ones; Finish cuts it', async () => {
  const s = await open([boxes('Lines', YARD)]), { page } = s;
  await marked(s);
  for (const [how, leave] of LEAVE) {
    await s.clickAt([5, 2, 5]);
    await page.click('#panel [data-area-act="cut"]');
    await line(s, 4);
    await leave(page);
    assert.deepEqual([await drawing(page), await areasOf(page)], [null, [['A1', 100]]]);
    await page.click('#a-close');
    await undo(page);
    assert.deepEqual(await drawing(page), { lines: 1, at: 0, tool: 'line', area: true, edit: null, pieces: [40, 60] }, how);
    assert.ok(await page.isVisible('#areas #z-form [data-za="finish"]'));
    assert.equal(await page.textContent('#a-note'), `Undone: the lines left with ${how}. Finish keeps them.`);
    await page.click('#z-form [data-za="finish"]');
    assert.deepEqual(await areasOf(page), [['A1', 60], [how === 'Esc' ? 'A2' : 'A3', 40]]);
    // its lines edited and left
    await page.waitForTimeout(420);
    await s.clickAt([8, 2, 5]);
    await page.click('#panel [data-area-act="cut"]');
    await line(s, 7);
    await leave(page);
    await undo(page);
    assert.deepEqual([(await drawing(page)).pieces, (await drawing(page)).lines], [[30, 30, 40], 2]);
    await undo(page);
    await undo(page);
    await undo(page);
    assert.equal((await drawing(page)).lines, 1, 'as it was opened');
    await leave(page);
    await undo(page);   // no step: the cut is next
    assert.deepEqual([await drawing(page), await areasOf(page)], [null, [['A1', 100]]]);
  }
  await undo(page);
  assert.deepEqual(await areasOf(page), []);
  await s.close();
});

test('a shape drawn on a face and left opens again on Ctrl+Z, on a face with no Area yet too, also when its File was moved since', async () => {
  const s = await open([boxes('Shape', YARD)], { viewport: { width: 1500, height: 900 } }), { page } = s;
  await s.card('areas');
  await s.look([0, 0, 0], [10, 2, 10]);
  await page.click('#a-draw');
  await s.clickAt([5, 2, 5]);
  await page.waitForTimeout(420);
  await s.clickAt([1, 2, 1]);
  await s.clickAt([5, 2, 6]);
  assert.deepEqual((await drawing(page)).pieces, [20, 80]);
  await esc(page);
  assert.deepEqual([await drawing(page), await areasOf(page)], [null, []]);
  await s.card('files');
  await page.click('#fl-list li[data-key="m1"] [data-a="move"]');
  await page.fill('#fl-list li[data-key="m1"] input[data-axis="0"]', '3');
  await page.click('#fl-list li[data-key="m1"] [data-a="apply"]');
  await free(page);
  await undo(page);
  assert.deepEqual([(await drawing(page)).pieces, (await drawing(page)).lines], [[20, 80], 1]);
  await page.click('#z-form [data-za="finish"]');
  const [a] = await page.evaluate(() => window.viewer.areas());
  assert.deepEqual([a.id, Math.round(a.net), a.box.map((p) => [Math.round(p[0]), Math.round(p[2])])], ['A1', 20, [[4, 1], [8, 6]]], 'where it was drawn on the slab');
  await undo(page);
  assert.deepEqual(await areasOf(page), []);
  await s.close();
});

// ---------- Ctrl+Y in a field ----------
test('Ctrl+Y in an own parameter\'s field, nothing typed there: a Sketch, and Edit box, steps on; what is typed there first, alone', async () => {
  const s = await open([boxes('Redo', YARD)], { viewport: { width: 1600, height: 850 } }), { page } = s;
  const field = page.locator('#panel .own tr[data-name="Pour"] .own-in');
  const drawn = async () => { const d = await drawing(page); return d && [d.lines, d.at]; };
  await hideAt(s, [20.5, 4, 5]);
  await s.clickAt([5, 2, 5]);
  await s.own('Pour', 'P1');
  await sketch(s, 3);
  await field.click();
  await undo(page);
  await undo(page);
  assert.deepEqual(await drawn(), [0, 1]);
  await page.keyboard.press('Control+y');
  assert.deepEqual(await drawn(), [0, 2]);
  await page.keyboard.press('Control+Shift+z');
  assert.deepEqual(await drawn(), [1, 0]);
  await page.keyboard.press('Control+y');   // none further
  assert.deepEqual([await drawn(), await field.evaluate((f) => f === document.activeElement), await field.inputValue()], [[1, 0], true, 'P1']);
  // typed there: the field's own keys
  await undo(page);
  await page.keyboard.press('End');
  await page.keyboard.type('x');
  await page.keyboard.press('Control+y');
  assert.deepEqual([await drawn(), await field.inputValue()], [[0, 2], 'P1x']);
  await undo(page);
  assert.equal(await field.inputValue(), 'P1');
  await cancel(page);
  // no sketch on: nothing of the page
  await field.click();
  await page.keyboard.press('Control+y');
  assert.deepEqual([await drawn(), await s.values(), await page.evaluate(() => window.viewer.state().hidden)], [null, { 'm1/u-1': { Pour: 'P1' } }, 1]);
  // Edit box
  await page.click('.pk-more[data-act="cut"]');
  await page.click('#pk-menu [data-scope="box"]');
  await s.card('zones');
  await page.click('#z-box');
  await page.click('#z-form button[type="submit"]');
  await s.settled();
  await page.click('#z-list [data-za="edit-box"]');
  const turn = () => page.evaluate(() => Math.round(window.viewer.boxEdit().angle * 1000) / 1000);
  await page.click('#z-box-turn', { clickCount: 3 });
  await page.keyboard.type('12.5');
  await page.keyboard.press('Enter');
  await field.click();
  await undo(page);
  assert.equal(await turn(), 0);
  await page.keyboard.press('Control+y');
  assert.equal(await turn(), 12.5);
  await s.close();
});
